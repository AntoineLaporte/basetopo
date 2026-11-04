import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = f => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
const ctx = { console, navigator: {}, document: { addEventListener() {} }, location: { hostname: 'localhost' } };
vm.runInNewContext(src('core.js') + src('i18n.js') + src('jumps.js') + src('scout.js')
  + ';this.X = { scoutMargins, scoutNeed, scoutRows, scoutPick, scoutPaths, scoutPath, scoutClear, scoutScore, gridSampler, scoutAxis, analyse: analyseTrack, parse: parseFlySight };', ctx);
const X = ctx.X;

// Début de vol BASE : chute libre vers l'est, 3 m/s d'avance ; 10 s, toutes les 0,5 s
const head = Array.from({ length: 21 }, (_, k) => { const t = k / 2; return [t, 3 * t, 0, -4.9 * t * t]; });

// Terrain 2 km × 2 km, maille 10 m : plateau à 1300 m, paroi de 750 m orientée est en x = 800 m, fond vers 450 m ;
// une colline douce au nord-ouest
function terrain() {
  const G = 10, nx = 201, ny = 201, z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * G, y = j * G;
    let h = x < 800 ? 1300 : x < 805 ? 1300 - (x - 800) * 150 : 550 - Math.min(150, (x - 805) * 0.5);
    h += 80 * Math.exp(-((x - 300) ** 2 + (y - 1600) ** 2) / 2e4);
    z[j * nx + i] = h;
  }
  return { G, nx, ny, z };
}

test('la référence posée sur son propre exit donne 100 %', () => {
  const g = terrain(), z = X.gridSampler(g), p = X.scoutPath(head, 0), ref = X.scoutClear(p, z, 795, 1000, z(795, 1000));
  assert.equal(Math.round(X.scoutScore(X.scoutClear(p, z, 795, 1000, z(795, 1000)), ref)), 100);
  assert.equal(Math.round(X.scoutAxis(head)), 90);
});

test('sur la zone, les propositions sont au bord de la falaise et orientées vers le vide', () => {
  const g = terrain(), z = X.gridSampler(g);
  const ref = X.scoutClear(X.scoutPath(head, 0), z, 795, 1000, z(795, 1000));
  const need = X.scoutNeed(head.slice(1).map(h => h[0]), [0, 0, 0]); // marges nulles : seule la géométrie compte
  const m = { grid: g, zone: [20, 20, 181, 181], paths: X.scoutPaths(head), ref, need };
  const all = X.scoutRows(m, 20, 181), best = X.scoutPick(all);
  assert.ok(best.length >= 3, `${best.length} propositions`);
  for (const c of best) {
    assert.ok(c.x >= 770 && c.x <= 840, `x = ${c.x}`);
    assert.ok(c.dir >= 30 && c.dir <= 150, `direction ${c.dir}°`); // vers l'est (le vide)
  }
  // espacées d'au moins 150 m, la meilleure à 100 %
  for (let a = 0; a < best.length; a++) for (let b = a + 1; b < best.length; b++) assert.ok(Math.hypot(best[a].x - best[b].x, best[a].y - best[b].y) >= 150);
  assert.ok(best[0].score > 90, `score ${best[0].score}`);
  // aucun point du plateau ni du fond de vallée
  assert.ok(all.every(c => c.x > 700 && c.x < 900), 'rien sur le plateau ni en bas');
});

