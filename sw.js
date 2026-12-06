// Service worker do Hub: abre rápido e funciona sem internet com os últimos dados vistos.
// Dados (data/) vêm da rede primeiro; o resto (página, scripts, estilos) do cache, atualizando em segundo plano.
const CACHE = 'hub-v1';
const BASE = ['./', 'index.html', 'assets/theme.css', 'assets/runtime.js', 'assets/parte2.js', 'assets/footer.js', 'assets/terminal.js', 'assets/d3.min.js', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const chave = url.origin + url.pathname;
  if (url.pathname.includes('/data/')) {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(chave, copia)); }
      return r;
    }).catch(() => caches.match(chave)));
    return;
  }
  e.respondWith(caches.match(chave).then((hit) => {
    const rede = fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(chave, copia)); }
      return r;
    }).catch(() => hit);
    return hit || rede;
  }));
});
