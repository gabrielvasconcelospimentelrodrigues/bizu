package com.leitorcorridas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EntregaParserTest {
    @Test fun pedidoSomadoNaRota() {
        val t = "Coleta 1 Entrega 1 Entrega 2 Aceita adicionar novo pedido na rota atual? Valor e distância total atualizados R$ 25,81 15 km"
        val o = EntregaParser.parse(t)!!
        assertEquals(25.81, o.valor, 0.001); assertEquals(15.0, o.kmTotal, 0.001); assertEquals(2, o.pedidos)
        assertTrue(EntregaParser.somaNaRota(t))
    }

    @Test fun ofertaSimplesComColetaETempo() {
        val o = EntregaParser.parse("Nova rota R$ 9,50 Coleta a 1,2 km 4,8 km no total 22 min 1 entrega")!!
        assertEquals(9.50, o.valor, 0.001); assertEquals(1.2, o.kmColeta, 0.001); assertEquals(22, o.minutos); assertEquals(1, o.pedidos)
        assertEquals(4.8, o.kmTotal, 0.001)
    }

    @Test fun telaDeGanhosNaoEOferta() {
        assertNull(EntregaParser.parse("R$ •••• Há pendências na sua conta Vem conferir as Rotas Disponíveis"))
        assertNull(EntregaParser.parse("Ganhos da semana R$ 312,40"))
    }

    @Test fun ignoraAdicional() {
        val o = EntregaParser.parse("Aceitar pedido +R$ 2,00 R$ 11,30 3,4 km")!!
        assertEquals(11.30, o.valor, 0.001); assertEquals(3.4, o.kmTotal, 0.001)
    }
}
