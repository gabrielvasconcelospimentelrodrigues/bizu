package com.leitorcorridas

enum class Veredito { BOA, MEDIA, RUIM }

data class Avaliacao(
    val veredito: Veredito,
    val porKm: Double,
    val porHora: Double,
    val lucroEstimado: Double,
    val motivos: List<String>,
    val lucroPorHora: Double = 0.0,
    val lucroPct: Double = 0.0,          // lucro ÷ valor (0.45 = 45%)
    // Cor de cada número no cartão
    val corKm: Veredito = veredito,
    val corHora: Veredito = veredito,
    val corLucro: Veredito = veredito,
    // Comparação com o que a categoria costuma pagar por essa viagem (null = sem tarifa conhecida)
    val categoria: String? = null,
    val normal: Double? = null,
    val pctNormal: Double? = null,       // +0.12 = 12% acima do normal
)

/**
 * Critérios do motorista. Limites 0 = alerta desligado.
 * A mesma regra existe em assets/www/app.js (função avaliar): mantenha as duas iguais.
 */
data class Criterios(
    // Apps lidos (os outros aparecem como "Em breve")
    val appUber: Boolean = true,
    val app99: Boolean = true,

    val veiculo: String = "carro",       // carro | eletrico | moto | bicicleta

    // Metas em faixa: abaixo de "ruim" = vermelho, acima de "bom" = verde, entre = amarelo.
    // Padrão de exemplo: Onix Sedan alugado (R$ 798/semana) com etanol → custo ≈ R$ 1,31/km.
    val kmRuim: Double = 1.40,
    val kmBom: Double = 2.00,
    val horaRuim: Double = 25.0,
    val horaBom: Double = 40.0,
    val valorMinimo: Double = 0.0,       // R$; abaixo = RUIM
    val notaMinima: Double = 4.70,

    // Alertas (deixam a corrida amarela)
    val maxKmBusca: Double = 4.0,
    val maxMinBusca: Int = 0,
    val maxKmTotal: Double = 0.0,
    val maxMinTotal: Int = 0,
    val alertaParadas: Boolean = true,
    val alertaPassageiroNovo: Boolean = true,

    // Custos e rotina (padrão de exemplo: Onix Sedan com etanol, carro alugado)
    val precoCombustivel: Double = 3.82, // R$/litro (R$ 168 ÷ tanque de 44 L)
    val consumoKmL: Double = 9.0,        // km/litro (Onix com etanol na cidade)
    // Carro elétrico: precoCombustivel = preço médio do kWh (casa com perda na tomada + eletroposto), calculado no app
    val precoCasa: Double = 0.90, val precoPosto: Double = 2.00, val pctCasa: Double = 80.0, val precoLitro: Double = 3.82,
    val manutencaoPorKm: Double = 0.0,
    val depreciacaoPorKm: Double = 0.0,
    // Quão real é a conta: basico (só combustível) | medio (+ manutenção e fixos) | rigoroso (lucro real: + depreciação,
    // km rodado vazio, outros custos do mês e reserva para imprevistos). Igual ao app.js (custoKm).
    val nivelCusto: String = "medio",
    val vazioPct: Double = 30.0,         // % do km rodado sem passageiro (procurando corrida, voltando)
    val extrasMes: Double = 150.0,       // MEI/INSS, celular e internet, lavagem...
    // Minutos parados entre uma corrida e outra (medido no histórico pelo app). Entra no R$/hora: sem ele,
    // uma corrida de R$ 25 em 12 min daria R$ 125/h, o que ninguém ganha numa hora de verdade.
    val esperaMin: Double = 10.0,
    val esperaManual: Boolean = false,   // true = o motorista digitou; o app para de medir sozinho
    val reservaPct: Double = 5.0,        // multas, franquia do seguro, imprevistos  // carro próprio: quanto ele perde de valor por km (tabela FIPE, aba Carro)
    val resto: String = "{}",            // JSON completo salvo pelo app: guarda os campos que o Android não conhece
    val frota: String = "{}",            // meus veículos (lista e o ativo); quem lê e troca é o app web
    val tipoVeiculo: String = "",        // carro | moto | utilitario | caminhao | bicicleta (só para mostrar)
    val combustivel: String = "",        // gasolina | etanol | gnv | diesel
    val appLalamove: Boolean = false,
    val carro: String = "{}",            // aba Carro: km do painel, troca de óleo, revisão, lançamentos, FIPE (ver Manutencao)   // pneus, óleo, revisões (no aluguel, a locadora cobre)
    val custosFixos: Double = 798.0,     // aluguel/parcela, seguro, IPVA, celular...
    val fixosPeriodo: String = "semana", // semana | mes
    val kmPorDia: Double = 150.0,
    val horasPorDia: Double = 10.0,
    val diasPorMes: Int = 26,

    // Cartão (balão)
    val mostrarKm: Boolean = true,
    val mostrarHora: Boolean = true,
    val mostrarLucro: Boolean = true,
    val mostrarLucroPct: Boolean = true,
    val mostrarEnderecos: Boolean = true, // endereços + botões de mapa
    val mostrarMotivos: Boolean = true,   // linha "R$/km baixo · tem 1 parada"
    val mostrarFrase: Boolean = true,     // mascote na faixa + "Bizu diz"
    val mostrarDinheiro: Boolean = true,  // "Para onde vai o dinheiro"
    val mostrarLucroHoje: Boolean = true, // "Seu lucro hoje: antes → depois"
    val tamanhoCartao: String = "completo", // completo | compacto (só veredito, valor e lucro)
    val tamanhoFonte: String = "M",      // P | M | G
    val temaCartao: String = "auto",     // claro | escuro | auto (segue o modo escuro do celular)
    val avisoNotificacao: Boolean = false, // resumo da oferta também na barra de notificações
    val mapaPadrao: String = "google",   // google | waze
    val tempoCartao: String = "10",      // segundos que o cartão fica na tela (5..30)
    val fecharAoAceitar: Boolean = true, // some na hora em que a corrida é aceita
    val barraViagem: Boolean = true,     // barra no topo durante a corrida: de onde → para onde, km e lucro
    val fecharAoRecusar: Boolean = true, // some na hora em que a corrida é recusada

    // Áudio
    val vozAtiva: Boolean = true,
    val vozValor: Boolean = false,
    val vozKm: Boolean = true,
    val vozHora: Boolean = true,
    val vozLucro: Boolean = false,
    val vozAlertas: Boolean = true,
    val vozFiltro: String = "todas",     // todas | boasMedias | boas
    val vozVelocidade: String = "normal", // devagar | normal | rapida
    val somAtivo: Boolean = true,        // bipe diferente para boa / média / ruim
    val vibrar: Boolean = false,         // vibração diferente para boa / média / ruim
    val cartaoFiltro: String = "todas",  // todas | boasMedias | boas (as outras vão só para o histórico, sem cartão nem som)
    val metaLucroDia: Double = 0.0,      // R$ de lucro por dia que o motorista quer (0 = desligada); avisa quando bater

    // Histórico
    val capturaAutomatica: Boolean = true, // salva um print de cada oferta

    // Categorias: quais o motorista roda em cada app (separadas por vírgula) e a comparação com o "normal"
    val categoriasUber: String = "UberX",
    val categorias99: String = "Pop",
    val compararCategoria: Boolean = true, // mostra "x% acima/abaixo do normal do UberX"
    val limiteCategoria: Int = 15,         // % abaixo do normal da categoria que deixa a corrida amarela
    // Tarifas digitadas pelo motorista (sobrepõem as aprendidas): {"uber:Comfort":{"base":..,"km":..,"min":..,"minimo":..}}
    val tarifasManuais: String = "{}",

    // Modo meta: "faltam N corridas para ..." (ex.: liberar o Comfort, subir no Uber Pro)
    val metaAtiva: Boolean = false,
    val metaNome: String = "Liberar o Comfort",
    val metaTotal: Int = 100,
    val metaFeitas: Int = 0,       // quantas já tinha quando ligou/atualizou a meta
    val metaInicio: Long = 0L,     // a partir de quando o Bizu conta sozinho
    val metaApp: String = "uber",  // uber | 99 | todas

    // Regiões: bairros que o motorista evita ou prefere (aviso à parte, não muda o veredito). Ver Regioes.kt
    val regiaoAtiva: Boolean = true,
    val regiaoOnde: String = "destino", // destino | embarque | ambos
    val regioes: String = "{}",         // {"Uberlândia": {"Shopping Park": "evitar"}}
) {
    val kmPorMes get() = kmPorDia * diasPorMes

    /** Custos fixos convertidos para o mês (52 semanas ÷ 12 meses). */
    val fixosMes get() = if (fixosPeriodo == "semana") custosFixos * 52 / 12 else custosFixos

    val combustivelPorKm get() = if (veiculo != "bicicleta" && consumoKmL > 0) precoCombustivel / consumoKmL else 0.0

    /** Rigoroso: tudo o que o carro custa no mês (rodando os km de todo dia), com a reserva. */
    val custoMesReal get() = (kmPorMes * (combustivelPorKm + manutencaoPorKm + depreciacaoPorKm) + fixosMes + extrasMes) * (1 + reservaPct.coerceAtLeast(0.0) / 100)
    /** Km com passageiro (ou indo buscar) no mês: os que alguém paga. */
    val kmPagosMes get() = kmPorMes * (1 - vazioPct.coerceIn(0.0, 90.0) / 100)

    /** Custo por km pago, conforme o nível escolhido (ver [nivelCusto]). */
    val custoPorKm: Double
        get() = when (nivelCusto) {
            "basico" -> combustivelPorKm
            "rigoroso" -> if (kmPagosMes > 0) custoMesReal / kmPagosMes else combustivelPorKm
            else -> combustivelPorKm + manutencaoPorKm + (if (kmPorMes > 0) fixosMes / kmPorMes else 0.0)
        }

    /** Quanto precisa faturar por dia para pagar o veículo e o combustível (no nível escolhido). */
    val metaDiaria: Double
        get() = when (nivelCusto) {
            "basico" -> kmPorDia * combustivelPorKm
            "rigoroso" -> if (diasPorMes > 0) custoMesReal / diasPorMes else 0.0
            else -> (if (diasPorMes > 0) fixosMes / diasPorMes else 0.0) + kmPorDia * (combustivelPorKm + manutencaoPorKm)
        }

    companion object {
        // Faixa de cor do lucro em % do valor da corrida
        const val LUCRO_PCT_RUIM = 0.30
        const val LUCRO_PCT_BOM = 0.50
    }
}

