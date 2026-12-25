import SwiftUI
import WebKit
import ReplayKit
import StoreKit
import BizuCore

/// Mostra a mesma interface do Android (pasta www) num WKWebView e liga a ponte `window.Android`.
struct WebHost: UIViewRepresentable {
    func makeCoordinator() -> Ponte { Ponte() }

    func makeUIView(context: Context) -> UIView {
        let p = context.coordinator
        let conf = WKWebViewConfiguration()
        conf.setURLSchemeHandler(Prints(), forURLScheme: "bizu-print")   // <img src="bizu-print://p/<momento>">
        conf.userContentController.add(p, name: "bizu")
        conf.userContentController.addUserScript(WKUserScript(source: p.scriptInicial(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: conf)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.05, green: 0.07, blue: 0.06, alpha: 1)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        if #available(iOS 16.4, *) { web.isInspectable = true }
        p.web = web
        web.navigationDelegate = p; web.uiDelegate = p
        // O XcodeGen copia a pasta web/app com o nome real ("app"); "www" fica como reserva
        if let index = ["app", "www"].lazy.compactMap({ Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: $0) }).first {
            web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        }
        // A janela flutuante fica atrás da interface (precisa estar na tela para o iPhone aceitar)
        let caixa = UIView()
        let janela = JanelaFlutuante.shared.vista
        for v in [janela, web] {
            v.translatesAutoresizingMaskIntoConstraints = false
            caixa.addSubview(v)
            NSLayoutConstraint.activate([v.leadingAnchor.constraint(equalTo: caixa.leadingAnchor), v.trailingAnchor.constraint(equalTo: caixa.trailingAnchor),
                                         v.topAnchor.constraint(equalTo: caixa.topAnchor), v.bottomAnchor.constraint(equalTo: caixa.bottomAnchor)])
        }
        DispatchQueue.main.async { JanelaFlutuante.shared.preparar() }
        return caixa
    }
    func updateUIView(_ v: UIView, context: Context) {}
}

