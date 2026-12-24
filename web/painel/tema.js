/* Tema dos painéis: escuro por padrão (mesma chave "bizuTema" do site). O botão de sol/lua em cada .topo troca e a escolha fica salva neste aparelho. */
(function () {
  var d = document.documentElement;
  var SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
  var LUA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z"/></svg>';
  var botoes = [];
  function aplicar(t, salvar) {
    d.setAttribute('data-theme', t);
    if (salvar) try { localStorage.setItem('bizuTema', t); } catch (e) {}
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'dark' ? '#0B0B10' : '#F7F7F2');
    var rot = t === 'dark' ? 'Usar o tema claro' : 'Usar o tema escuro';
    botoes.forEach(function (b) { b.innerHTML = t === 'dark' ? SOL : LUA; b.setAttribute('aria-label', rot); b.title = rot; });
  }
  function montar() {
    document.querySelectorAll('.topo').forEach(function (topo) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'tema-bt';
      b.onclick = function () { aplicar(d.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true); };
      topo.insertBefore(b, topo.firstChild); botoes.push(b);
    });
    aplicar(d.getAttribute('data-theme') || 'dark');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
})();
