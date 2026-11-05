// ===== Carnet de sauts, traces FlySight, plané =====
// Tout reste sur l'appareil (IndexedDB) et part dans la sauvegarde exportée ; rien n'est envoyé au serveur.
// Saut : { id, exitId, exitName, a, o, date, type, gear, wind, note, track?, at }
// Trace : { t0, pts:[[distance horizontale depuis l'exit, hauteur par rapport à l'exit]], stats:{ ff, vmax, dist, drop, dur } }
// Interrupteur des fonctions en test (carnet, FlySight, plané) : activées partout depuis la version 1.6.0.
// Pour tester une future fonction sans la montrer sur basetopo.app : !/(^|\.)basetopo\.app$/.test(location.hostname)
const BETA = true;
const JUMP_TYPES = ['Slider up', 'Slider down', 'Slider off', 'Static line / PCA', 'Wingsuit', 'Tracking'];

// --- Lecture d'un fichier FlySight (TRACK.CSV de FlySight 1 ou 2) ---
function parseFlySight(text) {
  const lines = String(text || '').split(/\r?\n/), rows = [];
  let cols = null, fs2 = false;
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('$COL,GNSS,')) { cols = line.split(',').slice(2); fs2 = true; continue; }
    if (fs2) { if (line.startsWith('$GNSS,')) rows.push(line.split(',').slice(1)); continue; }
    if (!cols && /\blat\b/.test(line) && /hMSL/.test(line)) { cols = line.split(',').map(s => s.trim()); continue; }
    if (cols && /^\d{4}-\d\d-\d\d/.test(line)) rows.push(line.split(','));
  }
  if (!cols || rows.length < 10) throw new Error(t('Fichier FlySight illisible'));
  const k = n => cols.indexOf(n), it = k('time'), ia = k('lat'), io = k('lon'), ih = k('hMSL'), iv = k('velD'), iN = k('velN'), iE = k('velE'), iF = k('gpsFix'), iH = k('hAcc'), iS = k('numSV');
  if ([it, ia, io, ih].some(i => i < 0)) throw new Error(t('Fichier FlySight illisible'));
  const num = (r, i) => i >= 0 ? +r[i] : NaN;
  // comme WingsuitAnalyzer : les points sans position 3D (gpsFix < 3) sont écartés ; FlySight 2 n'a pas cette colonne
  const p = rows.map(r => ({ t: Date.parse(r[it]), a: +r[ia], o: +r[io], h: +r[ih], v: num(r, iv), n: num(r, iN), e: num(r, iE), fix: iF >= 0 ? +r[iF] : 3, acc: num(r, iH), sv: num(r, iS) }))
    .filter(x => Number.isFinite(x.t) && Number.isFinite(x.a) && Number.isFinite(x.h) && Math.abs(x.a) <= 90 && !(x.fix < 3));
  if (p.length < 10) throw new Error(t('Fichier FlySight illisible'));
  // vitesses (m/s, vers le bas et nord/est) : celles du GPS, sinon dérivées des positions voisines
  for (let i = 0; i < p.length; i++) {
    const q = p[Math.max(0, i - 1)], r = p[Math.min(p.length - 1, i + 1)], dt = (r.t - q.t) / 1000;
    if (!Number.isFinite(p[i].v)) p[i].v = dt > 0 ? (q.h - r.h) / dt : 0;
    if (!Number.isFinite(p[i].n) || !Number.isFinite(p[i].e)) { p[i].n = dt > 0 ? (r.a - q.a) * 111320 / dt : 0; p[i].e = dt > 0 ? (r.o - q.o) * 111320 * Math.cos(q.a * Math.PI / 180) / dt : 0; }
    p[i].sh = Math.hypot(p[i].n, p[i].e); p[i].st = Math.hypot(p[i].n, p[i].e, p[i].v);
  }
  return p;
}
// Détection reprise de WingsuitAnalyzer (util/FlightAnalyzer.kt), pour avoir les mêmes résultats sur un même fichier.
// Exit : velD > 3 m/s sur 3 points et vitesse totale > 5 m/s, puis retour en arrière (25 points max)
// jusqu'au dernier point calme (velD < 1 et vitesse horizontale < 2) ; l'exit est le point suivant.
function detectExit(p) {
  for (let i = 10; i < p.length - 3; i++) {
    if (!(p[i].v > 3 && p[i + 1].v > 3 && p[i + 2].v > 3 && p[i].st > 5)) continue;
    for (let k = i; k >= Math.max(0, i - 25); k--) if (p[k].v < 1 && p[k].sh < 2) return k + 1;
    return i;
  }
  return null;
}
// Ouverture : à partir du pic de vitesse totale (et au moins 15 points après l'exit), vitesse 5 points plus loin
// < 55 % de la vitesse courante, ou velD passée de plus de 10 m/s à moins de 6 m/s et de moitié en 10 points.
function detectPull(p, ex) {
  const f = p.slice(ex);
  if (f.length < 20) return null;
  let peak = 0; for (let i = 1; i < f.length; i++) if (f[i].st > f[peak].st) peak = i;
  const start = Math.max(peak, 15);
  for (let i = start; i < f.length - 5; i++) {
    const cur = f[i].st, fut = f[Math.min(i + 5, f.length - 1)].st;
    if (cur > 0 && fut / cur < 0.55) return ex + i;
    if (i > start + 10) { const prev = f[i - 10].v, now = f[i].v; if (prev > 10 && now < 6 && now < prev * 0.5) return ex + i; }
  }
  return p.length - 1;
}
// Début de l'arc : premier moment entre exit et ouverture où la finesse (vitesse horizontale / velD, si velD > 0,5)
// dépasse 1,0 pendant 5 points de suite (1 s à 5 Hz) : passage de la mise en vitesse au vol plané.
const finesseAt = x => x.v > 0.5 ? x.sh / x.v : null;
function detectStartArc(p, ex, pull) {
  for (let i = ex; i + 4 <= pull; i++) {
    let ok = true; for (let j = i; j < i + 5; j++) { const g = finesseAt(p[j]); if (!(g > 1)) { ok = false; break; } }
    if (ok) return i;
  }
  return null;
}
function analyseTrack(p) {
  const exFound = detectExit(p);
  let ex = exFound;
  if (ex == null) { let hi = 0; for (let i = 1; i < p.length; i++) if (p[i].h > p[hi].h) hi = i; ex = hi; }
  const e = p[ex], pull = detectPull(p, ex), arc = pull != null ? detectStartArc(p, ex, pull) : null;
  // Validation (mêmes conditions que WingsuitAnalyzer.detectFlightPhase) ; sinon la trace est gardée mais « non validée »
  const issues = [];
  if (p.length < 50) issues.push('few');
  if (exFound == null) issues.push('noExit');
  if (pull == null) issues.push('noPull');
  else if ((p[pull].t - e.t) / 1000 < 5) issues.push('short');
  // Qualité GPS entre l'exit et l'ouverture (avertissements, sans invalider la trace)
  const seg = p.slice(ex, (pull ?? p.length - 1) + 1), warn = [];
  const accs = seg.map(x => x.acc).filter(Number.isFinite), svs = seg.map(x => x.sv).filter(Number.isFinite);
  if (accs.length && accs.filter(a => a > 10).length > accs.length * 0.2) warn.push({ k: 'acc', v: Math.round(Math.max(...accs)) });
  if (svs.length && Math.min(...svs) < 6) warn.push({ k: 'sv', v: Math.min(...svs) });
  for (let i = ex + 1; i < ex + seg.length; i++) if (p[i].t - p[i - 1].t > 1000) { warn.push({ k: 'gap', v: Math.round((p[i].t - p[i - 1].t) / 100) / 10 }); break; }
  // posé (BASE Topo uniquement) : vitesse verticale quasi nulle pendant 2 s
  let land = p.length - 1;
  for (let i = Math.max(ex + 10, pull ?? 0); i < p.length; i++) { const w = p.slice(i, i + 15); if (w.length >= 10 && w.every(x => Math.abs(x.v) < 1)) { land = i; break; } }
  const at = i => [Math.round(dist({ lat: e.a, lon: e.o }, p[i]) * 10) / 10, Math.round((p[i].h - e.h) * 10) / 10];
  const pts = [], step = Math.max(1, Math.ceil((land - ex + 1) / 400));
  const geo = [], ll = i => [+p[i].a.toFixed(6), +p[i].o.toFixed(6)];
  for (let i = ex; i <= land; i += step) { pts.push(at(i)); geo.push(ll(i)); }
  if (pts.length && (land - ex) % step) { pts.push(at(land)); geo.push(ll(land)); }
  const sec = i => i == null ? null : Math.round((p[i].t - e.t) / 100) / 10;
  let vmax = 0, smax = 0, g = [];
  for (let i = ex; i <= (pull ?? land); i++) { if (p[i].v > vmax) vmax = p[i].v; if (p[i].st > smax) smax = p[i].st; const x = finesseAt(p[i]); if (x != null) g.push(x); }
  const last = pts[pts.length - 1];
  return {
    t0: new Date(e.t).toISOString(), a: +e.a.toFixed(6), o: +e.o.toFixed(6), pts, geo, head: trackHead(p, ex, land),
    span: [e.t - JUMP_MARGIN_MS, p[land].t + JUMP_MARGIN_MS],
    stats: {
      ff: pull != null ? sec(pull) : null, arc: sec(arc), vmax: Math.round(vmax * 3.6), smax: Math.round(smax * 3.6), dist: Math.round(last[0]), drop: Math.round(-last[1]), dur: Math.round((p[land].t - e.t) / 1000),
      gAvg: g.length ? Math.round(g.reduce((s, x) => s + x, 0) / g.length * 100) / 100 : null, gMax: g.length ? Math.round(Math.max(...g) * 100) / 100 : null,
      pullPt: pull != null ? at(pull) : null, arcPt: arc != null ? at(arc) : null,
      pullGeo: pull != null ? ll(pull) : null, arcGeo: arc != null ? ll(arc) : null,
      valid: !issues.length, issues, warn,
    },
  };
}
// Début du vol (HEAD_S secondes après l'exit), toutes les 0,5 s : [t, est, nord, hauteur] en m depuis l'exit.
// Sert de courbe de référence à la recherche d'exits (scout.js).
const HEAD_S = 10;
function trackHead(p, ex, end) {
  const e = p[ex], k = Math.cos(e.a * Math.PI / 180) * 111320, out = [];
  for (let s = 0, i = ex; s <= HEAD_S + 1e-9; s += 0.5) {
    while (i < end && p[i + 1].t - e.t <= s * 1000) i++;
    if (p[i].t - e.t < s * 1000 - 600) break; // plus de points (posé ou trou) : la courbe s'arrête là
    const r = x => Math.round(x * 10) / 10;
    out.push([s, r((p[i].o - e.o) * k), r((p[i].a - e.a) * 111320), r(p[i].h - e.h)]);
  }
  return out;
}
// Version de l'analyse : quand elle change, les traces dont le fichier est gardé sont réanalysées à l'ouverture
const TRACK_V = 4;
// Partie gardée du fichier : 10 s avant l'exit (assez de points calmes pour retrouver l'exit à la relecture)
// jusqu'à 10 s après le posé ; la montée, l'attente et la marche sont retirées.
const JUMP_MARGIN_MS = 10000;
function cropFlySight(text, [from, to]) {
  return String(text).split(/\r?\n/).filter(line => {
    const m = line.match(/^(?:\$GNSS,)?(\d{4}-\d\d-\d\dT[^,]+),/);
    if (!m) return !!line;                       // en-têtes, unités, $FLYS, $COL, $DATA… : gardés
    const t = Date.parse(m[1]);
    return !Number.isFinite(t) || (t >= from && t <= to);
  }).join('\n') + '\n';
}
// Lit le fichier, l'analyse, et garde sur l'appareil (store « tracks ») la partie saut du fichier, pour le téléchargement
function analyseText(text) {
  const tr = analyseTrack(parseFlySight(text)); tr.v = TRACK_V;
  return { tr, text: tr.span ? cropFlySight(text, tr.span) : text };
}
async function readTrack(file) { const r = analyseText(await file.text()); return { ...r, name: file.name }; }
async function attachTrack(j, file) {
  const { tr, text, name } = await readTrack(file);
  j.track = tr; await DB.put('tracks', { id: j.id, name, text });
}
async function trackFile(id) { try { return await DB.get('tracks', id); } catch { return null; } }

