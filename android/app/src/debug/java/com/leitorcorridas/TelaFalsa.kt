package com.leitorcorridas

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Só na versão de teste. Mostra o texto do extra "t" embaixo da tela (linhas separadas por "|"), como o cartão da Uber/99:
 * adb shell am start -n com.leitorcorridas/.TelaFalsa --es t "UberX|R\$ 25,00|8 min (4.6 km)"
 */
class TelaFalsa : Activity() {
    override fun onCreate(b: Bundle?) { super.onCreate(b); desenhar(intent) }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); desenhar(i) }
    private fun desenhar(i: Intent) {
        i.getStringExtra("modo")?.let { ModoLeitura.receber(applicationContext, it) }        // imita a troca feita no admin
        if (i.hasExtra("pausa")) Pausa.definir(this, i.getBooleanExtra("pausa", false))
        if (i.getBooleanExtra("derrubar", false)) runCatching {                             // imita o Android encerrando a gravação
            val servico = Leitor::class.java.declaredFields.firstNotNullOf { f -> f.isAccessible = true; f.get(Leitor.ativo) as? CapturaService }
            val campo = CapturaService::class.java.getDeclaredField("projecao").apply { isAccessible = true }
            (campo.get(servico) as android.media.projection.MediaProjection).stop()
        }.onFailure { Diagnostico.log(this, "derrubar: $it") }
        if (i.getBooleanExtra("exemplo", false)) Leitor.ativo?.mostrarExemplo()
        tela(i)
    }
    private fun tela(i: Intent) = setContentView(LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.WHITE); setPadding(48, 120, 48, 160)
        // topo: ganhos do dia, como na tela inicial (não pode virar o valor da oferta)
        addView(TextView(context).apply { text = i.getStringExtra("topo") ?: "R$ 0,00"; textSize = 20f; setTextColor(Color.BLACK); gravity = Gravity.CENTER })
        addView(android.view.View(context), LinearLayout.LayoutParams(-1, 0, 1f))
        (i.getStringExtra("t") ?: "").split('|').forEach { l ->
            addView(TextView(context).apply { text = l; textSize = 20f; setTextColor(Color.BLACK); setPadding(0, 8, 0, 8) })
        }
    })
}
