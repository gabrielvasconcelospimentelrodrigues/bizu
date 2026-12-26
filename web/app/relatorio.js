/* Relatório do dia, da semana e do mês: tudo detalhado, comparado com o período anterior e com a média,
 * e o porquê (mais corridas? cada corrida rendeu mais? horário? corridas ruins?).
 * Usa o histórico do celular e o custo por km do nível escolhido (Básico, Médio ou Rigoroso). */
(() => {
  const DIA = 86400000;
  const FAIXAS = [[0, 6, "Madrugada"], [6, 10, "Manhã"], [10, 14, "Meio do dia"], [14, 18, "Tarde"], [18, 22, "Noite"], [22, 24, "Fim da noite"]];
  const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  let tipo = "dia", desloc = 0; // desloc: 0 = atual, -1 = anterior...

  // ===== Períodos =====
  function inicio(t, base) {
    const d = new Date(base); d.setHours(0, 0, 0, 0);
    if (t === "semana") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));      // semana começa na segunda
    if (t === "mes") d.setDate(1);
    return d;
  }
  function periodo(t, n) {
    let ini = inicio(t, Date.now());
    for (let i = 0; i < Math.abs(n); i++) ini = inicio(t, ini.getTime() - 1);
    const fim = new Date(ini);
    if (t === "dia") fim.setDate(fim.getDate() + 1); else if (t === "semana") fim.setDate(fim.getDate() + 7); else fim.setMonth(fim.getMonth() + 1);
    return { ini: ini.getTime(), fim: fim.getTime() };
  }
  const fmtD = (ts, o) => new Date(ts).toLocaleDateString("pt-BR", o).replace(".", "");
  function rotulo(t, p, n) {
    if (t === "dia") return n === 0 ? "Hoje" : n === -1 ? "Ontem" : fmtD(p.ini, { weekday: "long", day: "numeric", month: "short" });
    if (t === "semana") return (n === 0 ? "Esta semana · " : n === -1 ? "Semana passada · " : "") + `${fmtD(p.ini, { day: "numeric", month: "short" })} a ${fmtD(p.fim - 1, { day: "numeric", month: "short" })}`;
    const m = fmtD(p.ini, { month: "long", year: "numeric" }); return m[0].toUpperCase() + m.slice(1);
  }
  const nomeAnterior = { dia: "o dia anterior", semana: "a semana anterior", mes: "o mês anterior" };
  const noAnterior = { dia: "no dia anterior", semana: "na semana anterior", mes: "no mês anterior" };

  // ===== Números de um período =====
  function numeros(h, p) {
    const c = crit, ck = custoKm(c), ckComb = combKm(c);
    const of = h.filter(x => x.app !== "manual" && x.ts >= p.ini && x.ts < p.fim);
    const ac = of.filter(x => x.status === "aceita");
    const soma = (l, k) => l.reduce((s, x) => s + (+x[k] || 0), 0);
    const fat = soma(ac, "valor"), km = soma(ac, "km"), min = soma(ac, "min");
    const lucroDe = x => x.valor - x.km * ck;
    // Horas na rua: do primeiro ao último aviso de cada dia (cada oferta lida = estava rodando)
    const { dias: diasRua, horas: horasRua } = horasNaRua(of);
    const ruinsAc = ac.filter(x => x.veredito === "RUIM"), boasOf = of.filter(x => x.veredito === "BOA");
    return {
      p, of, ac, fat, km, min, lucro: fat - km * ck, combustivel: km * ckComb, outros: km * (ck - ckComb),
      corridas: ac.length, ofertas: of.length, aceite: of.length ? ac.length / of.length : 0,
      porKm: km ? fat / km : 0, ticket: ac.length ? fat / ac.length : 0, lucroCorrida: ac.length ? (fat - km * ck) / ac.length : 0,
      horasRua, dias: diasRua, lucroHora: horasRua ? (fat - km * ck) / horasRua : 0, fatHora: horasRua ? fat / horasRua : 0,
      ruinsAc: ruinsAc.length, prejRuins: ruinsAc.reduce((s, x) => s + Math.max(0, -lucroDe(x)), 0),
      boasOf: boasOf.length, boasAc: boasOf.filter(x => x.status === "aceita").length,
      canceladas: of.filter(x => x.status === "cancelada").length, lucroDe,
    };
  }

  // ===== Por quê: o que mais mudou o lucro em relação ao período anterior =====
  /** "De 1 a 11 de nov" / "Ontem até 13:00": o pedaço do período anterior usado na comparação. */
  function trechoAnterior(pa) {
    const hora = new Date(pa.fim - 1).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    if (tipo === "dia") return `${desloc === 0 ? "Ontem" : "No dia anterior"} até ${hora}`;
    return `De ${fmtD(pa.ini, { day: "numeric", month: "short" })} a ${fmtD(pa.fim - 1, { day: "numeric", month: "short" })}`;
  }
  function porque(a, b) {
    const r = [];
    if (!b.corridas) { r.push(desloc === 0 ? `Não há corridas no mesmo trecho ${noAnterior[tipo]} (${trechoAnterior(b.p).toLowerCase()}) para comparar.` : `Não há corridas ${noAnterior[tipo]} para comparar.`); return r; }
    const dif = a.lucro - b.lucro;
    const volume = (a.corridas - b.corridas) * b.lucroCorrida;          // mais (ou menos) corridas
    const qualidade = a.corridas * (a.lucroCorrida - b.lucroCorrida);  // cada corrida rendeu mais (ou menos)
    r.push(`Lucrou <b class="${dif >= 0 ? "t-BOA" : "t-RUIM"}">${dif >= 0 ? "+" : "−"}${brl(Math.abs(dif))}</b> ${dif >= 0 ? "a mais" : "a menos"} que ${nomeAnterior[tipo]}. Por quê:`);
    const itens = [];
    if (Math.abs(volume) >= 1) itens.push([Math.abs(volume), `${a.corridas > b.corridas ? `Fez ${a.corridas - b.corridas} corridas a mais` : `Fez ${b.corridas - a.corridas} corridas a menos`} (${a.corridas} contra ${b.corridas}): <b>${volume >= 0 ? "+" : "−"}${brl(Math.abs(volume))}</b>.`]);
    if (Math.abs(qualidade) >= 1) {
      const motivo = Math.abs(a.porKm - b.porKm) >= 0.05 ? ` As corridas pagaram ${brl(a.porKm)}/km contra ${brl(b.porKm)}/km.`
        : ` Corridas ${a.ticket > b.ticket ? "maiores" : "menores"}: ${brl(a.ticket)} em média contra ${brl(b.ticket)}.`;
      itens.push([Math.abs(qualidade), `Cada corrida deu ${brl(Math.abs(a.lucroCorrida - b.lucroCorrida))} ${qualidade >= 0 ? "a mais" : "a menos"} de lucro: <b>${qualidade >= 0 ? "+" : "−"}${brl(Math.abs(qualidade))}</b>.${motivo}`]);
    }
    itens.sort((x, y) => y[0] - x[0]).forEach(i => r.push("• " + i[1]));
    if (Math.abs(a.horasRua - b.horasRua) >= 1) r.push(`• Ficou ${dec(Math.abs(a.horasRua - b.horasRua), 1)} h ${a.horasRua > b.horasRua ? "a mais" : "a menos"} na rua. Lucro por hora: ${brl(a.lucroHora)} contra ${brl(b.lucroHora)}.`);
    if (a.ruinsAc > b.ruinsAc) r.push(`• Aceitou ${a.ruinsAc} corrida${a.ruinsAc > 1 ? "s" : ""} ruim${a.ruinsAc > 1 ? "s" : ""} (${b.ruinsAc} antes)${a.prejRuins ? `, com ${brl(a.prejRuins)} de prejuízo` : ""}.`);
    else if (a.ruinsAc < b.ruinsAc) r.push(`• Aceitou menos corridas ruins: ${a.ruinsAc} contra ${b.ruinsAc}. Isso ajudou.`);
    if (a.canceladas > b.canceladas) r.push(`• ${a.canceladas} corrida${a.canceladas > 1 ? "s canceladas" : " cancelada"} depois do aceite (${b.canceladas} antes).`);
    return r;
  }

  // ===== Melhor dia (semana e mês) e melhor horário =====
  function melhorDia(n) {
    if (tipo === "dia") return "";
    const dias = new Map();
    n.ac.forEach(x => { const d = new Date(x.ts); d.setHours(0, 0, 0, 0); const k = d.getTime(), g = dias.get(k) || [];
      g.push(x); dias.set(k, g); });
    if (dias.size < 2) return "";
    const lista = [...dias].map(([k, l]) => { const fat = l.reduce((s, x) => s + x.valor, 0), km = l.reduce((s, x) => s + x.km, 0);
      return { k, n: l.length, fat, lucro: l.reduce((s, x) => s + n.lucroDe(x), 0), porKm: km ? fat / km : 0, l }; });
    const max = Math.max(...lista.map(d => Math.abs(d.lucro)), 1), top = lista.reduce((m, d) => d.lucro > m.lucro ? d : m);
    const pior = lista.reduce((m, d) => d.lucro < m.lucro ? d : m);
    const faixaTop = melhorFaixa(top.l, n.lucroDe);
    const barras = lista.sort((a, b) => a.k - b.k).map(d => `<div class="rl-bar${d === top ? " top" : ""}"><span>${fmtD(d.k, { weekday: "short", day: "numeric" })}</span>
      <i><b class="${d.lucro < 0 ? "neg" : ""}" style="width:${Math.abs(d.lucro) / max * 100}%"></b></i><em>${d.lucro < 0 ? "−" : ""}${brl(Math.abs(d.lucro))}</em></div>`).join("");
    const media = n.lucro / lista.length;
    return `<div class="card"><h3>Dia a dia</h3><div class="rl-bars">${barras}</div>
      <p class="desc melhor-dia" style="margin-top:8px">${ico("trofeu")}<b>Melhor dia: ${SEMANA[new Date(top.k).getDay()]}, ${fmtD(top.k, { day: "numeric", month: "short" })}</b>: ${brl(top.lucro)} de lucro em ${top.n} corridas
      (média do período: ${brl(media)} por dia). Por quê: ${top.porKm >= n.porKm ? `pagaram ${brl(top.porKm)}/km, acima da média de ${brl(n.porKm)}/km` : `mais corridas (${top.n})`}${faixaTop ? `, e o forte foi ${faixaTop.toLowerCase()}` : ""}.</p>
      ${pior !== top ? `<p class="desc">Pior dia: ${SEMANA[new Date(pior.k).getDay()]}, ${fmtD(pior.k, { day: "numeric", month: "short" })}: ${pior.lucro < 0 ? "−" : ""}${brl(Math.abs(pior.lucro))} em ${pior.n} corridas, ${brl(pior.porKm)}/km.</p>` : ""}</div>`;
  }
  function melhorFaixa(l, lucroDe) {
    const g = new Map();
    l.forEach(x => { const h = new Date(x.ts).getHours(), f = (FAIXAS.find(f => h >= f[0] && h < f[1]) || [])[2]; g.set(f, (g.get(f) || 0) + lucroDe(x)); });
    return [...g].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  }
  function porFaixa(n) {
    if (!n.ac.length) return "";
    const g = FAIXAS.map(f => ({ nome: f[2], l: n.ac.filter(x => { const h = new Date(x.ts).getHours(); return h >= f[0] && h < f[1]; }) }))
      .filter(f => f.l.length).map(f => { const fat = f.l.reduce((s, x) => s + x.valor, 0), km = f.l.reduce((s, x) => s + x.km, 0), min = f.l.reduce((s, x) => s + x.min, 0);
        return { ...f, lucro: f.l.reduce((s, x) => s + n.lucroDe(x), 0), porKm: km ? fat / km : 0, porHora: porHoraReal(fat, min, f.l.length) }; });
    const max = Math.max(...g.map(f => Math.abs(f.lucro)), 1), top = g.reduce((m, f) => f.porKm > m.porKm ? f : m);
    return `<div class="card"><h3>Por horário</h3><div class="rl-bars">${g.map(f => `<div class="rl-bar${f === top ? " top" : ""}"><span>${f.nome}</span>
      <i><b class="${f.lucro < 0 ? "neg" : ""}" style="width:${Math.abs(f.lucro) / max * 100}%"></b></i><em>${f.l.length} · ${brl(f.porKm)}/km</em></div>`).join("")}</div>
      <p class="desc" style="margin-top:8px">Melhor horário: <b>${top.nome.toLowerCase()}</b>, ${brl(top.porKm)}/km e ${brl(top.porHora)}/h em corrida.</p></div>`;
  }
  function porApp(n) {
    const apps = ["uber", "99", "ifood"].map(a => { const l = n.ac.filter(x => x.app === a), fat = l.reduce((s, x) => s + x.valor, 0), km = l.reduce((s, x) => s + x.km, 0);
      return { a, n: l.length, of: n.of.filter(x => x.app === a).length, fat, lucro: l.reduce((s, x) => s + n.lucroDe(x), 0), porKm: km ? fat / km : 0 }; }).filter(x => x.of);
    if (apps.length < 2) return "";
    const lider = apps.reduce((m, x) => x.porKm > m.porKm ? x : m);
    return `<div class="card"><h3>${apps.map(x => NOME_APP[x.a]).join(" x ")}</h3>${apps.map(x => `<div class="rl-l"><span><b>${NOME_APP[x.a]}</b> · ${x.n} de ${x.of} ofertas</span><b>${brl(x.lucro)}</b><small>${brl(x.porKm)}/km</small></div>`).join("")}
      <p class="desc">Pagou melhor por km: <b>${NOME_APP[lider.a]}</b>.</p></div>`;
  }

  // ===== Tela =====
  const seta = (a, b, inverso) => { if (!b) return ""; const d = (a - b) / Math.abs(b) * 100; if (!isFinite(d) || Math.abs(d) < 1) return `<small class="rl-d">=</small>`;
    const bom = inverso ? d < 0 : d > 0; return `<small class="rl-d ${bom ? "t-BOA" : "t-RUIM"}">${d > 0 ? "▲" : "▼"} ${Math.abs(Math.round(d))}%</small>`; };
  const mediaTexto = n => n === 1 ? `${tipo === "dia" ? "último dia rodado" : tipo === "semana" ? "última semana rodada" : "último mês rodado"}`
    : `média ${tipo === "dia" ? `dos ${n} últimos dias rodados` : tipo === "semana" ? `das ${n} últimas semanas rodadas` : `dos ${n} últimos meses rodados`}`;
  const din = v => `${v < 0 ? "−" : ""}${brl(Math.abs(v))}`;

  // ===== Conferência: o motorista digita o que a Uber/99 mostra de ganhos e o Bizu diz se bate e o que pode faltar =====
  const NOME_APP = { uber: "Uber", "99": "99", ifood: "iFood" };
  const chaveConf = (p, app) => `conf:${tipo}:${p.ini}:${app}`;
  const lerConf = (p, app) => { try { const v = localStorage.getItem(chaveConf(p, app)); return v == null ? null : +v; } catch { return null; } };
  const horaC = ts => new Date(ts).toLocaleString("pt-BR", tipo === "dia" ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).replace(".", "");
  function conferencia(n) {
    const apps = ["uber", "99"].filter(app => n.of.some(x => x.app === app));
    if (!apps.length) return "";
    const blocos = apps.map(app => {
      const ac = n.ac.filter(x => x.app === app), fat = ac.reduce((s, x) => s + x.valor, 0), oficial = lerConf(n.p, app);
      let res = "";
      if (oficial != null) {
        const dif = oficial - fat, tol = Math.max(2, oficial * 0.03);
        const btn = (x, st, txt) => `<button type="button" class="chip-conf" data-ts="${x.ts}" data-st="${st}">${txt}</button>`;
        const lin = (x, st, txt) => `<div class="l"><span>${horaC(x.ts)} · <b>${brl(x.valor)}</b> · ${dec(x.km, 1)} km<small>${{ aceita: "aceita", cancelada: "marcada como cancelada", recusada: "marcada como recusada", perdida: "foi para outro", interesse: "sem resposta" }[x.status] || "sem resposta"}</small></span>${podeMarcar() ? btn(x, st, txt) : ""}</div>`;
        if (Math.abs(dif) <= tol) res = fala(`Bate com a ${NOME_APP[app]}${Math.abs(dif) >= 0.5 ? ` (diferença de ${brl(Math.abs(dif))}, normal por gorjeta ou arredondamento)` : ""}.`);
        else if (dif > 0) {
          const cand = n.of.filter(x => x.app === app && x.status !== "aceita").sort((x, y) => Math.abs(x.valor - dif) - Math.abs(y.valor - dif)).slice(0, 6);
          res = fala(`Faltam <b>${brl(dif)}</b> no Bizu. Gorjeta e promoção entram na ${NOME_APP[app]} e não aparecem na oferta. Se não for isso, alguma corrida aceita ficou como não aceita ou cancelada:`, true)
            + (cand.length ? `<div class="linhas conf-lista">${cand.map(x => lin(x, "aceita", "Foi aceita")).join("")}</div>` : "");
        } else {
          const cand = ac.slice().sort((x, y) => Math.abs(x.valor + dif) - Math.abs(y.valor + dif)).slice(0, 6);
          res = fala(`O Bizu contou <b>${brl(-dif)}</b> a mais que a ${NOME_APP[app]}. Alguma corrida marcada como aceita pode ter sido cancelada ou ido para outro motorista:`, true)
            + `<div class="linhas conf-lista">${cand.map(x => lin(x, "cancelada", "Foi cancelada")).join("")}</div>`;
        }
      }
      return `<div class="conf-app"><div class="conf-topo">${selo(app)}<span>Bizu contou <b>${brl(fat)}</b> em ${ac.length} ${ac.length === 1 ? "corrida" : "corridas"}</span></div>
        <label class="rot" for="conf_${app}">A ${NOME_APP[app]} mostra ${tipo === "dia" ? "no dia" : tipo === "semana" ? "na semana" : "no mês"}</label>
        <div class="campo"><input id="conf_${app}" data-app="${app}" inputmode="decimal" placeholder="0,00" value="${oficial != null ? dec(oficial) : ""}"><span>R$</span></div>${res}</div>`;
    }).join("");
    return `<div class="card" id="relConf"><h3>Conferir com a Uber e a 99</h3>
      <p class="desc">Veja quanto você ganhou nos ganhos da Uber e da 99 e digite aqui. Se não bater, o Bizu mostra quais corridas conferir.</p>${blocos}</div>`;
  }
  function ligarConferencia(p) {
    document.querySelectorAll("#relConf input[data-app]").forEach(i => i.onchange = () => {
      const v = paraNum(i.value);
      try { if (i.value.trim() === "") localStorage.removeItem(chaveConf(p, i.dataset.app)); else localStorage.setItem(chaveConf(p, i.dataset.app), String(v)); } catch {}
      render(); setTimeout(() => $("relConf")?.scrollIntoView({ block: "start" }), 50);
    });
    document.querySelectorAll("#relConf .chip-conf").forEach(b => b.onclick = () => {
      Android.marcarDesfecho(String(b.dataset.ts), b.dataset.st);
      aviso(b.dataset.st === "aceita" ? "Marcada como aceita" : "Marcada como cancelada: saiu do lucro");
      setTimeout(() => { render(); $("relConf")?.scrollIntoView({ block: "start" }); }, 400);
    });
  }

  function render() {
    const h = Store.getHistorico(), p = periodo(tipo, desloc), a = numeros(h, p);
    // Período em andamento: compara com o anterior até o mesmo ponto (ex.: seg a qua com seg a qua), para ser justo
    const pa = periodo(tipo, desloc - 1), parcial = desloc === 0;
    if (parcial) pa.fim = Math.min(pa.fim, pa.ini + (Date.now() - p.ini));
    const b = numeros(h, pa);
    const ant = [1, 2, 3, 4].map(i => numeros(h, periodo(tipo, desloc - i))).filter(x => x.corridas);
    const mediaLucro = ant.length ? ant.reduce((s, x) => s + x.lucro, 0) / ant.length : null;
    $("relNome").textContent = rotulo(tipo, p, desloc);
    $("relProx").disabled = desloc >= 0;
    const el = $("relCorpo");
    if (!a.ofertas) { el.innerHTML = `<div class="card"><p class="desc">Nenhuma oferta lida nesse período.</p></div>`; return; }
    const linha = (rot, va, vb, fmt, inverso) => `<tr><td>${rot}</td><td><b>${fmt(va)}</b></td><td>${b.ofertas ? fmt(vb) : "—"}</td><td>${b.ofertas ? seta(va, vb, inverso) : ""}</td></tr>`;
    const n0 = v => String(Math.round(v)), pct = v => Math.round(v * 100) + "%", h1 = v => dec(v, 1) + " h", km = v => dec(v, 0) + " km";
    const nivel = { basico: "Básico (só combustível)", medio: "Médio", rigoroso: "Rigoroso (lucro real)" }[nivelCusto(crit)];
    el.innerHTML = `
      <div class="card rl-hero"><span>Lucro ${tipo === "dia" ? "do dia" : tipo === "semana" ? "da semana" : "do mês"}</span>
        <div class="rl-num"><b class="${a.lucro < 0 ? "t-RUIM" : ""}">${din(a.lucro)}</b>${seta(a.lucro, b.lucro)}</div>
        ${mediaLucro != null ? `<small>${mediaTexto(ant.length)}: ${din(mediaLucro)}</small>` : ""}
        <div class="tiles t2">
          <div class="tile"><span>Faturou</span><b>${brl(a.fat)}</b><small>${a.corridas} corridas</small></div>
          <div class="tile"><span>Lucro por hora</span><b>${din(a.lucroHora)}</b><small>${h1(a.horasRua)} na rua</small></div>
          <div class="tile"><span>R$ por km</span><b>${brl(a.porKm)}</b><small>${km(a.km)} rodados</small></div>
          <div class="tile"><span>Aceitou</span><b>${pct(a.aceite)}</b><small>de ${a.ofertas} ofertas</small></div>
        </div>
        <p class="desc" style="margin-top:8px">Custo no nível ${nivel}: ${brl(a.combustivel)} de ${nomeComb(crit).toLowerCase()} + ${brl(a.outros)} de outros custos.</p></div>
      <div class="card"><h3>Comparado com ${nomeAnterior[tipo]}</h3>${parcial ? `<p class="desc">${trechoAnterior(pa)}, para comparar igual com igual.</p>` : ""}
        <table class="rl-tab"><thead><tr><th></th><th>Agora</th><th>Antes</th><th></th></tr></thead><tbody>
          ${linha("Lucro", a.lucro, b.lucro, din)}${linha("Faturou", a.fat, b.fat, brl)}${linha("Corridas", a.corridas, b.corridas, n0)}
          ${linha("R$/km", a.porKm, b.porKm, brl)}${linha("Lucro/hora", a.lucroHora, b.lucroHora, din)}${linha("Por corrida", a.ticket, b.ticket, brl)}
          ${linha("Horas na rua", a.horasRua, b.horasRua, h1)}${linha("Km", a.km, b.km, km)}${linha("Aceite", a.aceite, b.aceite, pct)}
          ${linha("Ruins aceitas", a.ruinsAc, b.ruinsAc, n0, true)}${linha("Canceladas", a.canceladas, b.canceladas, n0, true)}
        </tbody></table></div>
      <div class="card"><h3>Por que mudou</h3>${porque(a, b).map(t => `<p class="desc">${t}</p>`).join("")}</div>
      <div class="card"><h3>Suas escolhas</h3>
        <p class="desc">Boas: aceitou <b>${a.boasAc} de ${a.boasOf}</b>. Ruins aceitas: <b class="${a.ruinsAc ? "t-RUIM" : "t-BOA"}">${a.ruinsAc}</b>${a.prejRuins ? ` (prejuízo de ${brl(a.prejRuins)})` : ""}. Canceladas depois do aceite: <b>${a.canceladas}</b>.</p></div>
      ${melhorDia(a)}${porFaixa(a)}${porApp(a)}
      ${conferencia(a)}
      <p class="desc" style="margin:4px 6px 16px">Horas na rua: do primeiro aviso ao fim da última corrida de cada dia. Lucro com o nível de custo escolhido em Ajustes → Custos e rotina.</p>`;
    ligarConferencia(p);
  }
  window.renderRelatorio = render;
  $("relTipo").querySelectorAll("button").forEach(b => b.onclick = () => {
    tipo = b.dataset.v; desloc = 0; $("relTipo").querySelectorAll("button").forEach(x => x.classList.toggle("sel", x === b)); render(); });
  $("relAnt").onclick = () => { desloc--; render(); };
  $("relProx").onclick = () => { if (desloc < 0) { desloc++; render(); } };
  $("btnRelatorio").onclick = () => abrir("rel");
})();
