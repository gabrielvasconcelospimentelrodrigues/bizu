package com.leitorcorridas

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * "Estou online" para o mapa do painel admin: só a CIDADE e o BAIRRO do embarque da oferta que acabou de ser lida
 * (o motorista está perto dele). Sem GPS, sem endereço, sem corrida. O admin vê só a contagem por região.
 * A chave vem do app logado (presenca_chave no Supabase) e fica aqui: o login de 1 hora não serve para o serviço,
 * que roda horas com a Uber/99 na frente.
 */
object Presenca {
    private const val URL_SUPA = "https://qetlpvcwwfqggprvrizb.supabase.co"
    private const val ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFldGxwdmN3d2ZxZ2dwcnZyaXpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNTAxNDEsImV4cCI6MjExMTcyNjE0MX0.ggWt6sgarkW1Y95Bptr-3Kf4vCW7FZeN15ja3EPaqZc"
    private const val PREFS = "presenca"
    private const val INTERVALO_MS = 4 * 60_000L   // no máximo um aviso a cada 4 min (o painel conta 15 min como online)
    private val fila = Executors.newSingleThreadExecutor()
    @Volatile private var ultimoEm = 0L
    @Volatile private var ultimoLugar = ""

    fun guardarChave(ctx: Context, chave: String) =
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("chave", chave.takeIf { it.length == 48 }).apply()

    fun temChave(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("chave", null) != null

    @Volatile private var ultimo: Triple<String, String?, String>? = null

    /** Uber/99 aberto sem oferta nova (ex.: no meio de uma corrida): repete o último lugar a cada 4 min. */
    fun manter(ctx: Context) { ultimo?.let { (c, b, a) -> avisar(ctx, c, b, a) } }

    fun avisar(ctx: Context, cidade: String?, bairro: String?, app: String) {
        if (cidade == null) return
        ultimo = Triple(cidade, bairro, app)
        val chave = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("chave", null) ?: return
        val agora = System.currentTimeMillis()
        val lugar = "$cidade|$bairro|$app"
        // Mesmo lugar: a cada 4 min. Lugar novo: no máximo a cada 1 min.
        if (agora - ultimoEm < (if (lugar == ultimoLugar) INTERVALO_MS else 60_000L)) return
        ultimoEm = agora; ultimoLugar = lugar
        val corpo = JSONObject().put("p_chave", chave).put("p_cidade", cidade).put("p_bairro", bairro ?: "").put("p_app", app).toString()
        fila.execute {
            runCatching {
                val con = (URL("$URL_SUPA/rest/v1/rpc/presenca_ping").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"; doOutput = true; connectTimeout = 8_000; readTimeout = 8_000
                    setRequestProperty("apikey", ANON); setRequestProperty("Authorization", "Bearer $ANON")
                    setRequestProperty("Content-Type", "application/json")
                }
                con.outputStream.use { it.write(corpo.toByteArray()) }
                val r = con.inputStream.bufferedReader().use { it.readText() }.trim()
                // false = chave apagada no servidor (saiu da conta em outro lugar): para de tentar até o app entregar outra
                if (con.responseCode == 200 && r == "false") guardarChave(ctx, "")
            }.onFailure { ultimoEm = 0L } // sem internet: tenta na próxima oferta
        }
    }
}
