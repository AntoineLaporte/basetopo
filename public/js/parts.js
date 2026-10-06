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
