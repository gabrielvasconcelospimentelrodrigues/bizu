// Edge Function do Supabase: manda um aviso do painel por e-mail (Resend), um e-mail por pessoa.
// Chamada pelo painel admin com a sessão do admin (Authorization: Bearer <token do admin>).
// Segredos (Supabase → Edge Functions → Secrets): RESEND_KEY e, opcional, EMAIL_DE (padrão "Bizu <avisos@bizu.site>").
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const base = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const auth = req.headers.get("authorization") || "";
  const rpc = (nome: string, corpo: unknown) => fetch(`${base}/rest/v1/rpc/${nome}`, {
    method: "POST", headers: { apikey: anon, authorization: auth, "content-type": "application/json" }, body: JSON.stringify(corpo),
  });
  // Só admin: eh_admin roda com a sessão de quem chamou
  const ehAdmin = await rpc("eh_admin", {}).then((r) => r.ok ? r.json() : false).catch(() => false);
  if (ehAdmin !== true) return Response.json({ erro: "Só para admin." }, { status: 403, headers: cors });

  const chave = Deno.env.get("RESEND_KEY");
  if (!chave) return Response.json({ erro: "E-mail ainda não configurado (falta a chave da Resend)." }, { status: 503, headers: cors });
  const de = Deno.env.get("EMAIL_DE") || "Bizu <avisos@bizu.site>";

  const { id, titulo, corpo, url, emails } = await req.json().catch(() => ({}));
  const lista = [...new Set((Array.isArray(emails) ? emails : []).map((e: unknown) => String(e).trim().toLowerCase())
    .filter((e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))] as string[];
  if (!titulo || !corpo || !lista.length) return Response.json({ erro: "Faltou título, texto ou destinatários." }, { status: 400, headers: cors });

  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1b1530">
    <div style="background:#6F2DCD;color:#fff;border-radius:16px;padding:18px 20px;font-size:20px;font-weight:bold">Bizu</div>
    <h2 style="margin:22px 0 8px">${esc(titulo)}</h2>
    <p style="font-size:16px;line-height:1.5;white-space:pre-line">${esc(corpo)}</p>
    ${url ? `<p><a href="${esc(url)}" style="display:inline-block;background:#FFC21A;color:#1b1530;padding:12px 22px;border-radius:24px;font-weight:bold;text-decoration:none">Ver mais</a></p>` : ""}
    <p style="color:#888;font-size:12px;margin-top:28px">Você recebeu este e-mail porque tem conta no Bizu. bizu.site</p></div>`;

  let enviados = 0; const falhas: string[] = [];
  for (let i = 0; i < lista.length; i += 100) {
    const lote = lista.slice(i, i + 100).map((to) => ({ from: de, to: [to], subject: titulo, html, text: `${titulo}\n\n${corpo}${url ? "\n\n" + url : ""}` }));
    const r = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" }, body: JSON.stringify(lote),
    });
    if (r.ok) enviados += lote.length; else falhas.push(`${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  if (id) await rpc("admin_contar_emails", { p_id: id, p_n: enviados }).catch(() => {});
  return Response.json({ enviados, falhas }, { headers: cors });
});
