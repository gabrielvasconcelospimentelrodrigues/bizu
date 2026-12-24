# Bizu

**O palpite certo antes de aceitar a corrida.** Calcule em segundos se a chamada realmente dá lucro ou se é furada.

App Android de uso pessoal para motoristas: lê as ofertas da **Uber** e do **99** na tela, avalia cada uma
(semáforo verde / amarelo / vermelho), mostra um cartão por cima do app, fala o resumo e guarda o histórico.

> O app **só lê e avisa**. Ele nunca aceita, recusa nem toca em nada na Uber/99: automatizar isso
> é o que leva a Uber a bloquear contas.

## O que ele faz

| Recurso | Como funciona |
|---|---|
| **Leitura da Uber** | Texto da tela, pelo serviço de acessibilidade (`RideReaderService`). |
| **Leitura do 99** | O 99 não expõe texto: o app tira um print a cada 1,5 s e reconhece o texto no próprio celular (ML Kit, sem internet) — `LeitorPorImagem`. |
| **Avaliação** | R$/km e R$/hora em faixas (ruim / médio / bom), valor mínimo, nota do passageiro e alertas (paradas, passageiro novo, embarque longe, corrida longa). `RideEvaluator`. |
| **Lucro** | Custo real por km = combustível + manutenção + custos fixos (por semana ou mês) ÷ km rodados. Meta do dia = fixos do dia + combustível do dia. |
| **Cartão** | Selo do app, valor/tempo/distância, cada número com sua cor, motivos, endereços e mapa (OpenStreetMap, grátis) dentro do cartão. Tema claro/escuro/automático. `OverlayManager`. |
| **Áudio** | Bipe por cor e voz configurável (o que falar, para quais corridas, velocidade). `Voz.kt`. |
| **Histórico** | Abas Mostradas / Aceitas / Recusadas, resumo por período, print automático de cada oferta, planilha CSV, backup (Google Drive pelo menu Compartilhar). |
| **Mensagens rápidas** | Frases prontas para copiar e colar no chat, com atalho na notificação. |

**Padrão de exemplo** (Critérios): Onix Sedan com etanol (R$ 168 ÷ 44 L = R$ 3,82/L, 9 km/l) e aluguel
de R$ 798/semana → custo ≈ **R$ 1,31/km** e meta ≈ **R$ 196/dia**. Cada motorista ajusta em **Ajustes**.

## Estrutura

```
android/                   app Android (projeto Gradle: abra esta pasta no Android Studio)
  app/src/main/
    java/com/leitorcorridas/
      RideReaderService.kt   lê a tela, decide aceita/recusada, dispara cartão + áudio + histórico
      OfferParser.kt         extrai valor, tempos, distâncias, nota, paradas e endereços do texto
      RideEvaluator.kt       Criterios (padrões) + regra de avaliação  ← igual à função avaliar() do app.js
      LeitorPorImagem.kt     prints e OCR (99)
      OverlayManager.kt      cartão flutuante + mapa
      Voz.kt                 frase falada e bipes
      Prefs.kt               critérios (JSON) e histórico (CSV)
      Regioes.kt, Tarifas.kt, Desfecho.kt, Capturas.kt, Backup.kt, Mensagens.kt, Mapas.kt, Geocodificar.kt
      MainActivity.kt        abre a interface (WebView) e a ponte window.Android
      Assinaturas.kt         Google Play Billing (assinatura mensal/anual com teste grátis)
    res/values(-night)/      tema claro/escuro: o WebView segue o tema do app, não o do celular
  app/src/test/              testes com ofertas reais da Uber e do 99
web/
  app/                     a interface (HTML/JS): usada pelo Android, pelo iPhone e no navegador
  site/                    site institucional (um arquivo HTML)
  painel/                  painel admin (lê o Supabase)
ios/                       app de iPhone (Swift + a mesma interface www); ver ios/README.md
supabase/                  tabelas, regras de acesso e funções (schema.sql)
servidor/                  servidor Node opcional: validação de compras Google/Apple
design/                    imagens de referência de cada tela
```

A regra de avaliação existe em dois lugares (`RideEvaluator.kt` e `web/app/app.js`): **mude os dois juntos**.

## Preparar o computador (uma vez)

1. **JDK 17** (Temurin) e **Android SDK** em `C:\Android` com `platform-tools`, `platforms;android-35`
   e `build-tools;35.0.0`.
2. Arquivo `android/local.properties`: `sdk.dir=C\:\\Android`

## Gerar e instalar

```powershell
cd android
.\gradlew.bat test                 # testes (ofertas reais)
.\gradlew.bat assembleDebug        # versão de teste
.\gradlew.bat assembleRelease      # versão final assinada
```

Os APKs saem separados por processador em `android/app/build/outputs/apk/<debug|release>/`:

- `app-arm64-v8a-*.apk` → quase todos os celulares atuais (~15 MB)
- `app-armeabi-v7a-*.apk` → celulares antigos/mais simples (~11 MB)

**Instalar pelo cabo** (recomendado — sem cabo, o Play Protect bloqueia apps que usam leitura de tela):
Opções do desenvolvedor → Depuração USB (+ *Instalar via USB* no Xiaomi) e:

```powershell
C:\Android\platform-tools\adb.exe install -r app\build\outputs\apk\debug\app-arm64-v8a-debug.apk
```

> **Versão de teste × versão final:** são assinadas com chaves diferentes. Para trocar uma pela outra é
> preciso desinstalar (perde histórico e permissões) — faça um **backup** pelo app antes.

### Chave da versão final

