import SwiftUI
import UserNotifications
import BizuCore

@main
struct BizuApp: App {
    @UIApplicationDelegateAdaptor(Delegado.self) private var delegado
    var body: some Scene {
        WindowGroup {
            WebHost().ignoresSafeArea().background(Color(red: 0.05, green: 0.07, blue: 0.06))
        }
    }
}

/// Botões "Aceitei / Recusei" na notificação da oferta: marcam o desfecho no histórico (como o Android faz sozinho).
final class Delegado: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let centro = UNUserNotificationCenter.current()
        centro.delegate = self
        centro.setNotificationCategories([UNNotificationCategory(identifier: "OFERTA", actions: [
            UNNotificationAction(identifier: "aceita", title: "Aceitei", options: []),
            UNNotificationAction(identifier: "recusada", title: "Recusei", options: []),
        ], intentIdentifiers: [])])
        // A extensão de leitura não consegue mostrar o pedido de permissão: o app pede logo ao abrir
        centro.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
        // Limpa as ofertas repetidas das versões antigas (a mesma oferta lida várias vezes)
        DispatchQueue.global(qos: .utility).async { Armazem.compartilhado.removerRepetidas() }
        return true
    }

    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        guard let momento = (r.notification.request.content.userInfo["momento"] as? NSNumber)?.int64Value,
              r.actionIdentifier == "aceita" || r.actionIdentifier == "recusada" else { return }
        Armazem.compartilhado.marcar(momento: momento, status: r.actionIdentifier)
        NotificationCenter.default.post(name: .bizuAtualizar, object: nil)
    }

    // Aviso também com o app aberto
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}

extension Notification.Name { static let bizuAtualizar = Notification.Name("bizuAtualizar") }