/// Links de fora (termos, privacidade, WhatsApp...) abrem no Safari / no app certo, não dentro do Bizu.
extension Ponte: WKNavigationDelegate, WKUIDelegate {
    private func externo(_ u: URL?) -> Bool {
        guard let u, let esq = u.scheme?.lowercased(), esq != "file", esq != "bizu-print", esq != "about" else { return false }
        UIApplication.shared.open(u); return true
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(a.targetFrame?.isMainFrame == true && externo(a.request.url) ? .cancel : .allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        _ = externo(a.request.url); return nil   // target=_blank / window.open
    }
    // alert()/confirm() do JavaScript viram alertas do iPhone (sem isso o confirm responde "não" sozinho)
    private func topo(_ w: WKWebView) -> UIViewController? {
        var vc = w.window?.rootViewController; while let p = vc?.presentedViewController { vc = p }; return vc
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard let vc = topo(w) else { return completionHandler() }
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() }); vc.present(a, animated: true)
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let vc = topo(w) else { return completionHandler(false) }
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "Sim", style: .default) { _ in completionHandler(true) }); vc.present(a, animated: true)
    }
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
            "bairros": arm.bairrosVistosJson(), "capturas": arm.listaCapturas().joined(separator: ","), "janela": arm.janelaFlutuante,
            "diagKb": arm.diagnosticoKb(),
        ]
    }

    func scriptInicial() -> String {
        let json = Armazem.json(estado())
        return "window.__bizu = \(json);\n" + Self.shim
    }

    func empurrar() {
        if let c = arm.cidade { BairrosDoMapa.baixarSePrecisar(cidade: c, arm) }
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
        case "marcarDesfecho":
            if let m = Int64(d["ts"] as? String ?? ""), let st = d["status"] as? String { arm.marcar(momento: m, status: st) }
        case "enviarDiagnostico": exportar(nome: "bizu-diagnostico.txt", conteudo: arm.diagnosticoTexto())
        case "limparDiagnostico": arm.limparDiagnostico()
        case "definirCidade":
            arm.definirCidade(d["v"] as? String ?? "")
            if let c = arm.cidade { BairrosDoMapa.baixarSePrecisar(cidade: c, arm) }
        case "pausar": arm.pausar(d["v"] as? Bool ?? false)
        case "estadoAssinatura": Comunicados.guardarEstado(d["v"] as? String ?? "nenhuma"); Comunicados.verificar(agora: true)
        case "copiarTexto": UIPasteboard.general.string = d["v"] as? String
        case "pedirNotificacoes":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        case "iniciarGravacao": mostrarSeletorDeGravacao()
        case "janela": JanelaFlutuante.shared.ligar(d["v"] as? Bool ?? true)
        case "abrirJanela": JanelaFlutuante.shared.abrir()
        case "exemplo": notificacaoDeExemplo(d["tipo"] as? String ?? "cartao")
        case "abrirAjustes":
            if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
        case "exportar": exportar(nome: d["nome"] as? String ?? "bizu.csv", conteudo: d["v"] as? String ?? "")
        case "entrarComApple":
            loginApple.entrar { [weak self] token, nome, erro in
                self?.chamar("bizuLoginApple", nulo(token), nome, nulo(erro))
            }
        case "iniciarAssinatura":
            let plano = d["plano"] as? String ?? "mensal"
            Task { let r = await Assinatura.comprar(plano: plano); chamar("bizuAssinaturaResultado", r.estado, r.plano, nulo(r.transacao)) }
        case "pedirPrecos":
            Task { let j = await Assinatura.precos(); DispatchQueue.main.async { self.web?.evaluateJavaScript("typeof bizuPrecosLoja==='function'&&bizuPrecosLoja(\(j))", completionHandler: nil) } }
        case "restaurarCompra":
            Task { let r = await Assinatura.restaurar(); chamar("bizuAssinaturaResultado", r.estado, nulo(r.plano), nulo(r.transacao)) }
        case "abrirAssinaturasApple": Task { await Assinatura.gerenciar() }
        case "pedirAvaliacao":   // nota na App Store (janela oficial; a Apple decide se mostra)
            if let cena = UIApplication.shared.connectedScenes.first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene {
                SKStoreReviewController.requestReview(in: cena)
            }
        default: break
        }
        empurrar()
    }

    /// Notificação de teste igual à de uma oferta boa (pede a permissão antes, se ainda não pediu).
    private func notificacaoDeExemplo(_ tipo: String) {
        let centro = UNUserNotificationCenter.current()
        centro.requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] ok, _ in
            guard ok else {
                self?.chamar("aviso", "Libere as notificações do Bizu em Ajustes → Bizu → Notificações"); return
            }
            let n = UNMutableNotificationContent()
            n.title = "🟢 R$ 18,50 · 2,31 por km (exemplo)"
            n.body = tipo == "regiao" ? "📍 Destino num bairro que você marcou\nLucro ~R$ 12,10" : "Vale a pena! Corrida boa e perto.\nLucro ~R$ 12,10"
            n.sound = .default
            centro.add(UNNotificationRequest(identifier: "exemplo", content: n, trigger: nil))
            // A fala do exemplo segue os seus ajustes de voz (desligada = não fala)
            let arm = Armazem.compartilhado, c = arm.criterios()
            let o = RideOffer(valor: 18.5, kmBusca: 1.4, minBusca: 4, kmViagem: 6.8, minViagem: 14, destino: "Centro", categoria: "UberX")
            let av = RideEvaluator.avaliar(o, c)
            let fala = FraseVoz.deveFalar(av, c) ? "Exemplo do Bizu. " + FraseVoz.montar(o, av, c, bairroDestino: "Centro") : ""
            arm.salvarUltimoAviso(titulo: n.title, corpo: n.body, veredito: "BOA", fala: fala, dados: Ponte.dadosDeExemplo(tipo))
            DispatchQueue.main.async { JanelaFlutuante.shared.abrir() }
        }
    }

    /// Oferta de mentira para os botões "ver exemplo" (mesmo formato que a extensão grava).
    static func dadosDeExemplo(_ tipo: String) -> [String: Any] {
        var d: [String: Any] = ["app": "uber", "valor": 18.5, "km": 8.2, "min": 18, "porKm": 2.26, "porHora": 61.7,
                                "lucro": 12.1, "lucroPct": 0.65, "corKm": "BOA", "corHora": "BOA", "corLucro": "BOA",
                                "categoria": "UberX", "frase": "Exemplo: corrida boa e perto. Pode ir sem medo!",
                                "nota": 4.92, "combustivel": 4.1, "outros": 2.3, "lucroHoje": 48.0]
        if tipo == "regiao" { d["regiao"] = ["tipo": "evitar", "onde": "destino", "bairro": "Centro"] }
        return d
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
        bairrosVistos: () => S().bairros || "{}",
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
        // exemplos: no iPhone viram uma notificação de teste (não há balão por cima de outros apps)
        verExemploRegiao: () => { envia("exemplo", { tipo: "regiao" }); return true; },
        verExemploCartao: () => { envia("exemplo", { tipo: "cartao" }); return true; },
        verExemploBarra: () => { envia("exemplo", { tipo: "barra" }); return true; },
        // janela flutuante (picture-in-picture) sobre a Uber/99
        janelaFlutuante: () => S().janela !== false,
        ligarJanela: (v) => { S().janela = !!v; envia("janela", { v: !!v }); },
        abrirJanela: () => envia("abrirJanela"),
        pedirAvaliacao: () => envia("pedirAvaliacao"),
        // diário do que foi lido na tela (para calibrar a leitura no iPhone)
        diagnosticoKb: () => S().diagKb || 0,
        enviarDiagnostico: () => envia("enviarDiagnostico"),
        limparDiagnostico: () => { S().diagKb = 0; envia("limparDiagnostico"); },
        // no iPhone a leitura não vê o toque em "Aceitar": o motorista corrige no histórico
        definirCidade: (v) => envia("definirCidade", { v: String(v || "") }),
        marcarDesfecho: (ts, status) => envia("marcarDesfecho", { ts: String(ts), status }),
        listaCapturas: () => S().capturas || "",
        capturaBase64: (m) => (String(S().capturas || "").split(",").includes(String(m)) ? "bizu-print://p/" + String(m).replace(/\D/g, "") : ""),
        salvarBackup: () => {}, restaurarBackup: () => {},
        // conta e assinatura (StoreKit e Sign in with Apple)
        loginGoogleDisponivel: () => false,   // no iPhone: Apple + e-mail (o Google entra se o SDK for adicionado)
        entrarComGoogle: () => envia("entrarComGoogle"),
        entrarComApple: () => envia("entrarComApple"),
        iniciarAssinatura: (plano, dias, cupom) => envia("iniciarAssinatura", { plano, dias, cupom }),
        restaurarCompra: () => envia("restaurarCompra"),
        pedirPrecos: () => envia("pedirPrecos"),
        abrirAssinaturasPlay: () => envia("abrirAssinaturasApple"),
        guardarEstadoAssinatura: (v) => envia("estadoAssinatura", { v }),
      };
    })();
    """#
}

/// Texto vazio vira `null` no JavaScript.
private func nulo(_ s: String) -> Any { s.isEmpty ? NSNull() : s }

/// Abre os prints das ofertas (pasta do App Group) para a tela do histórico.
final class Prints: NSObject, WKURLSchemeHandler {
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        guard let u = t.request.url, let dados = Armazem.compartilhado.captura(u.lastPathComponent) else {
            t.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        t.didReceive(URLResponse(url: u, mimeType: "image/jpeg", expectedContentLength: dados.count, textEncodingName: nil))
        t.didReceive(dados)
        t.didFinish()
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}

/// Todos os bairros da cidade, do mapa (OpenStreetMap), uma vez por cidade (igual ao Regioes.kt do Android):
/// retângulo da cidade pelo Nominatim, depois os bairros dentro dele pelo Overpass (com servidor reserva).
enum BairrosDoMapa {
    private static var baixando = Set<String>()
    private static var tentouEm: [String: Date] = [:]
    private static let servidores = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]

    static func baixarSePrecisar(cidade: String, _ arm: Armazem) {
        let k = Regioes.normalizar(cidade)
        guard arm.precisaBaixarBairros(cidade: cidade), !baixando.contains(k),
              Date().timeIntervalSince(tentouEm[k] ?? .distantPast) > 3600 else { return }   // falhou: tenta de novo em 1 hora
        baixando.insert(k); tentouEm[k] = Date()
        Task {
            if let nomes = try? await buscar(cidade), !nomes.isEmpty { arm.salvarBairrosDoMapa(cidade: cidade, nomes) }
            await MainActor.run { _ = baixando.remove(k) }
        }
    }

    private static func pedir(_ url: URL, corpo: String? = nil) async throws -> Data {
        var r = URLRequest(url: url, timeoutInterval: 60)
        r.setValue("Bizu/1.0 (app pessoal de motorista)", forHTTPHeaderField: "User-Agent")
        r.setValue("pt-BR", forHTTPHeaderField: "Accept-Language")
        if let corpo { r.httpMethod = "POST"; r.httpBody = corpo.data(using: .utf8); r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type") }
        return try await URLSession.shared.data(for: r).0
    }

    private static func buscar(_ cidade: String) async throws -> [String] {
        var q = URLComponents(string: "https://nominatim.openstreetmap.org/search")!
        q.queryItems = [.init(name: "format", value: "json"), .init(name: "limit", value: "1"), .init(name: "countrycodes", value: "br"),
                        .init(name: "featureType", value: "city"), .init(name: "city", value: cidade)]
        let r = try JSONSerialization.jsonObject(with: try await pedir(q.url!)) as? [[String: Any]]
        guard let bb = r?.first?["boundingbox"] as? [String], bb.count == 4 else { return [] }
        let caixa = "(\(bb[0]),\(bb[2]),\(bb[1]),\(bb[3]))"                     // sul, oeste, norte, leste
        let filtro = #"["place"~"^(suburb|neighbourhood|quarter)$"]"# + caixa + ";"
        let consulta = "[out:json][timeout:50];(node\(filtro) way\(filtro) rel\(filtro));out tags;"
        let corpo = "data=" + (consulta.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
        for s in servidores {
            guard let d = try? await pedir(URL(string: s)!, corpo: corpo),
                  let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let el = j["elements"] as? [[String: Any]] else { continue }
            return Regioes.limparNomes(el.compactMap { ($0["tags"] as? [String: Any])?["name"] as? String }, cidade: cidade)
        }
        return []
    }
}
