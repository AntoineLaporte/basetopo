import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = f => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
const ctx = { console, navigator: {}, document: {}, location: { hostname: 'localhost' } };
vm.runInNewContext(src('core.js') + src('i18n.js') + src('jumps.js') + ';this.parse = parseFlySight; this.analyse = analyseTrack; this.analyseText = analyseText; this.S = S;', ctx);

// Saut simulé à 5 Hz : 10 s au bord, chute libre 8 s, ouverture, voile à 5 m/s jusqu'à 600 m sous l'exit, posé
function simulate() {
  const out = []; let h = 1000, n = 0, t = Date.UTC(2026, 9, 18, 10, 0, 0), v = 0, vn = 0;
  const push = () => { out.push({ t: new Date(t).toISOString(), lat: 46 + n / 111320, lon: 6.5, h, velN: vn, velD: v }); };
  for (let i = 0; i < 50; i++) { push(); t += 200; }
  for (let i = 0; i < 40; i++) { v = Math.min(50, v + 9.8 * 0.2); vn = 4; h -= v * 0.2; n += vn * 0.2; push(); t += 200; }
  while (h > 400) { v = Math.max(5, v - 15 * 0.2); vn = 10; h -= v * 0.2; n += vn * 0.2; push(); t += 200; }
  v = 0; vn = 0; for (let i = 0; i < 25; i++) { push(); t += 200; }
  return out;
}
const fs1 = () => 'time,lat,lon,hMSL,velN,velE,velD,hAcc,vAcc,sAcc,heading,cAcc,gpsFix,numSV\n,(deg),(deg),(m),(m/s),(m/s),(m/s),(m),(m),(m/s),(deg),(deg),,\n'
  + simulate().map(p => `${p.t},${p.lat.toFixed(7)},${p.lon},${p.h.toFixed(3)},${p.velN},0,${p.velD.toFixed(2)},1,1,0.3,0,1,3,12`).join('\n');
const fs2 = () => '$FLYS,1\n$VAR,FIRMWARE_VER,v2\n$COL,GNSS,time,lat,lon,hMSL,velN,velE,velD,hAcc,vAcc,sAcc,numSV\n$UNIT,GNSS,,deg,deg,m,m/s,m/s,m/s,m,m,m/s,\n$DATA\n'
  + simulate().map(p => `$GNSS,${p.t},${p.lat.toFixed(7)},${p.lon},${p.h.toFixed(3)},${p.velN},0,${p.velD.toFixed(2)},1,1,0.3,12`).join('\n');

