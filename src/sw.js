// A build tölti ki (lásd vite.config.ts).
const CACHE = 'cutkit-__VERSION__';
const FILES = __FILES__;

// Szándékosan nincs skipWaiting: egy épp nyitva lévő szerkesztés alól nem cseréljük ki a fájlokat,
// az új változat a következő megnyitáskor veszi át a helyét.
// A nagy, igény szerint letöltött részek (futtató, modellek) első használat után net nélkül is megvannak.
const LARGE = 'nagy-reszek';
const isLarge = (url) => /\.(wasm|onnx|dic|bin|json)$/.test(new URL(url).pathname);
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

/** A telefon Megosztás menüjéből jött fájlok: a megnyíló oldal kapja meg őket, ha szól, hogy kész. Nem másoljuk őket sehová. */
let handOver = null;
self.addEventListener('message', (event) => {
  if (event.data === 'megosztva?' && handOver) handOver(event.source);
});

async function shared(request) {
  const files = (await request.formData()).getAll('fajl').filter((f) => typeof f !== 'string');
  await new Promise((done) => {
    const timer = setTimeout(done, 60_000);
    handOver = (client) => {
      handOver = null;
      clearTimeout(timer);
      client.postMessage({ type: 'megosztva', files });
      done();
    };
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/megosztas')) {
    event.respondWith(Response.redirect('./?megosztva', 303));
    event.waitUntil(shared(request));
    return;
  }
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
