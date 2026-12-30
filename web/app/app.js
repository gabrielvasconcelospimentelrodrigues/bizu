// ===== Armazenamento: usa o app Android se existir, senão o navegador =====
const Android = window.Android; // injetado pelo MainActivity (WebView) ou, no iPhone, pelo shim do app iOS
const IOS = window.BIZU_PLATAFORMA === "ios";
if (IOS) document.documentElement.classList.add("ios");
// iPhone: o aviso toca o som da notificação; bipe por cor e vibração não existem lá
if (IOS) document.addEventListener("DOMContentLoaded", () => ["somAtivo", "vibrar"].forEach(id => { const e = document.getElementById(id); if (e) e.closest("label").hidden = true; }));

// Mesmos padrões do Criterios (RideEvaluator.kt). 0 = alerta desligado.
const PADRAO = {
  appUber: true, app99: true,
  veiculo: "carro",
  // Padrão de exemplo: Onix Sedan alugado (R$ 798/semana) com etanol (R$ 168 ÷ 44 L) → custo ≈ R$ 1,31/km
  kmRuim: 1.4, kmBom: 2.0, horaRuim: 25, horaBom: 40,
  valorMinimo: 0, notaMinima: 4.7,
  maxKmBusca: 4, maxMinBusca: 0, maxKmTotal: 0, maxMinTotal: 0,
  alertaParadas: true, alertaPassageiroNovo: true,
  precoCombustivel: 3.82, consumoKmL: 9, precoCasa: 0.9, precoPosto: 2, pctCasa: 80, precoLitro: 3.82,
  nivelCusto: "medio", vazioPct: 30, extrasMes: 150, reservaPct: 5, esperaMin: 10, depreciacaoPorKm: 0, manutencaoPorKm: 0, custosFixos: 798, fixosPeriodo: "semana",
  kmPorDia: 150, horasPorDia: 10, diasPorMes: 26,
  mostrarKm: true, mostrarHora: true, mostrarLucro: true, mostrarLucroPct: true, mostrarEnderecos: true, mostrarMotivos: true,
  mostrarFrase: true, mostrarDinheiro: true, mostrarLucroHoje: true, tamanhoCartao: "completo",
  tamanhoFonte: "M", mapaPadrao: "google", temaCartao: "auto", avisoNotificacao: false,
  tempoCartao: "10", fecharAoAceitar: true, barraViagem: true, fecharAoRecusar: true,
  vozAtiva: true, vozValor: false, vozKm: true, vozHora: true, vozLucro: false, vozAlertas: true,
  vozFiltro: "todas", vozVelocidade: "normal", somAtivo: true, vibrar: false,
  cartaoFiltro: "todas", // todas | boasMedias | boas (as outras só vão para o histórico)
  metaLucroDia: 0,       // R$ de lucro por dia que o motorista quer (0 = só a meta de cobrir os custos)
  capturaAutomatica: true,
  // Categorias que roda (separadas por vírgula) e comparação com o normal de cada uma (ver Tarifas.kt)
  categoriasUber: "UberX", categorias99: "Pop", compararCategoria: true, limiteCategoria: 15, tarifasManuais: {},
  // Meta de corridas (ex.: 100 corridas para liberar o Comfort)
  metaAtiva: false, metaNome: "Liberar o Comfort", metaTotal: 100, metaFeitas: 0, metaInicio: 0, metaApp: "uber",
  // Regiões: {"Uberlândia": {"Shopping Park": "evitar"}} (ver Regioes.kt)
  regiaoAtiva: true, regiaoOnde: "destino", regioes: {},
};
const CAMPOS_NUM = ["valorMinimo", "notaMinima", "maxKmBusca", "maxMinBusca", "maxKmTotal", "maxMinTotal",
  "precoCombustivel", "consumoKmL", "precoCasa", "precoPosto", "pctCasa", "manutencaoPorKm", "vazioPct", "extrasMes", "reservaPct", "custosFixos", "kmPorDia", "horasPorDia", "diasPorMes",
  "limiteCategoria", "metaTotal", "metaFeitas", "metaLucroDia"];
const CAMPOS_BOOL = ["appUber", "app99", "alertaParadas", "alertaPassageiroNovo", "mostrarKm", "mostrarHora", "mostrarLucro",
  "mostrarLucroPct", "mostrarEnderecos", "mostrarMotivos", "mostrarFrase", "mostrarDinheiro", "mostrarLucroHoje", "avisoNotificacao", "fecharAoAceitar", "barraViagem", "fecharAoRecusar", "vozAtiva", "vozValor", "vozKm", "vozHora", "vozLucro", "vozAlertas", "somAtivo", "vibrar", "capturaAutomatica",
  "compararCategoria", "metaAtiva", "regiaoAtiva"];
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
    if (window.Veiculos && c.frota) Veiculos.frota(c);   // guarda no veículo que está rodando o que mudou nos custos
    if (Android) Android.salvarCriterios(JSON.stringify(c));
    else localStorage.setItem("criterios", JSON.stringify(c));
  },
  // Histórico: [{ts, valor, km, min, veredito, app, status, oferta}]
  // status = aceita | interesse (esperando a Uber) | perdida (foi para outro) | cancelada | recusada | "" (aguardando)
  // valor = o que a Uber pagou de fato ("Última viagem"), quando o leitor viu; oferta = o valor oferecido
  getHistorico() {
    if (Android) return historicoDoCsv(Android.getHistorico());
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

/** Histórico do Android (CSV: momento;valor;km;min;veredito;app;status;valorPago;categoria;...) no formato da web. */
function historicoDoCsv(texto) {
  return String(texto || "").trim().split("\n").filter(Boolean).map(l => {
    const [ts, valor, km, min, veredito, app, status, final, categoria, , , , bairroDestino, bairroEmbarque] = l.trim().split(";");
    const pago = final !== undefined && final !== "" && Number.isFinite(+final) ? +final : +valor;
    return { ts: +ts, valor: pago, oferta: +valor, km: +km, min: +min, veredito, app: app || "uber", status: status || "", categoria: categoria || "",
      bairroDestino: bairroDestino || "", bairroEmbarque: bairroEmbarque || "" };
  }).filter(h => h.ts > 0 && h.valor >= 0);
}

// ===== Regras (iguais ao RideEvaluator.kt) =====
const fixosMes = c => c.fixosPeriodo === "semana" ? c.custosFixos * 52 / 12 : c.custosFixos;
/** Carro elétrico: mesma conta, em R$/kWh e km/kWh. */
const eletrico = c => c.veiculo === "eletrico";
const unid = c => eletrico(c) ? "kWh" : "L";
/** Perda na tomada: o medidor de casa conta ~10% a mais do que entra na bateria (o painel mostra o km/kWh da bateria). */
const PERDA_CASA = 1.10;
/** Onde carrega o elétrico, pela % em casa: 100 = só em casa, 0 = só na rua, o resto = nos dois. */
const ondeCarrega = c => { const p = +c.pctCasa || 0; return p >= 100 ? "casa" : p <= 0 ? "rua" : "ambos"; };
/** Preço médio do kWh do elétrico: parte em casa (com a perda), parte no eletroposto. */
const precoEletrico = c => { const p = Math.min(100, Math.max(0, +c.pctCasa || 0)) / 100;
  return Math.round((p * (+c.precoCasa || 0) * PERDA_CASA + (1 - p) * (+c.precoPosto || 0)) * 100) / 100; };
const nomeComb = c => eletrico(c) ? "Energia" : "Combustível";
const combKm = c => c.veiculo !== "bicicleta" && c.consumoKmL > 0 ? c.precoCombustivel / c.consumoKmL : 0;
/** Quão real é a conta (igual ao RideEvaluator.kt): basico = só combustível; medio = + manutenção e fixos;
 *  rigoroso = lucro real: + depreciação, km rodado vazio, outros custos do mês e reserva para imprevistos. */
const nivelCusto = c => ["basico", "medio", "rigoroso"].includes(c.nivelCusto) ? c.nivelCusto : "medio";
const kmMesDe = c => c.kmPorDia * c.diasPorMes;
const reserva = c => 1 + Math.max(0, +c.reservaPct || 0) / 100;
const vazio = c => Math.min(90, Math.max(0, +c.vazioPct || 0)) / 100;
const variavelReal = c => combKm(c) + c.manutencaoPorKm + (+c.depreciacaoPorKm || 0);
const custoMesReal = c => (kmMesDe(c) * variavelReal(c) + fixosMes(c) + (+c.extrasMes || 0)) * reserva(c);
function custoKm(c, nivel = nivelCusto(c)) {
  const kmMes = kmMesDe(c);
  if (nivel === "basico") return combKm(c);
  if (nivel === "rigoroso") { const pagos = kmMes * (1 - vazio(c)); return pagos > 0 ? custoMesReal(c) / pagos : combKm(c); }
  return combKm(c) + c.manutencaoPorKm + (kmMes > 0 ? fixosMes(c) / kmMes : 0);
}
/** Quanto precisa faturar por dia para pagar o veículo e o combustível (no nível escolhido). */
const fixosDia = c => { const n = nivelCusto(c); if (n === "basico" || !(c.diasPorMes > 0)) return 0;
  return n === "rigoroso" ? (fixosMes(c) + (+c.extrasMes || 0)) * reserva(c) / c.diasPorMes : fixosMes(c) / c.diasPorMes; };
const rodagemDia = c => { const n = nivelCusto(c);
  return c.kmPorDia * (n === "basico" ? combKm(c) : n === "rigoroso" ? variavelReal(c) * reserva(c) : combKm(c) + c.manutencaoPorKm); };
const metaDiaria = c => fixosDia(c) + rodagemDia(c);
/** Minutos parados entre corridas (entra no R$/hora). Sem ele, R$ 25 em 12 min daria R$ 125/h. */
const espera = c => Math.min(60, Math.max(0, +c.esperaMin || 0));
/** R$ por hora de verdade de um grupo de corridas aceitas: tempo delas + a espera de cada uma. */
const porHoraReal = (fat, min, n, c = crit) => { const t = min + n * espera(c); return t > 0 ? fat / t * 60 : 0; };
/** Mede a espera no histórico: em cada dia, do primeiro aviso ao fim da última corrida, menos o tempo em corrida,
 *  dividido pelos intervalos entre elas. Precisa de 10 corridas aceitas em 2 dias; fica entre 3 e 45 min. */
function medirEspera(h, agora = Date.now()) {
  const dias = new Map();
  h.filter(x => x.app !== "manual" && x.ts >= agora - 30 * 86400000).forEach(x => {
    const k = new Date(x.ts).toDateString(), d = dias.get(k) || { ini: x.ts, fim: x.ts, min: 0, n: 0 };
    d.ini = Math.min(d.ini, x.ts);
    if (x.status === "aceita") { d.fim = Math.max(d.fim, x.ts + (+x.min || 0) * 60000); d.min += +x.min || 0; d.n++; } else d.fim = Math.max(d.fim, x.ts);
    dias.set(k, d); });
  const uteis = [...dias.values()].filter(d => d.n >= 2), n = uteis.reduce((s, d) => s + d.n, 0);
  if (n < 10 || uteis.length < 2) return null;
  // Espera = intervalos entre corridas do mesmo dia (n − 1 por dia); depois da última não conta
  const parado = uteis.reduce((s, d) => s + Math.max(0, (d.fim - d.ini) / 60000 - d.min), 0), vaos = n - uteis.length;
  return Math.min(45, Math.max(3, Math.round(parado / vaos)));
}
/** Mantém a espera medida nos ajustes (o Android e o iPhone usam ela no R$/hora de cada oferta). */
function atualizarEspera() {
  if (!Android || crit.esperaManual) return;
  const m = medirEspera(Store.getHistorico());
  if (m != null && Math.abs(m - (+crit.esperaMin || 0)) >= 1) { crit.esperaMin = m; Store.setCriterios(crit); }
}
const faixa = (v, ruim, bom) => v < ruim ? "RUIM" : v < bom ? "MEDIA" : "BOA";
const ORDEM = { BOA: 0, MEDIA: 1, RUIM: 2 };
const pior = (...v) => v.reduce((a, b) => ORDEM[b] > ORDEM[a] ? b : a, "BOA");
/** R$/km e R$/hora juntos: um bom compensa o outro um pouco baixo (igual ao RideEvaluator.combinar). */
const combinar = (a, b) => { const s = ORDEM[a] + ORDEM[b]; return s <= 1 ? "BOA" : s === 2 ? "MEDIA" : "RUIM"; };
window.combinarNotas = combinar;

function avaliar(o, c) {
  const kmTotal = o.kmBusca + o.kmViagem, minTotal = o.minBusca + o.minViagem;
  const porKm = kmTotal > 0 ? o.valor / kmTotal : 0;
  const minHora = minTotal + espera(c); // corrida + espera até a próxima (igual ao RideEvaluator.kt)
  const porHora = minTotal > 0 ? (o.valor / minHora) * 60 : 0;
  const lucro = o.valor - kmTotal * custoKm(c);
  const lucroPorHora = minTotal > 0 ? (lucro / minHora) * 60 : 0;
  const lucroPct = o.valor > 0 ? lucro / o.valor : 0;
  const corKm = faixa(porKm, c.kmRuim, c.kmBom);
  const corHora = faixa(porHora, c.horaRuim, c.horaBom);
  const corLucro = lucro <= 0 ? "RUIM" : faixa(lucroPct, LUCRO_PCT_RUIM, LUCRO_PCT_BOM);

  const motivos = [];
  if (corKm !== "BOA") motivos.push("R$/km " + (corKm === "RUIM" ? "baixo" : "um pouco baixo"));
  if (corHora !== "BOA") motivos.push("R$/hora " + (corHora === "RUIM" ? "baixo" : "um pouco baixo"));
  let veredito = combinar(corKm, corHora);
  const ruim = t => { veredito = "RUIM"; motivos.push(t); };
  const alerta = t => { veredito = pior(veredito, "MEDIA"); motivos.push(t); };
  if (c.valorMinimo > 0 && o.valor < c.valorMinimo) ruim(`valor abaixo de R$ ${dec(c.valorMinimo)}`);
  if (lucro <= 0) ruim("dá prejuízo");
  if (o.nota != null && o.nota < c.notaMinima) alerta(`nota do passageiro ${dec(o.nota)}`);
  if (c.maxKmBusca > 0 && o.kmBusca > c.maxKmBusca) alerta(`embarque longe (${dec(o.kmBusca, 1)} km)`);
  if (c.maxMinBusca > 0 && o.minBusca > c.maxMinBusca) alerta(`embarque demorado (${o.minBusca} min)`);
  if (c.maxKmTotal > 0 && kmTotal > c.maxKmTotal) alerta(`corrida longa (${dec(kmTotal, 1)} km)`);
  if (c.maxMinTotal > 0 && minTotal > c.maxMinTotal) alerta(`corrida demorada (${minTotal} min)`);
  if (c.alertaParadas && o.paradas > 0) alerta(o.paradas === 1 ? "tem 1 parada" : `tem ${o.paradas} paradas`);
  if (c.alertaPassageiroNovo && o.passageiroNovo) alerta("passageiro novo");
  return { veredito, porKm, porHora, lucro, lucroPorHora, lucroPct, kmTotal, minTotal, motivos, corKm, corHora, corLucro };
}

// ===== Ícones de linha (no lugar de emoji e mascote nos números) =====
const ICO = {
  ok: '<path d="M20 6 9 17l-5-5"/>',
  alerta: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  trofeu: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  escudo: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  chave: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  bateria: '<rect x="2" y="7" width="18" height="10" rx="2"/><path d="M22 11v2M6 10v4"/>',
  olho: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
};
const ico = (n, cls = "") => `<svg class="ico-l ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n]}</svg>`;
/** Frase de resumo com ícone (verde = tudo certo, amarelo = atenção). */
const fala = (texto, alerta) => `<div class="fala ${alerta ? "alerta" : ""}">${ico(alerta ? "alerta" : "ok")}<p>${texto}</p></div>`;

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
const TITULOS = { hist: "Histórico", msg: "Mensagens", crit: "Ajustes", carro: "Carro", rel: "Relatório" };
/** Perguntas do começo (apps, veículos, custos); a configuração rápida antiga fica só de reserva. */
function abrirConfig() { if (window.abrirComeco) window.abrirComeco(); else window.abrirRapido(); }
/** Nome do veículo que está rodando nas telas de manutenção (moto, caminhão... não só "carro"). */
function nomesVeiculo() {
  const t = crit.tipoVeiculo || "carro", n = { carro: "Carro", moto: "Moto", utilitario: "Utilitário", caminhao: "Caminhão", bicicleta: "Bicicleta" }[t] || "Carro";
  const art = ["moto", "bicicleta"].includes(t) ? "a" : "o";
  TITULOS.carro = n; if ($("navVeic")) $("navVeic").textContent = n;
  if ($("carroDesc")) $("carroDesc").textContent = `Óleo, revisão e quanto ${art} ${n.toLowerCase()} perde de valor.`;
  if ($("cProprioTit")) $("cProprioTit").textContent = `${art === "a" ? "A" : "O"} ${n.toLowerCase()} é ${art === "a" ? "minha" : "meu"}`;
}
function abrir(aba, semHistorico) {
  try { nomesVeiculo(); } catch {}
  const antes = abaAtiva();
  if (!semHistorico && (aba === "calc" || aba === "setup" || aba === "rel" || aba === "rapido") && antes !== aba) empilhar();
  document.body.dataset.tela = aba;
  $("marca").hidden = !!TITULOS[aba]; $("tituloAba").hidden = !TITULOS[aba]; $("tituloAba").textContent = TITULOS[aba] || "";
  if (aba === "crit") mostrarSub(null, true); else document.body.dataset.sub = "";
  document.querySelectorAll("section").forEach(s => s.classList.toggle("ativo", s.id === aba));
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("ativo", a.getAttribute("href") === "#" + aba));
  if (aba === "hist") renderHistorico();
  if (aba === "crit") { carregarCriterios(); renderDiag(); }
  if (aba === "setup") renderSetup();
  if (aba === "msg") renderMensagens();
  if (aba === "carro") window.renderCarro?.();
  if (aba === "rel") window.renderRelatorio?.();
  if (aba === "inicio") renderInicio();
  window.scrollTo(0, 0);
}
document.querySelectorAll("nav a").forEach(a => a.addEventListener("click", e => {
  e.preventDefault(); limparPilha(); abrir(a.getAttribute("href").slice(1));
}));

