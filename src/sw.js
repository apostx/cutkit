// A build tölti ki (lásd vite.config.ts).
const CACHE = 'cutkit-__VERSION__';
const FILES = __FILES__;

// Szándékosan nincs skipWaiting: egy épp nyitva lévő szerkesztés alól nem cseréljük ki a fájlokat,
// az új változat a következő megnyitáskor veszi át a helyét.
// A nagy, igény szerint letöltött részek (futtató, modellek) első használat után net nélkül is megvannak.
const LARGE = 'nagy-reszek';
const isLarge = (url) => /\.(wasm|onnx|dic)$/.test(new URL(url).pathname);
/** A fájlnév a buildben kapott ujjlenyomat nélkül: új változatnál a régi törölhető. */
const plain = (url) => new URL(url).pathname.replace(/-[\w-]{8}(\.\w+)$/, '$1');

async function large(request) {
  const cache = await caches.open(LARGE);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    const old = (await cache.keys()).filter(({ url }) => plain(url) === plain(request.url));
    await cache.put(request, response.clone()).then(() => Promise.all(old.map((k) => cache.delete(k))), () => {}); // betelt tárhelynél nem baj
  }
  return response;
}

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
  if (isLarge(request.url)) {
    event.respondWith(large(request));
    return;
  }
  event.respondWith(caches.match(request, { ignoreVary: true }).then((hit) => hit ?? fetch(request)));
});
