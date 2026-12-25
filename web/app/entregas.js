/* Bizu — meus apps e entregas: em quais apps o motorista trabalha (Uber e 99 o Bizu já lê; os outros entram aos poucos)
 * e o que vale a pena numa entrega. Fica tudo salvo nos critérios (crit.appsTrabalho e crit.entrega) para já valer
 * quando a leitura de cada app de entrega for ligada. */
(() => {
  const APPS_C = [["uber", "Uber"], ["99", "99"], ["indrive", "inDrive"], ["cabify", "Cabify"], ["ubermoto", "Uber Moto"], ["99moto", "99 Moto"]];
  const APPS_E = [["ifood", "iFood"], ["rappi", "Rappi"], ["keeta", "Keeta"], ["lalamove", "Lalamove"], ["uberflash", "Uber Flash"], ["99entrega", "99 Entrega"],
    ["loggi", "Loggi"], ["borzo", "Borzo"], ["mercadolivre", "Mercado Livre"], ["shopee", "Shopee"], ["amazon", "Amazon Flex"]];
  const LE = ["uber", "99"];   // apps que o Bizu já lê
  const ENTREGA = { valorMin: 7, kmRuim: 1.5, kmBom: 2.5, horaBom: 25, maxKmColeta: 3, maxKmTotal: 12, maxPedidos: 2 };
  const NOMES = Object.fromEntries([...APPS_C, ...APPS_E]);
  const ehEntrega = id => APPS_E.some(a => a[0] === id);

  /** Lista de apps (quem é antigo só tinha appUber/app99). */
  function apps(c = crit) {
    if (!Array.isArray(c.appsTrabalho)) c.appsTrabalho = [...(c.appUber !== false ? ["uber"] : []), ...(c.app99 !== false ? ["99"] : [])];
    return c.appsTrabalho;
  }
  const entrega = (c = crit) => (c.entrega = { ...ENTREGA, ...(c.entrega || {}) });
  const temEntrega = (c = crit) => apps(c).some(ehEntrega);
  const resumo = (c = crit) => { const a = apps(c); return a.length ? a.map(x => x.startsWith("outro:") ? x.slice(6) : NOMES[x] || x).join(", ") : "Nenhum marcado"; };
  window.Entregas = { APPS_C, APPS_E, ENTREGA, apps, entrega, temEntrega, resumo, ehEntrega };

  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = v => String(v).replace(".", ",");
  let el = null;
  function salvar() { crit.appUber = apps().includes("uber"); crit.app99 = apps().includes("99"); crit.appLalamove = apps().includes("lalamove"); Store.setCriterios(crit); mudou(true); }
  function chips(lista) {
    const a = apps();
    return `<div class="ap-chips">${lista.map(([k, t]) => `<button type="button" class="ap-chip${a.includes(k) ? " sel" : ""}" data-app="${k}" aria-pressed="${a.includes(k)}">${t}${LE.includes(k) ? "" : " <small>em breve</small>"}</button>`).join("")}</div>`;
  }
  function campo(k, rot, un, dica) { const e = entrega();
    return `<div class="ap-campo"><label for="en_${k}">${rot}</label><div class="ap-in"><input id="en_${k}" inputmode="decimal" value="${num(e[k])}"><span>${un}</span></div>${dica ? `<small>${dica}</small>` : ""}</div>`; }
  function desenhar() {
    const outro = apps().find(x => x.startsWith("outro:"));
    el.querySelector(".fv-corpo").innerHTML = `
      <p class="fv-sub">Hoje o Bizu lê as ofertas da <b>Uber</b> e da <b>99</b>. Os outros apps entram aos poucos: marque onde você trabalha e deixe as entregas configuradas, que já vale quando a leitura chegar.</p>
      <div class="fv-novo"><h3>Corrida</h3>${chips(APPS_C)}</div>
      <div class="fv-novo"><h3>Entrega e frete</h3>${chips(APPS_E)}
        <label for="apOutro">Outro app <small>(opcional)</small></label><input id="apOutro" maxlength="40" placeholder="Qual?" value="${esc(outro ? outro.slice(6) : "")}"></div>
      <div class="fv-novo ap-ent"><h3>O que vale a pena numa entrega</h3>
        <p class="fv-sub" style="margin:0">Com isso eu marco cada entrega de verde, amarelo ou vermelho, igual às corridas.</p>
        <div class="ap-grid">${campo("valorMin", "Valor mínimo por entrega", "R$")}${campo("horaBom", "Boa a partir de", "R$/hora")}
        ${campo("kmRuim", "Ruim abaixo de", "R$/km")}${campo("kmBom", "Boa a partir de", "R$/km")}
        ${campo("maxKmColeta", "Até a coleta, no máximo", "km", "Distância até o restaurante ou a loja.")}${campo("maxKmTotal", "Entrega inteira, no máximo", "km")}
        ${campo("maxPedidos", "Pedidos juntos, no máximo", "pedidos", "Rota com mais de uma entrega.")}</div></div>`;
    el.querySelectorAll(".ap-chip").forEach(b => b.onclick = () => { const k = b.dataset.app, a = apps();
      crit.appsTrabalho = a.includes(k) ? a.filter(x => x !== k) : [...a, k]; salvar(); desenhar(); });
    const o = el.querySelector("#apOutro"); o.onchange = () => { crit.appsTrabalho = apps().filter(x => !x.startsWith("outro:")); if (o.value.trim()) crit.appsTrabalho.push("outro:" + o.value.trim().slice(0, 40)); salvar(); };
    Object.keys(ENTREGA).forEach(k => { const i = el.querySelector("#en_" + k); i.onchange = () => {
      const v = paraNum(i.value); if (!(v >= 0)) { i.value = num(entrega()[k]); return; }
      const e = entrega(); e[k] = k === "maxPedidos" ? Math.max(1, Math.round(v)) : v;
      if (e.kmRuim >= e.kmBom) e.kmRuim = Math.round(e.kmBom * 0.7 * 10) / 10;
      salvar(); desenhar(); }; });
  }
  function fechar() { if (!el) return; el.classList.add("fecha"); const e = el; el = null; document.body.style.overflow = ""; setTimeout(() => e.remove(), 260); }
  window.abrirApps = () => {
    if (el) return;
    el = document.createElement("div"); el.id = "frota"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Meus apps e entregas");
    el.innerHTML = `<div class="fv-topo"><button type="button" class="cq-volta" aria-label="Fechar">‹</button><h2>Meus apps e entregas</h2></div><div class="fv-corpo"></div>`;
    document.body.appendChild(el); document.body.style.overflow = "hidden";
    el.querySelector(".cq-volta").onclick = fechar; desenhar();
  };
})();
