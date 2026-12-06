// NMG Tolk – service worker: zorgt dat de app installeerbaar is en ook zonder netwerk opent.
// Gebaren zelf komen altijd live van Signbank (daarvoor is internet nodig).
const VERSION = 'nmg-tolk-v3';
const SHELL = ['./', 'index.html', 'signbank.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Eigen bestanden: eerst netwerk (altijd de nieuwste versie), anders uit de cache.
// Andere websites (Signbank) laten we ongemoeid.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // cache: 'no-cache' = altijd bij de server navragen of er een nieuwere versie is
  // (GitHub Pages laat browsers anders tot 10 minuten een oude versie bewaren)
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
