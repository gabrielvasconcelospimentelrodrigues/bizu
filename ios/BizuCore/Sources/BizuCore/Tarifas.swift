import Foundation

/// Quanto cada categoria costuma pagar por uma viagem. Port do Tarifas.kt:
/// normal = máximo(mínimo, base + porKm × km + porMin × min).
public struct Tarifa: Equatable {
    public var base: Double, porKm: Double, porMin: Double, minimo: Double
    public var ofertas = 0, manual = false
    public func normal(km: Double, min: Int) -> Double { max(minimo, base + porKm * km + porMin * Double(min)) }
}

public enum Tarifas {
    public static let minOfertas = 12
    static let janelaMs: Int64 = 60 * 24 * 3_600_000

    public struct Ponto { public var km: Double, min: Int, valor: Double }

    /// Linha do histórico: momento;valor;km;min;veredito;app;status;valorPago;categoria;kmViagem;minViagem;adicional
    public static func pontos(_ historico: String, agora: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> [String: [Ponto]] {
        var r: [String: [Ponto]] = [:]
        for l in historico.split(separator: "\n", omittingEmptySubsequences: false) {
            let p = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            func campo(_ i: Int) -> String? { i < p.count ? p[i] : nil }
            guard let ts = campo(0).flatMap({ Int64($0) }), agora - ts <= janelaMs,
                  let cat = campo(8), !cat.trimmingCharacters(in: .whitespaces).isEmpty,
                  let km = campo(9).flatMap({ Double($0) }), let min = campo(10).flatMap({ Int($0) }),
                  let valor = campo(1).flatMap({ Double($0) }) else { continue }
            let adic = campo(11).flatMap { Double($0) } ?? 0
            if km <= 0 || valor - adic <= 0 { continue }
            r["\(p[5]):\(cat)", default: []].append(Ponto(km: km, min: min, valor: valor - adic))
        }
        return r.mapValues { Array($0.suffix(400)) }
    }

    public static func aprender(_ historico: String, agora: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> [String: Tarifa] {
        var r: [String: Tarifa] = [:]
        for (k, v) in pontos(historico, agora: agora) { if let t = ajustar(v) { r[k] = t } }
        return r
    }

    /// Mínimo = o menor valor que se repete; o resto entra numa regressão valor = base + a·km + b·min
    /// (coeficiente negativo não faz sentido: cai para um modelo mais simples).
    public static func ajustar(_ pts: [Ponto]) -> Tarifa? {
        if pts.count < minOfertas { return nil }
        var contagem: [Int64: Int] = [:]
        for p in pts { contagem[Int64((p.valor * 100).rounded()), default: 0] += 1 }
        let mediana = pts.map { $0.valor }.sorted()[pts.count / 2]
        let minimo = contagem.filter { $0.value >= 2 && Double($0.key) / 100 <= mediana }.keys.min().map { Double($0) / 100 } ?? 0
        let filtrados = pts.filter { $0.valor > minimo + 0.30 }
        let acima = filtrados.isEmpty ? pts : filtrados

        func ok(_ c: [Double]?) -> [Double]? { (c != nil && c!.allSatisfy { $0 >= 0 }) ? c : nil }
        let y = acima.map { $0.valor }
        if let c = ok(minimosQuadrados(acima.map { [1, $0.km, Double($0.min)] }, y)) {
            return Tarifa(base: c[0], porKm: c[1], porMin: c[2], minimo: minimo, ofertas: pts.count)
        }
        if let c = ok(minimosQuadrados(acima.map { [$0.km, Double($0.min)] }, y)) {
            return Tarifa(base: 0, porKm: c[0], porMin: c[1], minimo: minimo, ofertas: pts.count)
        }
        if let c = ok(minimosQuadrados(acima.map { [1, $0.km] }, y)) {
            return Tarifa(base: c[0], porKm: c[1], porMin: 0, minimo: minimo, ofertas: pts.count)
        }
        let porKm = acima.map { $0.valor / $0.km }.sorted()[acima.count / 2]
        return Tarifa(base: 0, porKm: porKm, porMin: 0, minimo: minimo, ofertas: pts.count)
    }

    /// Mínimos quadrados pelas equações normais. nil se não tiver solução.
    static func minimosQuadrados(_ x: [[Double]], _ y: [Double]) -> [Double]? {
        guard let n = x.first?.count, x.count >= n + 2 else { return nil }
        var m = [[Double]](repeating: [Double](repeating: 0, count: n + 1), count: n)
        for i in 0..<n { for j in 0...n {
            m[i][j] = x.indices.reduce(0.0) { $0 + x[$1][i] * (j < n ? x[$1][j] : y[$1]) }
        } }
        for c in 0..<n {
            let piv = (c..<n).max { abs(m[$0][c]) < abs(m[$1][c]) }!
            if abs(m[piv][c]) < 1e-9 { return nil }
            m.swapAt(c, piv)
            for r in 0..<n where r != c {
                let f = m[r][c] / m[c][c]
                for j in c...n { m[r][j] -= f * m[c][j] }
            }
        }
        return (0..<n).map { m[$0][n] / m[$0][$0] }
    }

    /// Tarifas digitadas em Ajustes: {"uber:Comfort":{"base":..,"km":..,"min":..,"minimo":..}}
    public static func manuais(_ c: Criterios) -> [String: Tarifa] {
        guard let d = c.tarifasManuais.data(using: .utf8),
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return [:] }
        var r: [String: Tarifa] = [:]
        for (k, v) in j {
            guard let t = v as? [String: Any] else { continue }
            func n(_ k: String) -> Double { (t[k] as? NSNumber)?.doubleValue ?? 0 }
            if n("km") <= 0 { continue }
            r[k] = Tarifa(base: n("base"), porKm: n("km"), porMin: n("min"), minimo: n("minimo"), ofertas: 0, manual: true)
        }
        return r
    }

    /// Tarifa que vale para a categoria: a digitada, senão a aprendida.
    public static func daCategoria(_ c: Criterios, _ aprendidas: [String: Tarifa], app: String, categoria: String?) -> Tarifa? {
        guard let cat = categoria else { return nil }
        let k = "\(app):\(cat)"
        return manuais(c)[k] ?? aprendidas[k]
    }
}

/// Modo meta: "faltam 37 corridas para liberar o Comfort".
public enum Meta {
    public struct Progresso {
        public var feitas: Int, total: Int, custo: Double, custoHoje: Double
        public var faltam: Int { max(total - feitas, 0) }
        public var pct: Double { total > 0 ? min(Double(feitas) / Double(total), 1) : 0 }
    }

