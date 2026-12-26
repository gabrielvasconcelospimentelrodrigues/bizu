package com.leitorcorridas

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextUtils
import android.text.style.ForegroundColorSpan
import android.text.style.StyleSpan
import android.view.Gravity
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Cartão flutuante com a avaliação da oferta: faixa colorida com o mascote, valor e lucro,
 * "Bizu diz", números, para onde vai o dinheiro, lucro do dia, endereços e botões de mapa.
 * Toque no cartão para fechar. Toque num endereço para ver o mapa sem sair da Uber/99.
 * Toques fora do cartão passam direto para a Uber/99 (FLAG_NOT_TOUCH_MODAL).
 */
class OverlayManager(private val ctx: Context, private val tipoJanela: Int) {

    private val rastro = RastroJanela()
    /** Onde a janela está (ou estava há pouco), em pixels da tela. */
    fun limites(): List<android.graphics.Rect> = rastro.limites(view)

    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private var view: View? = null
    private val densidade = ctx.resources.displayMetrics.density
    private fun dp(v: Number) = (v.toFloat() * densidade).toInt()

    /** Desenha na hora se já estiver na thread principal (sem esperar a fila). */
    fun mostrar(o: RideOffer, a: Avaliacao, app: String, c: Criterios, regiao: List<AlertaRegiao> = emptyList()) {
        if (Looper.myLooper() == Looper.getMainLooper()) desenhar(o, a, app, c, regiao)
        else handler.post { desenhar(o, a, app, c, regiao) }
    }

    /** Quanto tempo o cartão fica na tela (Ajustes → Cartão da corrida). */
    private var tempoMs = 10_000L

