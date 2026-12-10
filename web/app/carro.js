/* Aba Carro: km do painel, troca de óleo e revisão (com aviso), lançamentos, depreciação pela tabela FIPE e onde abastecer.
 * Tudo fica em crit.carro (guardado com os ajustes) e crit.depreciacaoPorKm (entra no custo por km do Android e do iPhone).
 * A estimativa de km é a mesma do Manutencao.kt: km informado + km por dia × dias por mês ÷ 30 desde então. */
(() => {
  const PERTO_KM = 500;
  const FIPE = "https://parallelum.com.br/fipe/api/v1/carros";
  const km0 = v => Math.round(v).toLocaleString("pt-BR");
  const intDe = id => { const v = parseInt(String($(id).value).replace(/\D/g, ""), 10); return isNaN(v) ? 0 : v; };
  const numDe = id => { const v = parseFloat(String($(id).value).replace(/\./g, "").replace(",", ".")); return isNaN(v) ? 0 : v; };
  const car = () => {
    if (!crit.carro || typeof crit.carro !== "object") crit.carro = {};
    const c = crit.carro;
    if (!c.oleoInt) c.oleoInt = 5000;
    if (!c.revisaoInt) c.revisaoInt = 10000;
    if (!Array.isArray(c.lanc)) c.lanc = [];
    return c;
  };
  const salvar = () => mudou(true);

  /** Km estimado agora (null = ainda não informou o km do painel). */
  function kmEstimado(c = car(), agora = Date.now()) {
    if (!(c.odometro > 0)) return null;
    const dias = Math.max(0, agora - (c.odometroEm || agora)) / 86400000;
    return c.odometro + dias * crit.kmPorDia * crit.diasPorMes / 30;
  }
  /** Óleo e revisão: próxima troca e quanto falta (negativo = passou). */
  function itens() {
    const c = car(), km = kmEstimado(c);
    if (km == null || crit.veiculo === "bicicleta") return [];
    return [["oleo", "Troca de óleo"], ["revisao", "Revisão"]]
      .filter(([k]) => !(k === "oleo" && eletrico(crit)))
      .filter(([k]) => c[k + "Km"] > 0 && c[k + "Int"] > 0)
      .map(([k, nome]) => ({ k, nome, proxima: c[k + "Km"] + c[k + "Int"], faltam: c[k + "Km"] + c[k + "Int"] - km }));
  }
  const fase = i => i.faltam <= 0 ? "vencida" : i.faltam <= PERTO_KM ? "perto" : "";
  const textoItem = i => i.faltam <= 0 ? `<b class="t-RUIM">Passou uns ${km0(-i.faltam)} km</b> (era com ${km0(i.proxima)} km)`
    : `<b class="${fase(i) ? "t-MEDIA" : "t-BOA"}">Faltam uns ${km0(i.faltam)} km</b> · próxima com ${km0(i.proxima)} km`;
  /** Para o Início: avisos de óleo e revisão perto ou atrasados. */
  window.alertasCarro = () => itens().filter(fase);

  function render() {
    const c = car(), km = kmEstimado(c);
    $("cOdometro").placeholder = km ? km0(km) : "ex.: 52.300";
    $("cKmInfo").innerHTML = km == null ? "Informe o km do painel. Entre uma atualização e outra, o Bizu estima pela sua rotina."
      : `Estimado agora: <b>${km0(km)} km</b>. Informado em ${new Date(c.odometroEm).toLocaleDateString("pt-BR")}; o resto é estimativa pela sua rotina (${km0(crit.kmPorDia)} km por dia). Atualize de vez em quando.`;
    $("cCardOleo").hidden = eletrico(crit) || crit.veiculo === "bicicleta";
    ["oleo", "revisao"].forEach(k => {
      $(k === "oleo" ? "cOleoKm" : "cRevisaoKm").value = c[k + "Km"] ? km0(c[k + "Km"]) : "";
      $(k === "oleo" ? "cOleoInt" : "cRevisaoInt").value = km0(c[k + "Int"]);
      const i = itens().find(x => x.k === k);
      $(k === "oleo" ? "cOleoStatus" : "cRevisaoStatus").innerHTML = i ? `<p class="desc">${textoItem(i)}</p>`
        : `<p class="desc">${km == null ? "Informe o km do painel acima e" : "Informe"} o km da última ${k === "oleo" ? "troca" : "revisão"} para o Bizu avisar.</p>`;
    });
    const al = window.alertasCarro();
    $("carroAlerta").hidden = !al.length;
    $("carroAlerta").innerHTML = al.map(i => `<p>🔧 <b>${i.nome}</b>: ${textoItem(i)}</p>`).join("");
    renderLanc(); renderFipe();
  }
  window.renderCarro = render;

  // ===== Km do painel e intervalos =====
  $("cSalvarKm").onclick = () => {
    const v = intDe("cOdometro");
    if (v < 1) { aviso("Digite o km do painel"); return; }
    const c = car(); c.odometro = v; c.odometroEm = Date.now(); $("cOdometro").value = "";
    salvar(); render();
  };
  [["cOleoKm", "oleoKm"], ["cOleoInt", "oleoInt"], ["cRevisaoKm", "revisaoKm"], ["cRevisaoInt", "revisaoInt"]].forEach(([id, k]) =>
    $(id).addEventListener("change", () => { car()[k] = intDe(id); salvar(); render(); }));

  // ===== Lançamentos =====
  let tipo = "oleo";
  $("cLancTipo").querySelectorAll("button").forEach(b => b.onclick = () => {
    tipo = b.dataset.v; $("cLancTipo").querySelectorAll("button").forEach(x => x.classList.toggle("sel", x === b));
  });
  const NOMES = { oleo: "Troca de óleo", revisao: "Revisão", outro: "Serviço" };
  $("cLancar").onclick = () => {
    const c = car(), kmL = intDe("cLancKm") || Math.round(kmEstimado(c) || 0);
    if (!kmL) { aviso("Digite o km do painel"); return; }
    c.lanc.push({ id: Date.now(), tipo, km: kmL, valor: numDe("cLancValor"), obs: $("cLancObs").value.trim().slice(0, 80), data: Date.now() });
    if (tipo !== "outro" && kmL >= (c[tipo + "Km"] || 0)) c[tipo + "Km"] = kmL;
    if (kmL > (kmEstimado(c) || 0)) { c.odometro = kmL; c.odometroEm = Date.now(); }
    ["cLancKm", "cLancValor", "cLancObs"].forEach(id => $(id).value = "");
    salvar(); render(); aviso(NOMES[tipo] + " lançada ✓");
  };
  function renderLanc() {
    const l = car().lanc.slice().sort((a, b) => b.data - a.data);
    const ano = new Date().getFullYear(), gastoAno = l.filter(x => new Date(x.data).getFullYear() === ano).reduce((s, x) => s + (x.valor || 0), 0);
    $("cLancLista").innerHTML = !l.length ? "" : `<h4 class="rm-t">Lançados${gastoAno ? ` · ${brl(gastoAno)} em ${ano}` : ""}</h4>` + l.map(x =>
      `<div class="l" style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin:6px 0">
        <span><b>${NOMES[x.tipo] || "Serviço"}</b> · ${km0(x.km)} km<br><small>${new Date(x.data).toLocaleDateString("pt-BR")}${x.valor ? " · " + brl(x.valor) : ""}${x.obs ? " · " + escH(x.obs) : ""}</small></span>
        <button class="btn sec" data-apagar="${x.id}" style="width:auto;margin:0;padding:6px 12px">Apagar</button></div>`).join("");
  }
  // Apagar (toque duas vezes): desfaz o lançamento e, se era a última troca, volta à anterior
  $("cLancLista").addEventListener("click", e => {
    const b = e.target.closest("[data-apagar]"); if (!b) return;
    if (b.dataset.conf !== "1") { b.dataset.conf = "1"; b.textContent = "Apagar?"; return; }
    const c = car(), id = +b.dataset.apagar, x = c.lanc.find(y => y.id === id);
    c.lanc = c.lanc.filter(y => y.id !== id);
    if (x && x.tipo !== "outro" && c[x.tipo + "Km"] === x.km)
      c[x.tipo + "Km"] = Math.max(0, ...c.lanc.filter(y => y.tipo === x.tipo).map(y => y.km));
    salvar(); render(); aviso("Lançamento apagado");
  });

  // ===== Depreciação pela tabela FIPE =====
  // Quanto o carro perde em um ano = valor do ano dele hoje − valor do mesmo modelo um ano mais velho.
  // Dividido pelos km que você roda no ano, vira custo por km (só se o carro é seu).
  const opcoes = (sel, lista, atual, vazio) => {
    $(sel).innerHTML = `<option value="">${vazio}</option>` + lista.map(x => `<option value="${escH(x.codigo)}"${String(x.codigo) === String(atual) ? " selected" : ""}>${escH(x.nome)}</option>`).join("");
  };
  const buscar = async p => { const r = await fetch(FIPE + p); if (!r.ok) throw new Error(r.status); return r.json(); };
  const reais = s => parseFloat(String(s).replace(/[^\d,]/g, "").replace(",", ".")) || 0;
  let carregouMarcas = false;
  async function renderFipe() {
    const f = car().fipe || {};
    $("cProprio").checked = !!car().proprio;
    $("cFipeCampos").hidden = !car().proprio;
    $("cCardFipe").hidden = crit.veiculo === "bicicleta";
    mostrarDeprec();
    if (!car().proprio || carregouMarcas) return;
    try {
      opcoes("cMarca", await buscar("/marcas"), f.marca, "Escolha a marca"); carregouMarcas = true;
      if (f.marca) { opcoes("cModelo", (await buscar(`/marcas/${f.marca}/modelos`)).modelos, f.modelo, "Escolha o modelo"); }
      if (f.modelo) opcoes("cAno", anosLegiveis(await buscar(`/marcas/${f.marca}/modelos/${f.modelo}/anos`)), f.ano, "Escolha o ano");
    } catch { $("cFipeRes").innerHTML = `<p class="desc">Sem internet para consultar a tabela FIPE agora. Tente de novo mais tarde.</p>`; }
  }
  const anosLegiveis = l => l.map(a => ({ codigo: a.codigo, nome: a.nome.replace(/^32000/, "Zero km") }));
  $("cProprio").addEventListener("change", () => {
    car().proprio = $("cProprio").checked;
    crit.depreciacaoPorKm = car().proprio ? (car().fipe?.porKm || 0) : 0;
    salvar(); renderFipe();
  });
  $("cMarca").addEventListener("change", async () => {
    car().fipe = { marca: $("cMarca").value }; opcoes("cModelo", [], "", "Carregando…"); opcoes("cAno", [], "", "Escolha o ano");
    crit.depreciacaoPorKm = 0; salvar(); mostrarDeprec();
    if ($("cMarca").value) opcoes("cModelo", (await buscar(`/marcas/${$("cMarca").value}/modelos`)).modelos, "", "Escolha o modelo");
  });
  $("cModelo").addEventListener("change", async () => {
    const f = car().fipe; f.modelo = $("cModelo").value; delete f.ano; opcoes("cAno", [], "", "Carregando…");
    if (f.modelo) opcoes("cAno", anosLegiveis(await buscar(`/marcas/${f.marca}/modelos/${f.modelo}/anos`)), "", "Escolha o ano");
  });
  $("cAno").addEventListener("change", async () => {
    const f = car().fipe; f.ano = $("cAno").value; if (!f.ano) return;
    $("cFipeRes").innerHTML = `<p class="desc">Consultando a tabela FIPE…</p>`;
    try {
      const base = `/marcas/${f.marca}/modelos/${f.modelo}/anos`;
      const v = await buscar(`${base}/${f.ano}`);
      const [anoN, comb] = f.ano.split("-"), anos = await buscar(base);
      // O mesmo modelo um ano mais velho (Zero km = "32000": compara com o ano atual)
      const alvo = anoN === "32000" ? String(new Date().getFullYear()) : String(+anoN - 1);
      const ant = anos.find(a => a.codigo === `${alvo}-${comb}`);
      const vAnt = ant ? reais((await buscar(`${base}/${ant.codigo}`)).Valor) : 0;
      const valor = reais(v.Valor);
      // Sem o ano anterior na tabela: usa 10% ao ano, a média dos carros populares
      const porAno = vAnt > 0 && vAnt < valor ? valor - vAnt : valor * 0.10;
      const kmAno = crit.kmPorDia * crit.diasPorMes * 12;
      Object.assign(f, { nome: `${v.Marca} ${v.Modelo} ${v.AnoModelo === 32000 ? "0 km" : v.AnoModelo}`, valor, porAno, estimado: !(vAnt > 0 && vAnt < valor),
        mes: v.MesReferencia, porKm: kmAno > 0 ? Math.round(porAno / kmAno * 1000) / 1000 : 0 });
      crit.depreciacaoPorKm = f.porKm; salvar(); mostrarDeprec();
    } catch { $("cFipeRes").innerHTML = `<p class="desc">Não consegui consultar a tabela FIPE agora. Tente de novo.</p>`; }
  });
  function mostrarDeprec() {
    const f = car().fipe;
    if (!car().proprio) { $("cFipeRes").innerHTML = ""; return; }
    if (!f || !f.valor) { $("cFipeRes").innerHTML = `<p class="desc">Escolha o seu carro. O Bizu vê quanto ele perde de valor em um ano e põe isso no custo por km.</p>`; return; }
    $("cFipeRes").innerHTML = `<div class="linhas">
        <div class="l"><span>${escH(f.nome)}</span><b>${brl(f.valor)}</b></div>
        <div class="l"><span>Perde por ano${f.estimado ? " (estimado, 10%)" : ""}</span><b>${brl(f.porAno)}</b></div>
        <div class="l"><span>Depreciação por km</span><b>${brl(crit.depreciacaoPorKm || 0)}</b></div></div>
      <p class="desc" style="margin-top:6px">Tabela FIPE ${escH(f.mes || "")}. Rodando ${km0(crit.kmPorDia * crit.diasPorMes * 12)} km por ano. ${nivelCusto(crit) === "rigoroso" ? "Já entra no custo por km e no lucro de cada corrida." : "Entra na conta no nível <b>Rigoroso</b> (Ajustes → Custos e rotina)."}</p>`;
  }

  // ===== Onde abastecer: abre o mapa (Google Maps ou Waze, como nos ajustes) buscando perto de você =====
  const abrirMapa = q => {
    const url = crit.mapaPadrao === "waze" ? `https://waze.com/ul?q=${encodeURIComponent(q)}` : `https://www.google.com/maps/search/${encodeURIComponent(q)}`;
    if (Android && Android.abrirLink) Android.abrirLink(url); else window.open(url, "_blank", "noopener");
  };
  $("cPostos").onclick = () => abrirMapa("posto de combustível");
  $("cEletro").onclick = () => abrirMapa("eletroposto carregador carro elétrico");
})();

