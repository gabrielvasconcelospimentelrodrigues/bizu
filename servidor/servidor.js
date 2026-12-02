// Servidor do Bizu (Node 20+, sem dependências). Variáveis de ambiente:
//   ADMIN_TOKEN        senha do painel admin (obrigatória)
//   GOOGLE_CLIENT_ID   ID do cliente OAuth "Web" do Google (para conferir o login com Google)
//   RESEND_KEY         chave da Resend para mandar o código por e-mail (sem ela, o código aparece só no log)
//   EMAIL_DE           remetente, ex.: "Bizu <nao-responda@seudominio.com.br>"
//   APPLE_BUNDLE       br.com.bizu.app (iPhone: Sign in with Apple e assinatura)
//   APPLE_RAIZ         caminho do certificado "Apple Root CA - G3" em PEM (apple.com/certificateauthority); sem ele, a assinatura do iPhone responde 503
//   PACOTE             com.leitorcorridas
//   GOOGLE_CONTA       caminho do JSON da conta de serviço do Google Play (sem isso, /validar responde 503)
//   DADOS              arquivo onde guardar os dados (padrão: dados.json)
//   PORTA              padrão 8080
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { criarPlay } from "./play.js";
import { DIA, cuponsIniciais, estadoDoGoogle, temAcesso, validarCupom, resumo } from "./nucleo.js";
import { criarVerificadorApple, criarVerificadorJWS, estadoDaApple, efeitoDaNotificacao } from "./apple.js";
import { sha, novoToken, novoCodigo, emailValido, validarPerfil, criarVerificadorGoogle, criarEnvioEmail, mesmoHash } from "./login.js";

const SESSAO_DIAS = 90, CODIGO_MIN = 10, CODIGO_TENTATIVAS = 5, CODIGO_INTERVALO = 60_000, CODIGO_POR_HORA = 5;