test('la trace FlySight fournit la courbe des 10 premières secondes', () => {
  // 10 s calmes puis chute libre vers le nord à 5 Hz
  const rows = []; let h = 1000, n = 0, v = 0, t = Date.UTC(2026, 9, 18, 10);
  const push = () => rows.push(`${new Date(t).toISOString()},${(46 + n / 111320).toFixed(7)},6.5,${h.toFixed(2)},4,0,${v.toFixed(2)},1,1,0.3,0,1,3,12`);
  for (let i = 0; i < 50; i++) { push(); t += 200; }
  for (let i = 0; i < 100; i++) { v = Math.min(50, v + 9.8 * 0.2); h -= v * 0.2; n += 4 * 0.2; push(); t += 200; }
  while (h > 600) { v = 5; h -= 1; n += 2; push(); t += 200; }
  for (let i = 0; i < 25; i++) { v = 0; push(); t += 200; }
  const csv = 'time,lat,lon,hMSL,velN,velE,velD,hAcc,vAcc,sAcc,heading,cAcc,gpsFix,numSV\n,(deg),(deg),(m),(m/s),(m/s),(m/s),(m),(m),(m/s),(deg),(deg),,\n' + rows.join('\n');
  const hd = X.analyse(X.parse(csv)).head;
  assert.equal(hd.length, 21); assert.equal(hd[20][0], 10);
  assert.ok(Math.abs(hd[20][2] - 40) < 3, `avance ${hd[20][2]} m`);
  assert.ok(hd[20][3] < -350 && hd[20][3] > -500, `hauteur ${hd[20][3]} m`);
  assert.ok(Math.abs(X.scoutAxis(hd)) < 5 || Math.abs(X.scoutAxis(hd) - 360) < 5, 'vers le nord');
});

test('un exit plus petit que la référence passe s\'il laisse la marge exigée', () => {
  // référence : grande paroi verticale (relief précis), marge très positive ; vol : 3 s de chute puis voile (8 m/s, -5 m/s)
  const hd = Array.from({ length: 21 }, (_, k) => { const t = k / 2, f = Math.min(t, 3); return [t, 3 * f + 8 * Math.max(0, t - 3), 0, -4.9 * f * f - 5 * Math.max(0, t - 3)]; });
  const G = 5, nx = 241, ny = 81, mk = f => { const z = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = f(i * G); return { G, nx, ny, z }; };
  const big = mk(x => x < 400 ? 1000 : 0);                                     // paroi de 1000 m
  const small = mk(x => x < 400 ? 500 : x < 405 ? 500 - (x - 400) * 30 : 350 - (x - 405) * 0.3); // 150 m puis pente douce
  const zb = X.gridSampler(big), ref = X.scoutClear(X.scoutPath(hd, 0), zb, 395, 200, zb(395, 200));
  assert.ok(Math.min(...ref.slice(4)) > 30, 'la référence laisse beaucoup de marge');
  const need = X.scoutNeed(hd.slice(1).map(h => h[0]), X.scoutMargins()); // 50 m par défaut
  const m = { grid: small, step: 5, zone: [40, 20, 200, 60], paths: X.scoutPaths(hd), ref, need };
  const best = X.scoutPick(X.scoutRows(m, 20, 60));
  assert.ok(best.length && best[0].score > 90, `score ${best[0]?.score}`);
  assert.ok(best[0].x >= 390 && best[0].x <= 405 && best[0].dir >= 60 && best[0].dir <= 120, `x ${best[0].x}, ${best[0].dir}°`);
});

test('marges exigées : réglées à 1, 5 et 10 s (50 m par défaut), interpolées entre ces instants', () => {
  assert.deepEqual(Array.from(X.scoutMargins()), [50, 50, 50]);
  assert.deepEqual(Array.from(X.scoutNeed([0.5, 1, 3, 5, 7.5, 10], [20, 60, 100])), [10, 20, 40, 60, 80, 100]);
  // une marge plus forte que ce que laisse le relief écarte le point
  const hd = Array.from({ length: 21 }, (_, k) => { const t = k / 2; return [t, 3 * t, 0, -4.9 * t * t]; });
  const G = 5, nx = 241, ny = 41, z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = i * G < 400 ? 500 : 0;
  const g = { G, nx, ny, z }, zz = X.gridSampler(g), ref = X.scoutClear(X.scoutPath(hd, 0), zz, 400, 100, 500);
  const run = mg => X.scoutPick(X.scoutRows({ grid: g, step: 5, zone: [60, 10, 180, 30], paths: X.scoutPaths(hd), ref, need: X.scoutNeed(hd.slice(1).map(h => h[0]), mg) }, 10, 30));
  assert.ok(run([50, 50, 50]).length > 0, 'paroi de 500 m : 50 m de marge suffisent');
  assert.equal(run([50, 50, 600]).length, 0, '600 m de marge à 10 s : impossible');
});
