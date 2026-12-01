package com.leitorcorridas

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.net.Uri
import android.webkit.WebView
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Cartão flutuante com a avaliação da oferta (tema claro: branco, cinza, chumbo e roxo).
 * Toque no cartão para fechar. Os botões de mapa abrem o Google Maps ou o Waze.
 * Toques fora do cartão passam direto para a Uber/99 (FLAG_NOT_TOUCH_MODAL).
 */
class OverlayManager(private val ctx: Context) {

    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private var view: View? = null
    private val densidade = ctx.resources.displayMetrics.density
    private fun dp(v: Number) = (v.toFloat() * densidade).toInt()

    /** Desenha na hora se já estiver na thread principal (sem esperar a fila). */
    fun mostrar(o: RideOffer, a: Avaliacao, app: String, c: Criterios) {
        if (Looper.myLooper() == Looper.getMainLooper()) desenhar(o, a, app, c)
        else handler.post { desenhar(o, a, app, c) }
    }

    /** Quanto tempo o cartão fica na tela (Ajustes → Cartão da corrida). */
    private var tempoMs = 10_000L

    private fun desenhar(o: RideOffer, a: Avaliacao, app: String, c: Criterios) {
        esconder()
        handler.removeCallbacksAndMessages(null)
        tempoMs = (c.tempoCartao.toLongOrNull() ?: 10L).coerceIn(3L, 60L) * 1000
        val escala = when (c.tamanhoFonte) { "P" -> 0.85f; "G" -> 1.2f; else -> 1f }

        // Tema: claro, escuro (dirigir à noite) ou automático (segue o modo escuro do celular)
        val escuro = when (c.temaCartao) {
            "escuro" -> true
            "claro" -> false
            else -> (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        }
        val corFundo = if (escuro) Color.parseColor("#1E1535") else Color.WHITE
        val corTexto = if (escuro) Color.parseColor("#F5F2FC") else CHUMBO
        val corSub = if (escuro) Color.parseColor("#B3AAC9") else CINZA
        val corBorda = if (escuro) Color.parseColor("#3A2D5E") else LINHA

        fun texto(t: String, tam: Float, cor: Int = corTexto, negrito: Boolean = false) = TextView(ctx).apply {
            text = t; textSize = tam * escala; setTextColor(cor)
            if (negrito) typeface = Typeface.DEFAULT_BOLD
        }
        fun linha() = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        fun fundo(cor: Int, raio: Number, borda: Int? = null) = GradientDrawable().apply {
            setColor(cor); cornerRadius = dp(raio).toFloat(); borda?.let { setStroke(dp(1), it) }
        }

        val cartao = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = fundo(corFundo, 24, corBorda)
            elevation = dp(10).toFloat()
            setOnClickListener { esconder() }
        }

        // Faixa do veredito
        cartao.addView(View(ctx).apply { background = fundo(cor(a.veredito), 3) },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(6)).apply { bottomMargin = dp(12) })

        // Cabeçalho: selo do app + resumo + veredito
        val topo = linha()
        topo.addView(seloApp(app, escala, if (escuro) corBorda else null),LinearLayout.LayoutParams(dp(38 * escala), dp(38 * escala)).apply { rightMargin = dp(10) })
        val h = o.minTotal / 60; val m = o.minTotal % 60
        topo.addView(texto("R$ %.2f • %dh%02d • %.1f km".format(o.valor, h, m, o.kmTotal).replace('.', ','), 16f, negrito = true).apply {
            maxLines = 1; ellipsize = TextUtils.TruncateAt.END
        }, LinearLayout.LayoutParams(0, -2, 1f))
        topo.addView(texto(ROTULO.getValue(a.veredito), 12f, if (a.veredito == Veredito.MEDIA) Color.parseColor("#2B2000") else Color.WHITE, true).apply {
            setPadding(dp(10), dp(4), dp(10), dp(4)); background = fundo(cor(a.veredito), 12)
        })
        cartao.addView(topo)

