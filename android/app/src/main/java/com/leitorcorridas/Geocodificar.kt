package com.leitorcorridas

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

/**
 * Endereço -> coordenadas usando o Nominatim (OpenStreetMap): gratuito e sem chave.
 * Regras de uso deles: no máximo 1 busca por segundo e identificar o app — por isso o cache.
 */
object Geocodificar {
    private val fila = Executors.newSingleThreadExecutor()
    private val principal = Handler(Looper.getMainLooper())
    // Lido na thread principal e gravado na fila: precisa ser seguro entre threads.
    // ConcurrentHashMap não aceita null, então "não achou" vira NAO_ACHOU.
    private val NAO_ACHOU = Double.NaN to Double.NaN
    private val cache = java.util.concurrent.ConcurrentHashMap<String, Pair<Double, Double>>()
    private var ultimaBusca = 0L

    /** Devolve (lat, lon) na thread principal, ou null se não achar. */
    fun buscar(ctx: Context, endereco: String, aoAchar: (Pair<Double, Double>?) -> Unit) {
        val consulta = completarCidade(ctx, endereco)
        cache[consulta]?.let { aoAchar(it.takeIf { p -> p !== NAO_ACHOU }); return }
        fila.execute {
            val r = runCatching {
                val espera = 1_100 - (System.currentTimeMillis() - ultimaBusca)
                if (espera > 0) Thread.sleep(espera)
                ultimaBusca = System.currentTimeMillis()
                val url = URL("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=" +
                    URLEncoder.encode(consulta, "UTF-8"))
                val con = (url.openConnection() as HttpURLConnection).apply {
                    setRequestProperty("User-Agent", "Bizu/1.0 (app pessoal de motorista)")
                    setRequestProperty("Accept-Language", "pt-BR")
                    connectTimeout = 6_000; readTimeout = 6_000
                }
                val a = JSONArray(con.inputStream.bufferedReader().use { it.readText() })
                if (a.length() == 0) null
                else a.getJSONObject(0).let { it.getString("lat").toDouble() to it.getString("lon").toDouble() }
            }.onFailure { Log.w("LEITOR", "mapa: busca falhou: $it") }.getOrNull()
            cache[consulta] = r ?: NAO_ACHOU
            principal.post { aoAchar(r) }
        }
    }

    // ===== Cidade: o 99 às vezes manda o endereço sem a cidade =====
    private const val PREFS = "mapa"

    /**
     * Aprende a cidade pelo último pedaço de endereços completos (ex.: "..., Tibery, Uberlândia").
     * Vale a cidade que mais apareceu nos últimos [RECENTES] endereços: uma corrida para outra cidade não troca tudo.
     */
    fun aprenderCidade(ctx: Context, endereco: String?) {
        val partes = endereco?.split(',')?.map { it.trim() } ?: return
        if (partes.size < 3) return
        val cidade = partes.last()
        if (cidade.length !in 3..40 || cidade.any(Char::isDigit)) return
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val recentes = (p.getString("recentes", "")!!.split('|').filter { it.isNotBlank() } + cidade).takeLast(RECENTES)
        val antes = p.getString("cidade", null)
        val agora = Regioes.cidadeDaMaioria(recentes) ?: return
        p.edit().putString("recentes", recentes.joinToString("|")).putString("cidade", agora).apply()
        if (antes == null || Regioes.normalizar(antes) != Regioes.normalizar(agora)) Regioes.baixarBairros(ctx, agora)
    }

    private const val RECENTES = 20


    /** Cidade onde o motorista está rodando: a que ele digitou ou, sem ela, a aprendida pelos endereços da Uber. */
    fun cidade(ctx: Context): String? = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).let { p ->
        p.getString("cidade_fixa", null)?.takeIf { it.isNotBlank() } ?: p.getString("cidade", null)
    }

    /** O motorista digitou a cidade (igual ao iPhone). Vazio = exclui a cidade (a digitada e a aprendida). */
    fun definirCidade(ctx: Context, nome: String) {
        val n = nome.trim()
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        if (n.isEmpty()) p.remove("cidade_fixa").remove("cidade").remove("recentes").apply()
        else { p.putString("cidade_fixa", n).apply(); Regioes.baixarBairros(ctx, n) }
    }

    private fun completarCidade(ctx: Context, endereco: String): String {
        val cidade = cidade(ctx)
        return if (cidade != null && !endereco.contains(cidade, ignoreCase = true)) "$endereco, $cidade" else endereco
    }
}
