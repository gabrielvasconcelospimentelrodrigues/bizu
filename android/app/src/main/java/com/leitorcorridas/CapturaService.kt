package com.leitorcorridas

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.view.WindowManager
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

/**
 * Leitura por gravação de tela (sem acessibilidade), como no iPhone: o motorista autoriza, o Android mostra o
 * aviso de gravação e o Bizu reconhece o texto no próprio celular, ~1 quadro por segundo.
 * Nenhuma imagem sai do aparelho. Só vira print no histórico o quadro de uma oferta, se o motorista deixou ligado.
 * O Android encerra a gravação quando a tela é bloqueada (versões novas) ou quando o motorista para.
 */
class CapturaService : Service(), FontePrint {

    private val principal = Handler(Looper.getMainLooper())
    private val linha = HandlerThread("captura").apply { start() }
    private val fila by lazy { Handler(linha.looper) }
    private val ocr = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private var projecao: MediaProjection? = null
    private var tela: VirtualDisplay? = null
    private var leitorImg: ImageReader? = null
    private var leitor: Leitor? = null
    private var pedidoParar = false
    @Volatile private var fechado = false

    // Só na thread [fila]
    private var guardada: Image? = null
    private var ocupado = false
    private var ocupadoDesde = 0L
    private var escala = 1f
    // Só na thread principal: a tela parada não gera quadros novos, então repete o último texto (os prazos contam por leitura)
    private var ultimoTexto: Pair<String, String>? = null

    override var ultimoPrint: Bitmap? = null
        private set
    override fun tirarPrint(aoTer: (Bitmap) -> Unit) { ultimoPrint?.let(aoTer) }

    override fun onBind(i: Intent?): IBinder? = null

