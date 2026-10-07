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
const photoSection = owner => `<h2>Photos</h2><div data-photos="${owner}" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(100px, 1fr));gap:6px"></div>
  <p><label class="btn"><input type="file" class="vh" accept="image/*" multiple data-change="photo" data-owner="${owner}">Ajouter des photos</label></p>`;
async function mountPhotos(owner) {
  const box = document.querySelector(`[data-photos="${CSS.escape(owner)}"]`); if (!box) return;
  const ps = await photosOf(owner);
  const urls = await Promise.all(ps.map(photoUrl));
  box.innerHTML = ps.map((p, i) => `<button data-act="photoOpen" data-id="${p.id}" style="padding:0;border:0;background:none;cursor:pointer;aspect-ratio:1;border-radius:8px;overflow:hidden"><img src="${urls[i]}" alt="Photo" style="width:100%;height:100%;object-fit:cover;display:block"></button>`).join('');
}
async function addPhotos(owner, files) {
  let n = 0;
  for (const f of files) { try { const r = await resizeImage(f); await DB.put('photos', { id: uid('p'), owner, ts: Date.now(), ...r }); n++; } catch (e) { toast(`${f.name} : ${e.message}`); } }
  if (n) toast(`${n} photo${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}`);
  mountPhotos(owner);
}
async function openPhoto(id) {
  const p = await DB.get('photos', id); if (!p) return;
  const w = document.createElement('div');
  w.style.cssText = 'position:fixed;inset:0;z-index:30;background:rgba(0,0,0,.92);display:flex;flex-direction:column;padding:calc(12px + env(safe-area-inset-top, 0px)) 12px calc(12px + env(safe-area-inset-bottom, 0px))';
  w.innerHTML = `<div class="row"><button class="btn" data-x style="background:#222;color:#fff;border-color:#444">Fermer</button><span class="spacer"></span><button class="btn danger" data-del style="background:#222;border-color:#444">Supprimer</button></div>
    <div style="flex:1;display:grid;place-items:center;min-height:0;padding-top:12px"><img src="${await photoUrl(p)}" alt="Photo" style="max-width:100%;max-height:100%;object-fit:contain"></div>`;
  w.querySelector('[data-x]').onclick = () => w.remove();
  w.querySelector('[data-del]').onclick = async () => { w.remove(); if (!await ask({ title: 'Supprimer cette photo ?', ok: 'Supprimer', danger: true })) return; await DB.del('photos', id); mountPhotos(p.owner); toast('Photo supprimée'); };
  document.body.append(w);
}


function laserSection(e) {
  if (S.ui.laserEdit === e.id) return `<form id="laserForm" data-id="${e.id}" class="panel">
    <label class="field"><span>Une mesure par ligne : distance horizontale puis hauteur sous l'exit, en mètres</span>
    <textarea name="laser" rows="8" placeholder="5 20\n12 50\n18 100\n30 200" style="font-family:var(--font-num)">${(e.laser || []).map(l => `${l.d} ${l.h}`).join('\n')}</textarea></label>
    <div class="row"><button type="button" class="btn" data-act="laserCancel">Annuler</button><span class="spacer"></span><button class="btn primary" type="submit">Enregistrer le profil</button></div></form>`;
  if (!e.laser?.length) return `<p class="muted">Aucune mesure. Saisis les points relevés au télémètre : distance de la paroi à chaque hauteur sous l'exit.</p><button class="btn" data-act="laserEdit" data-id="${e.id}">Saisir un profil laser</button>`;
  return `<p class="muted" style="margin-top:0">${e.laser.length} mesure${e.laser.length > 1 ? 's' : ''}, jusqu'à ${fr(Math.max(...e.laser.map(l => l.h)))} m sous l'exit${e.laserDate ? `, relevé le ${new Date(e.laserDate).toLocaleDateString('fr-FR')}` : ''}.</p>
    <div class="tablewrap"><table class="start num"><thead><tr><th>Sous l'exit</th><th>Distance paroi</th><th>Pente</th></tr></thead><tbody>${e.laser.map(l => `<tr><td>${fr(l.h)} m</td><td>${fr(l.d)} m</td><td>${fr(l.d / l.h, 2)}</td></tr>`).join('')}</tbody></table></div>
    <p><button class="btn" data-act="laserEdit" data-id="${e.id}">Modifier le profil</button></p>`;
}

