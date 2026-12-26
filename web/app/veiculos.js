/* Bizu — meus veículos: o motorista pode ter mais de um (carro, moto, utilitário, caminhão), cada um com os seus custos.
 * Os campos do veículo que está rodando ficam no topo dos critérios (é o que o Android/iPhone leem para fazer a conta);
 * a lista completa fica em crit.frota = { ativo, lista: [{ id, nome, campos }] }. Trocar de veículo copia os campos. */
(() => {
  const VCAMPOS = ["veiculo", "tipoVeiculo", "combustivel", "precoCombustivel", "precoLitro", "consumoKmL", "manutencaoPorKm", "custosFixos", "fixosPeriodo",
    "depreciacaoPorKm", "precoCasa", "precoPosto", "pctCasa", "carro", "entrega"];
  const TIPOS = { carro: "Carro", moto: "Moto", utilitario: "Utilitário", caminhao: "Caminhão", bicicleta: "Bicicleta" };
  const copia = o => JSON.parse(JSON.stringify(o == null ? null : o));
  /** Tipo (carro | moto | utilitario | caminhao | bicicleta); antigos só tinham veiculo = carro | eletrico | moto | bicicleta. */
  const tipoDe = c => c.tipoVeiculo || (c.veiculo === "moto" ? "moto" : c.veiculo === "bicicleta" ? "bicicleta" : "carro");
  /** O que o Android/iPhone entendem: eletrico | moto | bicicleta | carro (utilitário e caminhão contam como carro). */
  const veiculoNativo = (tipo, el) => tipo === "bicicleta" ? "bicicleta" : el ? "eletrico" : tipo === "moto" ? "moto" : "carro";   // bike elétrica: energia quase de graça, conta como bicicleta
  const nomePadrao = c => TIPOS[tipoDe(c)] + (c.veiculo === "eletrico" ? " elétrico" : "");
  const pegar = c => { const o = {}; VCAMPOS.forEach(k => { if (c[k] !== undefined) o[k] = copia(c[k]); }); o.tipoVeiculo = tipoDe(c); return o; };
  let seq = 0; const novoId = () => "v" + Date.now().toString(36) + (seq++);

  /** Garante a frota (quem só tinha um veículo vira uma lista de um) e guarda nela o que está no topo. */
  function frota(c = crit) {
    if (!c.frota || !Array.isArray(c.frota.lista) || !c.frota.lista.length) c.frota = { ativo: "v1", lista: [{ id: "v1", nome: nomePadrao(c), campos: pegar(c) }] };
    const f = c.frota; if (!f.lista.some(v => v.id === f.ativo)) f.ativo = f.lista[0].id;
    const at = f.lista.find(v => v.id === f.ativo); at.campos = pegar(c);
    return f;
  }
  const ativo = (c = crit) => { const f = frota(c); return f.lista.find(v => v.id === f.ativo); };
  /** Passa a rodar com outro veículo: guarda o atual e traz os campos do escolhido para o topo. */
  function usar(id, c = crit) {
    const f = frota(c), v = f.lista.find(x => x.id === id); if (!v) return false;
    Object.assign(c, copia(v.campos)); c.tipoVeiculo = tipoDe(v.campos); f.ativo = id; return true;
  }
  /** Novo veículo (começa com os custos do atual, ajustados ao tipo); devolve o id. */
  function adicionar(nome, tipo, el, c = crit, campos) {
    const f = frota(c), base = campos ? copia(campos) : pegar(c);
    base.tipoVeiculo = tipo; base.veiculo = veiculoNativo(tipo, el);
    if (!campos) { base.carro = {}; base.depreciacaoPorKm = 0; base.consumoKmL = consumoTipico(tipo, el, base.combustivel);
      if (window.Entregas) base.entrega = Entregas.padrao(tipo);
      if (tipo === "bicicleta") { base.manutencaoPorKm = 0.05; base.custosFixos = 0; } }
    const id = novoId(); f.lista.push({ id, nome: (nome || "").trim().slice(0, 30) || TIPOS[tipo] + (el ? " elétrico" : ""), campos: base }); return id;
  }
  function remover(id, c = crit) {
    const f = frota(c); if (f.lista.length < 2) return false;
    f.lista = f.lista.filter(v => v.id !== id); if (f.ativo === id) usar(f.lista[0].id, c); return true;
  }
  function renomear(id, nome, c = crit) { const v = frota(c).lista.find(x => x.id === id); if (v && nome.trim()) v.nome = nome.trim().slice(0, 30); }
  /** Consumo típico por tipo e motor (km/l, km/m³ no GNV ou km/kWh). */
  function consumoTipico(tipo, el, comb) {
    if (el) return { moto: 25, utilitario: 4.5, caminhao: 1.2 }[tipo] || 6.5;
    const t = { carro: { gasolina: 11, etanol: 8, gnv: 13, diesel: 12 }, moto: { gasolina: 35, etanol: 25, gnv: 35, diesel: 35 },
      utilitario: { gasolina: 9, etanol: 6.5, gnv: 10, diesel: 10 }, caminhao: { gasolina: 4, etanol: 3, gnv: 4, diesel: 4 } }[tipo] || {};
    return t[comb || "gasolina"] || 11;
  }
  window.Veiculos = { VCAMPOS, TIPOS, tipoDe, veiculoNativo, nomePadrao, frota, ativo, usar, adicionar, remover, renomear, consumoTipico, pegar };
})();

