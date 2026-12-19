package com.leitorcorridas

import org.junit.Assert.*
import org.junit.Test

class OfferParserTest {

    @Test fun ofertaUberTipica() {
        val o = OfferParser.parse("UberX R$ 14,90 ★ 4,93 4 min (1,3 km) de distância Viagem: 18 min (9,7 km)")!!
        assertEquals(14.90, o.valor, 0.001)
        assertEquals(11.0, o.kmTotal, 0.001)
        assertEquals(22, o.minTotal)
        assertEquals(4.93, o.nota!!, 0.001)
    }

    // Texto real capturado no Uber Driver (Radar de Viagens), 30/11/2026.
    @Test fun uberRadarDeViagensReal() {
        val t = "Radar de Viagens 2 UberX R$ 11,02 Est. de R$1,72/km 4,98 (197) Verificado " +
            "6 min (2.2 km) Rua Rio Grande do Sul, Tibery, Uberlândia 11 minutos (4.2 km) " +
            "Av. João Naves de Ávila, 4000, Nossa Sra. Aparecida, Uberlândia Tenho interesse "
        val o = OfferParser.parse(t)!!
        assertEquals(11.02, o.valor, 0.001)
        assertEquals(2.2, o.kmBusca, 0.001)
        assertEquals(6, o.minBusca)
        assertEquals(4.2, o.kmViagem, 0.001)
        assertEquals(11, o.minViagem)
        assertEquals(4.98, o.nota!!, 0.001)
        // R$ 1,72/km (igual à estimativa da Uber) fica abaixo do mínimo de R$ 2,00
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(o, Criterios(esperaMin = 5.0)).veredito)
    }

    @Test fun uberPriorityComAdicional() {
        val t = "Priority Exclusivo R$ 11,90 Est. de R$1,80/km 4,95 (169) +R$ 1,91 incluída para retirada " +
            "prioritária 4 min (1.0 km) Avenida Anselmo Alves dos Santos, Uberlândia, Uberlândia " +
            "15 minutos (5.6 km) Avenida Araguari, 1000, Osvaldo Rezende, Uberlândia Aceitar "
        val o = OfferParser.parse(t)!!
        assertEquals(11.90, o.valor, 0.001)
        assertEquals(6.6, o.kmTotal, 0.001)
        assertEquals(19, o.minTotal)
        assertEquals(4.95, o.nota!!, 0.001)
        assertEquals(1.80, RideEvaluator.avaliar(o, Criterios()).porKm, 0.01)
    }

    @Test fun uberComParada() {
        val t = "UberX Exclusivo R$ 10,96 Est. de R$1,99/km 4,95 (3283) Verificado 5 min (1.5 km) " +
            "Av. João Naves de Ávila, Tibery, Uberlândia 1 parada 17 minutos (4.0 km) " +
            "R. das Acácias, 300, Martins, Uberlândia Aceitar "
        val o = OfferParser.parse(t)!!
        assertEquals(10.96, o.valor, 0.001)
        assertEquals(5.5, o.kmTotal, 0.001)
        assertEquals(22, o.minTotal)
        assertEquals(1.99, RideEvaluator.avaliar(o, Criterios()).porKm, 0.01)
    }

    // Oferta real do 99 (lida do print da tela, 30/11/2026).
    @Test fun oferta99Negocia() {
        val t = "Negocia Pgto. no app R$7,56 4,90 • 68 corridas Perfil Essencial 7 min (1,9 km) " +
            "Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery 1 parada(s) 14 min (5,8 km) " +
            "Rua dos Ipês, 100, Granada Aceitar por R$7,56 R$7,94 R$8,16 R$8,32 "
        val o = OfferParser.parse(t)!!
        assertEquals(7.56, o.valor, 0.001)
        assertEquals(1.9, o.kmBusca, 0.001)
        assertEquals(7, o.minBusca)
        assertEquals(5.8, o.kmViagem, 0.001)
        assertEquals(14, o.minViagem)
        assertEquals(4.90, o.nota!!, 0.001)
        assertEquals(Veredito.RUIM, RideEvaluator.avaliar(o, Criterios()).veredito) // ~R$ 0,98/km
    }

    // Oferta real do 99 lida por imagem (OCR), com a busca em metros. 30/11/2026.
    @Test fun oferta99PorImagemComMetros() {
        val t = "ARDIM ENOVA Pgto. no app R$11,20 *1,1x R$1,46/km R$2,66 Tarifa base dinâmica incl. t " +
            "4,92 153 corridas • Cartão verif. 4 min (506 m) Rua das Palmeiras, 500, Santa Mônica " +
            "17 min (7,2 km) Avenida das Flores, 400, Laranjeiras"
        val o = OfferParser.parse(t)!!
        assertEquals(11.20, o.valor, 0.001)
        assertEquals(0.506, o.kmBusca, 0.001)
        assertEquals(4, o.minBusca)
        assertEquals(7.2, o.kmViagem, 0.001)
        assertEquals(17, o.minViagem)
        assertEquals(4.92, o.nota!!, 0.001)
        // ≈ R$ 1,45/km, igual à estimativa do próprio 99 (R$1,46/km)
        assertEquals(1.45, RideEvaluator.avaliar(o, Criterios()).porKm, 0.01)
    }

    // OCR com ruído não pode derrubar o app (antes: NumberFormatException)
    @Test fun ocrComNumerosQuebradosNaoTrava() {
        assertNull(OfferParser.parse("R$ 9,50 8 min (, km) Rua A 12 min (1.2.5 km) Rua B"))
        val o = OfferParser.parse("R$ 9,50 8 min (, km) Rua A 12 min (3,4 km) Rua B")!!
        assertEquals(3.4, o.kmTotal, 0.001) // fica só a medida válida
    }

    @Test fun telaInicialDaUberNaoEhOferta() {
        val t = "Tendências de ganhos +R$ 5,50 +R$ 1,75 +R$ 2 1-2 min 1-2 min 1 min"
        assertNull(OfferParser.parse(t))
    }

    @Test fun corridaLongaComHoras() {
        val o = OfferParser.parse("R$ 1.120,00 6 min (2,0 km) 1 h 05 min (62,4 km)")!!
        assertEquals(1120.0, o.valor, 0.001)
        assertEquals(71, o.minTotal)
    }

    @Test fun avaliacaoRuim() {
        val o = OfferParser.parse("R$ 8,00 7 min (3,5 km) 15 min (8,0 km)")!!
        assertEquals(Veredito.RUIM, RideEvaluator.avaliar(o, Criterios()).veredito)
    }

    @Test fun avaliacaoBoa() {
        val o = OfferParser.parse("R$ 30,00 3 min (1,0 km) 15 min (9,0 km)")!!
        assertEquals(Veredito.BOA, RideEvaluator.avaliar(o, Criterios()).veredito)
    }

    @Test fun passageiroNovoEmVariasFormas() {
        val base = "UberX R$ 14,90 4 min (1,3 km) de distância Viagem: 18 min (9,7 km) "
        for (frase in listOf("Novo usuário", "Passageiro novo", "Passageiro é novo", "Novo no app",
                "Sem avaliações", "Nenhuma avaliação", "Primeira viagem", "1ª corrida"))
            assertTrue(frase, OfferParser.parse(base + frase)!!.passageiroNovo)
        // "Renovou" ou "novo destino" não são passageiro novo
        assertFalse(OfferParser.parse(base + "Destino novo")!!.passageiroNovo)
    }

    // Textos reais da Uber (01/12): as bolhas "+R$" do mapa vinham antes do valor e eram lidas como o preço.
    @Test fun bolhasDePrecoDinamicoNaoSaoOValor() {
        val o = OfferParser.parse("+R$ 6,75 +R$ 6,75 1-4 min 1-5 min Priority Exclusivo R$ 15,66 Est. de R$1,26/km 4,91 (965) " +
            "Verificado +R$ 2,01 incluída para retirada prioritária 8 min (3.5 km) Rua Vitória Régia, Cidade Jardim 16 minutos (8.9 km) Av. Lidormira Aceitar")!!
        assertEquals(15.66, o.valor, 0.001)
        assertEquals(12.4, o.kmTotal, 0.001)
        assertEquals(8.28, OfferParser.parse("+R$ 13,50 +R$ 11,50 UberX R$ 8,28 Est. de R$1/km 4,98 (1361) Verificado +R$ 1,50 incluído " +
            "7 min (3.5 km) Rua do Poeta 8 minutos (4.8 km) R. do Calistemon, 125 Tenho interesse")!!.valor, 0.001)
        assertEquals(14.06, OfferParser.parse("+R$ 2 1-14 min UberX Exclusivo R$ 14,06 Est. de R$1,03/km 4,76 (106) 3 min (0.9 km) " +
            "Rua das Flautas 19 minutos (12.8 km) Rua do Gato-Palheiro Aceitar")!!.valor, 0.001)
    }

    @Test fun avisoDeZonaDinamicaNaoEhOferta() {
        assertNull(OfferParser.parse("+R$ 1,25 +R$ 1,25 de preço dinâmico nas viagens nesta região 20 min (11,9 km) de distância Inicie a navegação"))
    }

    @Test fun cartaoSumindoNaoEhOfertaNova() {
        assertNull(OfferParser.parse("UberX Exclusivo R$ 10,81 Est. de R$1,52/km 4,97 (179) 1 min (0 km) Aceitar"))
    }

    @Test fun semValorRetornaNull() {
        assertNull(OfferParser.parse("Procurando viagens..."))
    }

    /** O cartão do Bizu (ou o giro da tela) tapou o valor: antes virava uma corrida de R$ 5,00. */
    @Test fun valorTapadoNaoVemDoTempoNemDoPorKm() {
        val resto = "5 min (2.0 km) Rua Um, 10, Centro 20 min (9.0 km) Rua Dois, 20, Jardim"
        assertNull(OfferParser.parse("Ube R$ $resto"))
        assertNull(OfferParser.parse("Ube R$ 1$resto"))
        assertNull(OfferParser.parse("UberX R$ Est. de R$1,72/km $resto"))
        assertNull(OfferParser.parse("UberX Est. de R$ 1.7/km $resto"))
        assertEquals(15.0, OfferParser.parse("UberX R$ 15 $resto")!!.valor, 0.001)
        assertEquals(1234.56, OfferParser.parse("UberX R$ 1.234,56 $resto")!!.valor, 0.001)
    }
}
