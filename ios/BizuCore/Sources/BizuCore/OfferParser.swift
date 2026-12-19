import Foundation

/// Dados de uma oferta de corrida lida da tela. Mesmos campos do RideOffer.kt.
public struct RideOffer: Equatable {
    public var valor: Double
    public var kmBusca: Double
    public var minBusca: Int
    public var kmViagem: Double
    public var minViagem: Int
    public var nota: Double?
    public var paradas: Int
    public var passageiroNovo: Bool
    public var embarque: String?
    public var destino: String?
    public var categoria: String?
    public var adicional: Double

    public init(valor: Double, kmBusca: Double, minBusca: Int, kmViagem: Double, minViagem: Int,
                nota: Double? = nil, paradas: Int = 0, passageiroNovo: Bool = false,
                embarque: String? = nil, destino: String? = nil, categoria: String? = nil, adicional: Double = 0) {
        self.valor = valor; self.kmBusca = kmBusca; self.minBusca = minBusca
        self.kmViagem = kmViagem; self.minViagem = minViagem; self.nota = nota
        self.paradas = paradas; self.passageiroNovo = passageiroNovo
        self.embarque = embarque; self.destino = destino; self.categoria = categoria; self.adicional = adicional
    }

    public var kmTotal: Double { kmBusca + kmViagem }
    public var minTotal: Int { minBusca + minViagem }
}

/// Extrai a oferta do texto lido da tela (Uber) ou reconhecido na imagem (99).
/// Port fiel do OfferParser.kt: quando a Uber/99 mudarem o texto, ajuste os dois lados juntos.
public enum OfferParser {

