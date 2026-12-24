# Bizu na Play Store: o que preencher

Tudo pronto para copiar e colar no Play Console. Siga na ordem em que o Console pede.

## 1. Criar o app
- **Nome do app:** Bizu: vale a corrida?
- **Idioma padrão:** Português (Brasil)
- **App ou jogo:** App · **Gratuito ou pago:** Gratuito (a assinatura é dentro do app)

## 2. Página da loja
**Descrição curta** (até 80 caracteres):
> Veja se a corrida da Uber e da 99 compensa antes de aceitar. Lucro na hora.

**Descrição completa:**
> O Bizu é o parceiro do motorista de aplicativo. Quando chega uma oferta na Uber ou na 99, ele mostra na hora se a corrida compensa: verde para boa, amarelo para média, vermelho para ruim.
>
> O QUE O BIZU MOSTRA EM CADA OFERTA
> • Quanto você ganha por km e por hora
> • O lucro de verdade, já descontando combustível, manutenção e o aluguel ou a parcela do carro
> • Se o preço está abaixo do normal da categoria (UberX, Comfort, Pop...)
> • Avisos de busca longa, passageiro com nota baixa, várias paradas
> • Bairros que você evita ou prefere, no embarque ou no destino
>
> NO FIM DO DIA
> • Histórico de todas as ofertas, com o valor que o app realmente pagou
> • Lucro do dia, meta diária e meta de corridas (ex.: as 100 corridas para liberar o Comfort)
> • Planilha para exportar e backup no seu Google Drive
>
> VOCÊ DECIDE
> O Bizu só lê e avisa. Ele não aceita nem recusa corridas por você e não toca no app da Uber ou da 99.
>
> COMO FUNCIONA
> O Bizu usa o serviço de acessibilidade do Android, ou a gravação de tela, conforme a versão, só para ler a tela das ofertas da Uber e da 99. O seu histórico fica no seu celular. Veja os detalhes na política de privacidade.
>
> 7 dias grátis. Depois, R$ 19,90 por mês, R$ 79,90 a cada 6 meses ou R$ 129,90 por ano (sai por R$ 10,83 por mês).
>
> O Bizu não tem ligação com a Uber nem com a 99.

- **Ícone:** 512×512 (a logo nova, mesmo do app: `design/marca/play-512.png`)
- **Imagem de destaque:** 1024×500
- **Capturas do celular:** de 2 a 8 (Início, cartão verde/amarelo/vermelho, Histórico, Ajustes). Use as ofertas de exemplo: nada de endereço real de passageiro.
- **Categoria:** Mapas e navegação · **E-mail de contato:** contato@bizu.site
- **Política de privacidade:** https://bizu.site/privacidade

## 3. Conteúdo do app
### Acesso ao app (para o revisor)
Marque "Todas ou algumas funcionalidades estão restritas" e informe uma **conta de teste** (crie no próprio app: e-mail e senha, nome e celular de teste). Instruções:
> Entre com a conta de teste. Ligue a leitura em Início → "Ligar leitura" (o app mostra antes o aviso do que é lido e pede o consentimento). Para ver o cartão de oferta sem uma conta de motorista da Uber, toque em Ajustes → Áudio → "Ver e ouvir um exemplo": aparece o mesmo cartão que surge sobre o app da Uber. O app não executa nenhuma ação em outros apps.

### Declaração da API de acessibilidade (a parte mais importante)
- **O app é uma ferramenta de acessibilidade?** Não.
- **Recurso principal que usa a API:**
> O Bizu ajuda motoristas de aplicativo a decidir se uma oferta de corrida compensa. O serviço de acessibilidade lê, somente nos apps de motorista da Uber (com.ubercab.driver) e da 99 (com.app99.driver), o texto da oferta exibida (valor, distância, tempo, endereços, nota do passageiro) e mostra um cartão com a avaliação e o lucro estimado. O serviço não executa nenhuma ação: não toca na tela, não aceita nem recusa corridas, não lê outros apps nem coleta senhas ou mensagens. Os dados ficam no aparelho. Antes de ativar, o app mostra um aviso explicando o que é lido e pede o consentimento do usuário (botão "Concordo, abrir Acessibilidade").
- **Vídeo (obrigatório):** grave a tela do celular mostrando: o aviso "O que o Bizu lê com a acessibilidade" → tocar em "Concordo" → ligar o Bizu em Acessibilidade → abrir a Uber Driver e o cartão aparecer numa oferta (ou Ajustes → Áudio → "Ver e ouvir um exemplo"). Suba no YouTube como "Não listado" e cole o link.

