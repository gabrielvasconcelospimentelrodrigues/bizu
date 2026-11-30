// ===== Armazenamento: usa o app Android se existir, senão o navegador =====
const Android = window.Android; // injetado pelo MainActivity (WebView)

// Mesmos padrões do Criterios (RideEvaluator.kt). 0 = alerta desligado.
const PADRAO = {
  appUber: true, app99: true,
  veiculo: "carro",
  kmRuim: 1.5, kmBom: 2.0, horaRuim: 30, horaBom: 45,
  valorMinimo: 0, notaMinima: 4.7,
  maxKmBusca: 4, maxMinBusca: 0, maxKmTotal: 0, maxMinTotal: 0,
  alertaParadas: true, alertaPassageiroNovo: true,
  precoCombustivel: 6.0, consumoKmL: 11, manutencaoPorKm: 0.15, custosFixosMes: 0,
  kmPorDia: 150, horasPorDia: 10, diasPorMes: 26,
  mostrarKm: true, mostrarHora: true, mostrarLucro: true, mostrarLucroPct: true, mostrarEnderecos: true, mostrarMotivos: true,
  tamanhoFonte: "M", mapaPadrao: "google", temaCartao: "auto",
  vozAtiva: true, vozValor: false, vozKm: true, vozHora: true, vozLucro: false, vozAlertas: true,
  vozFiltro: "todas", vozVelocidade: "normal", somAtivo: true,
  capturaAutomatica: true,
};
const CAMPOS_NUM = ["valorMinimo", "notaMinima", "maxKmBusca", "maxMinBusca", "maxKmTotal", "maxMinTotal",
  "precoCombustivel", "consumoKmL", "manutencaoPorKm", "custosFixosMes", "kmPorDia", "horasPorDia", "diasPorMes"];
const CAMPOS_BOOL = ["appUber", "app99", "alertaParadas", "alertaPassageiroNovo", "mostrarKm", "mostrarHora", "mostrarLucro",
  "mostrarLucroPct", "mostrarEnderecos", "mostrarMotivos", "vozAtiva", "vozValor", "vozKm", "vozHora", "vozLucro", "vozAlertas", "somAtivo", "capturaAutomatica"];
const LUCRO_PCT_RUIM = 0.30, LUCRO_PCT_BOM = 0.50;

const Store = {
  getCriterios() {
    try {
      const salvo = Android ? JSON.parse(Android.getCriterios())
        : JSON.parse(localStorage.getItem("criterios") || "{}");
      // Versão anterior tinha só o "mínimo": vira o "bom", e 15% abaixo vira o "ruim".
      if (salvo.minPorKm && salvo.kmBom == null) { salvo.kmBom = salvo.minPorKm; salvo.kmRuim = +(salvo.minPorKm * 0.85).toFixed(2); }
      if (salvo.minPorHora && salvo.horaBom == null) { salvo.horaBom = salvo.minPorHora; salvo.horaRuim = Math.round(salvo.minPorHora * 0.85); }
      return { ...PADRAO, ...salvo };
    } catch { return { ...PADRAO }; }
  },
  setCriterios(c) {
    if (Android) Android.salvarCriterios(JSON.stringify(c));
    else localStorage.setItem("criterios", JSON.stringify(c));
  },
  // Histórico: [{ts, valor, km, min, veredito, app, status}]  status = aceita | recusada | "" (aguardando)
  getHistorico() {
    if (Android) {
      return Android.getHistorico().trim().split("\n").filter(Boolean).map(l => {
        const [ts, valor, km, min, veredito, app, status] = l.split(";");
        return { ts: +ts, valor: +valor, km: +km, min: +min, veredito, app: app || "uber", status: status || "" };
      });
    }
    try { return JSON.parse(localStorage.getItem("historico") || "[]"); } catch { return []; }
  },
  registrar(item) {
    if (Android) Android.registrarManual(item.valor, item.km, item.min, item.veredito);
    else {
      const h = this.getHistorico(); h.push(item);
      localStorage.setItem("historico", JSON.stringify(h.slice(-2000)));
    }
  },
  limpar() {
    if (Android) Android.limparHistorico(); else localStorage.removeItem("historico");
  },
};

