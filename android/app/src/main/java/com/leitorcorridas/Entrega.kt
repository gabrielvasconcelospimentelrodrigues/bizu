package com.leitorcorridas

import org.json.JSONObject

/** Uma oferta de entrega (iFood e afins). [kmTotal] = rota inteira, já com a ida até a coleta. [minutos] = 0 se o app não mostra. */
data class OfertaEntrega(
    val valor: Double,
    val kmTotal: Double,
    val kmColeta: Double = 0.0,
    val minutos: Int = 0,
    val pedidos: Int = 1,
)

/** O que vale a pena numa entrega (Ajustes > Meus apps e entregas). Cada veículo tem o seu. */
data class CriteriosEntrega(
    val valorMin: Double, val kmRuim: Double, val kmBom: Double, val horaBom: Double,
    val maxKmColeta: Double, val maxKmTotal: Double, val maxPedidos: Int,
)

data class AvaliacaoEntrega(
    val veredito: Veredito, val lucro: Double, val porKm: Double, val porHora: Double?, val custo: Double, val motivos: List<String>,
)

/**
 * Nota das entregas, igual às corridas: verde, amarelo ou vermelho. Só avalia: nunca aceita nem recusa nada.
 * Mesma regra e mesmos valores típicos do web/app/entregas.js (mudou lá, muda aqui).
 */
object Entrega {
    /** Ponto de partida por veículo: bike roda pouco e ganha no R$/km; utilitário e caminhão fazem frete. */
    val TIPICO = mapOf(
        "moto" to CriteriosEntrega(7.0, 1.5, 2.5, 25.0, 4.0, 15.0, 2),
        "bicicleta" to CriteriosEntrega(6.0, 1.8, 3.0, 18.0, 2.0, 6.0, 2),
        "carro" to CriteriosEntrega(9.0, 1.4, 2.2, 28.0, 5.0, 20.0, 3),
        "utilitario" to CriteriosEntrega(25.0, 2.0, 3.0, 35.0, 8.0, 60.0, 1),
        "caminhao" to CriteriosEntrega(60.0, 3.0, 4.5, 45.0, 15.0, 150.0, 1),
    )

    fun tipo(c: Criterios) = c.tipoVeiculo.ifBlank { if (c.veiculo == "moto" || c.veiculo == "bicicleta") c.veiculo else "carro" }

    /** Valores salvos pelo app (dentro do JSON completo dos critérios) por cima dos típicos do veículo. */
    fun criterios(c: Criterios): CriteriosEntrega {
        val p = TIPICO[tipo(c)] ?: TIPICO.getValue("carro")
        val e = runCatching { JSONObject(c.resto).optJSONObject("entrega") }.getOrNull() ?: return p
        fun d(k: String, v: Double) = e.optDouble(k, v).takeIf { !it.isNaN() } ?: v
        return CriteriosEntrega(d("valorMin", p.valorMin), d("kmRuim", p.kmRuim), d("kmBom", p.kmBom), d("horaBom", p.horaBom),
            d("maxKmColeta", p.maxKmColeta), d("maxKmTotal", p.maxKmTotal), e.optInt("maxPedidos", p.maxPedidos))
    }

    fun avaliar(o: OfertaEntrega, c: Criterios): AvaliacaoEntrega {
        val e = criterios(c)
        val km = o.kmTotal.coerceAtLeast(0.1)
        val custo = c.custoPorKm * km
        val lucro = o.valor - custo
        val porKm = o.valor / km
        val porHora = if (o.minutos > 0) o.valor / o.minutos * 60 else null
        // R$/km e R$/hora juntos (um bom compensa o outro); limites deixam amarelo; mínimo e prejuízo deixam vermelho.
        val cKm = RideEvaluator.faixa(porKm, e.kmRuim, e.kmBom)
        val cH = porHora?.let { RideEvaluator.faixa(it, e.horaBom * 0.6, e.horaBom) } ?: cKm
        var v = RideEvaluator.combinar(cKm, cH)
        val m = mutableListOf<String>()
        fun alerta(t: String) { if (v == Veredito.BOA) v = Veredito.MEDIA; m += t }
        fun ruim(t: String) { v = Veredito.RUIM; m += t }
        if (cKm != Veredito.BOA) m += "só ${brl(porKm)}/km"
        if (porHora != null && cH != Veredito.BOA) m += "só ${brl(porHora)}/hora"
        if (o.valor < e.valorMin) ruim("abaixo do mínimo de ${brl(e.valorMin)}")
        if (lucro <= 0) ruim("dá prejuízo")
        if (o.kmColeta > e.maxKmColeta) alerta("coleta longe (${km1(o.kmColeta)} km)")
        if (km > e.maxKmTotal) alerta("rota longa (${km1(km)} km)")
        if (o.pedidos > e.maxPedidos) alerta("${o.pedidos} pedidos juntos")
        return AvaliacaoEntrega(v, lucro, porKm, porHora, custo, m)
    }

    /** Liga a leitura de um app de entrega: marcado em "Meus apps" (quem nunca marcou nada também lê, para testar). */
    fun appLigado(c: Criterios, app: String): Boolean {
        val a = runCatching { JSONObject(c.resto).optJSONArray("appsTrabalho") }.getOrNull() ?: return true
        return (0 until a.length()).any { a.optString(it) == app }
    }

    /** Converte para o mesmo cartão das corridas (coleta no lugar do embarque; pedidos a mais viram "paradas"). */
    fun paraCartao(o: OfertaEntrega, c: Criterios): Pair<RideOffer, Avaliacao> {
        val e = criterios(c); val a = avaliar(o, c)
        val oferta = RideOffer(valor = o.valor, kmBusca = o.kmColeta, minBusca = 0, kmViagem = (o.kmTotal - o.kmColeta).coerceAtLeast(0.0),
            minViagem = o.minutos, paradas = (o.pedidos - 1).coerceAtLeast(0), categoria = null)
        val pct = if (o.valor > 0) a.lucro / o.valor else 0.0
        val corKm = RideEvaluator.faixa(a.porKm, e.kmRuim, e.kmBom)
        val corHora = a.porHora?.let { RideEvaluator.faixa(it, e.horaBom * 0.6, e.horaBom) } ?: a.veredito
        val corLucro = if (a.lucro <= 0) Veredito.RUIM else RideEvaluator.faixa(pct, Criterios.LUCRO_PCT_RUIM, Criterios.LUCRO_PCT_BOM)
        return oferta to Avaliacao(a.veredito, a.porKm, a.porHora ?: 0.0, a.lucro, a.motivos,
            lucroPorHora = if (o.minutos > 0) a.lucro / o.minutos * 60 else 0.0, lucroPct = pct, corKm = corKm, corHora = corHora, corLucro = corLucro)
    }

    private fun brl(v: Double) = "R$ " + String.format(java.util.Locale("pt", "BR"), "%.2f", v)
    private fun km1(v: Double) = String.format(java.util.Locale("pt", "BR"), "%.1f", v)
}