// ===== Voltar: cada tela aberta por cima (Simular, Permissões, subtela de Ajustes) guarda de onde veio =====
const pilha = [];
let ignorarPop = 0;
function empilhar() {
  pilha.push({ tela: abaAtiva() || "inicio", sub: document.body.dataset.sub || "" });
  history.pushState({ n: pilha.length }, "");
}
/** Troca de aba pela barra de baixo: esquece as telas abertas (sem deixar "voltar" mortos no histórico). */
function limparPilha() {
  if (!pilha.length) return;
  ignorarPop = 1; const n = pilha.length; pilha.length = 0; history.go(-n);
}
function voltarUm(padrao) { if (pilha.length) history.back(); else padrao(); }
addEventListener("popstate", () => {
  if (ignorarPop) { ignorarPop = 0; return; }
  // Janelas por cima (guia, print): o voltar só fecha a janela
  if (!$("visor").hidden) { $("visor").hidden = true; $("visorImg").src = ""; empilharDeNovo(); return; }
  if (!$("guia").hidden) { $("guia").hidden = true; empilharDeNovo(); return; }
  const v = pilha.pop(); if (!v) return;
  abrir(v.tela, true);
  if (v.tela === "crit") mostrarSub(v.sub || null, true);
});
/**
 * Botão voltar do Android: primeiro fecha as janelas da conta e da assinatura (pelo próprio botão delas).
 * Devolve true se fechou algo; false = segue o voltar normal. Janela obrigatória (sem botão de fechar) não fecha.
 */
window.bizuVoltar = () => {
  for (const [id, sel] of [["ass", '.voltar-as, [data-a="fechar"]'], ["cta", ".voltar-c"]]) {
    const j = document.getElementById(id);
    if (j && !j.hidden) { const b = j.querySelector(sel); if (b) b.click(); return true; }
  }
  return false;
};
/** O voltar só fechou uma janela: a tela de baixo continua, então devolve a entrada do histórico. */
function empilharDeNovo() { if (pilha.length) history.pushState({ n: pilha.length }, ""); }

// ===== Cartão de corrida (calculadora e histórico) =====
function selo(app) {
  const s = { uber: ["uber", "Uber"], "99": ["n99", "99"], ifood: ["ifood", "iFood"] }[app] || ["manual", "R$"];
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
    return (a.corKm === "BOA" && a.corHora === "BOA" ? "Pagou bem por km e por hora" : a.corKm === "BOA" ? "Pagou bem por km, e isso compensa o tempo" : "Pagou bem pelo tempo, e isso compensa o km") + (o.kmBusca > 0 && o.kmBusca <= 1.5 ? ", e o passageiro está pertinho" : "") + ". Pode ir.";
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
/** Início do turno: a oferta depois da última pausa de 4 h (no máximo 18 h atrás); sem turno, a meia-noite.
 *  Quem roda de noite não perde as corridas de antes da meia-noite. Igual a BizuDiz.inicioTurno (Kotlin). */
function inicioTurno(historico, agora = Date.now()) {
  const reais = historico.filter(x => x.app !== "manual" && x.ts <= agora).map(x => x.ts).sort((p, q) => p - q);
  const meiaNoite = new Date(agora).setHours(0, 0, 0, 0), H = 3600000;
  if (!reais.length || agora - reais[reais.length - 1] >= 4 * H) return meiaNoite;
  let i = reais.length - 1;
  while (i > 0 && reais[i] - reais[i - 1] < 4 * H && agora - reais[i - 1] < 18 * H) i--;
  return Math.min(meiaNoite, reais[i]);
}
/** Lucro das corridas aceitas no turno (com o custo por km de agora). */
const lucroHoje = c => { const h = Store.getHistorico(), ini = inicioTurno(h);
  return h.filter(x => x.status === "aceita" && x.ts >= ini).reduce((s, x) => s + x.valor - x.km * custoKm(c), 0); };

const SUBTITULO = { BOA: "Pode aceitar", MEDIA: "Pense antes", RUIM: "Melhor passar" };
const sinal = v => (v < 0 ? "−" : "+") + brl(Math.abs(v));
const menos = v => (v < 0 ? "−" : "") + brl(Math.abs(v));
const reaisInt = v => { const n = Math.round(v); return (n < 0 ? "−" : "") + "R$ " + Math.abs(n); }; // igual ao OverlayManager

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
  const hoje = Android && c.mostrarLucroHoje !== false ? lucroHoje(c) : null;
  const compacto = c.tamanhoCartao === "compacto", ver = k => c[k] !== false && !compacto;
  const nums = (c.mostrarKm !== false ? n("R$ por km", dec(a.porKm), a.corKm) : "") + (c.mostrarHora !== false ? n("R$ por hora", dec(a.porHora, 0), a.corHora) : "") +
    (c.mostrarLucroPct !== false ? n("Lucro", pct, a.corLucro) : "");
  const lucroTopo = c.mostrarLucro === false ? "" : `<span class="t-${a.corLucro}">Lucro ${sinal(d.lucro)}${c.mostrarLucroPct !== false ? " · " + pct : ""}</span>`;
  return `<div class="cartao-bizu sem-masc">
    <div class="faixa-bizu ${a.veredito}">${selo(app)}<div><b>${ROTULO[a.veredito]}</b><small>${SUBTITULO[a.veredito]}</small></div>
</div>
    <div class="corpo">
      <div class="linha-valor"><b>${brl(o.valor)}</b>${lucroTopo}</div>
      <div class="sub">${dec(a.kmTotal, 1)} km · ${tempo} no total${o.nota != null ? ` · ★ ${dec(o.nota)}` : ""}</div>
      ${ver("mostrarFrase") ? `<div class="diz"><b>Bizu diz:</b> ${bizuDiz(o, a, c)}</div>` : ""}
      ${ver("mostrarMotivos") && a.motivos.length ? `<div class="motivos-c">${a.motivos.join(" · ").replace(/^./, m => m.toUpperCase())}</div>` : ""}
      ${nums && !compacto ? `<div class="nums">${nums}</div>` : ""}
      ${c.mostrarLucro !== false && ver("mostrarDinheiro") ? `<div class="rot">Para onde vai o dinheiro</div>
      <div class="barra-din">${barra}</div>
      <div class="legenda">${leg("comb", nomeComb(c), brl(d.combustivel))}${leg("fixo", "Manut. + fixos", brl(d.outros))}${
        d.lucro >= 0 ? leg("lucro " + a.corLucro, "Lucro", brl(d.lucro), a.corLucro) : leg("prej", "Prejuízo", menos(d.lucro), "RUIM")}</div>` : ""}
      ${hoje == null || compacto || c.mostrarLucro === false ? "" : `<div class="hoje"><span>Lucro do turno</span><b>${reaisInt(hoje)} → ${reaisInt(hoje + d.lucro)}</b>
        <em class="p-${a.corLucro}">${sinal(d.lucro)}</em></div>`}
    </div></div>`;
}

