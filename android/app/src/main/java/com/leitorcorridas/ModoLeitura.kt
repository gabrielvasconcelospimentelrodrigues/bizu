package com.leitorcorridas

import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper

/**
 * Como o Bizu lê a tela: acessibilidade ou gravação de tela. Quem escolhe é o admin, no painel
 * (Configurações → Leitura no Android). O app pergunta ao abrir e a cada 10 min com a leitura ligada (ver [Comunicados]).
 */
object ModoLeitura {
    const val ACESSIBILIDADE = "acessibilidade"
    const val GRAVACAO = "gravacao"
    private const val PREFS = "modo_leitura"

    fun atual(ctx: Context): String =
        (ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("modo", ACESSIBILIDADE) ?: ACESSIBILIDADE)
            .takeIf { it != GRAVACAO || temGravacao(ctx) } ?: ACESSIBILIDADE

    /** Versão publicada sem a gravação (ver src/gravacao): continua na acessibilidade, diga o painel o que disser. */
    private fun temGravacao(ctx: Context) = runCatching {
        ctx.packageManager.getServiceInfo(ComponentName(ctx, CapturaService::class.java), 0)
    }.isSuccess

    /** Resposta do servidor. Valor desconhecido é ignorado (fica como estava). */
    fun receber(ctx: Context, modo: String) {
        if (modo != ACESSIBILIDADE && modo != GRAVACAO || modo == atual(ctx)) return
        if (modo == GRAVACAO && !temGravacao(ctx)) return
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("modo", modo).commit()
        Diagnostico.log(ctx, "modo de leitura: $modo")
        Handler(Looper.getMainLooper()).post {
            // Desliga o modo antigo. O novo precisa da permissão do motorista: o aviso leva até o botão Ligar.
            val estavaLendo = Leitor.ativo != null
            RideReaderService.instancia?.takeIf { modo == GRAVACAO }?.desligarPeloModo()
            if (modo == ACESSIBILIDADE) CapturaService.parar(ctx)
            if (estavaLendo) AvisoNotificacao.modoMudou(ctx)
        }
    }
}
