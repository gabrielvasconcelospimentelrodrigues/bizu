package com.leitorcorridas

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.FileProvider
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Diário do leitor: o que foi lido na tela, toques e aceite/recusa. Fica só no celular.
 * Serve para calibrar a leitura depois, mesmo sem o celular no cabo (botão "Enviar diagnóstico").
 * Também vai para o logcat (tag LEITOR), como antes.
 */
object Diagnostico {
    private const val ARQ = "diagnostico.txt"
    private const val MAX_BYTES = 1_000_000L // ~1 MB; ao passar, guarda só a metade mais nova
    private val fila = Executors.newSingleThreadExecutor()
    private val hora = SimpleDateFormat("dd/MM HH:mm:ss", Locale.US)

    fun log(ctx: Context, msg: String) {
        Log.d("LEITOR", msg)
        val linha = "${hora.format(Date())} $msg\n"
        val app = ctx.applicationContext
        fila.execute {
            runCatching {
                val f = File(app.filesDir, ARQ)
                f.appendText(linha)
                if (f.length() > MAX_BYTES) {
                    val t = f.readText()
                    f.writeText(t.substring(t.length / 2).substringAfter('\n'))
                }
            }
        }
    }

    fun limpar(ctx: Context) { File(ctx.filesDir, ARQ).delete() }

    fun tamanhoKb(ctx: Context) = (File(ctx.filesDir, ARQ).takeIf { it.exists() }?.length() ?: 0L) / 1024

    /** Abre o menu Compartilhar com o diário (WhatsApp, e-mail, Drive…). */
    fun compartilhar(a: Activity) {
        val origem = File(a.filesDir, ARQ)
        if (!origem.exists()) return
        val pasta = File(a.cacheDir, "backup/diagnostico").apply { mkdirs() }
        val copia = File(pasta, "leitor-corridas-diagnostico.txt")
        origem.copyTo(copia, overwrite = true)
        val uri = FileProvider.getUriForFile(a, "${a.packageName}.arquivos", copia)
        val envio = Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_SUBJECT, "Diagnóstico do Leitor de Corridas")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        a.startActivity(Intent.createChooser(envio, "Enviar diagnóstico…"))
    }
}