// ===== Calculadora =====
let appSim = "uber";
$("c_app").querySelectorAll("button").forEach(b => b.onclick = () => {
  appSim = b.dataset.v;
  $("c_app").querySelectorAll("button").forEach(x => { x.classList.toggle("sel", x === b); x.setAttribute("aria-checked", x === b); });
});
$("btnCalc").onclick = () => {
  const o = { valor: num("c_valor"), kmBusca: num("c_kmb"), minBusca: Math.round(num("c_minb")), kmViagem: num("c_kmv"), minViagem: Math.round(num("c_minv")),
    nota: $("c_nota").value.trim() ? num("c_nota") : null, paradas: $("c_parada").checked ? 1 : 0, passageiroNovo: $("c_novo").checked };
  if (!o.valor || !(o.kmBusca + o.kmViagem)) { aviso("Preencha pelo menos o valor e os km"); return; }
  const c = Store.getCriterios();
  const a = avaliar(o, c);
  $("resultado").innerHTML = `<div class="rot-res">Resultado da simulação</div>` + cartaoResultado(a, o, c, appSim);
  $("resultado").scrollIntoView({ behavior: "smooth", block: "start" });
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
// Ajustes guardados na conta (conta.js): aplica os do servidor ao entrar em outro celular
window.bizuAjustesAtuais = () => crit;
window.bizuAplicarAjustes = cfg => {
  if (!cfg || typeof cfg !== "object") return false;
  try { Store.setCriterios({ ...PADRAO, ...cfg }); carregarCriterios(); if (abaAtiva() === "inicio") renderInicio(); return true; } catch { return false; }
};
window.renderAjustesDeNovo = () => { try { renderAjustes(); } catch {} };
/** Salva sozinho. Chaves e ícones salvam na hora; campos de texto esperam a pessoa parar de digitar. */
function mudou(naHora = false) {
  renderResumoMes(); renderPrevCrit(); renderComoSoa(); renderAjustes(); renderMetaProg(); window.marcarNivel?.(); window.marcarNivelCusto?.();
  clearTimeout(salvarDepois);
  const salvar = () => { Store.setCriterios(crit); aviso("Salvo ✓"); window.Bizu?.ajustesMudaram?.(crit); };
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
    const leg = $(el.id + "_leg");
    if (leg) leg.innerHTML = `<div class="r"><b>Ruim</b>abaixo de ${fmt(vr)}</div><div class="m"><b>Média</b>${fmt(vr)} a ${fmt(vb)}</div><div class="b"><b>Boa</b>a partir de ${fmt(vb)}</div>`;
    r.setAttribute("aria-label", "Ruim abaixo de " + fmt(vr)); b.setAttribute("aria-label", "Boa a partir de " + fmt(vb));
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
    if (campo === "tipoVeiculo") { const vAntes = crit.veiculo; crit.veiculo = Veiculos.veiculoNativo(crit.tipoVeiculo, vAntes === "eletrico"); ajustarVeiculo(vAntes, antes); }
    if (campo === "temaCartao") temaDoApp(crit.temaCartao);
    marcarIcones(); mudou(true);
  });
});
/** Aparência → Tema vale para o app inteiro e para o cartão (claro | escuro | auto). */
function temaDoApp(t) { try { localStorage.setItem("bizuTemaApp", t || "auto"); } catch {} window.bizuAplicarTema?.(); }
function marcarIcones() {
  document.querySelectorAll(".icones").forEach(g =>
    g.querySelectorAll("button").forEach(b => { const sel = b.dataset.v === String(crit[g.dataset.campo]); b.classList.toggle("sel", sel); b.setAttribute("aria-pressed", sel); }));
  $("custosComb").style.display = crit.veiculo === "bicicleta" ? "none" : "";
  $("motorVeic").hidden = crit.tipoVeiculo === "bicicleta";
  $("motorVeic").querySelectorAll("button").forEach(b => { const on = b.dataset.v === (crit.veiculo === "eletrico" ? "el" : "comb"); b.classList.toggle("sel", on); b.setAttribute("aria-pressed", on); });
  { const f = Veiculos.frota(crit), at = f.lista.find(v => v.id === f.ativo); $("veicAtivoDesc").textContent = f.lista.length > 1 ? `Rodando com: ${at.nome}. Os custos abaixo são dele.` : "Tem mais de um veículo? Cadastre em Meus veículos e escolha qual vai rodar."; }
  { const f = Veiculos.frota(crit); $("custosDesc").innerHTML = f.lista.length > 1 ? `Custos de <b>${escH(f.lista.find(v => v.id === f.ativo).nome)}</b>, o veículo que está rodando. Troque em Ajustes → Meus veículos.` : "Com isso o Bizu calcula o lucro de verdade."; }
  const el = eletrico(crit);
  $("celPreco").hidden = el; $("custosEletrico").hidden = !el;
  if (el) {
    const onde = ondeCarrega(crit);
    $("ondeCarrega").querySelectorAll("button").forEach(b => { const on = b.dataset.v === onde; b.classList.toggle("sel", on); b.setAttribute("aria-checked", on); });
    $("celCasa").hidden = onde === "rua"; $("celPosto").hidden = onde === "casa"; $("celPct").hidden = onde !== "ambos";
    $("gridCarga").classList.toggle("um", onde !== "ambos");
    $("precoMedio").innerHTML = `Custo médio da energia: <b>${brl(precoEletrico(crit))}/kWh</b>${onde === "rua" ? "" : " (já com ~10% de perda na tomada de casa)"} · ${brl(combKm(crit))} por km.`;
  }
  $("dicaManut").textContent = el ? "Pneus, freios e revisões (elétrico não troca óleo). No carro alugado a locadora cobre, então fica R$ 0,00."
    : "Pneus, óleo e revisões. No carro alugado a locadora cobre, então fica R$ 0,00.";
  $("rotPreco").textContent = el ? "Preço da energia" : "Preço do combustível";
  $("unPreco").textContent = el ? "R$/kWh" : "R$/L";
  $("unConsumo").textContent = el ? "km/kWh" : "km/l";
  $("dicaComb").textContent = el ? "Em casa: o R$/kWh da conta de luz, com impostos (total da conta ÷ kWh). Eletroposto: o preço do carregador. Consumo: a média de km/kWh do painel do carro."
    : "Combustível: valor para encher ÷ litros do tanque (ex.: R$ 168 ÷ 44 L = R$ 3,82).";
  $("vozOpcoes").style.display = crit.vozAtiva ? "" : "none";
}
$("vozAtiva").addEventListener("change", marcarIcones);
$("ondeCarrega").querySelectorAll("button").forEach(b => b.onclick = () => {
  const v = b.dataset.v, p = +crit.pctCasa || 0;
  crit.pctCasa = v === "casa" ? 100 : v === "rua" ? 0 : (p > 0 && p < 100 ? p : 50);
  $("pctCasa").value = String(crit.pctCasa);
  crit.precoCombustivel = precoEletrico(crit); marcarIcones(); mudou(true);
});
$("avisoNotificacao").addEventListener("change", () => { if (Android && $("avisoNotificacao").checked) Android.pedirNotificacoes(); });
$("motorVeic").querySelectorAll("button").forEach(b => b.onclick = () => {
  const antes = crit.veiculo; crit.veiculo = Veiculos.veiculoNativo(crit.tipoVeiculo || "carro", b.dataset.v === "el");
  if (crit.veiculo !== antes) { ajustarVeiculo(antes); marcarIcones(); mudou(true); }
});
$("btnMeusVeic").onclick = () => window.abrirVeiculos?.();
/** Ao trocar de veículo, sugere o consumo (e o preço) típico, se a pessoa ainda não mudou o padrão. */
function ajustarVeiculo(antes, tipoAntes = crit.tipoVeiculo) {
  const ti = (t, v) => v === "eletrico" ? Veiculos.consumoTipico(t, true) : t === "carro" && v === "carro" ? PADRAO.consumoKmL : Veiculos.consumoTipico(t, false, crit.combustivel);
  const tipico = { [crit.veiculo]: ti(crit.tipoVeiculo, crit.veiculo) }, eraTipico = crit.consumoKmL === ti(tipoAntes, antes) || crit.consumoKmL === PADRAO.consumoKmL;
  if (crit.veiculo !== "bicicleta" && eraTipico) {
    crit.consumoKmL = tipico[crit.veiculo];
    $("consumoKmL").value = String(crit.consumoKmL).replace(".", ",");
  }
  // Litro ⇄ kWh: guarda o preço do litro e usa o preço médio do kWh (e volta ao litro ao sair do elétrico)
  if (crit.veiculo === "eletrico" && antes !== "eletrico") { crit.precoLitro = crit.precoCombustivel; crit.precoCombustivel = precoEletrico(crit); }
  else if (antes === "eletrico" && crit.veiculo !== "eletrico") crit.precoCombustivel = crit.precoLitro || PADRAO.precoCombustivel;
  $("precoCombustivel").value = String(crit.precoCombustivel).replace(".", ",");
}

// Campos de número e chaves
// Dias e minutos são inteiros no Android: arredonda igual, para a calculadora dar o mesmo resultado.
const CAMPOS_INT = ["maxMinBusca", "maxMinTotal", "diasPorMes", "limiteCategoria", "metaTotal", "metaFeitas"];
CAMPOS_NUM.forEach(k => $(k).addEventListener("input", () => {
  crit[k] = CAMPOS_INT.includes(k) ? Math.round(num(k)) : num(k);
  // Elétrico: o preço que entra na conta (no Android e no iPhone) é o preço médio do kWh
  if (["precoCasa", "precoPosto", "pctCasa"].includes(k)) { crit.precoCombustivel = precoEletrico(crit); marcarIcones(); }
  if (k === "consumoKmL" && eletrico(crit)) marcarIcones();
  // "Já fiz" = o número que o app mostra agora: daqui em diante o Bizu soma sozinho
  if (k === "metaFeitas") crit.metaInicio = Date.now();
  mudou();
}));
CAMPOS_BOOL.forEach(k => $(k).addEventListener("change", () => {
  crit[k] = $(k).checked;
  if (k === "metaAtiva" && crit.metaAtiva && !crit.metaInicio) crit.metaInicio = Date.now();
  mudou(true);
}));
$("metaNome").addEventListener("input", () => { crit.metaNome = $("metaNome").value.trim() || "Meta"; mudou(); });

// ===== Categorias e tarifas =====
const MIN_OFERTAS = 12; // igual a Tarifas.MIN_OFERTAS
const listaCat = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);
const escH = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lerJson = f => { try { return JSON.parse(f() || "{}"); } catch { return {}; } };
const tarifasAprendidas = () => Android && Android.tarifasAprendidas ? lerJson(() => Android.tarifasAprendidas()) : {};
const ofertasPorCat = () => Android && Android.ofertasPorCategoria ? lerJson(() => Android.ofertasPorCategoria()) : {};
/** Igual a Tarifa.normal no Kotlin: máximo(mínimo, base + km + minutos). */
const normalTarifa = (t, km, min) => Math.max(+t.minimo || 0, (+t.base || 0) + (+t.km || 0) * km + (+t.min || 0) * min);
const formula = t => `${t.base ? brl(t.base) + " + " : ""}${brl(t.km)}/km${t.min ? " + " + brl(t.min) + "/min" : ""}${t.minimo ? ` · mínimo ${brl(t.minimo)}` : ""}`;
const editandoTarifa = {};

document.querySelectorAll(".chips-cat").forEach(g => g.querySelectorAll("button").forEach(b => b.onclick = () => {
  const campo = g.dataset.lista, l = listaCat(crit[campo]), i = l.indexOf(b.dataset.v);
  if (i >= 0) l.splice(i, 1); else l.push(b.dataset.v);
  crit[campo] = l.join(","); marcarChips(); renderTarifas(); mudou(true);
}));
function marcarChips() {
  document.querySelectorAll(".chips-cat").forEach(g => {
    const l = listaCat(crit[g.dataset.lista]);
    g.querySelectorAll("button").forEach(b => { const s = l.includes(b.dataset.v); b.classList.toggle("sel", s); b.setAttribute("aria-pressed", s); });
  });
}

function renderTarifas() {
  const apr = tarifasAprendidas(), cont = ofertasPorCat(), man = crit.tarifasManuais || {};
  const cats = [...listaCat(crit.categoriasUber).map(c => ["uber", c]), ...listaCat(crit.categorias99).map(c => ["99", c])];
  if (!cats.length) { $("listaTarifas").innerHTML = `<div class="card"><p class="desc">Marque acima as categorias que você roda.</p></div>`; return; }
  $("listaTarifas").innerHTML = cats.map(([app, cat]) => {
    const k = `${app}:${cat}`, m = man[k] && +man[k].km > 0 ? man[k] : null, a = apr[k], n = cont[k] || 0, t = m || a;
    let corpo;
    if (m) corpo = `<div class="formula">${formula(m)}</div><p class="desc">Tarifa digitada por você.${a ? ` Pelas ${a.ofertas} ofertas lidas, o Bizu calculou ${formula(a)}.` : ""}</p>`;
    else if (a) corpo = `<div class="formula">${formula(a)}</div><p class="desc">Aprendida com ${a.ofertas} ofertas que o Bizu leu (sem o preço dinâmico).</p>`;
    else corpo = `<p class="desc">${Android ? `Aprendendo: ${Math.min(n, MIN_OFERTAS)} de ${MIN_OFERTAS} ofertas lidas. Com ${MIN_OFERTAS}, o Bizu já sabe o normal dessa categoria.` : "No celular Android o Bizu aprende sozinho com as ofertas."} Se você sabe a tarifa, pode digitar.</p>`;
    const ex = t ? `<div class="exemplo">Viagem de 8 km e 18 min: normal ≈ <b>${brl(normalTarifa(t, 8, 18))}</b></div>` : "";
    const base = man[k] || a || {};
    const campo = (f, rot) => `<div><label class="rot" for="t_${app}_${f}_${cat}">${rot}</label><div class="campo"><input id="t_${app}_${f}_${cat}" inputmode="decimal" data-tk="${k}" data-tf="${f}" value="${base[f] != null ? String(Math.round(base[f] * 100) / 100).replace(".", ",") : ""}" placeholder="0,00"><span>R$</span></div></div>`;
    const form = editandoTarifa[k] ? `<div class="grid2">${campo("base", "Valor fixo")}${campo("km", "Por km")}${campo("min", "Por minuto")}${campo("minimo", "Mínimo")}</div>` : "";
    const acoes = `<div class="acoes">${editandoTarifa[k] ? `<button class="lk" data-fechar="${k}">Pronto</button>` : `<button class="lk" data-editar="${k}">${m ? "Mudar a tarifa" : "Digitar a tarifa"}</button>`}${
      m ? `<button class="lk" data-limpar="${k}">${a ? "Usar a aprendida" : "Apagar"}</button>` : ""}</div>`;
    return `<div class="card tarifa"><h3>${escH(cat)} <small>${app === "uber" ? "Uber" : "99"}</small></h3>${corpo}${form}${ex}${acoes}</div>`;
  }).join("");
}
$("listaTarifas").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.editar) editandoTarifa[b.dataset.editar] = true;
  if (b.dataset.fechar) editandoTarifa[b.dataset.fechar] = false;
  if (b.dataset.limpar) { const m = { ...(crit.tarifasManuais || {}) }; delete m[b.dataset.limpar]; crit.tarifasManuais = m; editandoTarifa[b.dataset.limpar] = false; mudou(true); }
  renderTarifas();
});
$("listaTarifas").addEventListener("input", e => {
  const i = e.target.closest("input[data-tk]"); if (!i) return;
  const k = i.dataset.tk, m = { ...(crit.tarifasManuais || {}) };
  // Começa da tarifa aprendida (o motorista só corrige o que quiser)
  const a = tarifasAprendidas()[k] || {};
  const t = { base: 0, km: 0, min: 0, minimo: 0, ...(m[k] || { base: a.base || 0, km: a.km || 0, min: a.min || 0, minimo: a.minimo || 0 }) };
  t[i.dataset.tf] = paraNum(i.value);
  m[k] = t; crit.tarifasManuais = m; mudou();
});