        // Números, cada um com a sua cor
        val numeros = linha().apply { setPadding(0, dp(12), 0, 0) }
        fun numero(rotulo: String, valor: String, v: Veredito) {
            val col = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
            col.addView(texto(rotulo, 12f, corSub))
            val l = linha()
            l.addView(View(ctx).apply { background = fundo(cor(v), 4) },
                LinearLayout.LayoutParams(dp(6), dp(18 * escala)).apply { rightMargin = dp(6) })
            l.addView(texto(valor, 18f, negrito = true))
            col.addView(l)
            numeros.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
        }
        if (c.mostrarKm) numero("R$/km", "%.2f".format(a.porKm), a.corKm)
        if (c.mostrarHora) numero("R$/hora", "%.0f".format(a.porHora), a.corHora)
        if (c.mostrarLucro) numero("Lucro", "%.2f".format(a.lucroEstimado), a.corLucro)
        if (c.mostrarLucroPct) numero("% Lucro", "%.0f%%".format(a.lucroPct * 100), a.corLucro)
        if (numeros.childCount > 0) cartao.addView(numeros)

        // Motivos (alertas)
        if (c.mostrarMotivos && a.motivos.isNotEmpty()) cartao.addView(texto(a.motivos.joinToString(" · "), 13f, corSub).apply {
            setPadding(0, dp(10), 0, 0)
        })

