import Foundation

/// Aviso de região: não muda o veredito, aparece à parte (no iPhone, uma linha na notificação).
public struct AlertaRegiao: Equatable {
    public let tipo: String      // evitar | preferir
    public let onde: String      // destino | embarque
    public let bairro: String
    public init(_ tipo: String, _ onde: String, _ bairro: String) { self.tipo = tipo; self.onde = onde; self.bairro = bairro }
}

/// Regiões que o motorista evita ou prefere, por bairro e por cidade (igual ao Regioes.kt).
/// Marcações em Criterios.regioes: {"Uberlândia": {"Shopping Park": "evitar", "Centro": "preferir"}}.
public enum Regioes {

    /// "Bairro Tibery" = "bairro tibery" = "Tibery" (sem acento, minúsculo, sem "bairro").
    public static func normalizar(_ s: String) -> String {
        var t = s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "pt_BR")).lowercased()
        t = t.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
        if t.hasPrefix("bairro ") { t = String(t.dropFirst(7)) }
        return t.trimmingCharacters(in: .whitespaces)
    }

    private static let reNumeroInicio = Rx(#"^\d+\s*-\s*"#)
    private static let reUF = Rx(#"\s*-\s*[A-Z]{2}$"#)
    private static func limpar(_ b: String) -> String {
        var t = b.trimmingCharacters(in: .whitespaces)
        if let m = reNumeroInicio.find(t) { t = t.trecho(m.last + 1, t.tamanhoUTF16) }      // "1111 - Tibery"
        if let m = reUF.find(t) { t = t.trecho(0, m.first) }                                  // "Centro - MG"
        if t.lowercased().hasPrefix("bairro ") { t = String(t.dropFirst(7)) }
        return t.trimmingCharacters(in: .whitespaces)
    }

    /// Bairro de um endereço. [cidade] = cidade conhecida. "Rua X, Uberlândia" (sem bairro) → nil.
    public static func bairro(_ endereco: String?, cidade: String?) -> String? {
        guard let endereco else { return nil }
        let p = endereco.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if p.count < 2 { return nil }
        let ultimoEhCidade: Bool
        if let cidade {
            let u = normalizar(p.last!), c = normalizar(cidade)
            ultimoEhCidade = u == c || u.hasPrefix(c + " -")
        } else { ultimoEhCidade = p.count >= 3 }
        let resto = ultimoEhCidade ? Array(p.dropLast()) : p
        if resto.count < 2 { return nil }                    // só a rua
        let b = limpar(resto.last!)
        let digitos = b.filter(\.isNumber).count
        if b.count < 3 || b.uppercased() == "S/N" || digitos > b.count / 2 { return nil }   // é número
        if let cidade, normalizar(b) == normalizar(cidade) { return nil }
        return String(b.prefix(60))
    }

    /// Marcações da cidade, com o nome normalizado como chave: ["shopping park": "evitar"].
    public static func marcacoes(_ c: Criterios, cidade: String?) -> [String: String] {
        guard let d = c.regioes.data(using: .utf8),
              let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { return [:] }
        guard let chave = j.keys.first(where: { cidade == nil || normalizar($0) == normalizar(cidade!) }),
              let m = j[chave] as? [String: Any] else { return [:] }
        var r: [String: String] = [:]
        for (k, v) in m { if let s = v as? String { r[normalizar(k)] = s } }
        return r
    }

    /// Avisos da oferta, conforme "destino", "embarque" ou "ambos". Evitar vem antes de preferir.
    public static func verificar(_ c: Criterios, _ marcas: [String: String], cidade: String?, _ o: RideOffer) -> [AlertaRegiao] {
        if !c.regiaoAtiva || marcas.isEmpty { return [] }
        var onde: [(String, String?)] = []
        if c.regiaoOnde != "embarque" { onde.append(("destino", o.destino)) }
        if c.regiaoOnde != "destino" { onde.append(("embarque", o.embarque)) }
        let r = onde.compactMap { (lugar, end) -> AlertaRegiao? in
            guard let b = bairro(end, cidade: cidade), let t = marcas[normalizar(b)], t == "evitar" || t == "preferir" else { return nil }
            return AlertaRegiao(t, lugar, b)
        }
        return r.filter { $0.tipo == "evitar" } + r.filter { $0.tipo != "evitar" }
    }

    /// Linha para a notificação: "📍 Destino: Shopping Park · região que você evita".
    public static func texto(_ r: AlertaRegiao) -> String {
        "📍 \(r.onde == "destino" ? "Destino" : "Embarque"): \(r.bairro) · região que você \(r.tipo == "evitar" ? "evita" : "prefere")"
    }

    /// A cidade que mais aparece (sem ligar para acento); empate: a mais recente.
    public static func cidadeDaMaioria(_ recentes: [String]) -> String? {
        if recentes.isEmpty { return nil }
        var conta: [String: Int] = [:]
        for c in recentes { conta[normalizar(c), default: 0] += 1 }
        let maximo = conta.values.max()!
        return recentes.reversed().first { conta[normalizar($0)] == maximo }
    }

    /// Cidade de um endereço completo da Uber ("..., Tibery, Uberlândia"): o último pedaço, se tiver 3 ou mais.
    public static func cidadeDoEndereco(_ endereco: String?) -> String? {
        guard let p = endereco?.split(separator: ",").map({ $0.trimmingCharacters(in: .whitespaces) }), p.count >= 3,
              let c = p.last, (3...40).contains(c.count), !c.contains(where: \.isNumber) else { return nil }
        return c
    }

    /// Nomes do mapa: únicos (sem repetir por acento), em ordem alfabética, sem a própria cidade.
    public static func limparNomes(_ nomes: [String], cidade: String) -> [String] {
        var vistos: Set<String> = [normalizar(cidade)]
        let ok = nomes.map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { (3...60).contains($0.count) && vistos.insert(normalizar($0)).inserted }
        return ok.sorted { $0.compare($1, locale: Locale(identifier: "pt_BR")) == .orderedAscending }
    }
}
