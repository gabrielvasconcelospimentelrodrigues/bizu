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
    private let tamanho = CGSize(width: 720, height: 300)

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

    private func imagem(_ a: Armazem.Aviso?, lendo: Bool) -> UIImage {
        let f = UIGraphicsImageRendererFormat(); f.scale = 1
        return UIGraphicsImageRenderer(size: tamanho, format: f).image { ctx in
            let r = CGRect(origin: .zero, size: tamanho)
            let fundo: UIColor, titulo: String, corpo: String
            if let a {
                fundo = a.veredito == "BOA" ? UIColor(red: 0.09, green: 0.55, blue: 0.27, alpha: 1)
                    : a.veredito == "MEDIA" ? UIColor(red: 0.85, green: 0.6, blue: 0.05, alpha: 1)
                    : UIColor(red: 0.78, green: 0.16, blue: 0.16, alpha: 1)
                titulo = a.titulo; corpo = a.corpo
            } else {
                fundo = UIColor(red: 0.27, green: 0.12, blue: 0.62, alpha: 1)
                titulo = arm.pausado ? "Bizu pausado" : lendo ? "Bizu de olho 👀" : "Bizu: leitura desligada"
                corpo = arm.pausado ? "Toque no Bizu para voltar a ler as ofertas"
                    : lendo ? "Esperando a próxima oferta da Uber ou 99"
                    : "Central de Controle → segure Gravação de Tela → Bizu → Iniciar"
            }
            fundo.setFill(); ctx.fill(r)
            let p = NSMutableParagraphStyle(); p.alignment = .center; p.lineBreakMode = .byWordWrapping
            let t: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 54, weight: .heavy), .foregroundColor: UIColor.white, .paragraphStyle: p]
            let c: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 36, weight: .semibold), .foregroundColor: UIColor.white.withAlphaComponent(0.95), .paragraphStyle: p]
            let tituloSemEmojiDeCor = a == nil ? titulo : String(titulo.drop(while: { !$0.isNumber && $0 != "R" }))
            (tituloSemEmojiDeCor as NSString).draw(in: CGRect(x: 20, y: 22, width: tamanho.width - 40, height: 80), withAttributes: t)
            (corpo as NSString).draw(in: CGRect(x: 24, y: 112, width: tamanho.width - 48, height: tamanho.height - 124), withAttributes: c)
        }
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
