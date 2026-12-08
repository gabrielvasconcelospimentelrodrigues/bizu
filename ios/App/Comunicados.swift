import Foundation
import UserNotifications

/// Avisos que o admin manda pelo painel (tabela comunicados no Supabase). O app pergunta quando abre e a cada
/// 10 min enquanto está vivo (janela flutuante ligada) e mostra como notificação. O público vem do estado da assinatura.
enum Comunicados {
    private static let base = "https://qetlpvcwwfqggprvrizb.supabase.co"
    private static let anon = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFldGxwdmN3d2ZxZ2dwcnZyaXpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNTAxNDEsImV4cCI6MjExMTcyNjE0MX0.ggWt6sgarkW1Y95Bptr-3Kf4vCW7FZeN15ja3EPaqZc"
    private static let def = UserDefaults.standard
    private static var ultimaVez = Date.distantPast

    static func guardarEstado(_ e: String) { def.set(String(e.prefix(20)), forKey: "comunicadosEstado") }

    static func verificar(agora: Bool = false) {
        if !agora && Date().timeIntervalSince(ultimaVez) < 600 { return }
        ultimaVez = Date()
        guard let url = URL(string: base + "/rest/v1/rpc/comunicados_novos") else { return }
        let desde = def.integer(forKey: "comunicadosUltimo")
        var r = URLRequest(url: url, timeoutInterval: 10)
        r.httpMethod = "POST"
        r.setValue(anon, forHTTPHeaderField: "apikey"); r.setValue("Bearer " + anon, forHTTPHeaderField: "Authorization")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["p_desde": desde, "p_estado": def.string(forKey: "comunicadosEstado") ?? "nenhuma"])
        URLSession.shared.dataTask(with: r) { dados, resp, _ in
            guard (resp as? HTTPURLResponse)?.statusCode == 200, let dados,
                  let lista = try? JSONSerialization.jsonObject(with: dados) as? [[String: Any]] else { ultimaVez = .distantPast; return }
            var maior = desde
            for c in lista {
                guard let id = (c["id"] as? NSNumber)?.intValue, let titulo = c["titulo"] as? String, let corpo = c["corpo"] as? String else { continue }
                let n = UNMutableNotificationContent()
                n.title = titulo; n.body = corpo; n.sound = .default
                if let u = c["url"] as? String, u.hasPrefix("https://") { n.userInfo = ["url": u] }
                UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "aviso\(id)", content: n, trigger: nil))
                maior = max(maior, id)
            }
            if maior > desde { def.set(maior, forKey: "comunicadosUltimo") }
        }.resume()
    }
}
