package com.leitorcorridas

import android.accessibilityservice.AccessibilityService
import android.annotation.TargetApi
import android.graphics.Bitmap
import android.os.Build
import android.util.Log
import android.view.Display
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

/**
 * Prints da tela e leitura por imagem (reconhecimento de texto no próprio celular, sem internet).
 *
 * - 99: o app não expõe texto para a acessibilidade, então a oferta é lida por imagem.
 * - Prints das ofertas (histórico): reaproveita o último print do 99 ou tira um na hora (Uber).
 * Precisa do Android 11+ (takeScreenshot).
 */
class LeitorPorImagem(private val servico: AccessibilityService) {

    private val ocr = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private var ocupado = false

    /** Último print completo da tela (o 99 tira um a cada 1,5 s). */
    var ultimoPrint: Bitmap? = null
        private set

    /** Tira um print, recorta a parte de baixo (onde fica o cartão da oferta) e devolve o texto. */
    fun ler(aoLer: (String) -> Unit) = tirarPrint { print ->
        val topo = (print.height * FRACAO_TOPO_IGNORADA).toInt()
        // Ignora o topo da tela (ganhos do dia "R$0,00", mapa e o nosso cartão).
        val baixo = Bitmap.createBitmap(print, 0, topo, print.width, print.height - topo)
        reconhecer(baixo, aoLer)
    }

    /** Tira um print da tela inteira. Não faz nada se outro print estiver em andamento. */
    fun tirarPrint(aoTer: (Bitmap) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || ocupado) return
        ocupado = true
        capturar(aoTer)
    }

    @TargetApi(Build.VERSION_CODES.R)
    private fun capturar(aoTer: (Bitmap) -> Unit) {
        servico.takeScreenshot(Display.DEFAULT_DISPLAY, servico.mainExecutor,
            object : AccessibilityService.TakeScreenshotCallback {
                override fun onSuccess(r: AccessibilityService.ScreenshotResult) {
                    val print = runCatching {
                        val hw = Bitmap.wrapHardwareBuffer(r.hardwareBuffer, r.colorSpace)!!
                        hw.copy(Bitmap.Config.ARGB_8888, false).also { hw.recycle() }
                    }.also { r.hardwareBuffer.close() }.getOrNull()
                    ocupado = false
                    if (print == null) return
                    ultimoPrint?.recycle()
                    ultimoPrint = print
                    aoTer(print)
                }

                override fun onFailure(codigo: Int) {
                    Log.w("LEITOR", "print falhou (código $codigo)")
                    ocupado = false
                }
            })
    }

    private fun reconhecer(bmp: Bitmap, aoLer: (String) -> Unit) {
        ocr.process(InputImage.fromBitmap(bmp, 0))
            .addOnSuccessListener { resultado ->
                // Ordena de cima para baixo para a busca vir antes da viagem.
                val texto = resultado.textBlocks
                    .sortedWith(compareBy({ it.boundingBox?.top ?: 0 }, { it.boundingBox?.left ?: 0 }))
                    .joinToString(" ") { it.text.replace('\n', ' ') }
                aoLer(texto)
            }
            .addOnFailureListener { Log.w("LEITOR", "OCR falhou: $it") }
            .addOnCompleteListener { bmp.recycle() }
    }

    fun fechar() {
        ocr.close()
        ultimoPrint?.recycle()
        ultimoPrint = null
    }

    companion object {
        private const val FRACAO_TOPO_IGNORADA = 0.30
    }
}
