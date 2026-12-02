import SwiftUI
import WebKit
import ReplayKit
import BizuCore

/// Mostra a mesma interface do Android (pasta www) num WKWebView e liga a ponte `window.Android`.
struct WebHost: UIViewRepresentable {
    func makeCoordinator() -> Ponte { Ponte() }

    func makeUIView(context: Context) -> WKWebView {
        let p = context.coordinator
        let conf = WKWebViewConfiguration()
        conf.userContentController.add(p, name: "bizu")
        conf.userContentController.addUserScript(WKUserScript(source: p.scriptInicial(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: conf)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.05, green: 0.07, blue: 0.06, alpha: 1)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        if #available(iOS 16.4, *) { web.isInspectable = true }
        p.web = web
        if let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "www") {
            web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        }
        return web
    }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

/// Equivale ao `Ponte` do MainActivity.kt. No Android as chamadas são síncronas; aqui o JS lê de um
/// cache (`window.__bizu`) que o app preenche antes da página e atualiza a cada poucos segundos,
/// e as escritas viram mensagens para o app.
final class Ponte: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    private let arm = Armazem.compartilhado
    private var relogio: Timer?
    private let loginApple = LoginApple()
    private var ouvinte: Task<Void, Never>?

    override init() {
        super.init()
        NotificationCenter.default.addObserver(forName: .bizuAtualizar, object: nil, queue: .main) { [weak self] _ in self?.empurrar() }
        ouvinte = Assinatura.ouvirAtualizacoes()
        relogio = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.empurrar() }
    }

    /// Foto do estado que o JS lê de forma síncrona.
    private func estado() -> [String: Any] {
        [
            "criterios": arm.criteriosJson, "historico": arm.historico(), "mensagens": arm.mensagensJson,
            "tarifas": arm.tarifasAprendidasJson(), "ofertas": arm.ofertasPorCategoriaJson(),
            "estado": arm.estadoServico, "pausado": arm.pausado,
        ]
    }

    func scriptInicial() -> String {
        let json = Armazem.json(estado())
        return "window.__bizu = \(json);\n" + Self.shim
    }

    func empurrar() {
        web?.evaluateJavaScript("window.__bizu=\(Armazem.json(estado()));typeof atualizarStatus==='function'&&atualizarStatus()", completionHandler: nil)
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any], let acao = d["a"] as? String else { return }
        switch acao {
        case "salvarCriterios": arm.criteriosJson = d["v"] as? String ?? "{}"
        case "salvarMensagens": arm.mensagensJson = d["v"] as? String ?? "[]"
        case "registrarManual":
            arm.registrar(valor: (d["valor"] as? NSNumber)?.doubleValue ?? 0, km: (d["km"] as? NSNumber)?.doubleValue ?? 0,
                          min: (d["min"] as? NSNumber)?.intValue ?? 0, veredito: d["veredito"] as? String ?? "MEDIA", app: "manual")
        case "limparHistorico": arm.limparHistorico()
        case "pausar": arm.pausar(d["v"] as? Bool ?? false)
        case "copiarTexto": UIPasteboard.general.string = d["v"] as? String
        case "pedirNotificacoes":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        case "iniciarGravacao": mostrarSeletorDeGravacao()
        case "abrirAjustes":
            if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
        case "exportar": exportar(nome: d["nome"] as? String ?? "bizu.csv", conteudo: d["v"] as? String ?? "")
        case "entrarComApple":
            loginApple.entrar { [weak self] token, nome, erro in
                self?.chamar("bizuLoginApple", token.isEmpty ? NSNull() : token, nome, erro.isEmpty ? NSNull() : erro)
            }
        case "iniciarAssinatura":
            let plano = d["plano"] as? String ?? "mensal"
            Task { let r = await Assinatura.comprar(plano: plano); chamar("bizuAssinaturaResultado", r.estado, r.plano, r.transacao.isEmpty ? NSNull() : r.transacao) }
        case "restaurarCompra":
            Task { let r = await Assinatura.restaurar(); chamar("bizuAssinaturaResultado", r.estado, r.plano.isEmpty ? NSNull() : r.plano, r.transacao.isEmpty ? NSNull() : r.transacao) }
        case "abrirAssinaturasApple": Task { await Assinatura.gerenciar() }
        default: break
        }
        empurrar()
    }

    /// Abre o seletor de transmissão do iOS já apontado para a extensão do Bizu.
    private func mostrarSeletorDeGravacao() {
        let seletor = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 44, height: 44))
        seletor.preferredExtension = Bundle.main.bundleIdentifier.map { $0 + ".broadcast" }
        seletor.showsMicrophoneButton = false
        seletor.isHidden = true
        web?.addSubview(seletor)
        // o seletor é um botão: tocar nele abre a folha "Iniciar transmissão"
        (seletor.subviews.compactMap { $0 as? UIButton }.first)?.sendActions(for: .allTouchEvents)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { seletor.removeFromSuperview() }
    }

    /// Chama uma função global do JS com argumentos seguros (texto, nulo...).
    private func chamar(_ funcao: String, _ args: Any...) {
        let lista = args.map { a -> String in
            (try? JSONSerialization.data(withJSONObject: a, options: [.fragmentsAllowed])).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
        }.joined(separator: ",")
        DispatchQueue.main.async { self.web?.evaluateJavaScript("typeof \(funcao)==='function'&&\(funcao)(\(lista))", completionHandler: nil) }
    }

    private func exportar(nome: String, conteudo: String) {
        let nomeSeguro = nome.replacingOccurrences(of: "/", with: "_")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(nomeSeguro)
        try? conteudo.write(to: url, atomically: true, encoding: .utf8)
        let folha = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?
            .rootViewController?.present(folha, animated: true)
    }

    /// `window.Android` para o iPhone: mesmos nomes do Android; o que o iPhone não faz devolve um valor neutro.
    static let shim = #"""
    (function () {
      const S = () => window.__bizu || {};
      const envia = (a, extra) => { try { window.webkit.messageHandlers.bizu.postMessage(Object.assign({ a }, extra || {})); } catch (e) {} };
      window.BIZU_PLATAFORMA = "ios";
      window.Android = {
        // leitura (cache preenchido pelo app)
        getCriterios: () => S().criterios || "{}",
        getHistorico: () => S().historico || "",
        getMensagens: () => S().mensagens || "[]",
        tarifasAprendidas: () => S().tarifas || "{}",
        ofertasPorCategoria: () => S().ofertas || "{}",
        bairrosVistos: () => "{}",
        estadoServico: () => S().estado || "off",
        pausado: () => !!S().pausado,
        // escrita
        salvarCriterios: (v) => { S().criterios = v; envia("salvarCriterios", { v }); },
        salvarMensagens: (v) => { S().mensagens = v; envia("salvarMensagens", { v }); },
        registrarManual: (valor, km, min, veredito) => envia("registrarManual", { valor, km, min, veredito }),
        limparHistorico: () => { S().historico = ""; envia("limparHistorico"); },
        pausar: (v) => { S().pausado = !!v; envia("pausar", { v: !!v }); },
        copiarTexto: (v) => envia("copiarTexto", { v }),
        pedirNotificacoes: () => envia("pedirNotificacoes"),
        exportarCsv: (nome, v) => { envia("exportar", { nome, v }); return "Escolha onde salvar"; },
        // "Ligar a leitura" no iPhone = iniciar a gravação de tela do Bizu
        abrirAcessibilidade: () => envia("iniciarGravacao"),
        // O iPhone não tem estas coisas do Android
        ehXiaomi: () => false, bateriaLiberada: () => true, liberarBateria: () => {},
        abrirInicioAutomatico: () => {}, abrirPermissoesXiaomi: () => {},
        notificacaoMensagensLigada: () => false, ligarNotificacaoMensagens: () => {},
        verExemploRegiao: () => true, verExemploCartao: () => true,
        diagnosticoKb: () => 0, enviarDiagnostico: () => {}, limparDiagnostico: () => {},
        listaCapturas: () => "[]", capturaBase64: () => "",
        salvarBackup: () => {}, restaurarBackup: () => {},
        // conta e assinatura (StoreKit e Sign in with Apple)
        loginGoogleDisponivel: () => false,   // no iPhone: Apple + e-mail (o Google entra se o SDK for adicionado)
        entrarComGoogle: () => envia("entrarComGoogle"),
        entrarComApple: () => envia("entrarComApple"),
        iniciarAssinatura: (plano, dias, cupom) => envia("iniciarAssinatura", { plano, dias, cupom }),
        restaurarCompra: () => envia("restaurarCompra"),
        abrirAssinaturasPlay: () => envia("abrirAssinaturasApple"),
      };
    })();
    """#
}
