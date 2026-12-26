// Bizu — assinatura: 7 dias grátis, depois mensal, semestral ou anual. O preço mostrado no app é sempre o que a loja
// devolve (Android.pedirPrecos → bizuPrecosLoja); no navegador vem da tabela public.planos. Nenhum valor fixo aqui.
// REGRA: no app só se paga pela loja (Google Play / App Store). Pix e cartão só existem no site (bizu.site),
// e o app nunca manda ninguém pagar lá. Quem pagou no site entra com a conta e fica liberado (pagoAte).
// ATENÇÃO: a cobrança real (Google Play Billing) ainda não está ligada. Enquanto não existir a ponte
// Android.iniciarAssinatura(plano, dias, cupom), tudo é SIMULADO no aparelho (localStorage) e o app
// NÃO bloqueia ninguém (ENFORCAR = false). Os cupons ficam no Supabase (tabela cupons): o app só pergunta se um código vale.
(function () {
  const ENFORCAR = false;
  // Endereço do servidor (pasta servidor/). Vazio = tudo local, sem validar a compra nem os cupons de verdade.
  const SERVIDOR = ((window.BIZU_CONFIG || {}).servidor || "").replace(/\/$/, "");
  // Com servidor no ar, o cadastro é obrigatório: a oferta abre sozinha e não tem "Agora não".
  // Sem servidor não há como se cadastrar, então o app continua livre (senão ninguém entra).
  const CFGA = window.BIZU_CONFIG || {};
  const OBRIGATORIO = !!(SERVIDOR || (CFGA.supabaseUrl && CFGA.supabaseChave));
  const DIAS_TESTE = 7, CARENCIA = 3;
  const DIA = 864e5, KEY = "bizuAssinatura", VISTA = "bizuOfertaVista";
  const B = window.Android;
  // iPhone: a compra e a cobrança são da App Store (StoreKit); não mostramos Pix nem cupom do Bizu (regra da Apple).
  const IOS = window.BIZU_PLATAFORMA === "ios", LOJA = IOS ? "App Store" : "Google Play";
  const PLANOS = ["mensal", "semestral", "anual"], MESES = { mensal: 1, semestral: 6, anual: 12 }, DURACAO = { mensal: 30, semestral: 183, anual: 365 };
  const NOME = { mensal: "Mensal", semestral: "Semestral", anual: "Anual" }, POR = { mensal: "por mês", semestral: "a cada 6 meses", anual: "por ano" };
  let PRECO = {}, PRECO_TXT = {};   // plano → valor em reais / texto exato da loja ("R$ 19,90")
  const api = (caminho, corpo) => {
    const h = { "content-type": "application/json" }; let t = ""; try { t = localStorage.getItem("bizuSessao") || ""; } catch {}
    if (t) h.authorization = "Bearer " + t;
    return fetch(SERVIDOR + caminho, { method: corpo ? "POST" : "GET", headers: h, body: corpo ? JSON.stringify(corpo) : undefined }).then(r => r.json().then(j => { j._s = r.status; return j; }));
  };
  /** Pede ao servidor para conferir a compra no Google Play; o que ele responder vale mais que o aparelho. */
  async function sincronizar(token) {
    if (!SERVIDOR) return false;
    try {
      const r = token ? await (IOS ? api("/v1/assinatura/validar-apple", { transacao: token }) : api("/v1/assinatura/validar", { token, cupom: ctx.cupom || (ler().cupom || "") })) : await api("/v1/assinatura");
      if (!r || !r.estado) return false;
      if (r.estado === "nenhuma") { const s = ler(); if (s.estado !== "nenhuma") { s.estado = "vencida"; gravar(s); } return true; }
      gravar({ ...ler(), estado: r.estado, plano: r.plano, inicio: r.inicio, fim: r.extraAte && r.extraAte > r.fim ? r.extraAte : r.fim, cupom: r.cupom || null });
      return true;
    } catch { return false; }   // sem internet: continua com o que já está salvo no aparelho
  }
  const brl = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const fmt = ts => new Date(ts).toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "");
  const ler = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { estado: "nenhuma" }; } catch { return { estado: "nenhuma" }; } };
  const gravar = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} try { B && B.guardarEstadoAssinatura && B.guardarEstadoAssinatura(s.estado || "nenhuma"); } catch {} };
  const dias = ts => Math.max(0, Math.ceil((ts - Date.now()) / DIA));
  const plural = n => n + (n === 1 ? " dia" : " dias");
  const nomePlano = p => "Bizu " + (NOME[p] || NOME.mensal).toLowerCase();
  const cent = v => Math.round(v * 100 + 1e-6) / 100;   // 129,90 / 12 = 10,825 → R$ 10,83 (meio centavo arredonda para cima)
  const visiveis = () => PLANOS.filter(p => PRECO[p] > 0);
  const valorTxt = p => PRECO_TXT[p] || (PRECO[p] ? brl(PRECO[p]) : "");
  const precoTxt = p => PRECO[p] ? `${valorTxt(p)} ${POR[p] || POR.mensal}` : `o preço da ${LOJA}`;
  const porMes = p => cent(PRECO[p] / MESES[p]);
  const economia = p => PRECO.mensal && p !== "mensal" && PRECO[p] ? Math.round((1 - PRECO[p] / MESES[p] / PRECO.mensal) * 100) : 0;
  const porDia = () => PRECO.mensal ? Math.ceil(PRECO.mensal / 30 * 100 - 1e-6) / 100 : 0;   // 19,90 / 30 = 0,663 → R$ 0,67

  const el = document.createElement("div");
  el.id = "ass"; el.hidden = true;
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Assinatura do Bizu");
  document.body.appendChild(el);
  let ctx = { plano: "anual", cupom: null, dias: DIAS_TESTE, cupomAberto: false, erro: "", forma: "play", tela: "" };

  /** Preços: [j] = {"mensal":{"valor":19.9,"texto":"R$ 19,90"},...}. Plano sem preço não aparece. */
  window.bizuPrecosLoja = j => {
    PRECO = {}; PRECO_TXT = {};
    for (const p of PLANOS) if (j && j[p] && j[p].valor > 0) { PRECO[p] = j[p].valor; if (j[p].texto) PRECO_TXT[p] = j[p].texto; }
    if (!PRECO[ctx.plano]) ctx.plano = PRECO.anual ? "anual" : visiveis()[0] || "mensal";
    if (!el.hidden) desenhar();
  };
  if (B && B.pedirPrecos) B.pedirPrecos();   // app: pergunta à loja
  else if (CFGA.supabaseUrl && CFGA.supabaseChave) {   // navegador: a tabela do servidor
    fetch(CFGA.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/planos_publicos", { method: "POST", headers: { apikey: CFGA.supabaseChave, "content-type": "application/json" }, body: "{}" })
      .then(r => r.ok ? r.json() : []).then(l => { const j = {}; (Array.isArray(l) ? l : []).forEach(x => { j[x.id] = { valor: x.centavos / 100 }; }); bizuPrecosLoja(j); }).catch(() => {});
  }

  const CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const TOPO_IC = { festa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>', dormindo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>' };
  /** Topo com foto (pacote do design): voltar de vidro, símbolo e etiqueta opcional. */
  const fotoTopo = (foto, volta, etq) => `<div class="foto ${foto}">${volta ? `<button class="voltar-c" data-a="${volta}" aria-label="Voltar">‹</button>` : ""}<img class="simb" src="img/simbolo.svg" alt="" width="40" height="40">${etq ? `<span class="etq">${etq}</span>` : ""}</div>`;
  const topo = (img, etq, escuro) => `<div class="topo${escuro ? " escuro" : ""}">${etq ? `<span class="etq">${etq}</span>` : ""}<span class="topo-ic">${TOPO_IC[img] || TOPO_IC.festa}</span></div>`;
  const voltar = (a, tit, sub) => tit ? `<div class="cab-as"><button class="voltar-c2" data-a="${a}" aria-label="Voltar">‹</button><h1>${tit}</h1></div>${sub ? `<p class="sub cab-sub">${sub}</p>` : ""}` : `<button class="voltar-as" data-a="${a}">‹ Voltar</button>`;
  const L = (k, v) => `<div class="l"><span>${k}</span><b>${v}</b></div>`;
  const acesso = s => {
    const agora = Date.now();
    if (s.suspenso) return false;
    if (s.estado === "teste" || s.estado === "ativa" || s.estado === "cancelada") return agora < s.fim;
    if (s.estado === "falha") return agora < s.fim + CARENCIA * DIA;
    return false;
  };

  function abrir(tela, extra) { ctx.tela = tela; Object.assign(ctx, extra || {}); desenhar(); el.hidden = false; document.body.style.overflow = "hidden"; el.scrollTop = 0; }
  function fechar() { el.hidden = true; document.body.style.overflow = ""; try { localStorage.setItem(VISTA, "1"); } catch {} atualizarBanner(); if (window.renderInicio) window.renderInicio(); }

  const planosHTML = () => {
    const v = visiveis();
    if (!v.length) return B && B.pedirPrecos ? `<p class="sub">Carregando os preços da ${LOJA}…</p>` : "";
    return `<div class="planos" role="radiogroup" aria-label="Plano">${v.map(p => {
      const eco = economia(p), dest = p === "anual";
      return `<button class="plano${dest ? " dest" : ""}" role="radio" aria-checked="${ctx.plano === p}" data-a="plano:${p}">${dest ? `<span class="eco">Melhor custo-benefício${eco ? ` · economize ${eco}%` : ""}</span>` : ""}<span class="nome">${NOME[p]}</span><span class="valor"><b>${valorTxt(p)}</b><small>${POR[p]}</small></span><small class="eq">${p === "mensal" ? "Cancele quando quiser" : `Sai por ${brl(porMes(p))} por mês${eco && !dest ? ` · economize ${eco}%` : ""}`}</small></button>`;
    }).join("")}</div>${porDia() ? `<p class="valor-dia">${brl(porDia())} por dia no mensal. Uma corrida no prejuízo evitada no mês já paga o Bizu.</p>` : ""}`;
  };

  // Oferta (pacote do design): três cartões lado a lado, selo de economia em cima
  const planosCol = () => {
    const v = visiveis();
    if (!v.length) return B && B.pedirPrecos ? `<p class="sub">Carregando os preços da ${LOJA}…</p>` : "";
    return `<div class="planos col" role="radiogroup" aria-label="Plano">${v.map(p => {
      const eco = economia(p);
      const sub = p === "mensal" ? "por mês" : `${p === "anual" ? "por ano" : "a cada 6 meses"} · ${brl(porMes(p))}/mês`;
      return `<button class="plano" role="radio" aria-checked="${ctx.plano === p}" data-a="plano:${p}">${eco ? `<span class="eco">−${eco}%</span>` : ""}<span class="nome">${NOME[p]}</span><b>${valorTxt(p)}</b><small>${sub}</small></button>`;
    }).join("")}</div>`;
  };
  const diaMes = ts => { const d = new Date(ts); return d.getDate() + " " + d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""); };

  // Quem chegou por um parceiro (cupom/link) vê o benefício. Nome só se o parceiro autorizou; preço exclusivo só no Pix do site.
  function beneficioHTML() {
    const p = window.Bizu && Bizu.parceiro ? Bizu.parceiro() : null;
    if (!p) return "";
    const nome = p.nome ? String(p.nome).replace(/[&<>"]/g, c => "&#" + c.charCodeAt(0) + ";") : "de parceiro";
    return `<div class="ok-as">${CHECK}Benefício ${nome} ativo${p.dias > 7 ? `: ${p.dias} dias grátis` : ""}</div>`;
  }

  const T = {
    oferta() {
      const d = ctx.dias, fim = Date.now() + d * DIA, aviso = fim - 2 * DIA;
      const pl = ctx.plano, vTxt = PRECO[pl] ? valorTxt(pl) : "";
      const cobra = (!vTxt || pl === "mensal" ? `Começa a cobrança de ${precoTxt(pl)}.` : `Cobramos ${vTxt} ${pl === "anual" ? "pelo ano inteiro" : "pelos 6 meses"}.`) + " Se cancelar antes, não paga nada.";
      const podeFechar = !(ENFORCAR || OBRIGATORIO);
      return `<div class="tela oferta-n"><div class="foto${ctx.cupom ? " cupom" : ""}">${podeFechar ? '<button class="voltar-c" data-a="fechar" aria-label="Agora não">‹</button>' : ""}<img class="simb" src="img/simbolo.svg" alt="" width="40" height="40"><span class="etq">${d} DIAS GRÁTIS</span></div><div class="corpo">
        <h1>Teste o Bizu por ${d} dias, sem pagar nada</h1>
        ${ctx.cupom ? `<div class="ok-as">${CHECK}Cupom ${ctx.cupom} aplicado: ${d} dias grátis</div>` : beneficioHTML()}
        ${planosCol()}
        <div class="linha-tempo">
          <div class="passo-t"><i class="lima"></i><div><b>Hoje</b><span>Você libera o Bizu completo: cartão, lucro, histórico e backup.</span></div></div>
          <div class="passo-t"><i class="lima"></i><div><b>Dia ${Math.max(1, d - 2)}, ${diaMes(aviso)}</b><span>Eu te aviso antes do teste acabar.</span></div></div>
          <div class="passo-t"><i class="roxa"></i><div><b>Dia ${d}, ${diaMes(fim)}</b><span>${cobra}</span></div></div></div>
        ${ctx.cupomAberto ? `<div class="campo-as"><input id="inCupom" aria-label="Código do cupom" placeholder="CÓDIGO" autocapitalize="characters" autocomplete="off"><button class="sec" style="padding:0 18px" data-a="cupom-ok">Aplicar</button></div><p class="mini" id="cupomInfo" aria-live="polite" style="text-align:left;margin-top:6px"></p>${ctx.erro ? `<p class="erro-as" role="alert">${String(ctx.erro).replace(/[&<>"]/g, c => "&#" + c.charCodeAt(0) + ";")}</p>` : ""}` : ""}
        <button class="cta" data-a="pagar">Começar ${d} dias grátis</button>
        <p class="mini">${IOS ? `Cobrança pela ${LOJA}.` : pl === "mensal" || !vTxt ? `Cobrança mensal pelo ${LOJA}.` : `Cobrança ${pl === "anual" ? "anual" : "semestral"} de ${vTxt} pelo ${LOJA}.`} ${IOS ? `A assinatura renova sozinha (${visiveis().map(precoTxt).join(", ") || `preço da ${LOJA}`}) até você cancelar, pelo menos 24 h antes do fim do período, em Ajustes → Apple ID → Assinaturas.` : "Cancele quando quiser em Assinaturas."}</p>
        ${IOS ? '<p class="mini"><a href="https://bizu.site/termos" target="_blank" rel="noopener">Termos de uso</a> · <a href="https://bizu.site/privacidade" target="_blank" rel="noopener">Política de privacidade</a></p>' : ""}
        <div class="linhas">${IOS ? "" : `<button class="link" data-a="cupom">${ctx.cupom ? "Trocar cupom" : "Tem um cupom?"}</button>`}<button class="link" data-a="restaurar">Restaurar compra</button>
        ${window.Bizu && Bizu.logado && !Bizu.logado() ? '<button class="link" data-a="jaTenho">Já tenho conta</button>' : ""}
        </div></div></div>`;
    },
    pagamento() {
      const op = (id, t, s, off) => `<button class="opcao" role="radio" aria-checked="${ctx.forma === id}" ${off ? "disabled" : `data-a="forma:${id}"`}><span><b>${t}</b><small>${s}</small></span>${off ? '<span class="breve-as">Em breve</span>' : '<span class="r"></span>'}</button>`;
      return `<div class="tela">${voltar("oferta", "Forma de pagamento", `Escolha como pagar depois dos ${ctx.dias} dias grátis.`)}<div class="corpo" style="padding-top:8px">
        <div class="quadro">${L(nomePlano(ctx.plano), precoTxt(ctx.plano))}${L("Teste grátis", plural(ctx.dias))}${L("Primeira cobrança", fmt(Date.now() + ctx.dias * DIA))}${L("Hoje você paga", "R$ 0,00")}</div>
        <div role="radiogroup" aria-label="Forma de pagamento" style="display:flex;flex-direction:column;gap:10px">
          ${op("play", LOJA, IOS ? "Usa o cartão do seu Apple ID." : "O jeito mais simples: usa o cartão da sua conta Google.")}
</div>
        <button class="cta" data-a="confirmar" style="margin-top:auto">Continuar</button>
        <p class="mini">Ao continuar, você aceita os Termos de uso e a Política de privacidade.</p></div></div>`;
    },
    aprovado() {
      const s = ler();
      const volta = s.inicio && Date.now() - s.inicio > 3600e3, resta = dias(s.fim);
      return `<div class="tela oferta-n">${fotoTopo("aprov", "")}<div class="corpo"><h1>${volta ? "Bem-vindo de volta!" : "Tudo certo!"}</h1>
        <p class="sub">${volta ? (resta ? `Seu teste grátis continua: faltam ${plural(resta)}.` : "Seu teste grátis já terminou.") : `Seu teste grátis começou. Você tem ${plural(resta)} para usar o Bizu completo.`}</p>
        <div class="quadro">${L("Plano", nomePlano(s.plano))}${L("Primeira cobrança", fmt(s.fim))}${L("Valor", precoTxt(s.plano))}</div>
        ${B && B.iniciarAssinatura && ENFORCAR ? "" : '<p class="mini">Modo de teste: nenhuma cobrança real foi feita.</p>'}
        <button class="cta" data-a="fechar" style="margin-top:auto">Usar o Bizu</button></div></div>`;
    },
    minha() {
      const s = ler(), e = s.estado, pix = s.fonte === "pix";
      if (e === "nenhuma") return T.oferta();
      if (pix && e === "ativa") return `<div class="tela">${voltar("fechar", "Minha assinatura", "Seu plano, o valor e a data da cobrança.")}<div class="corpo" style="padding-top:8px">
        <div class="status-box ok"><small>ASSINATURA ATIVA</small><h2>${nomePlano(s.plano)}</h2><div class="ext"><span>Liberado até ${fmt(s.fim)}</span></div></div>
        <div class="quadro">${L("Liberado até", fmt(s.fim))}${L("Faltam", plural(dias(s.fim)))}</div></div></div>`;
      if (e === "vencida") return T.acabou();
      const total = s.plano && s.inicio ? Math.max(1, Math.round((s.fim - s.inicio) / DIA)) : DIAS_TESTE, falta = dias(s.fim);
      const pct = Math.min(100, Math.max(4, (1 - falta / total) * 100));
      const box = e === "teste" ? `<div class="status-box"><small>TESTE GRÁTIS</small><h2>Faltam ${plural(falta)}</h2><div class="bar"><i style="width:${pct}%"></i></div><div class="ext"><span>${s.inicio && !isNaN(new Date(s.inicio)) ? `Começou em ${fmt(s.inicio)}` : ""}</span><span>Termina em ${fmt(s.fim)}</span></div></div>`
        : e === "ativa" ? `<div class="status-box ok"><small>ASSINATURA ATIVA</small><h2>${nomePlano(s.plano)}</h2><div class="ext"><span>Próxima cobrança em ${fmt(s.fim)}</span></div></div>`
        : e === "falha" ? `<div class="status-box falha"><small>COBRANÇA RECUSADA</small><h2>Atualize o pagamento</h2><div class="ext"><span>Acesso liberado até ${fmt(s.fim + CARENCIA * DIA)}</span></div></div>`
        : `<div class="status-box"><small>CANCELADA</small><h2>Acesso até ${fmt(s.fim)}</h2></div>`;
      const linhas = e === "teste" ? L("Plano", nomePlano(s.plano)) + L("Depois do teste", precoTxt(s.plano)) + L("Primeira cobrança", fmt(s.fim)) + L("Pagamento", LOJA)
        : e === "cancelada" ? L("Plano", nomePlano(s.plano)) + L("Sem nova cobrança", "Cancelada")
        : L("Plano", nomePlano(s.plano)) + L("Valor", precoTxt(s.plano)) + L(e === "falha" ? "Última tentativa" : "Próxima cobrança", fmt(s.fim)) + L("Pagamento", LOJA);
      const ganho = PRECO.anual && PRECO[s.plano] ? cent(PRECO[s.plano] * 12 / (MESES[s.plano] || 1) - PRECO.anual) : 0;
      const up = s.plano !== "anual" && e !== "cancelada" && ganho > 0 ? `<div class="quadro" style="display:flex;align-items:center;gap:12px;padding:14px 16px"><div style="flex:1"><b>Plano anual por ${brl(porMes("anual"))} por mês</b><div class="sub" style="font-size:13px;margin-top:3px">Pague ${valorTxt("anual")} uma vez por ano e economize ${brl(ganho)}.</div></div><button class="sec" style="height:44px;padding:0 18px" data-a="trocar">Ver</button></div>` : "";
      return `<div class="tela">${voltar("fechar", "Minha assinatura", "Seu plano, o valor e a data da cobrança.")}<div class="corpo" style="padding-top:8px">${box}<div class="quadro">${linhas}</div>${up}
        <button class="cta roxo" data-a="gerenciar">Gerenciar na ${LOJA}</button>
        <button class="sec" data-a="restaurar">Restaurar compra</button>
        <button class="sec" data-a="recibos">Pagamentos e recibos</button>
        ${e === "cancelada" ? '<button class="cta" data-a="oferta">Voltar a assinar</button>' : '<button class="perigo" data-a="cancelar">Cancelar assinatura</button>'}
        <p class="mini">Para cancelar, abra Assinaturas na ${LOJA} antes da cobrança para não ser cobrado.</p></div></div>`;
    },
    trocar() {
      return `<div class="tela">${voltar("minha", "Trocar de plano", "A mudança vale na próxima cobrança.")}<div class="corpo" style="padding-top:8px">${planosHTML()}
        <button class="cta roxo" data-a="trocar-ok" style="margin-top:auto">Confirmar plano</button></div></div>`;
    },
    cancelar() {
      return `<div class="tela oferta-n">${fotoTopo("cancelar", "minha")}<div class="corpo"><h1>Quer mesmo cancelar?</h1><p class="sub">Você continua com acesso até ${fmt(ler().fim)}. Depois disso, deixa de ter:</p>
        <ul class="perde"><li>O cartão do semáforo nos apps de corrida e entrega</li><li>O lucro de cada corrida</li><li>Os avisos por voz e som</li></ul>
        <button class="cta" data-a="minha" style="margin-top:auto">Manter minha assinatura</button><button class="perigo" data-a="cancelar-ok">Cancelar assinatura</button></div></div>`;
    },
    recibos() {
      const st = ler(), r = st.pagamentos || [], prox = st.fim && (st.estado === "teste" || st.estado === "ativa") && PRECO[st.plano];
      return `<div class="tela">${voltar("minha", "Pagamentos e recibos", "Suas cobranças e notas fiscais.")}<div class="corpo" style="padding-top:8px">
        ${prox ? `<div class="quadro prox-as"><div><small>Próxima cobrança</small><b>${valorTxt(st.plano)}</b><span>${fmt(st.fim)} · ${LOJA}</span></div><em>Agendada</em></div>` : ""}
        <div class="quadro rec-as"><h3>Recibos anteriores</h3>${r.length ? r.map(p => L(fmt(p.ts), `${brl(p.valor)} · ${p.plano}`)).join("") : `<p>Nenhum recibo ainda. ${st.estado === "teste" ? "Durante o teste grátis nada é cobrado; eles" : "Eles"} aparecem aqui depois da primeira cobrança.</p>`}</div>
        <p class="mini">Os recibos oficiais ficam na ${LOJA}${IOS ? ", em Ajustes → Apple ID → Assinaturas" : ", em Pagamentos e assinaturas"}.</p></div></div>`;
    },
    suspensa() {
      return `<div class="tela">${topo("dormindo", "", true)}<div class="corpo"><h1>Sua conta está suspensa</h1>
        <p class="sub">O acesso ao Bizu foi pausado pela equipe. Se acha que é engano, fale com o suporte que a gente resolve.</p>
        <button class="cta roxo" data-a="suporte" style="margin-top:auto">Falar com o suporte</button></div></div>`;
    },
    acabou() {
      return `<div class="tela oferta-n">${fotoTopo("cupom", "", "TESTE ENCERRADO")}<div class="corpo"><h1>Seu teste acabou</h1><p class="sub">Sem assinatura o Bizu não lê as ofertas. Seus ajustes e o histórico continuam guardados.</p>${planosHTML()}
        <button class="cta" data-a="pagar" style="margin-top:auto">Assinar agora</button><button class="link" data-a="restaurar">Restaurar compra</button>
        ${ENFORCAR ? "" : '<button class="link" data-a="fechar">Continuar usando por enquanto</button>'}</div></div>`;
    },
  };

  function desenhar() { el.innerHTML = (T[ctx.tela] || T.oferta)(); }

  /** Início do teste guardado no servidor (1º cadastro). Sair/entrar ou reinstalar não dá um teste novo. */
  const inicioDoServidor = () => { const c = window.Bizu && Bizu.conta && Bizu.conta(); return c && c.testeInicio ? Math.min(c.testeInicio, Date.now()) : null; }; // relógio do servidor pode estar adiantado
  const diasDoServidor = () => { const c = window.Bizu && Bizu.conta && Bizu.conta(); return c && c.testeDias ? c.testeDias : 0; };
  function gravarTeste() {
    const ini = inicioDoServidor() || Date.now();
    const d = Math.max(ctx.dias, diasDoServidor());
    const s = { estado: "teste", plano: ctx.plano, inicio: ini, fim: ini + d * DIA, cupom: ctx.cupom, pagamentos: [] };
    gravar(s); abrir("aprovado");
  }
  function iniciar() {
    if (B && B.iniciarAssinatura) { aviso("Abrindo a " + LOJA + "…"); B.iniciarAssinatura(ctx.plano, ctx.dias, ctx.cupom || ""); return; }  // a resposta volta em bizuAssinaturaResultado
    gravarTeste();   // sem ponte (navegador): simulado
  }
  // Resposta do Google Play (chamada pelo Android): "ok" | "cancelado" | "erro" | "restaurada" | "nenhuma"
  window.bizuAssinaturaResultado = async (estado, plano, token) => {
    const s = ler();
    if (estado === "ok") { if (plano) ctx.plano = plano; gravarTeste(); if (await sincronizar(token)) { atualizarBanner(); if (ctx.tela === "aprovado") desenhar(); } }
    else if (estado === "cancelado") aviso("Assinatura não concluída");
    else if (estado === "erro") aviso("Não consegui falar com a " + LOJA + ". Tente de novo.");
    else if (estado === "restaurada") {
      if (token && await sincronizar(token)) { aviso("Assinatura encontrada"); atualizarBanner(); if (!el.hidden) abrir("minha"); return; }
      if (s.estado === "nenhuma" || s.estado === "vencida") { s.estado = "ativa"; s.plano = s.plano || "mensal"; s.inicio = Date.now(); s.fim = Date.now() + (DURACAO[s.plano] || 30) * DIA; gravar(s); }
      else if (Date.now() >= s.fim) { s.estado = "ativa"; s.fim = Date.now() + (DURACAO[s.plano] || 30) * DIA; gravar(s); }
      aviso("Assinatura encontrada"); atualizarBanner(); if (!el.hidden) abrir("minha");
    } else if (estado === "nenhuma") {
      if (s.estado !== "nenhuma" && Date.now() >= s.fim) { s.estado = "vencida"; gravar(s); if (ENFORCAR) abrir("acabou"); }
      else if (!el.hidden) aviso(IOS ? "Nenhuma assinatura neste Apple ID" : "Nenhuma assinatura nesta conta Google");
      atualizarBanner();
    }
  };

  const acoes = {
    fechar, oferta: () => abrir("oferta", { cupomAberto: false }), minha: () => abrir("minha"), recibos: () => abrir("recibos"), trocar: () => abrir("trocar"), cancelar: () => abrir("cancelar"),
    pagar: () => {
      // Cobrança ainda desligada (ENFORCAR = false): com o cadastro feito, o teste grátis começa direto.
      const ir = () => {
        const ini = inicioDoServidor(), acabou = ini && Date.now() >= ini + Math.max(ctx.dias, diasDoServidor()) * DIA;
        if (OBRIGATORIO && !ENFORCAR && !acabou) return gravarTeste();
        if (B && B.iniciarAssinatura) return iniciar();  // app: direto para a loja (App Store / Google Play), sem outra forma de pagar
        aviso("A assinatura é feita pelo app Bizu no celular, pela loja de apps.");
      };
      if (window.Bizu && Bizu.servidor) Bizu.garantirConta(ir); else ir();
    }, confirmar: iniciar,
    cupom: () => { ctx.cupomAberto = !ctx.cupomAberto; ctx.erro = ""; desenhar(); const i = $i(); i && i.focus(); },
    "cupom-ok": async () => {
      const c = ($i().value || "").trim().toUpperCase();
      if (!c) return;
      let r = { ok: false, erro: "Para usar um cupom, entre na sua conta." };
      const conferir = async () => {
        try { r = SERVIDOR ? await api("/v1/cupom", { codigo: c }) : await Bizu.api("/v1/cupom", { codigo: c }); }
        catch { r = { ok: false, erro: "Sem internet para conferir o cupom." }; }
      };
      if (SERVIDOR) await conferir();
      else if (window.Bizu && Bizu.servidor) {
        // O cupom fica gravado na conta: precisa estar logado e com cadastro
        if (!(Bizu.conta() || {}).perfilCompleto) { el.hidden = true; return Bizu.garantirConta(() => { abrir("oferta", { cupomAberto: true }); const i = $i(); if (i) i.value = c; }); }
        await conferir();
      }
      if (r.ok) { ctx.cupom = c; ctx.dias = r.dias; ctx.cupomAberto = false; ctx.erro = ""; } else ctx.erro = r.erro || "Esse cupom não existe ou já venceu.";
      desenhar();
    },
    "trocar-ok": () => { if (ler().estado === "ativa" && B && B.abrirAssinaturasPlay) { aviso("Troque o plano na " + LOJA); return B.abrirAssinaturasPlay(); } const s = ler(); s.plano = ctx.plano; gravar(s); abrir("minha"); },
    "cancelar-ok": () => { if (ler().estado === "ativa" && B && B.abrirAssinaturasPlay) { aviso("Cancele na " + LOJA + ", em Assinaturas"); return B.abrirAssinaturasPlay(); } const s = ler(); s.estado = "cancelada"; gravar(s); abrir("minha"); },
    suporte: () => { if (window.Bizu && Bizu.abrirSuporte) Bizu.abrirSuporte("acesso"); },
    gerenciar: () => { if (B && B.abrirAssinaturasPlay) B.abrirAssinaturasPlay(); else window.open("https://play.google.com/store/account/subscriptions", "_blank"); },
    // Já tem conta (pagou no site ou em outro celular): entra; a assinatura da conta libera o app sozinha
    jaTenho: () => { el.hidden = true; Bizu.garantirConta(() => { if (window.Bizu && Bizu.atualizarConta) Bizu.atualizarConta(); }, true); },
    restaurar: () => { if (B && B.restaurarCompra) B.restaurarCompra(); else aviso("Nenhuma compra encontrada nesta conta"); },
  };
  const $i = () => document.getElementById("inCupom");
  const aviso = t => (window.aviso ? window.aviso(t) : 0);
  // Cupom conferido enquanto a pessoa digita (inválido, expirado, já usado, limite)
  let tCupom = 0;
  el.addEventListener("input", e => {
    if (e.target.id !== "inCupom" || !(window.Bizu && Bizu.validarCupom)) return;
    const v = e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase(), info = document.getElementById("cupomInfo");
    clearTimeout(tCupom); if (info) { info.textContent = ""; info.style.color = ""; }
    if (v.length < 3) return;
    tCupom = setTimeout(async () => {
      const r = await Bizu.validarCupom(v).catch(() => null), i = document.getElementById("cupomInfo"), inp = $i();
      if (!i || !r || !inp || inp.value.replace(/[^a-z0-9]/gi, "").toUpperCase() !== v) return;
      i.textContent = r.ok ? `✓ Vale ${r.dias} dias grátis${r.parceiro && r.parceiro.nome ? " · benefício " + r.parceiro.nome : ""}. Toque em Aplicar.` : r.erro;
      i.style.color = r.ok ? "#3D6B00" : "#C4162A";
    }, 450);
  });
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    const [a, v] = b.dataset.a.split(":");
    if (a === "plano") { ctx.plano = v; desenhar(); }
    else if (a === "forma") { ctx.forma = v; desenhar(); }
    else if (acoes[a]) acoes[a]();
  });

  // Banner no Início e cartão em Ajustes
  function atualizarBanner() {
    const s = ler(), ini = document.getElementById("inicio"); if (!ini) return;
    let b = document.getElementById("bannerAss");
    const texto = s.estado === "teste" ? `<b>Teste grátis · faltam ${plural(dias(s.fim))}</b>` : s.estado === "falha" ? "<b>Cobrança recusada.</b> Atualize o pagamento" : s.estado === "nenhuma" ? "<b>Teste o Bizu por 7 dias grátis</b>" : "";
    if (!texto) { b && b.remove(); return; }
    if (!b) { b = document.createElement("button"); b.id = "bannerAss"; b.onclick = () => abrir("minha"); ini.prepend(b); }
    b.className = s.estado === "falha" ? "alerta" : ""; b.innerHTML = `<span>${texto}</span><span class="ver">${s.estado === "nenhuma" ? "Começar" : "Ver plano"}</span>`;
  }

  function verificar() {
    const s = ler();
    if (s.estado === "teste" && Date.now() >= s.fim && !(B && B.iniciarAssinatura)) { s.estado = "vencida"; gravar(s); }  // navegador: não há cobrança, o teste só termina
    if (window.Bizu && Bizu.atualizarConta) Bizu.atualizarConta();   // cupom, dias de cortesia e suspensão vêm da conta
    if (SERVIDOR && s.estado !== "nenhuma") sincronizar().then(ok => { if (ok) atualizarBanner(); });                  // o servidor é a fonte da verdade
    else if (B && B.restaurarCompra && s.estado !== "nenhuma" && Date.now() >= s.fim) B.restaurarCompra();           // confere no Google Play
    atualizarBanner();
    if (s.suspenso) { if (el.hidden || ctx.tela !== "suspensa") abrir("suspensa"); return; }
    if (ctx.tela === "suspensa" && !el.hidden) fechar();
    if (ENFORCAR && !acesso(s) && el.hidden) abrir("acabou");
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) verificar(); });
  setInterval(() => { if (!document.hidden) atualizarBanner(); }, 60000);

  // Primeira oferta: logo depois do onboarding (ou, se ele já foi visto, na primeira abertura com esta versão)
  const jaVista = () => { try { return localStorage.getItem(VISTA) === "1"; } catch { return true; } };
  // Conta lida do servidor: o teste segue a data de lá (não começa de novo).
  document.addEventListener("bizu-conta", e => {
    const c = e.detail; let s = ler();
    if (!c) return;
    if (!!c.suspenso !== !!s.suspenso) { s = { ...s, suspenso: !!c.suspenso }; gravar(s); verificar(); }
    if (c.pagoAte && c.pagoAte > Date.now()) {          // pago por Pix: libera até a data confirmada no painel
      if (!(s.estado === "ativa" && s.fonte === "pix" && s.fim === c.pagoAte)) {
        gravar({ ...s, estado: "ativa", fonte: "pix", plano: s.plano || "mensal", inicio: s.inicio || Date.now(), fim: c.pagoAte, pagamentos: s.pagamentos || [] });
        atualizarBanner(); if (!el.hidden && ctx.tela === "minha") desenhar();
      }
      return;
    }
    if (s.fonte === "pix" && s.estado === "ativa") { s = { ...s, estado: "vencida", fonte: null }; gravar(s); }   // o Pix venceu
    if (!c.testeInicio || !c.perfilCompleto || !["nenhuma", "teste", "vencida"].includes(s.estado)) return;   // pago: quem manda é a loja
    const ini = Math.min(c.testeInicio, Date.now()), fim = ini + (c.testeDias || DIAS_TESTE) * DIA;
    const estado = Date.now() < fim ? "teste" : "vencida";
    if (s.estado === estado && s.inicio === ini && s.fim === fim) return;
    gravar({ ...s, estado, plano: s.plano || ctx.plano, inicio: ini, fim, cupom: c.cupom || s.cupom || null, pagamentos: s.pagamentos || [] });
    atualizarBanner();
  });
  const ofertar = () => {
    if (OBRIGATORIO && navigator.onLine === false && !(window.Bizu && Bizu.logado())) {
      aviso("Sem internet: o cadastro fica para quando você conectar.");
      window.addEventListener("online", ofertar, { once: true }); return;
    }
    // Cadastro obrigatório: sem conta, ninguém usa o app (com teste salvo no aparelho, só pede para entrar de novo).
    // Deslogado: abre a porta de entrada (Apple, Google, e-mail, criar conta e ajuda). O teste de 7 dias começa no cadastro.
    if (OBRIGATORIO && window.Bizu && !Bizu.logado()) { Bizu.garantirConta(() => {}); return; }
    if (OBRIGATORIO && window.Bizu && !(Bizu.conta() || {}).perfilCompleto) { Bizu.garantirConta(() => {}); return; }
    if (ler().estado === "nenhuma" && (OBRIGATORIO || !jaVista())) abrir("oferta");
  };
  document.addEventListener("bizu-intro-fim", ofertar);
  window.bizuAssinatura = { abrir, ler };
  verificar();
  try { B && B.guardarEstadoAssinatura && B.guardarEstadoAssinatura(ler().estado || "nenhuma"); } catch {}
  if (!document.getElementById("splash") && !document.getElementById("onb")) ofertar();
})();
