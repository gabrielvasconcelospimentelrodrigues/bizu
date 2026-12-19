package com.leitorcorridas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Avisos que o admin manda pelo painel (tabela comunicados no Supabase). O app pergunta a cada 10 min enquanto
 * o serviço lê a tela e quando o app abre, e mostra como notificação. O público (teste, assinantes...) vem do
 * estado da assinatura que o app guarda aqui.
 */
object Comunicados {
    private const val URL_SUPA = "https://qetlpvcwwfqggprvrizb.supabase.co"
    private const val ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFldGxwdmN3d2ZxZ2dwcnZyaXpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNTAxNDEsImV4cCI6MjExMTcyNjE0MX0.ggWt6sgarkW1Y95Bptr-3Kf4vCW7FZeN15ja3EPaqZc"
    private const val PREFS = "comunicados"
    private const val CANAL = "avisos"
    private const val INTERVALO_MS = 10 * 60_000L
    private val fila = Executors.newSingleThreadExecutor()
    @Volatile private var ultimaVez = 0L

    fun guardarEstado(ctx: Context, estado: String) =
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("estado", estado.take(20)).apply()

    /** [agora] = true quando o app abre (ignora o intervalo). */
    fun verificar(ctx: Context, agora: Boolean = false) {
        val t = System.currentTimeMillis()
        if (!agora && t - ultimaVez < INTERVALO_MS) return
        ultimaVez = t
        val app = ctx.applicationContext
        fila.execute {
            // Como ler a tela (escolha do admin). Sem internet ou resposta antiga: fica como está.
            runCatching { chamar("config_publica", "{}")?.let { ModoLeitura.receber(app, JSONObject(it).optString("leitura_android")) } }
            runCatching {
                val p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                val desde = p.getLong("ultimo", 0L)
                val corpo = JSONObject().put("p_desde", desde).put("p_estado", p.getString("estado", "nenhuma")).toString()
                val lista = JSONArray(chamar("comunicados_novos", corpo) ?: return@runCatching)
                var maior = desde
                for (i in 0 until lista.length()) {
                    val c = lista.getJSONObject(i)
                    mostrar(app, c.getLong("id"), c.getString("titulo"), c.getString("corpo"), c.optString("url").takeIf { it.startsWith("https://") })
                    maior = maxOf(maior, c.getLong("id"))
                }
                if (maior > desde) p.edit().putLong("ultimo", maior).apply()
            }.onFailure { ultimaVez = 0L }   // sem internet: tenta de novo na próxima
        }
    }

    /** Chama uma função pública do Supabase; null se a resposta não for 200. */
    private fun chamar(funcao: String, corpo: String): String? {
        val con = (URL("$URL_SUPA/rest/v1/rpc/$funcao").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"; doOutput = true; connectTimeout = 8_000; readTimeout = 8_000
            setRequestProperty("apikey", ANON); setRequestProperty("Authorization", "Bearer $ANON")
            setRequestProperty("Content-Type", "application/json")
        }
        con.outputStream.use { it.write(corpo.toByteArray()) }
        if (con.responseCode != 200) return null
        return con.inputStream.bufferedReader().use { it.readText() }
    }

    private fun mostrar(ctx: Context, id: Long, titulo: String, corpo: String, url: String?) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CANAL, "Avisos do Bizu", NotificationManager.IMPORTANCE_DEFAULT))
        val intent = if (url != null) Intent(Intent.ACTION_VIEW, Uri.parse(url))
                     else Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(ctx, id.toInt(), intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(ctx, CANAL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(titulo).setContentText(corpo)
            .setStyle(Notification.BigTextStyle().bigText(corpo))
            .setContentIntent(pi).setAutoCancel(true).build()
        runCatching { nm.notify(("aviso$id").hashCode(), n) }
    }
}
