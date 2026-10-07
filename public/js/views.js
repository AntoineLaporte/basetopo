// ===== Navigation =====
const IC = {
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>',
  near: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2l7 18-7-4-7 4z"/></svg>',
  mine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/></svg>',
  set: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>',
};
function renderTabs(active) {
  const t = [['map', 'Carte', IC.map], ['list', 'Exits', IC.list], ['near', 'Autour', IC.near], ['mine', 'Mes exits', IC.mine], ['settings', 'Réglages', IC.set]];
  $('#tabs').innerHTML = t.map(([k, l, i]) => `<button class="tab" data-act="nav" data-to="#/${k}" ${active === k ? 'aria-current="page"' : ''}>${i}<span>${l}</span></button>`).join('');
}
const go = h => { if (location.hash === h) render(); else location.hash = h; };
const backBtn = (label = 'Retour') => `<div class="topbar"><button class="back" data-act="back">‹ ${label}</button></div>`;
const dotOf = e => `<span class="dot" style="background:${e.user ? '#FF4081' : e.k || 'var(--primary)'}"></span>`;
function exitRow(e, extra = '') {
  const m = S.mine.get(e.id);
  const info = [e.h ? `${e.h} m` : null, e.c, e.t].filter(Boolean).join(', ');
  const badges = (m?.fav ? '<span class="star">★</span>' : '') + (m?.done ? '<span class="badge ok">fait</span>' : '') + (m?.todo ? '<span class="badge warn">à faire</span>' : '');
  return `<button class="item" data-act="nav" data-to="#/exit/${e.id}">${dotOf(e)}<span style="flex:1;min-width:0"><span class="t">${esc(e.n)}</span>${badges}<br><span class="d">${esc(info)}</span></span>${extra}</button>`;
}

// ===== Liste et filtres =====
function countries() { const c = {}; for (const e of S.exits) { const k = e.c || 'Autres pays'; c[k] = (c[k] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1]); }
function viewList() {
  const f = S.filters, all = visibleExits();
  let list = all;
  if (S.sort === 'height') list = [...list].sort((a, b) => (b.h || 0) - (a.h || 0));
  else if (S.sort === 'dist' && S.pos) list = list.map(e => ({ e, d: dist(S.pos, e) })).sort((a, b) => a.d - b.d).map(x => x.e);
  else list = [...list].sort((a, b) => a.n.localeCompare(b.n, 'fr'));
  const shown = list.slice(0, S.ui.listMax || 150);
  const sel = (name, opts, v) => `<select data-filter="${name}" aria-label="${name}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<h1>Exits</h1>
    <input type="search" placeholder="Nom, pays, type" value="${esc(f.q)}" data-filter="q" aria-label="Rechercher">
    <div class="filters">
      ${sel('country', [['', 'Tous les pays'], ...countries().map(([c, n]) => [c, `${c} (${n})`])], f.country)}
      ${sel('hmin', [['', 'Toutes hauteurs'], ['50', '50 m et plus'], ['100', '100 m et plus'], ['200', '200 m et plus'], ['400', '400 m et plus'], ['800', '800 m et plus']], f.hmin)}
      ${sel('type', [['', 'Tous les types'], ...Object.entries(TYPE_LABELS)], f.type)}
      ${sel('status', [['', 'Tous'], ['fav', 'Favoris'], ['todo', 'À faire'], ['done', 'Faits'], ['note', 'Avec une note'], ['user', 'Ajoutés par moi']], f.status)}
    </div>
    <div class="row wrap" style="margin:4px 0 10px">
      <label class="check"><input type="checkbox" data-filter="topo" ${f.topo ? 'checked' : ''}> Avec topo</label><span class="spacer"></span>
      ${sel('sort', [['name', 'Tri : nom'], ['height', 'Tri : hauteur'], ['dist', 'Tri : distance']], S.sort)}
    </div>
    <p class="muted" style="margin:6px 0 4px">${fr(all.length)} exit${all.length > 1 ? 's' : ''}</p>
    <div class="row wrap" style="margin-bottom:6px">${hasFilters() ? '<button class="btn ghost" data-act="clearFilters">Effacer les filtres</button>' : ''}<button class="btn ghost" data-act="nav" data-to="#/map">Voir sur la carte</button></div>
    <div class="list">${shown.map(e => exitRow(e, S.pos ? `<span class="dist num">${fmtKm(dist(S.pos, e))}</span>` : '')).join('')}</div>
    ${list.length > shown.length ? `<p><button class="btn" data-act="more">Afficher plus (${fr(list.length - shown.length)} restants)</button></p>` : ''}
    ${!list.length ? '<p class="muted">Aucun exit ne correspond à ces filtres.</p>' : ''}`;
}

