package com.leitorcorridas

/**
 * Lê a oferta do iFood para Entregadores a partir do texto da tela (acessibilidade ou imagem).
 * Formato visto em 2026-12-26 (pedido somado à rota):
 *   "Aceita adicionar novo pedido na rota atual?  Valor e distância total atualizados  R$ 25,81  15 km
 *    Coleta 1  Entrega 1  Entrega 2"
 * O valor e os km são da rota inteira. Pedidos = maior "Entrega N" (ou "N pedidos/entregas").
 * Telas sem km (saldo "R$ ••••", ganhos) não contam como oferta.
 */
object EntregaParser {
    private val VALOR = Regex("""(?<![+\d])R\$\s?(\d{1,3}(?:\.\d{3})*(?:,\d{2})|\d+(?:[.,]\d{2})?)""")
    private val KM = Regex("""(\d+(?:[.,]\d+)?)\s?km\b""", RegexOption.IGNORE_CASE)
    private val MIN = Regex("""(\d+)\s?min\b""", RegexOption.IGNORE_CASE)
    private val ENTREGA_N = Regex("""\bEntrega\s?(\d{1,2})\b""", RegexOption.IGNORE_CASE)
    private val N_PEDIDOS = Regex("""\b(\d{1,2})\s?(?:pedidos|entregas)\b""", RegexOption.IGNORE_CASE)
    private val COLETA_KM = Regex("""coleta[^R\d]{0,25}?(\d+(?:[.,]\d+)?)\s?km""", RegexOption.IGNORE_CASE)
    /** Só é oferta se a tela fala de pedido/rota (evita ler a tela de ganhos ou o histórico). */
    private val GATILHO = Regex("""aceita|aceitar|novo pedido|nova rota|rota|coleta|entrega""", RegexOption.IGNORE_CASE)

    private fun num(s: String): Double = s.replace(".", "").replace(',', '.').toDoubleOrNull()
        ?: s.replace(',', '.').toDoubleOrNull() ?: 0.0

    fun parse(texto: String): OfertaEntrega? {
        val t = texto.replace('\u00A0', ' ')
        if (!GATILHO.containsMatchIn(t)) return null
        val v = VALOR.find(t) ?: return null
        val valor = num(v.groupValues[1]).takeIf { it in 1.0..2_000.0 } ?: return null
        // km da rota: o primeiro "N km" depois do valor (é o par "R$ 25,81 · 15 km"); se não houver, o maior da tela
        val col = COLETA_KM.find(t)
        val kms = KM.findAll(t).filter { col == null || it.range.last != col.range.last }.toList()   // o km da coleta não é o da rota
        if (kms.isEmpty()) return null
        val total = kms.firstOrNull { t.substring(it.range.last + 1).take(15).contains("total", true) }
            ?: kms.firstOrNull { it.range.first > v.range.last } ?: kms.maxBy { num(it.groupValues[1]) }
        val kmTotal = num(total.groupValues[1]).takeIf { it in 0.1..500.0 } ?: return null
        val kmColeta = col?.let { num(it.groupValues[1]) }?.takeIf { it < kmTotal } ?: 0.0
        val minutos = MIN.find(t)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it in 1..600 } ?: 0
        val pedidos = maxOf(1, ENTREGA_N.findAll(t).mapNotNull { it.groupValues[1].toIntOrNull() }.maxOrNull() ?: 1,
            N_PEDIDOS.find(t)?.groupValues?.get(1)?.toIntOrNull() ?: 1).coerceAtMost(20)
        return OfertaEntrega(valor, kmTotal, kmColeta, minutos, pedidos)
    }

    /** "Aceita adicionar novo pedido na rota atual?": o valor já é o da rota somada. */
    fun somaNaRota(texto: String) = texto.contains("adicionar", ignoreCase = true) && texto.contains("rota", ignoreCase = true)
}
