// Offline support: app files come from the network first (so updates arrive), with
// the saved copy as a fallback. Artwork is kept after its first download.
const SHELL = 'shell-v3';
const ART = 'art-v1';
const ART_LIMIT = 800;
const FILES = ['./', 'css/app.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png',
  ...['app', 'api', 'config', 'db', 'demo', 'dom', 'model', 'store', 'views'].map((f) => `js/${f}.js`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => ![SHELL, ART].includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function shell(request) {
  const cache = await caches.open(SHELL);
  const saved = () => cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
  // GitHub Pages lets browsers reuse files for 10 minutes; ask whether there's a newer one.
  const fresh = fetch(request.url, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(request.mode === 'navigate' ? './' : request, res.clone()); return res; });
  const slow = new Promise((resolve) => setTimeout(resolve, 3000)).then(saved);
  try { return (await Promise.race([fresh, slow])) || await fresh; } catch { return (await saved()) || Response.error(); }
}

async function art(request) {
  const cache = await caches.open(ART);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    cache.put(request, res.clone()).then(async () => {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - ART_LIMIT)).map((k) => cache.delete(k)));
    }).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const { origin, hostname } = new URL(e.request.url);
  if (origin === location.origin) e.respondWith(shell(e.request));
  else if (hostname === 'wsrv.nl') e.respondWith(art(e.request));
});
