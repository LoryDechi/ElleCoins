const VERSION = 'v41';
const CORE = `core-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'data/euro-catalog.json', 'manifest.webmanifest', 'logo.svg', 'fonts/bodoni-moda.woff2', 'icon-v3-192.png', 'icon-v3-512.png'].concat(['ad','at','be','bg','cy','hr','ee','fi','fr','de','gr','ie','it','lv','lt','lu','mt','mc','nl','pt','sm','sk','si','es','va','eu'].map((c) => 'flags/' + c + '.png'));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CORE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![CORE, RUNTIME].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  const modelHost = ['cdn.jsdelivr.net', 'storage.googleapis.com'].includes(url.hostname);
  if (!sameOrigin && !modelHost) return;

  if (modelHost) {
    // librerie e pesi del modello: cache-first, così funzionano offline dopo il primo uso
    e.respondWith(
      caches.open(RUNTIME).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }
  // file dell'app: rete prima (aggiornamenti immediati), cache come fallback offline
  e.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CORE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
  );
});