        // Endereços + botões de mapa
        if (c.mostrarEnderecos) {
            o.embarque?.let { cartao.addView(texto("↑ $it", 13f).apply { setPadding(0, dp(10), 0, 0); maxLines = 1; ellipsize = TextUtils.TruncateAt.END }) }
            o.destino?.let { cartao.addView(texto("↓ $it", 13f).apply { setPadding(0, dp(4), 0, 0); maxLines = 1; ellipsize = TextUtils.TruncateAt.END }) }
        }
        if (c.mostrarEnderecos && (o.embarque != null || o.destino != null)) {
            val botoes = linha().apply { setPadding(0, dp(12), 0, 0); gravity = Gravity.CENTER }
            // Área do mapa (fica escondida até tocar num botão)
            val areaMapa = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
            var aberto: String? = null
            val visoes = mutableListOf<Pair<TextView, Boolean>>()

            fun pintarBotoes(ativo: TextView?) = visoes.forEach { (v, principal) ->
                val sel = v == ativo
                v.background = if (sel || (ativo == null && principal)) fundo(ROXO, 10) else fundo(corFundo, 10, corBorda)
                v.setTextColor(if (sel || (ativo == null && principal)) Color.WHITE else corTexto)
            }

            fun botao(t: String, endereco: String?, principal: Boolean) {
                if (endereco == null) return
                val v = texto(t, 14f, if (principal) Color.WHITE else corTexto, true).apply {
                    gravity = Gravity.CENTER
                    setPadding(dp(16), dp(10), dp(16), dp(10))
                    background = if (principal) fundo(ROXO, 10) else fundo(corFundo, 10, corBorda)
                }
                v.setOnClickListener {
                    if (aberto == endereco) { // segundo toque no mesmo botão: fecha o mapa
                        aberto = null; fecharMapa(areaMapa); pintarBotoes(null)
                    } else {
                        aberto = endereco; abrirMapa(areaMapa, endereco, c.mapaPadrao, escala); pintarBotoes(v)
                    }
                    adiarFechamento(if (aberto != null) maxOf(tempoMs, 30_000) else tempoMs)
                }
                visoes += v to principal
                botoes.addView(v, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(4); marginEnd = dp(4) })
            }
            botao("Mapa Emb.", o.embarque, false)
            botao("Mapa Dest.", o.destino, true)
            cartao.addView(botoes)
            cartao.addView(areaMapa)
        }

        val largura = ctx.resources.displayMetrics.widthPixels - dp(24)
        val params = WindowManager.LayoutParams(
            largura, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = dp(40)
            windowAnimations = 0 // aparece na hora, sem animação de entrada
        }
        // Se o serviço acabou de ser desligado, o Android recusa a janela: não derruba o app.
        if (runCatching { wm.addView(cartao, params) }.isFailure) return
        view = cartao
        adiarFechamento(tempoMs)
    }

    private val fechar = Runnable { esconder() }
    private fun adiarFechamento(ms: Long) {
        handler.removeCallbacks(fechar)
        handler.postDelayed(fechar, ms)
    }

    // ===== Mapa dentro do cartão (só visualização, sem sair da Uber/99) =====
    private var mapa: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    private fun abrirMapa(area: LinearLayout, endereco: String, mapaPadrao: String, escala: Float) {
        area.removeAllViews()
        mapa?.destroy()
        val w = WebView(ctx).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            setBackgroundColor(Color.parseColor("#E9E9EF"))
            clipToOutline = true
            background = GradientDrawable().apply { cornerRadius = dp(12).toFloat() }
            loadDataWithBaseURL(null, aviso("Procurando o endereço no mapa…"), "text/html", "utf-8", null)
        }
        mapa = w
        area.addView(w, LinearLayout.LayoutParams(-1, dp(240)).apply { topMargin = dp(12) })
        // Mapa do OpenStreetMap: gratuito, sem chave, e não sai da Uber/99.
        Geocodificar.buscar(ctx, endereco) { ponto ->
            if (mapa !== w) return@buscar // o motorista já fechou ou trocou de mapa
            if (ponto == null) {
                w.loadDataWithBaseURL(null, aviso("Não achei esse endereço no mapa.<br>Use \"Abrir no Maps\" abaixo."), "text/html", "utf-8", null)
                return@buscar
            }
            val (lat, lon) = ponto
            val caixa = "%.5f,%.5f,%.5f,%.5f".format(java.util.Locale.US, lon - 0.006, lat - 0.004, lon + 0.006, lat + 0.004)
            w.loadUrl("https://www.openstreetmap.org/export/embed.html?bbox=$caixa&layer=mapnik&marker=" +
                "%.6f,%.6f".format(java.util.Locale.US, lat, lon))
        }
        area.addView(TextView(ctx).apply {
            text = "Abrir no ${if (mapaPadrao == "waze") "Waze" else "Maps"} ↗"
            textSize = 13f * escala; setTextColor(ROXO); typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.END; setPadding(0, dp(8), dp(4), 0)
            setOnClickListener { esconder(); Mapas.abrir(ctx, endereco, mapaPadrao) }
        })
        area.visibility = View.VISIBLE
    }

    /** Página simples com uma mensagem centralizada (enquanto o mapa carrega ou se não achar). */
    private fun aviso(msg: String) = """<html><body style="margin:0;height:100vh;display:flex;align-items:center;
        justify-content:center;font-family:sans-serif;color:#6B6B76;background:#E9E9EF;text-align:center;font-size:15px">
        $msg</body></html>"""

    private fun fecharMapa(area: LinearLayout) {
        area.visibility = View.GONE
        area.removeAllViews()
        mapa?.destroy(); mapa = null
    }

    /** Selo simples com o nome do app (não usa a logo oficial). */
    private fun seloApp(app: String, escala: Float, borda: Int? = null) = TextView(ctx).apply {
        val (fundo, frente, nome) = when (app) {
            "99" -> Triple(Color.parseColor("#FFD400"), Color.BLACK, "99")
            "uber" -> Triple(Color.BLACK, Color.WHITE, "Uber")
            else -> Triple(ROXO, Color.WHITE, "R$")
        }
        text = nome; setTextColor(frente); typeface = Typeface.DEFAULT_BOLD
        textSize = (if (nome.length > 2) 11f else 15f) * escala; gravity = Gravity.CENTER
        background = GradientDrawable().apply {
            setColor(fundo); cornerRadius = dp(8).toFloat()
            borda?.let { setStroke(dp(1), it) } // no tema escuro, o selo preto da Uber some sem borda
        }
    }

    fun esconder() {
        handler.removeCallbacks(fechar)
        view?.let { runCatching { wm.removeView(it) } }
        view = null
        mapa?.destroy(); mapa = null
    }

    companion object {
        val VERDE = Color.parseColor("#12A150")
        val AMARELO = Color.parseColor("#FFC21A")
        val VERMELHO = Color.parseColor("#E5484D")
        val ROXO = Color.parseColor("#6F2DCD")
        val CHUMBO = Color.parseColor("#1F1833")
        val CINZA = Color.parseColor("#655F78")
        val LINHA = Color.parseColor("#E6E0F3")
        val ROTULO = mapOf(Veredito.BOA to "BOA", Veredito.MEDIA to "MÉDIA", Veredito.RUIM to "RUIM")
        fun cor(v: Veredito) = when (v) { Veredito.BOA -> VERDE; Veredito.MEDIA -> AMARELO; Veredito.RUIM -> VERMELHO }
    }
}
