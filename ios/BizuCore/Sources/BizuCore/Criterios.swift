import Foundation

public enum Veredito: Int, Comparable {
    case boa = 0, media = 1, ruim = 2
    public static func < (a: Veredito, b: Veredito) -> Bool { a.rawValue < b.rawValue }
}

/// Critérios do motorista. Limites 0 = alerta desligado. Mesmos nomes e padrões do Criterios do Android,
/// para ler o mesmo JSON que a tela de Ajustes (www/app.js) guarda.
public struct Criterios {
    public var appUber = true, app99 = true
    public var veiculo = "carro"                    // carro | eletrico | moto | bicicleta

    public var kmRuim = 1.40, kmBom = 2.00
    public var horaRuim = 25.0, horaBom = 40.0
    public var valorMinimo = 0.0, notaMinima = 4.70

    public var maxKmBusca = 4.0, maxMinBusca = 0
    public var maxKmTotal = 0.0, maxMinTotal = 0
    public var alertaParadas = true, alertaPassageiroNovo = true

    public var precoCombustivel = 3.82, consumoKmL = 9.0, manutencaoPorKm = 0.0
    public var depreciacaoPorKm = 0.0   // carro próprio: perda de valor por km (tabela FIPE, aba Carro)
    /// basico (só combustível) | medio (+ manutenção e fixos) | rigoroso (lucro real). Igual ao RideEvaluator.kt.
    public var nivelCusto = "medio", vazioPct = 30.0, extrasMes = 150.0, reservaPct = 5.0
    /// Minutos parados entre uma corrida e outra (medido pelo app). Entra no R$/hora. Igual ao RideEvaluator.kt.
    public var esperaMin = 10.0
    public var custosFixos = 798.0, fixosPeriodo = "semana"      // semana | mes
    public var kmPorDia = 150.0, horasPorDia = 10.0, diasPorMes = 26

    public var mostrarKm = true, mostrarHora = true, mostrarLucro = true, mostrarLucroPct = true
    public var mostrarEnderecos = true, mostrarMotivos = true, mostrarFrase = true
    public var mostrarDinheiro = true, mostrarLucroHoje = true
    public var tamanhoCartao = "completo", temaCartao = "auto", mapaPadrao = "google"
    public var avisoNotificacao = true              // no iPhone o aviso é sempre por notificação

    public var vozAtiva = true, vozFiltro = "todas"
    public var vozValor = false, vozKm = true, vozHora = true, vozLucro = false, vozAlertas = true, vozVelocidade = "normal"
    public var compararCategoria = true, limiteCategoria = 15
    public var capturaAutomatica = true

    public var tarifasManuais = "{}"
    // Modo meta: "faltam N corridas para ..."
    public var metaAtiva = false, metaNome = "Liberar o Comfort", metaTotal = 100, metaFeitas = 0
    public var metaInicio: Int64 = 0, metaApp = "uber"                // uber | 99 | todas
    // Regiões: bairros que o motorista evita ou prefere (Ajustes → Regiões)
    public var regiaoAtiva = true, regiaoOnde = "destino"              // destino | embarque | ambos
    public var regioes = "{}"

    public init() {}

