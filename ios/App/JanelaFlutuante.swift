import UIKit
import AVKit
import AVFoundation
import CoreMedia
import BizuCore
import UserNotifications

/// Janela flutuante (picture-in-picture): o iPhone não deixa um app desenhar por cima de outro,
/// então o aviso da oferta vira um "vídeo" de um quadro só, tocado na janelinha que fica sobre a Uber/99.
/// Ela abre sozinha quando o motorista sai do Bizu (com a leitura ligada) e mostra a última oferta lida.
/// Só mostra: não toca em nada da Uber/99.
final class JanelaFlutuante: NSObject, AVPictureInPictureSampleBufferPlaybackDelegate, AVPictureInPictureControllerDelegate {
    static let shared = JanelaFlutuante()

    /// Fica atrás da interface (precisa estar na tela para o iPhone aceitar o picture-in-picture).
    let vista = CamadaVista()
    private var pip: AVPictureInPictureController?
    private var relogio: Timer?
    private let arm = Armazem.compartilhado
    private var ultimoDesenho = ""
    // Com oferta: a altura segue o cartão (compacto ou completo). Sem oferta: faixa fina 4:1, discreta.
    private static let faixaFina = CGSize(width: 640, height: 160)
    private var tamanho = JanelaFlutuante.faixaFina