    // "R$ 14,90" / "R$14.90" / "R$ 1.234,56". "+R$ 6,75" não é o valor (bolhas de preço dinâmico e adicionais).
    // Com o valor tapado ou cortado sobra "R$ 5 min (2 km)" ou "Est. de R$1,72/km": tempo, distância e R$/km não são o valor.
    private static let reValor = Rx(#"(?<!\+\s{0,2})R\$\s*([\d.]+,\d{2}(?!\s*/\s*km)|\d+(?:[.,]\d{1,2})?(?![.,]?\d|\s*(?:min|km|m\b|h\b|/\s*km)))"#)
    // "4 min (1,3 km)", "11 minutos (4.2 km)", "1 h 05 min (32,1 km)" ou "4 min (506 m)"
    private static let reTempoDist = Rx(#"(?:(\d+)\s*h\s*)?(\d+)\s*min(?:uto)?s?\s*\(\s*([\d.,]+)\s*(km|m)\s*\)"#, ignoreCase: true)
    private static let reNotaAvaliacoes = Rx(#"(?<![\d.,])([1-5][.,]\d{2})\s*\(\d+\)"#)
    private static let reNotaCorridas = Rx(#"(?<![\d.,])([1-5][.,]\d{1,2})\s*[•·]?\s*\d+\s*corridas"#, ignoreCase: true)
    private static let reNotaDepois = Rx(#"★\s*([1-5][.,]\d{1,2})(?![\d])"#)
    private static let reNotaAntes = Rx(#"(?<![\d.,])([1-5][.,]\d{1,2})\s*★"#)
    private static let reParadas = Rx(#"(\d+)\s*parada"#, ignoreCase: true)
    private static let reNovo = Rx(#"novo\s+(usu[aá]rio|passageiro)|passageiro\s+(é\s+)?novo|novo\s+n[oa]\s+(app|99|uber)|sem\s+avalia|nenhuma\s+avalia|primeira\s+(viagem|corrida)|1[ªa]\s+(viagem|corrida)"#, ignoreCase: true)
    private static let reCategoria = Rx(#"\b(Uber\s?X|UberXL|Comfort|Black|Priority|Flash|Moto|Envios|Pop|Negocia|T[áa]xi|Entrega)\b"#, ignoreCase: true)
    private static let reAdicional = Rx(#"\+\s?R\$\s*([\d.]+,\d{2}|\d+)\s*inclu"#, ignoreCase: true)
    private static let reDinamica99 = Rx(#"R\$\s*([\d.]+,\d{2})\s*Tarifa base din"#, ignoreCase: true)
    private static let reFimEndereco = Rx(#"\s*(\d+\s*parada|Aceitar|Tenho interesse|Viagem longa|Confirmar|Selecionar|Recusar|R\$)"#, ignoreCase: true)
    private static let reInicioEndereco = Rx(#"^\s*(de distância|Viagem:?)\s*"#, ignoreCase: true)

    public static func parse(_ texto: String) -> RideOffer? {
        let t = texto.replacingOccurrences(of: "\u{00A0}", with: " ")

        guard let achouValor = reValor.find(t), let valor = numeroBr(achouValor.groups[1]) else { return nil }

        // Números quebrados pelo OCR (ex.: "(, km)", "(1.2.5 km)") são descartados, nunca derrubam o app.
        let achados = reTempoDist.all(t).filter { m in Int(m.groups[2]) != nil && numeroBr(m.groups[3]) != nil }
        let pares: [(min: Int, km: Double)] = achados.map { m in
            let h = Int(m.groups[1]) ?? 0
            let dist = numeroBr(m.groups[3])!
            let km = m.groups[4].lowercased() == "m" ? dist / 1000 : dist
            return (h * 60 + Int(m.groups[2])!, km)
        }
        if pares.isEmpty { return nil }

        // Endereço = texto logo depois de cada "X min (Y km)", até o próximo marcador.
        func endereco(_ i: Int) -> String? {
            guard i < achados.count else { return nil }
            let inicio = achados[i].last + 1
            let fim = i + 1 < achados.count ? achados[i + 1].first : t.tamanhoUTF16
            return limparEndereco(t.trecho(inicio, fim))
        }
        let embarque: String?, destino: String?
        if achados.count >= 2 { embarque = endereco(0); destino = endereco(1) } else { embarque = nil; destino = endereco(0) }

        // 1º par = busca, 2º par = viagem. Com um par só, é a viagem (busca = 0).
        let busca: (min: Int, km: Double), viagem: (min: Int, km: Double)
        if pares.count >= 2 { busca = pares[0]; viagem = pares[1] } else { busca = (0, 0); viagem = pares[0] }
        // "1 min (0 km) Aceitar": cartão da Uber sumindo pela metade, não é uma oferta nova.
        if viagem.km <= 0 { return nil }

        let notaTxt = (reNotaDepois.find(t) ?? reNotaAntes.find(t) ?? reNotaAvaliacoes.find(t) ?? reNotaCorridas.find(t))?.groups[1]
        let nota = notaTxt.flatMap { Double($0.replacingOccurrences(of: ",", with: ".")) }

        let paradas = reParadas.all(t).reduce(0) { $0 + min(Int($1.groups[1]) ?? 0, 9) }
        let adicional = reAdicional.all(t).reduce(0.0) { $0 + (numeroBr($1.groups[1]) ?? 0) }
            + (reDinamica99.find(t).flatMap { numeroBr($0.groups[1]) } ?? 0)

        return RideOffer(
            valor: valor,
            kmBusca: busca.km, minBusca: busca.min,
            kmViagem: viagem.km, minViagem: viagem.min,
            nota: nota, paradas: paradas, passageiroNovo: reNovo.has(t),
            embarque: embarque, destino: destino,
            categoria: categoria(t.trecho(0, achouValor.first)) ?? categoria(t),
            adicional: adicional)
    }

    /// Categoria: o nome que vem antes do valor ("UberX Exclusivo R$ 11,21", "Negocia Pgto. no app R$7,56").
    static func categoria(_ t: String) -> String? {
        guard let nome = reCategoria.all(t).last?.value else { return nil }
        let n = nome.lowercased().replacingOccurrences(of: " ", with: "")
        if n == "uberx" || n == "priority" { return "UberX" }
        if n == "uberxl" { return "UberXL" }
        if n.hasPrefix("t") { return "Táxi" }
        let cap = nome.prefix(1).uppercased() + nome.dropFirst()
        return cap.lowercased() == "pop" ? "Pop" : cap
    }

    static func limparEndereco(_ trecho: String) -> String? {
        let corte = reFimEndereco.find(trecho)?.first ?? trecho.tamanhoUTF16
        var e = trecho.trecho(0, corte)
        if let m = reInicioEndereco.find(e) { e = e.trecho(m.last + 1, e.tamanhoUTF16) }
        e = e.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: ",-• "))
        return e.count >= 5 ? String(e.prefix(120)) : nil
    }

    /// Converte "1.234,56" / "14,90" / "14.90" em Double; nil se o texto não for um número.
    static func numeroBr(_ s: String) -> Double? {
        let limpo = s.contains(",") ? s.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: ".") : s
        return Double(limpo)
    }
}
