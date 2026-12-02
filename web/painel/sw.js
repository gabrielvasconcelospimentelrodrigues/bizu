// Service worker do painel admin: deixa instalar como app e mostra as notificações (novo Pix etc.).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
// Sem cache: o painel sempre busca a versão nova (precisa de internet de qualquer jeito)
self.addEventListener("fetch", () => {});

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Bizu admin", {
    body: d.corpo || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: "bizu-admin",
    renotify: true,
    data: { url: d.url || "./#pix" },
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./#pix";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(abertas => {
    for (const c of abertas) if ("focus" in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
