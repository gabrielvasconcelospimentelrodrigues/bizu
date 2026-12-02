package com.leitorcorridas

import org.json.JSONObject
import java.util.Calendar

/**
 * Quanto cada categoria (UberX, Comfort, Black, Pop...) costuma pagar por uma viagem na cidade do motorista.
 * O Bizu aprende sozinho com as ofertas que lê (valor sem o dinâmico × km e minutos da viagem);
 * o motorista pode digitar a tarifa da categoria em Ajustes → Categorias (vale mais que a aprendida).
 *
 * Normal da viagem = máximo(mínimo, base + porKm × km + porMin × min).
 */
data class Tarifa(
    val base: Double, val porKm: Double, val porMin: Double, val minimo: Double,
    val ofertas: Int = 0, val manual: Boolean = false,
) {
    fun normal(km: Double, min: Int) = maxOf(minimo, base + porKm * km + porMin * min)
}

object Tarifas {
    /** Mínimo de ofertas de uma categoria para confiar na tarifa aprendida. */
    const val MIN_OFERTAS = 12
    private const val JANELA_MS = 60L * 24 * 3600_000 // últimos 60 dias

    /** Linha do histórico: momento;valor;km;min;veredito;app;status;valorPago;categoria;kmViagem;minViagem;adicional */
    data class Ponto(val km: Double, val min: Int, val valor: Double)

    fun pontos(historico: String, agora: Long = System.currentTimeMillis()): Map<String, List<Ponto>> =
        historico.lineSequence().mapNotNull { l ->
            val p = l.split(';')
            val ts = p.getOrNull(0)?.toLongOrNull() ?: return@mapNotNull null
            if (agora - ts > JANELA_MS) return@mapNotNull null
            val cat = p.getOrNull(8)?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val km = p.getOrNull(9)?.toDoubleOrNull() ?: return@mapNotNull null
            val min = p.getOrNull(10)?.toIntOrNull() ?: return@mapNotNull null
            val valor = p.getOrNull(1)?.toDoubleOrNull() ?: return@mapNotNull null
            val adic = p.getOrNull(11)?.toDoubleOrNull() ?: 0.0
            if (km <= 0 || valor - adic <= 0) return@mapNotNull null
            "${p[5]}:$cat" to Ponto(km, min, valor - adic)
        }.groupBy({ it.first }, { it.second }).mapValues { (_, v) -> v.takeLast(400) }

    fun aprender(historico: String, agora: Long = System.currentTimeMillis()): Map<String, Tarifa> =
        pontos(historico, agora).mapNotNull { (k, v) -> ajustar(v)?.let { k to it } }.toMap()

    /**
     * Mínimo = o menor valor que se repete (a tarifa mínima aparece muitas vezes igual, ex.: R$ 6,42).
     * O resto (acima do mínimo) entra numa regressão valor = base + a·km + b·min; coeficiente negativo
     * não faz sentido, então cai para um modelo mais simples.
     */
    fun ajustar(pts: List<Ponto>): Tarifa? {
        if (pts.size < MIN_OFERTAS) return null
        val contagem = pts.groupingBy { Math.round(it.valor * 100) }.eachCount()
        val mediana = pts.map { it.valor }.sorted()[pts.size / 2]
        val minimo = contagem.filter { (v, n) -> n >= 2 && v / 100.0 <= mediana }.keys.minOrNull()?.div(100.0) ?: 0.0
        val acima = pts.filter { it.valor > minimo + 0.30 }.ifEmpty { pts }

        fun ok(c: DoubleArray?) = c != null && c.all { it >= 0 }
        val x3 = acima.map { doubleArrayOf(1.0, it.km, it.min.toDouble()) }
        val y = acima.map { it.valor }
        minimosQuadrados(x3, y)?.takeIf(::ok)?.let { return Tarifa(it[0], it[1], it[2], minimo, pts.size) }
        minimosQuadrados(acima.map { doubleArrayOf(it.km, it.min.toDouble()) }, y)?.takeIf(::ok)
            ?.let { return Tarifa(0.0, it[0], it[1], minimo, pts.size) }
        minimosQuadrados(acima.map { doubleArrayOf(1.0, it.km) }, y)?.takeIf(::ok)
            ?.let { return Tarifa(it[0], it[1], 0.0, minimo, pts.size) }
        val porKm = acima.map { it.valor / it.km }.sorted()[acima.size / 2]
        return Tarifa(0.0, porKm, 0.0, minimo, pts.size)
    }

