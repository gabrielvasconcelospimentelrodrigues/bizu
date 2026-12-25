import UIKit

/// Pede para atualizar quando a App Store tem uma versão mais nova que a instalada.
/// Confere ao abrir o app (no máximo uma vez a cada 20 horas) e só pergunta uma vez por dia por versão.
/// Build do TestFlight com versão maior que a da loja não pergunta nada.
enum Atualizacao {
    private static let bundleId = "br.com.bizu.app"
    private static var conferindo = false

    static func verificar() {
        let d = UserDefaults.standard, agora = Date().timeIntervalSince1970
        guard !conferindo, agora - d.double(forKey: "atualizacaoConferida") > 20 * 3600 else { return }
        guard let url = URL(string: "https://itunes.apple.com/lookup?bundleId=\(bundleId)&country=br") else { return }
        conferindo = true
        URLSession.shared.dataTask(with: url) { dados, _, _ in
            defer { conferindo = false }
            guard let dados, let j = try? JSONSerialization.jsonObject(with: dados) as? [String: Any],
                  let r = (j["results"] as? [[String: Any]])?.first,
                  let loja = r["version"] as? String, let id = r["trackId"] as? Int else { return }
            d.set(agora, forKey: "atualizacaoConferida")
            let instalada = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
            guard maior(loja, que: instalada), d.string(forKey: "atualizacaoPedida") != loja else { return }
            DispatchQueue.main.async { perguntar(versao: loja, id: id) }
        }.resume()
    }

    /// "1.10.0" > "1.9.3" (compara número por número).
    static func maior(_ a: String, que b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }, y = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(x.count, y.count) {
            let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0
            if p != q { return p > q }
        }
        return false
    }

    private static func perguntar(versao: String, id: Int) {
        guard let topo = telaDoTopo() else { return }
        UserDefaults.standard.set(versao, forKey: "atualizacaoPedida")
        let a = UIAlertController(title: "Tem Bizu novo!", message: "A versão \(versao) já está na App Store, com melhorias. Atualize para ter a melhor experiência.", preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Depois", style: .cancel))
        a.addAction(UIAlertAction(title: "Atualizar", style: .default) { _ in
            if let u = URL(string: "itms-apps://apps.apple.com/app/id\(id)") { UIApplication.shared.open(u) }
        })
        a.preferredAction = a.actions.last
        topo.present(a, animated: true)
    }

    private static func telaDoTopo() -> UIViewController? {
        let janela = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        var vc = janela?.rootViewController
        while let p = vc?.presentedViewController { vc = p }
        return vc
    }
}
