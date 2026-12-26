package com.leitorcorridas

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Serviço de acessibilidade: lê a oferta de corrida na tela do app do motorista
 * e mostra o semáforo por cima.
 *
 * - Uber: lê o texto da tela (acessibilidade).
 * - 99: o app não expõe texto, então lê por imagem ([LeitorPorImagem]).
 *
 * Importante: este serviço só LÊ a tela. Ele não aceita nem recusa
 * corridas — automatizar toques é o que gerou os processos da Uber.
 */
class RideReaderService : AccessibilityService() {

    private lateinit var leitor: Leitor
    private lateinit var porImagem: LeitorPorImagem
    /** Ligado no onDestroy: prints/OCR que terminarem depois disso são ignorados. */
    @Volatile private var destruido = false

    private val handler = Handler(Looper.getMainLooper())

    override fun onServiceConnected() {
        // O admin escolheu a gravação de tela: a acessibilidade fica desligada de verdade
        if (ModoLeitura.atual(this) != ModoLeitura.ACESSIBILIDADE) { desligadoPeloModo = true; disableSelf(); return }
        porImagem = LeitorPorImagem(this)
        leitor = Leitor(this, android.view.WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, porImagem)
        instancia = this
        rodando = true
        // Depois de reiniciar o celular, recoloca o atalho das mensagens rápidas.
        if (Mensagens.notificacaoLigada(this)) runCatching { Mensagens.mostrarNotificacao(this) }
        Diagnostico.log(this, "serviço conectado")
        voltarAoApp()
    }

    /** Se o motorista acabou de ligar a leitura pelo app, volta para o app (sem ficar perdido nos Ajustes). */
    private fun voltarAoApp() {
        val p = getSharedPreferences("ligar", MODE_PRIVATE)
        val pedidoEm = p.getLong("pedidoEm", 0L)
        if (System.currentTimeMillis() - pedidoEm > 5 * 60_000) return
        p.edit().remove("pedidoEm").apply()
        runCatching {
            startActivity(android.content.Intent(this, MainActivity::class.java)
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or
                    android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
        }.onFailure { Diagnostico.log(this, "voltar ao app falhou: $it") }
    }

    /**
     * O mapa da Uber gera dezenas de eventos por segundo. Ler a tela inteira em cada
     * um entope a thread principal (a mesma que desenha o balão) e o balão atrasa.
     * Por isso juntamos os eventos: no máximo uma leitura a cada [INTERVALO_MS].
     */
    private var leituraAgendada = false
    private val leitura = Runnable { leituraAgendada = false; lerTela() }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (!::leitor.isInitialized || event.packageName?.toString() !in PACOTES_ALVO) return
        if (event.eventType == AccessibilityEvent.TYPE_VIEW_CLICKED) {
            if (event.packageName?.toString() == PACOTE_IFOOD) { aprenderToque(event); return }
            verificarToque(event); return
        }
        if (leituraAgendada) return
        leituraAgendada = true
        handler.postDelayed(leitura, INTERVALO_MS)
    }

    /** Lê todas as janelas da Uber/99 (a oferta pode vir em janela flutuante). */
    private fun lerTela() {
        val c = leitor.criterios()
        val janelas = runCatching { windows.toList() }.getOrDefault(emptyList())
        for (j in janelas) {
            val raiz = j.root ?: continue
            val pacote = raiz.packageName?.toString() ?: continue
            if (pacote !in PACOTES_ALVO) continue
            if (pacote == PACOTE_99 && !c.app99 || pacote == PACOTE_UBER && !c.appUber) continue // desligado pelo motorista

            if (pacote == PACOTE_IFOOD) {   // anota a tela (para melhorar a leitura) e avalia a oferta, se tiver
                aprender(j, raiz)
                val txt = buildString { coletarTexto(raiz, this) }
                if (txt.contains("R$")) leitor.processarEntrega("ifood", txt)
                else lerIfoodPorImagem(j)   // se o iFood não mostrar o texto para a acessibilidade, lê pela imagem
                continue
            }
            if (pacote == PACOTE_99) {
                // O 99 não expõe texto: se a janela dele ocupa boa parte da tela, liga a leitura por imagem.
                val r = Rect().also { j.getBoundsInScreen(it) }
                if (r.height() > resources.displayMetrics.heightPixels * 0.4) iniciarLeituraPorImagem()
                continue
            }
            leitor.processar(pacote, buildString { coletarTexto(raiz, this) })
        }
    }

