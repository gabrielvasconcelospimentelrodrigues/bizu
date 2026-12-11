import Foundation

/// Armazenamento compartilhado entre o app e a extensão de gravação de tela (App Group).
/// Equivale ao Prefs/Historico/Pausa do Android. Formato do histórico idêntico (ver Historico em Prefs.kt).
public final class Armazem {
    public static let grupo = "group.br.com.bizu.app"
    public static let compartilhado = Armazem(pasta: FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: grupo)
        ?? FileManager.default.temporaryDirectory)

    private let pasta: URL
    private let trava = NSLock()
    public init(pasta: URL) { self.pasta = pasta }

    private func url(_ n: String) -> URL { pasta.appendingPathComponent(n) }
    private func ler(_ n: String) -> String { (try? String(contentsOf: url(n), encoding: .utf8)) ?? "" }
    private func gravar(_ n: String, _ s: String) { try? s.write(to: url(n), atomically: true, encoding: .utf8) }
    private static func agora() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    // Critérios (JSON da tela de Ajustes)
    public var criteriosJson: String {
        get { trava.lock(); defer { trava.unlock() }; let s = ler("criterios.json"); return s.isEmpty ? "{}" : s }
        set { trava.lock(); defer { trava.unlock() }; gravar("criterios.json", newValue) }
    }
    public func criterios() -> Criterios {
        let j = (criteriosJson.data(using: .utf8)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        return Criterios(json: j)
    }

    // Histórico: momento;valor;km;min;veredito;app;status;valorPago;categoria;kmViagem;minViagem;adicional;bairroDestino;bairroEmbarque
    public func historico() -> String { trava.lock(); defer { trava.unlock() }; return ler("historico.csv") }

    /// Só o fim do histórico (as linhas mais recentes), sem carregar o arquivo inteiro.
    /// A extensão de gravação tem ~50 MB: ler o histórico todo a cada quadro fazia o iPhone fechar a leitura.
    public func historicoRecente(bytes: Int) -> String {
        trava.lock(); defer { trava.unlock() }
        guard let h = try? FileHandle(forReadingFrom: url("historico.csv")) else { return "" }
        defer { try? h.close() }
        let tam = (try? h.seekToEnd()) ?? 0
        let ini = tam > UInt64(bytes) ? tam - UInt64(bytes) : 0
        try? h.seek(toOffset: ini)
        let s = String(decoding: (try? h.readToEnd()) ?? Data(), as: UTF8.self)
        // começou no meio de uma linha: descarta esse pedaço
        guard ini > 0, let nl = s.firstIndex(of: "\n") else { return s }
        return String(s[s.index(after: nl)...])
    }

    @discardableResult
    public func registrar(valor: Double, km: Double, min: Int, veredito: String, app: String, extra: String = "") -> Int64 {
        trava.lock(); defer { trava.unlock() }
        let momento = Armazem.agora()
        let linha = "\(momento);\(valor);\(km);\(min);\(veredito);\(app)\(extra)\n"
        if let h = try? FileHandle(forWritingTo: url("historico.csv")) {
            h.seekToEndOfFile(); h.write(linha.data(using: .utf8)!); try? h.close()
        } else { gravar("historico.csv", linha) }
        return momento
    }

    @discardableResult
    public func registrar(_ o: RideOffer, _ a: Avaliacao, app: String, bairroDestino: String? = nil, bairroEmbarque: String? = nil) -> Int64 {
        let semPv = { (s: String?) in (s ?? "").replacingOccurrences(of: ";", with: ",") }
        let extra = ";;;\(o.categoria ?? "");\(o.kmViagem);\(o.minViagem);\(o.adicional);\(semPv(bairroDestino));\(semPv(bairroEmbarque))"
        return registrar(valor: o.valor, km: o.kmTotal, min: o.minTotal, veredito: "\(a.veredito)".uppercased(), app: app, extra: extra)
    }

    /// Marca o desfecho (7º campo): aceita | recusada | ... e, se vier, o valor que a Uber pagou (8º campo).
    public func marcar(momento: Int64, status: String, valorFinal: Double? = nil) {
        trava.lock(); defer { trava.unlock() }
        let atual = ler("historico.csv")
        guard atual.contains("\(momento);") else { return }
        let novo = atual.split(separator: "\n").filter { !$0.isEmpty }.map { l -> String in
            guard l.hasPrefix("\(momento);") else { return String(l) }
            var c = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            while c.count < 7 { c.append("") }
            c[6] = status
            if let v = valorFinal { while c.count < 8 { c.append("") }; c[7] = String(v) }
            return c.joined(separator: ";")
        }.joined(separator: "\n") + "\n"
        gravar("historico.csv", novo)
    }

    /// Junta as ofertas repetidas (a mesma oferta lida várias vezes): mesmo app, mesmo valor e menos de 2 min
    /// depois da primeira. Fica a primeira; se alguma repetida tinha desfecho (aceita, valor pago), ele passa para ela.
    /// Devolve quantas linhas saíram.
    @discardableResult
    public func removerRepetidas() -> Int {
        trava.lock(); defer { trava.unlock() }
        let linhas = ler("historico.csv").split(separator: "\n").map(String.init).filter { !$0.isEmpty }
        var ficam: [[String]] = []
        var removidas: [String] = []
        for l in linhas {
            var c = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            guard c.count > 5, let ts = Int64(c[0]), let v = Double(c[1]), c[5] != "manual" else { ficam.append(c); continue }
            if let i = ficam.lastIndex(where: { f in
                f.count > 5 && f[5] == c[5] && abs((Double(f[1]) ?? -1) - v) < 0.005 && ts - (Int64(f[0]) ?? 0) < 120_000 && ts >= (Int64(f[0]) ?? 0)
            }) {
                while ficam[i].count < 8 { ficam[i].append("") }
                while c.count < 8 { c.append("") }
                // a repetição marcava a anterior como "recusada": vale o desfecho da última leitura (aceita nunca se perde)
                if ficam[i][6] != "aceita" && !c[6].isEmpty { ficam[i][6] = c[6] }
                if ficam[i][7].isEmpty && !c[7].isEmpty { ficam[i][7] = c[7] }
                removidas.append(c[0])
            } else { ficam.append(c) }
        }
        guard !removidas.isEmpty else { return 0 }
        gravar("historico.csv", ficam.map { $0.joined(separator: ";") }.joined(separator: "\n") + "\n")
        for m in removidas { try? FileManager.default.removeItem(at: url("capturas").appendingPathComponent(m + ".jpg")) }
        return removidas.count
    }

    public func limparHistorico() {
        trava.lock(); defer { trava.unlock() }
        try? FileManager.default.removeItem(at: url("historico.csv"))
        try? FileManager.default.removeItem(at: url("capturas"))
    }

    // ===== Prints das ofertas (mesmo número da linha do histórico: <momento>.jpg) =====
    public var pastaCapturas: URL {
        let u = url("capturas"); try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true); return u
    }
    public func salvarCaptura(momento: Int64, jpeg: Data) {
        try? jpeg.write(to: pastaCapturas.appendingPathComponent("\(momento).jpg"))
        let todos = listaCapturas()
        if todos.count > 300 { todos.prefix(todos.count - 300).forEach { try? FileManager.default.removeItem(at: pastaCapturas.appendingPathComponent("\($0).jpg")) } }
    }
    /// Momentos que têm print, do mais antigo para o mais novo.
    public func listaCapturas() -> [String] {
        ((try? FileManager.default.contentsOfDirectory(atPath: pastaCapturas.path)) ?? [])
            .filter { $0.hasSuffix(".jpg") }.map { String($0.dropLast(4)) }.sorted()
    }
    public func captura(_ momento: String) -> Data? {
        let n = momento.filter(\.isNumber); if n.isEmpty { return nil }
        return try? Data(contentsOf: pastaCapturas.appendingPathComponent("\(n).jpg"))
    }

    // ===== Cidade e bairros (Ajustes → Regiões) =====
    /// Aprende a cidade pelos endereços da Uber: vale a que mais apareceu nos últimos 20.
    public func aprenderCidade(_ enderecos: String?...) {
        let novas = enderecos.compactMap { Regioes.cidadeDoEndereco($0) }
        if novas.isEmpty { return }
        trava.lock(); defer { trava.unlock() }
        let recentes = Array((ler("cidades").split(separator: "|").map(String.init) + novas).suffix(20))
        gravar("cidades", recentes.joined(separator: "|"))
    }
    /// Cidade digitada pelo motorista (Ajustes → Regiões); vale mais que a aprendida nas ofertas.
    public func definirCidade(_ nome: String) {
        trava.lock(); defer { trava.unlock() }
        let n = nome.trimmingCharacters(in: .whitespacesAndNewlines)
        gravar("cidade_fixa", n)
        if n.isEmpty { gravar("cidades", "") }   // excluir: some também a cidade aprendida pelas ofertas
    }
    public var cidade: String? {
        trava.lock(); defer { trava.unlock() }
        let fixa = ler("cidade_fixa").trimmingCharacters(in: .whitespacesAndNewlines)
        if !fixa.isEmpty { return fixa }
        return Regioes.cidadeDaMaioria(ler("cidades").split(separator: "|").map(String.init))
    }

    private func lerObjeto(_ n: String) -> [String: Any] {
        (ler(n).data(using: .utf8)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
    }

    /// Conta os bairros das ofertas, por cidade (a lista de Ajustes → Regiões se monta sozinha).
    public func registrarVistos(cidade: String?, _ enderecos: String?...) {
        guard let cidade else { return }
        trava.lock(); defer { trava.unlock() }
        var tudo = lerObjeto("bairros.json")
        let k = Regioes.normalizar(cidade)
        var j = tudo[k] as? [String: Int] ?? [:]
        var mudou = false
        for e in enderecos {
            guard let b = Regioes.bairro(e, cidade: cidade) else { continue }
            let nome = j.keys.first { Regioes.normalizar($0) == Regioes.normalizar(b) } ?? b
            j[nome, default: 0] += 1; mudou = true
        }
        if mudou { tudo[k] = j; gravar("bairros.json", Armazem.json(tudo)) }
    }

    /// Todos os bairros da cidade, baixados do mapa (OpenStreetMap) uma vez.
    public func salvarBairrosDoMapa(cidade: String, _ nomes: [String]) {
        trava.lock(); defer { trava.unlock() }
        var tudo = lerObjeto("bairros-mapa.json")
        tudo[Regioes.normalizar(cidade)] = ["em": Armazem.agora(), "nomes": nomes]
        gravar("bairros-mapa.json", Armazem.json(tudo))
    }
    /// Baixa de novo depois de 90 dias.
    public func precisaBaixarBairros(cidade: String) -> Bool {
        trava.lock(); defer { trava.unlock() }
        let m = lerObjeto("bairros-mapa.json")[Regioes.normalizar(cidade)] as? [String: Any]
        let em = (m?["em"] as? NSNumber)?.int64Value ?? 0
        return Armazem.agora() - em > 90 * 86_400_000
    }

    /// {"cidade": "Uberlândia", "bairros": [{"nome": "Tibery", "n": 12}, {"nome": "Morumbi", "n": 0, "mapa": true}]}
    public func bairrosVistosJson() -> String {
        guard let cidade else { return Armazem.json(["cidade": "", "bairros": []]) }
        trava.lock(); defer { trava.unlock() }
        let k = Regioes.normalizar(cidade)
        let j = lerObjeto("bairros.json")[k] as? [String: Int] ?? [:]
        var lista: [[String: Any]] = j.sorted { $0.value > $1.value }.map { ["nome": $0.key, "n": $0.value] }
        var vistos = Set(j.keys.map(Regioes.normalizar))
        let mapa = (lerObjeto("bairros-mapa.json")[k] as? [String: Any])?["nomes"] as? [String] ?? []
        for n in mapa where vistos.insert(Regioes.normalizar(n)).inserted { lista.append(["nome": n, "n": 0, "mapa": true]) }
        return Armazem.json(["cidade": cidade, "bairros": lista])
    }

    // Mensagens rápidas (JSON)
    public var mensagensJson: String {
        get { trava.lock(); defer { trava.unlock() }; let s = ler("mensagens.json"); return s.isEmpty ? "[]" : s }
        set { trava.lock(); defer { trava.unlock() }; gravar("mensagens.json", newValue) }
    }

    // Pausa ("Tô de folga"): até o fim do dia
    public func pausar(_ sim: Bool) {
        let fim = Calendar.current.date(bySettingHour: 23, minute: 59, second: 59, of: Date())!
        trava.lock(); defer { trava.unlock() }
        gravar("pausa", sim ? String(Int64(fim.timeIntervalSince1970 * 1000)) : "0")
    }
    public var pausado: Bool {
        trava.lock(); defer { trava.unlock() }
        return (Int64(ler("pausa").trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0) > Armazem.agora()
    }

    // Pulso da gravação de tela: a extensão grava a cada poucos segundos; o app considera "lendo" se for recente.
    // ===== Diagnóstico: o que foi lido na tela (fica só no celular; o motorista envia se quiser) =====
    private static let horaDiag: DateFormatter = { let f = DateFormatter(); f.dateFormat = "dd/MM HH:mm:ss"; return f }()
    public func diagnostico(_ msg: String) {
        trava.lock(); defer { trava.unlock() }
        let linha = Armazem.horaDiag.string(from: Date()) + " " + msg + "\n"
        let u = url("diagnostico.txt")
        if let h = try? FileHandle(forWritingTo: u) {
            h.seekToEndOfFile(); h.write(Data(linha.utf8)); try? h.close()
        } else { gravar("diagnostico.txt", linha) }
        // tamanho pelo sistema de arquivos (sem carregar o arquivo); só corta quando passa de 1 MB
        let tam = (try? FileManager.default.attributesOfItem(atPath: u.path)[.size] as? Int) ?? 0
        if tam > 1_000_000, let t = try? Data(contentsOf: u) {
            let metade = String(decoding: t.suffix(t.count / 2), as: UTF8.self)
            gravar("diagnostico.txt", metade.split(separator: "\n", maxSplits: 1).last.map(String.init) ?? "")
        }
    }
    public func diagnosticoTexto() -> String { trava.lock(); defer { trava.unlock() }; return ler("diagnostico.txt") }
    public func diagnosticoKb() -> Int {
        trava.lock(); defer { trava.unlock() }
        return ((try? FileManager.default.attributesOfItem(atPath: url("diagnostico.txt").path)[.size] as? Int) ?? 0) / 1024
    }
    public func limparDiagnostico() { trava.lock(); defer { trava.unlock() }; try? FileManager.default.removeItem(at: url("diagnostico.txt")) }

    // ===== Último aviso (a extensão grava; a janela flutuante do app mostra) =====
    public struct Aviso { public let titulo: String; public let corpo: String; public let veredito: String; public let momento: Int64; public let fala: String; public let dados: [String: Any] }

    public func salvarUltimoAviso(titulo: String, corpo: String, veredito: String, fala: String = "", dados: [String: Any] = [:]) {
        trava.lock(); defer { trava.unlock() }
        gravar("ultimo_aviso.json", Armazem.json(["titulo": titulo, "corpo": corpo, "veredito": veredito, "momento": Armazem.agora(), "fala": fala, "dados": dados]))
    }

    public func ultimoAviso() -> Aviso? {
        trava.lock(); defer { trava.unlock() }
        guard let d = ler("ultimo_aviso.json").data(using: .utf8),
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return nil }
        return Aviso(titulo: j["titulo"] as? String ?? "", corpo: j["corpo"] as? String ?? "",
                     veredito: j["veredito"] as? String ?? "", momento: (j["momento"] as? NSNumber)?.int64Value ?? 0, fala: j["fala"] as? String ?? "", dados: j["dados"] as? [String: Any] ?? [:])
    }

    /// A extensão avisa quando a oferta sai da tela (aceitou ou recusou): o app para de falar.
    public func marcarOfertaNaTela(_ sim: Bool) {
        trava.lock(); defer { trava.unlock() }
        gravar("oferta_tela", (sim ? "1;" : "0;") + String(Armazem.agora()))
    }
    /// Quando a última oferta saiu da tela (nil = ainda está na tela ou nunca teve).
    public func ofertaSaiuEm() -> Int64? {
        trava.lock(); defer { trava.unlock() }
        let p = ler("oferta_tela").split(separator: ";")
        guard p.count == 2, p[0] == "0" else { return nil }
        return Int64(p[1])
    }

    /// Janela flutuante (picture-in-picture) ligada? Padrão: sim.
    public var janelaFlutuante: Bool {
        get { trava.lock(); defer { trava.unlock() }; return ler("janela") != "0" }
        set { trava.lock(); defer { trava.unlock() }; gravar("janela", newValue ? "1" : "0") }
    }

    public func pulso() { trava.lock(); defer { trava.unlock() }; gravar("pulso", String(Armazem.agora())) }
    public func encerrarPulso() { trava.lock(); defer { trava.unlock() }; gravar("pulso", "0") }
    public var lendo: Bool {
        trava.lock(); defer { trava.unlock() }
        return Armazem.agora() - (Int64(ler("pulso").trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0) < 15_000
    }

    /// Estado para a tela, igual ao do Android: on | off.
    public var estadoServico: String { lendo ? "on" : "off" }

    /// {"uber:UberX":{"base":..,"km":..,"min":..,"minimo":..,"ofertas":..}} (mesmo formato do Tarifas.paraJson)
    public func tarifasAprendidasJson() -> String {
        var o: [String: Any] = [:]
        for (k, v) in Tarifas.aprender(historico()) {
            o[k] = ["base": v.base, "km": v.porKm, "min": v.porMin, "minimo": v.minimo, "ofertas": v.ofertas]
        }
        return Armazem.json(o)
    }
    public func ofertasPorCategoriaJson() -> String {
        Armazem.json(Tarifas.pontos(historico()).mapValues { $0.count })
    }
    public static func json(_ o: Any) -> String {
        (try? JSONSerialization.data(withJSONObject: o)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    }
}
