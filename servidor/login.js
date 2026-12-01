// Login: token do Google, código por e-mail e envio de e-mail. Tudo com rede injetável (fácil de testar).
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const sha = s => createHash("sha256").update(String(s)).digest("hex");
export const novoToken = () => randomBytes(32).toString("base64url");
export const novoCodigo = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const emailValido = e => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(String(e || "")) && String(e).length <= 254;

/** Telefone do Brasil: aceita (11) 91234-5678, 11912345678, +55 11 91234-5678. Devolve +5511912345678 ou null. */
export function normalizarTelefone(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (!(d.length === 10 || d.length === 11)) return null;
  if (d.length === 11 && d[2] !== "9") return null;           // celular tem 9 na frente
  if (/^(\d)\1+$/.test(d)) return null;                        // 11111111111
  if (d[0] === "0" || d[1] === "0") return null;               // DDD inválido
  return "+55" + d;
}

export function validarPerfil({ nome, telefone }) {
  const n = String(nome || "").trim().replace(/\s+/g, " ");
  if (n.length < 3 || n.length > 80 || !n.includes(" ")) return { ok: false, erro: "Digite seu nome e sobrenome." };
  const tel = normalizarTelefone(telefone);
  if (!tel) return { ok: false, erro: "Digite um celular válido com DDD." };
  return { ok: true, nome: n, telefone: tel };
}

/** Confere o ID token do Google (aud, validade, e-mail confirmado) pelo endpoint oficial. */
export function criarVerificadorGoogle({ clientId, fetchFn = fetch }) {
  return async idToken => {
    const r = await fetchFn(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!r.ok) throw new Error("Login do Google recusado.");
    const t = await r.json();
    if (t.aud !== clientId) throw new Error("Login do Google recusado.");
    if (!["accounts.google.com", "https://accounts.google.com"].includes(t.iss)) throw new Error("Login do Google recusado.");
    if (String(t.email_verified) !== "true" || !t.email) throw new Error("E-mail do Google não confirmado.");
    if (Number(t.exp) * 1000 < Date.now()) throw new Error("Login do Google expirou.");
    return { email: t.email.toLowerCase(), nome: t.name || "", foto: t.picture || "", googleId: t.sub };
  };
}

/** Envia o código por e-mail com a Resend (https://resend.com). Sem chave, só mostra no log (para desenvolver). */
export function criarEnvioEmail({ chave, de = "Bizu <nao-responda@exemplo.com>", fetchFn = fetch, log = console.log }) {
  return async (para, codigo) => {
    if (!chave) { log(`[e-mail de teste] código para ${para}: ${codigo}`); return; }
    const r = await fetchFn("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
      body: JSON.stringify({ from: de, to: [para], subject: `Seu código do Bizu: ${codigo}`,
        text: `Seu código para entrar no Bizu é ${codigo}.\n\nEle vale por 10 minutos. Se não foi você, ignore este e-mail.` }) });
    if (!r.ok) throw new Error("Não consegui enviar o e-mail.");
  };
}

export const mesmoHash = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
