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

    fun mostrar(ctx: Context, o: RideOffer, a: Avaliacao, app: String, regiao: List<AlertaRegiao> = emptyList()) = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CANAL, "Ofertas lidas", NotificationManager.IMPORTANCE_LOW)
                .apply { setShowBadge(false) }
        )
        val selo = when (a.veredito) { Veredito.BOA -> "🟢 BOA"; Veredito.MEDIA -> "🟡 MÉDIA"; Veredito.RUIM -> "🔴 RUIM" }
        val nomeApp = when (app) { "99" -> "99"; "ifood" -> "iFood"; else -> "Uber" }
        val titulo = "$selo · $nomeApp · R$ %.2f · R$ %.2f/km".format(o.valor, a.porKm)
        val reg = regiao.firstOrNull()?.let { r ->
            "📍 ${if (r.onde == "destino") "Destino" else "Embarque"}: ${r.bairro} · ${if (r.tipo == "evitar") "região que você evita" else "região preferida"}\n"
        } ?: ""
        val texto = reg + (if (o.minTotal > 0) "R$ %.0f/h · lucro R$ %.2f · %.1f km · %d min".format(a.porHora, a.lucroEstimado, o.kmTotal, o.minTotal)
            else "lucro R$ %.2f · %.1f km".format(a.lucroEstimado, o.kmTotal) + if (o.paradas > 0) " · ${o.paradas + 1} pedidos" else "") +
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

    /** O motorista aceitou ou recusou: a notificação da oferta sai (igual ao iPhone). */
    fun cancelar(ctx: Context) = runCatching {
        (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(ID)
    }

    /** A leitura parou sem o motorista pausar: avisa com som, e o toque abre a acessibilidade para religar. */
    fun leituraParou(ctx: Context) = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel("leitura", "Leitura parou", NotificationManager.IMPORTANCE_HIGH))
        val abrir = Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val n = Notification.Builder(ctx, "leitura")
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle("⚠️ A leitura do Bizu parou")
            .setContentText("Toque para ligar de novo em Acessibilidade → Bizu.")
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(ctx, 3, abrir, PendingIntent.FLAG_IMMUTABLE))
            .build()
        nm.notify(80, n)
    }

    /** Gravação de tela: parou (tela bloqueada, o Android encerrou...). O toque já abre o pedido para religar. */
    fun gravacaoParou(ctx: Context) = avisoLeitura(ctx, "⚠️ A leitura do Bizu parou",
        "Bloquear a tela desliga a leitura. Toque para ligar de novo.")

    /** O admin trocou a forma de ler a tela: o motorista precisa autorizar a nova. */
    fun modoMudou(ctx: Context) = avisoLeitura(ctx, "⚠️ Ligue a leitura do Bizu de novo",
        "A forma de ler a tela mudou. Toque e autorize: leva poucos segundos.")

    private fun avisoLeitura(ctx: Context, titulo: String, texto: String) = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel("leitura", "Leitura parou", NotificationManager.IMPORTANCE_HIGH))
        val abrir = Intent(ctx, MainActivity::class.java).putExtra(MainActivity.LIGAR, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        nm.notify(80, Notification.Builder(ctx, "leitura")
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(titulo).setContentText(texto)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(ctx, 6, abrir, PendingIntent.FLAG_IMMUTABLE))
            .build())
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

    fun manutencao(ctx: Context, i: Manutencao.Item) = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel("manutencao", "Óleo e revisão", NotificationManager.IMPORTANCE_DEFAULT))
        val km = "%,.0f".format(java.util.Locale("pt", "BR"), Math.abs(i.faltam))
        val n = Notification.Builder(ctx, "manutencao")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(if (i.faltam <= 0) "🔧 ${i.nome} atrasada" else "🔧 ${i.nome} chegando")
            .setContentText(if (i.faltam <= 0) "Passou uns $km km do previsto. Fez? Lance na aba Carro." else "Faltam uns $km km. Confira o km do painel na aba Carro.")
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(ctx, 3, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .build()
        nm.notify(if (i.chave == "oleo") 81 else 82, n)
    }
}
