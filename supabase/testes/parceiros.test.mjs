// Testes das regras de parceiros, cupom, comissão, repasse, estorno, isolamento e grandfathering (banco inteiro no PGlite)
import { criar } from "./base.mjs";
const db = await criar();
const q = async (s, p) => (await db.query(s, p)).rows;
const um = async (s, p) => Object.values((await q(s, p))[0] || {})[0];
let ok = 0, falhas = 0;
const conf = (nome, a, b) => { const s = JSON.stringify(a) === JSON.stringify(b); s ? ok++ : falhas++; console.log((s ? "OK " : "FALHOU ") + nome + (s ? "" : ` → veio ${JSON.stringify(a)}, esperado ${JSON.stringify(b)}`)); };
const erro = async (f) => { try { await f(); return ""; } catch (e) { return e.message; } };
const eu = async u => db.exec(`select set_config('t.uid', '${u || ""}', false)`);
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADM = id(1), PA = id(2), PB = id(3), M1 = id(11), M2 = id(12), M3 = id(13), M4 = id(14), M5 = id(15), VELHO = id(16);
const emails = { [ADM]: "adm@x.com", [PA]: "alfa@x.com", [PB]: "outro@x.com" };
await q("update public.config_app set teste_extra = 0");
for (const u of [ADM, PA, PB, M1, M2, M3, M4, M5, VELHO]) {
  await q("insert into auth.users (id, email) values ($1, $2)", [u, emails[u] || u.slice(-4) + "@m.com"]);
  await eu(u); await q("insert into public.perfis (id, email, nome, telefone) values ($1, '', 'Motorista Teste', $2)", [u, "3499" + u.slice(-6)]);
}
await eu(null);
await q("insert into public.admins (id) values ($1)", [ADM]);
await q("update public.config_app set precos_novos_em = now() - interval '1 day', teste_extra = 0");
await q("insert into public.config_pix (id, chave, nome, cidade) values (1, 'chave', 'BIZU', 'CIDADE') on conflict (id) do nothing");

// ---- Admin cria parceiros e cupons
await eu(ADM);
const pa = await um("select public.admin_salvar_parceiro($1::jsonb)", [JSON.stringify({ nome: "Grupo Alfa", slug: "grupo-alfa", contato_email: "alfa@x.com", pix: "chave-alfa" })]);
const pb = await um("select public.admin_salvar_parceiro($1::jsonb)", [JSON.stringify({ nome: "Outro Grupo", slug: "outro-grupo", contato_email: "outro@x.com", comissao_pct: 20 })]);
conf("slug reservado é recusado", await erro(() => q("select public.admin_salvar_parceiro($1::jsonb)", [JSON.stringify({ nome: "X", slug: "assinar" })])), "Esse endereço é reservado do site. Escolha outro.");
await q("select public.admin_salvar_cupom_parceiro($1::jsonb)", [JSON.stringify({ codigo: "RATOS", parceiro_id: pa, limite: 3 })]);
await q("select public.admin_salvar_cupom_parceiro($1::jsonb)", [JSON.stringify({ codigo: "OUTRO", parceiro_id: pb })]);
await q("select public.admin_salvar_cupom_parceiro($1::jsonb)", [JSON.stringify({ codigo: "VELHO", parceiro_id: pa, valido_ate: "2020-01-01T00:00:00Z" })]);
await q("select public.admin_salvar_cupom_parceiro($1::jsonb)", [JSON.stringify({ codigo: "SOTESTE", parceiro_id: pa, tipo: "teste" })]);
conf("1º cupom vira o cupom do link", await um("select cupom_padrao from public.parceiros where id = $1", [pa]), "RATOS");
conf("cupom sem parceiro não pode ter preço", await erro(() => q("select public.admin_salvar_cupom_parceiro($1::jsonb)", [JSON.stringify({ codigo: "XPTO", tipo: "preco" })])), "Cupom com preço exclusivo precisa de um parceiro.");
conf("motorista não acessa o admin de parceiros", await (async () => { await eu(M1); return erro(() => q("select public.admin_parceiros()")); })() !== "", true);