    // ===== 99: leitura por imagem enquanto o 99 estiver na frente =====
    private var lendoPorImagem = false
    private val cicloImagem = Runnable { cicloLeituraPorImagem() }

    private fun iniciarLeituraPorImagem() {
        if (lendoPorImagem) return
        lendoPorImagem = true
        Diagnostico.log(this, "99 na tela: leitura por imagem ligada")
        handler.post(cicloImagem)
    }

    private fun cicloLeituraPorImagem() {
        if (destruido) return
        val noTopo = rootInActiveWindow?.packageName?.toString() == PACOTE_99 ||
            runCatching { windows.any { it.root?.packageName == PACOTE_99 && it.isActive } }.getOrDefault(false)
        if (!noTopo) {
            lendoPorImagem = false
            Diagnostico.log(this, "99 saiu da frente: leitura por imagem desligada")
            return
        }
        if (!leitor.criterios().app99) { lendoPorImagem = false; return }
        // Pausado: não tira print (economiza bateria); só confere de novo depois.
        if (Pausa.ativa(this)) { handler.postDelayed(cicloImagem, INTERVALO_IMAGEM_MS); return }
        porImagem.ler { texto ->
            if (destruido) return@ler
            leitor.depoisDaOferta99(texto)
            leitor.processar(PACOTE_99, texto)
        }
        handler.postDelayed(cicloImagem, INTERVALO_IMAGEM_MS)
    }

    /** Uber avisa o toque nos botões: "Aceitar" / "Tenho interesse" = aceita; "Recusar"/fechar = recusada. */
    private fun verificarToque(e: AccessibilityEvent) {
        val pacote = leitor.pacotePendente ?: return
        if (e.packageName?.toString() != pacote) return
        val txt = buildString {
            e.text?.forEach { append(it).append(' ') }
            append(e.contentDescription ?: "").append(' ')
            e.source?.let { append(it.text ?: "").append(' ').append(it.contentDescription ?: "") }
        }
        Diagnostico.log(this, "toque [$pacote]: $txt")
        leitor.toque(txt)
    }

    // ===== iFood: modo aprendizado =====
    // Ainda não sabemos como é a tela de oferta do iFood por dentro. Enquanto ele estiver na frente, o Bizu só ANOTA
    // no diagnóstico (fica no celular) os textos e ids que aparecem, sem avaliar nem mostrar cartão. Com essas
    // anotações (Ajustes > Prints e diagnóstico > Enviar) a leitura de verdade é escrita. Nunca toca em nada.
    private var ultimaTelaIfood = 0
    private var ultimoLogIfood = 0L

    private fun aprender(j: android.view.accessibility.AccessibilityWindowInfo, raiz: AccessibilityNodeInfo) {
        val sb = StringBuilder()
        despejar(raiz, sb)
        val txt = sb.toString()
        val assinatura = txt.replace(Regex("\\d{1,2}:\\d{2}"), "").hashCode()   // relógio mudando não conta como tela nova
        val agora = System.currentTimeMillis()
        if (assinatura == ultimaTelaIfood || agora - ultimoLogIfood < 1_000) return
        ultimaTelaIfood = assinatura; ultimoLogIfood = agora
        val r = Rect().also { j.getBoundsInScreen(it) }
        val alt = resources.displayMetrics.heightPixels
        val vazio = txt.isBlank()
        Diagnostico.log(this, "iFood tela [janela ${r.width()}x${r.height()} de ${alt}px, tipo ${j.type}${if (vazio) ", SEM TEXTO" else ""}]:\n${txt.take(6_000)}")
    }

