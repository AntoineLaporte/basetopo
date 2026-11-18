// ===== Carte (Leaflet) =====
// La carte est créée une seule fois et reste en mémoire : changer d'onglet ne la recharge pas.
const LAYERS = {
  plan: { label: 'Plan', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', opts: { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } },
  relief: { label: 'Relief', make: () => makeRelief() }, // carte nationale ou OpenTopoMap, voir plus bas
  satellite: { label: 'Satellite', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', opts: { maxZoom: 19, attribution: 'Imagerie © Esri, Maxar, Earthstar Geographics' } },
};
const M = { map: null, tiles: null, cluster: null, markers: new Map(), me: null, selected: null };

// Logos des exits, repris de la carte Google My Maps d'origine (champ i de la base) :
// p parachute et w wingsuit dans un rond de couleur, m épingle de couleur, sans logo : épingle bleue à point sombre.
// Sur les couleurs claires (jaunes, blanc), le dessin passe en sombre pour rester lisible.
const GLYPHS = {
  p: '<path d="M3.2 9.6C4.6 5.3 8.1 3.2 12 3.2s7.4 2.1 8.8 6.4l-2.2.8-2.2-.8-2.2.8-2.2-.8-2.2.8-2.2-.8-2.2.8z"/>'
    + '<path d="M4.6 10.3L10 15M19.4 10.3L14 15M9.4 10.7l.9 4.1M14.6 10.7l-.9 4.1" fill="none" stroke-width=".9" stroke-linecap="round"/>'
    + '<circle cx="12" cy="15.5" r="1.35"/><path d="M10 15l1.2 2.4M14 15l-1.2 2.4M12 17.4v3M12 20.2l-1.3 2.2M12 20.2l1.3 2.2" fill="none" stroke-width="1.4" stroke-linecap="round"/>'
    + '<path d="M12 17.2v3.2" fill="none" stroke-width="2.4" stroke-linecap="round"/>',
  w: '<circle cx="12" cy="4.4" r="2"/><path d="M12 7.2c1.4 0 2 .8 2.3 1.8l6.5 3.6c.5.3.3 1-.2 1l-6.2-.2 1 7c.1.6-.5.9-.9.5L12 18.6l-2.5 2.3c-.4.4-1 .1-.9-.5l1-7-6.2.2c-.5 0-.7-.7-.2-1L9.7 9c.3-1 .9-1.8 2.3-1.8z"/>',
};
const MARK_DEFAULT = '#6B9CF7', MARK_USER = '#FF4081';
function isLight(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}
// Dessin SVG d'un exit (carte, listes)
function exitSvg(e, cls = '') {
  const kind = e.user ? 'm' : e.i, col = e.user ? MARK_USER : e.k || MARK_DEFAULT, ink = isLight(col) ? '#263238' : '#fff';
  if (GLYPHS[kind]) return `<svg class="${cls}" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.6" fill="${col}" stroke="#fff" stroke-width="2"/>`
    + `<g transform="translate(4.4 4.2) scale(.8)" fill="${ink}" stroke="${ink}" stroke-width="0">${GLYPHS[kind]}</g></svg>`;
  const dot = kind === 'm' ? `<circle cx="12" cy="11.6" r="4" fill="${ink}"/>` : '<circle cx="12" cy="11.6" r="3.2" fill="#1A237E"/>';
  return `<svg class="${cls} pin" viewBox="0 0 24 34" aria-hidden="true"><path d="M12 1.5C6.2 1.5 1.5 6.1 1.5 11.9c0 7.4 8.2 14.3 10 20.6.1.4.9.4 1 0 1.8-6.3 10-13.2 10-20.6C22.5 6.1 17.8 1.5 12 1.5z" fill="${col}" stroke="#fff" stroke-width="1.6"/>${dot}</svg>`;
}
// Icône Leaflet d'un exit : logo + pastilles favori (étoile) et fait (coche), plus grand quand il est sélectionné.
// Les icônes identiques sont partagées.
const ICON_CACHE = new Map();
function markerIcon(e) {
  const m = S.mine.get(e.id), sel = M.selected === e.id, pin = e.user || !GLYPHS[e.i];
  const key = `${e.user ? 'u' : e.i || ''}|${e.k || ''}|${m?.fav ? 1 : 0}|${m?.done ? 1 : 0}|${sel ? 1 : 0}`;
  let ic = ICON_CACHE.get(key);
  if (!ic) {
    const badges = (m?.fav ? '<b class="fav"><svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/></svg></b>' : '')
      + (m?.done ? '<b class="done"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></b>' : '');
    ic = L.divIcon({ className: 'exit-mk' + (pin ? ' is-pin' : '') + (sel ? ' sel' : ''), html: exitSvg(e) + badges,
      iconSize: pin ? [24, 34] : [28, 28], iconAnchor: pin ? [12, 33] : [14, 14] });
    ICON_CACHE.set(key, ic);
  }
  return ic;
}
function initMap() {
  if (M.map) return;
  const v = S.settings.view || { lat: 46.2, lon: 6.5, z: 6 };
  // rendu canvas avec une tolérance de clic : un point se touche à 14 px autour de lui
  M.map = L.map('map', { zoomControl: false, attributionControl: true, worldCopyJump: true, renderer: L.canvas({ tolerance: 14 }) }).setView([v.lat, v.lon], v.z);
  M.map.attributionControl.setPrefix(false);
  sheetGrip();
  setLayer(S.settings.layer);
  M.cluster = L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 48, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 13, chunkedLoading: true,
    iconCreateFunction: c => { const n = c.getChildCount(); const s = n < 10 ? 34 : n < 100 ? 40 : 48; return L.divIcon({ html: `<span>${n}</span>`, className: 'cluster', iconSize: [s, s] }); },
  });
  M.map.addLayer(M.cluster);
  refreshMarkers();
  M.map.on('moveend', () => { const c = M.map.getCenter(); S.settings.view = { lat: +c.lat.toFixed(4), lon: +c.lng.toFixed(4), z: M.map.getZoom() }; clearTimeout(M.saveT); M.saveT = setTimeout(saveSettings, 800); });
  // toucher la carte : ferme la fiche ouverte, sinon montre le point touché
  // M.pick : un outil (vol plaqué) attend un point sur la carte
  M.map.on('click', e => { if (M.pick) return M.pick(e.latlng); if (!$('#sheet').hidden) closeSheet(); else openPointSheet(e.latlng.lat, e.latlng.lng); });
  M.map.on('contextmenu', e => { if (M.pick) return M.pick(e.latlng); openPointSheet(e.latlng.lat, e.latlng.lng); });
}
function setLayer(k) {
  const l = LAYERS[k] || LAYERS.plan;
  if (M.tiles) M.map.removeLayer(M.tiles);
  if (M.map) M.tiles = (l.make ? l.make() : L.tileLayer(l.url, { ...l.opts, crossOrigin: true })).addTo(M.map);
  S.settings.layer = k in LAYERS ? k : 'plan'; saveSettings();
  document.querySelectorAll('[data-act=layer]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.settings.layer)));
}
function refreshMarkers() {
  if (!M.map) return;
  M.cluster.clearLayers(); M.markers.clear();
  const list = visibleExits(), layers = [];
  for (const e of list) {
    const mk = L.marker([e.a, e.o], { icon: markerIcon(e), keyboard: false, riseOnHover: true, zIndexOffset: M.selected === e.id ? 2000 : 0 });
    mk.on('click', ev => { L.DomEvent.stopPropagation(ev); if (M.pick) return M.pick(L.latLng(e.a, e.o)); openSheet(e.id); });
    M.markers.set(e.id, mk); layers.push(mk);
  }
  M.cluster.addLayers(layers);
  const b = $('#mapFilter');
  if (b) { b.hidden = !hasFilters(); b.innerHTML = `${t('{n} exits filtrés', { n: fr(list.length) })} <button class="link" data-act="clearFilters">${t('Effacer')}</button>`; }
}
function restyle(id) { const e = exitById(id), mk = M.markers.get(id); if (e && mk) { mk.setIcon(markerIcon(e)); mk.setZIndexOffset(M.selected === id ? 2000 : 0); } }

// Poignée en haut des fiches de la carte : glisser pour réduire ou agrandir la fiche (son contenu défile),
// toucher pour passer de réduite à entière. La hauteur choisie est gardée d'une fiche à l'autre.
const SHEET_MIN = 64;
function sheetGrip() {
  const sh = $('#sheet');
  const inner = () => sh.querySelector('.sheet-in');
  const maxH = () => $('#mapWrap').clientHeight - 110;
  const apply = () => { const el = inner(); if (el) el.style.maxHeight = M.sheetH ? Math.min(M.sheetH, maxH()) + 'px' : maxH() + 'px'; };
  new MutationObserver(() => {
    const el = inner(); if (!el || el.querySelector(':scope > .grip')) return;
    el.insertAdjacentHTML('afterbegin', `<div class="grip" role="button" aria-label="${t('Réduire ou agrandir')}"><i></i></div>`); apply();
  }).observe(sh, { childList: true });
  let drag = null;
  sh.addEventListener('pointerdown', ev => {
    const g = ev.target.closest('.grip'); if (!g) return;
    ev.preventDefault(); try { g.setPointerCapture(ev.pointerId); } catch {}
    drag = { y: ev.clientY, h: inner().offsetHeight, full: inner().scrollHeight, moved: false };
  });
  sh.addEventListener('pointermove', ev => {
    if (!drag) return;
    const dy = ev.clientY - drag.y; if (Math.abs(dy) > 5) drag.moved = true;
    if (drag.moved) { M.sheetH = Math.max(SHEET_MIN, Math.min(drag.h - dy, maxH())); apply(); }
  });
  const end = () => {
    if (!drag) return;
    const el = inner();
    if (!drag.moved) M.sheetH = el.offsetHeight > SHEET_MIN + 10 ? SHEET_MIN : null; // toucher : réduite ⇄ entière
    else if (M.sheetH >= drag.full - 4) M.sheetH = null;                              // tirée jusqu'en haut : entière
    drag = null; apply();
  };
  sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
}

// Fiche rapide en bas de la carte
function openSheet(id) {
  const e = exitById(id); if (!e) return;
  if (M.pt) { M.map.removeLayer(M.pt); M.pt = null; }
  if (M.pick || D.layer) clearDrape(); // une autre fiche remplace le vol plaqué
  const prev = M.selected; M.selected = id; if (prev) restyle(prev); restyle(id);
  const m = mineOf(id), d = S.pos ? dist(S.pos, e) : null;
  const info = [e.h ? `${e.h} m` : null, e.t, e.c && tc(e.c)].filter(Boolean).join(', ');
  $('#sheet').innerHTML = `<div class="sheet-in">
    <div class="row" style="align-items:flex-start"><div style="flex:1;min-width:0"><h3 style="margin:0">${esc(e.n)}</h3>
    <div class="muted small">${esc(info)}${d != null ? ` · ${fmtKm(d)} ${compass(bearing(S.pos, e))}` : ''}</div></div>
    <button class="iconbtn" data-act="fav" data-id="${id}" aria-pressed="${!!m.fav}" aria-label="${t('Favori')}">${m.fav ? '★' : '☆'}</button></div>
    <div class="row wrap" style="margin-top:10px"><button class="btn primary" data-act="nav" data-to="#/exit/${id}">${t(e.u ? 'Fiche et topo' : 'Fiche')}</button>
    <button class="btn" data-act="weather" data-id="${id}">${t('Météo')}</button><a class="btn" href="${navUrl(e)}" target="_blank" rel="noopener">${t('Itinéraire')}</a>
    ${S.jumps.some(topViewOk) ? `<button class="btn" data-act="drapeHere" data-lat="${e.a}" data-lon="${e.o}">${t('Plaquer un vol')}</button>` : ''}</div></div>`;
  $('#sheet').hidden = false;
}
function closeSheet() {
  const prev = M.selected; M.selected = null; if (prev) restyle(prev); const s = $('#sheet'); if (s) s.hidden = true;
  if (M.pt) { M.map.removeLayer(M.pt); M.pt = null; }
}

// Fiche d'un point quelconque : coordonnées, altitude, ajout comme exit
const dms = (v, p, n) => { const ds = Math.round(Math.abs(v) * 36000), d = Math.floor(ds / 36000), m = Math.floor(ds % 36000 / 600), s = ds % 600 / 10; return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″${t(v < 0 ? n : p)}`; };
// Altitudes du terrain pour une liste de [lat, lon]. Sources, de la plus précise à la plus grossière :
// - France : RGE ALTI de l'IGN (maille 1 à 5 m), par lots de 100 points ;
// - ailleurs : tuiles d'altitude Terrarium (Mapzen, AWS open data : EU-DEM 25 m en Europe, Kartverket 10 m en Norvège,
//   SRTM 30 m ailleurs), lues pixel par pixel dans le navigateur, sans limite de nombre de points ;
// - en secours : Copernicus 90 m via Open-Meteo (limité à quelques centaines de points par minute).
// Le tableau rendu porte en plus `src` : les sources utilisées.
const DEM_Z = 13, demTiles = new Map();
function demTile(x, y, z = DEM_Z) {
  const k = z === DEM_Z ? x + '/' + y : z + '/' + x + '/' + y;
  if (!demTiles.has(k)) demTiles.set(k, (async () => {
    const r = await fetch(`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`);
    if (!r.ok) throw new Error('dem');
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    return g.getImageData(0, 0, 256, 256).data;
  })().catch(e => { demTiles.delete(k); throw e; }));
  return demTiles.get(k);
}
async function demAlt(lat, lon) {
  const n = 2 ** DEM_Z * 256, sn = Math.sin(lat * Math.PI / 180);
  const fx = (lon + 180) / 360 * n - .5, fy = (.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * n - .5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), dx = fx - x0, dy = fy - y0;
  const px = async (X, Y) => { const d = await demTile(Math.floor(X / 256), Math.floor(Y / 256)), i = ((Y & 255) * 256 + (X & 255)) * 4; return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768; };
  const [a, b, c, d] = await Promise.all([px(x0, y0), px(x0 + 1, y0), px(x0, y0 + 1), px(x0 + 1, y0 + 1)]);
  return (a * (1 - dx) + b * dx) * (1 - dy) + (c * (1 - dx) + d * dx) * dy;
}
async function altsOf(list) {
  const out = [], src = new Set();
  for (let i = 0; i < list.length; i += 100) {
    const b = list.slice(i, i + 100).map(([a, o]) => [+a.toFixed(6), +o.toFixed(6)]);
    let z = null;
    if (b.every(([a, o]) => reliefSource(a, o)?.id === 'fr')) try {
      const r = await fetch(`https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${b.map(p => p[1]).join('|')}&lat=${b.map(p => p[0]).join('|')}&resource=ign_rgealti_world&zonly=true`);
      const v = r.ok && (await r.json()).elevations?.map(x => typeof x === 'object' ? x?.z : x);
      if (v?.length === b.length && v.every(x => Number.isFinite(x) && x > -1000)) { z = v; src.add('IGN RGE ALTI'); }
    } catch {}
    if (!z) try { z = await Promise.all(b.map(([a, o]) => demAlt(a, o))); src.add('Terrarium ~30 m'); } catch { z = null; }
    if (!z) {
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${b.map(p => p[0]).join(',')}&longitude=${b.map(p => p[1]).join(',')}`);
      z = r.ok && (await r.json()).elevation;
      if (!z || z.length !== b.length) throw new Error('alt');
      src.add('Copernicus 90 m');
    }
    out.push(...z.map(v => Number.isFinite(v) ? v : null));
  }
  out.src = [...src];
  return out;
}
async function pointAlt(lat, lon) {
  const z = await altsOf([[lat, lon]]); if (z[0] == null) throw new Error('alt');
  return { z: Math.round(z[0]), src: z.src.join(', ') };
}
function openPointSheet(lat, lon) {
  closeSheet();
  M.pt = L.circleMarker([lat, lon], { radius: 7, weight: 3, color: '#fff', fillColor: '#263238', fillOpacity: 1, interactive: false }).addTo(M.map);
  const d = S.pos ? dist(S.pos, { lat, lon }) : null, ll = `data-lat="${lat.toFixed(6)}" data-lon="${lon.toFixed(6)}"`;
  $('#sheet').innerHTML = `<div class="sheet-in">
    <div class="row" style="align-items:flex-start"><div style="flex:1;min-width:0"><h3 style="margin:0" id="ptAlt">${t('Altitude…')}</h3>
    <div class="muted small">${lat.toFixed(5)}, ${lon.toFixed(5)} · ${dms(lat, 'N', 'S')} ${dms(lon, 'E', 'O')}${d != null ? ` · ${fmtKm(d)} ${compass(bearing(S.pos, { a: lat, o: lon }))}` : ''}</div>
    <div class="muted small" id="ptSrc"></div></div>
    <button class="iconbtn" data-act="closeSheet" aria-label="${t('Fermer')}">✕</button></div>
    <div class="row wrap" style="margin-top:10px"><button class="btn primary" data-act="addHere" ${ll}>${t('Ajouter comme exit')}</button>
    ${S.jumps.some(topViewOk) ? `<button class="btn" data-act="drapeHere" ${ll}>${t('Plaquer un vol')}</button>` : ''}<button class="btn" data-act="copyPt" ${ll}>${t('Copier')}</button><a class="btn" href="${navUrl({ a: lat, o: lon })}" target="_blank" rel="noopener">${t('Itinéraire')}</a></div></div>`;
  $('#sheet').hidden = false;
  const pt = M.pt;
  pointAlt(lat, lon).then(a => {
    if (M.pt !== pt) return; // une autre fiche a été ouverte entre-temps
    $('#ptAlt').textContent = `${fr(a.z)} m`; $('#ptSrc').textContent = t('Altitude {src}', { src: a.src });
    $('#sheet [data-act=addHere]').dataset.z = a.z;
  }).catch(() => { if (M.pt === pt) $('#ptAlt').textContent = t('Altitude inconnue (hors ligne ?)'); });
}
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

