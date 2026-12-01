import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { generateKeyPairSync } from "node:crypto";
import { criarApp } from "./servidor.js";
import { criarPlay } from "./play.js";
import { normalizarTelefone, validarPerfil, emailValido, criarVerificadorGoogle, criarEnvioEmail } from "./login.js";
import { DIA, estadoDoGoogle, temAcesso, validarCupom, cuponsIniciais, resumo } from "./nucleo.js";

const T0 = Date.parse("2026-12-01T12:00:00Z");
const google = (estado, { inicio = T0, dias = 30, plano = "mensal" } = {}) => ({
  subscriptionState: estado, startTime: new Date(inicio).toISOString(),
  lineItems: [{ productId: "bizu_assinatura", expiryTime: new Date(inicio + dias * DIA).toISOString(), offerDetails: { basePlanId: plano } }],
});

test("estado do Google vira estado do Bizu", () => {
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_ACTIVE", { inicio: T0 - 2 * DIA }), { agora: T0 }).estado, "teste");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_ACTIVE", { inicio: T0 - 10 * DIA }), { agora: T0 }).estado, "ativa");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_ACTIVE", { inicio: T0 - 10 * DIA }), { agora: T0, diasTeste: 30 }).estado, "teste");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_IN_GRACE_PERIOD"), { agora: T0 }).estado, "falha");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_CANCELED", { inicio: T0 - DIA }), { agora: T0 }).estado, "cancelada");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_CANCELED", { inicio: T0 - 40 * DIA }), { agora: T0 }).estado, "vencida");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_PENDING"), { agora: T0 }).estado, "nenhuma");
  assert.equal(estadoDoGoogle(google("SUBSCRIPTION_STATE_ACTIVE", { plano: "anual" }), { agora: T0 }).plano, "anual");
  assert.equal(estadoDoGoogle({}, {}).estado, "nenhuma");
});

test("acesso: carência de 3 dias só na cobrança recusada", () => {
  const u = { estado: "falha", fim: T0 };
  assert.equal(temAcesso(u, T0 + 2 * DIA), true);
  assert.equal(temAcesso(u, T0 + 3 * DIA + 1), false);
  assert.equal(temAcesso({ estado: "ativa", fim: T0 }, T0 + 1), false);
  assert.equal(temAcesso({ estado: "ativa", fim: T0 + DIA, suspenso: true }, T0), false);
  assert.equal(temAcesso({ estado: "vencida", fim: T0, extraAte: T0 + DIA }, T0 + 1), true);
  assert.equal(temAcesso(undefined, T0), false);
});

test("cupons", () => {
  const c = cuponsIniciais();
  assert.deepEqual(validarCupom(c, " bizu30 "), { ok: true, dias: 30 });
  assert.equal(validarCupom(c, "NATAL").ok, false);
  assert.equal(validarCupom(c, "XXX").ok, false);
  c.BIZU30.usos = 100; assert.equal(validarCupom(c, "BIZU30").ok, false);
});

test("resumo: MRR, conversão e testes que terminam logo", () => {
  const r = resumo({
    a: { estado: "ativa", plano: "mensal", fim: T0 + DIA }, b: { estado: "ativa", plano: "anual", fim: T0 + DIA },
    c: { estado: "teste", fim: T0 + 2 * DIA, cupom: "BIZU30" }, d: { estado: "teste", fim: T0 + 6 * DIA }, e: { estado: "falha", fim: T0 }, f: { estado: "vencida", fim: T0 - DIA },
  }, T0);
  assert.equal(r.mrr, 20.8); assert.equal(r.ativos, 2); assert.equal(r.emTeste, 2); assert.equal(r.comCupom, 1);
  assert.equal(r.testesTerminam3Dias, 1); assert.equal(r.falhas, 1); assert.equal(r.conversao, 75);
});

