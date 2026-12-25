package com.leitorcorridas

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Pede para atualizar quando tem versão nova na Play (atualização dentro do app, da própria Google).
 * Baixa sem sair do Bizu e, quando termina, pergunta se pode reiniciar. Pergunta no máximo uma vez por dia por versão.
 * Versão marcada com prioridade alta (4 ou 5) no envio para a Play: pede a atualização na hora, em tela cheia.
 */
object Atualizacao {
    const val PEDIDO = 7431
    private const val PREFS = "atualizacao"
    private var gerente: AppUpdateManager? = null
    private var ouvinte: InstallStateUpdatedListener? = null
    private var dialogoAberto = false

    fun verificar(act: Activity) {
        val m = gerente ?: AppUpdateManagerFactory.create(act.applicationContext).also { gerente = it }
        m.appUpdateInfo.addOnSuccessListener { info ->
            if (act.isFinishing) return@addOnSuccessListener
            if (info.installStatus() == InstallStatus.DOWNLOADED) { pedirReinicio(act, m); return@addOnSuccessListener }
            // Atualização imediata que ficou pela metade: continua
            if (info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS) {
                runCatching { m.startUpdateFlowForResult(info, act, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build(), PEDIDO) }
                return@addOnSuccessListener
            }
            if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) return@addOnSuccessListener
            val urgente = info.updatePriority() >= 4 && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)
            val p = act.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val chave = "pediu_${info.availableVersionCode()}"
            if (!urgente && System.currentTimeMillis() - p.getLong(chave, 0) < 20 * 3600_000L) return@addOnSuccessListener
            p.edit().putLong(chave, System.currentTimeMillis()).apply()
            if (urgente) {
                runCatching { m.startUpdateFlowForResult(info, act, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build(), PEDIDO) }
            } else if (info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                if (ouvinte == null) ouvinte = InstallStateUpdatedListener { s -> if (s.installStatus() == InstallStatus.DOWNLOADED) pedirReinicio(act, m) }.also { m.registerListener(it) }
                runCatching { m.startUpdateFlowForResult(info, act, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(), PEDIDO) }
            }
        }
    }

    private fun pedirReinicio(act: Activity, m: AppUpdateManager) = act.runOnUiThread {
        if (dialogoAberto || act.isFinishing) return@runOnUiThread
        dialogoAberto = true
        AlertDialog.Builder(act)
            .setTitle("Atualização pronta")
            .setMessage("A versão nova do Bizu já foi baixada. Reinicie para usar as melhorias. Leva só alguns segundos.")
            .setPositiveButton("Reiniciar agora") { _, _ -> m.completeUpdate() }
            .setNegativeButton("Depois", null)
            .setOnDismissListener { dialogoAberto = false }
            .show()
    }
}