    private fun desenhar(o: RideOffer, a: Avaliacao, app: String, c: Criterios, regiao: List<AlertaRegiao> = emptyList()) {
        esconder()
        handler.removeCallbacksAndMessages(null)
        tempoMs = (c.tempoCartao.toLongOrNull() ?: 10L).coerceIn(3L, 60L) * 1000
        val escala = when (c.tamanhoFonte) { "P" -> 0.85f; "G" -> 1.2f; else -> 1f }
        // Compacto: só a faixa, o valor e o lucro (para não cobrir os botões de aceitar da Uber/99).
        // Gravação de tela: sempre compacto, porque o cartão grande taparia a próxima oferta na imagem.
        val compacto = c.tamanhoCartao == "compacto" || tipoJanela == WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY

        // Tema: claro, escuro (dirigir à noite) ou automático (segue o modo escuro do celular)
        val escuro = when (c.temaCartao) {
            "escuro" -> true
            "claro" -> false
            else -> (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        }
        val corFundo = if (escuro) Color.parseColor("#16161F") else Color.WHITE
        val corTexto = if (escuro) Color.parseColor("#F7F7F2") else CHUMBO
        val corSub = if (escuro) Color.parseColor("#D6D5E2") else CINZA
        val corBorda = if (escuro) Color.parseColor("#2A2A38") else LINHA
        val corCaixa = if (escuro) Color.parseColor("#1F1F2B") else Color.parseColor("#F5F4F0")
        val corRoxoTxt = if (escuro) Color.parseColor("#B9A2FF") else ROXO
        fun corNum(v: Veredito) = when (v) {   // texto colorido legível no fundo do cartão
            Veredito.BOA -> if (escuro) Color.parseColor("#B6FF2E") else Color.parseColor("#3D6B00")
            Veredito.MEDIA -> if (escuro) Color.parseColor("#FFAE00") else Color.parseColor("#8A5A00")
            Veredito.RUIM -> if (escuro) Color.parseColor("#FF8C96") else Color.parseColor("#C4162A")
        }
        fun corPilula(v: Veredito) = when (v) {
            Veredito.BOA -> if (escuro) Color.parseColor("#243310") else Color.parseColor("#EEFAD6")
            Veredito.MEDIA -> if (escuro) Color.parseColor("#3A2A00") else Color.parseColor("#FFF1D6")
            Veredito.RUIM -> if (escuro) Color.parseColor("#4A1A20") else Color.parseColor("#FFE3E6")
        }

        fun texto(t: CharSequence, tam: Float, cor: Int = corTexto, negrito: Boolean = false) = TextView(ctx).apply {
            text = t; textSize = tam * escala; setTextColor(cor)
            if (negrito) typeface = Typeface.DEFAULT_BOLD
        }
        fun linha() = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        fun coluna() = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        fun fundo(cor: Int, raio: Number, borda: Int? = null) = GradientDrawable().apply {
            setColor(cor); cornerRadius = dp(raio).toFloat(); borda?.let { setStroke(dp(1), it) }
        }
        fun espaco() = View(ctx)
        fun reais(v: Double, sinal: Boolean = false) =
            (if (sinal) (if (v < 0) "−" else "+") else (if (v < 0) "−" else "")) + "R$ %.2f".format(kotlin.math.abs(v)).replace('.', ',')
        fun reaisInt(v: Double) = Math.round(v).let { n -> (if (n < 0) "−" else "") + "R$ " + kotlin.math.abs(n) } // arredonda antes do sinal (−0,40 → R$ 0)
        fun dec(v: Double, casas: Int = 1) = "%.${casas}f".format(v).replace('.', ',')
        val mt = { v: Number -> LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(v) } }

        // ===== Estrutura: cartão sóbrio, sem mascote (o mascote fica só na marca: ícone, abertura, apresentação) =====
        val sobra = 0
        val altFaixa = dp(66 * escala)
        val raiz = FrameLayout(ctx).apply { clipChildren = false; clipToPadding = false }
        val cartao = coluna().apply {
            background = fundo(corFundo, 24, corBorda)
            elevation = dp(10).toFloat()
            outlineProvider = ViewOutlineProvider.BACKGROUND
            clipToOutline = true
            setOnClickListener { esconder() }
        }
        raiz.addView(cartao, FrameLayout.LayoutParams(-1, -2).apply { topMargin = sobra })

        // ===== Faixa do veredito =====
        val textoFaixa = when (a.veredito) { Veredito.BOA -> Color.parseColor("#0B0B10"); Veredito.MEDIA -> Color.parseColor("#2B2000"); else -> Color.WHITE }
        val faixa = linha().apply {
            setBackgroundColor(corFaixa(a.veredito))
            setPadding(dp(16), 0, dp(16), 0)
        }
        faixa.addView(seloApp(app, escala), LinearLayout.LayoutParams(if (app in setOf("uber", "99", "ifood")) dp(60 * escala) else -2, dp(26 * escala)).apply { rightMargin = dp(10) })
        val titulos = coluna()
        titulos.addView(texto(ROTULO.getValue(a.veredito), 24f, textoFaixa, true).apply { includeFontPadding = false })
        titulos.addView(texto(SUBTITULO.getValue(a.veredito), 12f, textoFaixa, true))
        faixa.addView(titulos, LinearLayout.LayoutParams(0, -2, 1f))
        cartao.addView(faixa, LinearLayout.LayoutParams(-1, altFaixa))

        // ===== Região (aviso à parte do veredito: cor e mascote próprios) =====
        val reg = regiao.firstOrNull()
        regiao.forEachIndexed { i, r ->
            val evitar = r.tipo == "evitar"
            val l = linha().apply {
                setBackgroundColor(if (evitar) AZUL_REGIAO else TURQUESA_REGIAO)
                setPadding(dp(16), dp(if (i == 0) 10 else 2), dp(16), dp(if (i == regiao.lastIndex) 10 else 2))
            }
            val lugar = if (r.onde == "destino") "Destino" else "Embarque"
            l.addView(texto("📍", 18f, Color.WHITE), LinearLayout.LayoutParams(-2, -2).apply { rightMargin = dp(8) })
            val col = coluna()
            col.addView(texto("$lugar: ${r.bairro}", 15f, Color.WHITE, true).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            col.addView(texto(if (evitar) "Região que você evita" else "Região que você prefere", 12f, Color.parseColor("#E6EEFF")))
            l.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
            cartao.addView(l, LinearLayout.LayoutParams(-1, -2))
        }

        val bmpMascote: Bitmap? = null
        bmpMascote?.let { bmp ->
            raiz.addView(ImageView(ctx).apply {
                setImageBitmap(bmp); scaleType = ImageView.ScaleType.FIT_END
                elevation = dp(11).toFloat(); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }, FrameLayout.LayoutParams(dp(100 * escala), sobra + altFaixa).apply {
                gravity = Gravity.TOP or Gravity.END; marginEnd = dp(8)
            })
        }

        val corpo = coluna().apply { setPadding(dp(16), dp(12), dp(16), dp(14)) }
        cartao.addView(corpo)

        // ===== Valor + lucro =====
        val linhaValor = linha().apply { gravity = Gravity.BOTTOM }
        linhaValor.addView(texto(reais(o.valor), 30f, negrito = true).apply { includeFontPadding = false })
        linhaValor.addView(espaco(), LinearLayout.LayoutParams(0, 1, 1f))
        if (c.mostrarLucro) {
            val l = "Lucro ${reais(a.lucroEstimado, true)}" + if (c.mostrarLucroPct) " · ${"%.0f".format(a.lucroPct * 100).replace("-", "−")}%" else ""
            linhaValor.addView(texto(l, 13f, corNum(a.corLucro), true).apply { setPadding(0, 0, 0, dp(3)) })
        }
        corpo.addView(linhaValor)
        val resumo = "${dec(o.kmTotal)} km" + (if (o.minTotal > 0) " · ${tempo(o.minTotal)}" else "") + " no total" + (if (o.paradas > 0 && app == "ifood") " · ${o.paradas + 1} pedidos" else "") + (o.nota?.let { " · ★ ${dec(it, 2)}" } ?: "")
        corpo.addView(texto(resumo, 12f, corSub), mt(2))

        // ===== Categoria: comparada com o que ela costuma pagar por essa viagem =====
        if (o.categoria != null) {
            val p = a.pctNormal
            val (t, v) = when {
                p == null -> o.categoria to null
                p >= 0.05 -> "${o.categoria} · ${"%.0f".format(p * 100)}% acima do normal (${reais(a.normal!!)})" to Veredito.BOA
                c.limiteCategoria > 0 && p <= -c.limiteCategoria / 100.0 -> "${o.categoria} · ${"%.0f".format(-p * 100)}% abaixo do normal (${reais(a.normal!!)})" to Veredito.RUIM
                p < -0.05 -> "${o.categoria} · ${"%.0f".format(-p * 100)}% abaixo do normal (${reais(a.normal!!)})" to Veredito.MEDIA
                else -> "${o.categoria} · no normal (${reais(a.normal!!)})" to null
            }
            corpo.addView(texto(t, 12f, v?.let { corNum(it) } ?: corSub, v != null), mt(2))
        }

        // ===== Modo meta =====
        val meta = if (Meta.contaPara(c, app) && !compacto) Meta.progresso(Historico.ler(ctx), c) else null
        if (meta != null) {
            val l = linha()
            l.addView(texto("🎯 ${c.metaNome}", 12f, corRoxoTxt, true).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END },
                LinearLayout.LayoutParams(0, -2, 1f))
            l.addView(texto(if (meta.faltam == 0) "Meta batida!" else "${meta.feitas} de ${meta.total} · faltam ${meta.faltam}", 12f, negrito = true))
            corpo.addView(l, mt(8))
            val barra = linha()
            barra.addView(View(ctx).apply { background = fundo(ROXO_BARRA, 3) }, LinearLayout.LayoutParams(0, -1, meta.pct.toFloat().coerceAtLeast(0.01f)))
            barra.addView(View(ctx).apply { background = fundo(LILAS, 3) }, LinearLayout.LayoutParams(0, -1, (1 - meta.pct).toFloat().coerceAtLeast(0.001f)))
            corpo.addView(barra, LinearLayout.LayoutParams(-1, dp(5)).apply { topMargin = dp(4) })
        }

        // ===== Bizu diz =====
        if (c.mostrarFrase && !compacto) {
            val frase = SpannableStringBuilder("Bizu diz: ").apply {
                setSpan(StyleSpan(Typeface.BOLD), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                setSpan(ForegroundColorSpan(corRoxoTxt), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                append(BizuDiz.frase(o, a, c, meta))
            }
            corpo.addView(texto(frase, 13f).apply {
                background = fundo(corCaixa, 12); setPadding(dp(12), dp(10), dp(12), dp(10))
                setLineSpacing(0f, 1.15f)
            }, mt(12))
        }
        // Motivos do alerta, curtos (ex.: "R$/km baixo · tem 1 parada")
        if (c.mostrarMotivos && !compacto && a.motivos.isNotEmpty())
            corpo.addView(texto(a.motivos.joinToString(" · ").replaceFirstChar { it.uppercase() }, 12f, corSub), mt(8))

        // ===== Números, cada um com a sua cor =====
        val numeros = linha().apply { gravity = Gravity.TOP }
        fun numero(rotulo: String, valor: String, v: Veredito) {
            val col = coluna()
            col.addView(texto(rotulo, 11f, corSub))
            val l = linha()
            l.addView(View(ctx).apply { background = fundo(cor(v), 3) },
                LinearLayout.LayoutParams(dp(4), dp(20 * escala)).apply { rightMargin = dp(6) })
            l.addView(texto(valor, 20f, negrito = true))
            col.addView(l)
            numeros.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
        }
        if (c.mostrarKm) numero("R$ por km", dec(a.porKm, 2), a.corKm)
        if (c.mostrarHora && o.minTotal > 0) numero("R$ por hora", "%.0f".format(a.porHora), a.corHora)
        if (c.mostrarLucroPct) numero("Lucro", "${"%.0f".format(a.lucroPct * 100)}%".replace("-", "−"), a.corLucro)
        if (numeros.childCount > 0 && !compacto) corpo.addView(numeros, mt(12))

        // ===== Para onde vai o dinheiro + lucro do dia =====
        if (c.mostrarLucro && !compacto) {
            val d = BizuDiz.dinheiro(o, a, c)
            if (c.mostrarDinheiro) {
            corpo.addView(texto("Para onde vai o dinheiro", 11f, corSub), mt(12))
            val barra = linha()
            val custo = d.combustivel + d.outros
            val partes = if (d.lucro >= 0)
                listOf(d.combustivel to fundo(ROXO_BARRA, 4), d.outros to fundo(LILAS, 4), d.lucro to fundo(cor(a.corLucro), 4))
            else listOf(d.combustivel to fundo(ROXO_BARRA, 4), (o.valor - d.combustivel).coerceAtLeast(0.0) to fundo(LILAS, 4),
                d.prejuizo to Listras(VERMELHO, dp(4).toFloat()))
            val total = if (d.lucro >= 0) o.valor else custo
            partes.filter { it.first > 0.005 }.forEachIndexed { i, (v, bg) ->
                barra.addView(View(ctx).apply { background = bg },
                    LinearLayout.LayoutParams(0, -1, (v / total).toFloat()).apply { if (i > 0) marginStart = dp(2) })
            }
            corpo.addView(barra, LinearLayout.LayoutParams(-1, dp(8)).apply { topMargin = dp(6) })

            val legenda = linha().apply { gravity = Gravity.TOP }
            fun item(rotulo: String, valor: String, ponto: Drawable, corValor: Int = corTexto) {
                val col = coluna()
                val l = linha()
                l.addView(View(ctx).apply { background = ponto }, LinearLayout.LayoutParams(dp(8), dp(8)).apply { rightMargin = dp(5) })
                l.addView(texto(rotulo, 11f, corSub))
                col.addView(l)
                col.addView(texto(valor, 13f, corValor, true))
                legenda.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
            }
            item(if (c.veiculo == "eletrico") "Energia" else "Combustível", reais(d.combustivel), fundo(ROXO_BARRA, 4))
            item("Manut. + fixos", reais(d.outros), fundo(LILAS, 4))
            if (d.lucro >= 0) item("Lucro", reais(d.lucro), fundo(cor(a.corLucro), 4), corNum(a.corLucro))
            else item("Prejuízo", reais(-d.prejuizo), Listras(VERMELHO, dp(4).toFloat()), corNum(Veredito.RUIM))
            corpo.addView(legenda, mt(8))
            }

            if (c.mostrarLucroHoje) {
            val hoje = BizuDiz.lucroHoje(Historico.ler(ctx), c)
            val linhaHoje = linha()
            linhaHoje.addView(texto("Lucro do turno", 13f, corSub), LinearLayout.LayoutParams(0, -2, 1f))
            linhaHoje.addView(texto("${reaisInt(hoje)} → ${reaisInt(hoje + d.lucro)}", 13f, negrito = true))
            linhaHoje.addView(texto(reais(d.lucro, true), 12f, corNum(a.corLucro), true).apply {
                background = fundo(corPilula(a.corLucro), 10); setPadding(dp(8), dp(2), dp(8), dp(2))
            }, LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(8) })
            corpo.addView(linhaHoje, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(12) })
            }
        }

        // ===== Endereços (toque = mapa no cartão) + botões Google Maps / Waze =====
        if (c.mostrarEnderecos && !compacto && (o.embarque != null || o.destino != null)) {
            val areaMapa = coluna().apply { visibility = View.GONE }
            var aberto: String? = null
            fun endereco(seta: String, end: String?, kmTrecho: Double, minTrecho: Int, topo: Int) {
                if (end == null) return
                val l = linha().apply { setPadding(0, dp(6), 0, dp(6)) }
                l.addView(texto(seta, 14f, corRoxoTxt, true), LinearLayout.LayoutParams(dp(20), -2))
                l.addView(texto(end, 13f).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END },
                    LinearLayout.LayoutParams(0, -2, 1f))
                if (kmTrecho > 0 || minTrecho > 0)
                    l.addView(texto("${dec(kmTrecho)} km · $minTrecho min", 12f, negrito = true),
                        LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(8) })
                l.contentDescription = "Ver no mapa: $end"
                l.setOnClickListener {
                    if (aberto == end) { aberto = null; fecharMapa(areaMapa) }
                    else { aberto = end; abrirMapa(areaMapa, end, c.mapaPadrao, escala) }
                    adiarFechamento(if (aberto != null) maxOf(tempoMs, 30_000) else tempoMs)
                }
                corpo.addView(l, mt(topo))
            }
            // Com um trecho só, o OfferParser trata como viagem (busca = 0): o embarque fica sem km.
            endereco("↑", o.embarque, o.kmBusca, o.minBusca, 8)
            endereco("↓", o.destino, o.kmViagem, o.minViagem, 0)
            corpo.addView(areaMapa)

