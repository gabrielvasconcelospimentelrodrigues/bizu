/* Tema do site: escuro por padrão; o botão do topo troca para o claro e a escolha fica salva neste aparelho. */
(function () {
  var d = document.documentElement, b;
  var SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
  var LUA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z"/></svg>';
  function aplicar(t, salvar) {
    d.setAttribute('data-theme', t);
    if (salvar) try { localStorage.setItem('bizuTema', t); } catch (e) {}
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'dark' ? '#0B0B10' : '#F4F3EF');
    if (b) { b.innerHTML = t === 'dark' ? SOL : LUA; b.setAttribute('aria-label', t === 'dark' ? 'Usar o tema claro' : 'Usar o tema escuro'); b.title = b.getAttribute('aria-label'); }
  }
  var css = document.createElement('style');
  css.textContent = '.tema-bt{flex:none;width:42px;height:42px;border-radius:50%;display:inline-grid;place-items:center;cursor:pointer;color:inherit;' +
    'background:rgba(127,127,140,.14);border:1px solid rgba(127,127,140,.28);padding:0;transition:background .2s,transform .2s}' +
    '.tema-bt:hover{background:rgba(127,127,140,.26)}.tema-bt:active{transform:scale(.92)}.tema-bt svg{width:20px;height:20px}';
  document.head.appendChild(css);
  function montar() {
    b = document.createElement('button'); b.type = 'button'; b.className = 'tema-bt';
    b.onclick = function () { aplicar(d.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true); };
    var h = document.querySelector('header');
    if (!h) { var m = document.querySelector('.marca'); if (!m) return; b.style.cssText = 'position:absolute;top:22px;right:22px;z-index:5'; m.parentNode.appendChild(b); aplicar(d.getAttribute('data-theme') || 'dark'); return; }
    var nav = h.querySelector('nav'), alvo = nav ? (nav.querySelector('.btn') || null) : null;
    if (nav) nav.insertBefore(b, alvo); else { h.style.display = 'flex'; h.style.alignItems = 'center'; h.style.justifyContent = 'space-between'; h.appendChild(b); }
    aplicar(d.getAttribute('data-theme') || 'dark');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
})();