// --- Données ---
const jumpsOf = exitId => S.jumps.filter(j => j.exitId === exitId).sort((a, b) => b.date.localeCompare(a.date));
async function saveJump(j) {
  j.at = Date.now(); await DB.put('jumps', j);
  const i = S.jumps.findIndex(x => x.id === j.id); if (i >= 0) S.jumps[i] = j; else S.jumps.push(j);
  if (j.exitId && exitById(j.exitId) && !mineOf(j.exitId).done) { await saveMine(j.exitId, { done: true }); restyle(j.exitId); }
  return j;
}
const lastGear = () => [...S.jumps].sort((a, b) => b.at - a.at).find(j => j.gear)?.gear || '';
const today = () => new Date().toISOString().slice(0, 10);
const jumpForm = (j = {}) => [
  { name: 'date', label: t('Date'), type: 'date', value: j.date || today(), required: true },
  { name: 'type', label: t('Type de saut'), type: 'select', value: j.type || '', options: [['', '–'], ...JUMP_TYPES.map(x => [x, t(x)])] },
  { name: 'gear', label: t('Matériel (voile, wingsuit…)'), value: j.gear ?? lastGear() },
  { name: 'wind', label: t('Vent et conditions'), value: j.wind || '' },
  { name: 'note', label: t('Note'), type: 'textarea', value: j.note || '' },
  ...(j.track ? [] : [{ name: 'track', label: t('Trace FlySight (TRACK.CSV, facultatif)'), type: 'file', accept: '.csv,text/csv' }]),
];
async function fillJump(j, r) {
  Object.assign(j, { date: r.date || today(), type: r.type || '', gear: (r.gear || '').trim(), wind: (r.wind || '').trim(), note: (r.note || '').trim() });
  if (r.track instanceof File && r.track.size) {
    try { await attachTrack(j, r.track); } catch (e) { toast(e.message); }
  }
  return j;
}
const jumpRow = j => {
  const e = exitById(j.exitId);
  const info = [j.type && t(j.type), j.gear].filter(Boolean).join(' · ');
  return `<div class="jumprow"><button class="jump" data-act="nav" data-to="#/jump/${j.id}"><span class="n num">${new Date(j.date).getDate()}</span>
    <span><span class="loc">${esc(e?.n || j.exitName || t('Sans exit'))}</span><br><span class="meta">${esc(info)}</span></span>
    <span class="fig">${j.track ? `${fr(j.track.stats.drop)} m<small>${j.track.stats.valid === false ? `<span style="color:var(--orange)">${t('non validée')}</span>` : t('trace')}</small>` : ''}</span></button>
    <button class="iconbtn mapbtn" data-act="jumpMap" data-id="${j.id}" aria-label="${t('Voir sur la carte')}" title="${t('Voir sur la carte')}">${IC_MAP}</button></div>`;
};
const IC_MAP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>';