// ===== Nível de exigência: Básico, Médio e Rigoroso, a partir do custo por km do motorista =====
(() => {
  const NIVEIS = {
    basico: { km: [1.15, 1.4], hora: [20, 32], nota: 4.6, busca: 6, desc: "Aceita mais corridas: amarelo só quando paga pouco acima do seu custo." },
    medio: { km: [1.3, 1.7], hora: [28, 42], nota: 4.7, busca: 4, desc: "Equilíbrio entre volume e lucro." },
    rigoroso: { km: [1.5, 2.1], hora: [35, 55], nota: 4.85, busca: 2.5, desc: "Só fica verde a corrida que paga bem. Bom para horário de muita oferta." },
  };
  const r05 = v => Math.round(v * 20) / 20;
  const valores = n => { const ck = custoKm(crit), p = NIVEIS[n];
    return { kmRuim: r05(ck * p.km[0]), kmBom: r05(ck * p.km[1]), horaRuim: p.hora[0], horaBom: p.hora[1], notaMinima: p.nota, maxKmBusca: p.busca }; };
  const atual = () => Object.keys(NIVEIS).find(n => Object.entries(valores(n)).every(([k, v]) => Math.abs((+crit[k] || 0) - v) < 0.01)) || "";
  function marcar() {
    const n = atual();
    $("nivelCrit").querySelectorAll("button").forEach(b => b.classList.toggle("sel", b.dataset.v === n));
    $("nivelDesc").textContent = n ? NIVEIS[n].desc + ` Custo por km: ${brl(custoKm(crit))}.`
      : "Personalizado: você ajustou as faixas abaixo. Toque num nível para usar o padrão dele.";
  }
  $("nivelCrit").querySelectorAll("button").forEach(b => b.onclick = () => {
    Object.assign(crit, valores(b.dataset.v)); Store.setCriterios(crit); carregarCriterios(); mudou(true); marcar();
  });
  window.marcarNivel = marcar;
})();
$("alertaCarro").onclick = () => abrir("carro");

