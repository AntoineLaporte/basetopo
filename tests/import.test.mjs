import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Import massif : carnet CSV (tableur, autre appli) et détection des doublons de traces
const src = f => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
const ctx = { console, navigator: {}, document: {}, location: { hostname: 'localhost' } };
vm.runInNewContext(src('core.js') + src('i18n.js') + src('jumps.js')
  + ';this.S = S; this.parseCsv = parseCsv; this.readLogCsv = readLogCsv; this.parseLogDate = parseLogDate; this.logCsv = logCsv; this.isDupTrack = isDupTrack; this.logType = logType;', ctx);
ctx.S.exits = [{ id: 'kj', n: 'Kjerag', a: 59.0247, o: 6.5772 }, { id: 'ei', n: 'Éiger Nordwand', a: 46.577, o: 8.005 }];

test('CSV : séparateurs, guillemets, BOM', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseCsv('﻿a;b;c\r\n1;"x;y";"il a dit ""go"""\r\n\r\n'))), [['a', 'b', 'c'], ['1', 'x;y', 'il a dit "go"']]);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseCsv('a,b\n"multi\nligne",2'))), [['a', 'b'], ['multi\nligne', '2']]);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseCsv('a\tb\n1\t2'))), [['a', 'b'], ['1', '2']]);
});
test('dates lues dans les formats courants', () => {
  assert.equal(ctx.parseLogDate('2024-07-21'), '2024-07-21');
  assert.equal(ctx.parseLogDate('21/07/2024'), '2024-07-21');
  assert.equal(ctx.parseLogDate('21.07.24'), '2024-07-21');
  assert.equal(ctx.parseLogDate('07/21/2024'), '2024-07-21', 'mois en premier quand le jour est > 12');
  assert.equal(ctx.parseLogDate('45494'), '2024-07-21', 'date Excel');
  assert.equal(ctx.parseLogDate('31/02/2024'), null);
  assert.equal(ctx.parseLogDate('hier'), null);
});
test('types : noms et abréviations', () => {
  assert.equal(ctx.logType('SU'), 'Slider up');
  assert.equal(ctx.logType('wingsuit'), 'Wingsuit');
  assert.equal(ctx.logType('PCA'), 'Static line / PCA');
  assert.equal(ctx.logType(''), '');
  assert.equal(ctx.logType('Tandem'), null);
});
test('carnet CSV : exits reliés par nom ou coordonnées, doublons et lignes sans date écartés', () => {
  const csv = 'Date;Lieu;Latitude;Longitude;Type;Matériel;Vent;Commentaires;Hauteur\n'
    + '21/07/2024;kjerag;;;SU;Ace 230;calme;super;\n'
    + '22/07/2024;Spot inconnu;59.0249;6.5770;Tandem;;;;\n'
    + '23/07/2024;Petit pont;;;SD;;;;45 m\n'
    + 'pas de date;Kjerag;;;;;;;\n'
    + '21/07/2024;Kjerag;;;SU;Ace 230;calme;super;\n';
  const r = ctx.readLogCsv(csv, []);
  assert.equal(r.jumps.length, 3);
  assert.equal(r.skip.dup, 1); assert.equal(r.skip.date, 1);
  const [a, b, c] = r.jumps;
  assert.deepEqual([a.exitId, a.date, a.type, a.gear, a.wind, a.note], ['kj', '2024-07-21', 'Slider up', 'Ace 230', 'calme', 'super']);
  assert.equal(b.exitId, 'kj', 'relié par coordonnées'); assert.match(b.note, /Tandem/);
  assert.equal(c.exitId, null); assert.equal(c.exitName, 'Petit pont'); assert.match(c.note, /45 m/);
  assert.equal(ctx.readLogCsv(csv, r.jumps).jumps.length, 0, 'réimporter le même fichier n\'ajoute rien');
});
test('carnet CSV sans colonne date : erreur claire', () => {
  assert.throws(() => ctx.readLogCsv('exit;note\nKjerag;x', []), /date/);
});
test('export CSV relu à l\'identique par l\'import', () => {
  const jumps = ctx.readLogCsv('date,exit,note\n2024-07-21,Éiger Nordwand,"virgule, et ""guillemets"""\n2024-08-01,Ailleurs,\n', []).jumps;
  const back = ctx.readLogCsv(ctx.logCsv(jumps), []).jumps;
  assert.deepEqual(back.map(j => [j.date, j.exitId, j.exitName, j.note]), jumps.map(j => [j.date, j.exitId, j.exitName, j.note]));
});
test('trace déjà importée reconnue (exit à moins de 5 s)', () => {
  const jumps = [{ track: { t0: '2026-10-18T10:00:10.000Z' } }];
  assert.equal(ctx.isDupTrack({ t0: '2026-10-18T10:00:12.000Z' }, jumps), true);
  assert.equal(ctx.isDupTrack({ t0: '2026-10-18T10:05:00.000Z' }, jumps), false);
});
