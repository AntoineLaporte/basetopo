// ===== Utilitaires =====
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fr = (v, d = 0) => Number.isFinite(v) ? v.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
const fmtDur = s => { s = Math.round(s); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`; };
const fTime = { format: d => d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// ===== Stockage (IndexedDB, repli en mémoire) =====
const STORES = ['kv', 'mine', 'userExits', 'photos', 'topos', 'jumps', 'tracks'];
const DB = {
  db: null, mem: null,
  open() {
    return new Promise((res, rej) => {
      let r;
      try { r = indexedDB.open('basetopo', 3); } catch (e) { return rej(e); }
      r.onupgradeneeded = () => STORES.forEach(n => { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); });
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  useMemory() { this.mem = Object.fromEntries(STORES.map(n => [n, new Map()])); },
  tx(n, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(n, mode), req = fn(t.objectStore(n));
      t.oncomplete = () => res(req instanceof IDBRequest ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  all(n) { return this.mem ? Promise.resolve([...this.mem[n].values()]) : this.tx(n, 'readonly', s => s.getAll()); },
  get(n, id) { return this.mem ? Promise.resolve(this.mem[n].get(id)) : this.tx(n, 'readonly', s => s.get(id)); },
  put(n, v) { if (this.mem) { this.mem[n].set(v.id, v); return Promise.resolve(); } return this.tx(n, 'readwrite', s => s.put(v)); },
  putMany(n, arr) { if (this.mem) { arr.forEach(v => this.mem[n].set(v.id, v)); return Promise.resolve(); } return this.tx(n, 'readwrite', s => { arr.forEach(v => s.put(v)); }); },
  del(n, id) { if (this.mem) { this.mem[n].delete(id); return Promise.resolve(); } return this.tx(n, 'readwrite', s => s.delete(id)); },
  clear(n) { if (this.mem) { this.mem[n].clear(); return Promise.resolve(); } return this.tx(n, 'readwrite', s => s.clear()); },
};

// Trace : stockée en colonnes typées (compact)

// ===== Graphiques canvas =====
// cfg : { x:[], series:[{y:[], color:'--var', width, fill}], yMin, yMax, markers:[{i,color,label}],
//         monotonic, xFmt, tip:(i)=>[lignes], onCursor:(i), onTap:(i), zeroLine }
function niceTicks(min, max, n = 5) {
  const span = max - min || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || 10 * mag;
  const ticks = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return ticks;
}
function makeChart(canvas, cfg) {
  const st = { cursor: null };
  const P = { l: 44, r: 10, t: 34, b: 22 };
  let geo = null;
  function draw() {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth;
    let h = canvas.clientHeight;
    if (!w) return;
    const xs = cfg.x || cfg.series[0].x, n = xs.length; if (n < 2) return;
    let xMin = Infinity, xMax = -Infinity; for (const s of cfg.series) for (const v of (s.x || xs)) { if (v < xMin) xMin = v; if (v > xMax) xMax = v; }
    if (cfg.xMin != null) xMin = cfg.xMin;
    let yMin = cfg.yMin, yMax = cfg.yMax;
    if (yMin == null || yMax == null) {
      let lo = Infinity, hi = -Infinity;
      for (const s of cfg.series) for (const v of s.y) if (v != null && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
      const pad = (hi - lo) * 0.06 || 1;
      if (yMin == null) yMin = lo - pad; if (yMax == null) yMax = hi + pad;
    }
    // cfg.equal : même échelle sur les deux axes (profil de terrain) ; la hauteur du graphique suit,
    // entre 150 et 460 px, et l'axe trop court est prolongé pour garder l'échelle
    if (cfg.equal) {
      const pw = w - P.l - P.r, xsp = xMax - xMin || 1, ysp = yMax - yMin || 1, want = pw * ysp / xsp, ph = Math.max(150, Math.min(460, want));
      if (ph > want) yMin = yMax - ph * xsp / pw; else if (ph < want) xMax = xMin + pw * ysp / ph;
      h = Math.round(ph + P.t + P.b); canvas.style.height = h + 'px';
    }
    canvas.width = w * dpr; canvas.height = h * dpr;
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const X = v => P.l + (v - xMin) / (xMax - xMin || 1) * (w - P.l - P.r);
    const Y = v => P.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (h - P.t - P.b);
    geo = { X, Y, xMin, xMax, w, h };
    const muted = cssVar('--muted'), line = cssVar('--line');
    c.font = '12px ' + cssVar('--font-num'); c.fillStyle = muted; c.strokeStyle = line; c.lineWidth = 1;
    for (const t of niceTicks(yMin, yMax, 4)) { const y = Math.round(Y(t)) + .5; c.beginPath(); c.moveTo(P.l, y); c.lineTo(w - P.r, y); c.stroke(); c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(fr(t, Math.abs(t) < 10 && t % 1 ? 1 : 0), P.l - 6, y); }
    c.textAlign = 'center'; c.textBaseline = 'top';
    for (const t of niceTicks(xMin, xMax, Math.max(3, Math.floor(w / 80)))) c.fillText(cfg.xFmt ? cfg.xFmt(t) : fr(t), X(t), h - P.b + 5);
    const step = Math.max(1, Math.floor(n / ((w - P.l) * 1.5)));
    for (const s of cfg.series) {
      const col = cssVar(s.color);
      const sx = s.x || xs, sn = sx.length, sstep = s.x ? 1 : step;
      c.beginPath(); let started = false, first = null, last = null, fy = null, ly = null;
      for (let i = 0; i < sn; i += sstep) { const v = s.y[i]; if (v == null || !Number.isFinite(v)) { started = false; continue; } const px = X(sx[i]), py = Y(Math.max(yMin, Math.min(yMax, v))); if (!started) { c.moveTo(px, py); started = true; if (first == null) { first = px; fy = py; } } else c.lineTo(px, py); last = px; ly = py; }
      c.strokeStyle = col; c.lineWidth = s.width || 1.6; c.lineJoin = 'round'; c.setLineDash(s.dash || []); c.stroke(); c.setLineDash([]);
      if (s.fill === 'left' && first != null) { c.lineTo(X(xMin), ly); c.lineTo(X(xMin), fy); c.closePath(); c.globalAlpha = .22; c.fillStyle = col; c.fill(); c.globalAlpha = 1; }
      else if (s.fill && first != null) { c.lineTo(last, Y(yMin)); c.lineTo(first, Y(yMin)); c.closePath(); c.globalAlpha = .13; c.fillStyle = col; c.fill(); c.globalAlpha = 1; }
    }
    for (const d of cfg.dots || []) {
      const x = X(d.x), y = Y(Math.max(yMin, Math.min(yMax, d.y)));
      c.fillStyle = cssVar(d.color); c.beginPath(); c.arc(x, y, 4.5, 0, 7); c.fill();
      c.strokeStyle = cssVar('--surface'); c.lineWidth = 1.5; c.stroke();
      if (d.label) { c.font = '700 12px ' + cssVar('--font'); const right = x + 7 + c.measureText(d.label).width > w - 2; c.textAlign = right ? 'right' : 'left'; c.textBaseline = 'middle'; c.fillText(d.label, right ? x - 7 : x + 7, y); }
    }
    for (const m of cfg.markers || []) {
      if (m.i == null || m.i < 0 || m.i >= n) continue;
      const x = Math.round(X(xs[m.i])) + .5; c.strokeStyle = cssVar(m.color); c.lineWidth = 2; c.beginPath(); c.moveTo(x, P.t - 6); c.lineTo(x, h - P.b); c.stroke();
      c.fillStyle = cssVar(m.color); c.font = '600 12px ' + cssVar('--font'); c.textAlign = x > w - 70 ? 'right' : 'left'; c.textBaseline = 'bottom'; c.fillText(m.label, x + (x > w - 70 ? -4 : 4), P.t - 4);
    }
    if (st.cursor != null && st.cursor < n) {
      const i = st.cursor, x = X(xs[i]);
      c.strokeStyle = cssVar('--text'); c.globalAlpha = .5; c.lineWidth = 1; c.beginPath(); c.moveTo(x, P.t); c.lineTo(x, h - P.b); c.stroke(); c.globalAlpha = 1;
      for (const s of cfg.series) { if (s.x) continue; const v = s.y[i]; if (v == null || !Number.isFinite(v)) continue; c.fillStyle = cssVar(s.color); c.beginPath(); c.arc(x, Y(Math.max(yMin, Math.min(yMax, v))), 3.5, 0, 7); c.fill(); }
      if (cfg.tip) {
        c.font = '600 13px ' + cssVar('--font-num'); c.fillStyle = cssVar('--text'); c.textAlign = 'left'; c.textBaseline = 'top';
        let tx = P.l, ty = 4; const gapPx = 14;
        for (const part of cfg.tip(i)) { const tw = c.measureText(part).width; if (tx + tw > w - P.r && tx > P.l) { tx = P.l; ty += 15; } c.fillText(part, tx, ty); tx += tw + gapPx; }
      }
    }
  }
  function nearest(px) {
    if (!geo) return null;
    const xs = cfg.x, n = xs.length, target = geo.xMin + (px - P.l) / (geo.w - P.l - P.r) * (geo.xMax - geo.xMin);
    if (cfg.monotonic !== false) {
      let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] < target) lo = m; else hi = m; }
      return Math.abs(xs[lo] - target) <= Math.abs(xs[hi] - target) ? lo : hi;
    }
    let best = 0, bd = Infinity; for (let i = 0; i < n; i++) { const d = Math.abs(xs[i] - target); if (d < bd) { bd = d; best = i; } } return best;
  }
  let down = null;
  if (cfg.noCursor) return { draw, cfg, setCursor() {} };
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, moved: false }; });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' || down) {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) down.moved = true;
      const i = nearest(e.clientX - canvas.getBoundingClientRect().left);
      if (i != null) { st.cursor = i; draw(); cfg.onCursor?.(i); }
    }
  });
  canvas.addEventListener('pointerup', e => {
    const i = nearest(e.clientX - canvas.getBoundingClientRect().left);
    if (down && !down.moved && i != null) { st.cursor = i; draw(); cfg.onCursor?.(i); cfg.onTap?.(i); }
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  return { draw, cfg, setCursor(i) { st.cursor = i; draw(); } };
}

// Vue de dessus en SVG

// ===== Divers UI =====
let toastT;
function toast(msg) {
  document.querySelector('.toast')?.remove(); clearTimeout(toastT);
  const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = msg; document.body.append(d);
  toastT = setTimeout(() => d.remove(), 3200);
}
function applyTheme() {
  const t = S.settings.theme;
  if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
}
async function saveFile(name, text) {
  if (S.dl) {
    try { await S.dl.save({ filename: name, data: new Blob([text]) }); toast(t('Sauvegarde exportée')); return; }
    catch (e) { if (e?.code === 'declined') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.append(a); a.click(); a.remove();
}

// Boîte de dialogue maison (confirm/prompt peuvent être bloqués dans une page intégrée)
function ask({ title, text = '', fields = [], ok = t('Valider'), danger = false }) {
  return new Promise(res => {
    const w = document.createElement('div');
    w.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:30;background:rgba(0,0,0,.5);display:grid;place-items:center;padding:20px';
    w.innerHTML = `<form class="panel" style="width:100%;max-width:420px;margin:0;max-height:calc(100vh - 40px);overflow:auto" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <h3>${esc(title)}</h3>${text ? `<p class="muted" style="margin-top:0">${esc(text)}</p>` : ''}
      ${fields.map(f => `<label class="field"><span>${esc(f.label)}</span>${f.type === 'select' ? `<select name="${f.name}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(f.value) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
        : f.type === 'textarea' ? `<textarea name="${f.name}" rows="3">${esc(f.value || '')}</textarea>`
        : `<input type="${f.type || 'text'}" name="${f.name}" ${f.type === 'file' ? `accept="${esc(f.accept || '')}"` : `value="${esc(f.value || '')}"`} ${f.required ? 'required' : ''}>`}</label>`).join('')}
      <div class="row"><span class="spacer"></span><button type="button" class="btn" data-x>${t('Annuler')}</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(ok)}</button></div></form>`;
    const close = v => { w.remove(); res(v); };
    w.querySelector('[data-x]').onclick = () => close(null);
    w.addEventListener('click', e => { if (e.target === w) close(null); });
    w.querySelector('form').onsubmit = e => { e.preventDefault(); e.stopPropagation(); close(Object.fromEntries(new FormData(e.target))); };
    document.body.append(w);
    (w.querySelector('input') || w.querySelector('[type=submit]')).focus();
  });
}


