import Foundation

/// Frase falada da oferta: igual ao FraseVoz.kt do Android e ao fraseVoz do app.js.
public enum FraseVoz {
    public static func montar(_ o: RideOffer, _ a: Avaliacao, _ c: Criterios, regiao: [AlertaRegiao] = [],
                              bairroDestino: String? = nil) -> String {
        var partes = [a.veredito == .boa ? "Corrida boa." : a.veredito == .media ? "Atenção." : "Corrida ruim."]
        if let r = regiao.first {
            let lugar = r.onde == "destino" ? "Destino" : "Embarque"
            partes.append(r.tipo == "evitar" ? "\(lugar) em região que você evita: \(r.bairro)." : "\(lugar) em região preferida: \(r.bairro).")
        }
        // Bairro do destino (se a região já falou o destino, não repete)
        if let b = bairroDestino?.trimmingCharacters(in: .whitespaces), !b.isEmpty,
           !regiao.contains(where: { $0.onde == "destino" }) {
            partes.append("Destino: \(b).")
        }
        if c.vozValor { partes.append("\(reais(o.valor)).") }
        if c.vozKm { partes.append("\(reais(a.porKm)) por quilômetro.") }
        if c.vozHora { partes.append("\(reais(a.porHora, centavos: false)) por hora.") }
        if c.vozLucro { partes.append(a.lucroEstimado > 0 ? "Lucro de \(reais(a.lucroEstimado, centavos: false))." : "Dá prejuízo.") }
        if c.vozAlertas, let al = a.motivos.first(where: { !$0.hasPrefix("R$/") }) {
            partes.append(al.prefix(1).uppercased() + al.dropFirst() + ".")
        }
        return partes.joined(separator: " ")
    }

    /// Todas, só boas e médias, ou só as boas.
    public static func deveFalar(_ a: Avaliacao, _ c: Criterios) -> Bool {
        guard c.vozAtiva else { return false }
        switch c.vozFiltro {
        case "boas": return a.veredito == .boa
        case "boasMedias": return a.veredito != .ruim
        default: return true
        }
    }

    /// 2.1 -> "2 reais e 10", 1.0 -> "1 real", 0.85 -> "85 centavos", 45.4 (sem centavos) -> "45 reais".
    public static func reais(_ v: Double, centavos: Bool = true) -> String {
        let total = centavos ? Int((v * 100).rounded()) : Int(v.rounded()) * 100
        let r = total / 100, c = total % 100
        let parte = r == 1 ? "1 real" : "\(r) reais"
        if r == 0 && c > 0 { return "\(c) centavos" }
        return c == 0 ? parte : "\(parte) e \(c)"
    }
}
