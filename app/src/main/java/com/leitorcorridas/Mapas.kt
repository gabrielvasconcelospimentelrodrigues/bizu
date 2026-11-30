package com.leitorcorridas

import android.content.Context
import android.content.Intent
import android.net.Uri

/** Abre um endereço no Google Maps ou no Waze (o que o motorista escolheu em Critérios). */
object Mapas {

    fun abrir(ctx: Context, endereco: String, mapa: String) {
        val q = Uri.encode(endereco)
        val opcoes = buildList {
            if (mapa == "waze") {
                add(Intent(Intent.ACTION_VIEW, Uri.parse("https://waze.com/ul?q=$q")).setPackage("com.waze"))
            } else {
                add(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=$q")).setPackage("com.google.android.apps.maps"))
            }
            // Se o app escolhido não estiver instalado, abre o que o celular tiver.
            add(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=$q")))
            add(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/search/?api=1&query=$q")))
        }
        for (i in opcoes) {
            if (runCatching { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
        }
    }
}
