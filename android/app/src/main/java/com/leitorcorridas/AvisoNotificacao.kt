package com.leitorcorridas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/**
 * Resumo da oferta também na barra de notificações (opcional, Ajustes → Cartão da corrida).
 * Silencioso e sem aparecer por cima da tela: não cobre o "Aceitar" e não repete o bipe.
 * Some sozinho depois de 1 minuto.
 */
object AvisoNotificacao {
    private const val CANAL = "ofertas"
    private const val ID = 78

    fun mostrar(ctx: Context, o: RideOffer, a: Avaliacao, app: String) = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CANAL, "Ofertas lidas", NotificationManager.IMPORTANCE_LOW)
                .apply { setShowBadge(false) }
        )
        val selo = when (a.veredito) { Veredito.BOA -> "🟢 BOA"; Veredito.MEDIA -> "🟡 MÉDIA"; Veredito.RUIM -> "🔴 RUIM" }
        val nomeApp = if (app == "99") "99" else "Uber"
        val titulo = "$selo · $nomeApp · R$ %.2f · R$ %.2f/km".format(o.valor, a.porKm)
        val texto = "R$ %.0f/h · lucro R$ %.2f · %.1f km · %d min".format(a.porHora, a.lucroEstimado, o.kmTotal, o.minTotal) +
            (if (a.motivos.isNotEmpty()) "\n" + a.motivos.joinToString(" · ") else "")
        val n = Notification.Builder(ctx, CANAL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(titulo)
            .setContentText(texto.substringBefore('\n'))
            .setStyle(Notification.BigTextStyle().bigText(texto))
            .setColor(OverlayManager.cor(a.veredito))
            .setAutoCancel(true)
            .setTimeoutAfter(60_000)
            .setContentIntent(PendingIntent.getActivity(ctx, 1, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .build()
        nm.notify(ID, n)
    }

    /** "Meta do dia batida!" (Ajustes → Custos e rotina → Sua meta de lucro). */
    fun metaBatida(ctx: Context, lucro: Double, meta: Double) = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel("meta", "Meta do dia", NotificationManager.IMPORTANCE_DEFAULT))
        val n = Notification.Builder(ctx, "meta")
            .setSmallIcon(android.R.drawable.star_on)
            .setContentTitle("🎉 Meta do dia batida!")
            .setContentText("Você já lucrou R$ %.2f hoje. A meta era R$ %.2f.".format(lucro, meta).replace('.', ','))
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(ctx, 2, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .build()
        nm.notify(79, n)
    }
}
