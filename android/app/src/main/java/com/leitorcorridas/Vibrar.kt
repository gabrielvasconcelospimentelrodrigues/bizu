package com.leitorcorridas

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/** Vibração por veredito (Ajustes → Áudio → Vibrar): curta na boa, duas na média, longa na ruim. */
object Vibrar {
    fun veredito(ctx: Context, v: Veredito) = runCatching {
        val vib = if (Build.VERSION.SDK_INT >= 31)
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
        else @Suppress("DEPRECATION") (ctx.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
        if (!vib.hasVibrator()) return@runCatching
        val padrao = when (v) {
            Veredito.BOA -> longArrayOf(0, 120)
            Veredito.MEDIA -> longArrayOf(0, 120, 120, 120)
            Veredito.RUIM -> longArrayOf(0, 450)
        }
        vib.vibrate(VibrationEffect.createWaveform(padrao, -1))
    }
}
