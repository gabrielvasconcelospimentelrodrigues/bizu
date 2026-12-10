package com.leitorcorridas

/**
 * O que aconteceu DEPOIS do toque (Uber). O toque em "Aceitar" não garante a corrida:
 *  - "Tenho interesse" só entra na fila: a Uber pode dar a viagem para outro motorista;
 *  - o motorista (ou o passageiro) pode cancelar;
 *  - o valor pago pode mudar (trajeto alterado, taxa de cancelamento).
 * A prova é a tela inicial da Uber: "Última viagem de Uber X R$ 6,42".
 *
 * Status no histórico: aceita | interesse (esperando a Uber) | perdida (foi para outro) | cancelada | recusada.
 * Só "aceita" conta no faturamento; o 8º campo, quando existe, é o valor que a Uber realmente pagou.
 */
object Desfecho {

    /** "Última viagem de Uber X R$ 6,42" → 6.42 */
    private val reUltima = Regex("""[ÚU]ltima viagem de.{0,40}?R\$\s*([\d.]+,\d{2}|\d+)""", RegexOption.IGNORE_CASE)
    fun ultimaViagem(texto: String): Double? = reUltima.find(texto.replace(' ', ' '))?.groupValues?.get(1)?.let(OfferParser::numeroBr)

    /** Motorista abriu "cancelar": "Quer cancelar a viagem?" / "Aceitei por engano" / motivo do cancelamento (Uber e 99). */
    private val reCancelando = Regex(
        """quer cancelar a (viagem|corrida)|aceitei por engano|deseja (mesmo )?cancelar|tem certeza (de )?que (deseja|quer) cancelar|motivo do cancelamento|por ?que (voc[êe] )?(est[áa] )?cancelando|confirmar cancelamento""",
        RegexOption.IGNORE_CASE
    )
    fun cancelando(texto: String) = reCancelando.containsMatchIn(texto)

    /** Passageiro (ou a Uber) cancelou. */
    private val reCancelada = Regex(
        """(usu[aá]rio|passageir[oa]) cancelou|(viagem|corrida) (foi )?cancelada|cancelou a (viagem|corrida)|cancelad[oa] pel[oa] (usu[aá]rio|passageir[oa])|voc[êe] cancelou""", RegexOption.IGNORE_CASE
    )
    fun canceladaPeloPassageiro(texto: String) = reCancelada.containsMatchIn(texto)

    /** Tela inicial (sem viagem em andamento). */
    private val reInicio = Regex("""P[áa]gina inicial|Procurando viagens|Voc[êe] est[áa] (online|offline)|[ÚU]ltima viagem de""", RegexOption.IGNORE_CASE)
    fun telaInicial(texto: String) = reInicio.containsMatchIn(texto)

    /** Viagem em andamento: "Catia 4,81 • UberX •", "Iniciar viagem", "Concluir viagem"... */
    private val reViagem = Regex(
        """[1-5][.,]\d{1,2}\s*[•·]\s*(Uber\s*X|Comfort|Black|Priority|Flash|Moto|Envios|Uber)\b|(Iniciar|Concluir|Finalizar|Encerrar|Terminar) (a )?(viagem|corrida)|Deslize para (iniciar|concluir|finalizar|encerrar)|Cheguei\b|Chegou ao (local|embarque)|(Buscando|Pegando|Buscar|Pegar|Indo buscar) (o |a )?passageir|Aguardando (o |a )?passageir|Passageir[oa] (a bordo|embarcou)|Rota para o (embarque|destino)|Avali(e|ar) (o |a )?passageir|min(utos)? at[ée] o (embarque|destino)|a caminho do (embarque|passageiro|destino)|(Buscando|Pegando|Buscar|Pegar) [A-ZÁÉÍÓÚÂÊÔÃÕ][a-záéíóúâêôãõç]+|Ir at[ée] o (embarque|local)|Embarque em \d|Pagamento em dinheiro|Ligar para (o |a )?passageir|Enviar mensagem|Corrida em andamento""",  // igual ao Desfecho.swift
        RegexOption.IGNORE_CASE
    )
    fun viagemEmAndamento(texto: String) = reViagem.containsMatchIn(texto)

