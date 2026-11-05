import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = f => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// Faux GeoTIFF : le « fichier » renvoyé par le faux fetch est déjà l'image (largeur, hauteur, origine, résolution, valeurs)
const fakeGeoTiff = { fromArrayBuffer: async b => ({ getImage: async () => ({
  getWidth: () => b.w, getHeight: () => b.h, getOrigin: () => b.origin || [0, 0, 0], getResolution: () => b.res || [1, -1, 0], readRasters: async () => [b.data],
}) }) };
function load(routes, extra = '', names = '') {
  const calls = [];
  const fetch = async url => {
    calls.push(url);
    for (const [re, body] of routes) if (re.test(url)) return typeof body === 'function' ? body(url) : body;
    return { ok: false, headers: { get: () => '' } };
  };
  const ctx = { console: { ...console, warn() {} }, self: { GeoTIFF: fakeGeoTiff }, fetch, document: { addEventListener() {} }, L: { TileLayer: { extend: o => o } } };
  ctx.demSampler = async () => () => 1234; // Terrarium simulé
  vm.runInNewContext(src('js/map.js') + src('js/dem.js') + (extra ? src(extra) : '') + `;this.X = { toUtm33, toLv95, rasterAt, demZone, demSourceFor${names ? ', ' + names : ''} };`, ctx);
  return { X: ctx.X, calls };
}
const tiff = img => ({ ok: true, headers: { get: () => 'image/tiff' }, arrayBuffer: async () => img });

test('projections UTM 33 et MN95 (écart < 2 m avec PROJ)', () => {
  const { X } = load([]);
  const near = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 2, `${a} ≠ ${b}`);
  near(X.toUtm33(59.0342, 6.5838), [17770.91, 6574313.64]);   // Kjerag
  near(X.toUtm33(59.9115, 10.7339), [261521.28, 6649242.50]);  // Oslo
  near(X.toLv95(46.95108, 7.43863), [2599999.82, 1199999.69]); // Berne
  near(X.toLv95(46.559592, 7.897013), [2635148.39, 1156581.16]); // Ultimate, Lauterbrunnen
});

test('lecture bilinéaire, sans donnée = NaN', () => {
  const { X } = load([]);
  const r = { w: 3, h: 2, data: new Float32Array([0, 10, 20, 100, 110, -9999]) };
  assert.equal(X.rasterAt(r, 1, 1), 55);       // entre les 4 premiers pixels
  assert.equal(X.rasterAt(r, 0.5, 0.5), 0);
  assert.ok(Number.isNaN(X.rasterAt(r, 2.5, 1.5)));
});

test('source choisie selon le pays de toute la zone', () => {
  const { X } = load([]);
  assert.equal(X.demSourceFor(45.9, 6.85, 45.92, 6.88), 'fr');   // Chamonix
  assert.equal(X.demSourceFor(46.55, 7.89, 46.57, 7.91), 'ch');  // Lauterbrunnen
  assert.equal(X.demSourceFor(59.02, 6.56, 59.04, 6.6), 'no');   // Kjerag
  assert.equal(X.demSourceFor(46.03, 10.73, 46.05, 10.76), null); // Brenta : Terrarium
});

test('France : WMS-R de l\'IGN en GeoTIFF, BBOX en latitude puis longitude', async () => {
  // 4 × 2 pixels, altitude = 1000 + 10 × colonne − 100 × ligne
  const data = new Float32Array(8).map((_, i) => 1000 + 10 * (i % 4) - 100 * Math.floor(i / 4));
  const { X, calls } = load([[/data\.geopf\.fr\/wms-r/, tiff({ w: 4, h: 2, data })]]);
  const d = await X.demZone(45.9, 6.85, 45.902, 6.86);
  assert.equal(d.src, 'IGN RGE ALTI'); assert.equal(d.fine, true);
  assert.match(calls[0], /LAYERS=ELEVATION\.ELEVATIONGRIDCOVERAGE\.HIGHRES&.*CRS=EPSG:4326&BBOX=45\.9000\d*,6\.8500\d*,45\.902\d*,6\.86\d*&WIDTH=\d+&HEIGHT=\d+&FORMAT=image\/geotiff/);
  assert.ok(Math.abs(d.zAt(45.902 - 0.0005, 6.85 + 0.00125) - 1000) < 1e-6, 'pixel nord-ouest');
  assert.ok(Math.abs(d.zAt(45.9 + 0.0005, 6.86 - 0.00125) - 930) < 1e-6, 'pixel sud-est');
});