async function subir(extra = {}) {
  let agora = T0, resposta = google("SUBSCRIPTION_STATE_ACTIVE", { inicio: T0 });
  const confirmadas = [], emails = [];
  const play = { assinatura: async () => resposta, confirmar: async (p, t) => { confirmadas.push([p, t]); } };
  const verificarGoogle = async tok => { if (!tok.startsWith("g:")) throw new Error("Login do Google recusado."); return { email: tok.slice(2), nome: "Maria da Silva" }; };
  const enviarEmail = async (para, codigo) => { emails.push([para, codigo]); };
  const app = criarApp({ play, adminToken: "segredo", agora: () => agora, verificarGoogle, enviarEmail, ...extra });
  const srv = createServer(app); await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const f = (path, { metodo = "GET", corpo, h = {} } = {}) => fetch(base + path, { method: metodo, headers: { "content-type": "application/json", ...h }, body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo) }).then(async r => ({ status: r.status, json: await r.json() }));
  /** Entra com Google (g:<email>) e, se pedido, completa o cadastro. Devolve os cabeçalhos da sessão. */
  const entrar = async (email, { perfil = true, nome = "Maria da Silva", telefone = "(11) 91234-5678" } = {}) => {
    const r = await f("/v1/login/google", { metodo: "POST", corpo: { idToken: "g:" + email } });
    const h = { authorization: "Bearer " + r.json.sessao };
    if (perfil) await f("/v1/conta", { metodo: "PUT", h, corpo: { nome, telefone } });
    return h;
  };
  return { f, entrar, fechar: () => srv.close(), confirmadas, emails, definir: r => { resposta = r; }, avancar: ms => { agora += ms; } };
}
const adm = { authorization: "Bearer segredo" };

test("telefone e perfil: validação e normalização", () => {
  assert.equal(normalizarTelefone("(11) 91234-5678"), "+5511912345678");
  assert.equal(normalizarTelefone("+55 11 91234-5678"), "+5511912345678");
  assert.equal(normalizarTelefone("11912345678"), "+5511912345678");
  assert.equal(normalizarTelefone("1132345678"), "+551132345678");           // fixo também
  for (const ruim of ["", "123", "11812345678", "00912345678", "11111111111", "119123456789", "abc"]) assert.equal(normalizarTelefone(ruim), null, ruim);
  assert.equal(validarPerfil({ nome: "Maria", telefone: "11912345678" }).ok, false);               // falta sobrenome
  assert.equal(validarPerfil({ nome: "  Maria   da  Silva ", telefone: "11912345678" }).nome, "Maria da Silva");
  assert.equal(emailValido("a@b.com"), true); assert.equal(emailValido("a@b"), false); assert.equal(emailValido("a b@c.com"), false);
});

test("login com Google: cria a conta, sugere o nome e pede o cadastro", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/v1/login/google", { metodo: "POST", corpo: { idToken: "falso" } })).status, 401);
    assert.equal((await s.f("/v1/login/google", { metodo: "POST", corpo: {} })).status, 400);
    const r = await s.f("/v1/login/google", { metodo: "POST", corpo: { idToken: "g:Ana@Email.com" } });
    assert.equal(r.status, 200); assert.equal(r.json.conta.email, "ana@email.com"); assert.equal(r.json.conta.perfilCompleto, false); assert.equal(r.json.conta.nomeSugerido, "Maria da Silva");
    const h = { authorization: "Bearer " + r.json.sessao };
    assert.equal((await s.f("/v1/conta", { h })).json.perfilCompleto, false);
    assert.equal((await s.f("/v1/conta", { metodo: "PUT", h, corpo: { nome: "Ana", telefone: "11912345678" } })).status, 400);
    assert.equal((await s.f("/v1/conta", { metodo: "PUT", h, corpo: { nome: "Ana Paula Lima", telefone: "123" } })).status, 400);
    const ok = await s.f("/v1/conta", { metodo: "PUT", h, corpo: { nome: "Ana Paula Lima", telefone: "(21) 98888-7777" } });
    assert.equal(ok.json.perfilCompleto, true); assert.equal(ok.json.telefone, "+5521988887777");
    const de_novo = await s.f("/v1/login/google", { metodo: "POST", corpo: { idToken: "g:ana@email.com" } });    // mesma conta, não duplica
    assert.equal(de_novo.json.conta.id, r.json.conta.id); assert.equal(de_novo.json.conta.nome, "Ana Paula Lima");
  } finally { s.fechar(); }
});

