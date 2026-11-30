package com.leitorcorridas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FraseVozTest {

    private val o = RideOffer(valor = 26.25, kmBusca = 1.0, minBusca = 5, kmViagem = 11.5, minViagem = 30)
    private fun av(v: Veredito, motivos: List<String> = emptyList()) =
        Avaliacao(v, porKm = 2.1, porHora = 45.4, lucroEstimado = 17.5, motivos = motivos)

    @Test fun valoresEmReais() {
        assertEquals("2 reais e 10", FraseVoz.reais(2.10))
        assertEquals("1 real", FraseVoz.reais(1.0))
        assertEquals("1 real e 5", FraseVoz.reais(1.05))
        assertEquals("85 centavos", FraseVoz.reais(0.85))
        assertEquals("45 reais", FraseVoz.reais(45.4, centavos = false))
    }

    @Test fun frasePadrao() {
        assertEquals("Corrida boa. 2 reais e 10 por quilômetro. 45 reais por hora.",
            FraseVoz.montar(o, av(Veredito.BOA), Criterios()))
    }

    @Test fun fraseCompletaComAlerta() {
        val c = Criterios(vozValor = true, vozLucro = true)
        val a = av(Veredito.MEDIA, listOf("R$/km um pouco baixo", "tem 1 parada"))
        assertEquals("Atenção. 26 reais e 25. 2 reais e 10 por quilômetro. 45 reais por hora. " +
            "Lucro de 18 reais. Tem 1 parada.", FraseVoz.montar(o, a, c))
    }

    @Test fun soNumerosEscolhidos() {
        val c = Criterios(vozKm = false, vozHora = false, vozAlertas = false)
        assertEquals("Corrida ruim.", FraseVoz.montar(o, av(Veredito.RUIM, listOf("tem 1 parada")), c))
    }

    @Test fun filtroDeQuandoFalar() {
        val soBoas = Criterios(vozFiltro = "boas")
        assertTrue(FraseVoz.deveFalar(av(Veredito.BOA), soBoas))
        assertFalse(FraseVoz.deveFalar(av(Veredito.MEDIA), soBoas))
        val boasMedias = Criterios(vozFiltro = "boasMedias")
        assertTrue(FraseVoz.deveFalar(av(Veredito.MEDIA), boasMedias))
        assertFalse(FraseVoz.deveFalar(av(Veredito.RUIM), boasMedias))
        assertFalse(FraseVoz.deveFalar(av(Veredito.BOA), Criterios(vozAtiva = false)))
    }
}
