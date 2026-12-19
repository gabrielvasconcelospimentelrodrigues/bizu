package com.leitorcorridas

/**
 * Extrai os dados de uma oferta de corrida a partir do texto lido da tela.
 *
 * Exemplo de texto típico do cartão de oferta (Uber / 99):
 *   "UberX  R$ 14,90  4 min (1,3 km) de distância  Viagem: 18 min (9,7 km)"
 *
 * O layout dos apps muda com frequência: ajuste os regex aqui quando
 * a Uber/99 mudarem o texto do cartão.
 */
data class RideOffer(
    val valor: Double,          // R$
    val kmBusca: Double,        // até o passageiro
    val minBusca: Int,
    val kmViagem: Double,       // com o passageiro
    val minViagem: Int,
    val nota: Double? = null,   // nota do passageiro, se aparecer
    val paradas: Int = 0,       // paradas no meio da viagem
    val passageiroNovo: Boolean = false,
    val embarque: String? = null, // endereço de embarque, se aparecer
    val destino: String? = null,  // endereço de destino, se aparecer
    val categoria: String? = null, // UberX, Comfort, Black... / Pop, Negocia... (null = não apareceu)
    val adicional: Double = 0.0,   // dinâmico/prioridade já incluído no valor ("+R$ 2,01 incluída")
) {
    val kmTotal get() = kmBusca + kmViagem
    val minTotal get() = minBusca + minViagem
}

object OfferParser {

    // "R$ 14,90" / "R$14.90" / "R$ 1.234,56"
    // "+R$ 6,75" não é o valor: são as bolhas de preço dinâmico do mapa da Uber (ficam na tela junto com a oferta)
    // e os adicionais ("+R$ 2,01 incluída").
    // Com o valor tapado ou cortado sobra "R$ 5 min (2 km)" ou "Est. de R$1,72/km": tempo, distância e R$/km não são o valor.
    private val reValor = Regex("""(?<!\+\s{0,2})R\$\s*([\d.]+,\d{2}(?!\s*/\s*km)|\d+(?:[.,]\d{1,2})?(?![.,]?\d|\s*(?:min|km|m\b|h\b|/\s*km)))""")

    // "4 min (1,3 km)", "11 minutos (4.2 km)", "1 h 05 min (32,1 km)" ou "4 min (506 m)"
    private val reTempoDist = Regex(
        """(?:(\d+)\s*h\s*)?(\d+)\s*min(?:uto)?s?\s*\(\s*([\d.,]+)\s*(km|m)\s*\)""",
        RegexOption.IGNORE_CASE
    )

    // Uber (Radar de Viagens): "4,98 (197)" = nota (nº de avaliações), sem estrela.
    private val reNotaAvaliacoes = Regex("""(?<![\d.,])([1-5][.,]\d{2})\s*\(\d+\)""")

    // 99: "4,90 • 68 corridas" (a estrela é imagem, não vem no texto).
    private val reNotaCorridas = Regex(
        """(?<![\d.,])([1-5][.,]\d{1,2})\s*[•·]?\s*\d+\s*corridas""", RegexOption.IGNORE_CASE
    )

    // "4,93 ★" ou "★ 4,93"
    // A nota não pode ser pedaço de outro número (ex.: o "4,90" de "R$ 14,90 ★ 4,93").
    private val reNotaDepois = Regex("""★\s*([1-5][.,]\d{1,2})(?![\d])""")
    private val reNotaAntes = Regex("""(?<![\d.,])([1-5][.,]\d{1,2})\s*★""")

    // "1 parada", "1 parada(s)", "2 paradas"
    private val reParadas = Regex("""(\d+)\s*parada""", RegexOption.IGNORE_CASE)

    // Só marca passageiro novo quando o app diz isso com todas as letras.
    private val reNovo = Regex(
        """novo\s+(usu[aá]rio|passageiro)|passageiro\s+(é\s+)?novo|novo\s+n[oa]\s+(app|99|uber)|sem\s+avalia|nenhuma\s+avalia|primeira\s+(viagem|corrida)|1[ªa]\s+(viagem|corrida)""", RegexOption.IGNORE_CASE
    )

