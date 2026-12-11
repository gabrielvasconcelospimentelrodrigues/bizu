package com.leitorcorridas

import org.junit.Assert.*
import org.junit.Test

class ManutencaoTest {
    private val dia = 86_400_000L

    @Test fun estimaKmPelaRotinaEAvisaPerto() {
        // painel 50.000 km há 10 dias; 150 km/dia, 30 dias/mês → +1.500 km; óleo trocado em 46.000, a cada 5.000
        val carro = """{"odometro":50000,"odometroEm":0,"oleoKm":46000,"oleoInt":5000,"revisaoKm":40000,"revisaoInt":10000}"""
        val c = Criterios(kmPorDia = 150.0, diasPorMes = 30, carro = carro)
        val itens = Manutencao.itens(c, 10 * dia)
        val oleo = itens.first { it.chave == "oleo" }
        assertEquals(-500.0, oleo.faltam, 0.01)
        assertEquals("vencida", Manutencao.fase(oleo))
        assertEquals(-1500.0, itens.first { it.chave == "revisao" }.faltam, 0.01)
        assertEquals("perto", Manutencao.fase(Manutencao.Item("x", "x", 0.0, 300.0)))
    }

    @Test fun eletricoNaoTrocaOleoESemPainelNaoAvisa() {
        val carro = """{"odometro":20000,"odometroEm":0,"oleoKm":15000,"oleoInt":5000,"revisaoKm":10000,"revisaoInt":10000}"""
        assertTrue(Manutencao.itens(Criterios(veiculo = "eletrico", carro = carro), 0).none { it.chave == "oleo" })
        assertTrue(Manutencao.itens(Criterios(carro = "{}"), 0).isEmpty())
    }

    @Test fun niveisDeCusto() {
        // 150 km/dia × 26 dias = 3.900 km/mês
        val base = Criterios(precoCombustivel = 3.6, consumoKmL = 9.0, manutencaoPorKm = 0.1, custosFixos = 3900.0, fixosPeriodo = "mes")
        assertEquals(0.4, base.copy(nivelCusto = "basico").custoPorKm, 1e-9)
        assertEquals(1.5, base.custoPorKm, 1e-9)                                  // 0,4 + 0,1 + 3900/3900
        val r = base.copy(nivelCusto = "rigoroso", depreciacaoPorKm = 0.25)
        assertEquals((3900 * 0.75 + 3900 + 150) * 1.05 / (3900 * 0.7), r.custoPorKm, 1e-9)
        assertEquals((3900 * 0.75 + 3900 + 150) * 1.05 / 26, r.metaDiaria, 1e-9)
        assertEquals(base.custoPorKm, base.copy(depreciacaoPorKm = 0.25).custoPorKm, 1e-9) // depreciação só no rigoroso
    }

    @Test fun porHoraContaAEsperaEntreCorridas() {
        // R$ 25 em 12 min: sem espera daria R$ 125/h; com 10 min de espera, 25 / 22 × 60 = R$ 68,18/h
        val o = RideOffer(valor = 25.0, kmBusca = 1.0, minBusca = 4, kmViagem = 5.0, minViagem = 8)
        assertEquals(25.0 / 22 * 60, RideEvaluator.avaliar(o, Criterios()).porHora, 1e-9)
        assertEquals(125.0, RideEvaluator.avaliar(o, Criterios(esperaMin = 0.0)).porHora, 1e-9)
    }
}
