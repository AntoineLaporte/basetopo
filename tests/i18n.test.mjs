import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Charge le dictionnaire anglais de l'app
const src = f => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
const ctx = { S: { settings: {} }, navigator: {}, $: () => null, fr: n => String(n), document: {} };
vm.runInNewContext(src('i18n.js') + ';this.EN = EN; this.t = t; this.tn = tn;', ctx);

// Littéraux d'un appel : t('…'), t("…"), tn(n, '…', '…')
const lit = `'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)"`;
const unq = m => (m[1] ?? m[2]).replace(/\\'/g, "'").replace(/\\"/g, '"');
function keysOf(code) {
  const keys = new Set(); code = code.replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(new RegExp(`\\bt\\((?:${lit})`, 'g'))) keys.add(unq(m));
  for (const m of code.matchAll(new RegExp(`\\btn\\([^,]+,\\s*(?:${lit})\\s*,\\s*(?:${lit})`, 'g'))) { keys.add(m[1] ?? m[2]); keys.add(m[3] ?? m[4]); }
  // ternaires dans t(c ? 'a' : 'b')
  for (const m of code.matchAll(new RegExp(`\\bt\\([^()'"]*\\?\\s*(?:${lit})\\s*:\\s*(?:${lit})`, 'g'))) { keys.add(m[1] ?? m[2]); keys.add(m[3] ?? m[4]); }
  return keys;
}

test("chaque texte de l'interface a sa traduction anglaise", () => {
  const missing = [];
  for (const f of ['core.js', 'parts.js', 'map.js', 'weather.js', 'jumps.js', 'drape.js', 'dem.js', 'scout.js', 'views.js', 'i18n.js'])
    for (const k of keysOf(src(f))) if (!(k in ctx.EN)) missing.push(`${f}: ${k}`);
  assert.deepEqual(missing, []);
});

test('libellés passés par une table (types, météo, onglets, pays…)', () => {
  const tables = [
    [src('core.js'), /TYPE_LABELS = \{([^}]+)\}/],
    [src('weather.js'), /WX_CODES = \{([\s\S]+?)\};/],
    [src('views.js'), /const tabs = (\[\[[\s\S]+?\]\]);/],
    [src('views.js'), /const empty = \{([^}]+)\}/],
    [src('map.js'), /const LAYERS = \{([\s\S]+?)\n\};/],
  ];
  const missing = [];
  for (const [code, re] of tables) {
    const body = code.match(re)[1];
    for (const m of body.matchAll(/(?:label: |: |\[')?'((?:[^'\\]|\\.)*)'/g)) {
      const k = m[1];
      if (/^[a-z]+$|^#|^https?:|^<|^\{/.test(k) || /^(map|list|near|mine|settings|fav|todo|done|note|user)$/.test(k)) continue;
      if (!(k in ctx.EN) && /[A-Za-zÀ-ÿ]/.test(k) && !/\{[sxyz]\}/.test(k)) missing.push(k);
    }
  }
  for (const k of ['Autres pays', 'France', 'Italie', 'Espagne', 'Suisse', 'Norvège', 'USA', 'Bulgarie', 'Slovénie', 'français', 'espagnol', 'SO', 'O', 'NO', 'Sombre', 'Clair', 'Système', '★ Favori', 'Fait'])
    if (!(k in ctx.EN)) missing.push(k);
  assert.deepEqual(missing.filter(k => !/OpenStreetMap|OpenTopoMap|Esri|tile|server/.test(k)), []);
});

test('variables et pluriels', () => {
  ctx.S.settings.lang = 'en';
  assert.equal(ctx.t('{n} exits filtrés', { n: 3 }), '3 filtered exits');
  assert.equal(ctx.tn(1, '{n} exit', '{n} exits'), '1 exit');
  assert.equal(ctx.tn(0, '{n} exit', '{n} exits'), '0 exits');
  ctx.S.settings.lang = 'fr';
  assert.equal(ctx.tn(0, '{n} exit', '{n} exits'), '0 exit');
  assert.equal(ctx.t('Inconnu'), 'Inconnu');
});
