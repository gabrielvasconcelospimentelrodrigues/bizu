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
    // Com oferta: 16:9 (janela maior). Sem oferta: faixa fina 4:1 — o iPhone encolhe a janela, que fica "recolhida".
    private static let grande = CGSize(width: 640, height: 360), faixaFina = CGSize(width: 640, height: 160)
    private var tamanho = JanelaFlutuante.grande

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
        tamanho = a == nil ? Self.faixaFina : Self.grande
        let f = UIGraphicsImageRendererFormat(); f.scale = 1
        return UIGraphicsImageRenderer(size: tamanho, format: f).image { _ in
            if let a, !a.dados.isEmpty { cartao(a) } else if let a { simples(a) } else { espera(lendo: lendo) }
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

    /// Sem oferta: a logo e uma frase curta.
    private func espera(lendo: Bool) {
        let W = tamanho.width, H = tamanho.height
        Self.roxo.setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        // logo do Bizu num quadrado escuro (o mascote saiu no design novo)
        let lado = Swift.min(H - 36, 118), caixa = CGRect(x: 18, y: (H - lado) / 2, width: lado, height: lado)
        Self.hex(0x0B0B10).setFill(); UIBezierPath(roundedRect: caixa, cornerRadius: lado * 0.28).fill()
        let hLogo = lado * 0.62
        Self.desenharMascote("logo", altura: hLogo, esquerda: caixa.midX - hLogo * 452 / 560 / 2, base: caixa.midY + hLogo / 2)
        let x: CGFloat = caixa.maxX + 20, larg = W - x - 18
        let titulo = arm.pausado ? "Bizu pausado" : lendo ? "Bizu de olho 👀" : "Leitura desligada"
        let sub = arm.pausado ? "Toque no Bizu para voltar" : lendo ? "Esperando oferta da Uber ou 99" : "Ligue a gravação de tela do Bizu"
        Self.caber(titulo, CGRect(x: x, y: 14, width: larg, height: 76), max: 60, .white)
        Self.caber(sub, CGRect(x: x, y: 90, width: larg, height: 56), max: 36, .white.withAlphaComponent(0.9), peso: .semibold)
    }

    /// Aviso sem os dados do card: só título e texto, grandes.
    private func simples(_ a: Armazem.Aviso) {
        let W = tamanho.width, H = tamanho.height
        Self.faixa(a.veredito).setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        let cor: UIColor = a.veredito == "BOA" ? Self.hex(0x0B0B10) : a.veredito == "MEDIA" ? Self.hex(0x2B2000) : .white
        Self.caber(String(a.titulo.drop(while: { !$0.isNumber && $0 != "R" })), CGRect(x: 24, y: 60, width: W - 48, height: 130), max: 96, cor, alinhar: .center)
        Self.caber(a.corpo.components(separatedBy: "\n").first ?? "", CGRect(x: 24, y: 210, width: W - 48, height: 90), max: 52, cor, peso: .semibold, alinhar: .center)
    }

    /// Card da janela do iPhone: só o essencial, bem grande, na cor da corrida.
    ///  [Uber] BOA · Pode aceitar
    ///  R$ 18,50
    ///  R$ 2,26/km            Lucro R$ 12
    ///  [📍 Destino que você evita: Centro]
    private func cartao(_ a: Armazem.Aviso) {
        let d = a.dados, W = tamanho.width, H = tamanho.height
        func n(_ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
        func b(_ k: String) -> Bool { (d[k] as? Bool) ?? true }
        func t(_ k: String) -> String { d[k] as? String ?? "" }
        Self.faixa(a.veredito).setFill(); UIRectFill(CGRect(x: 0, y: 0, width: W, height: H))
        let cor: UIColor = a.veredito == "BOA" ? Self.hex(0x0B0B10) : a.veredito == "MEDIA" ? Self.hex(0x2B2000) : .white
        let corFraca = cor.withAlphaComponent(0.85)

        let regiao = d["regiao"] as? [String: Any]
        let altReg: CGFloat = regiao == nil ? 0 : 74
        // Sem mascote no cartão (fica só na marca): o valor usa a largura toda
        let largSemMascote = W - 48

        // Linha 1: selo do app + veredito
        let app = t("app")
        let (fundoSelo, frenteSelo, nomeSelo): (UIColor, UIColor, String) =
            app == "99" ? (Self.hex(0xFFD400), .black, "99") : app == "uber" ? (.black, .white, "Uber") : (Self.roxo, .white, "R$")
        let selo = CGRect(x: 24, y: 24, width: nomeSelo == "Uber" ? 112 : 76, height: 58)
        fundoSelo.setFill(); UIBezierPath(roundedRect: selo, cornerRadius: 29).fill()
        Self.caber(nomeSelo, selo, max: 34, frenteSelo, peso: .bold, alinhar: .center)
        let rotulo = a.veredito == "BOA" ? "BOA" : a.veredito == "MEDIA" ? "MÉDIA" : "RUIM"
        let xR = selo.maxX + 16
        Self.caber(rotulo, CGRect(x: xR, y: 18, width: largSemMascote - xR + 24, height: 70), max: 64, cor)

        // Linha 2: valor, enorme
        Self.caber("R$ " + Self.br(n("valor")), CGRect(x: 24, y: 94, width: largSemMascote, height: 130), max: 124, cor)

        // Linha 3: R$/km (o número que decide) e o lucro
        let yN: CGFloat = 228, altN = H - altReg - yN - 8
        let km = "R$ " + Self.br(n("porKm")) + "/km"
        let usado = Self.caber(km, CGRect(x: 24, y: yN, width: W * 0.56, height: altN), max: 70, cor, peso: .bold)
        if b("mostrarLucro") {
            let lucro = n("lucro") >= 0 ? "Lucro R$ " + Self.br(n("lucro"), 0) : "Prejuízo"
            Self.caber(lucro, CGRect(x: W * 0.56 + 30, y: yN, width: W * 0.44 - 54, height: altN), max: Swift.min(usado, 52), corFraca, peso: .bold, alinhar: .right)
        }

        // Região: faixa própria embaixo (azul = evita, turquesa = prefere)
        if let r = regiao {
            let evitar = (r["tipo"] as? String) == "evitar"
            (evitar ? Self.hex(0x1D4ED8) : Self.hex(0x0E7490)).setFill()
            UIRectFill(CGRect(x: 0, y: H - altReg, width: W, height: altReg))
            let lugar = (r["onde"] as? String) == "destino" ? "Destino" : "Embarque"
            Self.caber("📍 \(lugar) \(evitar ? "evitado" : "preferido"): \(r["bairro"] as? String ?? "")",
                       CGRect(x: 20, y: H - altReg, width: W - 40, height: altReg), max: 44, .white, peso: .bold)
        }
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