// ===== Autour de moi =====
function viewNear() {
  const r = S.ui.radius || 30;
  let html = `<h1>Autour de moi</h1><div class="chips">${[10, 30, 100, 300].map(k => `<button class="chip" data-act="radius" data-v="${k}" aria-pressed="${r === k}">${k} km</button>`).join('')}</div>`;
  if (S.ui.nearErr) return html + `<div class="note err">${esc(S.ui.nearErr)}</div><p><button class="btn primary" data-act="locate">Réessayer</button></p>`;
  if (!S.pos) return html + `<p class="muted">Localisation en cours…</p>`;
  const list = S.exits.map(e => ({ e, d: dist(S.pos, e) })).filter(x => x.d <= r * 1000).sort((a, b) => a.d - b.d);
  const age = Math.round((Date.now() - S.pos.at) / 60000);
  html += `<div class="row"><p class="muted small" style="flex:1;margin:0">${list.length} exit${list.length > 1 ? 's' : ''} à moins de ${r} km${age > 1 ? `, position d'il y a ${age} min` : ''}</p><button class="btn ghost" data-act="locate">Actualiser</button></div>`;
  html += list.length ? `<div class="list">${list.slice(0, 200).map(({ e, d }) => exitRow(e, `<span class="dist num">${fmtKm(d)}<small>${compass(bearing(S.pos, e))}</small></span>`)).join('')}</div>` : `<p class="muted">Aucun exit dans ce rayon. Élargis la recherche.</p>`;
  return html;
}

// ===== Mes exits =====
function viewMine() {
  const tab = S.ui.mineTab || 'fav';
  const tabs = [['fav', 'Favoris'], ['todo', 'À faire'], ['done', 'Faits'], ['note', 'Notes'], ['user', 'Ajoutés']];
  const count = k => k === 'user' ? S.user.length : [...S.mine.values()].filter(m => k === 'note' ? m.note : m[k]).length;
  const list = tab === 'user' ? S.user : [...S.mine.values()].filter(m => tab === 'note' ? m.note : m[tab]).map(m => exitById(m.id)).filter(Boolean);
  const empty = { fav: 'Touche ★ sur un exit pour le retrouver ici.', todo: 'Marque les exits que tu veux sauter : ta liste de trip.', done: 'Les exits que tu as déjà sautés.', note: 'Les exits sur lesquels tu as écrit une note.', user: 'Appui long sur la carte pour ajouter un exit absent de la base.' };
  return `<h1>Mes exits</h1><div class="chips">${tabs.map(([k, l]) => `<button class="chip" data-act="mineTab" data-v="${k}" aria-pressed="${tab === k}">${l} <span class="num">${count(k)}</span></button>`).join('')}</div>
    ${list.length ? `<div class="list">${list.sort((a, b) => a.n.localeCompare(b.n, 'fr')).map(e => exitRow(e)).join('')}</div>` : `<p class="muted">${empty[tab]}</p>`}
    ${list.length && tab !== 'user' ? `<p><button class="btn ghost" data-act="mineOnMap" data-v="${tab}">Voir sur la carte</button></p>` : ''}
    <p class="small muted" style="margin-top:24px">Tout ce qui est ici reste sur ton appareil. Pense à exporter une sauvegarde dans Réglages.</p>`;
}

