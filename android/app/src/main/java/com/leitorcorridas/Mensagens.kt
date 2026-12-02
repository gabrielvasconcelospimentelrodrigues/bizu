package com.leitorcorridas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import org.json.JSONArray

/**
 * Mensagens rápidas para o passageiro. O app só COPIA o texto: quem cola e envia
 * no chat da Uber/99 é o motorista (enviar sozinho seria automação, que dá bloqueio).
 */
object Mensagens {
    private const val PREFS = "mensagens"
    private const val CANAL = "mensagens"
    private const val ID_NOTIF = 77

    val PADRAO = listOf(
        "Olá! Estou a caminho, chego em poucos minutos.",
        "Cheguei! Estou no local de embarque.",
        "Estou aguardando no local combinado.",
        "Pode confirmar o ponto exato de embarque?",
        "Desculpe a demora, trânsito intenso. Já estou chegando.",
    )

    fun carregar(ctx: Context): List<String> {
        val json = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("lista", null) ?: return PADRAO
        return runCatching { JSONArray(json).let { a -> List(a.length()) { a.getString(it) } } }.getOrDefault(PADRAO)
    }

    fun salvar(ctx: Context, lista: List<String>) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("lista", JSONArray(lista).toString()).apply()
        if (notificacaoLigada(ctx)) mostrarNotificacao(ctx) // atualiza os botões
    }

    fun copiar(ctx: Context, texto: String) {
        val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("Mensagem", texto))
        // Android 13+ já mostra um aviso próprio ao copiar
        // (o aviso precisa da thread principal: o app chama isto de outra thread)
        if (Build.VERSION.SDK_INT < 33) Handler(Looper.getMainLooper()).post {
            Toast.makeText(ctx, "Copiado: cole no chat", Toast.LENGTH_SHORT).show()
        }
    }

    // ===== Atalho na barra de notificações (3 primeiras mensagens) =====

    fun notificacaoLigada(ctx: Context) =
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("notif", false)

    fun ligarNotificacao(ctx: Context, ligar: Boolean) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("notif", ligar).apply()
        if (ligar) mostrarNotificacao(ctx)
        else (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(ID_NOTIF)
    }

    fun mostrarNotificacao(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CANAL, "Mensagens rápidas", NotificationManager.IMPORTANCE_LOW)
                .apply { setShowBadge(false) }
        )
        val b = Notification.Builder(ctx, CANAL)
            .setSmallIcon(android.R.drawable.ic_menu_send)
            .setContentTitle("Mensagens rápidas")
            .setContentText("Toque para copiar e cole no chat do passageiro")
            .setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(ctx, 0,
                Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
        carregar(ctx).take(3).forEachIndexed { i, texto ->
            val pi = PendingIntent.getBroadcast(ctx, 100 + i,
                Intent(ctx, CopiarMensagem::class.java).putExtra("texto", texto),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.addAction(Notification.Action.Builder(null, resumo(texto), pi).build())
        }
        nm.notify(ID_NOTIF, b.build())
    }

    /** Botão da notificação tem pouco espaço: usa o começo da frase. */
    private fun resumo(t: String) = t.substringBefore('!').substringBefore(',').take(22)
}

/** Recebe o toque no botão da notificação e copia a mensagem. */
class CopiarMensagem : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        intent.getStringExtra("texto")?.let { Mensagens.copiar(ctx, it) }
    }
}
