// A build tölti ki (lásd vite.config.ts).
const CACHE = 'cutkit-__VERSION__';
const FILES = __FILES__;

// Szándékosan nincs skipWaiting: egy épp nyitva lévő szerkesztés alól nem cseréljük ki a fájlokat,
// az új változat a következő megnyitáskor veszi át a helyét.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([new Request('./', { cache: 'reload' }), ...FILES])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cutkit-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    // Az oldal mindig friss, ha van net; különben a mentett változat indul.
    event.respondWith(fetch(request).catch(() => caches.match('./')));
    return;
  }
  event.respondWith(caches.match(request, { ignoreVary: true }).then((hit) => hit ?? fetch(request)));
});
