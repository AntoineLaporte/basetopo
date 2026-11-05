// ===== Chercher des exits avec un vol de référence =====
// On prend les 10 premières secondes d'un vol du carnet (courbe de référence : position et hauteur depuis l'exit),
// puis, sur la zone visible de la carte, on pose ce début de vol depuis chaque point du relief et dans chaque direction.
// À chaque instant on mesure la marge entre la trajectoire et le terrain (relief national en France, Suisse et Norvège,
// voir dem.js ; Terrarium ~30 m ailleurs).
// Marge = hauteur du pilote au-dessus du sol juste en dessous de lui. Un point est « probable » quand elle reste au moins
// égale aux marges choisies à 1, 5 et 10 s (50 m par défaut, interpolées entre ces instants, voir scoutNeed).
// La marge mesurée sur l'exit réel du vol de référence départage, à score égal, les reliefs qui lui ressemblent le plus.
const SCOUT_DIRS = 24;          // directions testées (tous les 15°)
const SCOUT_STEP = 10;          // m : maille des points testés par défaut (la grille de terrain en donne une plus fine)
const SCOUT_MAX = 50000;        // m : côté maximal de la zone
const SCOUT_FINE = 4000;        // m : jusqu'à ce côté, tous les points de la grille de relief sont testés ;
                                // au-delà, un premier passage tous les côté/1000 m, puis on affine autour des meilleurs
const SCOUT_WIDE_MIN = 10;      // score minimal du premier passage (large) pour être affiné
const SCOUT_SEEDS = 50;         // points du premier passage autour desquels on télécharge le relief détaillé
const SCOUT_PATCH = 80;         // m : rayon de recherche autour de chacun (le relief est pris un peu plus large)
const SCOUT_PATCH_G = 2;        // m : maille du relief détaillé
const SCOUT_CUT = 40;           // m : manque de marge au-delà duquel une direction est abandonnée
const SCOUT_SIGMA = 10;         // m : écart (moyenne quadratique du manque de marge) qui fait tomber le score à 37 %
const SCOUT_MIN = 40;           // score minimal pour être proposé
const SCOUT_SEP = 150;          // m : distance minimale entre deux propositions
const SCOUT_N = 10;             // propositions affichées
const SCOUT_MARGIN_T = [1, 5, 10]; // s : instants où la marge exigée se règle
const SCOUT_MARGIN = 50;           // m : marge exigée par défaut à chacun de ces instants
const SCOUT_DURS = [3, 5, 10];  // s : durées de vol comparables, au choix

