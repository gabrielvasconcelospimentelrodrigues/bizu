package com.leitorcorridas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BizuDizTest {

    private val c = Criterios() // custo ≈ R$ 1,31/km (padrão de exemplo)

    private fun oferta(valor: Double, kmBusca: Double, minBusca: Int, kmViagem: Double, minViagem: Int,
                       novo: Boolean = false) =
        RideOffer(valor, kmBusca, minBusca, kmViagem, minViagem, passageiroNovo = novo)

    @Test
    fun boaComPassageiroPerto() {
        val o = oferta(22.40, 1.2, 4, 8.9, 19)
        val a = RideEvaluator.avaliar(o, c)
        assertEquals(Veredito.BOA, a.veredito)
        assertEquals("Pagou bem por km e por hora, e o passageiro está pertinho. Pode ir.", BizuDiz.frase(o, a, c))
    }

    @Test
    fun mediaComValorOkMasAlertas() {
        val o = oferta(25.0, 4.6, 8, 7.4, 16, novo = true)
        val a = RideEvaluator.avaliar(o, c)
        assertEquals(Veredito.MEDIA, a.veredito)
        assertEquals("O valor é ok, mas passageiro novo e embarque a 4,6 km deixam o lucro apertado.", BizuDiz.frase(o, a, c))
    }

    @Test
    fun ruimComPrejuizoEBuscaLonge() {
        val o = oferta(8.90, 3.4, 11, 4.1, 12)
        val a = RideEvaluator.avaliar(o, c)
        assertEquals(Veredito.RUIM, a.veredito)
        val f = BizuDiz.frase(o, a, c)
        assertTrue(f, f.startsWith("Você gastaria R$ 9,8"))
        assertTrue(f, f.endsWith("para ganhar R$ 8,90 e ainda buscaria o passageiro a 3,4 km. Melhor passar."))
    }

    @Test
    fun dinheiroFechaComOValor() {
        val o = oferta(22.40, 1.2, 4, 8.9, 19)
        val a = RideEvaluator.avaliar(o, c)
        val d = BizuDiz.dinheiro(o, a, c)
        assertEquals(o.valor, d.combustivel + d.outros + d.lucro, 0.001)
        assertEquals(0.0, d.prejuizo, 0.0)
    }

    @Test
    fun lucroHojeSoContaAceitasDeHoje() {
        val agora = 1_764_600_000_000L // 1º/dez/2025, 11h40 (horário de Brasília)
        val ontem = agora - 86_400_000L
        val hist = """
            $agora;20.0;10.0;20;BOA;uber;aceita
            ${agora - 1000};15.0;10.0;20;MEDIA;99;recusada
            ${agora - 2000};12.0;5.0;15;MEDIA;99
            $ontem;50.0;10.0;20;BOA;uber;aceita
        """.trimIndent()
        assertEquals(20.0 - 10.0 * c.custoPorKm, BizuDiz.lucroHoje(hist, c, agora), 0.001)
    }

    @Test
    fun lucroDoTurnoAtravessaAMeiaNoite() {
        val agora = 1_764_565_200_000L // 1º/dez/2025, 2h da manhã (Brasília)
        val hist = """
            ${agora - 3 * 3_600_000L};30.0;10.0;20;BOA;uber;aceita
            ${agora - 1 * 3_600_000L};20.0;10.0;20;BOA;99;aceita
            ${agora - 20 * 3_600_000L};50.0;10.0;20;BOA;uber;aceita
        """.trimIndent()
        assertEquals(50.0 - 20.0 * c.custoPorKm, BizuDiz.lucroHoje(hist, c, agora), 0.001)
    }
}