    private var ultimaImagemIfood = 0L
    /** Plano B: oferta do iFood só em imagem. Lê no máximo a cada 1,5 s e só com a janela dele ocupando boa parte da tela. */
    private fun lerIfoodPorImagem(j: android.view.accessibility.AccessibilityWindowInfo) {
        val agora = System.currentTimeMillis()
        if (agora - ultimaImagemIfood < INTERVALO_IMAGEM_MS || Pausa.ativa(this)) return
        val r = Rect().also { j.getBoundsInScreen(it) }
        if (r.height() < resources.displayMetrics.heightPixels * 0.4) return
        ultimaImagemIfood = agora
        porImagem.ler { texto -> if (!destruido && texto.contains("R$")) leitor.processarEntrega("ifood", texto) }
    }

    /** Uma linha por elemento com texto: id | texto | descrição | posição (para saber onde fica valor, km e botões). */
    private fun despejar(no: AccessibilityNodeInfo?, sb: StringBuilder, prof: Int = 0) {
        if (no == null || prof > 40 || sb.length > 6_000) return
        val t = no.text?.toString()?.trim().orEmpty()
        val d = no.contentDescription?.toString()?.trim().orEmpty()
        if (t.isNotEmpty() || d.isNotEmpty()) {
            val r = Rect().also { no.getBoundsInScreen(it) }
            val id = no.viewIdResourceName?.substringAfter(":id/") ?: "-"
            sb.append("  ").append(id).append(" | ").append(t.replace('\n', ' '))
            if (d.isNotEmpty() && d != t) sb.append(" | desc: ").append(d.replace('\n', ' '))
            sb.append(" | ").append(r.left).append(',').append(r.top)
            if (no.isClickable) sb.append(" [toque]")
            sb.append('\n')
        }
        for (i in 0 until no.childCount) despejar(no.getChild(i), sb, prof + 1)
    }

    private fun aprenderToque(e: AccessibilityEvent) {
        val txt = buildString {
            e.text?.forEach { append(it).append(' ') }
            append(e.contentDescription ?: "")
            e.source?.let { append(" id=").append(it.viewIdResourceName ?: "-") }
        }
        Diagnostico.log(this, "iFood toque: ${txt.trim()}")
    }

    private fun coletarTexto(no: AccessibilityNodeInfo?, sb: StringBuilder, prof: Int = 0) {
        if (no == null || prof > 40) return
        no.text?.let { sb.append(it).append(' ') }
        no.contentDescription?.let { sb.append(it).append(' ') }
        for (i in 0 until no.childCount) coletarTexto(no.getChild(i), sb, prof + 1)
    }

    override fun onInterrupt() {}

    /** O admin mudou para a gravação de tela: desliga a chave da acessibilidade (o motorista religa se voltar). */
    fun desligarPeloModo() { handler.post { desligadoPeloModo = true; runCatching { disableSelf() } } }
    private var desligadoPeloModo = false

    override fun onDestroy() {
        // O Android desligou a leitura sem o motorista pausar (Xiaomi, economia de bateria...): avisa na hora
        if (!desligadoPeloModo && !Pausa.ativa(this)) AvisoNotificacao.leituraParou(this)
        destruido = true
        instancia = null
        rodando = false
        handler.removeCallbacksAndMessages(null)
        if (::leitor.isInitialized) leitor.fechar()
        if (::porImagem.isInitialized) porImagem.fechar()
        super.onDestroy()
    }

    companion object {
        private const val INTERVALO_MS = 150L
        private const val INTERVALO_IMAGEM_MS = 1_500L
        const val PACOTE_99 = "com.app99.driver"
        const val PACOTE_UBER = "com.ubercab.driver"
        const val PACOTE_IFOOD = "br.com.ifood.driver.app"
        /** true só enquanto o serviço está de fato conectado (não basta a chave estar ligada). */
        @Volatile var rodando = false
            private set
        @Volatile var instancia: RideReaderService? = null
            private set
        val PACOTES_ALVO = setOf(
            PACOTE_UBER,            // Uber Driver
            PACOTE_99,              // 99 Motorista
            PACOTE_IFOOD,           // iFood para Entregadores (modo aprendizado: só anota)
        )
    }
}