// ===== Regras (iguais ao RideEvaluator.kt) =====
function custoKm(c) {
  const comb = c.veiculo !== "bicicleta" && c.consumoKmL > 0 ? c.precoCombustivel / c.consumoKmL : 0;
  const kmMes = c.kmPorDia * c.diasPorMes;
  const fixos = kmMes > 0 ? c.custosFixosMes / kmMes : 0;
  return comb + c.manutencaoPorKm + fixos;
}
const faixa = (v, ruim, bom) => v < ruim ? "RUIM" : v < bom ? "MEDIA" : "BOA";
const ORDEM = { BOA: 0, MEDIA: 1, RUIM: 2 };
const pior = (...v) => v.reduce((a, b) => ORDEM[b] > ORDEM[a] ? b : a, "BOA");

function avaliar(o, c) {
  const kmTotal = o.kmBusca + o.kmViagem, minTotal = o.minBusca + o.minViagem;
  const porKm = kmTotal > 0 ? o.valor / kmTotal : 0;
  const porHora = minTotal > 0 ? (o.valor / minTotal) * 60 : 0;
  const lucro = o.valor - kmTotal * custoKm(c);
  const lucroPorHora = minTotal > 0 ? (lucro / minTotal) * 60 : 0;
  const lucroPct = o.valor > 0 ? lucro / o.valor : 0;
  const corKm = faixa(porKm, c.kmRuim, c.kmBom);
  const corHora = faixa(porHora, c.horaRuim, c.horaBom);
  const corLucro = lucro <= 0 ? "RUIM" : faixa(lucroPct, LUCRO_PCT_RUIM, LUCRO_PCT_BOM);

  const motivos = [];
  if (corKm !== "BOA") motivos.push("R$/km " + (corKm === "RUIM" ? "baixo" : "um pouco baixo"));
  if (corHora !== "BOA") motivos.push("R$/hora " + (corHora === "RUIM" ? "baixo" : "um pouco baixo"));
  let veredito = pior(corKm, corHora);
  const ruim = t => { veredito = "RUIM"; motivos.push(t); };
  const alerta = t => { veredito = pior(veredito, "MEDIA"); motivos.push(t); };
  if (c.valorMinimo > 0 && o.valor < c.valorMinimo) ruim(`valor abaixo de ${brl(c.valorMinimo)}`);
  if (lucro <= 0) ruim("dá prejuízo");
  if (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca) alerta(`embarque longe (${o.kmBusca.toFixed(1)} km)`);
  if (c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca) alerta(`embarque demorado (${o.minBusca} min)`);
  if (c.maxKmTotal > 0 && kmTotal > c.maxKmTotal) alerta(`corrida longa (${kmTotal.toFixed(1)} km)`);
  if (c.maxMinTotal > 0 && minTotal > c.maxMinTotal) alerta(`corrida demorada (${minTotal} min)`);
  return { veredito, porKm, porHora, lucro, lucroPorHora, lucroPct, kmTotal, minTotal, motivos, corKm, corHora, corLucro };
}

// ===== Utilitários =====
const $ = id => document.getElementById(id);
const paraNum = s => { s = String(s || "0").trim(); return parseFloat(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s) || 0; };
const num = id => paraNum($(id).value);
const brl = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dec = (v, casas = 2) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const ROTULO = { BOA: "BOA", MEDIA: "MÉDIA", RUIM: "RUIM" };
const COR = { BOA: "var(--verde)", MEDIA: "var(--amarelo)", RUIM: "var(--vermelho)" };
function aviso(t) { const a = $("aviso"); a.textContent = t; a.classList.add("ver"); clearTimeout(aviso.t); aviso.t = setTimeout(() => a.classList.remove("ver"), 1200); }

