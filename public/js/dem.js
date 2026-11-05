// ===== Relief en grille pour la recherche d'exits =====
// Modèle de terrain le plus précis disponible sur une zone entière, lu dans le navigateur :
// - France : RGE ALTI de l'IGN (1 à 5 m), WMS-R de la Géoplateforme en GeoTIFF ;
// - Suisse : swissALTI3D de swisstopo (2 m), dalles COG de 1 km² listées par l'API STAC ;
// - Norvège : modèle national de Kartverket (1 m, servi ici à 2 m), WCS en GeoTIFF (UTM 33) ;
// - ailleurs, ou si le service ne répond pas : tuiles Terrarium (~30 m), voir map.js.
// Le résultat est une fonction (lat, lon) → altitude, sans attente, et le nom de la source.
// geotiff.js (vendor/geotiff.js) n'est chargé qu'au premier besoin.

// --- Projections (précision métrique, suffisante ici) ---
// WGS84 → UTM fuseau 33 (EPSG:25833), série de Krüger
function toUtm33(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const e = Math.sqrt(f * (2 - f)), p = lat * Math.PI / 180, l = (lon - 15) * Math.PI / 180;
  const t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p)));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let E = eta, N = xi;
  for (let j = 1; j <= 3; j++) { E += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); N += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
  return [500000 + k0 * A * E, k0 * A * N];
}
// WGS84 → MN95 / LV95 (EPSG:2056), formules approchées de swisstopo (~1 m)
function toLv95(lat, lon) {
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3,
    1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3];
}
// Lecture bilinéaire d'un raster (lignes du nord au sud) ; fx, fy en pixels depuis le coin nord-ouest
function rasterAt(r, fx, fy) {
  fx -= .5; fy -= .5;
  const x = Math.max(0, Math.min(r.w - 2, Math.floor(fx))), y = Math.max(0, Math.min(r.h - 2, Math.floor(fy)));
  if (fx < -1 || fy < -1 || fx > r.w || fy > r.h) return NaN;
  const dx = Math.max(0, Math.min(1, fx - x)), dy = Math.max(0, Math.min(1, fy - y)), d = r.data, i = y * r.w + x;
  const v = [d[i], d[i + 1], d[i + r.w], d[i + r.w + 1]];
  if (v.some(z => !(z > -1000))) return NaN; // pas de donnée (-9999, -99999…)
  return (v[0] * (1 - dx) + v[1] * dx) * (1 - dy) + (v[2] * (1 - dx) + v[3] * dx) * dy;
}

// --- Lecture des GeoTIFF ---
let geotiffLib = null;
function loadGeoTiff() {
  if (self.GeoTIFF) return Promise.resolve(self.GeoTIFF);
  return geotiffLib ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = '/vendor/geotiff.js';
    s.onload = () => res(self.GeoTIFF); s.onerror = () => { geotiffLib = null; rej(new Error('geotiff')); };
    document.head.append(s);
  });
}
// Lecture directe ; si le navigateur la refuse (CORS) ou si le service répond mal, relais par le worker (/api/dem).
// Un hôte qui a dû passer par le relais y passe directement ensuite.
const demViaProxy = new Set();
let demLastErr = '';
async function demFetch(url) {
  const host = url.split('/')[2], ok = r => r.ok && !/xml|html|text/.test(r.headers.get('content-type') || '');
  if (!demViaProxy.has(host)) {
    try { const r = await fetch(url); if (ok(r)) return r; demLastErr = 'HTTP ' + r.status; }
    catch (e) { demLastErr = 'CORS / réseau'; }
  }
  try {
    const r = await fetch('/api/dem?u=' + encodeURIComponent(url));
    if (ok(r)) { demViaProxy.add(host); return r; }
    demLastErr += (demLastErr ? ', ' : '') + 'relais HTTP ' + r.status;
  } catch { demLastErr += (demLastErr ? ', ' : '') + 'relais injoignable'; }
  throw new Error('dem');
}
async function readTiff(url) {
  const r = await demFetch(url);
  const G = await loadGeoTiff(), img = await (await G.fromArrayBuffer(await r.arrayBuffer())).getImage();
  const [data] = await img.readRasters();
  return { w: img.getWidth(), h: img.getHeight(), data, img };
}

