# Bizu para iPhone

Mesma interface do Android (a pasta `web/app`, dentro de um WebView) e a mesma regra de avaliação
(`BizuCore`, port em Swift do `OfferParser`/`RideEvaluator`/`BizuDiz`/`Tarifas`).

> **Compila sem Mac:** a cada mudança, um Mac do GitHub roda os testes do `BizuCore` e compila o app e a extensão
> sem assinatura (`.github/workflows/ios.yml`, grátis em repositório público). Ainda **não foi testado num iPhone**:
> para isso é preciso a conta Apple Developer (TestFlight).

## Como o iPhone lê a oferta (diferente do Android)
O iOS não tem "serviço de acessibilidade" que leia outro app. O jeito permitido é a **gravação de tela**:

1. O motorista toca em **Ligar leitura** → escolhe **Bizu** → **Iniciar transmissão** (uma vez por turno; o iOS pede isso sempre).
2. A extensão `Broadcast/` recebe a tela do Uber/99 (~1 quadro por segundo), faz OCR com o **Vision** e passa o texto pelo
   mesmo `OfferParser` do Android.
3. O veredito chega como **notificação** (🟢🟡🔴, valor, R$/km, frase do Bizu e botões *Aceitei/Recusei*).
   O iOS não deixa desenhar cartão por cima de outro app.

Limites que não dá para contornar: aparece a barra vermelha de gravação; se o motorista esquecer de iniciar, não lê;
a extensão tem ~50 MB de memória (por isso o OCR é `.fast` e nada é guardado); a notificação aparece um pouco depois do cartão do Android.

## O que o Mac precisa
- Xcode 15+, conta **Apple Developer** (US$ 99/ano), `brew install xcodegen`.
- No `ios/project.yml`: preencher `DEVELOPMENT_TEAM`. Bundle ids: `br.com.bizu.app` e `br.com.bizu.app.broadcast`
  (se mudar, mude também em `Armazem.grupo`, nos `.entitlements` e no `project.yml`).

```bash
cd ios && xcodegen          # gera Bizu.xcodeproj
cd BizuCore && swift test   # testes do núcleo (espelham os testes do Kotlin)
open ../Bizu.xcodeproj      # Run no iPhone (gravação de tela e StoreKit não funcionam no simulador)
```

## Apple Developer / App Store Connect
1. Identifiers: App ID `br.com.bizu.app` (capabilities: App Groups, Sign in with Apple, Time Sensitive Notifications) e `br.com.bizu.app.broadcast` (App Groups); App Group `group.br.com.bizu.app`.
2. Assinaturas: grupo **Bizu** com `br.com.bizu.mensal` (R$ 19,90), `br.com.bizu.semestral` (R$ 79,90) e `br.com.bizu.anual` (R$ 129,90), cada um com oferta introdutória **grátis por 7 dias**. Na troca de preço, marcar "manter o preço atual para quem já assina".
3. App Store Connect → Informações do app → **URL de notificações do servidor (V2)**: `https://SEU-SERVIDOR/v1/apple/notificacoes`.
4. Baixe o certificado **Apple Root CA - G3** (apple.com/certificateauthority), converta para PEM
   (`openssl x509 -inform der -in AppleRootCA-G3.cer -out AppleRootCA-G3.pem`) e aponte `APPLE_RAIZ` no servidor.
5. Servidor: `APPLE_BUNDLE=br.com.bizu.app` e `APPLE_RAIZ=/caminho/AppleRootCA-G3.pem` (ver `servidor/README.md`).

## Regras da App Store que já estão no código
- **Login com Apple** aparece junto do e-mail (diretriz 4.8). O Google não entra no iPhone até o SDK ser adicionado.
- A assinatura é só pela App Store: sem Pix, sem cupom do Bizu (a Apple tem *offer codes* próprios) e sem link para pagar fora.
- **Apagar conta** dentro do app (já existe em Ajustes → Minha conta) e restaurar compra.
- Texto de revisão sugerido: o app **não automatiza nem toca** em outro app; só lê a tela gravada pelo próprio motorista e calcula o lucro.
  Explique isso e o uso da gravação de tela na descrição para o revisor; o risco de recusa é real e vale testar com o TestFlight antes.

## Mapa do código
| Pasta | O quê |
|---|---|
| `BizuCore/` | Swift Package: parser, avaliador, "Bizu diz", tarifas, meta, armazenamento no App Group + XCTest |
| `App/` | App: WebView + ponte `window.Android` (`WebHost.swift`), StoreKit 2, Sign in with Apple, botões da notificação |
| `Broadcast/` | Extensão de gravação de tela: Vision → `OfferParser` → `RideEvaluator` → notificação |
| `project.yml` | Projeto XcodeGen |

Se a Uber ou o 99 mudarem o texto da tela, ajuste `OfferParser.kt` **e** `OfferParser.swift` juntos (e os testes).
