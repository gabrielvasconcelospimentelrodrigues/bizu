# Leitor de Corridas — uso pessoal (híbrido: Android + PWA)

- **App Android (APK)**: lê sozinho as ofertas da Uber e da 99 e mostra o semáforo por cima da tela.
- **PWA** (`app/src/main/assets/www`): é a interface do app (calculadora, critérios, histórico).
  O mesmo PWA também abre no navegador de qualquer celular, inclusive iPhone, como calculadora manual.

Nada vai para loja: você gera o APK e instala direto no seu celular.

---

## 1. Preparar o computador (uma vez só)

**Windows**
1. Instale o **JDK 17**: https://adoptium.net (Temurin 17, marque "Set JAVA_HOME").
2. Baixe o **Android SDK Command-line tools** ("Command line tools only"):
   https://developer.android.com/studio#command-tools
3. Descompacte em `C:\Android\cmdline-tools\latest\` (precisa ficar `...\latest\bin\sdkmanager.bat`).
4. No terminal do Antigravity (PowerShell):
   ```powershell
   setx ANDROID_HOME C:\Android
   # feche e reabra o Antigravity, depois:
   C:\Android\cmdline-tools\latest\bin\sdkmanager.bat "platform-tools" "platforms;android-35" "build-tools;35.0.0"
   C:\Android\cmdline-tools\latest\bin\sdkmanager.bat --licenses   # aceite tudo com "y"
   ```
5. Crie o arquivo `local.properties` na raiz do projeto com:
   ```
   sdk.dir=C\:\\Android
   ```

**Mac/Linux**: mesma ideia, com `ANDROID_HOME=~/Android` e `sdk.dir=/Users/SEU_USUARIO/Android`.

> Dica: no Antigravity você pode pedir ao agente: *"configure o Android SDK e gere o APK deste projeto"*,
> e ele executa esses passos no terminal.

## 2. Gerar o APK

```bash
./gradlew assembleDebug        # Windows: .\gradlew.bat assembleDebug
```
O arquivo sai em `app/build/outputs/apk/debug/app-debug.apk`.

Para rodar os testes do leitor: `./gradlew test`

## 3. Instalar no seu celular

**Opção A, por cabo (recomendado):**
1. No celular: Configurações → Sobre o telefone → toque 7× em "Número da versão" → volte em
   Opções do desenvolvedor → ative **Depuração USB**.
2. Conecte no PC e rode: `./gradlew installDebug`

**Opção B, sem cabo:** mande o `app-debug.apk` para o celular (Drive, WhatsApp, etc.), abra e permita
"instalar apps de fontes desconhecidas".

## 4. Ativar
1. Abra o app → aba **Critérios** → ajuste os valores → **Salvar**.
2. Toque em **Ativar leitura de tela** → "Leitor de Corridas" → ativar.
   No Android 13 ou mais novo, se a opção aparecer cinza: Configurações → Apps → Leitor de Corridas →
   ⋮ (menu) → **Permitir configurações restritas**, e tente de novo.
3. Abra o Uber Driver e fique online.

## 5. Primeira calibração (importante)
O texto do cartão da Uber muda entre versões. Para ver o que o app está lendo:
- Adicione `android.util.Log.d("LEITOR", texto)` em `RideReaderService.onAccessibilityEvent`
- Rode `adb logcat -s LEITOR` com o celular no cabo e espere algumas ofertas.
- Ajuste os regex em `OfferParser.kt` e os exemplos em `OfferParserTest.kt`.

## Usar o PWA sozinho no navegador (opcional)
Publique a pasta `app/src/main/assets/www` em qualquer hospedagem com https (Netlify, Vercel, GitHub Pages
ou o mesmo servidor que você já usa). No celular, abra o link → "Adicionar à tela inicial".
No navegador, os dados ficam salvos no próprio aparelho (não sincronizam com o app Android).

## Estrutura
| Arquivo | Função |
|---|---|
| `RideReaderService.kt` | Lê o texto da tela da Uber/99 (acessibilidade) |
| `OfferParser.kt` | Extrai valor, km, minutos e nota |
| `RideEvaluator.kt` | Decide boa/média/ruim (mesma regra do `app.js`) |
| `OverlayManager.kt` | Balão colorido por cima da tela |
| `MainActivity.kt` | Abre o PWA num WebView + ponte `window.Android` |
| `assets/www/*` | O PWA (HTML/JS), fácil de mudar no Antigravity |

## Limite de propósito
O app **só lê e avisa**. Ele não aceita nem recusa corridas sozinho. Automatizar isso é o que mais
irrita a Uber e pode bloquear a conta.