// ---- Página pública e validação do cupom
await eu(null);
let pub = await um("select public.parceiro_publico('grupo-alfa')");
conf("página pública: sem autorização não mostra nome", pub.nome, null);
conf("página pública: cupom do link e 30 dias", [pub.cupom, pub.dias, pub.precos.mensal, pub.precos.anual], ["RATOS", 30, 1490, 10990]);
await q("select public.registrar_clique('grupo-alfa', 'qr')"); await q("select public.registrar_clique('grupo-alfa', 'qr')");
conf("clique repetido na mesma hora conta 1", await um("select count(*)::int from public.parceiro_cliques"), 1);
conf("cupom inexistente", (await um("select public.validar_cupom('NADA')")).motivo, "invalido");
conf("cupom expirado", (await um("select public.validar_cupom('VELHO')")).motivo, "expirado");
conf("cupom válido sem login", [(await um("select public.validar_cupom('ratos')")).ok, (await um("select public.validar_cupom('RATOS')")).dias], [true, 30]);

// ---- Cadastro com e sem cupom
await eu(M1); conf("cadastro com cupom: 30 dias", await um("select public.usar_cupom('RATOS', 'link')"), 30);
conf("dias extras gravados (30 − 7)", await um("select extra_dias from public.perfis where id = $1", [M1]), 23);
conf("atribuição gravada com a origem", await um("select origem || ':' || cupom from public.atribuicoes where usuario = $1", [M1]), "link:RATOS");
conf("um cupom por conta", await erro(() => q("select public.usar_cupom('OUTRO')")), "Sua conta já usou o cupom RATOS. Vale um por conta.");
conf("validar mostra 'já usado' para quem tem cupom", (await um("select public.validar_cupom('OUTRO')")).motivo, "usado");
conf("quem tem parceiro não entra no Indique e ganhe", await erro(() => q("select public.usar_indicacao((select codigo from public.perfis where id = $1))", [M2])), "Sua conta já tem o benefício de um parceiro. Não dá para somar com indicação.");
conf("motorista não troca o parceiro sozinho", await (async () => { await q("update public.perfis set parceiro_id = $1, cupom = null where id = $2", [pb, M1]); return um("select parceiro_id || ':' || cupom from public.perfis where id = $1", [M1]); })(), `${pa}:RATOS`);
await eu(M5); conf("conta sem cupom: 7 dias", await um("select 7 + extra_dias from public.perfis where id = $1", [M5]), 7);
await eu(PA); conf("parceiro (pelo e-mail) não usa o próprio cupom", await erro(() => q("select public.usar_cupom('RATOS')")), "O parceiro não pode usar o próprio cupom.");

// Indicação feita antes: o cupom de parceiro vence
await eu(M2); await q("select public.usar_indicacao((select codigo from public.perfis where id = $1))", [M5]);
conf("indicação registrada", await um("select status from public.indicacoes where indicado = $1", [M2]), "cadastrou");
await q("select public.usar_cupom('RATOS', 'cupom')");
conf("cupom de parceiro cancela a indicação", [await um("select status from public.indicacoes where indicado = $1", [M2]), await um("select indicado_por from public.perfis where id = $1", [M2])], ["cancelada", null]);
await eu(M3); await q("select public.usar_cupom('RATOS', 'qr')");
await eu(M4); conf("limite do cupom atingido", await erro(() => q("select public.usar_cupom('RATOS')")), "Esse cupom já atingiu o limite de usos.");
conf("validar mostra o limite", (await um("select public.validar_cupom('RATOS')")).motivo, "limite");
await q("select public.usar_cupom('OUTRO')");

// ---- Preço do parceiro no Pix e grandfathering
const precos = async () => Object.fromEntries((await um("select public.planos_publicos()")).map(x => [x.id, x.centavos]));
await eu(M1); conf("preço do parceiro (mensal/anual) e semestral público", await precos(), { mensal: 1490, semestral: 7990, anual: 10990 });
await eu(M5); conf("sem parceiro: preço público", await precos(), { mensal: 1990, semestral: 7990, anual: 12990 });
await eu(VELHO); await q("update public.config_app set precos_novos_em = now() + interval '1 day'");
await q("select public.criar_pedido_pix('anual')"); await eu(ADM);
await q("select public.admin_confirmar_pix((select id from public.pix_pedidos where usuario = $1))", [VELHO]);
await q("update public.config_app set precos_novos_em = now() - interval '1 day'");
await eu(VELHO); conf("grandfathering: assinante antigo segue em 118,80", (await precos()).anual, 11880);

