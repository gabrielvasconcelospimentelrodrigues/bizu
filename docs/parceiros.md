# Programa de parceiros

Grupos, comunidades e criadores de conteúdo indicam o Bizu com link, cupom ou QR code. Quem entra por eles ganha teste maior e preço exclusivo no Pix; o parceiro recebe comissão recorrente.

## Regras (valores padrão, todos mudam no admin)

| Regra | Padrão | Onde muda |
|---|---|---|
| Teste de quem usa o cupom | 30 dias | parceiro (`dias_teste`) |
| Preço de parceiro (só Pix no site) | R$ 14,90/mês e R$ 109,90/ano; semestral fica no preço público | parceiro (`mensal_centavos`, `anual_centavos`) |
| Comissão | 30% do líquido | parceiro (`comissao_pct`) |
| Pendente (prazo de reembolso) | 30 dias | Regras (`comissao_janela_dias`) |
| Repasse mínimo | R$ 50 (abaixo acumula) | Regras (`repasse_minimo_centavos`) |
| Taxa do Pix descontada | 0% | Regras (`taxa_pix_pct`) |
| Quem cancela e volta | perde o vínculo | Regras (`parceiro_volta`) |
| Versão dos termos | 2026-12-23 | Regras (`termos_parceiro_versao`) |

- **Preço:** `preco_plano` escolhe nesta ordem: preço antigo garantido (quem já assinava) > preço de parceiro (cupom tipo `preco` ou `ambos`, planos mensal/anual) > preço público.
- **Atribuição:** gravada no cadastro (`usar_cupom` com origem `cupom`, `link`, `qr` ou `referrer`). Um cupom por conta. Cupom de parceiro vence o Indique e ganhe (a indicação é cancelada). O motorista não troca de parceiro sozinho (trigger `perfis_conferir`).
- **Bloqueios:** o parceiro não usa o próprio cupom (e-mail ou celular iguais); validação e uso de cupom têm limite de tentativas (`limitar`); cliques contam 1 por pessoa por hora.
- **Comissão:** nasce em `admin_confirmar_pix` (`gerar_comissao`), uma por pedido. Valores em centavos: `round(líquido × pct / 100)`, meio centavo para cima. `liberar_comissoes` passa de pendente para liberada depois da janela. `admin_estornar_pix` estorna: se a comissão ainda não foi paga, ela é cancelada; se já foi, entra uma linha negativa no próximo repasse.
- **Repasse:** `admin_fechar_mes` junta as liberadas por parceiro (só se passar do mínimo) → aprovar → pagar (com comprovante) ou cancelar. CSV no admin.
- **Lojas:** compra pelo Google Play/App Store não gera comissão (o servidor só conhece os Pix). Por isso as vendas de parceiro são pelo site.
- **LGPD:** o parceiro vê só números e "Assinante XXXXXX". Tudo que muda parceiro, cupom, comissão e repasse vai para `auditoria`.

## Como criar o primeiro parceiro

1. admin.bizu.site → **Parceiros** → preencha nome, endereço (slug, ex.: `ratos-da-pista`), e-mail combinado com o parceiro, chave Pix e as regras → Salvar.
2. Abra o parceiro → **Novo cupom** (ex.: `RATOS`, tipo "teste + preço"). O primeiro cupom vira o do link `bizu.site/<slug>`.
3. Só marque "mostrar nome e logo" se o parceiro autorizou por escrito.
4. **Gerar código de acesso** → envie pelo WhatsApp. O parceiro abre bizu.site/parceiro → "Primeiro acesso", cria a senha com o e-mail combinado e o código (vale 7 dias, uso único), aceita os termos e vê o painel.

O login do parceiro é por código porque o Supabase ainda usa o e-mail padrão (não chega a endereços de fora da equipe). Com um SMTP próprio dá para mandar convite por e-mail.

## Páginas

- `web/site/parceiros.html`: programa + formulário (`solicitar_parceria`, aparece no admin).
- `web/site/404.html`: página de cada parceiro em `bizu.site/<slug>` (`parceiro_publico`, `registrar_clique`); guarda o cupom em `localStorage.bizuParceiro` e passa para o cadastro; o botão do Google Play leva o cupom no `referrer`.
- `web/site/parceiro.html`: área do parceiro. `web/site/termos-parceiros.html`: termos (rascunho para advogado).

## Testes

```
cd supabase/testes && npm install && npm test
```

Carrega o `schema.sql` inteiro num Postgres em memória (PGlite) e confere preço, cupom, atribuição, bloqueios, comissão, estorno, repasse, LGPD e auditoria.

## Desfazer

- Parar um parceiro: status "pausado" (quem já entrou continua ligado; cupom deixa de valer para novos).
- Desligar tudo: desative os cupons de parceiro no admin. As tabelas novas não mexem nas antigas; o bloco "Parceiros" do `schema.sql` pode ser removido com `drop` das tabelas `parceiros`, `atribuicoes`, `parceiro_cliques`, `comissoes`, `repasses`, `pedidos_parceria`.

## Material de divulgação

`web/site/img/kit/`: posts (1080×1350) e stories (1080×1920) dos planos e do benefício de parceiro, com espaço livre no alto à direita para o logo do parceiro, e `kit-cartaz-base.png` (A4 a 150 dpi). Na área do parceiro, "Cartaz A4 com o seu QR" desenha o QR do link dele e o cupom por cima da base. As imagens usam os valores padrão (30 dias, R$ 14,90 e R$ 109,90): para um parceiro com outros valores, gere novas a partir do modelo. Os vídeos e roteiros ficam em `design/reels/v2027/` (fora do repositório) e os textos em `LEGENDAS.md`.
