// Bizu — splash animada + onboarding. Aparece só na primeira abertura (ou depois de reinstalar:
// o localStorage some junto com o app). Para rever: localStorage.removeItem("bizuIntro") e recarregue.
(function () {
  const CHAVE = "bizuIntro";
  const visto = () => { try { return localStorage.getItem(CHAVE) === "1"; } catch { return false; } };
  const marcar = () => { try { localStorage.setItem(CHAVE, "1"); } catch {} };
  // Deslogado (sem sessão guardada): a splash sempre abre; as telas explicativas, só na primeira vez
  const deslogado = (() => { try { return !localStorage.getItem("bizuSessao"); } catch { return false; } })();
  if (visto() && !deslogado) return;
  const soSplash = visto();


  // ---------- Splash ----------
  const splash = document.createElement("div");
  splash.id = "splash";
  splash.setAttribute("role", "img");
  splash.setAttribute("aria-label", "Bizu");
  splash.innerHTML = `<div class="glow"></div>
    <div class="centro"><div class="caixa"><img src="img/logo.webp" alt=""></div>
      <div class="nome">bizu</div>
      <div class="frase">O palpite certo antes de aceitar a corrida</div></div>
    <div class="carrega"><i></i></div>`;
  document.body.appendChild(splash);

  // ---------- Onboarding ----------
  const sem = (cor, fg, nome, desc) => `<div class="linha"><span class="selo-sem" style="background:${cor};color:${fg}">${nome}</span><span>${desc}</span></div>`;
  // Número, não ✓: aqui só listamos o que será pedido (ainda não foi dado).
  const perm = (n, t, s) => `<div class="linha"><span class="ok" aria-hidden="true">${n}</span><div><b>${t}</b><small>${s}</small></div></div>`;
  const SLIDES = [
    { foto: "motorista", cartao: `<div class="cx"><div><small class="verde">BOA, pode aceitar</small><b>+R$ 9,17</b></div><div class="dir"><small>valor da corrida</small><b>R$ 22,40</b></div></div>`, t: "Este é o Bizu",
      h: `<p>Eu leio as ofertas da Uber, do 99${IOS ? "" : " e do iFood"} e dou o palpite certo antes de você aceitar a corrida ou a entrega.</p>
          <div style="display:flex;gap:8px"><span class="selo uber">Uber</span><span class="selo n99">99</span>${IOS ? "" : '<span class="selo ifood">iFood</span>'}</div>` },
    { foto: "cancelar", cartao: `<div class="cx sem"><span style="background:#B6FF2E">BOA</span><span style="background:#FFAE00">MÉDIA</span><span style="background:#FF4D5E">RUIM</span></div>`, t: "Um semáforo pra decidir rápido",
      h: sem("#B6FF2E", "#0B0B10", "Verde", "Vale a pena, pode aceitar") + sem("#FFAE00", "#2B2000", "Amarelo", "Pense antes de aceitar") + sem("#E5293B", "#fff", "Vermelho", "Melhor passar essa") },
    { foto: "motorista", cartao: `<div class="cx"><div><small class="verde">Lucro de hoje</small><b>R$ 61</b></div><div class="dir"><small>ganho R$ 142</small><small>custos R$ 81</small></div></div>`, t: "Seu lucro de verdade",
      h: `<p>Eu desconto combustível e custos fixos de cada corrida e mostro quanto sobra no seu bolso.</p>
          <div class="barra"><div style="flex:19;background:#6C1BFF"></div><div style="flex:40;background:#B9A2FF"></div><div style="flex:41;background:#B6FF2E"></div></div>
          <div class="leg"><span><i style="background:#6C1BFF"></i>Combustível</span><span><i style="background:#B9A2FF"></i>Custos fixos</span><span><i style="background:#B6FF2E"></i>Seu lucro</span></div>` },
    { foto: "cupom", cartao: `<div class="cx pilula">Só lê e avisa · você decide</div>`, t: "Só leio e aviso",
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
    onb.innerHTML = `<div class="topo f-${s.foto}">
        ${i ? '<button type="button" class="volta" aria-label="Voltar">‹</button>' : ""}<img class="simb" src="img/simbolo.svg" alt="" width="40" height="40">
        ${ultimo ? "" : '<button type="button" class="pular">Pular</button>'}
        <div class="cartao-f" aria-hidden="true">${s.cartao}</div>
      </div>
      <div class="corpo"><h1>${s.t}</h1><div class="txt">${s.h}</div></div>
      <div class="rodape">
        <div class="pts" role="img" aria-label="Passo ${i + 1} de ${SLIDES.length}">${SLIDES.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div>
        <button type="button" class="prox${ultimo ? " fim" : ""}">${ultimo ? "Começar" : "Próximo"}</button>
      </div>`;
    onb.querySelector(".prox").onclick = () => { if (ultimo) fim(); else { i++; desenhar(); } };
    const p = onb.querySelector(".pular"); if (p) p.onclick = fim;
    const v = onb.querySelector(".volta"); if (v) v.onclick = () => { i--; desenhar(); };
  }

  function aposSplash() {
    splash.classList.add("sai");
    if (soSplash) { setTimeout(() => splash.remove(), 500); onb.remove(); document.dispatchEvent(new Event("bizu-intro-fim")); return; }
    onb.hidden = false; document.body.style.overflow = "hidden"; desenhar();
    setTimeout(() => splash.remove(), 500);
  }
  let feito = false;
  const sair = () => { if (feito) return; feito = true; aposSplash(); };
  splash.addEventListener("click", sair);
  setTimeout(sair, soSplash ? 2200 : 4600);
})();
