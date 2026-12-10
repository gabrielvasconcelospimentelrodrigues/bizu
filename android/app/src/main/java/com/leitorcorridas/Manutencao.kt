package com.leitorcorridas

import org.json.JSONObject

/**
 * Troca de óleo e revisão por km (aba Carro). O motorista informa o km do painel; entre uma atualização e outra o Bizu
 * estima com a rotina (km por dia × dias por mês ÷ 30). Mesma conta do app.js (kmEstimado / pendenciasCarro).
 * Campos em Criterios.carro: odometro, odometroEm, oleoKm, oleoInt, revisaoKm, revisaoInt.
 */
object Manutencao {
    data class Item(val chave: String, val nome: String, val proxima: Double, val faltam: Double)

    /** Avisa quando faltam até [PERTO_KM] km; e de novo quando passar. */
    const val PERTO_KM = 500.0

    fun kmEstimado(carro: JSONObject, c: Criterios, agora: Long): Double? {
        val odo = carro.optDouble("odometro", 0.0)
        if (odo <= 0) return null
        val dias = (agora - carro.optLong("odometroEm", agora)).coerceAtLeast(0) / 86_400_000.0
        return odo + dias * c.kmPorDia * c.diasPorMes / 30.0
    }

    fun itens(c: Criterios, agora: Long): List<Item> {
        val j = runCatching { JSONObject(c.carro) }.getOrNull() ?: return emptyList()
        val km = kmEstimado(j, c, agora) ?: return emptyList()
        val tipos = buildList {
            if (c.veiculo != "eletrico" && c.veiculo != "bicicleta") add("oleo" to "Troca de óleo")
            if (c.veiculo != "bicicleta") add("revisao" to "Revisão")
        }
        return tipos.mapNotNull { (k, nome) ->
            val ultima = j.optDouble("${k}Km", 0.0)
            val intervalo = j.optDouble("${k}Int", 0.0)
            if (ultima <= 0 || intervalo <= 0) null else Item(k, nome, ultima + intervalo, ultima + intervalo - km)
        }
    }

    /** Fase do aviso: "" (longe), "perto" ou "vencida". */
    fun fase(i: Item) = when { i.faltam <= 0 -> "vencida"; i.faltam <= PERTO_KM -> "perto"; else -> "" }
}
