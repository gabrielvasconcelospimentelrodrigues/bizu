/* Configuração rápida: 5 perguntas com valores já sugeridos, no lugar de dezenas de campos.
 * Abre sozinha depois da apresentação, no "Vamos deixar tudo pronto" e em Ajustes. Tudo pode ser refinado depois em Ajustes. */
(() => {
  const SUGESTAO = {
    gasolina: { preco: 6.29, carro: 11, moto: 35 }, etanol: { preco: 4.29, carro: 8, moto: 25 }, gnv: { preco: 4.99, carro: 13, moto: 13 },
  };
  const FIXO = { alugado: 800, financiado: 1400, quitado: 250 };   // por semana (alugado) ou por mês
  const MANUT = { alugado: 0.03, financiado: 0.15, quitado: 0.15 }; // R$/km (no aluguel a locadora cobre a revisão)
  let r = {};
  const n = v => paraNum(v);
  const segs = (id, ops, atual) => `<div class="seg" id="${id}" role="radiogroup">${ops.map(([v, t]) =>
    `<button type="button" data-v="${v}" role="radio" class="${v === atual ? "sel" : ""}" aria-checked="${v === atual}">${t}</button>`).join("")}</div>`;
  const campo = (id, rot, val, un, modo = "decimal") => `<label class="rot" for="${id}">${rot}</label>
    <div class="campo"><input id="${id}" inputmode="${modo}" value="${val}"><span>${un}</span></div>`;

  function inicial() {
    const c = crit, el = c.veiculo === "eletrico", moto = c.veiculo === "moto";
    const sit = c.carro?.proprio ? (c.fixosPeriodo === "mes" && c.custosFixos > 600 ? "financiado" : "quitado") : "alugado";
    return { veiculo: el ? "eletrico" : moto ? "moto" : "carro", sit, comb: c.consumoKmL < 9.5 && !el ? "etanol" : "gasolina",
      fixo: c.custosFixos, preco: el ? c.precoCasa : c.precoLitro || c.precoCombustivel, consumo: c.consumoKmL,
      onde: ondeCarrega(c), posto: c.precoPosto || 2,
      km: c.kmPorDia, dias: String(Math.min(7, Math.max(5, Math.round(c.diasPorMes * 12 / 52)))) };
  }
  // O que vai para os ajustes (mesmos campos do RideEvaluator.kt / Criterios.swift)
  function aplicar(c) {
    const el = r.veiculo === "eletrico";
    c.veiculo = r.veiculo; c.tipoVeiculo = r.veiculo === "moto" ? "moto" : ["utilitario", "caminhao"].includes(c.tipoVeiculo) ? c.tipoVeiculo : "carro"; c.consumoKmL = n(r.consumo) || c.consumoKmL;
    if (el) {
      c.precoCasa = n(r.preco) || c.precoCasa; c.precoPosto = n(r.posto) || c.precoPosto;
      const p = +c.pctCasa || 0;
      c.pctCasa = r.onde === "casa" ? 100 : r.onde === "rua" ? 0 : (p > 0 && p < 100 ? p : 50);
      c.precoCombustivel = precoEletrico(c);
    }
    else { c.precoCombustivel = c.precoLitro = n(r.preco) || c.precoCombustivel; }
    c.custosFixos = n(r.fixo); c.fixosPeriodo = r.sit === "alugado" ? "semana" : "mes";
    c.manutencaoPorKm = (r.veiculo === "moto" ? 0.5 : el ? 0.6 : 1) * MANUT[r.sit];
    c.kmPorDia = n(r.km) || c.kmPorDia; c.diasPorMes = Math.round(+r.dias * 52 / 12);
    c.carro = c.carro || {}; c.carro.proprio = r.sit !== "alugado";
    if (!c.carro.proprio) c.depreciacaoPorKm = 0;
    return c;
  }
  function desenhar() {
    const el = r.veiculo === "eletrico", rotFixo = { alugado: "Aluguel por semana", financiado: "Parcela + seguro + IPVA por mês", quitado: "Seguro + IPVA + licenciamento por mês" }[r.sit];
    $("rapidoCorpo").innerHTML = `
      <div class="card"><h3>1. O que você dirige?</h3>${segs("rVeic", [["carro", "Carro"], ["eletrico", "Elétrico"], ["moto", "Moto"]], r.veiculo)}</div>
      <div class="card"><h3>2. ${r.veiculo === "moto" ? "A moto" : "O carro"} é…</h3>${segs("rSit", [["alugado", "Alugado"], ["financiado", "Financiado"], ["quitado", "Quitado"]], r.sit)}
        ${campo("rFixo", rotFixo, dec(r.fixo, 0), "R$", "numeric")}</div>
      <div class="card"><h3>3. ${el ? "Energia" : "Combustível"}</h3>
        ${el ? `<label class="rot">Onde você carrega</label>${segs("rOnde", [["casa", "Em casa"], ["rua", "Na rua"], ["ambos", "Nos dois"]], r.onde)}` : segs("rComb", [["gasolina", "Gasolina"], ["etanol", "Etanol"], ["gnv", "GNV"]], r.comb)}
        ${el ? `<div class="grid2">${r.onde !== "rua" ? `<div>${campo("rPreco", "kWh em casa", dec(r.preco), "R$")}</div>` : ""}${r.onde !== "casa" ? `<div>${campo("rPosto", "kWh na rua", dec(r.posto), "R$")}</div>` : ""}</div>` : ""}
        <div class="grid2">${el ? "" : `<div>${campo("rPreco", r.comb === "gnv" ? "Preço do m³" : "Preço do litro", dec(r.preco), "R$")}</div>`}
        <div>${campo("rCons", "Faz", dec(r.consumo, 1), el ? "km/kWh" : r.comb === "gnv" ? "km/m³" : "km/L")}</div></div></div>
      <div class="card"><h3>4. Quanto você roda</h3><div class="grid2"><div>${campo("rKm", "Por dia", dec(r.km, 0), "km", "numeric")}</div><div></div></div>
        <label class="rot">Dias por semana</label>${segs("rDias", [["5", "5"], ["6", "6"], ["7", "7"]], r.dias)}</div>
      <div class="card resultado-rapido" id="rRes"></div>
      <button class="btn" id="rSalvar" type="button">Pronto, usar esses números</button>
      <p class="desc" style="text-align:center">Dá para refinar depois em Ajustes → Custos e rotina.</p>`;
    const liga = (id, k, depois) => $(id)?.querySelectorAll("button").forEach(b => b.onclick = () => { r[k] = b.dataset.v; depois?.(); desenhar(); });
    liga("rVeic", "veiculo", () => { if (r.veiculo === "eletrico") { r.preco = crit.precoCasa || 0.9; r.consumo = 7; } else { const s = SUGESTAO[r.comb]; r.preco = s.preco; r.consumo = s[r.veiculo === "moto" ? "moto" : "carro"]; } });
    liga("rSit", "sit", () => { r.fixo = FIXO[r.sit]; });
    liga("rComb", "comb", () => { const s = SUGESTAO[r.comb]; r.preco = s.preco; r.consumo = s[r.veiculo === "moto" ? "moto" : "carro"]; });
    liga("rDias", "dias");
    liga("rOnde", "onde");
    [["rFixo", "fixo"], ["rPreco", "preco"], ["rPosto", "posto"], ["rCons", "consumo"], ["rKm", "km"]].forEach(([id, k]) => { if ($(id)) $(id).oninput = () => { r[k] = n($(id).value); resultado(); }; });
    $("rSalvar").onclick = () => {
      aplicar(crit); Store.setCriterios(crit); marcarFeito("custos"); carregarCriterios(); mudou(true);
      aviso(`Pronto! Seu custo: ${brl(custoKm(crit))} por km`); limparPilha(); abrir("inicio");
    };
    resultado();
  }
  function resultado() {
    const c = aplicar(JSON.parse(JSON.stringify(crit)));
    $("rRes").innerHTML = `<h3>Seu custo por km</h3>
      <div class="estudo-resumo"><div><span>Só ${eletrico(c) ? "energia" : "combustível"}</span><b>${brl(custoKm(c, "basico"))}</b></div>
      <div><span>Com fixos</span><b>${brl(custoKm(c, "medio"))}</b></div><div><span>Real</span><b>${brl(custoKm(c, "rigoroso"))}</b></div></div>
      <p class="desc">Uma corrida que paga menos que <b>${brl(custoKm(c))}/km</b> dá prejuízo no nível que você usa (${{ basico: "Básico", medio: "Médio", rigoroso: "Rigoroso" }[nivelCusto(c)]}). O "real" inclui km rodado vazio, ${c.carro?.proprio ? "depreciação, " : ""}MEI, celular e reserva.</p>`;
  }
  window.abrirRapido = () => { r = inicial(); abrir("rapido"); desenhar(); };
  // Depois da apresentação, na primeira vez
  // A primeira configuração agora é o começo guiado (comeco.js); a rápida fica em Ajustes.
})();
