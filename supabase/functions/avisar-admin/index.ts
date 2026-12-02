// Edge Function do Supabase: manda a notificação para o celular do admin (painel instalado como app).
// Chamada só pelo banco (função avisar_admin, via pg_net) com o cabeçalho x-bizu-segredo.
// Segredos (Supabase → Edge Functions → Secrets): AVISO_SEGREDO, VAPID_PUBLICA, VAPID_PRIVADA.
import webpush from "npm:web-push@3.6.7";

Deno.serve(async (req) => {
  const segredo = Deno.env.get("AVISO_SEGREDO");
  if (!segredo || req.headers.get("x-bizu-segredo") !== segredo) return new Response("não autorizado", { status: 401 });

  const { titulo, corpo, url } = await req.json().catch(() => ({}));
  webpush.setVapidDetails("mailto:contato@bizu.site", Deno.env.get("VAPID_PUBLICA")!, Deno.env.get("VAPID_PRIVADA")!);

  const base = Deno.env.get("SUPABASE_URL")!, chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const h = { apikey: chave, authorization: `Bearer ${chave}` };
  const lista: { endpoint: string; inscricao: webpush.PushSubscription }[] =
    await fetch(`${base}/rest/v1/push_admin?select=endpoint,inscricao`, { headers: h }).then((r) => r.json());

  const msg = JSON.stringify({ titulo: titulo || "Bizu admin", corpo: corpo || "", url: url || "https://admin.bizu.site/" });
  let enviados = 0;
  for (const s of lista) {
    try {
      await webpush.sendNotification(s.inscricao, msg, { TTL: 86400, urgency: "high" });
      enviados++;
    } catch (e) {
      // Celular desinstalou o painel ou desligou a notificação: tira da lista
      const st = (e as { statusCode?: number }).statusCode;
      if (st === 404 || st === 410)
        await fetch(`${base}/rest/v1/push_admin?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE", headers: h });
    }
  }
  return Response.json({ enviados });
});
