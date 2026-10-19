// ===== Profils laser =====
const laserSeries = lz => { const l = [{ d: 0, h: 0 }, ...lz].sort((a, b) => a.h - b.h); return { x: l.map(p => p.d), y: l.map(p => -p.h), color: '--muted', width: 2.5, fill: 'left' }; };
function parseLaser(text) {
  const out = [];
  for (const line of text.split(/\n/)) {
    const n = line.replace(/,(?=\d)/g, '.').match(/-?\d+(\.\d+)?/g);
    if (n && n.length >= 2) { const d = Math.abs(+n[0]), h = Math.abs(+n[1]); if (h > 0) out.push({ d, h }); }
  }
  return out.sort((a, b) => a.h - b.h);
}


// ===== Photos =====
const photoSection = owner => `<h2>${t('Photos')}</h2><div data-photos="${owner}" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(100px, 1fr));gap:6px"></div>
  <p><label class="btn"><input type="file" class="vh" accept="image/*" multiple data-change="photo" data-owner="${owner}">${t('Ajouter des photos')}</label></p>`;
async function mountPhotos(owner) {
  const box = document.querySelector(`[data-photos="${CSS.escape(owner)}"]`); if (!box) return;
  const ps = await photosOf(owner);
  const urls = await Promise.all(ps.map(photoUrl));
  box.innerHTML = ps.map((p, i) => `<button data-act="photoOpen" data-id="${p.id}" style="padding:0;border:0;background:none;cursor:pointer;aspect-ratio:1;border-radius:8px;overflow:hidden"><img src="${urls[i]}" alt="${t('Photo')}" style="width:100%;height:100%;object-fit:cover;display:block"></button>`).join('');
}
async function addPhotos(owner, files) {
  let n = 0;
  for (const f of files) { try { const r = await resizeImage(f); await DB.put('photos', { id: uid('p'), owner, ts: Date.now(), ...r }); n++; } catch (e) { toast(`${f.name} : ${e.message}`); } }
  if (n) toast(tn(n, '{n} photo ajoutée', '{n} photos ajoutées'));
  mountPhotos(owner);
}
async function openPhoto(id) {
  const p = await DB.get('photos', id); if (!p) return;
  const w = document.createElement('div');
  w.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:30;background:rgba(0,0,0,.92);display:flex;flex-direction:column;padding:calc(12px + env(safe-area-inset-top, 0px)) 12px calc(12px + env(safe-area-inset-bottom, 0px))';
  w.innerHTML = `<div class="row"><button class="btn" data-x style="background:#222;color:#fff;border-color:#444">${t('Fermer')}</button><span class="spacer"></span><button class="btn danger" data-del style="background:#222;border-color:#444">${t('Supprimer')}</button></div>
    <div style="flex:1;display:grid;place-items:center;min-height:0;padding-top:12px"><img src="${await photoUrl(p)}" alt="${t('Photo')}" style="max-width:100%;max-height:100%;object-fit:contain"></div>`;
  w.querySelector('[data-x]').onclick = () => w.remove();
  w.querySelector('[data-del]').onclick = async () => { w.remove(); if (!await ask({ title: t('Supprimer cette photo ?'), ok: t('Supprimer'), danger: true })) return; await DB.del('photos', id); mountPhotos(p.owner); toast(t('Photo supprimée')); };
  document.body.append(w);
}


function showTerrain(lz) {
  const box = $('#topoLaser'); if (!box || !lz.length) return;
  box.innerHTML = lz.map((p, i) => `<div class="chart"><div class="title"><b>${t('Profil du terrain')}</b><span>${esc(p.title)} · ${tn(p.pts.length, "{n} mesure, jusqu'à {h} m sous l'exit", "{n} mesures, jusqu'à {h} m sous l'exit", { h: fr(p.pts[p.pts.length - 1].h) })}</span></div><canvas data-topo-laser="${i}"></canvas></div>`).join('')
    + `<p class="small muted" style="margin:-4px 0 10px">${t("Courbe tirée du tableau laser du topo : hauteur sous l'exit et avancée du terrain. La ligne pointillée est la verticale de l'exit.")} ${BETA ? t('En vert, le plané à la finesse {f}.', { f: fr(glide().f, 1) }) : ''}</p>`;
  lz.forEach((p, i) => drawTerrain(box.querySelector(`[data-topo-laser="${i}"]`), p.pts));
}
// Courbe de terrain : avancée du terrain (horizontal) en fonction de la hauteur sous l'exit (vertical)
function drawTerrain(cv, pts) {
  if (!cv) return;
  const s = laserSeries(pts), maxH = Math.max(...pts.map(p => p.h));
  const c = makeChart(cv, {
    x: s.x, monotonic: false, equal: true, xMin: Math.min(0, ...s.x), yMax: 0, xFmt: v => fr(v) + ' m',
    series: [{ ...s, color: '--primary' }, { x: [0, 0], y: [0, -maxH], color: '--muted', width: 1, dash: [4, 4] }, glideSeries(maxH)].filter(Boolean),
    tip: i => [t("{h} m sous l'exit", { h: fr(-s.y[i]) }), t('avancée {d} m', { d: fr(s.x[i]) })],
  });
  c.draw();
}
function laserSection(e) {
  if (S.ui.laserEdit === e.id) return `<form id="laserForm" data-id="${e.id}" class="panel">
    <label class="field"><span>${t("Une mesure par ligne : distance horizontale puis hauteur sous l'exit, en mètres")}</span>
    <textarea name="laser" rows="8" placeholder="5 20\n12 50\n18 100\n30 200" style="font-family:var(--font-num)">${(e.laser || []).map(l => `${l.d} ${l.h}`).join('\n')}</textarea></label>
    <div class="row"><button type="button" class="btn" data-act="laserCancel">${t('Annuler')}</button><span class="spacer"></span><button class="btn primary" type="submit">${t('Enregistrer le profil')}</button></div></form>`;
  if (!e.laser?.length) return `<p class="muted">${t("Aucune mesure. Saisis les points relevés au télémètre : distance de la paroi à chaque hauteur sous l'exit.")}</p><button class="btn" data-act="laserEdit" data-id="${e.id}">${t('Saisir un profil laser')}</button>`;
  return `<p class="muted" style="margin-top:0">${tn(e.laser.length, "{n} mesure, jusqu'à {h} m sous l'exit", "{n} mesures, jusqu'à {h} m sous l'exit", { h: fr(Math.max(...e.laser.map(l => l.h))) })}${e.laserDate ? t(', relevé le {d}', { d: fmtDate(e.laserDate) }) : ''}.</p>
    <div class="tablewrap"><table class="start num"><thead><tr><th>${t("Sous l'exit")}</th><th>${t('Distance paroi')}</th><th>${t('Pente')}</th></tr></thead><tbody>${e.laser.map(l => `<tr><td>${fr(l.h)} m</td><td>${fr(l.d)} m</td><td>${fr(l.d / l.h, 2)}</td></tr>`).join('')}</tbody></table></div>
    <p><button class="btn" data-act="laserEdit" data-id="${e.id}">${t('Modifier le profil')}</button></p>`;
}