/* Tela "Meus veículos": lista, qual está rodando, adicionar, renomear e remover. */
(() => {
  const V = window.Veiculos;
  const IC = { carro: '<path d="M5 17h14M6 17v2M18 17v2M3 13l2-6h14l2 6v4H3z"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/>',
    moto: '<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M8.5 17h5l3-6h-4l-2-3H8M14 6h3"/>',
    utilitario: '<path d="M2 17V8a2 2 0 0 1 2-2h11l5 5v6zM15 6v5h5M2 12h13"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>',
    caminhao: '<path d="M1 16V6h13v10M14 9h4l4 4v3h-8"/><circle cx="5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    bicicleta: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M12 17l-3-8M14 6h3"/>' };
  const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || IC.carro}</svg>`;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const COMB = { gasolina: "Gasolina", etanol: "Etanol", gnv: "GNV", diesel: "Diesel" };
  let el = null, novo = null, editando = null;

  function salvar() { Store.setCriterios(crit); carregarCriterios(); mudou(true); }
  function desenhar() {
    const f = V.frota(crit);
    const card = v => { const c = { ...crit, ...v.campos }, at = v.id === f.ativo, t = V.tipoDe(v.campos), el2 = v.campos.veiculo === "eletrico";
      return `<div class="fv-card${at ? " on" : ""}"><span class="fv-ic">${svg(t)}</span>
        <div class="fv-txt">${editando === v.id ? `<input class="fv-nome" id="fvNome" maxlength="30" value="${esc(v.nome)}" aria-label="Nome do veículo">` : `<b>${esc(v.nome)}</b>`}
          <small>${V.TIPOS[t]}${t === "bicicleta" ? "" : " · " + (el2 ? "Elétrico" : COMB[v.campos.combustivel] || "Combustão")}<br>Custo ${brl(custoKm(c))} por km</small></div>
        ${at ? '<span class="fv-selo">Rodando</span>' : `<button class="fv-usar" data-usar="${v.id}">Usar este</button>`}
        <div class="fv-acoes">${editando === v.id ? `<button data-ok="${v.id}">Salvar nome</button>` : `<button data-custos="${v.id}">Custos</button><button data-ren="${v.id}">Renomear</button>`}${f.lista.length > 1 ? `<button data-rem="${v.id}" class="fv-rem">Remover</button>` : ""}</div></div>`; };
    const form = novo ? `<div class="fv-novo"><h3>Novo veículo</h3>
        <label for="fvNovoNome">Nome <small>(opcional)</small></label><input id="fvNovoNome" maxlength="30" placeholder="Ex.: Fiorino do frete" value="${esc(novo.nome)}">
        <label>Tipo</label><div class="seg fv-seg" id="fvTipo">${Object.entries(V.TIPOS).map(([k, t]) => `<button type="button" data-v="${k}" class="${novo.tipo === k ? "sel" : ""}">${t}</button>`).join("")}</div>
        ${novo.tipo !== "bicicleta" ? `<label>Motor</label><div class="seg fv-seg" id="fvMotor"><button type="button" data-v="comb" class="${!novo.el ? "sel" : ""}">A combustão</button><button type="button" data-v="el" class="${novo.el ? "sel" : ""}">Elétrico</button></div>` : ""}
        <button class="cta" id="fvAdd">Adicionar e ajustar os custos</button><button class="link" id="fvCancela">Cancelar</button></div>`
      : `<button class="fv-mais" id="fvMais">+ Adicionar veículo</button>`;
    el.querySelector(".fv-corpo").innerHTML = `<p class="fv-sub">Cada veículo tem os custos dele. O Bizu faz a conta das ofertas com o que está <b>rodando</b>.</p>
      ${f.lista.map(card).join("")}${form}`;
    ligar();
  }
  function ligar() {
    const q = s => el.querySelectorAll(s);
    q("[data-usar]").forEach(b => b.onclick = () => { V.usar(b.dataset.usar); salvar(); aviso(`Rodando com ${V.ativo().nome} ✓`); desenhar(); });
    q("[data-custos]").forEach(b => b.onclick = () => { if (V.ativo().id !== b.dataset.custos) { V.usar(b.dataset.custos); salvar(); } fechar(); mostrarSub("custos"); });
    q("[data-ren]").forEach(b => b.onclick = () => { editando = b.dataset.ren; desenhar(); el.querySelector("#fvNome")?.focus(); });
    q("[data-ok]").forEach(b => b.onclick = () => { V.renomear(b.dataset.ok, el.querySelector("#fvNome").value); editando = null; salvar(); desenhar(); });
    q("[data-rem]").forEach(b => b.onclick = () => { const v = V.frota(crit).lista.find(x => x.id === b.dataset.rem);
      if (v) confirmar(`Remover ${v.nome}? Os custos dele são apagados.`, { ok: "Remover", perigo: true }).then(s => { if (s) { V.remover(v.id); salvar(); desenhar(); } }); });
    const mais = el.querySelector("#fvMais"); if (mais) mais.onclick = () => { novo = { nome: "", tipo: "carro", el: false }; desenhar(); };
    if (!novo) return;
    el.querySelector("#fvNovoNome").oninput = e => novo.nome = e.target.value;
    q("#fvTipo button").forEach(b => b.onclick = () => { novo.tipo = b.dataset.v; if (novo.tipo === "bicicleta") novo.el = false; desenhar(); });
    q("#fvMotor button").forEach(b => b.onclick = () => { novo.el = b.dataset.v === "el"; desenhar(); });
    el.querySelector("#fvCancela").onclick = () => { novo = null; desenhar(); };
    el.querySelector("#fvAdd").onclick = () => { const id = V.adicionar(novo.nome, novo.tipo, novo.el); V.usar(id); novo = null; salvar(); fechar(); mostrarSub("custos"); aviso("Agora ajuste os custos dele ✓"); };
  }
  function fechar() { if (!el) return; el.classList.add("fecha"); const e = el; el = null; document.body.style.overflow = ""; setTimeout(() => e.remove(), 260); }
  window.abrirVeiculos = () => {
    if (el) return; novo = null; editando = null;
    el = document.createElement("div"); el.id = "frota"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Meus veículos");
    el.innerHTML = `<div class="fv-topo"><button type="button" class="cq-volta" aria-label="Fechar">‹</button><h2>Meus veículos</h2></div><div class="fv-corpo"></div>`;
    document.body.appendChild(el); document.body.style.overflow = "hidden";
    el.querySelector(".cq-volta").onclick = fechar; desenhar();
  };
})();
