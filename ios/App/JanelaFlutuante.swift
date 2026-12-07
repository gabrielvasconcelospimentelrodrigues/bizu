import UIKit
import AVKit
import AVFoundation
import CoreMedia
import BizuCore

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
    private let tamanho = CGSize(width: 720, height: 480)

    final class CamadaVista: UIView {
        override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
        var camada: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }
    }

    func preparar() {
        guard pip == nil, AVPictureInPictureController.isPictureInPictureSupported() else { return }
        // "Tocando" sem tirar o som de outros apps (música, Waze)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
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
        let agora = Int64(Date().timeIntervalSince1970 * 1000)
        let aviso = arm.ultimoAviso().flatMap { agora - $0.momento < 90_000 ? $0 : nil }   // oferta some depois de 1,5 min
        let lendo = arm.lendo
        if let a = aviso, a.momento > ultimaFalada { ultimaFalada = a.momento; falar(a.fala) }
        let chave = "\(aviso?.momento ?? 0)|\(lendo)|\(arm.pausado)"
        // mesmo quadro de novo a cada segundo mantém o "vídeo" vivo; redesenha só quando muda
        guard let img = forcar || chave != ultimoDesenho ? imagem(aviso, lendo: lendo) : ultimaImagem else { return }
        ultimoDesenho = chave; ultimaImagem = img
        enfileirar(img)
    }
    private var ultimaImagem: UIImage?
    private var ultimaFalada: Int64 = Int64(Date().timeIntervalSince1970 * 1000)   // não fala o que chegou antes de abrir
    private let voz = AVSpeechSynthesizer()

    /// Fala a oferta (abaixa a música enquanto fala), como o Android.
    private func falar(_ texto: String) {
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
    private static let roxo = hex(0x6F2DCD), chumbo = hex(0x1F1833), cinza = hex(0x655F78), caixa = hex(0xF1ECFB)
    private static func faixa(_ v: String) -> UIColor { v == "BOA" ? hex(0x0E7C3F) : v == "MEDIA" ? hex(0xFFC21A) : hex(0xD92D33) }
    private static func corNum(_ v: String) -> UIColor { v == "BOA" ? hex(0x0E7C3F) : v == "MEDIA" ? hex(0x8A5A00) : hex(0xC62828) }
    private static func ponto(_ v: String) -> UIColor { v == "BOA" ? hex(0x12A150) : v == "MEDIA" ? hex(0xFFC21A) : hex(0xE5484D) }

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
        let f = UIGraphicsImageRendererFormat(); f.scale = 1
        return UIGraphicsImageRenderer(size: tamanho, format: f).image { ctx in
            if let a, !a.dados.isEmpty { cartao(a, ctx.cgContext) } else if let a { simples(a) } else { espera(lendo: lendo) }
        }
    }

    /// Sem oferta: o mascote procurando, com o estado da leitura.
    private func espera(lendo: Bool) {
        let W = tamanho.width, H = tamanho.height
        Self.roxo.setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        let nome = arm.pausado ? "dormindo" : lendo ? "lupa" : "susto"
        if let m = Self.mascote(nome) {
            let h = H - 30, w = h * m.size.width / max(m.size.height, 1)
            m.draw(in: CGRect(x: 18, y: H - h, width: w, height: h))
        }
        let x: CGFloat = 330
        let titulo = arm.pausado ? "Bizu pausado" : lendo ? "Bizu de olho" : "Leitura desligada"
        let sub = arm.pausado ? "Toque no Bizu para voltar a ler as ofertas"
            : lendo ? "Procurando a próxima oferta da Uber ou 99…"
            : "Central de Controle → segure Gravação de Tela → Bizu → Iniciar"
        Self.texto(titulo, CGRect(x: x, y: 110, width: W - x - 24, height: 70), 52, .white, peso: .heavy)
        Self.texto(sub, CGRect(x: x, y: 190, width: W - x - 24, height: 150), 30, UIColor.white.withAlphaComponent(0.9), peso: .semibold, linhas: true)
    }

    /// Aviso sem os dados do card (exemplo antigo): só título e texto.
    private func simples(_ a: Armazem.Aviso) {
        let W = tamanho.width, H = tamanho.height
        Self.faixa(a.veredito).setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        let cor: UIColor = a.veredito == "MEDIA" ? Self.hex(0x2B2000) : .white
        Self.texto(String(a.titulo.drop(while: { !$0.isNumber && $0 != "R" })), CGRect(x: 24, y: 30, width: W - 48, height: 70), 50, cor, peso: .heavy, alinhar: .center)
        Self.texto(a.corpo, CGRect(x: 24, y: 120, width: W - 48, height: H - 140), 34, cor, peso: .semibold, alinhar: .center, linhas: true)
    }

    /// O card da oferta: faixa do veredito com o mascote, valor, lucro e os números coloridos.
    private func cartao(_ a: Armazem.Aviso, _ g: CGContext) {
        let d = a.dados, W = tamanho.width, H = tamanho.height
        func n(_ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
        func b(_ k: String) -> Bool { (d[k] as? Bool) ?? true }
        func t(_ k: String) -> String { d[k] as? String ?? "" }
        UIColor.white.setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))

        // Faixa
        let altF: CGFloat = 112
        Self.faixa(a.veredito).setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: altF))
        let corF: UIColor = a.veredito == "MEDIA" ? Self.hex(0x2B2000) : .white
        let app = t("app")
        let (fundoSelo, frenteSelo, nomeSelo): (UIColor, UIColor, String) =
            app == "99" ? (Self.hex(0xFFD400), .black, "99") : app == "uber" ? (.black, .white, "Uber") : (Self.roxo, .white, "R$")
        let selo = CGRect(x: 22, y: 34, width: nomeSelo == "Uber" ? 104 : 70, height: 46)
        fundoSelo.setFill(); UIBezierPath(roundedRect: selo, cornerRadius: 23).fill()
        Self.texto(nomeSelo, selo.offsetBy(dx: 0, dy: 7), 26, frenteSelo, peso: .bold, alinhar: .center)
        let xT = selo.maxX + 18
        let rotulo = a.veredito == "BOA" ? "BOA" : a.veredito == "MEDIA" ? "MÉDIA" : "RUIM"
        let sub = a.veredito == "BOA" ? "Pode aceitar" : a.veredito == "MEDIA" ? "Pense antes" : "Melhor passar"
        Self.texto(rotulo, CGRect(x: xT, y: 10, width: 360, height: 62), 52, corF, peso: .heavy)
        Self.texto(sub, CGRect(x: xT, y: 68, width: 360, height: 34), 26, corF, peso: .bold)

        var y = altF
        // Região (cor própria, fora do semáforo)
        if let r = d["regiao"] as? [String: Any] {
            let evitar = (r["tipo"] as? String) == "evitar"
            (evitar ? Self.hex(0x1D4ED8) : Self.hex(0x0E7490)).setFill()
            UIRectFill(CGRect(x: 0, y: y, width: W, height: 52))
            let lugar = (r["onde"] as? String) == "destino" ? "Destino" : "Embarque"
            Self.texto("📍 \(lugar): \(r["bairro"] as? String ?? "") · \(evitar ? "você evita" : "você prefere")",
                       CGRect(x: 22, y: y + 9, width: W - 44, height: 40), 28, .white, peso: .bold)
            y += 52
        }

        // Mascote saindo por cima da faixa
        let nomeM = (d["regiao"] as? [String: Any]).map { ($0["tipo"] as? String) == "evitar" ? "dormindo" : "festa" }
            ?? (a.veredito == "BOA" ? "festa" : a.veredito == "MEDIA" ? "lupa" : "susto")
        if let m = Self.mascote(nomeM) {
            let h: CGFloat = altF + 8, w = h * m.size.width / max(m.size.height, 1)
            m.draw(in: CGRect(x: W - w - 14, y: 0, width: w, height: h))
        }

        // Valor e lucro
        y += 14
        Self.texto("R$ " + Self.br(n("valor")), CGRect(x: 22, y: y, width: 330, height: 74), 64, Self.chumbo, peso: .heavy)
        if b("mostrarLucro") {
            let l = "Lucro R$ " + Self.br(n("lucro")) + (b("mostrarLucroPct") ? " · " + Self.br(n("lucroPct") * 100, 0) + "%" : "")
            Self.texto(l, CGRect(x: 340, y: y + 26, width: W - 362, height: 40), 30, Self.corNum(t("corLucro")), peso: .bold, alinhar: .right)
        }
        y += 76
        let resumo = Self.br(n("km"), 1) + " km · " + String(Int(n("min"))) + " min no total" + (t("categoria").isEmpty ? "" : " · " + t("categoria"))
        Self.texto(resumo, CGRect(x: 22, y: y, width: W - 44, height: 34), 25, Self.cinza)
        y += 44

        // Números, cada um com a sua cor
        var cols: [(String, String, String)] = []
        if b("mostrarKm") { cols.append(("R$ por km", Self.br(n("porKm")), t("corKm"))) }
        if b("mostrarHora") { cols.append(("R$ por hora", Self.br(n("porHora"), 0), t("corHora"))) }
        if b("mostrarLucroPct") { cols.append(("Lucro", Self.br(n("lucroPct") * 100, 0) + "%", t("corLucro"))) }
        if !cols.isEmpty {
            let largura = (W - 44) / CGFloat(cols.count)
            for (i, c) in cols.enumerated() {
                let x = 22 + CGFloat(i) * largura
                Self.ponto(c.2).setFill(); UIBezierPath(roundedRect: CGRect(x: x, y: y + 6, width: 8, height: 60), cornerRadius: 4).fill()
                Self.texto(c.0, CGRect(x: x + 20, y: y, width: largura - 24, height: 30), 22, Self.cinza)
                Self.texto(c.1, CGRect(x: x + 20, y: y + 26, width: largura - 24, height: 46), 38, Self.corNum(c.2), peso: .heavy)
            }
            y += 84
        }

        // Frase do Bizu
        if !t("frase").isEmpty, y < H - 40 {
            let caixa = CGRect(x: 18, y: y, width: W - 36, height: H - y - 14)
            Self.caixa.setFill(); UIBezierPath(roundedRect: caixa, cornerRadius: 14).fill()
            Self.texto(t("frase"), caixa.insetBy(dx: 14, dy: 8), 24, Self.chumbo, peso: .semibold, linhas: true)
        }
        _ = g
    }

    private func enfileirar(_ img: UIImage) {
        guard let buf = Self.pixels(img), let amostra = Self.amostra(buf) else { return }
        let camada = vista.camada
        if camada.status == .failed { camada.flush() }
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