// ===== Regiões (bairros que evita ou prefere) =====
const semAcento = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim().replace(/^bairro /, "");
let bairrosCache = null;
function bairrosVistos() {
  if (!bairrosCache) bairrosCache = Android && Android.bairrosVistos ? lerJson(() => Android.bairrosVistos()) : {};
  return { cidade: bairrosCache.cidade || "", bairros: bairrosCache.bairros || [], baixando: !!bairrosCache.baixando };
}
/** Marcações da cidade atual: {nome: "evitar" | "preferir"} */
function marcasCidade(cidade) {
  const r = crit.regioes || {};
  const k = Object.keys(r).find(x => semAcento(x) === semAcento(cidade));
  return k ? r[k] : {};
}
function marcarBairro(cidade, nome, tipo) {
  const r = { ...(crit.regioes || {}) };
  const k = Object.keys(r).find(x => semAcento(x) === semAcento(cidade)) || cidade;
  const m = { ...(r[k] || {}) };
  Object.keys(m).filter(x => semAcento(x) === semAcento(nome)).forEach(x => delete m[x]);
  if (tipo) m[nome] = tipo;
  r[k] = m; crit.regioes = r; mudou(true);
}
function renderRegioes() {
  const { cidade, bairros, baixando } = bairrosVistos();
  // Baixando a lista do mapa: confere de novo daqui a pouco, se a tela ainda estiver aberta
  if (baixando) setTimeout(() => { if ($("listaBairros").offsetParent) { bairrosCache = null; renderRegioes(); } }, 4000);
  $("regTitulo").textContent = cidade ? `Bairros de ${cidade}` : "Bairros";
  const digitaCidade = !!(Android && Android.definirCidade);
  $("regCidade").hidden = !!cidade || !digitaCidade;
  $("regTrocar").hidden = !cidade || !digitaCidade;
  if (!cidade) {
    $("regDesc").textContent = digitaCidade
      ? "Digite sua cidade para o Bizu baixar a lista de bairros. Ele também descobre sozinho nas ofertas que ler."
      : "O Bizu descobre sua cidade e os bairros na primeira oferta da Uber que ler. Depois disso a lista aparece aqui.";
    $("listaBairros").innerHTML = ""; $("regBusca").parentElement.hidden = true; return;
  }
  $("regBusca").parentElement.hidden = false;
  $("regDesc").textContent = (baixando ? "Baixando os bairros da cidade… " : "") + "Os bairros que mais aparecem nas suas ofertas vêm primeiro. Procure qualquer bairro da cidade na busca.";
  const marcas = marcasCidade(cidade), busca = semAcento($("regBusca").value);
  const lista = bairros.map(b => ({ nome: b.nome, n: b.n, mapa: !!b.mapa }));
  // Marcados que ainda não apareceram em oferta (digitados) também entram
  Object.keys(marcas).forEach(nome => { if (!lista.some(b => semAcento(b.nome) === semAcento(nome))) lista.push({ nome, n: 0 }); });
  const tipoDe = nome => { const k = Object.keys(marcas).find(x => semAcento(x) === semAcento(nome)); return k ? marcas[k] : ""; };
  let itens = lista.filter(b => !busca || semAcento(b.nome).includes(busca));
  itens.sort((a, b) => (tipoDe(b.nome) ? 1 : 0) - (tipoDe(a.nome) ? 1 : 0) || b.n - a.n || a.nome.localeCompare(b.nome, "pt-BR"));
  const digitado = $("regBusca").value.trim();
  const novo = digitado.length >= 3 && !lista.some(b => semAcento(b.nome) === semAcento(digitado));
  const linha = (nome, sub) => { const t = tipoDe(nome);
    return `<div class="bairro"><span><b>${escH(nome)}</b><small>${sub}</small></span>
      <div class="tri" data-b="${escH(nome)}" role="group" aria-label="${escH(nome)}">${[["evitar", "Evitar"], ["", "—"], ["preferir", "Prefiro"]].map(([v, r]) =>
        `<button data-v="${v}" class="${t === v ? "sel" : ""}" aria-pressed="${t === v}"${v ? "" : ' aria-label="Sem marcação"'}>${r}</button>`).join("")}</div></div>`; };
  $("listaBairros").innerHTML = (novo ? linha(digitado, "adicionar este bairro") : "") +
    itens.slice(0, busca ? 60 : 40).map(b => linha(b.nome, b.n ? `${b.n} ${b.n === 1 ? "oferta" : "ofertas"}` : b.mapa ? "ainda sem oferta" : "digitado por você")).join("") ||
    `<p class="desc">${busca ? "Nenhum bairro com esse nome." : "Ainda nenhum bairro. Eles aparecem conforme as ofertas chegam."}</p>`;
}
$("listaBairros").addEventListener("click", e => {
  const b = e.target.closest(".tri button"); if (!b) return;
  marcarBairro(bairrosVistos().cidade, b.parentElement.dataset.b, b.dataset.v);
  // Com busca (bairro digitado/filtrado): limpa e mostra a lista de novo
  if (b.dataset.v && $("regBusca").value) { $("regBusca").value = ""; renderRegioes(); return; }
  // Sem busca: só troca o botão marcado, sem reordenar a lista (senão ela anda debaixo do dedo)
  b.parentElement.querySelectorAll("button").forEach(x => {
    const sel = x === b; x.classList.toggle("sel", sel); x.setAttribute("aria-pressed", String(sel));
  });
});
$("regBusca").addEventListener("input", renderRegioes);
$("regCidadeOk").onclick = () => {
  const v = $("regCidadeIn").value.trim();
  if (v.length < 3) { aviso("Digite o nome da cidade"); return; }
  Android.definirCidade(v); aviso("Baixando os bairros de " + v + "…");
  // a lista do mapa chega em alguns segundos
  [800, 6000, 15000, 30000].forEach(t => setTimeout(() => { if ($("listaBairros").offsetParent || t === 800) { bairrosCache = null; renderRegioes(); } }, t));
};
// Trocar ou excluir a cidade: 1º toque pede confirmação; o 2º apaga a cidade e as marcações dela
$("regTrocar").onclick = () => {
  const b = $("regTrocar"), { cidade } = bairrosVistos();
  if (!b.dataset.confirma) {
    b.dataset.confirma = "1"; b.textContent = `Toque de novo para excluir ${cidade}`;
    setTimeout(() => { delete b.dataset.confirma; b.textContent = "Trocar ou excluir a cidade"; }, 5000); return;
  }
  delete b.dataset.confirma; b.textContent = "Trocar ou excluir a cidade";
  const r = { ...(crit.regioes || {}) };
  Object.keys(r).filter(x => semAcento(x) === semAcento(cidade)).forEach(x => delete r[x]);
  crit.regioes = r; mudou(true);
  Android.definirCidade(""); bairrosCache = null; $("regBusca").value = ""; $("regCidadeIn").value = "";
  renderRegioes(); aviso(cidade + " excluída. Digite outra cidade, se quiser.");
};
$("btnExemploRegiao").onclick = () => {
  const { cidade } = bairrosVistos();
  if (!Object.values(marcasCidade(cidade)).some(Boolean)) { aviso("Marque um bairro primeiro"); return; }
  if (!Android || !Android.verExemploRegiao()) aviso("Ligue a leitura de tela para ver o cartão");
};

// Janela flutuante do iPhone (picture-in-picture): só existe no app de iPhone
if (IOS && Android && Android.ligarJanela) {
  $("cardJanela").hidden = false;
  $("janelaFlutuante").checked = Android.janelaFlutuante();
  $("janelaFlutuante").addEventListener("change", e => { Android.ligarJanela(e.target.checked); aviso(e.target.checked ? "Janela ligada ✓" : "Janela desligada"); });
  $("btnAbrirJanela").onclick = () => { Android.abrirJanela(); aviso("Saia do Bizu: a janela fica por cima"); };
}

$("btnExemploBarra").onclick = () => {
  if (!Android || !Android.verExemploBarra) { aviso("Disponível no app do celular"); return; }
  if (!Android.verExemploBarra()) aviso("Ligue a leitura de tela para ver a barra");
};

// ===== Meta de corridas =====
/** Igual a Meta.progresso no Kotlin: corridas aceitas desde o início da meta + as que já tinha. */
function metaProgresso(hist, c) {
  if (!c.metaAtiva || !(c.metaTotal > 0)) return null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  let n = 0, nHoje = 0, custo = 0, custoHoje = 0;
  hist.forEach(x => {
    if (x.app === "manual" || x.ts < (c.metaInicio || 0) || x.status !== "aceita") return;
    if (c.metaApp !== "todas" && x.app !== c.metaApp) return;
    const h = x.ts >= hoje.getTime(), lu = x.valor - x.km * custoKm(c);
    n++; if (h) nHoje++;
    if (lu < 0) { custo -= lu; if (h) custoHoje -= lu; }
  });
  const feitas = (c.metaFeitas || 0) + n;
  return { feitas, total: c.metaTotal, faltam: Math.max(0, c.metaTotal - feitas), pct: Math.min(100, feitas / c.metaTotal * 100), nHoje, custo, custoHoje };
}
function cardMeta(p, c) {
  return `<div class="cab-card"><h3>${escH(c.metaNome || "Meta")}</h3></div>
    <div class="meta-num">${p.feitas} <small>de ${p.total} corridas</small></div>
    <div class="barra-meta${p.faltam === 0 ? " ok" : ""}" style="margin-top:10px" role="progressbar" aria-label="Meta de corridas" aria-valuenow="${Math.round(p.pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.pct}%"></i></div>
    <p class="desc">${p.faltam === 0 ? `<b class="t-BOA">Meta batida!</b>` : `Faltam <b>${p.faltam}</b>${p.nHoje ? ` · hoje você fez ${p.nHoje}` : ""}.`}</p>
    ${p.custo >= 0.5 ? `<p class="desc">As corridas que deram prejuízo custaram <b class="t-RUIM">${r0(p.custo)}</b> desde que você ligou a meta${p.custoHoje >= 0.5 ? ` (${r0(p.custoHoje)} hoje)` : ""}. É o preço de chegar lá.</p>` : ""}`;
}
function renderMetaProg() {
  $("metaCampos").style.display = crit.metaAtiva ? "" : "none";
  const p = metaProgresso(Store.getHistorico(), crit);
  $("metaProg").hidden = !p;
  if (p) $("metaProg").innerHTML = cardMeta(p, crit);
}

function carregarCriterios() {
  crit = Store.getCriterios();
  crit.tipoVeiculo = Veiculos.tipoDe(crit);
  CAMPOS_NUM.forEach(k => $(k).value = String(Math.round((+crit[k] || 0) * 100) / 100).replace(".", ","));
  CAMPOS_BOOL.forEach(k => $(k).checked = crit[k] !== false);
  if ($("appIfood")) $("appIfood").checked = Entregas.apps(crit).includes("ifood");
  $("metaNome").value = crit.metaNome || "";
  if (!crit.tarifasManuais || typeof crit.tarifasManuais !== "object") crit.tarifasManuais = {};
  marcarChips(); renderMetaProg();
  if (Android) temaDoApp(crit.temaCartao);
  $("f_km").carregar(); $("f_hora").carregar();
  marcarIcones(); renderResumoMes(); renderPrevCrit(); renderComoSoa(); renderAjustes(); window.marcarNivel?.(); window.marcarNivelCusto?.();
}

/** Custos e rotina: quanto cada km custa e quanto precisa faturar por dia. */
function renderResumoMes() {
  const c = crit, kmMes = c.kmPorDia * c.diasPorMes;
  const fixosKm = kmMes > 0 ? fixosMes(c) / kmMes : 0;
  const linha = (rot, v) => `<div class="l"><span>${rot}</span><b>${v}</b></div>`;
  $("resumoMes").innerHTML = `<h3>A conta do Bizu</h3>
    <div class="tiles t2">
      <div class="tile"><span>Custo por km</span><b>${brl(custoKm(c))}</b><small>o que cada km custa</small></div>
      <div class="tile"><span>Meta do dia</span><b>${brl(metaDiaria(c))}</b><small>pra cobrir os custos</small></div>
    </div>
    <div class="linhas">${linha(`${nomeComb(c)} por km`, brl(combKm(c)))}${linha("Custos fixos por km", brl(fixosKm))}${linha("Manutenção por km", brl(c.manutencaoPorKm))}${
      linha(`${nomeComb(c)} do dia`, brl(c.kmPorDia * combKm(c)))}${linha("Custos fixos do dia", brl(fixosDia(c)))}</div>
    <p class="desc">Esse custo por km entra no lucro de cada corrida e na meta do Início.</p>`;
}

/** Critérios: como uma oferta típica fica com as faixas atuais. */
const OFERTA_PREVIA = { valor: 14.9, kmBusca: 2.6, minBusca: 8, kmViagem: 7.4, minViagem: 16 };
function renderPrevCrit() {
  const o = OFERTA_PREVIA, a = avaliar(o, crit);
  const cor = { BOA: "verde", MEDIA: "amarela", RUIM: "vermelha" }[a.veredito];
  $("prevCrit").innerHTML = `<h3>Pré-visualização</h3>
    <div class="oferta-linha">${selo("uber")}<div class="meio"><b>${brl(o.valor)}</b> · ${dec(a.kmTotal, 1)} km · ${a.minTotal} min
      <small>${brl(a.porKm)}/km · ${brl(a.porHora).replace(/,\d\d$/, "")}/h</small></div><span class="pilula ${a.veredito}">${ROTULO[a.veredito]}</span></div>
    <p class="desc">Com esses critérios, uma oferta de ${brl(o.valor)} em ${dec(a.kmTotal, 0)} km fica ${cor}.</p>`;
}

