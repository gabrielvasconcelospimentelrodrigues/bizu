import ReplayKit
import Vision
import UserNotifications
import BizuCore

/// Extensão de gravação de tela: lê a tela do Uber/99 enquanto o motorista trabalha.
/// Limite de ~50 MB de memória: nada de guardar imagens; ~1 quadro por segundo, OCR "rápido".
final class SampleHandler: RPBroadcastSampleHandler {
    private let armazem = Armazem.compartilhado
    private var ultimoQuadro = Date.distantPast
    private var lendo = false
    private var ultimaOferta: RideOffer?
    private var ultimaNotificacao = Date.distantPast
    private var ultimoPulso = Date.distantPast
    private let contexto = CIContext(options: [.useSoftwareRenderer: false])

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        armazem.pulso()
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    override func broadcastFinished() { armazem.encerrarPulso() }

    override func processSampleBuffer(_ buffer: CMSampleBuffer, with tipo: RPSampleBufferType) {
        guard tipo == .video else { return }
        let agora = Date()
        if agora.timeIntervalSince(ultimoPulso) > 4 { armazem.pulso(); ultimoPulso = agora }
        // ~1 quadro/s e um de cada vez
        guard !lendo, agora.timeIntervalSince(ultimoQuadro) >= 1.0, !armazem.pausado,
              let pixels = CMSampleBufferGetImageBuffer(buffer) else { return }
        ultimoQuadro = agora
        lendo = true
        reconhecer(pixels)
    }

    private func reconhecer(_ pixels: CVPixelBuffer) {
        let pedido = VNRecognizeTextRequest { [weak self] req, _ in
            guard let self else { return }
            defer { self.lendo = false }
            let linhas = (req.results as? [VNRecognizedTextObservation]) ?? []
            self.tratar(Self.texto(linhas))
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

    private func tratar(_ texto: String) {
        let c = armazem.criterios()
        guard let o = OfferParser.parse(texto) else { return }
        // 99 mostra "Pgto. no app" / "Aceitar por R$"; senão, Uber
        let app = texto.range(of: "Pgto|Aceitar por|corridas", options: [.regularExpression, .caseInsensitive]) != nil ? "99" : "uber"
        if (app == "uber" && !c.appUber) || (app == "99" && !c.app99) { return }
        if let u = ultimaOferta, mesma(u, o), Date().timeIntervalSince(ultimaNotificacao) < 25 { return }

        let normal = c.compararCategoria
            ? Tarifas.daCategoria(c, Tarifas.aprender(armazem.historico()), app: app, categoria: o.categoria)?
                .normal(km: o.kmViagem, min: o.minViagem)
            : nil
        let a = RideEvaluator.avaliar(o, c, normal: normal)
        ultimaOferta = o; ultimaNotificacao = Date()
        let momento = armazem.registrar(o, a, app: app)
        avisar(o, a, c, momento: momento)
    }

    private func mesma(_ a: RideOffer, _ b: RideOffer) -> Bool {
        a.valor == b.valor && abs(a.kmTotal - b.kmTotal) < 0.05 && a.minTotal == b.minTotal
    }

    private func avisar(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios, momento: Int64) {
        let n = UNMutableNotificationContent()
        let icone = a.veredito == .boa ? "🟢" : (a.veredito == .media ? "🟡" : "🔴")
        let reais = "R$ " + String(format: "%.2f", o.valor).replacingOccurrences(of: ".", with: ",")
        n.title = "\(icone) \(reais) · " + String(format: "%.2f", a.porKm).replacingOccurrences(of: ".", with: ",") + " por km"
        var corpo: [String] = []
        if c.mostrarFrase { corpo.append(BizuDiz.frase(o, a, c)) }
        if c.mostrarLucro { corpo.append("Lucro ~R$ " + String(format: "%.2f", a.lucroEstimado).replacingOccurrences(of: ".", with: ",")) }
        n.body = corpo.joined(separator: "\n")
        n.sound = .default
        n.interruptionLevel = .timeSensitive          // fura o modo Foco; precisa da capability Time Sensitive
        n.categoryIdentifier = "OFERTA"
        n.userInfo = ["momento": momento]
        let pedido = UNNotificationRequest(identifier: "oferta", content: n, trigger: nil)   // mesmo id: troca a anterior
        UNUserNotificationCenter.current().add(pedido)
    }
}
