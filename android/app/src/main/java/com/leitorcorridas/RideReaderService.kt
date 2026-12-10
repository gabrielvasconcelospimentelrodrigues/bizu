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

    private lateinit var overlay: OverlayManager
    private lateinit var barra: BarraViagem
    private lateinit var narrador: Narrador
    private lateinit var porImagem: LeitorPorImagem
    private val ultimoTextoLog = mutableMapOf<String, String>()
    /** Ofertas já avisadas (assinatura → quando). Um mapa, não só a última: Radar e cartão alternam. */
    private val avisadas = mutableMapOf<String, Long>()
    /** Ligado no onDestroy: prints/OCR que terminarem depois disso são ignorados. */
    @Volatile private var destruido = false

    private val handler = Handler(Looper.getMainLooper())

    override fun onServiceConnected() {
        overlay = OverlayManager(this)
        barra = BarraViagem(this)
        narrador = Narrador(this)
        porImagem = LeitorPorImagem(this)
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
        if (event.packageName?.toString() !in PACOTES_ALVO) return
        if (event.eventType == AccessibilityEvent.TYPE_VIEW_CLICKED) { verificarToque(event); return }
        if (leituraAgendada) return
        leituraAgendada = true
        handler.postDelayed(leitura, INTERVALO_MS)
    }

    /** Lê todas as janelas da Uber/99 (a oferta pode vir em janela flutuante). */
    private fun lerTela() {
        val c = criterios()
        val janelas = runCatching { windows.toList() }.getOrDefault(emptyList())
        for (j in janelas) {
            val raiz = j.root ?: continue
            val pacote = raiz.packageName?.toString() ?: continue
            if (pacote !in PACOTES_ALVO) continue
            if (pacote == PACOTE_99 && !c.app99 || pacote == PACOTE_UBER && !c.appUber) continue // desligado pelo motorista

            if (pacote == PACOTE_99) {
                // O 99 não expõe texto: se a janela dele ocupa boa parte da tela, liga a leitura por imagem.
                val r = Rect().also { j.getBoundsInScreen(it) }
                if (r.height() > resources.displayMetrics.heightPixels * 0.4) iniciarLeituraPorImagem()
                continue
            }
            processar(pacote, buildString { coletarTexto(raiz, this) })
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
        if (!criterios().app99) { lendoPorImagem = false; return }
        // Pausado: não tira print (economiza bateria); só confere de novo depois.
        if (Pausa.ativa(this)) { handler.postDelayed(cicloImagem, INTERVALO_IMAGEM_MS); return }
        porImagem.ler { texto ->
            if (destruido) return@ler
            // O 99 não avisa o toque em "Aceitar": procura sinais de corrida em andamento na tela.
            if (pendente?.pacote == PACOTE_99) {
                // Diário: o que aparece depois da oferta (para calibrar o "aceita" do 99)
                if (!texto.contains("R$") && ultimoTextoLog["99-depois"] != texto) {
                    ultimoTextoLog["99-depois"] = texto
                    Diagnostico.log(this, "[99 depois da oferta] $texto")
                }
                when {
                    RE_EM_ANDAMENTO.containsMatchIn(texto) -> { concluir("aceita", decidiu = true); barra.viuViagem = true }
                    // A oferta sumiu da tela sem virar viagem: recusou (ou deixou passar).
                    // Duas leituras seguidas (~3 s) para não confundir com a troca de tela do aceite.
                    !texto.contains("R$") -> if (++semOferta99 >= 2) {
                        recusa99 = pendente; recusa99Em = System.currentTimeMillis()
                        concluir("recusada", decidiu = true)
                    }
                    else -> semOferta99 = 0
                }
            } else recusa99?.let { r ->
                // Marcou "recusada" mas a tela da viagem apareceu logo depois: era aceite (tela de transição).
                if (System.currentTimeMillis() - recusa99Em > CORRIGE_ACEITE_MS) recusa99 = null
                else if (RE_EM_ANDAMENTO.containsMatchIn(texto)) {
                    recusa99 = null
                    Historico.marcar(this, r.momento, "aceita")
                    aceitasRecentes[r.assinatura] = System.currentTimeMillis()
                    iniciarBarra(r.momento)
                    Diagnostico.log(this, "-> oferta ${r.momento}: corrigida para aceita (viagem apareceu)")
                }
            }
            processar(PACOTE_99, texto)
        }
        handler.postDelayed(cicloImagem, INTERVALO_IMAGEM_MS)
    }

    // ===== Aceita ou recusada? (o app só observa; quem toca é o motorista) =====
    private data class Pendente(val momento: Long, val pacote: String, val assinatura: String)
    private var pendente: Pendente? = null
    private val tempoEsgotado = Runnable {
        if (destruido) return@Runnable
        // Uber: o toque pode ter escapado; se a tela da viagem aparecer logo depois, vira aceita (ver acompanharUber)
        pendente?.takeIf { it.pacote == PACOTE_UBER && !ofertaEmViagem }?.let { recusaUber = it; recusaUberEm = System.currentTimeMillis() }
        concluir("recusada")
    }
    /** Uber: a última "recusada" pelo prazo (sem toque), que ainda pode virar aceita se a viagem aparecer. */
    private var recusaUber: Pendente? = null
    private var recusaUberEm = 0L
    /** Última vez que a tela de viagem da Uber apareceu; oferta que chega durante uma viagem não vira aceita pela tela. */
    private var viagemVistaEm = 0L
    private var ofertaEmViagem = false
    /** 99: leituras seguidas sem a oferta na tela; e a última "recusada" que ainda pode virar aceite. */
    private var semOferta99 = 0
    private var recusa99: Pendente? = null
    private var recusa99Em = 0L

    /** Ofertas aceitas: a tela da viagem pode repetir o mesmo valor/km e não deve virar "nova oferta". */
    private val aceitasRecentes = mutableMapOf<String, Long>()

    private fun aguardarDecisao(momento: Long, pacote: String, assinatura: String) {
        pendente?.let { concluir("recusada") } // chegou outra oferta: a anterior não foi aceita
        pendente = Pendente(momento, pacote, assinatura)
        ofertaEmViagem = pacote == PACOTE_UBER && System.currentTimeMillis() - viagemVistaEm < 90_000L
        semOferta99 = 0
        handler.removeCallbacks(tempoEsgotado)
        handler.postDelayed(tempoEsgotado, PRAZO_DECISAO_MS)
    }

    /**
     * [decidiu] = o motorista tocou em aceitar/recusar (ou o 99 mostrou a viagem).
     * Sem isso (oferta nova chegou, prazo acabou) o cartão fica: pode já ser o da oferta nova.
     */
    private fun concluir(status: String, decidiu: Boolean = false) {
        val p = pendente ?: return
        pendente = null
        handler.removeCallbacks(tempoEsgotado)
        Historico.marcar(this, p.momento, status)
        if (decidiu) AvisoNotificacao.cancelar(this)   // a oferta saiu da tela: a notificação dela também sai
        val pegou = status == "aceita" || status == "interesse"
        if (pegou) aceitasRecentes[p.assinatura] = System.currentTimeMillis()
        if (status == "aceita") iniciarBarra(p.momento)
        if (status == "interesse") interesses[p.momento] = System.currentTimeMillis()
        if (decidiu) {
            narrador.parar()
            val c = criterios()
            if ((pegou && c.fecharAoAceitar) || (status == "recusada" && c.fecharAoRecusar)) overlay.esconder()
        }
        Diagnostico.log(this, "-> oferta ${p.momento}: $status")
    }

    /** Uber avisa o toque nos botões: "Aceitar" / "Tenho interesse" = aceita; "Recusar"/fechar = recusada. */
    private fun verificarToque(e: AccessibilityEvent) {
        val p = pendente ?: return
        if (e.packageName?.toString() != p.pacote) return
        val txt = buildString {
            e.text?.forEach { append(it).append(' ') }
            append(e.contentDescription ?: "").append(' ')
            e.source?.let { append(it.text ?: "").append(' ').append(it.contentDescription ?: "") }
        }
        Diagnostico.log(this, "toque [${p.pacote}]: $txt")
        when { // recusar primeiro: "Não tenho interesse" contém "tenho interesse"
            RE_RECUSAR.containsMatchIn(txt) -> concluir("recusada", decidiu = true)
            // "Tenho interesse" só entra na fila da Uber: vira "aceita" quando a viagem aparecer (ver acompanharUber)
            RE_INTERESSE.containsMatchIn(txt) -> concluir("interesse", decidiu = true)
            RE_ACEITAR.containsMatchIn(txt) -> concluir("aceita", decidiu = true)
        }
    }

    // ===== Depois do toque (Uber): a viagem veio? foi cancelada? quanto pagou? (ver Desfecho) =====
    private val interesses = mutableMapOf<Long, Long>() // momento da oferta -> quando tocou "Tenho interesse"
    private var cancelandoEm = 0L
    private var canceladaEm = 0L
    private var inicialUberDesde = 0L
    private var ultimaVistaUber: Double? = null
    private var ultimaConferidaEm = 0L
    private var ultimoTextoDepois = ""

    private fun acompanharUber(bruto: String) {
        val texto = bruto.replace(' ', ' ') // a Uber usa espaço não separável ("R$ 6,42")
        val agora = System.currentTimeMillis()

        if (interesses.isNotEmpty()) {
            // Diário: telas sem "R$" logo depois do "Tenho interesse" (para calibrar o que é "a viagem veio")
            if (!texto.contains("R$") && texto != ultimoTextoDepois) {
                ultimoTextoDepois = texto
                Diagnostico.log(this, "[uber depois do interesse] ${texto.take(300)}")
            }
            if (Desfecho.viagemEmAndamento(texto)) {
                val m = interesses.keys.max(); interesses.clear()
                marcarDesfecho(m, "aceita", null, "Tenho interesse: a viagem veio")
                iniciarBarra(m)
            } else interesses.entries.filter { agora - it.value > INTERESSE_MS }.map { it.key }.forEach {
                interesses.remove(it); marcarDesfecho(it, "perdida", null, "Tenho interesse: foi para outro motorista")
            }
        }

        // A tela da viagem apareceu sem oferta na tela: o motorista aceitou (o toque pode não ter sido visto). Igual ao iPhone.
        if (!texto.contains("R$") && Desfecho.viagemEmAndamento(texto)) {
            val p = pendente
            if (p != null && p.pacote == PACOTE_UBER && !ofertaEmViagem) {
                Diagnostico.log(this, "-> oferta ${p.momento}: viagem apareceu sem ver o toque")
                concluir("aceita", decidiu = true)
            } else recusaUber?.let { r ->
                recusaUber = null
                if (agora - recusaUberEm < CORRIGE_ACEITE_MS) {
                    Historico.marcar(this, r.momento, "aceita")
                    aceitasRecentes[r.assinatura] = agora
                    iniciarBarra(r.momento)
                    Diagnostico.log(this, "-> oferta ${r.momento}: corrigida para aceita (viagem apareceu)")
                }
            }
            viagemVistaEm = agora
        }

        acompanharBarra(texto, agora)

        if (Desfecho.cancelando(texto)) cancelandoEm = agora
        else if (cancelandoEm > 0 && Desfecho.viagemEmAndamento(texto)) cancelandoEm = 0 // "Continuar viagem": não cancelou
        else if (cancelandoEm > 0 && Desfecho.telaInicial(texto)) {
            if (agora - cancelandoEm < CANCELANDO_MS)
                Desfecho.quemCancelou(Desfecho.linhas(Historico.ler(this)), agora)
                    ?.let { marcarDesfecho(it.momento, "cancelada", null, "motorista cancelou"); fimDaBarra(it.momento) }
            cancelandoEm = 0
        }
        if (Desfecho.canceladaPeloPassageiro(texto) && agora - canceladaEm > 60_000L) {
            canceladaEm = agora
            Desfecho.quemCancelou(Desfecho.linhas(Historico.ler(this)), agora)
                ?.let { marcarDesfecho(it.momento, "cancelada", null, "passageiro cancelou"); fimDaBarra(it.momento) }
        }

        // Tela inicial parada, sem oferta esperando: se voltou cedo demais, a aceita foi cancelada (Desfecho.voltouCedo)
        if (pendente == null && interesses.isEmpty() && !Desfecho.viagemEmAndamento(texto) && Desfecho.telaInicial(texto)) {
            if (inicialUberDesde == 0L) inicialUberDesde = agora
            else Desfecho.voltouCedo(Desfecho.linhas(Historico.ler(this)), inicialUberDesde, agora)?.let {
                marcarDesfecho(it.momento, "cancelada", null, "voltou para a tela inicial antes de a corrida terminar"); fimDaBarra(it.momento)
            }
        } else inicialUberDesde = 0

        // "Última viagem de Uber X R$ 6,42": confere quando o valor muda (ou a cada 15 s, a tela fica ali)
        val v = Desfecho.ultimaViagem(texto) ?: return
        val anterior = ultimaVistaUber
        if (v == anterior && agora - ultimaConferidaEm < 15_000L) return
        ultimaVistaUber = v; ultimaConferidaEm = agora
        val novo = anterior != null && anterior != v // ao ligar o serviço, a tela ainda mostra uma viagem antiga
        Desfecho.quemTerminou(Desfecho.linhas(Historico.ler(this)), v, novo, agora, semToque = true)?.let {
            interesses.remove(it.momento)
            marcarDesfecho(it.momento, Desfecho.statusAoTerminar(it), v, "Uber pagou R$ $v (oferta R$ ${it.valor})")
            fimDaBarra(it.momento)
        }
    }

    // ===== 99: cancelamento depois do aceite (o 99 não mostra "Última viagem": só a tela diz) =====
    private var viagem99VistaEm = 0L
    private var cancelando99Em = 0L
    private var cancelada99Em = 0L
    private var semViagem99 = 0

    private fun acompanhar99(texto: String) {
        val agora = System.currentTimeMillis()
        val emViagem = !texto.contains("R$") && (RE_EM_ANDAMENTO.containsMatchIn(texto) || Desfecho.viagemEmAndamento(texto))
        if (emViagem) viagem99VistaEm = agora
        // Só cancela a corrida que estava rolando (viagem vista há menos de 10 min): o histórico do 99 também diz "cancelada"
        fun cancelar(motivo: String) {
            if (agora - viagem99VistaEm > 10 * 60_000L) return
            Desfecho.quemCancelou(Desfecho.linhas(Historico.ler(this), "99"), agora)
                ?.let { marcarDesfecho(it.momento, "cancelada", null, motivo); fimDaBarra(it.momento) }
        }
        if (Desfecho.canceladaPeloPassageiro(texto) && agora - cancelada99Em > 60_000L) {
            cancelada99Em = agora; cancelando99Em = 0
            cancelar("99: corrida cancelada")
            return
        }
        when {
            Desfecho.cancelando(texto) -> { cancelando99Em = agora; semViagem99 = 0 }
            cancelando99Em == 0L -> {}
            emViagem -> cancelando99Em = 0 // voltou para a corrida: não cancelou
            agora - cancelando99Em > CANCELANDO_MS -> cancelando99Em = 0
            // Saiu da tela de cancelar e a corrida não voltou (2 leituras seguidas): o motorista cancelou
            ++semViagem99 >= 2 -> { cancelando99Em = 0; cancelar("99: motorista cancelou") }
        }
    }

    // ===== Barra da corrida em andamento (ver BarraViagem) =====
    private data class Lida(val o: RideOffer, val a: Avaliacao, val app: String)
    /** Últimas ofertas avisadas (momento → dados), para montar a barra quando a corrida for aceita. */
    private val lidas = object : LinkedHashMap<Long, Lida>() {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<Long, Lida>?) = size > 12
    }
    private var inicialDesde = 0L

    private fun iniciarBarra(momento: Long) {
        conferirMetaLucro()
        val l = lidas[momento] ?: return
        if (!criterios().barraViagem) return
        barra.mostrar(momento, l.o, l.a, l.app, criterios().custoPorKm)
        Diagnostico.log(this, "barra da corrida: ligada ($momento)")
    }

    /** Meta de lucro do dia: avisa (voz + notificação) uma vez por dia, na corrida aceita que fizer passar da meta. */
    /** Óleo e revisão (aba Carro): avisa uma vez quando fica perto e uma vez quando passa do km. */
    private fun conferirManutencao() {
        val c = criterios()
        val sp = getSharedPreferences("manutencao_aviso", MODE_PRIVATE)
        for (i in Manutencao.itens(c, System.currentTimeMillis())) {
            val fase = Manutencao.fase(i)
            if (fase.isEmpty()) continue
            val chave = "${i.chave}:${i.proxima.toLong()}"          // troca nova = próxima nova = avisa de novo
            if (sp.getString(chave, "") == fase) continue
            sp.edit().putString(chave, fase).apply()
            AvisoNotificacao.manutencao(this, i)
            Diagnostico.log(this, "manutenção: ${i.nome} $fase (faltam %.0f km)".format(i.faltam))
        }
    }

    private fun conferirMetaLucro() {
        runCatching { conferirManutencao() }
        val c = criterios()
        if (c.metaLucroDia <= 0) return
        val lucro = BizuDiz.lucroHoje(Historico.ler(this), c)
        if (lucro < c.metaLucroDia) return
        val hoje = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
        val sp = getSharedPreferences("meta_lucro", MODE_PRIVATE)
        if (sp.getString("avisada", null) == hoje) return
        sp.edit().putString("avisada", hoje).apply()
        AvisoNotificacao.metaBatida(this, lucro, c.metaLucroDia)
        if (c.vozAtiva) narrador.falar("Meta do dia batida! Você já lucrou ${FraseVoz.reais(lucro)} hoje.", c.vozVelocidade, atrasoMs = 1500)
        Diagnostico.log(this, "meta de lucro batida: %.2f de %.2f".format(lucro, c.metaLucroDia))
    }

    private fun fimDaBarra(momento: Long? = null) {
        if (barra.momento == null || (momento != null && barra.momento != momento)) return
        barra.esconder()
        Diagnostico.log(this, "barra da corrida: desligada")
    }

    /** Uber: a viagem apareceu e depois a tela inicial ficou (5 s+) = a corrida acabou. */
    private fun acompanharBarra(texto: String, agora: Long) {
        if (barra.momento == null) return
        if (Desfecho.viagemEmAndamento(texto)) { barra.viuViagem = true; inicialDesde = 0; return }
        if (!Desfecho.telaInicial(texto)) { inicialDesde = 0; return }
        if (!barra.viuViagem && agora - barra.iniciadaEm < 10 * 60_000L) return
        if (inicialDesde == 0L) inicialDesde = agora
        else if (agora - inicialDesde > 5_000L) { inicialDesde = 0; fimDaBarra() }
    }

    private fun marcarDesfecho(momento: Long, status: String, valorFinal: Double?, motivo: String) {
        Historico.marcar(this, momento, status, valorFinal)
        Diagnostico.log(this, "-> oferta $momento: $status ($motivo)")
    }

    /** Tarifas aprendidas com o histórico (recalcula a cada 10 min: muda devagar). */
    private var tarifasCache: Map<String, Tarifa> = emptyMap()
    private var tarifasEm = 0L
    private fun normalDa(c: Criterios, app: String, o: RideOffer): Double? {
        val agora = System.currentTimeMillis()
        if (agora - tarifasEm > 10 * 60_000L) { tarifasCache = Tarifas.aprender(Historico.ler(this)); tarifasEm = agora }
        return Tarifas.daCategoria(c, tarifasCache, app, o.categoria)?.normal(o.kmViagem, o.minViagem)
    }

    /** Critérios em memória (relidos a cada 2 s: a tela é lida várias vezes por segundo). */
    private var cache: Criterios? = null
    private var cacheEm = 0L
    private fun criterios(): Criterios {
        val agora = System.currentTimeMillis()
        if (cache == null || agora - cacheEm > 2_000) { cache = Prefs.carregar(this); cacheEm = agora }
        return cache!!
    }

    // ===== Comum =====
    /** Nunca derruba o serviço por causa de uma leitura estranha: registra no diário e segue. */
    private fun processar(pacote: String, texto: String) {
        if (destruido) return
        Presenca.manter(this)
        Comunicados.verificar(this)
        // Mesmo pausado, acompanha a viagem que já estava em andamento (aceite, cancelamento e valor pago)
        runCatching { if (pacote == PACOTE_UBER) acompanharUber(texto) else acompanhar99(texto) }
            .onFailure { Diagnostico.log(this, "ERRO ao acompanhar a viagem: $it") }
        if (Pausa.ativa(this)) return // "Pausar" no Início: não mostra cartão nem fala
        runCatching { processarOferta(pacote, texto) }
            .onFailure { Diagnostico.log(this, "ERRO ao processar [$pacote]: $it | $texto") }
    }

    private fun processarOferta(pacote: String, texto: String) {
        if (!texto.contains("R$")) return

        // Diário (e logcat -s LEITOR). Só registra telas com "R$", e só quando o texto muda.
        if (ultimoTextoLog[pacote] != texto) {
            ultimoTextoLog[pacote] = texto
            Diagnostico.log(this, "[$pacote] $texto")
        }

        val oferta = OfferParser.parse(texto) ?: return

        // Evita reprocessar a mesma oferta: a Uber deixa o cartão (e o Radar) na tela por vários segundos.
        // Valor exato + km arredondado a 0,5: pequenas variações do OCR do 99 contam como a mesma oferta.
        val assinatura = "${oferta.valor}-${Math.round(oferta.kmTotal * 2)}"
        val agora = System.currentTimeMillis()
        avisadas.entries.removeAll { agora - it.value > REPETIDA_MS }
        aceitasRecentes.entries.removeAll { agora - it.value > ACEITA_SILENCIO_MS }
        if (assinatura in avisadas) return
        if (assinatura in aceitasRecentes) return // é a viagem que acabou de ser aceita
        avisadas[assinatura] = agora

        val criterios = Prefs.carregar(this)
        val app = if (pacote == PACOTE_99) "99" else "uber"
        val avaliacao = RideEvaluator.avaliar(oferta, criterios, normalDa(criterios, app, oferta))
        if (pacote == PACOTE_UBER) { Geocodificar.aprenderCidade(this, oferta.embarque); Geocodificar.aprenderCidade(this, oferta.destino) }
        // Regiões: aviso à parte do veredito (faixa e mascote próprios)
        val cidade = Geocodificar.cidade(this)
        Regioes.registrarVistos(this, cidade, oferta.embarque, oferta.destino)
        val regiao = Regioes.verificar(criterios, Regioes.marcacoes(criterios, cidade), cidade, oferta)
        Presenca.avisar(this, cidade, Regioes.bairro(oferta.embarque, cidade), app)
        // "Mostrar o cartão para": as ofertas filtradas vão só para o histórico (sem cartão, som nem notificação)
        val mostrar = when (criterios.cartaoFiltro) {
            "boas" -> avaliacao.veredito == Veredito.BOA
            "boasMedias" -> avaliacao.veredito != Veredito.RUIM
            else -> true
        }
        if (mostrar) {
            avisarComSom(oferta, avaliacao, criterios, regiao)
            overlay.mostrar(oferta, avaliacao, app, criterios, regiao)
        }
        Diagnostico.log(this, "-> [$pacote] $oferta => ${avaliacao.veredito}" + (if (mostrar) "" else " (filtrada)") + if (regiao.isNotEmpty()) " | região: $regiao" else "")
        val momento = Historico.registrar(this, oferta, avaliacao, app,
            Regioes.bairro(oferta.destino, cidade), Regioes.bairro(oferta.embarque, cidade))
        lidas[momento] = Lida(oferta, avaliacao, app)
        if (criterios.capturaAutomatica) salvarPrint(momento, pacote)
        if (mostrar && criterios.avisoNotificacao) AvisoNotificacao.mostrar(this, oferta, avaliacao, app, regiao)
        aguardarDecisao(momento, pacote, assinatura)
    }

    private fun coletarTexto(no: AccessibilityNodeInfo?, sb: StringBuilder, prof: Int = 0) {
        if (no == null || prof > 40) return
        no.text?.let { sb.append(it).append(' ') }
        no.contentDescription?.let { sb.append(it).append(' ') }
        for (i in 0 until no.childCount) coletarTexto(no.getChild(i), sb, prof + 1)
    }

    override fun onInterrupt() {}

    /**
     * Print da oferta para o histórico. No 99 usa o print de onde a oferta acabou de ser lida;
     * na Uber tira um agora (o cartão já está na tela, mas fica no topo, longe dos dados da oferta).
     */
    private fun salvarPrint(momento: Long, pacote: String) {
        val print99 = porImagem.ultimoPrint
        if (pacote == PACOTE_99 && print99 != null) Capturas.salvar(this, momento, print99)
        else porImagem.tirarPrint { if (!destruido) Capturas.salvar(this, momento, it) }
    }

    /** Bipe + voz, conforme o que o motorista escolheu em Critérios → Áudio. */
    private fun avisarComSom(o: RideOffer, a: Avaliacao, c: Criterios, regiao: List<AlertaRegiao> = emptyList()) {
        if (c.somAtivo) narrador.bipe(a.veredito)
        if (c.vibrar) Vibrar.veredito(this, a.veredito)
        if (FraseVoz.deveFalar(a, c))
            narrador.falar(FraseVoz.montar(o, a, c, regiao, Regioes.bairro(o.destino, Geocodificar.cidade(this))),
                c.vozVelocidade, atrasoMs = if (c.somAtivo) 400 else 0)
    }

    /** "Pausar" no Início: some com o cartão que estiver na tela. */
    fun esconderCartao() {
        if (::narrador.isInitialized) handler.post { narrador.parar() }
        if (::overlay.isInitialized) handler.post { overlay.esconder() }
    }

    /**
     * Mostra o cartão (e toca o áudio) com uma oferta de exemplo — botão "Ver exemplo" no app.
     * A cada toque mostra outra (boa, média, ruim, no padrão de custos). Endereços fictícios.
     * [comRegiao] = mostra também o aviso de região (botão "Ver como fica no cartão" de Ajustes → Regiões).
     * Chamado pela ponte do JS (outra thread): roda tudo na thread principal, junto com as ofertas de verdade.
     */
    fun mostrarExemplo(comRegiao: Boolean = false) { handler.post { if (!destruido) mostrarExemploAgora(comRegiao) } }

    private fun mostrarExemploAgora(comRegiao: Boolean) {
        val (app, texto) = EXEMPLOS[exemplo++ % EXEMPLOS.size]
        val o = OfferParser.parse(texto) ?: return
        val c = Prefs.carregar(this)
        val a = RideEvaluator.avaliar(o, c, normalDa(c, app, o))
        // No exemplo, o destino conta como a primeira região marcada (para ver como fica o aviso)
        val regiao = if (!comRegiao || !c.regiaoAtiva) emptyList() else Regioes.exemplo(c, Geocodificar.cidade(this))?.let { listOf(it) } ?: emptyList()
        overlay.mostrar(o, a, app, c, regiao); avisarComSom(o, a, c, regiao)
    }
    private var exemplo = 0

    /** Barra da corrida com a oferta de exemplo (some sozinha em 20 s). */
    fun mostrarExemploBarra() { handler.post {
        if (destruido) return@post
        val o = OfferParser.parse(EXEMPLOS[1].second) ?: return@post
        val c = Prefs.carregar(this)
        barra.mostrar(-1L, o, RideEvaluator.avaliar(o, c, normalDa(c, "uber", o)), "uber", c.custoPorKm, duracaoMs = 20_000L)
    } }

    override fun onDestroy() {
        // O Android desligou a leitura sem o motorista pausar (Xiaomi, economia de bateria...): avisa na hora
        if (!Pausa.ativa(this)) AvisoNotificacao.leituraParou(this)
        destruido = true
        instancia = null
        rodando = false
        handler.removeCallbacksAndMessages(null)
        if (::overlay.isInitialized) overlay.esconder()
        if (::barra.isInitialized) barra.esconder()
        if (::narrador.isInitialized) narrador.desligar()
        if (::porImagem.isInitialized) porImagem.fechar()
        super.onDestroy()
    }

    companion object {
        /** Ofertas de exemplo (boa, média, ruim no padrão de custos), com endereços fictícios. */
        private val EXEMPLOS = listOf(
            "99" to "Pop R$ 22,40 4,92 • 68 corridas 4 min (1.2 km) Avenida das Flores, 400, Centro " +
                "19 min (8.9 km) Rua dos Ipês, 100, Jardim América Aceitar",
            "uber" to "UberX R$ 25,00 4,71 (88) Passageiro novo 8 min (4.6 km) Rua das Palmeiras, 500, Vila Nova " +
                "16 min (7.4 km) R. das Acácias, 300, Bela Vista Aceitar",
            "99" to "Pop R$ 8,90 4,85 • 120 corridas 11 min (3.4 km) Avenida Araguari, 1000, Centro " +
                "12 min (4.1 km) Rua dos Ipês, 100, Jardim América Aceitar",
        )
        private const val INTERVALO_MS = 150L
        private const val INTERVALO_IMAGEM_MS = 1_500L
        private const val PACOTE_99 = "com.app99.driver"
        private const val PACOTE_UBER = "com.ubercab.driver"
        private const val PRAZO_DECISAO_MS = 30_000L
        private const val REPETIDA_MS = 60_000L             // mesma oferta na tela: não avisa de novo
        private const val CORRIGE_ACEITE_MS = 20_000L // 99: "recusada" vira "aceita" se a viagem aparecer até 20 s depois
        private const val ACEITA_SILENCIO_MS = 30 * 60_000L // viagem aceita: não vira "nova oferta"

        private val RE_ACEITAR = Regex("""aceitar|tenho interesse|confirmar corrida""", RegexOption.IGNORE_CASE)
        private val RE_INTERESSE = Regex("""tenho interesse""", RegexOption.IGNORE_CASE)
        private const val INTERESSE_MS = 150_000L   // "Tenho interesse" sem a viagem aparecer em 2,5 min: foi para outro
        private const val CANCELANDO_MS = 90_000L   // "Quer cancelar a viagem?" e, logo depois, a tela inicial: cancelou
        private val RE_RECUSAR = Regex("""recusar|rejeitar|dispensar|ignorar|fechar|não tenho interesse""", RegexOption.IGNORE_CASE)
        // 99 (lido por imagem): telas que aparecem depois de aceitar. A calibrar com corridas reais.
        private val RE_EM_ANDAMENTO = Regex(
            """a caminho|cheguei|buscar passageiro|indo buscar|iniciar (corrida|viagem)|em andamento|ligar para o passageiro""",
            RegexOption.IGNORE_CASE
        )

        /** true só enquanto o serviço está de fato conectado (não basta a chave estar ligada). */
        @Volatile var rodando = false
            private set
        @Volatile var instancia: RideReaderService? = null
            private set
        val PACOTES_ALVO = setOf(
            PACOTE_UBER,            // Uber Driver
            PACOTE_99,              // 99 Motorista
        )
    }
}
