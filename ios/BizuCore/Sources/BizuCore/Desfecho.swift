import Foundation

/// O que aconteceu DEPOIS da oferta (Uber), igual ao Desfecho.kt.
/// A prova é a tela inicial da Uber: "Última viagem de Uber X R$ 6,42".
/// Status no histórico: aceita | interesse | perdida | cancelada | recusada | "" (aguardando).
public enum Desfecho {
    private static let reUltima = Rx(#"[ÚU]ltima viagem de.{0,40}?R\$\s*([\d.]+,\d{2}|\d+)"#, ignoreCase: true)
    /// "Última viagem de Uber X R$ 6,42" → 6.42
    public static func ultimaViagem(_ texto: String) -> Double? {
        reUltima.find(texto.replacingOccurrences(of: "\u{00A0}", with: " ")).flatMap { OfferParser.numeroBr($0.groups[1]) }
    }

    private static let reCancelando = Rx("quer cancelar a (viagem|corrida)|aceitei por engano|deseja (mesmo )?cancelar|tem certeza (de )?que (deseja|quer) cancelar|motivo do cancelamento|por ?que (voc[êe] )?(est[áa] )?cancelando|confirmar cancelamento", ignoreCase: true)
    /// Motorista abriu "cancelar".
    public static func cancelando(_ t: String) -> Bool { reCancelando.has(t) }

    private static let reCancelada = Rx("(usu[aá]rio|passageir[oa]) cancelou|(viagem|corrida) (foi )?cancelada|cancelou a (viagem|corrida)|cancelad[oa] pel[oa] (usu[aá]rio|passageir[oa])|voc[êe] cancelou", ignoreCase: true)
    /// Passageiro (ou a Uber) cancelou.
    public static func canceladaPeloPassageiro(_ t: String) -> Bool { reCancelada.has(t) }

    private static let reInicio = Rx("P[áa]gina inicial|Procurando viagens|Voc[êe] est[áa] (online|offline)|[ÚU]ltima viagem de", ignoreCase: true)
    /// Tela inicial (sem viagem em andamento).
    public static func telaInicial(_ t: String) -> Bool { reInicio.has(t) }

    private static let reViagem = Rx(
        #"[1-5][.,]\d{1,2}\s*[•·]\s*(Uber\s*X|Comfort|Black|Priority|Flash|Moto|Envios|Uber)\b|(Iniciar|Concluir|Finalizar|Encerrar|Terminar) (a )?(viagem|corrida)|Deslize para (iniciar|concluir|finalizar|encerrar)|Cheguei\b|Chegou ao (local|embarque)|(Buscando|Pegando|Buscar|Pegar|Indo buscar) (o |a )?passageir|Aguardando (o |a )?passageir|Passageir[oa] (a bordo|embarcou)|Rota para o (embarque|destino)|Avali(e|ar) (o |a )?passageir|min(utos)? at[ée] o (embarque|destino)|a caminho do (embarque|passageiro|destino)|(Buscando|Pegando|Buscar|Pegar) [A-ZÁÉÍÓÚÂÊÔÃÕ][a-záéíóúâêôãõç]+|Ir at[ée] o (embarque|local)|Embarque em \d|Pagamento em dinheiro|Ligar para (o |a )?passageir|Enviar mensagem|Corrida em andamento"#,
        ignoreCase: true)
    /// Viagem em andamento: "Catia 4,81 • UberX •", "Iniciar viagem", "Concluir viagem"...
    public static func viagemEmAndamento(_ t: String) -> Bool { reViagem.has(t) }

    public struct Linha: Equatable {
        public let momento: Int64, valor: Double, min: Int, status: String, valorFinal: Double?
        public init(_ momento: Int64, _ valor: Double, _ min: Int, _ status: String = "aceita", _ valorFinal: Double? = nil) {
            self.momento = momento; self.valor = valor; self.min = min; self.status = status; self.valorFinal = valorFinal
        }
    }

    /// Linhas da Uber do histórico (momento;valor;km;min;veredito;app;status;valorPago;...).
    public static func linhas(_ historico: String, app: String = "uber") -> [Linha] {
        historico.split(separator: "\n").compactMap { l in
            let p = l.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
            guard p.count > 5, let ts = Int64(p[0]), p[5] == app, let v = Double(p[1]) else { return nil }
            return Linha(ts, v, p.count > 3 ? Int(p[3]) ?? 0 : 0, p.count > 6 ? p[6] : "", p.count > 7 ? Double(p[7]) : nil)
        }
    }

    /// A Uber mostrou "Última viagem R$ [v]": qual corrida terminou? (ver Desfecho.kt)
    /// No iPhone não dá para ver o toque em "Aceitar", então uma oferta "aguardando" ou "recusada"
    /// com o MESMO valor também conta como aceita (o valor exato é a prova).
    public static func quemTerminou(_ linhas: [Linha], _ v: Double, novo: Bool, agora: Int64, semToque: Bool = false) -> Linha? {
        let prontas = linhas.filter {
            let passou = agora - $0.momento
            return $0.valorFinal == nil && passou >= Int64($0.min) * 30_000 && passou <= 3 * 3_600_000
        }
        let mesmoValor: Set<String> = semToque ? ["aceita", "interesse", "perdida", "", "recusada"] : ["aceita", "interesse", "perdida"]
        if let l = prontas.last(where: { mesmoValor.contains($0.status) && abs($0.valor - v) < 0.005 }) { return l }
        if !novo { return nil }
        // Cancelada com valor novo = taxa de cancelamento: guarda o valor, mas continua cancelada
        if let l = prontas.last(where: { $0.status == "aceita" || ($0.status == "cancelada" && v > 0) }) { return l }
        // Valor pago diferente do oferecido (desvio, espera, adicional) e nada marcado como aceita: a oferta
        // mais recente sem desfecho (ou dada como recusada) com valor até 25% diferente
        guard semToque, v > 0 else { return nil }
        let ultimaAceita = linhas.last { $0.status == "aceita" }?.momento ?? 0
        return prontas.last { ["", "recusada"].contains($0.status) && $0.momento > ultimaAceita && abs($0.valor - v) / v <= 0.25 }
    }

    /// Cancelada continua cancelada mesmo que a Uber mostre um valor (taxa): não conta como corrida feita.
    public static func statusAoTerminar(_ l: Linha) -> String { l.status == "cancelada" ? "cancelada" : "aceita" }

    /// Voltou para a tela inicial (parada há 30 s, sem "Última viagem" com o valor dela) antes de a corrida ter
    /// tempo de terminar (pelo menos 80% do tempo da oferta): foi cancelada, mesmo sem ver a mensagem. Igual ao Desfecho.kt.
    public static func voltouCedo(_ linhas: [Linha], inicialDesde: Int64, agora: Int64) -> Linha? {
        guard inicialDesde > 0, agora - inicialDesde >= voltaMs else { return nil }
        return linhas.last { $0.status == "aceita" && $0.valorFinal == nil && $0.min > 0 &&
            $0.momento < inicialDesde && inicialDesde - $0.momento < Int64($0.min) * 48_000 }
    }
    public static let voltaMs: Int64 = 30_000

    /// Cancelou: a aceita mais recente (últimos 60 min) que ainda não terminou.
    public static func quemCancelou(_ linhas: [Linha], agora: Int64) -> Linha? {
        linhas.last { $0.status == "aceita" && $0.valorFinal == nil && agora - $0.momento < 3_600_000 }
    }
}

/// Acompanha a tela da Uber depois de cada oferta (o iPhone só tem o texto da tela, sem o toque nos botões):
///  - oferta nova com outra aguardando → a anterior foi recusada;
///  - a tela da viagem apareceu (sem oferta na tela) → a oferta aguardando foi aceita;
///  - voltou para a tela inicial da Uber → recusada (se depois "Última viagem" mostrar o valor, vira aceita);
///  - nada disso em 10 min → fica sem desfecho;
///  - "Quer cancelar?" seguido da tela inicial, ou "passageiro cancelou" → cancelada;
///  - "Última viagem R$ X" → aceita com o valor pago.
public final class Acompanhamento {
    public struct Marca: Equatable {
        public let momento: Int64, status: String, valorFinal: Double?
        public init(_ momento: Int64, _ status: String, _ valorFinal: Double? = nil) { self.momento = momento; self.status = status; self.valorFinal = valorFinal }
    }