async function mountTopo(force) {
  const box = $('#topo'); if (!box) return;
  const url = box.dataset.url, src = topoSource(url), cached = await DB.get('topos', url);
  const show = (rec, note) => {
    if (!$('#topo') || $('#topo').dataset.url !== url) return;
    $('#topo').innerHTML = `<div class="panel topo">${wikiToHtml(rec.text) || '<p class="muted">Le topo est vide.</p>'}</div>
      <p class="small muted">Source : <a href="${esc(url)}" target="_blank" rel="noopener">${src}</a>. ${note}</p>`;
  };
  if (cached && !force && Date.now() - cached.at < 30 * 864e5) { show(cached, `Enregistré sur ton téléphone le ${new Date(cached.at).toLocaleDateString('fr-FR')}. <a href="#" data-act="topoRefresh">Mettre à jour</a>`); return; }
  try {
    const r = await fetch('/topo?u=' + encodeURIComponent(url));
    if (!r.ok) throw new Error(r.status === 404 ? 'Page introuvable sur le wiki' : 'Erreur ' + r.status);
    const rec = { id: url, text: await r.text(), at: Date.now() };
    await DB.put('topos', rec);
    show(rec, 'Copie enregistrée sur ton téléphone pour la lecture hors ligne.');
  } catch (err) {
    if (cached) show(cached, `Hors ligne : copie du ${new Date(cached.at).toLocaleDateString('fr-FR')}.`);
    else if ($('#topo')) $('#topo').innerHTML = `<p class="muted">Topo indisponible pour le moment (${esc(err.message || 'pas de réseau')}). <a href="${esc(url)}" target="_blank" rel="noopener">Ouvrir sur ${src}</a></p>`;
  }
}

// Page du wiki telle que le wiki la met en forme (images, tableaux), dans un cadre isolé :
// pas de scripts, liens ouverts dans un nouvel onglet. Nécessite le réseau.
const wikiPages = new Map();
async function mountWikiPage() {
  const box = $('#wikiPage'); if (!box) return;
  const url = box.dataset.url, src = topoSource(url);
  try {
    if (!wikiPages.has(url)) {
      if (!navigator.onLine) throw new Error('pas de réseau');
      const r = await fetch('/topo?format=html&u=' + encodeURIComponent(url));
      if (!r.ok) throw new Error(r.status === 404 ? 'page introuvable sur le wiki' : 'erreur ' + r.status);
      wikiPages.set(url, await r.text());
    }
    if (!$('#wikiPage') || $('#wikiPage').dataset.url !== url) return;
    const css = `body{margin:14px;font:15px/1.5 ${cssVar('--font')};color:${cssVar('--text')};background:${cssVar('--surface')};overflow-wrap:anywhere}
      a{color:${cssVar('--primary')}} img{max-width:100%;height:auto} h1,h2,h3,h4{font-family:${cssVar('--font-num')};margin:18px 0 6px;line-height:1.2}
      table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse} td,th{border:1px solid ${cssVar('--line')};padding:4px 6px;vertical-align:top}
      .mw-editsection,.toc,#toc,.noprint,.mw-empty-elt{display:none} .thumb,.tright,.tleft,.floatright,.floatleft{float:none!important;margin:8px 0!important;width:auto!important}
      .thumbinner{width:auto!important;max-width:100%} .gallery{display:flex;flex-wrap:wrap;gap:6px;padding:0;list-style:none} .gallerybox{width:auto!important}`;
    const frame = document.createElement('iframe');
    frame.title = 'Page du wiki'; frame.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    // On ne garde que le contenu : ni scripts, ni balises meta (rechargement), ni feuilles de style du wiki, ni formulaires
    const body = wikiPages.get(url)
      .replace(/<(script|style|noscript|iframe|object|form)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(meta|link|base|embed|input)\b[^>]*>/gi, '');
    const csp = "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:; media-src https:";
    frame.srcdoc = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base href="${esc(url)}" target="_blank"><meta name="referrer" content="no-referrer"><style>${css}</style></head><body data-bt="1">${body}</body></html>`;
    // Hauteur du cadre = hauteur du contenu, recalculée quand il change (images, polices) ; jamais écrasée à zéro
    const fit = () => {
      try {
        const d = frame.contentDocument, b = d?.body; if (!b) return;
        const h = Math.max(d.documentElement.scrollHeight, b.scrollHeight, b.offsetHeight + 28);
        if (h > 60) frame.style.height = h + 'px';
      } catch { }
    };
    frame.onload = () => {
      const d = frame.contentDocument;
      // le cadre a quitté notre page (lien ou redirection) : on propose le lien plutôt qu'un cadre vide
      if (!d?.body?.hasAttribute('data-bt')) { if ($('#wikiPage')?.dataset.url === url) $('#wikiPage').innerHTML = `<p class="muted">La page du wiki ne peut pas s'afficher ici. <a href="${esc(url)}" target="_blank" rel="noopener">Ouvrir sur ${src}</a></p>`; return; }
      fit(); setTimeout(fit, 400); setTimeout(fit, 1500);
      for (const img of d.images) img.addEventListener('load', fit);
      try { new ResizeObserver(fit).observe(d.body); } catch { }
    };
    box.innerHTML = `<div class="wikiframe collapsed"></div><p class="small muted">Page affichée depuis <a href="${esc(url)}" target="_blank" rel="noopener">${src}</a>, nécessite le réseau.</p>`;
    box.firstChild.append(frame);
    box.firstChild.insertAdjacentHTML('beforeend', '<button class="btn wikimore" data-act="wikiExpand">Afficher toute la page</button>');
  } catch (err) {
    if ($('#wikiPage')?.dataset.url === url) $('#wikiPage').innerHTML = `<p class="muted">Page indisponible pour le moment (${esc(err.message || 'pas de réseau')}). <a href="${esc(url)}" target="_blank" rel="noopener">Ouvrir sur ${src}</a></p>`;
  }
}
