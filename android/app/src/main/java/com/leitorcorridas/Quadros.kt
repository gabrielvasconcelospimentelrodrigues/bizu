package com.leitorcorridas

import android.graphics.Rect
import android.view.View
import kotlin.math.abs

/** De qual app é a oferta lida na imagem (na gravação de tela o Android não diz). Igual ao iPhone. */
object QualApp {
    private val RE_99 = Regex("""Pgto|Aceitar por|corridas""", RegexOption.IGNORE_CASE)
    fun daOferta(texto: String) =
        if (RE_99.containsMatchIn(texto)) RideReaderService.PACOTE_99 else RideReaderService.PACOTE_UBER
}

/**
 * A mesma oferta é lida a cada segundo e, às vezes, um quadro sai mal lido. Regras iguais às do iPhone:
 *  - mesmo valor enquanto ela está na tela (ou até 30 s depois) = a mesma oferta;
 *  - outro valor com uma oferta na tela só vale quando aparece em 2 quadros seguidos.
 */
class FiltroQuadros {
    private var ultimo: Double? = null
    private var vistoEm = 0L
    private var candidato: Double? = null

    fun nova(valor: Double, agora: Long): Boolean {
        val u = ultimo
        if (u != null && abs(u - valor) < 0.01 && agora - vistoEm < 30_000L) { vistoEm = agora; candidato = null; return false }
        if (u != null && agora - vistoEm < 3_000L) {
            val c = candidato
            if (c == null || abs(c - valor) >= 0.01) { candidato = valor; return false }
        }
        ultimo = valor; vistoEm = agora; candidato = null
        return true
    }
}

/** Pedaço de texto reconhecido na imagem, com a posição. */
data class Pedaco(val texto: String, val meioY: Int, val x: Int)

object OrdemLeitura {
    /** Junta de cima para baixo e da esquerda para a direita; mesma linha = até 1,2% da altura (igual ao iPhone). */
    fun juntar(pedacos: List<Pedaco>, altura: Int): String {
        val folga = altura * 0.012
        val linhas = mutableListOf<MutableList<Pedaco>>()
        for (p in pedacos.sortedBy { it.meioY }) {
            val l = linhas.lastOrNull()
            if (l != null && p.meioY - l.first().meioY < folga) l.add(p) else linhas.add(mutableListOf(p))
        }
        return linhas.joinToString(" ") { l -> l.sortedBy { it.x }.joinToString(" ") { it.texto.replace('\n', ' ') } }
    }
}

/**
 * Lembra onde a janela do Bizu está, e por 2 s onde estava: um quadro gravado um instante antes de ela
 * fechar ainda a mostra, e o Bizu não pode ler o próprio cartão como se fosse uma oferta.
 */
class RastroJanela {
    private var ultima: Rect? = null
    private var fechouEm = 0L

    private fun area(v: View): Rect? {
        if (v.width == 0 || v.height == 0) return null
        val p = IntArray(2).also(v::getLocationOnScreen)
        return Rect(p[0], p[1], p[0] + v.width, p[1] + v.height)
    }
    fun fechou(v: View) { ultima = area(v); fechouEm = System.currentTimeMillis() }
    fun limites(v: View?): List<Rect> = listOfNotNull(
        v?.let(::area), ultima?.takeIf { System.currentTimeMillis() - fechouEm < 2_000L })
}
