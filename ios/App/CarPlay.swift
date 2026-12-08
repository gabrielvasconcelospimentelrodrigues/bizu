import CarPlay
import BizuCore

/// Bizu na tela do carro (CarPlay, categoria "Driving Task").
/// DESLIGADO até a Apple aprovar a permissão: para ligar, colocar no project.yml
///   entitlements: com.apple.developer.carplay-driving-task: true
///   info: UIApplicationSceneManifest com a cena CPTemplateApplicationSceneSessionRoleApplication → $(PRODUCT_MODULE_NAME).CenaCarPlay
/// Só mostra e fala; nunca aceita nem recusa corrida.
final class CenaCarPlay: UIResponder, CPTemplateApplicationSceneDelegate {
    private var tela: CPInterfaceController?
    private var relogio: Timer?
    private let arm = Armazem.compartilhado
    private let oferta = CPInformationTemplate(title: "Oferta", layout: .twoColumn, items: [], actions: [])
    private let turno = CPListTemplate(title: "Turno", sections: [])
    private var ultimaChave = ""

    func templateApplicationScene(_ cena: CPTemplateApplicationScene, didConnect tela: CPInterfaceController) {
        self.tela = tela
        oferta.tabImage = UIImage(systemName: "car.fill")
        turno.tabImage = UIImage(systemName: "chart.bar.fill")
        tela.setRootTemplate(CPTabBarTemplate(templates: [oferta, turno]), animated: false, completion: nil)
        atualizar()
        relogio = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.atualizar() }
    }

    func templateApplicationScene(_ cena: CPTemplateApplicationScene, didDisconnect tela: CPInterfaceController) {
        relogio?.invalidate(); relogio = nil; self.tela = nil
    }

    private func atualizar() {
        let agora = Int64(Date().timeIntervalSince1970 * 1000)
        var aviso = arm.ultimoAviso().flatMap { agora - $0.momento < 60_000 ? $0 : nil }
        if let a = aviso, let saiu = arm.ofertaSaiuEm(), saiu > a.momento { aviso = nil }
        let lendo = arm.lendo
        let chave = "\(aviso?.momento ?? 0)|\(lendo)|\(agora / 30_000)"
        guard chave != ultimaChave else { return }
        ultimaChave = chave
        oferta.items = itensOferta(aviso, lendo: lendo)
        turno.updateSections([secaoTurno()])
    }

    // ===== Aba Oferta: o que está na tela da Uber/99 agora =====
    private func itensOferta(_ a: Armazem.Aviso?, lendo: Bool) -> [CPInformationItem] {
        guard let a else {
            return [CPInformationItem(title: lendo ? "Bizu lendo" : "Leitura desligada",
                                      detail: lendo ? "Aguardando oferta da Uber ou 99" : "Ligue a gravação de tela no iPhone (parado)")]
        }
        let d = a.dados
        func n(_ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
        let app = (d["app"] as? String) == "99" ? "99" : (d["app"] as? String) == "uber" ? "Uber" : ""
        let veredito = a.veredito == "BOA" ? "✅ BOA" : a.veredito == "MEDIA" ? "🟡 MÉDIA" : "❌ RUIM"
        var itens = [
            CPInformationItem(title: app.isEmpty ? "Oferta" : app, detail: veredito),
            CPInformationItem(title: "Valor", detail: "R$ " + br(n("valor"))),
            CPInformationItem(title: "Por km", detail: "R$ " + br(n("porKm"))),
        ]
        if (d["mostrarLucro"] as? Bool) ?? true {
            itens.append(CPInformationItem(title: "Lucro", detail: n("lucro") >= 0 ? "R$ " + br(n("lucro"), 0) : "Prejuízo"))
        }
        if let r = d["regiao"] as? [String: Any], let bairro = r["bairro"] as? String {
            let lugar = (r["onde"] as? String) == "destino" ? "Destino" : "Embarque"
            itens.append(CPInformationItem(title: lugar, detail: bairro + ((r["tipo"] as? String) == "evitar" ? " (evitado)" : " (preferido)")))
        }
        return itens
    }

    // ===== Aba Turno: ofertas e corridas desde que começou a rodar =====
    private func secaoTurno() -> CPListSection {
        // momento;valor;km;min;veredito;app;status;valorPago;...
        let linhas = arm.historico().split(separator: "\n").map { $0.split(separator: ";", omittingEmptySubsequences: false).map(String.init) }
            .filter { $0.count >= 6 && $0[5] != "manual" }
            .compactMap { c -> (ts: Int64, valor: Double, status: String, pago: Double?)? in
                guard let ts = Int64(c[0]), let v = Double(c[1]) else { return nil }
                return (ts, v, c.count > 6 ? c[6] : "", c.count > 7 ? Double(c[7]) : nil)
            }
            .sorted { $0.ts < $1.ts }
        // Mesmo turno do app: começa na primeira oferta depois de 4 h paradas (até 18 h para trás)
        let agora = Int64(Date().timeIntervalSince1970 * 1000), h: Int64 = 3_600_000
        var inicio = Int64(Calendar.current.startOfDay(for: Date()).timeIntervalSince1970 * 1000)
        if var i = linhas.indices.last, agora - linhas[i].ts < 4 * h {
            while i > 0 && linhas[i].ts - linhas[i - 1].ts < 4 * h && agora - linhas[i - 1].ts < 18 * h { i -= 1 }
            inicio = min(inicio, linhas[i].ts)
        }
        let doTurno = linhas.filter { $0.ts >= inicio }
        let aceitas = doTurno.filter { $0.status == "aceita" }
        let ganho = aceitas.reduce(0) { $0 + ($1.pago ?? $1.valor) }
        let horas = Double(agora - (doTurno.first?.ts ?? agora)) / Double(h)
        func item(_ t: String, _ d: String) -> CPListItem { let i = CPListItem(text: t, detailText: d); i.handler = { _, ok in ok() }; return i }
        return CPListSection(items: [
            item("Ganho no turno", "R$ " + br(ganho) + " em \(aceitas.count) corrida\(aceitas.count == 1 ? "" : "s")"),
            item("Ofertas vistas", "\(doTurno.count)"),
            item("Ganho por hora", horas >= 0.5 ? "R$ " + br(ganho / horas) + "/h" : "—"),
        ])
    }

    private func br(_ v: Double, _ casas: Int = 2) -> String {
        let f = NumberFormatter(); f.locale = Locale(identifier: "pt_BR"); f.numberStyle = .decimal
        f.minimumFractionDigits = casas; f.maximumFractionDigits = casas
        return f.string(from: v as NSNumber) ?? "0"
    }
}
