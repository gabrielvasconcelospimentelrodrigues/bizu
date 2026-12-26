package com.leitorcorridas

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Handler
import android.os.Looper

/** Quem fornece o print da tela (acessibilidade ou gravação de tela). */
interface FontePrint {
    val ultimoPrint: Bitmap?
    fun tirarPrint(aoTer: (Bitmap) -> Unit)
}

/**
 * O "cérebro" da leitura: recebe o texto da tela, avalia a oferta, mostra o cartão, fala, guarda no histórico e
 * acompanha o que aconteceu depois. Não sabe COMO o texto foi lido: serve para a acessibilidade
 * ([RideReaderService]) e para a gravação de tela ([CapturaService]). Só lê e avisa; nunca toca na Uber/99.
 */
class Leitor(private val ctx: Context, tipoJanela: Int, private val porImagem: FontePrint) {

    private val overlay = OverlayManager(ctx, tipoJanela)
    private val barra = BarraViagem(ctx, tipoJanela)
    private val narrador = Narrador(ctx)
    private val handler = Handler(Looper.getMainLooper())
    private val ultimoTextoLog = mutableMapOf<String, String>()
    /** Ofertas já avisadas (assinatura → quando). Um mapa, não só a última: Radar e cartão alternam. */
    private val avisadas = mutableMapOf<String, Long>()
    @Volatile private var destruido = false

    init { ativo = this }

    fun fechar() {
        destruido = true
        if (ativo === this) ativo = null
        handler.removeCallbacksAndMessages(null)
        overlay.esconder(); barra.esconder(); narrador.desligar()
    }

    // ===== Gravação de tela: a imagem traz a tela inteira (não se sabe qual app está na frente) =====
    private val filtro = FiltroQuadros()
    private var ultimoPacote = RideReaderService.PACOTE_UBER

    /** Onde o nosso cartão e a barra estão (para apagar da imagem antes de ler). */
    fun janelasNossas(): List<Rect> = overlay.limites() + barra.limites()

    /** Um quadro lido por imagem. [baixo] = texto sem o topo da tela (ganhos do dia), onde fica a oferta. */
    fun quadro(tudo: String, baixo: String) {
        if (destruido) return
        val texto = if (baixo.contains("R$")) baixo else tudo
        val oferta = runCatching { OfferParser.parse(texto) }.getOrNull()
        val pacote = if (oferta != null) QualApp.daOferta(texto) else pacotePendente ?: ultimoPacote
        val c = criterios()
        if (pacote == RideReaderService.PACOTE_99 && !c.app99 || pacote == RideReaderService.PACOTE_UBER && !c.appUber) return
        ultimoPacote = pacote
        if (pacote == RideReaderService.PACOTE_99)
            depoisDaOferta99(tudo, temOferta = oferta != null, cartaoNaFrente = janelasNossas().isNotEmpty(), gravarDiario = false)
        // A tela pode ser de qualquer app: sem uma oferta reconhecida, nada é guardado nem vai para o diário
        processar(pacote, tudo, if (oferta != null && filtro.nova(oferta.valor, System.currentTimeMillis())) texto else null, oferta != null)
    }