// ===== Fiche d'un exit =====
function viewExit(id) {
  const e = exitById(id);
  if (!e) return backBtn() + `<h1>Exit introuvable</h1><p class="muted">Il a peut-être été renommé ou retiré de la carte d'origine.</p>`;
  const m = mineOf(id), d = S.pos ? dist(S.pos, e) : null;
  const st = (k, l) => `<button class="chip" data-act="status" data-k="${k}" data-id="${id}" aria-pressed="${!!m[k]}">${l}</button>`;
  return backBtn() + `<h1>${esc(e.n)}</h1>
    <div class="chips">${st('fav', '★ Favori')}${st('todo', 'À faire')}${st('done', 'Fait')}</div>
    <dl class="kv panel">
      ${e.h || e.hs ? `<dt>Hauteur</dt><dd>${e.h ? `<span class="num">${e.h} m</span>` : ''}${e.hs ? `<span class="muted">${e.h ? ' · ' : ''}${esc(e.hs)}</span>` : ''}</dd>` : ''}
      ${e.t ? `<dt>Type</dt><dd>${esc(e.t)}</dd>` : ''}
      ${e.c ? `<dt>Pays</dt><dd>${esc(e.c)}</dd>` : ''}
      <dt>GPS</dt><dd class="num">${e.a.toFixed(5)}, ${e.o.toFixed(5)}</dd>
      ${e.ge && !sameGps(e) ? `<dt>Précision</dt><dd>${esc(e.ge)}</dd>` : ''}
      ${d != null ? `<dt>Distance</dt><dd class="num">${fmtKm(d)} ${compass(bearing(S.pos, e))}</dd>` : ''}
      ${e.user ? '<dt>Source</dt><dd>Ajouté par toi</dd>' : ''}
    </dl>
    <div class="row wrap"><button class="btn" data-act="weather" data-id="${id}">Météo</button><button class="btn" data-act="focus" data-id="${id}">Voir sur la carte</button><a class="btn" href="${navUrl(e)}" target="_blank" rel="noopener">Itinéraire</a>
      <button class="btn" data-act="copyGps" data-id="${id}">Copier le GPS</button>${navigator.share ? `<button class="btn" data-act="share" data-id="${id}">Partager</button>` : ''}</div>
    ${e.d ? `<h2>Sur la carte d'origine</h2><div class="panel"><p style="margin:0;white-space:pre-wrap">${linkify(e.d)}</p></div>` : ''}
    ${e.u && topoSource(e.u) ? `<h2>Topo</h2><div id="topo" data-url="${esc(e.u)}"><p class="muted">Chargement du topo…</p></div>
      <h2>Page du wiki</h2><div id="wikiPage" data-url="${esc(e.u)}"><p class="muted">Chargement de la page…</p></div>` : e.u ? `<p><a class="btn" href="${esc(e.u)}" target="_blank" rel="noopener">Ouvrir le topo</a></p>` : ''}
    <h2>Ma note</h2><textarea id="note" data-id="${id}" placeholder="Accès, conditions, avec qui, à revoir…">${esc(m.note || '')}</textarea>
    <p class="small muted" style="margin-top:4px">Enregistrée automatiquement, uniquement sur ton appareil.</p>
    <h2>Profil laser</h2>${laserSection({ ...e, laser: m.laser, laserDate: m.laserDate })}${m.laser?.length ? '<div class="chart"><canvas id="cLaser"></canvas></div>' : ''}
    ${photoSection('x:' + id)}
    ${e.user ? `<div class="row wrap" style="margin-top:24px"><button class="btn" data-act="editUser" data-id="${id}">Modifier</button><button class="btn danger" data-act="delUser" data-id="${id}">Supprimer cet exit</button></div>` : ''}`;
}
// « GPS exit » de la carte quand il ne fait que répéter la position du point
const sameGps = e => { const n = (e.ge || '').match(/-?\d+(?:\.\d+)?/g); return n?.length === 2 && Math.abs(n[0] - e.a) < 1e-4 && Math.abs(n[1] - e.o) < 1e-4; };
const linkify = s => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
function mountExit(id) {
  mountTopo(); mountWikiPage(); mountPhotos('x:' + id);
  const m = S.mine.get(id), cv = $('#cLaser');
  if (cv && m?.laser?.length) { const s = laserSeries(m.laser); const c = makeChart(cv, { series: [{ ...s, color: '--primary' }], noCursor: true, xMin: 0, yMax: 0, xFmt: v => fr(v) + ' m' }); c.draw(); S.ui.charts = [c]; }
}

// ===== Réglages =====
function viewSettings() {
  const d = S.data || {}, withTopo = S.exits.filter(e => e.u && topoSource(e.u));
  const tc = {}; for (const e of withTopo) { const k = e.c || 'Autres pays'; tc[k] = (tc[k] || 0) + 1; }
  const saved = S.ui.savedTopos || new Set();
  const dl = S.ui.topoJob;
  return `<h1>Réglages</h1>
    ${S.installEvt ? `<div class="panel"><h3>Installer BASE Topo</h3><p class="small muted" style="margin-top:0">Sur ton écran d'accueil, en plein écran, et utilisable hors ligne.</p><button class="btn primary" data-act="install">Installer l'application</button></div>` : ''}
    ${isIos() && !isInstalled() ? `<div class="panel"><h3>Installer BASE Topo sur iPhone</h3><p class="small muted" style="margin-top:0">Sur ton écran d'accueil, en plein écran, et utilisable hors ligne. Ça se fait depuis <b>Safari</b> :</p>
      <ol class="small" style="margin:0;padding-left:20px"><li>touche le bouton <b>Partager</b> <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px" aria-label="Partager"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg> (selon la version d'iOS, il est dans le menu <b>⋯</b>) ;</li><li>choisis <b>Sur l'écran d'accueil</b> (fais défiler la liste si besoin) ;</li><li>touche <b>Ajouter</b>.</li></ol>
      <p class="small muted" style="margin-bottom:0">Dans Chrome ou une autre app sur iPhone, ouvre d'abord cette page dans Safari.</p></div>` : ''}
    <h2>Fond de carte</h2><div class="chips">${Object.entries(LAYERS).map(([k, l]) => `<button class="chip" data-act="layer" data-v="${k}" aria-pressed="${S.settings.layer === k}">${l.label}</button>`).join('')}</div>
    <h2>Thème</h2><div class="chips">${[['dark', 'Sombre'], ['light', 'Clair'], ['system', 'Système']].map(([k, l]) => `<button class="chip" data-act="theme" data-v="${k}" aria-pressed="${S.settings.theme === k}">${l}</button>`).join('')}</div>
    <h2>Topos hors ligne</h2><p class="small muted" style="margin-top:-4px">Télécharge les topos d'un pays avant de partir : ils seront lisibles sans réseau. ${saved.size} topo${saved.size > 1 ? 's' : ''} enregistré${saved.size > 1 ? 's' : ''} sur ton appareil.</p>
    ${dl ? `<div class="panel"><b>${esc(dl.country)}</b> : ${dl.done} / ${dl.total}${dl.fail ? `, ${dl.fail} indisponible${dl.fail > 1 ? 's' : ''}` : ''}<div class="progress"><div style="width:${dl.done / dl.total * 100}%"></div></div><button class="btn" data-act="topoStop">Arrêter</button></div>` : ''}
    <div class="list">${Object.entries(tc).sort((a, b) => b[1] - a[1]).map(([c, n]) => { const have = withTopo.filter(e => (e.c || 'Autres pays') === c && saved.has(e.u)).length;
      return `<div class="item"><span style="flex:1"><span class="t">${esc(c)}</span><br><span class="d">${have} / ${n} topos sur l'appareil</span></span>${have < n ? `<button class="btn ghost" data-act="topoDl" data-v="${esc(c)}" ${dl ? 'disabled' : ''}>Télécharger</button>` : '<span class="badge ok">complet</span>'}</div>`; }).join('')}</div>
    <h2>Base d'exits</h2><dl class="kv panel"><dt>Exits</dt><dd class="num">${fr(d.count || d.exits?.length || 0)}${S.user.length ? ` + ${S.user.length} ajoutés par toi` : ''}</dd>
      <dt>Avec topo</dt><dd class="num">${fr((d.exits || []).filter(e => e.u).length)}</dd>
      <dt>Version</dt><dd class="num">${esc(d.v || '?')} · format ${esc(d.fmt || 1)}</dd>
      <dt>Mise à jour</dt><dd>${d.at ? new Date(d.at).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : 'inconnue'}</dd>
      <dt>Source</dt><dd><a href="https://www.google.com/maps/d/viewer?mid=1aQJGOAsejCzPGXnU82ydeQTHWv4" target="_blank" rel="noopener">${esc(d.title || 'Liste des exits en France et dans le monde')}</a></dd></dl>
    <button class="btn" data-act="update">Vérifier les mises à jour</button>
    <p class="small muted">La base est relue chaque jour depuis la carte Google My Maps publique. Pour corriger ou ajouter un exit pour tout le monde, c'est sur cette carte qu'il faut le signaler.</p>
    <h2>Sauvegarde</h2><p class="muted small" style="margin-top:-4px">Favoris, listes, notes, profils laser, exits ajoutés et photos restent sur ton appareil. Exporte-les pour les garder ou les passer sur un autre appareil.</p>
    <div class="row wrap"><button class="btn" data-act="export">Exporter une sauvegarde</button><label class="btn"><input type="file" class="vh" accept=".json,application/json" data-file="backup">Restaurer une sauvegarde</label></div>
    <h2>À propos</h2><p class="small muted">BASE Topo, version ${esc(S.ui.appVer || 'sans cache hors ligne')}. Exits : carte communautaire « Liste des exits en France et dans le monde ». Topos : <a href="https://www.base-jump.org" target="_blank" rel="noopener">base-jump.org</a> et <a href="https://aesbase.miraheze.org" target="_blank" rel="noopener">AES BASE</a>. Fonds de carte : OpenTopoMap, Esri, OpenStreetMap. Météo : <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>. Aucune donnée personnelle ne quitte ton appareil.</p>
    <p><button class="btn" data-act="forceUpdate">Forcer la mise à jour de l'app</button></p>
    <p class="small muted">Le BASE jump est une activité à haut risque. Les informations de cette app sont communautaires et peuvent être fausses ou périmées : vérifie toujours sur place.</p>`;
}
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
async function loadSavedTopos() { S.ui.savedTopos = new Set((await DB.all('topos')).map(t => t.id)); }
async function downloadTopos(country) {
  const list = S.exits.filter(e => e.u && topoSource(e.u) && (e.c || 'Autres pays') === country && !S.ui.savedTopos.has(e.u));
  const job = S.ui.topoJob = { country, total: list.length, done: 0, fail: 0, stop: false };
  render();
  for (const e of list) {
    if (job.stop) break;
    try { const r = await fetch('/topo?u=' + encodeURIComponent(e.u)); if (!r.ok) throw 0; await DB.put('topos', { id: e.u, text: await r.text(), at: Date.now() }); S.ui.savedTopos.add(e.u); }
    catch { job.fail++; if (!navigator.onLine) { toast('Connexion perdue, téléchargement interrompu'); break; } }
    job.done++;
    if (location.hash.startsWith('#/settings')) render();
    await new Promise(r => setTimeout(r, 250)); // on ménage les wikis
  }
  S.ui.topoJob = null; toast(`${country} : ${job.done - job.fail} topos enregistrés${job.fail ? `, ${job.fail} indisponibles` : ''}`);
  if (location.hash.startsWith('#/settings')) render();
}

// ===== Sauvegarde =====
async function exportBackup() {
  const photos = await Promise.all((await DB.all('photos')).map(async p => ({ ...p, blob: undefined, data: await blobToDataUrl(p.blob) })));
  const data = { app: 'basetopo', v: 1, at: new Date().toISOString(), mine: [...S.mine.values()], user: S.user, photos };
  await saveFile(`basetopo-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data));
}
async function restoreBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'basetopo') throw new Error("ce fichier n'est pas une sauvegarde BASE Topo");
    await DB.putMany('mine', d.mine || []); await DB.putMany('userExits', d.user || []);
    await DB.putMany('photos', (d.photos || []).map(p => { const { data, ...rest } = p; return { ...rest, blob: dataUrlToBlob(data) }; }));
    S.user = await DB.all('userExits'); S.mine = new Map((await DB.all('mine')).map(m => [m.id, m])); rebuildIndex(); relinkMine(); refreshMarkers();
    toast(`Sauvegarde restaurée : ${(d.mine || []).length} exits personnels, ${(d.user || []).length} ajoutés`); render();
  } catch (e) { toast('Restauration impossible : ' + e.message); }
}