    final class CamadaVista: UIView {
        override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
        var camada: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }
    }

    func preparar() {
        guard pip == nil, AVPictureInPictureController.isPictureInPictureSupported() else { return }
        // "Tocando" sem tirar o som de outros apps (música, Waze)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        voz.delegate = self
        vista.camada.videoGravity = .resizeAspect
        let c = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: vista.camada, playbackDelegate: self))
        c.delegate = self
        c.canStartPictureInPictureAutomaticallyFromInline = arm.janelaFlutuante
        pip = c
        desenhar(forcar: true)
        relogio = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.desenhar(forcar: false) }
        RunLoop.main.add(relogio!, forMode: .common)
    }

    func ligar(_ sim: Bool) {
        arm.janelaFlutuante = sim
        pip?.canStartPictureInPictureAutomaticallyFromInline = sim
        if !sim, pip?.isPictureInPictureActive == true { pip?.stopPictureInPicture() }
    }

    /// Abre a janelinha agora (o motorista tocou no botão).
    func abrir() {
        preparar()
        desenhar(forcar: true)
        if pip?.isPictureInPicturePossible == true { pip?.startPictureInPicture() }
    }

    // ===== Desenho =====
    private func desenhar(forcar: Bool) {
        Comunicados.verificar()
        // Garantia: terminou de falar e o volume dos outros apps ainda está abaixado → devolve
        if !voz.isSpeaking { soltarAudio() }
        let agora = Int64(Date().timeIntervalSince1970 * 1000)
        // Só a oferta que está na tela agora (no máximo 30 s, caso a leitura pare no meio)
        var aviso = arm.ultimoAviso().flatMap { agora - $0.momento < 30_000 ? $0 : nil }
        let lendo = arm.lendo
        // A gravação de tela caiu (o iPhone fechou a leitura, ligação, etc.): avisa na hora para ligar de novo
        if estavaLendo && !lendo && !arm.pausado { avisarQueParou() }
        estavaLendo = lendo
        // Aceitou ou recusou (a oferta saiu da tela): some na hora e para de falar
        if let a = aviso, let saiu = arm.ofertaSaiuEm(), saiu > a.momento {
            if voz.isSpeaking { voz.stopSpeaking(at: .immediate) }
            ultimaFalada = Swift.max(ultimaFalada, a.momento)
            aviso = nil
        }
        // Fala só oferta fresca (até 8 s) e confere a voz de novo (pode ter sido desligada depois da leitura)
        if let a = aviso, a.momento > ultimaFalada {
            ultimaFalada = a.momento
            if agora - a.momento < 8_000 && arm.criterios().vozAtiva { falar(a.fala) }
        }
        let chave = "\(aviso?.momento ?? 0)|\(lendo)|\(arm.pausado)"
        // mesmo quadro de novo a cada segundo mantém o "vídeo" vivo; redesenha só quando muda
        guard let img = forcar || chave != ultimoDesenho ? imagem(aviso, lendo: lendo) : ultimaImagem else { return }
        ultimoDesenho = chave; ultimaImagem = img
        enfileirar(img)
    }
    private var ultimaImagem: UIImage?
    private var estavaLendo = false
    private var ultimaDimensao = CGSize.zero

    private func avisarQueParou() {
        let n = UNMutableNotificationContent()
        n.title = "⚠️ A leitura do Bizu parou"
        n.body = "Ligue de novo: Central de Controle → segure Gravação de Tela → Bizu → Iniciar Transmissão"
        n.sound = .default
        n.interruptionLevel = .timeSensitive
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "leitura-parou", content: n, trigger: nil))
        if arm.criterios().vozAtiva { falar("Atenção. A leitura do Bizu parou. Ligue a gravação de tela de novo.") }
    }
    private var ultimaFalada: Int64 = Int64(Date().timeIntervalSince1970 * 1000)   // não fala o que chegou antes de abrir
    private let voz = AVSpeechSynthesizer()

    /// Fala a oferta (abaixa a música enquanto fala), como o Android.
    private func falar(_ texto: String) {
        if voz.isSpeaking { voz.stopSpeaking(at: .immediate) }   // oferta nova colada na anterior: fala a nova
        guard !texto.isEmpty else { return }
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers, .duckOthers])
        try? s.setActive(true)
        let u = AVSpeechUtterance(string: texto)
        u.voice = AVSpeechSynthesisVoice(language: "pt-BR")
        let vel = arm.criterios().vozVelocidade
        u.rate = vel == "rapida" ? 0.56 : vel == "devagar" ? 0.44 : AVSpeechUtteranceDefaultSpeechRate
        voz.speak(u)
    }

    // ===== Card oficial (mesmas cores e partes do cartão do Android) =====
    private static func hex(_ h: UInt32) -> UIColor {
        UIColor(red: CGFloat((h >> 16) & 255) / 255, green: CGFloat((h >> 8) & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1)
    }
    private static let roxo = hex(0x6C1BFF), chumbo = hex(0x0B0B10), cinza = hex(0x3B3A46), caixa = hex(0xF5F4F0)
    private static func faixa(_ v: String) -> UIColor { v == "BOA" ? hex(0xB6FF2E) : v == "MEDIA" ? hex(0xFFAE00) : hex(0xF03E4E) }
    private static func corNum(_ v: String) -> UIColor { v == "BOA" ? hex(0x3D6B00) : v == "MEDIA" ? hex(0x8A5A00) : hex(0xC4162A) }
    private static func ponto(_ v: String) -> UIColor { v == "BOA" ? hex(0x7BC400) : v == "MEDIA" ? hex(0xFFAE00) : hex(0xF03E4E) }

    private static var mascotes: [String: UIImage] = [:]
    /// Mascote da pasta da interface (img/<nome>.webp), o mesmo do Android.
    private static func mascote(_ nome: String) -> UIImage? {
        if let m = mascotes[nome] { return m }
        let m = ["app", "www"].lazy.compactMap { Bundle.main.path(forResource: nome, ofType: "webp", inDirectory: "\($0)/img") }
            .first.flatMap { UIImage(contentsOfFile: $0) }
        mascotes[nome] = m
        return m
    }

    private static func br(_ v: Double, _ casas: Int = 2) -> String {
        String(format: "%.\(casas)f", v).replacingOccurrences(of: ".", with: ",").replacingOccurrences(of: "-", with: "−")
    }

    private static func texto(_ t: String, _ r: CGRect, _ tam: CGFloat, _ cor: UIColor, peso: UIFont.Weight = .regular,
                              alinhar: NSTextAlignment = .left, linhas: Bool = false) {
        let p = NSMutableParagraphStyle(); p.alignment = alinhar; p.lineBreakMode = linhas ? .byWordWrapping : .byTruncatingTail
        (t as NSString).draw(with: r, options: linhas ? [.usesLineFragmentOrigin, .truncatesLastVisibleLine] : [.truncatesLastVisibleLine],
                             attributes: [.font: UIFont.systemFont(ofSize: tam, weight: peso), .foregroundColor: cor, .paragraphStyle: p], context: nil)
    }

    private func imagem(_ a: Armazem.Aviso?, lendo: Bool) -> UIImage {
        let c = arm.criterios()
        let escuro = c.temaCartao == "escuro" || (c.temaCartao != "claro" && UIScreen.main.traitCollection.userInterfaceStyle == .dark)
        let tema = Tema(escuro: escuro)
        var blocos: [Bloco] = []
        if let a, !a.dados.isEmpty { blocos = cartao(a, c, tema) }
        tamanho = blocos.isEmpty ? Self.faixaFina : CGSize(width: 640, height: Swift.min(Swift.max(blocos.reduce(0) { $0 + $1.altura }, 220), 760))
        let f = UIGraphicsImageRendererFormat(); f.scale = 1
        return UIGraphicsImageRenderer(size: tamanho, format: f).image { _ in
            if !blocos.isEmpty {
                tema.fundo.setFill(); UIRectFill(CGRect(origin: .zero, size: tamanho))
                var y: CGFloat = 0
                for b in blocos { b.desenhar(y); y += b.altura }
            } else if let a { simples(a, tema) } else { espera(lendo: lendo, tema) }
        }
    }

    /// Escreve numa linha só, diminuindo a letra até caber na largura (a janelinha é pequena).
    @discardableResult
    private static func caber(_ t: String, _ r: CGRect, max: CGFloat, min: CGFloat = 18, _ cor: UIColor,
                              peso: UIFont.Weight = .heavy, alinhar: NSTextAlignment = .left) -> CGFloat {
        var tam = max
        var fonte = UIFont.systemFont(ofSize: tam, weight: peso)
        while tam > min, (t as NSString).size(withAttributes: [.font: fonte]).width > r.width {
            tam -= 2; fonte = UIFont.systemFont(ofSize: tam, weight: peso)
        }
        let p = NSMutableParagraphStyle(); p.alignment = alinhar; p.lineBreakMode = .byTruncatingTail
        let altura = fonte.lineHeight
        let y = r.minY + (r.height - altura) / 2                 // centraliza na altura reservada
        (t as NSString).draw(in: CGRect(x: r.minX, y: y, width: r.width, height: altura),
                             withAttributes: [.font: fonte, .foregroundColor: cor, .paragraphStyle: p])
        return tam
    }

    private static func desenharMascote(_ nome: String, altura h: CGFloat, direita: CGFloat? = nil, esquerda: CGFloat? = nil, base: CGFloat) {
        guard let m = mascote(nome) else { return }
        let w = h * m.size.width / Swift.max(m.size.height, 1)
        let x = esquerda ?? ((direita ?? 0) - w)
        m.draw(in: CGRect(x: x, y: base - h, width: w, height: h))
    }

    /// Cores do cartão (as mesmas do Android): claro ou escuro, como em Ajustes → Cartão da corrida → Tema.
    private struct Tema {
        let escuro: Bool
        var fundo: UIColor { escuro ? JanelaFlutuante.hex(0x16161F) : .white }
        var texto: UIColor { escuro ? JanelaFlutuante.hex(0xF7F7F2) : JanelaFlutuante.chumbo }
        var sub: UIColor { escuro ? JanelaFlutuante.hex(0xD6D5E2) : JanelaFlutuante.cinza }
        var caixa: UIColor { escuro ? JanelaFlutuante.hex(0x1F1F2B) : JanelaFlutuante.caixa }
        var roxoTxt: UIColor { escuro ? JanelaFlutuante.hex(0xB9A2FF) : JanelaFlutuante.roxo }
        func num(_ v: String) -> UIColor {
            switch v {
            case "BOA": return escuro ? JanelaFlutuante.hex(0xB6FF2E) : JanelaFlutuante.hex(0x3D6B00)
            case "MEDIA": return escuro ? JanelaFlutuante.hex(0xFFAE00) : JanelaFlutuante.hex(0x8A5A00)
            default: return escuro ? JanelaFlutuante.hex(0xFF8C96) : JanelaFlutuante.hex(0xC4162A)
            }
        }
        func pilula(_ v: String) -> UIColor {
            switch v {
            case "BOA": return escuro ? JanelaFlutuante.hex(0x243310) : JanelaFlutuante.hex(0xEEFAD6)
            case "MEDIA": return escuro ? JanelaFlutuante.hex(0x3A2A00) : JanelaFlutuante.hex(0xFFF1D6)
            default: return escuro ? JanelaFlutuante.hex(0x4A1A20) : JanelaFlutuante.hex(0xFFE3E6)
            }
        }
    }

    /// Um pedaço do cartão, de cima para baixo: primeiro mede a altura total, depois desenha.
    private struct Bloco { let altura: CGFloat; let desenhar: (CGFloat) -> Void }

    private static let roxoBarra = hex(0x7C3AFF), lilas = hex(0xCDBEFF)

    private static func caixaArredondada(_ r: CGRect, _ raio: CGFloat, _ cor: UIColor) {
        cor.setFill(); UIBezierPath(roundedRect: r, cornerRadius: raio).fill()
    }

    private static func selo(_ app: String, x: CGFloat, centroY: CGFloat) -> CGFloat {
        let (fundo, frente, nome): (UIColor, UIColor, String) =
            app == "99" ? (hex(0xFFD400), .black, "99") : app == "uber" ? (.black, .white, "Uber") : (roxo, .white, "R$")
        let r = CGRect(x: x, y: centroY - 24, width: nome == "Uber" ? 92 : 64, height: 48)
        caixaArredondada(r, 24, fundo)
        caber(nome, r, max: 26, frente, peso: .bold, alinhar: .center)
        return r.maxX
    }

    /// Cartão igual ao do Android: faixa do veredito, valor e lucro, e (no completo) a frase, os números,
    /// para onde vai o dinheiro e o lucro do turno. Cada parte segue o "O que mostrar" dos Ajustes.
    private func cartao(_ a: Armazem.Aviso, _ c: Criterios, _ t: Tema) -> [Bloco] {
        let d = a.dados, W: CGFloat = 640, m: CGFloat = 28
        func n(_ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
        func s(_ k: String) -> String { d[k] as? String ?? "" }
        let compacto = c.tamanhoCartao == "compacto"
        let v = a.veredito
        var blocos: [Bloco] = []

        // Faixa do veredito
        blocos.append(Bloco(altura: 108) { y in
            Self.faixa(v).setFill(); UIRectFill(CGRect(x: 0, y: y, width: W, height: 108))
            let cor: UIColor = v == "BOA" ? Self.chumbo : v == "MEDIA" ? Self.hex(0x2B2000) : .white
            let x = Self.selo(s("app"), x: m, centroY: y + 54) + 18
            Self.caber(v == "BOA" ? "BOA" : v == "MEDIA" ? "MÉDIA" : "RUIM", CGRect(x: x, y: y + 12, width: W - x - m, height: 52), max: 48, cor)
            Self.caber(v == "BOA" ? "Pode aceitar" : v == "MEDIA" ? "Pense antes" : "Melhor passar",
                       CGRect(x: x, y: y + 62, width: W - x - m, height: 32), max: 26, cor, peso: .bold)
        })

        // Região (cor própria, fora do semáforo)
        if let r = d["regiao"] as? [String: Any] {
            let evitar = (r["tipo"] as? String) == "evitar"
            blocos.append(Bloco(altura: 66) { y in
                (evitar ? Self.hex(0x1D4ED8) : Self.hex(0x0E7490)).setFill(); UIRectFill(CGRect(x: 0, y: y, width: W, height: 66))
                let lugar = (r["onde"] as? String) == "destino" ? "Destino" : "Embarque"
                Self.caber("📍 \(lugar): \(r["bairro"] as? String ?? "") · \(evitar ? "região que você evita" : "região que você prefere")",
                           CGRect(x: m, y: y, width: W - 2 * m, height: 66), max: 28, .white, peso: .bold)
            })
        }

        blocos.append(Bloco(altura: 18) { _ in })

        // Valor + lucro
        blocos.append(Bloco(altura: 78) { y in
            var larguraLucro: CGFloat = 0
            if c.mostrarLucro {
                let l = n("lucro")
                var txt = "Lucro " + (l < 0 ? "−" : "+") + "R$ " + Self.br(abs(l))
                if c.mostrarLucroPct { txt += " · " + Self.br(n("lucroPct") * 100, 0) + "%" }
                larguraLucro = Swift.min(W * 0.5, (txt as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: 28, weight: .bold)]).width + 4)
                Self.caber(txt, CGRect(x: W - m - larguraLucro, y: y + 34, width: larguraLucro, height: 40), max: 28, min: 16,
                           t.num(s("corLucro")), peso: .bold, alinhar: .right)
            }
            Self.caber("R$ " + Self.br(n("valor")), CGRect(x: m, y: y, width: W - 2 * m - larguraLucro - 12, height: 78), max: 70, t.texto)
        })

        // Resumo: km, tempo, nota (no compacto, o R$/km entra aqui)
        var resumo = Self.br(n("km"), 1) + " km · \(Int(n("min"))) min"
        if let nota = d["nota"] as? NSNumber { resumo += " · ★ " + Self.br(nota.doubleValue) }
        if compacto && c.mostrarKm { resumo = "R$ " + Self.br(n("porKm")) + "/km · " + resumo }
        blocos.append(Bloco(altura: 40) { y in
            Self.caber(resumo, CGRect(x: m, y: y, width: W - 2 * m, height: 40), max: 26, min: 16, t.sub, peso: .medium)
        })
        if !s("categoria").isEmpty {
            blocos.append(Bloco(altura: 36) { y in
                Self.caber(s("categoria"), CGRect(x: m, y: y, width: W - 2 * m, height: 36), max: 24, min: 16, t.sub, peso: .semibold)
            })
        }

        if !compacto {
            // Bizu diz
            if c.mostrarFrase, !s("frase").isEmpty {
                let largura = W - 2 * m - 36
                let frase = NSMutableAttributedString(string: "Bizu diz: ", attributes: [.font: UIFont.systemFont(ofSize: 24, weight: .bold), .foregroundColor: t.roxoTxt])
                frase.append(NSAttributedString(string: s("frase"), attributes: [.font: UIFont.systemFont(ofSize: 24, weight: .regular), .foregroundColor: t.texto]))
                let alt = Swift.min(ceil(frase.boundingRect(with: CGSize(width: largura, height: 200), options: [.usesLineFragmentOrigin], context: nil).height), 96)
                blocos.append(Bloco(altura: alt + 28 + 14) { y in
                    Self.caixaArredondada(CGRect(x: m, y: y + 14, width: W - 2 * m, height: alt + 28), 18, t.caixa)
                    frase.draw(with: CGRect(x: m + 18, y: y + 28, width: largura, height: alt),
                               options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
                })
            }
            // Motivos do alerta
            if c.mostrarMotivos, let mot = d["motivos"] as? [String], !mot.isEmpty {
                let txt = mot.joined(separator: " · "), primeira = txt.prefix(1).uppercased() + txt.dropFirst()
                blocos.append(Bloco(altura: 44) { y in
                    Self.caber(primeira, CGRect(x: m, y: y + 8, width: W - 2 * m, height: 36), max: 22, min: 15, t.sub, peso: .medium)
                })
            }
            // Números, cada um com a sua cor
            var nums: [(String, String, String)] = []
            if c.mostrarKm { nums.append(("R$ por km", Self.br(n("porKm")), s("corKm"))) }
            if c.mostrarHora { nums.append(("R$ por hora", Self.br(n("porHora"), 0), s("corHora"))) }
            if c.mostrarLucroPct { nums.append(("Lucro", Self.br(n("lucroPct") * 100, 0) + "%", s("corLucro"))) }
            if !nums.isEmpty {
                blocos.append(Bloco(altura: 94) { y in
                    let col = (W - 2 * m) / CGFloat(nums.count)
                    for (i, x) in nums.enumerated() {
                        let x0 = m + CGFloat(i) * col
                        Self.caber(x.0, CGRect(x: x0, y: y + 14, width: col - 10, height: 28), max: 21, min: 14, t.sub, peso: .medium)
                        Self.caixaArredondada(CGRect(x: x0, y: y + 50, width: 7, height: 34), 3.5, Self.ponto(x.2))
                        Self.caber(x.1, CGRect(x: x0 + 18, y: y + 44, width: col - 28, height: 46), max: 38, min: 18, t.texto)
                    }
                })
            }
            // Para onde vai o dinheiro
            if c.mostrarLucro && c.mostrarDinheiro, d["combustivel"] != nil {
                let comb = n("combustivel"), outros = n("outros"), lucro = n("lucro"), valor = n("valor")
                blocos.append(Bloco(altura: 136) { y in
                    Self.caber("Para onde vai o dinheiro", CGRect(x: m, y: y + 14, width: W - 2 * m, height: 28), max: 21, min: 14, t.sub, peso: .medium)
                    let partes: [(Double, UIColor)] = lucro >= 0
                        ? [(comb, Self.roxoBarra), (outros, Self.lilas), (lucro, Self.ponto(s("corLucro")))]
                        : [(comb, Self.roxoBarra), (Swift.max(valor - comb, 0), Self.lilas), (-lucro, Self.hex(0xF03E4E))]
                    let total = Swift.max(lucro >= 0 ? valor : comb + outros, 0.01)
                    var x = m
                    let vis = partes.filter { $0.0 > 0.005 }
                    let livre = W - 2 * m - CGFloat(Swift.max(vis.count - 1, 0)) * 4
                    for p in vis {
                        let w = livre * CGFloat(p.0 / total)
                        Self.caixaArredondada(CGRect(x: x, y: y + 48, width: w, height: 14), 7, p.1)
                        x += w + 4
                    }
                    let col = (W - 2 * m) / 3
                    let itens: [(String, String, UIColor, UIColor)] = [
                        ((d["eletrico"] as? Bool) == true ? "Energia" : "Combustível", "R$ " + Self.br(comb), Self.roxoBarra, t.texto),
                        ("Manut. + fixos", "R$ " + Self.br(outros), Self.lilas, t.texto),
                        lucro >= 0 ? ("Lucro", "R$ " + Self.br(lucro), Self.ponto(s("corLucro")), t.num(s("corLucro")))
                                   : ("Prejuízo", "R$ " + Self.br(-lucro), Self.hex(0xF03E4E), t.num("RUIM")),
                    ]
                    for (i, it) in itens.enumerated() {
                        let x0 = m + CGFloat(i) * col
                        Self.caixaArredondada(CGRect(x: x0, y: y + 82, width: 14, height: 14), 7, it.2)
                        Self.caber(it.0, CGRect(x: x0 + 22, y: y + 74, width: col - 30, height: 28), max: 20, min: 13, t.sub, peso: .medium)
                        Self.caber(it.1, CGRect(x: x0, y: y + 102, width: col - 10, height: 32), max: 26, min: 15, it.3, peso: .bold)
                    }
                })
            }
            // Lucro do turno: antes → depois desta corrida
            if c.mostrarLucro && c.mostrarLucroHoje, let hoje = (d["lucroHoje"] as? NSNumber)?.doubleValue {
                let l = n("lucro")
                func int(_ x: Double) -> String { let r = Int(x.rounded()); return (r < 0 ? "−" : "") + "R$ \(abs(r))" }
                blocos.append(Bloco(altura: 60) { y in
                    let pil = (l < 0 ? "−" : "+") + "R$ " + Self.br(abs(l))
                    let wp = (pil as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: 22, weight: .bold)]).width + 28
                    let rp = CGRect(x: W - m - wp, y: y + 16, width: wp, height: 38)
                    Self.caixaArredondada(rp, 19, t.pilula(s("corLucro")))
                    Self.caber(pil, rp, max: 22, min: 14, t.num(s("corLucro")), peso: .bold, alinhar: .center)
                    let meio = "\(int(hoje)) → \(int(hoje + l))"
                    let wm = Swift.min((meio as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: 24, weight: .bold)]).width + 4, 260)
                    Self.caber(meio, CGRect(x: rp.minX - 12 - wm, y: y + 16, width: wm, height: 38), max: 24, min: 14, t.texto, peso: .bold, alinhar: .right)
                    Self.caber("Lucro do turno", CGRect(x: m, y: y + 16, width: rp.minX - 24 - wm - m, height: 38), max: 24, min: 14, t.sub, peso: .medium)
                })
            }
        }
        blocos.append(Bloco(altura: 22) { _ in })
        return blocos
    }

    /// Sem oferta: faixa discreta, escura, com o símbolo pequeno e uma linha de texto.
    private func espera(lendo: Bool, _ t: Tema) {
        let W = tamanho.width, H = tamanho.height
        t.fundo.setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        let lado: CGFloat = 76, caixa = CGRect(x: 28, y: (H - lado) / 2, width: lado, height: lado)
        Self.caixaArredondada(caixa, 22, Self.roxo)
        let hLogo = lado * 0.6
        Self.desenharMascote("logo", altura: hLogo, esquerda: caixa.midX - hLogo * 452 / 560 / 2, base: caixa.midY + hLogo / 2)
        let x: CGFloat = caixa.maxX + 22, larg = W - x - 28
        let titulo = arm.pausado ? "Bizu pausado" : lendo ? "Bizu de olho" : "Leitura desligada"
        let sub = arm.pausado ? "Toque no Bizu para voltar" : lendo ? "Esperando oferta da Uber ou 99" : "Ligue a gravação de tela do Bizu"
        let pontoCor = arm.pausado ? Self.hex(0xFFAE00) : lendo ? Self.hex(0x7BC400) : Self.hex(0xF03E4E)
        Self.caixaArredondada(CGRect(x: x, y: H / 2 - 30, width: 14, height: 14), 7, pontoCor)
        Self.caber(titulo, CGRect(x: x + 24, y: H / 2 - 42, width: larg - 24, height: 38), max: 30, min: 18, t.texto, peso: .bold)
        Self.caber(sub, CGRect(x: x, y: H / 2 + 4, width: larg, height: 34), max: 24, min: 15, t.sub, peso: .medium)
    }

    /// Aviso sem os dados do card: faixa do veredito e o texto.
    private func simples(_ a: Armazem.Aviso, _ t: Tema) {
        let W = tamanho.width, H = tamanho.height
        t.fundo.setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        Self.faixa(a.veredito).setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: 56))
        Self.caber(String(a.titulo.drop(while: { !$0.isNumber && $0 != "R" })), CGRect(x: 28, y: 62, width: W - 56, height: 56), max: 44, t.texto)
        Self.caber(a.corpo.components(separatedBy: "\n").first ?? "", CGRect(x: 28, y: 116, width: W - 56, height: 40), max: 26, min: 15, t.sub, peso: .medium)
    }

    private func enfileirar(_ img: UIImage) {
        guard let buf = Self.pixels(img), let amostra = Self.amostra(buf) else { return }
        let camada = vista.camada
        let dim = CGSize(width: CVPixelBufferGetWidth(buf), height: CVPixelBufferGetHeight(buf))
        if camada.status == .failed || dim != ultimaDimensao { camada.flush(); ultimaDimensao = dim }
        camada.enqueue(amostra)
    }

    private static func pixels(_ img: UIImage) -> CVPixelBuffer? {
        guard let cg = img.cgImage else { return nil }
        var pb: CVPixelBuffer?
        let attrs = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true,
                     kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary
        guard CVPixelBufferCreate(kCFAllocatorDefault, cg.width, cg.height, kCVPixelFormatType_32BGRA, attrs, &pb) == kCVReturnSuccess,
              let pb else { return nil }
        CVPixelBufferLockBaseAddress(pb, [])
        defer { CVPixelBufferUnlockBaseAddress(pb, []) }
        guard let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb), width: cg.width, height: cg.height, bitsPerComponent: 8,
                                  bytesPerRow: CVPixelBufferGetBytesPerRow(pb), space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return nil }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        return pb
    }

    private static func amostra(_ pb: CVPixelBuffer) -> CMSampleBuffer? {
        var formato: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pb, formatDescriptionOut: &formato)
        guard let formato else { return nil }
        var tempo = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: 1),
                                       presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
        var sb: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pb, formatDescription: formato,
                                                 sampleTiming: &tempo, sampleBufferOut: &sb)
        if let sb, let anexos = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: true), CFArrayGetCount(anexos) > 0 {
            let d = unsafeBitCast(CFArrayGetValueAtIndex(anexos, 0), to: CFMutableDictionary.self)
            CFDictionarySetValue(d, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
                                 Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        }
        return sb
    }

    // ===== "Player" ao vivo, sem pausa nem avanço =====
    func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying playing: Bool) {}
    func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange {
        CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }
    func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { false }
    func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize s: CMVideoDimensions) {}
    func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval i: CMTime, completion: @escaping () -> Void) { completion() }
}

/// Terminou (ou cortou) a fala: devolve o volume da música e do Waze (sem isso ficavam baixos até fechar o app).
extension JanelaFlutuante: AVSpeechSynthesizerDelegate {
    /// Só abaixa os outros apps enquanto fala. Se o iPhone recusar desligar (o áudio da fala ainda fechando),
    /// tenta de novo: sem isso a música do carro ficava baixa até fechar o Bizu.
    func soltarAudio(tentativa: Int = 0) {
        guard !voz.isSpeaking else { return }
        let s = AVAudioSession.sharedInstance()
        guard s.categoryOptions.contains(.duckOthers) else { return }
        do {
            try s.setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            if tentativa < 10 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.soltarAudio(tentativa: tentativa + 1) } }
            return
        }
        try? s.setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
        try? s.setActive(true)
    }
    func speechSynthesizer(_ v: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { DispatchQueue.main.async { self.soltarAudio() } }
    func speechSynthesizer(_ v: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { DispatchQueue.main.async { self.soltarAudio() } }
}