/** Áudio: a frase que o Bizu falaria numa corrida boa de exemplo. */
function renderComoSoa() {
  const o = { valor: 22.4, kmBusca: 1.2, minBusca: 4, kmViagem: 8.9, minViagem: 19 };
  const a = avaliar(o, crit);
  $("comoSoa").textContent = crit.vozAtiva ? fraseVoz(a, o.valor, crit) : IOS ? "A voz está desligada. Só toca o som da notificação." : "A voz está desligada. Só toca o bipe" + (crit.somAtivo ? "." : ", e ele também está desligado.");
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
$("btnDiagLimpar").onclick = async () => {
  if (!(await confirmar("Apagar o diagnóstico?", { ok: "Apagar", perigo: true }))) return;
  Android.limparDiagnostico(); renderDiag(); aviso("Diagnóstico apagado");
};

// ===== Ajustes: menu com resumo de cada grupo =====
const ICONE = {
  ent: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M17.5 14v7M14 17.5h7"/>',
  veic: '<path d="M5 17h14M6 17v2M18 17v2M3 13l2-6h14l2 6v4H3z"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/>',
  rapido: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  cat: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  meta: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  indica: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  reg: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  ass: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>',
  crit: '<path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
  custos: '<path d="M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3S7.5 5.8 7.5 7.5c0 4.5 9 2.3 9 7 0 1.7-2 3-4.5 3s-4.5-1.3-4.5-3"/>',
  cartao: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  audio: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  dados: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 10h6M9 14h6M9 18h4"/>',
  recibos: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  perm: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
};
function mostrarSub(nome, semHistorico) {
  if (nome === "criterios") renderEspera();
  if (nome && !semHistorico) empilhar();
  $("ajHub").hidden = !!nome;
  document.querySelectorAll("#crit .sub").forEach(d => d.hidden = d.dataset.sub !== nome);
  document.body.dataset.sub = nome || "";
  if (nome === "dados") renderDiag();
  if (nome === "categorias") renderTarifas();
  if (nome === "meta") renderMetaProg();
  if (nome === "regioes") { bairrosCache = null; $("regBusca").value = ""; renderRegioes(); }
  window.scrollTo(0, 0);
}
document.querySelectorAll(".voltar-sub").forEach(b => b.onclick = () => voltarUm(() => mostrarSub(null, true)));
document.querySelectorAll(".voltar").forEach(b => b.onclick = () => voltarUm(() => abrir(b.dataset.ir)));

function renderEspera() {
  if (!$("esperaMin")) return;
  if (document.activeElement !== $("esperaMin")) $("esperaMin").value = dec(espera(crit), 0);
  const m = medirEspera(Store.getHistorico());
  $("esperaDesc").innerHTML = `O R$/hora conta esse tempo parado: R$ 25 numa corrida de 12 min dá <b>${brl(porHoraReal(25, 12, 1))}/h</b>, não R$ 125/h. `
    + (crit.esperaManual ? `Você mudou à mão${m != null ? ` (seu histórico mostra ${m} min)` : ""}. <button class="link" id="esperaAuto" type="button">Medir sozinho</button>`
      : m != null ? "Medido sozinho no seu histórico dos últimos 30 dias." : "Por enquanto um valor padrão; depois de 10 corridas em 2 dias o Bizu mede sozinho.");
  const b = $("esperaAuto"); if (b) b.onclick = () => { crit.esperaManual = false; atualizarEspera(); Store.setCriterios(crit); renderEspera(); mudou(true); };
}
$("esperaMin")?.addEventListener("change", () => {
  const v = Math.round(paraNum($("esperaMin").value)); crit.esperaMin = Math.min(60, Math.max(0, v)); crit.esperaManual = true;
  Store.setCriterios(crit); renderEspera(); mudou(true);
});
function renderAjustes() {
  renderEspera();
  const c = crit, A = window.bizuAssinatura;
  const fr = Veiculos.frota(c), veic = escH(fr.lista.find(v => v.id === fr.ativo).nome);
  $("ajHero").innerHTML = `<div class="hero on aj"><span class="eyebrow">${fr.lista.length > 1 ? "Rodando agora" : `Seu ${c.tipoVeiculo === "carro" ? "carro" : "veículo"} e suas contas`}</span>
    <h2>${veic}${c.veiculo !== "bicicleta" ? ` · ${brl(c.precoCombustivel)}/${unid(c)}` : ""}</h2>
    <div class="par"><div><span>Custo por km</span><b>${brl(custoKm(c))}</b></div><div><span>Meta do dia</span><b>≈ ${r0(metaDiaria(c))}</b></div></div></div>`;
  const itens = [];
  if (A) {
    const st = A.ler(), d = st.fim ? Math.max(0, Math.ceil((st.fim - Date.now()) / DIA_MS)) : 0;
    const resumo = { teste: `<em class="destaque">Teste grátis</em> · faltam ${d} ${d === 1 ? "dia" : "dias"}`, ativa: `<em class="destaque">Ativa</em> · ${st.plano === "anual" ? "Bizu anual" : "Bizu mensal"}`,
      cancelada: `Cancelada · acesso até ${new Date(st.fim).toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "")}`, falha: `<em class="alerta">Cobrança recusada</em> · atualize o pagamento`,
      vencida: `<em class="alerta">Teste terminou</em> · assine para continuar` }[st.estado] || `Teste grátis de ${window.Bizu?.conta?.()?.testeDias || 7} dias`;
    itens.push(["ass", "Minha assinatura", resumo, () => A.abrir(st.estado === "nenhuma" || !st.estado ? "oferta" : "minha")]);
  }
  const E = Entregas.entrega(c), temE = Entregas.temEntrega(c);
  itens.push(
    "Seu veículo e os apps",
    ["veic", "Meus veículos", fr.lista.length > 1 ? `<em class="destaque">${escH(fr.lista.find(v => v.id === fr.ativo).nome)}</em> · ${fr.lista.length} cadastrados` : `${veic} · cadastre outro e escolha qual vai rodar`, () => window.abrirVeiculos()],
    ["apps", "Meus apps", escH(Entregas.resumo(c)), () => window.abrirApps()],
    ["custos", "Custos e rotina", c.veiculo === "bicicleta" ? `fixos ${brl(c.custosFixos)}/${c.fixosPeriodo === "semana" ? "semana" : "mês"}` :
      `${brl(c.precoCombustivel)}/${unid(c)} · ${dec(c.consumoKmL, eletrico(c) ? 1 : 0)} km/${eletrico(c) ? "kWh" : "l"} · fixos ${brl(c.custosFixos).replace(/,00$/, "")}/${c.fixosPeriodo === "semana" ? "semana" : "mês"}`, () => mostrarSub("custos")],
    ["rapido", "Refazer as perguntas do começo", "Apps, veículos, custos e meta, uma de cada vez", () => abrirConfig()],
    "Corridas · Uber e 99",
    ["crit", "Critérios das corridas", `R$/km ${dec(c.kmRuim)}–${dec(c.kmBom)} · R$/h ${dec(c.horaRuim, 0)}–${dec(c.horaBom, 0)} · nota ${dec(c.notaMinima)}`, () => mostrarSub("criterios")],
    ["cat", "Categorias e tarifas", [...listaCat(c.categoriasUber), ...listaCat(c.categorias99).map(x => "99 " + x)].join(" · ") || "Nenhuma marcada", () => mostrarSub("categorias")],
    ["meta", "Meta de corridas", (() => { const p = metaProgresso(Store.getHistorico(), c);
      return p ? `<em class="destaque">${p.feitas} de ${p.total}</em> · ${escH(c.metaNome)}` : "Desligada"; })(), () => mostrarSub("meta")],
    ...(Android ? [["reg", "Regiões", (() => {
      const m = Object.values(c.regioes || {}).flatMap(x => Object.values(x || {}));
      const ev = m.filter(x => x === "evitar").length, pr = m.filter(x => x === "preferir").length;
      if (!c.regiaoAtiva) return "Desligado";
      const onde = { destino: "olha o destino", embarque: "olha o embarque", ambos: "olha destino e embarque" }[c.regiaoOnde] || "";
      return ev || pr ? `${ev ? `${ev} ${ev === 1 ? "evitada" : "evitadas"}` : ""}${ev && pr ? " · " : ""}${pr ? `${pr} ${pr === 1 ? "preferida" : "preferidas"}` : ""} · ${onde}` : "Nenhum bairro marcado";
    })(), () => mostrarSub("regioes")]] : []),
    ["msg", "Mensagens rápidas", "Textos prontos para o passageiro", () => abrir("msg")],
    IOS ? "Entregas · iFood e outros" : "Entregas · iFood",
    ["ent", "Critérios das entregas", `${temE ? "" : "<em class=\"alerta\">Marque um app de entrega em Meus apps</em> · "}mínimo ${brl(E.valorMin)} · R$/km ${dec(E.kmRuim)}–${dec(E.kmBom)} · até ${dec(E.maxPedidos, 0)} ${E.maxPedidos === 1 ? "pedido" : "pedidos"}`, () => window.abrirEntregas()],
    "Cartão e avisos · corridas e entregas",
    ["cartao", "Cartão", IOS ? `${c.tamanhoCartao === "compacto" ? "Compacto" : "Completo"} · ` + (Android && Android.janelaFlutuante && Android.janelaFlutuante() ? "janela flutuante ligada" : "aviso por notificação") : `${c.tamanhoCartao === "compacto" ? "Compacto" : "Completo"} · some em ${c.tempoCartao} segundos`, () => mostrarSub("cartao")],
    ["audio", "Áudio", c.vozAtiva ? `${c.somAtivo && !IOS ? "Som e voz ligados" : "Voz ligada"} · ${{ todas: "fala todas", boasMedias: "fala boas e médias", boas: "fala só as boas" }[c.vozFiltro]}` : c.somAtivo && !IOS ? "Só o bipe" : "Desligado", () => mostrarSub("audio")],
    "Conta e app",
    ...(window.Bizu?.indicacaoAtiva?.() ? [["indica", `Indique e ganhe ${window.Bizu.indicacaoValor()}`, "Ganhe em dinheiro por cada motorista que assinar", () => window.Bizu.abrirIndicacao()]] : []),
    ["dados", "Prints e diagnóstico", `${c.capturaAutomatica ? "Salvar print de cada oferta" : "Prints desligados"} · enviar diagnóstico`, () => mostrarSub("dados")],
  );
  if (A) {
    const st = A.ler(), prox = st.fim && (st.estado === "teste" || st.estado === "ativa") ? new Date(st.fim).toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "") : null;
    itens.push(["recibos", "Pagamentos e recibos", prox ? `Próxima cobrança em ${prox}` : "Nenhum pagamento ainda", () => A.abrir("recibos")]);
  }
  if (Android) {
    const p = passosSetup(), ok = p.filter(x => x.ok()).length, falta = p.find(x => !x.ok());
    itens.push(["perm", "Permissões", `<em class="${falta ? "alerta" : "destaque"}">${ok} de ${p.length} prontas</em>${falta ? ` · falta ${falta.titulo.toLowerCase().replace(/ \(xiaomi\)/, "")}` : ""}`, () => abrir("setup")]);
  }
  // Itens em grupos: uma string abre um grupo novo (Corridas, Entregas...), cada grupo vira um card.
  let html = "", aberto = false;
  itens.forEach((it, i) => {
    if (typeof it === "string") { html += `${aberto ? "</div>" : ""}<h4 class="aj-grupo">${it}</h4><div class="card menu">`; aberto = true; return; }
    if (!aberto) { html += `<div class="card menu">`; aberto = true; }
    const [ic, t, r] = it;
    html += `<button class="item" data-i="${i}">
    <span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONE[ic]}</svg></span>
    <span class="txt"><b>${t}</b><small>${r}</small></span><em aria-hidden="true">›</em></button>`;
  });
  $("ajMenu").innerHTML = html + (aberto ? "</div>" : "");
  $("ajMenu").querySelectorAll(".item").forEach(b => b.onclick = () => itens[+b.dataset.i][3]());
}

$("btnAcess").onclick = () => Android ? abrir("setup")
  : avisoCaixa("Isso só funciona dentro do app Android instalado.");

// ===== Histórico =====
let abaHist = "todas", periodoHist = "hoje";
function selecionar(grupo, aoMudar) {
  $(grupo).querySelectorAll("button").forEach(b => b.onclick = () => {
    $(grupo).querySelectorAll("button").forEach(x => x.classList.toggle("sel", x === b));
    aoMudar(b.dataset.v); limiteHist = 10; renderHistorico();
  });
}
selecionar("abasHist", v => abaHist = v);
selecionar("periodoHist", v => periodoHist = v);

function noPeriodo(ts) {
  if (periodoHist === "tudo") return true;
  if (periodoHist === "hoje") return new Date(ts).toDateString() === new Date().toDateString();
  return ts >= Date.now() - (+periodoHist) * 86400000;
}

/** A aba do histórico vale para a página toda (resumo, "rende mais" e lista). Recusadas inclui "foi para outro". */
const naAba = x => abaHist === "todas" || x.status === abaHist || (abaHist === "recusada" && x.status === "perdida");

/** Resumo do período, da aba escolhida: quantas, a cor delas e o dinheiro. */
function renderResumoHist(doPeriodo) {
  const todas = doPeriodo.filter(x => x.app !== "manual");
  const ofertas = todas.filter(naAba);
  const aceitas = ofertas.filter(x => x.status === "aceita");
  const conta = (l, v) => l.filter(x => x.veredito === v).length;
  const boas = conta(ofertas, "BOA"), medias = conta(ofertas, "MEDIA"), ruins = conta(ofertas, "RUIM");
  const boasA = conta(aceitas, "BOA"), ruinsA = conta(aceitas, "RUIM"), boasT = conta(todas, "BOA");
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const pctDe = (n, t) => t ? Math.round(n / t * 100) : 0;
  const somaDe = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  const ck = custoKm(crit);
  const fat = somaDe(aceitas, "valor"), kmA = somaDe(aceitas, "km"), minA = somaDe(aceitas, "min"), lucro = fat - kmA * ck;
  const n = ofertas.length;
  let texto, alerta = false, titulo, dir, dinheiro = "";
  if (abaHist === "todas" || abaHist === "aceita") {
    titulo = abaHist === "todas" ? "Ofertas lidas" : "Corridas aceitas";
    dir = abaHist === "todas" ? `<span>Aceitou</span><b>${aceitas.length} <small>(${pctDe(aceitas.length, n)}%)</small></b>`
      : `<span>Das ofertas</span><b>${pctDe(n, todas.length)}%</b>`;
    if (aceitas.length) dinheiro = `<div class="fat"><span>Faturou <b>${brl(fat)}</b></span><span>Lucro estimado <b class="${lucro >= 0 ? "t-BOA" : "t-RUIM"}">${brl(lucro)}</b></span></div>
      <div class="fat"><span>Média <b>${brl(kmA ? fat / kmA : 0)}/km</b></span><span><b>${brl(porHoraReal(fat, minA, aceitas.length))}/h</b> · ${dec(kmA, 0)} km</span></div>`;
    if (!n) texto = abaHist === "todas" ? "Nenhuma oferta lida nesse período ainda." : "Nenhuma corrida aceita nesse período.";
    else if (!aceitas.length) texto = "Você ainda não aceitou nenhuma corrida nesse período.";
    else if (ruinsA) { alerta = true; texto = `Você aceitou ${plural(ruinsA, "corrida ruim", "corridas ruins")}. Confira o cartão antes de aceitar.`; }
    else if (boasT && boasA === boasT) texto = `Você aceitou ${boasT === 1 ? "a corrida boa" : `as ${boasT} corridas boas`} e nenhuma ruim. Ótimo!`;
    else if (boasA) texto = `Você aceitou ${boasA} de ${plural(boasT, "corrida boa", "corridas boas")} e nenhuma ruim.`;
    else texto = `Você aceitou ${plural(aceitas.length, "corrida média", "corridas médias")} e nenhuma ruim.`;
  } else if (abaHist === "cancelada") {
    titulo = "Canceladas"; dir = `<span>Das aceitas</span><b>${pctDe(n, n + todas.filter(x => x.status === "aceita").length)}%</b>`;
    if (n) dinheiro = `<div class="fat"><span>Valor das canceladas <b>${brl(somaDe(ofertas, "valor"))}</b></span><span>Fora do lucro</span></div>`;
    texto = n ? `${plural(n, "corrida cancelada", "corridas canceladas")} depois do aceite. Não ${n === 1 ? "entra" : "entram"} no faturamento nem no lucro.`
      : "Nenhuma corrida cancelada nesse período.";
  } else {
    titulo = "Recusadas"; dir = `<span>Das ofertas</span><b>${pctDe(n, todas.length)}%</b>`;
    const evitou = ofertas.filter(x => x.veredito === "RUIM").reduce((s, x) => s + Math.max(0, x.km * ck - x.valor), 0);
    if (n) dinheiro = `<div class="fat"><span>Somavam <b>${brl(somaDe(ofertas, "valor"))}</b></span>${evitou >= 0.5 ? `<span>Prejuízo evitado <b class="t-BOA">${brl(evitou)}</b></span>` : ""}</div>`;
    texto = !n ? "Nenhuma oferta recusada nesse período." : ruins ? `Você deixou passar ${plural(ruins, "oferta ruim", "ofertas ruins")}. Boa!`
      : `Você recusou ${plural(n, "oferta", "ofertas")}, nenhuma ruim.`;
  }
  if (n && podeMarcar()) texto += " Alguma errada? Toque na etiqueta da corrida para corrigir.";
  const largura = v => n ? v / n * 100 : 0;
  $("resumoHist").innerHTML = `
    <div class="res-topo"><div><span>${titulo}</span><b>${n}</b></div><div class="dir">${dir}</div></div>
    <div class="dist">${[["BOA", boas], ["MEDIA", medias], ["RUIM", ruins]].map(([v, q]) => q ? `<i class="${v}" style="flex:${largura(q)}"></i>` : "").join("") || '<i class="vazia"></i>'}</div>
    <div class="dist-leg"><span><i class="BOA"></i>${plural(boas, "boa", "boas")}</span><span><i class="MEDIA"></i>${plural(medias, "média", "médias")}</span><span><i class="RUIM"></i>${plural(ruins, "ruim", "ruins")}</span></div>
    ${dinheiro}
    ${fala(texto, alerta)}`;
}

/** "Onde e quando rende mais": R$/km das ofertas dos últimos 30 dias por faixa de horário e por bairro de embarque.
 *  Tudo calculado no celular, com o histórico do próprio motorista. */
