import AuthenticationServices
import UIKit

/// "Continuar com a Apple". O identityToken vai para o servidor (POST /v1/login/apple), que confere com as chaves da Apple.
/// O nome só vem no primeiro login, por isso é enviado junto.
final class LoginApple: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var fim: ((_ token: String, _ nome: String, _ erro: String) -> Void)?
    private var controle: ASAuthorizationController?

    func entrar(fim: @escaping (String, String, String) -> Void) {
        self.fim = fim
        let pedido = ASAuthorizationAppleIDProvider().createRequest()
        pedido.requestedScopes = [.fullName, .email]
        let c = ASAuthorizationController(authorizationRequests: [pedido])
        c.delegate = self; c.presentationContextProvider = self
        controle = c
        c.performRequests()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization a: ASAuthorization) {
        guard let cred = a.credential as? ASAuthorizationAppleIDCredential,
              let dados = cred.identityToken, let token = String(data: dados, encoding: .utf8) else { return fim?("", "", "erro") ?? () }
        let nome = [cred.fullName?.givenName, cred.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
        fim?(token, nome, "")
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError e: Error) {
        fim?("", "", (e as? ASAuthorizationError)?.code == .canceled ? "cancelado" : "erro")
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }
}