// --- Sources nationales ---
const demFmt = v => v.toFixed(6);
// Taille d'un pixel : la plus fine permise, sans dépasser ~2000 pixels de côté (grande zone : téléchargement raisonnable)
const demRes = (s, w, n, e, min) => Math.max(min, Math.max((n - s) * 111320, (e - w) * 111320 * Math.cos((s + n) / 2 * Math.PI / 180)) / 2000);
async function demFr(s, w, n, e, res = demRes(s, w, n, e, 4)) {
  const k = 111320 * Math.cos((s + n) / 2 * Math.PI / 180);
  const W = Math.min(2048, Math.ceil((e - w) * k / res)), H = Math.min(2048, Math.ceil((n - s) * 111320 / res));
  // WMS 1.3.0 en EPSG:4326 : BBOX en latitude, longitude
  const r = await readTiff(`https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&CRS=EPSG:4326&BBOX=${demFmt(s)},${demFmt(w)},${demFmt(n)},${demFmt(e)}&WIDTH=${W}&HEIGHT=${H}&FORMAT=image/geotiff`);
  return (lat, lon) => rasterAt(r, (lon - w) / (e - w) * r.w, (n - lat) / (n - s) * r.h);
}
async function demNo(s, w, n, e, res = demRes(s, w, n, e, 2)) {
  const c = [toUtm33(s, w), toUtm33(s, e), toUtm33(n, w), toUtm33(n, e)];
  const E0 = Math.floor(Math.min(...c.map(p => p[0]))), E1 = Math.ceil(Math.max(...c.map(p => p[0])));
  const N0 = Math.floor(Math.min(...c.map(p => p[1]))), N1 = Math.ceil(Math.max(...c.map(p => p[1])));
  const W = Math.min(4096, Math.ceil((E1 - E0) / res)), H = Math.min(4096, Math.ceil((N1 - N0) / res));
  const r = await readTiff(`https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833?SERVICE=WCS&VERSION=1.0.0&REQUEST=GetCoverage&COVERAGE=nhm_dtm_topo_25833&CRS=EPSG:25833&BBOX=${E0},${N0},${E1},${N1}&WIDTH=${W}&HEIGHT=${H}&FORMAT=GeoTIFF`);
  return (lat, lon) => { const [E, N] = toUtm33(lat, lon); return rasterAt(r, (E - E0) / (E1 - E0) * r.w, (N1 - N) / (N1 - N0) * r.h); };
}
// dalles déjà lues (recherche détaillée autour de plusieurs points proches : une dalle sert plusieurs fois)
const chTiles = new Map();
function chTile(href) {
  if (!chTiles.has(href)) {
    if (chTiles.size >= 40) chTiles.delete(chTiles.keys().next().value);
    chTiles.set(href, readTiff(href).then(r => { const [x0, y0] = r.img.getOrigin(), [rx, ry] = r.img.getResolution(); return { ...r, x0, y0, rx, ry: Math.abs(ry) }; })
      .catch(e => { chTiles.delete(href); throw e; }));
  }
  return chTiles.get(href);
}
const CH_MAX_TILES = 30; // dalles de 1 km² à 2 m : au-delà (zone de plus de ~5 km), Terrarium
async function demCh(s, w, n, e) {
  const st = await fetch(`https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items?bbox=${demFmt(w)},${demFmt(s)},${demFmt(e)},${demFmt(n)}&limit=100`);
  if (!st.ok) { demLastErr = 'STAC HTTP ' + st.status; throw new Error('dem'); }
  // une dalle par km² (identifiant « swissalti3d_ANNÉE_EEEE-NNNN ») : la plus récente, fichier à 2 m
  const best = new Map();
  for (const it of (await st.json()).features || []) {
    const m = it.id.match(/_(\d{4})_(\d{4})-(\d{4})$/); if (!m) continue;
    const a = Object.values(it.assets || {}).find(x => /_2_2056_5728\.tif$/.test(x.href)); if (!a) continue;
    const key = m[2] + '-' + m[3];
    if (!best.has(key) || best.get(key).y < +m[1]) best.set(key, { y: +m[1], href: a.href });
  }
  if (!best.size || best.size > CH_MAX_TILES) throw new Error('dem');
  const tiles = new Map();
  await Promise.all([...best].map(async ([key, b]) => tiles.set(key, await chTile(b.href))));
  return (lat, lon) => {
    const [E, N] = toLv95(lat, lon), key = Math.floor(E / 1000) + '-' + Math.floor(N / 1000), r = tiles.get(key);
    return r ? rasterAt(r, (E - r.x0) / r.rx, (r.y0 - N) / r.ry) : NaN;
  };
}
const DEM_SRC = { fr: { load: demFr, name: 'IGN RGE ALTI' }, ch: { load: demCh, name: 'swissALTI3D 2 m' }, no: { load: demNo, name: 'Kartverket' } };
// Source pour une zone : nationale si les quatre coins sont dans le même pays couvert
function demSourceFor(s, w, n, e) {
  const ids = [[s, w], [s, e], [n, w], [n, e]].map(([a, o]) => reliefSource(a, o)?.id);
  return ids.every(x => x === ids[0]) && DEM_SRC[ids[0]] ? ids[0] : null;
}
// Fonction d'altitude pour une zone, avec la source utilisée ; Terrarium si le service national échoue
async function demZone(s, w, n, e) {
  const id = demSourceFor(s, w, n, e);
  if (id) try {
    const f = await DEM_SRC[id].load(s, w, n, e), mid = f((s + n) / 2, (w + e) / 2);
    if (Number.isFinite(mid)) return { zAt: f, src: DEM_SRC[id].name, fine: true };
  } catch (err) { console.warn('relief', id, err); }
  return { zAt: await demSampler(s, w, n, e), src: 'Terrarium ~30 m', fine: false };
}
