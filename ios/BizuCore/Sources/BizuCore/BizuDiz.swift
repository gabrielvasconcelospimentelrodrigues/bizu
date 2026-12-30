import Foundation

/// Textos e contas do cartão da corrida. Port do BizuDiz.kt (só exibição).
public enum BizuDiz {
    private static func reais(_ v: Double) -> String { "R$ " + String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") }
    private static func km(_ v: Double) -> String { String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",") + " km" }
    private static func pct(_ v: Double) -> String { String(format: "%.0f%%", v * 100) }

    /// Junta "a", "a e b", "a, b e c".
    private static func juntar(_ p: [String]) -> String {
        switch p.count {
        case 0: return ""
        case 1: return p[0]
        default: return p.dropLast().joined(separator: ", ") + " e " + p.last!
        }
    }

    private static func pesos(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios) -> [String] {
        var r: [String] = []
        if a.corKm != .boa { r.append(a.corKm == .ruim ? "o R$ por km baixo" : "o R$ por km um pouco baixo") }
        if a.corHora != .boa { r.append(a.corHora == .ruim ? "o R$ por hora baixo" : "o R$ por hora um pouco baixo") }
        if c.alertaPassageiroNovo && o.passageiroNovo { r.append("passageiro novo") }
        if let n = o.nota, n < c.notaMinima { r.append("nota " + String(format: "%.2f", n).replacingOccurrences(of: ".", with: ",") + " do passageiro") }
        if c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca { r.append("embarque a " + km(o.kmBusca)) }
        else if c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca { r.append("embarque de \(o.minBusca) min") }
        if c.alertaParadas && o.paradas > 0 { r.append(o.paradas == 1 ? "1 parada" : "\(o.paradas) paradas") }
        if (c.maxKmTotal > 0 && o.kmTotal > c.maxKmTotal) || (c.maxMinTotal > 0 && o.minTotal > c.maxMinTotal) { r.append("corrida longa") }
        if let p = a.pctNormal, c.limiteCategoria > 0, p < -Double(c.limiteCategoria) / 100 {
            r.append("paga \(pct(-p)) abaixo do normal do \(a.categoria ?? "app")")
        }
        return r
    }

    private static func maiuscula(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

    public static func frase(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios) -> String {
        let p = pesos(o, a, c)
        switch a.veredito {
        case .boa:
            var f = a.corKm == .boa && a.corHora == .boa ? "Pagou bem por km e por hora"
                : a.corKm == .boa ? "Pagou bem por km, e isso compensa o tempo" : "Pagou bem pelo tempo, e isso compensa o km"
            if o.kmBusca > 0 && o.kmBusca <= 1.5 { f += ", e o passageiro está pertinho" }
            if let x = a.pctNormal, x >= 0.10 { f += ", \(pct(x)) acima do normal do \(a.categoria ?? "app")" }
            return f + ". Pode ir."
        case .media:
            if a.corKm == .boa && a.corHora == .boa && !p.isEmpty {
                return "O valor é ok, mas \(juntar(p)) \(p.count == 1 ? "deixa" : "deixam") o lucro apertado."
            }
            let j = maiuscula(juntar(p))
            return (j.isEmpty ? "Corrida no limite" : j) + ". Pense antes."
        case .ruim:
            let custo = o.valor - a.lucroEstimado
            let longe = o.kmBusca >= 3.0 || (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca)
            if a.lucroEstimado <= 0 {
                return "Você gastaria \(reais(custo)) para ganhar \(reais(o.valor))" + (longe ? " e ainda buscaria o passageiro a \(km(o.kmBusca))" : "") + ". Melhor passar."
            }
            if c.valorMinimo > 0 && o.valor < c.valorMinimo { return "Abaixo do seu mínimo de \(reais(c.valorMinimo)). Melhor passar." }
            let j = juntar(p)
            return "Paga pouco: \(j.isEmpty ? "lucro baixo" : j). Melhor passar."
        }
    }

    /// Para onde vai o dinheiro da corrida. Prejuízo > 0 quando o custo passa do valor.
    public struct Dinheiro {
        public var combustivel: Double, outros: Double, lucro: Double
        public var prejuizo: Double { lucro < 0 ? -lucro : 0 }
    }

    public static func dinheiro(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios) -> Dinheiro {
        Dinheiro(combustivel: o.kmTotal * c.combustivelPorKm,
                 outros: o.kmTotal * (c.custoPorKm - c.combustivelPorKm),
                 lucro: a.lucroEstimado)
    }

    /// Início do dia local (meia-noite) do instante [agora], em milissegundos.
    static func inicioDoDia(_ agora: Int64) -> Int64 {
        let d = Date(timeIntervalSince1970: Double(agora) / 1000)
        return Int64(Calendar.current.startOfDay(for: d).timeIntervalSince1970 * 1000)
    }

    /// Início do turno (igual ao BizuDiz.kt e ao app.js): a oferta depois da última pausa de 4 h, no máximo 18 h atrás.
    public static func inicioTurno(_ historico: String, agora: Int64) -> Int64 {
        let meiaNoite = inicioDoDia(agora), h: Int64 = 3_600_000
        let reais = historico.split(separator: "\n").compactMap { l -> Int64? in
            let p = l.split(separator: ";", omittingEmptySubsequences: false)
            guard p.count > 5, p[5] != "manual", let ts = Int64(p[0]), ts <= agora else { return nil }
            return ts
        }.sorted()
        guard let ultima = reais.last, agora - ultima < 4 * h else { return meiaNoite }
        var i = reais.count - 1
        while i > 0 && reais[i] - reais[i - 1] < 4 * h && agora - reais[i - 1] < 18 * h { i -= 1 }
        return min(meiaNoite, reais[i])
    }

    /// Lucro líquido das corridas aceitas no turno. Histórico: momento;valor;km;min;veredito;app;status[;valorPago...]
    public static func lucroHoje(_ historico: String, _ c: Criterios, agora: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Double {
        let ini = inicioTurno(historico, agora: agora)
        var soma = 0.0
        for l in historico.split(separator: "\n", omittingEmptySubsequences: false) {
            let p = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            guard let ts = p.first.flatMap({ Int64($0) }), ts >= ini, p.count > 6, p[6] == "aceita" else { continue }
            // 8º campo = o que a Uber pagou de fato; sem ele, o valor da oferta
            guard let valor = (p.count > 7 ? Double(p[7]) : nil) ?? Double(p[1]) else { continue }
            let km = p.count > 2 ? (Double(p[2]) ?? 0) : 0
            soma += valor - km * c.custoPorKm
        }
        return soma
    }
}