// --- Calculs (sans carte ni réseau, testés dans tests/scout.test.mjs) ---
const scoutAxis = head => { const l = head[head.length - 1]; return (Math.atan2(l[1], l[2]) * 180 / Math.PI + 360) % 360; };
// Positions du début de vol tourné de `rot` degrés (sens horaire) : [est, nord, hauteur] pour t > 0
function scoutPath(head, rot) {
  const r = rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return head.filter(h => h[0] > 0).map(([, e, n, dh]) => [e * c + n * s, -e * s + n * c, dh]);
}
// Marge (m) entre la trajectoire partie du point (x, y) et le terrain z(est, nord) ; null si le terrain manque
function scoutClear(path, z, x, y, z0) {
  const out = [];
  for (const [e, n, dh] of path) { const g = z(x + e, y + n); out.push(g == null || !Number.isFinite(g) ? null : z0 + dh - g); }
  return out;
}
// Score 0–100 : 100 quand la marge sous le vol est partout au moins celle de l'exit de référence ;
// il baisse avec le manque de marge (moyenne quadratique, SCOUT_SIGMA).
function scoutScore(clear, ref) {
  let s2 = 0, n = 0;
  for (let k = 0; k < ref.length; k++) { if (clear[k] == null || ref[k] == null) return 0; const d = Math.max(0, ref[k] - clear[k]); s2 += d * d; n++; }
  return n ? 100 * Math.exp(-Math.sqrt(s2 / n) / SCOUT_SIGMA) : 0;
}
// Écart (m, moyenne quadratique) entre les deux courbes de marge : sert à classer, à score égal, les reliefs
// qui ressemblent le plus à celui de l'exit de référence
function scoutDiff(clear, ref) {
  let s2 = 0; for (let k = 0; k < ref.length; k++) s2 += (clear[k] - ref[k]) ** 2;
  return Math.sqrt(s2 / ref.length);
}
// Grille de terrain en mètres locaux : z[j * nx + i] au point (i * G, j * G) depuis le coin sud-ouest
function gridSampler(g) {
  return (e, n) => {
    const fx = e / g.G, fy = n / g.G, i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.ny - 1) return null;
    const dx = fx - i, dy = fy - j, k = j * g.nx + i, z = g.z;
    return (z[k] * (1 - dx) + z[k + 1] * dx) * (1 - dy) + (z[k + g.nx] * (1 - dx) + z[k + g.nx + 1] * dx) * dy;
  };
}
// Marge exigée à chaque instant du vol : réglée à 1, 5 et 10 s, interpolée entre ces instants (0 m au départ)
const scoutMargins = () => { const v = S.settings?.scoutMargins; return SCOUT_MARGIN_T.map((_, i) => Number.isFinite(v?.[i]) ? v[i] : SCOUT_MARGIN); };
function scoutNeed(times, margins) {
  const T = [0, ...SCOUT_MARGIN_T], V = [0, ...margins];
  return times.map(t => {
    if (t >= T[T.length - 1]) return V[V.length - 1];
    let i = 1; while (t > T[i]) i++;
    return V[i - 1] + (V[i] - V[i - 1]) * (t - T[i - 1]) / (T[i] - T[i - 1]);
  });
}
// Parcourt les points de la zone (rangées j0 à j1 de la grille) ; garde pour chacun sa meilleure direction.
// m = { grid, zone: [i0, j0, i1, j1] (indices de grille), paths: [{ dir, path }], ref: marges de la référence }
function scoutRows(m, j0, j1, out = []) {
  const need = m.need, z = gridSampler(m.grid), g = m.grid, [i0, , i1] = m.zone, every = Math.max(1, Math.round((m.step || SCOUT_STEP) / g.G));
  for (let j = j0; j < j1; j += every) for (let i = i0; i < i1; i += every) {
    const x = i * g.G, y = j * g.G, z0 = g.z[j * g.nx + i];
    let best = null;
    for (const { dir, path } of m.paths) {
      // abandon rapide : dès qu'un instant manque de plus de SCOUT_CUT m de marge par rapport à la référence
      const c = []; let ok = true;
      for (let k = 0; k < path.length; k++) {
        const gz = z(x + path[k][0], y + path[k][1]);
        if (gz == null) { ok = false; break; }
        c.push(z0 + path[k][2] - gz);
        if (need[k] - c[k] > SCOUT_CUT) { ok = false; break; }
      }
      if (!ok) continue;
      const sc = scoutScore(c, need), diff = scoutDiff(c, m.ref);
      if (!best || scoutBetter({ score: sc, diff }, best)) best = { score: sc, diff, dir, clear: c };
    }
    // premier passage d'une grande zone (m.lite) : sans les marges détaillées, pour garder peu de mémoire
    if (best && best.score >= (m.min ?? SCOUT_MIN)) out.push(m.lite ? { x, y, z0, score: best.score, diff: best.diff, dir: best.dir } : { x, y, z0, ...best });
    else if (best && (!m.best || best.score > m.best.score)) m.best = { x, y, z0, ...best };
  }
  return out;
}
// Classement : score par tranches de 5 %, puis ressemblance avec le relief de l'exit de référence
const scoutRank = (a, b) => Math.round(b.score / 5) - Math.round(a.score / 5) || a.diff - b.diff;
const scoutBetter = (a, b) => scoutRank(a, b) < 0;
// Meilleures propositions, à au moins SCOUT_SEP m les unes des autres
function scoutPick(list, n = SCOUT_N, sep = SCOUT_SEP) {
  const sorted = [...list].sort(scoutRank), out = [];
  for (const c of sorted) {
    if (out.some(o => Math.hypot(o.x - c.x, o.y - c.y) < sep)) continue;
    out.push(c); if (out.length >= n) break;
  }
  return out;
}
const scoutPaths = head => { const ax = scoutAxis(head); return Array.from({ length: SCOUT_DIRS }, (_, k) => { const dir = k * 360 / SCOUT_DIRS; return { dir, path: scoutPath(head, dir - ax) }; }); };