const FAIXAS = [[0, 6, "Madrugada"], [6, 10, "Manhã"], [10, 14, "Meio do dia"], [14, 18, "Tarde"], [18, 22, "Noite"], [22, 24, "Fim da noite"]];
function renderRendeMais() {
  // Segue sempre a aba e o período escolhidos (como o resto da página)
  const el = $("rendeMais"), nomePer = periodoHist === "hoje" ? "hoje" : periodoHist === "tudo" ? "todo o histórico" : `últimos ${periodoHist} dias`;
  const of = Store.getHistorico().filter(x => x.app !== "manual" && noPeriodo(x.ts) && naAba(x) && x.km > 0 && (x.oferta || x.valor) > 0);
  const poucas = () => { el.hidden = false; el.innerHTML = `<div class="cab-card"><h3>Onde e quando rende mais</h3><span class="sub-cab">${nomePer}</span></div>
    <p class="desc">${of.length ? `Só ${of.length} ${of.length === 1 ? "oferta" : "ofertas"} nesse filtro` : "Nenhuma oferta nesse filtro"}: pouco para comparar horários e bairros. ${periodoHist === "tudo" ? "" : "Escolha um período maior."}</p>`; };
  if (of.length < 10) { poucas(); return; }
  const grupo = chave => {
    const m = new Map();
    of.forEach(x => { const k = chave(x); if (!k) return; const g = m.get(k) || { v: 0, km: 0, n: 0, boas: 0 };
      g.v += x.oferta || x.valor; g.km += x.km; g.n++; if (x.veredito === "BOA") g.boas++; m.set(k, g); });
    return [...m].map(([k, g]) => ({ k, n: g.n, porKm: g.v / g.km, boas: Math.round(g.boas / g.n * 100) }));
  };
  const faixas = grupo(x => { const h = new Date(x.ts).getHours(); return (FAIXAS.find(f => h >= f[0] && h < f[1]) || [])[2]; })
    .filter(f => f.n >= 3).sort((a, b) => FAIXAS.findIndex(f => f[2] === a.k) - FAIXAS.findIndex(f => f[2] === b.k));
  const bairros = grupo(x => x.bairroEmbarque).filter(b => b.n >= 3).sort((a, b) => b.porKm - a.porKm);
  if (!faixas.length && !bairros.length) { poucas(); return; }
  const melhorF = faixas.reduce((m, f) => !m || f.porKm > m.porKm ? f : m, null);
  const max = Math.max(...faixas.map(f => f.porKm), 0.01);
  const linha = (rot, f, destaque) => `<div class="rm-l${destaque ? " top" : ""}"><span>${escH(rot)}</span><i><b style="width:${f.porKm / max * 100}%"></b></i><em>${brl(f.porKm)}<small>/km</small></em></div>`;
  el.hidden = false;
  el.innerHTML = `<div class="cab-card"><h3>Onde e quando rende mais</h3><span class="sub-cab">${nomePer} · ${of.length} ${{ todas: "ofertas", aceita: "aceitas", cancelada: "canceladas", recusada: "recusadas" }[abaHist]}</span></div>
    ${faixas.length ? `<p class="desc">${melhorF ? `Suas melhores ofertas vêm de <b>${escH(melhorF.k.toLowerCase())}</b>: ${brl(melhorF.porKm)}/km em média, ${melhorF.boas}% boas.` : ""}</p>
      <div class="rm">${faixas.map(f => linha(f.k, f, f === melhorF)).join("")}</div>` : ""}
    ${bairros.length ? `<h4 class="rm-t">Embarques que pagam melhor</h4><div class="rm">${bairros.slice(0, 3).map((b, i) => linha(b.k, { porKm: b.porKm }, i === 0)).join("")}</div>
      ${bairros.length > 3 ? `<p class="desc">Pagam menos: ${bairros.slice(3).slice(-2).reverse().map(b => `${escH(b.k)} (${brl(b.porKm)}/km)`).join(", ")}.</p>` : ""}` : ""}
    <p class="desc" style="margin-top:6px">Média do valor oferecido por km. Quanto mais você roda com o Bizu ligado, mais certeiro fica.</p>`;
}

/** Aceita / não aceita; "Aguardando" só nos primeiros segundos. Ofertas antigas (sem essa informação) ficam sem nada. */
const podeMarcar = () => !!(Android && Android.marcarDesfecho);
function chipStatus(x) {
  const c = chipStatusTexto(x);
  if (x.app === "manual" || !podeMarcar()) return c;
  return `<button class="marcar" data-ts="${x.ts}" data-st="${x.status || ""}" aria-label="Trocar entre aceita, cancelada e não aceita">${c || '<span class="st">marcar</span>'}</button>`;
}
function chipStatusTexto(x) {
  if (x.app === "manual") return `<span class="st">simulada</span>`;
  if (x.status === "aceita") return `<span class="st ok">✓ aceita</span>`;
  if (x.status === "recusada") return `<span class="st">não aceita</span>`;
  if (x.status === "interesse") return `<span class="st">${Date.now() - x.ts < 300000 ? "esperando a Uber" : "tenho interesse"}</span>`;
  if (x.status === "perdida") return `<span class="st">foi para outro</span>`;
  if (x.status === "cancelada") return `<span class="st">cancelada</span>`;
  return Date.now() - x.ts < 60000 ? `<span class="st">aguardando</span>` : "";
}

function renderHistorico() {
  const doPeriodo = Store.getHistorico().filter(x => noPeriodo(x.ts));
  const h = doPeriodo.filter(naAba).reverse();
  renderResumoHist(doPeriodo);
  renderRendeMais();
  $("histVazio").style.display = h.length ? "none" : "block";
  $("histVazioTxt").textContent = { todas: "Nenhuma oferta nesse período.", aceita: "Nenhuma corrida aceita nesse período.",
    cancelada: "Nenhuma corrida cancelada nesse período.", recusada: "Nenhuma oferta recusada nesse período." }[abaHist];
  $("btnExportar").style.display = h.length ? "" : "none";
  const comPrint = capturas();
  $("listaHist").innerHTML = h.slice(0, limiteHist).map(x => cartaoHist(x, comPrint)).join("");
  const resto = h.length - limiteHist;
  $("btnMaisHist").hidden = resto <= 0;
  $("btnMaisHist").textContent = `Ver mais ${Math.min(resto, 20)} ${resto === 1 ? "oferta" : "ofertas"}`;
}
let limiteHist = 10;
$("btnMaisHist").onclick = () => { limiteHist += 20; renderHistorico(); };

const capturas = () => new Set(Android ? Android.listaCapturas().split(",").filter(Boolean) : []);

/** Linha de uma oferta no histórico: faixa da cor, app, valor, números, hora e situação. */
function cartaoHist(x, comPrint) {
  const d = new Date(x.ts), hoje = d.toDateString() === new Date().toDateString();
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const quando = hoje ? hora : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "") + " · " + hora;
  const porKm = x.km ? x.valor / x.km : 0;
  const print = comPrint.has(String(x.ts)) ? `<button class="print" data-ts="${x.ts}" aria-label="Ver o print desta oferta">${ico("camera")} print</button>` : "";
  return `<div class="oferta ${x.veredito || ""}">
    ${selo(x.app)}
    <div class="meio"><b>${brl(x.valor)}</b>${x.oferta && Math.abs(x.oferta - x.valor) >= 0.01 ? `<small>oferta ${brl(x.oferta)} · a Uber pagou ${brl(x.valor)}</small>` : ""}<small>${x.categoria ? escH(x.categoria) + " · " : ""}${dec(x.km, 1)} km${x.min ? ` · ${x.min} min` : ""} · ${brl(porKm)}/km</small><small>${quando}</small></div>
    <div class="fim">${x.veredito ? `<span class="pilula ${x.veredito}">${ROTULO[x.veredito]}</span>` : ""}${chipStatus(x)}${print}</div>
  </div>`;
}

// ===== Início =====
/** Horas na rua de uma lista de ofertas: em cada dia, do primeiro aviso até o fim da última corrida
 *  (aviso + duração da corrida aceita). Usado no Relatório e no "Vale a pena rodar?", para baterem. */
