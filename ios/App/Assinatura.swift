import StoreKit
import UIKit

/// Assinatura na App Store (StoreKit 2). A cobrança e o teste grátis de 7 dias são configurados no App Store Connect
/// (grupo "Bizu" com mensal, semestral e anual, e oferta introdutória "grátis por 7 dias"). Quem decide se a pessoa tem acesso
/// é o servidor, que confere a transação assinada pela Apple (POST /v1/assinatura/validar-apple).
enum Assinatura {
    static let produtos = ["mensal": "br.com.bizu.mensal", "semestral": "br.com.bizu.semestral", "anual": "br.com.bizu.anual"]
    static func plano(de id: String) -> String { produtos.first { $0.value == id }?.key ?? "mensal" }

    /// Preço de cada plano como a App Store vai cobrar (JSON igual ao do Android). Plano fora da loja não aparece.
    static func precos() async -> String {
        guard let lista = try? await Product.products(for: Array(produtos.values)) else { return "{}" }
        var o: [String: Any] = [:]
        for p in lista { o[plano(de: p.id)] = ["valor": NSDecimalNumber(decimal: p.price).doubleValue, "texto": p.displayPrice] }
        return (try? JSONSerialization.data(withJSONObject: o)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    }

    /// Compra. Devolve o resultado no formato que o assinatura.js já entende.
    static func comprar(plano: String) async -> (estado: String, plano: String, transacao: String) {
        guard let id = produtos[plano] else { return ("erro", plano, "") }
        do {
            guard let produto = try await Product.products(for: [id]).first else { return ("erro", plano, "") }
            switch try await produto.purchase() {
            case .success(let v):
                guard case .verified(let t) = v else { return ("erro", plano, "") }
                let jws = v.jwsRepresentation
                await t.finish()                       // o servidor recebe a transação assinada e confere de novo
                return ("ok", plano, jws)
            case .userCancelled, .pending: return ("cancelado", plano, "")
            @unknown default: return ("erro", plano, "")
            }
        } catch { return ("erro", plano, "") }
    }

    /// "Restaurar compra": sincroniza com a Apple e devolve a assinatura vigente mais recente.
    static func restaurar() async -> (estado: String, plano: String, transacao: String) {
        try? await AppStore.sync()
        var melhor: (Transaction, String)?
        for await r in Transaction.currentEntitlements {
            guard case .verified(let t) = r, produtos.values.contains(t.productID) else { continue }
            if melhor == nil || (t.expirationDate ?? .distantPast) > (melhor!.0.expirationDate ?? .distantPast) { melhor = (t, r.jwsRepresentation) }
        }
        guard let (t, jws) = melhor else { return ("nenhuma", "", "") }
        return ("restaurada", plano(de: t.productID), jws)
    }

    /// Renovações e compras feitas fora do app (ex.: pelo "Pedir para comprar"): só encerramos a transação;
    /// o servidor fica sabendo pelas notificações da App Store.
    static func ouvirAtualizacoes() -> Task<Void, Never> {
        Task.detached {
            for await r in Transaction.updates { if case .verified(let t) = r { await t.finish() } }
        }
    }

    @MainActor static func gerenciar() async {
        if let cena = UIApplication.shared.connectedScenes.first as? UIWindowScene {
            try? await AppStore.showManageSubscriptions(in: cena)
        }
    }
}
