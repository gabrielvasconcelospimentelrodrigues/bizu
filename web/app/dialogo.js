/* Bizu — caixa de confirmação do próprio app. No Android e no iPhone o confirm()/alert() do navegador
 * não aparece (a resposta vem "não" sem perguntar), então todas as perguntas passam por aqui. */
(() => {
  const css = `#bzDlg{position:fixed;inset:0;z-index:90;display:grid;place-items:end center;background:rgba(5,5,10,.55);padding:16px;padding-bottom:calc(16px + env(safe-area-inset-bottom));animation:bzF .2s both}
#bzDlg .cx{width:100%;max-width:420px;background:var(--card,#16161F);color:var(--txt,#F7F7F2);border-radius:24px;padding:22px 18px 16px;box-shadow:0 24px 60px rgba(0,0,0,.45);font-family:"Plus Jakarta Sans",system-ui,sans-serif;animation:bzS .25s cubic-bezier(.2,.8,.2,1) both}
#bzDlg p{margin:0 0 18px;font-size:16.5px;font-weight:700;line-height:1.4}
#bzDlg .bt{display:flex;gap:10px}#bzDlg button{flex:1;font:inherit;font-weight:800;font-size:15.5px;min-height:50px;border-radius:16px;border:1.5px solid var(--line,#2A2A38);background:transparent;color:var(--txt,#F7F7F2)}
#bzDlg button.ok{border:0;background:var(--limao,#B6FF2E);color:#0B0B10}#bzDlg button.ok.perigo{background:#E5484D;color:#fff}
@keyframes bzF{from{opacity:0}}@keyframes bzS{from{transform:translateY(30px);opacity:0}}
@media (min-width:700px){#bzDlg{place-items:center}}`;
  function caixa(msg, { ok = "Sim", cancelar = "Cancelar", perigo = false } = {}) {
    return new Promise(res => {
      if (!document.getElementById("bzDlgCss")) { const s = document.createElement("style"); s.id = "bzDlgCss"; s.textContent = css; document.head.appendChild(s); }
      document.getElementById("bzDlg")?.remove();
      const d = document.createElement("div"); d.id = "bzDlg"; d.setAttribute("role", "alertdialog"); d.setAttribute("aria-modal", "true");
      const t = document.createElement("p"); t.textContent = msg;
      const cx = document.createElement("div"); cx.className = "cx"; cx.appendChild(t);
      const bt = document.createElement("div"); bt.className = "bt";
      const fim = v => { d.remove(); res(v); };
      if (cancelar) { const c = document.createElement("button"); c.type = "button"; c.textContent = cancelar; c.onclick = () => fim(false); bt.appendChild(c); }
      const o = document.createElement("button"); o.type = "button"; o.className = "ok" + (perigo ? " perigo" : ""); o.textContent = ok; o.onclick = () => fim(true); bt.appendChild(o);
      cx.appendChild(bt); d.appendChild(cx); d.onclick = e => { if (e.target === d) fim(false); };
      document.body.appendChild(d); setTimeout(() => o.focus(), 50);
    });
  }
  /** await confirmar("Pergunta?", { ok: "Sair", perigo: true }) → true | false */
  window.confirmar = (msg, o) => caixa(msg, o);
  /** Aviso com um botão só. */
  window.avisoCaixa = (msg, ok = "Entendi") => caixa(msg, { ok, cancelar: "" });
})();