// ===== Navegação por abas =====
function abrir(aba) {
  document.querySelectorAll("section").forEach(s => s.classList.toggle("ativo", s.id === aba));
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("ativo", a.getAttribute("href") === "#" + aba));
  if (aba === "hist") renderHistorico();
  if (aba === "crit") carregarCriterios();
  if (aba === "setup") renderSetup();
  if (aba === "msg") renderMensagens();
  window.scrollTo(0, 0);
}
document.querySelectorAll("nav a").forEach(a => a.addEventListener("click", e => {
  e.preventDefault(); abrir(a.getAttribute("href").slice(1));
}));

// ===== Cartão de corrida (calculadora e histórico) =====
function selo(app) {
  const s = { uber: ["uber", "Uber"], "99": ["n99", "99"] }[app] || ["manual", "R$"];
  return `<div class="selo ${s[0]}">${s[1]}</div>`;
}
function cartaoResultado(a, valor) {
  const n = (rot, v, cor) => `<div><span>${rot}</span><b><i style="background:${COR[cor]}"></i>${v}</b></div>`;
  return `<div class="corrida">
    <div class="topo">${selo("manual")}<b>${brl(valor)} • ${a.minTotal} min • ${dec(a.kmTotal, 1)} km</b>
      <span class="veredito" style="background:${COR[a.veredito]}">${ROTULO[a.veredito]}</span></div>
    <div class="nums">${n("R$/km", dec(a.porKm), a.corKm)}${n("R$/hora", dec(a.porHora, 0), a.corHora)}
      ${n("Lucro", dec(a.lucro), a.corLucro)}${n("% Lucro", Math.round(a.lucroPct * 100) + "%", a.corLucro)}</div>
    ${a.motivos.length ? `<div class="motivos">${a.motivos.join(" · ")}</div>` : ""}
  </div>`;
}

// ===== Calculadora =====
$("btnCalc").onclick = () => {
  const o = { valor: num("c_valor"), kmBusca: num("c_kmb"), minBusca: num("c_minb"), kmViagem: num("c_kmv"), minViagem: num("c_minv") };
  if (!o.valor || !(o.kmBusca + o.kmViagem)) { aviso("Preencha pelo menos o valor e os km"); return; }
  const c = Store.getCriterios();
  const a = avaliar(o, c);
  $("resultado").innerHTML = cartaoResultado(a, o.valor);
  Store.registrar({ ts: Date.now(), valor: o.valor, km: a.kmTotal, min: a.minTotal, veredito: a.veredito, app: "manual" });
  if (deveFalar(a, c)) falar(fraseVoz(a, o.valor, c), c);
};

// ===== Voz (mesma frase do Voz.kt) =====
function reaisFalado(v, centavos = true) {
  const total = centavos ? Math.round(v * 100) : Math.round(v) * 100;
  const r = Math.floor(total / 100), c = total % 100;
  const parte = r === 1 ? "1 real" : `${r} reais`;
  if (r === 0 && c > 0) return `${c} centavos`;
  return c === 0 ? parte : `${parte} e ${c}`;
}
function fraseVoz(a, valor, c) {
  const p = [{ BOA: "Corrida boa.", MEDIA: "Atenção.", RUIM: "Corrida ruim." }[a.veredito]];
  if (c.vozValor) p.push(`${reaisFalado(valor)}.`);
  if (c.vozKm) p.push(`${reaisFalado(a.porKm)} por quilômetro.`);
  if (c.vozHora) p.push(`${reaisFalado(a.porHora, false)} por hora.`);
  if (c.vozLucro) p.push(a.lucro > 0 ? `Lucro de ${reaisFalado(a.lucro, false)}.` : "Dá prejuízo.");
  const alerta = a.motivos.find(m => !m.startsWith("R$/"));
  if (c.vozAlertas && alerta) p.push(alerta[0].toUpperCase() + alerta.slice(1) + ".");
  return p.join(" ");
}
function deveFalar(a, c) {
  if (!c.vozAtiva) return false;
  if (c.vozFiltro === "boas") return a.veredito === "BOA";
  if (c.vozFiltro === "boasMedias") return a.veredito !== "RUIM";
  return true;
}
function falar(texto, c) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = "pt-BR";
  u.rate = { devagar: 0.85, rapida: 1.35 }[c.vozVelocidade] || 1.05;
  speechSynthesis.speak(u);
}

