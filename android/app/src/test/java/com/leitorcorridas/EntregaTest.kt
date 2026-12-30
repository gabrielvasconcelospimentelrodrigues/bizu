package com.leitorcorridas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EntregaTest {
    private val moto = Criterios(veiculo = "moto", tipoVeiculo = "moto", precoCombustivel = 6.0, consumoKmL = 35.0, manutencaoPorKm = 0.08,
        custosFixos = 0.0, nivelCusto = "medio")
    private val bike = Criterios(veiculo = "bicicleta", tipoVeiculo = "bicicleta", manutencaoPorKm = 0.05, custosFixos = 0.0, nivelCusto = "medio")

    @Test fun motoBoa() {
        // R$ 12 em 4 km = R$ 3/km; 20 min = R$ 36/h
        val a = Entrega.avaliar(OfertaEntrega(12.0, 4.0, 1.0, 20), moto)
        assertEquals(Veredito.BOA, a.veredito)
        assertTrue(a.motivos.isEmpty())
    }

    @Test fun abaixoDoMinimoERuim() {
        assertEquals(Veredito.RUIM, Entrega.avaliar(OfertaEntrega(6.5, 2.0, 0.5, 10), moto).veredito)
    }

    @Test fun bikeNaoVaiLonge() {
        // Para moto 8 km é normal; para bike passa do máximo de 6 km
        val o = OfertaEntrega(24.0, 8.0, 1.0, 35)
        assertEquals(Veredito.BOA, Entrega.avaliar(o, moto).veredito)
        val b = Entrega.avaliar(o, bike)
        assertEquals(Veredito.MEDIA, b.veredito)   // passar do limite deixa amarelo, não vermelho
        assertTrue(b.motivos.any { it.startsWith("rota longa") })
    }

    @Test fun meioTermoEMedia() {
        // R$ 9 em 4,5 km = R$ 2/km: acima do ruim (1,5) e abaixo do bom (2,5)
        assertEquals(Veredito.MEDIA, Entrega.avaliar(OfertaEntrega(9.0, 4.5, 1.0), moto).veredito)
    }

    @Test fun valoresDoAppPorCimaDosTipicos() {
        val c = moto.copy(resto = """{"entrega":{"valorMin":10,"maxKmColeta":2}}""")
        val e = Entrega.criterios(c)
        assertEquals(10.0, e.valorMin, 0.0); assertEquals(2.0, e.maxKmColeta, 0.0); assertEquals(2.5, e.kmBom, 0.0)
        assertEquals(Veredito.RUIM, Entrega.avaliar(OfertaEntrega(9.0, 3.0, 1.0), c).veredito)
    }
}