export function criarApp({ play, adminToken, arquivo, agora = () => Date.now(), verificarGoogle, enviarEmail, verificarApple, verificarJWS, appleBundle }) {
  const vazio = () => ({ contas: {}, usuarios: {}, cupons: cuponsIniciais(), sessoes: {}, codigos: {}, suporte: [] });
  const db = { ...vazio(), ...(existsSync(arquivo || "") ? JSON.parse(readFileSync(arquivo, "utf8")) : {}) };
  const salvar = () => arquivo && writeFileSync(arquivo, JSON.stringify(db, null, 1));
  const igual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const json = (res, cod, o) => { res.writeHead(cod, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(o)); };
  const corpo = req => new Promise((ok, no) => { let s = ""; req.on("data", d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(new Error("JSON inválido")); } }); });
  const semToken = u => ({ ...u, token: undefined });
  const completo = c => !!(c.nome && c.telefone);
  const publica = c => ({ id: c.id, email: c.email, nome: c.nome || "", nomeSugerido: c.nomeSugerido || "", telefone: c.telefone || "", provedor: c.provedor, perfilCompleto: completo(c) });

  function sessaoPara(contaId) {
    const token = novoToken(); db.sessoes[sha(token)] = { contaId, criado: agora() }; return token;
  }
  function autenticar(req) {
    const t = String(req.headers.authorization || "").replace(/^Bearer /, ""); if (!t) return null;
    const s = db.sessoes[sha(t)]; if (!s) return null;
    if (agora() - s.criado > SESSAO_DIAS * DIA) { delete db.sessoes[sha(t)]; return null; }
    return db.contas[s.contaId] || null;
  }
  function contaDoEmail(email, provedor, nomeSugerido) {
    email = String(email).trim().toLowerCase();
    let c = Object.values(db.contas).find(x => x.email === email);
    if (!c) { c = { id: randomBytes(8).toString("hex"), email, nome: "", telefone: "", provedor, criado: agora() }; db.contas[c.id] = c; }
    if (nomeSugerido && !c.nome) c.nomeSugerido = nomeSugerido;
    return c;
  }
  function contaDoApple(a, nomeSugerido) {
    let c = Object.values(db.contas).find(x => x.appleId === a.appleId);
    if (!c && a.email && a.emailConfirmado) c = Object.values(db.contas).find(x => x.email === a.email);
    if (!c) {
      if (!a.email) throw new Error("A Apple não informou seu e-mail. Entre pelo código por e-mail.");
      c = { id: randomBytes(8).toString("hex"), email: a.email, nome: "", telefone: "", provedor: "apple", criado: agora() }; db.contas[c.id] = c;
    }
    c.appleId = a.appleId;
    if (nomeSugerido && !c.nome) c.nomeSugerido = String(nomeSugerido).trim().slice(0, 80);
    return c;
  }
  const donoDaApple = original => Object.entries(db.usuarios).find(([, u]) => u.loja === "apple" && u.token === original);
  const removerConta = c => {
    delete db.contas[c.id]; delete db.usuarios[c.id]; delete db.codigos[c.email];
    for (const [h, s] of Object.entries(db.sessoes)) if (s.contaId === c.id) delete db.sessoes[h];
  };

  return async function tratar(req, res) {
    try {
      // O app (WebView, file://) e os painéis (outro endereço) chamam daqui: a proteção é o token, não há cookies.
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("access-control-allow-headers", "content-type, authorization");
      res.setHeader("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
      const url = new URL(req.url, "http://x"), rota = `${req.method} ${url.pathname}`;

      // ---- Sem login ----
      if (rota === "POST /v1/suporte") {
        // Aberto a quem não consegue entrar: não exige sessão. Com sessão, o pedido já vem ligado à conta.
        const b = await corpo(req), conta = autenticar(req), email = String(b.email || conta?.email || "").trim().toLowerCase();
        const assunto = ["codigo", "acesso", "cobranca", "outro"].includes(b.assunto) ? b.assunto : "outro", texto = String(b.mensagem || "").trim().slice(0, 2000);
        if (!emailValido(email)) return json(res, 400, { erro: "Digite um e-mail válido para eu poder responder." });
        if (texto.length < 10) return json(res, 400, { erro: "Conte um pouco mais para eu conseguir ajudar (mínimo 10 letras)." });
        db.suporte = (db.suporte || []).filter(t => agora() - t.criado < 90 * DIA);
        const recentes = db.suporte.filter(t => t.email === email && agora() - t.criado < 3_600_000).length;
        if (recentes >= 3) return json(res, 429, { erro: "Você já enviou alguns pedidos. Aguarde a nossa resposta por e-mail." });
        const t = { id: novoToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 12), criado: agora(), email, contaId: conta?.id || null, nome: String(b.nome || conta?.nome || "").trim().slice(0, 80), telefone: String(b.telefone || conta?.telefone || "").trim().slice(0, 20), assunto, mensagem: texto, resolvido: false };
        db.suporte.push(t); salvar(); return json(res, 200, { ok: true, protocolo: t.id.slice(0, 6).toUpperCase() });
      }
      if (rota === "POST /v1/cupom") { const { codigo } = await corpo(req); return json(res, 200, validarCupom(db.cupons, codigo)); }

      if (rota === "POST /v1/login/google") {
        if (!verificarGoogle) return json(res, 503, { erro: "Login com Google não configurado." });
        const { idToken } = await corpo(req);
        if (!idToken) return json(res, 400, { erro: "Falta o token do Google." });
        let g; try { g = await verificarGoogle(idToken); } catch (e) { return json(res, 401, { erro: e.message }); }
        const c = contaDoEmail(g.email, "google", g.nome); salvar();
        return json(res, 200, { sessao: sessaoPara(c.id), conta: publica(c) });
      }
      if (rota === "POST /v1/login/apple") {
        if (!verificarApple) return json(res, 503, { erro: "Login com Apple não configurado." });
        const { idToken, nome } = await corpo(req);
        if (!idToken) return json(res, 400, { erro: "Falta o token da Apple." });
        let c; try { c = contaDoApple(await verificarApple(idToken), nome); } catch (e) { return json(res, 401, { erro: e.message }); }
        salvar();
        return json(res, 200, { sessao: sessaoPara(c.id), conta: publica(c) });
      }
      if (rota === "POST /v1/login/email") {
        const { email: bruto } = await corpo(req), email = String(bruto || "").trim().toLowerCase();
        if (!emailValido(email)) return json(res, 400, { erro: "Digite um e-mail válido." });
        if (!enviarEmail) return json(res, 503, { erro: "Envio de e-mail não configurado." });
        const k = db.codigos[email] || { envios: [] };
        k.envios = k.envios.filter(t => agora() - t < 3600_000);
        if (k.envios.length && agora() - k.envios.at(-1) < CODIGO_INTERVALO) return json(res, 429, { erro: "Espere 1 minuto para pedir outro código." });
        if (k.envios.length >= CODIGO_POR_HORA) return json(res, 429, { erro: "Muitos pedidos. Tente de novo mais tarde." });
        const codigo = novoCodigo();
        k.hash = sha(email + ":" + codigo); k.exp = agora() + CODIGO_MIN * 60_000; k.tentativas = 0; k.envios.push(agora()); db.codigos[email] = k;
        await enviarEmail(email, codigo); salvar();
        return json(res, 200, { ok: true });                        // responde igual exista a conta ou não
      }
      if (rota === "POST /v1/login/codigo") {
        const b = await corpo(req), email = String(b.email || "").trim().toLowerCase(), k = db.codigos[email];
        if (!k || !k.hash || agora() > k.exp) return json(res, 401, { erro: "Código vencido. Peça outro." });
        if (k.tentativas >= CODIGO_TENTATIVAS) { delete k.hash; salvar(); return json(res, 429, { erro: "Muitas tentativas. Peça outro código." }); }
        if (!mesmoHash(sha(email + ":" + String(b.codigo || "").trim()), k.hash)) { k.tentativas++; salvar(); return json(res, 401, { erro: "Código errado." }); }
        delete k.hash; const c = contaDoEmail(email, "email"); salvar();
        return json(res, 200, { sessao: sessaoPara(c.id), conta: publica(c) });
      }

      // ---- Notificações do Google Play (Pub/Sub): relê o estado direto no Google, então não dá para forjar acesso ----
      if (rota === "POST /v1/rtdn") {
        if (!play) return json(res, 503, { erro: "Google Play não configurado." });
        const msg = (await corpo(req)).message?.data;
        const ev = msg ? JSON.parse(Buffer.from(msg, "base64").toString()) : null;
        const t = ev?.subscriptionNotification?.purchaseToken;
        const dono = t && Object.entries(db.usuarios).find(([, u]) => u.token === t);
        if (dono) { Object.assign(db.usuarios[dono[0]], estadoDoGoogle(await play.assinatura(t), { agora: agora() })); salvar(); }
        return json(res, 200, { ok: true });
      }

      // ---- Notificações da App Store (V2): a Apple assina; conferimos a assinatura antes de mexer em qualquer coisa ----
      if (rota === "POST /v1/apple/notificacoes") {
        if (!verificarJWS) return json(res, 503, { erro: "App Store não configurada." });
        let n, tx, ren;
        try {
          n = verificarJWS((await corpo(req)).signedPayload);
          if (appleBundle && n.data?.bundleId !== appleBundle) throw new Error("Pacote diferente.");
          tx = verificarJWS(n.data.signedTransactionInfo);
          ren = n.data.signedRenewalInfo ? verificarJWS(n.data.signedRenewalInfo) : null;
        } catch (e) { return json(res, 400, { erro: e.message }); }
        const dono = donoDaApple(String(tx.originalTransactionId));
        if (dono) {
          const ef = efeitoDaNotificacao(n.notificationType, n.subtype);
          const e = estadoDaApple(ef.revogada ? { ...tx, revocationDate: tx.revocationDate || agora() } : tx, { agora: agora(), renovacao: ren, falhou: ef.falhou });
          Object.assign(db.usuarios[dono[0]], e); salvar();
        }
        return json(res, 200, { ok: true });
      }

      // ---- Admin ----
      if (url.pathname.startsWith("/admin/")) {
        const auth = String(req.headers.authorization || "").replace(/^Bearer /, "");
        if (!adminToken || !igual(auth, adminToken)) return json(res, 401, { erro: "Não autorizado." });
        const linha = c => { const u = db.usuarios[c.id]; return { ...c, estado: "nenhuma", ...(u ? semToken(u) : {}), id: c.id, acesso: temAcesso(u, agora()) }; };
        if (rota === "GET /admin/resumo") return json(res, 200, { ...resumo(db.usuarios, agora()), cadastros: Object.keys(db.contas).length });
        if (rota === "GET /admin/usuarios") {
          const q = (url.searchParams.get("q") || "").toLowerCase().replace(/\s+/g, " "), est = url.searchParams.get("estado");
          const dig = q.replace(/\D/g, "");
          return json(res, 200, Object.values(db.contas).map(linha).filter(u => (!est || u.estado === est) &&
            (!q || `${u.nome} ${u.email}`.toLowerCase().includes(q) || (dig.length >= 4 && u.telefone.includes(dig)))));
        }
        if (rota === "GET /admin/suporte") return json(res, 200, (db.suporte || []).filter(t => url.searchParams.get("todos") || !t.resolvido).sort((a, b) => b.criado - a.criado));
        { const m = rota.match(/^POST \/admin\/suporte\/([^/]+)\/resolver$/); if (m) { const t = (db.suporte || []).find(x => x.id === m[1]); if (!t) return json(res, 404, { erro: "Pedido não encontrado." }); t.resolvido = true; salvar(); return json(res, 200, t); } }
        { const m = rota.match(/^POST \/admin\/usuarios\/([^/]+)\/trocar-email$/); if (m) {
          // Recuperação de conta: a pessoa perdeu o e-mail/Google. Depois de conferir quem é (nome e celular), o admin passa a conta para o e-mail novo.
          const c = db.contas[m[1]]; if (!c) return json(res, 404, { erro: "Conta não encontrada." });
          const novo = String((await corpo(req)).email || "").trim().toLowerCase();
          if (!emailValido(novo)) return json(res, 400, { erro: "E-mail inválido." });
          if (Object.values(db.contas).some(x => x.id !== c.id && x.email === novo)) return json(res, 409, { erro: "Esse e-mail já tem outra conta." });
          delete db.codigos[c.email]; c.email = novo; c.provedor = "email";
          for (const [h, s] of Object.entries(db.sessoes)) if (s.contaId === c.id) delete db.sessoes[h];   // derruba quem estava logado
          salvar(); return json(res, 200, { ok: true, email: novo });
        } }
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
          const c = db.contas[decodeURIComponent(u[1])]; if (!c) return json(res, 404, { erro: "Usuário não existe." });
          const alvo = db.usuarios[c.id] || (db.usuarios[c.id] = { estado: "nenhuma" });
          if (u[2] === "estender") alvo.extraAte = Math.max(alvo.extraAte || 0, alvo.fim || agora(), agora()) + 7 * DIA;
          if (u[2] === "suspender") alvo.suspenso = true;
          if (u[2] === "liberar") alvo.suspenso = false;
          salvar(); return json(res, 200, linha(c));
        }
        return json(res, 404, { erro: "Rota não existe." });
      }

      // ---- Com login (Authorization: Bearer <sessão>) ----
      if (url.pathname.startsWith("/v1/")) {
        const conta = autenticar(req);
        if (!conta) return json(res, 401, { erro: "Entre na sua conta.", codigo: "login" });

        if (rota === "POST /v1/sair") { delete db.sessoes[sha(String(req.headers.authorization).replace(/^Bearer /, ""))]; salvar(); return json(res, 200, { ok: true }); }
        if (rota === "GET /v1/conta") { const u = db.usuarios[conta.id]; return json(res, 200, { ...publica(conta), assinatura: u ? { acesso: temAcesso(u, agora()), ...semToken(u) } : null }); }
        if (rota === "PUT /v1/conta") {
          const p = validarPerfil(await corpo(req)); if (!p.ok) return json(res, 400, { erro: p.erro });
          if (Object.values(db.contas).some(c => c.id !== conta.id && c.telefone === p.telefone)) return json(res, 409, { erro: "Esse celular já está em outra conta." });
          Object.assign(conta, { nome: p.nome, telefone: p.telefone }); delete conta.nomeSugerido; salvar();
          return json(res, 200, publica(conta));
        }
        // LGPD: cópia dos dados e exclusão da conta
        if (rota === "GET /v1/conta/exportar") { const u = db.usuarios[conta.id]; return json(res, 200, { conta: publica(conta), criadaEm: conta.criado, assinatura: u ? semToken(u) : null }); }
        if (rota === "DELETE /v1/conta") { removerConta(conta); salvar(); return json(res, 200, { ok: true }); }

        if (rota === "POST /v1/assinatura/validar") {
          if (!completo(conta)) return json(res, 403, { erro: "Complete seu cadastro (nome e celular) antes de assinar.", codigo: "perfil" });
          if (!play) return json(res, 503, { erro: "Google Play não configurado." });
          const { token, cupom } = await corpo(req);
          if (!token) return json(res, 400, { erro: "Falta o token da compra." });
          const c = cupom ? validarCupom(db.cupons, cupom) : null;
          const e = estadoDoGoogle(await play.assinatura(token), { agora: agora(), diasTeste: c?.ok ? c.dias : undefined });
          if (e.estado === "nenhuma") return json(res, 200, { acesso: false, estado: "nenhuma" });
          const antes = db.usuarios[conta.id], k = c?.ok ? String(cupom).trim().toUpperCase() : null;
          if (k && antes?.cupom !== k) db.cupons[k].usos++;
          db.usuarios[conta.id] = { ...antes, ...e, token, cupom: k || antes?.cupom, criado: antes?.criado || agora() };
          salvar();
          if (e.produto) play.confirmar?.(e.produto, token).catch(() => {});
          return json(res, 200, { acesso: temAcesso(db.usuarios[conta.id], agora()), ...semToken(db.usuarios[conta.id]) });
        }
        if (rota === "POST /v1/assinatura/validar-apple") {
          if (!completo(conta)) return json(res, 403, { erro: "Complete seu cadastro (nome e celular) antes de assinar.", codigo: "perfil" });
          if (!verificarJWS) return json(res, 503, { erro: "App Store não configurada." });
          let tx; try { tx = verificarJWS((await corpo(req)).transacao); } catch (e) { return json(res, 400, { erro: e.message }); }
          if (appleBundle && tx.bundleId !== appleBundle) return json(res, 400, { erro: "Compra de outro aplicativo." });
          const original = String(tx.originalTransactionId || "");
          const outro = donoDaApple(original);
          if (outro && outro[0] !== conta.id) return json(res, 409, { erro: "Essa assinatura já está em outra conta do Bizu." });
          const e = estadoDaApple(tx, { agora: agora() });
          if (e.estado === "nenhuma") return json(res, 200, { acesso: false, estado: "nenhuma" });
          const antes = db.usuarios[conta.id];
          db.usuarios[conta.id] = { ...antes, ...e, token: original, criado: antes?.criado || agora() };
          salvar();
          return json(res, 200, { acesso: temAcesso(db.usuarios[conta.id], agora()), ...semToken(db.usuarios[conta.id]) });
        }
        if (rota === "GET /v1/assinatura") {
          const u = db.usuarios[conta.id]; return json(res, 200, u ? { acesso: temAcesso(u, agora()), ...semToken(u) } : { acesso: false, estado: "nenhuma" });
        }
      }
      json(res, 404, { erro: "Rota não existe." });
    } catch (e) { json(res, e.message === "JSON inválido" ? 400 : 502, { erro: e.message }); }
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { ADMIN_TOKEN, PACOTE = "com.leitorcorridas", GOOGLE_CONTA, GOOGLE_CLIENT_ID, RESEND_KEY, EMAIL_DE, DADOS = "dados.json", PORTA = "8080" } = process.env;
  if (!ADMIN_TOKEN) { console.error("Defina ADMIN_TOKEN."); process.exit(1); }
  const play = GOOGLE_CONTA ? criarPlay({ pacote: PACOTE, contaServico: JSON.parse(readFileSync(GOOGLE_CONTA, "utf8")) }) : null;
  const verificarGoogle = GOOGLE_CLIENT_ID ? criarVerificadorGoogle({ clientId: GOOGLE_CLIENT_ID }) : null;
  const enviarEmail = criarEnvioEmail({ chave: RESEND_KEY, de: EMAIL_DE });
  const { APPLE_BUNDLE, APPLE_RAIZ } = process.env;
  const verificarApple = APPLE_BUNDLE ? criarVerificadorApple({ clientIds: [APPLE_BUNDLE] }) : null;
  const verificarJWS = APPLE_RAIZ ? criarVerificadorJWS({ raizPem: readFileSync(APPLE_RAIZ, "utf8") }) : null;
  createServer(criarApp({ play, adminToken: ADMIN_TOKEN, arquivo: DADOS, verificarGoogle, enviarEmail, verificarApple, verificarJWS, appleBundle: APPLE_BUNDLE }))
    .listen(+PORTA, () => console.log(`Bizu servidor na porta ${PORTA}${play ? "" : " (sem Google Play)"}${verificarGoogle ? "" : " (sem login Google)"}${RESEND_KEY ? "" : " (e-mail só no log)"}`));
}