// --- Terrain : tuiles Terrarium déjà utilisées par l'app (map.js, demTile), lues sans attente une fois chargées ---
async function demSampler(s, w, n, e) {
  // zoom le plus fin qui tient en 64 tuiles (grande zone : tuiles moins détaillées)
  let Z = DEM_Z;
  const cnt = z => { const N = 2 ** z, tx = lon => (lon + 180) / 360 * N, ty = lat => { const sn = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * N; }; return (Math.floor(tx(e)) - Math.floor(tx(w)) + 1) * (Math.floor(ty(s)) - Math.floor(ty(n)) + 1); };
  while (Z > 10 && cnt(Z) > 64) Z--;
  const N = 2 ** Z, tx = lon => (lon + 180) / 360 * N, ty = lat => { const sn = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * N; };
  const x0 = Math.floor(tx(w)), x1 = Math.floor(tx(e)), y0 = Math.floor(ty(n)), y1 = Math.floor(ty(s));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) throw new Error('zone');
  const tiles = new Map(), jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(demTile(x, y, Z).then(d => tiles.set(x + '/' + y, d)));
  await Promise.all(jobs);
  const px = (X, Y) => { const d = tiles.get(Math.floor(X / 256) + '/' + Math.floor(Y / 256)); if (!d) return NaN; const i = ((Y & 255) * 256 + (X & 255)) * 4; return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768; };
  return (lat, lon) => {
    const fx = tx(lon) * 256 - .5, fy = ty(lat) * 256 - .5, X = Math.floor(fx), Y = Math.floor(fy), dx = fx - X, dy = fy - Y;
    return (px(X, Y) * (1 - dx) + px(X + 1, Y) * dx) * (1 - dy) + (px(X, Y + 1) * (1 - dx) + px(X + 1, Y + 1) * dx) * dy;
  };
}
// Grille en mètres autour d'un coin sud-ouest o, avec une marge pour la trajectoire.
// Relief national (dem.js) si possible, maille 5 m ; sinon Terrarium, maille 10 m.
async function demGrid(o, wM, hM, coarse, side = 0) {
  const k = 111320 * Math.cos(o.lat * Math.PI / 180);
  const { zAt, src, fine } = await (coarse ? demTerrarium : demZone)(o.lat - .0005, o.lng - .0005, o.lat + hM / 111320 + .0005, o.lng + wM / k + .0005);
  // maille : 5 m (relief national) ou 10 m, plus large pour une grande zone (≤ ~2000 points de côté)
  const G = Math.max(fine ? 5 : 10, Math.ceil(side / 2000)), nx = Math.ceil(wM / G) + 1, ny = Math.ceil(hM / G) + 1;
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = zAt(o.lat + j * G / 111320, o.lng + i * G / k);
  // trous du relief national (mer, lacs, bords de dalle) : bouchés avec Terrarium
  if (fine && z.some(v => !Number.isFinite(v))) {
    const t = await demSampler(o.lat - .0005, o.lng - .0005, o.lat + hM / 111320 + .0005, o.lng + wM / k + .0005);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!Number.isFinite(z[j * nx + i])) z[j * nx + i] = t(o.lat + j * G / 111320, o.lng + i * G / k);
  }
  if (z.some(v => !Number.isFinite(v))) throw new Error('dem');
  return { G, nx, ny, z, o, src, fine };
}

const demTerrarium = async (s, w, n, e) => ({ zAt: await demSampler(s, w, n, e), src: 'Terrarium ~30 m', fine: false });