// ===== Actions =====
const ACT = {
  nav: el => go(el.dataset.to),
  back: () => { if (history.length > 1 && S.ui.navCount > 1) history.back(); else go('#/map'); },
  focus: el => focusExit(el.dataset.id),
  weather: el => openWeather(el.dataset.id),
  locateMap: () => showMe(),
  layer: el => { setLayer(el.dataset.v); if (location.hash.startsWith('#/settings')) render(); },
  layerCycle: () => { const k = Object.keys(LAYERS), n = k[(k.indexOf(S.settings.layer) + 1) % k.length]; setLayer(n); toast(LAYERS[n].label); },
  async fav(el) { const id = el.dataset.id, m = await saveMine(id, { fav: !mineOf(id).fav }); restyle(id); openSheet(id); toast(m.fav ? 'Ajouté aux favoris' : 'Retiré des favoris'); },
  async status(el) { const { id, k } = el.dataset; await saveMine(id, { [k]: !mineOf(id)[k] }); restyle(id); el.setAttribute('aria-pressed', String(!!mineOf(id)[k])); },
  clearFilters: () => { S.filters = { q: '', country: '', hmin: '', type: '', status: '', topo: false }; refreshMarkers(); render(); },
  more: () => { S.ui.listMax = (S.ui.listMax || 150) + 300; render(); },
  radius: el => { S.ui.radius = +el.dataset.v; render(); },
  locate: async () => { S.ui.nearErr = null; S.pos = null; render(); try { await locate(); } catch (e) { S.ui.nearErr = e.message; } render(); },
  mineTab: el => { S.ui.mineTab = el.dataset.v; render(); },
  mineOnMap: el => { S.filters = { q: '', country: '', hmin: '', type: '', status: el.dataset.v, topo: false }; refreshMarkers(); go('#/map'); setTimeout(() => { const b = M.cluster.getBounds(); if (b.isValid()) M.map.fitBounds(b, { padding: [40, 40], maxZoom: 12 }); }, 80); },
  async copyGps(el) { const e = exitById(el.dataset.id); try { await navigator.clipboard.writeText(`${e.a.toFixed(6)}, ${e.o.toFixed(6)}`); toast('Coordonnées copiées'); } catch { toast(`${e.a.toFixed(6)}, ${e.o.toFixed(6)}`); } },
  share: el => { const e = exitById(el.dataset.id); navigator.share({ title: e.n, text: `${e.n}${e.h ? ` (${e.h} m)` : ''} : ${e.a.toFixed(6)}, ${e.o.toFixed(6)}`, url: navUrl(e) }).catch(() => {}); },
  laserEdit: el => { S.ui.laserEdit = el.dataset.id; render(); },
  laserCancel: () => { S.ui.laserEdit = null; render(); },
  topoRefresh: () => mountTopo(true),
  wikiExpand: el => { el.closest('.wikiframe')?.classList.remove('collapsed'); el.remove(); },
  photoOpen: el => openPhoto(el.dataset.id),
  async editUser(el) {
    const e = exitById(el.dataset.id);
    const r = await ask({ title: "Modifier l'exit", ok: 'Enregistrer', fields: [{ name: 'n', label: 'Nom', value: e.n, required: true }, { name: 'h', label: 'Hauteur en mètres', type: 'number', value: e.h || '' }, { name: 't', label: 'Type', value: e.t || '' }] });
    if (!r) return; e.n = r.n.trim() || e.n; if (+r.h > 0) e.h = Math.round(+r.h); else delete e.h; if (r.t.trim()) e.t = r.t.trim(); else delete e.t;
    await DB.put('userExits', e); rebuildIndex(); refreshMarkers(); render();
  },
  async delUser(el) {
    if (!await ask({ title: 'Supprimer cet exit ?', text: 'Ta note, ton profil laser et tes photos sur cet exit seront aussi supprimés.', ok: 'Supprimer', danger: true })) return;
    const id = el.dataset.id; await DB.del('userExits', id); await saveMine(id, { fav: false, todo: false, done: false, note: '', laser: [] });
    for (const p of await photosOf('x:' + id)) await DB.del('photos', p.id);
    S.user = S.user.filter(e => e.id !== id); rebuildIndex(); refreshMarkers(); toast('Exit supprimé'); go('#/mine');
  },
  theme: async el => { S.settings.theme = el.dataset.v; await saveSettings(); applyTheme(); render(); },
  update: () => checkUpdate(true),
  topoDl: el => downloadTopos(el.dataset.v),
  topoStop: () => { if (S.ui.topoJob) S.ui.topoJob.stop = true; },
  export: () => exportBackup(),
  // Repart de zéro : nouvelle version de l'app depuis le serveur (les données perso et les morceaux de carte sont gardés)
  async forceUpdate() {
    if (!navigator.onLine) return toast('Pas de réseau');
    try {
      for (const r of await navigator.serviceWorker?.getRegistrations?.() || []) await r.unregister();
      for (const k of await caches.keys()) if (k.startsWith('bt-') && k !== 'bt-tiles') await caches.delete(k);
    } catch { }
    location.reload();
  },
  install: async () => { if (!S.installEvt) return; S.installEvt.prompt(); await S.installEvt.userChoice; S.installEvt = null; render(); },
};