// --- Fiche d'un exit : mes sauts ici ---
function jumpsSection(id) {
  if (!BETA) return '';
  const js = jumpsOf(id);
  return `<h2>${t('Mes sauts ici')}</h2>
    ${js.length ? `<div>${js.map(jumpRow).join('')}</div>` : `<p class="muted">${t('Aucun saut noté sur cet exit.')}</p>`}
    <div class="row wrap" style="margin-top:8px"><button class="btn" data-act="jumpAdd" data-id="${id}">${t('Noter un saut')}</button></div>`;
}

// --- Carnet (onglet Mes exits) ---
// Choix d'un dossier entier (carte SD FlySight) : ordinateurs et Android ; pas proposé sur iPhone/iPad, qui ne le gèrent pas
const DIR_PICK = typeof document.createElement === 'function' && 'webkitdirectory' in document.createElement('input') && !/iPhone|iPad|iPod/.test(navigator.userAgent || '');
function viewLog() {
  const js = [...S.jumps].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
  const exits = new Set(js.map(j => j.exitId || j.exitName)).size;
  let html = `<div class="counter"><span class="big num">${js.length}</span><span class="sub">${tn(js.length, '{n} saut noté', '{n} sauts notés')}<br>${tn(exits, 'sur {n} exit', 'sur {n} exits')}</span></div>
    <div class="row wrap"><label class="btn"><input type="file" class="vh" accept=".csv,text/csv" multiple data-file="flysight">${t('Importer des traces FlySight')}</label>
      ${DIR_PICK ? `<label class="btn"><input type="file" class="vh" webkitdirectory multiple data-file="flysight">${t('Importer un dossier FlySight')}</label>` : ''}
      <label class="btn"><input type="file" class="vh" accept=".csv,text/csv,.txt,text/plain,text/tab-separated-values" data-file="logcsv">${t('Importer un carnet (CSV)')}</label>
      <button class="btn" data-act="logCsv">${t('Exporter le carnet (CSV)')}</button>
      <button class="btn" data-act="export">${t('Exporter une sauvegarde')}</button><label class="btn"><input type="file" class="vh" accept=".json,application/json" data-file="backup">${t('Restaurer une sauvegarde')}</label></div>
    ${S.ui.importMsg ? `<div class="note">${esc(S.ui.importMsg)}</div>` : ''}
    <p class="small muted">${t("Les traces sont lues sur ton appareil : l'exit le plus proche du point de départ est choisi automatiquement. Tu peux en choisir plusieurs d'un coup ; les fichiers sans saut et les sauts déjà notés sont ignorés.")} ${t("Carnet CSV (tableur, autre appli) : une ligne par saut, avec au moins une colonne date ; colonnes reconnues : exit, lat, lon, type, gear (matériel), wind (vent), note. L'export CSV sert de modèle.")} ${t('La sauvegarde contient le carnet, tes favoris, notes et photos.')}</p>`;
  let month = '';
  for (const j of js) {
    const m = new Date(j.date).toLocaleDateString(loc(), { month: 'long', year: 'numeric' });
    if (m !== month) { html += `<div class="month">${esc(cap(m))}</div>`; month = m; }
    html += jumpRow(j);
  }
  if (!js.length) html += `<p class="muted">${t("Note tes sauts depuis la fiche d'un exit, ou importe une trace FlySight.")}</p>`;
  return html;
}
// Exit de la base le plus proche du point de départ de la trace (à moins de 1,5 km)
function nearestExit(tr) {
  const near = S.exits.map(e => ({ e, d: dist({ lat: tr.a, lon: tr.o }, e) })).sort((x, y) => x.d - y.d)[0];
  return near && near.d < 1500 ? near.e : null;
}
// Même saut déjà dans le carnet : une trace dont l'exit est à moins de 5 s
const isDupTrack = (tr, jumps = S.jumps) => jumps.some(j => j.track?.t0 && Math.abs(Date.parse(j.track.t0) - Date.parse(tr.t0)) < 5000);
async function addTrackJump(read) {
  const tr = read.tr, e = nearestExit(tr);
  const j = { id: uid('j'), exitId: e?.id || null, exitName: e?.n || null, a: tr.a, o: tr.o, date: tr.t0.slice(0, 10), type: '', gear: lastGear(), wind: '', note: '', track: tr };
  await DB.put('tracks', { id: j.id, name: read.name, text: read.text });
  await saveJump(j);
  return { j, e };
}
async function importTrackToLog(file) {
  let read; try { read = await readTrack(file); } catch (e) { return toast(e.message); }
  if (isDupTrack(read.tr)) return toast(t('Ce saut est déjà dans le carnet'));
  const { j, e } = await addTrackJump(read);
  toast(e ? t('Saut ajouté sur {n}', { n: e.n }) : t("Saut ajouté, sans exit de la base à moins de 1,5 km"));
  go('#/jump/' + j.id);
}
// Import de plusieurs fichiers d'un coup (sélection multiple ou dossier FlySight entier).
// Sont écartés : les fichiers illisibles (SENSOR.CSV, RAW…), les traces sans exit détecté (allumage au sol, avion…)
// et les sauts déjà dans le carnet. Les fichiers sont lus un par un pour ne pas saturer la mémoire du téléphone.
async function importTracksToLog(files) {
  files = [...files].filter(f => /\.csv$/i.test(f.name) || f.type === 'text/csv');
  if (!files.length) return toast(t('Aucun fichier CSV dans la sélection'));
  if (files.length === 1) return importTrackToLog(files[0]);
  const n = { added: 0, dup: 0, noJump: 0, bad: 0 }, sorted = [...files].sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name));
  for (let i = 0; i < sorted.length; i++) {
    toast(t('Import : fichier {i} sur {n}…', { i: i + 1, n: sorted.length }));
    let read; try { read = await readTrack(sorted[i]); } catch { n.bad++; continue; }
    if (read.tr.stats.issues.includes('noExit')) { n.noJump++; continue; }
    if (isDupTrack(read.tr)) { n.dup++; continue; }
    try { await addTrackJump(read); n.added++; } catch { n.bad++; }
  }
  const skip = [n.dup && tn(n.dup, '{n} déjà dans le carnet', '{n} déjà dans le carnet'), n.noJump && tn(n.noJump, '{n} sans saut détecté', '{n} sans saut détecté'), n.bad && tn(n.bad, '{n} illisible', '{n} illisibles')].filter(Boolean);
  const msg = tn(n.added, '{n} saut ajouté', '{n} sauts ajoutés') + (skip.length ? ' · ' + t('ignorés : {l}', { l: skip.join(', ') }) : '');
  toast(msg); S.ui.importMsg = msg; render();
}

