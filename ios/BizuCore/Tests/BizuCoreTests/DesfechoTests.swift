import XCTest
@testable import BizuCore

/// Mesmos casos do DesfechoTest.kt (textos reais da Uber, sem nomes) + o acompanhamento do iPhone.
final class DesfechoTests: XCTestCase {
    let min: Int64 = 60_000
    func hora(_ hhmm: String) -> Int64 { let p = hhmm.split(separator: ":"); return Int64(p[0])! * 60 * min + Int64(p[1])! * min }
    func l(_ hhmm: String, _ valor: Double, _ m: Int, _ status: String = "aceita", _ final: Double? = nil) -> Desfecho.Linha {
        Desfecho.Linha(hora(hhmm), valor, m, status, final)
    }

    func testLeAUltimaViagem() {
        XCTAssertEqual(Desfecho.ultimaViagem("Última viagem de Uber X R$ 6,42   1 ponto Página inicial")!, 6.42, accuracy: 0.001)
        XCTAssertNil(Desfecho.ultimaViagem("Próxima viagem: +R$ 1,50 Preço dinâmico mínimo"))
        XCTAssertEqual(Desfecho.ultimaViagem("Última viagem de Uber X R$\u{00A0}8,17   2 pontos")!, 8.17, accuracy: 0.001)
    }

    func testTelasDeCancelarEDeViagem() {
        let cancelar = "Fulana 4,81 • UberX • R$1,50 Verificado Aconteceu alguma coisa? Aceitei por engano Quer cancelar a viagem?"
        XCTAssertTrue(Desfecho.cancelando(cancelar))
        XCTAssertTrue(Desfecho.viagemEmAndamento("Fulana 4,81 • UberX • R$1,50 Verificado"))
        XCTAssertFalse(Desfecho.telaInicial(cancelar))
        XCTAssertTrue(Desfecho.telaInicial("Página inicial   Uber Pro Azul  Pesquisar locais"))
        XCTAssertFalse(Desfecho.viagemEmAndamento("UberX R$ 7,90 4,93 (154) 3 min (2.0 km) Rua A 10 minutos (5.9 km) Rua B Tenho interesse"))
    }

    func testValorPagoDiferenteVaiParaAUltimaAceita() {
        let linhas = [l("19:19", 7.76, 17), l("19:35", 11.21, 22), l("19:41", 8.14, 20, "aceita", 8.14), l("20:03", 13.40, 20)]
        XCTAssertEqual(Desfecho.quemTerminou(linhas, 7.43, novo: true, agora: hora("20:34"))?.momento, hora("20:03"))
        XCTAssertNil(Desfecho.quemTerminou(linhas, 7.43, novo: false, agora: hora("20:34")))
    }

    func testMesmoValorAchaACorridaCerta() {
        let linhas = [l("21:02", 6.42, 12), l("21:12", 7.92, 5, "cancelada")]
        XCTAssertEqual(Desfecho.quemTerminou(linhas, 6.42, novo: true, agora: hora("21:13"))?.momento, hora("21:02"))
    }

    func testRecusadaSoViraCorridaSemOToque() {
        let linhas = [l("21:00", 6.42, 8, "recusada")]
        XCTAssertNil(Desfecho.quemTerminou(linhas, 6.42, novo: false, agora: hora("21:20")))
        // No iPhone não há o toque: o mesmo valor pago é a prova de que aceitou
        XCTAssertEqual(Desfecho.quemTerminou(linhas, 6.42, novo: false, agora: hora("21:20"), semToque: true)?.momento, hora("21:00"))
    }

    func testCancelamentoPegaAAceitaMaisRecente() {
        XCTAssertEqual(Desfecho.quemCancelou([l("21:02", 6.42, 12), l("21:12", 7.92, 5)], agora: hora("21:13"))?.momento, hora("21:12"))
    }

    // ===== Acompanhamento (iPhone: só o texto da tela) =====
    func testOfertaNovaRecusaAAnterior() {
        let a = Acompanhamento()
        XCTAssertEqual(a.novaOferta(momento: 1, agora: 0), [])
        XCTAssertEqual(a.novaOferta(momento: 2, agora: 5_000), [.init(1, "recusada")])
    }

    func testTelaDaViagemMarcaAceita() {
        let a = Acompanhamento()
        _ = a.novaOferta(momento: 1, agora: 0)
        // Enquanto a oferta está na tela, nada muda
        XCTAssertEqual(a.tela("UberX R$ 7,90 Aceitar", temOferta: true, historico: { "" }, agora: 40_000), [])
        XCTAssertEqual(a.tela("Fulana 4,81 • UberX • Verificado", temOferta: false, historico: { "" }, agora: 41_000), [.init(1, "aceita")])
    }

    func testVoltarParaATelaInicialRecusa() {
        let a = Acompanhamento()
        _ = a.novaOferta(momento: 1, agora: 0)
        XCTAssertEqual(a.tela("Página inicial", temOferta: false, historico: { "" }, agora: 1_000), [])
        XCTAssertEqual(a.tela("Página inicial", temOferta: false, historico: { "" }, agora: 2_000), [])
        XCTAssertEqual(a.tela("Página inicial", temOferta: false, historico: { "" }, agora: 3_000), [.init(1, "recusada")])
    }

    func testIndoBuscarDepoisDeUmMinutoAindaContaComoAceita() {
        let a = Acompanhamento()
        _ = a.novaOferta(momento: 1, agora: 0)
        XCTAssertEqual(a.tela("Mapa 3 min", temOferta: false, historico: { "" }, agora: 60_000), [])
        XCTAssertEqual(a.tela("Buscando Catia 4 min até o embarque", temOferta: false, historico: { "" }, agora: 90_000), [.init(1, "aceita")])
    }

