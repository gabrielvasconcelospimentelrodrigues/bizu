package com.leitorcorridas

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import java.io.File
import java.util.concurrent.Executors

/**
 * Prints das ofertas, guardados no próprio celular (pasta privada do app).
 * Cada print tem o mesmo número (momento) da linha do histórico: <momento>.jpg
 */
object Capturas {
    private const val MAXIMO = 300
    private val fila = Executors.newSingleThreadExecutor()

    private fun pasta(ctx: Context) = File(ctx.filesDir, "capturas").apply { mkdirs() }

    /** Reduz para metade e grava em JPEG numa thread separada (não trava o cartão). */
    fun salvar(ctx: Context, momento: Long, print: Bitmap) {
        val menor = runCatching {
            Bitmap.createScaledBitmap(print, print.width / 2, print.height / 2, true)
        }.getOrNull() ?: return
        fila.execute {
            runCatching {
                File(pasta(ctx), "$momento.jpg").outputStream().use { menor.compress(Bitmap.CompressFormat.JPEG, 70, it) }
                menor.recycle()
                apagarAntigos(ctx)
            }.onFailure { Log.w("LEITOR", "não salvou o print: $it") }
        }
    }

    private fun apagarAntigos(ctx: Context) {
        val arquivos = pasta(ctx).listFiles()?.sortedBy { it.name } ?: return
        arquivos.dropLast(MAXIMO).forEach { it.delete() }
    }

    /** Momentos que têm print, separados por vírgula. */
    fun lista(ctx: Context): String =
        pasta(ctx).listFiles()?.joinToString(",") { it.nameWithoutExtension } ?: ""

    /** O print como data URL, para o app mostrar. Vazio se não existir. */
    fun base64(ctx: Context, momento: String): String {
        val f = File(pasta(ctx), "${momento.filter(Char::isDigit)}.jpg")
        if (!f.exists()) return ""
        return "data:image/jpeg;base64," + Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
    }

    fun limpar(ctx: Context) { pasta(ctx).listFiles()?.forEach { it.delete() } }
}

/** Salva a planilha do histórico na pasta Downloads do celular. */
object Exportar {
    fun csv(ctx: Context, nome: String, conteudo: String): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return "Exportar precisa do Android 10 ou mais novo"
        return runCatching {
            val valores = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, nome)
                put(MediaStore.Downloads.MIME_TYPE, "text/csv")
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores)!!
            ctx.contentResolver.openOutputStream(uri)!!.use {
                // BOM: faz o Excel abrir os acentos certinho
                it.write(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()))
                it.write(conteudo.toByteArray())
            }
            "Planilha salva em Downloads: $nome"
        }.getOrElse { "Não consegui salvar: ${it.message}" }
    }
}
