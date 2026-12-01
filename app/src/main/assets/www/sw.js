const CACHE = "bizu-v8";
const ARQUIVOS = ["./", "./index.html", "./app.js", "./intro.js", "./assinatura.js", "./intro.css", "./bizu.css", "./assinatura.css",
  "./manifest.json", "./icon.svg", "./icon-192.png",
  ...["ativo", "dormindo", "festa", "logo", "logo_branco", "lupa", "susto", "verde"].map(n => `./img/${n}.webp`)];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS))));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
));
self.addEventListener("fetch", e => e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))));
