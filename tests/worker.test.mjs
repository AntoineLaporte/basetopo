import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleTopo, handleExits, handleDem, titleFromUrl, translateWikitext, laserTablesFromHtml } from '../worker/index.js';
import { kmlToExits, exitId } from '../worker/kml.js';

const KML = fs.readFileSync(new URL('./fixtures/exits.kml', import.meta.url), 'utf8');

test('conversion du KML de la carte', () => {
  const d = kmlToExits(KML);
  assert.equal(d.count, 1928);
  assert.equal(new Set(d.exits.map(e => e.id)).size, d.count);
  const e = d.exits.find(x => x.n === 'A notre maman');
  assert.equal(e.h, 50); assert.equal(e.t, 'SL'); assert.equal(e.c, 'France'); assert.match(e.u, /A_notre_maman/);
  assert.equal(kmlToExits(KML).v, d.v, 'version stable');
  // fiche sans champ Topo : le lien est en tête de la description
  assert.equal(d.exits.find(x => x.n === 'Su Altissimo - Cima Su Alto').u, 'https://www.base-jump.org/topo/index.php?title=Su_Altessimo');
});
test('logos et couleurs de la carte d\'origine', () => {
  const pm = (style, n) => `<Placemark><name>${n}</name><styleUrl>#${style}</styleUrl><Point><coordinates>6.1,45.2,0</coordinates></Point></Placemark>`;
  const d = kmlToExits(`<kml><Document><name>t</name>${pm('icon-1838-673AB7', 'A')}${pm('icon-1897-000000', 'B')}${pm('icon-1899-0288D1', 'C')}${pm('icon-22', 'D')}</Document></kml>`);
  const by = Object.fromEntries(d.exits.map(e => [e.n, [e.i, e.k]]));
  assert.deepEqual(by, { A: ['p', '#673ab7'], B: ['w', '#000000'], C: ['m', '#0288d1'], D: [undefined, undefined] });
});
test('identifiant stable malgré les petites variations', () => {
  assert.equal(exitId('Kjerag', 59.03551, 6.59149), exitId(' kjerag ', 59.035512, 6.591493));
});
test('titres des wikis, tous formats', () => {
  assert.equal(titleFromUrl('https://www.base-jump.org/topo/index.php?title=Mont_Baret'), 'Mont_Baret');
  assert.equal(titleFromUrl('https://www.base-jump.org/topo/After_work'), 'After_work');
  assert.equal(titleFromUrl('https://aesbase.miraheze.org/wiki/11_Matorrales'), '11_Matorrales');
  assert.equal(titleFromUrl('https://aesbase.miraheze.org/wiki/%C2%A1%C2%A1%C2%A1Bussaeeooot!!!'), '¡¡¡Bussaeeooot!!!');
});
test('relais topo : redirection suivie, source refusée', async () => {
  const calls = [];
  const fake = async u => { calls.push(u); return u.includes('Ancien') ? new Response('#REDIRECT [[Nouveau nom]]') : new Response('== Accès =='); };
  const r = await handleTopo(new Request('https://x/topo?u=' + encodeURIComponent('https://www.base-jump.org/topo/index.php?title=Ancien')), fake, null);
  assert.equal(await r.text(), '== Accès ==');
  assert.match(calls[1], /title=Nouveau_nom&action=raw/);
  assert.equal((await handleTopo(new Request('https://x/topo?u=' + encodeURIComponent('https://evil.example/wiki/X')), fake, null)).status, 400);
});
test('traduction du topo (lang=en)', async () => {
  const seen = [];
  const ai = { run: async (model, { text, source_lang, target_lang }) => { seen.push([source_lang, target_lang]); return { translated_text: `EN(${text})` }; } };
  const wiki = "{{Infobox}}\n== Accès ==\nLe '''sol''' est [[Saint-Nizier|loin]]. Voir [https://x.org le site] ici.\n* Parking au col\n{| class=\"wikitable\"\n|-\n| style=\"x\" | Hauteur || 135 m\n|}\n<!-- note -->";
  const fake = async () => new Response(wiki);
  const r = await handleTopo(new Request('https://x/topo?lang=en&u=' + encodeURIComponent('https://www.base-jump.org/topo/index.php?title=A')), fake, null, ai);
  assert.equal(r.headers.get('X-Translated'), 'fr-en');
  assert.equal(await r.text(), "\n== EN(Accès) ==\nEN(Le sol est loin. Voir) [https://x.org le site] EN(ici.)\n* EN(Parking au col)\n{| class=\"wikitable\"\n|-\n| EN(Hauteur) || 135 m\n|}\n");
  assert.ok(seen.every(([s, t]) => s === 'fr' && t === 'en'));
  // même langue que le wiki : texte d'origine, sans traduction
  const same = await handleTopo(new Request('https://x/topo?lang=fr&u=' + encodeURIComponent('https://www.base-jump.org/topo/index.php?title=A')), fake, null, ai);
  assert.equal(same.headers.get('X-Translated'), null);
  assert.equal(await same.text(), wiki);
});
test('tableaux laser lus dans la page affichée par le wiki (format=laser)', async () => {
  // comme 20 (San Martino) : légende, 3 colonnes, unités collées, colonne commentaire vide
  const page = '<h2><span class="mw-headline" id="Exit">Exit</span></h2><p>GPS: 46.30, 11.85</p><table class="wikitable"><caption>Infos laser\n</caption><tbody><tr><th>Deniv</th><th>Avancée</th><th>Commentaire</th></tr><tr><td>246m</td><td>16m</td><td></td></tr><tr><td>335m</td><td>135m</td><td></td></tr><tr><td>390m</td><td>200m\n</td><td></td></tr></tbody></table><table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>';
  const calls = [];
  const fake = async u => { calls.push(u); return new Response(u.includes('action=raw') ? '{{Laser|246|16}}' : page); };
  const r = await handleTopo(new Request('https://x/topo?format=laser&u=' + encodeURIComponent('https://www.base-jump.org/topo/index.php?title=20_(San_Martino)#Exit')), fake, null);
  assert.deepEqual(await r.json(), [{ title: 'Infos laser', pts: [{ h: 246, d: 16 }, { h: 335, d: 135 }, { h: 390, d: 200 }] }]);
  assert.match(calls.at(-1), /title=20_\(San_Martino\)&action=render/);
  // texte « laser » juste avant un tableau sans légende
  assert.equal(laserTablesFromHtml('<p>Mesures laser :</p><table><tr><td>10 m</td><td>2 m</td></tr><tr><td>50 m</td><td>8 m</td></tr></table>')[0].pts.length, 2);
});
test('traduction : longs paragraphes découpés, erreur du modèle sans perte', async () => {
  const long = 'Phrase numéro un assez longue pour remplir. '.repeat(30);
  const calls = [];
  const out = await translateWikitext(`${long}\nPanne`, 'es', 'fr', { run: async (m, { text }) => { calls.push(text); if (text === 'Panne') throw new Error('x'); return { translated_text: 'T' }; } });
  assert.ok(calls.length > 2 && calls.every(c => c.length <= 400));
  assert.match(out, /\nPanne$/);
});
test('base d\'exits : complète, puis 304 si inchangée, 502 si la carte est illisible', async () => {
  const ok = async () => new Response(KML);
  const r = await handleExits(new Request('https://x/api/exits'), ok, null);
  const d = await r.json();
  assert.equal(d.count, 1928);
  assert.equal((await handleExits(new Request('https://x/api/exits?v=' + d.v), ok, null)).status, 304);
  assert.equal((await handleExits(new Request('https://x/api/exits'), async () => new Response('<html>erreur</html>'), null)).status, 502);
});
test('relais du relief : seulement IGN, Kartverket et swisstopo, gardé en cache', async () => {
  const calls = [], store = new Map();
  const cache = { match: async k => store.get(k.url)?.clone(), put: async (k, r) => store.set(k.url, r) };
  const fake = async u => { calls.push(u); return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/tiff' } }); };
  const req = u => new Request('https://basetopo.app/api/dem?u=' + encodeURIComponent(u));
  const wcs = 'https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833?SERVICE=WCS&BBOX=1,2,3,4';
  let r = await handleDem(req(wcs), fake, cache);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/tiff');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
  r = await handleDem(req(wcs), fake, cache);
  assert.equal(r.status, 200); assert.equal(calls.length, 1, 'deuxième demande servie par le cache');
  assert.equal((await handleDem(req('https://evil.example/x'), fake, cache)).status, 400);
  assert.equal((await handleDem(req('http://data.geopf.fr/wms-r'), fake, cache)).status, 400);
  const err = await handleDem(req('https://data.geopf.fr/wms-r?x'), async () => new Response('<xml/>', { status: 400, headers: { 'content-type': 'text/xml' } }), cache);
  assert.equal(err.status, 502);
});
