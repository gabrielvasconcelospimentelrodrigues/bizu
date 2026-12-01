// Cliente da Google Play Developer API (sem dependências): conta de serviço → token → assinatura.
import { createSign } from "node:crypto";

const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

export function criarPlay({ pacote, contaServico, fetchFn = fetch }) {
  let acesso = { token: "", ate: 0 };
  async function token() {
    if (acesso.token && Date.now() < acesso.ate - 60_000) return acesso.token;
    const agora = Math.floor(Date.now() / 1000);
    const corpo = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
      iss: contaServico.client_email, scope: "https://www.googleapis.com/auth/androidpublisher",
      aud: "https://oauth2.googleapis.com/token", iat: agora, exp: agora + 3600 })}`;
    const jwt = `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(contaServico.private_key, "base64url")}`;
    const r = await fetchFn("https://oauth2.googleapis.com/token", { method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }) });
    if (!r.ok) throw new Error(`Google recusou a conta de serviço (${r.status})`);
    const j = await r.json();
    acesso = { token: j.access_token, ate: Date.now() + j.expires_in * 1000 };
    return acesso.token;
  }
  return {
    /** Consulta a assinatura pelo token da compra. Devolve o JSON do Google (subscriptionsv2). */
    async assinatura(tokenCompra) {
      const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pacote}/purchases/subscriptionsv2/tokens/${encodeURIComponent(tokenCompra)}`;
      const r = await fetchFn(url, { headers: { authorization: `Bearer ${await token()}` } });
      if (!r.ok) throw new Error(`Google Play respondeu ${r.status}`);
      return r.json();
    },
    /** Confirma a compra (obrigatório em até 3 dias, senão o Google devolve o dinheiro). */
    async confirmar(produto, tokenCompra) {
      await fetchFn(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pacote}/purchases/subscriptions/${produto}/tokens/${encodeURIComponent(tokenCompra)}:acknowledge`,
        { method: "POST", headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json" }, body: "{}" });
    },
  };
}
