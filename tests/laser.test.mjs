import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { console };
vm.runInNewContext(fs.readFileSync(new URL('../public/js/core.js', import.meta.url), 'utf8') + ';this.f = laserTablesFromWiki;', ctx);
const parse = s => JSON.parse(JSON.stringify(ctx.f(s)));

test('tableau « Infos laser » : hauteur puis avancée, une ligne par mesure', () => {
  const wiki = `== Accès ==\nTexte.\n== Infos laser ==\n{| class="wikitable"\n! Hauteur !! Avancée\n|-\n| 20 m || 5 m\n|-\n| 50 || 12,5\n|-\n| style="x" | -100 || 18\n|}\n== Saut ==`;
  assert.deepEqual(parse(wiki), [{ title: 'Infos laser', pts: [{ h: 20, d: 5 }, { h: 50, d: 12.5 }, { h: 100, d: 18 }] }]);
});
test('cellules une par ligne, titre du tableau, et tableau sans laser ignoré', () => {
  const wiki = `{| class="wikitable"\n|+ Infos laser\n|-\n! Delta H\n! Distance\n|-\n| 10\n| 3\n|-\n| 80\n| 20\n|}\n== Accès ==\n{|\n| 1 || 2\n|-\n| 3 || 4\n|}`;
  assert.deepEqual(parse(wiki), [{ title: 'Infos laser', pts: [{ h: 10, d: 3 }, { h: 80, d: 20 }] }]);
});
test('mot laser juste avant le tableau, valeurs avec unités ; un seul point = pas de courbe', () => {
  assert.equal(parse(`Mesures au laser :\n{|\n| 30m || 8m\n|-\n| 60 m || 14 m\n|}`)[0].pts.length, 2);
  assert.deepEqual(parse(`== Infos laser ==\n{|\n| 30 || 8\n|}`), []);
});
