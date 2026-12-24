import ReplayKit
import Vision
import CoreImage
import ImageIO
import os
import UserNotifications
import BizuCore

/// Extensão de gravação de tela: lê a tela do Uber/99 enquanto o motorista trabalha.
/// Limite de ~50 MB de memória: ~1 quadro por segundo, OCR "rápido"; o print da oferta sai pequeno (metade, JPEG).
final class SampleHandler: RPBroadcastSampleHandler {
    private let armazem = Armazem.compartilhado
    private var ultimoQuadro = Date.distantPast
    private var lendo = false
    private var ultimaOferta: RideOffer?
    private var ultimaNotificacao = Date.distantPast
    private var ultimoPulso = Date.distantPast
    private let contexto = CIContext(options: [.useSoftwareRenderer: false])
    private let acompanhamento = Acompanhamento()     // a viagem veio? cancelou? quanto a Uber pagou?

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        armazem.pulso()
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        armazem.diagnostico("LEITURA LIGADA")
        // Batida própria, sem depender dos quadros: com a tela parada o iPhone quase não manda quadros
        // e o app achava que a leitura tinha parado.
        let t = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
        t.schedule(deadline: .now(), repeating: 5)
        t.setEventHandler { [weak self] in self?.batida() }
        t.resume(); relogio = t
    }

    override func broadcastPaused() { armazem.diagnostico("LEITURA PAUSADA PELO IPHONE") }
    override func broadcastResumed() { armazem.diagnostico("LEITURA VOLTOU") }

    override func broadcastFinished() {
        relogio?.cancel(); relogio = nil
        armazem.encerrarPulso()
        armazem.diagnostico("LEITURA DESLIGADA")
        // Desligou (pela pessoa, por uma ligação ou pelo próprio iPhone): avisa já, para religar se não foi de propósito
        avisoParou(em: 1, desligada: true)
    }

    private var relogio: DispatchSourceTimer?
    private var batidas = 0
    private func batida() {
        armazem.pulso()
        // "Homem-morto": um aviso de leitura parada fica agendado para daqui a 45 s e cada batida o empurra
        // para frente. Se o iPhone fechar a leitura sem avisar (memória, sistema), ele dispara sozinho.
        avisoParou(em: 45, desligada: false)
        batidas += 1
        if batidas % 60 == 1 {   // a cada ~5 min: memória livre no diário (para achar a causa se ainda cair)
            armazem.diagnostico("MEMORIA livre \(os_proc_available_memory() / 1_048_576) MB")
        }
    }

    private func avisoParou(em segundos: TimeInterval, desligada: Bool) {
        let n = UNMutableNotificationContent()
        n.title = desligada ? "A leitura do Bizu foi desligada" : "⚠️ A leitura do Bizu parou"
        n.body = (desligada ? "Se não foi você, ligue de novo" : "O iPhone fechou a leitura. Ligue de novo")
            + ": Central de Controle → segure Gravação de Tela → Bizu → Iniciar Transmissão"
        n.sound = .default
        n.interruptionLevel = .timeSensitive
        let gatilho = UNTimeIntervalNotificationTrigger(timeInterval: segundos, repeats: false)
        // mesmo id: troca o agendado anterior (e o aviso do app)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "leitura-parou", content: n, trigger: gatilho))
    }

    override func processSampleBuffer(_ buffer: CMSampleBuffer, with tipo: RPSampleBufferType) {
        guard tipo == .video else { return }
        let agora = Date()
        if agora.timeIntervalSince(ultimoPulso) > 4 { armazem.pulso(); ultimoPulso = agora }
        // ~1 quadro/s e um de cada vez
        // pausa conferida a cada 3 s (ler arquivo a cada quadro pesa)
        if agora.timeIntervalSince(pausaConferidaEm) > 3 { pausadoCache = armazem.pausado; pausaConferidaEm = agora }
        guard !lendo, agora.timeIntervalSince(ultimoQuadro) >= 1.0, !pausadoCache,
              let pixels = CMSampleBufferGetImageBuffer(buffer) else { return }
        ultimoQuadro = agora
        lendo = true
        // A extensão tem pouca memória (~50 MB): solta tudo do quadro antes do próximo
        autoreleasepool { reconhecer(pixels) }
    }

    private func reconhecer(_ pixels: CVPixelBuffer) {
        let pedido = VNRecognizeTextRequest { [weak self] req, _ in
            guard let self else { return }
            defer { self.lendo = false }
            let linhas = (req.results as? [VNRecognizedTextObservation]) ?? []
            self.tratar(Self.texto(linhas), pixels)
        }
        pedido.recognitionLevel = .fast            // .accurate estoura a memória da extensão
        pedido.recognitionLanguages = ["pt-BR"]
        pedido.usesLanguageCorrection = false      // números e endereços: sem "correção"
        let h = VNImageRequestHandler(cvPixelBuffer: pixels, options: [:])
        do { try h.perform([pedido]) } catch { lendo = false }
    }

    /// Junta o texto na ordem de leitura (de cima para baixo, esquerda para direita), como o Android lê os nós.
    static func texto(_ obs: [VNRecognizedTextObservation]) -> String {
        let itens = obs.compactMap { o -> (Double, Double, String)? in
            guard let t = o.topCandidates(1).first?.string else { return nil }
            return (1 - Double(o.boundingBox.midY), Double(o.boundingBox.minX), t)
        }
        // linhas: agrupa por faixa vertical de ~1,2% da altura
        let ordenado = itens.sorted { abs($0.0 - $1.0) < 0.012 ? $0.1 < $1.1 : $0.0 < $1.0 }
        return ordenado.map { $0.2 }.joined(separator: " ")
    }

    private static func agoraMs() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    // Histórico na extensão: só as últimas ~400 linhas (as regras olham no máximo 3 h para trás),
    // guardado por 5 s. Antes lia o arquivo inteiro a cada quadro e, com o histórico crescendo,
    // passava do limite de memória e o iPhone fechava a leitura depois de um tempo.
    private var curto = "", curtoEm = Date.distantPast
    private func historicoCurto() -> String {
        if Date().timeIntervalSince(curtoEm) > 5 { curto = armazem.historicoRecente(bytes: 48_000); curtoEm = Date() }
        return curto
    }
    // Tarifas aprendidas: mudam devagar; recalcula no máximo a cada 10 min (só as linhas recentes)
    private var tarifasCache: [String: Tarifa] = [:], tarifasEm = Date.distantPast
    private func tarifas() -> [String: Tarifa] {
        if Date().timeIntervalSince(tarifasEm) > 600 {
            tarifasCache = autoreleasepool { Tarifas.aprender(armazem.historicoRecente(bytes: 400_000)) }
            tarifasEm = Date()
        }
        return tarifasCache
    }

    private var ultimoTextoDiag = "", ultimoDiagEm = Date.distantPast
    private var pausadoCache = false, pausaConferidaEm = Date.distantPast
    private var criteriosCache: Criterios?, criteriosEm = Date.distantPast
    private var ofertaNaTela = false, quadrosSemOferta = 0
    private var candidato: Double?          // valor novo visto 1 vez com outra oferta na tela (esperando confirmar)
    private func tratar(_ texto: String, _ pixels: CVPixelBuffer) {
        if criteriosCache == nil || Date().timeIntervalSince(criteriosEm) > 5 { criteriosCache = armazem.criterios(); criteriosEm = Date() }
        let c = criteriosCache!
        let oferta = OfferParser.parse(texto)
        let estavaNaTela = ofertaNaTela
        // Oferta saiu da tela (2 quadros seguidos sem ela, para não confundir com um quadro mal lido)
        if oferta != nil {
            quadrosSemOferta = 0
            if !ofertaNaTela { ofertaNaTela = true; armazem.marcarOfertaNaTela(true) }
        } else {
            quadrosSemOferta += 1
            if ofertaNaTela && quadrosSemOferta >= 2 {
                ofertaNaTela = false; armazem.marcarOfertaNaTela(false)
                // a notificação da oferta também some: só vale a que está na tela
                UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["oferta"])
            }
        }
        // diário: o que foi lido (quando a tela muda; fora das ofertas, no máximo a cada 4 s — o mapa muda sem parar)
        if texto.count > 20, texto != ultimoTextoDiag, oferta != nil || Date().timeIntervalSince(ultimoDiagEm) > 4 {
            ultimoTextoDiag = texto; ultimoDiagEm = Date()
            armazem.diagnostico("TELA " + (oferta != nil ? "[OFERTA] " : "") + String(texto.prefix(600)))
        }
        // Toda tela serve para acompanhar a viagem (não só as ofertas)
        let marcas = acompanhamento.tela(texto, temOferta: oferta != nil, historico: { self.historicoCurto() }, agora: Self.agoraMs())
        marcas.forEach {
            armazem.marcar(momento: $0.momento, status: $0.status, valorFinal: $0.valorFinal)
            curtoEm = .distantPast
            armazem.diagnostico("DESFECHO \($0.momento) \($0.status)")
        }
        guard let o = oferta else { return }
        // 99 mostra "Pgto. no app" / "Aceitar por R$"; senão, Uber
        let app = texto.range(of: "Pgto|Aceitar por|corridas", options: [.regularExpression, .caseInsensitive]) != nil ? "99" : "uber"
        if (app == "uber" && !c.appUber) || (app == "99" && !c.app99) { return }
        // A mesma oferta parada na tela é lida a cada segundo (e os km/min às vezes saem um pouco diferentes):
        // avisa uma vez só. Mesmo valor = mesma oferta enquanto ela não sair da tela (ou até 1 min depois).
        if let u = ultimaOferta, abs(u.valor - o.valor) < 0.01,
           estavaNaTela || Date().timeIntervalSince(ultimaNotificacao) < 30 { candidato = nil; return }
        // Outro valor com uma oferta já na tela: pode ser uma oferta nova colada na anterior ou um quadro mal lido.
        // Vale como nova quando o mesmo valor aparece em 2 quadros seguidos (~1 s); erro de leitura não se repete assim.
        if estavaNaTela, ultimaOferta != nil {
            guard let cand = candidato, abs(cand - o.valor) < 0.01 else { candidato = o.valor; return }
        }
        candidato = nil

        let normal = c.compararCategoria
            ? Tarifas.daCategoria(c, tarifas(), app: app, categoria: o.categoria)?
                .normal(km: o.kmViagem, min: o.minViagem)
            : nil
        let a = RideEvaluator.avaliar(o, c, normal: normal)
        ultimaOferta = o; ultimaNotificacao = Date()

        // Regiões: a cidade vem dos endereços da Uber (a que mais aparece); o aviso não muda o veredito
        armazem.aprenderCidade(o.embarque, o.destino)   // Uber e 99 (o que não tiver cidade no endereço é ignorado)
        let cidade = armazem.cidade
        armazem.registrarVistos(cidade: cidade, o.embarque, o.destino)
        let regiao = Regioes.verificar(c, Regioes.marcacoes(c, cidade: cidade), cidade: cidade, o)

        let momento = armazem.registrar(o, a, app: app,
                                        bairroDestino: Regioes.bairro(o.destino, cidade: cidade), bairroEmbarque: Regioes.bairro(o.embarque, cidade: cidade))
        curtoEm = .distantPast
        acompanhamento.novaOferta(momento: momento, agora: Self.agoraMs())
            .forEach { armazem.marcar(momento: $0.momento, status: $0.status, valorFinal: $0.valorFinal) }
        if c.capturaAutomatica { salvarPrint(pixels, momento: momento) }
        avisar(o, a, c, momento: momento, regiao: regiao, app: app)
    }

    /// Print da oferta: metade do tamanho, JPEG 60% (pouca memória e pouco espaço).
    private func salvarPrint(_ pixels: CVPixelBuffer, momento: Int64) {
        let img = CIImage(cvPixelBuffer: pixels).transformed(by: CGAffineTransform(scaleX: 0.5, y: 0.5))
        guard let espaco = CGColorSpace(name: CGColorSpace.sRGB),
              let jpeg = contexto.jpegRepresentation(of: img, colorSpace: espaco,
                                                     options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.6])
        else { return }
        armazem.salvarCaptura(momento: momento, jpeg: jpeg)
    }

    /// Tudo o que o card da janela flutuante desenha (igual ao cartão do Android).
    static func dadosDoCard(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios, app: String, regiao: [AlertaRegiao], hoje: Double? = nil) -> [String: Any] {
        func v(_ x: Veredito) -> String { "\(x)".uppercased() }
        var d: [String: Any] = [
            "app": app, "valor": o.valor, "km": o.kmTotal, "min": o.minTotal, "porKm": a.porKm, "porHora": a.porHora,
            "lucro": a.lucroEstimado, "lucroPct": a.lucroPct, "corKm": v(a.corKm), "corHora": v(a.corHora), "corLucro": v(a.corLucro),
            "mostrarKm": c.mostrarKm, "mostrarHora": c.mostrarHora, "mostrarLucro": c.mostrarLucro, "mostrarLucroPct": c.mostrarLucroPct,
        ]
        if c.mostrarFrase { d["frase"] = BizuDiz.frase(o, a, c) }
        if let cat = o.categoria { d["categoria"] = cat }
        if let nota = o.nota { d["nota"] = nota }
        if !a.motivos.isEmpty { d["motivos"] = a.motivos }
        let din = BizuDiz.dinheiro(o, a, c)
        d["combustivel"] = din.combustivel; d["outros"] = din.outros
        d["eletrico"] = c.veiculo == "eletrico"
        if let h = hoje { d["lucroHoje"] = h }
        if let r = regiao.first { d["regiao"] = ["tipo": r.tipo, "onde": r.onde, "bairro": r.bairro] }
        return d
    }

    private func mesma(_ a: RideOffer, _ b: RideOffer) -> Bool {
        a.valor == b.valor && abs(a.kmTotal - b.kmTotal) < 0.05 && a.minTotal == b.minTotal
    }

    private func avisar(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios, momento: Int64, regiao: [AlertaRegiao] = [], app: String = "uber") {
        let n = UNMutableNotificationContent()
        let icone = a.veredito == .boa ? "🟢" : (a.veredito == .media ? "🟡" : "🔴")
        let reais = "R$ " + String(format: "%.2f", o.valor).replacingOccurrences(of: ".", with: ",")
        n.title = "\(icone) \(reais) · " + String(format: "%.2f", a.porKm).replacingOccurrences(of: ".", with: ",") + " por km"
        var corpo: [String] = regiao.map(Regioes.texto)   // a região vem primeiro: é o aviso que o motorista pediu
        if c.mostrarFrase { corpo.append(BizuDiz.frase(o, a, c)) }
        if c.mostrarLucro { corpo.append("Lucro ~R$ " + String(format: "%.2f", a.lucroEstimado).replacingOccurrences(of: ".", with: ",")) }
        n.body = corpo.joined(separator: "\n")
        armazem.salvarUltimoAviso(titulo: n.title, corpo: n.body, veredito: "\(a.veredito)".uppercased(),
                                  fala: FraseVoz.deveFalar(a, c) ? FraseVoz.montar(o, a, c, regiao: regiao,
                                                                                   bairroDestino: Regioes.bairro(o.destino, cidade: armazem.cidade)) : "",
                                  dados: Self.dadosDoCard(o, a, c, app: app, regiao: regiao,
                                                         hoje: c.mostrarLucroHoje ? BizuDiz.lucroHoje(historicoCurto(), c) : nil))
        n.sound = .default
        n.interruptionLevel = .timeSensitive          // fura o modo Foco; precisa da capability Time Sensitive
        n.categoryIdentifier = "OFERTA"
        n.userInfo = ["momento": momento]
        let pedido = UNNotificationRequest(identifier: "oferta", content: n, trigger: nil)   // mesmo id: troca a anterior
        UNUserNotificationCenter.current().add(pedido)
    }
}