    /// Lê o JSON de critérios do app (chaves ausentes ficam com o padrão).
    public init(json: [String: Any]) {
        self.init()
        func d(_ k: String, _ p: Double) -> Double { (json[k] as? NSNumber)?.doubleValue ?? p }
        func i(_ k: String, _ p: Int) -> Int { (json[k] as? NSNumber)?.intValue ?? p }
        func b(_ k: String, _ p: Bool) -> Bool { (json[k] as? NSNumber)?.boolValue ?? p }
        func s(_ k: String, _ p: String) -> String { (json[k] as? String) ?? p }
        appUber = b("appUber", appUber); app99 = b("app99", app99); veiculo = s("veiculo", veiculo)
        kmRuim = d("kmRuim", kmRuim); kmBom = d("kmBom", kmBom); horaRuim = d("horaRuim", horaRuim); horaBom = d("horaBom", horaBom)
        valorMinimo = d("valorMinimo", valorMinimo); notaMinima = d("notaMinima", notaMinima)
        maxKmBusca = d("maxKmBusca", maxKmBusca); maxMinBusca = i("maxMinBusca", maxMinBusca)
        maxKmTotal = d("maxKmTotal", maxKmTotal); maxMinTotal = i("maxMinTotal", maxMinTotal)
        alertaParadas = b("alertaParadas", alertaParadas); alertaPassageiroNovo = b("alertaPassageiroNovo", alertaPassageiroNovo)
        precoCombustivel = d("precoCombustivel", precoCombustivel); consumoKmL = d("consumoKmL", consumoKmL)
        manutencaoPorKm = d("manutencaoPorKm", manutencaoPorKm); depreciacaoPorKm = d("depreciacaoPorKm", depreciacaoPorKm)
        nivelCusto = s("nivelCusto", nivelCusto); vazioPct = d("vazioPct", vazioPct); extrasMes = d("extrasMes", extrasMes); reservaPct = d("reservaPct", reservaPct); esperaMin = d("esperaMin", esperaMin); custosFixos = d("custosFixos", custosFixos)
        fixosPeriodo = s("fixosPeriodo", fixosPeriodo); kmPorDia = d("kmPorDia", kmPorDia)
        horasPorDia = d("horasPorDia", horasPorDia); diasPorMes = i("diasPorMes", diasPorMes)
        mostrarKm = b("mostrarKm", mostrarKm); mostrarHora = b("mostrarHora", mostrarHora)
        mostrarLucro = b("mostrarLucro", mostrarLucro); mostrarLucroPct = b("mostrarLucroPct", mostrarLucroPct)
        mostrarEnderecos = b("mostrarEnderecos", mostrarEnderecos); mostrarMotivos = b("mostrarMotivos", mostrarMotivos)
        mostrarFrase = b("mostrarFrase", mostrarFrase); mostrarDinheiro = b("mostrarDinheiro", mostrarDinheiro)
        mostrarLucroHoje = b("mostrarLucroHoje", mostrarLucroHoje)
        tamanhoCartao = s("tamanhoCartao", tamanhoCartao); temaCartao = s("temaCartao", temaCartao); mapaPadrao = s("mapaPadrao", mapaPadrao)
        vozAtiva = b("vozAtiva", vozAtiva); vozFiltro = s("vozFiltro", vozFiltro)
        vozValor = b("vozValor", vozValor); vozKm = b("vozKm", vozKm); vozHora = b("vozHora", vozHora)
        vozLucro = b("vozLucro", vozLucro); vozAlertas = b("vozAlertas", vozAlertas); vozVelocidade = s("vozVelocidade", vozVelocidade)
        compararCategoria = b("compararCategoria", compararCategoria); limiteCategoria = i("limiteCategoria", limiteCategoria)
        capturaAutomatica = b("capturaAutomatica", capturaAutomatica)
        tarifasManuais = s("tarifasManuais", tarifasManuais)
        metaAtiva = b("metaAtiva", metaAtiva); metaNome = s("metaNome", metaNome); metaTotal = i("metaTotal", metaTotal)
        metaFeitas = i("metaFeitas", metaFeitas); metaInicio = (json["metaInicio"] as? NSNumber)?.int64Value ?? metaInicio
        metaApp = s("metaApp", metaApp)
        regiaoAtiva = b("regiaoAtiva", regiaoAtiva); regiaoOnde = s("regiaoOnde", regiaoOnde)
        // A tela guarda as marcações como objeto JSON; aqui elas viram texto (igual ao Android)
        if let r = json["regioes"] {
            if let t = r as? String { regioes = t }
            else if let d = try? JSONSerialization.data(withJSONObject: r), let t = String(data: d, encoding: .utf8) { regioes = t }
        }
        if let t = json["tarifasManuais"], !(t is String),
           let d = try? JSONSerialization.data(withJSONObject: t), let s = String(data: d, encoding: .utf8) { tarifasManuais = s }
    }

    public var kmPorMes: Double { kmPorDia * Double(diasPorMes) }
    /// Custos fixos convertidos para o mês (52 semanas ÷ 12 meses).
    public var fixosMes: Double { fixosPeriodo == "semana" ? custosFixos * 52 / 12 : custosFixos }
    public var combustivelPorKm: Double { veiculo != "bicicleta" && consumoKmL > 0 ? precoCombustivel / consumoKmL : 0 }
    /// Rigoroso: tudo o que o carro custa no mês, com a reserva.
    public var custoMesReal: Double { (kmPorMes * (combustivelPorKm + manutencaoPorKm + depreciacaoPorKm) + fixosMes + extrasMes) * (1 + max(0, reservaPct) / 100) }
    /// Km que alguém paga no mês (tira o km rodado vazio).
    public var kmPagosMes: Double { kmPorMes * (1 - min(90, max(0, vazioPct)) / 100) }
    /// Custo por km pago, conforme o nível escolhido.
    public var custoPorKm: Double {
        switch nivelCusto {
        case "basico": return combustivelPorKm
        case "rigoroso": return kmPagosMes > 0 ? custoMesReal / kmPagosMes : combustivelPorKm
        default: return combustivelPorKm + manutencaoPorKm + (kmPorMes > 0 ? fixosMes / kmPorMes : 0)
        }
    }
    /// Quanto precisa faturar por dia para pagar o carro (no nível escolhido).
    public var metaDiaria: Double {
        switch nivelCusto {
        case "basico": return kmPorDia * combustivelPorKm
        case "rigoroso": return diasPorMes > 0 ? custoMesReal / Double(diasPorMes) : 0
        default: return (diasPorMes > 0 ? fixosMes / Double(diasPorMes) : 0) + kmPorDia * (combustivelPorKm + manutencaoPorKm)
        }
    }

    public static let lucroPctRuim = 0.30
    public static let lucroPctBom = 0.50
}