// ===== Critérios (salva sozinho a cada mudança) =====
let crit = Store.getCriterios();
let salvarDepois;
/** Salva sozinho. Chaves e ícones salvam na hora; campos de texto esperam a pessoa parar de digitar. */
function mudou(naHora = false) {
  renderResumoMes();
  clearTimeout(salvarDepois);
  const salvar = () => { Store.setCriterios(crit); aviso("Salvo ✓"); };
  if (naHora) salvar(); else salvarDepois = setTimeout(salvar, 500);
}

// Slider de faixa (dois pontos: ruim e bom)
function criarFaixa(el, { min, max, passo, chaveRuim, chaveBom, fmt }) {
  el.innerHTML = `<div class="trilho"></div>
    <input type="range" min="${min}" max="${max}" step="${passo}" class="r" style="--cor:var(--vermelho)">
    <input type="range" min="${min}" max="${max}" step="${passo}" class="b" style="--cor:var(--verde)">
    <div class="bolha ruim"></div><div class="bolha bom"></div>`;
  const [r, b] = el.querySelectorAll("input");
  const pos = v => `calc(7px + ${(v - min) / (max - min)} * (100% - 14px))`;
  function pintar() {
    const vr = +r.value, vb = +b.value;
    el.querySelector(".trilho").style.background = `linear-gradient(90deg, var(--vermelho) 0 ${pos(vr)},
      var(--amarelo) ${pos(vr)} ${pos(vb)}, var(--verde) ${pos(vb)} 100%)`;
    const br = el.querySelector(".bolha.ruim"), bb = el.querySelector(".bolha.bom");
    br.style.left = pos(vr); br.textContent = fmt(vr);
    bb.style.left = pos(vb); bb.textContent = fmt(vb);
  }
  function aoMexer(e) {
    // O "ruim" nunca passa do "bom"
    if (+r.value > +b.value - passo) {
      if (e.target === r) r.value = +b.value - passo; else b.value = +r.value + passo;
    }
    crit[chaveRuim] = +(+r.value).toFixed(2); crit[chaveBom] = +(+b.value).toFixed(2);
    pintar();
  }
  r.oninput = b.oninput = aoMexer;
  r.onchange = b.onchange = () => mudou(true);
  el.carregar = () => { r.value = crit[chaveRuim]; b.value = crit[chaveBom]; pintar(); };
}
criarFaixa($("f_km"), { min: 0.5, max: 4, passo: 0.05, chaveRuim: "kmRuim", chaveBom: "kmBom", fmt: v => brl(v) });
criarFaixa($("f_hora"), { min: 10, max: 120, passo: 1, chaveRuim: "horaRuim", chaveBom: "horaBom", fmt: v => brl(v).replace(",00", "") });

// Seleção por ícone
document.querySelectorAll(".icones").forEach(g => {
  const campo = g.dataset.campo;
  g.querySelectorAll("button").forEach(btn => btn.onclick = () => {
    const antes = crit[campo];
    crit[campo] = btn.dataset.v;
    if (campo === "veiculo") ajustarVeiculo(antes);
    marcarIcones(); mudou(true);
  });
});
function marcarIcones() {
  document.querySelectorAll(".icones").forEach(g =>
    g.querySelectorAll("button").forEach(b => b.classList.toggle("sel", b.dataset.v === crit[g.dataset.campo])));
  $("custosComb").style.display = crit.veiculo === "bicicleta" ? "none" : "";
  $("vozOpcoes").style.display = crit.vozAtiva ? "" : "none";
}
$("vozAtiva").addEventListener("change", marcarIcones);
/** Ao trocar de veículo, sugere o consumo típico (se a pessoa ainda não mudou o padrão). */
function ajustarVeiculo(antes) {
  const tipico = { carro: 11, moto: 35 };
  if (tipico[crit.veiculo] && crit.consumoKmL === tipico[antes]) {
    crit.consumoKmL = tipico[crit.veiculo];
    $("consumoKmL").value = String(crit.consumoKmL);
  }
}