    fun parse(texto: String): RideOffer? {
        val t = texto.replace(' ', ' ')

        val achouValor = reValor.find(t) ?: return null
        val valor = numeroBr(achouValor.groupValues[1]) ?: return null

        // Números quebrados pelo OCR (ex.: "(, km)", "(1.2.5 km)") são descartados, nunca derrubam o app.
        val achados = reTempoDist.findAll(t).filter { m ->
            m.groupValues[2].toIntOrNull() != null && numeroBr(m.groupValues[3]) != null
        }.toList()
        val pares = achados.map { m ->
            val h = m.groupValues[1].toIntOrNull() ?: 0
            val min = m.groupValues[2].toInt()
            val dist = numeroBr(m.groupValues[3])!!
            val km = if (m.groupValues[4].equals("m", ignoreCase = true)) dist / 1000 else dist
            (h * 60 + min) to km
        }

        if (pares.isEmpty()) return null

        // Endereço = texto logo depois de cada "X min (Y km)", até o próximo marcador.
        fun endereco(i: Int): String? {
            val inicio = achados.getOrNull(i)?.range?.last?.plus(1) ?: return null
            val fim = achados.getOrNull(i + 1)?.range?.first ?: t.length
            return limparEndereco(t.substring(inicio, fim))
        }
        val (embarque, destino) = if (achados.size >= 2) endereco(0) to endereco(1) else null to endereco(0)

        // Normalmente: 1º par = busca, 2º par = viagem.
        // Se só houver um par, tratamos como viagem (busca = 0).
        val (busca, viagem) = if (pares.size >= 2) pares[0] to pares[1] else (0 to 0.0) to pares[0]
        // "1 min (0 km) Aceitar": cartão da Uber sumindo pela metade, não é uma oferta nova.
        if (viagem.second <= 0.0) return null

        val nota = (reNotaDepois.find(t) ?: reNotaAntes.find(t) ?: reNotaAvaliacoes.find(t) ?: reNotaCorridas.find(t))
            ?.groupValues?.get(1)?.replace(',', '.')?.toDoubleOrNull()

        return RideOffer(
            valor = valor,
            kmBusca = busca.second, minBusca = busca.first,
            kmViagem = viagem.second, minViagem = viagem.first,
            nota = nota,
            paradas = reParadas.findAll(t).sumOf { it.groupValues[1].toIntOrNull()?.coerceAtMost(9) ?: 0 },
            passageiroNovo = reNovo.containsMatchIn(t),
            embarque = embarque,
            destino = destino,
            categoria = categoria(t.substring(0, achouValor.range.first)) ?: categoria(t),
            adicional = reAdicional.findAll(t).sumOf { numeroBr(it.groupValues[1]) ?: 0.0 } +
                (reDinamica99.find(t)?.groupValues?.get(1)?.let(::numeroBr) ?: 0.0),
        )
    }

    // Categoria: o nome que vem antes do valor ("UberX Exclusivo R$ 11,21", "Negocia Pgto. no app R$7,56").
    // Priority é UberX com busca prioritária (o adicional vem separado): conta como UberX.
    private val reCategoria = Regex(
        """\b(Uber\s?X|UberXL|Comfort|Black|Priority|Flash|Moto|Envios|Pop|Negocia|T[áa]xi|Entrega)\b""", RegexOption.IGNORE_CASE
    )
    internal fun categoria(t: String): String? {
        val nome = reCategoria.findAll(t).lastOrNull()?.value ?: return null
        val n = nome.lowercase().replace(" ", "")
        return when {
            n == "uberx" || n == "priority" -> "UberX"
            n == "uberxl" -> "UberXL"
            n.startsWith("t") -> "Táxi"
            else -> nome.replaceFirstChar { it.uppercase() }.let { if (it.equals("pop", true)) "Pop" else it }
        }
    }
    // "+R$ 2,01 incluída para retirada prioritária", "+R$ 4,75 incluído" (Uber)
    private val reAdicional = Regex("""\+\s?R\$\s*([\d.]+,\d{2}|\d+)\s*inclu""", RegexOption.IGNORE_CASE)
    // 99: "R$2,66 Tarifa base dinâmica"
    private val reDinamica99 = Regex("""R\$\s*([\d.]+,\d{2})\s*Tarifa base din""", RegexOption.IGNORE_CASE)

    // Onde o endereço termina: botões e avisos que vêm depois dele no cartão.
    private val reFimEndereco = Regex(
        """\s*(\d+\s*parada|Aceitar|Tenho interesse|Viagem longa|Confirmar|Selecionar|Recusar|R\$)""",
        RegexOption.IGNORE_CASE
    )

    internal fun limparEndereco(trecho: String): String? {
        val corte = reFimEndereco.find(trecho)?.range?.first ?: trecho.length
        val e = trecho.substring(0, corte)
            .replace(Regex("""^\s*(de distância|Viagem:?)\s*""", RegexOption.IGNORE_CASE), "")
            .trim().trim(',', '-', '•', ' ')
        return e.takeIf { it.length >= 5 }?.take(120)
    }

    /** Converte "1.234,56" / "14,90" / "14.90" em Double; null se o texto não for um número. */
    internal fun numeroBr(s: String): Double? {
        val limpo = if (s.contains(',')) s.replace(".", "").replace(',', '.') else s
        return limpo.toDoubleOrNull()
    }
}
