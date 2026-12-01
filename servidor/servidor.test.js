import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { generateKeyPairSync } from "node:crypto";
import { criarApp } from "./servidor.js";
import { criarPlay } from "./play.js";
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
  const confirmadas = [];
  const play = { assinatura: async () => resposta, confirmar: async (p, t) => { confirmadas.push([p, t]); } };
  const app = criarApp({ play, adminToken: "segredo", agora: () => agora, ...extra });
  const srv = createServer(app); await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const f = (path, { metodo = "GET", corpo, h = {} } = {}) => fetch(base + path, { method: metodo, headers: { "content-type": "application/json", ...h }, body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo) }).then(async r => ({ status: r.status, json: await r.json() }));
  return { f, fechar: () => srv.close(), confirmadas, definir: r => { resposta = r; }, avancar: ms => { agora += ms; } };
}
const adm = { authorization: "Bearer segredo" };

test("fluxo da compra: valida, confirma, conta o cupom uma vez e não vaza o token", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/v1/cupom", { metodo: "POST", corpo: { codigo: "bizu30" } })).json.dias, 30);
    const h = { "x-bizu-aparelho": "tel-1" };
    const r = await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "TOK", cupom: "BIZU30" } });
    assert.equal(r.status, 200); assert.equal(r.json.acesso, true); assert.equal(r.json.estado, "teste"); assert.equal(r.json.token, undefined);
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "TOK", cupom: "BIZU30" } });
    assert.equal((await s.f("/admin/cupons", { h: adm })).json.BIZU30.usos, 1);
    assert.deepEqual(s.confirmadas[0], ["bizu_assinatura", "TOK"]);
    assert.equal((await s.f("/v1/assinatura", { h })).json.acesso, true);
    assert.equal((await s.f("/v1/assinatura", { h: { "x-bizu-aparelho": "outro" } })).json.estado, "nenhuma");
    assert.equal((await s.f("/v1/assinatura/validar", { metodo: "POST", corpo: { token: "T" } })).status, 400);
    assert.equal((await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: "{ruim" })).status, 400);
  } finally { s.fechar(); }
});

test("compra pendente ou inexistente não libera acesso", async () => {
  const s = await subir();
  try {
    s.definir(google("SUBSCRIPTION_STATE_PENDING"));
    const r = await s.f("/v1/assinatura/validar", { metodo: "POST", h: { "x-bizu-aparelho": "t" }, corpo: { token: "X" } });
    assert.equal(r.json.acesso, false);
    assert.equal((await s.f("/admin/resumo", { h: adm })).json.total, 0);
  } finally { s.fechar(); }
});

test("admin: exige senha, lista, estende, suspende e cria cupom", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/admin/resumo")).status, 401);
    assert.equal((await s.f("/admin/resumo", { h: { authorization: "Bearer errada" } })).status, 401);
    await s.f("/v1/assinatura/validar", { metodo: "POST", h: { "x-bizu-aparelho": "tel-9" }, corpo: { token: "T9" } });
    const lista = (await s.f("/admin/usuarios?estado=teste", { h: adm })).json;
    assert.equal(lista.length, 1); assert.equal(lista[0].token, undefined);
    assert.equal((await s.f("/admin/usuarios/tel-9/suspender", { metodo: "POST", h: adm })).json.acesso, false);
    assert.equal((await s.f("/admin/usuarios/tel-9/liberar", { metodo: "POST", h: adm })).json.acesso, true);
    s.avancar(60 * DIA);
    assert.equal((await s.f("/admin/usuarios/tel-9/estender", { metodo: "POST", h: adm })).json.acesso, true);
    assert.equal((await s.f("/admin/usuarios/nao-existe/estender", { metodo: "POST", h: adm })).status, 404);
    assert.equal((await s.f("/admin/cupons", { metodo: "POST", h: adm, corpo: { codigo: "x", dias: 30, limite: 5 } })).status, 400);
    assert.equal((await s.f("/admin/cupons", { metodo: "POST", h: adm, corpo: { codigo: "AMIGO14", dias: 14, limite: 5 } })).json.ativo, true);
    assert.equal((await s.f("/admin/cupons/AMIGO14/encerrar", { metodo: "POST", h: adm })).json.ativo, false);
    assert.equal((await s.f("/v1/cupom", { metodo: "POST", corpo: { codigo: "AMIGO14" } })).json.ok, false);
  } finally { s.fechar(); }
});

test("RTDN do Google atualiza quem cancelou", async () => {
  const s = await subir();
  try {
    const h = { "x-bizu-aparelho": "tel-3" };
    await s.f("/v1/assinatura/validar", { metodo: "POST", h, corpo: { token: "T3" } });
    s.definir(google("SUBSCRIPTION_STATE_IN_GRACE_PERIOD"));
    const data = Buffer.from(JSON.stringify({ subscriptionNotification: { purchaseToken: "T3" } })).toString("base64");
    assert.equal((await s.f("/v1/rtdn", { metodo: "POST", corpo: { message: { data } } })).status, 200);
    assert.equal((await s.f("/v1/assinatura", { h })).json.estado, "falha");
  } finally { s.fechar(); }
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

test("CORS: o app e os painéis conseguem chamar o servidor", async () => {
  const s = await subir();
  try {
    const base = (await s.f("/v1/cupom", { metodo: "POST", corpo: { codigo: "x" } })) && null;
  } finally { s.fechar(); }
  const app = criarApp({ play: null, adminToken: "x" });
  const srv = createServer(app); await new Promise(r => srv.listen(0, r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/v1/cupom`, { method: "OPTIONS" });
    assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-origin"), "*");
    assert.match(r.headers.get("access-control-allow-headers"), /x-bizu-aparelho/);
  } finally { srv.close(); }
});