// ===== Routeur =====
function render() {
  const [, name = 'map', arg] = (location.hash || '#/map').split('/');
  const views = { list: viewList, near: viewNear, mine: viewMine, exit: viewExit, settings: viewSettings };
  const isMap = !views[name];
  document.body.classList.toggle('on-map', isMap);
  renderTabs(isMap ? 'map' : name === 'exit' ? (S.ui.lastTab || 'map') : name);
  if (isMap) {
    $('#app').innerHTML = '';
    initMap(); setTimeout(() => M.map.invalidateSize(), 30);
    return;
  }
  if (name !== 'exit') S.ui.lastTab = name;
  $('#app').innerHTML = views[name](arg && decodeURIComponent(arg));
  if (name === 'exit') mountExit(decodeURIComponent(arg));
  if (name === 'near' && !S.pos && !S.ui.nearErr && !S.ui.locating) { S.ui.locating = true; locate().catch(e => { S.ui.nearErr = e.message; }).finally(() => { S.ui.locating = false; if (location.hash.startsWith('#/near')) render(); }); }
  if (S.ui.lastRoute !== location.hash) { window.scrollTo(0, 0); S.ui.lastRoute = location.hash; }
}

document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && ACT[el.dataset.act]) { e.preventDefault(); ACT[el.dataset.act](el, e); } });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'mapSearch') return mapSearch(t.value);
  if (t.id === 'note') { clearTimeout(S.ui.noteT); S.ui.noteT = setTimeout(() => saveMine(t.dataset.id, { note: t.value.trim() }), 500); return; }
  if (t.dataset.filter === 'q') { S.filters.q = t.value; S.ui.listMax = 150; const pos = t.selectionStart; render(); const el = $('[data-filter="q"]'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } refreshMarkers(); }
});
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset.filter;
  if (k && k !== 'q') {
    if (k === 'sort') { S.sort = t.value; if (t.value === 'dist' && !S.pos) { try { await locate(); } catch (err) { toast(err.message); } } }
    else S.filters[k] = t.type === 'checkbox' ? t.checked : t.value;
    S.ui.listMax = 150; refreshMarkers(); render(); return;
  }
  if (t.dataset.file === 'backup') { const f = t.files[0]; t.value = ''; if (f) restoreBackup(f); return; }
  if (t.dataset.change === 'photo') { const files = [...t.files]; t.value = ''; addPhotos(t.dataset.owner, files); }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'laserForm') {
    const id = f.dataset.id, l = parseLaser(new FormData(f).get('laser'));
    await saveMine(id, l.length ? { laser: l, laserDate: new Date().toISOString().slice(0, 10) } : { laser: [], laserDate: null });
    S.ui.laserEdit = null; toast(l.length ? `Profil enregistré, ${l.length} mesures` : 'Profil supprimé'); render();
  }
});
window.addEventListener('hashchange', () => { S.ui.navCount = (S.ui.navCount || 0) + 1; render(); });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; if (location.hash.startsWith('#/settings')) render(); });
window.addEventListener('online', () => checkUpdate());

(async function init() {
  try { await DB.open(); } catch { DB.useMemory(); }
  try { await loadAll(); } catch (err) { console.error(err); DB.useMemory(); await loadAll(); }
  applyTheme(); render(); loadSavedTopos();
  // version réellement chargée = nom du cache de l'app (bt-<VERSION>)
  (navigator.serviceWorker?.ready || Promise.resolve()).then(() => window.caches?.keys()).then(ks => { const k = ks.find(x => /^bt-\d/.test(x)); if (k) { S.ui.appVer = k.slice(3); if (location.hash.startsWith('#/settings')) render(); } }).catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    // Nouvelle version installée : on recharge tout de suite pour l'afficher, sauf pendant une saisie
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (S.ui.swReloaded) return; S.ui.swReloaded = true;
      if (document.activeElement?.matches('input, textarea')) toast('Nouvelle version prête : rouvre l\'app pour l\'afficher'); else location.reload();
    });
    navigator.serviceWorker.register('/sw.js').then(reg => {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
  }
  navigator.storage?.persist?.().catch(() => {});
  setTimeout(() => checkUpdate(), 1500);
})();
