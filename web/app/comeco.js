/* Bizu — começo guiado: depois do cadastro, uma pergunta por vez (com animação) para montar o Bizu do motorista.
 * A 1ª pergunta é o quanto ele é rigoroso com o lucro: daí em diante as perguntas se adaptam.
 * No fim: pesquisa de apps que já usou (nota e o que faltou), boas-vindas e permissões.
 * Abre sozinho quando a conta está pronta e os custos ainda não foram configurados. Tudo pode ser mudado em Ajustes. */
(() => {
  const VISTO = "bizuComeco", FILA = "bizuPesquisaFila";
  // Apps em que o motorista trabalha. Uber e 99 o Bizu já lê; os outros entram aos poucos (a resposta mostra onde começar).
  const APPS_C = Entregas.APPS_C.filter(a => a[0] !== "uber" && a[0] !== "99"), APPS_E = [...Entregas.APPS_E.filter(a => IOS || a[0] !== "ifood").map(a => a[0] === "ifood" ? ["ifood", "iFood (lê no Android)"] : a), ["outro", "Outro"]];
  const temEnt = () => r.outros.some(Entregas.ehEntrega);
  const appsMarcados = () => [...(r.uber ? ["uber"] : []), ...(r.n99 ? ["99"] : []), ...r.outros.filter(x => x !== "outro"), ...(r.outros.includes("outro") && r.outroNome.trim() ? ["outro:" + r.outroNome.trim().slice(0, 40)] : [])];
  const PRECO = { gasolina: 6.29, etanol: 4.29, gnv: 4.99, diesel: 6.09 };
  const MULT = { carro: 1, moto: 0.5, utilitario: 1.4, caminhao: 3, bicicleta: 0.15 };   // manutenção por km comparada ao carro
  const FIXO = { alugado: 800, financiado: 1400, quitado: 250 };
  const FIXO_BIKE = { alugado: 30, financiado: 150, quitado: 0 };   // bike: aluguel por semana (planos de bike para entregador) ou parcela
  const MANUT = { alugado: 0.03, financiado: 0.15, quitado: 0.15 };
  const IC = {
    lupa: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    balanca: '<path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z"/>',
    raio: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    carro: '<path d="M5 17h14M6 17v2M18 17v2M3 13l2-6h14l2 6v4H3z"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/>',
    tomada: '<path d="M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5"/>',
    van: '<path d="M2 17V8a2 2 0 0 1 2-2h11l5 5v6zM15 6v5h5M2 12h13"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>',
    caminhao: '<path d="M1 16V6h13v10M14 9h4l4 4v3h-8"/><circle cx="5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9 12 17l3-8M8 6h3"/>',
    bomba: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 9h6M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
    mais: '<path d="M12 5v14M5 12h14"/>',
    moto: '<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M8.5 17h5l3-6h-4l-2-3H8M14 6h3"/>',
    chave: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
    banco: '<path d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18M12 3l9 5H3z"/>',
    ok: '<path d="M20 6 9 17l-5-5"/>',
    voz: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    mudo: '<path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
  };
  const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;
  const R = v => brl(v), D = (v, c = 2) => String((+v || 0).toFixed(c)).replace(".", ",");
  const nome1 = () => (((window.Bizu?.conta?.() || {}).nome || "").trim().split(/\s+/)[0] || "");
  let r = {}, passo = 0, pilha = [], el = null, aberto = false;

  function inicial() {
    const c = crit;
    return Object.assign(veicVazio(), {
      nivel: "", km: c.kmPorDia || 150, dias: "6", diasMes: 22, horas: c.horasPorDia || 10, vazio: 30,
      uber: false, n99: false, outros: [], outroNome: "", entMin: 7, entKm: 2.5, entColeta: 3, kmBom: 0, meta: null, voz: true, extras: [], ativoIdx: null,
      usou: null, apps: [{ nome: "", nota: 0, faltou: [], obs: "" }], ideias: [], sugestao: "",
    });
  }
  /** Campos de um veículo (o motorista pode cadastrar mais de um no começo). */
  const VK = ["tipo", "el", "comb", "preco", "consumo", "onde", "precoCasa", "precoPosto", "sit", "fixo"];
  function veicVazio() { return { tipo: "", el: null, comb: "etanol", preco: PRECO.etanol, consumo: 8, onde: "casa", precoCasa: crit.precoCasa || 0.9, precoPosto: crit.precoPosto || 2, sit: "", fixo: 0, veiculo: "carro" }; }
  const veicAtual = () => { const o = {}; VK.forEach(k => o[k] = r[k]); return o; };
  const veics = () => [...r.extras, veicAtual()];
  const nomeV = v => Veiculos.TIPOS[v.tipo || "carro"] + (v.el ? (v.tipo === "bicicleta" ? " elétrica" : " elétrico") : "");
  const sugerir = () => { r.veiculo = Veiculos.veiculoNativo(r.tipo || "carro", r.el); if (r.el) r.consumo = Veiculos.consumoTipico(r.tipo, true);
    else { if (r.tipo === "moto" && (r.comb === "diesel" || r.comb === "gnv")) r.comb = "gasolina"; r.preco = PRECO[r.comb]; r.consumo = Veiculos.consumoTipico(r.tipo, false, r.comb); } };
  /** Leva as respostas para os critérios (mesmos campos do RideEvaluator.kt / Criterios.swift). */
  function aplicarVeic(c, v, primeiro) {
    const el2 = !!v.el, tipo = v.tipo || "carro";
    c.tipoVeiculo = tipo; c.veiculo = Veiculos.veiculoNativo(tipo, el2); c.combustivel = el2 ? "" : v.comb; c.consumoKmL = +v.consumo || c.consumoKmL;
    if (!primeiro) { c.carro = {}; c.depreciacaoPorKm = 0; }
    c.entrega = Entregas.padrao(tipo);
    if (tipo === "bicicleta") { c.combustivel = ""; c.manutencaoPorKm = 0.05; if (!v.sit) c.custosFixos = 0; }
    if (el2) { c.precoCasa = +v.precoCasa || c.precoCasa; c.precoPosto = +v.precoPosto || c.precoPosto;
      c.pctCasa = v.onde === "casa" ? 100 : v.onde === "rua" ? 0 : 50; c.precoCombustivel = precoEletrico(c); }
    else { c.precoCombustivel = c.precoLitro = +v.preco || c.precoCombustivel; }
    if (v.sit) { c.custosFixos = +v.fixo || 0; c.fixosPeriodo = v.sit === "alugado" ? "semana" : "mes";
      c.carro = c.carro || {}; c.carro.proprio = v.sit !== "alugado"; if (!c.carro.proprio) c.depreciacaoPorKm = 0;
      c.manutencaoPorKm = Math.round((MULT[tipo] || 1) * (el2 ? 0.6 : 1) * MANUT[v.sit] * 100) / 100; }
    return c;
  }
  function aplicar(c) {
    c.nivelCusto = r.nivel || "medio";
    c.kmPorDia = +r.km || c.kmPorDia; c.diasPorMes = r.dias === "outro" ? Math.min(31, Math.max(1, Math.round(+r.diasMes || 22))) : Math.round(+r.dias * 52 / 12); c.horasPorDia = +r.horas || c.horasPorDia;
    if (r.nivel === "rigoroso") c.vazioPct = +r.vazio;
    c.appUber = !!r.uber; c.app99 = !!r.n99; c.appLalamove = r.outros.includes("lalamove");
    c.appsTrabalho = appsMarcados();
    const vs = veics(), ia = r.ativoIdx != null && r.ativoIdx < vs.length ? r.ativoIdx : 0, base = JSON.parse(JSON.stringify(c));
    const lista = vs.map((v, i) => ({ id: "v" + (i + 1), nome: nomeV(v), campos: Veiculos.pegar(aplicarVeic(JSON.parse(JSON.stringify(base)), v, i === 0)) }));
    aplicarVeic(c, vs[ia], ia === 0);
    // o que a pessoa escolheu na pergunta das entregas vale para o veículo que vai rodar
    if (temEnt()) { const kb = +r.entKm; c.entrega = { ...c.entrega, valorMin: +r.entMin, kmBom: kb, kmRuim: Math.round(Math.min(c.entrega.kmRuim, kb * 0.75) * 10) / 10, maxKmColeta: +r.entColeta }; lista[ia].campos.entrega = JSON.parse(JSON.stringify(c.entrega)); }
    c.frota = { ativo: "v" + (ia + 1), lista };
    if (r.kmBom) { c.kmBom = +r.kmBom; c.kmRuim = Math.round(Math.min(c.kmBom - 0.1, Math.max(custoKm(c) * 1.1, c.kmBom * 0.72)) * 20) / 20; }
    c.metaLucroDia = +r.meta || 0; c.vozAtiva = !!r.voz;
    return c;
  }
  const simular = () => aplicar(JSON.parse(JSON.stringify(crit)));
  /** Pergunta das entregas: começa com os valores típicos do veículo que vai rodar (bike, moto, carro...). */
  const frete = v => ["utilitario", "caminhao"].includes(v.tipo);
  function entPadrao() {
    const vs = veics(), va = vs[r.ativoIdx != null && r.ativoIdx < vs.length ? r.ativoIdx : 0] || veicAtual();
    if (!r.entMexeu) { const e = Entregas.padrao(va.tipo || "carro"); r.entMin = e.valorMin; r.entKm = e.kmBom; r.entColeta = e.maxKmColeta; }
    return va;
  }

  // ===== Passos (cada um decide se aparece, desenha e liga os toques) =====
  const opcao = (v, ic, t, d, sel) => `<button type="button" class="op${sel ? " sel" : ""}" data-v="${v}"><span class="op-ic">${svg(ic)}</span><span class="op-t"><b>${t}</b>${d ? `<small>${d}</small>` : ""}</span><span class="op-ok">${svg("ok")}</span></button>`;
  const chips = (id, ops, atual, multi) => `<div class="chips-q" id="${id}">${ops.map(([v, t]) => `<button type="button" class="chip-q${(multi ? (atual || []).includes(v) : String(atual) === String(v)) ? " sel" : ""}" data-v="${v}">${t}</button>`).join("")}</div>`;
  const campo = (id, rot, val, un, modo = "decimal") => `<label class="rot-q" for="${id}">${rot}</label><div class="campo-q"><input id="${id}" inputmode="${modo}" value="${val}"><span>${un}</span></div>`;
  const deslize = (id, min, max, passo2, val, fmt) => `<div class="desl"><output id="${id}Out">${fmt(val)}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${passo2}" value="${val}"></div>`;
  const num = v => paraNum(v);

  const PASSOS = [
    { id: "oi", html: () => `<div class="oi-anim"><img src="img/simbolo.svg" alt="" width="72" height="72"></div>
        <h2>${nome1() ? `Oi, ${esc(nome1())}!` : "Oi!"} Vamos deixar o Bizu do seu jeito</h2>
        <p class="q-sub">Umas perguntas rápidas, uma de cada vez. Com elas eu calculo o seu lucro de verdade em cada corrida.</p>`,
      botao: "Bora começar" },
    { id: "apps", html: () => `<h2>Em quais apps você trabalha?</h2><p class="q-sub">Pode marcar quantos quiser.</p>
        <label class="rot-q">Já leio as ofertas</label>
        <div class="ops dois">${[["uber", "uber", "Uber"], ["n99", "n99", "99"], ...(IOS ? [] : [["ifood", "ifood", "iFood"]])].map(([k, cls, t]) =>
          `<button type="button" class="op app${(k === "ifood" ? r.outros.includes("ifood") : r[k]) ? " sel" : ""}" data-v="${k}"><span class="selo-app ${cls}">${t}</span><span class="op-ok">${svg("ok")}</span></button>`).join("")}</div>
        <label class="rot-q">Em breve · marque para eu saber onde você roda</label>
        <p class="sub-q">Corrida</p>${chips("qApC", APPS_C, r.outros, true)}
        <p class="sub-q">Entrega e frete</p>${chips("qApE", APPS_E, r.outros, true)}
        ${r.outros.includes("outro") ? `<input class="in-q" id="qOutroApp" maxlength="40" placeholder="Qual app?" value="${esc(r.outroNome)}">` : ""}`,
      botao: () => r.uber || r.n99 || r.outros.length ? "Continuar" : "",
      ligar: q => {
        q.querySelectorAll(".op.app").forEach(b => b.onclick = () => { const k = b.dataset.v;
          if (k === "ifood") r.outros = r.outros.includes("ifood") ? r.outros.filter(x => x !== "ifood") : [...r.outros, "ifood"]; else r[k] = !r[k]; redesenhar(); });
        q.querySelectorAll("#qApC .chip-q, #qApE .chip-q").forEach(b => b.onclick = () => { const v = b.dataset.v; r.outros = r.outros.includes(v) ? r.outros.filter(x => x !== v) : [...r.outros, v]; redesenhar(); if (v === "outro" && r.outros.includes("outro")) setTimeout(() => el.querySelector("#qOutroApp")?.focus(), 200); });
        const o = q.querySelector("#qOutroApp"); if (o) o.oninput = () => { r.outroNome = o.value; };
      } },
    { id: "nivel", html: () => `<h2>Quando o assunto é lucro, você é…</h2><p class="q-sub">Daqui eu já sei como te orientar.</p>
        <div class="ops">${opcao("rigoroso", "lupa", "Rigoroso", "Quero o lucro real: conto tudo, até o km rodado vazio e o desgaste do carro.", r.nivel === "rigoroso")}
        ${opcao("medio", "balanca", "Equilibrado", "Combustível, manutenção e os custos fixos do carro.", r.nivel === "medio")}
        ${opcao("basico", "raio", "Prático", "Só o combustível. Simples e rápido.", r.nivel === "basico")}</div>`,
      ligar: q => escolha(q, ".ops", v => { r.nivel = v; reagir({ rigoroso: "Boa! Vou contar cada centavo pra você.", medio: "Equilíbrio é tudo. Vamos nessa.", basico: "Simples assim. Vamos rápido." }[v]); }) },
    { id: "veiculo", html: () => `${r.extras.length ? `<span class="etq-q">${r.extras.length + 1}º veículo</span>` : ""}<h2>${r.extras.length ? "Qual é o outro veículo?" : "O que você dirige?"}</h2>
        <div class="ops">${opcao("carro", "carro", "Carro", "Hatch, sedã, SUV", r.tipo === "carro")}${opcao("moto", "moto", "Moto", "", r.tipo === "moto")}
        ${opcao("utilitario", "van", "Utilitário", "Van, Fiorino, Kangoo, picape pequena", r.tipo === "utilitario")}${opcao("caminhao", "caminhao", "Caminhão", "VUC, 3/4, toco", r.tipo === "caminhao")}${temEnt() || r.tipo === "bicicleta" ? opcao("bicicleta", "bike", "Bicicleta", "Comum ou elétrica, para entregas", r.tipo === "bicicleta") : ""}</div>`,
      ligar: q => escolha(q, ".ops", v => { r.tipo = v; sugerir(); }) },
    { id: "motor", html: () => r.tipo === "bicicleta" ? `<h2>A bicicleta é…</h2>
        <div class="ops">${opcao("comb", "bike", "Comum", "No pedal", r.el === false)}${opcao("el", "tomada", "Elétrica", "Carrega na tomada: quase não pesa na conta", r.el === true)}</div>`
      : `<h2>${{ moto: "A moto", utilitario: "O utilitário", caminhao: "O caminhão" }[r.tipo] || "O carro"} é…</h2>
        <div class="ops">${opcao("comb", "bomba", "A combustão", r.tipo === "moto" ? "Gasolina ou etanol" : r.tipo === "carro" ? "Gasolina, etanol, GNV ou diesel" : "Diesel, gasolina, etanol ou GNV", r.el === false)}
        ${opcao("el", "tomada", "Elétrico", "Carrega na tomada ou no eletroposto", r.el === true)}</div>`,
      ligar: q => escolha(q, ".ops", v => { r.el = v === "el"; if (!r.el && (r.tipo === "utilitario" || r.tipo === "caminhao") && r.comb === "etanol") r.comb = "diesel"; sugerir(); }) },
    { id: "energia", mostrar: () => r.tipo !== "bicicleta", html: () => r.el
        ? `<h2>Onde você carrega?</h2>${chips("qOnde", [["casa", "Em casa"], ["rua", "Na rua"], ["ambos", "Nos dois"]], r.onde)}
           <div class="grid-q">${r.onde !== "rua" ? `<div>${campo("qCasa", "kWh em casa", D(r.precoCasa), "R$")}</div>` : ""}${r.onde !== "casa" ? `<div>${campo("qPosto", "kWh na rua", D(r.precoPosto), "R$")}</div>` : ""}</div>
           ${campo("qCons", "Quantos km faz com 1 kWh", D(r.consumo, 1), "km/kWh")}<p class="ao-vivo" id="qVivo"></p>`
        : `<h2>Qual combustível você usa?</h2>${chips("qComb", [["gasolina", "Gasolina"], ["etanol", "Etanol"], ...(r.tipo === "moto" ? [] : [["gnv", "GNV"], ["diesel", "Diesel"]])], r.comb)}
           <div class="grid-q"><div>${campo("qPreco", r.comb === "gnv" ? "Preço do m³" : "Preço do litro", D(r.preco), "R$")}</div><div>${campo("qCons", "Faz", D(r.consumo, 1), r.comb === "gnv" ? "km/m³" : "km/L")}</div></div>
           <p class="ao-vivo" id="qVivo"></p>`,
      botao: "Continuar",
      ligar: q => {
        const vivo = () => { const c = simular(); q.querySelector("#qVivo").innerHTML = `Isso dá <b>${R(combKm(c))}</b> de ${r.el ? "energia" : "combustível"} por km.`; };
        tocar(q, "#qOnde", v => { r.onde = v; redesenhar(); });
        tocar(q, "#qComb", v => { r.comb = v; sugerir(); redesenhar(); });
        [["qCasa", "precoCasa"], ["qPosto", "precoPosto"], ["qPreco", "preco"], ["qCons", "consumo"]].forEach(([id, k]) => { const i = q.querySelector("#" + id); if (i) i.oninput = () => { r[k] = num(i.value); vivo(); }; });
        vivo();
      } },
    { id: "situacao", mostrar: () => r.nivel !== "basico", html: () => `<h2>${{ moto: "A moto", utilitario: "O utilitário", caminhao: "O caminhão", bicicleta: "A bicicleta" }[r.tipo] || "O carro"} é…</h2>
        <div class="ops">${opcao("alugado", "chave", "Alugado", "Pago aluguel por semana", r.sit === "alugado")}${opcao("financiado", "banco", "Financiado", "Pago parcela todo mês", r.sit === "financiado")}${opcao("quitado", "ok", "Quitado", "Já é meu", r.sit === "quitado")}</div>
        ${r.sit ? `<div class="revela">${campo("qFixo", { alugado: "Quanto paga de aluguel por semana", financiado: "Parcela + seguro + IPVA por mês", quitado: "Seguro + IPVA + licenciamento por mês" }[r.sit], D(r.fixo, 0), "R$", "numeric")}</div>` : ""}`,
      botao: () => r.sit ? "Continuar" : "",
      ligar: q => {
        q.querySelectorAll(".ops .op").forEach(b => b.onclick = () => { const novo = r.sit !== b.dataset.v; r.sit = b.dataset.v; if (novo) r.fixo = (r.tipo === "bicicleta" ? FIXO_BIKE : FIXO)[r.sit]; redesenhar(); setTimeout(() => q.ownerDocument.getElementById("qFixo")?.focus(), 250); });
        const i = q.querySelector("#qFixo"); if (i) i.oninput = () => { r.fixo = num(i.value); };
      } },
    { id: "mais", mostrar: () => r.extras.length < 3, html: () => `<h2>Você roda com mais algum veículo?</h2><p class="q-sub">Ex.: carro nas corridas e moto ou utilitário nas entregas. Cada um fica com os custos dele e você escolhe qual vai rodar.</p>
        <div class="ops">${opcao("nao", "ok", `Só com ${{ moto: "a moto", utilitario: "o utilitário", caminhao: "o caminhão", bicicleta: "a bicicleta" }[r.tipo] || "o carro"}`, "", false)}${opcao("sim", "mais", "Tenho outro também", "Cadastro agora, rapidinho", false)}</div>`,
      ligar: q => q.querySelectorAll(".ops .op").forEach(b => b.onclick = () => {
        q.querySelectorAll(".ops .op").forEach(x => x.classList.toggle("sel", x === b)); b.classList.add("pula");
        const p0 = passo; clearTimeout(avancar.t); avancar.t = setTimeout(() => { if (passo !== p0) return; if (b.dataset.v === "sim") { r.extras.push(veicAtual()); Object.assign(r, veicVazio()); pilha.push(passo); passo = visiveis().findIndex(p => p.id === "veiculo"); desenhar(1); } else proximo(); }, 420);
      }) },
    { id: "qual", mostrar: () => r.extras.length > 0, html: () => `<h2>Com qual você vai rodar agora?</h2><p class="q-sub">Dá para trocar quando quiser em Ajustes → Meus veículos.</p>
        <div class="ops">${veics().map((v, i) => opcao(String(i), { moto: "moto", utilitario: "van", caminhao: "caminhao", bicicleta: "bike" }[v.tipo] || (v.el ? "tomada" : "carro"), nomeV(v), v.tipo === "bicicleta" ? (v.el ? "Elétrica" : "No pedal") : v.el ? "Elétrico" : { gasolina: "Gasolina", etanol: "Etanol", gnv: "GNV", diesel: "Diesel" }[v.comb], r.ativoIdx === i)).join("")}</div>`,
      ligar: q => escolha(q, ".ops", v => { r.ativoIdx = +v; }) },
    { id: "entregas", mostrar: temEnt, html: () => { const va = entPadrao(); return `<h2>Nas entregas, o que vale a pena?</h2><p class="q-sub">Valores típicos de ${esc(nomeV(va).toLowerCase())}: ajuste se quiser. Fica pronto para quando eu começar a ler os apps de entrega.</p>
        <label class="rot-q">Valor mínimo por entrega</label>${deslize("qEntMin", 3, frete(va) ? 200 : 30, frete(va) ? 5 : 0.5, r.entMin, v => R(v))}
        <label class="rot-q">Boa a partir de</label>${deslize("qEntKm", 1, 6, 0.1, r.entKm, v => `R$ ${D(v)}/km`)}
        <label class="rot-q">Até a coleta, no máximo</label>${deslize("qEntCol", 1, frete(va) ? 30 : 10, 0.5, r.entColeta, v => `${D(v, 1).replace(",0", "")} km`)}`; },
      botao: "Continuar",
      ligar: q => { faixa(q, "qEntMin", v => { r.entMin = v; r.entMexeu = true; }, v => R(v)); faixa(q, "qEntKm", v => { r.entKm = v; r.entMexeu = true; }, v => `R$ ${D(v)}/km`); faixa(q, "qEntCol", v => { r.entColeta = v; r.entMexeu = true; }, v => `${D(v, 1).replace(",0", "")} km`); } },
    { id: "rotina", html: () => `<h2>Quanto você roda?</h2>
        <label class="rot-q">Por dia</label>${deslize("qKm", 30, 450, 10, r.km, v => `${v} km`)}
        <label class="rot-q">Dias por semana</label>${chips("qDias", [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"], ["6", "6"], ["7", "7"], ["outro", "Personalizado"]], r.dias)}
        ${r.dias === "outro" ? `<div class="revela">${campo("qDiasMes", "Quantos dias você roda por mês", r.diasMes, "dias", "numeric")}</div>` : ""}
        ${r.nivel === "rigoroso" ? `<label class="rot-q">Horas por dia</label>${deslize("qHoras", 3, 16, 1, r.horas, v => `${v} h`)}` : ""}`,
      botao: "Continuar",
      ligar: q => { faixa(q, "qKm", v => r.km = v, v => `${v} km`); faixa(q, "qHoras", v => r.horas = v, v => `${v} h`); tocar(q, "#qDias", v => { const mudou2 = (v === "outro") !== (r.dias === "outro"); r.dias = v; if (mudou2) { redesenhar(); if (v === "outro") setTimeout(() => el.querySelector("#qDiasMes")?.focus(), 200); } else marcar(q, "#qDias", v); });
        const dm = q.querySelector("#qDiasMes"); if (dm) dm.oninput = () => { r.diasMes = num(dm.value); }; } },
    { id: "vazio", mostrar: () => r.nivel === "rigoroso", html: () => `<h2>De cada 10 km, quantos você roda vazio?</h2>
        <p class="q-sub">Procurando corrida ou voltando. Esse km não é pago, mas gasta: o rigoroso conta.</p>
        ${deslize("qVazio", 0, 60, 5, r.vazio, v => `${D(v / 10, 1).replace(",0", "")} km vazios`)}<p class="ao-vivo">A maioria dos motoristas roda entre 2 e 4 km vazios a cada 10.</p>`,
      botao: "Continuar", ligar: q => faixa(q, "qVazio", v => r.vazio = v, v => `${D(v / 10, 1).replace(",0", "")} km vazios`) },
    { id: "resultado", html: () => { const c = simular(), ck = custoKm(c), md = metaDiaria(c);
        return `<h2>Pronto, já sei seu custo</h2><p class="q-sub">Com o que você me contou, no modo ${{ rigoroso: "Rigoroso", medio: "Equilibrado", basico: "Prático" }[r.nivel || "medio"]}:</p>
        <div class="grande-num"><small>Cada km custa</small><b data-conta="${ck}">R$ 0,00</b></div>
        <div class="dois-num"><div><small>Pra cobrir os custos do dia</small><b data-conta="${md}" data-casas="0">R$ 0</b></div><div><small>Corrida abaixo disso dá prejuízo</small><b>${R(ck)}/km</b></div></div>`; },
      botao: "Continuar", ligar: q => contar(q) },
    { id: "boa", html: () => { const ck = custoKm(simular()); if (!r.kmBom) r.kmBom = Math.max(Math.round(ck * 1.6 * 10) / 10, 1.2);
        return `<h2>A partir de quanto por km a corrida é boa pra você?</h2><p class="q-sub">Acima disso eu mostro <b class="v">BOA</b>. Bem perto do seu custo, <b class="r">RUIM</b>.</p>
        ${deslize("qBoa", Math.max(0.5, Math.round(ck * 10) / 10), 5, 0.1, r.kmBom, v => `R$ ${D(v)}/km`)}
        <div class="semaforo" id="qSem"></div>`; },
      botao: "Continuar",
      ligar: q => { const sem = () => { const c = simular(); q.querySelector("#qSem").innerHTML = `<span class="s r">RUIM<br><small>até ${R(c.kmRuim)}</small></span><span class="s m">MÉDIA</span><span class="s v">BOA<br><small>de ${R(c.kmBom)}</small></span>`; };
        faixa(q, "qBoa", v => { r.kmBom = v; sem(); }, v => `R$ ${D(v)}/km`); sem(); } },
    { id: "meta", html: () => `<h2>Quanto você quer lucrar por dia?</h2><p class="q-sub">Já descontando os custos. Eu aviso quando bater.</p>
        ${chips("qMeta", [["100", "R$ 100"], ["150", "R$ 150"], ["200", "R$ 200"], ["300", "R$ 300"], ["400", "R$ 400"], ["0", "Sem meta"]], r.meta)}`,
      ligar: q => tocar(q, "#qMeta", v => { r.meta = +v; marcar(q, "#qMeta", v); avancar(380); }) },
    { id: "voz", html: () => `<h2>Quer que eu fale as ofertas em voz alta?</h2><p class="q-sub">Assim você não tira o olho da rua.</p>
        <div class="ops">${opcao("1", "voz", "Sim, fala pra mim", "Ex.: “Boa. Dois e vinte por km”", r.voz === true && passo > 0 && r._vozVista)}${opcao("0", "mudo", "Não, só o cartão", "", r.voz === false)}</div>`,
      ligar: q => escolha(q, ".ops", v => { r.voz = v === "1"; r._vozVista = true; }) },
    { id: "p-usou", mostrar: () => !refazer, html: () => `<span class="etq-q">Última parte · 1 minutinho</span><h2>Você já usou outro app parecido com o Bizu?</h2><p class="q-sub">Sua opinião me ajuda a ficar melhor que eles.</p>
        <div class="ops">${opcao("1", "ok", "Sim, já usei", "", r.usou === true)}${opcao("0", "raio", "Não, o Bizu é o primeiro", "", r.usou === false)}</div>`,
      ligar: q => escolha(q, ".ops", v => { r.usou = v === "1"; }) },
    { id: "p-apps", mostrar: () => !refazer && r.usou === true, html: () => `<h2>Quais você usou e o que achou?</h2>
        ${r.apps.map((a, k) => `<div class="app-av" data-k="${k}">
          <input class="in-q nome-app" placeholder="Nome do app" maxlength="40" value="${esc(a.nome)}" aria-label="Nome do app">
          <div class="estrelas" role="radiogroup" aria-label="Nota">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="est${a.nota >= n ? " on" : ""}" data-n="${n}" aria-label="${n} ${n === 1 ? "estrela" : "estrelas"}">★</button>`).join("")}</div>
          <label class="rot-q">O que faltou nele?</label>
          ${chips("qF" + k, [["preciso", "Ser mais preciso"], ["lucro", "Mostrar o lucro real"], ["rapido", "Ser mais rápido"], ["99", "Funcionar na 99"], ["trava", "Não travar"], ["barato", "Ser mais barato"], ["voz", "Falar as ofertas"]], a.faltou, true)}
          <input class="in-q obs-app" placeholder="Algo mais? (opcional)" maxlength="200" value="${esc(a.obs)}" aria-label="Comentário"></div>`).join("")}
        ${r.apps.length < 3 ? '<button type="button" class="mais-app">+ Adicionar outro app</button>' : ""}`,
      botao: "Continuar",
      ligar: q => {
        q.querySelectorAll(".app-av").forEach(box => { const a = r.apps[+box.dataset.k];
          box.querySelector(".nome-app").oninput = e => a.nome = e.target.value;
          box.querySelector(".obs-app").oninput = e => a.obs = e.target.value;
          box.querySelectorAll(".est").forEach(b => b.onclick = () => { a.nota = +b.dataset.n; box.querySelectorAll(".est").forEach(x => x.classList.toggle("on", +x.dataset.n <= a.nota)); b.classList.add("pula"); setTimeout(() => b.classList.remove("pula"), 300); });
          box.querySelectorAll(".chip-q").forEach(b => b.onclick = () => { const v = b.dataset.v; a.faltou = a.faltou.includes(v) ? a.faltou.filter(x => x !== v) : [...a.faltou, v]; b.classList.toggle("sel"); }); });
        const m = q.querySelector(".mais-app"); if (m) m.onclick = () => { r.apps.push({ nome: "", nota: 0, faltou: [], obs: "" }); redesenhar(); };
      } },
    { id: "p-ideias", mostrar: () => !refazer, html: () => `<h2>O que você quer que o Bizu tenha?</h2><p class="q-sub">Marque o que faria diferença no seu dia. Eu leio tudo.</p>
        ${chips("qIdeias", [["mapa", "Onde tem mais corrida agora"], ["relatorio", "Relatório da semana"], ["gastos", "Controle de gastos do carro"], ["perigo", "Aviso de região perigosa"], ["meta", "Metas com desafio"], ["dicas", "Dicas de outros motoristas"]], r.ideias, true)}
        <textarea class="in-q" id="qSug" rows="3" maxlength="500" placeholder="Tem outra ideia? Escreva aqui (opcional)">${esc(r.sugestao)}</textarea>`,
      botao: "Terminar",
      ligar: q => { q.querySelectorAll("#qIdeias .chip-q").forEach(b => b.onclick = () => { const v = b.dataset.v; r.ideias = r.ideias.includes(v) ? r.ideias.filter(x => x !== v) : [...r.ideias, v]; b.classList.toggle("sel"); });
        q.querySelector("#qSug").oninput = e => r.sugestao = e.target.value; } },
  ];
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const visiveis = () => PASSOS.filter(p => !p.mostrar || p.mostrar());

  // ===== Interação =====
  function escolha(q, sel, f) {
    q.querySelectorAll(sel + " .op").forEach(b => b.onclick = () => {
      q.querySelectorAll(sel + " .op").forEach(x => x.classList.toggle("sel", x === b));
      b.classList.add("pula"); f(b.dataset.v); avancar(520);
    });
  }
  function tocar(q, sel, f) { q.querySelectorAll(sel + " .chip-q").forEach(b => b.onclick = () => f(b.dataset.v)); }
  function marcar(q, sel, v) { q.querySelectorAll(sel + " .chip-q").forEach(b => b.classList.toggle("sel", b.dataset.v === String(v))); }
  function faixa(q, id, f, fmt) { const i = q.querySelector("#" + id); if (!i) return; const o = q.querySelector("#" + id + "Out");
    const pinta = () => { const p = (i.value - i.min) / (i.max - i.min) * 100; i.style.setProperty("--p", p + "%"); };
    i.oninput = () => { const v = +i.value; f(v); o.textContent = fmt(v); pinta(); }; pinta(); }
  function reagir(t) { const e = el.querySelector(".reacao"); if (!e) return; e.textContent = t; e.classList.remove("on"); void e.offsetWidth; e.classList.add("on"); }
  function contar(q) {
    q.querySelectorAll("[data-conta]").forEach(b => { const alvo = +b.dataset.conta, casas = b.dataset.casas === "0" ? 0 : 2, t0 = performance.now(), dur = 900;
      const f = t => { const k = Math.min(1, (t - t0) / dur), v = alvo * (1 - Math.pow(1 - k, 3));
        b.textContent = casas ? R(v) : "R$ " + Math.round(v).toLocaleString("pt-BR"); if (k < 1) requestAnimationFrame(f); };
      requestAnimationFrame(f); });
  }

  function montar() {
    el = document.createElement("div"); el.id = "comeco"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Configurar o Bizu");
    el.innerHTML = `<div class="cq-topo"><button type="button" class="cq-volta" aria-label="Voltar">‹</button><div class="cq-barra"><i></i></div><button type="button" class="cq-pular">Depois</button></div>
      <div class="cq-palco"></div><p class="reacao" aria-live="polite"></p>
      <div class="cq-pe"><button type="button" class="cq-prox"></button></div>`;
    document.body.appendChild(el); document.body.style.overflow = "hidden";
    el.querySelector(".cq-volta").onclick = voltar;
    el.querySelector(".cq-prox").onclick = proximo;
    el.querySelector(".cq-pular").onclick = () => { confirmar("Configurar depois? Até lá eu uso valores de exemplo e o lucro pode não sair certo.", { ok: "Configurar depois", cancelar: "Continuar agora" }).then(s => { if (s) fechar(false); }); };
  }
  function desenhar(dir = 1) {
    const vis = visiveis(), p = vis[passo], palco = el.querySelector(".cq-palco");
    el.querySelector(".cq-barra i").style.width = `${Math.round((passo + 1) / vis.length * 100)}%`;
    el.querySelector(".cq-volta").style.visibility = passo ? "visible" : "hidden";
    const q = document.createElement("div"); q.className = "cq-q " + (dir > 0 ? "entra" : "volta"); q.innerHTML = p.html();
    // tira TODAS as telas que ainda estão na frente (dois toques rápidos deixavam uma presa por cima)
    palco.querySelectorAll(".cq-q:not(.sai):not(.sai-volta)").forEach(v => { v.classList.add(dir > 0 ? "sai" : "sai-volta"); setTimeout(() => v.remove(), 280); });
    palco.appendChild(q); palco.scrollTop = 0;
    const bt = typeof p.botao === "function" ? p.botao() : p.botao, prox = el.querySelector(".cq-prox");
    prox.textContent = bt || ""; prox.hidden = !bt;
    p.ligar && p.ligar(q);
    const r1 = el.querySelector(".reacao"); if (dir < 0 || p.id !== "veiculo") r1.classList.remove("on");
  }
  function redesenhar() { const palco = el.querySelector(".cq-palco"), y = palco.scrollTop; palco.innerHTML = ""; desenhar(0); palco.scrollTop = y; palco.firstElementChild.className = "cq-q"; }
  // avança sozinho depois do toque numa opção, mas só se a pessoa ainda estiver na mesma pergunta (e uma vez só)
  function avancar(ms) { const p0 = passo; clearTimeout(avancar.t); avancar.t = setTimeout(() => { if (passo === p0) proximo(); }, ms); }
  function proximo() {
    clearTimeout(avancar.t);
    if (Date.now() - (proximo.ult || 0) < 350) return; proximo.ult = Date.now();
    const vis = visiveis();
    if (vis[passo].id === "situacao" && r.sit && !(+r.fixo >= 0)) return;
    if (passo >= vis.length - 1) return terminar();
    pilha.push(passo); passo++; desenhar(1);
  }
  function voltar() { if (!passo) return; passo = pilha.pop() ?? passo - 1; desenhar(-1); }

  function terminar() {
    aplicar(crit); Store.setCriterios(crit); marcarFeito("custos"); carregarCriterios(); mudou(true);
    if (!refazer) enviarPesquisa({ nivel: r.nivel, veiculo: r.el ? "eletrico" : r.tipo, veiculos: veics().map(nomeV), apps_trabalho: appsMarcados(), usou: r.usou,
      apps: r.usou ? r.apps.filter(a => a.nome.trim() || a.nota).map(a => ({ nome: a.nome.trim().slice(0, 40), nota: a.nota, faltou: a.faltou, obs: a.obs.trim().slice(0, 200) })) : [],
      ideias: r.ideias, sugestao: r.sugestao.trim().slice(0, 500), plataforma: window.BIZU_PLATAFORMA || (window.Android ? "android" : "web") });
    boasVindas();
  }
  /** Manda a pesquisa; sem internet (ou antes da tabela existir), guarda e tenta de novo depois. */
  async function enviarPesquisa(dados) {
    try { localStorage.setItem(FILA, JSON.stringify(dados)); } catch {}
    try { const j = await window.Bizu?.api?.("/v1/pesquisa", dados); if (j && j._s === 200) localStorage.removeItem(FILA); } catch {}
  }

  function boasVindas() {
    const c = crit, n = nome1(), perm = typeof passosSetup === "function" && passosSetup().some(p => p.id !== "custos" && !p.ok());
    el.querySelector(".cq-topo").style.visibility = "hidden"; el.querySelector(".cq-volta").style.visibility = "hidden"; el.querySelector(".reacao").classList.remove("on");
    el.querySelector(".cq-palco").innerHTML = `<div class="cq-q bv entra">
      <div class="confete" aria-hidden="true">${Array.from({ length: 18 }, (_, k) => `<i style="--x:${(k * 37) % 100}%;--d:${(k % 6) * 0.12}s;--c:${["#B6FF2E", "#6C1BFF", "#FFAE00", "#B9A2FF"][k % 4]}"></i>`).join("")}</div>
      <div class="bv-check">${svg("ok")}</div>
      <h2>${n ? `Tudo pronto, ${esc(n)}!` : "Tudo pronto!"}</h2><p class="q-sub">Seu Bizu já está do seu jeito. Agora é só deixar eu ler as ofertas.</p>
      <div class="bv-res"><div><small>Custo por km</small><b>${R(custoKm(c))}</b></div><div><small>Corrida boa</small><b>${R(c.kmBom)}/km</b></div><div><small>Meta do dia</small><b>${c.metaLucroDia ? R(c.metaLucroDia) : "—"}</b></div></div></div>`;
    const prox = el.querySelector(".cq-prox"); prox.hidden = false; prox.classList.add("bora");
    prox.textContent = perm ? "Liberar as permissões" : "Bora rodar!";
    prox.onclick = () => { fechar(true); if (perm) { abrir("setup"); renderSetup(); const b = document.getElementById("btnSetupOk"); if (b) b.textContent = "Bora rodar!"; } else { abrir("inicio"); aviso("Bora! Boas corridas 🚀"); } };
  }
  function fechar(feito) {
    try { localStorage.setItem(VISTO, feito ? "1" : "depois"); } catch {}
    aberto = false; document.body.style.overflow = ""; el.classList.add("fecha"); setTimeout(() => { el.remove(); el = null; }, 300);
  }
  let refazer = false;   // aberto de novo pelos Ajustes: pula a pesquisa
  function abrirComeco() {
    if (aberto) return; aberto = true;
    refazer = jaVisto() || !!feitos.custos; r = inicial(); passo = 0; pilha = []; montar(); desenhar(1);
  }
  window.abrirComeco = abrirComeco;

  // Abre sozinho: conta pronta, custos nunca configurados e sem nenhuma outra tela por cima
  const jaVisto = () => { try { return !!localStorage.getItem(VISTO); } catch { return false; } };
  function talvezAbrir() {
    if (aberto || feitos.custos || jaVisto()) return;
    const c = window.Bizu?.conta?.(); if (window.Bizu?.servidor && !(c && c.perfilCompleto)) return;
    const cobre = ["cta", "onb", "splash", "ass"].some(id => { const e = document.getElementById(id); return e && !e.hidden; });
    if (cobre) return setTimeout(talvezAbrir, 700);
    abrirComeco();
  }
  document.addEventListener("bizu-conta", e => { if (e.detail && e.detail.perfilCompleto) setTimeout(talvezAbrir, 500); });
  document.addEventListener("bizu-intro-fim", () => setTimeout(talvezAbrir, 800));
  if (!document.getElementById("splash")) setTimeout(talvezAbrir, 1200);   // já logado ao abrir o app
  // Pesquisa que ficou na fila (sem internet na hora): tenta de novo ao abrir
  setTimeout(() => { try { const f = localStorage.getItem(FILA); if (f && window.Bizu?.logado?.()) enviarPesquisa(JSON.parse(f)); } catch {} }, 4000);
})();
