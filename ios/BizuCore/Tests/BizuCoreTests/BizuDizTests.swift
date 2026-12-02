import XCTest
@testable import BizuCore

final class BizuDizTests: XCTestCase {
    let c = Criterios()

    func oferta(_ valor: Double, _ kmB: Double, _ minB: Int, _ kmV: Double, _ minV: Int, novo: Bool = false) -> RideOffer {
        RideOffer(valor: valor, kmBusca: kmB, minBusca: minB, kmViagem: kmV, minViagem: minV, passageiroNovo: novo)
    }

    func testBoaComPassageiroPerto() {
        let o = oferta(22.40, 1.2, 4, 8.9, 19)
        let a = RideEvaluator.avaliar(o, c)
        XCTAssertEqual(a.veredito, .boa)
        XCTAssertEqual(BizuDiz.frase(o, a, c), "Pagou bem por km e por hora, e o passageiro está pertinho. Pode ir.")
    }

    func testMediaComValorOkMasAlertas() {
        let o = oferta(25.0, 4.6, 8, 7.4, 16, novo: true)
        let a = RideEvaluator.avaliar(o, c)
        XCTAssertEqual(a.veredito, .media)
        XCTAssertEqual(BizuDiz.frase(o, a, c), "O valor é ok, mas passageiro novo e embarque a 4,6 km deixam o lucro apertado.")
    }

    func testRuimComPrejuizoEBuscaLonge() {
        let o = oferta(8.90, 3.4, 11, 4.1, 12)
        let a = RideEvaluator.avaliar(o, c)
        XCTAssertEqual(a.veredito, .ruim)
        let f = BizuDiz.frase(o, a, c)
        XCTAssertTrue(f.hasPrefix("Você gastaria R$ 9,8"), f)
        XCTAssertTrue(f.hasSuffix("para ganhar R$ 8,90 e ainda buscaria o passageiro a 3,4 km. Melhor passar."), f)
    }

    func testDinheiroFechaComOValor() {
        let o = oferta(22.40, 1.2, 4, 8.9, 19)
        let a = RideEvaluator.avaliar(o, c)
        let d = BizuDiz.dinheiro(o, a, c)
        XCTAssertEqual(o.valor, d.combustivel + d.outros + d.lucro, accuracy: 0.001)
        XCTAssertEqual(d.prejuizo, 0.0, accuracy: 0.0)
    }

    func testLucroHojeSoContaAceitasDeHoje() {
        let agora: Int64 = 1_764_600_000_000
        let ontem = agora - 86_400_000
        let hist = """
        \(agora);20.0;10.0;20;BOA;uber;aceita
        \(agora - 1000);15.0;10.0;20;MEDIA;99;recusada
        \(agora - 2000);12.0;5.0;15;MEDIA;99
        \(ontem);50.0;10.0;20;BOA;uber;aceita
        """
        XCTAssertEqual(BizuDiz.lucroHoje(hist, c, agora: agora), 20.0 - 10.0 * c.custoPorKm, accuracy: 0.001)
    }
}
