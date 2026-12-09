// Bizu — splash animada + onboarding. Aparece só na primeira abertura (ou depois de reinstalar:
// o localStorage some junto com o app). Para rever: localStorage.removeItem("bizuIntro") e recarregue.
(function () {
  const CHAVE = "bizuIntro";
  const visto = () => { try { return localStorage.getItem(CHAVE) === "1"; } catch { return false; } };
  const marcar = () => { try { localStorage.setItem(CHAVE, "1"); } catch {} };
  if (visto()) return;

  const ico = (d, cor) => `<svg viewBox="0 0 24 24" fill="none" stroke="${cor || "#FFC21A"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PIN = '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>';
  const MAPA = '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>';
  const MOEDA = '<circle cx="12" cy="12" r="9"/><path d="M12 6.5v11M15 9.2c0-1.2-1.3-2-3-2s-3 .8-3 2c0 3 6 1.5 6 4.6 0 1.2-1.3 2-3 2s-3-.8-3-2"/>';
  const POSTO = '<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h12M8 8h4M15 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3"/>';
  const ESCUDO = '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>';
  const OLHO = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';

  // ---------- Splash ----------
  const splash = document.createElement("div");
  splash.id = "splash";
  splash.setAttribute("role", "img");
  splash.setAttribute("aria-label", "Bizu, o Rastreador");
  const chips = [[6, 24], [80, 26], [3, 40], [82, 42], [10, 54], [74, 55]]  // % da largura, % da altura
    .map(([x, y], i) => `<div class="ic" style="left:${x}%;top:${y}%;animation-delay:${1.5 + i * .18}s,0s">${ico([PIN, MAPA, MOEDA, POSTO, ESCUDO, OLHO][i], i % 2 ? "#fff" : "#FFC21A")}</div>`).join("");
  splash.innerHTML = `<div class="glow"></div>
    <div class="palco"><i class="ring"></i><i class="ring"></i><i class="ring"></i>
      <div class="mascote"><img class="dorme" src="img/dormindo.webp" alt=""><img class="ativo" src="img/ativo.webp" alt=""></div></div>
    ${chips}
    <div class="nome">Bizu</div>
    <div class="papel"><span>O RASTREADOR</span></div>
    <div class="frase">O palpite certo antes de aceitar a corrida</div>
    <div class="pontos"><i></i><i></i><i></i></div>`;
  document.body.appendChild(splash);

  // ---------- Onboarding ----------
  const sem = (cor, fg, nome, desc) => `<div class="linha"><span class="selo-sem" style="background:${cor};color:${fg}">${nome}</span><span>${desc}</span></div>`;
  // Número, não ✓: aqui só listamos o que será pedido (ainda não foi dado).
  const perm = (n, t, s) => `<div class="linha"><span class="ok" aria-hidden="true">${n}</span><div><b>${t}</b><small>${s}</small></div></div>`;
  const SLIDES = [
    { img: "ativo", alt: "Bizu, o Rastreador, com uma lupa e o polegar para cima", ic: [PIN, MAPA], t: "Oi, eu sou o Bizu",
      h: `<p>Eu leio as ofertas da Uber e do 99 e dou o palpite certo antes de você aceitar a corrida.</p>
          <div style="display:flex;gap:8px"><span class="selo uber">Uber</span><span class="selo n99">99</span></div>
          <p><b>Não mexo na sua conta:</b> não aceito, não recuso e não clico em nada. Só leio e aviso.</p>` },
    { img: "verde", alt: "Bizu piscando com o polegar para cima", ic: [PIN, MAPA], t: "Um semáforo pra decidir rápido",
      h: sem("#0E7C3F", "#fff", "Verde", "Vale a pena, pode aceitar") + sem("#FFC21A", "#2B2000", "Amarelo", "Pense antes de aceitar") + sem("#D92D33", "#fff", "Vermelho", "Melhor passar essa") },
    { img: "festa", alt: "Bizu comemorando", ic: [MOEDA, POSTO], t: "Seu lucro de verdade",
      h: `<p>Eu desconto combustível e custos fixos de cada corrida e mostro quanto sobra no seu bolso.</p>
          <div class="barra"><div style="flex:19;background:#6F2DCD"></div><div style="flex:40;background:#C4AEF0"></div><div style="flex:41;background:#12A150"></div></div>
          <div class="leg"><span><i style="background:#6F2DCD"></i>Combustível</span><span><i style="background:#C4AEF0"></i>Custos fixos</span><span><i style="background:#12A150"></i>Seu lucro</span></div>` },
    { img: "lupa", alt: "Bizu olhando de perto com uma lupa", ic: [ESCUDO, OLHO], t: "Só leio e aviso",
      h: `<p>Eu nunca aceito nem recuso corrida por você. Para ler a tela, preciso de 3 permissões:</p>` +
         perm(1, "Aparecer sobre outros apps", "Para mostrar o cartão da corrida") + perm(2, "Notificações", "Para avisar com a tela apagada") + perm(3, "Leitura de tela", "Para ver as ofertas da Uber e do 99") },
  ];
  let i = 0;
  const onb = document.createElement("div");
  onb.id = "onb"; onb.hidden = true;
  onb.setAttribute("role", "dialog"); onb.setAttribute("aria-modal", "true"); onb.setAttribute("aria-label", "Como o Bizu funciona");
  document.body.appendChild(onb);

  function fim() { marcar(); onb.hidden = true; document.body.style.overflow = ""; setTimeout(() => onb.remove(), 50); document.dispatchEvent(new Event("bizu-intro-fim")); }
  function desenhar() {
    const s = SLIDES[i], ultimo = i === SLIDES.length - 1;
    onb.innerHTML = `<div class="topo">
        <div class="ic a">${ico(s.ic[0])}</div><div class="ic b">${ico(s.ic[1], "#fff")}</div>
        <img src="img/${s.img}.webp" alt="${s.alt}">
        ${ultimo ? "" : '<button type="button" class="pular">Pular</button>'}
      </div>
      <div class="corpo"><h1>${s.t}</h1><div class="txt">${s.h}</div></div>
      <div class="rodape">
        <div class="pts" role="img" aria-label="Passo ${i + 1} de ${SLIDES.length}">${SLIDES.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div>
        <button type="button" class="prox${ultimo ? " fim" : ""}">${ultimo ? "Começar" : "Próximo"}</button>
      </div>`;
    onb.querySelector(".prox").onclick = () => { if (ultimo) fim(); else { i++; desenhar(); } };
    const p = onb.querySelector(".pular"); if (p) p.onclick = fim;
  }

  function aposSplash() {
    splash.classList.add("sai");
    onb.hidden = false; document.body.style.overflow = "hidden"; desenhar();
    setTimeout(() => splash.remove(), 500);
  }
  let feito = false;
  const sair = () => { if (feito) return; feito = true; aposSplash(); };
  splash.addEventListener("click", sair);
  setTimeout(sair, 4600);
})();