`chave-leitor-corridas.jks` + `keystore.properties` (senha) ficam **só neste PC** e fora do Git.
**Guarde uma cópia segura dos dois** (ex.: gerenciador de senhas): sem eles não dá para atualizar a
versão final já instalada.

## Primeiro uso no celular

O app abre no **Início**. Se a leitura estiver desligada, o cartão de conexão mostra **"Ligar agora"**:
Acessibilidade → Apps transferidos por download → Bizu → ligar → Permitir.
Em "Ver tudo o que falta configurar": bateria sem restrição e, no Xiaomi, inicialização automática e
janelas pop-up.

## Calibrar a leitura (quando a Uber/99 mudar o cartão)

Com o celular no cabo, veja o que o app lê:

```powershell
C:\Android\platform-tools\adb.exe logcat -s LEITOR
```

Cada oferta aparece como `[pacote] texto lido` e `-> RideOffer(...) => VEREDITO`. Ajuste os regex em
`OfferParser.kt` e **acrescente o texto real como teste** em `OfferParserTest.kt`.

## Calculadora no navegador

A pasta `web/app` é publicada como site (https://app.bizu.site, no Cloudflare Pages). No navegador ela é só
a calculadora (não lê ofertas); dá para instalar na tela inicial do celular, inclusive no iPhone.

```powershell
vercel deploy <cópia da pasta www> --prod   # use uma cópia para não criar .vercel dentro do app
```

Antes de publicar, **suba a versão de `CACHE` em `sw.js`** (e acrescente em `ARQUIVOS` qualquer arquivo
novo): o site guarda tudo no aparelho e, sem isso, o iPhone continua abrindo a versão antiga.

## Em breve

inDrive, Uber Eats, 99Food, iFood, Keeta, Urbano Norte (precisam de ofertas reais para calibrar) ·
sincronização automática com o Google Drive · iCloud.

## Redesign e assinatura

- **Splash e onboarding:** `intro.js` / `intro.css` (só na primeira abertura; `localStorage.bizuIntro`).
- **Tema:** `bizu.css` por cima do estilo base e `design.css` por último com o design novo (roxo `#6C1BFF`, lima `#B6FF2E`, fundo `#F4F3EF`/`#0B0B10`), sem mascote; logo e ícones em `design/marca/`.
- **Assinatura:** `assinatura.js` / `assinatura.css` — 7 dias grátis, mensal/semestral/anual com o preço que a loja devolve (tabela de referência: public.planos), cupom (BIZU30 = 30 dias), cancelar, recibos.
  **Google Play Billing:** `Assinaturas.kt` + ponte em `MainActivity.kt` (`iniciarAssinatura`, `restaurarCompra`, `abrirAssinaturasPlay`; retorno em `window.bizuAssinaturaResultado`). Já compila e trata erro (fora da Play Store o Google responde com erro e o app avisa). Falta criar o produto `bizu_assinatura` no Play Console (planos base `mensal` e `anual`, ofertas com as tags `teste7` e `teste30`), **testar a compra com uma conta de teste**, subir o `servidor/` e preencher `servidor` em `www/config.js`. No navegador a compra continua simulada. `ENFORCAR = false`: o app não bloqueia ninguém por enquanto.
- **Servidor:** `servidor/` (Node, sem dependências, 21 testes) — contas e login (Google e e-mail com código), cadastro com nome e celular, validação da compra no Google Play, cupons, LGPD e API do admin. Ver `servidor/README.md`.
- **Login e conta:** obrigatório ao começar o teste (só quando `www/config.js` tem o endereço do servidor). Telas em `www/conta.js`/`conta.css`; Google via `Login.kt` (Credential Manager) + ponte `entrarComGoogle`. Falta criar os clientes OAuth (Web e Android) no Google Cloud, preencher `google_client_id` em `strings.xml` e **compilar/testar no celular**. Em Ajustes há sair, apagar conta e **Ajuda e suporte**. Quem não consegue entrar usa "Não consigo entrar" (códigos que não chegam, troca de celular, perda do e-mail/Google) e envia um pedido que aparece na aba **Suporte** do painel admin; a recuperação de conta é feita pelo admin (`servidor/README.md`). Contatos opcionais (WhatsApp e e-mail) em `www/config.js`.
- **Contas no Supabase (cadastro obrigatório):** em vez do `servidor/`, o app pode usar o Supabase direto (`conta.js`).
  1. Crie o projeto em supabase.com e rode `supabase/schema.sql` no SQL Editor (tabelas `perfis` e `suporte`, com RLS).
  2. Authentication → Email Templates → **Magic Link**: troque o link pelo código, ex.: `Seu código do Bizu: {{ .Token }}`.
  3. Preencha `supabaseUrl` e `supabaseChave` (anon public) em `www/config.js`. A partir daí o app só abre depois de entrar com o e-mail e completar nome e celular.
  4. Para mandar muitos e-mails, ligue um SMTP próprio (ex.: Resend) em Authentication → SMTP; o envio padrão do Supabase é limitado.
  Os cadastros aparecem em Table Editor → `perfis`. Enquanto a cobrança estiver desligada (`ENFORCAR = false`), cadastrar já libera os 7 dias grátis.
- **Painéis:** `painel/admin.html` (conecta ao servidor pelo botão no topo; sem servidor mostra dados de exemplo) e `painel/usuario.html` (ainda só protótipo).
- **Modo escuro** (segue o do celular, inclusive as barras do sistema), estado vazio do histórico, visualizador de print e ícone adaptativo com a logo (`design/marca/play-512.png` é o PNG de 512 px da Play Store).