    /** Mínimos quadrados pelas equações normais (poucas variáveis). null se não tiver solução. */
    internal fun minimosQuadrados(x: List<DoubleArray>, y: List<Double>): DoubleArray? {
        val n = x.firstOrNull()?.size ?: return null
        if (x.size < n + 2) return null
        val m = Array(n) { i -> DoubleArray(n + 1) { j ->
            if (j < n) x.indices.sumOf { k -> x[k][i] * x[k][j] } else x.indices.sumOf { k -> x[k][i] * y[k] }
        } }
        for (c in 0 until n) {
            val piv = (c until n).maxBy { Math.abs(m[it][c]) }
            if (Math.abs(m[piv][c]) < 1e-9) return null
            val t = m[c]; m[c] = m[piv]; m[piv] = t
            for (r in 0 until n) if (r != c) {
                val f = m[r][c] / m[c][c]
                for (j in c..n) m[r][j] -= f * m[c][j]
            }
        }
        return DoubleArray(n) { m[it][n] / m[it][it] }
    }

    /** Tarifas digitadas em Ajustes, no formato {"uber:Comfort":{"base":..,"km":..,"min":..,"minimo":..}}. */
    fun manuais(c: Criterios): Map<String, Tarifa> = runCatching {
        val j = JSONObject(c.tarifasManuais)
        j.keys().asSequence().mapNotNull { k ->
            val t = j.optJSONObject(k) ?: return@mapNotNull null
            val km = t.optDouble("km", 0.0)
            if (km <= 0) return@mapNotNull null
            k to Tarifa(t.optDouble("base", 0.0), km, t.optDouble("min", 0.0), t.optDouble("minimo", 0.0), manual = true)
        }.toMap()
    }.getOrDefault(emptyMap())

    /** Tarifa que vale para a categoria: a digitada, senão a aprendida. */
    fun daCategoria(c: Criterios, aprendidas: Map<String, Tarifa>, app: String, categoria: String?): Tarifa? {
        val k = "$app:${categoria ?: return null}"
        return manuais(c)[k] ?: aprendidas[k]
    }

    /** JSON para a tela de Ajustes: {"uber:UberX":{"base":..,"km":..,"min":..,"minimo":..,"ofertas":..}} */
    fun paraJson(t: Map<String, Tarifa>): String = JSONObject().apply {
        t.forEach { (k, v) ->
            put(k, JSONObject().put("base", v.base).put("km", v.porKm).put("min", v.porMin)
                .put("minimo", v.minimo).put("ofertas", v.ofertas))
        }
    }.toString()
}

/** Modo meta: "faltam 37 corridas para Liberar o Comfort". Conta as corridas aceitas desde que a meta foi marcada. */
object Meta {
    data class Progresso(val feitas: Int, val total: Int, val custo: Double, val custoHoje: Double) {
        val faltam get() = (total - feitas).coerceAtLeast(0)
        val pct get() = if (total > 0) (feitas.toDouble() / total).coerceAtMost(1.0) else 0.0
    }

    /**
     * [custo] = quanto as corridas que deram prejuízo (pelos seus custos) tiraram do bolso desde o início da meta:
     * é o "preço" de bater a meta aceitando corrida ruim.
     */
    fun progresso(historico: String, c: Criterios, agora: Long = System.currentTimeMillis()): Progresso? {
        if (!c.metaAtiva || c.metaTotal <= 0) return null
        val hoje = Calendar.getInstance().apply {
            timeInMillis = agora; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        var n = 0; var custo = 0.0; var custoHoje = 0.0
        historico.lineSequence().forEach { l ->
            val p = l.split(';')
            val ts = p.getOrNull(0)?.toLongOrNull() ?: return@forEach
            if (ts < c.metaInicio || p.getOrNull(6) != "aceita") return@forEach
            val app = p.getOrNull(5) ?: ""
            if (c.metaApp != "todas" && app != c.metaApp) return@forEach
            n++
            val valor = p.getOrNull(7)?.toDoubleOrNull() ?: p.getOrNull(1)?.toDoubleOrNull() ?: return@forEach
            val lucro = valor - (p.getOrNull(2)?.toDoubleOrNull() ?: 0.0) * c.custoPorKm
            if (lucro < 0) { custo -= lucro; if (ts >= hoje) custoHoje -= lucro }
        }
        return Progresso(c.metaFeitas + n, c.metaTotal, custo, custoHoje)
    }

    /** A meta conta corridas deste app? */
    fun contaPara(c: Criterios, app: String) = c.metaAtiva && (c.metaApp == "todas" || c.metaApp == app)
}
