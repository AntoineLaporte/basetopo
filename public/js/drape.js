// ===== Plaquer un vol du carnet sur la carte =====
// Le profil du vol (distance parcourue, hauteur perdue depuis l'exit) est posé depuis un autre point d'exit,
// soit en ligne droite vers un point touché (avec un cône d'écart autour de la ligne), soit le long d'une ligne
// tracée point par point. Chaque morceau est coloré selon la marge entre le vol et le relief (modèle de terrain).
const DRAPE_COL = { below: '#FF1744', close: '#FF9100', ok: '#00C853' };
const DRAPE_MARGIN = 50; // m : en dessous, la marge est jugée faible
const DRAPE_CONES = [0, 10, 20, 30]; // demi-angle du cône, en degrés
const D = { j: null, F: null, start: null, mode: 'line', cone: 20, dir: null, path: [], z0: null, z0User: false, terr: new Map(), res: null, layer: null, seq: 0 };

// Profil du vol de l'exit à l'ouverture, rééchantillonné (≤ 150 points) : s = distance parcourue, dh, e/n = décalage en m
function drapeProfile(tr) {
  const geo = tr.geo, pts = tr.pts, pullH = tr.stats.pullPt?.[1];
  let end = geo.length - 1;
  if (pullH != null) { const i = pts.findIndex(p => p[1] <= pullH); if (i > 0) end = i; }
  const [a0, o0] = geo[0], k = Math.cos(a0 * Math.PI / 180) * 111320, raw = [];
  for (let i = 0, s = 0; i <= end; i++) {
    const e = (geo[i][1] - o0) * k, n = (geo[i][0] - a0) * 111320;
    if (i) s += Math.hypot(e - raw[i - 1].e, n - raw[i - 1].n);
    raw.push({ s, dh: pts[i][1], e, n });
  }
  const total = raw[raw.length - 1].s, step = Math.max(5, total / 150), F = [raw[0]];
  for (const p of raw) if (p.s - F[F.length - 1].s >= step) F.push(p);
  if (F[F.length - 1] !== raw[raw.length - 1]) F.push(raw[raw.length - 1]);
  const last = F[F.length - 1];
  return { pts: F, total, axis: (Math.atan2(last.e, last.n) * 180 / Math.PI + 360) % 360 };
}
const enToLL = (o, e, n) => [o.lat + n / 111320, o.lng + e / (111320 * Math.cos(o.lat * Math.PI / 180))];
const llToEN = (o, p) => [(p.lng - o.lng) * 111320 * Math.cos(o.lat * Math.PI / 180), (p.lat - o.lat) * 111320];
function bearingLL(a, b) { const [e, n] = llToEN(a, b); return (Math.atan2(e, n) * 180 / Math.PI + 360) % 360; }

// Position de chaque point du profil sur la carte ; en ligne droite, `off` tourne la ligne de ce nombre de degrés
function drapePlace(off = 0, pts = D.F.pts) {
  const o = D.start, F = D.F;
  if (D.mode === 'path' && D.path.length) {
    const v = [[0, 0], ...D.path.map(p => llToEN(o, p))], seg = [];
    for (let i = 1; i < v.length; i++) seg.push({ a: v[i - 1], b: v[i], l: Math.hypot(v[i][0] - v[i - 1][0], v[i][1] - v[i - 1][1]) });
    return pts.map(p => {
      let s = p.s, i = 0;
      while (i < seg.length - 1 && s > seg[i].l) s -= seg[i++].l;
      const g = seg[i], f = g.l ? s / g.l : 0; // au-delà du dernier point, la ligne continue tout droit
      return enToLL(o, g.a[0] + (g.b[0] - g.a[0]) * f, g.a[1] + (g.b[1] - g.a[1]) * f);
    });
  }
  // ligne droite : chaque point à sa distance parcourue depuis l'exit, dans la direction choisie (par défaut celle du vol)
  const b = ((D.dir ? bearingLL(o, D.dir) : F.axis) + off) * Math.PI / 180, se = Math.sin(b), cn = Math.cos(b);
  return pts.map(p => enToLL(o, p.s * se, p.s * cn));
}
// Cône : rayons de -cone à +cone autour de la ligne droite, sur un profil allégé (≤ 40 points)
function drapeConeRays() {
  if (D.mode !== 'line' || !D.cone) return null;
  const P = D.F.pts, k = Math.max(1, Math.ceil(P.length / 40)), pts = P.filter((_, i) => i % k === 0 || i === P.length - 1);
  const rays = [];
  for (let a = -D.cone; a <= D.cone + 1e-9; a += D.cone / 4) rays.push(drapePlace(a, pts));
  return { pts, rays };
}

