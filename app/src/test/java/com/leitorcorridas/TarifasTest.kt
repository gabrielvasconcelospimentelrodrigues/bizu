package com.leitorcorridas

import org.junit.Assert.*
import org.junit.Test

class TarifasTest {

    @Test fun categoriaEAdicionalDaUber() {
        val o = OfferParser.parse("+R$ 6,75 1-4 min Priority Exclusivo R$ 15,66 Est. de R$1,26/km 4,91 (965) Verificado " +
            "+R$ 2,01 incluída para retirada prioritária 8 min (3.5 km) Rua A, Bairro 16 minutos (8.9 km) Rua B, 10 Aceitar")!!
        assertEquals("UberX", o.categoria) // Priority é UberX com busca prioritária
        assertEquals(2.01, o.adicional, 0.001)
        assertEquals("UberX", OfferParser.parse("UberX Exclusivo R$ 13,90 4,95 (12) 4 min (1.3 km) Rua A 41 minutos (18.7 km) Rua B Aceitar")!!.categoria)
        assertEquals("Comfort", OfferParser.parse("Comfort R$ 22,10 4,95 (12) 4 min (1.3 km) Rua A 20 minutos (9.0 km) Rua B Aceitar")!!.categoria)
        assertEquals("Black", OfferParser.parse("Uber Black R$ 40,00 5 min (2,0 km) Rua A 25 min (12,0 km) Rua B")!!.categoria)
    }

    @Test fun categoriaDa99() {
        val o = OfferParser.parse("Negocia Pgto. no app R$7,56 4,90 • 68 corridas 7 min (1,9 km) Rua A 14 min (5,8 km) Rua B Aceitar por R$7,56")!!
        assertEquals("Negocia", o.categoria)
        val d = OfferParser.parse("Pop Pgto. no app R$11,20 *1,1x R$1,46/km R$2,66 Tarifa base dinâmica 4 min (506 m) Rua A 17 min (7,2 km) Rua B")!!
        assertEquals("Pop", d.categoria)
        assertEquals(2.66, d.adicional, 0.001)
    }

    @Test fun semCategoriaNaTela() {
        assertNull(OfferParser.parse("R$ 9,50 8 min (2,0 km) Rua A 12 min (3,4 km) Rua B")!!.categoria)
    }

    /** Ofertas no padrão do UberX em Uberlândia (01/12): R$ 3,49 + 0,75/km + 0,12/min, mínimo R$ 6,42. */
    private fun uberx(km: Double, min: Int) = maxOf(6.42, 3.49 + 0.75 * km + 0.12 * min)

    @Test fun aprendeATarifaDoUberX() {
        val viagens = listOf(5.6 to 15, 4.0 to 9, 8.9 to 16, 9.1 to 19, 5.0 to 13, 7.1 to 16, 6.4 to 14, 12.7 to 25,
            10.7 to 23, 5.3 to 12, 8.2 to 19, 9.8 to 17, 17.5 to 24, 3.6 to 7, 1.9 to 4, 2.8 to 8, 1.1 to 3, 3.0 to 5, 14.0 to 33)
        val t = Tarifas.ajustar(viagens.map { (km, min) -> Tarifas.Ponto(km, min, Math.round(uberx(km, min) * 100) / 100.0) })!!
        assertEquals(6.42, t.minimo, 0.001)
        assertEquals(3.49, t.base, 0.05)
        assertEquals(0.75, t.porKm, 0.01)
        assertEquals(0.12, t.porMin, 0.01)
        assertEquals(11.65, t.normal(8.0, 18), 0.05)
        assertEquals(6.42, t.normal(1.0, 3), 0.001) // viagem curta paga o mínimo
    }

    @Test fun poucasOfertasNaoChuta() {
        assertNull(Tarifas.ajustar(List(Tarifas.MIN_OFERTAS - 1) { Tarifas.Ponto(5.0, 10, 9.0) }))
    }

    @Test fun pontosVemDoHistorico() {
        val agora = System.currentTimeMillis()
        val h = "${agora - 1000};15.66;12.4;24;RUIM;uber;recusada;;UberX;8.9;16;2.01\n" +
            "${agora - 900};9.0;5.0;10;RUIM;uber;recusada\n" +           // linha antiga, sem categoria: fica de fora
            "${agora - 800};22.0;9.0;20;BOA;99;aceita;;Pop;7.0;15;0.0\n"
        val p = Tarifas.pontos(h, agora)
        assertEquals(setOf("uber:UberX", "99:Pop"), p.keys)
        assertEquals(15.66 - 2.01, p.getValue("uber:UberX")[0].valor, 0.001) // sem o adicional
    }

    @Test fun avaliacaoComparaComONormal() {
        val o = OfferParser.parse("Comfort R$ 12,50 4,95 (12) 4 min (1.0 km) Rua A 18 minutos (8.0 km) Rua B Aceitar")!!
        val a = RideEvaluator.avaliar(o, Criterios(), normal = 16.0)
        assertEquals(-0.21875, a.pctNormal!!, 0.0001)
        assertTrue(a.motivos.any { it.contains("abaixo do normal do Comfort") })
        assertTrue(a.veredito != Veredito.BOA)
        // Desligado: não compara
        assertNull(RideEvaluator.avaliar(o, Criterios(compararCategoria = false), normal = 16.0).pctNormal)
        // Sem tarifa conhecida: igual a antes
        assertEquals(RideEvaluator.avaliar(o, Criterios()).veredito, RideEvaluator.avaliar(o, Criterios(), null).veredito)
    }

    @Test fun historicoGravaCategoria() {
        val o = OfferParser.parse("UberX R$ 11,21 4,90 (389) +R$ 1,25 incluído 4 min (1.6 km) Rua A 18 minutos (7.7 km) Rua B Aceitar")!!
        assertEquals(";;;UberX;7.7;18;1.25;;", Historico.extra(o))
    }

    @Test fun metaContaAsAceitasDesdeOInicio() {
        val agora = System.currentTimeMillis()
        val c = Criterios(metaAtiva = true, metaTotal = 100, metaFeitas = 60, metaInicio = agora - 10_000)
        val h = "${agora - 20_000};9.0;5.0;10;BOA;uber;aceita\n" +   // antes de ligar a meta
            "${agora - 5000};8.14;6.6;20;RUIM;uber;aceita\n" +
            "${agora - 4000};13.4;10.2;20;RUIM;uber;aceita;7.43\n" +
            "${agora - 3000};7.92;1.4;5;BOA;uber;cancelada\n" +
            "${agora - 2000};22.0;9.0;20;BOA;99;aceita\n"           // meta só da Uber
        val p = Meta.progresso(h, c, agora)!!
        assertEquals(62, p.feitas)
        assertEquals(38, p.faltam)
        val custo = -(8.14 - 6.6 * c.custoPorKm) - (7.43 - 10.2 * c.custoPorKm)
        assertEquals(custo, p.custo, 0.001)
        assertNull(Meta.progresso(h, Criterios(), agora)) // meta desligada
    }

    @Test fun fraseLembraDaMeta() {
        val o = OfferParser.parse("UberX R$ 8,00 7 min (3,5 km) Rua A 15 min (8,0 km) Rua B")!!
        val a = RideEvaluator.avaliar(o, Criterios())
        val f = BizuDiz.frase(o, a, Criterios(), Meta.Progresso(63, 100, 0.0, 0.0))
        assertTrue(f, f.endsWith("Se for pela meta, conta: faltam 37."))
    }
}