// --- Écran : panneau en bas de la carte, propositions numérotées ---
const SC = { dur: 10, j: null, head: null, ref: null, res: null, sel: 0, layer: null, seq: 0, msg: null, box: null };
async function startScout(jumpId) {
  const j = S.jumps.find(x => x.id === jumpId); if (!topViewOk(j)) return;
  // traces importées avant la version 1.10 : la courbe de début de vol est recalculée depuis le fichier gardé
  if (!j.track.head?.length) {
    const raw = await trackFile(j.id);
    try { const r = analyseText(raw.text); j.track = r.tr; await DB.put('tracks', { ...raw, text: r.text }); await saveJump(j); } catch { return toast(t('Réimporte la trace de ce saut pour chercher des exits')); }
  }
  if (j.track.head.length < 5) return toast(t('Trace trop courte après l’exit'));
  clearScout(); clearDrape(); clearJumpOnMap();
  Object.assign(SC, { j, head: scoutHead(j, SC.dur), ref: null, res: null, sel: 0, msg: null });
  go('#/map');
  setTimeout(() => { M.map.invalidateSize(); scoutPanel(); }, 120);
}
const scoutHead = (j, dur) => j.track.head.filter(h => h[0] <= dur + 1e-9);
// Zone de recherche : la carte visible au-dessus du panneau
function scoutBounds() {
  const sz = M.map.getSize(), sh = ($('#sheet').hidden ? 0 : $('#sheet').offsetHeight) + 16;
  return L.latLngBounds(M.map.containerPointToLatLng([10, 90]), M.map.containerPointToLatLng([sz.x - 10, Math.max(140, sz.y - sh)]));
}
// Marge sous le vol depuis l'exit réel du vol de référence (sur relief grossier si coarse)
async function scoutRefClear(head, R, coarse) {
  const e0 = { lat: SC.j.track.a, lng: SC.j.track.o }, k0 = 111320 * Math.cos(e0.lat * Math.PI / 180);
  const rg = await demGrid({ lat: e0.lat - R / 111320, lng: e0.lng - R / k0 }, 2 * R, 2 * R, coarse), rz = gridSampler(rg);
  return { clear: scoutClear(scoutPath(head, 0), rz, R, R, rz(R, R)), src: rg.src, fine: rg.fine };
}
// Relief détaillé autour d'un point : carré de 2H m de côté, maille SCOUT_PATCH_G m, source nationale id ;
// les trous (mer et lacs sans donnée au bord des fjords, bords de dalle) sont bouchés par fb (Terrarium)
async function scoutPatch(id, lat, lng, H, fb) {
  const k = 111320 * Math.cos(lat * Math.PI / 180), s = lat - H / 111320, w = lng - H / k, n = lat + H / 111320, e = lng + H / k;
  const zAt = await (id === 'ch' ? DEM_SRC.ch.load(s, w, n, e) : DEM_SRC[id].load(s, w, n, e, SCOUT_PATCH_G));
  const G = SCOUT_PATCH_G, nx = Math.ceil(2 * H / G) + 1, z = new Float32Array(nx * nx);
  let holes = 0;
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) {
    const la = s + j * G / 111320, lo = w + i * G / k, v = zAt(la, lo);
    z[j * nx + i] = Number.isFinite(v) ? v : (holes++, fb ? fb(la, lo) : NaN);
  }
  if (holes > z.length / 2 || z.some(v => !Number.isFinite(v))) throw new Error('trous');
  return { G, nx, ny: nx, z, o: { lat: s, lng: w }, k };
}
// Lance fn sur chaque élément, n à la fois
async function inPool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }));
}
// Recherche en deux temps :
// 1. toute la zone sur les tuiles Terrarium (légères, ~30 m) : la marge exigée y est plafonnée à celle de l'exit de
//    référence mesurée sur le même relief (les parois y sont lissées), et on garde les SCOUT_SEEDS meilleurs points ;
// 2. en France, Suisse et Norvège, relief national détaillé téléchargé seulement autour de ces points, où l'on
//    cherche le meilleur départ avec les marges choisies. Ailleurs, l'étape 1 donne le résultat (marges choisies).
async function scoutRun() {
  SC.diag = null;
  const seq = ++SC.seq, b = scoutBounds(), sw = b.getSouthWest(), ne = b.getNorthEast();
  const k = 111320 * Math.cos(sw.lat * Math.PI / 180), wM = (ne.lng - sw.lng) * k, hM = (ne.lat - sw.lat) * 111320;
  if (wM > SCOUT_MAX || hM > SCOUT_MAX) return toast(t('Zoome davantage : la zone doit faire moins de {n} km de côté', { n: SCOUT_MAX / 1000 }));
  clearScoutLayer(); SC.res = null; SC.box = b;
  SC.layer = L.layerGroup([L.rectangle(b, { color: '#fff', weight: 1.5, dashArray: '6 6', fill: false, interactive: false })]).addTo(M.map);
  scoutPanel(t('Chargement du relief…'));
  const head = SC.head = scoutHead(SC.j, SC.dur), R = Math.max(...head.map(h => Math.hypot(h[1], h[2]))) + 30;
  const times = head.filter(h => h[0] > 0).map(h => h[0]), need = SC.need = scoutNeed(times, scoutMargins());
  const paths = scoutPaths(head), yieldUI = () => new Promise(r => setTimeout(r));
  try {
    // 1. toute la zone, relief Terrarium
    const side = Math.max(wM, hM), o = { lat: sw.lat - R / 111320, lng: sw.lng - R / k };
    const grid = await demGrid(o, wM + 2 * R, hM + 2 * R, true, side), G = grid.G, kg = 111320 * Math.cos(o.lat * Math.PI / 180);
    if (seq !== SC.seq) return;
    const refT = await scoutRefClear(head, R, true);
    if (seq !== SC.seq) return;
    // relief national choisi point par point (une zone à cheval sur la côte ou une frontière en profite aussi)
    const toLL = (gx, gy) => [o.lat + gy / 111320, o.lng + gx / kg], srcAt = (gx, gy) => { const x = reliefSource(...toLL(gx, gy))?.id; return DEM_SRC[x] ? x : null; };
    const zg = gridSampler(grid), fb = (la, lo) => zg((lo - o.lng) * kg, (la - o.lat) * 111320) ?? NaN;
    const two = [[0, 0], [grid.nx * G, 0], [0, grid.ny * G], [grid.nx * G, grid.ny * G], [grid.nx * G / 2, grid.ny * G / 2]].some(p => srcAt(...p)), wide = side > SCOUT_FINE, step = wide ? Math.max(G, Math.round(side / 1000)) : G;
    const m = { grid, step, lite: two || wide, min: two || wide ? SCOUT_WIDE_MIN : SCOUT_MIN, paths, ref: refT.clear,
      need: two ? need.map((v, i) => Math.min(v, refT.clear[i] ?? v)) : need,
      zone: [Math.ceil(R / G), Math.ceil(R / G), grid.nx - Math.ceil(R / G), grid.ny - Math.ceil(R / G)] };
    let found = [];
    const [, j0, , j1] = m.zone, chunk = 6 * Math.max(1, Math.round(step / G));
    for (let j = j0; j < j1; j += chunk) {
      scoutRows(m, j, Math.min(j1, j + chunk), found);
      scoutPanel(t('Recherche large… {p} %', { p: Math.round((j - j0) / (j1 - j0) * 100) }));
      await yieldUI(); if (seq !== SC.seq) return;
    }
    let best = m.best;
    SC.ref = refT.clear; SC.src = refT.src; SC.coarse = true;
    if (!two && wide) {
      // sans relief national, grande zone : on reprend chaque maille autour des meilleurs points, sur toute la grille
      const seeds = scoutPick(found, 80, step * 2), out = [], r = Math.ceil(step / G), [zi0, zj0, zi1, zj1] = m.zone;
      best = null;
      for (let s = 0; s < seeds.length; s++) {
        const i = Math.round(seeds[s].x / G), j = Math.round(seeds[s].y / G), pm = { ...m, best: null, step: G, lite: false, min: SCOUT_MIN, zone: [Math.max(zi0, i - r), 0, Math.min(zi1, i + r + 1), 0] };
        scoutRows(pm, Math.max(zj0, j - r), Math.min(zj1, j + r + 1), out);
        if (pm.best && (!best || pm.best.score > best.score)) best = pm.best;
        if (s % 10 === 9) { await yieldUI(); if (seq !== SC.seq) return; }
      }
      found = out;
    }
    if (two) {
      // 2. relief détaillé autour des meilleurs points
      const seeds = scoutPick(found, SCOUT_SEEDS, SCOUT_SEP), fine = [], used = new Set(), errs = new Map();
      SC.diag = { seeds: seeds.length, ok: 0, err: '' };
      if (seeds.length) {
        const ref = await scoutRefClear(head, R, false), H = R + SCOUT_PATCH, W = Math.round(SCOUT_PATCH / SCOUT_PATCH_G);
        let done = 0, ok = 0; best = null;
        await inPool(seeds, 4, async sd => {
          if (seq !== SC.seq) return;
          const [lat, lng] = toLL(sd.x, sd.y), id = srcAt(sd.x, sd.y);
          try {
            if (!id) throw new Error('hors couverture');
            const p = await scoutPatch(id, lat, lng, H, fb), c = Math.round(H / p.G), pm = { grid: p, step: p.G, min: SCOUT_MIN, paths, ref: ref.clear, need, zone: [c - W, 0, c + W + 1, 0] }, out = [];
            scoutRows(pm, c - W, c + W + 1, out); ok++;
            const put = r => { const ll = [p.o.lat + r.y / 111320, p.o.lng + r.x / p.k]; return { ...r, ll, x: (ll[1] - o.lng) * kg, y: (ll[0] - o.lat) * 111320 }; };
            fine.push(...out.map(put));
            if (pm.best && (!best || pm.best.score > best.score)) best = put(pm.best);
            used.add(DEM_SRC[id].name);
          } catch (e) { const r = e.message === 'dem' ? demLastErr || 'service' : e.message; errs.set(r, (errs.get(r) || 0) + 1); }
          scoutPanel(t('Relief détaillé autour des meilleurs points… {n}/{t}', { n: ++done, t: seeds.length }));
        });
        if (seq !== SC.seq) return;
        SC.diag = { seeds: seeds.length, ok, err: [...errs].map(([r, n]) => `${r} (${n})`).join(', ') };
        if (ok) { found = fine; SC.ref = ref.clear; SC.src = [...used, ...(used.has(ref.src) ? [] : [t('référence : {src}', { src: ref.src })])].join(', '); SC.coarse = false; }
        else { found = found.filter(c => c.score >= SCOUT_MIN && c.clear); best = null; }
      } else found = [];
    }
    const named = S.exits;
    // rien au-dessus du seuil : on montre quand même le meilleur point, signalé comme peu probable
    const picked = found.length ? scoutPick(found) : best?.clear ? [{ ...best, weak: true }] : [];
    SC.res = picked.map(c => {
      const ll = c.ll || toLL(c.x, c.y);
      const near = named.map(e => ({ e, d: dist({ lat: ll[0], lon: ll[1] }, e) })).sort((a, b) => a.d - b.d)[0];
      return { ...c, ll, known: near && near.d < 150 ? near.e : null };
    });
    SC.sel = 0; scoutDraw(); scoutPanel();
  } catch (err) {
    if (seq === SC.seq) scoutPanel(err.message === 'zone' ? t('Zoome davantage : la zone doit faire moins de {n} km de côté', { n: SCOUT_MAX / 1000 }) : t('Relief indisponible (hors ligne ?)'));
  }
}
// Début de vol posé sur la carte depuis une proposition
function scoutLine(c) {
  const p = scoutPath(SC.head, c.dir - scoutAxis(SC.head)), k = 111320 * Math.cos(c.ll[0] * Math.PI / 180);
  return [c.ll, ...p.map(([e, n]) => [c.ll[0] + n / 111320, c.ll[1] + e / k])];
}
function scoutDraw() {
  clearScoutLayer();
  const L1 = [L.rectangle(SC.box, { color: '#fff', weight: 1.5, dashArray: '6 6', fill: false, interactive: false })];
  (SC.res || []).forEach((c, i) => {
    const on = i === SC.sel;
    L1.push(L.polyline(scoutLine(c), { color: on ? '#FFAB40' : '#fff', weight: on ? 5 : 3, opacity: on ? 1 : .8, interactive: false }));
    const mk = L.marker(c.ll, { icon: L.divIcon({ className: 'scout-pin' + (on ? ' on' : ''), html: `<i>${i + 1}</i>`, iconSize: [26, 26] }), keyboard: false, zIndexOffset: on ? 1000 : 0 });
    mk.on('click', ev => { L.DomEvent.stopPropagation(ev); SC.sel = i; scoutDraw(); scoutPanel(); });
    L1.push(mk);
  });
  SC.layer = L.layerGroup(L1).addTo(M.map);
}
// sans changer le zoom (on reste dans la vue de la recherche) : décale la carte seulement si le point choisi
// est caché sous le panneau ou hors de l'écran
function scoutFit(ll) {
  const sz = M.map.getSize(), sh = $('#sheet').offsetHeight + 16, top = 90, p = M.map.latLngToContainerPoint(ll);
  const dx = p.x < 40 ? p.x - 40 : p.x > sz.x - 40 ? p.x - (sz.x - 40) : 0, dy = p.y < top + 20 ? p.y - top - 20 : p.y > sz.y - sh - 30 ? p.y - (sz.y - sh - 30) : 0;
  if (dx || dy) M.map.panBy([dx, dy], { animate: true });
}
function scoutPanel(msg) {
  const j = SC.j, e = exitById(j.exitId), r = SC.res, c = r?.[SC.sel];
  let body;
  if (msg) body = `<p class="small muted" style="margin:8px 0 0">${esc(msg)}</p>`;
  else if (!r) body = `<p style="margin:6px 0 0">${t('Cadre la zone à explorer sur la carte (moins de {n} km de côté), puis lance la recherche.', { n: SCOUT_MAX / 1000 })}</p>`;
  else if (!r.length) body = `<p style="margin:6px 0 0">${t('Aucun point de cette zone ne laisse la marge exigée sous le vol pendant les {s} premières secondes.', { s: SC.dur })}</p>`;
  else {
    const info = x => [fr(Math.round(x.score)) + ' %', fr(Math.round(x.z0)) + ' m', t('vers {d}', { d: compass(x.dir) }), x.known ? t('exit connu : {n}', { n: x.known.n }) : null].filter(Boolean).join(' · ');
    body = `<div class="chips wrap" style="margin-top:8px">${r.map((x, i) => `<button class="chip" data-act="scoutSel" data-v="${i}" aria-pressed="${i === SC.sel}">${i + 1}. ${fr(Math.round(x.score))} %</button>`).join('')}</div>
      ${c.weak ? `<div class="small" style="color:var(--orange)">${t('Aucun point ne convient vraiment : voici le moins mauvais. Essaie une durée plus courte ou des marges plus faibles.')}</div>` : ''}
      <div class="small"><b>${SC.sel + 1}.</b> ${esc(info(c))}</div>
      <div class="small">${t('Hauteur au-dessus du sol')} : ${SCOUT_MARGIN_T.filter(T => T <= SC.dur).map(T => { const k = SC.head.filter(h => h[0] > 0).findIndex(h => Math.abs(h[0] - T) < 1e-6); return k < 0 ? '' : `${T} s <b>${fr(Math.round(c.clear[k]))} m</b>`; }).filter(Boolean).join(' · ')}</div>
      <canvas id="cScout" style="width:100%;height:150px;margin-top:4px"></canvas>
      <div class="small muted"><span style="color:#FFAB40">■</span> ${t('vol')} <span style="color:var(--muted)">■</span> ${t('sol sous le vol')} <span style="color:var(--red)">■</span> ${t('hauteur minimale exigée')}· ${t('relief {src}', { src: SC.src })}</div>
      <div class="row wrap" style="margin-top:8px"><button class="btn primary" data-act="scoutDrape">${t('Plaquer le vol ici')}</button><button class="btn" data-act="scoutAdd">${t('Ajouter comme exit')}</button></div>`;
  }
  if (r && SC.coarse) body += `<div class="small" style="color:var(--orange);margin-top:6px">${t('Relief à ~30 m : les parois y sont lissées en pentes, de vraies falaises peuvent ne pas ressortir.')}</div>`;
  // ce qui s'est passé avec le relief détaillé, pour comprendre une recherche vide
  const d = SC.diag;
  if (r && d && (SC.coarse || d.err)) body += `<div class="small muted" style="margin-top:4px">${d.seeds ? t('Relief détaillé lu autour de {ok} points sur {n}.', { ok: d.ok, n: d.seeds }) + (d.err ? ' ' + t('Échecs : {e}', { e: esc(d.err) }) : '') : t('La recherche large n’a retenu aucun point à vérifier en détail.')}</div>`;
  $('#sheet').innerHTML = `<div class="sheet-in">
    <div class="row" style="align-items:center"><div style="flex:1;min-width:0"><b>${t('Chercher des exits')}</b>
    <span class="muted small">${esc([e?.n || j.exitName, j.date].filter(Boolean).join(' · '))}</span></div>
    <button class="iconbtn" data-act="scoutClose" aria-label="${t('Fermer')}">✕</button></div>
    <div class="chips" style="margin-top:6px"><span class="small muted" style="align-self:center">${t('Début du vol comparé')}</span>${SCOUT_DURS.map(d => `<button class="chip" data-act="scoutDur" data-v="${d}" aria-pressed="${SC.dur === d}">${d} s</button>`).join('')}</div>
    <div class="row" style="gap:6px;align-items:center;flex-wrap:nowrap"><span class="small muted">${t('Marge exigée')}</span>${scoutMargins().map((v, i) => `<label class="small" style="white-space:nowrap">${SCOUT_MARGIN_T[i]} s <input type="number" step="5" data-scout-margin="${i}" value="${v}" style="width:52px;min-width:0;padding:2px 4px;font-size:14px"> m</label>`).join('')}</div>${body}
    ${msg ? '' : `<div class="row wrap" style="margin-top:8px"><button class="btn ${r ? '' : 'primary'}" data-act="scoutRun">${t(r ? 'Chercher dans la zone visible' : 'Chercher ici')}</button></div>`}</div>`;
  $('#sheet').hidden = false;
  if (c) {
    // profil : altitude du vol depuis l'exit (en haut à gauche), sol sous le vol et hauteur minimale exigée,
    // en fonction de la distance horizontale parcourue
    const h = SC.head.filter(q => q[0] > 0), x = [0, ...h.map(q => Math.hypot(q[1], q[2]))];
    const fly = [c.z0, ...h.map(q => c.z0 + q[3])], ground = [c.z0, ...h.map((q, k) => c.z0 + q[3] - c.clear[k])];
    const min = [c.z0, ...ground.slice(1).map((g, k) => g + SC.need[k])];
    const dots = SCOUT_MARGIN_T.map(T => h.findIndex(q => Math.abs(q[0] - T) < 1e-6)).filter(k => k >= 0).map(k => ({ x: x[k + 1], y: fly[k + 1], color: '--c-alt', label: h[k][0] + ' s' }));
    makeChart($('#cScout'), { x, monotonic: false, noCursor: true, xFmt: v => fr(v) + ' m', dots,
      series: [{ x, y: ground, color: '--muted', fill: true }, { x, y: min, color: '--red', width: 1.5, dash: [5, 4] }, { x, y: fly, color: '--c-alt', width: 2.5 }] }).draw();
  }
}
function clearScoutLayer() { if (SC.layer) { M.map.removeLayer(SC.layer); SC.layer = null; } }
function clearScout() { SC.seq++; if (M.map) clearScoutLayer(); }
const scoutActs = {
  scout: el => startScout(el.dataset.id),
  scoutRun: () => scoutRun(),
  scoutDur: el => { SC.dur = +el.dataset.v; if (SC.res) scoutRun(); else scoutPanel(); },
  scoutSel: el => { SC.sel = +el.dataset.v; scoutDraw(); scoutPanel(); scoutFit(SC.res[SC.sel].ll); },
  scoutDrape: () => { const c = SC.res[SC.sel], id = SC.j.id; clearScout(); startDrape(id, c.ll); },
  scoutAdd: () => { const c = SC.res[SC.sel]; clearScout(); closeSheet(); addExitAt(c.ll[0], c.ll[1], Math.round(c.z0)); },
  scoutClose: () => { clearScout(); closeSheet(); },
};
// Marges exigées : gardées dans les réglages, la recherche est relancée si elle a déjà donné un résultat
document.addEventListener('change', e => {
  const i = e.target.dataset?.scoutMargin; if (i == null) return;
  const v = parseFloat(e.target.value), m = scoutMargins();
  if (!Number.isFinite(v) || v === m[+i]) return;
  m[+i] = v; S.settings.scoutMargins = m; saveSettings();
  setTimeout(() => { if (SC.res) scoutRun(); else scoutPanel(); });
});