// ===== Photos =====
async function resizeImage(file, max = 1600) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error(t('Image illisible'));
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.82));
  return { blob, w, h };
}
const photoUrls = new Map();
async function photoUrl(p) { if (!photoUrls.has(p.id)) photoUrls.set(p.id, await blobToDataUrl(p.blob)); return photoUrls.get(p.id); }
function dataUrlToBlob(u) { const [h, b64] = u.split(','), mime = (h.match(/:(.*?);/) || [])[1] || 'image/jpeg', bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }); }
async function photosOf(owner) { return (await DB.all('photos')).filter(p => p.owner === owner).sort((a, b) => a.ts - b.ts); }
const blobToDataUrl = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });


// ===== Topos (base-jump.org, aesbase) : wikitexte -> HTML simple =====
const TOPO_HOSTS = ['www.base-jump.org', 'aesbase.miraheze.org'];
const topoSource = u => { try { const h = new URL(u).hostname; return TOPO_HOSTS.includes(h) ? h.replace('www.', '') : null; } catch { return null; } };
function wikiToHtml(src) {
  let t = String(src || '').replace(/\r/g, '');
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  for (let i = 0; i < 6 && /\{\{[^{}]*\}\}/.test(t); i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[(?:File|Fichier|Image|Archivo|Imagen|Category|Catégorie|Categoría)\s*:[^\]]*\]\]/gi, '');
  t = t.replace(/__[A-Z]+__/g, '').replace(/<\/?(?:gallery|center|div|span|small|big|br\s*\/?)[^>]*>/gi, '\n');
  t = esc(t);
  const inline = s => s
    .replace(/&#39;&#39;&#39;&#39;&#39;(.+?)&#39;&#39;&#39;&#39;&#39;/g, '<b><i>$1</i></b>')
    .replace(/&#39;&#39;&#39;(.+?)&#39;&#39;&#39;/g, '<b>$1</b>').replace(/&#39;&#39;(.+?)&#39;&#39;/g, '<i>$1</i>')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[(https?:\/\/[^\s\]]+)\s+([^\]]+)\]/g, '<a href="$1" target="_blank" rel="noopener">$2</a>')
    .replace(/\[(https?:\/\/[^\s\]]+)\]/g, '<a href="$1" target="_blank" rel="noopener">lien</a>');
  const out = []; let para = [], list = null;
  const flushP = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushL = () => { if (list) { out.push(`<ul>${list.map(l => `<li>${inline(l)}</li>`).join('')}</ul>`); list = null; } };
  for (let line of t.split('\n')) {
    line = line.trim();
    if (/^\{\||^\|\}|^\|-|^\|\+/.test(line)) { flushP(); flushL(); continue; }
    const h = line.match(/^(={2,6})\s*(.*?)\s*\1$/);
    if (h) { flushP(); flushL(); out.push(`<h4>${inline(h[2])}</h4>`); continue; }
    if (/^[*#]/.test(line)) { flushP(); (list = list || []).push(line.replace(/^[*#:]+\s*/, '')); continue; }
    if (/^[|!]/.test(line)) {
      const cells = line.replace(/^[|!]\s*/, '').split(/\s*(?:\|\||!!)\s*/).map(x => x.replace(/^[^|]*\|(?!\|)/, '').trim()).filter(Boolean);
      if (cells.length) { flushP(); flushL(); out.push(`<p>${inline(cells.join(' · '))}</p>`); }
      continue;
    }
    if (!line) { flushP(); flushL(); continue; }
    flushL(); para.push(line.replace(/^:+\s*/, ''));
  }
  flushP(); flushL();
  return out.join('');
}

// Distance orthodromique (formule de haversine)
const Engine = {
  haversine(a, b) {
    const r = Math.PI / 180, p1 = a.lat * r, p2 = b.lat * r, dp = p2 - p1, dl = (b.lon - a.lon) * r;
    const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  },
};

// ===== État =====
const S = {
  settings: { id: 'settings', theme: 'dark', layer: 'plan', lang: null },
  data: null,            // { v, at, title, count, exits } : la base issue de la carte
  user: [],              // exits ajoutés par l'utilisateur
  exits: [], byId: new Map(),
  jumps: [],            // carnet de sauts (sur l'appareil)
  mine: new Map(),       // couche personnelle : favori, à faire, fait, note, profil laser
  pos: null,             // dernière position connue
  filters: { q: '', country: '', hmin: '', type: '', status: '', topo: false },
  sort: 'name', ui: {}, installEvt: null, dl: null,
};
const saveSettings = () => DB.put('kv', S.settings);
function rebuildIndex() {
  S.exits = [...(S.data?.exits || []), ...S.user];
  S.byId = new Map(S.exits.map(e => [e.id, e]));
}
const exitById = id => S.byId.get(id);
const mineOf = id => S.mine.get(id) || { id };
async function saveMine(id, patch) {
  const e = exitById(id), m = { ...mineOf(id), ...patch, id, n: e?.n, a: e?.a, o: e?.o, at: Date.now() };
  const empty = !m.fav && !m.todo && !m.done && !m.note && !m.laser?.length;
  if (empty) { S.mine.delete(id); await DB.del('mine', id); } else { S.mine.set(id, m); await DB.put('mine', m); }
  return m;
}

// ===== Données : copie intégrée, copie locale, mise à jour depuis la carte =====
async function loadAll() {
  const st = await DB.get('kv', 'settings'); if (st) Object.assign(S.settings, st);
  const local = await DB.get('kv', 'data');
  let bundled = null;
  try { bundled = await (await fetch('/data/exits.json')).json(); } catch { }
  // la plus récente des deux gagne
  S.data = [local?.data, bundled].filter(Boolean).sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0))[0] || { exits: [] };
  S.user = await DB.all('userExits');
  S.jumps = await DB.all('jumps');
  for (const m of await DB.all('mine')) S.mine.set(m.id, m);
  rebuildIndex();
}
// Après une mise à jour de la carte, un exit renommé ou déplacé change d'identifiant :
// on raccroche les données personnelles au même nom à moins de 300 m, ou au point le plus proche à moins de 30 m.
function relinkMine() {
  let moved = 0, lost = 0;
  for (const m of [...S.mine.values()]) {
    if (S.byId.has(m.id) || m.a == null) continue;
    const cands = S.exits.map(e => ({ e, d: Engine.haversine({ lat: m.a, lon: m.o }, { lat: e.a, lon: e.o }) }));
    const hit = cands.filter(c => c.e.n === m.n && c.d < 300).sort((x, y) => x.d - y.d)[0] || cands.filter(c => c.d < 30).sort((x, y) => x.d - y.d)[0];
    if (hit && !S.mine.has(hit.e.id)) { DB.del('mine', m.id); S.mine.delete(m.id); const n = { ...m, id: hit.e.id, n: hit.e.n, a: hit.e.a, o: hit.e.o }; S.mine.set(n.id, n); DB.put('mine', n); moved++; }
    else lost++;
  }
  return { moved, lost };
}
async function checkUpdate(manual) {
  if (!navigator.onLine) { if (manual) toast(t('Pas de réseau')); return; }
  try {
    const r = await fetch('/api/exits?v=' + encodeURIComponent(S.data?.v || ''));
    if (r.status === 304) { if (manual) toast(t('La base est à jour')); return; }
    if (!r.ok) throw new Error();
    const d = await r.json();
    if (!d.exits?.length || d.v === S.data?.v) { if (manual) toast(t('La base est à jour')); return; }
    const before = new Set((S.data?.exits || []).map(e => e.id));
    // garde-fou : un lien topo déjà connu n'est jamais perdu par une base serveur moins complète
    for (const e of d.exits) if (!e.u) { const old = S.byId.get(e.id); if (old?.u && !old.user) e.u = old.u; }
    S.data = d; await DB.put('kv', { id: 'data', data: d }); rebuildIndex();
    const added = d.exits.filter(e => !before.has(e.id)).length, rl = relinkMine();
    toast(added ? tn(added, 'Base mise à jour : {n} exit nouveau ou modifié', 'Base mise à jour : {n} exits nouveaux ou modifiés') : t('Base mise à jour'));
    if (rl.lost) console.warn(rl.lost, 'éléments personnels sans exit correspondant');
    refreshMarkers(); render();
  } catch { if (manual) toast(t('Mise à jour impossible pour le moment')); }
}