    public static func progresso(_ historico: String, _ c: Criterios, agora: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Progresso? {
        if !c.metaAtiva || c.metaTotal <= 0 { return nil }
        let hoje = BizuDiz.inicioDoDia(agora)
        var n = 0; var custo = 0.0; var custoHoje = 0.0
        for l in historico.split(separator: "\n", omittingEmptySubsequences: false) {
            let p = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            guard let ts = p.first.flatMap({ Int64($0) }), ts >= c.metaInicio, p.count > 6, p[6] == "aceita" else { continue }
            let app = p.count > 5 ? p[5] : ""
            if c.metaApp != "todas" && app != c.metaApp { continue }
            n += 1
            guard let valor = (p.count > 7 ? Double(p[7]) : nil) ?? (p.count > 1 ? Double(p[1]) : nil) else { continue }
            let lucro = valor - (p.count > 2 ? (Double(p[2]) ?? 0) : 0) * c.custoPorKm
            if lucro < 0 { custo -= lucro; if ts >= hoje { custoHoje -= lucro } }
        }
        return Progresso(feitas: c.metaFeitas + n, total: c.metaTotal, custo: custo, custoHoje: custoHoje)
    }

    public static func contaPara(_ c: Criterios, app: String) -> Bool { c.metaAtiva && (c.metaApp == "todas" || c.metaApp == app) }
}
