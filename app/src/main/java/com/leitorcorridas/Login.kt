package com.leitorcorridas

import android.app.Activity
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

/**
 * Entrar com a conta Google (Credential Manager). Devolve o ID token, que o app manda para o servidor
 * conferir (POST /v1/login/google). O servidor é quem decide se a pessoa entrou; o aparelho só repassa.
 *
 * Precisa do "ID do cliente da Web" do Google Cloud em res/values/strings.xml (google_client_id), e do
 * "cliente Android" criado no mesmo projeto com o pacote com.leitorcorridas e a impressão digital SHA-1 da chave.
 */
object Login {
    /** [aoResponder] recebe (idToken, erro). erro = "" se deu certo; "cancelado", "sem_config" ou "erro". */
    fun entrarComGoogle(act: Activity, clientId: String, aoResponder: (String, String) -> Unit) {
        if (clientId.isBlank()) { aoResponder("", "sem_config"); return }
        val opcao = GetGoogleIdOption.Builder()
            .setServerClientId(clientId)
            .setFilterByAuthorizedAccounts(false)   // mostra todas as contas Google do aparelho, não só as que já entraram aqui
            .build()
        val pedido = GetCredentialRequest.Builder().addCredentialOption(opcao).build()
        CredentialManager.create(act).getCredentialAsync(
            act, pedido, CancellationSignal(), ContextCompat.getMainExecutor(act),
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) {
                    val c = result.credential
                    if (c is CustomCredential && c.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                        aoResponder(GoogleIdTokenCredential.createFrom(c.data).idToken, "")
                    } else aoResponder("", "erro")
                }
                override fun onError(e: GetCredentialException) {
                    aoResponder("", if (e is GetCredentialCancellationException) "cancelado" else "erro")
                }
            })
    }
}