// --- Import d'un carnet tenu ailleurs (CSV : tableur, autre appli) : une ligne = un saut ---
// Séparateur deviné (virgule, point-virgule ou tabulation), guillemets à la mode Excel.
function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const sep = [';', '\t', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Noms de colonnes reconnus (français, anglais, carnets courants) ; la première colonne qui correspond gagne
const LOG_COLS = {
  date: ['date', 'jour', 'day', 'jump date'],
  exit: ['exit', 'exit name', 'objet', 'object', 'lieu', 'location', 'place', 'site', 'spot', 'nom', 'name'],
  type: ['type', 'type de saut', 'jump type', 'discipline', 'config', 'configuration'],
  gear: ['materiel', 'gear', 'equipment', 'equipement', 'voile', 'canopy', 'container', 'rig', 'wingsuit'],
  wind: ['vent', 'wind', 'conditions', 'meteo', 'weather', 'vent et conditions'],
  note: ['note', 'notes', 'commentaire', 'commentaires', 'comment', 'comments', 'remarque', 'remarques', 'description'],
  lat: ['lat', 'latitude'], lon: ['lon', 'lng', 'long', 'longitude'],
  height: ['hauteur', 'height', 'altitude', 'alt'], country: ['pays', 'country'],
};
function logColumns(header) {
  const h = header.map(fold), out = {};
  for (const [k, names] of Object.entries(LOG_COLS)) { const i = h.findIndex(x => names.includes(x)); if (i >= 0 && !Object.values(out).includes(i)) out[k] = i; }
  return out;
}
// Dates : 2024-07-21, 21/07/2024, 21.07.24, 21-07-2024 (jour en premier, sauf si impossible), ou date Excel numérique
function parseLogDate(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    let [d, mo, y] = [+m[1], +m[2], +m[3]]; if (y < 100) y += y > 70 ? 1900 : 2000;
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    return ymd(y, mo, d);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10);
  return null;
}
function ymd(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1900 && y < 2200)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}
// Type : nom exact (français ou anglais) ou abréviation courante ; inconnu → null (gardé dans la note)
const TYPE_ALIASES = { 'su': 'Slider up', 'sd': 'Slider down', 'so': 'Slider off', 'sl': 'Static line / PCA', 'pca': 'Static line / PCA', 'static line': 'Static line / PCA',
  'ws': 'Wingsuit', 'wing': 'Wingsuit', 'track': 'Tracking', 'tracking suit': 'Tracking', 'slider on': 'Slider up', 'slider up': 'Slider up' };
