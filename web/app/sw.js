const CACHE = "bizu-v56";
const ARQUIVOS = ["./", "./index.html", "./app.js", "./intro.js", "./assinatura.js", "./intro.css", "./bizu.css", "./telas.css", "./assinatura.css", "./conta.js", "./conta.css", "./desktop.css", "./design.css", "./config.js", "./carro.js", "./relatorio.js", "./rapido.js", "./comeco.js", "./dialogo.js", "./veiculos.js", "./entregas.js", "./comeco.css", "./img/marcas/uber.svg", "./img/marcas/99.svg", "./img/marcas/ifood.svg",
  "./manifest.json", "./icon.svg", "./icon-192.png",
  "./img/logo.webp",
  "./img/simbolo.svg",
  "./img/teste-motorista.webp",
  "./img/teste-cupom.webp", "./img/teste-cancelar.webp",
  ...["500", "600", "700", "800"].map(p => `./fontes/plus-jakarta-sans-latin-${p}-normal.woff2`)];

// Versão nova entra na hora (sem esperar fechar todas as abas)
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
// Arquivos do app: rede primeiro (pega a versão nova), cache se estiver sem internet.
// Chamadas a outros sites (Supabase, mapas) passam direto, sem cache.
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./index.html"))));
});