// ---- Comissão em cada Pix confirmado
await eu(M1); const ped1 = await um("select public.criar_pedido_pix('anual')");
conf("Pix com preço do parceiro", +ped1.valor, 109.9);
await eu(ADM); const pid1 = await um("select id from public.pix_pedidos where codigo = $1", [ped1.codigo]);
await q("select public.admin_confirmar_pix($1)", [pid1]);
let c1 = (await q("select * from public.comissoes where pedido_id = $1", [pid1]))[0];
conf("comissão 30% de R$ 109,90 = R$ 32,97 (pendente)", [c1.comissao_centavos, c1.status], [3297, "pendente"]);
conf("liberação em 30 dias", Math.round((new Date(c1.libera_em) - Date.now()) / 864e5), 30);
await eu(M2); const ped2 = await um("select public.criar_pedido_pix('mensal')"); await eu(ADM);
const pid2 = await um("select id from public.pix_pedidos where codigo = $1", [ped2.codigo]); await q("select public.admin_confirmar_pix($1)", [pid2]);
conf("comissão do mensal: 30% de 14,90 = 4,47", await um("select comissao_centavos from public.comissoes where pedido_id = $1", [pid2]), 447);
await eu(M5); const ped5 = await um("select public.criar_pedido_pix('mensal')"); await eu(ADM);
await q("select public.admin_confirmar_pix((select id from public.pix_pedidos where codigo = $1))", [ped5.codigo]);
conf("sem parceiro: não gera comissão", await um("select count(*)::int from public.comissoes where usuario = $1", [M5]), 0);
await eu(M4); const ped4 = await um("select public.criar_pedido_pix('anual')"); await eu(ADM);
await q("select public.admin_confirmar_pix((select id from public.pix_pedidos where codigo = $1))", [ped4.codigo]);
conf("comissão de 20% do outro parceiro", await um("select comissao_centavos from public.comissoes where usuario = $1", [M4]), 2198);

// Taxa e arredondamento (meio centavo para cima)
await q("select public.admin_salvar_regras_parceria(5000, 30, 1, 'perde')");
await eu(M3); const ped3 = await um("select public.criar_pedido_pix('anual')"); await eu(ADM);
const pid3 = await um("select id from public.pix_pedidos where codigo = $1", [ped3.codigo]); await q("select public.admin_confirmar_pix($1)", [pid3]);
const c3 = (await q("select * from public.comissoes where pedido_id = $1", [pid3]))[0];
conf("taxa 1%: 109,90 → taxa 1,10, líquido 108,80, comissão 32,64", [c3.taxa_centavos, c3.liquido_centavos, c3.comissao_centavos], [110, 10880, 3264]);
await q("select public.admin_salvar_regras_parceria(5000, 30, 0, 'perde')");

// ---- Fechamento e repasse
conf("antes da janela nada é repassado", await um("select public.admin_fechar_mes()"), 0);
await q("update public.comissoes set libera_em = now() - interval '1 minute' where pedido_id in ($1, $2)", [pid1, pid2]);
conf("abaixo do mínimo (R$ 37,44 < R$ 50) acumula", await um("select public.admin_fechar_mes()"), 0);
conf("liberadas ficam esperando", await um("select string_agg(status, ',' order by id) from public.comissoes where pedido_id in ($1, $2)", [pid1, pid2]), "liberada,liberada");
await q("update public.comissoes set libera_em = now() - interval '1 minute' where pedido_id = $1", [pid3]);
conf("passou do mínimo: 1 repasse", await um("select public.admin_fechar_mes()"), 1);
const rep = (await q("select * from public.repasses where parceiro_id = $1", [pa]))[0];
conf("repasse soma 32,97 + 4,47 + 32,64", rep.valor_centavos, 7008);
conf("pagar sem aprovar é barrado", await erro(() => q("select public.admin_repasse($1, 'pagar', 'E123')", [rep.id])), "Aprove o repasse antes de marcar como pago.");
await q("select public.admin_repasse($1, 'aprovar', null)", [rep.id]);
conf("pagar exige comprovante", await erro(() => q("select public.admin_repasse($1, 'pagar', '')", [rep.id])), "Anote o comprovante (ex.: ID do Pix).");
await q("select public.admin_repasse($1, 'pagar', 'E2E-PIX-123')", [rep.id]);
conf("repasse pago marca as comissões como pagas", await um("select count(*)::int from public.comissoes where repasse_id = $1 and status = 'paga'", [rep.id]), 3);

// ---- Estorno (reembolso/chargeback)
await q("select public.admin_estornar_pix($1, 'chargeback')", [pid1]);
conf("estorno depois de pago: desconto de −32,97 no próximo repasse", await um("select comissao_centavos || ':' || status from public.comissoes where tipo = 'estorno'"), "-3297:liberada");
conf("estorno tira os dias pagos", await um("select pago_ate < now() + interval '2 days' from public.perfis where id = $1", [M1]), true);
const pid4 = await um("select pedido_id from public.comissoes where usuario = $1", [M4]);
await q("select public.admin_estornar_pix($1, 'reembolso')", [pid4]);
conf("estorno antes de pagar: comissão estornada", await um("select status from public.comissoes where pedido_id = $1", [pid4]), "estornada");

