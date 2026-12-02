// Apple: login (Sign in with Apple) e assinatura (StoreKit 2 / App Store Server Notifications V2). Sem dependências.
// Tudo que vem da Apple é conferido aqui: o app nunca decide sozinho que a pessoa pagou.
import { createPublicKey, verify, X509Certificate } from "node:crypto";
import { DIA, DIAS_TESTE } from "./nucleo.js";

const b64u = s => Buffer.from(s, "base64url");
const partes = jws => {
  const p = String(jws || "").split(".");
  if (p.length !== 3) throw new Error("Assinatura inválida.");
  try { return { cab: JSON.parse(b64u(p[0]).toString()), carga: JSON.parse(b64u(p[1]).toString()), dados: `${p[0]}.${p[1]}`, assinatura: b64u(p[2]) }; }
  catch { throw new Error("Assinatura inválida."); }
};

/** Sign in with Apple: confere o identity token (RS256) com as chaves públicas da Apple. */
export function criarVerificadorApple({ clientIds, fetchFn = fetch, agora = () => Date.now() }) {
  let chaves = { lista: null, ate: 0 };
  async function jwks() {
    if (chaves.lista && agora() < chaves.ate) return chaves.lista;
    const r = await fetchFn("https://appleid.apple.com/auth/keys");
    if (!r.ok) throw new Error("Não consegui falar com a Apple.");
    chaves = { lista: (await r.json()).keys || [], ate: agora() + 3600_000 };
    return chaves.lista;
  }
  return async idToken => {
    const { cab, carga, dados, assinatura } = partes(idToken);
    if (cab.alg !== "RS256") throw new Error("Login da Apple recusado.");
    const jwk = (await jwks()).find(k => k.kid === cab.kid);
    if (!jwk) throw new Error("Login da Apple recusado.");
    const ok = verify("RSA-SHA256", Buffer.from(dados), createPublicKey({ key: jwk, format: "jwk" }), assinatura);
    if (!ok || carga.iss !== "https://appleid.apple.com" || !clientIds.includes(carga.aud) || !carga.sub) throw new Error("Login da Apple recusado.");
    if (Number(carga.exp) * 1000 < agora()) throw new Error("Login da Apple expirou.");
    // O e-mail pode ser um endereço de retransmissão (privaterelay.appleid.com): serve para login, mas não para contato.
    return { appleId: carga.sub, email: carga.email ? String(carga.email).toLowerCase() : "", emailConfirmado: String(carga.email_verified) === "true" };
  };
}

/**
 * Confere um JWS da Apple (transação do StoreKit ou notificação): cadeia x5c até a raiz da Apple
 * (Apple Root CA - G3, que você baixa de apple.com/certificateauthority) e assinatura ES256.
 */
export function criarVerificadorJWS({ raizPem, agora = () => Date.now() }) {
  const raiz = new X509Certificate(raizPem);
  return jws => {
    const { cab, carga, dados, assinatura } = partes(jws);
    if (cab.alg !== "ES256" || !Array.isArray(cab.x5c) || cab.x5c.length < 2) throw new Error("Assinatura da Apple recusada.");
    const cadeia = cab.x5c.map(c => new X509Certificate(Buffer.from(c, "base64")));
    const t = agora();
    for (let i = 0; i < cadeia.length; i++) {
      const c = cadeia[i], emissor = cadeia[i + 1] || raiz;
      if (t < Date.parse(c.validFrom) || t > Date.parse(c.validTo)) throw new Error("Certificado da Apple vencido.");
      if (!c.verify(emissor.publicKey)) throw new Error("Assinatura da Apple recusada.");
    }
    const ultimo = cadeia.at(-1);
    if (ultimo.fingerprint256 !== raiz.fingerprint256 && !ultimo.verify(raiz.publicKey)) throw new Error("Assinatura da Apple recusada.");
    if (!verify("sha256", Buffer.from(dados), { key: cadeia[0].publicKey, dsaEncoding: "ieee-p1363" }, assinatura)) throw new Error("Assinatura da Apple recusada.");
    return carga;
  };
}

/** Traduz a transação da Apple (JWSTransaction já conferido) para o estado do Bizu. */
export function estadoDaApple(tx, { agora = Date.now(), diasTeste = DIAS_TESTE, renovacao = null, falhou = false } = {}) {
  if (!tx?.productId) return { estado: "nenhuma" };
  const inicio = tx.originalPurchaseDate || tx.purchaseDate || agora;
  const fim = tx.expiresDate || 0;
  const plano = /anual|year/i.test(tx.productId) ? "anual" : "mensal";
  const base = { plano, inicio, fim, produto: tx.productId, loja: "apple" };
  if (tx.revocationDate) return { ...base, estado: "vencida", fim: Math.min(fim, tx.revocationDate) };
  if (agora >= fim) return { ...base, estado: falhou ? "falha" : "vencida" };
  if (falhou) return { ...base, estado: "falha" };
  if (renovacao && renovacao.autoRenewStatus === 0) return { ...base, estado: "cancelada" };
  const teste = tx.offerType === 1 && agora < inicio + diasTeste * DIA;
  return { ...base, estado: teste ? "teste" : "ativa" };
}

/** Tipo da notificação V2 → o que mudou. */
export function efeitoDaNotificacao(tipo, subtipo) {
  if (["REFUND", "REVOKE"].includes(tipo)) return { revogada: true };
  if (tipo === "EXPIRED") return { expirou: true };
  if (tipo === "DID_FAIL_TO_RENEW") return subtipo === "GRACE_PERIOD" ? { falhou: true } : { expirou: true };
  return {};
}
