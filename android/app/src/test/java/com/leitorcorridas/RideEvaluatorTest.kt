package com.leitorcorridas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RideEvaluatorTest {

    // Corrida boa em tudo: R$ 25 / 10 km = R$ 2,50/km; 20 min = R$ 75/h.
    private val boa = RideOffer(valor = 25.0, kmBusca = 1.0, minBusca = 4, kmViagem = 9.0, minViagem = 16)

    @Test fun corridaBoaSemAlertas() {
        val a = RideEvaluator.avaliar(boa, Criterios())
        assertEquals(Veredito.BOA, a.veredito)
        assertTrue(a.motivos.isEmpty())
    }

    @Test fun custoPorKmDetalhado() {
        // 6,00 / 12 = 0,50 + 0,10 manutenção + 2.000 / (200 km × 20 dias) = 0,50 de fixos => 1,10/km
        val c = Criterios(precoCombustivel = 6.0, consumoKmL = 12.0, manutencaoPorKm = 0.10,
            custosFixos = 2000.0, fixosPeriodo = "mes", kmPorDia = 200.0, diasPorMes = 20)
        assertEquals(1.10, c.custoPorKm, 0.001)
        // Bicicleta não gasta combustível
        assertEquals(0.60, c.copy(veiculo = "bicicleta").custoPorKm, 0.001)
    }

    @Test fun lucroLiquidoPorCorridaHoraEPercentual() {
        val c = Criterios(precoCombustivel = 5.0, consumoKmL = 10.0, manutencaoPorKm = 0.0, custosFixos = 0.0) // 0,50/km
        val a = RideEvaluator.avaliar(boa, c)
        assertEquals(20.0, a.lucroEstimado, 0.001)   // 25 - 10 km × 0,50
        assertEquals(40.0, a.lucroPorHora, 0.001)    // 20 em 20 min de corrida + 10 de espera até a próxima
        assertEquals(0.80, a.lucroPct, 0.001)        // 20 / 25
    }

    @Test fun padraoOnixAlugadoComEtanol() {
        val c = Criterios() // padrão de exemplo: R$ 798/semana + etanol R$ 3,82 a 9 km/l
        assertEquals(3458.0, c.fixosMes, 0.01)          // 798 × 52 ÷ 12
        assertEquals(0.424, c.combustivelPorKm, 0.001)  // 3,82 ÷ 9
        assertEquals(1.31, c.custoPorKm, 0.01)          // 0,42 + 3.458 ÷ (150 km × 26 dias)
        assertEquals(196.6, c.metaDiaria, 0.5)          // 133 de aluguel + 64 de etanol
    }

    @Test fun valorMinimoDeixaRuim() {
        val a = RideEvaluator.avaliar(boa, Criterios(valorMinimo = 30.0))
        assertEquals(Veredito.RUIM, a.veredito)
    }

    @Test fun paradasEPassageiroNovoDeixamAmarelo() {
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(boa.copy(paradas = 1), Criterios()).veredito)
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(boa.copy(passageiroNovo = true), Criterios()).veredito)
        // Alertas desligados: volta a ser BOA
        val semAlertas = Criterios(alertaParadas = false, alertaPassageiroNovo = false)
        assertEquals(Veredito.BOA, RideEvaluator.avaliar(boa.copy(paradas = 1, passageiroNovo = true), semAlertas).veredito)
    }

    @Test fun limitesDeDistanciaETempo() {
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(boa, Criterios(maxKmTotal = 8.0)).veredito)
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(boa, Criterios(maxMinTotal = 15)).veredito)
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(boa, Criterios(maxMinBusca = 3)).veredito)
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(boa, Criterios(maxKmBusca = 0.5)).veredito)
        // 0 = desligado
        assertEquals(Veredito.BOA, RideEvaluator.avaliar(boa, Criterios(maxKmBusca = 0.0)).veredito)
    }

    @Test fun faixasDeCorPorNumero() {
        // R$ 1,72/km fica entre ruim (1,50) e bom (2,00) => amarelo
        val o = RideOffer(valor = 11.02, kmBusca = 2.2, minBusca = 6, kmViagem = 4.2, minViagem = 11)
        val a = RideEvaluator.avaliar(o, Criterios())
        assertEquals(Veredito.MEDIA, a.corKm)
        // R$ 11,02 em 17 min + 10 de espera = R$ 24,49 por hora de verdade: abaixo de R$ 25 => vermelho
        assertEquals(Veredito.RUIM, a.corHora)
        assertEquals(Veredito.MEDIA, RideEvaluator.avaliar(o, Criterios(esperaMin = 5.0)).veredito)
        // Abaixo do "ruim" => vermelho
        assertEquals(Veredito.RUIM, RideEvaluator.avaliar(o, Criterios(kmRuim = 1.80, kmBom = 2.20)).corKm)
    }

    @Test fun enderecosUber() {
        val t = "UberX R$ 11,02 Est. de R$1,72/km 4,98 (197) Verificado 6 min (2.2 km) Rua Rio Grande do Sul, " +
            "Tibery, Uberlândia 11 minutos (4.2 km) Av. João Naves de Ávila, 4000, Nossa Sra. Aparecida, Uberlândia Tenho interesse "
        val o = OfferParser.parse(t)!!
        assertEquals("Rua Rio Grande do Sul, Tibery, Uberlândia", o.embarque)
        assertEquals("Av. João Naves de Ávila, 4000, Nossa Sra. Aparecida, Uberlândia", o.destino)
    }

    @Test fun enderecos99ComParada() {
        val t = "Negocia Pgto. no app R$7,56 4,90 • 68 corridas Perfil Essencial 7 min (1,9 km) " +
            "Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery 1 parada(s) 14 min (5,8 km) " +
            "Rua dos Ipês, 100, Granada Aceitar por R$7,56 R$7,94"
        val o = OfferParser.parse(t)!!
        assertEquals("Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery", o.embarque)
        assertEquals("Rua dos Ipês, 100, Granada", o.destino)
    }

    @Test fun lerParadasEPassageiroNovo() {
        val uber = OfferParser.parse("UberX R$ 10,96 5 min (1.5 km) Av. X 1 parada 17 minutos (4.0 km) Rua Y")!!
        assertEquals(1, uber.paradas)
        val noventaENove = OfferParser.parse("R$7,56 7 min (1,9 km) Rua A 2 parada(s) 14 min (5,8 km) Rua B")!!
        assertEquals(2, noventaENove.paradas)
        val novo = OfferParser.parse("UberX R$ 12,00 Novo usuário 4 min (1.0 km) 10 minutos (3.0 km)")!!
        assertTrue(novo.passageiroNovo)
        // "Novo" no nome do bairro não é passageiro novo
        val bairro = OfferParser.parse("R$ 12,00 4 min (1,0 km) Bairro Novo Horizonte 10 min (3,0 km)")!!
        assertEquals(false, bairro.passageiroNovo)
    }

    @Test fun umNumeroBomCompensaOOutro() {
        // R$ 4/km (ótimo) mas R$/hora entre 25 e 40: antes dava amarelo, agora é verde
        val o = RideOffer(valor = 24.0, kmBusca = 1.0, minBusca = 4, kmViagem = 5.0, minViagem = 26, paradas = 0, categoria = null)
        val a = RideEvaluator.avaliar(o, Criterios())
        assertEquals(Veredito.MEDIA, a.corHora)
        assertEquals(Veredito.BOA, a.veredito)
        assertEquals(Veredito.MEDIA, RideEvaluator.combinar(Veredito.BOA, Veredito.RUIM))
        assertEquals(Veredito.MEDIA, RideEvaluator.combinar(Veredito.MEDIA, Veredito.MEDIA))
        assertEquals(Veredito.RUIM, RideEvaluator.combinar(Veredito.MEDIA, Veredito.RUIM))
    }
}
