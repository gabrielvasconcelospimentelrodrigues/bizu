// ===== Armazenamento: usa o app Android se existir, senão o navegador =====
const Android = window.Android; // injetado pelo MainActivity (WebView)

// Mesmos padrões do Criterios (RideEvaluator.kt). 0 = alerta desligado.
const PADRAO = {
  appUber: true, app99: true,
  veiculo: "carro",
  // Padrão de exemplo: Onix Sedan alugado (R$ 798/semana) com etanol (R$ 168 ÷ 44 L) → custo ≈ R$ 1,31/km
  kmRuim: 1.4, kmBom: 2.0, horaRuim: 25, horaBom: 40,
  valorMinimo: 0, notaMinima: 4.7,
  maxKmBusca: 4, maxMinBusca: 0, maxKmTotal: 0, maxMinTotal: 0,
  alertaParadas: true, alertaPassageiroNovo: true,
  precoCombustivel: 3.82, consumoKmL: 9, manutencaoPorKm: 0, custosFixos: 798, fixosPeriodo: "semana",
  kmPorDia: 150, horasPorDia: 10, diasPorMes: 26,
  mostrarKm: true, mostrarHora: true, mostrarLucro: true, mostrarLucroPct: true, mostrarEnderecos: true, mostrarMotivos: true,
  tamanhoFonte: "M", mapaPadrao: "google", temaCartao: "auto", avisoNotificacao: false,
  tempoCartao: "10", fecharAoAceitar: true, fecharAoRecusar: true,
  vozAtiva: true, vozValor: false, vozKm: true, vozHora: true, vozLucro: false, vozAlertas: true,
  vozFiltro: "todas", vozVelocidade: "normal", somAtivo: true,
  capturaAutomatica: true,
};
const CAMPOS_NUM = ["valorMinimo", "notaMinima", "maxKmBusca", "maxMinBusca", "maxKmTotal", "maxMinTotal",
  "precoCombustivel", "consumoKmL", "manutencaoPorKm", "custosFixos", "kmPorDia", "horasPorDia", "diasPorMes"];
const CAMPOS_BOOL = ["appUber", "app99", "alertaParadas", "alertaPassageiroNovo", "mostrarKm", "mostrarHora", "mostrarLucro",
  "mostrarLucroPct", "mostrarEnderecos", "mostrarMotivos", "avisoNotificacao", "fecharAoAceitar", "fecharAoRecusar", "vozAtiva", "vozValor", "vozKm", "vozHora", "vozLucro", "vozAlertas", "somAtivo", "capturaAutomatica"];
const LUCRO_PCT_RUIM = 0.30, LUCRO_PCT_BOM = 0.50;

