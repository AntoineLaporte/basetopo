// ===== Chercher des exits avec un vol de référence =====
// On prend les 10 premières secondes d'un vol du carnet (courbe de référence : position et hauteur depuis l'exit),
// puis, sur la zone visible de la carte, on pose ce début de vol depuis chaque point du relief et dans chaque direction.
// À chaque instant on mesure la marge entre la trajectoire et le terrain (relief national en France, Suisse et Norvège,
// voir dem.js ; Terrarium ~30 m ailleurs).
// La même mesure est faite sur l'exit réel du vol de référence : un point est « probable » quand sa marge reste au moins
// égale à celle de la référence, plafonnée à SCOUT_MARGIN m (voir scoutNeed). Avec un relief lissé (Terrarium), la
// marge de référence est souvent négative (la paroi y apparaît comme une pente) et la même tolérance s'applique.
const SCOUT_DIRS = 24;          // directions testées (tous les 15°)
const SCOUT_STEP = 10;          // m : maille des points testés par défaut (la grille de terrain en donne une plus fine)
const SCOUT_MAX = 4000;         // m : côté maximal de la zone
const SCOUT_CUT = 40;           // m : manque de marge au-delà duquel une direction est abandonnée
const SCOUT_SIGMA = 10;         // m : écart (moyenne quadratique du manque de marge) qui fait tomber le score à 37 %
const SCOUT_MIN = 40;           // score minimal pour être proposé
const SCOUT_SEP = 150;          // m : distance minimale entre deux propositions
const SCOUT_N = 10;             // propositions affichées
const SCOUT_MARGIN = 5;         // m : marge exigée au plus ; une référence qui laisse davantage (grande paroi) n'en demande pas plus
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
// Marge exigée à chaque instant : celle de l'exit de référence, plafonnée à SCOUT_MARGIN. Un exit plus petit ou moins
// raide que la référence passe donc tant que le vol reste au-dessus du relief ; et quand le modèle de terrain lisse
// la paroi de référence (marge négative), la même tolérance s'applique aux points testés.
const scoutNeed = ref => ref.map(v => v == null ? null : Math.min(v, SCOUT_MARGIN));
// Parcourt les points de la zone (rangées j0 à j1 de la grille) ; garde pour chacun sa meilleure direction.
// m = { grid, zone: [i0, j0, i1, j1] (indices de grille), paths: [{ dir, path }], ref: marges de la référence }
function scoutRows(m, j0, j1, out = []) {
  const need = scoutNeed(m.ref), z = gridSampler(m.grid), g = m.grid, [i0, , i1] = m.zone, every = Math.max(1, Math.round((m.step || SCOUT_STEP) / g.G));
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
    if (best && best.score >= SCOUT_MIN) out.push({ x, y, z0, ...best });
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
  const N = 2 ** DEM_Z, tx = lon => (lon + 180) / 360 * N, ty = lat => { const sn = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * N; };
  const x0 = Math.floor(tx(w)), x1 = Math.floor(tx(e)), y0 = Math.floor(ty(n)), y1 = Math.floor(ty(s));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 16) throw new Error('zone');
  const tiles = new Map(), jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(demTile(x, y).then(d => tiles.set(x + '/' + y, d)));
  await Promise.all(jobs);
  const px = (X, Y) => { const d = tiles.get(Math.floor(X / 256) + '/' + Math.floor(Y / 256)); if (!d) return NaN; const i = ((Y & 255) * 256 + (X & 255)) * 4; return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768; };
  return (lat, lon) => {
    const fx = tx(lon) * 256 - .5, fy = ty(lat) * 256 - .5, X = Math.floor(fx), Y = Math.floor(fy), dx = fx - X, dy = fy - Y;
    return (px(X, Y) * (1 - dx) + px(X + 1, Y) * dx) * (1 - dy) + (px(X, Y + 1) * (1 - dx) + px(X + 1, Y + 1) * dx) * dy;
  };
}
// Grille en mètres autour d'un coin sud-ouest o, avec une marge pour la trajectoire.
// Relief national (dem.js) si possible, maille 5 m ; sinon Terrarium, maille 10 m.
async function demGrid(o, wM, hM, coarse) {
  const k = 111320 * Math.cos(o.lat * Math.PI / 180);
  const { zAt, src, fine } = await (coarse ? demTerrarium : demZone)(o.lat - .0005, o.lng - .0005, o.lat + hM / 111320 + .0005, o.lng + wM / k + .0005);
  const G = fine ? 5 : 10, nx = Math.ceil(wM / G) + 1, ny = Math.ceil(hM / G) + 1;
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = zAt(o.lat + j * G / 111320, o.lng + i * G / k);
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
async function scoutRun() {
  const seq = ++SC.seq, b = scoutBounds(), sw = b.getSouthWest(), ne = b.getNorthEast();
  const k = 111320 * Math.cos(sw.lat * Math.PI / 180), wM = (ne.lng - sw.lng) * k, hM = (ne.lat - sw.lat) * 111320;
  if (wM > SCOUT_MAX || hM > SCOUT_MAX) return toast(t('Zoome davantage : la zone doit faire moins de {n} km de côté', { n: SCOUT_MAX / 1000 }));
  clearScoutLayer(); SC.res = null; SC.box = b;
  SC.layer = L.layerGroup([L.rectangle(b, { color: '#fff', weight: 1.5, dashArray: '6 6', fill: false, interactive: false })]).addTo(M.map);
  scoutPanel(t('Chargement du relief…'));
  const head = SC.head = scoutHead(SC.j, SC.dur), R = Math.max(...head.map(h => Math.hypot(h[1], h[2]))) + 30;
  try {
    const o = { lat: sw.lat - R / 111320, lng: sw.lng - R / k }, grid = await demGrid(o, wM + 2 * R, hM + 2 * R), G = grid.G;
    if (seq !== SC.seq) return;
    // référence : la marge sous le vol depuis son propre exit ; relief grossier (Terrarium) si la zone l'est aussi,
    // pour que les deux marges soient lissées de la même façon
    const e0 = { lat: SC.j.track.a, lng: SC.j.track.o }, k0 = 111320 * Math.cos(e0.lat * Math.PI / 180);
    const rg = await demGrid({ lat: e0.lat - R / 111320, lng: e0.lng - R / k0 }, 2 * R, 2 * R, !grid.fine), rz = gridSampler(rg);
    SC.ref = scoutClear(scoutPath(head, 0), rz, R, R, rz(R, R));
    SC.src = [...new Set([grid.src, rg.src])].join(', ');
    if (seq !== SC.seq) return;
    const m = { grid, step: G, zone: [Math.ceil(R / G), Math.ceil(R / G), grid.nx - Math.ceil(R / G), grid.ny - Math.ceil(R / G)], paths: scoutPaths(head), ref: SC.ref };
    // calcul par paquets de rangées : la carte reste fluide et l'avancement s'affiche
    const found = [], [, j0, , j1] = m.zone, chunk = 6;
    for (let j = j0; j < j1; j += chunk) {
      scoutRows(m, j, Math.min(j1, j + chunk), found);
      scoutPanel(t('Recherche… {p} %', { p: Math.round((j - j0) / (j1 - j0) * 100) }));
      await new Promise(r => setTimeout(r));
      if (seq !== SC.seq) return;
    }
    const kk = 111320 * Math.cos(o.lat * Math.PI / 180), named = S.exits;
    // rien au-dessus du seuil : on montre quand même le meilleur point, signalé comme peu probable
    const picked = found.length ? scoutPick(found) : m.best ? [{ ...m.best, weak: true }] : [];
    SC.res = picked.map(c => {
      const ll = [o.lat + c.y / 111320, o.lng + c.x / kk];
      const near = named.map(e => ({ e, d: dist({ lat: ll[0], lon: ll[1] }, e) })).sort((a, b) => a.d - b.d)[0];
      return { ...c, ll, known: near && near.d < 150 ? near.e : null };
    });
    SC.sel = 0; scoutDraw(); scoutPanel();
    if (SC.res.length) scoutFit(SC.res.map(c => c.ll));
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
// recadre pour voir les propositions au-dessus du panneau
function scoutFit(lls) {
  const sz = M.map.getSize(), sh = $('#sheet').offsetHeight + 16, top = 90;
  const vis = L.latLngBounds(M.map.containerPointToLatLng([20, top]), M.map.containerPointToLatLng([sz.x - 20, sz.y - sh]));
  const b = L.latLngBounds(lls);
  if (!vis.contains(b)) M.map.fitBounds(b, { paddingTopLeft: [40, top + 20], paddingBottomRight: [40, sh + 30], maxZoom: 16, animate: false });
}
function scoutPanel(msg) {
  const j = SC.j, e = exitById(j.exitId), r = SC.res, c = r?.[SC.sel];
  let body;
  if (msg) body = `<p class="small muted" style="margin:8px 0 0">${esc(msg)}</p>`;
  else if (!r) body = `<p style="margin:6px 0 0">${t('Cadre la zone à explorer sur la carte (moins de {n} km de côté), puis lance la recherche.', { n: SCOUT_MAX / 1000 })}</p>`;
  else if (!r.length) body = `<p style="margin:6px 0 0">${t('Aucun point de cette zone ne laisse le vol au-dessus du relief pendant les {s} premières secondes.', { s: SC.dur })}</p>`;
  else {
    const info = x => [fr(Math.round(x.score)) + ' %', fr(Math.round(x.z0)) + ' m', t('vers {d}', { d: compass(x.dir) }), x.known ? t('exit connu : {n}', { n: x.known.n }) : null].filter(Boolean).join(' · ');
    body = `<div class="chips" style="margin-top:8px">${r.map((x, i) => `<button class="chip" data-act="scoutSel" data-v="${i}" aria-pressed="${i === SC.sel}">${i + 1}. ${fr(Math.round(x.score))} %</button>`).join('')}</div>
      ${c.weak ? `<div class="small" style="color:var(--orange)">${t('Aucun point ne convient vraiment : voici le moins mauvais. Essaie une durée plus courte.')}</div>` : ''}
      <div class="small"><b>${SC.sel + 1}.</b> ${esc(info(c))}</div>
      <canvas id="cScout" style="width:100%;height:96px;margin-top:4px"></canvas>
      <div class="small muted"><span style="color:#FFAB40">■</span> ${t('marge sous le vol ici')} <span style="color:var(--muted)">■</span> ${t('marge à l’exit de référence')} · ${t('au moins {m} m exigés', { m: SCOUT_MARGIN })} · ${t('relief {src}', { src: SC.src })}</div>
      <div class="row wrap" style="margin-top:8px"><button class="btn primary" data-act="scoutDrape">${t('Plaquer le vol ici')}</button><button class="btn" data-act="scoutAdd">${t('Ajouter comme exit')}</button></div>`;
  }
  $('#sheet').innerHTML = `<div class="sheet-in">
    <div class="row" style="align-items:center"><div style="flex:1;min-width:0"><b>${t('Chercher des exits')}</b>
    <span class="muted small">${esc([e?.n || j.exitName, j.date].filter(Boolean).join(' · '))}</span></div>
    <button class="iconbtn" data-act="scoutClose" aria-label="${t('Fermer')}">✕</button></div>
    <div class="chips" style="margin-top:6px"><span class="small muted" style="align-self:center">${t('Début du vol comparé')}</span>${SCOUT_DURS.map(d => `<button class="chip" data-act="scoutDur" data-v="${d}" aria-pressed="${SC.dur === d}">${d} s</button>`).join('')}</div>${body}
    ${msg ? '' : `<div class="row wrap" style="margin-top:8px"><button class="btn ${r ? '' : 'primary'}" data-act="scoutRun">${t(r ? 'Chercher dans la zone visible' : 'Chercher ici')}</button></div>`}</div>`;
  $('#sheet').hidden = false;
  if (c) {
    const x = SC.head.filter(h => h[0] > 0).map(h => h[0]);
    makeChart($('#cScout'), { x, noCursor: true, xFmt: v => fr(v) + ' s',
      series: [{ x, y: SC.ref, color: '--muted', width: 2 }, { x, y: c.clear, color: '--c-alt', width: 2.5 }] }).draw();
  }
}
function clearScoutLayer() { if (SC.layer) { M.map.removeLayer(SC.layer); SC.layer = null; } }
function clearScout() { SC.seq++; if (M.map) clearScoutLayer(); }
const scoutActs = {
  scout: el => startScout(el.dataset.id),
  scoutRun: () => scoutRun(),
  scoutDur: el => { SC.dur = +el.dataset.v; if (SC.res) scoutRun(); else scoutPanel(); },
  scoutSel: el => { SC.sel = +el.dataset.v; scoutDraw(); scoutPanel(); scoutFit([SC.res[SC.sel].ll]); },
  scoutDrape: () => { const c = SC.res[SC.sel], id = SC.j.id; clearScout(); startDrape(id, c.ll); },
  scoutAdd: () => { const c = SC.res[SC.sel]; clearScout(); closeSheet(); addExitAt(c.ll[0], c.ll[1], Math.round(c.z0)); },
  scoutClose: () => { clearScout(); closeSheet(); },
};