    @SuppressLint("ForegroundServiceType")   // o tipo está em src/gravacao/AndroidManifest.xml (só entra com -Pgravacao)
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == PARAR) { pedidoParar = true; stopSelf(); return START_NOT_STICKY }
        if (projecao != null) return START_NOT_STICKY
        @Suppress("DEPRECATION")
        val dados = intent?.getParcelableExtra<Intent>(DADOS)
        val ok = runCatching {
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, notificacao(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            else startForeground(ID, notificacao())
            comecar(intent!!.getIntExtra(CODIGO, 0), dados!!)
        }.onFailure { Diagnostico.log(this, "gravação não ligou: $it") }.isSuccess
        if (!ok) stopSelf()
        return START_NOT_STICKY
    }

    private fun comecar(codigo: Int, dados: Intent) {
        val p = (getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager).getMediaProjection(codigo, dados)
            ?: error("sem permissão")
        projecao = p
        p.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() { Diagnostico.log(this@CapturaService, "gravação encerrada pelo Android"); stopSelf() }
        }, principal)
        val (l, a, dpi) = medidas()
        val r = novoLeitor(l, a)
        tela = p.createVirtualDisplay("bizu", l, a, dpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, r.surface, null, fila)
        leitor = Leitor(this, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, this)
        rodando = true
        fila.post(ciclo)
        if (Mensagens.notificacaoLigada(this)) runCatching { Mensagens.mostrarNotificacao(this) }
        Diagnostico.log(this, "gravação ligada (${l}x$a)")
    }

    /** Tamanho da imagem: a tela com no máximo 1080 de largura menor (o texto continua legível e gasta menos). */
    private fun medidas(): Triple<Int, Int, Int> {
        val m = DisplayMetrics()
        @Suppress("DEPRECATION")
        (getSystemService(WINDOW_SERVICE) as WindowManager).defaultDisplay.getRealMetrics(m)
        escala = minOf(1f, 1080f / minOf(m.widthPixels, m.heightPixels))
        return Triple((m.widthPixels * escala).toInt(), (m.heightPixels * escala).toInt(), m.densityDpi)
    }

    private fun novoLeitor(l: Int, a: Int) = ImageReader.newInstance(l, a, PixelFormat.RGBA_8888, 3).also {
        leitorImg = it
        // Guarda sempre o quadro mais novo; quem escolhe a hora de ler é o ciclo
        it.setOnImageAvailableListener({ r ->
            val nova = runCatching { r.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
            guardada?.close(); guardada = nova
        }, fila)
    }

    /** Girou a tela: a gravação acompanha o tamanho novo (a permissão continua a mesma). */
    override fun onConfigurationChanged(c: Configuration) {
        super.onConfigurationChanged(c)
        fila.post {
            val t = tela ?: return@post
            val velho = leitorImg ?: return@post
            val (l, a, dpi) = medidas()
            if (fechado || l == velho.width && a == velho.height) return@post
            runCatching {
                guardada?.close(); guardada = null
                val novo = novoLeitor(l, a)
                // Nesta ordem: ao mudar o tamanho, o Android mede a superfície atual (com a antiga, a imagem sai encolhida)
                t.surface = novo.surface; t.resize(l, a, dpi)
                velho.close()
            }.onFailure { Diagnostico.log(this, "girar a tela: $it") }
        }
    }

    private val ciclo = object : Runnable {
        override fun run() {
            if (fechado) return
            runCatching { umQuadro() }.onFailure { ocupado = false; Diagnostico.log(this@CapturaService, "quadro: $it") }
            fila.postDelayed(this, INTERVALO_MS)
        }
    }

    private fun umQuadro() {
        if (ocupado && System.currentTimeMillis() - ocupadoDesde < 5_000) return
        // Pausado, ou o próprio Bizu na frente (o Histórico também tem valores): não lê
        if (Pausa.ativa(this) || MainActivity.visivel) { guardada?.close(); guardada = null; principal.post { ultimoTexto = null }; return }
        val img = guardada
        if (img == null) { principal.post { ultimoTexto?.let { (t, b) -> leitor?.quadro(t, b) } }; return }
        guardada = null
        val bmp = try { paraBitmap(img) } finally { img.close() }
        ocupado = true; ocupadoDesde = System.currentTimeMillis()
        principal.post { ler(bmp) }
    }

    private fun paraBitmap(img: Image): Bitmap {
        val p = img.planes[0]
        val largura = p.rowStride / p.pixelStride
        val cheia = Bitmap.createBitmap(largura, img.height, Bitmap.Config.ARGB_8888)
        cheia.copyPixelsFromBuffer(p.buffer)
        if (largura == img.width) return cheia
        return Bitmap.createBitmap(cheia, 0, 0, img.width, img.height).also { cheia.recycle() }
    }

    /** Thread principal: apaga as nossas janelas da imagem, reconhece o texto e entrega ao [Leitor]. */
    private fun ler(bmp: Bitmap) {
        val l = leitor
        if (fechado || l == null) { bmp.recycle(); return }
        val tampa = Paint().apply { color = Color.BLACK }
        val paraLer = if (l.janelasNossas().isEmpty()) bmp else bmp.copy(Bitmap.Config.ARGB_8888, true).also { c ->
            val cv = Canvas(c)
            for (r in l.janelasNossas()) cv.drawRect(Rect((r.left * escala).toInt(), (r.top * escala).toInt(),
                (r.right * escala).toInt() + 1, (r.bottom * escala).toInt() + 1), tampa)
        }
        ocr.process(InputImage.fromBitmap(paraLer, 0))
            .addOnSuccessListener { res ->
                if (fechado) return@addOnSuccessListener
                val pedacos = res.textBlocks.flatMap { it.lines }.mapNotNull { x ->
                    x.boundingBox?.let { Pedaco(x.text, it.centerY(), it.left) } }
                val alt = paraLer.height
                val tudo = OrdemLeitura.juntar(pedacos, alt)
                val baixo = OrdemLeitura.juntar(pedacos.filter { it.meioY > alt * 0.30 }, alt)
                ultimoTexto = tudo to baixo
                ultimoPrint?.recycle(); ultimoPrint = bmp
                l.quadro(tudo, baixo)
            }
            .addOnCompleteListener {
                if (paraLer !== bmp) paraLer.recycle()
                if (ultimoPrint !== bmp) bmp.recycle()
                fila.post { ocupado = false }
            }
    }

    private fun notificacao(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CANAL, "Leitura ligada", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        val parar = PendingIntent.getService(this, 5, Intent(this, CapturaService::class.java).setAction(PARAR), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CANAL)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle("Bizu lendo as ofertas")
            .setContentText("Bloquear a tela pode desligar a leitura.")
            .setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(this, 4, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .addAction(Notification.Action.Builder(null, "Parar", parar).build())
            .build()
    }

    override fun onDestroy() {
        val estava = rodando
        rodando = false; fechado = true
        // Parou sem o motorista (nem o admin) pedir: avisa na hora para religar
        if (estava && !pedidoParar && !trocandoModo && !Pausa.ativa(this)) AvisoNotificacao.gravacaoParou(this)
        trocandoModo = false
        leitor?.fechar(); leitor = null
        runCatching { projecao?.stop() }
        fila.post {
            runCatching { tela?.release() }
            guardada?.close(); guardada = null
            runCatching { leitorImg?.close() }
            linha.quitSafely()
        }
        ocr.close()
        ultimoPrint = null
        super.onDestroy()
    }

    companion object {
        private const val PARAR = "com.leitorcorridas.PARAR"
        private const val CODIGO = "codigo"
        private const val DADOS = "dados"
        private const val CANAL = "gravacao"
        private const val ID = 90
        private const val INTERVALO_MS = 1_000L

        @Volatile var rodando = false
            private set
        private var trocandoModo = false

        fun ligar(ctx: Context, codigo: Int, dados: Intent) {
            ctx.startForegroundService(Intent(ctx, CapturaService::class.java).putExtra(CODIGO, codigo).putExtra(DADOS, dados))
        }
        /** O admin voltou para a acessibilidade. */
        fun parar(ctx: Context) {
            if (!rodando) return
            trocandoModo = true
            ctx.stopService(Intent(ctx, CapturaService::class.java))
        }
    }
}