test("login por e-mail com código: vence, erra, limita e não revela se a conta existe", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/v1/login/email", { metodo: "POST", corpo: { email: "ruim" } })).status, 400);
    assert.equal((await s.f("/v1/login/email", { metodo: "POST", corpo: { email: "Joao@Email.com" } })).json.ok, true);
    assert.equal((await s.f("/v1/login/email", { metodo: "POST", corpo: { email: "joao@email.com" } })).status, 429);   // 1 por minuto
    const [para, codigo] = s.emails[0]; assert.equal(para, "joao@email.com"); assert.match(codigo, /^\d{6}$/);
    assert.equal((await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "joao@email.com", codigo: "000000" === codigo ? "111111" : "000000" } })).status, 401);
    const r = await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "joao@email.com", codigo } });
    assert.equal(r.status, 200); assert.equal(r.json.conta.provedor, "email");
    assert.equal((await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "joao@email.com", codigo } })).status, 401);   // código só vale uma vez
    // vencimento
    await s.f("/v1/login/email", { metodo: "POST", corpo: { email: "vence@email.com" } }); s.avancar(11 * 60_000);
    assert.equal((await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "vence@email.com", codigo: s.emails.at(-1)[1] } })).status, 401);
    // 5 erros bloqueiam até o certo
    await s.f("/v1/login/email", { metodo: "POST", corpo: { email: "forca@email.com" } });
    const certo = s.emails.at(-1)[1], errado = certo === "123456" ? "654321" : "123456";
    for (let i = 0; i < 5; i++) await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "forca@email.com", codigo: errado } });
    assert.equal((await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "forca@email.com", codigo: certo } })).status, 429);
  } finally { s.fechar(); }
});

test("sem sessão não entra; sessão expira em 90 dias; sair derruba a sessão", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/v1/conta")).status, 401);
    assert.equal((await s.f("/v1/assinatura", { h: { authorization: "Bearer inventada" } })).status, 401);
    const h = await s.entrar("a@a.com");
    assert.equal((await s.f("/v1/conta", { h })).status, 200);
    assert.equal((await s.f("/v1/sair", { metodo: "POST", h })).status, 200);
    assert.equal((await s.f("/v1/conta", { h })).status, 401);
    const h2 = await s.entrar("a@a.com", { perfil: false }); s.avancar(91 * DIA);
    assert.equal((await s.f("/v1/conta", { h: h2 })).status, 401);
  } finally { s.fechar(); }
});

test("celular repetido em outra conta é recusado (evita teste grátis em dobro)", async () => {
  const s = await subir();
  try {
    await s.entrar("um@x.com", { telefone: "11912345678" });
    const h = await s.entrar("dois@x.com", { perfil: false });
    assert.equal((await s.f("/v1/conta", { metodo: "PUT", h, corpo: { nome: "Outra Pessoa", telefone: "(11) 91234-5678" } })).status, 409);
  } finally { s.fechar(); }
});

test("assinar exige cadastro completo; fluxo da compra confirma, conta o cupom uma vez e não vaza o token", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/v1/cupom", { metodo: "POST", corpo: { codigo: "bizu30" } })).json.dias, 30);
    const sem = await s.entrar("novo@x.com", { perfil: false });
    const bloq = await s.f("/v1/assinatura/validar", { metodo: "POST", h: sem, corpo: { token: "TOK" } });
    assert.equal(bloq.status, 403); assert.equal(bloq.json.codigo, "perfil");
    const h = await s.entrar("maria@x.com", { telefone: "11999990001" });
    const r = await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "TOK", cupom: "BIZU30" } });
    assert.equal(r.status, 200); assert.equal(r.json.acesso, true); assert.equal(r.json.estado, "teste"); assert.equal(r.json.token, undefined);
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "TOK", cupom: "BIZU30" } });
    assert.equal((await s.f("/admin/cupons", { h: adm })).json.BIZU30.usos, 1);
    assert.deepEqual(s.confirmadas[0], ["bizu_assinatura", "TOK"]);
    assert.equal((await s.f("/v1/assinatura", { h })).json.acesso, true);
    assert.equal((await s.f("/v1/conta", { h })).json.assinatura.estado, "teste");
    assert.equal((await s.f("/v1/assinatura", { h: await s.entrar("outro@x.com", { telefone: "11999990002" }) })).json.estado, "nenhuma");
    assert.equal((await s.f("/v1/assinatura/validar", { metodo: "POST", corpo: { token: "T" } })).status, 401);
    assert.equal((await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: "{ruim" })).status, 400);
    assert.equal((await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: {} })).status, 400);
  } finally { s.fechar(); }
});