    // ===== Aceita ou recusada? (o app só observa; quem toca é o motorista) =====
    private data class Pendente(val momento: Long, val pacote: String, val assinatura: String)
    private var pendente: Pendente? = null
    private val tempoEsgotado = Runnable {
        if (destruido) return@Runnable
        // Uber: o toque pode ter escapado; se a tela da viagem aparecer logo depois, vira aceita (ver acompanharUber)
        pendente?.takeIf { it.pacote == RideReaderService.PACOTE_UBER && !ofertaEmViagem }?.let { recusaUber = it; recusaUberEm = System.currentTimeMillis() }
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
        ofertaEmViagem = pacote == RideReaderService.PACOTE_UBER && System.currentTimeMillis() - viagemVistaEm < 90_000L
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
        Historico.marcar(ctx, p.momento, status)
        if (decidiu) AvisoNotificacao.cancelar(ctx)   // a oferta saiu da tela: a notificação dela também sai
        val pegou = status == "aceita" || status == "interesse"
        if (pegou) aceitasRecentes[p.assinatura] = System.currentTimeMillis()
        if (status == "aceita") iniciarBarra(p.momento)
        if (status == "interesse") interesses[p.momento] = System.currentTimeMillis()
        if (decidiu) {
            narrador.parar()
            val c = criterios()
            if ((pegou && c.fecharAoAceitar) || (status == "recusada" && c.fecharAoRecusar)) overlay.esconder()
        }
        Diagnostico.log(ctx, "-> oferta ${p.momento}: $status")
    }

