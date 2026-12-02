import XCTest
@testable import BizuCore

final class TarifasTests: XCTestCase {
    func testAprendeTarifaLinear() throws {
        // valor = 2 + 1,2·km + 0,3·min, com variação de km e min
        var pts: [Tarifas.Ponto] = []
        for i in 0..<20 {
            let km = 2.0 + Double(i) * 0.9, min = 6 + (i * 7) % 11
            pts.append(.init(km: km, min: min, valor: 2 + 1.2 * km + 0.3 * Double(min)))
        }
        let t = try XCTUnwrap(Tarifas.ajustar(pts))
        XCTAssertEqual(t.porKm, 1.2, accuracy: 0.05)
        XCTAssertEqual(t.porMin, 0.3, accuracy: 0.05)
        XCTAssertEqual(t.normal(km: 10, min: 20), 2 + 12 + 6, accuracy: 0.5)
    }

    func testPoucasOfertasNaoAprende() {
        XCTAssertNil(Tarifas.ajustar((0..<5).map { .init(km: Double($0 + 1), min: 5, valor: 8) }))
    }

    func testTarifaManualVenceAAprendida() {
        var c = Criterios()
        c.tarifasManuais = #"{"uber:Comfort":{"base":1,"km":2,"min":0.5,"minimo":7}}"#
        let t = Tarifas.daCategoria(c, [:], app: "uber", categoria: "Comfort")
        XCTAssertEqual(t?.manual, true)
        XCTAssertEqual(t?.normal(km: 1, min: 1), 7)   // mínimo
        XCTAssertNil(Tarifas.daCategoria(c, [:], app: "uber", categoria: "UberX"))
    }

    func testMetaContaSoAceitas() throws {
        var c = Criterios(); c.metaAtiva = true; c.metaTotal = 10; c.metaFeitas = 2; c.metaInicio = 0; c.metaApp = "uber"
        let agora: Int64 = 1_764_600_000_000
        let hist = "\(agora);20.0;10.0;20;BOA;uber;aceita\n\(agora);9.0;10.0;20;RUIM;uber;aceita\n\(agora);9.0;10.0;20;RUIM;99;aceita"
        let p = try XCTUnwrap(Meta.progresso(hist, c, agora: agora))
        XCTAssertEqual(p.feitas, 4)
        XCTAssertEqual(p.faltam, 6)
        XCTAssertGreaterThan(p.custo, 0)
    }
}
