// swift-tools-version:5.9
import PackageDescription

// Núcleo do Bizu em Swift: a mesma regra do Android (OfferParser.kt, RideEvaluator.kt, BizuDiz.kt).
// Sem dependências, sem UI. Roda no app e na extensão de gravação de tela. Teste: `swift test` (Mac).
let package = Package(
    name: "BizuCore",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "BizuCore", targets: ["BizuCore"])],
    targets: [
        .target(name: "BizuCore"),
        .testTarget(name: "BizuCoreTests", dependencies: ["BizuCore"]),
    ]
)