object RideEvaluator {

    /** Abaixo de ruim = RUIM, abaixo de bom = MEDIA, senão BOA. */
    fun faixa(v: Double, ruim: Double, bom: Double) = when {
        v < ruim -> Veredito.RUIM
        v < bom -> Veredito.MEDIA
        else -> Veredito.BOA
    }

    private fun pior(vararg v: Veredito) = v.maxBy { it.ordinal }

    /** R$/km e R$/hora juntos: um bom compensa o outro um pouco baixo. Verde + amarelo = verde; verde + vermelho
     *  ou amarelo + amarelo = amarelo; amarelo + vermelho ou vermelho + vermelho = vermelho. Igual ao app.js. */
    fun combinar(a: Veredito, b: Veredito) = when (a.ordinal + b.ordinal) {
        0, 1 -> Veredito.BOA
        2 -> Veredito.MEDIA
        else -> Veredito.RUIM
    }

    /** [normal] = quanto a categoria da oferta costuma pagar por essa viagem (ver Tarifas); null = não compara. */
    fun avaliar(o: RideOffer, c: Criterios, normal: Double? = null): Avaliacao {
        val porKm = if (o.kmTotal > 0) o.valor / o.kmTotal else 0.0
        val minHora = o.minTotal + c.esperaMin.coerceIn(0.0, 60.0)   // corrida + espera até a próxima
        val porHora = if (o.minTotal > 0) o.valor / minHora * 60 else 0.0
        val lucro = o.valor - o.kmTotal * c.custoPorKm
        val lucroPorHora = if (o.minTotal > 0) lucro / minHora * 60 else 0.0
        val lucroPct = if (o.valor > 0) lucro / o.valor else 0.0

        val corKm = faixa(porKm, c.kmRuim, c.kmBom)
        val corHora = faixa(porHora, c.horaRuim, c.horaBom)
        val corLucro = if (lucro <= 0) Veredito.RUIM
            else faixa(lucroPct, Criterios.LUCRO_PCT_RUIM, Criterios.LUCRO_PCT_BOM)

        val motivos = mutableListOf<String>()
        if (corKm != Veredito.BOA) motivos += "R$/km " + if (corKm == Veredito.RUIM) "baixo" else "um pouco baixo"
        if (corHora != Veredito.BOA) motivos += "R$/hora " + if (corHora == Veredito.RUIM) "baixo" else "um pouco baixo"

        var veredito = combinar(corKm, corHora)
        fun ruim(t: String) { veredito = Veredito.RUIM; motivos += t }
        fun alerta(t: String) { veredito = pior(veredito, Veredito.MEDIA); motivos += t }

        if (c.valorMinimo > 0 && o.valor < c.valorMinimo) ruim("valor abaixo de R$ %.2f".format(c.valorMinimo))
        if (lucro <= 0) ruim("dá prejuízo")
        o.nota?.let { if (it < c.notaMinima) alerta("nota do passageiro %.2f".format(it)) }
        if (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca) alerta("embarque longe (%.1f km)".format(o.kmBusca))
        if (c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca) alerta("embarque demorado (${o.minBusca} min)")
        if (c.maxKmTotal > 0 && o.kmTotal > c.maxKmTotal) alerta("corrida longa (%.1f km)".format(o.kmTotal))
        if (c.maxMinTotal > 0 && o.minTotal > c.maxMinTotal) alerta("corrida demorada (${o.minTotal} min)")
        if (c.alertaParadas && o.paradas > 0) alerta(if (o.paradas == 1) "tem 1 parada" else "tem ${o.paradas} paradas")
        if (c.alertaPassageiroNovo && o.passageiroNovo) alerta("passageiro novo")

        val pct = if (normal != null && normal > 0 && c.compararCategoria) (o.valor - normal) / normal else null
        if (pct != null && c.limiteCategoria > 0 && pct < -c.limiteCategoria / 100.0)
            alerta("paga %.0f%% abaixo do normal do %s".format(-pct * 100, o.categoria ?: "app"))

        return Avaliacao(veredito, porKm, porHora, lucro, motivos, lucroPorHora, lucroPct, corKm, corHora, corLucro,
            o.categoria, normal.takeIf { pct != null }, pct)
    }
}
