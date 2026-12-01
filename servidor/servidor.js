// Servidor do Bizu (Node 20+, sem dependências). Variáveis de ambiente:
//   ADMIN_TOKEN   senha do painel admin (obrigatória)
//   PACOTE        com.leitorcorridas
//   GOOGLE_CONTA  caminho do JSON da conta de serviço do Google Play (sem isso, /validar responde 503)
//   DADOS         arquivo onde guardar os dados (padrão: dados.json)
//   PORTA         padrão 8080
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { criarPlay } from "./play.js";
import { DIA, cuponsIniciais, estadoDoGoogle, temAcesso, validarCupom, resumo } from "./nucleo.js";

export function criarApp({ play, adminToken, arquivo, agora = () => Date.now() }) {
  const db = existsSync(arquivo || "") ? JSON.parse(readFileSync(arquivo, "utf8")) : { usuarios: {}, cupons: cuponsIniciais() };
  const salvar = () => arquivo && writeFileSync(arquivo, JSON.stringify(db, null, 1));
  const igual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const json = (res, cod, o) => { res.writeHead(cod, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(o)); };
  const corpo = req => new Promise((ok, no) => { let s = ""; req.on("data", d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(new Error("JSON inválido")); } }); });
  const visivel = u => ({ ...u, token: undefined });

  return async function tratar(req, res) {
    try {
      // O app (WebView, file://) e os painéis (outro endereço) chamam daqui: a proteção é o token, não há cookies.
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("access-control-allow-headers", "content-type, authorization, x-bizu-aparelho");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
      const url = new URL(req.url, "http://x"), rota = `${req.method} ${url.pathname}`;
      const aparelho = String(req.headers["x-bizu-aparelho"] || "").slice(0, 64);

      // ---- App ----
      if (rota === "POST /v1/cupom") {
        const { codigo } = await corpo(req); return json(res, 200, validarCupom(db.cupons, codigo));
      }
      if (rota === "POST /v1/assinatura/validar") {
        if (!aparelho) return json(res, 400, { erro: "Falta o aparelho." });
        if (!play) return json(res, 503, { erro: "Google Play não configurado." });
        const { token, cupom } = await corpo(req);
        if (!token) return json(res, 400, { erro: "Falta o token da compra." });
        const c = cupom ? validarCupom(db.cupons, cupom) : null;
        const e = estadoDoGoogle(await play.assinatura(token), { agora: agora(), diasTeste: c?.ok ? c.dias : undefined });
        if (e.estado === "nenhuma") return json(res, 200, { acesso: false, estado: "nenhuma" });
        const antes = db.usuarios[aparelho];
        if (c?.ok && !antes?.cupom) db.cupons[String(cupom).trim().toUpperCase()].usos++;
        db.usuarios[aparelho] = { ...antes, ...e, token, cupom: c?.ok ? String(cupom).trim().toUpperCase() : antes?.cupom, criado: antes?.criado || agora() };
        salvar();
        if (e.produto) play.confirmar?.(e.produto, token).catch(() => {});
        return json(res, 200, { acesso: temAcesso(db.usuarios[aparelho], agora()), ...visivel(db.usuarios[aparelho]) });
      }
      if (rota === "GET /v1/assinatura") {
        const u = db.usuarios[aparelho]; return json(res, 200, u ? { acesso: temAcesso(u, agora()), ...visivel(u) } : { acesso: false, estado: "nenhuma" });
      }
      // Notificações em tempo real do Google (Pub/Sub, modo push): atualiza quem renovou, cancelou ou falhou.
      if (rota === "POST /v1/rtdn") {
        if (!play) return json(res, 503, { erro: "Google Play não configurado." });
        const msg = (await corpo(req)).message?.data;
        const ev = msg ? JSON.parse(Buffer.from(msg, "base64").toString()) : null;
        const t = ev?.subscriptionNotification?.purchaseToken;
        const dono = t && Object.entries(db.usuarios).find(([, u]) => u.token === t);
        if (dono) { Object.assign(db.usuarios[dono[0]], estadoDoGoogle(await play.assinatura(t), { agora: agora() })); salvar(); }
        return json(res, 200, { ok: true });
      }

      // ---- Admin ----
      if (url.pathname.startsWith("/admin/")) {
        const auth = String(req.headers.authorization || "").replace(/^Bearer /, "");
        if (!adminToken || !igual(auth, adminToken)) return json(res, 401, { erro: "Não autorizado." });
        if (rota === "GET /admin/resumo") return json(res, 200, resumo(db.usuarios, agora()));
        if (rota === "GET /admin/usuarios") {
          const q = (url.searchParams.get("q") || "").toLowerCase(), est = url.searchParams.get("estado");
          return json(res, 200, Object.entries(db.usuarios).filter(([id, u]) => (!est || u.estado === est) && (!q || id.toLowerCase().includes(q)))
            .map(([id, u]) => ({ id, ...visivel(u), acesso: temAcesso(u, agora()) })));
        }
        if (rota === "GET /admin/cupons") return json(res, 200, db.cupons);
        if (rota === "POST /admin/cupons") {
          const { codigo, dias, limite, descricao } = await corpo(req), k = String(codigo || "").trim().toUpperCase();
          if (!/^[A-Z0-9]{3,20}$/.test(k) || !(dias > 0 && dias <= 90) || !(limite > 0)) return json(res, 400, { erro: "Dados do cupom inválidos." });
          db.cupons[k] = { dias, limite, usos: db.cupons[k]?.usos || 0, ativo: true, descricao: descricao || `${dias} dias de teste, em vez de 7` }; salvar(); return json(res, 200, db.cupons[k]);
        }
        const m = url.pathname.match(/^\/admin\/cupons\/([A-Z0-9]+)\/encerrar$/);
        if (m && req.method === "POST") { if (!db.cupons[m[1]]) return json(res, 404, { erro: "Cupom não existe." }); db.cupons[m[1]].ativo = false; salvar(); return json(res, 200, db.cupons[m[1]]); }
        const u = url.pathname.match(/^\/admin\/usuarios\/([^/]+)\/(estender|suspender|liberar)$/);
        if (u && req.method === "POST") {
          const alvo = db.usuarios[decodeURIComponent(u[1])]; if (!alvo) return json(res, 404, { erro: "Usuário não existe." });
          if (u[2] === "estender") alvo.extraAte = Math.max(alvo.extraAte || 0, alvo.fim || agora(), agora()) + 7 * DIA;
          if (u[2] === "suspender") alvo.suspenso = true;
          if (u[2] === "liberar") alvo.suspenso = false;
          salvar(); return json(res, 200, { ...visivel(alvo), acesso: temAcesso(alvo, agora()) });
        }
      }
      json(res, 404, { erro: "Rota não existe." });
    } catch (e) { json(res, e.message === "JSON inválido" ? 400 : 502, { erro: e.message }); }
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { ADMIN_TOKEN, PACOTE = "com.leitorcorridas", GOOGLE_CONTA, DADOS = "dados.json", PORTA = "8080" } = process.env;
  if (!ADMIN_TOKEN) { console.error("Defina ADMIN_TOKEN."); process.exit(1); }
  const play = GOOGLE_CONTA ? criarPlay({ pacote: PACOTE, contaServico: JSON.parse(readFileSync(GOOGLE_CONTA, "utf8")) }) : null;
  createServer(criarApp({ play, adminToken: ADMIN_TOKEN, arquivo: DADOS })).listen(+PORTA, () => console.log(`Bizu servidor na porta ${PORTA}${play ? "" : " (sem Google Play)"}`));
}
