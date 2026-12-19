import XCTest
@testable import BizuCore

final class OfferParserTests: XCTestCase {

    func testOfertaUberTipica() throws {
        let o = try XCTUnwrap(OfferParser.parse("UberX R$ 14,90 ★ 4,93 4 min (1,3 km) de distância Viagem: 18 min (9,7 km)"))
        XCTAssertEqual(o.valor, 14.90, accuracy: 0.001)
        XCTAssertEqual(o.kmTotal, 11.0, accuracy: 0.001)
        XCTAssertEqual(o.minTotal, 22)
        XCTAssertEqual(try XCTUnwrap(o.nota), 4.93, accuracy: 0.001)
    }

    func testUberRadarDeViagensReal() throws {
        let t = "Radar de Viagens 2 UberX R$ 11,02 Est. de R$1,72/km 4,98 (197) Verificado " +
            "6 min (2.2 km) Rua Rio Grande do Sul, Tibery, Uberlândia 11 minutos (4.2 km) " +
            "Av. João Naves de Ávila, 4000, Nossa Sra. Aparecida, Uberlândia Tenho interesse "
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.valor, 11.02, accuracy: 0.001)
        XCTAssertEqual(o.kmBusca, 2.2, accuracy: 0.001)
        XCTAssertEqual(o.minBusca, 6)
        XCTAssertEqual(o.kmViagem, 4.2, accuracy: 0.001)
        XCTAssertEqual(o.minViagem, 11)
        XCTAssertEqual(try XCTUnwrap(o.nota), 4.98, accuracy: 0.001)
        XCTAssertEqual(RideEvaluator.avaliar(o, { var c = Criterios(); c.esperaMin = 5; return c }()).veredito, .media)
    }

    func testUberPriorityComAdicional() throws {
        let t = "Priority Exclusivo R$ 11,90 Est. de R$1,80/km 4,95 (169) +R$ 1,91 incluída para retirada " +
            "prioritária 4 min (1.0 km) Avenida Anselmo Alves dos Santos, Uberlândia, Uberlândia " +
            "15 minutos (5.6 km) Avenida Araguari, 1000, Osvaldo Rezende, Uberlândia Aceitar "
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.valor, 11.90, accuracy: 0.001)
        XCTAssertEqual(o.kmTotal, 6.6, accuracy: 0.001)
        XCTAssertEqual(o.minTotal, 19)
        XCTAssertEqual(try XCTUnwrap(o.nota), 4.95, accuracy: 0.001)
        XCTAssertEqual(RideEvaluator.avaliar(o, Criterios()).porKm, 1.80, accuracy: 0.01)
    }

    func testUberComParada() throws {
        let t = "UberX Exclusivo R$ 10,96 Est. de R$1,99/km 4,95 (3283) Verificado 5 min (1.5 km) " +
            "Av. João Naves de Ávila, Tibery, Uberlândia 1 parada 17 minutos (4.0 km) " +
            "R. das Acácias, 300, Martins, Uberlândia Aceitar "
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.valor, 10.96, accuracy: 0.001)
        XCTAssertEqual(o.kmTotal, 5.5, accuracy: 0.001)
        XCTAssertEqual(o.minTotal, 22)
        XCTAssertEqual(RideEvaluator.avaliar(o, Criterios()).porKm, 1.99, accuracy: 0.01)
    }

    func testOferta99Negocia() throws {
        let t = "Negocia Pgto. no app R$7,56 4,90 • 68 corridas Perfil Essencial 7 min (1,9 km) " +
            "Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery 1 parada(s) 14 min (5,8 km) " +
            "Rua dos Ipês, 100, Granada Aceitar por R$7,56 R$7,94 R$8,16 R$8,32 "
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.valor, 7.56, accuracy: 0.001)
        XCTAssertEqual(o.kmBusca, 1.9, accuracy: 0.001)
        XCTAssertEqual(o.minBusca, 7)
        XCTAssertEqual(o.kmViagem, 5.8, accuracy: 0.001)
        XCTAssertEqual(o.minViagem, 14)
        XCTAssertEqual(try XCTUnwrap(o.nota), 4.90, accuracy: 0.001)
        XCTAssertEqual(RideEvaluator.avaliar(o, Criterios()).veredito, .ruim)
    }

    func testOferta99PorImagemComMetros() throws {
        let t = "ARDIM ENOVA Pgto. no app R$11,20 *1,1x R$1,46/km R$2,66 Tarifa base dinâmica incl. t " +
            "4,92 153 corridas • Cartão verif. 4 min (506 m) Rua das Palmeiras, 500, Santa Mônica " +
            "17 min (7,2 km) Avenida das Flores, 400, Laranjeiras"
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.valor, 11.20, accuracy: 0.001)
        XCTAssertEqual(o.kmBusca, 0.506, accuracy: 0.001)
        XCTAssertEqual(o.minBusca, 4)
        XCTAssertEqual(o.kmViagem, 7.2, accuracy: 0.001)
        XCTAssertEqual(o.minViagem, 17)
        XCTAssertEqual(try XCTUnwrap(o.nota), 4.92, accuracy: 0.001)
        XCTAssertEqual(RideEvaluator.avaliar(o, Criterios()).porKm, 1.45, accuracy: 0.01)
    }

    func testOcrComNumerosQuebradosNaoTrava() throws {
        XCTAssertNil(OfferParser.parse("R$ 9,50 8 min (, km) Rua A 12 min (1.2.5 km) Rua B"))
        let o = try XCTUnwrap(OfferParser.parse("R$ 9,50 8 min (, km) Rua A 12 min (3,4 km) Rua B"))
        XCTAssertEqual(o.kmTotal, 3.4, accuracy: 0.001)
    }

    func testTelaInicialDaUberNaoEhOferta() {
        XCTAssertNil(OfferParser.parse("Tendências de ganhos +R$ 5,50 +R$ 1,75 +R$ 2 1-2 min 1-2 min 1 min"))
    }

    func testCorridaLongaComHoras() throws {
        let o = try XCTUnwrap(OfferParser.parse("R$ 1.120,00 6 min (2,0 km) 1 h 05 min (62,4 km)"))
        XCTAssertEqual(o.valor, 1120.0, accuracy: 0.001)
        XCTAssertEqual(o.minTotal, 71)
    }

    func testAvaliacaoRuimEBoa() throws {
        let r = try XCTUnwrap(OfferParser.parse("R$ 8,00 7 min (3,5 km) 15 min (8,0 km)"))
        XCTAssertEqual(RideEvaluator.avaliar(r, Criterios()).veredito, .ruim)
        let b = try XCTUnwrap(OfferParser.parse("R$ 30,00 3 min (1,0 km) 15 min (9,0 km)"))
        XCTAssertEqual(RideEvaluator.avaliar(b, Criterios()).veredito, .boa)
    }

    func testPassageiroNovoEmVariasFormas() throws {
        let base = "UberX R$ 14,90 4 min (1,3 km) de distância Viagem: 18 min (9,7 km) "
        for frase in ["Novo usuário", "Passageiro novo", "Passageiro é novo", "Novo no app",
                      "Sem avaliações", "Nenhuma avaliação", "Primeira viagem", "1ª corrida"] {
            XCTAssertTrue(try XCTUnwrap(OfferParser.parse(base + frase)).passageiroNovo, frase)
        }
        XCTAssertFalse(try XCTUnwrap(OfferParser.parse(base + "Destino novo")).passageiroNovo)
    }

    func testBolhasDePrecoDinamicoNaoSaoOValor() throws {
        let o = try XCTUnwrap(OfferParser.parse("+R$ 6,75 +R$ 6,75 1-4 min 1-5 min Priority Exclusivo R$ 15,66 Est. de R$1,26/km 4,91 (965) " +
            "Verificado +R$ 2,01 incluída para retirada prioritária 8 min (3.5 km) Rua Vitória Régia, Cidade Jardim 16 minutos (8.9 km) Av. Lidormira Aceitar"))
        XCTAssertEqual(o.valor, 15.66, accuracy: 0.001)
        XCTAssertEqual(o.kmTotal, 12.4, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(OfferParser.parse("+R$ 13,50 +R$ 11,50 UberX R$ 8,28 Est. de R$1/km 4,98 (1361) Verificado +R$ 1,50 incluído " +
            "7 min (3.5 km) Rua do Poeta 8 minutos (4.8 km) R. do Calistemon, 125 Tenho interesse")).valor, 8.28, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(OfferParser.parse("+R$ 2 1-14 min UberX Exclusivo R$ 14,06 Est. de R$1,03/km 4,76 (106) 3 min (0.9 km) " +
            "Rua das Flautas 19 minutos (12.8 km) Rua do Gato-Palheiro Aceitar")).valor, 14.06, accuracy: 0.001)
    }

    func testAvisoDeZonaDinamicaNaoEhOferta() {
        XCTAssertNil(OfferParser.parse("+R$ 1,25 +R$ 1,25 de preço dinâmico nas viagens nesta região 20 min (11,9 km) de distância Inicie a navegação"))
    }

    func testCartaoSumindoNaoEhOfertaNova() {
        XCTAssertNil(OfferParser.parse("UberX Exclusivo R$ 10,81 Est. de R$1,52/km 4,97 (179) 1 min (0 km) Aceitar"))
    }

    func testSemValorRetornaNull() { XCTAssertNil(OfferParser.parse("Procurando viagens...")) }

    func testEnderecosUber() throws {
        let t = "UberX R$ 11,02 Est. de R$1,72/km 4,98 (197) Verificado 6 min (2.2 km) Rua Rio Grande do Sul, " +
            "Tibery, Uberlândia 11 minutos (4.2 km) Av. João Naves de Ávila, 4000, Nossa Sra. Aparecida, Uberlândia Tenho interesse "
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.embarque, "Rua Rio Grande do Sul, Tibery, Uberlândia")
        XCTAssertEqual(o.destino, "Av. João Naves de Ávila, 4000, Nossa Sra. Aparecida, Uberlândia")
    }

    func testEnderecos99ComParada() throws {
        let t = "Negocia Pgto. no app R$7,56 4,90 • 68 corridas Perfil Essencial 7 min (1,9 km) " +
            "Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery 1 parada(s) 14 min (5,8 km) " +
            "Rua dos Ipês, 100, Granada Aceitar por R$7,56 R$7,94"
        let o = try XCTUnwrap(OfferParser.parse(t))
        XCTAssertEqual(o.embarque, "Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery")
        XCTAssertEqual(o.destino, "Rua dos Ipês, 100, Granada")
    }

    func testLerParadasEPassageiroNovo() throws {
        XCTAssertEqual(try XCTUnwrap(OfferParser.parse("UberX R$ 10,96 5 min (1.5 km) Av. X 1 parada 17 minutos (4.0 km) Rua Y")).paradas, 1)
        XCTAssertEqual(try XCTUnwrap(OfferParser.parse("R$7,56 7 min (1,9 km) Rua A 2 parada(s) 14 min (5,8 km) Rua B")).paradas, 2)
        XCTAssertTrue(try XCTUnwrap(OfferParser.parse("UberX R$ 12,00 Novo usuário 4 min (1.0 km) 10 minutos (3.0 km)")).passageiroNovo)
        XCTAssertFalse(try XCTUnwrap(OfferParser.parse("R$ 12,00 4 min (1,0 km) Bairro Novo Horizonte 10 min (3,0 km)")).passageiroNovo)
    }

    /// Valor tapado ou cortado: antes "R$ 5 min" virava uma corrida de R$ 5,00.
    func testValorTapadoNaoVemDoTempoNemDoPorKm() throws {
        let resto = "5 min (2.0 km) Rua Um, 10, Centro 20 min (9.0 km) Rua Dois, 20, Jardim"
        XCTAssertNil(OfferParser.parse("Ube R$ " + resto))
        XCTAssertNil(OfferParser.parse("Ube R$ 1" + resto))
        XCTAssertNil(OfferParser.parse("UberX R$ Est. de R$1,72/km " + resto))
        XCTAssertEqual(try XCTUnwrap(OfferParser.parse("UberX R$ 15 " + resto)).valor, 15, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(OfferParser.parse("UberX R$ 1.234,56 " + resto)).valor, 1234.56, accuracy: 0.001)
    }
}
