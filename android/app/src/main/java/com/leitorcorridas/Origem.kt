package com.leitorcorridas

import android.content.Context
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener

/**
 * De onde a instalação veio (Google Play Install Referrer). O link do parceiro na Play Store leva
 * "referrer=utm_source=parceiro&utm_campaign=SLUG&cupom=CUPOM"; o app guarda e o cadastro aplica o cupom.
 * Lê uma vez só, no primeiro uso. Não é a única fonte da atribuição: o cupom digitado e o link do site valem igual.
 */
object Origem {
    private const val PREFS = "origem"

    fun lida(ctx: Context): String = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("referrer", "") ?: ""

    fun ler(ctx: Context, chegou: (String) -> Unit) {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (p.getBoolean("consultado", false)) return
        val cliente = try { InstallReferrerClient.newBuilder(ctx.applicationContext).build() } catch (e: Exception) { return }
        try {
            cliente.startConnection(object : InstallReferrerStateListener {
                override fun onInstallReferrerSetupFinished(codigo: Int) {
                    try {
                        if (codigo == InstallReferrerClient.InstallReferrerResponse.OK) {
                            val ref = cliente.installReferrer.installReferrer ?: ""
                            p.edit().putString("referrer", ref).putBoolean("consultado", true).apply()
                            if (ref.contains("cupom=")) chegou(ref)
                        } else if (codigo == InstallReferrerClient.InstallReferrerResponse.FEATURE_NOT_SUPPORTED) {
                            p.edit().putBoolean("consultado", true).apply()
                        }
                    } catch (e: Exception) {
                    } finally {
                        try { cliente.endConnection() } catch (e: Exception) {}
                    }
                }
                override fun onInstallReferrerServiceDisconnected() {}
            })
        } catch (e: Exception) {}
    }
}