// Campos de número e chaves
CAMPOS_NUM.forEach(k => $(k).addEventListener("input", () => { crit[k] = num(k); mudou(); }));
CAMPOS_BOOL.forEach(k => $(k).addEventListener("change", () => { crit[k] = $(k).checked; mudou(true); }));

function carregarCriterios() {
  crit = Store.getCriterios();
  CAMPOS_NUM.forEach(k => $(k).value = String(Math.round((+crit[k] || 0) * 100) / 100).replace(".", ","));
  CAMPOS_BOOL.forEach(k => $(k).checked = crit[k] !== false);
  $("f_km").carregar(); $("f_hora").carregar();
  marcarIcones(); renderResumoMes();
}

function renderResumoMes() {
  const c = crit, ck = custoKm(c);
  const kmH = c.horasPorDia > 0 ? c.kmPorDia / c.horasPorDia : 0;
  const lucroMes = (c.kmBom - ck) * c.kmPorDia * c.diasPorMes;
  $("resumoMes").innerHTML = `
    <div class="mes"><h3>Lucro do mês</h3><b>${brl(lucroMes).replace(/,\d\d$/, "")}</b></div>
    <p class="desc">Se você bater a meta de ${brl(c.kmBom)}/km rodando ${dec(c.kmPorDia, 0)} km por dia, ${c.diasPorMes} dias.</p>
    <div class="tiles">
      <div class="tile dest"><span>Ganho/km</span><b>${brl(c.kmBom)}</b></div>
      <div class="tile"><span>Custo/km</span><b>${brl(ck)}</b></div>
      <div class="tile"><span>Ganho/hora</span><b>${brl(c.kmBom * kmH)}</b></div>
      <div class="tile"><span>Custo/hora</span><b>${brl(ck * kmH)}</b></div>
    </div>`;
}

$("btnExemplo").onclick = () => {
  if (!Android) {
    // No navegador: só dá para ouvir a voz
    const c = crit, o = { valor: 26.25, kmBusca: 1.8, minBusca: 5, kmViagem: 18.6, minViagem: 30 };
    const a = avaliar(o, c);
    if (deveFalar(a, c)) falar(fraseVoz(a, o.valor, c), c); else aviso("Com esse filtro, essa corrida não seria falada");
    return;
  }
  Store.setCriterios(crit); // usa as escolhas atuais, mesmo antes do salvamento automático
  if (!Android.verExemploCartao()) { aviso("Ligue a leitura de tela primeiro"); abrir("setup"); return; }
  aviso("Cartão de exemplo no topo da tela");
};
$("btnAcess").onclick = () => Android ? abrir("setup")
  : alert("Isso só funciona dentro do app Android instalado.");

// ===== Histórico =====
let abaHist = "todas", periodoHist = "hoje";
function selecionar(grupo, aoMudar) {
  $(grupo).querySelectorAll("button").forEach(b => b.onclick = () => {
    $(grupo).querySelectorAll("button").forEach(x => x.classList.toggle("sel", x === b));
    aoMudar(b.dataset.v); renderHistorico();
  });
}
selecionar("abasHist", v => abaHist = v);
selecionar("periodoHist", v => periodoHist = v);

function noPeriodo(ts) {
  if (periodoHist === "tudo") return true;
  if (periodoHist === "hoje") return new Date(ts).toDateString() === new Date().toDateString();
  return ts >= Date.now() - (+periodoHist) * 86400000;
}

