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
4. No app: preencha `SERVIDOR` em `app/src/main/assets/www/assinatura.js`. Só depois, troque `ENFORCAR` para `true`.

## Rotas
| Rota | Quem usa | O que faz |
|---|---|---|
| `POST /v1/cupom` `{codigo}` | app | confere o cupom e devolve os dias de teste |
| `POST /v1/assinatura/validar` `{token, cupom?}` + `X-Bizu-Aparelho` | app | confere a compra no Google, guarda e confirma (acknowledge) |
| `GET /v1/assinatura` + `X-Bizu-Aparelho` | app | estado atual e se tem acesso |
| `POST /v1/rtdn` | Google (Pub/Sub) | atualiza quem renovou, cancelou ou falhou |
| `GET /admin/resumo`, `/admin/usuarios?q=&estado=`, `/admin/cupons` | admin | números do painel |
| `POST /admin/cupons`, `/admin/cupons/CODIGO/encerrar` | admin | criar e encerrar cupons |
| `POST /admin/usuarios/ID/estender`, `/suspender`, `/liberar` | admin | +7 dias de cortesia, suspender, liberar |

O admin usa `Authorization: Bearer ADMIN_TOKEN`. No `painel/admin.html`, o botão **Conectar ao servidor** pede o endereço e a senha.

## Limites desta versão
- O aparelho é identificado por um código aleatório do app (não há login por e-mail). Trocar de celular = restaurar compra.
- Pix Automático e cartão fora do Google Play não existem ainda (precisariam de um gateway como Mercado Pago ou Stripe).
- RTDN aceita qualquer chamada, mas só relê o estado direto no Google, então não dá para forjar acesso.
