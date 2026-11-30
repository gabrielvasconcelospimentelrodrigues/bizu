package com.leitorcorridas

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Backup num arquivo só (critérios + histórico + mensagens), salvo onde o motorista escolher
 * pelo menu Compartilhar do Android — por exemplo, o Google Drive. Os prints não entram (pesam muito).
 */
object Backup {
    private const val VERSAO = 1

    fun gerar(ctx: Context): String = JSONObject()
        .put("app", "leitor-corridas").put("versao", VERSAO)
        .put("criadoEm", System.currentTimeMillis())
        .put("criterios", Prefs.paraJson(Prefs.carregar(ctx)))
        .put("historico", Historico.ler(ctx))
        .put("mensagens", JSONArray(Mensagens.carregar(ctx)))
        .toString(2)

    /** Abre o menu Compartilhar com o arquivo de backup (escolha "Drive" para salvar no Google Drive). */
    fun compartilhar(a: Activity) {
        // Subpasta própria: não apaga o diagnóstico que outro app ainda pode estar lendo.
        val pasta = File(a.cacheDir, "backup/copia").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        val dia = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val arq = File(pasta, "leitor-corridas-backup-$dia.json").apply { writeText(gerar(a)) }
        val uri = FileProvider.getUriForFile(a, "${a.packageName}.arquivos", arq)
        val envio = Intent(Intent.ACTION_SEND)
            .setType("application/json")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_SUBJECT, arq.name)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        a.startActivity(Intent.createChooser(envio, "Salvar backup em…"))
    }

    /** Restaura a partir do arquivo escolhido. Devolve a mensagem para mostrar ao motorista. */
    fun restaurar(ctx: Context, uri: Uri): String = runCatching {
        val texto = ctx.contentResolver.openInputStream(uri)!!.bufferedReader().use { it.readText() }
        val j = JSONObject(texto)
        require(j.optString("app") == "leitor-corridas") { "esse arquivo não é um backup do Leitor de Corridas" }
        j.optJSONObject("criterios")?.let { Prefs.salvar(ctx, Prefs.deJson(it)) }
        j.optString("historico", "").takeIf { it.isNotBlank() }?.let { Historico.substituir(ctx, it) }
        j.optJSONArray("mensagens")?.let { a -> Mensagens.salvar(ctx, List(a.length()) { a.getString(it) }) }
        val linhas = j.optString("historico").lines().count { it.isNotBlank() }
        "Backup restaurado: critérios, mensagens e $linhas corridas no histórico"
    }.getOrElse { "Não consegui restaurar: ${it.message}" }
}