    data class Linha(val momento: Long, val valor: Double, val min: Int, val status: String, val valorFinal: Double?)

    fun linhas(historico: String, app: String = "uber"): List<Linha> = historico.lineSequence().mapNotNull { l ->
        val p = l.split(';')
        val ts = p.getOrNull(0)?.toLongOrNull() ?: return@mapNotNull null
        if (p.getOrNull(5) != app) return@mapNotNull null
        Linha(ts, p.getOrNull(1)?.toDoubleOrNull() ?: return@mapNotNull null, p.getOrNull(3)?.toIntOrNull() ?: 0,
            p.getOrNull(6) ?: "", p.getOrNull(7)?.toDoubleOrNull())
    }.toList()

    /**
     * A Uber mostrou "Última viagem R$ [v]": qual corrida terminou?
     *  1. a mais recente sem valor final com o MESMO valor da oferta (aceita, ou "Tenho interesse" que veio);
     *  2. se o valor é novo ([novo] = diferente da última "Última viagem" vista), a aceita mais recente sem valor
     *     final que já teve tempo de acontecer: o valor pago mudou (trajeto, taxa de cancelamento).
     * Só olha as últimas 3 h e espera metade do tempo da corrida (a tela antiga ainda mostra a viagem anterior).
     */
    fun quemTerminou(linhas: List<Linha>, v: Double, novo: Boolean, agora: Long, semToque: Boolean = false): Linha? {
        val prontas = linhas.filter {
            it.valorFinal == null && agora - it.momento in (it.min * 30_000L)..(3 * 3600_000L)
        }
        // [semToque]: o toque em "Aceitar" pode ter escapado (deu "recusada" pelo prazo): o MESMO valor pago é a prova
        val mesmoValor = if (semToque) setOf("aceita", "interesse", "perdida", "", "recusada") else setOf("aceita", "interesse", "perdida")
        prontas.lastOrNull { it.status in mesmoValor && Math.abs(it.valor - v) < 0.005 }?.let { return it }
        if (!novo) return null
        // Cancelada com valor novo = taxa de cancelamento: guarda o valor, mas continua cancelada (ver [statusAoTerminar])
        prontas.lastOrNull { it.status == "aceita" || it.status == "cancelada" && v > 0 }?.let { return it }
        // Pago diferente do oferecido (desvio, espera, adicional) e nada aceito: a oferta mais recente sem desfecho
        // (ou dada como recusada) com valor até 25% diferente, depois da última aceita. Igual ao iPhone.
        if (!semToque || v <= 0) return null
        val ultimaAceita = linhas.lastOrNull { it.status == "aceita" }?.momento ?: 0L
        return prontas.lastOrNull { it.status in setOf("", "recusada") && it.momento > ultimaAceita && Math.abs(it.valor - v) / v <= 0.25 }
    }

    /** Cancelada continua cancelada mesmo que a Uber mostre um valor (taxa): não conta como corrida feita. */
    fun statusAoTerminar(l: Linha) = if (l.status == "cancelada") "cancelada" else "aceita"

    /**
     * Voltou para a tela inicial (parada ali há 30 s, sem "Última viagem" com o valor dela) antes de a corrida ter
     * tempo de terminar (buscar + levar leva pelo menos 80% do tempo da oferta): foi cancelada, mesmo sem ver a mensagem.
     */
    fun voltouCedo(linhas: List<Linha>, inicialDesde: Long, agora: Long): Linha? {
        if (inicialDesde <= 0 || agora - inicialDesde < VOLTA_MS) return null
        return linhas.lastOrNull {
            it.status == "aceita" && it.valorFinal == null && it.min > 0 &&
                it.momento < inicialDesde && inicialDesde - it.momento < it.min * 48_000L
        }
    }
    const val VOLTA_MS = 30_000L

    /** Cancelou: a aceita mais recente (últimos 60 min) que ainda não terminou. */
    fun quemCancelou(linhas: List<Linha>, agora: Long): Linha? =
        linhas.lastOrNull { it.status == "aceita" && it.valorFinal == null && agora - it.momento < 3600_000L }
}