    func testOfertaNoMeioDaViagemNaoViraAceitaPelaTelaDaViagem() {
        let a = Acompanhamento()
        XCTAssertEqual(a.tela("Concluir viagem", temOferta: false, historico: { "" }, agora: 0), [])
        _ = a.novaOferta(momento: 1, agora: 5_000)
        XCTAssertEqual(a.tela("Concluir viagem", temOferta: false, historico: { "" }, agora: 20_000), [])
    }

    func testValorPagoDiferenteAchaAOfertaSemDesfecho() {
        let linhas = [l("21:00", 10.00, 8, "recusada"), l("21:20", 12.00, 10, "")]
        XCTAssertEqual(Desfecho.quemTerminou(linhas, 13.10, novo: true, agora: hora("21:45"), semToque: true)?.momento, hora("21:20"))
        XCTAssertNil(Desfecho.quemTerminou(linhas, 30.00, novo: true, agora: hora("21:45"), semToque: true))
    }

    func testUltimaViagemGravaOValorPago() {
        let a = Acompanhamento()
        let ofertou = hora("21:00")
        let hist = "\(ofertou);6.42;3.1;8;BOA;uber;recusada\n"
        // A 1ª leitura só anota o valor que está na tela (pode ser de uma viagem antiga)
        XCTAssertEqual(a.tela("Última viagem de Uber X R$ 5,00", temOferta: false, historico: { hist }, agora: hora("21:10")), [])
        XCTAssertEqual(a.tela("Última viagem de Uber X R$ 6,42", temOferta: false, historico: { hist }, agora: hora("21:15")),
                       [.init(ofertou, "aceita", 6.42)])
    }

    func testMotoristaCancelou() {
        let a = Acompanhamento()
        let ofertou = hora("21:00")
        let hist = "\(ofertou);7.92;1.4;5;BOA;uber;aceita\n"
        XCTAssertEqual(a.tela("Quer cancelar a viagem?", temOferta: false, historico: { hist }, agora: hora("21:02")), [])
        XCTAssertEqual(a.tela("Página inicial", temOferta: false, historico: { hist }, agora: hora("21:02") + 20_000), [.init(ofertou, "cancelada")])
    }

    func testArmazemGravaOValorPago() throws {
        let pasta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        let arm = Armazem(pasta: pasta)
        let m = arm.registrar(valor: 13.4, km: 10.2, min: 20, veredito: "RUIM", app: "uber")
        arm.marcar(momento: m, status: "aceita", valorFinal: 7.43)
        XCTAssertEqual(arm.historico().trimmingCharacters(in: .newlines), "\(m);13.4;10.2;20;RUIM;uber;aceita;7.43")
    }

    func testCancelamentoNaUberENo99() {
        XCTAssertTrue(Desfecho.cancelando("Por que você está cancelando? Passageiro não apareceu"))
        XCTAssertTrue(Desfecho.cancelando("Tem certeza que deseja cancelar a corrida?"))
        XCTAssertFalse(Desfecho.cancelando("Cancelar corrida Ligar para o passageiro"))
        XCTAssertTrue(Desfecho.canceladaPeloPassageiro("Corrida cancelada pelo passageiro"))
        XCTAssertTrue(Desfecho.canceladaPeloPassageiro("Você cancelou a viagem"))
        XCTAssertFalse(Desfecho.canceladaPeloPassageiro("Taxa de cancelamento"))
    }

    func testCanceladaComTaxaContinuaCancelada() {
        let l = Desfecho.Linha(1_000, 7.92, 5, "cancelada")
        let t = Desfecho.quemTerminou([l], 3.5, novo: true, agora: 1_000 + 600_000, semToque: true)
        XCTAssertEqual(t?.momento, 1_000)
        XCTAssertEqual(t.map(Desfecho.statusAoTerminar), "cancelada")
        XCTAssertNil(Desfecho.quemTerminou([l], 0, novo: true, agora: 1_000 + 600_000))
    }

    func testVoltouParaInicioCedoDemaisEhCancelada() {
        let l = Desfecho.Linha(0, 15, 20)
        XCTAssertEqual(Desfecho.voltouCedo([l], inicialDesde: 240_000, agora: 270_000)?.momento, 0)
        XCTAssertNil(Desfecho.voltouCedo([l], inicialDesde: 240_000, agora: 250_000))
        XCTAssertNil(Desfecho.voltouCedo([l], inicialDesde: 1_080_000, agora: 1_140_000))
    }

    func testHistoricoRecenteLeSoOFimSemLinhaCortada() throws {
        let pasta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        let arm = Armazem(pasta: pasta)
        for i in 0..<500 { arm.registrar(valor: Double(i), km: 1, min: 1, veredito: "BOA", app: "uber") }
        let tudo = arm.historico(), fim = arm.historicoRecente(bytes: 2_000)
        XCTAssertLessThanOrEqual(fim.utf8.count, 2_000)
        XCTAssertTrue(tudo.hasSuffix(fim))
        let linhas = fim.split(separator: "\n")
        XCTAssertGreaterThan(linhas.count, 10)
        XCTAssertTrue(linhas.allSatisfy { $0.split(separator: ";").count == 6 })   // nenhuma linha pela metade
        XCTAssertEqual(arm.historicoRecente(bytes: 10_000_000), tudo)
    }
}