// Topo du wiki, lisible hors ligne. Si la langue de l'app n'est pas celle du wiki, il est traduit
// automatiquement par le Worker ; la traduction est gardée sur l'appareil comme l'original.
const WIKI_LANG = { 'base-jump.org': 'fr', 'aesbase.miraheze.org': 'es' };
const LANG_NAMES = { fr: 'français', es: 'espagnol', en: 'anglais' };
async function mountTopo(force) {
  const box = $('#topo'); if (!box) return;
  const url = box.dataset.url, src = topoSource(url), from = WIKI_LANG[src] || 'fr';
  const want = from !== lang() && !S.ui.topoOriginal?.has(url) ? lang() : '';
  const id = want ? `${url}|${want}` : url, cached = await DB.get('topos', id);
  const still = () => $('#topo')?.dataset.url === url;
  const l = t(LANG_NAMES[from]);
  const trLink = rec => rec.tr ? `${t('Traduction automatique depuis le {l}.', { l })} <a href="#" data-act="topoOriginal">${t("Voir l'original")}</a>`
    : want ? t('Traduction indisponible, topo en {l}.', { l })
    : from !== lang() ? `<a href="#" data-act="topoTranslate">${t('Traduire')}</a>` : '';
  const show = (rec, note) => {
    if (!still()) return;
    const lz = laserTablesFromWiki(rec.text);
    $('#topo').innerHTML = `<div id="topoLaser"></div><div class="panel topo" lang="${rec.tr ? want : from}">${wikiToHtml(rec.text) || `<p class="muted">${t('Le topo est vide.')}</p>`}</div>
      <p class="small muted">${t('Source : {s}.', { s: `<a href="${esc(url)}" target="_blank" rel="noopener">${src}</a>` })} ${note} ${trLink(rec)}</p>`;
    // tableau laser lisible dans le wikitexte, sinon (modèle, HTML…) lu par le Worker dans la page affichée
    if (lz.length) showTerrain(lz);
    else if (rec.laser) showTerrain(rec.laser);
    else if (navigator.onLine) fetch('/topo?format=laser&u=' + encodeURIComponent(url)).then(r => r.ok ? r.json() : null).then(async l => {
      if (!Array.isArray(l)) return;
      for (const k of [url, `${url}|${lang()}`]) { const x = await DB.get('topos', k); if (x) await DB.put('topos', { ...x, laser: l }); }
      if (still()) showTerrain(l);
    }).catch(() => {});
  };
  if (cached && !force && Date.now() - cached.at < 30 * 864e5) { show(cached, `${t('Enregistré sur ton téléphone le {d}.', { d: fmtDate(cached.at) })} <a href="#" data-act="topoRefresh">${t('Mettre à jour')}</a>`); return; }
  if (want && still()) box.innerHTML = `<p class="muted">${t('Traduction en cours…')}</p>`;
  try {
    const r = await fetch('/topo?u=' + encodeURIComponent(url) + (want ? '&lang=' + want : ''));
    if (!r.ok) throw new Error(r.status === 404 ? t('Page introuvable sur le wiki') : t('Erreur {n}', { n: r.status }));
    const rec = { id, text: await r.text(), at: Date.now(), tr: !!r.headers.get('X-Translated') };
    // traduction refusée par le serveur : on ne la garde pas, on réessaiera la prochaine fois
    if (!want || rec.tr) await DB.put('topos', rec);
    show(rec, t('Copie enregistrée sur ton téléphone pour la lecture hors ligne.'));
  } catch (err) {
    const fallback = cached || (want && await DB.get('topos', url));
    if (fallback) show(fallback, t('Hors ligne : copie du {d}.', { d: fmtDate(fallback.at) }));
    else if (still()) $('#topo').innerHTML = `<p class="muted">${t('Topo indisponible pour le moment ({e}).', { e: esc(err.message || t('pas de réseau')) })} <a href="${esc(url)}" target="_blank" rel="noopener">${t('Ouvrir sur {s}', { s: src })}</a></p>`;
  }
}
