package com.leitorcorridas

import java.util.Calendar

/**
 * Textos e contas do cartão da corrida (só exibição: a nota vem do RideEvaluator, que não muda).
 * A mesma lógica existe em assets/www/app.js (bizuDiz / dinheiro / lucroHoje): mantenha as duas iguais.
 */
object BizuDiz {

    private fun reais(v: Double) = "R$ %.2f".format(v).replace('.', ',')
    private fun km(v: Double) = "%.1f km".format(v).replace('.', ',')

    /** Junta "a", "a e b", "a, b e c". */
    private fun juntar(p: List<String>) = when (p.size) {
        0 -> ""
        1 -> p[0]
        else -> p.dropLast(1).joinToString(", ") + " e " + p.last()
    }

    /** O que pesa contra a corrida, em português falado (na ordem em que o motorista se importa). */
    private fun pesos(o: RideOffer, a: Avaliacao, c: Criterios): List<String> = buildList {
        if (a.corKm != Veredito.BOA) add(if (a.corKm == Veredito.RUIM) "o R$ por km baixo" else "o R$ por km um pouco baixo")
        if (a.corHora != Veredito.BOA) add(if (a.corHora == Veredito.RUIM) "o R$ por hora baixo" else "o R$ por hora um pouco baixo")
        if (c.alertaPassageiroNovo && o.passageiroNovo) add("passageiro novo")
        o.nota?.let { if (it < c.notaMinima) add("nota %.2f do passageiro".format(it).replace('.', ',')) }
        if (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca) add("embarque a ${km(o.kmBusca)}")
        else if (c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca) add("embarque de ${o.minBusca} min")
        if (c.alertaParadas && o.paradas > 0) add(if (o.paradas == 1) "1 parada" else "${o.paradas} paradas")
        if ((c.maxKmTotal > 0 && o.kmTotal > c.maxKmTotal) || (c.maxMinTotal > 0 && o.minTotal > c.maxMinTotal)) add("corrida longa")
        a.pctNormal?.let { if (c.limiteCategoria > 0 && it < -c.limiteCategoria / 100.0) add("paga ${pct(-it)} abaixo do normal do ${a.categoria}") }
    }

    private fun pct(v: Double) = "%.0f%%".format(v * 100)

    /** [meta] = progresso do modo meta, quando a corrida conta para ela. */
    fun frase(o: RideOffer, a: Avaliacao, c: Criterios, meta: Meta.Progresso? = null): String {
        val base = fraseBase(o, a, c)
        if (meta == null || meta.faltam == 0) return base
        val falta = if (meta.faltam == 1) "falta 1" else "faltam ${meta.faltam}"
        return when (a.veredito) {
            Veredito.BOA -> "$base Ainda conta para a meta: $falta."
            else -> "$base Se for pela meta, conta: $falta."
        }
    }

    private fun fraseBase(o: RideOffer, a: Avaliacao, c: Criterios): String {
        val p = pesos(o, a, c)
        return when (a.veredito) {
            Veredito.BOA ->
                (when {
                    a.corKm == Veredito.BOA && a.corHora == Veredito.BOA -> "Pagou bem por km e por hora"
                    a.corKm == Veredito.BOA -> "Pagou bem por km, e isso compensa o tempo"
                    else -> "Pagou bem pelo tempo, e isso compensa o km"
                }) +
                    (if (o.kmBusca > 0 && o.kmBusca <= 1.5) ", e o passageiro está pertinho" else "") +
                    (a.pctNormal?.takeIf { it >= 0.10 }?.let { ", ${pct(it)} acima do normal do ${a.categoria}" } ?: "") + ". Pode ir."
            Veredito.MEDIA ->
                if (a.corKm == Veredito.BOA && a.corHora == Veredito.BOA && p.isNotEmpty())
                    "O valor é ok, mas ${juntar(p)} ${if (p.size == 1) "deixa" else "deixam"} o lucro apertado."
                else juntar(p).replaceFirstChar { it.uppercase() }.ifEmpty { "Corrida no limite" } + ". Pense antes."
            Veredito.RUIM -> {
                val custo = o.valor - a.lucroEstimado
                val longe = o.kmBusca >= 3.0 || (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca)
                when {
                    a.lucroEstimado <= 0 ->
                        "Você gastaria ${reais(custo)} para ganhar ${reais(o.valor)}" +
                            (if (longe) " e ainda buscaria o passageiro a ${km(o.kmBusca)}" else "") + ". Melhor passar."
                    c.valorMinimo > 0 && o.valor < c.valorMinimo -> "Abaixo do seu mínimo de ${reais(c.valorMinimo)}. Melhor passar."
                    else -> "Paga pouco: ${juntar(p).ifEmpty { "lucro baixo" }}. Melhor passar."
                }
            }
        }
    }

    /** Para onde vai o dinheiro da corrida. Prejuízo > 0 quando o custo passa do valor. */
    data class Dinheiro(val combustivel: Double, val outros: Double, val lucro: Double) {
        val prejuizo get() = if (lucro < 0) -lucro else 0.0
    }

    fun dinheiro(o: RideOffer, a: Avaliacao, c: Criterios): Dinheiro {
        val comb = o.kmTotal * c.combustivelPorKm
        val outros = o.kmTotal * (c.custoPorKm - c.combustivelPorKm)
        return Dinheiro(comb, outros, a.lucroEstimado)
    }

    /**
     * Início do turno, igual ao app.js (renderInicio): começa na oferta depois da última pausa de 4 h,
     * no máximo 18 h atrás. Sem turno em andamento, a meia-noite de hoje.
     */
    fun inicioTurno(historico: String, agora: Long = System.currentTimeMillis()): Long {
        val meiaNoite = Calendar.getInstance().apply {
            timeInMillis = agora; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val reais = historico.lineSequence().mapNotNull { l ->
            val p = l.split(';')
            if (p.getOrNull(5) == "manual") null else p.getOrNull(0)?.toLongOrNull()
        }.filter { it <= agora }.sorted().toList()
        val h4 = 4 * 3_600_000L; val h18 = 18 * 3_600_000L
        if (reais.isEmpty() || agora - reais.last() >= h4) return meiaNoite
        var i = reais.size - 1
        while (i > 0 && reais[i] - reais[i - 1] < h4 && agora - reais[i - 1] < h18) i--
        return minOf(meiaNoite, reais[i])
    }

    /**
     * Lucro das corridas aceitas no turno (ver [inicioTurno]), com o custo por km de agora.
     * Histórico: momento;valor;km;min;veredito;app;status
     */
    fun lucroHoje(historico: String, c: Criterios, agora: Long = System.currentTimeMillis()): Double {
        val ini = inicioTurno(historico, agora)
        return historico.lineSequence().mapNotNull { l ->
            val p = l.split(';')
            val ts = p.getOrNull(0)?.toLongOrNull() ?: return@mapNotNull null
            if (ts < ini || p.getOrNull(6) != "aceita") return@mapNotNull null
            // 8º campo = o que a Uber pagou de fato ("Última viagem"); sem ele, o valor da oferta
            val valor = p.getOrNull(7)?.toDoubleOrNull() ?: p[1].toDoubleOrNull() ?: return@mapNotNull null
            val km = p.getOrNull(2)?.toDoubleOrNull() ?: 0.0
            valor - km * c.custoPorKm
        }.sum()
    }
}
