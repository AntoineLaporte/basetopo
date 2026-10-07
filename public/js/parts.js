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
  w.style.cssText = 'position:fixed;inset:0;z-index:30;background:rgba(0,0,0,.92);display:flex;flex-direction:column;padding:calc(12px + env(safe-area-inset-top, 0px)) 12px calc(12px + env(safe-area-inset-bottom, 0px))';
  w.innerHTML = `<div class="row"><button class="btn" data-x style="background:#222;color:#fff;border-color:#444">${t('Fermer')}</button><span class="spacer"></span><button class="btn danger" data-del style="background:#222;border-color:#444">${t('Supprimer')}</button></div>
    <div style="flex:1;display:grid;place-items:center;min-height:0;padding-top:12px"><img src="${await photoUrl(p)}" alt="${t('Photo')}" style="max-width:100%;max-height:100%;object-fit:contain"></div>`;
  w.querySelector('[data-x]').onclick = () => w.remove();
  w.querySelector('[data-del]').onclick = async () => { w.remove(); if (!await ask({ title: t('Supprimer cette photo ?'), ok: t('Supprimer'), danger: true })) return; await DB.del('photos', id); mountPhotos(p.owner); toast(t('Photo supprimée')); };
  document.body.append(w);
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

async function mountTopo(force) {
  const box = $('#topo'); if (!box) return;
  const url = box.dataset.url, src = topoSource(url), cached = await DB.get('topos', url);
  const show = (rec, note) => {
    if (!$('#topo') || $('#topo').dataset.url !== url) return;
    $('#topo').innerHTML = `<div class="panel topo">${wikiToHtml(rec.text) || `<p class="muted">${t('Le topo est vide.')}</p>`}</div>
      <p class="small muted">${t('Source : {s}.', { s: `<a href="${esc(url)}" target="_blank" rel="noopener">${src}</a>` })} ${note}</p>`;
  };
  if (cached && !force && Date.now() - cached.at < 30 * 864e5) { show(cached, `${t('Enregistré sur ton téléphone le {d}.', { d: fmtDate(cached.at) })} <a href="#" data-act="topoRefresh">${t('Mettre à jour')}</a>`); return; }
  try {
    const r = await fetch('/topo?u=' + encodeURIComponent(url));
    if (!r.ok) throw new Error(r.status === 404 ? t('Page introuvable sur le wiki') : t('Erreur {n}', { n: r.status }));
    const rec = { id: url, text: await r.text(), at: Date.now() };
    await DB.put('topos', rec);
    show(rec, t('Copie enregistrée sur ton téléphone pour la lecture hors ligne.'));
  } catch (err) {
    if (cached) show(cached, t('Hors ligne : copie du {d}.', { d: fmtDate(cached.at) }));
    else if ($('#topo')) $('#topo').innerHTML = `<p class="muted">${t('Topo indisponible pour le moment ({e}).', { e: esc(err.message || t('pas de réseau')) })} <a href="${esc(url)}" target="_blank" rel="noopener">${t('Ouvrir sur {s}', { s: src })}</a></p>`;
  }
}