    /**
     * 99 depois da oferta: a viagem apareceu (aceita) ou a oferta sumiu (recusada).
     * [temOferta] = a oferta está na tela (na gravação, os ganhos do dia no topo também têm "R$": conta só a oferta reconhecida).
     * [cartaoNaFrente] = gravação de tela com o nosso cartão cobrindo parte da imagem: a oferta pode estar atrás dele.
     */
    fun depoisDaOferta99(texto: String, temOferta: Boolean = texto.contains("R$"), cartaoNaFrente: Boolean = false, gravarDiario: Boolean = true) {
        // O 99 não avisa o toque em "Aceitar": procura sinais de corrida em andamento na tela.
        if (pendente?.pacote == RideReaderService.PACOTE_99) {
            // Diário: o que aparece depois da oferta (para calibrar o "aceita" do 99)
            if (gravarDiario && !temOferta && ultimoTextoLog["99-depois"] != texto) {
                ultimoTextoLog["99-depois"] = texto
                Diagnostico.log(ctx, "[99 depois da oferta] $texto")
            }
            when {
                RE_EM_ANDAMENTO.containsMatchIn(texto) -> { concluir("aceita", decidiu = true); barra.viuViagem = true }
                // A oferta sumiu da tela sem virar viagem: recusou (ou deixou passar).
                // Duas leituras seguidas (~3 s) para não confundir com a troca de tela do aceite.
                cartaoNaFrente -> {}
                !temOferta -> if (++semOferta99 >= 2) {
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
                Historico.marcar(ctx, r.momento, "aceita")
                aceitasRecentes[r.assinatura] = System.currentTimeMillis()
                iniciarBarra(r.momento)
                Diagnostico.log(ctx, "-> oferta ${r.momento}: corrigida para aceita (viagem apareceu)")
            }
        }
    }

    /** Pacote da oferta que espera decisão (null = nenhuma). */
    val pacotePendente get() = pendente?.pacote

    /** Uber avisa o toque nos botões: "Aceitar" / "Tenho interesse" = aceita; "Recusar"/fechar = recusada. */
    fun toque(txt: String) {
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

    private fun acompanharUber(bruto: String, temOferta: Boolean) {
        val texto = bruto.replace(' ', ' ') // a Uber usa espaço não separável ("R$ 6,42")
        val agora = System.currentTimeMillis()

        if (interesses.isNotEmpty()) {
            // Diário: telas sem "R$" logo depois do "Tenho interesse" (para calibrar o que é "a viagem veio")
            if (!texto.contains("R$") && texto != ultimoTextoDepois) {
                ultimoTextoDepois = texto
                Diagnostico.log(ctx, "[uber depois do interesse] ${texto.take(300)}")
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
        if (!temOferta && Desfecho.viagemEmAndamento(texto)) {
            val p = pendente
            if (p != null && p.pacote == RideReaderService.PACOTE_UBER && !ofertaEmViagem) {
                Diagnostico.log(ctx, "-> oferta ${p.momento}: viagem apareceu sem ver o toque")
                concluir("aceita", decidiu = true)
            } else recusaUber?.let { r ->
                recusaUber = null
                if (agora - recusaUberEm < CORRIGE_ACEITE_MS) {
                    Historico.marcar(ctx, r.momento, "aceita")
                    aceitasRecentes[r.assinatura] = agora
                    iniciarBarra(r.momento)
                    Diagnostico.log(ctx, "-> oferta ${r.momento}: corrigida para aceita (viagem apareceu)")
                }
            }
            viagemVistaEm = agora
        }

        acompanharBarra(texto, agora)

        if (Desfecho.cancelando(texto)) cancelandoEm = agora
        else if (cancelandoEm > 0 && Desfecho.viagemEmAndamento(texto)) cancelandoEm = 0 // "Continuar viagem": não cancelou
        else if (cancelandoEm > 0 && Desfecho.telaInicial(texto)) {
            if (agora - cancelandoEm < CANCELANDO_MS)
                Desfecho.quemCancelou(Desfecho.linhas(Historico.ler(ctx)), agora)
                    ?.let { marcarDesfecho(it.momento, "cancelada", null, "motorista cancelou"); fimDaBarra(it.momento) }
            cancelandoEm = 0
        }
        if (Desfecho.canceladaPeloPassageiro(texto) && agora - canceladaEm > 60_000L) {
            canceladaEm = agora
            Desfecho.quemCancelou(Desfecho.linhas(Historico.ler(ctx)), agora)
                ?.let { marcarDesfecho(it.momento, "cancelada", null, "passageiro cancelou"); fimDaBarra(it.momento) }
        }

        // Tela inicial parada, sem oferta esperando: se voltou cedo demais, a aceita foi cancelada (Desfecho.voltouCedo)
        if (pendente == null && interesses.isEmpty() && !Desfecho.viagemEmAndamento(texto) && Desfecho.telaInicial(texto)) {
            if (inicialUberDesde == 0L) inicialUberDesde = agora
            else Desfecho.voltouCedo(Desfecho.linhas(Historico.ler(ctx)), inicialUberDesde, agora)?.let {
                marcarDesfecho(it.momento, "cancelada", null, "voltou para a tela inicial antes de a corrida terminar"); fimDaBarra(it.momento)
            }
        } else inicialUberDesde = 0

        // "Última viagem de Uber X R$ 6,42": confere quando o valor muda (ou a cada 15 s, a tela fica ali)
        val v = Desfecho.ultimaViagem(texto) ?: return
        val anterior = ultimaVistaUber
        if (v == anterior && agora - ultimaConferidaEm < 15_000L) return
        ultimaVistaUber = v; ultimaConferidaEm = agora
        val novo = anterior != null && anterior != v // ao ligar o serviço, a tela ainda mostra uma viagem antiga
        Desfecho.quemTerminou(Desfecho.linhas(Historico.ler(ctx)), v, novo, agora, semToque = true)?.let {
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

    private fun acompanhar99(texto: String, temOferta: Boolean) {
        val agora = System.currentTimeMillis()
        val emViagem = !temOferta && (RE_EM_ANDAMENTO.containsMatchIn(texto) || Desfecho.viagemEmAndamento(texto))
        if (emViagem) viagem99VistaEm = agora
        // Só cancela a corrida que estava rolando (viagem vista há menos de 10 min): o histórico do 99 também diz "cancelada"
        fun cancelar(motivo: String) {
            if (agora - viagem99VistaEm > 10 * 60_000L) return
            Desfecho.quemCancelou(Desfecho.linhas(Historico.ler(ctx), "99"), agora)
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
        Diagnostico.log(ctx, "barra da corrida: ligada ($momento)")
    }

    /** Meta de lucro do dia: avisa (voz + notificação) uma vez por dia, na corrida aceita que fizer passar da meta. */
    /** Óleo e revisão (aba Carro): avisa uma vez quando fica perto e uma vez quando passa do km. */
    private fun conferirManutencao() {
        val c = criterios()
        val sp = ctx.getSharedPreferences("manutencao_aviso", Context.MODE_PRIVATE)
        for (i in Manutencao.itens(c, System.currentTimeMillis())) {
            val fase = Manutencao.fase(i)
            if (fase.isEmpty()) continue
            val chave = "${i.chave}:${i.proxima.toLong()}"          // troca nova = próxima nova = avisa de novo
            if (sp.getString(chave, "") == fase) continue
            sp.edit().putString(chave, fase).apply()
            AvisoNotificacao.manutencao(ctx, i)
            Diagnostico.log(ctx, "manutenção: ${i.nome} $fase (faltam %.0f km)".format(i.faltam))
        }
    }

    private fun conferirMetaLucro() {
        runCatching { conferirManutencao() }
        val c = criterios()
        if (c.metaLucroDia <= 0) return
        val lucro = BizuDiz.lucroHoje(Historico.ler(ctx), c)
        if (lucro < c.metaLucroDia) return
        val hoje = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
        val sp = ctx.getSharedPreferences("meta_lucro", Context.MODE_PRIVATE)
        if (sp.getString("avisada", null) == hoje) return
        sp.edit().putString("avisada", hoje).apply()
        AvisoNotificacao.metaBatida(ctx, lucro, c.metaLucroDia)
        if (c.vozAtiva) narrador.falar("Meta do dia batida! Você já lucrou ${FraseVoz.reais(lucro)} hoje.", c.vozVelocidade, atrasoMs = 1500)
        Diagnostico.log(ctx, "meta de lucro batida: %.2f de %.2f".format(lucro, c.metaLucroDia))
    }

    private fun fimDaBarra(momento: Long? = null) {
        if (barra.momento == null || (momento != null && barra.momento != momento)) return
        barra.esconder()
        Diagnostico.log(ctx, "barra da corrida: desligada")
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
        Historico.marcar(ctx, momento, status, valorFinal)
        Diagnostico.log(ctx, "-> oferta $momento: $status ($motivo)")
    }

    /** Tarifas aprendidas com o histórico (recalcula a cada 10 min: muda devagar). */
    private var tarifasCache: Map<String, Tarifa> = emptyMap()
    private var tarifasEm = 0L
    private fun normalDa(c: Criterios, app: String, o: RideOffer): Double? {
        val agora = System.currentTimeMillis()
        if (agora - tarifasEm > 10 * 60_000L) { tarifasCache = Tarifas.aprender(Historico.ler(ctx)); tarifasEm = agora }
        return Tarifas.daCategoria(c, tarifasCache, app, o.categoria)?.normal(o.kmViagem, o.minViagem)
    }

    /** Critérios em memória (relidos a cada 2 s: a tela é lida várias vezes por segundo). */
    private var cache: Criterios? = null
    private var cacheEm = 0L
    fun criterios(): Criterios {
        val agora = System.currentTimeMillis()
        if (cache == null || agora - cacheEm > 2_000) { cache = Prefs.carregar(ctx); cacheEm = agora }
        return cache!!
    }

    // ===== Comum =====
    /** Nunca derruba o serviço por causa de uma leitura estranha: registra no diário e segue. */
    fun processar(pacote: String, texto: String, textoOferta: String? = texto,
                  temOferta: Boolean = texto.contains("R$")) {
        if (destruido) return
        Presenca.manter(ctx)
        Comunicados.verificar(ctx)
        // Mesmo pausado, acompanha a viagem que já estava em andamento (aceite, cancelamento e valor pago)
        runCatching { if (pacote == RideReaderService.PACOTE_UBER) acompanharUber(texto, temOferta) else acompanhar99(texto, temOferta) }
            .onFailure { Diagnostico.log(ctx, "ERRO ao acompanhar a viagem: $it") }
        if (Pausa.ativa(ctx)) return // "Pausar" no Início: não mostra cartão nem fala
        runCatching { textoOferta?.let { processarOferta(pacote, it) } }
            .onFailure { Diagnostico.log(ctx, "ERRO ao processar [$pacote]: $it | $textoOferta") }
    }

    private fun processarOferta(pacote: String, texto: String) {
        if (!texto.contains("R$")) return

        // Diário (e logcat -s LEITOR). Só registra telas com "R$", e só quando o texto muda.
        if (ultimoTextoLog[pacote] != texto) {
            ultimoTextoLog[pacote] = texto
            Diagnostico.log(ctx, "[$pacote] $texto")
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

        val criterios = Prefs.carregar(ctx)
        val app = if (pacote == RideReaderService.PACOTE_99) "99" else "uber"
        val avaliacao = RideEvaluator.avaliar(oferta, criterios, normalDa(criterios, app, oferta))
        if (pacote == RideReaderService.PACOTE_UBER) { Geocodificar.aprenderCidade(ctx, oferta.embarque); Geocodificar.aprenderCidade(ctx, oferta.destino) }
        // Regiões: aviso à parte do veredito (faixa e mascote próprios)
        val cidade = Geocodificar.cidade(ctx)
        Regioes.registrarVistos(ctx, cidade, oferta.embarque, oferta.destino)
        val regiao = Regioes.verificar(criterios, Regioes.marcacoes(criterios, cidade), cidade, oferta)
        Presenca.avisar(ctx, cidade, Regioes.bairro(oferta.embarque, cidade), app)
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
        Diagnostico.log(ctx, "-> [$pacote] $oferta => ${avaliacao.veredito}" + (if (mostrar) "" else " (filtrada)") + if (regiao.isNotEmpty()) " | região: $regiao" else "")
        val momento = Historico.registrar(ctx, oferta, avaliacao, app,
            Regioes.bairro(oferta.destino, cidade), Regioes.bairro(oferta.embarque, cidade))
        lidas[momento] = Lida(oferta, avaliacao, app)
        if (criterios.capturaAutomatica) salvarPrint(momento, pacote)
        if (mostrar && criterios.avisoNotificacao) AvisoNotificacao.mostrar(ctx, oferta, avaliacao, app, regiao)
        aguardarDecisao(momento, pacote, assinatura)
    }

    // ===== Entregas (iFood) =====
    /** Oferta de entrega lida na tela: mesma nota, cartão, som e histórico das corridas. Só lê e avisa. */
    fun processarEntrega(app: String, texto: String) {
        if (destruido || !texto.contains("R$")) return
        runCatching {
            Presenca.manter(ctx)
            if (ultimoTextoLog[app] != texto) { ultimoTextoLog[app] = texto; Diagnostico.log(ctx, "[$app] $texto") }
            val c = Prefs.carregar(ctx)
            if (!Entrega.appLigado(c, app) || Pausa.ativa(ctx)) return
            val o = EntregaParser.parse(texto) ?: return
            val assinatura = "$app-${o.valor}-${Math.round(o.kmTotal * 2)}-${o.pedidos}"
            val agora = System.currentTimeMillis()
            avisadas.entries.removeAll { agora - it.value > REPETIDA_MS }
            if (assinatura in avisadas) return
            avisadas[assinatura] = agora
            val (oferta, a) = Entrega.paraCartao(o, c)
            val mostrar = when (c.cartaoFiltro) { "boas" -> a.veredito == Veredito.BOA; "boasMedias" -> a.veredito != Veredito.RUIM; else -> true }
            if (mostrar) { avisarComSom(oferta, a, c); overlay.mostrar(oferta, a, app, c) }
            Diagnostico.log(ctx, "-> [$app] $o => ${a.veredito}" + (if (mostrar) "" else " (filtrada)") + " ${a.motivos}")
            val momento = Historico.registrar(ctx, oferta, a, app)
            if (c.capturaAutomatica) porImagem.tirarPrint { if (!destruido) Capturas.salvar(ctx, momento, it) }
            if (mostrar && c.avisoNotificacao) AvisoNotificacao.mostrar(ctx, oferta, a, app)
        }.onFailure { Diagnostico.log(ctx, "ERRO ao processar entrega [$app]: $it | $texto") }
    }

    /**
     * Print da oferta para o histórico. No 99 usa o print de onde a oferta acabou de ser lida;
     * na Uber tira um agora (o cartão já está na tela, mas fica no topo, longe dos dados da oferta).
     */
    private fun salvarPrint(momento: Long, pacote: String) {
        val print99 = porImagem.ultimoPrint
        if (pacote == RideReaderService.PACOTE_99 && print99 != null) Capturas.salvar(ctx, momento, print99)
        else porImagem.tirarPrint { if (!destruido) Capturas.salvar(ctx, momento, it) }
    }

    /** Bipe + voz, conforme o que o motorista escolheu em Critérios → Áudio. */
    private fun avisarComSom(o: RideOffer, a: Avaliacao, c: Criterios, regiao: List<AlertaRegiao> = emptyList()) {
        if (c.somAtivo) narrador.bipe(a.veredito)
        if (c.vibrar) Vibrar.veredito(ctx, a.veredito)
        if (FraseVoz.deveFalar(a, c))
            narrador.falar(FraseVoz.montar(o, a, c, regiao, Regioes.bairro(o.destino, Geocodificar.cidade(ctx))),
                c.vozVelocidade, atrasoMs = if (c.somAtivo) 400 else 0)
    }

    /** "Pausar" no Início: some com o cartão que estiver na tela. */
    fun esconderCartao() {
        handler.post { narrador.parar(); overlay.esconder() }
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
        val c = Prefs.carregar(ctx)
        val a = RideEvaluator.avaliar(o, c, normalDa(c, app, o))
        // No exemplo, o destino conta como a primeira região marcada (para ver como fica o aviso)
        val regiao = if (!comRegiao || !c.regiaoAtiva) emptyList() else Regioes.exemplo(c, Geocodificar.cidade(ctx))?.let { listOf(it) } ?: emptyList()
        overlay.mostrar(o, a, app, c, regiao); avisarComSom(o, a, c, regiao)
    }
    private var exemplo = 0

    /** Barra da corrida com a oferta de exemplo (some sozinha em 20 s). */
    fun mostrarExemploBarra() { handler.post {
        if (destruido) return@post
        val o = OfferParser.parse(EXEMPLOS[1].second) ?: return@post
        val c = Prefs.carregar(ctx)
        barra.mostrar(-1L, o, RideEvaluator.avaliar(o, c, normalDa(c, "uber", o)), "uber", c.custoPorKm, duracaoMs = 20_000L)
    } }

    companion object {
        /** O leitor ligado agora (qualquer um dos dois modos); null = leitura desligada. */
        @Volatile var ativo: Leitor? = null
            private set

        /** Ofertas de exemplo (boa, média, ruim no padrão de custos), com endereços fictícios. */
        private val EXEMPLOS = listOf(
            "99" to "Pop R$ 22,40 4,92 • 68 corridas 4 min (1.2 km) Avenida das Flores, 400, Centro " +
                "19 min (8.9 km) Rua dos Ipês, 100, Jardim América Aceitar",
            "uber" to "UberX R$ 25,00 4,71 (88) Passageiro novo 8 min (4.6 km) Rua das Palmeiras, 500, Vila Nova " +
                "16 min (7.4 km) R. das Acácias, 300, Bela Vista Aceitar",
            "99" to "Pop R$ 8,90 4,85 • 120 corridas 11 min (3.4 km) Avenida Araguari, 1000, Centro " +
                "12 min (4.1 km) Rua dos Ipês, 100, Jardim América Aceitar",
        )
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
    }
}
