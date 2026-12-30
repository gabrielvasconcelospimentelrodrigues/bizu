/* Bizu — meus apps e entregas: em quais apps o motorista trabalha (Uber e 99 o Bizu já lê; os outros entram aos poucos)
 * e o que vale a pena numa entrega. Fica tudo salvo nos critérios (crit.appsTrabalho e crit.entrega) para já valer
 * quando a leitura de cada app de entrega for ligada. */
(() => {
  const APPS_C = [["uber", "Uber"], ["99", "99"], ["indrive", "inDrive"], ["cabify", "Cabify"], ["ubermoto", "Uber Moto"], ["99moto", "99 Moto"]];
  const APPS_E = [["ifood", "iFood"], ["rappi", "Rappi"], ["keeta", "Keeta"], ["lalamove", "Lalamove"], ["uberflash", "Uber Flash"], ["99entrega", "99 Entrega"],
    ["loggi", "Loggi"], ["borzo", "Borzo"], ["mercadolivre", "Mercado Livre"], ["shopee", "Shopee"], ["amazon", "Amazon Flex"]];
  const LE = window.BIZU_PLATAFORMA === "ios" ? ["uber", "99"] : ["uber", "99", "ifood"];   // apps que o Bizu já lê (iFood: no Android)
  const ENTREGA = { valorMin: 7, kmRuim: 1.5, kmBom: 2.5, horaBom: 25, maxKmColeta: 3, maxKmTotal: 12, maxPedidos: 2 };
  /** Ponto de partida de cada veículo (o entregador ajusta depois). Bicicleta: rotas curtas, ganha no R$/km;
   *  carro: aceita ir mais longe; utilitário e caminhão: frete (Lalamove e afins), poucas paradas e valor maior.
   *  O mesmo quadro está no Android (Entrega.kt): mudou aqui, muda lá. */
  const ENTREGA_TIPO = {
    moto: { valorMin: 7, kmRuim: 1.5, kmBom: 2.5, horaBom: 25, maxKmColeta: 4, maxKmTotal: 15, maxPedidos: 2 },
    bicicleta: { valorMin: 6, kmRuim: 1.8, kmBom: 3, horaBom: 18, maxKmColeta: 2, maxKmTotal: 6, maxPedidos: 2 },
    carro: { valorMin: 9, kmRuim: 1.4, kmBom: 2.2, horaBom: 28, maxKmColeta: 5, maxKmTotal: 20, maxPedidos: 3 },
    utilitario: { valorMin: 25, kmRuim: 2, kmBom: 3, horaBom: 35, maxKmColeta: 8, maxKmTotal: 60, maxPedidos: 1 },
    caminhao: { valorMin: 60, kmRuim: 3, kmBom: 4.5, horaBom: 45, maxKmColeta: 15, maxKmTotal: 150, maxPedidos: 1 },
  };
  const tipoDe = c => c.tipoVeiculo || (c.veiculo === "moto" ? "moto" : c.veiculo === "bicicleta" ? "bicicleta" : "carro");
  const padrao = tipo => ({ ...(ENTREGA_TIPO[tipo] || ENTREGA) });
  const NOMES = Object.fromEntries([...APPS_C, ...APPS_E]);
  const ehEntrega = id => APPS_E.some(a => a[0] === id);

  /** Lista de apps (quem é antigo só tinha appUber/app99). */
  function apps(c = crit) {
    if (!Array.isArray(c.appsTrabalho)) c.appsTrabalho = [...(c.appUber !== false ? ["uber"] : []), ...(c.app99 !== false ? ["99"] : [])];
    return c.appsTrabalho;
  }
  const entrega = (c = crit) => (c.entrega = { ...padrao(tipoDe(c)), ...(c.entrega || {}) });
  /** Nota de uma entrega: o = { valor, km (rota inteira, já com a ida até a coleta), kmColeta, min, pedidos }.
   *  Mesma regra do Android (Entrega.kt). Devolve { v: BOA|MEDIA|RUIM, lucro, rkm, rh, custo, motivos }. */
  function avaliar(o, c = crit) {
    const e = entrega(c), km = Math.max(0.1, +o.km || 0), valor = +o.valor || 0, ck = custoKm(c);
    const custo = ck * km, lucro = valor - custo, rkm = valor / km, rh = o.min > 0 ? valor / o.min * 60 : null;
    // R$/km e R$/hora juntos (um bom compensa o outro); limites deixam amarelo; mínimo e prejuízo deixam vermelho.
    const fx = (x, r, b) => x < r ? "RUIM" : x < b ? "MEDIA" : "BOA", O = { BOA: 0, MEDIA: 1, RUIM: 2 };
    const cKm = fx(rkm, e.kmRuim, e.kmBom), cH = rh == null ? cKm : fx(rh, e.horaBom * 0.6, e.horaBom);
    const s = O[cKm] + O[cH];
    let v = s <= 1 ? "BOA" : s === 2 ? "MEDIA" : "RUIM";
    const motivos = [], alerta = t => { if (v === "BOA") v = "MEDIA"; motivos.push(t); }, ruim = t => { v = "RUIM"; motivos.push(t); };
    if (cKm !== "BOA") motivos.push(`só ${brl(rkm)}/km`);
    if (rh != null && cH !== "BOA") motivos.push(`só ${brl(rh)}/hora`);
    if (valor < e.valorMin) ruim(`abaixo do mínimo de ${brl(e.valorMin)}`);
    if (lucro <= 0) ruim("dá prejuízo");
    if (o.kmColeta > e.maxKmColeta) alerta(`coleta longe (${dec(o.kmColeta, 1)} km)`);
    if (km > e.maxKmTotal) alerta(`rota longa (${dec(km, 1)} km)`);
    if ((o.pedidos || 1) > e.maxPedidos) alerta(`${o.pedidos} pedidos juntos`);
    return { v, lucro, rkm, rh, custo, motivos };
  }
  const temEntrega = (c = crit) => apps(c).some(ehEntrega);
  const resumo = (c = crit) => { const a = apps(c); return a.length ? a.map(x => x.startsWith("outro:") ? x.slice(6) : NOMES[x] || x).join(", ") : "Nenhum marcado"; };
  window.Entregas = { APPS_C, APPS_E, ENTREGA, ENTREGA_TIPO, padrao, apps, entrega, avaliar, temEntrega, resumo, ehEntrega };

  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = v => String(v).replace(".", ",");
  let el = null;
  function salvar() { crit.appUber = apps().includes("uber"); crit.app99 = apps().includes("99"); crit.appLalamove = apps().includes("lalamove"); Store.setCriterios(crit); mudou(true); }
  function chips(lista) {
    const a = apps();
    return `<div class="ap-chips">${lista.map(([k, t]) => `<button type="button" class="ap-chip${a.includes(k) ? " sel" : ""}" data-app="${k}" aria-pressed="${a.includes(k)}">${t}${LE.includes(k) ? "" : k === "ifood" ? " <small>lê no Android</small>" : " <small>em breve</small>"}</button>`).join("")}</div>`;
  }
  function campo(k, rot, un, dica) { const e = entrega();
    return `<div class="ap-campo"><label for="en_${k}">${rot}</label><div class="ap-in"><input id="en_${k}" inputmode="decimal" value="${num(e[k])}"><span>${un}</span></div>${dica ? `<small>${dica}</small>` : ""}</div>`; }
  const tcampo = (id, rot, un, val) => `<div class="ap-campo"><label for="${id}">${rot}</label><div class="ap-in"><input id="${id}" inputmode="decimal" value="${val}"><span>${un}</span></div></div>`;
  function desenhar() {
    const outro = apps().find(x => x.startsWith("outro:"));
    const IOSP = window.BIZU_PLATAFORMA === "ios";
    el.querySelector(".fv-corpo").innerHTML = modo === "apps" ? `
      <p class="fv-sub">Hoje o Bizu lê as ofertas da <b>Uber</b>, da <b>99</b>${IOSP ? "" : " e do <b>iFood</b>"}. Os outros apps entram aos poucos: marque onde você trabalha, que eu aviso quando a leitura chegar.</p>
      <div class="fv-novo"><h3>Corrida</h3>${chips(APPS_C)}</div>
      <div class="fv-novo"><h3>Entrega e frete</h3>${chips(APPS_E)}
        <label for="apOutro">Outro app <small>(opcional)</small></label><input id="apOutro" maxlength="40" placeholder="Qual?" value="${esc(outro ? outro.slice(6) : "")}"></div>
      <p class="fv-sub">O que vale numa corrida fica em Ajustes › Critérios das corridas; numa entrega, em Ajustes › Critérios das entregas.</p>` : `
      <p class="fv-sub">Vale para ${IOSP ? "os apps de entrega" : "o <b>iFood</b> e os outros apps de entrega"}. As corridas da Uber e da 99 seguem os Critérios das corridas.</p>
      <div class="fv-novo ap-ent"><h3>O que vale a pena numa entrega · ${esc(window.Veiculos ? Veiculos.ativo().nome : "")}</h3>
        <p class="fv-sub" style="margin:0">Com isso eu marco cada entrega de verde, amarelo ou vermelho. Cada veículo tem os seus valores: troque em Meus veículos.</p>
        <button type="button" class="link" id="apTipico">Voltar aos valores típicos de ${esc((window.Veiculos && Veiculos.TIPOS[tipoDe(crit)] || "").toLowerCase())}</button>
        <div class="ap-grid">${campo("valorMin", "Valor mínimo por entrega", "R$")}${campo("horaBom", "Boa a partir de", "R$/hora")}
        ${campo("kmRuim", "Ruim abaixo de", "R$/km")}${campo("kmBom", "Boa a partir de", "R$/km")}
        ${campo("maxKmColeta", "Até a coleta, no máximo", "km", "Distância até o restaurante ou a loja.")}${campo("maxKmTotal", "Entrega inteira, no máximo", "km")}
        ${campo("maxPedidos", "Pedidos juntos, no máximo", "pedidos", "Rota com mais de uma entrega.")}</div></div>
      <div class="fv-novo ap-teste"><h3>Teste uma entrega</h3>
        <p class="fv-sub" style="margin:0">Coloque os números de um pedido e veja a cor que eu daria.</p>
        <div class="ap-grid">${tcampo("tValor", "Valor", "R$", "8,50")}${tcampo("tKm", "Rota inteira", "km", "4,2")}
        ${tcampo("tCol", "Até a coleta", "km", "1,1")}${tcampo("tMin", "Tempo", "min", "20")}</div>
        <div id="apRes" class="ap-res" aria-live="polite"></div></div>`;
    const testar = () => { const g = id => paraNum(el.querySelector("#" + id).value);
      const a = avaliar({ valor: g("tValor"), km: g("tKm"), kmColeta: g("tCol"), min: g("tMin"), pedidos: 1 });
      el.querySelector("#apRes").className = "ap-res " + a.v.toLowerCase();
      el.querySelector("#apRes").innerHTML = `<b>${{ BOA: "BOA", MEDIA: "MÉDIA", RUIM: "RUIM" }[a.v]}</b><span>${a.lucro >= 0 ? "Lucro" : "Prejuízo"} ${brl(Math.abs(a.lucro))} · ${brl(a.rkm)}/km${a.rh != null ? ` · ${brl(a.rh)}/h` : ""}</span>${a.motivos.length ? `<small>${a.motivos.join(" · ")}</small>` : ""}`; };
    if (modo === "entrega") { el.querySelectorAll(".ap-teste input").forEach(i => i.oninput = testar); testar(); }
    const tip = el.querySelector("#apTipico"); if (tip) tip.onclick = () => { crit.entrega = padrao(tipoDe(crit)); salvar(); desenhar(); };
    el.querySelectorAll(".ap-chip").forEach(b => b.onclick = () => { const k = b.dataset.app, a = apps();
      crit.appsTrabalho = a.includes(k) ? a.filter(x => x !== k) : [...a, k]; salvar(); desenhar(); });
    const o = el.querySelector("#apOutro"); if (o) o.onchange = () => { crit.appsTrabalho = apps().filter(x => !x.startsWith("outro:")); if (o.value.trim()) crit.appsTrabalho.push("outro:" + o.value.trim().slice(0, 40)); salvar(); };
    Object.keys(ENTREGA).forEach(k => { const i = el.querySelector("#en_" + k); if (i) i.onchange = () => {
      const v = paraNum(i.value); if (!(v >= 0)) { i.value = num(entrega()[k]); return; }
      const e = entrega(); e[k] = k === "maxPedidos" ? Math.max(1, Math.round(v)) : v;
      if (e.kmRuim >= e.kmBom) e.kmRuim = Math.round(e.kmBom * 0.7 * 10) / 10;
      salvar(); desenhar(); }; });
  }
  function fechar() { if (!el) return; el.classList.add("fecha"); const e = el; el = null; document.body.style.overflow = ""; setTimeout(() => e.remove(), 260); }
  let modo = "apps";
  window.abrirEntregas = () => abrirTela("entrega");
  window.abrirApps = () => abrirTela("apps");
  function abrirTela(m) {
    if (el) return;
    modo = m; const titulo = m === "apps" ? "Meus apps" : "Critérios das entregas";
    el = document.createElement("div"); el.id = "frota"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", titulo);
    el.innerHTML = `<div class="fv-topo"><button type="button" class="cq-volta" aria-label="Fechar">‹</button><h2>${titulo}</h2></div><div class="fv-corpo"></div>`;
    document.body.appendChild(el); document.body.style.overflow = "hidden";
    el.querySelector(".cq-volta").onclick = fechar; desenhar();
  }
})();
