package com.leitorcorridas

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer

/** Aviso de região: não muda o veredito, aparece numa faixa própria (outra cor e outro mascote). */
data class AlertaRegiao(val tipo: String, val onde: String, val bairro: String) // tipo: evitar | preferir; onde: destino | embarque

/**
 * Regiões que o motorista evita ou prefere, por bairro e por cidade.
 * O bairro vem do próprio endereço da oferta: "Av. Lidormira Borges do Nascimento, 2005, Shopping Park, Uberlândia".
 * Marcações em Criterios.regioes: {"Uberlândia": {"Shopping Park": "evitar", "Centro": "preferir"}}.
 */
object Regioes {

    /** "Bairro Tibery" = "bairro tibery" = "Tibery" (sem acento, minúsculo, sem "bairro"). */
    fun normalizar(s: String): String =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("""\p{Mn}+"""), "")
            .lowercase().replace(Regex("""\s+"""), " ").trim().removePrefix("bairro ").trim()

    private fun limpar(b: String) = b.trim()
        .replace(Regex("""^\d+\s*-\s*"""), "")          // "1111 - Tibery"
        .replace(Regex("""\s*-\s*[A-Z]{2}$"""), "")      // "Centro - MG"
        .replace(Regex("""^bairro\s+""", RegexOption.IGNORE_CASE), "")
        .trim()

    /**
     * Bairro de um endereço. [cidade] = cidade conhecida (o último pedaço do endereço só conta como cidade
     * se for ela, ou se o endereço tiver 3 pedaços ou mais e a cidade ainda não for conhecida).
     * "Rua X, Uberlândia" (sem bairro) → null.
     */
    fun bairro(endereco: String?, cidade: String?): String? {
        val p = endereco?.split(',')?.map { it.trim() }?.filter { it.isNotEmpty() } ?: return null
        if (p.size < 2) return null
        val ultimoEhCidade = if (cidade != null) normalizar(p.last()) == normalizar(cidade) ||
            normalizar(p.last()).startsWith(normalizar(cidade) + " -") else p.size >= 3
        val resto = if (ultimoEhCidade) p.dropLast(1) else p
        if (resto.size < 2) return null // só a rua
        val b = limpar(resto.last())
        if (b.length < 3 || b.equals("S/N", true) || b.count(Char::isDigit) > b.length / 2) return null // é número
        if (cidade != null && normalizar(b) == normalizar(cidade)) return null
        return b.take(60)
    }

    /** Marcações da cidade, com o nome normalizado como chave: {"shopping park": "evitar"}. */
    fun marcacoes(c: Criterios, cidade: String?): Map<String, String> = runCatching {
        val j = JSONObject(c.regioes)
        val chave = j.keys().asSequence().firstOrNull { cidade == null || normalizar(it) == normalizar(cidade) } ?: return emptyMap()
        val m = j.optJSONObject(chave) ?: return emptyMap()
        m.keys().asSequence().associate { normalizar(it) to m.optString(it) }
    }.getOrDefault(emptyMap())

    /** Para o "Ver exemplo": o primeiro bairro marcado (evitar antes de preferir), como se fosse o destino. */
    fun exemplo(c: Criterios, cidade: String?): AlertaRegiao? = runCatching {
        val j = JSONObject(c.regioes)
        val chave = j.keys().asSequence().firstOrNull { cidade == null || normalizar(it) == normalizar(cidade) } ?: return null
        val m = j.optJSONObject(chave) ?: return null
        val itens = m.keys().asSequence().map { it to m.optString(it) }.filter { it.second == "evitar" || it.second == "preferir" }
        itens.sortedBy { if (it.second == "evitar") 0 else 1 }.firstOrNull()?.let { (nome, tipo) -> AlertaRegiao(tipo, "destino", nome) }
    }.getOrNull()

    /** Avisos da oferta, conforme "destino", "embarque" ou "ambos" (Ajustes → Regiões). Evitar vem antes de preferir. */
    fun verificar(c: Criterios, marcas: Map<String, String>, cidade: String?, o: RideOffer): List<AlertaRegiao> {
        if (!c.regiaoAtiva || marcas.isEmpty()) return emptyList()
        val onde = buildList {
            if (c.regiaoOnde != "embarque") add("destino" to o.destino)
            if (c.regiaoOnde != "destino") add("embarque" to o.embarque)
        }
        return onde.mapNotNull { (lugar, end) ->
            val b = bairro(end, cidade) ?: return@mapNotNull null
            when (marcas[normalizar(b)]) {
                "evitar" -> AlertaRegiao("evitar", lugar, b)
                "preferir" -> AlertaRegiao("preferir", lugar, b)
                else -> null
            }
        }.sortedBy { if (it.tipo == "evitar") 0 else 1 }
    }

    // ===== Bairros vistos (a lista dos Ajustes se monta sozinha, por cidade) =====
    private const val PREFS = "regioes_vistas"

    fun registrarVistos(ctx: Context, cidade: String?, vararg enderecos: String?) {
        if (cidade == null) return
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val k = normalizar(cidade)
        val j = runCatching { JSONObject(p.getString(k, "{}")!!) }.getOrDefault(JSONObject())
        var mudou = false
        enderecos.forEach { e ->
            val b = bairro(e, cidade) ?: return@forEach
            // Mesmo bairro escrito de outro jeito ("Tibery" / "Bairro Tibery"): soma no que já existe
            val nome = j.keys().asSequence().firstOrNull { normalizar(it) == normalizar(b) } ?: b
            j.put(nome, j.optInt(nome, 0) + 1); mudou = true
        }
        if (mudou) p.edit().putString(k, j.toString()).putString("nome:$k", cidade).apply()
    }

    /**
     * Primeira vez (ou depois de reinstalar): monta a lista com as ofertas que já estão no diário,
     * para o motorista não começar com a lista vazia.
     */
    private val reDiario = Regex("""RideOffer\(.*?embarque=(.*?), destino=(.*?)\) =>""")
    private fun semearDoDiario(ctx: Context, cidade: String) {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (p.getBoolean("semeado", false)) return
        p.edit().putBoolean("semeado", true).apply()
        runCatching {
            java.io.File(ctx.filesDir, "diagnostico.txt").forEachLine { l ->
                reDiario.find(l)?.let { m -> registrarVistos(ctx, cidade, m.groupValues[1].takeIf { it != "null" }, m.groupValues[2].takeIf { it != "null" }) }
            }
        }
    }

    /** {"cidade": "Uberlândia", "bairros": [{"nome": "Tibery", "n": 12}, ...]} da cidade atual (mais vistos primeiro). */
    fun vistosJson(ctx: Context): String {
        val cidade = Geocodificar.cidade(ctx) ?: return JSONObject().put("cidade", "").put("bairros", JSONArray()).toString()
        semearDoDiario(ctx, cidade)
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val j = runCatching { JSONObject(p.getString(normalizar(cidade), "{}")!!) }.getOrDefault(JSONObject())
        val lista = j.keys().asSequence().map { it to j.optInt(it) }.sortedByDescending { it.second }
            .fold(JSONArray()) { arr, (nome, n) -> arr.put(JSONObject().put("nome", nome).put("n", n)) }
        return JSONObject().put("cidade", cidade).put("bairros", lista).toString()
    }
}
