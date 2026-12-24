package com.leitorcorridas

import android.app.Activity
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams

/**
 * Assinatura pelo Google Play Billing.
 *
 * Como criar no Play Console (Monetizar → Produtos → Assinaturas):
 *  - Produto: [PRODUTO]
 *  - Planos base: "mensal", "semestral" e "anual". Os valores ficam só no Play Console (o app mostra o que a loja devolver);
 *    a tabela de referência é public.planos (supabase/schema.sql).
 *  - Ofertas de teste grátis em cada plano base, com a tag: "teste7" (7 dias, para todo mundo novo)
 *    e, para cupom/campanha, "teste30" (30 dias, elegibilidade definida pelo desenvolvedor)
 *
 * A interface (assinatura.js) chama Ponte.iniciarAssinatura / restaurarCompra e recebe a resposta em
 * window.bizuAssinaturaResultado(estado, plano, tokenDaCompra). Estados: "ok", "cancelado", "erro", "restaurada", "nenhuma".
 *
 * IMPORTANTE: a confirmação aqui é só no aparelho. Para valer de verdade (e para os painéis), o servidor
 * precisa validar o token da compra na Google Play Developer API e escutar as notificações (RTDN).
 */
object Assinaturas : PurchasesUpdatedListener {

    const val PRODUTO = "bizu_assinatura"
    val PLANOS = listOf("mensal", "semestral", "anual")

    private var client: BillingClient? = null
    private var resposta: ((String, String, String) -> Unit)? = null
    private var planoPedido = "mensal"

    /** Conecta (ou reaproveita a conexão) e roda [pronto]; se não der, responde "erro". */
    private fun conectar(act: Activity, falhou: () -> Unit = { resposta?.invoke("erro", "", "") }, pronto: (BillingClient) -> Unit) {
        val atual = client
        if (atual != null && atual.isReady) { pronto(atual); return }
        val novo = BillingClient.newBuilder(act.applicationContext)
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build()
        client = novo
        novo.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(r: BillingResult) {
                if (r.responseCode == BillingClient.BillingResponseCode.OK) pronto(novo) else falhou()
            }
            override fun onBillingServiceDisconnected() { /* reconecta na próxima chamada */ }
        })
    }

    /** Abre a tela de pagamento do Google Play para o plano ("mensal" ou "anual") e o teste de [dias] dias. */
    fun iniciar(act: Activity, plano: String, dias: Int, aoResponder: (String, String, String) -> Unit) {
        resposta = aoResponder
        planoPedido = if (plano in PLANOS) plano else "mensal"
        conectar(act) { c ->
            val produto = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(PRODUTO).setProductType(BillingClient.ProductType.SUBS).build()
            // Billing 8: o resultado vem num QueryProductDetailsResult (lista + produtos não encontrados)
            c.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(listOf(produto)).build()) { r, res ->
                val detalhes = res.productDetailsList.firstOrNull()
                val oferta = detalhes?.let { escolherOferta(it, planoPedido, dias) }
                if (r.responseCode != BillingClient.BillingResponseCode.OK || detalhes == null || oferta == null) {
                    resposta?.invoke("erro", "", "")
                    return@queryProductDetailsAsync
                }
                val params = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(
                    BillingFlowParams.ProductDetailsParams.newBuilder()
                        .setProductDetails(detalhes).setOfferToken(oferta.offerToken).build()
                )).build()
                act.runOnUiThread { c.launchBillingFlow(act, params) }
            }
        }
    }

    /**
     * Preço de cada plano como a Google Play vai cobrar (JSON: {"mensal":{"valor":19.9,"texto":"R$ 19,90"},...}).
     * Plano que ainda não existe na loja não aparece. Sem conexão: {}.
     */
    fun precos(act: Activity, aoTer: (String) -> Unit) {
        conectar(act, falhou = { aoTer("{}") }) { c ->
            val produto = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(PRODUTO).setProductType(BillingClient.ProductType.SUBS).build()
            c.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(listOf(produto)).build()) { _, res ->
                val o = org.json.JSONObject()
                res.productDetailsList.firstOrNull()?.subscriptionOfferDetails.orEmpty()
                    .filter { it.offerId == null && it.basePlanId in PLANOS }   // o plano base, sem o teste grátis
                    .forEach { b ->
                        val fase = b.pricingPhases.pricingPhaseList.lastOrNull() ?: return@forEach
                        o.put(b.basePlanId, org.json.JSONObject().put("valor", fase.priceAmountMicros / 1_000_000.0).put("texto", fase.formattedPrice))
                    }
                aoTer(o.toString())
            }
        }
    }

    /** Oferta do plano escolhido: a com a tag "teste<dias>"; se não existir, a de "teste7"; senão a primeira. */
    private fun escolherOferta(d: ProductDetails, plano: String, dias: Int): ProductDetails.SubscriptionOfferDetails? {
        val doPlano = d.subscriptionOfferDetails.orEmpty().filter { it.basePlanId == plano }
        return doPlano.firstOrNull { "teste$dias" in it.offerTags }
            ?: doPlano.firstOrNull { "teste7" in it.offerTags }
            ?: doPlano.firstOrNull()
    }

    /** Resultado da tela de pagamento do Google Play. */
    override fun onPurchasesUpdated(r: BillingResult, compras: MutableList<Purchase>?) {
        when (r.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                val ok = compras.orEmpty().filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }
                if (ok.isEmpty()) { resposta?.invoke("erro", "", ""); return }
                ok.forEach { confirmar(it) }
                resposta?.invoke("ok", planoPedido, ok.first().purchaseToken)
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> resposta?.invoke("cancelado", "", "")
            else -> resposta?.invoke("erro", "", "")
        }
    }

    /** O Google cancela e devolve a cobrança se a compra não for confirmada em 3 dias. */
    private fun confirmar(p: Purchase) {
        if (p.isAcknowledged) return
        client?.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.purchaseToken).build()) { }
    }

    /** "Restaurar compra": vê se a conta Google tem assinatura ativa. */
    fun restaurar(act: Activity, aoResponder: (String, String, String) -> Unit) {
        resposta = aoResponder
        conectar(act) { c ->
            c.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build()) { r, lista ->
                val ativas = lista.filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }
                if (r.responseCode == BillingClient.BillingResponseCode.OK && ativas.isNotEmpty()) {
                    ativas.forEach { confirmar(it) }
                    resposta?.invoke("restaurada", "", ativas.first().purchaseToken)
                } else resposta?.invoke("nenhuma", "", "")
            }
        }
    }
}
