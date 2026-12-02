# Servidor do Bizu

Node 20+, **sem dependências**. Confere a compra no Google Play, valida cupons e alimenta o painel admin.

```bash
cd servidor
npm test                                   # 10 testes automáticos (usam um Google Play de mentira)
ADMIN_TOKEN=uma-senha-longa \
GOOGLE_CONTA=/caminho/conta-servico.json \
node servidor.js                           # porta 8080
```

## O que você precisa providenciar
1. **Conta de serviço do Google Cloud** com acesso à Google Play Developer API, convidada no Play Console (Usuários e permissões → financeiro/assinaturas). Baixe o JSON e aponte em `GOOGLE_CONTA`. Nunca coloque esse arquivo no Git.
2. **Hospedagem com HTTPS** (qualquer lugar que rode Node: Fly.io, Railway, Render, VPS). O arquivo `dados.json` precisa ficar num disco que não some; para muita gente, troque por um banco (Postgres).
3. **Notificações em tempo real (RTDN):** no Google Cloud, crie um tópico Pub/Sub e uma assinatura *push* para `https://SEU-SERVIDOR/v1/rtdn`; ligue o tópico em Play Console → Monetizar → Configuração de monetização.
4. **Login com Google:** no Google Cloud → APIs e serviços → Credenciais, crie dois clientes OAuth no mesmo projeto: um **Web** (o ID dele vai em `GOOGLE_CLIENT_ID` no servidor e em `app/src/main/res/values/strings.xml` → `google_client_id`) e um **Android** (pacote `com.leitorcorridas` + SHA-1 da chave de assinatura; para teste, a chave debug; para a loja, a chave de upload/assinatura do Play). Sem o ID, o botão do Google some e sobra o e-mail.
5. **E-mail com código:** crie conta na [Resend](https://resend.com), verifique seu domínio e preencha `RESEND_KEY` e `EMAIL_DE` (ex.: `Bizu <oi@seudominio.com>`). Sem `RESEND_KEY` o código só aparece no log do servidor (bom para testar).
6. No app: preencha `servidor` em `app/src/main/assets/www/config.js`. Só depois, troque `ENFORCAR` para `true` em `assinatura.js`.

Variáveis de ambiente: `ADMIN_TOKEN`, `GOOGLE_CLIENT_ID`, `RESEND_KEY`, `EMAIL_DE`, `PACOTE`, `GOOGLE_CONTA`, `DADOS`, `PORTA`.

## Rotas
Quem chama o app usa `Authorization: Bearer <sessao>` (sessão de 90 dias devolvida no login). Sem sessão, `/v1/...` responde 401 `{codigo:"login"}`.

| Rota | Quem usa | O que faz |
|---|---|---|
| `POST /v1/cupom` `{codigo}` | app | confere o cupom e devolve os dias de teste |
| `POST /v1/login/google` `{idToken}` | app | confere o ID token do Google, cria/acha a conta e devolve `{sessao, conta}` |
| `POST /v1/login/email` `{email}` / `POST /v1/login/codigo` `{email, codigo}` | app | código de 6 números por e-mail (vale 10 min, 5 tentativas, 1 por minuto) |
| `GET /v1/conta`, `PUT /v1/conta` `{nome, telefone}` | app | ver e completar o cadastro (celular BR, único por conta) |
| `POST /v1/sair` | app | encerra a sessão |
| `GET /v1/conta/exportar`, `DELETE /v1/conta` | app | LGPD: baixar e apagar todos os dados |
| `POST /v1/assinatura/validar` `{token, cupom?}` | app | exige cadastro completo (senão 403 `{codigo:"perfil"}`); confere a compra no Google e confirma |
| `GET /v1/assinatura` | app | estado atual e se tem acesso |
| `POST /v1/rtdn` | Google (Pub/Sub) | atualiza quem renovou, cancelou ou falhou |
| `GET /admin/resumo`, `/admin/usuarios?q=&estado=`, `/admin/cupons` | admin | números e lista (com nome, e-mail e celular; busca por qualquer um) |
| `POST /admin/cupons`, `/admin/cupons/CODIGO/encerrar` | admin | criar e encerrar cupons |
| `POST /v1/suporte` `{email, assunto, mensagem, nome?, telefone?}` | app (sem login) | pedido de ajuda; quem perdeu o acesso também usa. Máx. 3 por hora por e-mail |
| `GET /admin/suporte` (`?todos=1`), `POST /admin/suporte/ID/resolver` | admin | ver e fechar os pedidos (aba **Suporte** do painel) |
| `POST /admin/usuarios/ID/trocar-email` `{email}` | admin | recuperação de conta: passa a conta para um e-mail novo e derruba as sessões antigas |
| `POST /admin/usuarios/ID/estender`, `/suspender`, `/liberar` | admin | +7 dias de cortesia, suspender, liberar |

O admin usa `Authorization: Bearer ADMIN_TOKEN`. No `painel/admin.html`, o botão **Conectar ao servidor** pede o endereço e a senha.

## Recuperação de conta
Não há senha, então quase tudo se resolve entrando de novo (código por e-mail ou Google). Quem **perdeu o acesso ao e-mail ou ao Google** abre "Não consigo entrar" no app e envia um pedido de suporte com nome e celular do cadastro. Você confere (nome e celular batem com a conta em Usuários), pede para a pessoa confirmar o novo e-mail e usa `trocar-email`. A assinatura continua, porque a conta é a mesma.

## Limites desta versão
- O celular só tem o formato conferido (sem SMS). Para confirmar a posse do número, dá para ligar um serviço de SMS depois.
- Quem apaga a conta pode se cadastrar de novo e ganhar outro teste grátis com outro e-mail e outro número; o celular único por conta reduz, mas não elimina isso.
- Pix Automático e cartão fora do Google Play não existem ainda (precisariam de um gateway como Mercado Pago ou Stripe).
- RTDN aceita qualquer chamada, mas só relê o estado direto no Google, então não dá para forjar acesso.


## iPhone (Apple)
Variáveis: `APPLE_BUNDLE` (ex.: `br.com.bizu.app`) liga o login com Apple; `APPLE_RAIZ` (PEM do *Apple Root CA - G3*) liga a assinatura.
Sem elas as rotas respondem 503 e o Android segue normal.

| Rota | O que faz |
|---|---|
| `POST /v1/login/apple` `{idToken, nome}` | Confere o token da Apple (chaves públicas, destino, validade) e entra/cria a conta pelo ID da Apple |
| `POST /v1/assinatura/validar-apple` `{transacao}` | Confere a transação assinada (cadeia até a raiz da Apple + ES256), exige cadastro completo e impede dividir uma assinatura entre contas |
| `POST /v1/apple/notificacoes` | Notificações V2 da App Store (renovou, cancelou, falhou, reembolso) mudam o estado sem o app aberto |

Cupons do Bizu não valem no iPhone (a Apple tem *offer codes* próprios). Testes: `node --test` (precisa do `openssl` para gerar certificados de mentira).
