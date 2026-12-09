package com.leitorcorridas

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import kotlin.math.roundToInt

/** Monta a frase falada (separado do Android para poder ser testado). Igual ao fraseVoz do app.js. */
object FraseVoz {

    fun montar(o: RideOffer, a: Avaliacao, c: Criterios = Criterios(), regiao: List<AlertaRegiao> = emptyList(),
               bairroDestino: String? = null): String {
        val partes = mutableListOf(
            when (a.veredito) {
                Veredito.BOA -> "Corrida boa."
                Veredito.MEDIA -> "Atenção."
                Veredito.RUIM -> "Corrida ruim."
            }
        )
        // Região evitada vem logo no começo: é o que faz o motorista pensar duas vezes
        regiao.firstOrNull()?.let { r ->
            val lugar = if (r.onde == "destino") "Destino" else "Embarque"
            partes += if (r.tipo == "evitar") "$lugar em região que você evita: ${r.bairro}." else "$lugar em região preferida: ${r.bairro}."
        }
        // Bairro do destino (se a região já falou o destino, não repete). Igual ao FraseVoz.swift.
        bairroDestino?.trim()?.takeIf { it.isNotEmpty() && regiao.none { r -> r.onde == "destino" } }?.let { partes += "Destino: $it." }
        if (c.vozValor) partes += "${reais(o.valor)}."
        if (c.vozKm) partes += "${reais(a.porKm)} por quilômetro."
        if (c.vozHora) partes += "${reais(a.porHora, centavos = false)} por hora."
        if (c.vozLucro) partes += if (a.lucroEstimado > 0) "Lucro de ${reais(a.lucroEstimado, centavos = false)}." else "Dá prejuízo."
        if (c.vozAlertas) alertas(a).firstOrNull()?.let { partes += "${it.replaceFirstChar(Char::uppercase)}." }
        return partes.joinToString(" ")
    }

    /** Só os avisos (paradas, embarque longe...), sem repetir o que já foi dito sobre R$/km e R$/hora. */
    private fun alertas(a: Avaliacao) = a.motivos.filterNot { it.startsWith("R$/") }

    /** O motorista escolhe se quer ouvir todas, só boas e médias, ou só as boas. */
    fun deveFalar(a: Avaliacao, c: Criterios) = c.vozAtiva && when (c.vozFiltro) {
        "boas" -> a.veredito == Veredito.BOA
        "boasMedias" -> a.veredito != Veredito.RUIM
        else -> true
    }

    /** 2.1 -> "2 reais e 10", 1.0 -> "1 real", 0.85 -> "85 centavos", 45.4 (sem centavos) -> "45 reais". */
    internal fun reais(v: Double, centavos: Boolean = true): String {
        val totalCent = if (centavos) (v * 100).roundToInt() else v.roundToInt() * 100
        val r = totalCent / 100
        val c = totalCent % 100
        val parteReais = if (r == 1) "1 real" else "$r reais"
        return when {
            r == 0 && c > 0 -> "$c centavos"
            c == 0 -> parteReais
            else -> "$parteReais e $c"
        }
    }
}

/** Fala as ofertas em voz alta e toca o bipe, abaixando a música enquanto isso. */
class Narrador(ctx: Context) {

    private var pronto = false
    private val handler = Handler(Looper.getMainLooper())
    private val tts: TextToSpeech = TextToSpeech(ctx.applicationContext) { status ->
        pronto = status == TextToSpeech.SUCCESS
        if (pronto) configurar()
    }
    private var tom = runCatching { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90) }.getOrNull()
    private val audio = ctx.getSystemService(AudioManager::class.java)
    // Abaixa a música/Waze enquanto fala e devolve o volume no fim
    private val foco = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build()
    private var comFoco = false
    private fun soltarFoco() { handler.removeCallbacks(vigia); comFoco = false; runCatching { audio?.abandonAudioFocusRequest(foco) } }
    // Garantia: se o fim da fala não avisar (erro do TTS, fala cortada por outra), devolve o volume assim que ela parar
    private val vigia = object : Runnable {
        override fun run() {
            if (!comFoco) return
            if (runCatching { tts.isSpeaking }.getOrDefault(false)) handler.postDelayed(this, 1000) else soltarFoco()
        }
    }

    private fun configurar() {
        tts.language = Locale("pt", "BR")
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) { handler.post { if (!tts.isSpeaking) soltarFoco() } }
            @Deprecated("API antiga") override fun onError(id: String?) { handler.post { soltarFoco() } }
            override fun onStop(id: String?, interrupted: Boolean) { handler.post { if (!tts.isSpeaking) soltarFoco() } }
        })
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
        )
    }

    /** Bipe diferente por veredito: boa = dois agudos, média = um, ruim = grave longo. */
    fun bipe(v: Veredito) {
        val t = tom ?: return
        runCatching {
            when (v) {
                Veredito.BOA -> t.startTone(ToneGenerator.TONE_PROP_BEEP2, 250)
                Veredito.MEDIA -> t.startTone(ToneGenerator.TONE_PROP_BEEP, 200)
                Veredito.RUIM -> t.startTone(ToneGenerator.TONE_SUP_ERROR, 350)
            }
        }
    }

    fun falar(texto: String, velocidade: String = "normal", atrasoMs: Long = 0) {
        if (!pronto) return
        tts.setSpeechRate(when (velocidade) { "devagar" -> 0.85f; "rapida" -> 1.35f; else -> 1.05f })
        handler.postDelayed({
            runCatching { audio?.requestAudioFocus(foco) }
            comFoco = true
            if (tts.speak(texto, TextToSpeech.QUEUE_FLUSH, null, "oferta") != TextToSpeech.SUCCESS) { soltarFoco(); return@postDelayed }
            handler.removeCallbacks(vigia)
            handler.postDelayed(vigia, 1500)
        }, atrasoMs)
    }

    /** Aceitou, recusou ou pausou: cala na hora (inclusive a fala que ia começar depois do bipe). */
    fun parar() {
        handler.removeCallbacksAndMessages(null)
        if (pronto) runCatching { tts.stop() }
        soltarFoco()
    }

    fun desligar() {
        soltarFoco()
        pronto = false
        handler.removeCallbacksAndMessages(null)
        tts.shutdown()
        tom?.release()
        tom = null // bipe depois de desligar não usa um tom já liberado
    }
}
