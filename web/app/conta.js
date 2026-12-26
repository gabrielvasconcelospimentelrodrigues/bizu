// Bizu — conta: entrar com Google (ou e-mail com código) e completar o cadastro (nome e celular).
// Obrigatório para usar o app quando há servidor ou Supabase em config.js. Sem nenhum dos dois, tudo isso é pulado (modo local).
(function () {
  const SERVIDOR = ((window.BIZU_CONFIG || {}).servidor || "").replace(/\/$/, "");
  const B = window.Android, SES = "bizuSessao", CONTA = "bizuConta", IOS = window.BIZU_PLATAFORMA === "ios";
  const sessao = () => { try { return localStorage.getItem(SES) || ""; } catch { return ""; } };
  const guardar = t => {
    try { t ? localStorage.setItem(SES, t) : localStorage.removeItem(SES); } catch {}
    if (!t && B && B.guardarChavePresenca) try { B.guardarChavePresenca(""); } catch {} // saiu: o mapa de online para de contar
  };
  const lerConta = () => { try { return JSON.parse(localStorage.getItem(CONTA)); } catch { return null; } };
  const guardarConta = c => {
    try { c ? localStorage.setItem(CONTA, JSON.stringify(c)) : localStorage.removeItem(CONTA); } catch {}
    if (c) document.dispatchEvent(new CustomEvent("bizu-conta", { detail: c })); // assinatura.js usa o início do teste
    if (c) chavePresenca();
  };
  /** Android: chave do "estou online" (cidade e bairro, para o mapa do painel admin). Pede uma vez por login. */
  let pedindoChave = false;
  async function chavePresenca() {
    if (pedindoChave || !SUPA || !B || !B.temChavePresenca || B.temChavePresenca() || !sessao()) return;
    pedindoChave = true;
    try { if (await renovar()) { const r = await supa("/rest/v1/rpc/presenca_chave", {}); if (r.s === 200 && typeof r.j === "string") B.guardarChavePresenca(r.j); } }
    catch {} finally { pedindoChave = false; }
  }
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const aviso = t => (window.aviso ? window.aviso(t) : 0);

  // ===== Supabase (contas, código por e-mail e cadastro), sem servidor próprio =====
  // config.js: supabaseUrl + supabaseChave (a chave "anon public": pode ficar no app, quem protege é o RLS).
  // As tabelas e funções estão em supabase/schema.sql.
  const CFG = window.BIZU_CONFIG || {};
  const SUPA = (CFG.supabaseUrl || "").replace(/\/$/, ""), SUPA_CHAVE = CFG.supabaseChave || "";
  const ATIVO = !!(SERVIDOR || (SUPA && SUPA_CHAVE));
  // E-mail e senha (padrão no Supabase): não depende de enviar e-mail. loginPorCodigo: true volta ao código de 6 números
  // (precisa de SMTP próprio no Supabase, senão o e-mail não traz o código).
  const SENHA = !!(SUPA && SUPA_CHAVE) && CFG.loginPorCodigo !== true;
  const lerSes = () => { try { return JSON.parse(sessao()); } catch { return null; } };
  function guardarSes(j) {
    guardar(JSON.stringify({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000,
      uid: j.user && j.user.id, email: j.user && j.user.email }));
  }
  async function supa(caminho, corpo, metodo, extra) {
    const s = lerSes(), login = caminho.startsWith("/auth/v1/") && !caminho.startsWith("/auth/v1/logout");
    const h = Object.assign({ apikey: SUPA_CHAVE, "content-type": "application/json", authorization: "Bearer " + ((!login && s && s.access) || SUPA_CHAVE) }, extra || {});
    const r = await fetch(SUPA + caminho, { method: metodo || (corpo !== undefined ? "POST" : "GET"), headers: h, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
    return { s: r.status, j: await r.json().catch(() => null) };
  }
  /** O acesso do Supabase vence em 1 hora: renova sozinho com o refresh token. */
  async function renovar() {
    const s = lerSes(); if (!s || !s.refresh) return false;
    if (Date.now() < s.exp - 60000) return true;
    const r = await supa("/auth/v1/token?grant_type=refresh_token", { refresh_token: s.refresh });
    if (r.s === 400 || r.s === 401) { guardar(""); guardarConta(null); return false; }
    if (r.s !== 200 || !r.j || !r.j.access_token) throw new Error("sem conexão com o Supabase"); // tenta de novo depois
    guardarSes(r.j); return true;
  }
  const celular = t => { const d = String(t || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""); return d ? "+55" + d : ""; };
  async function contaSupa() {
    const s = lerSes();
    const r = await supa(`/rest/v1/perfis?id=eq.${encodeURIComponent(s.uid)}&select=nome,telefone,teste_inicio,extra_dias,suspenso,cupom,pago_ate`);
    if (r.s === 401) { guardar(""); guardarConta(null); return { _s: 401, codigo: "login" }; }
    if (r.s !== 200) return { _s: r.s, erro: "Não consegui falar com o servidor." };
    const p = (r.j || [])[0] || {};
    let parceiro = null;   // benefício de parceiro (cupom/link): nome só se o parceiro autorizou mostrar
    try { const m = await supa("/rest/v1/rpc/meu_parceiro", {}); if (m.s === 200 && m.j) parceiro = m.j; } catch {}
    return { _s: 200, email: s.email, parceiro, nome: p.nome || "", telefone: p.telefone || "", perfilCompleto: !!(p.nome && p.telefone),
      testeInicio: p.teste_inicio ? Date.parse(p.teste_inicio) : null, // gravado pelo servidor no 1º cadastro
      testeDias: 7 + (p.extra_dias || 0), suspenso: !!p.suspenso, cupom: p.cupom || null,
      pagoAte: p.pago_ate ? Date.parse(p.pago_ate) : null };   // assinatura paga por Pix (confirmada no painel) // cupom e cortesia do admin somam dias
  }
  async function entrouSupa(r, erro) {
    if (r.s !== 200 || !r.j || !r.j.access_token) return { _s: r.s, erro };
    guardarSes(r.j);
    return { _s: 200, sessao: sessao(), conta: await contaSupa() };
  }
  /** Mesmas rotas do servidor/ (assim o resto do app não muda), feitas direto no Supabase. */
  async function apiSupa(caminho, corpo, metodo) {
    if (caminho === "/v1/login/email") {
      const r = await supa("/auth/v1/otp", { email: corpo.email, create_user: true });
      return r.s === 200 ? { _s: 200 } : { _s: r.s, erro: r.s === 429 ? "Muitos pedidos seguidos. Espere 1 minuto e tente de novo." : "Não consegui enviar o código." };
    }
    if (caminho === "/v1/login/senha") {
      if (corpo.criar) {
        const r = await supa("/auth/v1/signup", { email: corpo.email, password: corpo.senha });
        if (r.s === 200 && r.j && r.j.access_token) return entrouSupa(r, "");
        const m = JSON.stringify(r.j || "");
        if (/already|registered|exists/i.test(m)) return { _s: 409, erro: "Esse e-mail já tem conta. Toque em \"Já tenho conta\" e entre com a senha." };
        if (r.s === 200) return { _s: 403, erro: "Conta criada, mas o Supabase pediu confirmação por e-mail. Desligue \"Confirm email\" no painel do Supabase." };
        if (/password/i.test(m)) return { _s: 422, erro: "A senha precisa ter pelo menos 6 letras ou números." };
        return { _s: r.s, erro: r.s === 429 ? "Muitas tentativas. Espere 1 minuto." : "Não consegui criar a conta agora." };
      }
      const r = await supa("/auth/v1/token?grant_type=password", { email: corpo.email, password: corpo.senha });
      if (r.s === 400 && /confirm/i.test(JSON.stringify(r.j || ""))) return { _s: 403, erro: "Essa conta ainda não foi confirmada por e-mail." };
      return entrouSupa(r, r.s === 400 ? "E-mail ou senha errados." : r.s === 429 ? "Muitas tentativas. Espere 1 minuto." : "Não consegui entrar agora.");
    }
    if (caminho === "/v1/senha/recuperar") {   // manda o código (e o link) de nova senha para o e-mail
      const r = await supa("/auth/v1/recover", { email: corpo.email });
      return r.s === 200 ? { _s: 200 } : { _s: r.s, erro: r.s === 429 ? "Muitos pedidos seguidos. Espere 1 minuto e tente de novo." : "Não consegui mandar o e-mail agora." };
    }
    if (caminho === "/v1/senha/confirmar") {   // código do e-mail + senha nova: entra já com a senha trocada
      const r = await supa("/auth/v1/verify", { type: "recovery", email: corpo.email, token: corpo.codigo });
      if (r.s !== 200 || !r.j || !r.j.access_token) return { _s: r.s, erro: "Código errado ou vencido. Peça outro." };
      const t = await supa("/auth/v1/user", { password: corpo.senha }, "PUT", { authorization: "Bearer " + r.j.access_token });
      if (t.s !== 200) return { _s: t.s, erro: /password/i.test(JSON.stringify(t.j || "")) ? "Escolha uma senha diferente, com pelo menos 6 letras ou números." : "Não consegui trocar a senha agora." };
      return entrouSupa(r, "");
    }
    if (caminho === "/v1/login/codigo")
      return entrouSupa(await supa("/auth/v1/verify", { type: "email", email: corpo.email, token: corpo.codigo }), "Código errado ou vencido. Peça outro.");
    if (caminho === "/v1/login/google")
      return entrouSupa(await supa("/auth/v1/token?grant_type=id_token", { provider: "google", id_token: corpo.idToken }), "Não consegui entrar com o Google.");
    if (caminho === "/v1/login/apple")   // iPhone: precisa ligar o provedor Apple no Supabase
      return entrouSupa(await supa("/auth/v1/token?grant_type=id_token", { provider: "apple", id_token: corpo.idToken }), "Não consegui entrar com a Apple.");
    if (caminho === "/v1/suporte") {
      const r = await supa("/rest/v1/rpc/abrir_suporte", { p_email: corpo.email, p_assunto: corpo.assunto, p_mensagem: corpo.mensagem,
        p_nome: corpo.nome || null, p_telefone: corpo.telefone || null });
      return r.s === 200 ? { _s: 200, protocolo: r.j } : { _s: r.s, erro: "Não consegui enviar agora." };
    }
    // Daqui para baixo precisa estar logado
    if (!(await renovar())) return { _s: 401, codigo: "login" };
    const s = lerSes();
    if (caminho === "/v1/conta" && metodo === "PUT") {
      const r = await supa("/rest/v1/perfis", { id: s.uid, email: s.email, nome: corpo.nome, telefone: celular(corpo.telefone) }, "POST",
        { prefer: "resolution=merge-duplicates,return=minimal" });
      if (r.s >= 200 && r.s < 300) return contaSupa();
      return { _s: r.s, erro: r.s === 409 ? "Esse celular já está em outra conta. Use outro ou fale com o suporte." : "Não consegui salvar." };
    }
    if (caminho === "/v1/conta" && metodo === "DELETE") {
      const r = await supa("/rest/v1/rpc/apagar_minha_conta", {});
      return r.s >= 200 && r.s < 300 ? { _s: 200 } : { _s: r.s, erro: "Não consegui apagar agora." };
    }
    if (caminho === "/v1/conta") return contaSupa();
    if (caminho === "/v1/cupom") {
      const r = await supa("/rest/v1/rpc/usar_cupom", { p_codigo: corpo.codigo, p_origem: corpo.origem || "cupom" });
      if (r.s === 200) { const c = await contaSupa(); if (c._s === 200) guardarConta(c); return { _s: 200, ok: true, dias: r.j }; }
      return { _s: r.s, ok: false, erro: (r.j && r.j.message) || "Não consegui conferir o cupom." };
    }
    if (caminho === "/v1/sair") { await supa("/auth/v1/logout", {}); return { _s: 200 }; }
    if (caminho === "/v1/pesquisa") {
      const r = await supa("/rest/v1/rpc/salvar_pesquisa", { p_respostas: corpo });
      return r.s >= 200 && r.s < 300 ? { _s: 200 } : { _s: r.s };
    }
    return { _s: 404 };
  }

  /** Chama o servidor já com a sessão. Sempre devolve um objeto; `_s` é o status HTTP. Lança erro se não houver internet. */
  async function api(caminho, corpo, metodo) {
    if (SUPA && SUPA_CHAVE) return apiSupa(caminho, corpo, metodo);
    const h = { "content-type": "application/json" }, t = sessao(); if (t) h.authorization = "Bearer " + t;
    const r = await fetch(SERVIDOR + caminho, { method: metodo || (corpo !== undefined ? "POST" : "GET"), headers: h, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({})); j._s = r.status;
    if (r.status === 401 && t && j.codigo === "login") { guardar(""); guardarConta(null); }
    return j;
  }

  const el = document.createElement("div");
  el.id = "cta"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Sua conta no Bizu");
  document.body.appendChild(el);
  const ctx = { tela: "", email: "", depois: null, conta: null, espera: 0, timer: 0 };

  const G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  const APPLE = '<span aria-hidden="true" style="font-size:24px;line-height:1;margin-top:-3px"></span>'; // logo da Apple (só existe nas fontes da Apple, que é onde esse botão aparece)
  const appleOk = () => !!(B && B.entrarComApple && window.BIZU_PLATAFORMA === "ios");
  const googleOk = () => !!(B && B.entrarComGoogle && B.loginGoogleDisponivel && B.loginGoogleDisponivel());
  const TOPO_IC = { festa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>', susto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>', dormindo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>' };
  const topo = (img, curto) => `<div class="topo f-${img}${curto ? " curto" : ""}">${img === "ativo" ? '<span class="topo-ic logo"><img src="img/logo.webp" alt=""></span>' : `<span class="topo-ic">${TOPO_IC[img] || TOPO_IC.festa}</span>`}</div>`;
  const voltar = a => `<button class="voltar-c" data-a="${a}" aria-label="Voltar">‹</button>`;
  const LEGAL = '<p class="mini">Usamos seu e-mail e celular só para identificar sua conta e avisar sobre o teste e a cobrança. Ao continuar você aceita os Termos de uso e a Política de privacidade.</p>';
  const SUPORTE_CONTATO = () => (CFG.suporteWhatsapp ? `<a class="sec" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="https://wa.me/${esc(CFG.suporteWhatsapp)}" target="_blank" rel="noopener">Prefere WhatsApp? Chamar agora</a>` : "") + (CFG.suporteEmail ? `<p class="mini">Ou escreva para <a href="mailto:${esc(CFG.suporteEmail)}">${esc(CFG.suporteEmail)}</a></p>` : "");
  const erro = '<p class="erro-c" id="erroC" role="alert" aria-live="polite"></p>';

  const T = {
    // Porta de entrada (deslogado): animação do cartão + entrar com Apple/Google/e-mail, criar conta e ajuda
    entrar() {
      const g = googleOk(), a = appleOk();
      return `<div class="tela porta">
        <div class="palco" aria-hidden="true"><div class="brilho"></div>
          <div class="pilha">
            <div class="of of1"><span class="fx boa"><i>BOA</i><small>Pode aceitar</small></span><b>R$ 22,40</b><em class="v">Lucro +R$ 9,17</em></div>
            <div class="of of2"><span class="fx media"><i>MÉDIA</i><small>Pense antes</small></span><b>R$ 14,90</b><em class="m">Lucro +R$ 3,10</em></div>
            <div class="of of3"><span class="fx ruim"><i>RUIM</i><small>Melhor passar</small></span><b>R$ 8,30</b><em class="r">Prejuízo</em></div>
          </div>
          <img class="marca" src="img/simbolo.svg" alt="" width="44" height="44">
        </div>
        <div class="corpo"><span class="pill-g">7 dias grátis</span>
          <h1>${ctx.jaTenho ? "Entre na sua conta" : "O palpite certo antes de aceitar a corrida"}</h1>
          <p class="sub">Entre para começar. Seus ajustes ficam guardados na sua conta.</p>
          ${a ? `<button class="btn-a" data-a="apple">${APPLE}Continuar com a Apple</button>` : ""}
          ${g ? `<button class="btn-g" data-a="google">${G}Continuar com Google</button>` : ""}
          <button class="${a || g ? "sec" : "cta"}" data-a="emailEntrar">Entrar com e-mail</button>${erro}
          <div class="porta-pe"><button class="link" data-a="criar">Não tenho conta</button><button class="link" data-a="ajuda">Preciso de ajuda</button></div>
          ${LEGAL}</div></div>`;
    },
    criar() {
      const g = googleOk(), a = appleOk();
      return `<div class="tela">${voltar("entrar")}${topo("festa", true)}<div class="corpo"><h1>Crie sua conta</h1>
        <p class="sub">Leva menos de 1 minuto e o teste de 7 dias começa na hora. Escolha como prefere:</p>
        ${a ? `<button class="btn-a" data-a="apple">${APPLE}Criar com a Apple</button>` : ""}
        ${g ? `<button class="btn-g" data-a="google">${G}Criar com Google</button>` : ""}
        <button class="cta" data-a="emailCriar">Criar com e-mail e senha</button>${erro}
        ${a || g ? `<p class="mini">Com ${a ? "a Apple" : "o Google"} você não precisa criar senha.</p>` : ""}
        <button class="link" data-a="emailEntrar">Já tenho conta</button>${LEGAL}</div></div>`;
    },
    recuperar() {
      const g = googleOk(), a = appleOk();
      return `<div class="tela">${voltar("emailEntrar")}${topo("susto", true)}<div class="corpo"><h1>Esqueceu a senha?</h1>
        <p class="sub">Sem problema. Escolha o jeito que funciona para você:</p>
        <div class="card-c rec"><h3>1. Receber um código no e-mail</h3><p>Mando um código de 6 números e você cria uma senha nova aqui mesmo.</p>
          <div><label for="inEmail">E-mail da conta</label><input id="inEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="voce@email.com" value="${esc(ctx.email)}"></div>
          ${erro}<button class="cta" data-a="recEnviar" id="btnRec">Mandar código</button></div>
        ${a || g ? `<div class="card-c rec"><h3>2. Entrou com ${a && g ? "a Apple ou o Google" : a ? "a Apple" : "o Google"}?</h3><p>Essas contas não têm senha. É só entrar por lá de novo.</p>
          ${a ? `<button class="btn-a" data-a="apple">${APPLE}Continuar com a Apple</button>` : ""}${g ? `<button class="btn-g" data-a="google">${G}Continuar com Google</button>` : ""}</div>` : ""}
        <div class="card-c rec"><h3>${a || g ? "3" : "2"}. Perdeu o acesso ao e-mail?</h3><p>Eu confiro seu nome e o celular do cadastro e passo a conta para um e-mail novo.</p>
          <button class="sec" data-a="suporteAcesso">Pedir ajuda ao suporte</button></div></div></div>`;
    },
    recCodigo() {
      return `<div class="tela">${voltar("recuperar")}${topo("ativo", true)}<div class="corpo"><h1>Crie sua senha nova</h1>
        <p class="sub">Mandei um código para <b>${esc(ctx.email)}</b>. Olhe também o spam e a aba Promoções.</p>
        <div><label for="inCod">Código de 6 números</label><input id="inCod" class="cod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······"></div>
        <div><label for="inSenha">Senha nova</label><input id="inSenha" type="password" autocomplete="new-password" placeholder="Pelo menos 6 letras ou números"></div>
        <button class="link" data-a="verSenha" id="btnVerSenha" style="align-self:flex-start;margin-top:-6px">Mostrar senha</button>${erro}
        <button class="cta" data-a="recConfirmar" id="btnRecOk">Salvar senha e entrar</button>
        <button class="link" data-a="recReenviar" id="btnReenv">Reenviar código</button>
        <button class="link" data-a="suporteAcesso">O código não chegou</button></div></div>`;
    },
    email() {
      // Apple/Google também na tela do e-mail (só onde existem: Apple no iPhone, Google no Android)
      const social = v => { const g = googleOk(), a = appleOk(); return a || g ? `<p class="ou">ou</p>${a ? `<button class="btn-a" data-a="apple">${APPLE}${v} a Apple</button>` : ""}${g ? `<button class="btn-g" data-a="google">${G}${v} Google</button>` : ""}` : ""; };
      if (SENHA) {
        const criar = ctx.criar !== false;
        return `<div class="tela">${voltar(criar ? "criar" : "entrar")}${topo("ativo", true)}<div class="corpo"><h1>${criar ? "Crie sua conta" : "Entre na sua conta"}</h1>
          <p class="sub">${criar ? "Use seu e-mail e crie uma senha. Com eles você entra no Bizu em qualquer celular." : "Use o e-mail e a senha que você cadastrou."}</p>
          <div><label for="inEmail">E-mail</label><input id="inEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="voce@email.com" value="${esc(ctx.email)}"></div>
          <div><label for="inSenha">${criar ? "Crie uma senha" : "Senha"}</label><input id="inSenha" type="password" autocomplete="${criar ? "new-password" : "current-password"}" placeholder="${criar ? "Pelo menos 6 letras ou números" : "Sua senha"}"></div>
          <button class="link" data-a="verSenha" id="btnVerSenha" style="align-self:flex-start;margin-top:-6px">Mostrar senha</button>${erro}
          <button class="cta" data-a="enviar" id="btnEnviar">${criar ? "Criar conta" : "Entrar"}</button>
          ${social(criar ? "Criar com" : "Continuar com")}
          <button class="link" data-a="trocarModo">${criar ? "Já tenho conta" : "Ainda não tenho conta"}</button>
          <button class="link" data-a="${criar ? "ajuda" : "esqueci"}">${criar ? "Precisa de ajuda?" : "Esqueci minha senha"}</button></div></div>`;
      }
      return `<div class="tela">${voltar("entrar")}${topo("ativo", true)}<div class="corpo"><h1>Qual é o seu e-mail?</h1><p class="sub">Vou te mandar um código de 6 números. Não precisa criar senha.</p>
        <div><label for="inEmail">E-mail</label><input id="inEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="voce@email.com" value="${esc(ctx.email)}"></div>${erro}
        <button class="cta" data-a="enviar" id="btnEnviar">Enviar código</button>${social("Continuar com")}<button class="link" data-a="ajuda">Não consigo entrar</button></div></div>`;
    },
    codigo() {
      return `<div class="tela">${voltar("email")}${topo("ativo", true)}<div class="corpo"><h1>Digite o código</h1><p class="sub">Mandei para <b>${esc(ctx.email)}</b>. Confira também a caixa de spam. Ele vale por 10 minutos.</p>
        <div><label for="inCod">Código de 6 números</label><input id="inCod" class="cod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······"></div>${erro}
        <button class="cta" data-a="confirmar" id="btnConf">Entrar</button><button class="link" data-a="reenviar" id="btnReenv">Reenviar código</button><button class="link" data-a="ajuda">O código não chegou?</button></div></div>`;
    },
    minha() {
      const c = lerConta() || {}, ini = (c.nome || c.email || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("");
      const A = window.bizuAssinatura, st = A ? A.ler() : {}, d = st.fim ? Math.max(0, Math.ceil((st.fim - Date.now()) / 864e5)) : 0;
      const ass = { teste: `Teste grátis · faltam ${d} ${d === 1 ? "dia" : "dias"}`, ativa: `Ativa · ${st.plano === "anual" ? "anual" : st.plano === "semestral" ? "semestral" : "mensal"}`, cancelada: "Cancelada", falha: "Cobrança recusada", vencida: "Teste terminou" }[st.estado] || "Sem assinatura";
      const linha = (r, v) => `<div class="pf-l"><span>${r}</span><b>${v}</b></div>`;
      return `<div class="tela">${voltar("fechar")}<div class="corpo pf">
        <div class="pf-topo"><span class="pf-av">${esc(ini)}</span><h1>${esc(c.nome || "Meu perfil")}</h1><p class="sub">${esc(c.email || "")}</p></div>
        <div class="pf-bloco"><h3>Seus dados</h3>${linha("Nome", esc(c.nome || "—"))}${linha("E-mail", esc(c.email || "—"))}${linha("Celular", esc(mascara((c.telefone || "").replace(/^\+55/, "")) || "—"))}
          <button class="cta" data-a="editarDados">Editar meus dados</button></div>
        ${A ? `<div class="pf-bloco"><h3>Assinatura</h3>${linha("Situação", esc(ass))}<button class="sec" data-a="verAssinatura">Ver minha assinatura</button></div>` : ""}
        <div class="pf-bloco"><h3>Conta</h3>
          <button class="sec" data-a="sairConta">Sair da conta</button><p class="mini">Desconecta este celular. Seus dados e sua assinatura continuam guardados: é só entrar de novo.</p>
          <button class="sec pf-perigo" data-a="apagarPedir">Excluir minha conta</button></div></div></div>`;
    },
    apagar() {
      return `<div class="tela">${voltar("verPerfil")}${topo("susto", true)}<div class="corpo"><h1>Excluir sua conta?</h1>
        <p class="sub">Isso apaga seu cadastro, seus ajustes guardados e sua assinatura dos nossos servidores. <b>Não dá para desfazer.</b></p>
        <div class="card-c rec"><p>${IOS ? "A cobrança da App Store não para sozinha: cancele em Ajustes do iPhone → seu nome → Assinaturas." : "A cobrança do Google Play não para sozinha: cancele no Play Store → Pagamentos e assinaturas → Assinaturas."}</p></div>
        <label class="chk-c"><input type="checkbox" id="inApagarOk"> Entendi que vou perder meus dados</label>${erro}
        <button class="cta perigo" data-a="apagarOk" id="btnApagar">Excluir minha conta</button>
        <button class="link" data-a="verPerfil">Não, voltar</button></div></div>`;
    },
    perfil() {
      const c = ctx.conta || {};
      const ed = !!ctx.editar;
      return `<div class="tela">${ed ? voltar(ctx.deMinha ? "voltarMinha" : "fechar") : ""}${topo("festa", true)}<div class="corpo">${ed ? `<h1>Editar perfil</h1><p class="sub">Seu nome e o celular que ficam no cadastro. O e-mail é <b>${esc(c.email || "")}</b>.</p>` : `<h1>Falta pouco! Complete seu cadastro</h1><p class="sub">Assim eu sei com quem estou falando e posso te avisar antes do teste acabar.</p>`}
        <div><label for="inNome">Nome completo</label><input id="inNome" autocomplete="name" placeholder="Maria da Silva" value="${esc(c.nome || c.nomeSugerido)}"></div>
        <div><label for="inTel">Celular com DDD</label><input id="inTel" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(11) 91234-5678" value="${esc(mascara(c.telefone ? c.telefone.replace(/^\+55/, "") : ""))}"></div>
        ${c.perfilCompleto || IOS ? "" : `<div><label for="inCupomC">Cupom de parceiro <small>(se tiver)</small></label><input id="inCupomC" autocapitalize="characters" autocomplete="off" maxlength="20" placeholder="Ex.: RATOS" value="${esc((cupomPendente() || {}).codigo || "")}" style="text-transform:uppercase"><p class="mini" id="cupomInfoC" aria-live="polite"></p></div>`}
        ${c.perfilCompleto ? "" : `<div><label for="inInd">Código de quem te indicou <small>(se tiver)</small></label><input id="inInd" autocapitalize="characters" autocomplete="off" maxlength="6" placeholder="Ex.: K7M2QP" value="${esc(codigoGuardado())}" style="text-transform:uppercase"></div>`}${erro}
        <button class="cta" data-a="salvar" id="btnSalvar">${ed ? "Salvar" : "Salvar e começar o teste"}</button>
        ${ed ? "" : `<button class="link" data-a="outroEmail">Usar outro e-mail</button><button class="link" data-a="ajuda">Precisa de ajuda?</button>${LEGAL}`}</div></div>`;
    },
    ajuda() {
      const g = googleOk(), a = appleOk();
      const item = (t, d, b, aberto) => `<details class="acc"${aberto ? " open" : ""}><summary>${t}</summary><div class="acc-c"><p>${d}</p>${b || ""}</div></details>`;
      return `<div class="tela">${voltar("voltarAjuda")}${topo("susto", true)}<div class="corpo"><h1>Não consegue entrar?</h1><p class="sub">Quase sempre se resolve em um minuto. Toque no que combina com o seu caso.</p>
        <div class="accs">
        ${item("Esqueci minha senha", "Mando um código para o seu e-mail e você cria uma senha nova aqui mesmo.", '<button class="sec" data-a="esqueci">Criar senha nova</button>', true)}
        ${item("Diz que o e-mail já tem conta", "Você já se cadastrou antes com esse e-mail. Entre com a senha que criou ou peça uma senha nova.", '<button class="sec" data-a="emailEntrar">Entrar com e-mail</button>')}
        ${item("Ainda não tenho conta", "Crie em menos de 1 minuto" + (a || g ? `, com ${a ? "a Apple" : "o Google"} ou com e-mail e senha.` : ", com e-mail e senha."), '<button class="sec" data-a="criar">Criar conta</button>')}
        ${a || g ? item(`Entrei com ${a ? "a Apple" : "o Google"} e não lembro`, a ? "No iPhone, a conta da Apple é a do seu ID Apple. Toque em Continuar com a Apple e confirme com o Face ID." : "Use a conta Google que recebe os e-mails do Google Play.", `<button class="${a ? "btn-a" : "btn-g"}" data-a="${a ? "apple" : "google"}">${a ? APPLE + "Continuar com a Apple" : G + "Continuar com Google"}</button>`) : ""}
        ${item("Troquei de celular", "Instale o Bizu, entre com a mesma conta e toque em <b>Restaurar compra</b>. Sua assinatura e seus ajustes voltam sozinhos.")}
        ${item("O código não chegou", "Confira se o e-mail está certo e olhe o spam e a aba Promoções. Espere 1 minuto e peça outro. Cada código vale por 10 minutos.")}
        ${item("Perdi o acesso ao e-mail", "Conte para mim no suporte. Eu confiro seu nome e o celular do cadastro e passo seu acesso para um e-mail novo.")}
        ${item("Aparece erro de internet", "Confira se o Wi-Fi ou os dados móveis estão ligados e tente de novo. Se continuar, feche e abra o Bizu.")}
        </div>
        <button class="cta" data-a="suporteAcesso">Falar com o suporte</button>${SUPORTE_CONTATO()}</div></div>`;
    },
    suporte() {
      const a = ctx.assunto || "outro", c = ctx.conta || lerConta() || {};
      const chip = (v, t) => `<button type="button" class="chip-c${a === v ? " on" : ""}" data-a="assunto" data-v="${v}" aria-pressed="${a === v}">${t}</button>`;
      return `<div class="tela">${voltar("voltarSuporte")}${topo("dormindo", true)}<div class="corpo"><h1>Ajuda e suporte</h1><p class="sub">Escreva o que aconteceu. Respondo por e-mail, em geral em até 1 dia útil.</p>
        <div class="chips-c">${chip("acesso", "Não consigo entrar")}${chip("codigo", "Código não chega")}${chip("cobranca", "Cobrança")}${chip("outro", "Outro assunto")}</div>
        <div><label for="inSupEmail">Seu e-mail</label><input id="inSupEmail" type="email" inputmode="email" autocapitalize="none" autocomplete="email" placeholder="voce@email.com" value="${esc(ctx.email || c.email)}"></div>
        ${a === "acesso" ? `<div><label for="inSupNome">Nome completo (como no cadastro)</label><input id="inSupNome" autocomplete="name" value="${esc(c.nome)}"></div><div><label for="inSupTel">Celular do cadastro</label><input id="inSupTel" type="tel" inputmode="tel" placeholder="(11) 91234-5678" value="${esc(mascara((c.telefone || "").replace(/^\+55/, "")))}"></div>` : ""}
        <div><label for="inSupMsg">O que aconteceu?</label><textarea id="inSupMsg" rows="4" maxlength="2000" placeholder="${a === "acesso" ? "Ex.: não tenho mais acesso ao e-mail antigo, o novo é ..." : "Conte com detalhes para eu ajudar mais rápido."}"></textarea></div>${erro}
        <button class="cta" data-a="suporteEnviar" id="btnSup">Enviar</button>${SUPORTE_CONTATO()}</div></div>`;
    },
    suporteOk() {
      return `<div class="tela">${topo("festa", false)}<div class="corpo"><h1>Recebi seu pedido!</h1><p class="sub">Protocolo <b>${esc(ctx.protocolo)}</b>. Vou responder em <b>${esc(ctx.email)}</b>, em geral em até 1 dia útil. Olhe o spam se não aparecer.</p>
        <button class="cta" data-a="fechar" style="margin-top:auto">Voltar ao Bizu</button></div></div>`;
    },
  };
  function mascara(v) {
    const d = String(v).replace(/\D/g, "").slice(0, 11);
    if (d.length <= 2) return d.length ? "(" + d : "";
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    return d.length <= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  function abrir(tela) {
    ctx.tela = tela; el.innerHTML = T[tela](); el.hidden = false; document.body.style.overflow = "hidden"; el.scrollTop = 0;
    const foco = { email: ctx.email && SENHA ? "inSenha" : "inEmail", codigo: "inCod", recCodigo: "inCod", perfil: ctx.conta && (ctx.conta.nome || ctx.conta.nomeSugerido) ? "inTel" : "inNome" }[tela];
    foco && setTimeout(() => { const i = document.getElementById(foco); i && i.focus(); }, 60);
    const tel = document.getElementById("inTel"); tel && tel.addEventListener("input", () => { tel.value = mascara(tel.value); });
    if (tela === "codigo") esperar();
  }
  function fechar() { el.hidden = true; document.body.style.overflow = ""; clearInterval(ctx.timer); ctx.editar = false; ctx.deMinha = false; }
  const msg = t => { const e = document.getElementById("erroC"); if (e) e.textContent = t || ""; };
  const ocupar = (id, sim, texto) => { const b = document.getElementById(id); if (!b) return; b.disabled = sim; if (texto) b.textContent = texto; };
  const offline = () => msg("Sem internet. Confira a conexão e tente de novo.");

  function esperar() {
    clearInterval(ctx.timer); ctx.espera = 60;
    const b = () => document.getElementById("btnReenv");
    const atualiza = () => { const x = b(); if (!x) return clearInterval(ctx.timer); x.disabled = ctx.espera > 0; x.textContent = ctx.espera > 0 ? `Reenviar código em ${ctx.espera}s` : "Reenviar código"; };
    atualiza(); ctx.timer = setInterval(() => { ctx.espera--; atualiza(); if (ctx.espera <= 0) clearInterval(ctx.timer); }, 1000);
  }

  function entrou(j) {
    guardar(j.sessao); ctx.conta = j.conta; guardarConta(j.conta); renderCard();
    if (!j.conta.perfilCompleto) abrir("perfil"); else { fechar(); const d = ctx.depois; ctx.depois = null; d && d(); aplicarPendente(j.conta); }
  }

  const acoes = {
    ajuda() { ctx.de = ctx.tela; abrir("ajuda"); },
    voltarAjuda() { abrir(ctx.de && ctx.de !== "ajuda" && ctx.de !== "recuperar" && T[ctx.de] ? ctx.de : "entrar"); },
    suporteAcesso() { ctx.assunto = "acesso"; ctx.de2 = "ajuda"; abrir("suporte"); },
    voltarSuporte() { if (ctx.de2 === "ajuda") abrir("ajuda"); else fechar(); },
    assunto(b) { const e = document.getElementById("inSupEmail"), m = document.getElementById("inSupMsg"); ctx.email = e ? e.value.trim() : ctx.email; ctx.msg = m ? m.value : ""; ctx.assunto = b.dataset.v; abrir("suporte"); const mm = document.getElementById("inSupMsg"); if (mm) mm.value = ctx.msg || ""; },
    async suporteEnviar() {
      const email = document.getElementById("inSupEmail").value.trim(), mensagem = document.getElementById("inSupMsg").value.trim();
      const get = id => { const x = document.getElementById(id); return x ? x.value.trim() : ""; };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return msg("Digite um e-mail válido para eu poder responder.");
      if (mensagem.length < 10) return msg("Conte um pouco mais para eu conseguir ajudar.");
      ocupar("btnSup", true, "Enviando…");
      try {
        const j = await api("/v1/suporte", { email, assunto: ctx.assunto || "outro", mensagem, nome: get("inSupNome"), telefone: get("inSupTel") });
        if (j._s === 200) { ctx.email = email; ctx.protocolo = j.protocolo; abrir("suporteOk"); } else { msg(j.erro || "Não consegui enviar agora."); ocupar("btnSup", false, "Enviar"); }
      } catch { offline(); ocupar("btnSup", false, "Enviar"); }
    },
    fechar, entrar: () => abrir("entrar"), email: () => abrir("email"),
    async outroEmail() { if (SUPA) { try { await supa("/auth/v1/logout", {}); } catch {} } guardar(""); guardarConta(null); renderCard(); ctx.email = ""; ctx.criar = true; abrir("email"); },
    google: () => { msg(""); B.entrarComGoogle(); },
    criar: () => abrir("criar"),
    emailCriar: () => { ctx.criar = true; abrir("email"); },
    emailEntrar: () => { ctx.criar = false; abrir("email"); },
    esqueci: () => { const e = document.getElementById("inEmail"); if (e && e.value.trim()) ctx.email = e.value.trim(); ctx.de = "recuperar"; abrir("recuperar"); },
    async recEnviar() {
      const email = (document.getElementById("inEmail") || {}).value?.trim() || "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return msg("Digite o e-mail da sua conta.");
      ctx.email = email; ocupar("btnRec", true, "Enviando…");
      try { const j = await api("/v1/senha/recuperar", { email }); if (j._s === 200) { abrir("recCodigo"); esperar(); } else { msg((j.erro || "Não consegui mandar o e-mail.") + " Se continuar, peça ajuda ao suporte."); ocupar("btnRec", false, "Mandar código"); } }
      catch { offline(); ocupar("btnRec", false, "Mandar código"); }
    },
    async recReenviar() {
      try { const j = await api("/v1/senha/recuperar", { email: ctx.email }); if (j._s === 200) { aviso("Código enviado"); esperar(); } else msg(j.erro); } catch { offline(); }
    },
    async recConfirmar() {
      const codigo = document.getElementById("inCod").value.replace(/\D/g, ""), senha = document.getElementById("inSenha").value;
      if (codigo.length !== 6) return msg("O código tem 6 números.");
      if (senha.length < 6) return msg("A senha precisa ter pelo menos 6 letras ou números.");
      ocupar("btnRecOk", true, "Salvando…");
      try { const j = await api("/v1/senha/confirmar", { email: ctx.email, codigo, senha }); if (j.sessao) { aviso("Senha nova salva ✓"); entrou(j); } else { msg(j.erro || "Não consegui trocar a senha."); ocupar("btnRecOk", false, "Salvar senha e entrar"); } }
      catch { offline(); ocupar("btnRecOk", false, "Salvar senha e entrar"); }
    },
    apple: () => { msg(""); B.entrarComApple(); },
    verPerfil: () => abrir("minha"),
    voltarMinha: () => { ctx.editar = false; abrir("minha"); },
    editarDados: () => { ctx.conta = lerConta(); ctx.editar = true; ctx.deMinha = true; abrir("perfil"); },
    verAssinatura: () => { fechar(); window.bizuAssinatura?.abrir("minha"); },
    async sairConta() { if (!(await confirmar("Sair da conta neste celular? Seus dados continuam guardados.", { ok: "Sair" }))) return; try { await api("/v1/sair", {}); } catch {} limparLocal(); },
    apagarPedir: () => abrir("apagar"),
    async apagarOk() {
      if (!document.getElementById("inApagarOk").checked) return msg("Marque que você entendeu para continuar.");
      ocupar("btnApagar", true, "Excluindo…");
      try { const j = await api("/v1/conta", undefined, "DELETE"); if (j._s !== 200) { ocupar("btnApagar", false, "Excluir minha conta"); return msg(j.erro || "Não consegui excluir agora. Tente de novo."); } limparLocal(); }
      catch { offline(); ocupar("btnApagar", false, "Excluir minha conta"); }
    },
    verSenha() { const i = document.getElementById("inSenha"), b = document.getElementById("btnVerSenha"); const ver = i.type === "password"; i.type = ver ? "text" : "password"; b.textContent = ver ? "Esconder senha" : "Mostrar senha"; },
    trocarModo() { const e = document.getElementById("inEmail"); ctx.email = e ? e.value.trim() : ctx.email; ctx.criar = ctx.criar === false; abrir("email"); },
    async enviar() {
      const email = document.getElementById("inEmail").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return msg("Digite um e-mail válido.");
      if (SENHA) {
        const senha = document.getElementById("inSenha").value, criar = ctx.criar !== false, rotulo = criar ? "Criar conta" : "Entrar";
        if (senha.length < 6) return msg("A senha precisa ter pelo menos 6 letras ou números.");
        ctx.email = email; ocupar("btnEnviar", true, criar ? "Criando…" : "Entrando…");
        try { const j = await api("/v1/login/senha", { email, senha, criar }); if (j.sessao) entrou(j); else { msg(j.erro || "Não consegui entrar."); ocupar("btnEnviar", false, rotulo); } }
        catch { offline(); ocupar("btnEnviar", false, rotulo); }
        return;
      }
      ctx.email = email; ocupar("btnEnviar", true, "Enviando…");
      try { const j = await api("/v1/login/email", { email }); if (j._s === 200) abrir("codigo"); else { msg(j.erro || "Não consegui enviar o código."); ocupar("btnEnviar", false, "Enviar código"); } }
      catch { offline(); ocupar("btnEnviar", false, "Enviar código"); }
    },
    async reenviar() {
      try { const j = await api("/v1/login/email", { email: ctx.email }); if (j._s === 200) { aviso("Código enviado"); esperar(); } else msg(j.erro); } catch { offline(); }
    },
    async confirmar() {
      const codigo = document.getElementById("inCod").value.replace(/\D/g, "");
      if (codigo.length !== 6) return msg("O código tem 6 números.");
      ocupar("btnConf", true, "Entrando…");
      try { const j = await api("/v1/login/codigo", { email: ctx.email, codigo }); if (j.sessao) entrou(j); else { msg(j.erro || "Código errado."); ocupar("btnConf", false, "Entrar"); } }
      catch { offline(); ocupar("btnConf", false, "Entrar"); }
    },
    async salvar() {
      const nome = document.getElementById("inNome").value.trim(), telefone = document.getElementById("inTel").value;
      if (nome.split(/\s+/).filter(Boolean).length < 2) return msg("Digite seu nome e sobrenome.");
      if (telefone.replace(/\D/g, "").length < 10) return msg("Digite o celular com DDD.");
      const inInd = document.getElementById("inInd"), codInd = inInd ? inInd.value.replace(/[^a-z0-9]/gi, "").toUpperCase() : "";
      if (codInd && codInd.length !== 6) return msg("O código de indicação tem 6 letras e números.");
      const inCup = document.getElementById("inCupomC"), codCup = inCup ? inCup.value.replace(/[^a-z0-9]/gi, "").toUpperCase() : "";
      if (codCup) {
        const v = await validarCupom(codCup).catch(() => null);
        if (v && !v.ok) return msg(v.erro || "Esse cupom não vale.");
      }
      ocupar("btnSalvar", true, "Salvando…");
      try {
        const j = await api("/v1/conta", { nome, telefone }, "PUT");
        if (j._s === 200) {
          const ed = ctx.editar; ctx.editar = false;
          ctx.conta = j; guardarConta(j); renderCard(); if (ed && ctx.deMinha) abrir("minha"); else fechar(); if (ed) aviso("Dados salvos ✓");
          const d = ctx.depois; ctx.depois = null; d && d();
          // Cupom primeiro (cupom de parceiro vence a indicação), depois a indicação
          (async () => {
            if (codCup) { const r = await aplicarCupom(codCup).catch(() => null); if (r) aviso(r.ok ? `Cupom ${codCup} aplicado: ${r.dias} dias grátis ✓` : r.erro); }
            if (codInd) { const r = await usarCodigo(codInd).catch(() => null); if (r) aviso(r.ok ? `Indicação de ${r.nome || "um amigo"} registrada ✓` : r.erro); }
          })();
        }
        else if (j._s === 401) abrir("entrar");
        else { msg(j.erro || "Não consegui salvar."); ocupar("btnSalvar", false, ctx.editar ? "Salvar" : "Salvar e começar o teste"); }
      } catch { offline(); ocupar("btnSalvar", false, ctx.editar ? "Salvar" : "Salvar e começar o teste"); }
    },
  };
  el.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b && acoes[b.dataset.a]) acoes[b.dataset.a](b); });
  let tCup = 0;
  el.addEventListener("input", e => {
    if (e.target.id !== "inCupomC") return;
    const info = document.getElementById("cupomInfoC"), v = e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase();
    clearTimeout(tCup); if (info) { info.textContent = ""; info.style.color = ""; }
    if (v.length < 3) return;
    tCup = setTimeout(async () => {
      const r = await validarCupom(v).catch(() => null), i = document.getElementById("cupomInfoC"), inp = document.getElementById("inCupomC");
      if (!i || !r || !inp || inp.value.replace(/[^a-z0-9]/gi, "").toUpperCase() !== v) return;
      i.textContent = r.ok ? `✓ ${r.parceiro && r.parceiro.nome ? "Benefício " + r.parceiro.nome + ": " : ""}${r.dias} dias grátis` : r.erro;
      i.style.color = r.ok ? "#3D6B00" : "#C4162A";
    }, 450);
  });
  el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName === "INPUT") { const p = { email: "enviar", codigo: "confirmar", perfil: "salvar", recuperar: "recEnviar", recCodigo: "recConfirmar" }[ctx.tela]; const b = document.getElementById({ email: "btnEnviar", codigo: "btnConf", perfil: "btnSalvar", recuperar: "btnRec", recCodigo: "btnRecOk" }[ctx.tela]); if (p && !(b && b.disabled)) acoes[p](); } });

  // Resposta do Android ao "Continuar com Google"
  window.bizuLoginGoogle = async (idToken, erroAndroid) => {
    if (erroAndroid === "cancelado") return;
    if (erroAndroid) return msg(erroAndroid === "sem_config" ? "O login com Google ainda não foi configurado. Use o e-mail." : "Não consegui entrar com o Google. Tente de novo ou use o e-mail.");
    try { const j = await api("/v1/login/google", { idToken }); if (j.sessao) entrou(j); else msg(j.erro || "Não consegui entrar com o Google."); } catch { offline(); }
  };

  // Resposta do iPhone ao "Continuar com a Apple" (nome só vem no 1º login)
  window.bizuLoginApple = async (idToken, nome, erroIos) => {
    if (erroIos === "cancelado") return;
    if (erroIos) return msg("Não consegui entrar com a Apple. Tente de novo ou use o e-mail.");
    try { const j = await api("/v1/login/apple", { idToken, nome }); if (j.sessao) entrou(j); else msg(j.erro || "Não consegui entrar com a Apple."); } catch { offline(); }
  };

  /** Garante conta logada e com cadastro completo; só então roda `depois`. Sem servidor, roda direto (modo local). */
  async function garantir(depois, jaTenho) {
    if (!ATIVO) { depois(); return; }
    ctx.depois = depois; ctx.jaTenho = !!jaTenho;
    if (jaTenho) ctx.criar = false;   // "Já tenho conta": o e-mail abre em "Entrar", não em "Criar conta"
    if (!sessao()) { abrir("entrar"); return; }
    try {
      const c = await api("/v1/conta");
      if (c._s === 401) { abrir("entrar"); return; }
      if (c._s !== 200) { aviso("Não consegui falar com o servidor. Tente de novo."); return; }
      ctx.conta = c; guardarConta(c);
      if (!c.perfilCompleto) { abrir("perfil"); return; }
      ctx.depois = null; depois(); aplicarPendente(c);
    } catch { aviso("Sem internet. Conecte-se para começar o teste."); }
  }

  // Cartão "Minha conta" em Ajustes
  const crit = document.getElementById("ajConta") || document.getElementById("crit"); // dentro do menu de Ajustes
  const card = document.createElement("div"); card.className = "card"; card.id = "contaCard";
  if (ATIVO && crit) crit.prepend(card);
  const ajudaCard = document.createElement("div"); ajudaCard.className = "card"; ajudaCard.id = "ajudaCard";
  ajudaCard.innerHTML = '<h3>Ajuda e suporte</h3><p class="desc">Dúvida, cobrança ou problema para entrar? Fale comigo.</p><button class="btn sec" id="cAjuda">Falar com o suporte</button>';
  if (ATIVO && crit) { (document.getElementById("ajHub") || crit).appendChild(ajudaCard); ajudaCard.querySelector("#cAjuda").onclick = () => abrirSuporte("outro"); }
  function renderCard() {
    if (!ATIVO) return;
    const c = lerConta();
    if (!sessao() || !c) { card.innerHTML = '<h3>Meu perfil</h3><p class="desc">Entre para guardar sua assinatura e usar o Bizu em outro celular.</p><button class="btn sec" id="cEntrar">Entrar</button>'; card.querySelector("#cEntrar").onclick = () => garantir(() => {}); return; }
    const ini = (c.nome || c.email || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("");
    card.innerHTML = `<button class="perfil-top" id="cPerfil" type="button"><span class="av">${esc(ini)}</span><span class="pt"><b>${esc(c.nome || "Meu perfil")}</b><small>${esc(c.email)}</small></span><em aria-hidden="true">›</em></button>
      <div class="perfil-bts"><button class="btn sec" id="cEditar">Editar dados</button><button class="btn sec" id="cVer">Ver perfil</button></div>
      <button class="link-perfil" id="cConta" type="button">Sair ou excluir conta ›</button>`;
    card.querySelector("#cEditar").onclick = () => { ctx.conta = c; ctx.editar = true; ctx.deMinha = false; abrir("perfil"); };
    card.querySelector("#cPerfil").onclick = card.querySelector("#cVer").onclick = card.querySelector("#cConta").onclick = () => abrir("minha");
  }
  function limparLocal() { guardar(""); guardarConta(null); try { localStorage.removeItem("bizuAssinatura"); localStorage.removeItem("bizuOfertaVista"); } catch {} location.reload(); }
  document.querySelectorAll("nav a").forEach(a => a.addEventListener("click", () => { if (a.getAttribute("href") === "#crit") renderCard(); }));
  renderCard();

  function abrirSuporte(assunto) { ctx.assunto = assunto || "outro"; ctx.de2 = "fora"; ctx.msg = ""; abrir("suporte"); }
  /** Relê a conta (dias de teste, cupom, suspensão) no máximo a cada 10 minutos. Sem internet, fica com a que já tem. */
  let relida = 0;
  async function atualizarConta() {
    if (!ATIVO || !sessao() || Date.now() - relida < 600000) return;
    relida = Date.now();
    try { const c = await api("/v1/conta"); if (c._s === 200) guardarConta(c); } catch {}
  }
  // ===== Cupom de parceiro que chegou pelo link (app.bizu.site/?c=CUPOM&o=qr) ou pela instalação do Google Play =====
  // Fica guardado até o cadastro. No iPhone não há cupom (regra da Apple): lá o cupom é aplicado no cadastro pelo site.
  const CUP = "bizuCupomPendente";
  function cupomPendente() { try { return JSON.parse(localStorage.getItem(CUP)) || null; } catch { return null; } }
  function guardarPendente(codigo, origem) {
    if (IOS || !/^[A-Za-z0-9]{3,20}$/.test(codigo || "") || cupomPendente()) return;
    try { localStorage.setItem(CUP, JSON.stringify({ codigo: codigo.toUpperCase(), origem: ["link", "qr", "referrer"].includes(origem) ? origem : "link" })); } catch {}
  }
  try { const q = new URLSearchParams(location.search); if (q.get("c")) guardarPendente(q.get("c"), q.get("o") || "link"); } catch {}
  // Android: "utm_source=parceiro&utm_campaign=slug&cupom=RATOS" vindo do link da Play Store
  const doReferrer = ref => { try { const q = new URLSearchParams(ref || ""); if (q.get("cupom")) guardarPendente(q.get("cupom"), "referrer"); } catch {} };
  try { doReferrer(B && B.referrer ? B.referrer() : ""); } catch {}
  window.bizuReferrer = doReferrer;   // na 1ª abertura a resposta da Play chega depois da página
  async function validarCupom(codigo) {
    if (!SUPA) return { ok: false, erro: "Sem servidor para conferir o cupom." };
    const logado = sessao() && (await renovar().catch(() => false));
    const r = logado ? await supa("/rest/v1/rpc/validar_cupom", { p_codigo: codigo }) : await fetch(SUPA + "/rest/v1/rpc/validar_cupom", {
      method: "POST", headers: { apikey: SUPA_CHAVE, authorization: "Bearer " + SUPA_CHAVE, "content-type": "application/json" }, body: JSON.stringify({ p_codigo: codigo }) })
      .then(async x => ({ s: x.status, j: await x.json().catch(() => null) }));
    if (r.s === 200 && r.j) return r.j;
    return { ok: false, erro: (r.j && r.j.message) || "Não consegui conferir o cupom agora." };
  }
  async function aplicarCupom(codigo, origem) {
    const p = cupomPendente(), o = origem || (p && p.codigo === codigo ? p.origem : "cupom");
    const r = await api("/v1/cupom", { codigo, origem: o });
    if (r.ok || /já usou|já teve/i.test(r.erro || "")) { try { localStorage.removeItem(CUP); } catch {} }
    return r;
  }
  async function aplicarPendente(c) {
    const p = cupomPendente(); if (!p || !c || c.cupom || !c.perfilCompleto) return;
    const r = await aplicarCupom(p.codigo, p.origem).catch(() => null);
    if (r) aviso(r.ok ? `Cupom ${p.codigo} aplicado: ${r.dias} dias grátis ✓` : r.erro);
  }
  // Ativação (para os números do parceiro): a 1ª oferta lida depois de dar a permissão. Uma vez por conta.
  async function marcarAtivacao() {
    if (!SUPA || !sessao()) return;
    const k = "bizuAtivado:" + ((lerSes() || {}).uid || "");
    try { if (localStorage.getItem(k)) return; } catch {}
    try { const r = await rpcSupa("marcar_ativacao", {}); if (r.s >= 200 && r.s < 300) localStorage.setItem(k, "1"); } catch {}
  }

  // ===== Indique e ganhe (pago em dinheiro, por Pix, quando o indicado faz o 1º pagamento) =====
  // Link de indicação: app.bizu.site/?i=CODIGO ou bizu.site/cadastro?i=CODIGO. O código fica guardado até o cadastro.
  const IND = "bizuIndicacao";
  try { const q = new URLSearchParams(location.search).get("i"); if (q && /^[A-Za-z0-9]{6}$/.test(q)) localStorage.setItem(IND, q.toUpperCase()); } catch {}
  function codigoGuardado() { try { return localStorage.getItem(IND) || ""; } catch { return ""; } }
  async function rpcSupa(nome, corpo) {
    if (!SUPA || !(await renovar())) return { s: 401, j: null };
    return supa("/rest/v1/rpc/" + nome, corpo || {});
  }
  async function usarCodigo(codigo) {
    const r = await rpcSupa("usar_indicacao", { p_codigo: codigo });
    try { localStorage.removeItem(IND); } catch {}
    return r.s === 200 ? { ok: true, nome: r.j } : { ok: false, erro: (r.j && r.j.message) || "Não consegui registrar a indicação." };
  }
  // Valor e liga/desliga vêm do painel admin (config_publica). Guardado para o menu de Ajustes não piscar.
  const CFGP = "bizuConfigPublica";
  let pub = (() => { try { return JSON.parse(localStorage.getItem(CFGP)) || null; } catch { return null; } })();
  async function lerConfigPublica() {
    if (!SUPA) return;
    try { const r = await supa("/rest/v1/rpc/config_publica", {}); if (r.s === 200 && r.j) { pub = r.j; localStorage.setItem(CFGP, JSON.stringify(pub)); window.renderAjustesDeNovo && window.renderAjustesDeNovo(); } } catch {}
  }
  const brlC = v => "R$ " + Number(v || 0).toFixed(2).replace(".", ",").replace(/,00$/, "");
  const indicacaoAtiva = () => !!(ATIVO && SUPA && sessao() && pub && pub.indicacao_ativa && +pub.indicacao_valor > 0);
  const linkIndicacao = c => `https://bizu.site/cadastro?i=${encodeURIComponent(c)}`;
  const ST_IND = { cadastrou: ["Esperando assinar", ""], a_pagar: ["Vou receber", "ok"], pago: ["Pago", "ok"], cancelada: ["Cancelada", ""] };
  T.indicar = () => {
    const d = ctx.ind || {}, v = brlC(d.valor != null ? d.valor : pub && pub.indicacao_valor);
    const lista = (d.lista || []), aReceber = lista.filter(x => x.status === "a_pagar").reduce((s, x) => s + +x.valor, 0), recebido = lista.filter(x => x.status === "pago").reduce((s, x) => s + +x.valor, 0);
    return `<div class="tela">${voltar("fechar")}${topo("festa", true)}<div class="corpo"><h1>Indique e ganhe ${v}</h1>
      <p class="sub">Para cada motorista que se cadastrar com o seu código e <b>assinar o Bizu</b>, você recebe <b>${v} em dinheiro</b> no seu Pix.</p>
      ${d.codigo ? `<div class="card-c" style="text-align:center"><p style="margin:0">Seu código</p><b style="font-size:32px;letter-spacing:4px;font-family:monospace">${esc(d.codigo)}</b></div>
      <button class="cta" data-a="compartilharInd">Mandar no WhatsApp</button><button class="sec" data-a="copiarInd">Copiar link</button>` : `<p class="sub">${ctx.indErro ? esc(ctx.indErro) : "Carregando…"}</p>`}
      <div><label for="inPixInd">Sua chave Pix para receber</label><input id="inPixInd" autocomplete="off" maxlength="120" placeholder="CPF, celular, e-mail ou chave aleatória" value="${esc(d.pix || "")}"></div>
      <button class="sec" data-a="salvarPixInd" id="btnPixInd">Salvar chave Pix</button>${erro}
      ${lista.length ? `<div class="card-c"><h3>Suas indicações</h3>${lista.map(x => `<p style="display:flex;justify-content:space-between;gap:8px;margin:6px 0"><span>${esc(x.nome || "Motorista")}</span><b class="${(ST_IND[x.status] || [])[1]}">${(ST_IND[x.status] || [x.status])[0]}${x.valor != null && x.status !== "cadastrou" ? " · " + brlC(x.valor) : ""}</b></p>`).join("")}
        ${aReceber || recebido ? `<p class="mini">A receber: <b>${brlC(aReceber)}</b> · Já recebido: <b>${brlC(recebido)}</b></p>` : ""}</div>` : ""}
      ${!d.indicado_por && ctx.conta && ctx.conta.testeInicio && Date.now() - ctx.conta.testeInicio < 3 * 864e5 ? `<div class="card-c"><h3>Alguém te indicou?</h3><p>Digite o código dele nos 3 primeiros dias da sua conta.</p>
        <input id="inIndUsar" autocomplete="off" maxlength="6" placeholder="Ex.: K7M2QP" style="text-transform:uppercase"><button class="sec" data-a="usarInd" style="margin-top:8px">Usar código</button></div>`
        : d.indicado_por ? `<p class="mini">Você foi indicado por ${esc(d.indicado_por)}.</p>` : ""}
      <p class="mini">O pagamento sai depois que o indicado faz o primeiro pagamento da assinatura. Indicar a si mesmo ou criar contas falsas cancela as indicações.</p></div></div>`;
  };
  async function carregarIndicacao() {
    const r = await rpcSupa("minhas_indicacoes");
    if (r.s === 200 && r.j) { ctx.ind = r.j; ctx.indErro = ""; } else ctx.indErro = r.s === 401 ? "Entre na sua conta para ver seu código." : "Não consegui carregar agora. Confira a internet.";
    if (ctx.tela === "indicar" && !el.hidden) { const pixAtual = document.getElementById("inPixInd"); const digitado = pixAtual && pixAtual.value; abrir("indicar"); if (digitado && !(ctx.ind && ctx.ind.pix)) document.getElementById("inPixInd").value = digitado; }
  }
  function abrirIndicacao() { garantir(() => { ctx.conta = lerConta(); abrir("indicar"); carregarIndicacao(); }); }
  Object.assign(acoes, {
    compartilharInd() {
      const d = ctx.ind || {}; if (!d.codigo) return;
      const t = `Uso o Bizu pra saber se a corrida ou a entrega (Uber, 99, iFood) vale a pena antes de aceitar: ele mostra o lucro real na hora. Cadastre com meu código ${d.codigo}: ${linkIndicacao(d.codigo)}`;
      const url = "https://wa.me/?text=" + encodeURIComponent(t);
      if (B && B.abrirLink) B.abrirLink(url); else window.open(url, "_blank", "noopener");
    },
    async copiarInd() {
      const d = ctx.ind || {}; if (!d.codigo) return;
      try { await navigator.clipboard.writeText(linkIndicacao(d.codigo)); aviso("Link copiado ✓"); } catch { if (B && B.copiarTexto) { B.copiarTexto(linkIndicacao(d.codigo)); aviso("Link copiado ✓"); } }
    },
    async salvarPixInd() {
      const v = document.getElementById("inPixInd").value.trim();
      if (v && v.length < 5) return msg("Confira a chave Pix.");
      ocupar("btnPixInd", true, "Salvando…");
      try { const r = await rpcSupa("salvar_pix_indicacao", { p_pix: v }); if (r.s >= 200 && r.s < 300) { ctx.ind = Object.assign(ctx.ind || {}, { pix: v }); aviso("Chave Pix salva ✓"); msg(""); } else msg("Não consegui salvar agora."); }
      catch { offline(); } finally { ocupar("btnPixInd", false, "Salvar chave Pix"); }
    },
    async usarInd() {
      const v = (document.getElementById("inIndUsar").value || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
      if (v.length !== 6) return msg("O código tem 6 letras e números.");
      try { const r = await usarCodigo(v); if (r.ok) { aviso(`Indicação de ${r.nome || "um amigo"} registrada ✓`); carregarIndicacao(); } else msg(r.erro); } catch { offline(); }
    },
  });

  // ===== Ajustes guardados na conta: trocou de celular, entrou na conta e os ajustes voltam =====
  const AJ_EM = "bizuAjustesEm";
  const ajEm = () => { try { return +localStorage.getItem(AJ_EM) || 0; } catch { return 0; } };
  const marcarAjEm = t => { try { localStorage.setItem(AJ_EM, String(t)); } catch {} };
  let enviarAj = 0, sincronizou = false;
  function ajustesMudaram(c) {
    marcarAjEm(Date.now());
    if (!SUPA || !sessao()) return;
    clearTimeout(enviarAj);
    enviarAj = setTimeout(async () => {
      try { const r = await rpcSupa("salvar_config", { p_config: c }); if (r.s === 200 && r.j) marcarAjEm(Date.parse(r.j)); } catch {}
    }, 3000);
  }
  async function sincronizarAjustes() {
    if (sincronizou || !SUPA || !sessao()) return;
    sincronizou = true;
    try {
      if (!(await renovar())) return;
      const s = lerSes(), r = await supa(`/rest/v1/perfis?id=eq.${encodeURIComponent(s.uid)}&select=config,config_em`);
      if (r.s !== 200) { sincronizou = false; return; }
      const p = (r.j || [])[0] || {}, emServ = p.config_em ? Date.parse(p.config_em) : 0, emLocal = ajEm();
      if (p.config && emServ > emLocal) {
        if (window.bizuAplicarAjustes && window.bizuAplicarAjustes(p.config)) { marcarAjEm(emServ); aviso("Ajustes da sua conta carregados ✓"); }
      } else if ((emLocal > emServ || !p.config) && window.bizuAjustesAtuais) {
        const t = await rpcSupa("salvar_config", { p_config: window.bizuAjustesAtuais() }); if (t.s === 200 && t.j) marcarAjEm(Date.parse(t.j));
      }
    } catch { sincronizou = false; }
  }
  document.addEventListener("bizu-conta", () => { sincronizarAjustes(); lerConfigPublica(); });
  if (sessao()) setTimeout(() => { sincronizarAjustes(); lerConfigPublica(); }, 1500);

  window.Bizu = { abrirSuporte, servidor: ATIVO ? (SERVIDOR || SUPA) : "", api, garantirConta: garantir, logado: () => !!sessao(), conta: lerConta, atualizarConta,
    indicacaoAtiva, indicacaoValor: () => brlC(pub && pub.indicacao_valor), abrirIndicacao, ajustesMudaram,
    validarCupom, aplicarCupom, marcarAtivacao, parceiro: () => (lerConta() || {}).parceiro || null };
})();