### Declaração do serviço em primeiro plano: gravação de tela (a partir da 2.1.0)
A versão publicada sai **sem** a gravação (o Google bloqueia o envio até a declaração). Para ativar: preencher a declaração, gerar com `gradlew bundleRelease -Pgravacao`, publicar, aplicar o bloco "Leitura no Android" de supabase/schema.sql e publicar o painel.
Quem preenche é o dono da conta, em Conteúdo do app → Serviços em primeiro plano → Projeção de mídia.
- **Para que serve:**
> Quando o motorista toca em "Ligar leitura" e autoriza a gravação de tela do Android, o Bizu reconhece no próprio aparelho o texto da oferta da Uber ou da 99 e mostra um cartão com a avaliação. Precisa continuar com o app em segundo plano porque a oferta aparece dentro do outro app. Nenhuma imagem sai do aparelho. Há uma notificação fixa com o botão "Parar".
- **Vídeo:** "Ligar leitura" → aviso do Bizu → "Concordo" → janela do Android → tela inteira → cartão aparecendo → "Parar" na notificação.
- O modo é escolhido no painel do admin (Configurações → Leitura no Android). A acessibilidade continua no app: se o Google exigir a retirada dela, é preciso publicar uma versão sem o serviço.

### Segurança dos dados
| Pergunta | Resposta |
|---|---|
| Coleta ou compartilha dados? | Sim, coleta |
| Dados criptografados em trânsito? | Sim |
| O usuário pode pedir para apagar? | Sim (no app: Ajustes → Minha conta → Apagar) |
| **Informações pessoais:** nome, e-mail, telefone | Coletados · obrigatórios · para funcionamento do app e gerenciamento da conta · não compartilhados |
| **Localização aproximada** (endereços das ofertas) | Coletada · processada no aparelho; endereços consultados no OpenStreetMap para o mapa · funcionalidade do app · não compartilhada para publicidade |
| **Atividade no app** (histórico de ofertas) | Fica no aparelho (não é enviado) → não precisa declarar como coletado |
| **Compras** (assinatura) | Processada pelo Google Play |
| Anúncios? | Não |

### Classificação etária
Questionário: sem violência, sem conteúdo sexual, sem jogos de azar, sem interação entre usuários. Resultado esperado: Livre.

### Público-alvo
18 anos ou mais.

## 4. Assinatura (Monetizar → Produtos → Assinaturas)
- **ID do produto:** `bizu_assinatura` (o app usa esse ID)
- **Plano base `mensal`:** R$ 19,90 (era R$ 10,90; quem já assina fica no preço antigo), renovação mensal, oferta de **7 dias grátis**
- **Plano base `semestral`:** R$ 79,90, renovação a cada 6 meses, oferta de **7 dias grátis**
- **Plano base `anual`:** R$ 129,90 (era R$ 118,80; quem já assina fica no preço antigo), renovação anual, oferta de **7 dias grátis**
- Os IDs dos planos base precisam ser exatamente `mensal` e `anual`.

## 5. Versão
- **Teste fechado** primeiro (12 testadores por 14 dias, se a conta for pessoal).
- Arquivo: `android/app/build/outputs/bundle/release/app-release.aab` (assinado com a chave do PC).
- **Assinatura de apps do Google Play:** aceite. A chave do PC vira a chave de upload; guarde uma cópia dela fora do PC.