            val alvo = o.destino ?: o.embarque!!
            val botoes = linha()
            fun botao(t: String, mapa: String) {
                val v = texto(t, 14f, corRoxoTxt, true).apply {
                    gravity = Gravity.CENTER
                    setPadding(dp(12), dp(11), dp(12), dp(11))
                    background = fundo(corFundo, 14, corBorda)
                    setCompoundDrawablesRelativeWithIntrinsicBounds(ctx.getDrawable(R.drawable.ic_pino)?.mutate()?.apply { setTint(corRoxoTxt) }, null, null, null)
                    compoundDrawablePadding = dp(6)
                    contentDescription = "Abrir o destino no $t"
                    setOnClickListener { esconder(); Mapas.abrir(ctx, alvo, mapa) }
                }
                botoes.addView(v, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(4); marginEnd = dp(4) })
            }
            botao("Google Maps", "google")
            botao("Waze", "waze")
            corpo.addView(botoes, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10); marginStart = -dp(4); marginEnd = -dp(4) })
        }

        val largura = ctx.resources.displayMetrics.widthPixels - dp(24)
        val params = WindowManager.LayoutParams(
            largura, WindowManager.LayoutParams.WRAP_CONTENT,
            tipoJanela,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = dp(28)
            windowAnimations = 0 // aparece na hora, sem animação de entrada
        }
        // Se o serviço acabou de ser desligado, o Android recusa a janela: não derruba o app.
        if (runCatching { wm.addView(raiz, params) }.isFailure) return
        view = raiz
        adiarFechamento(tempoMs)
    }

    private fun tempo(min: Int) = if (min >= 60) "%dh%02d".format(min / 60, min % 60) else "$min min"

    private val fechar = Runnable { esconder() }
    private fun adiarFechamento(ms: Long) {
        handler.removeCallbacks(fechar)
        handler.postDelayed(fechar, ms)
    }

    // ===== Mascote da faixa (imagens da interface, em assets/www/img) =====
    private val mascotes = mutableMapOf<Veredito, Bitmap?>()

    /** Usa "pensativo"/"bravo" se existirem; senão, as imagens que já temos. */
    /** Mascote do aviso de região: "dormindo" (lá não tem corrida) ou "festa" (região boa). */
    private val mascotesRegiao = mutableMapOf<String, Bitmap?>()
    private fun mascoteRegiao(nome: String): Bitmap? = mascotesRegiao.getOrPut(nome) {
        runCatching {
            ctx.assets.open("www/img/$nome.webp").use {
                BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = 2 })
            }
        }.getOrNull()
    }

    private fun mascote(v: Veredito): Bitmap? = mascotes.getOrPut(v) {
        val nomes = when (v) {
            Veredito.BOA -> listOf("verde")
            Veredito.MEDIA -> listOf("pensativo", "lupa")
            Veredito.RUIM -> listOf("bravo", "susto")
        }
        nomes.firstNotNullOfOrNull { n ->
            runCatching {
                ctx.assets.open("www/img/$n.webp").use {
                    BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = 2 })
                }
            }.getOrNull()
        }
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
        area.addView(w, LinearLayout.LayoutParams(-1, dp(220)).apply { topMargin = dp(6) })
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
    /** Selo do app com o logo oficial (Uber, 99, iFood); sem app conhecido, "R$". */
    private fun seloApp(app: String, escala: Float): View {
        val (fundo, logo) = when (app) {
            "99" -> Color.parseColor("#FFDD00") to R.drawable.marca_99
            "uber" -> Color.BLACK to R.drawable.marca_uber
            "ifood" -> Color.parseColor("#EA1D2C") to R.drawable.marca_ifood
            else -> ROXO to 0
        }
        val bg = GradientDrawable().apply { setColor(fundo); cornerRadius = dp(13 * escala).toFloat() }
        if (logo == 0) return TextView(ctx).apply {
            text = "R$"; setTextColor(Color.WHITE); typeface = Typeface.DEFAULT_BOLD
            textSize = 12f * escala; gravity = Gravity.CENTER
            setPadding(dp(10), 0, dp(10), 0); background = bg
        }
        return ImageView(ctx).apply {
            setImageResource(logo); scaleType = ImageView.ScaleType.FIT_CENTER; adjustViewBounds = false
            val v = dp((if (app == "99") 6 else 5) * escala)
            setPadding(dp(10 * escala), v, dp(10 * escala), v); background = bg
            contentDescription = when (app) { "99" -> "99"; "uber" -> "Uber"; else -> "iFood" }
        }
    }

    fun esconder() {
        handler.removeCallbacks(fechar)
        view?.let { rastro.fechou(it); runCatching { wm.removeView(it) } }
        view = null
        mapa?.destroy(); mapa = null
    }

    /** Faixa listrada (prejuízo) da barra "Para onde vai o dinheiro". */
    private class Listras(private val cor: Int, private val raio: Float) : Drawable() {
        private val claro = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(70, Color.red(cor), Color.green(cor), Color.blue(cor)) }
        private val risco = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = cor; strokeWidth = 5f }
        override fun draw(canvas: Canvas) {
            val b = bounds
            val forma = Path().apply { addRoundRect(b.left.toFloat(), b.top.toFloat(), b.right.toFloat(), b.bottom.toFloat(), raio, raio, Path.Direction.CW) }
            canvas.save(); canvas.clipPath(forma)
            canvas.drawRect(b, claro)
            var x = b.left - b.height().toFloat()
            while (x < b.right) { canvas.drawLine(x, b.bottom.toFloat(), x + b.height(), b.top.toFloat(), risco); x += 10f }
            canvas.restore()
        }
        override fun setAlpha(alpha: Int) {}
        override fun setColorFilter(cf: ColorFilter?) {}
        @Deprecated("Exigido pela API") override fun getOpacity() = PixelFormat.TRANSLUCENT
    }

    companion object {
        val VERDE = Color.parseColor("#7BC400")
        val AMARELO = Color.parseColor("#FFAE00")
        val VERMELHO = Color.parseColor("#F03E4E")
        // Aviso de região: cores fora do semáforo (não se confunde com boa/média/ruim)
        val AZUL_REGIAO = Color.parseColor("#1D4ED8")
        val TURQUESA_REGIAO = Color.parseColor("#0E7490")
        val ROXO = Color.parseColor("#6C1BFF")
        val ROXO_BARRA = Color.parseColor("#7C3AFF")
        val LILAS = Color.parseColor("#CDBEFF")
        val CHUMBO = Color.parseColor("#0B0B10")
        val CINZA = Color.parseColor("#3B3A46")
        val LINHA = Color.parseColor("#E4E2DB")
        val ROTULO = mapOf(Veredito.BOA to "BOA", Veredito.MEDIA to "MÉDIA", Veredito.RUIM to "RUIM")
        val SUBTITULO = mapOf(Veredito.BOA to "Pode aceitar", Veredito.MEDIA to "Pense antes", Veredito.RUIM to "Melhor passar")
        fun cor(v: Veredito) = when (v) { Veredito.BOA -> VERDE; Veredito.MEDIA -> AMARELO; Veredito.RUIM -> VERMELHO }
        /** Fundo da faixa: lima (texto escuro), âmbar (texto escuro), vermelho (texto branco). */
        fun corFaixa(v: Veredito) = when (v) {
            Veredito.BOA -> Color.parseColor("#B6FF2E"); Veredito.MEDIA -> AMARELO; Veredito.RUIM -> VERMELHO
        }
    }
}
