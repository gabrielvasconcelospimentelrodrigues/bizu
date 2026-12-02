import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign, createPrivateKey } from "node:crypto";
import { criarApp } from "./servidor.js";
import { criarVerificadorApple, criarVerificadorJWS, estadoDaApple } from "./apple.js";
import { DIA } from "./nucleo.js";

const T0 = Date.parse("2026-12-01T12:00:00Z");
const b64u = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const bundle = "br.com.bizu.app";

// Cadeia de certificados de mentira (raiz → intermediário → folha), no mesmo formato da Apple (EC P-256).
function cadeia() {
  const d = mkdtempSync(join(tmpdir(), "apple-"));
  const sh = (...a) => execFileSync("openssl", a, { cwd: d, stdio: "pipe" });
  const par = n => sh("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", `${n}.key`);
  const ext = (n, ca) => writeFileSync(join(d, `${n}.ext`), `basicConstraints=${ca ? "critical,CA:TRUE" : "CA:FALSE"}\n`);
  par("raiz"); par("inter"); par("folha");
  sh("req", "-new", "-x509", "-key", "raiz.key", "-subj", "/CN=Raiz Teste", "-days", "3650", "-out", "raiz.pem");
  for (const [n, emissor, ca] of [["inter", "raiz", true], ["folha", "inter", false]]) {
    sh("req", "-new", "-key", `${n}.key`, "-subj", `/CN=${n}`, "-out", `${n}.csr`); ext(n, ca);
    sh("x509", "-req", "-in", `${n}.csr`, "-CA", `${emissor}.pem`, "-CAkey", `${emissor}.key`, "-CAcreateserial", "-days", "3650", "-extfile", `${n}.ext`, "-out", `${n}.pem`);
  }
  const der = n => readFileSync(join(d, `${n}.pem`), "utf8").replace(/-----[^-]+-----|\s/g, "");
  return { raizPem: readFileSync(join(d, "raiz.pem"), "utf8"), x5c: [der("folha"), der("inter"), der("raiz")], chaveFolha: createPrivateKey(readFileSync(join(d, "folha.key"))) };
}
const C = cadeia();
const jws = (carga, { chave = C.chaveFolha, x5c = C.x5c } = {}) => {
  const dados = `${b64u({ alg: "ES256", x5c })}.${b64u(carga)}`;
  return `${dados}.${sign("sha256", Buffer.from(dados), { key: chave, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
};
const verificarJWS = criarVerificadorJWS({ raizPem: C.raizPem });
const transacao = (extra = {}) => ({ bundleId: bundle, productId: "bizu.mensal", originalTransactionId: "1000001", transactionId: "1000001",
  originalPurchaseDate: T0, purchaseDate: T0, expiresDate: T0 + 7 * DIA, offerType: 1, ...extra });

test("JWS da Apple: aceita cadeia válida e recusa adulteração, chave de fora e raiz errada", () => {
  assert.equal(verificarJWS(jws(transacao())).productId, "bizu.mensal");
  const bom = jws(transacao()), partes = bom.split(".");
  assert.throws(() => verificarJWS([partes[0], b64u(transacao({ expiresDate: T0 + 999 * DIA })), partes[2]].join(".")), /recusada/);
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  assert.throws(() => verificarJWS(jws(transacao(), { chave: privateKey })), /recusada/);                      // assinada por outra chave
  assert.equal(verificarJWS(jws(transacao(), { x5c: C.x5c.slice(0, 2) })).productId, "bizu.mensal");           // sem a raiz no fim: confere com a raiz configurada
  assert.throws(() => verificarJWS(jws(transacao(), { x5c: [C.x5c[0], C.x5c[2]] })), /recusada/);              // pula o intermediário: a folha não foi assinada pela raiz
  const outra = cadeia();
  assert.throws(() => criarVerificadorJWS({ raizPem: outra.raizPem })(bom), /recusada/);       // raiz diferente da da Apple
  assert.throws(() => verificarJWS("lixo"), /inválida/);
});

test("estado da assinatura da Apple", () => {
  assert.equal(estadoDaApple(transacao(), { agora: T0 + DIA }).estado, "teste");
  assert.equal(estadoDaApple(transacao({ offerType: undefined, expiresDate: T0 + 30 * DIA }), { agora: T0 + 10 * DIA }).estado, "ativa");
  assert.equal(estadoDaApple(transacao(), { agora: T0 + 8 * DIA }).estado, "vencida");
  assert.equal(estadoDaApple(transacao({ offerType: undefined, expiresDate: T0 + 30 * DIA }), { agora: T0 + DIA, renovacao: { autoRenewStatus: 0 } }).estado, "cancelada");
  assert.equal(estadoDaApple(transacao({ offerType: undefined, expiresDate: T0 + 30 * DIA, revocationDate: T0 + DIA }), { agora: T0 + 2 * DIA }).estado, "vencida");
  assert.equal(estadoDaApple(transacao({ productId: "bizu.anual" }), { agora: T0 }).plano, "anual");
  assert.equal(estadoDaApple({}, {}).estado, "nenhuma");
});

test("Sign in with Apple: confere chave, destino, validade e emissor", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "K1", alg: "RS256", use: "sig" };
  let buscas = 0;
  const fetchFn = async () => { buscas++; return { ok: true, json: async () => ({ keys: [jwk] }) }; };
  const verificar = criarVerificadorApple({ clientIds: [bundle], fetchFn, agora: () => T0 });
  const token = (carga, kid = "K1") => { const d = `${b64u({ alg: "RS256", kid })}.${b64u({ iss: "https://appleid.apple.com", aud: bundle, sub: "001.abc", exp: T0 / 1000 + 600, email: "Ana@Email.com", email_verified: "true", ...carga })}`;
    return `${d}.${sign("RSA-SHA256", Buffer.from(d), privateKey).toString("base64url")}`; };
  const r = await verificar(token({}));
  assert.deepEqual(r, { appleId: "001.abc", email: "ana@email.com", emailConfirmado: true });
  await verificar(token({})); assert.equal(buscas, 1);                                                          // chaves em cache
  await assert.rejects(verificar(token({ aud: "outro.app" })), /recusado/);
  await assert.rejects(verificar(token({ iss: "https://evil.com" })), /recusado/);
  await assert.rejects(verificar(token({ exp: T0 / 1000 - 5 })), /expirou/);
  await assert.rejects(verificar(token({}, "K9")), /recusado/);
  const adulterado = token({}).split("."); adulterado[1] = b64u({ iss: "https://appleid.apple.com", aud: bundle, sub: "999", exp: T0 / 1000 + 600 });
  await assert.rejects(verificar(adulterado.join(".")), /recusado/);
});

async function subir() {
  let agora = T0;
  const verificarApple = async t => { if (!t.startsWith("a:")) throw new Error("Login da Apple recusado."); const [, sub, email] = t.split(":"); return { appleId: sub, email: email || "", emailConfirmado: true }; };
  const srv = createServer(criarApp({ adminToken: "x", agora: () => agora, verificarApple, verificarJWS, appleBundle: bundle, enviarEmail: async () => {} }));
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const f = (path, { metodo = "GET", corpo, h = {} } = {}) => fetch(base + path, { method: metodo, headers: { "content-type": "application/json", ...h }, body: corpo === undefined ? undefined : JSON.stringify(corpo) }).then(async r => ({ status: r.status, json: await r.json() }));
  let n = 0;
  const entrar = async (sub, email, perfil = true) => {
    const r = await f("/v1/login/apple", { metodo: "POST", corpo: { idToken: `a:${sub}:${email}`, nome: "Ana Paula" } });
    const h = { authorization: "Bearer " + r.json.sessao };
    if (perfil) await f("/v1/conta", { metodo: "PUT", h, corpo: { nome: "Ana Paula Lima", telefone: `1191234567${n++}` } });
    return { h, conta: r.json.conta };
  };
  return { f, entrar, fechar: () => srv.close(), avancar: ms => { agora += ms; } };
}

test("login com Apple: cria conta, reconhece pelo ID da Apple mesmo com e-mail de retransmissão", async () => {
  const s = await subir();
  try {
    assert.equal((await s.f("/v1/login/apple", { metodo: "POST", corpo: { idToken: "falso" } })).status, 401);
    assert.equal((await s.f("/v1/login/apple", { metodo: "POST", corpo: {} })).status, 400);
    const a = await s.entrar("001.a", "xyz@privaterelay.appleid.com", false);
    assert.equal(a.conta.provedor, "apple"); assert.equal(a.conta.nomeSugerido, "Ana Paula"); assert.equal(a.conta.perfilCompleto, false);
    const b = await s.f("/v1/login/apple", { metodo: "POST", corpo: { idToken: "a:001.a:" } });                 // 2º login: a Apple não manda mais o e-mail
    assert.equal(b.status, 200); assert.equal(b.json.conta.id, a.conta.id);
    assert.equal((await s.f("/v1/login/apple", { metodo: "POST", corpo: { idToken: "a:002.z:" } })).status, 401);   // conta nova sem e-mail: não dá
    // quem já tinha conta por e-mail entra na mesma conta pelo Apple
    const g = await s.f("/v1/login/apple", { metodo: "POST", corpo: { idToken: "a:003.q:ana@email.com" } });
    assert.equal(g.status, 200);
  } finally { s.fechar(); }
});

test("assinatura pela Apple: confere a transação, exige cadastro, não deixa dividir com outra conta", async () => {
  const s = await subir();
  try {
    const { h } = await s.entrar("001.a", "a@email.com");
    const semPerfil = await s.entrar("001.b", "b@email.com", false);
    assert.equal((await s.f("/v1/assinatura/validar-apple", { metodo: "POST", h: semPerfil.h, corpo: { transacao: jws(transacao()) } })).status, 403);
    assert.equal((await s.f("/v1/assinatura/validar-apple", { metodo: "POST", h, corpo: { transacao: "lixo" } })).status, 400);
    assert.equal((await s.f("/v1/assinatura/validar-apple", { metodo: "POST", h, corpo: { transacao: jws(transacao({ bundleId: "outro.app" })) } })).status, 400);
    const ok = await s.f("/v1/assinatura/validar-apple", { metodo: "POST", h, corpo: { transacao: jws(transacao()) } });
    assert.equal(ok.status, 200); assert.equal(ok.json.acesso, true); assert.equal(ok.json.estado, "teste"); assert.equal(ok.json.token, undefined);
    assert.equal((await s.f("/v1/assinatura", { h })).json.acesso, true);
    const outra = await s.entrar("001.c", "c@email.com");
    assert.equal((await s.f("/v1/assinatura/validar-apple", { metodo: "POST", h: outra.h, corpo: { transacao: jws(transacao()) } })).status, 409);
    s.avancar(8 * DIA);
    assert.equal((await s.f("/v1/assinatura", { h })).json.acesso, false);                                      // teste acabou sem renovar
  } finally { s.fechar(); }
});

test("notificações da App Store: renovação, cancelamento, falha e reembolso mudam o acesso", async () => {
  const s = await subir();
  try {
    const { h } = await s.entrar("001.a", "a@email.com");
    await s.f("/v1/assinatura/validar-apple", { metodo: "POST", h, corpo: { transacao: jws(transacao()) } });
    const notificar = (tipo, tx, { subtipo, ren, bundleId = bundle } = {}) => s.f("/v1/apple/notificacoes", { metodo: "POST",
      corpo: { signedPayload: jws({ notificationType: tipo, subtype: subtipo, data: { bundleId, signedTransactionInfo: jws(tx), ...(ren ? { signedRenewalInfo: jws(ren) } : {}) } }) } });
    const renovada = transacao({ offerType: undefined, purchaseDate: T0 + 7 * DIA, expiresDate: T0 + 37 * DIA });
    s.avancar(7 * DIA + 1000);
    assert.equal((await notificar("DID_RENEW", renovada)).status, 200);
    let c = await s.f("/v1/assinatura", { h }); assert.equal(c.json.estado, "ativa"); assert.equal(c.json.acesso, true);
    await notificar("DID_CHANGE_RENEWAL_STATUS", renovada, { subtipo: "AUTO_RENEW_DISABLED", ren: { autoRenewStatus: 0 } });
    assert.equal((await s.f("/v1/assinatura", { h })).json.estado, "cancelada");
    await notificar("DID_FAIL_TO_RENEW", renovada, { subtipo: "GRACE_PERIOD" });
    assert.equal((await s.f("/v1/assinatura", { h })).json.estado, "falha");
    await notificar("REFUND", renovada);
    c = await s.f("/v1/assinatura", { h }); assert.equal(c.json.estado, "vencida"); assert.equal(c.json.acesso, false);
    assert.equal((await notificar("DID_RENEW", renovada, { bundleId: "outro.app" })).status, 400);
    assert.equal((await s.f("/v1/apple/notificacoes", { metodo: "POST", corpo: { signedPayload: "lixo" } })).status, 400);
    assert.equal((await notificar("DID_RENEW", transacao({ originalTransactionId: "999" }))).status, 200);       // assinatura que não conhecemos: ignora
  } finally { s.fechar(); }
});
