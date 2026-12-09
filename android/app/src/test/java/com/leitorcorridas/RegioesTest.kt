package com.leitorcorridas

import org.junit.Assert.*
import org.junit.Test

/** Endereços no formato real da Uber/99 (01/12, Uberlândia). */
class RegioesTest {
    private val cid = "Uberlândia"

    @Test fun bairroDoEndereco() {
        assertEquals("Shopping Park", Regioes.bairro("Av. Lidormira Borges do Nascimento, 2005, Shopping Park, Uberlândia", cid))
        assertEquals("Cidade Jardim", Regioes.bairro("Rua Vitória Régia, Cidade Jardim, Uberlândia", cid))
        assertEquals("Tibery", Regioes.bairro("R. Haia, S/N, Bairro Tibery, Uberlândia", cid))
        assertEquals("Umuarama", Regioes.bairro("UFU - Campus Umuarama, Umuarama, Uberlândia", cid))
        assertEquals("Mansour", Regioes.bairro("Av. Americo Attie, Mansour, Uberlandia", cid)) // sem acento
        // 99 (sem a cidade no fim) e "1111 - Tibery"
        assertEquals("Centro", Regioes.bairro("Avenida das Flores, 400, Centro", cid))
        assertEquals("Tibery", Regioes.bairro("Pátio Sabiá, Avenida Anselmo Alves dos Santos, 1111 - Tibery", cid))
    }

    @Test fun semBairroNaoChuta() {
        assertNull(Regioes.bairro("Avenida Carlos Gomes, Uberlândia", cid))
        assertNull(Regioes.bairro("Av. Governador Rondon Pacheco, Uberlândia", cid))
        assertNull(Regioes.bairro("Rua do Poeta, 123", cid)) // número não é bairro
        assertNull(Regioes.bairro(null, cid))
    }

    @Test fun nomesIguaisDeJeitosDiferentes() {
        assertEquals(Regioes.normalizar("Bairro Tibery"), Regioes.normalizar("tibery"))
        assertEquals(Regioes.normalizar("Jardim Patrícia"), Regioes.normalizar("JARDIM PATRICIA"))
    }

    private val oferta = OfferParser.parse("UberX R$ 15,66 4,91 (965) 8 min (3.5 km) Rua Vitória Régia, Cidade Jardim, Uberlândia " +
        "16 minutos (8.9 km) Av. Lidormira Borges do Nascimento, 2005, Shopping Park, Uberlândia Aceitar")!!
    private val marcas = mapOf("shopping park" to "evitar", "cidade jardim" to "preferir")

    @Test fun destinoEvitado() {
        val r = Regioes.verificar(Criterios(), marcas, cid, oferta)
        assertEquals(listOf(AlertaRegiao("evitar", "destino", "Shopping Park")), r)
    }

    @Test fun escolheDestinoEmbarqueOuOsDois() {
        assertEquals(listOf(AlertaRegiao("preferir", "embarque", "Cidade Jardim")),
            Regioes.verificar(Criterios(regiaoOnde = "embarque"), marcas, cid, oferta))
        // Os dois: o evitado vem primeiro
        assertEquals(listOf("evitar", "preferir"), Regioes.verificar(Criterios(regiaoOnde = "ambos"), marcas, cid, oferta).map { it.tipo })
        assertTrue(Regioes.verificar(Criterios(regiaoAtiva = false), marcas, cid, oferta).isEmpty())
    }

    @Test fun regiaoNaoMudaOVeredito() {
        // O aviso é à parte: a avaliação continua a mesma
        val a = RideEvaluator.avaliar(oferta, Criterios())
        assertEquals(RideEvaluator.avaliar(oferta, Criterios(regioes = """{"Uberlândia":{"Shopping Park":"evitar"}}""")).veredito, a.veredito)
    }

    @Test fun vozAvisaARegiao() {
        val a = RideEvaluator.avaliar(oferta, Criterios())
        val f = FraseVoz.montar(oferta, a, Criterios(), listOf(AlertaRegiao("evitar", "destino", "Shopping Park")))
        assertTrue(f, f.contains("Destino em região que você evita:"))
    }

    @Test fun historicoGuardaOsBairros() {
        assertEquals(";;;UberX;8.9;16;0.0;Shopping Park;Cidade Jardim",
            Historico.extra(oferta, "Shopping Park", "Cidade Jardim"))
    }

    @Test fun corridaParaOutraCidadeNaoTrocaACidade() {
        assertEquals("Uberlândia", Regioes.cidadeDaMaioria(listOf("Uberlandia", "Uberlândia", "Araguari")))
        assertEquals("Araguari", Regioes.cidadeDaMaioria(listOf("Uberlândia", "Araguari", "Araguari")))
        assertEquals("Araguari", Regioes.cidadeDaMaioria(listOf("Uberlândia", "Araguari"))) // empate: a mais recente
        assertNull(Regioes.cidadeDaMaioria(emptyList()))
    }

    @Test fun bairrosDoMapa() {
        assertEquals(listOf("Água Limpa", "Brasil", "Tibery"),
            Regioes.limparNomes(listOf("Tibery", "Brasil", "Uberlândia", "tibery ", " Água Limpa", "", "AB"), cid))
    }
}