/** Resumo da aba: quantidade, faturamento, médias e lucro estimado. */
function renderResumoHist(lista, doPeriodo) {
  const soma = k => lista.reduce((s, x) => s + x[k], 0);
  const valor = soma("valor"), km = soma("km"), min = soma("min");
  const lucro = valor - km * custoKm(crit);
  const aceitas = doPeriodo.filter(x => x.status === "aceita").length;
  const ofertas = doPeriodo.filter(x => x.app !== "manual").length;
  const titulo = { todas: "Ofertas mostradas", aceita: "Corridas aceitas", recusada: "Ofertas recusadas" }[abaHist];
  const rotValor = abaHist === "aceita" ? "Faturamento" : abaHist === "recusada" ? "Valor deixado" : "Valor oferecido";
  const tile = (rot, v, dest) => `<div class="tile${dest ? " dest" : ""}"><span>${rot}</span><b>${v}</b></div>`;
  $("resumoHist").innerHTML = `
    <div class="mes"><h3>${titulo}</h3><b>${lista.length}</b></div>
    <div class="tiles">
      ${tile(rotValor, brl(valor), true)}
      ${abaHist === "aceita" ? tile("Lucro estimado", brl(lucro)) : tile("Taxa de aceite", ofertas ? Math.round(aceitas / ofertas * 100) + "%" : "—")}
      ${tile("Média R$/km", km ? brl(valor / km) : "—")}
      ${tile("Média R$/hora", min ? brl(valor / min * 60) : "—")}
      ${tile("Km", dec(km, 1))}
      ${tile("Tempo", `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, "0")}`)}
    </div>`;
}

/** Aceita / Recusada; "Aguardando" só nos primeiros segundos. Ofertas antigas (sem essa informação) ficam sem selo. */
function chipStatus(x) {
  if (x.app === "manual") return "";
  if (x.status) return `<span class="status ${x.status}">${x.status === "aceita" ? "Aceita" : "Recusada"}</span>`;
  return Date.now() - x.ts < 60000 ? `<span class="status aguardando">Aguardando</span>` : "";
}

function renderHistorico() {
  const doPeriodo = Store.getHistorico().filter(x => noPeriodo(x.ts));
  const h = doPeriodo.filter(x => abaHist === "todas" || x.status === abaHist).reverse();
  renderResumoHist(h, doPeriodo);
  $("histVazio").style.display = h.length ? "none" : "block";
  $("histVazio").textContent = { todas: "Nenhuma oferta nesse período.", aceita: "Nenhuma corrida aceita nesse período.",
    recusada: "Nenhuma oferta recusada nesse período." }[abaHist];
  $("btnExportar").style.display = h.length ? "" : "none";
  const comPrint = new Set(Android ? Android.listaCapturas().split(",").filter(Boolean) : []);
  $("listaHist").innerHTML = h.slice(0, 100).map(x => {
    const d = new Date(x.ts);
    const quando = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) + " • " +
      d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const porKm = x.km ? x.valor / x.km : 0, porHora = x.min ? x.valor / x.min * 60 : 0;
    return `<div class="corrida">
      <div class="topo">${selo(x.app)}<span class="quando">${quando}</span>
        ${chipStatus(x)}</div>
      ${comPrint.has(String(x.ts)) ? `<button class="print" data-ts="${x.ts}" style="margin-top:10px">📷 Ver print</button>` : ""}
      <div class="linha1"><span class="valor">${brl(x.valor)}</span>
        <div class="met"><div><span>R$/km</span><b>${dec(porKm)}</b></div><div><span>R$/hr</span><b>${dec(porHora)}</b></div></div></div>
      <div class="barra" style="background:${COR[x.veredito] || "var(--line)"}"></div>
      <div class="rodape"><span>${dec(x.km, 1)} km</span><span>${x.min} min</span></div>
    </div>`;
  }).join("");
}
$("btnLimpar").onclick = () => { if (confirm("Apagar todo o histórico e os prints?")) { Store.limpar(); renderHistorico(); } };

// Ver o print de uma oferta
$("listaHist").addEventListener("click", e => {
  const b = e.target.closest(".print"); if (!b) return;
  const img = Android.capturaBase64(String(b.dataset.ts));
  if (!img) { aviso("Print não encontrado"); return; }
  $("visorImg").src = img; $("visor").hidden = false;
});
$("visorFechar").onclick = () => { $("visor").hidden = true; $("visorImg").src = ""; };

