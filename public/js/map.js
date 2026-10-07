// ===== Carte (Leaflet) =====
// La carte est créée une seule fois et reste en mémoire : changer d'onglet ne la recharge pas.
const LAYERS = {
  plan: { label: 'Plan', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', opts: { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } },
  relief: { label: 'Relief', url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', opts: { maxZoom: 17, subdomains: 'abc', attribution: 'Carte © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a>, données © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } },
  satellite: { label: 'Satellite', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', opts: { maxZoom: 19, attribution: 'Imagerie © Esri, Maxar, Earthstar Geographics' } },
};
const M = { map: null, tiles: null, cluster: null, markers: new Map(), me: null, selected: null };

function markerStyle(e) {
  const m = S.mine.get(e.id), sel = M.selected === e.id;
  return {
    radius: sel ? 13 : m?.fav ? 11 : 9, weight: sel ? 4 : m?.fav || m?.done ? 3 : 2,
    color: sel ? '#ffffff' : m?.fav ? '#FFD600' : m?.done ? '#69F0AE' : 'rgba(0,0,0,.55)',
    fillColor: e.user ? '#FF4081' : e.k || '#4FC3F7', fillOpacity: .95,
  };
}
function initMap() {
  if (M.map) return;
  const v = S.settings.view || { lat: 46.2, lon: 6.5, z: 6 };
  // rendu canvas avec une tolérance de clic : un point se touche à 14 px autour de lui
  M.map = L.map('map', { zoomControl: false, attributionControl: true, worldCopyJump: true, renderer: L.canvas({ tolerance: 14 }) }).setView([v.lat, v.lon], v.z);
  M.map.attributionControl.setPrefix(false);
  setLayer(S.settings.layer);
  M.cluster = L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 48, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 13, chunkedLoading: true,
    iconCreateFunction: c => { const n = c.getChildCount(); const s = n < 10 ? 34 : n < 100 ? 40 : 48; return L.divIcon({ html: `<span>${n}</span>`, className: 'cluster', iconSize: [s, s] }); },
  });
  M.map.addLayer(M.cluster);
  refreshMarkers();
  M.map.on('moveend', () => { const c = M.map.getCenter(); S.settings.view = { lat: +c.lat.toFixed(4), lon: +c.lng.toFixed(4), z: M.map.getZoom() }; clearTimeout(M.saveT); M.saveT = setTimeout(saveSettings, 800); });
  M.map.on('click', () => closeSheet());
  M.map.on('contextmenu', e => addExitAt(e.latlng.lat, e.latlng.lng));
}
function setLayer(k) {
  const l = LAYERS[k] || LAYERS.plan;
  if (M.tiles) M.map.removeLayer(M.tiles);
  M.tiles = L.tileLayer(l.url, { ...l.opts, crossOrigin: true }).addTo(M.map);
  S.settings.layer = k in LAYERS ? k : 'plan'; saveSettings();
  document.querySelectorAll('[data-act=layer]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.settings.layer)));
}
function refreshMarkers() {
  if (!M.map) return;
  M.cluster.clearLayers(); M.markers.clear();
  const list = visibleExits(), layers = [];
  for (const e of list) {
    const mk = L.circleMarker([e.a, e.o], markerStyle(e));
    mk.on('click', ev => { L.DomEvent.stopPropagation(ev); openSheet(e.id); });
    M.markers.set(e.id, mk); layers.push(mk);
  }
  M.cluster.addLayers(layers);
  const b = $('#mapFilter');
  if (b) { b.hidden = !hasFilters(); b.innerHTML = `${t('{n} exits filtrés', { n: fr(list.length) })} <button class="link" data-act="clearFilters">${t('Effacer')}</button>`; }
}
function restyle(id) { const e = exitById(id), mk = M.markers.get(id); if (e && mk) mk.setStyle(markerStyle(e)); }

// Fiche rapide en bas de la carte
function openSheet(id) {
  const e = exitById(id); if (!e) return;
  const prev = M.selected; M.selected = id; if (prev) restyle(prev); restyle(id);
  const m = mineOf(id), d = S.pos ? dist(S.pos, e) : null;
  const info = [e.h ? `${e.h} m` : null, e.t, e.c && tc(e.c)].filter(Boolean).join(', ');
  $('#sheet').innerHTML = `<div class="sheet-in">
    <div class="row" style="align-items:flex-start"><div style="flex:1;min-width:0"><h3 style="margin:0">${esc(e.n)}</h3>
    <div class="muted small">${esc(info)}${d != null ? ` · ${fmtKm(d)} ${compass(bearing(S.pos, e))}` : ''}</div></div>
    <button class="iconbtn" data-act="fav" data-id="${id}" aria-pressed="${!!m.fav}" aria-label="${t('Favori')}">${m.fav ? '★' : '☆'}</button></div>
    <div class="row wrap" style="margin-top:10px"><button class="btn primary" data-act="nav" data-to="#/exit/${id}">${t(e.u ? 'Fiche et topo' : 'Fiche')}</button>
    <button class="btn" data-act="weather" data-id="${id}">${t('Météo')}</button><a class="btn" href="${navUrl(e)}" target="_blank" rel="noopener">${t('Itinéraire')}</a></div></div>`;
  $('#sheet').hidden = false;
}
function closeSheet() { const prev = M.selected; M.selected = null; if (prev) restyle(prev); const s = $('#sheet'); if (s) s.hidden = true; }
function focusExit(id, zoom = 14) {
  const e = exitById(id); if (!e) return;
  const box = $('#mapResults'); if (box) box.hidden = true;
  const inp = $('#mapSearch'); if (inp) { inp.value = ''; inp.blur(); }
  if (!M.markers.has(id) && hasFilters()) { S.filters = { q: '', country: '', hmin: '', type: '', status: '', topo: false }; refreshMarkers(); }
  go('#/map');
  setTimeout(() => {
    M.map.invalidateSize();
    M.map.setView([e.a, e.o], Math.max(zoom, M.map.getZoom()), { animate: false });
    openSheet(id);
  }, 60);
}
async function showMe() {
  try {
    const p = await locate();
    if (!M.me) M.me = L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2979FF', fillOpacity: 1 }).addTo(M.map);
    else M.me.setLatLng([p.lat, p.lon]);
    M.map.setView([p.lat, p.lon], Math.max(11, M.map.getZoom()));
  } catch (err) { toast(err.message); }
}
const navUrl = e => `https://www.google.com/maps/dir/?api=1&destination=${e.a},${e.o}`;

async function addExitAt(lat, lon) {
  const r = await ask({ title: t('Ajouter un exit ici'), text: t('{p}. Il restera sur ton appareil et dans tes sauvegardes.', { p: `${lat.toFixed(5)}, ${lon.toFixed(5)}` }), ok: t('Ajouter'),
    fields: [{ name: 'n', label: t('Nom'), required: true }, { name: 'h', label: t('Hauteur en mètres (facultatif)'), type: 'number' }, { name: 't', label: t('Type (facultatif)'), value: '' }] });
  if (!r?.n?.trim()) return;
  const e = { id: uid('u'), n: r.n.trim(), a: +lat.toFixed(6), o: +lon.toFixed(6), user: true, ...(+r.h > 0 ? { h: Math.round(+r.h) } : {}), ...(r.t?.trim() ? { t: r.t.trim() } : {}) };
  await DB.put('userExits', e); S.user.push(e); rebuildIndex(); refreshMarkers();
  toast(t('Exit ajouté')); openSheet(e.id);
}

// Recherche rapide sur la carte
function mapSearch(q) {
  const box = $('#mapResults'); if (!box) return;
  q = q.trim().toLowerCase();
  if (q.length < 2) { box.hidden = true; return; }
  const r = S.exits.filter(e => e.n.toLowerCase().includes(q)).sort((a, b) => a.n.toLowerCase().indexOf(q) - b.n.toLowerCase().indexOf(q) || a.n.localeCompare(b.n, lang())).slice(0, 8);
  box.innerHTML = r.length ? r.map(e => `<button class="item" data-act="focus" data-id="${e.id}"><span class="dot" style="background:${e.user ? '#FF4081' : e.k || 'var(--primary)'}"></span><span style="flex:1;min-width:0"><span class="t">${esc(e.n)}</span><br><span class="d">${esc([e.h ? e.h + ' m' : '', e.c && tc(e.c)].filter(Boolean).join(', '))}</span></span></button>`).join('') : '<p class="muted small" style="padding:10px 12px;margin:0">' + t('Aucun exit trouvé') + '</p>';
  box.hidden = false;
}