// ===== Quão real é o lucro: Básico, Médio e Rigoroso (custo usado no cartão, no lucro e na meta) =====
(() => {
  const DESC = {
    basico: "Só o combustível. É o lucro que parece: bom para comparar corridas, mas engana no fim do mês.",
    medio: "Combustível, manutenção e custos fixos (aluguel ou parcela, seguro).",
    rigoroso: "Lucro real: tudo do Médio + quanto o carro perde de valor, o km rodado vazio, MEI, celular, lavagem e uma reserva para imprevistos.",
  };
  function marcar() {
    const n = nivelCusto(crit);
    $("nivelCusto").querySelectorAll("button").forEach(b => b.classList.toggle("sel", b.dataset.v === n));
    $("nivelCustoDesc").innerHTML = `${DESC[n]} Custo por km: <b>${brl(custoKm(crit))}</b>` +
      (n !== "rigoroso" ? ` · no Rigoroso seria <b>${brl(custoKm(crit, "rigoroso"))}</b>.` : ".");
    $("custosReais").hidden = n !== "rigoroso";
  }
  $("nivelCusto").querySelectorAll("button").forEach(b => b.onclick = () => { crit.nivelCusto = b.dataset.v; mudou(true); marcar(); });
  ["vazioPct", "extrasMes", "reservaPct"].forEach(k => $(k).addEventListener("input", () => setTimeout(marcar, 50)));
  window.marcarNivelCusto = marcar;
})();