// Page du wiki telle que le wiki la met en forme (images, tableaux), dans un cadre isolé :
// pas de scripts, liens ouverts dans un nouvel onglet. Nécessite le réseau.
// Si la langue de l'app n'est pas celle du wiki, la page est traduite automatiquement par le Worker.
const WIKI_LANG = { 'base-jump.org': 'fr', 'aesbase.miraheze.org': 'es' };
const LANG_NAMES = { fr: 'français', es: 'espagnol', en: 'anglais' };
const wikiPages = new Map(); // `${url}|${langue demandée}` -> { html, translated }
async function mountWikiPage() {
  const box = $('#wikiPage'); if (!box) return;
  const url = box.dataset.url, src = topoSource(url), from = WIKI_LANG[src] || 'fr';
  const want = from !== lang() && !S.ui.wikiOriginal?.has(url) ? lang() : '';
  const key = `${url}|${want}`, still = () => $('#wikiPage')?.dataset.url === url;
  const open = `<a href="${esc(url)}" target="_blank" rel="noopener">${t('Ouvrir sur {s}', { s: src })}</a>`;
  try {
    if (!wikiPages.has(key)) {
      if (!navigator.onLine) throw new Error(t('pas de réseau'));
      if (want) box.innerHTML = `<p class="muted">${t('Traduction en cours…')}</p>`;
      const r = await fetch('/topo?format=html&u=' + encodeURIComponent(url) + (want ? '&lang=' + want : ''));
      if (!r.ok) throw new Error(r.status === 404 ? t('page introuvable sur le wiki') : t('erreur {n}', { n: r.status }));
      wikiPages.set(key, { html: await r.text(), translated: !!r.headers.get('X-Translated') });
    }
    if (!still()) return;
    const page = wikiPages.get(key);
    const css = `body{margin:14px;font:15px/1.5 ${cssVar('--font')};color:${cssVar('--text')};background:${cssVar('--surface')};overflow-wrap:anywhere}
      a{color:${cssVar('--primary')}} img{max-width:100%;height:auto} h1,h2,h3,h4{font-family:${cssVar('--font-num')};margin:18px 0 6px;line-height:1.2}
      table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse} td,th{border:1px solid ${cssVar('--line')};padding:4px 6px;vertical-align:top}
      .mw-editsection,.toc,#toc,.noprint,.mw-empty-elt{display:none} .thumb,.tright,.tleft,.floatright,.floatleft{float:none!important;margin:8px 0!important;width:auto!important}
      .thumbinner{width:auto!important;max-width:100%} .gallery{display:flex;flex-wrap:wrap;gap:6px;padding:0;list-style:none} .gallerybox{width:auto!important}`;
    const frame = document.createElement('iframe');
    frame.title = t('Page du wiki'); frame.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    // On ne garde que le contenu : ni scripts, ni balises meta (rechargement), ni feuilles de style du wiki, ni formulaires
    const body = page.html
      .replace(/<(script|style|noscript|iframe|object|form)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(meta|link|base|embed|input)\b[^>]*>/gi, '');
    const csp = "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:; media-src https:";
    frame.srcdoc = `<!doctype html><html lang="${page.translated ? want : from}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base href="${esc(url)}" target="_blank"><meta name="referrer" content="no-referrer"><style>${css}</style></head><body data-bt="1">${body}</body></html>`;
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
      if (!d?.body?.hasAttribute('data-bt')) { if (still()) $('#wikiPage').innerHTML = `<p class="muted">${t("La page du wiki ne peut pas s'afficher ici.")} ${open}</p>`; return; }
      fit(); setTimeout(fit, 400); setTimeout(fit, 1500);
      for (const img of d.images) img.addEventListener('load', fit);
      try { new ResizeObserver(fit).observe(d.body); } catch { }
    };
    const l = t(LANG_NAMES[from]);
    const trNote = page.translated ? `${t('Traduction automatique depuis le {l}.', { l })} <a href="#" data-act="wikiOriginal">${t("Voir l'original")}</a>`
      : want ? t('Traduction indisponible, page en {l}.', { l })
      : from !== lang() ? `<a href="#" data-act="wikiTranslate">${t('Traduire')}</a>` : '';
    box.innerHTML = `<div class="wikiframe collapsed"></div><p class="small muted">${t('Page affichée depuis {s}, nécessite le réseau.', { s: `<a href="${esc(url)}" target="_blank" rel="noopener">${src}</a>` })} ${trNote}</p>`;
    box.firstChild.append(frame);
    box.firstChild.insertAdjacentHTML('beforeend', `<button class="btn wikimore" data-act="wikiExpand">${t('Afficher toute la page')}</button>`);
  } catch (err) {
    if (still()) $('#wikiPage').innerHTML = `<p class="muted">${t('Page indisponible pour le moment ({e}).', { e: esc(err.message || t('pas de réseau')) })} ${open}</p>`;
  }
}