// Planilha (CSV com ";" e vírgula decimal: abre direto no Excel em português)
$("btnExportar").onclick = () => {
  const nomes = { uber: "Uber", "99": "99", manual: "Calculadora" };
  const linhas = [["Data", "Hora", "App", "Valor (R$)", "Km", "Minutos", "R$/km", "R$/hora", "Avaliação"].join(";")];
  Store.getHistorico().forEach(x => {
    const d = new Date(x.ts);
    linhas.push([d.toLocaleDateString("pt-BR"), d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      nomes[x.app] || x.app, dec(x.valor), dec(x.km, 1), x.min,
      dec(x.km ? x.valor / x.km : 0), dec(x.min ? x.valor / x.min * 60 : 0), ROTULO[x.veredito] || x.veredito].join(";"));
  });
  linhas[0] += ";Situação";
  Store.getHistorico().forEach((x, i) => linhas[i + 1] += ";" + ({ aceita: "Aceita", recusada: "Recusada" }[x.status] || ""));
  const csv = linhas.join("\r\n");
  const nome = `leitor-corridas-${new Date().toISOString().slice(0, 10)}.csv`;
  if (Android) { aviso(Android.exportarCsv(nome, csv)); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
  a.download = nome; a.click();
};

// ===== Backup =====
$("btnBackup").onclick = () => {
  if (Android) { Android.salvarBackup(); return; }
  // Navegador (inclusive iPhone): baixa o arquivo; no iPhone dá para salvar em Arquivos → iCloud Drive
  const dados = { app: "leitor-corridas", versao: 1, criadoEm: Date.now(), criterios: Store.getCriterios(),
    historicoWeb: Store.getHistorico(), mensagens: Msgs.ler() };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" }));
  a.download = `leitor-corridas-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
};
$("btnRestaurar").onclick = () => Android ? Android.restaurarBackup() : $("arqBackup").click();
$("arqBackup").onchange = async () => {
  try {
    const j = JSON.parse(await $("arqBackup").files[0].text());
    if (j.app !== "leitor-corridas") throw new Error("não é um backup do Leitor de Corridas");
    if (j.criterios) Store.setCriterios(j.criterios);
    if (j.mensagens) Msgs.salvar(j.mensagens);
    if (j.historicoWeb) localStorage.setItem("historico", JSON.stringify(j.historicoWeb));
    aoRestaurar("Backup restaurado");
  } catch (e) { aviso("Não consegui restaurar: " + e.message); }
};
/** Chamado pelo Android depois de restaurar (ou pelo navegador). */
function aoRestaurar(msg) { carregarCriterios(); renderHistorico(); aviso(msg); }

// ===== Mensagens rápidas =====
const MSG_PADRAO = [
  "Olá! Estou a caminho, chego em poucos minutos.",
  "Cheguei! Estou no local de embarque.",
  "Estou aguardando no local combinado.",
  "Pode confirmar o ponto exato de embarque?",
  "Desculpe a demora, trânsito intenso. Já estou chegando.",
];
const Msgs = {
  ler() {
    try { return Android ? JSON.parse(Android.getMensagens()) : JSON.parse(localStorage.getItem("mensagens") || "null") || MSG_PADRAO; }
    catch { return MSG_PADRAO; }
  },
  salvar(l) { if (Android) Android.salvarMensagens(JSON.stringify(l)); else try { localStorage.setItem("mensagens", JSON.stringify(l)); } catch {} },
};
const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function renderMensagens() {
  const l = Msgs.ler();
  $("listaMsg").innerHTML = l.map((t, i) => `<div class="msg">
    <button class="txt" data-i="${i}">${esc(t)}</button>
    <button class="copiar" data-i="${i}">Copiar</button>
    <button class="del" data-i="${i}" aria-label="Apagar">✕</button></div>`).join("");
  $("cardNotif").style.display = Android ? "" : "none";
  if (Android) $("notifMsg").checked = Android.notificacaoMensagensLigada();
}
async function copiar(t) {
  if (Android) { Android.copiarTexto(t); aviso("Copiado ✓ cole no chat"); return; }
  try { await navigator.clipboard.writeText(t); aviso("Copiado ✓"); } catch { aviso("Não consegui copiar"); }
}
$("listaMsg").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const l = Msgs.ler(), i = +b.dataset.i;
  if (b.classList.contains("del")) {
    if (!confirm("Apagar esta mensagem?")) return;
    l.splice(i, 1); Msgs.salvar(l); renderMensagens();
  } else copiar(l[i]);
});
$("btnAddMsg").onclick = () => {
  const t = $("novaMsg").value.trim(); if (!t) return;
  const l = Msgs.ler(); l.push(t); Msgs.salvar(l);
  $("novaMsg").value = ""; renderMensagens(); aviso("Mensagem adicionada");
};
$("notifMsg").onchange = () => Android.ligarNotificacaoMensagens($("notifMsg").checked);

// ===== Status do serviço =====
function atualizarStatus() {
  const s = $("status");
  if (!Android) { s.textContent = "Calculadora"; s.className = ""; return; }
  const estado = Android.estadoServico();
  s.textContent = {
    on: "● Lendo Uber/99",
    travado: "● Leitura parada: em Acessibilidade, desligue e ligue o Leitor de Corridas",
    off: "● Leitura desligada",
  }[estado];
  s.className = estado === "on" ? "on" : "off";
}

// ===== Configuração inicial (checklist) =====
// Itens com estado conhecido pelo Android são conferidos de verdade; os do Xiaomi
// (sem como conferir) ficam ✓ depois que a pessoa abre a tela e volta.
const feitos = (() => { try { return JSON.parse(localStorage.getItem("setupFeitos") || "{}"); } catch { return {}; } })();
function marcarFeito(id) { feitos[id] = true; try { localStorage.setItem("setupFeitos", JSON.stringify(feitos)); } catch {} }

function passosSetup() {
  if (!Android) return [];
  const p = [
    { id: "leitura", titulo: "Leitura de tela", dica: "Acessibilidade → Apps transferidos → Leitor de Corridas → ligar",
      ok: () => Android.estadoServico() === "on", abrir: () => Android.abrirAcessibilidade() },
    { id: "bateria", titulo: "Bateria sem restrição", dica: "Para o celular não desligar o leitor no meio do dia",
      ok: () => Android.bateriaLiberada(), abrir: () => Android.liberarBateria() },
  ];
  if (Android.ehXiaomi()) p.push(
    { id: "autostart", titulo: "Inicialização automática (Xiaomi)", dica: "Ligar para o Leitor de Corridas",
      ok: () => !!feitos.autostart, abrir: () => Android.abrirInicioAutomatico() },
    { id: "popup", titulo: "Janelas pop-up (Xiaomi)", dica: "Ligar \"Exibir janelas pop-up em segundo plano\"",
      ok: () => !!feitos.popup, abrir: () => Android.abrirPermissoesXiaomi() },
  );
  return p;
}
function renderSetup() {
  const passos = passosSetup();
  $("passos").innerHTML = "";
  passos.forEach((p, i) => {
    const ok = p.ok();
    const b = document.createElement("button");
    b.className = "passo" + (ok ? " ok" : "");
    b.innerHTML = `<span class="ic">${ok ? "✓" : i + 1}</span><span><b>${p.titulo}</b><small>${p.dica}</small></span>`;
    b.onclick = () => { marcarFeito(p.id); p.abrir(); };
    $("passos").appendChild(b);
  });
  return passos.every(p => p.ok());
}
$("btnSetupOk").onclick = () => abrir("calc");

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  atualizarStatus(); renderHistorico();
  if ($("setup").classList.contains("ativo")) renderSetup();
});
atualizarStatus();
carregarCriterios();
// Abre a configuração sozinho se faltar algo (ex.: primeira vez que abre o app).
if (Android && !renderSetup()) abrir("setup");

// ===== PWA (só quando aberto pelo navegador via https) =====
if (!Android && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js");
}
