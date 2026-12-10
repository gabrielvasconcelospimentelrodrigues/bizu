package com.leitorcorridas

import org.junit.Assert.*
import org.junit.Test

/** Textos reais da Uber (01/12, Uberlândia), sem nomes de passageiros. */
class DesfechoTest {
    private val min = 60_000L

    @Test fun leAUltimaViagem() {
        assertEquals(6.42, Desfecho.ultimaViagem("Última viagem de Uber X R$ 6,42   1 ponto Página inicial   Uber Pro Azul")!!, 0.001)
        assertEquals(7.43, Desfecho.ultimaViagem("Última viagem de Uber X R$ 7,43   1 ponto Não é possível ficar offline")!!, 0.001)
        assertNull(Desfecho.ultimaViagem("Próxima viagem: +R$ 1,50 Preço dinâmico mínimo"))
        // A Uber usa espaço não separável depois do "R$"
        assertEquals(8.17, Desfecho.ultimaViagem("Última viagem de Uber X R$ 8,17   2 pontos")!!, 0.001)
    }

    @Test fun telasDeCancelarEDeViagem() {
        val cancelar = "Fulana 4,81 • UberX • R\$1,50 Verificado Aconteceu alguma coisa? Escolha o problema: Aceitei por engano " +
            "Quer cancelar a viagem? CANCELAR VIAGEM CONTINUAR VIAGEM"
        assertTrue(Desfecho.cancelando(cancelar))
        assertTrue(Desfecho.viagemEmAndamento("Fulana 4,81 • UberX • R\$1,50 Verificado"))
        assertFalse(Desfecho.telaInicial(cancelar))
        assertTrue(Desfecho.telaInicial("Página inicial   Uber Pro Azul  Pesquisar locais Próxima viagem: +R$ 1,50"))
        // A oferta não é "viagem em andamento" (nota sem "•")
        assertFalse(Desfecho.viagemEmAndamento("UberX R$ 7,90 Est. de R$1/km 4,93 (154) 3 min (2.0 km) Rua A 10 minutos (5.9 km) Rua B Tenho interesse"))
    }

    private fun l(hhmm: String, valor: Double, min: Int, status: String = "aceita", final: Double? = null) =
        Desfecho.Linha(hora(hhmm), valor, min, status, final)
    private fun hora(hhmm: String) = hhmm.split(":").let { (h, m) -> h.toLong() * 60 * min + m.toLong() * min }

    @Test fun valorPagoDiferenteVaiParaAUltimaAceita() {
        // 20:03 aceitou R$ 13,40; às 20:34 a Uber mostrou "Última viagem R$ 7,43"
        val linhas = listOf(l("19:19", 7.76, 17), l("19:35", 11.21, 22), l("19:41", 8.14, 20, final = 8.14), l("20:03", 13.40, 20))
        assertEquals(hora("20:03"), Desfecho.quemTerminou(linhas, 7.43, novo = true, agora = hora("20:34"))!!.momento)
        // Sem valor novo (a tela só continua mostrando a mesma viagem), não chuta
        assertNull(Desfecho.quemTerminou(linhas, 7.43, novo = false, agora = hora("20:34")))
    }

    @Test fun mesmoValorAchaACorridaCerta() {
        // 21:02 aceitou R$ 6,42; 21:12 aceitou R$ 7,92 e cancelou; 21:13 a Uber mostrou "Última viagem R$ 6,42"
        val linhas = listOf(l("21:02", 6.42, 12), l("21:12", 7.92, 5, status = "cancelada"))
        assertEquals(hora("21:02"), Desfecho.quemTerminou(linhas, 6.42, novo = true, agora = hora("21:13"))!!.momento)
    }

    @Test fun cancelamentoPegaAAceitaMaisRecente() {
        val linhas = listOf(l("21:02", 6.42, 12), l("21:12", 7.92, 5))
        assertEquals(hora("21:12"), Desfecho.quemCancelou(linhas, hora("21:13"))!!.momento)
    }

    @Test fun interesseQueVeioEDepoisApareceComoUltimaViagem() {
        val linhas = listOf(l("20:59", 7.90, 13, status = "perdida"))
        assertEquals(hora("20:59"), Desfecho.quemTerminou(linhas, 7.90, novo = true, agora = hora("21:20"))!!.momento)
        // Recusada nunca vira corrida (R$ 6,42 é a tarifa mínima: aparece toda hora)
        assertNull(Desfecho.quemTerminou(listOf(l("21:00", 6.42, 8, status = "recusada")), 6.42, novo = false, agora = hora("21:20")))
    }

    @Test fun telaAntigaNaoFechaCorridaQueAcabouDeComecar() {
        // Aceitou às 21:02 (12 min); às 21:03 a tela ainda mostra a viagem anterior, de mesmo valor
        assertNull(Desfecho.quemTerminou(listOf(l("21:02", 6.42, 12)), 6.42, novo = false, agora = hora("21:03")))
    }