function horasNaRua(lista) {
  const porDia = new Map();
  lista.forEach(x => { const k = new Date(x.ts).toDateString(), fim = x.ts + (x.status === "aceita" ? (+x.min || 0) * 60000 : 0);
    const d = porDia.get(k) || { ini: x.ts, fim }; d.ini = Math.min(d.ini, x.ts); d.fim = Math.max(d.fim, fim); porDia.set(k, d); });
  return { dias: porDia.size, horas: [...porDia.values()].reduce((s, d) => s + Math.max(0.25, (d.fim - d.ini) / 3600000), 0) };
}
const lucroDe = (l, c) => l.reduce((s, x) => s + x.valor - x.km * custoKm(c), 0);
const r0 = v => { const n = Math.round(v); return (n < 0 ? "−" : "") + "R$ " + Math.abs(n).toLocaleString("pt-BR"); };
const DIA_MS = 86400000;
function haQuanto(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "agora"; if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60); return h < 24 ? `há ${h} h` : new Date(ts).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}
let diasAtras = 0; // 0 = hoje/turno; 1 = ontem...
document.addEventListener("click", e => {
  const b = e.target.closest("#metaDia [data-dia]");
  if (!b || b.disabled) return;
  diasAtras = Math.max(0, Math.min(30, diasAtras + +b.dataset.dia)); renderInicio();
});
function renderInicio() {
  renderConexao();
  atualizarEspera();
  try { window.renderEstudo?.(); } catch {}
  // Óleo e revisão perto ou atrasados (aba Carro)
  const ac = window.alertasCarro?.() || [];
  $("alertaCarro").hidden = !ac.length;
  $("alertaCarro").innerHTML = ac.map(i => `${ico("chave")}<span><b>${i.nome}</b> ${i.faltam <= 0 ? `atrasada uns ${Math.round(-i.faltam).toLocaleString("pt-BR")} km` : `em uns ${Math.round(i.faltam).toLocaleString("pt-BR")} km`}</span>`).map(l => `<div class="ac-l">${l}</div>`).join("");
  const c = crit, web = !Android;
  const historico = Store.getHistorico();
  // "Hoje" = o turno: quem roda de noite não perde as corridas de antes da meia-noite.
  // O turno começa na oferta depois da última pausa de 4 h (no máximo 18 h atrás).
  const reais = historico.filter(x => x.app !== "manual").sort((p, q) => p.ts - q.ts);
  const meiaNoite = new Date().setHours(0, 0, 0, 0);
  let inicio = inicioTurno(reais);
  let turno = inicio < meiaNoite, fim = Infinity;
  if (diasAtras > 0) { // dia anterior escolhido nas setas: o dia do calendário inteiro
    const d = new Date(meiaNoite); d.setDate(d.getDate() - diasAtras);
    inicio = d.getTime(); d.setDate(d.getDate() + 1); fim = d.getTime(); turno = false;
  }
  const ofertas = reais.filter(x => x.ts >= inicio && x.ts < fim);
  const aceitas = ofertas.filter(x => x.status === "aceita");
  const soma = (l, k) => l.reduce((s, x) => s + x[k], 0);
  const fat = soma(aceitas, "valor"), kmA = soma(aceitas, "km"), minA = soma(aceitas, "min");
  const custos = kmA * custoKm(c), lucro = fat - custos;
  if (diasAtras === 0 && aceitas.length >= 5 && lucro > 0) pedirAvaliacao();
  const base = aceitas.length ? aceitas : ofertas; // médias: das aceitas; sem aceitas, das ofertas
  const vB = soma(base, "valor"), kmB = soma(base, "km"), minB = soma(base, "min");
  ["metaDia", "numeros", "corridas", "semana", "porApp", "poupou"].forEach(id => $(id).hidden = web);
  const pm = web ? null : metaProgresso(historico, c);
  $("metaCorridas").hidden = !pm;
  if (pm) $("metaCorridas").innerHTML = cardMeta(pm, c);
  if (web) return;

  // Corridas: última oferta e melhor do dia (toque na última mostra o print, se tiver)
  const pil = v => v ? `<span class="pilula ${v}">${ROTULO[v]}</span>` : "";
  const appC = app => `<span class="app-c ${app === "ifood" ? "ifood" : app === "99" ? "n99" : "uber"}">${app === "99" ? "99" : app === "ifood" ? "iFood" : "Uber"}</span>`;
  const ultima = ofertas[ofertas.length - 1] || historico.filter(x => x.app !== "manual").pop();
  if (ultima) {
    const lu = ultima.valor - ultima.km * custoKm(c), temPrint = capturas().has(String(ultima.ts));
    const tag = temPrint ? "button" : "div";
    $("ultimaOferta").innerHTML = `<div class="co-cab"><span>Última oferta · ${haQuanto(ultima.ts)}</span>${pil(ultima.veredito)}</div>
      <${tag} class="co-linha${temPrint ? " print" : ""}" ${temPrint ? `type="button" data-ts="${ultima.ts}" aria-label="Ver o print da última oferta"` : ""}>
      ${appC(ultima.app)}<span class="meio"><b>${brl(ultima.valor)}</b><small>${dec(ultima.km, 1)} km${ultima.min ? ` · ${ultima.min} min` : ""}${temPrint ? " · ver print" : ""}</small></span>
      <span class="fim"><small>Lucro</small><b class="nw">${menos(lu)}</b></span></${tag}>`;
  } else $("ultimaOferta").innerHTML = "";

  // Hoje: lucro, meta e números
  const meta = metaDiaria(c), pct = meta > 0 ? Math.min(100, fat / meta * 100) : 0, falta = meta - fat;
  const ml = +c.metaLucroDia || 0, pctL = ml > 0 ? Math.min(100, Math.max(0, lucro) / ml * 100) : 0, faltaL = ml - lucro;
  const dataHoje = new Date(diasAtras ? inicio : Date.now()).toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const tile = (ic, rot, v, sub) => `<div class="card num"><div class="num-cab"><span class="num-ic">${svg(ic)}</span><span>${rot}</span></div><b>${v}</b><small>${sub}</small></div>`;
  $("metaDia").innerHTML = `
    <div class="lc-topo"><span>${diasAtras === 1 ? "Lucro de ontem" : diasAtras ? "Lucro do dia" : turno ? "Lucro do turno" : "Lucro de hoje"}</span>
      <div class="nav-dia"><button type="button" data-dia="1" aria-label="Dia anterior"${diasAtras >= 30 ? " disabled" : ""}>‹</button>
      <span class="data">${turno && !diasAtras ? "desde " + new Date(inicio).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : dataHoje}</span>
      <button type="button" data-dia="-1" aria-label="Dia seguinte"${diasAtras ? "" : " disabled"}>›</button></div></div>
    <b class="lc-valor${lucro < 0 ? " neg" : ""}">${r0(lucro)}</b>
    <div class="lc-par"><div><span>Ganho bruto</span><b>${r0(fat)}</b></div><div><span>Custo das corridas</span><b>${r0(custos)}</b></div></div>
    <div class="lc-meta"><span>Pagar o dia · ${Math.round(pct)}%</span><b>${r0(fat)} de ${r0(meta)}</b></div>
    <div class="barra-meta${falta <= 0 ? " ok" : ""}" role="progressbar" aria-label="Quanto do custo do dia já foi pago" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    <p class="lc-rod">${falta <= 0 ? `<b>Dia pago!</b> Passou ${r0(-falta)} do custo do dia.` : `Seu dia custa ${r0(meta)}: ${r0(fixosDia(c))} do carro (parcela, seguro…) + ${r0(rodagemDia(c))} de ${eletrico(c) ? "energia" : "combustível"} e manutenção pra ${dec(c.kmPorDia, 0)} km. Faltam ${r0(falta)} de ganho pra pagar.`}</p>
    ${ml > 0 ? `<div class="lc-meta"><span>Sua meta de lucro · ${Math.round(pctL)}%</span><b>${r0(Math.max(0, lucro))} de ${r0(ml)}</b></div>
    <div class="barra-meta${faltaL <= 0 ? " ok" : ""}" role="progressbar" aria-label="Meta de lucro do dia" aria-valuenow="${Math.round(pctL)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pctL}%"></i></div>
    <p class="lc-rod">${faltaL <= 0 ? `<b>Meta de lucro batida!</b>` : `Faltam ${r0(faltaL)} de lucro pra sua meta.`}</p>` : ""}`;
  $("numeros").innerHTML = `<div class="sec-cab"><h2>${turno && !diasAtras ? "Seu turno" : "Seu dia"} em números</h2></div>
    <div class="nums-g">
      ${tile('<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>', "Aceitas", `${aceitas.length} de ${ofertas.length}`, `${ofertas.length ? Math.round(aceitas.length / ofertas.length * 100) : 0}% das ofertas`)}
      ${tile('<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6"/>', "R$ por km", kmB ? dec(vB / kmB) : "—", aceitas.length ? "média das aceitas" : "média das ofertas")}
      ${tile('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', "R$ por hora", minB ? dec(porHoraReal(vB, minB, base.length, c), 0) : "—", `com ${dec(espera(c), 0)} min de espera entre corridas`)}
      ${tile('<path d="M5 17h14v-4.5L17.5 8a2 2 0 0 0-1.9-1.4H8.4A2 2 0 0 0 6.5 8L5 12.5z"/><circle cx="8.5" cy="17" r="1.6"/><circle cx="15.5" cy="17" r="1.6"/>', "km rodados", `${dec(kmA, 0)} km`, `custo de ${r0(custos)}`)}
    </div>${aceitas.length && !diasAtras ? `<button class="link conferir" id="btnConferir" type="button">Conferir com os ganhos da Uber e da 99 ›</button>` : ""}`;
  $("btnConferir") && ($("btnConferir").onclick = () => { abrir("rel"); setTimeout(() => $("relConf")?.scrollIntoView({ block: "start" }), 80); });

  // Lucro dos últimos 7 dias (corridas aceitas)
  const dias = [...Array(7)].map((_, i) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - i));
    const doDia = historico.filter(x => x.status === "aceita" && x.ts >= d.getTime() && x.ts < d.getTime() + DIA_MS);
    return { rot: i === 6 ? "hoje" : d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", ""), v: lucroDe(doDia, c), n: doDia.length };
  });
  const total = dias.reduce((s, d) => s + d.v, 0), media = total / 7, max = Math.max(1, ...dias.map(d => d.v));
  const melhorDia = dias.reduce((m, d, i) => d.v > dias[m].v ? i : m, 0);
  $("semana").innerHTML = `<div class="sec-cab"><h2>Últimos 7 dias</h2><span>${r0(total)}</span></div><div class="card">` + (dias.some(d => d.n)
    ? `<div class="grafico" role="img" aria-label="Lucro por dia: ${dias.map(d => `${d.rot} ${r0(d.v)}`).join(", ")}">
        ${dias.map((d, i) => `<div class="col${i === 6 ? " hoje" : ""}"><span>${Math.round(d.v)}</span><i style="height:${Math.max(0, d.v) / max * 100}%"></i><small>${d.rot}</small></div>`).join("")}
      </div>
      <p class="graf-leg">Média de ${r0(media)} por dia${dias[melhorDia].v > 0 ? ` · melhor dia: ${dias[melhorDia].rot}` : ""}</p>`
    : `<p class="desc">Quando você aceitar corridas, o lucro de cada dia aparece aqui.</p>`) + `</div>`;

  // Por app hoje (iFood entra quando tem oferta dele)
  const apps = [["uber", c.appUber], ["99", c.app99], ["ifood", ofertas.some(x => x.app === "ifood")]].filter(([, on]) => on).map(([app]) => {
    const of = ofertas.filter(x => x.app === app), ac = of.filter(x => x.status === "aceita"), b = ac.length ? ac : of;
    const km = soma(b, "km");
    return { app, of: of.length, ac: ac.length, porKm: km ? soma(b, "valor") / km : 0 };
  });
  const ambos = apps.length >= 2 && apps.every(a => a.porKm > 0) && new Set(apps.map(a => a.porKm)).size === apps.length;
  const lider = ambos ? apps.reduce((m, a) => a.porKm > m.porKm ? a : m).app : null;
  $("porApp").hidden = !ofertas.length;
  $("porApp").innerHTML = `<div class="sec-cab"><h2>${apps.map(a => ({ uber: "Uber", "99": "99", ifood: "iFood" })[a.app]).join(apps.length > 2 ? ", " : " e ").replace(/, ([^,]*)$/, " e $1")} ${diasAtras === 1 ? "ontem" : diasAtras ? "no dia" : "hoje"}</h2><span>barra = aceitas</span></div><div class="card">` + apps.map(a => `
    <div class="app-l">${appC(a.app)}<span class="info">${a.of} ${a.of === 1 ? "oferta" : "ofertas"} · ${a.ac} ${a.ac === 1 ? "aceita" : "aceitas"}${a.app === lider ? " · <b>rende mais</b>" : ""}</span>
      <b>${a.porKm ? brl(a.porKm) : "—"}<small>/km</small></b></div>
    <div class="barra-app"><i style="width:${a.of ? a.ac / a.of * 100 : 0}%"></i></div>`).join("") + `</div>`;

  // Melhor corrida de hoje (das aceitas, a de maior lucro)
  const melhor = aceitas.reduce((m, x) => !m || x.valor - x.km * custoKm(c) > m.valor - m.km * custoKm(c) ? x : m, null);
  if (melhor) {
    const lm = melhor.valor - melhor.km * custoKm(c);
    $("melhor").innerHTML = `<div class="co-cab"><span>Melhor ${diasAtras === 1 ? "de ontem" : diasAtras ? "do dia" : "de hoje"}</span>${pil(melhor.veredito)}</div>
      <div class="co-linha">${appC(melhor.app)}<span class="meio"><b>${brl(melhor.valor)}</b><small>${brl(melhor.km ? melhor.valor / melhor.km : 0)}/km · ${melhor.valor ? Math.round(lm / melhor.valor * 100) : 0}%</small></span>
      <span class="fim"><small>Lucro</small><b class="nw">${menos(lm)}</b></span></div>`;
  } else $("melhor").innerHTML = "";
  $("corridas").hidden = !ultima && !melhor;

  // O que o Bizu poupou: corridas vermelhas que o motorista deixou passar
  const ruins = ofertas.filter(x => x.veredito === "RUIM" && x.status !== "aceita");
  if (ruins.length) {
    const kmR = soma(ruins, "km"), vR = soma(ruins, "valor");
    const prej = ruins.reduce((s, x) => s + Math.max(0, x.km * custoKm(c) - x.valor), 0);
    const quando = diasAtras === 1 ? "ontem" : diasAtras ? "no dia" : turno ? "no turno" : "hoje";
    $("poupou").innerHTML = `<div class="card melhor"><span class="ico-c verde">${ico("escudo")}</span>
      <div class="meio"><span class="eyebrow">O Bizu te poupou ${quando}</span>
        <b>${prej >= 1 ? `${r0(prej)} de prejuízo` : `${dec(kmR, 0)} km mal pagos`}</b>
        <small>Você deixou passar ${ruins.length} ${ruins.length === 1 ? "corrida vermelha" : "corridas vermelhas"}: ${dec(kmR, 0)} km pagando ${brl(kmR ? vR / kmR : 0)}/km em média.</small></div></div>`;
  } else $("poupou").innerHTML = "";

  // Medidor de valor: prejuízo evitado no mês e desde o começo (ofertas vermelhas que não foram aceitas)
  const mesIni = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const evitado = l => l.reduce((s, x) => s + (x.veredito === "RUIM" && x.status !== "aceita" && x.status !== "cancelada"
    ? Math.max(0, x.km * custoKm(c) - (x.oferta || x.valor)) : 0), 0);
  const noMes = evitado(reais.filter(x => x.ts >= mesIni)), desdeInicio = evitado(reais);
  $("medidor").hidden = desdeInicio < 1;
  $("medidor").innerHTML = desdeInicio < 1 ? "" : `<div class="card melhor medidor"><span class="ico-c verde">${ico("escudo")}</span>
    <div class="meio"><span class="eyebrow">Este mês</span><b>O Bizu te livrou de ${r0(noMes)} em corridas no prejuízo</b>
      <small>Desde que você começou: <b>${r0(desdeInicio)}</b>. Conta estimada com o seu custo por km.</small></div></div>`;
  if (reais.length && window.Bizu && Bizu.marcarAtivacao) Bizu.marcarAtivacao();   // 1ª oferta lida (números do parceiro)
}

/** Cartão de conexão: lendo, pausado, desligado ou travado, e o botão que resolve. */
function renderConexao() {
  const el = $("conexao");
  $("soLeInicio").hidden = false; $("checkHome").innerHTML = "";
  if (!Android) {
    el.innerHTML = `<div class="hero web"><span class="eyebrow">Modo calculadora</span><h2>O palpite certo antes de aceitar</h2>
      <p>Calcule em segundos se a chamada dá lucro ou é furada. No navegador o app não lê as ofertas: para ler a Uber, o 99 e o iFood sozinho, use o app Android.</p></div>`;
    return;
  }
  const estado = Android.estadoServico(), pausado = estado === "on" && Android.pausado && Android.pausado();
  const apps = [["Uber", crit.appUber], ["99", crit.app99], ["iFood", !IOS && Entregas.apps().includes("ifood")]].filter(([, on]) => on).map(([a]) => a).join(", ").replace(/, ([^,]*)$/, " e $1");
  const icPausa = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="5" width="3.2" height="14" rx="1"/><rect x="13.8" y="5" width="3.2" height="14" rx="1"/></svg>';
  const icPlay = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  if (estado === "on") {
    $("soLeInicio").hidden = true;
    el.innerHTML = pausado
      ? `<div class="barra-status pausa"><span class="pulso" aria-hidden="true"></span><span class="txt"><b>Leitura pausada</b><small>Sem cartão e sem voz até você continuar (ou até amanhã).</small></span><button class="pausar" id="btnPausa">${icPlay}Continuar</button></div>`
      : `<div class="barra-status on"><span class="pulso" aria-hidden="true"></span><span class="txt"><b>Lendo ofertas</b>${apps ? `<small>${apps}</small>` : ""}</span><button class="pausar" id="btnPausa">${icPausa}Pausar</button></div>` +
        (Android.bateriaLiberada() ? "" : `<button class="dica" id="dicaBateria">${ico("bateria")}<span><b>Libere a bateria</b> para o celular não desligar o leitor no meio do dia.</span></button>`) +
        (porGravacao() && !Android.podeSobrepor() ? `<button class="dica" id="dicaSobrepor">${ico("alerta")}<span><b>O cartão não está aparecendo.</b> Toque e permita mostrar por cima da Uber e da 99.</span></button>` : "") +
        (feitos.custos ? "" : `<button class="dica roxa" id="dicaCustos">${ico("info")}<span><b>Responda 5 perguntas</b> sobre o seu carro para o lucro sair certo. Leva 1 minuto.</span></button>`);
    $("btnPausa").onclick = () => { Android.pausar(!pausado); aviso(pausado ? "Voltei a ler as ofertas" : "Pausado até você continuar"); renderConexao(); atualizarStatus(); };
  } else {
    const travado = estado === "travado";
    el.innerHTML = `<div class="hero escuro"><span class="eyebrow">${travado ? "A leitura travou" : "Preciso da sua ajuda"}</span>
      <h2>${travado ? "Levei um susto! Me religa?" : "Estou dormindo. Ligue a leitura!"}</h2>
      <p>${travado ? "Isso acontece às vezes depois de atualizar. Desligue e ligue o Bizu em Acessibilidade." : IOS ? "Toque em Ligar leitura e depois em Iniciar transmissão. Sem ela eu não vejo as ofertas da Uber e do 99." : "Sem ela eu não vejo as ofertas da Uber, do 99 e do iFood."}</p>
      <div class="hero-acoes"><button class="acao" id="btnLigar">${travado ? "Religar leitura" : "Ligar leitura"}</button></div></div>`;
    $("btnLigar").onclick = () => mostrarGuia(travado);
    renderCheckHome();
  }
  $("dicaBateria") && ($("dicaBateria").onclick = () => Android.liberarBateria());
  $("dicaSobrepor") && ($("dicaSobrepor").onclick = () => Android.abrirSobreposicao());
  $("dicaCustos") && ($("dicaCustos").onclick = () => abrirConfig());
}
/** "Vamos deixar tudo pronto": o que falta configurar, direto no Início. */
function renderCheckHome() {
  const passos = passosSetup(); if (!passos.length) return;
  const oks = passos.map(p => p.ok()), feitosN = oks.filter(Boolean).length, prox = oks.indexOf(false);
  $("checkHome").innerHTML = `<div class="card check"><div class="cab-card"><h3>Vamos deixar tudo pronto</h3><span class="sub-cab">${feitosN} de ${passos.length}</span></div>
    ${passos.map((p, i) => `<button class="passo-h${oks[i] ? " ok" : i === prox ? " prox" : ""}" data-i="${i}">
      <span class="ic">${oks[i] ? "✓" : i + 1}</span><span><b>${p.titulo}</b><small>${oks[i] ? "Pronto" : p.dica}</small></span>${oks[i] ? "" : "<em>›</em>"}</button>`).join("")}</div>`;
  $("checkHome").querySelectorAll(".passo-h").forEach(b => b.onclick = () => { const p = passos[+b.dataset.i]; marcarFeito(p.id); p.abrir(); });
}
$("btnSimular").onclick = () => abrir("calc");
$("btnLimpar").onclick = async () => { if (await confirmar("Apagar todo o histórico e os prints?", { ok: "Apagar", perigo: true })) { Store.limpar(); renderHistorico(); } };