test("compra pendente não libera acesso", async () => {
  const s = await subir();
  try {
    const h = await s.entrar("p@x.com"); s.definir(google("SUBSCRIPTION_STATE_PENDING"));
    assert.equal((await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "X" } })).json.acesso, false);
    assert.equal((await s.f("/admin/resumo", { h: adm })).json.total, 0);
  } finally { s.fechar(); }
});

test("LGPD: exportar e apagar a conta remove tudo", async () => {
  const s = await subir();
  try {
    const h = await s.entrar("lgpd@x.com", { telefone: "11999990003" });
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "TL" } });
    const ex = await s.f("/v1/conta/exportar", { h });
    assert.equal(ex.json.conta.email, "lgpd@x.com"); assert.equal(ex.json.assinatura.token, undefined);
    assert.equal((await s.f("/v1/conta", { metodo: "DELETE", h })).status, 200);
    assert.equal((await s.f("/v1/conta", { h })).status, 401);
    assert.equal((await s.f("/admin/usuarios", { h: adm })).json.length, 0);
    const volta = await s.entrar("lgpd@x.com", { perfil: false });            // pode se cadastrar de novo, do zero
    assert.equal((await s.f("/v1/conta", { h: volta })).json.perfilCompleto, false);
    const r = await s.f("/v1/login/google", { metodo: "POST", corpo: { idToken: "g:lgpd@x.com" } });
    assert.equal((await s.f("/v1/assinatura", { h: { authorization: "Bearer " + r.json.sessao } })).json.estado, "nenhuma");
  } finally { s.fechar(); }
});

test("admin: exige senha, mostra nome/e-mail/celular, busca, estende, suspende e gerencia cupons", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/admin/resumo")).status, 401);
    assert.equal((await s.f("/admin/resumo", { h: { authorization: "Bearer errada" } })).status, 401);
    const h = await s.entrar("carlos@x.com", { nome: "Carlos Eduardo Lima", telefone: "(11) 98765-4321" });
    await s.entrar("sem.compra@x.com", { nome: "Sem Compra Nenhuma", telefone: "11999990009" });
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "T9" } });
    const todos = (await s.f("/admin/usuarios", { h: adm })).json;
    assert.equal(todos.length, 2); assert.equal(todos.every(u => u.token === undefined), true);
    const c = todos.find(u => u.email === "carlos@x.com");
    assert.equal(c.nome, "Carlos Eduardo Lima"); assert.equal(c.telefone, "+5511987654321"); assert.equal(c.estado, "teste");
    assert.equal(todos.find(u => u.email === "sem.compra@x.com").estado, "nenhuma");
    assert.equal((await s.f("/admin/usuarios?estado=teste", { h: adm })).json.length, 1);
    assert.equal((await s.f("/admin/usuarios?q=eduardo", { h: adm })).json.length, 1);
    assert.equal((await s.f("/admin/usuarios?q=98765", { h: adm })).json.length, 1);
    assert.equal((await s.f("/admin/usuarios?q=zzz", { h: adm })).json.length, 0);
    assert.equal((await s.f("/admin/resumo", { h: adm })).json.cadastros, 2);
    assert.equal((await s.f(`/admin/usuarios/${c.id}/suspender`, { metodo: "POST", h: adm })).json.acesso, false);
    assert.equal((await s.f(`/admin/usuarios/${c.id}/liberar`, { metodo: "POST", h: adm })).json.acesso, true);
    s.avancar(60 * DIA);
    assert.equal((await s.f(`/admin/usuarios/${c.id}/estender`, { metodo: "POST", h: adm })).json.acesso, true);
    assert.equal((await s.f("/admin/usuarios/nao-existe/estender", { metodo: "POST", h: adm })).status, 404);
    assert.equal((await s.f("/admin/cupons", { metodo: "POST", h: adm, corpo: { codigo: "x", dias: 30, limite: 5 } })).status, 400);
    assert.equal((await s.f("/admin/cupons", { metodo: "POST", h: adm, corpo: { codigo: "AMIGO14", dias: 14, limite: 5 } })).json.ativo, true);
    assert.equal((await s.f("/admin/cupons/AMIGO14/encerrar", { metodo: "POST", h: adm })).json.ativo, false);
    assert.equal((await s.f("/v1/cupom", { metodo: "POST", corpo: { codigo: "AMIGO14" } })).json.ok, false);
  } finally { s.fechar(); }
});