// ===== Vale a pena rodar? Estudo do lucro real dos últimos 30 dias, do lucro que parece até o real =====
const SALARIO_MINIMO = 1621, SALARIO_HORA = 7.37;   // 2026 (Decreto 12.797/2025): R$ 1.621 por mês, R$ 7,37 por hora
function renderEstudo() {
  const el = $("estudoReal"), c = crit, DIA = 86400000;
  const ac = Store.getHistorico().filter(x => x.app !== "manual" && x.status === "aceita" && x.ts >= Date.now() - 30 * DIA);
  if (ac.length < 5) {
    el.innerHTML = `<h3>Vale a pena rodar?</h3><p class="desc">Depois de ${5 - ac.length} ${5 - ac.length === 1 ? "corrida aceita" : "corridas aceitas"} a mais, o Bizu mostra o seu lucro real: com depreciação, manutenção, km rodado vazio e tudo, comparado com o salário mínimo.</p>`;
    return;
  }
  const periodo = Math.max(1, Math.min(30, Math.ceil((Date.now() - Math.min(...ac.map(x => x.ts))) / DIA)));
  const dias = new Set(ac.map(x => new Date(x.ts).toDateString())).size;
  const soma = k => ac.reduce((s, x) => s + (+x[k] || 0), 0);
  const fat = soma("valor"), km = soma("km"), kmRodado = km / (1 - vazio(c));
  const comb = km * combKm(c), manut = km * c.manutencaoPorKm, fixos = fixosMes(c) * periodo / 30;
  const extraVazio = (kmRodado - km) * (combKm(c) + c.manutencaoPorKm), deprec = kmRodado * (+c.depreciacaoPorKm || 0);
  const extras = (+c.extrasMes || 0) * periodo / 30;
  const antesReserva = comb + manut + fixos + extraVazio + deprec + extras, res = antesReserva * (reserva(c) - 1);
  const basico = fat - comb, medio = basico - manut - fixos, real = fat - antesReserva - res;
  const horas = dias * c.horasPorDia, porHora = horas > 0 ? real / horas : 0, mes = real / periodo * 30;
  const cor = v => v < 0 ? "t-RUIM" : v < SALARIO_HORA ? "t-MEDIA" : "t-BOA";
  const l = (rot, v, forte) => `<div class="l"><span>${rot}</span><b${forte ? ` class="${forte}"` : ""}>${forte ? "" : "− "}${brl(Math.abs(v))}</b></div>`;
  const tot = (rot, v) => `<div class="l total"><span>${rot}</span><b class="${v < 0 ? "t-RUIM" : ""}">${v < 0 ? "−" : ""}${brl(Math.abs(v))}</b></div>`;
  let fala, alerta = true;
  if (real < 0) fala = "Do jeito que está, você está pagando para rodar. Reveja os custos, os horários e o nível de exigência das corridas.";
  else if (porHora < SALARIO_HORA) fala = `Seu lucro real por hora está abaixo do salário mínimo (${brl(SALARIO_HORA)}/h). Vale repensar: rodar nos horários que pagam mais, recusar as ruins e cortar custo.`;
  else if (porHora < SALARIO_HORA * 2) fala = "Acima do salário mínimo, mas sem folga. Sem férias, 13º e FGTS, o ideal é passar de 2 mínimos por hora.";
  else { fala = "Está compensando: lucro real acima de 2 salários mínimos por hora. Continue escolhendo bem."; alerta = false; }
  el.innerHTML = `<div class="cab-card"><h3>Vale a pena rodar?</h3><span class="sub-cab">últimos ${periodo} dias · ${ac.length} corridas</span></div>
    <div class="linhas estudo">
      <div class="l"><span>Faturou</span><b>${brl(fat)}</b></div>
      ${l(nomeComb(c), comb)}${tot("Lucro que parece", basico)}
      ${l("Manutenção", manut)}${l("Custos fixos (aluguel, parcela, seguro)", fixos)}${tot("Lucro médio", medio)}
      ${l(`Km rodado vazio (${Math.round(vazio(c) * 100)}%)`, extraVazio)}${deprec ? l("Depreciação (FIPE)", deprec) : ""}${l("MEI, celular, lavagem…", extras)}${l(`Reserva para imprevistos (${Math.round((reserva(c) - 1) * 100)}%)`, res)}
      ${tot("Lucro real", real)}
    </div>
    <div class="tiles t2" style="margin-top:10px">
      <div class="tile"><span>Lucro real por hora</span><b class="${cor(porHora)}" style="white-space:nowrap">${porHora < 0 ? "−" : ""}${brl(Math.abs(porHora))}</b><small>salário mínimo: ${brl(SALARIO_HORA)}/h</small></div>
      <div class="tile"><span>Por mês, nesse ritmo</span><b class="${mes < SALARIO_MINIMO ? "t-RUIM" : ""}" style="white-space:nowrap">${mes < 0 ? "−" : ""}${brl(Math.abs(mes))}</b><small>mínimo: ${brl(SALARIO_MINIMO)}</small></div>
    </div>
    <div class="fala ${alerta ? "alerta" : ""}"><img src="img/${alerta ? "susto" : "festa"}.webp" alt="" width="52" height="52"><p>${fala}</p></div>
    <p class="desc">Horas: ${dias} ${dias === 1 ? "dia rodado" : "dias rodados"} × ${dec(c.horasPorDia, 0)} h (Ajustes → Custos e rotina). ${c.depreciacaoPorKm ? "" : "Depreciação: informe o carro na aba Carro. "}Não entra: alimentação, plano de saúde, férias e 13º que um emprego daria.</p>`;
}
window.renderEstudo = renderEstudo;
try { renderInicio(); } catch {}
