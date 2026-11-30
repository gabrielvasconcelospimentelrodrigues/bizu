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
)

/**
 * Critérios do motorista. Limites 0 = alerta desligado.
 * A mesma regra existe em assets/www/app.js (função avaliar): mantenha as duas iguais.
 */
data class Criterios(
    // Apps lidos (os outros aparecem como "Em breve")
    val appUber: Boolean = true,
    val app99: Boolean = true,

    val veiculo: String = "carro",       // carro | moto | bicicleta

    // Metas em faixa: abaixo de "ruim" = vermelho, acima de "bom" = verde, entre = amarelo
    val kmRuim: Double = 1.50,
    val kmBom: Double = 2.00,
    val horaRuim: Double = 30.0,
    val horaBom: Double = 45.0,
    val valorMinimo: Double = 0.0,       // R$; abaixo = RUIM
    val notaMinima: Double = 4.70,

    // Alertas (deixam a corrida amarela)
    val maxKmBusca: Double = 4.0,
    val maxMinBusca: Int = 0,
    val maxKmTotal: Double = 0.0,
    val maxMinTotal: Int = 0,
    val alertaParadas: Boolean = true,
    val alertaPassageiroNovo: Boolean = true,

    // Custos e rotina
    val precoCombustivel: Double = 6.00, // R$/litro
    val consumoKmL: Double = 11.0,       // km/litro
    val manutencaoPorKm: Double = 0.15,  // pneus, óleo, revisões
    val custosFixosMes: Double = 0.0,    // seguro, parcela/aluguel, IPVA, celular...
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
    val tamanhoFonte: String = "M",      // P | M | G
    val temaCartao: String = "auto",     // claro | escuro | auto (segue o modo escuro do celular)
    val mapaPadrao: String = "google",   // google | waze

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

    // Histórico
    val capturaAutomatica: Boolean = true, // salva um print de cada oferta
) {
    val kmPorMes get() = kmPorDia * diasPorMes

    /** Custo real por km: combustível + manutenção + parte dos custos fixos. */
    val custoPorKm: Double
        get() {
            val combustivel = if (veiculo != "bicicleta" && consumoKmL > 0) precoCombustivel / consumoKmL else 0.0
            val fixos = if (kmPorMes > 0) custosFixosMes / kmPorMes else 0.0
            return combustivel + manutencaoPorKm + fixos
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

    fun avaliar(o: RideOffer, c: Criterios): Avaliacao {
        val porKm = if (o.kmTotal > 0) o.valor / o.kmTotal else 0.0
        val porHora = if (o.minTotal > 0) o.valor / o.minTotal * 60 else 0.0
        val lucro = o.valor - o.kmTotal * c.custoPorKm
        val lucroPorHora = if (o.minTotal > 0) lucro / o.minTotal * 60 else 0.0
        val lucroPct = if (o.valor > 0) lucro / o.valor else 0.0

        val corKm = faixa(porKm, c.kmRuim, c.kmBom)
        val corHora = faixa(porHora, c.horaRuim, c.horaBom)
        val corLucro = if (lucro <= 0) Veredito.RUIM
            else faixa(lucroPct, Criterios.LUCRO_PCT_RUIM, Criterios.LUCRO_PCT_BOM)

        val motivos = mutableListOf<String>()
        if (corKm != Veredito.BOA) motivos += "R$/km " + if (corKm == Veredito.RUIM) "baixo" else "um pouco baixo"
        if (corHora != Veredito.BOA) motivos += "R$/hora " + if (corHora == Veredito.RUIM) "baixo" else "um pouco baixo"

        var veredito = pior(corKm, corHora)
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

        return Avaliacao(veredito, porKm, porHora, lucro, motivos, lucroPorHora, lucroPct, corKm, corHora, corLucro)
    }
}