// start : point d'exit déjà choisi (fiche d'un point ou d'un exit sur la carte)
function startDrape(jumpId, start) {
  const j = S.jumps.find(x => x.id === jumpId); if (!topViewOk(j)) return;
  clearDrape(); clearJumpOnMap();
  if (start) {
    Object.assign(D, { j, F: drapeProfile(j.track), srcs: new Set(), start: L.latLng(start), mode: 'line', dir: null, path: [], z0: null, z0User: false, res: null });
    closeSheet(); M.pick = drapePick; return drapeRun();
  }
  Object.assign(D, { j, F: drapeProfile(j.track), srcs: new Set(), start: null, mode: 'line', dir: null, path: [], z0: null, z0User: false, res: null });
  go('#/map');
  setTimeout(() => { M.map.invalidateSize(); M.pick = drapePick; drapePanel(); }, 120);
}
function drapePick(ll) {
  if (!D.start) {
    D.start = ll; D.z0 = null; D.z0User = false;
  }
  else if (D.mode === 'line') D.dir = ll;
  else D.path.push(ll);
  drapeRun();
}
async function drapeRun() {
  const seq = ++D.seq, placed = drapePlace(), cone = drapeConeRays();
  drapeDraw(placed, null); drapePanel(t('Calcul du relief…'));
  const key = p => p[0].toFixed(5) + ',' + p[1].toFixed(5), toLL = p => ({ lat: p[0], lng: p[1] });
  const want = [D.start, ...placed.map(toLL), ...(cone ? cone.rays.flat().map(toLL) : [])];
  const miss = want.filter(p => !D.terr.has(key([p.lat, p.lng])));
  try {
    const z = await altsOf(miss.map(p => [p.lat, p.lng]));
    miss.forEach((p, i) => D.terr.set(key([p.lat, p.lng]), z[i]));
    z.src.forEach(x => D.srcs.add(x));
  } catch { if (seq === D.seq) drapePanel(t('Relief indisponible (hors ligne ?)')); return; }
  if (seq !== D.seq) return;
  if (!D.z0User) D.z0 = D.terr.get(key([D.start.lat, D.start.lng]));
  const terr = placed.map(p => D.terr.get(key(p)));
  const alt = D.F.pts.map(p => D.z0 + p.dh), gap = alt.map((a, i) => terr[i] == null ? null : a - terr[i]);
  if (cone) cone.gap = cone.rays.map(ray => ray.map((p, i) => { const z = D.terr.get(key(p)); return z == null ? null : D.z0 + cone.pts[i].dh - z; }));
  D.res = { placed, terr, alt, gap, cone, src: [...D.srcs].join(', ') };
  drapeDraw(placed, gap, cone); drapePanel(); drapeFit(cone ? [...placed, ...cone.rays[0], ...cone.rays[cone.rays.length - 1]] : placed);
}
// recadre seulement si le vol sort de la partie de carte visible au-dessus de la fiche
function drapeFit(placed) {
  const sz = M.map.getSize(), sh = $('#sheet').offsetHeight + 16, top = 90;
  const vis = L.latLngBounds(M.map.containerPointToLatLng([10, top]), M.map.containerPointToLatLng([sz.x - 10, sz.y - sh]));
  const b = L.latLngBounds(placed).extend(D.start);
  if (!vis.contains(b)) M.map.fitBounds(b, { paddingTopLeft: [30, top + 10], paddingBottomRight: [30, sh + 20], maxZoom: 16, animate: false });
}
const gapCls = g => g == null ? 'ok' : g < 0 ? 'below' : g < DRAPE_MARGIN ? 'close' : 'ok';
function drapeDraw(placed, gap, cone) {
  if (D.layer) M.map.removeLayer(D.layer);
  const L1 = [];
  // cône projeté : une case par intervalle entre deux rayons et deux distances, couleur de sa plus petite marge
  if (cone) for (let r = 1; r < cone.rays.length; r++) for (let i = 1; i < cone.pts.length; i++) {
    const g = [cone.gap[r - 1][i - 1], cone.gap[r - 1][i], cone.gap[r][i], cone.gap[r][i - 1]].map(v => v ?? Infinity);
    L1.push(L.polygon([cone.rays[r - 1][i - 1], cone.rays[r - 1][i], cone.rays[r][i], cone.rays[r][i - 1]],
      { stroke: false, fillColor: DRAPE_COL[gapCls(Math.min(...g))], fillOpacity: .38, interactive: false }));
  }
  if (D.mode === 'path' && D.path.length) {
    const line = [D.start, ...D.path];
    L1.push(L.polyline(line, { color: '#fff', weight: 2, dashArray: '4 6', interactive: false }));
    D.path.forEach(p => L1.push(L.circleMarker(p, { radius: 5, color: '#263238', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false })));
  }
  if (D.mode === 'line' && D.dir) L1.push(L.circleMarker(D.dir, { radius: 5, color: '#263238', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }));
  L1.push(L.polyline(placed, { color: '#fff', weight: 8, opacity: .85, interactive: false }));
  // morceaux de même couleur réunis en une seule ligne ; la couleur d'un morceau est celle de sa plus petite marge
  const cls = i => gap ? gapCls(Math.min(gap[i - 1] ?? Infinity, gap[i] ?? Infinity)) : null;
  for (let i = 1, from = 0; i < placed.length; i++) {
    if (i === placed.length - 1 || cls(i + 1) !== cls(i)) {
      L1.push(L.polyline(placed.slice(from, i + 1), { color: gap ? DRAPE_COL[cls(i)] : '#FFAB40', weight: 5, interactive: false }));
      from = i;
    }
  }
  L1.push(L.circleMarker(D.start, { radius: 7, color: '#fff', weight: 2, fillColor: '#69F0AE', fillOpacity: 1, interactive: false }));
  const end = placed[placed.length - 1];
  if (D.mode === 'line') L1.push(drapeEndHandle(end));
  else L1.push(L.circleMarker(end, { radius: 6, color: '#fff', weight: 2, fillColor: '#FF5252', fillOpacity: 1, interactive: false }));
  D.layer = L.layerGroup(L1).addTo(M.map);
}
// Point final de la ligne droite : appui long dessus, puis glisser ; il tourne autour de l'exit (distance fixe)
// et la nouvelle direction est calculée au relâchement.
function drapeEndHandle(end) {
  const mk = L.marker(end, { icon: L.divIcon({ className: 'drape-end', html: '<i></i>', iconSize: [26, 26] }), keyboard: false });
  mk.on('add', () => {
    const el = mk.getElement(); let timer = null, drag = null, down = null;
    // l'appui sur le point ne fait ni défiler la carte ni toucher la carte
    L.DomEvent.on(el, 'mousedown touchstart dblclick click contextmenu', L.DomEvent.stopPropagation);
    L.DomEvent.on(el, 'contextmenu', L.DomEvent.preventDefault);
    const at = ev => M.map.mouseEventToLatLng(ev);
    const onCircle = ll => { const b = bearingLL(D.start, ll) * Math.PI / 180; return L.latLng(enToLL(D.start, D.F.total * Math.sin(b), D.F.total * Math.cos(b))); };
    el.addEventListener('pointerdown', ev => {
      ev.stopPropagation(); down = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
      try { el.setPointerCapture(ev.pointerId); } catch {}
      timer = setTimeout(() => {
        timer = null; M.map.dragging.disable(); el.classList.add('on'); navigator.vibrate?.(15);
        drag = L.polyline([D.start, end], { color: '#fff', weight: 3, dashArray: '6 6', interactive: false }).addTo(M.map);
      }, 350);
    });
    el.addEventListener('pointermove', ev => {
      if (timer && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 10) { clearTimeout(timer); timer = null; }
      if (!drag) return;
      const ll = onCircle(at(ev)); mk.setLatLng(ll); drag.setLatLngs([D.start, ll]);
    });
    const up = ev => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!drag) return;
      const ll = onCircle(at(ev)); M.map.removeLayer(drag); drag = null; el.classList.remove('on');
      M.map.dragging.enable(); D.dir = ll; drapeRun();
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  return mk;
}
function drapePanel(msg) {
  const j = D.j, e = exitById(j.exitId), r = D.res;
  let body;
  if (!D.start) body = `<p style="margin:6px 0 0">${t("Touche le point d'exit sur la carte (ou un exit).")}</p>`;
  else {
    const hint = D.mode === 'line' ? t('Touche la carte pour orienter le vol, ou appui long sur le point rouge puis glisse.') : t('Touche la carte pour ajouter un point à la ligne de vol.');
    body = `<div class="chips" style="margin-top:8px">
        <button class="chip" data-act="drapeMode" data-v="line" aria-pressed="${D.mode === 'line'}">${t('Ligne droite')}</button>
        <button class="chip" data-act="drapeMode" data-v="path" aria-pressed="${D.mode === 'path'}">${t('Tracé point par point')}</button>
        ${D.mode === 'path' && D.path.length ? `<button class="chip" data-act="drapeUndo">↶ ${t('Annuler le point')}</button>` : ''}
        <button class="chip" data-act="drapeRestart">${t("Changer l'exit")}</button></div>
      ${D.mode === 'line' ? `<div class="chips"><span class="small muted" style="align-self:center">${t('Cône')}</span>${DRAPE_CONES.map(c => `<button class="chip" data-act="drapeCone" data-v="${c}" aria-pressed="${D.cone === c}">${c ? '±' + c + '°' : t('aucun')}</button>`).join('')}</div>` : ''}
      <div class="small muted">${hint}</div>
      <div class="row" style="margin-top:6px;gap:8px;align-items:center"><label class="small" style="white-space:nowrap">${t('Exit à')} <input type="number" data-drape="z0" value="${D.z0 != null ? Math.round(D.z0) : ''}" style="width:84px;padding:4px 8px"> m</label>
        ${msg ? `<div class="small muted" style="flex:1;min-width:0">${esc(msg)}</div>` : ''}</div>
      ${r && !msg ? `<canvas id="cDrape" style="width:100%;height:96px;margin-top:4px"></canvas>
      <div class="small muted"><span style="color:${DRAPE_COL.ok}">■</span> &gt; ${DRAPE_MARGIN} m <span style="color:${DRAPE_COL.close}">■</span> 0–${DRAPE_MARGIN} m <span style="color:${DRAPE_COL.below}">■</span> ${t('sous le relief')} · ${t('relief {src}', { src: r.src })}</div>` : ''}`;
  }
  $('#sheet').innerHTML = `<div class="sheet-in" style="padding:10px 12px">
    <div class="row" style="align-items:center"><div style="flex:1;min-width:0"><b>${t('Vol plaqué')}</b>
    <span class="muted small">${esc([e?.n || j.exitName, j.date, t('{d} m de vol', { d: fr(Math.round(D.F.total)) })].filter(Boolean).join(' · '))}</span></div>
    <button class="iconbtn" data-act="drapeClose" aria-label="${t('Fermer')}">✕</button></div>${body}</div>`;
  $('#sheet').hidden = false;
  if (r && !msg) {
    const x = D.F.pts.map(p => p.s);
    makeChart($('#cDrape'), { x, noCursor: true, xFmt: v => fr(v) + ' m',
      series: [{ x, y: r.terr, color: '--muted', fill: true }, { x, y: r.alt, color: '--c-alt', width: 2.5 }] }).draw();
  }
}
function clearDrape() {
  M.pick = null; D.seq++; M.map?.dragging.enable();
  if (D.layer) { M.map.removeLayer(D.layer); D.layer = null; }
}
// Depuis la fiche d'un point ou d'un exit : choix du vol du carnet à plaquer depuis ce point
async function drapeHere(lat, lon) {
  const list = S.jumps.filter(topViewOk).sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) return toast(t('Aucun saut avec une trace validée dans le carnet'));
  let id = list[0].id;
  if (list.length > 1) {
    const r = await ask({ title: t('Plaquer un vol'), text: t('Le vol choisi part de ce point.'), ok: t('Plaquer'),
      fields: [{ name: 'j', label: t('Saut du carnet'), type: 'select', value: id,
        options: list.map(j => [j.id, [j.date, exitById(j.exitId)?.n || j.exitName, j.track.stats.dist != null ? fr(j.track.stats.dist) + ' m' : ''].filter(Boolean).join(' · ')]) }] });
    if (!r) return; id = r.j;
  }
  startDrape(id, [lat, lon]);
}
const drapeActs = {
  drape: el => startDrape(el.dataset.id),
  drapeHere: el => drapeHere(+el.dataset.lat, +el.dataset.lon),
  drapeMode: el => { D.mode = el.dataset.v; drapeRun(); },
  drapeCone: el => { D.cone = +el.dataset.v; drapeRun(); },
  drapeUndo: () => { D.path.pop(); drapeRun(); },
  drapeRestart: () => { Object.assign(D, { start: null, dir: null, path: [], res: null, z0User: false }); if (D.layer) { M.map.removeLayer(D.layer); D.layer = null; } drapePanel(); },
  drapeClose: () => { clearDrape(); closeSheet(); },
};
document.addEventListener('change', e => {
  if (e.target.dataset?.drape !== 'z0') return;
  const v = parseFloat(e.target.value);
  if (Number.isFinite(v) ? D.z0User && v === D.z0 : !D.z0User) return; // rien de changé
  if (Number.isFinite(v)) { D.z0 = v; D.z0User = true; } else D.z0User = false;
  setTimeout(drapeRun); // hors de l'événement : la fiche est redessinée, champ compris
});
