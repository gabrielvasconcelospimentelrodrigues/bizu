import XCTest
@testable import BizuCore

final class RideEvaluatorTests: XCTestCase {
    let boa = RideOffer(valor: 25.0, kmBusca: 1.0, minBusca: 4, kmViagem: 9.0, minViagem: 16)

    func testCorridaBoaSemAlertas() {
        let a = RideEvaluator.avaliar(boa, Criterios())
        XCTAssertEqual(a.veredito, .boa)
        XCTAssertTrue(a.motivos.isEmpty)
    }

    func testCustoPorKmDetalhado() {
        var c = Criterios()
        c.precoCombustivel = 6.0; c.consumoKmL = 12.0; c.manutencaoPorKm = 0.10
        c.custosFixos = 2000.0; c.fixosPeriodo = "mes"; c.kmPorDia = 200.0; c.diasPorMes = 20
        XCTAssertEqual(c.custoPorKm, 1.10, accuracy: 0.001)
        c.veiculo = "bicicleta"
        XCTAssertEqual(c.custoPorKm, 0.60, accuracy: 0.001)
    }

    func testLucroLiquidoPorCorridaHoraEPercentual() {
        var c = Criterios(); c.precoCombustivel = 5.0; c.consumoKmL = 10.0; c.manutencaoPorKm = 0; c.custosFixos = 0
        let a = RideEvaluator.avaliar(boa, c)
        XCTAssertEqual(a.lucroEstimado, 20.0, accuracy: 0.001)
        XCTAssertEqual(a.lucroPorHora, 40.0, accuracy: 0.001)   // 20 em 20 min de corrida + 10 de espera
        XCTAssertEqual(a.lucroPct, 0.80, accuracy: 0.001)
    }

    func testPadraoOnixAlugadoComEtanol() {
        let c = Criterios()
        XCTAssertEqual(c.fixosMes, 3458.0, accuracy: 0.01)
        XCTAssertEqual(c.combustivelPorKm, 0.424, accuracy: 0.001)
        XCTAssertEqual(c.custoPorKm, 1.31, accuracy: 0.01)
        XCTAssertEqual(c.metaDiaria, 196.6, accuracy: 0.5)
    }

    func testValorMinimoDeixaRuim() {
        var c = Criterios(); c.valorMinimo = 30
        XCTAssertEqual(RideEvaluator.avaliar(boa, c).veredito, .ruim)
    }

    func testParadasEPassageiroNovoDeixamAmarelo() {
        var p = boa; p.paradas = 1
        XCTAssertEqual(RideEvaluator.avaliar(p, Criterios()).veredito, .media)
        var n = boa; n.passageiroNovo = true
        XCTAssertEqual(RideEvaluator.avaliar(n, Criterios()).veredito, .media)
        var c = Criterios(); c.alertaParadas = false; c.alertaPassageiroNovo = false
        var os = boa; os.paradas = 1; os.passageiroNovo = true
        XCTAssertEqual(RideEvaluator.avaliar(os, c).veredito, .boa)
    }

    func testLimitesDeDistanciaETempo() {
        func v(_ f: (inout Criterios) -> Void) -> Veredito { var c = Criterios(); f(&c); return RideEvaluator.avaliar(boa, c).veredito }
        XCTAssertEqual(v { $0.maxKmTotal = 8 }, .media)
        XCTAssertEqual(v { $0.maxMinTotal = 15 }, .media)
        XCTAssertEqual(v { $0.maxMinBusca = 3 }, .media)
        XCTAssertEqual(v { $0.maxKmBusca = 0.5 }, .media)
        XCTAssertEqual(v { $0.maxKmBusca = 0 }, .boa)
    }

    func testFaixasDeCorPorNumero() {
        let o = RideOffer(valor: 11.02, kmBusca: 2.2, minBusca: 6, kmViagem: 4.2, minViagem: 11)
        let a = RideEvaluator.avaliar(o, Criterios())
        XCTAssertEqual(a.corKm, .media)
        // R$ 11,02 em 17 min + 10 de espera = R$ 24,49 por hora de verdade: abaixo de R$ 25 => vermelho
        XCTAssertEqual(a.corHora, .ruim)
        var e = Criterios(); e.esperaMin = 5
        XCTAssertEqual(RideEvaluator.avaliar(o, e).veredito, .media)
        var c = Criterios(); c.kmRuim = 1.80; c.kmBom = 2.20
        XCTAssertEqual(RideEvaluator.avaliar(o, c).corKm, .ruim)
    }

    func testComparacaoComCategoria() {
        var o = boa; o.categoria = "UberX"
        // normal 40 → paga 37,5% abaixo → alerta amarelo
        let a = RideEvaluator.avaliar(o, Criterios(), normal: 40)
        XCTAssertEqual(a.veredito, .media)
        XCTAssertEqual(try XCTUnwrap(a.pctNormal), -0.375, accuracy: 0.001)
    }
}