// Ver o print de uma oferta
function verPrint(e) {
  const b = e.target.closest(".print"); if (!b) return;
  const img = Android.capturaBase64(String(b.dataset.ts));
  if (!img) { aviso("Print não encontrado"); return; }
  $("visorImg").src = img; $("visor").hidden = false;
}
$("listaHist").addEventListener("click", verPrint);
// Tocar na etiqueta troca aceita → cancelada → não aceita → aceita (a leitura pode errar; cancelada não conta no lucro)
$("listaHist").addEventListener("click", e => {
  const b = e.target.closest("button.marcar"); if (!b || !podeMarcar()) return;
  const novo = b.dataset.st === "aceita" ? "cancelada" : b.dataset.st === "cancelada" ? "recusada" : "aceita";
  Android.marcarDesfecho(String(b.dataset.ts), novo);
  aviso({ aceita: "Marcada como aceita ✓", cancelada: "Marcada como cancelada: não conta no lucro", recusada: "Marcada como não aceita" }[novo]);
  setTimeout(renderHistorico, 400);
});
$("ultimaOferta").addEventListener("click", verPrint);
$("visorFechar").onclick = () => { $("visor").hidden = true; $("visorImg").src = ""; };

// Planilha (CSV com ";" e vírgula decimal: abre direto no Excel em português)
$("btnExportar").onclick = () => {
  const nomes = { uber: "Uber", "99": "99", ifood: "iFood", manual: "Calculadora" };
  const linhas = [["Data", "Hora", "App", "Valor (R$)", "Km", "Minutos", "R$/km", "R$/hora", "Avaliação"].join(";")];
  Store.getHistorico().forEach(x => {
    const d = new Date(x.ts);
    linhas.push([d.toLocaleDateString("pt-BR"), d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      nomes[x.app] || x.app, dec(x.valor), dec(x.km, 1), x.min,
      dec(x.km ? x.valor / x.km : 0), dec(x.min ? x.valor / x.min * 60 : 0), ROTULO[x.veredito] || x.veredito].join(";"));
  });
  linhas[0] += ";Situação";
  Store.getHistorico().forEach((x, i) => linhas[i + 1] += ";" + ({ aceita: "Aceita", recusada: "Recusada", interesse: "Tenho interesse", perdida: "Foi para outro motorista", cancelada: "Cancelada" }[x.status] || ""));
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
    // Backup do celular traz "historico" em CSV; backup do navegador traz "historicoWeb"
    const hist = Array.isArray(j.historicoWeb) ? j.historicoWeb : j.historico ? historicoDoCsv(j.historico) : null;
    if (hist) localStorage.setItem("historico", JSON.stringify(hist.slice(-2000)));
    aoRestaurar(`Backup restaurado: ${hist ? hist.length : 0} corridas no histórico`);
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
/** Mesmo texto curto dos botões da notificação (Mensagens.kt: resumo). */
const resumoMsg = t => t.split("!")[0].split(",")[0].slice(0, 22);
function renderMensagens() {
  const l = Msgs.ler();
  const ligada = Android ? Android.notificacaoMensagensLigada() : false;
  $("listaMsg").innerHTML = l.map((t, i) => `<div class="msg">
    <button class="txt" data-i="${i}" aria-label="Copiar: ${esc(t)}">${esc(t)}${i < 3 && ligada ? '<span class="na-notif">Na notificação</span>' : ""}</button>
    <button class="copiar" data-i="${i}">Copiar</button>
    <button class="del" data-i="${i}" aria-label="Apagar esta mensagem">✕</button></div>`).join("") || '<p class="desc">Nenhuma mensagem ainda. Adicione abaixo.</p>';
  $("cardNotif").style.display = Android ? "" : "none";
  $("cardNotifPrev").hidden = !Android || !ligada;
  $("cardNotifPrev").innerHTML = `<h3>Como aparece na notificação</h3>
    <div class="notif-prev"><div class="np-topo"><img src="img/logo.webp" alt="" width="28" height="28"><div><b>Bizu · Mensagens rápidas</b><small>Toque para copiar e colar no chat</small></div></div>
      <div class="np-botoes">${l.slice(0, 3).map(t => `<span>${esc(resumoMsg(t))}</span>`).join("")}</div></div>
    <p class="desc">Assim as 3 primeiras aparecem na notificação, mesmo com o app do passageiro aberto.</p>`;
  if (Android) $("notifMsg").checked = ligada;
}
async function copiar(t) {
  if (Android) { Android.copiarTexto(t); aviso("Copiado ✓ cole no chat"); return; }
  try { await navigator.clipboard.writeText(t); aviso("Copiado ✓"); } catch { aviso("Não consegui copiar"); }
}
$("listaMsg").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const l = Msgs.ler(), i = +b.dataset.i;
  if (b.classList.contains("del")) {
    if (!(await confirmar("Apagar esta mensagem?", { ok: "Apagar", perigo: true }))) return;
    l.splice(i, 1); Msgs.salvar(l); renderMensagens();
  } else {
    copiar(l[i]);
    const bt = $("listaMsg").querySelector(`.copiar[data-i="${i}"]`);
    if (bt) { bt.textContent = "✓ Copiada"; bt.classList.add("copiada"); setTimeout(() => { bt.textContent = "Copiar"; bt.classList.remove("copiada"); }, 2000); }
  }
});
$("btnAddMsg").onclick = () => {
  const t = $("novaMsg").value.trim(); if (!t) return;
  const l = Msgs.ler(); l.push(t); Msgs.salvar(l);
  $("novaMsg").value = ""; renderMensagens(); aviso("Mensagem adicionada");
};
$("notifMsg").onchange = () => { Android.ligarNotificacaoMensagens($("notifMsg").checked); renderMensagens(); };

// ===== Status do serviço =====
function atualizarStatus() {
  const s = $("status");
  if (!Android) { s.textContent = "Calculadora"; s.className = "web"; return; }
  let estado = Android.estadoServico();
  if (estado === "on" && Android.pausado && Android.pausado()) estado = "pausa";
  s.textContent = { on: "Lendo ofertas", pausa: "Pausado", travado: "Leitura travada", off: "Leitura desligada" }[estado];
  s.className = estado;
}

// ===== Configuração inicial (checklist) =====
// Itens com estado conhecido pelo Android são conferidos de verdade; os do Xiaomi
// (sem como conferir) ficam ✓ depois que a pessoa abre a tela e volta.
const feitos = (() => { try { return JSON.parse(localStorage.getItem("setupFeitos") || "{}"); } catch { return {}; } })();
function marcarFeito(id) { feitos[id] = true; try { localStorage.setItem("setupFeitos", JSON.stringify(feitos)); } catch {} }

function passosSetup() {
  if (!Android) return [];
  const p = [
    { id: "leitura", titulo: "Leitura de tela", dica: IOS ? "Gravação de tela → Bizu → Iniciar transmissão" : porGravacao() ? "Toque em Ligar e autorize a gravação de tela" : "Acessibilidade → Apps transferidos → Bizu → ligar",
      ok: () => Android.estadoServico() === "on", abrir: () => mostrarGuia(Android.estadoServico() === "travado") },
    { id: "bateria", titulo: "Bateria sem restrição", dica: "Na lista, escolha Todos os apps → Bizu → Não otimizar",
      ok: () => Android.bateriaLiberada(), abrir: () => Android.liberarBateria() },
  ];
  if (porGravacao()) p.splice(1, 0, { id: "sobrepor", titulo: "Cartão por cima dos apps", dica: "Ligar \"Permitir sobreposição a outros apps\"",
    ok: () => Android.podeSobrepor(), abrir: () => Android.abrirSobreposicao() });
  p.push({ id: "custos", titulo: "Seus custos e veículos", dica: "Perguntas rápidas para o lucro sair certo",
    ok: () => !!feitos.custos, abrir: () => abrirConfig() });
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
$("btnSetupOk").onclick = () => voltarUm(() => abrir("inicio"));

const abaAtiva = () => document.querySelector("section.ativo")?.id;
// Cópia automática do Android só existe no app instalado (no navegador/iPhone, não).
if (!Android) { $("backupAuto").hidden = true; $("backupAutoDica").hidden = true; }

/** Depois de um turno bom (5+ corridas e lucro), pede uma nota na loja: janela oficial, no máximo a cada 120 dias
 *  (a Apple ainda limita a 3 por ano). Só onde o app sabe pedir (iPhone por enquanto). */
function pedirAvaliacao() {
  if (!window.Android || typeof Android.pedirAvaliacao !== "function") return;
  const ult = +(localStorage.getItem("avaliacaoPedidaEm") || 0);
  if (Date.now() - ult < 120 * 864e5) return;
  localStorage.setItem("avaliacaoPedidaEm", String(Date.now()));
  setTimeout(() => { try { Android.pedirAvaliacao(); } catch (e) {} }, 2500);   // depois de ver o resultado do dia
}

/** Android lendo por gravação de tela (o admin escolhe no painel); senão, acessibilidade. */
const guiaOriginal = [$("guia").querySelector(".passos"), $("guiaDesc"), $("guiaDivulga"), $("guiaIr")].map(el => [el, el.innerHTML]);
const porGravacao = () => !!(Android && Android.modoLeitura && Android.modoLeitura() === "gravacao");


/** Guia de 3 passos antes de abrir a Acessibilidade (o Android não deixa o app ligar sozinho). */
function mostrarGuia(travado) {
  if (IOS) {   // no iPhone a "leitura" é a gravação de tela do Bizu
    $("guiaTitulo").textContent = "Ligar a leitura em 3 toques";
    const L = $("guia").querySelectorAll(".passos li");
    const txt = [["Toque em Ligar", "Vai abrir a lista de gravação de tela"], ["Escolha Bizu", "Deixe o microfone desligado"], ["Iniciar transmissão", "Para não cair: Ajustes do iPhone → Tela e Brilho → Bloqueio Automático → Nunca"]];
    L.forEach((li, i) => { li.querySelector("b").textContent = txt[i][0]; li.querySelector(".mock").textContent = txt[i][1]; });
    $("guiaIr").textContent = "Ligar a leitura"; $("guiaDivulga").hidden = true;   // no iPhone não há acessibilidade (é a gravação de tela)
    $("guia").hidden = false; return;
  }
  guiaOriginal.forEach(([el, html]) => { el.innerHTML = html; });   // o admin pode ter trocado o modo com o app aberto
  if (porGravacao()) {
    $("guiaTitulo").textContent = "Ligar a leitura em 3 toques";
    const L = $("guia").querySelectorAll(".passos li");
    const txt = [["Toque em Concordo", "O Android vai pedir a sua permissão"], ["Escolha a tela inteira", "Se aparecer \"Um único app\", troque para \"Tela inteira\""], ["Toque em Iniciar", "Não bloqueie a tela enquanto roda: isso pode desligar a leitura"]];
    L.forEach((li, i) => { li.querySelector("b").textContent = txt[i][0]; li.querySelector(".mock").textContent = txt[i][1]; });
    $("guiaDesc").textContent = "Depois é só abrir a Uber ou a 99. Um aviso fica na barra enquanto a leitura está ligada.";
    $("guiaDivulga").innerHTML = `<b>O que o Bizu lê com a gravação de tela</b>
      <p>Enquanto a leitura está ligada, o Android mostra ao Bizu <b>a tela inteira do celular</b>. O Bizu procura só as ofertas e as viagens da Uber e da 99: valor, distância, tempo, endereços, nota do passageiro e o resultado da viagem.</p>
      <p>O texto é reconhecido <b>no seu celular</b>. Nenhum vídeo é gravado nem enviado, e o que aparece em outros apps é descartado na hora. Só fica guardado o print da oferta, se essa opção estiver ligada.</p>
      <p>O Bizu <b>não toca em nada</b>: não aceita nem recusa corridas. Para mostrar o mapa e os bairros, os endereços das ofertas são consultados no OpenStreetMap, sem o seu nome. Você pode parar quando quiser pelo aviso na barra.</p>`;
    $("guiaIr").textContent = "Concordo, ligar a leitura";
    $("guia").hidden = false; return;
  }
  $("guiaTitulo").textContent = travado ? "Religar em 3 toques" : "Ligar em 3 toques";
  $("guiaP3").textContent = travado ? "Desligue a chave e ligue de novo" : "Ligue a chave e toque em Permitir";
  $("guia").hidden = false;
}
$("guiaIr").onclick = () => { $("guia").hidden = true; porGravacao() ? Android.ligarGravacao() : Android.abrirAcessibilidade(); };
$("guiaFechar").onclick = () => { $("guia").hidden = true; };
$("guia").onclick = e => { if (e.target.id === "guia") $("guia").hidden = true; };

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  atualizarStatus(); renderHistorico();
  if (abaAtiva() === "setup") renderSetup();
  if (abaAtiva() === "inicio") renderInicio();
  if (abaAtiva() === "crit") renderAjustes();
});
// Início se atualiza sozinho enquanto estiver aberto (novas ofertas, aceites)
setInterval(() => { if (!document.hidden && abaAtiva() === "inicio") renderInicio(); }, 5000);
atualizarStatus();
carregarCriterios();
// Não abre mais a lista de permissões sozinho: o cartão de conexão do Início mostra o que falta.
renderInicio();
abrir("inicio", true);

// ===== PWA (só quando aberto pelo navegador via https) =====
if (!Android && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js");
  // Saiu versão nova enquanto o app estava aberto: pede para recarregar
  const tinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!tinha || document.getElementById("avisoVersao")) return;
    const d = document.createElement("div"); d.id = "avisoVersao"; d.setAttribute("role", "status");
    d.innerHTML = '<span>Tem versão nova do Bizu.</span><button type="button">Atualizar</button>';
    d.querySelector("button").onclick = () => location.reload();
    document.body.appendChild(d);
  });
}

// iFood (só no Android): liga e desliga junto com "Meus apps"
if ($("appIfood")) {
  if (IOS) $("appIfood").closest("label").hidden = true;
  $("appIfood").onchange = () => { const a = Entregas.apps(crit).filter(x => x !== "ifood"); crit.appsTrabalho = $("appIfood").checked ? [...a, "ifood"] : a; Store.setCriterios(crit); mudou(true); };
}

// Android 8 a 10: a leitura do 99 e os prints precisam da captura de tela do Android 11+
if (Android && Android.leituraPorImagem && !Android.leituraPorImagem()) {
  for (const id of ["app99", "capturaAutomatica"]) {
    const i = $(id); if (!i) continue;
    i.checked = false; i.disabled = true;
    const s = i.closest("label").querySelector("small"); if (s) s.textContent = "Precisa do Android 11 ou mais novo.";
  }
}
