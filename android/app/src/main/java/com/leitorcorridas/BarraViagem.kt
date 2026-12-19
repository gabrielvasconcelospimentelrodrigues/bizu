package com.leitorcorridas

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.view.WindowManager

/**
 * Barra fixa no topo durante a corrida aceita: de onde → para onde, km e lucro.
 * Depois de aceitar, a Uber/99 esconde o destino (só mostra o embarque) — a barra lembra o motorista.
 * Fica até a corrida terminar (ou ser cancelada). Arrastar = mudar de altura; tocar = encolher/abrir; × = fechar.
 */
class BarraViagem(private val ctx: Context, private val tipoJanela: Int) {

    private val rastro = RastroJanela()
    /** Onde a janela está (ou estava há pouco), em pixels da tela. */
    fun limites(): List<android.graphics.Rect> = rastro.limites(view)

    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private val d = ctx.resources.displayMetrics.density
    private fun dp(v: Number) = (v.toFloat() * d).toInt()
    private var view: View? = null
    private var params: WindowManager.LayoutParams? = null
    private var aberta = true
    private var yGuardado = -1

    /** Corrida em andamento (null = nenhuma). */
    var momento: Long? = null
        private set
    var iniciadaEm = 0L
        private set
    /** Já viu a tela da viagem (Uber): a volta à tela inicial depois disso = acabou. */
    var viuViagem = false

    private val expirar = Runnable { esconder() }

    fun mostrar(momento: Long, o: RideOffer, a: Avaliacao, app: String, custoKm: Double, duracaoMs: Long? = null) {
        if (Looper.myLooper() != Looper.getMainLooper()) { handler.post { mostrar(momento, o, a, app, custoKm, duracaoMs) }; return }
        if (o.embarque == null && o.destino == null && o.kmTotal <= 0) return
        esconder()
        this.momento = momento; iniciadaEm = System.currentTimeMillis(); viuViagem = false; aberta = true
        desenhar(o, a, app, custoKm)
        // Segurança: some sozinha depois do tempo da corrida com folga (se o fim não for detectado)
        handler.postDelayed(expirar, duracaoMs ?: ((o.minTotal * 2L + 20) * 60_000L))
    }