test("suporte: quem perdeu o acesso consegue pedir ajuda; admin vê e resolve", async () => {
  const s = await subir();
  try {
    const ok = { email: "Perdi@X.com", assunto: "acesso", nome: "Ana Lima", telefone: "(11) 91234-5678", mensagem: "Não tenho mais acesso ao e-mail antigo." };
    assert.equal((await s.f("/v1/suporte", { metodo: "POST", corpo: { ...ok, email: "ruim" } })).status, 400);
    assert.equal((await s.f("/v1/suporte", { metodo: "POST", corpo: { ...ok, mensagem: "oi" } })).status, 400);
    const r = await s.f("/v1/suporte", { metodo: "POST", corpo: ok });
    assert.equal(r.status, 200); assert.match(r.json.protocolo, /^[A-Z0-9]{6}$/);
    s.avancar(1000);
    const h = await s.entrar("logada@x.com", { nome: "Carla Souza", telefone: "11999990005" });   // com sessão, o e-mail e a conta vêm sozinhos
    assert.equal((await s.f("/v1/suporte", { metodo: "POST", h, corpo: { assunto: "cobranca", mensagem: "Fui cobrada duas vezes no mês." } })).status, 200);
    assert.equal((await s.f("/admin/suporte")).status, 401);
    const lista = (await s.f("/admin/suporte", { h: adm })).json;
    assert.equal(lista.length, 2); assert.equal(lista[1].email, "perdi@x.com"); assert.equal(lista[0].email, "logada@x.com"); assert.equal(lista[0].assunto, "cobranca");
    assert.equal((await s.f(`/admin/suporte/${lista[1].id}/resolver`, { metodo: "POST", h: adm })).json.resolvido, true);
    assert.equal((await s.f("/admin/suporte", { h: adm })).json.length, 1);
    assert.equal((await s.f("/admin/suporte?todos=1", { h: adm })).json.length, 2);
    assert.equal((await s.f("/admin/suporte/xxx/resolver", { metodo: "POST", h: adm })).status, 404);
    for (let i = 0; i < 2; i++) await s.f("/v1/suporte", { metodo: "POST", corpo: ok });
    assert.equal((await s.f("/v1/suporte", { metodo: "POST", corpo: ok })).status, 429);                  // no máximo 3 por hora por e-mail
  } finally { s.fechar(); }
});

test("recuperação: admin passa a conta para um e-mail novo e derruba as sessões antigas", async () => {
  const s = await subir();
  try {
    const h = await s.entrar("antigo@x.com", { nome: "Ana Lima Souza", telefone: "11999990007" }); await s.entrar("ocupado@x.com", { telefone: "11999990008" });
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "TR" } });
    const id = (await s.f("/v1/conta", { h })).json.id, rota = `/admin/usuarios/${id}/trocar-email`;
    assert.equal((await s.f(rota, { metodo: "POST", corpo: { email: "novo@x.com" } })).status, 401);
    assert.equal((await s.f(rota, { metodo: "POST", h: adm, corpo: { email: "ruim" } })).status, 400);
    assert.equal((await s.f(rota, { metodo: "POST", h: adm, corpo: { email: "ocupado@x.com" } })).status, 409);
    assert.equal((await s.f("/admin/usuarios/nao-existe/trocar-email", { metodo: "POST", h: adm, corpo: { email: "novo@x.com" } })).status, 404);
    assert.equal((await s.f(rota, { metodo: "POST", h: adm, corpo: { email: "Novo@X.com" } })).json.email, "novo@x.com");
    assert.equal((await s.f("/v1/conta", { h })).status, 401);                                         // sessão antiga caiu
    await s.f("/v1/login/email", { metodo: "POST", corpo: { email: "novo@x.com" } });
    const r = await s.f("/v1/login/codigo", { metodo: "POST", corpo: { email: "novo@x.com", codigo: s.emails.at(-1)[1] } });
    assert.equal(r.json.conta.id, id); assert.equal(r.json.conta.nome, "Ana Lima Souza");               // mesma conta, mesma assinatura
    assert.equal((await s.f("/v1/assinatura", { h: { authorization: "Bearer " + r.json.sessao } })).json.acesso, true);
  } finally { s.fechar(); }
});