// ---- Vínculo some quando a pessoa cancela
await db.exec("select set_config('bizu.servidor', '1', false)");
await q("update public.perfis set pago_ate = now() - interval '4 days' where id = $1", [M2]);
await db.exec("select set_config('bizu.servidor', '', false)");
await eu(M2); conf("cancelou (venceu há 4 dias): volta ao preço público", (await precos()).mensal, 1990);
const ped2b = await um("select public.criar_pedido_pix('mensal')"); await eu(ADM);
await q("select public.admin_confirmar_pix((select id from public.pix_pedidos where codigo = $1))", [ped2b.codigo]);
conf("voltou sozinho: sem comissão", await um("select count(*)::int from public.comissoes where usuario = $1", [M2]), 1);
conf("vínculo perdido fica registrado", await um("select perdido_em is not null from public.atribuicoes where usuario = $1", [M2]), true);

// ---- Área do parceiro: isolamento e LGPD
await eu(PA); conf("sem convite a conta não vira parceiro", await erro(() => q("select public.parceiro_painel()")), "Esta conta ainda não é de um parceiro. Use o código de acesso que o Bizu te mandou.");
await eu(ADM); const convA = await um("select public.admin_gerar_convite($1)", [pa]); const convB = await um("select public.admin_gerar_convite($1)", [pb]);
await eu(M5); conf("convite com outro e-mail não liga", await erro(() => q("select public.parceiro_entrar($1)", [convA])), "Entre com o e-mail que você combinou com o Bizu (a…@x.com).");
await eu(PA); conf("código errado", await erro(() => q("select public.parceiro_entrar('ERRADO12')")), "Código de acesso errado ou vencido. Peça um novo ao Bizu.");
await q("select public.parceiro_entrar($1)", [convA.toLowerCase()]);
await eu(PB); await q("select public.parceiro_entrar($1)", [convB]);
await eu(M3); conf("convite já usado não serve de novo", await erro(() => q("select public.parceiro_entrar($1)", [convA])), "Código de acesso errado ou vencido. Peça um novo ao Bizu.");
await eu(M5); conf("motorista não entra na área do parceiro", await erro(() => q("select public.parceiro_painel()")), "Esta conta ainda não é de um parceiro. Use o código de acesso que o Bizu te mandou.");
await eu(PA); let pp = await um("select public.parceiro_painel(30)");
conf("antes de aceitar os termos, sem números", [pp.parceiro.termos_ok, pp.numeros], [false, null]);
await q("select public.parceiro_aceitar_termos($1)", [pp.parceiro.termos_versao]);
pp = await um("select public.parceiro_painel(30)");
conf("parceiro vê só os dele (3 cadastros)", pp.numeros.cadastros, 3);
const txt = JSON.stringify(pp);
conf("LGPD: nada de e-mail, telefone ou nome do motorista", [txt.includes("@m.com"), txt.includes("3499"), txt.includes("Motorista")], [false, false, false]);
conf("extrato mascarado", /^Assinante [0-9A-F]{6}$/.test(pp.numeros.extrato[0].assinante), true);
conf("não aparece venda do outro parceiro", pp.numeros.extrato.some(x => x.comissao === 2198), false);
await eu(PB); const ppb = await um("select public.parceiro_painel(30)");
conf("outro parceiro não vê nada do Ratos", ppb.parceiro.slug, "outro-grupo");
conf("parceiro não chama funções do admin", await erro(() => q("select public.admin_parceiro($1, 30)", [pa])) !== "", true);
await eu(PA); await q("select public.parceiro_salvar_dados('Fulano', '3499999', 'nova-chave-pix')");
conf("parceiro troca o Pix e fica na auditoria", await um("select count(*)::int from public.auditoria where acao = 'alterou_dados'"), 1);

// ---- Força bruta
await eu(null); let barrou = "";
for (let i = 0; i < 40 && !barrou; i++) barrou = await erro(() => q("select public.validar_cupom('TESTE" + i + "')"));
conf("muitas tentativas de cupom são barradas", barrou, "Muitas tentativas. Espere alguns minutos e tente de novo.");

conf("auditoria registra parceiro, cupom, repasse e estorno", await um("select count(distinct acao)::int >= 7 from public.auditoria"), true);
console.log(`\n${ok} ok, ${falhas} falhas`); process.exit(falhas ? 1 : 0);