    @Test fun historicoGuardaOValorPago() {
        assertEquals("1;13.4;10.2;20;RUIM;uber;aceita;7.43", Historico.linhaMarcada("1;13.4;10.2;20;RUIM;uber;aceita", "aceita", 7.43))
        assertEquals("1;7.92;1.4;5;BOA;uber;cancelada", Historico.linhaMarcada("1;7.92;1.4;5;BOA;uber;aceita", "cancelada", null))
        assertEquals("1;5.0;2.0;9;BOA;manual;recusada", Historico.linhaMarcada("1;5.0;2.0;9;BOA;manual", "recusada", null))
        // Linha com valor pago: marcar de novo sem valor mantém o que já tinha
        assertEquals("1;13.4;10.2;20;RUIM;uber;cancelada;7.43", Historico.linhaMarcada("1;13.4;10.2;20;RUIM;uber;aceita;7.43", "cancelada", null))
    }

    @Test fun lucroHojeUsaOValorPago() {
        val c = Criterios()
        val agora = System.currentTimeMillis()
        val h = "${agora - 1000};13.4;10.0;20;RUIM;uber;aceita;7.43\n${agora - 2000};7.92;1.4;5;BOA;uber;cancelada\n"
        assertEquals(7.43 - 10.0 * c.custoPorKm, BizuDiz.lucroHoje(h, c, agora), 0.001)
    }

    @Test
    fun semToqueRecusadaComMesmoValorViraAceita() {
        val agora = 10_000_000L
        val l = listOf(Desfecho.Linha(agora - 20 * 60_000, 15.0, 20, "recusada", null))
        assertEquals(null, Desfecho.quemTerminou(l, 15.0, true, agora))
        assertEquals(l[0], Desfecho.quemTerminou(l, 15.0, true, agora, semToque = true))
        // valor diferente até 25%: só com valor novo
        assertEquals(l[0], Desfecho.quemTerminou(l, 17.5, true, agora, semToque = true))
        assertEquals(null, Desfecho.quemTerminou(l, 25.0, true, agora, semToque = true))
    }

    @Test
    fun telasDeViagemDoIphone() {
        assertTrue(Desfecho.viagemEmAndamento("Buscando Maria 3 min até o embarque"))
        assertTrue(Desfecho.viagemEmAndamento("Passageiro a bordo"))
        assertFalse(Desfecho.viagemEmAndamento("Procurando viagens"))
    }

    @Test fun cancelamentoNaUberENo99() {
        assertTrue(Desfecho.cancelando("Por que você está cancelando? Passageiro não apareceu"))
        assertTrue(Desfecho.cancelando("Tem certeza que deseja cancelar a corrida?"))
        assertFalse(Desfecho.cancelando("Cancelar corrida Ligar para o passageiro"))
        assertTrue(Desfecho.canceladaPeloPassageiro("Corrida cancelada pelo passageiro"))
        assertTrue(Desfecho.canceladaPeloPassageiro("O passageiro cancelou a corrida"))
        assertTrue(Desfecho.canceladaPeloPassageiro("Você cancelou a viagem"))
        assertFalse(Desfecho.canceladaPeloPassageiro("Taxa de cancelamento"))
    }

    @Test fun canceladaComTaxaContinuaCancelada() {
        // 21:12 aceitou R$ 7,92 e foi cancelada; 21:20 a Uber mostrou "Última viagem R$ 3,50" (taxa)
        val linhas = listOf(l("21:02", 6.42, 5, final = 6.42), l("21:12", 7.92, 5, status = "cancelada"))
        val t = Desfecho.quemTerminou(linhas, 3.50, true, hora("21:20"), semToque = true)!!
        assertEquals(hora("21:12"), t.momento)
        assertEquals("cancelada", Desfecho.statusAoTerminar(t))
        // Valor zero não mexe na cancelada
        assertNull(Desfecho.quemTerminou(listOf(l("21:12", 7.92, 5, status = "cancelada")), 0.0, true, hora("21:20")))
    }

    @Test fun voltouParaInicioCedoDemaisEhCancelada() {
        // 21:00 aceitou corrida de 20 min; 21:04 já está em "Procurando viagens" há 30 s: cancelou
        val linhas = listOf(l("21:00", 15.0, 20))
        assertEquals(hora("21:00"), Desfecho.voltouCedo(linhas, hora("21:04"), hora("21:04") + 30_000)!!.momento)
        assertNull(Desfecho.voltouCedo(linhas, hora("21:04"), hora("21:04") + 10_000))  // ainda pode ser troca de tela
        assertNull(Desfecho.voltouCedo(linhas, hora("21:18"), hora("21:19")))            // já deu tempo de fazer a corrida
        assertNull(Desfecho.voltouCedo(listOf(l("21:00", 15.0, 20, final = 15.0)), hora("21:04"), hora("21:05"))) // terminou
    }
}
