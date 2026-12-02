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
    public func registrar(_ o: RideOffer, _ a: Avaliacao, app: String) -> Int64 {
        func limpo(_ s: String?) -> String { s?.replacingOccurrences(of: ";", with: " ").replacingOccurrences(of: "\n", with: " ") ?? "" }
        let extra = ";;;\(o.categoria ?? "");\(o.kmViagem);\(o.minViagem);\(o.adicional);;"
        _ = limpo
        return registrar(valor: o.valor, km: o.kmTotal, min: o.minTotal, veredito: "\(a.veredito)".uppercased(), app: app, extra: extra)
    }

    /// Marca o desfecho (7º campo): aceita | recusada | ...
    public func marcar(momento: Int64, status: String) {
        trava.lock(); defer { trava.unlock() }
        let atual = ler("historico.csv")
        guard atual.contains("\(momento);") else { return }
        let novo = atual.split(separator: "\n").filter { !$0.isEmpty }.map { l -> String in
            guard l.hasPrefix("\(momento);") else { return String(l) }
            var c = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            while c.count < 7 { c.append("") }
            c[6] = status
            return c.joined(separator: ";")
        }.joined(separator: "\n") + "\n"
        gravar("historico.csv", novo)
    }

    public func limparHistorico() { trava.lock(); defer { trava.unlock() }; try? FileManager.default.removeItem(at: url("historico.csv")) }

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
    static func json(_ o: Any) -> String {
        (try? JSONSerialization.data(withJSONObject: o)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    }
}