test('Norvège : WCS de Kartverket en UTM 33', async () => {
  const { X, calls } = load([[/wcs\.geonorge\.no/, url => {
    const [E0, N0, E1, N1] = url.match(/BBOX=([^&]+)/)[1].split(',').map(Number);
    const w = +url.match(/WIDTH=(\d+)/)[1], h = +url.match(/HEIGHT=(\d+)/)[1];
    // altitude = nord UTM en km au centre de chaque pixel
    const data = new Float32Array(w * h).map((_, i) => (N1 - (Math.floor(i / w) + .5) * (N1 - N0) / h) / 1000);
    return tiff({ w, h, data });
  }]]);
  const d = await X.demZone(59.03, 6.58, 59.035, 6.59);
  assert.equal(d.src, 'Kartverket');
  assert.match(calls[0], /COVERAGE=nhm_dtm_topo_25833&CRS=EPSG:25833&BBOX=\d+,\d+,\d+,\d+&WIDTH=\d+&HEIGHT=\d+&FORMAT=GeoTIFF/);
  const N = X.toUtm33(59.0325, 6.585)[1];
  assert.ok(Math.abs(d.zAt(59.0325, 6.585) - N / 1000) < 0.002);
});

test('Suisse : dalles swissALTI3D (la plus récente, fichier à 2 m)', async () => {
  const stac = { features: [
    { id: 'swissalti3d_2019_2635-1156', assets: { a: { href: 'https://x/swissalti3d_2019_2635-1156_2_2056_5728.tif' }, b: { href: 'https://x/swissalti3d_2019_2635-1156_0.5_2056_5728.tif' } } },
    { id: 'swissalti3d_2021_2635-1156', assets: { a: { href: 'https://x/swissalti3d_2021_2635-1156_2_2056_5728.tif' } } },
  ] };
  const data = new Float32Array(500 * 500).map((_, i) => 1500 + (i % 500));  // altitude = 1500 + colonne
  const { X, calls } = load([
    [/api\/stac/, { ok: true, json: async () => stac }],
    [/2021_2635-1156_2_2056/, tiff({ w: 500, h: 500, data, origin: [2635000, 1157000, 0], res: [2, -2, 0] })],
  ]);
  const d = await X.demZone(46.558, 7.895, 46.561, 7.899);
  assert.equal(d.src, 'swissALTI3D 2 m');
  assert.ok(!calls.some(u => /2019/.test(u)), 'ancienne dalle ignorée');
  const [E] = X.toLv95(46.5596, 7.897);
  assert.ok(Math.abs(d.zAt(46.5596, 7.897) - (1500 + (E - 2635000) / 2 - .5)) < 0.01);
});

test('service national en panne : repli sur Terrarium', async () => {
  const { X } = load([]);
  const d = await X.demZone(45.9, 6.85, 45.902, 6.86);
  assert.equal(d.src, 'Terrarium ~30 m'); assert.equal(d.zAt(45.9, 6.85), 1234);
});

test('geotiff.js (vendor) lit un GeoTIFF float32', async () => {
  const ctx = { self: {}, TextDecoder, TextEncoder }; ctx.globalThis = ctx;
  vm.runInNewContext(src('vendor/geotiff.js'), ctx);
  const G = ctx.GeoTIFF, buf = G.writeArrayBuffer(new Float32Array([1.5, 2, 3, 4]), { width: 2, height: 2, SampleFormat: [3], BitsPerSample: [32] });
  const [r] = await (await (await G.fromArrayBuffer(buf)).getImage()).readRasters();
  assert.deepEqual(Array.from(r), [1.5, 2, 3, 4]);
});

test('service refusé par le navigateur (CORS) : relais par le worker', async () => {
  const data = new Float32Array(8).fill(1500);
  const { X, calls } = load([
    [/^https:\/\/data\.geopf\.fr/, () => { throw new TypeError('Failed to fetch'); }],
    [/^\/api\/dem\?u=https%3A%2F%2Fdata\.geopf\.fr/, tiff({ w: 4, h: 2, data })],
  ]);
  const d = await X.demZone(45.9, 6.85, 45.902, 6.86);
  assert.equal(d.src, 'IGN RGE ALTI'); assert.equal(d.zAt(45.901, 6.855), 1500);
  assert.equal(calls.length, 2);
  await X.demZone(45.9, 6.85, 45.902, 6.86);
  assert.equal(calls.length, 3, 'ensuite, directement par le relais');
  assert.match(calls[2], /^\/api\/dem\?u=/);
});

test('bord de fjord : la mer sans donnée est bouchée par Terrarium, le point reste utilisable', async () => {
  // moitié est du carré en « mer » (-9999)
  const { X } = load([[/wcs\.geonorge\.no/, url => {
    const w = +url.match(/WIDTH=(\d+)/)[1], h = +url.match(/HEIGHT=(\d+)/)[1];
    return tiff({ w, h, data: new Float32Array(w * h).map((_, i) => (i % w) < w * .6 ? 900 : -9999) });
  }]], 'js/scout.js', 'scoutPatch');
  const p = await X.scoutPatch('no', 59.03, 6.58, 100, () => 0);
  assert.ok(p.z.every(Number.isFinite));
  assert.equal(p.z[0], 900); assert.equal(p.z[p.nx - 1], 0);
  await assert.rejects(X.scoutPatch('no', 59.03, 6.58, 100), /trous/);
});