async function addExitAt(lat, lon, z) {
  const p = `${lat.toFixed(5)}, ${lon.toFixed(5)}` + (Number.isFinite(z) ? `, ${t('altitude {z} m', { z: fr(z) })}` : '');
  const r = await ask({ title: t('Ajouter un exit ici'), text: t('{p}. Il restera sur ton appareil et dans tes sauvegardes.', { p }), ok: t('Ajouter'),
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
  box.innerHTML = r.length ? r.map(e => `<button class="item" data-act="focus" data-id="${e.id}">${exitSvg(e, 'mk-mini')}<span style="flex:1;min-width:0"><span class="t">${esc(e.n)}</span><br><span class="d">${esc([e.h ? e.h + ' m' : '', e.c && tc(e.c)].filter(Boolean).join(', '))}</span></span></button>`).join('') : '<p class="muted small" style="padding:10px 12px;margin:0">' + t('Aucun exit trouvé') + '</p>';
  box.hidden = false;
}

// ===== Relief : carte nationale la plus précise selon le pays, OpenTopoMap ailleurs =====
// Contours simplifiés [lat, lon]. Testés dans l'ordre : la Suisse et l'Espagne passent avant la France,
// dont le contour peut donc déborder sur elles sans gêne.
const OTM_ATTR = 'Carte © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a>, données © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const otmUrl = c => `https://${'abc'[(c.x + c.y) % 3]}.tile.opentopomap.org/${c.z}/${c.x}/${c.y}.png`;
const RELIEF_SRC = [
  { id: 'ch', attr: 'Carte © <a href="https://www.swisstopo.admin.ch" target="_blank" rel="noopener">swisstopo</a>',
    url: c => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/${c.z}/${c.x}/${c.y}.jpeg`,
    areas: [[[46.13,5.95],[46.6,6.1],[46.95,6.45],[47.25,6.95],[47.5,6.98],[47.6,7.55],[47.58,8.2],[47.8,8.6],[47.65,9.2],[47.5,9.6],[47.25,9.55],[47.05,9.6],[47.0,10.15],[46.85,10.5],[46.6,10.45],[46.55,10.1],[46.25,10.15],[46.33,9.5],[45.82,9.02],[46.0,8.75],[46.1,8.45],[46.3,8.08],[46.0,7.85],[45.87,7.17],[46.05,7.0],[46.2,6.8],[46.45,6.8],[46.45,6.5],[46.3,6.22],[46.17,6.25],[46.13,6.1]]] },
  { id: 'no', attr: 'Carte © <a href="https://www.kartverket.no" target="_blank" rel="noopener">Kartverket</a>',
    url: c => `https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/${c.z}/${c.y}/${c.x}.png`,
    areas: [[[58.95,11.4],[59.0,10.0],[58.0,8.0],[57.9,7.0],[58.4,5.4],[59.5,4.7],[61.0,4.5],[62.3,4.8],[63.4,7.6],[64.5,9.8],[65.5,11.3],[67.0,12.8],[67.6,11.8],[68.4,12.6],[69.3,15.3],[70.2,18.8],[71.3,25.0],[71.2,28.3],[70.6,31.3],[70.1,31.1],[69.65,30.85],[69.05,28.93],[69.4,28.8],[69.9,29.1],[70.1,27.9],[69.7,25.9],[69.05,25.7],[68.9,23.0],[69.3,21.3],[69.06,20.55],[68.4,18.9],[68.1,18.1],[67.0,16.3],[66.0,14.5],[65.0,13.9],[64.0,14.0],[63.0,12.1],[62.0,12.3],[61.0,12.6],[60.0,12.5],[59.2,11.6]]] },
  { id: 'es', attr: 'Carte © <a href="https://www.ign.es" target="_blank" rel="noopener">IGN España</a>',
    url: c => `https://www.ign.es/wmts/mapa-raster?service=WMTS&request=GetTile&version=1.0.0&layer=MTN&style=default&tilematrixset=GoogleMapsCompatible&TileMatrix=${c.z}&TileRow=${c.y}&TileCol=${c.x}&format=image/jpeg`,
    areas: [
      [[43.38,-1.79],[42.8,-0.7],[42.7,0.7],[42.85,0.8],[42.5,1.4],[42.4,1.8],[42.45,3.2],[41.5,3.4],[40.5,0.9],[39.0,0.3],[38.7,0.3],[37.5,-0.6],[36.7,-2.1],[36.0,-5.6],[36.6,-6.5],[37.2,-7.4],[38.2,-7.0],[38.8,-7.2],[39.7,-7.5],[40.2,-6.9],[41.0,-6.8],[41.9,-6.5],[41.95,-7.5],[41.85,-8.2],[42.1,-8.9],[42.9,-9.4],[43.8,-8.0],[43.6,-5.5],[43.5,-3.5]],
      [[38.6,1.1],[40.15,1.1],[40.15,4.4],[38.6,4.4]], // Baléares
      [[27.5,-18.3],[29.5,-18.3],[29.5,-13.3],[27.5,-13.3]], // Canaries
    ] },
  { id: 'fr', attr: 'Carte © <a href="https://www.ign.fr" target="_blank" rel="noopener">IGN</a>', shade: true,
    url: c => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${c.z}&TILEROW=${c.y}&TILECOL=${c.x}&FORMAT=image/png`,
    areas: [
      [[51.1,2.55],[50.8,2.6],[50.7,3.2],[50.3,4.1],[50.1,4.8],[49.8,4.85],[49.52,5.8],[49.45,6.4],[49.2,6.7],[48.97,8.23],[48.6,7.8],[48.0,7.6],[47.58,7.6],[46.45,6.95],[46.0,7.0],[45.85,6.95],[45.6,7.0],[45.2,6.65],[44.9,6.75],[44.4,6.9],[44.1,7.7],[43.78,7.53],[43.0,6.5],[43.2,5.0],[43.3,3.5],[42.4,3.2],[42.4,1.95],[42.68,1.75],[42.68,1.4],[42.6,0.7],[42.8,-0.5],[43.0,-1.4],[43.35,-1.8],[44.5,-1.4],[46.0,-1.6],[47.3,-2.8],[47.8,-4.6],[48.4,-5.2],[48.9,-3.0],[48.7,-1.6],[49.8,-1.9],[49.4,0.0],[50.1,1.4],[50.95,1.6]],
      [[41.3,8.5],[43.05,8.5],[43.05,9.6],[41.3,9.6]], // Corse
    ] },
];
const IGN_SHADE = c => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW&STYLE=estompage_grayscale&TILEMATRIXSET=PM&TILEMATRIX=${c.z}&TILEROW=${c.y}&TILECOL=${c.x}&FORMAT=image/png`;
const EMPTY_TILE = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

function inPoly(lat, lon, p) {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ai, oi] = p[i], [aj, oj] = p[j];
    if ((ai > lat) !== (aj > lat) && lon < (oj - oi) * (lat - ai) / (aj - ai) + oi) ins = !ins;
  }
  return ins;
}
function reliefSource(lat, lon) {
  return RELIEF_SRC.find(s => s.areas.some(p => inPoly(lat, lon, p))) || null;
}
// source d'une tuile, choisie d'après son centre
function tileSource(c) {
  const n = 2 ** c.z, lon = (c.x + .5) / n * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (c.y + .5) / n))) * 180 / Math.PI;
  return reliefSource(lat, lon);
}
const ReliefLayer = L.TileLayer.extend({
  getTileUrl(c) { const s = tileSource(c); return s ? s.url(c) : otmUrl(c); },
});
const ShadeLayer = L.TileLayer.extend({
  getTileUrl(c) { const s = tileSource(c); return s?.shade ? IGN_SHADE(c) : EMPTY_TILE; },
});
function makeRelief() {
  const opts = { maxZoom: 19, maxNativeZoom: 17, crossOrigin: true };
  const base = new ReliefLayer('', opts), shade = new ShadeLayer('', { ...opts, opacity: .45, className: 'shade' });
  // une carte nationale indisponible : on retombe sur OpenTopoMap pour cette tuile
  let shown = [], fb = false;
  base.on('tileerror', e => { if (!e.tile.dataset.fb) { e.tile.dataset.fb = '1'; e.tile.src = otmUrl(e.coords); if (!fb) { fb = true; attrib(); } } });
  shade.on('tileerror', e => { e.tile.src = EMPTY_TILE; });
  const g = L.layerGroup([base, shade]);
  // mentions : celles des sources visibles (centre et coins de la carte), plus OpenTopoMap s'il a remplacé une tuile
  const attrib = () => {
    if (!M.map) return;
    const ac = M.map.attributionControl, b = M.map.getBounds(), c = b.getCenter();
    const want = [...new Set([c, b.getNorthWest(), b.getNorthEast(), b.getSouthWest(), b.getSouthEast()]
      .map(p => reliefSource(p.lat, p.lng)?.attr || OTM_ATTR).concat(fb ? [OTM_ATTR] : []))];
    shown.forEach(a => ac.removeAttribution(a)); want.forEach(a => ac.addAttribution(a)); shown = want;
  };
  g.on('add', () => { attrib(); M.map.on('moveend', attrib); });
  g.on('remove', () => { M.map.off('moveend', attrib); shown.forEach(a => M.map.attributionControl.removeAttribution(a)); shown = []; });
  return g;
}