test("RTDN do Google atualiza quem teve a cobrança recusada", async () => {
  const s = await subir();
  try {
    const h = await s.entrar("r@x.com");
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "T3" } });
    s.definir(google("SUBSCRIPTION_STATE_IN_GRACE_PERIOD"));
    const data = Buffer.from(JSON.stringify({ subscriptionNotification: { purchaseToken: "T3" } })).toString("base64");
    assert.equal((await s.f("/v1/rtdn", { metodo: "POST", corpo: { message: { data } } })).status, 200);
    assert.equal((await s.f("/v1/assinatura", { h })).json.estado, "falha");
  } finally { s.fechar(); }
});

test("login sem Google ou sem e-mail configurado responde 503", async () => {
  const srv = createServer(criarApp({ play: null, adminToken: "x" })); await new Promise(r => srv.listen(0, r));
  try {
    const b = `http://127.0.0.1:${srv.address().port}`, post = (p, o) => fetch(b + p, { method: "POST", body: JSON.stringify(o) }).then(r => r.status);
    assert.equal(await post("/v1/login/google", { idToken: "x" }), 503);
    assert.equal(await post("/v1/login/email", { email: "a@b.com" }), 503);
  } finally { srv.close(); }
});

test("verificador do Google confere audiência, emissor, e-mail e validade", async () => {
  const ok = { aud: "CLIENTE", iss: "https://accounts.google.com", email: "A@B.com", email_verified: "true", exp: String(Math.floor(Date.now() / 1000) + 600), name: "Ana", sub: "1" };
  const com = o => criarVerificadorGoogle({ clientId: "CLIENTE", fetchFn: async () => ({ ok: o !== null, json: async () => o }) });
  assert.equal((await com(ok)("t")).email, "a@b.com");
  for (const ruim of [{ ...ok, aud: "outro" }, { ...ok, iss: "evil.com" }, { ...ok, email_verified: "false" }, { ...ok, exp: "1" }, null]) await assert.rejects(com(ruim)("t"), /Google/);
});

test("envio de e-mail: sem chave só escreve no log; com chave chama a Resend", async () => {
  const logs = []; await criarEnvioEmail({ chave: "", log: m => logs.push(m) })("a@b.com", "123456"); assert.match(logs[0], /123456/);
  const calls = []; await criarEnvioEmail({ chave: "K", fetchFn: async (u, o) => { calls.push([u, o]); return { ok: true }; } })("a@b.com", "654321");
  assert.match(calls[0][0], /resend\.com/); assert.match(calls[0][1].body, /654321/); assert.equal(calls[0][1].headers.authorization, "Bearer K");
  await assert.rejects(criarEnvioEmail({ chave: "K", fetchFn: async () => ({ ok: false }) })("a@b.com", "1"), /e-mail/);
});

test("CORS: o app e os painéis conseguem chamar o servidor", async () => {
  const srv = createServer(criarApp({ play: null, adminToken: "x" })); await new Promise(r => srv.listen(0, r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/v1/cupom`, { method: "OPTIONS" });
    assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-origin"), "*");
    assert.match(r.headers.get("access-control-allow-headers"), /authorization/); assert.match(r.headers.get("access-control-allow-methods"), /DELETE/);
  } finally { srv.close(); }
});

test("cliente do Google Play assina o JWT e consulta a assinatura", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const chamadas = [];
  const fetchFn = async (url, op) => {
    chamadas.push([String(url), op]);
    if (String(url).includes("oauth2")) return { ok: true, json: async () => ({ access_token: "AT", expires_in: 3600 }) };
    return { ok: true, json: async () => ({ subscriptionState: "SUBSCRIPTION_STATE_ACTIVE" }) };
  };
  const p = criarPlay({ pacote: "com.leitorcorridas", contaServico: { client_email: "x@y.iam", private_key: privateKey }, fetchFn });
  assert.equal((await p.assinatura("a/b")).subscriptionState, "SUBSCRIPTION_STATE_ACTIVE");
  await p.assinatura("c");
  assert.equal(chamadas.filter(c => c[0].includes("oauth2")).length, 1);        // reaproveita o token
  assert.match(chamadas[1][0], /subscriptionsv2\/tokens\/a%2Fb$/);
  assert.equal(chamadas[1][1].headers.authorization, "Bearer AT");
  const jwt = new URLSearchParams(chamadas[0][1].body).get("assertion").split(".");
  assert.equal(JSON.parse(Buffer.from(jwt[1], "base64url")).iss, "x@y.iam");
});
