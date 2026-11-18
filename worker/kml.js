// Conversion de l'export KML de la carte Google My Maps en base d'exits compacte.
// Fonctionne sans DOM (Worker Cloudflare et Node).
//
// Champs d'un exit :
//   id  identifiant stable (nom + coordonnées arrondies)
//   n   nom              a, o  latitude, longitude
//   h   hauteur en m (si lisible)        hs  hauteur telle qu'écrite sur la carte
//   c   pays (dossier de la carte)       t   type (SL, GB, SD…)
//   u   lien topo        d   description  ge  précision GPS de l'exit
//   k   couleur du point sur la carte d'origine
//   i   logo du point sur la carte d'origine : p parachute, w wingsuit, m épingle (absent : point bleu par défaut)

// Logos de My Maps : 1838 parachute, 1897 wingsuit, 1899 épingle ; 503 (ancienne épingle blanche) vaut une épingle
const ICONS = { 1838: 'p', 1897: 'w', 1899: 'm', 503: 'm' };

const COUNTRY_FOLDERS = ['France', 'Italie', 'Espagne', 'Suisse', 'Norvège', 'USA', 'Bulgarie', 'Slovénie'];

const decode = s => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&')
  .trim();
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : ''; };

// Identifiant stable : FNV-1a 32 bits du nom et des coordonnées à ~10 m
export function exitId(name, lat, lon) {
  let h = 0x811c9dc5;
  for (const ch of `${name.trim().toLowerCase()}|${lat.toFixed(4)}|${lon.toFixed(4)}`) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return 'x' + h.toString(36);
}

function parsePlacemark(pm, folder) {
  const name = tag(pm, 'name');
  const coords = tag(pm, 'coordinates').split(/\s+/)[0];
  if (!name || !coords) return null;
  const [lon, lat] = coords.split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const data = {};
  for (const m of pm.matchAll(/<Data name="([^"]+)">\s*(?:<value>([\s\S]*?)<\/value>|<value\/>)/g)) {
    const key = decode(m[1]).toLowerCase().replace(/:$/, '').trim();
    const val = decode(m[2]);
    if (val && !data[key]) data[key] = val;
  }
  const e = { id: exitId(name, lat, lon), n: name, a: +lat.toFixed(6), o: +lon.toFixed(6) };
  const hs = (data.hauteur || '').replace(/\s+/g, ' ').trim();
  const hm = hs.match(/(\d{2,4})/);
  if (hm && +hm[1] >= 10 && +hm[1] <= 6000) e.h = +hm[1];
  if (hs && !/^(hauteur\s*:?\s*)?(env\.?\s*|environ\s*|~\s*)?\d{2,4}\s*(m|mètres|metres|meters)?\s*\.?$/i.test(hs)) e.hs = hs.slice(0, 80);
  if (COUNTRY_FOLDERS.includes(folder)) e.c = folder;
  if (data.type) e.t = data.type.slice(0, 40);
  // Lien topo : champ « Topo », sinon lien placé en tête de la description de la fiche (sans champ Topo)
  const lead = (tag(pm, 'description').match(/^\s*(?:<a [^>]*>)?(https?:\/\/[^\s<"]+)/) || [])[1] || '';
  const topo = /^https?:\/\//.test(data.topo || '') ? data.topo : lead;
  if (topo) e.u = decode(topo.split(/\s/)[0]);
  let desc = (data.description || '').replace(/\n{3,}/g, '\n\n').trim();
  if (desc && e.u) desc = desc.split('\n').filter(l => l.trim() !== e.u).join('\n').trim();
  if (desc && !/^hauteur\s*:?\s*\d+\s*(m|mètres)?\.?$/i.test(desc) && desc !== hs) e.d = desc.slice(0, 1500);
  const ge = data['gps exit'] || data.gps || '';
  if (ge && !/^(a|à) préciser$/i.test(ge)) e.ge = ge.slice(0, 120);
  const st = pm.match(/<styleUrl>#icon-(\d+)(?:-([0-9A-Fa-f]{6}))?/) || [];
  if (st[2]) e.k = '#' + st[2].toLowerCase();
  const ic = ICONS[st[1]];
  if (ic) e.i = ic;
  return e;
}

export function kmlToExits(xml) {
  const title = tag(xml.slice(0, 2000), 'name');
  const exits = [], seen = new Set();
  const add = e => { if (e && !seen.has(e.id)) { seen.add(e.id); exits.push(e); } };
  let rest = xml;
  for (const f of xml.matchAll(/<Folder>\s*<name>([\s\S]*?)<\/name>([\s\S]*?)<\/Folder>/g)) {
    const folder = decode(f[1]);
    for (const p of f[2].matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)) add(parsePlacemark(p[1], folder));
    rest = rest.replace(f[0], '');
  }
  for (const p of rest.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)) add(parsePlacemark(p[1], ''));
  exits.sort((x, y) => x.n.localeCompare(y.n, 'fr'));
  // Version : empreinte du contenu, pour ne télécharger que s'il y a du nouveau
  let h = 0x811c9dc5;
  const s = JSON.stringify(exits);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return { title, v: h.toString(36), count: exits.length, exits };
}
