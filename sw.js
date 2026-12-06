// Service worker do Hub: abre rápido e funciona sem internet com os últimos dados vistos.
// Tudo vem da rede primeiro; o cache só é usado sem internet.
const CACHE = 'hub-v3';
const BASE = ['./', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // rede primeiro (sempre a versão mais nova); cache só quando estiver sem internet
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request.url.split('?')[0], copia)); }
    return r;
  }).catch(() => caches.match(e.request.url.split('?')[0])));
});