const Store = {
  getCriterios() {
    try {
      const salvo = Android ? JSON.parse(Android.getCriterios())
        : JSON.parse(localStorage.getItem("criterios") || "{}");
      // Versão anterior tinha só o "mínimo": vira o "bom", e 15% abaixo vira o "ruim".
      if (salvo.minPorKm && salvo.kmBom == null) { salvo.kmBom = salvo.minPorKm; salvo.kmRuim = +(salvo.minPorKm * 0.85).toFixed(2); }
      if (salvo.minPorHora && salvo.horaBom == null) { salvo.horaBom = salvo.minPorHora; salvo.horaRuim = Math.round(salvo.minPorHora * 0.85); }
      // Versão anterior: "custosFixosMes" (sempre por mês)
      if (salvo.custosFixosMes != null && salvo.custosFixos == null) { salvo.custosFixos = salvo.custosFixosMes; salvo.fixosPeriodo = "mes"; }
      delete salvo.custosFixosMes;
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
const fixosMes = c => c.fixosPeriodo === "semana" ? c.custosFixos * 52 / 12 : c.custosFixos;
const combKm = c => c.veiculo !== "bicicleta" && c.consumoKmL > 0 ? c.precoCombustivel / c.consumoKmL : 0;
function custoKm(c) {
  const kmMes = c.kmPorDia * c.diasPorMes;
  return combKm(c) + c.manutencaoPorKm + (kmMes > 0 ? fixosMes(c) / kmMes : 0);
}
/** Quanto precisa faturar por dia para pagar o veículo e o combustível. */
const fixosDia = c => c.diasPorMes > 0 ? fixosMes(c) / c.diasPorMes : 0;
const rodagemDia = c => c.kmPorDia * (combKm(c) + c.manutencaoPorKm);
const metaDiaria = c => fixosDia(c) + rodagemDia(c);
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
function aviso(t) { const a = $("aviso"); a.textContent = t; a.classList.add("ver"); clearTimeout(aviso.t); aviso.t = setTimeout(() => a.classList.remove("ver"), Math.max(1200, t.length * 60)); }

// ===== Navegação por abas =====
function abrir(aba) {
  document.querySelectorAll("section").forEach(s => s.classList.toggle("ativo", s.id === aba));
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("ativo", a.getAttribute("href") === "#" + aba));
  if (aba === "hist") renderHistorico();
  if (aba === "crit") { carregarCriterios(); renderDiag(); }
  if (aba === "setup") renderSetup();
  if (aba === "msg") renderMensagens();
  if (aba === "inicio") renderInicio();
  $("status").style.visibility = aba === "inicio" ? "hidden" : ""; // o Início já tem o cartão de conexão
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
// ===== Cartão da corrida (igual ao OverlayManager.kt; textos e contas iguais ao BizuDiz.kt) =====
const juntar = p => p.length < 2 ? (p[0] || "") : p.slice(0, -1).join(", ") + " e " + p[p.length - 1];
function bizuDiz(o, a, c) {
  const p = [];
  if (a.corKm !== "BOA") p.push(a.corKm === "RUIM" ? "o R$ por km baixo" : "o R$ por km um pouco baixo");
  if (a.corHora !== "BOA") p.push(a.corHora === "RUIM" ? "o R$ por hora baixo" : "o R$ por hora um pouco baixo");
  if (c.alertaPassageiroNovo && o.passageiroNovo) p.push("passageiro novo");
  if (o.nota != null && o.nota < c.notaMinima) p.push(`nota ${dec(o.nota)} do passageiro`);
  if (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca) p.push(`embarque a ${dec(o.kmBusca, 1)} km`);
  else if (c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca) p.push(`embarque de ${o.minBusca} min`);
  if (c.alertaParadas && o.paradas > 0) p.push(o.paradas === 1 ? "1 parada" : `${o.paradas} paradas`);
  if ((c.maxKmTotal > 0 && a.kmTotal > c.maxKmTotal) || (c.maxMinTotal > 0 && a.minTotal > c.maxMinTotal)) p.push("corrida longa");
  if (a.veredito === "BOA")
    return "Pagou bem por km e por hora" + (o.kmBusca > 0 && o.kmBusca <= 1.5 ? ", e o passageiro está pertinho" : "") + ". Pode ir.";
  if (a.veredito === "MEDIA")
    return a.corKm === "BOA" && a.corHora === "BOA" && p.length
      ? `O valor é ok, mas ${juntar(p)} ${p.length === 1 ? "deixa" : "deixam"} o lucro apertado.`
      : (juntar(p).replace(/^./, m => m.toUpperCase()) || "Corrida no limite") + ". Pense antes.";
  const longe = o.kmBusca >= 3 || (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca);
  if (a.lucro <= 0)
    return `Você gastaria ${brl(o.valor - a.lucro)} para ganhar ${brl(o.valor)}` +
      (longe ? ` e ainda buscaria o passageiro a ${dec(o.kmBusca, 1)} km` : "") + ". Melhor passar.";
  if (c.valorMinimo > 0 && o.valor < c.valorMinimo) return `Abaixo do seu mínimo de ${brl(c.valorMinimo)}. Melhor passar.`;
  return `Paga pouco: ${juntar(p) || "lucro baixo"}. Melhor passar.`;
}
/** Para onde vai o dinheiro da corrida. */
const dinheiro = (a, c) => ({ combustivel: a.kmTotal * combKm(c), outros: a.kmTotal * (custoKm(c) - combKm(c)), lucro: a.lucro });
/** Lucro das corridas aceitas hoje (com o custo por km de agora). */
const lucroHoje = c => Store.getHistorico()
  .filter(x => x.status === "aceita" && new Date(x.ts).toDateString() === new Date().toDateString())
  .reduce((s, x) => s + x.valor - x.km * custoKm(c), 0);

const SUBTITULO = { BOA: "Pode aceitar", MEDIA: "Pense antes", RUIM: "Melhor passar" };
const MASCOTE = { BOA: "verde", MEDIA: "lupa", RUIM: "susto" };
const sinal = v => (v < 0 ? "−" : "+") + brl(Math.abs(v));
const menos = v => (v < 0 ? "−" : "") + brl(Math.abs(v));
const reaisInt = v => (v < 0 ? "−" : "") + "R$ " + Math.round(Math.abs(v));

function cartaoResultado(a, o, c, app = "manual") {
  const d = dinheiro(a, c), pct = `${Math.round(a.lucroPct * 100)}%`.replace("-", "−");
  const n = (rot, v, cor) => `<div><span>${rot}</span><b><i style="background:${COR[cor]}"></i>${v}</b></div>`;
  const tempo = a.minTotal >= 60 ? `${Math.floor(a.minTotal / 60)}h${String(a.minTotal % 60).padStart(2, "0")}` : `${a.minTotal} min`;
  const total = d.lucro >= 0 ? o.valor : d.combustivel + d.outros;
  const seg = (v, cls) => v > 0.005 ? `<i class="${cls}" style="flex:${v / total}"></i>` : "";
  const barra = d.lucro >= 0
    ? seg(d.combustivel, "comb") + seg(d.outros, "fixo") + seg(d.lucro, "lucro " + a.corLucro)
    : seg(d.combustivel, "comb") + seg(Math.max(0, o.valor - d.combustivel), "fixo") + seg(-d.lucro, "prej");
  const leg = (cls, rot, v, cor) => `<div><span><i class="${cls}"></i>${rot}</span><b${cor ? ` class="t-${cor}"` : ""}>${v}</b></div>`;
  const hoje = Android ? lucroHoje(c) : null;
  return `<div class="cartao-bizu">
    <div class="faixa-bizu ${a.veredito}">${selo(app)}<div><b>${ROTULO[a.veredito]}</b><small>${SUBTITULO[a.veredito]}</small></div>
      <img src="img/${MASCOTE[a.veredito]}.webp" alt=""></div>
    <div class="corpo">
      <div class="linha-valor"><b>${brl(o.valor)}</b><span class="t-${a.corLucro}">Lucro ${sinal(d.lucro)} · ${pct}</span></div>
      <div class="sub">${dec(a.kmTotal, 1)} km · ${tempo} no total${o.nota != null ? ` · ★ ${dec(o.nota)}` : ""}</div>
      <div class="diz"><b>Bizu diz:</b> ${bizuDiz(o, a, c)}</div>
      <div class="nums">${n("R$ por km", dec(a.porKm), a.corKm)}${n("R$ por hora", dec(a.porHora, 0), a.corHora)}${n("Lucro", pct, a.corLucro)}</div>
      <div class="rot">Para onde vai o dinheiro</div>
      <div class="barra-din">${barra}</div>
      <div class="legenda">${leg("comb", "Combustível", brl(d.combustivel))}${leg("fixo", "Manut. + fixos", brl(d.outros))}${
        d.lucro >= 0 ? leg("lucro " + a.corLucro, "Lucro", brl(d.lucro), a.corLucro) : leg("prej", "Prejuízo", menos(d.lucro), "RUIM")}</div>
      ${hoje == null ? "" : `<div class="hoje"><span>Seu lucro hoje</span><b>${reaisInt(hoje)} → ${reaisInt(hoje + d.lucro)}</b>
        <em class="p-${a.corLucro}">${sinal(d.lucro)}</em></div>`}
    </div></div>`;
}

// ===== Calculadora =====
$("btnCalc").onclick = () => {
  const o = { valor: num("c_valor"), kmBusca: num("c_kmb"), minBusca: num("c_minb"), kmViagem: num("c_kmv"), minViagem: num("c_minv") };
  if (!o.valor || !(o.kmBusca + o.kmViagem)) { aviso("Preencha pelo menos o valor e os km"); return; }
  const c = Store.getCriterios();
  const a = avaliar(o, c);
  $("resultado").innerHTML = cartaoResultado(a, o, c);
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
$("avisoNotificacao").addEventListener("change", () => { if (Android && $("avisoNotificacao").checked) Android.pedirNotificacoes(); });
/** Ao trocar de veículo, sugere o consumo típico (se a pessoa ainda não mudou o padrão). */
function ajustarVeiculo(antes) {
  const tipico = { carro: 11, moto: 35 };
  if (tipico[crit.veiculo] && crit.consumoKmL === tipico[antes]) {
    crit.consumoKmL = tipico[crit.veiculo];
    $("consumoKmL").value = String(crit.consumoKmL);
  }
}

// Campos de número e chaves
// Dias e minutos são inteiros no Android: arredonda igual, para a calculadora dar o mesmo resultado.
const CAMPOS_INT = ["maxMinBusca", "maxMinTotal", "diasPorMes"];
CAMPOS_NUM.forEach(k => $(k).addEventListener("input", () => {
  crit[k] = CAMPOS_INT.includes(k) ? Math.round(num(k)) : num(k); mudou();
}));
CAMPOS_BOOL.forEach(k => $(k).addEventListener("change", () => { crit[k] = $(k).checked; mudou(true); }));

function carregarCriterios() {
  crit = Store.getCriterios();
  CAMPOS_NUM.forEach(k => $(k).value = String(Math.round((+crit[k] || 0) * 100) / 100).replace(".", ","));
  CAMPOS_BOOL.forEach(k => $(k).checked = crit[k] !== false);
  $("f_km").carregar(); $("f_hora").carregar();
  marcarIcones(); renderResumoMes();
}

/** O mês em números: quanto precisa para pagar o carro e quanto sobra se bater a meta "bom". */
function renderResumoMes() {
  const c = crit, ck = custoKm(c);
  const kmH = c.horasPorDia > 0 ? c.kmPorDia / c.horasPorDia : 0;
  const kmMes = c.kmPorDia * c.diasPorMes;
  const fixos = fixosMes(c), comb = kmMes * (combKm(c) + c.manutencaoPorKm);
  const pagarCarro = fixos + comb, fat = c.kmBom * kmMes, sobra = fat - pagarCarro;
  const r0 = v => brl(v).replace(/,\d\d$/, "");
  const nomeFixos = c.fixosPeriodo === "semana" ? `Aluguel (${brl(c.custosFixos)}/semana)` : "Custos fixos";
  $("resumoMes").innerHTML = `
    <h3>Seu mês</h3>
    <p class="desc">${dec(c.kmPorDia, 0)} km por dia × ${c.diasPorMes} dias = ${dec(kmMes, 0)} km.</p>
    <div class="tile dest" style="margin-top:12px"><span>Para pagar o carro (aluguel + combustível)</span>
      <b>${r0(pagarCarro)}</b> <span style="display:inline">/mês · ${brl(metaDiaria(c))}/dia</span></div>
    <div class="conta">
      <div><span>Faturamento fazendo ${brl(c.kmBom)}/km</span><b>${r0(fat)}</b></div>
      <div><span>− ${nomeFixos}</span><b>− ${r0(fixos)}</b></div>
      <div><span>− Combustível${c.manutencaoPorKm ? " e manutenção" : ""}</span><b>− ${r0(comb)}</b></div>
      <div class="total"><span>= Sobra no bolso</span><b style="color:${sobra >= 0 ? "var(--verde)" : "var(--vermelho)"}">${r0(sobra)}</b></div>
    </div>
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
// ===== Diagnóstico =====
function renderDiag() {
  $("cardDiag").style.display = Android ? "" : "none";
  if (!Android) return;
  const kb = Android.diagnosticoKb();
  $("diagTam").textContent = kb ? `Arquivo atual: ${kb} KB.` : "Nada anotado ainda.";
  $("btnDiagEnviar").disabled = !kb;
}
$("btnDiagEnviar").onclick = () => Android.enviarDiagnostico();
$("btnDiagLimpar").onclick = () => {
  if (!confirm("Apagar o diagnóstico?")) return;
  Android.limparDiagnostico(); renderDiag(); aviso("Diagnóstico apagado");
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
  $("histVazioTxt").textContent = { todas: "Nenhuma oferta nesse período.", aceita: "Nenhuma corrida aceita nesse período.",
    recusada: "Nenhuma oferta recusada nesse período." }[abaHist];
  $("btnExportar").style.display = h.length ? "" : "none";
  const comPrint = capturas();
  $("listaHist").innerHTML = h.slice(0, 100).map(x => cartaoHist(x, comPrint)).join("");
}

const capturas = () => new Set(Android ? Android.listaCapturas().split(",").filter(Boolean) : []);

/** Cartão de uma oferta (histórico e "Última oferta" do Início). */
function cartaoHist(x, comPrint) {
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
}

// ===== Início =====
function renderInicio() {
  renderConexao();
  const c = crit;
  const hoje = Store.getHistorico().filter(x => new Date(x.ts).toDateString() === new Date().toDateString());
  const ofertas = hoje.filter(x => x.app !== "manual");
  const aceitas = ofertas.filter(x => x.status === "aceita");
  const soma = (l, k) => l.reduce((s, x) => s + x[k], 0);
  const fat = soma(aceitas, "valor"), kmA = soma(aceitas, "km"), minA = soma(aceitas, "min");
  // Médias: das aceitas; se ainda não aceitou nenhuma, das ofertas que apareceram
  const base = aceitas.length ? aceitas : ofertas;
  const vB = soma(base, "valor"), kmB = soma(base, "km"), minB = soma(base, "min");

  // Meta do dia: pagar o veículo e o combustível
  const meta = metaDiaria(c), pct = meta > 0 ? Math.min(100, fat / meta * 100) : 0, falta = meta - fat;
  $("metaDia").innerHTML = `
    <div class="meta-topo"><h3>Meta do dia</h3><b>${brl(meta).replace(/,\d\d$/, "")}</b></div>
    <p class="desc">Para pagar ${c.fixosPeriodo === "semana" ? "o aluguel" : "os custos fixos"} (${brl(fixosDia(c))}) e o combustível do dia (${brl(rodagemDia(c))}).</p>
    <div class="barra-meta${falta <= 0 ? " ok" : ""}"><i style="width:${pct}%"></i></div>
    <div class="meta-rod"><span><b>${brl(fat)}</b> faturados</span>
      <span>${falta <= 0 ? `<b style="color:var(--verde)">Meta batida! +${brl(-falta)}</b>` : `faltam <b>${brl(falta)}</b>`}</span></div>`;

  $("hojeData").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "short" });
  const tile = (rot, v) => `<div class="tile"><span>${rot}</span><b>${v}</b></div>`;
  $("hojeTiles").innerHTML =
    tile("Ofertas", ofertas.length) + tile("Aceitas", aceitas.length) + tile("Faturado", brl(fat).replace(/,\d\d$/, "")) +
    tile("Lucro", brl(fat - kmA * custoKm(c)).replace(/,\d\d$/, "")) +
    tile("R$/km", kmB ? dec(vB / kmB) : "—") + tile("R$/hora", minB ? dec(vB / minB * 60, 0) : "—");

  const ultima = ofertas[ofertas.length - 1] || Store.getHistorico().filter(x => x.app !== "manual").pop();
  $("ultimaOferta").innerHTML = ultima ? `<div class="secao">Última oferta</div>${cartaoHist(ultima, capturas())}` : "";
}

/** Cartão de conexão: mostra se está tudo certo e, se não, o botão que resolve. */
function renderConexao() {
  const el = $("conexao");
  if (!Android) {
    el.innerHTML = `<div class="hero web"><div class="linha"><h2>Modo calculadora</h2></div>
      <p><b>O palpite certo antes de aceitar a corrida.</b> Calcule em segundos se a chamada dá lucro ou é furada.</p>
      <p>No navegador o app não lê as ofertas. Para ler a Uber e o 99 sozinho, use o app Android.</p><img class="masc" src="img/ativo.webp" alt=""></div>`;
    return;
  }
  const estado = Android.estadoServico();
  const apps = [["Uber", crit.appUber], ["99", crit.app99]]
    .map(([n, on]) => `<span class="chip${on ? "" : " des"}">${on ? "✓" : "✕"} ${n}</span>`).join("");
  if (estado === "on") {
    el.innerHTML = `<div class="hero on"><div class="linha"><span class="pulso"></span><h2>Tudo pronto</h2></div>
      <p>Fique online na Uber ou no 99: as ofertas aparecem aqui sozinhas.</p><div class="chips">${apps}</div><img class="masc" src="img/ativo.webp" alt=""></div>` +
      (Android.bateriaLiberada() ? "" : `<button class="dica" id="dicaBateria">🔋 <span><b>Dica:</b> libere a bateria para o celular não desligar o leitor no meio do dia.</span></button>`);
  } else {
    const travado = estado === "travado";
    el.innerHTML = `<div class="hero ${travado ? "travado" : "off"}"><div class="linha"><h2>${travado ? "A leitura travou" : "Leitura desligada"}</h2></div>
      <p>${travado ? "Isso acontece às vezes depois de atualizar. Desligue e ligue o Bizu." :
        "Ligue o Bizu em Acessibilidade para ler as ofertas."}</p>
      <button class="acao" id="btnLigar">${travado ? "Religar leitura" : "Ligar agora"}</button>
      <button class="link" id="btnChecklist">Ver tudo o que falta configurar</button><img class="masc" src="img/${travado ? "susto" : "dormindo"}.webp" alt=""></div>`;
  }
  $("btnLigar") && ($("btnLigar").onclick = () => mostrarGuia(estado === "travado"));
  $("btnChecklist") && ($("btnChecklist").onclick = () => abrir("setup"));
  $("dicaBateria") && ($("dicaBateria").onclick = () => Android.liberarBateria());
}
$("btnSimular").onclick = () => abrir("calc");
document.querySelectorAll(".voltar").forEach(b => b.onclick = () => abrir(b.dataset.ir));
$("btnLimpar").onclick = () => { if (confirm("Apagar todo o histórico e os prints?")) { Store.limpar(); renderHistorico(); } };

// Ver o print de uma oferta
function verPrint(e) {
  const b = e.target.closest(".print"); if (!b) return;
  const img = Android.capturaBase64(String(b.dataset.ts));
  if (!img) { aviso("Print não encontrado"); return; }
  $("visorImg").src = img; $("visor").hidden = false;
}
$("listaHist").addEventListener("click", verPrint);
$("ultimaOferta").addEventListener("click", verPrint);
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
  const nome = `bizu-${new Date().toISOString().slice(0, 10)}.csv`;
  if (Android) { aviso(Android.exportarCsv(nome, csv)); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
  a.download = nome; a.click();
};

// ===== Backup =====
$("btnBackup").onclick = () => {
  if (Android) { Android.salvarBackup(); return; }
  // Navegador (inclusive iPhone): baixa o arquivo; no iPhone dá para salvar em Arquivos → iCloud Drive
  const dados = { app: "bizu", versao: 1, criadoEm: Date.now(), criterios: Store.getCriterios(),
    historicoWeb: Store.getHistorico(), mensagens: Msgs.ler() };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" }));
  a.download = `bizu-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
};
$("btnRestaurar").onclick = () => Android ? Android.restaurarBackup() : $("arqBackup").click();
$("arqBackup").onchange = async () => {
  try {
    const j = JSON.parse(await $("arqBackup").files[0].text());
    if (j.app !== "bizu" && j.app !== "leitor-corridas") throw new Error("não é um backup do Bizu");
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
    travado: "● Leitura parada: em Acessibilidade, desligue e ligue o Bizu",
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
    { id: "leitura", titulo: "Leitura de tela", dica: "Acessibilidade → Apps transferidos → Bizu → ligar",
      ok: () => Android.estadoServico() === "on", abrir: () => mostrarGuia(Android.estadoServico() === "travado") },
    { id: "bateria", titulo: "Bateria sem restrição", dica: "Para o celular não desligar o leitor no meio do dia",
      ok: () => Android.bateriaLiberada(), abrir: () => Android.liberarBateria() },
  ];
  if (Android.ehXiaomi()) p.push(
    { id: "autostart", titulo: "Inicialização automática (Xiaomi)", dica: "Ligar para o Bizu",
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
$("btnSetupOk").onclick = () => abrir("inicio");

const abaAtiva = () => document.querySelector("section.ativo")?.id;
// Cópia automática do Android só existe no app instalado (no navegador/iPhone, não).
if (!Android) { $("backupAuto").hidden = true; $("backupAutoDica").hidden = true; }

/** Guia de 3 passos antes de abrir a Acessibilidade (o Android não deixa o app ligar sozinho). */
function mostrarGuia(travado) {
  $("guiaTitulo").textContent = travado ? "Religar em 3 toques" : "Ligar em 3 toques";
  $("guiaP3").textContent = travado ? "Desligue a chave e ligue de novo" : "Ligue a chave e toque em Permitir";
  $("guia").hidden = false;
}
$("guiaIr").onclick = () => { $("guia").hidden = true; Android.abrirAcessibilidade(); };
$("guiaFechar").onclick = () => { $("guia").hidden = true; };
$("guia").onclick = e => { if (e.target.id === "guia") $("guia").hidden = true; };

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  atualizarStatus(); renderHistorico();
  if (abaAtiva() === "setup") renderSetup();
  if (abaAtiva() === "inicio") renderInicio();
});
// Início se atualiza sozinho enquanto estiver aberto (novas ofertas, aceites)
setInterval(() => { if (!document.hidden && abaAtiva() === "inicio") renderInicio(); }, 5000);
atualizarStatus();
carregarCriterios();
// Não abre mais a lista de permissões sozinho: o cartão de conexão do Início mostra o que falta.
renderInicio();
$("status").style.visibility = "hidden"; // o Início já tem o cartão de conexão

// ===== PWA (só quando aberto pelo navegador via https) =====
if (!Android && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js");
}
