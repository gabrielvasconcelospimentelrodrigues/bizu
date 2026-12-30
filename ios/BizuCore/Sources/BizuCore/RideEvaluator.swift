import Foundation

public struct Avaliacao {
    public var veredito: Veredito
    public var porKm: Double
    public var porHora: Double
    public var lucroEstimado: Double
    public var motivos: [String]
    public var lucroPorHora: Double
    public var lucroPct: Double
    public var corKm: Veredito
    public var corHora: Veredito
    public var corLucro: Veredito
    public var categoria: String?
    public var normal: Double?
    public var pctNormal: Double?
}

/// Port do RideEvaluator.kt: a regra de avaliação precisa ser idêntica à do Android e à do app.js.
public enum RideEvaluator {

    /// Abaixo de ruim = ruim, abaixo de bom = média, senão boa.
    public static func faixa(_ v: Double, _ ruim: Double, _ bom: Double) -> Veredito {
        v < ruim ? .ruim : (v < bom ? .media : .boa)
    }

    private static func pior(_ vs: Veredito...) -> Veredito { vs.max()! }

    /// R$/km e R$/hora juntos: um bom compensa o outro um pouco baixo (igual ao Android e ao app.js).
    public static func combinar(_ a: Veredito, _ b: Veredito) -> Veredito {
        switch a.rawValue + b.rawValue { case 0, 1: return .boa; case 2: return .media; default: return .ruim }
    }
    private static func f2(_ v: Double) -> String { String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") }
    private static func f1(_ v: Double) -> String { String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",") }

    /// [normal] = quanto a categoria costuma pagar por essa viagem; nil = não compara.
    public static func avaliar(_ o: RideOffer, _ c: Criterios, normal: Double? = nil) -> Avaliacao {
        let porKm = o.kmTotal > 0 ? o.valor / o.kmTotal : 0
        let minHora = Double(o.minTotal) + min(60, max(0, c.esperaMin))   // corrida + espera até a próxima
        let porHora = o.minTotal > 0 ? o.valor / minHora * 60 : 0
        let lucro = o.valor - o.kmTotal * c.custoPorKm
        let lucroPorHora = o.minTotal > 0 ? lucro / minHora * 60 : 0
        let lucroPct = o.valor > 0 ? lucro / o.valor : 0

        let corKm = faixa(porKm, c.kmRuim, c.kmBom)
        let corHora = faixa(porHora, c.horaRuim, c.horaBom)
        let corLucro: Veredito = lucro <= 0 ? .ruim : faixa(lucroPct, Criterios.lucroPctRuim, Criterios.lucroPctBom)

        var motivos: [String] = []
        if corKm != .boa { motivos.append("R$/km " + (corKm == .ruim ? "baixo" : "um pouco baixo")) }
        if corHora != .boa { motivos.append("R$/hora " + (corHora == .ruim ? "baixo" : "um pouco baixo")) }

        var veredito = combinar(corKm, corHora)
        func ruim(_ t: String) { veredito = .ruim; motivos.append(t) }
        func alerta(_ t: String) { veredito = pior(veredito, .media); motivos.append(t) }

        if c.valorMinimo > 0 && o.valor < c.valorMinimo { ruim("valor abaixo de R$ " + f2(c.valorMinimo)) }
        if lucro <= 0 { ruim("dá prejuízo") }
        if let n = o.nota, n < c.notaMinima { alerta("nota do passageiro " + f2(n)) }
        if c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca { alerta("embarque longe (" + f1(o.kmBusca) + " km)") }
        if c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca { alerta("embarque demorado (\(o.minBusca) min)") }
        if c.maxKmTotal > 0 && o.kmTotal > c.maxKmTotal { alerta("corrida longa (" + f1(o.kmTotal) + " km)") }
        if c.maxMinTotal > 0 && o.minTotal > c.maxMinTotal { alerta("corrida demorada (\(o.minTotal) min)") }
        if c.alertaParadas && o.paradas > 0 { alerta(o.paradas == 1 ? "tem 1 parada" : "tem \(o.paradas) paradas") }
        if c.alertaPassageiroNovo && o.passageiroNovo { alerta("passageiro novo") }

        var pct: Double? = nil
        if let n = normal, n > 0, c.compararCategoria { pct = (o.valor - n) / n }
        if let p = pct, c.limiteCategoria > 0, p < -Double(c.limiteCategoria) / 100 {
            alerta(String(format: "paga %.0f%% abaixo do normal do %@", -p * 100, o.categoria ?? "app"))
        }

        return Avaliacao(veredito: veredito, porKm: porKm, porHora: porHora, lucroEstimado: lucro, motivos: motivos,
                         lucroPorHora: lucroPorHora, lucroPct: lucroPct, corKm: corKm, corHora: corHora, corLucro: corLucro,
                         categoria: o.categoria, normal: pct != nil ? normal : nil, pctNormal: pct)
    }
}