for (const [name, file] of [['FlySight 1', fs1], ['FlySight 2', fs2]]) {
  test(`trace ${name} : exit, ouverture, posé et profil depuis l'exit`, () => {
    const tr = ctx.analyse(ctx.parse(file()));
    assert.equal(tr.t0.slice(0, 10), '2026-10-18');
    assert.ok(Math.abs(tr.a - 46) < 0.0002, 'exit au bon endroit');
    assert.ok(tr.stats.ff > 6 && tr.stats.ff < 9.5, `chute libre ${tr.stats.ff} s`);
    assert.ok(tr.stats.vmax > 150, `vitesse max ${tr.stats.vmax} km/h`);
    assert.ok(Math.abs(tr.stats.drop - 600) < 15, `dénivelé ${tr.stats.drop} m`);
    assert.ok(tr.pts.length <= 401 && tr.pts[0][0] < 2 && Math.abs(tr.pts[0][1]) < 3, 'profil qui part de l\'exit');
    assert.ok(tr.pts.every((p, i) => !i || p[1] <= tr.pts[i - 1][1] + 0.5), 'toujours en descente');
    assert.equal(tr.geo.length, tr.pts.length); assert.ok(Math.abs(tr.geo[0][0] - tr.a) < 1e-5, 'trajectoire GPS depuis l\'exit');
  });
}
// Wingsuit simulée à 5 Hz : 10 s au bord, mise en vitesse 3 s (finesse < 1), vol plané 40 s (finesse 2), ouverture
function wingsuit() {
  const out = []; let h = 2000, n = 0, t = Date.UTC(2026, 9, 18, 9, 0, 0), v = 0, vn = 0;
  const push = () => out.push(`${new Date(t).toISOString()},${(46 + n / 111320).toFixed(7)},6.5,${h.toFixed(2)},${vn.toFixed(2)},0,${v.toFixed(2)},1,1,0.3,0,1,3,12`);
  const step = () => { h -= v * 0.2; n += vn * 0.2; t += 200; push(); };
  for (let i = 0; i < 50; i++) { t += 200; push(); }
  for (let i = 0; i < 15; i++) { v = Math.min(30, v + 6); vn = Math.min(20, vn + 1.2); step(); }   // plongée : finesse < 1
  for (let i = 0; i < 200; i++) { v = Math.max(15, v - 1); vn = Math.min(30, vn + 1); step(); }    // arc : finesse 2
  for (let i = 0; i < 10; i++) { v = Math.max(5, v - 3); vn = Math.max(8, vn * 0.6); step(); }   // ouverture
  for (let i = 0; i < 100; i++) { v = 5; vn = 9; step(); }
  for (let i = 0; i < 25; i++) { v = 0; vn = 0; t += 200; push(); }
  return 'time,lat,lon,hMSL,velN,velE,velD,hAcc,vAcc,sAcc,heading,cAcc,gpsFix,numSV\n,(deg),(deg),(m),(m/s),(m/s),(m/s),(m),(m),(m/s),(deg),(deg),,\n' + out.join('\n');
}
test('wingsuit : exit, début de l\'arc et ouverture (logique WingsuitAnalyzer)', () => {
  const tr = ctx.analyse(ctx.parse(wingsuit()));
  const s = tr.stats;
  assert.ok(s.arc > 2 && s.arc < 5, `début de l'arc ${s.arc} s`);
  assert.ok(s.ff > 42 && s.ff < 45, `ouverture ${s.ff} s`);
  assert.ok(s.smax > s.vmax, 'vitesse totale > verticale');
  assert.ok(s.gAvg > 1.5 && s.gMax >= 2, `finesse moyenne ${s.gAvg}, max ${s.gMax}`);
  assert.ok(s.arcPt[1] < 0 && s.pullPt[1] < s.arcPt[1], 'points A et O sur la trajectoire');
});
test('BASE : pas d\'arc (finesse < 1 avant l\'ouverture)', () => {
  assert.equal(ctx.analyse(ctx.parse(fs1())).stats.arc, null);
});
test('contrôles : traces BASE et wingsuit validées, sans avertissement GPS', () => {
  for (const f of [fs1, fs2, wingsuit]) { const s = ctx.analyse(ctx.parse(f())).stats; assert.equal(s.valid, true); assert.equal(JSON.stringify([s.issues, s.warn]), '[[],[]]'); }
});
test('contrôles : points sans fix 3D écartés, trace trop courte non validée', () => {
  const lines = fs1().split('\n');
  // gpsFix = 2 sur la moitié des points : ils sont écartés
  const half = lines.map((l, i) => i > 1 && i % 2 ? l.replace(/,3,12$/, ',2,12') : l).join('\n');
  assert.ok(ctx.parse(half).length < ctx.parse(fs1()).length * 0.6);
  // 40 points seulement : moins de 50, pas d'exit
  const s = ctx.analyse(ctx.parse(lines.slice(0, 42).join('\n'))).stats;
  assert.equal(s.valid, false); assert.ok(s.issues.includes('few') && s.issues.includes('noExit'));
});
test('contrôles : GPS imprécis, peu de satellites et trou dans la trace signalés', () => {
  const lines = fs1().split('\n');
  const bad = lines.map((l, i) => i > 2 ? l.replace(/,1,1,0\.3,0,1,3,12$/, ',25,1,0.3,0,1,3,5') : l).filter((l, i) => i < 70 || i > 80).join('\n');
  const s = ctx.analyse(ctx.parse(bad)).stats;
  assert.equal(s.warn.map(w => w.k).sort().join(), 'acc,gap,sv');
});
test('seule la partie saut du fichier est gardée, et elle se relit à l\'identique', () => {
  for (const f of [fs1, fs2]) {
    // 2 min de marche avant l'exit (points calmes) et 1 min après le posé
    const lines = f().split('\n'), head = lines.filter(l => !/\d{4}-\d\d-\d\dT/.test(l)), data = lines.filter(l => /\d{4}-\d\d-\d\dT/.test(l));
    const shift = (l, ms) => l.replace(/\d{4}-\d\d-\d\dT[^,]+/, d => new Date(Date.parse(d) + ms).toISOString());
    const before = Array.from({ length: 600 }, (_, i) => shift(data[0], -(600 - i) * 200)), after = Array.from({ length: 300 }, (_, i) => shift(data[data.length - 1], (i + 1) * 200));
    const full = [...head, ...before, ...data, ...after].join('\n');
    const a = ctx.analyseText(full), b = ctx.analyseText(a.text);
    assert.ok(a.text.length < full.length * 0.5, 'fichier nettement plus court');
    assert.ok(a.text.startsWith(head[0]), 'en-têtes gardés');
    assert.equal(JSON.stringify([b.tr.stats.ff, b.tr.stats.drop, b.tr.stats.valid]), JSON.stringify([a.tr.stats.ff, a.tr.stats.drop, a.tr.stats.valid]));
  }
});
test('fichier qui n\'est pas une trace FlySight', () => {
  assert.throws(() => ctx.parse('bonjour\n1,2,3'), /illisible/);
});
