import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleTopo, handleExits, titleFromUrl, translateWikitext } from '../worker/index.js';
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