// ===== Tableaux laser des topos =====
// Tableaux « Infos laser » des topos (wikitexte) : colonne 1 = hauteur sous l'exit, colonne 2 = avancée du terrain.
// Un tableau est retenu si son titre, son en-tête ou le texte juste avant parle de laser. Retourne [{ title, pts:[{d,h}] }].
function laserTablesFromWiki(src) {
  const lines = String(src || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').split('\n'), out = [];
  const plain = s => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').trim();
  const num = s => { const m = plain(s).replace(/(\d),(\d)/g, '$1.$2').replace(/[−–]/g, '-').match(/-?\s*\d+(?:\.\d+)?/); return m ? +m[0].replace(/\s/g, '') : null; };
  let heading = '', before = [], tbl = null, row = null;
  const endRow = () => {
    if (!tbl || !row) return;
    const a = row.length >= 2 ? num(row[0]) : null, b = row.length >= 2 ? num(row[1]) : null;
    if (a != null && b != null) tbl.pts.push({ h: Math.abs(a), d: b });
    else tbl.head.push(row.map(plain).join(' '));
    row = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    const hm = line.match(/^(={2,6})\s*(.*?)\s*\1$/);
    if (!tbl && hm) { heading = plain(hm[2]); before = []; continue; }
    if (/^\{\|/.test(line)) { tbl = { ctx: [heading, ...before.slice(-3)].join(' '), head: [], pts: [] }; row = null; continue; }
    if (!tbl) { if (line) before.push(plain(line)); continue; }
    if (/^\|\}/.test(line)) {
      endRow();
      const title = [tbl.cap, ...tbl.head].filter(Boolean).join(' ');
      if (/laser/i.test(`${tbl.ctx} ${title}`) && tbl.pts.length >= 2) out.push({ title: tbl.cap || heading, pts: tbl.pts.sort((x, y) => x.h - y.h) });
      tbl = null; before = []; continue;
    }
    if (/^\|\+/.test(line)) { tbl.cap = plain(line.slice(2)); continue; }
    if (/^\|-/.test(line)) { endRow(); continue; }
    if (/^[|!]/.test(line)) {
      // cellules sur une ligne (|| ou !!) ou une par ligne ; « attributs | contenu » -> contenu
      const cells = line.slice(1).split(/\|\||!!/).map(c => c.replace(/^[^|[\]]*\|(?!\|)/, '').trim());
      (row = row || []).push(...cells);
    }
  }
  return out;
}

// ===== Géographie =====
const dist = (a, b) => Engine.haversine({ lat: a.lat ?? a.a, lon: a.lon ?? a.o }, { lat: b.lat ?? b.a, lon: b.lon ?? b.o });
function bearing(from, to) {
  const r = Math.PI / 180, f1 = from.lat * r, f2 = to.a * r, dl = (to.o - from.lon) * r;
  const y = Math.sin(dl) * Math.cos(f2), x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return (Math.atan2(y, x) / r + 360) % 360;
}
const compass = deg => t(['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(deg / 45) % 8]);
const fmtKm = m => m < 1000 ? `${fr(m)} m` : m < 10000 ? `${fr(m / 1000, 1)} km` : `${fr(m / 1000)} km`;
function locate() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error(t("La localisation n'est pas disponible sur cet appareil.")));
    navigator.geolocation.getCurrentPosition(p => { S.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; res(S.pos); },
      () => rej(new Error(t('Position indisponible : autorise la localisation pour BASE Topo.'))), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
}

// ===== Filtres =====
const TYPE_GROUPS = { SL: /\bs\.?l\b|static/i, GB: /\bgb\b|grande?\s*boucle/i, SD: /\bsd\b|slider/i, ALM: /alm|à la main|a la main|hand ?held|\bhh\b/i, WS: /wingsuit|\bws\b/i };
const TYPE_LABELS = { SL: 'Static-line (SL)', GB: 'GB', SD: 'Slider down (SD)', ALM: 'À la main', WS: 'Wingsuit' };
const hasFilters = () => { const f = S.filters; return !!(f.q || f.country || f.hmin || f.type || f.status || f.topo); };
function matchExit(e, f = S.filters) {
  if (f.q) { const q = f.q.toLowerCase(); if (!`${e.n} ${e.c || ''} ${e.c ? tc(e.c) : ''} ${e.t || ''}`.toLowerCase().includes(q)) return false; }
  if (f.country && (e.c || 'Autres pays') !== f.country) return false;
  if (f.hmin && !(e.h >= +f.hmin)) return false;
  if (f.type && !(e.t && TYPE_GROUPS[f.type].test(e.t))) return false;
  if (f.topo && !e.u) return false;
  if (f.status) {
    const m = S.mine.get(e.id);
    if (f.status === 'user' ? !e.user : !m || !(f.status === 'note' ? m.note : m[f.status])) return false;
  }
  return true;
}
const visibleExits = () => S.exits.filter(e => matchExit(e));
