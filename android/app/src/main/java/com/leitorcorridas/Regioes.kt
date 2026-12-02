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

    /** A cidade que mais aparece (sem ligar para acento); empate: a mais recente. Devolve a grafia mais recente. */
    fun cidadeDaMaioria(recentes: List<String>): String? {
        if (recentes.isEmpty()) return null
        val conta = recentes.groupingBy { normalizar(it) }.eachCount()
        val max = conta.values.max()
        return recentes.asReversed().first { conta[normalizar(it)] == max }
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

    /**
     * {"cidade": "Uberlândia", "baixando": false, "bairros": [{"nome": "Tibery", "n": 12}, {"nome": "Morumbi", "n": 0, "mapa": true}]}
     * Primeiro os vistos nas ofertas (mais vistos primeiro), depois os do mapa que ainda não apareceram.
     */
    fun vistosJson(ctx: Context): String {
        val cidade = Geocodificar.cidade(ctx) ?: return JSONObject().put("cidade", "").put("bairros", JSONArray()).toString()
        semearDoDiario(ctx, cidade)
        baixarBairros(ctx, cidade)
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val k = normalizar(cidade)
        val j = runCatching { JSONObject(p.getString(k, "{}")!!) }.getOrDefault(JSONObject())
        val lista = j.keys().asSequence().map { it to j.optInt(it) }.sortedByDescending { it.second }
            .fold(JSONArray()) { arr, (nome, n) -> arr.put(JSONObject().put("nome", nome).put("n", n)) }
        val vistos = j.keys().asSequence().map(::normalizar).toMutableSet()
        val mapa = runCatching { JSONArray(p.getString("mapa:$k", "[]")!!) }.getOrDefault(JSONArray())
        for (i in 0 until mapa.length()) {
            val nome = mapa.optString(i)
            if (vistos.add(normalizar(nome))) lista.put(JSONObject().put("nome", nome).put("n", 0).put("mapa", true))
        }
        return JSONObject().put("cidade", cidade).put("baixando", baixando.contains(k)).put("bairros", lista).toString()
    }

    // ===== Todos os bairros da cidade, do mapa (OpenStreetMap), uma vez por cidade =====
    private val fila = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val baixando = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private const val UA = "Bizu/1.0 (app pessoal de motorista)"
    private val SERVIDORES = listOf(
        "https://overpass-api.de/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    )

    /** Baixa em segundo plano. Já baixou: não faz nada (refaz depois de 90 dias). Falhou: tenta de novo depois de 1 hora. */
    fun baixarBairros(ctx: Context, cidade: String) {
        val k = normalizar(cidade)
        val p = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val agora = System.currentTimeMillis()
        if (p.contains("mapa:$k") && agora - p.getLong("mapaEm:$k", 0) < 90L * 86_400_000) return
        if (agora - p.getLong("mapaTentou:$k", 0) < 3_600_000) return
        if (!baixando.add(k)) return
        p.edit().putLong("mapaTentou:$k", agora).apply()
        fila.execute {
            try {
                val nomes = buscarNoMapa(cidade)
                if (nomes.isNotEmpty()) p.edit().putString("mapa:$k", JSONArray(nomes).toString()).putLong("mapaEm:$k", agora).apply()
                android.util.Log.i("LEITOR", "regiões: ${nomes.size} bairros do mapa")
            } catch (e: Exception) {
                android.util.Log.w("LEITOR", "regiões: mapa falhou: $e")
            } finally { baixando.remove(k) }
        }
    }

    private fun get(url: String, corpo: String? = null): String {
        val con = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
            setRequestProperty("User-Agent", UA); setRequestProperty("Accept-Language", "pt-BR")
            connectTimeout = 10_000; readTimeout = 60_000
            if (corpo != null) { requestMethod = "POST"; doOutput = true; outputStream.use { it.write(corpo.toByteArray()) } }
        }
        return con.inputStream.bufferedReader().use { it.readText() }
    }

    /** Retângulo da cidade pelo Nominatim, depois os bairros dentro dele pelo Overpass (tenta dois servidores). */
    private fun buscarNoMapa(cidade: String): List<String> {
        val enc = { s: String -> java.net.URLEncoder.encode(s, "UTF-8") }
        val r = JSONArray(get("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&featureType=city&city=" + enc(cidade)))
        if (r.length() == 0) return emptyList()
        val bb = r.getJSONObject(0).getJSONArray("boundingbox") // sul, norte, oeste, leste
        val caixa = "(${bb.getString(0)},${bb.getString(2)},${bb.getString(1)},${bb.getString(3)})"
        val filtro = """["place"~"^(suburb|neighbourhood|quarter)$"]$caixa;"""
        val q = "[out:json][timeout:50];(node$filtro way$filtro rel$filtro);out tags;"
        var erro: Exception? = null
        for (s in SERVIDORES) {
            try { return nomesDoMapa(get(s, "data=" + enc(q)), cidade) } catch (e: Exception) { erro = e }
        }
        throw erro ?: IllegalStateException("sem servidor")
    }

    /** Nomes únicos (sem repetir por acento), em ordem alfabética, sem a própria cidade. */
    private fun nomesDoMapa(json: String, cidade: String): List<String> {
        val el = JSONObject(json).getJSONArray("elements")
        return limparNomes((0 until el.length()).mapNotNull { el.getJSONObject(it).optJSONObject("tags")?.optString("name") }, cidade)
    }

    fun limparNomes(nomes: List<String>, cidade: String): List<String> {
        val vistos = mutableSetOf(normalizar(cidade))
        return nomes.map { it.trim() }
            .filter { it.length in 3..60 && vistos.add(normalizar(it)) }
            .sortedWith(compareBy(java.text.Collator.getInstance(java.util.Locale("pt", "BR"))) { it })
    }
}