    /// Sem a tela da viagem nem a tela inicial por 10 min: fica sem desfecho (a pessoa marca, ou "Última viagem" resolve).
    public static let prazoDecisaoMs: Int64 = 600_000
    public static let cancelandoMs: Int64 = 90_000

    private var pendente: (momento: Int64, desde: Int64, emViagem: Bool)?
    private var viagemVistaEm: Int64 = Int64.min / 2
    private var inicialSeguidas = 0
    private var inicialDesde: Int64 = 0
    private var cancelandoEm: Int64 = 0
    private var canceladaEm: Int64 = 0
    private var ultimaVista: Double?
    private var ultimaConferidaEm: Int64 = 0

    public init() {}

    /// Chegou uma oferta (já gravada no histórico com status "").
    public func novaOferta(momento: Int64, agora: Int64) -> [Marca] {
        var r: [Marca] = []
        if let p = pendente { r.append(Marca(p.momento, "recusada")) }
        // Oferta que chega no meio de uma viagem: a tela da viagem atrás dela não prova o aceite
        pendente = (momento, agora, agora - viagemVistaEm < 20_000)
        return r
    }

    /// Texto de cada quadro lido. [temOferta] = o quadro é uma oferta (não serve como "tela da viagem").
    public func tela(_ bruto: String, temOferta: Bool, historico: @escaping () -> String, agora: Int64) -> [Marca] {
        let texto = bruto.replacingOccurrences(of: "\u{00A0}", with: " ")
        var r: [Marca] = []

        let emViagem = !temOferta && Desfecho.viagemEmAndamento(texto)
        if let p = pendente, !temOferta {
            if emViagem && !p.emViagem { r.append(Marca(p.momento, "aceita")); pendente = nil }
            // Voltou para "Procurando viagens" / "Você está online": não aceitou (no meio da viagem não aparece)
            else if Desfecho.telaInicial(texto) {
                inicialSeguidas += 1   // 3 quadros seguidos (~3 s): não é só a passagem de uma tela para outra
                if inicialSeguidas >= 3 { r.append(Marca(p.momento, "recusada")); pendente = nil }
            }
            else if agora - p.desde > Self.prazoDecisaoMs { pendente = nil }
        }
        if emViagem { viagemVistaEm = agora }
        if temOferta || !Desfecho.telaInicial(texto) { inicialSeguidas = 0 }

        // As marcas acima ainda não estão no histórico: aplica por cima para decidir o resto
        let linhas: () -> [Desfecho.Linha] = {
            Desfecho.linhas(historico()).map { l in
                if let m = r.last(where: { $0.momento == l.momento }) { return Desfecho.Linha(l.momento, l.valor, l.min, m.status, l.valorFinal) }
                return l
            }
        }

        // Cancelou (Uber ou 99): a aceita mais recente. No 99 (sem "Última viagem") só com a viagem vista há pouco.
        let cancelada: () -> Desfecho.Linha? = {
            let u = Desfecho.quemCancelou(linhas(), agora: agora)
            let n = agora - self.viagemVistaEm < 600_000 ? Desfecho.quemCancelou(Desfecho.linhas(historico(), app: "99"), agora: agora) : nil
            return [u, n].compactMap { $0 }.max { $0.momento < $1.momento }
        }
        if Desfecho.cancelando(texto) { cancelandoEm = agora }
        else if cancelandoEm > 0 && emViagem { cancelandoEm = 0 }   // "Continuar viagem": não cancelou
        else if cancelandoEm > 0 && Desfecho.telaInicial(texto) {
            if agora - cancelandoEm < Self.cancelandoMs, let l = cancelada() { r.append(Marca(l.momento, "cancelada")) }
            cancelandoEm = 0
        }
        if Desfecho.canceladaPeloPassageiro(texto) && agora - canceladaEm > 60_000 {
            canceladaEm = agora
            if let l = cancelada() { r.append(Marca(l.momento, "cancelada")) }
        }

        // Tela inicial parada, sem oferta esperando: se voltou cedo demais, a aceita foi cancelada
        if !temOferta && pendente == nil && !emViagem && Desfecho.telaInicial(texto) {
            if inicialDesde == 0 { inicialDesde = agora }
            else if let l = Desfecho.voltouCedo(linhas(), inicialDesde: inicialDesde, agora: agora), !r.contains(where: { $0.momento == l.momento }) {
                r.append(Marca(l.momento, "cancelada"))
            }
        } else if temOferta || emViagem || !Desfecho.telaInicial(texto) { inicialDesde = 0 }

        // "Última viagem de Uber X R$ 6,42": confere quando o valor muda (ou a cada 15 s)
        guard let v = Desfecho.ultimaViagem(texto) else { return r }
        let anterior = ultimaVista
        if v == anterior && agora - ultimaConferidaEm < 15_000 { return r }
        ultimaVista = v; ultimaConferidaEm = agora
        let novo = anterior != nil && anterior != v        // ao ligar a gravação, a tela ainda mostra uma viagem antiga
        if let l = Desfecho.quemTerminou(linhas(), v, novo: novo, agora: agora, semToque: true) {
            if pendente?.momento == l.momento { pendente = nil }
            r.append(Marca(l.momento, Desfecho.statusAoTerminar(l), v))
        }
        return r
    }
}
