import XCTest
@testable import BizuCore

/// Mesmos casos do RegioesTest.kt (endereços no formato real da Uber/99).
final class RegioesTests: XCTestCase {
    let cid = "Uberlândia"

    func testBairroDoEndereco() {
        XCTAssertEqual(Regioes.bairro("Av. Lidormira Borges do Nascimento, 2005, Shopping Park, Uberlândia", cidade: cid), "Shopping Park")
        XCTAssertEqual(Regioes.bairro("Rua Vitória Régia, Cidade Jardim, Uberlândia", cidade: cid), "Cidade Jardim")
        XCTAssertEqual(Regioes.bairro("R. Haia, S/N, Bairro Tibery, Uberlândia", cidade: cid), "Tibery")
        XCTAssertEqual(Regioes.bairro("UFU - Campus Umuarama, Umuarama, Uberlândia", cidade: cid), "Umuarama")
        XCTAssertEqual(Regioes.bairro("Av. Americo Attie, Mansour, Uberlandia", cidade: cid), "Mansour")
        XCTAssertEqual(Regioes.bairro("Avenida das Flores, 400, Centro", cidade: cid), "Centro")
        XCTAssertEqual(Regioes.bairro("Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery", cidade: cid), "Tibery")
    }

    func testSemBairroNaoChuta() {
        XCTAssertNil(Regioes.bairro("Avenida Carlos Gomes, Uberlândia", cidade: cid))
        XCTAssertNil(Regioes.bairro("Rua do Poeta, 123", cidade: cid))
        XCTAssertNil(Regioes.bairro(nil, cidade: cid))
    }

    func testNomesIguaisDeJeitosDiferentes() {
        XCTAssertEqual(Regioes.normalizar("Bairro Tibery"), Regioes.normalizar("tibery"))
        XCTAssertEqual(Regioes.normalizar("Jardim Patrícia"), Regioes.normalizar("JARDIM PATRICIA"))
    }

    let marcas = ["shopping park": "evitar", "cidade jardim": "preferir"]
    func oferta() -> RideOffer {
        RideOffer(valor: 15.66, kmBusca: 3.5, minBusca: 8, kmViagem: 8.9, minViagem: 16,
                  embarque: "Rua Vitória Régia, Cidade Jardim, Uberlândia",
                  destino: "Av. Lidormira Borges do Nascimento, 2005, Shopping Park, Uberlândia")
    }

    func testDestinoEvitado() {
        XCTAssertEqual(Regioes.verificar(Criterios(), marcas, cidade: cid, oferta()), [AlertaRegiao("evitar", "destino", "Shopping Park")])
    }

    func testEscolheDestinoEmbarqueOuOsDois() {
        var c = Criterios(); c.regiaoOnde = "embarque"
        XCTAssertEqual(Regioes.verificar(c, marcas, cidade: cid, oferta()), [AlertaRegiao("preferir", "embarque", "Cidade Jardim")])
        c.regiaoOnde = "ambos"
        XCTAssertEqual(Regioes.verificar(c, marcas, cidade: cid, oferta()).map(\.tipo), ["evitar", "preferir"])
        c.regiaoAtiva = false
        XCTAssertTrue(Regioes.verificar(c, marcas, cidade: cid, oferta()).isEmpty)
    }

    func testMarcacoesDoJsonDaTela() {
        // A tela grava as marcações como objeto dentro do JSON de critérios
        let c = Criterios(json: ["regioes": ["Uberlândia": ["Shopping Park": "evitar"]]])
        XCTAssertEqual(Regioes.marcacoes(c, cidade: "Uberlandia"), ["shopping park": "evitar"])
    }

    func testCorridaParaOutraCidadeNaoTrocaACidade() {
        XCTAssertEqual(Regioes.cidadeDaMaioria(["Uberlandia", "Uberlândia", "Araguari"]), "Uberlândia")
        XCTAssertEqual(Regioes.cidadeDaMaioria(["Uberlândia", "Araguari"]), "Araguari")
        XCTAssertNil(Regioes.cidadeDaMaioria([]))
        XCTAssertEqual(Regioes.cidadeDoEndereco("Rua A, Tibery, Uberlândia"), "Uberlândia")
        XCTAssertNil(Regioes.cidadeDoEndereco("Rua A, 123"))
    }

    func testBairrosDoMapa() {
        XCTAssertEqual(Regioes.limparNomes(["Tibery", "Brasil", "Uberlândia", "tibery ", " Água Limpa", "", "AB"], cidade: cid),
                       ["Água Limpa", "Brasil", "Tibery"])
    }

    func testArmazemContaBairrosEMontaALista() throws {
        let pasta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        let arm = Armazem(pasta: pasta)
        arm.aprenderCidade("Rua A, Tibery, Uberlândia", "Rua B, Centro, Uberlândia", "Rua C, Centro, Araguari")
        XCTAssertEqual(arm.cidade, "Uberlândia")
        arm.registrarVistos(cidade: "Uberlândia", "Rua A, Tibery, Uberlândia", "Rua B, Bairro Tibery, Uberlândia", "Rua C, Centro, Uberlândia")
        arm.salvarBairrosDoMapa(cidade: "Uberlândia", ["Centro", "Morumbi"])
        let j = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(arm.bairrosVistosJson().utf8)) as? [String: Any])
        let b = try XCTUnwrap(j["bairros"] as? [[String: Any]])
        XCTAssertEqual(b.map { $0["nome"] as? String }, ["Tibery", "Centro", "Morumbi"])
        XCTAssertEqual(b.first?["n"] as? Int, 2)
        XCTAssertFalse(arm.precisaBaixarBairros(cidade: "Uberlandia"))
    }
}