const logType = s => { const f = fold(s); if (!f) return ''; return TYPE_ALIASES[f] || JUMP_TYPES.find(x => fold(x) === f || fold(t(x)) === f) || null; };
// Exit : par nom (exact, sans accents ni majuscules), sinon par coordonnées (exit de la base à moins de 1,5 km)
function logExit(name, lat, lon) {
  const f = fold(name);
  if (f) { const e = S.exits.find(x => fold(x.n) === f); if (e) return e; }
  if (Number.isFinite(lat) && Number.isFinite(lon)) return nearestExit({ a: lat, o: lon });
  return null;
}
const num = s => { const n = parseFloat(String(s || '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const jumpKey = j => [j.date, j.exitId || fold(j.exitName), fold(j.note)].join('|');
// Lignes du CSV → sauts à ajouter, plus le décompte des lignes écartées
function readLogCsv(text, jumps = S.jumps) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error(t('Fichier vide ou sans en-tête'));
  const c = logColumns(rows[0]);
  if (c.date == null) throw new Error(t('Colonne « date » introuvable dans la première ligne'));
  const seen = new Set(jumps.map(jumpKey)), out = [], skip = { date: 0, dup: 0 }, cell = (r, k) => c[k] == null ? '' : String(r[c[k]] ?? '').trim();
  for (const r of rows.slice(1)) {
    const date = parseLogDate(cell(r, 'date'));
    if (!date) { skip.date++; continue; }
    const lat = num(cell(r, 'lat')), lon = num(cell(r, 'lon')), name = cell(r, 'exit'), e = logExit(name, lat, lon);
    const rawType = cell(r, 'type'), type = logType(rawType);
    const extra = [type == null && rawType && `${t('Type')} : ${rawType}`, cell(r, 'height') && `${t('Hauteur')} : ${cell(r, 'height')}`, !e && cell(r, 'country') && `${t('Pays')} : ${cell(r, 'country')}`].filter(Boolean);
    const j = { id: uid('j'), exitId: e?.id || null, exitName: e?.n || name || null, date, type: type || '', gear: cell(r, 'gear'), wind: cell(r, 'wind'),
      note: [cell(r, 'note'), ...extra].filter(Boolean).join('\n') };
    if (!e && lat != null && lon != null) { j.a = lat; j.o = lon; }
    const k = jumpKey(j); if (seen.has(k)) { skip.dup++; continue; } seen.add(k);
    out.push(j);
  }
  return { jumps: out, skip, cols: c };
}
async function importLogCsv(file) {
  let r; try { r = readLogCsv(await file.text()); } catch (e) { return toast(t('Import impossible : {e}', { e: e.message })); }
  const linked = r.jumps.filter(j => j.exitId).length;
  if (!r.jumps.length) { const msg = t('Aucun nouveau saut dans ce fichier'); toast(msg); S.ui.importMsg = msg; return render(); }
  const ok = await ask({ title: t('Importer le carnet'), ok: t('Importer'),
    text: [tn(r.jumps.length, '{n} saut à ajouter', '{n} sauts à ajouter'), tn(linked, '{n} relié à un exit de la base', '{n} reliés à un exit de la base'),
      r.skip.dup && tn(r.skip.dup, '{n} déjà dans le carnet', '{n} déjà dans le carnet'), r.skip.date && tn(r.skip.date, '{n} ligne sans date lisible', '{n} lignes sans date lisible')].filter(Boolean).join(' · ') });
  if (!ok) return;
  for (const j of r.jumps) await saveJump(j);
  const msg = tn(r.jumps.length, '{n} saut ajouté', '{n} sauts ajoutés') + ' · ' + tn(linked, '{n} relié à un exit de la base', '{n} reliés à un exit de la base');
  toast(msg); S.ui.importMsg = msg; render();
}
// Export du carnet en CSV (sert aussi de modèle pour l'import)
const csvCell = v => /[";,\n\r]/.test(v = String(v ?? '')) ? `"${v.replace(/"/g, '""')}"` : v;
function logCsv(jumps = S.jumps) {
  const head = ['date', 'exit', 'lat', 'lon', 'type', 'gear', 'wind', 'note'];
  const rows = [...jumps].sort((a, b) => a.date.localeCompare(b.date)).map(j => { const e = exitById(j.exitId);
    return [j.date, e?.n || j.exitName || '', e?.a ?? j.a ?? '', e?.o ?? j.o ?? '', j.type, j.gear, j.wind, j.note]; });
  return '﻿' + [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

// --- Fiche d'un saut ---
function viewJump(id) {
  const j = S.jumps.find(x => x.id === id);
  if (!j) return backBtn() + `<h1>${t('Saut introuvable')}</h1>`;
  const e = exitById(j.exitId), s = j.track?.stats;
  return backBtn() + `<h1>${esc(e?.n || j.exitName || t('Sans exit'))}</h1>
    <p class="muted" style="margin-top:0">${esc(cap(new Date(j.date).toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })))}</p>
    <dl class="kv panel">${j.type ? `<dt>${t('Type de saut')}</dt><dd>${esc(t(j.type))}</dd>` : ''}${j.gear ? `<dt>${t('Matériel')}</dt><dd>${esc(j.gear)}</dd>` : ''}
      ${j.wind ? `<dt>${t('Vent')}</dt><dd>${esc(j.wind)}</dd>` : ''}${j.note ? `<dt>${t('Note')}</dt><dd style="white-space:pre-wrap">${esc(j.note)}</dd>` : ''}
      ${!j.type && !j.gear && !j.wind && !j.note ? `<dt>${t('Note')}</dt><dd class="muted">–</dd>` : ''}</dl>
    <h2>${t('Trace')}</h2>
    ${s ? `${traceStatus({ ...s, jumpId: j.id })}<div class="metrics">
        <div class="metric"><div class="v">${s.ff != null ? fr(s.ff, 1) : '–'}<small>s</small></div><div class="l">${t("Chute avant l'ouverture (env.)")}</div></div>
        <div class="metric"><div class="v">${s.arc != null ? fr(s.arc, 1) : '–'}<small>s</small></div><div class="l">${t("Début de l'arc")}</div></div>
        <div class="metric"><div class="v">${s.smax != null ? fr(s.smax) : '–'}<small>km/h</small></div><div class="l">${t('Vitesse totale max')}</div></div>
        <div class="metric"><div class="v">${s.gAvg != null ? fr(s.gAvg, 2) : '–'}</div><div class="l">${t("Finesse moyenne jusqu'à l'ouverture")}</div></div>
        <div class="metric"><div class="v">${s.gMax != null ? fr(s.gMax, 2) : '–'}</div><div class="l">${t('Finesse max')}</div></div>
        <div class="metric"><div class="v">${fr(s.dist)}<small>m</small></div><div class="l">${t('Distance horizontale')}</div></div>
      </div>
      <div class="chart"><div class="title"><b>${t('Trajectoire et terrain')}</b><span>${t('{d} m de dénivelé en {t} s', { d: fr(s.drop), t: fr(s.dur) })}</span></div><canvas id="cJump"></canvas></div>
      ${topViewHtml(j)}
      <p class="small muted" style="margin-top:-4px">${t("Trajectoire FlySight (orange) : distance horizontale et hauteur depuis l'exit. En gris, le terrain des tableaux laser connus pour cet exit ; en vert, la ligne de plané à ta finesse.")} ${t("Points : A = début de l'arc, O = ouverture.")}</p>`
    : `<p class="muted">${t('Pas de trace pour ce saut.')}</p><label class="btn"><input type="file" class="vh" accept=".csv,text/csv" data-file="jumpTrack" data-id="${j.id}">${t('Importer une trace FlySight')}</label>`}
    <div class="row wrap" style="margin-top:24px"><button class="btn" data-act="jumpMap" data-id="${j.id}">${t('Voir sur la carte')}</button>${topViewOk(j) ? `<button class="btn" data-act="drape" data-id="${j.id}">${t('Plaquer sur la carte')}</button><button class="btn" data-act="scout" data-id="${j.id}">${t('Chercher des exits')}</button>` : ''}<span id="jumpDl"></span><button class="btn" data-act="jumpEdit" data-id="${j.id}">${t('Modifier')}</button>${s ? `<button class="btn" data-act="jumpDropTrack" data-id="${j.id}">${t('Retirer la trace')}</button>` : ''}<button class="btn danger" data-act="jumpDel" data-id="${j.id}">${t('Supprimer ce saut')}</button></div>`;
}
// Statut de la trace : validée ou non (raisons), et avertissements de qualité GPS
const ISSUE_TXT = { few: 'Moins de 50 points GPS', noExit: "Exit non détecté : départ pris au point le plus haut", noPull: "Pas assez de points après l'exit pour trouver l'ouverture", short: "Moins de 5 s entre l'exit et l'ouverture" };
function traceStatus(s) {
  if (s.valid == null) return `<div class="note"><b>${t('Trace à réimporter')}</b><br>${t("Elle a été importée avant les contrôles et sans le chemin GPS (vue de dessus, carte). Réimporte le même fichier FlySight : le saut garde sa date et ses notes.")}
    <p style="margin:10px 0 0"><label class="btn"><input type="file" class="vh" accept=".csv,text/csv" data-file="jumpTrack" data-id="${s.jumpId}">${t('Réimporter la trace')}</label></p></div>`;
  const w = (s.warn || []).map(x => x.k === 'acc' ? t('GPS imprécis pendant le vol (jusqu’à {v} m)', { v: x.v }) : x.k === 'sv' ? t('Peu de satellites (au plus bas {v})', { v: x.v }) : t('Trou de {v} s dans la trace', { v: fr(x.v, 1) }));
  return `<div class="note ${s.valid ? 'ok' : ''}"><b>${t(s.valid ? 'Trace validée' : 'Trace non validée')}</b>
    ${s.issues.length ? `<br>${s.issues.map(k => esc(t(ISSUE_TXT[k]))).join('<br>')}` : ''}${w.length ? `<br><span class="muted">${w.map(esc).join('<br>')}</span>` : ''}</div>`;
}
// Profils de terrain connus pour un exit : mon profil laser, tableaux laser du topo enregistré
async function terrainsOf(exitId) {
  const out = [], e = exitById(exitId); if (!e) return out;
  const m = S.mine.get(exitId); if (m?.laser?.length) out.push(m.laser);
  if (e.u) { const rec = await DB.get('topos', e.u); if (rec) for (const p of (rec.laser?.length ? rec.laser : laserTablesFromWiki(rec.text))) out.push(p.pts); }
  return out;
}
// Vue de dessus (2D, nord en haut) : seulement pour une trace validée qui contient le chemin GPS
const topViewOk = j => j.track?.stats?.valid === true && j.track.geo?.length > 1;
function topViewHtml(j) {
  if (topViewOk(j)) return `<div class="chart"><div class="title"><b>${t('Vue de dessus')}</b><span>${t('nord en haut, distances depuis l’exit')}</span></div><canvas id="cTop"></canvas></div>`;
  if (j.track?.stats?.valid === true) return `<p class="small muted">${t('Vue de dessus : réimporte la trace pour l’afficher (traces importées avant la version 1.5.5).')}</p>`;
  return '';
}
function drawTopView(j) {
  const cv = $('#cTop'); if (!cv || !topViewOk(j)) return;
  const [a0, o0] = j.track.geo[0], k = Math.cos(a0 * Math.PI / 180) * 111320;
  const en = g => [(g[1] - o0) * k, (g[0] - a0) * 111320];
  const pts = j.track.geo.map(en), x = pts.map(p => p[0]), y = pts.map(p => p[1]), s = j.track.stats;
  const dot = (g, color, label) => g && { x: en(g)[0], y: en(g)[1], color, label };
  makeChart(cv, {
    x, monotonic: false, noCursor: true, equal: true, xFmt: v => fr(v) + ' m',
    series: [{ x, y, color: '--c-alt', width: 2.5 }],
    dots: [dot(j.track.geo[0], '--green', t('Exit')), dot(s.arcGeo, '--c-alt', 'A'), dot(s.pullGeo, '--red', 'O'), dot(j.track.geo[j.track.geo.length - 1], '--primary', t('Posé'))].filter(Boolean),
  }).draw();
}
async function mountJump(id) {
  const j = S.jumps.find(x => x.id === id); if (!j?.track) return;
  const raw = await trackFile(id);
  if (raw) {
    // analyse plus ancienne que le code : on la refait depuis le fichier gardé
    if (j.track.v !== TRACK_V) { try { const r = analyseText(raw.text); j.track = r.tr; await DB.put('tracks', { ...raw, text: r.text }); await saveJump(j); return render(); } catch { } }
    const b = $('#jumpDl'); if (b) b.innerHTML = `<button class="btn" data-act="jumpDownload" data-id="${id}">${t('Télécharger le fichier')}</button>`;
  }
  const cv = $('#cJump'); if (!cv) return;
  drawTopView(j);
  const terr = await terrainsOf(j.exitId);
  const x = j.track.pts.map(p => p[0]), y = j.track.pts.map(p => p[1]), depth = Math.max(...y.map(v => -v), ...terr.flat().map(p => p.h));
  const c = makeChart(cv, {
    x, monotonic: false, noCursor: true, equal: true, xMin: Math.min(0, ...x), yMax: 0, xFmt: v => fr(v) + ' m',
    series: [...terr.map(pts => ({ ...laserSeries(pts), color: '--muted' })), glideSeries(depth), { x, y, color: '--c-alt', width: 2.5 }].filter(Boolean),
    dots: [j.track.stats.arcPt && { x: j.track.stats.arcPt[0], y: j.track.stats.arcPt[1], color: '--c-alt', label: 'A' }, j.track.stats.pullPt && { x: j.track.stats.pullPt[0], y: j.track.stats.pullPt[1], color: '--red', label: 'O' }].filter(Boolean),
  });
  c.draw();
}

// --- Plané : finesse, vitesse de chute, zone atteignable ---
const glide = () => ({ f: 2.5, sink: 5, wind: true, ...(S.settings.glide || {}) });
const glideSeries = depth => { if (!BETA) return null; const g = glide(); return { x: [0, depth * g.f], y: [0, -depth], color: '--green', width: 1.6, dash: [6, 5] }; };
function glideSection(e) {
  if (!BETA) return '';
  const g = glide(), R = e.h ? e.h * g.f : null;
  return `<h2>${t('Plané et zone atteignable')}</h2>
    <div class="panel"><div class="row wrap">
      <label class="field" style="flex:1;min-width:120px;margin:0"><span>${t('Finesse')}</span><input type="number" step="0.1" min="0.2" max="10" data-glide="f" value="${g.f}"></label>
      <label class="field" style="flex:1;min-width:120px;margin:0"><span>${t('Vitesse de chute (m/s)')}</span><input type="number" step="0.5" min="0.5" max="60" data-glide="sink" value="${g.sink}"></label></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" data-glide="wind" ${g.wind ? 'checked' : ''}> ${t("Tenir compte du vent prévu à l'exit")}</label>
      <p class="small muted" style="margin:10px 0">${R ? t('Depuis {h} m : portée {r} m sans vent, {s} s de vol.', { h: fr(e.h), r: fr(R), s: fr(e.h / g.sink) }) : t("Hauteur de l'exit inconnue : la zone ne peut pas être calculée.")}
        ${t('Exemples : voile BASE finesse 2,5 et 5 m/s ; wingsuit finesse 2,5 et 15 m/s.')}</p>
      ${R ? `<button class="btn" data-act="reach" data-id="${e.id}">${t('Voir la zone sur la carte')}</button>` : ''}</div>`;
}
// Vent prévu à l'altitude de l'exit pour l'heure en cours, si la météo de l'exit a été ouverte
function windNow(exitId) {
  const c = wxCache.get(exitId); if (!c) return null;
  const h = c.data.hourly, key = new Date(Date.now() + (c.data.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13);
  const i = h.time.findIndex(x => x.slice(0, 13) === key);
  return i < 0 ? null : wxAt(h, i, c.alt || Math.round(c.data.elevation || 0));
}
function offsetLatLng(lat, lon, d, bearingDeg) {
  const b = bearingDeg * Math.PI / 180;
  return [lat + d * Math.cos(b) / 111320, lon + d * Math.sin(b) / (111320 * Math.cos(lat * Math.PI / 180))];
}
async function showReach(id) {
  const e = exitById(id); if (!e?.h) return;
  const g = glide(), R = e.h * g.f;
  let center = [e.a, e.o], w = null;
  if (g.wind) { w = windNow(id); if (!w) toast(t("Ouvre la météo de l'exit pour tenir compte du vent prévu")); }
  if (w) center = offsetLatLng(e.a, e.o, w.speed / 3.6 * (e.h / g.sink), (w.dir + 180) % 360);
  go('#/map');
  setTimeout(() => {
    if (M.reach) M.map.removeLayer(M.reach);
    const circle = L.circle(center, { radius: R, color: '#69F0AE', weight: 2, dashArray: '6 6', fillColor: '#69F0AE', fillOpacity: .1 });
    M.reach = L.layerGroup([circle, ...(w ? [L.polyline([[e.a, e.o], center], { color: '#69F0AE', weight: 2 })] : [])]).addTo(M.map);
    M.map.fitBounds(circle.getBounds(), { padding: [30, 30] });
    const b = $('#mapReach') || Object.assign(document.createElement('div'), { id: 'mapReach' });
    b.innerHTML = `${esc(t('Zone de plané : {r} m, finesse {f}', { r: fr(R), f: fr(g.f, 1) }))}${w ? ' · ' + esc(t('vent {v} km/h {d}', { v: fr(w.speed), d: compass(w.dir) })) : ''} <button class="link" data-act="reachClear">${t('Effacer')}</button>`;
    $('#mapWrap').append(b); openSheet(id);
  }, 120);
}
// Saut sur la carte : sa trajectoire GPS si la trace en a une (imports récents), sinon l'exit ou le point de départ
function showJumpOnMap(id) {
  const j = S.jumps.find(x => x.id === id); if (!j) return;
  const e = exitById(j.exitId), geo = j.track?.geo;
  if (!geo?.length) { if (e) return focusExit(e.id, 15); }
  go('#/map');
  setTimeout(() => {
    clearJumpOnMap(); M.map.invalidateSize();
    const start = geo?.[0] || [j.track?.a ?? j.a, j.track?.o ?? j.o];
    const layers = [L.circleMarker(start, { radius: 7, color: '#fff', weight: 2, fillColor: '#69F0AE', fillOpacity: 1 })];
    if (geo?.length > 1) layers.unshift(L.polyline(geo, { color: '#FFAB40', weight: 4, opacity: .95 })), layers.push(L.circleMarker(geo[geo.length - 1], { radius: 6, color: '#fff', weight: 2, fillColor: '#FF5252', fillOpacity: 1 }));
    M.jumpLayer = L.layerGroup(layers).addTo(M.map);
    // le tracé s'efface au premier toucher sur la carte (après le cadrage)
    setTimeout(() => M.map.once('click', clearJumpOnMap), 400);
    if (geo?.length > 1) M.map.fitBounds(L.latLngBounds(geo), { paddingTopLeft: [40, 120], paddingBottomRight: [40, e ? 230 : 60], maxZoom: 17 }); else M.map.setView(start, 15);
    if (e) openSheet(e.id);
  }, 120);
}
async function downloadTrack(id) {
  const raw = await trackFile(id); if (!raw) return toast(t('Fichier de la trace introuvable'));
  const j = S.jumps.find(x => x.id === id), name = raw.name || `flysight-${j?.date || 'trace'}.csv`;
  const blob = new Blob([raw.text], { type: 'text/csv' });
  if (S.dl) { try { await S.dl.save({ filename: name, data: blob }); return; } catch (e) { if (e?.code === 'declined') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function clearJumpOnMap() { if (M.jumpLayer) { M.map.removeLayer(M.jumpLayer); M.jumpLayer = null; } }
function clearReach() { if (M.reach) { M.map.removeLayer(M.reach); M.reach = null; } $('#mapReach')?.remove(); }
