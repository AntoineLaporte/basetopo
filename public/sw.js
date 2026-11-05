// Service worker BASE Topo : l'app et la base d'exits fonctionnent hors ligne,
// et les morceaux de carte déjà vus restent disponibles sans réseau.
// Changer VERSION à chaque mise en ligne.
const VERSION = '1.11.4';
const CACHE = 'bt-' + VERSION, TILES = 'bt-tiles', MAX_TILES = 6000;
const SHELL = ['/', '/index.html', '/css/app.css', '/js/core.js', '/js/i18n.js', '/js/parts.js', '/js/map.js', '/js/weather.js', '/js/jumps.js', '/js/drape.js', '/js/dem.js', '/js/scout.js', '/js/views.js', '/data/exits.json',
  '/vendor/leaflet.js', '/vendor/leaflet.css', '/vendor/leaflet.markercluster.js', '/vendor/MarkerCluster.css',
  '/vendor/fonts/barlow-latin-400-normal.woff2', '/vendor/fonts/barlow-latin-500-normal.woff2', '/vendor/fonts/barlow-latin-600-normal.woff2',
  '/vendor/fonts/barlow-condensed-latin-500-normal.woff2', '/vendor/fonts/barlow-condensed-latin-600-normal.woff2', '/vendor/fonts/barlow-condensed-latin-700-normal.woff2',
  '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
const TILE_HOSTS = /(^|\.)(opentopomap\.org|tile\.openstreetmap\.org|arcgisonline\.com|wmts\.geo\.admin\.ch|cache\.kartverket\.no|data\.geopf\.fr|wcs\.geonorge\.no|data\.geo\.admin\.ch|ign\.es|elevation-tiles-prod\.s3\.amazonaws\.com)$/;

// cache: 'reload' : on prend les fichiers sur le serveur, jamais dans le cache HTTP du navigateur
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('bt-') && k !== CACHE && k !== TILES).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

let puts = 0;
async function trimTiles() {
  const c = await caches.open(TILES), keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]); // les plus anciens d'abord
}

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fonds de carte : depuis le cache s'il existe, sinon réseau puis mise en cache
  if (TILE_HOSTS.test(url.hostname)) {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      try { const r = await fetch(req); if (r.ok) { c.put(req, r.clone()); if (++puts % 200 === 0) trimTiles(); } return r; }
      catch { return new Response('', { status: 504 }); }
    }));
    return;
  }
  if (url.origin !== location.origin || url.pathname.startsWith('/topo') || url.pathname.startsWith('/api/')) return;

  // Fichiers de l'app : réponse immédiate depuis le cache, mise à jour en arrière-plan
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), nav = req.mode === 'navigate';
    const hit = await cache.match(nav ? '/index.html' : req, { ignoreSearch: nav });
    const net = fetch(req).then(r => { if (r.ok) cache.put(nav ? '/index.html' : req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || new Response('Hors ligne', { status: 503 });
  })());
});
