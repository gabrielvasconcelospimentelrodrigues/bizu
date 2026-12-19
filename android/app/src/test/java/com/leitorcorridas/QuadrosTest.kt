package com.leitorcorridas

import org.junit.Assert.*
import org.junit.Test

class QuadrosTest {
    @Test fun mesmaOfertaParadaNaTelaAvisaUmaVez() {
        val f = FiltroQuadros()
        assertTrue(f.nova(14.9, 0))
        for (t in 1..120) assertFalse(f.nova(14.9, t * 1000L))          // 2 min na tela
        assertTrue(f.nova(14.9, 120_000L + 31_000L))                    // sumiu e voltou 31 s depois: outra oferta
    }
    @Test fun quadroMalLidoNaoViraOferta() {
        val f = FiltroQuadros()
        assertTrue(f.nova(14.9, 0))
        assertFalse(f.nova(149.0, 1000))
        assertFalse(f.nova(14.9, 2000))
        assertFalse(f.nova(149.0, 3000))                                // erro isolado de novo
    }
    @Test fun ofertaNovaColadaNaAnteriorPrecisaDeDoisQuadros() {
        val f = FiltroQuadros()
        assertTrue(f.nova(14.9, 0))
        assertFalse(f.nova(22.4, 1000)); assertTrue(f.nova(22.4, 2000)); assertFalse(f.nova(22.4, 3000))
    }
    @Test fun ofertaNovaDepoisDeATelaLimparValeNaHora() {
        val f = FiltroQuadros()
        assertTrue(f.nova(14.9, 0)); assertTrue(f.nova(22.4, 5000))
    }
    @Test fun ordemDeLeituraELeituraDaOferta() {
        // Pedaços fora de ordem, como o reconhecimento devolve: duas linhas com pequenas diferenças de altura
        val p = listOf(
            Pedaco("16 min (7.4 km)", 1900, 60), Pedaco("R$ 25,00", 1500, 60), Pedaco("8 min (4.6 km)", 1700, 60),
            Pedaco("UberX", 1400, 60), Pedaco("R. das Acácias, 300, Bela Vista", 1960, 60),
            Pedaco("Rua das Palmeiras, 500, Vila Nova", 1760, 60), Pedaco("4,71 (88)", 1508, 600), Pedaco("Aceitar", 2200, 400))
        val t = OrdemLeitura.juntar(p.shuffled(java.util.Random(7)), 2400)
        assertTrue(t, t.startsWith("UberX R$ 25,00 4,71 (88) 8 min"))
        val o = OfferParser.parse(t)!!
        assertEquals(25.0, o.valor, 0.001); assertEquals(12.0, o.kmTotal, 0.001); assertEquals(24, o.minTotal)
        assertEquals("R. das Acácias, 300, Bela Vista", o.destino); assertEquals("UberX", o.categoria)
        assertEquals("com.ubercab.driver", QualApp.daOferta(t))
    }
    @Test fun reconheceO99() = assertEquals("com.app99.driver",
        QualApp.daOferta("Pop R$ 22,40 4,92 • 68 corridas 4 min (1.2 km) 19 min (8.9 km) Aceitar"))
}