    fun esconder() {
        if (Looper.myLooper() != Looper.getMainLooper()) { handler.post { esconder() }; return }
        handler.removeCallbacks(expirar)
        view?.let { v -> params?.let { yGuardado = it.y }; rastro.fechou(v); runCatching { wm.removeView(v) } }
        view = null; params = null; momento = null
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun desenhar(o: RideOffer, a: Avaliacao, app: String, custoKm: Double) {
        val branco = Color.WHITE
        val sub = Color.parseColor("#C9BEEA")
        fun dec(v: Double) = "%.1f".format(v).replace('.', ',')
        fun reais(v: Double) = "R$ " + "%.2f".format(kotlin.math.abs(v)).replace('.', ',').let { if (v < 0) "−$it" else it }
        fun texto(t: CharSequence, tam: Float, cor: Int = branco, negrito: Boolean = false) = TextView(ctx).apply {
            text = t; textSize = tam; setTextColor(cor); if (negrito) typeface = Typeface.DEFAULT_BOLD
            maxLines = 1; ellipsize = TextUtils.TruncateAt.END; includeFontPadding = false
        }

        val raiz = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(9), dp(10), dp(9))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1E1535")); cornerRadius = dp(18).toFloat()
                setStroke(dp(2), OverlayManager.cor(a.veredito))
            }
            elevation = dp(8).toFloat()
        }

        // Linha 1: selo do app · km total · lucro · ×
        val topo = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        topo.addView(texto(if (app == "99") "99" else "Uber", 11f, if (app == "99") Color.BLACK else branco, true).apply {
            setPadding(dp(8), dp(3), dp(8), dp(3))
            background = GradientDrawable().apply {
                setColor(if (app == "99") Color.parseColor("#FFD400") else Color.BLACK); cornerRadius = dp(10).toFloat()
            }
        })
        // km total em destaque + detalhe embaixo
        val meio = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        meio.addView(texto("${dec(o.kmTotal)} km no total", 15f, branco, true))
        val detalhe = buildString {
            if (o.kmBusca > 0) append("${dec(o.kmBusca)} até o passageiro · ")
            append("gasto ${reais(o.kmTotal * custoKm)}")
        }
        meio.addView(texto(detalhe, 11.5f, sub).apply { setPadding(0, dp(3), 0, 0) })
        topo.addView(meio, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(10) })
        // lucro na cor do veredito
        val corLucro = when (a.veredito) {
            Veredito.BOA -> Color.parseColor("#5EE08F"); Veredito.MEDIA -> Color.parseColor("#FFD25E"); Veredito.RUIM -> Color.parseColor("#FF8A8E")
        }
        val caixaLucro = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.END }
        caixaLucro.addView(texto("lucro", 11f, sub, true).apply { gravity = Gravity.END })
        caixaLucro.addView(texto(reais(a.lucroEstimado), 17f, corLucro, true).apply { gravity = Gravity.END; setPadding(0, dp(2), 0, 0) })
        topo.addView(caixaLucro, LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(8) })
        val resumo = "${dec(o.kmTotal)} km no total, $detalhe, lucro ${reais(a.lucroEstimado)}"
        topo.addView(texto("×", 20f, sub, true).apply {
            gravity = Gravity.CENTER; contentDescription = "Fechar a barra da corrida"
            setOnClickListener { esconder() }
        }, LinearLayout.LayoutParams(dp(36), dp(40)))
        raiz.addView(topo)

        // Linhas 2 e 3: embarque e destino (somem quando encolhida)
        val enderecos = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        fun endereco(seta: String, rotulo: String, end: String?, cor: Int) {
            if (end == null) return
            val l = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            l.addView(texto(seta, 13f, cor, true), LinearLayout.LayoutParams(dp(18), -2))
            l.addView(texto(rotulo, 11f, sub, true), LinearLayout.LayoutParams(dp(44), -2))
            l.addView(texto(end, 13f), LinearLayout.LayoutParams(0, -2, 1f))
            enderecos.addView(l, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
        }
        endereco("↑", "De", o.embarque, Color.parseColor("#7DD3A8"))
        endereco("↓", "Para", o.destino, Color.parseColor("#FFB4B6"))
        raiz.addView(enderecos)

        val largura = ctx.resources.displayMetrics.widthPixels - dp(16)
        val p = WindowManager.LayoutParams(
            largura, WindowManager.LayoutParams.WRAP_CONTENT,
            tipoJanela,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = if (yGuardado >= 0) yGuardado else dp(30)
        }

        // Arrastar para cima/baixo (para não cobrir a navegação da Uber); toque curto encolhe/abre.
        var inicioY = 0f; var yInicial = 0; var arrastou = false
        raiz.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { inicioY = e.rawY; yInicial = p.y; arrastou = false; true }
                MotionEvent.ACTION_MOVE -> {
                    val dy = e.rawY - inicioY
                    if (kotlin.math.abs(dy) > dp(8)) arrastou = true
                    if (arrastou) {
                        val max = ctx.resources.displayMetrics.heightPixels - dp(120)
                        p.y = (yInicial + dy).toInt().coerceIn(0, max)
                        runCatching { wm.updateViewLayout(raiz, p) }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!arrastou) {
                        aberta = !aberta
                        enderecos.visibility = if (aberta) View.VISIBLE else View.GONE
                    } else yGuardado = p.y
                    true
                }
                else -> false
            }
        }
        raiz.contentDescription = "Corrida em andamento: de ${o.embarque ?: "?"} para ${o.destino ?: "?"}, $resumo"

        if (runCatching { wm.addView(raiz, p) }.isFailure) return
        view = raiz; params = p
    }
}
