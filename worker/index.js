// Worker BASE Topo : sert l'app (dossier public/), relaie les topos des wikis BASE,
// et fournit la base d'exits à jour depuis la carte Google My Maps publique.
import { kmlToExits } from './kml.js';

const MAP_ID = '1aQJGOAsejCzPGXnU82ydeQTHWv4';
const KML_URL = `https://www.google.com/maps/d/kml?mid=${MAP_ID}&forcekml=1`;
const EXITS_TTL = 12 * 3600;      // la carte est relue au plus toutes les 12 h
// À augmenter à chaque changement de worker/kml.js : sinon la base convertie par l'ancien code reste servie jusqu'à 12 h
export const KML_FORMAT = 2;
const TOPO_TTL = 7 * 24 * 3600;   // un topo est gardé 7 jours
const UA = 'BASETopo/1.0 (+https://basetopo.app)';

// action=raw : le wikitexte (topo hors ligne) ; action=render : la page mise en forme par le wiki, sans le habillage du site
const WIKIS = {
  'www.base-jump.org': (title, action = 'raw') => `https://www.base-jump.org/topo/index.php?title=${encodeURIComponent(title)}&action=${action}`,
  'aesbase.miraheze.org': (title, action = 'raw') => `https://aesbase.miraheze.org/w/index.php?title=${encodeURIComponent(title)}&action=${action}`,
};

export function titleFromUrl(u) {
  const url = new URL(u), p = url.pathname;
  let t = url.searchParams.get('title');
  if (!t && p.startsWith('/wiki/')) t = p.slice(6);
  if (!t && p.startsWith('/topo/index.php/')) t = p.slice(16);
  if (!t && p.startsWith('/topo/') && p.length > 6 && !p.endsWith('.php')) t = p.slice(6);
  return t ? decodeURIComponent(t).replace(/ /g, '_') : null;
}

// Langue des wikis, et langues vers lesquelles l'app peut traduire un topo
export const WIKI_LANG = { 'www.base-jump.org': 'fr', 'aesbase.miraheze.org': 'es' };
const TARGET_LANGS = ['fr', 'en'];

// GET /topo?u=<page du wiki>[&lang=en]
// lang : topo traduit automatiquement (Workers AI) si la langue du wiki est différente ; en-tête X-Translated
export async function handleTopo(request, fetchImpl = fetch, cache = globalThis.caches?.default, ai = null) {
  const url = new URL(request.url), params = url.searchParams, u = params.get('u');
  let host, title;
  try { host = new URL(u).hostname; title = titleFromUrl(u); } catch { return new Response('Adresse invalide', { status: 400 }); }
  if (!WIKIS[host] || !title) return new Response('Source non autorisée', { status: 400 });
  const lang = params.get('lang'), from = WIKI_LANG[host];
  if (ai && TARGET_LANGS.includes(lang) && lang !== from) {
    const key = new Request(`https://cache.basetopo/topo-${lang}/${host}/${encodeURIComponent(title)}`);
    const hit = cache && await cache.match(key);
    if (hit) return hit;
    params.delete('lang');
    const orig = await handleTopo(new Request(url), fetchImpl, cache);
    if (!orig.ok) return orig;
    const res = new Response(await translateWikitext(await orig.text(), from, lang, ai), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Translated': `${from}-${lang}`, 'Cache-Control': `public, max-age=${TOPO_TTL}` } });
    if (cache) await cache.put(key, res.clone());
    return res;
  }
  const cacheKey = new Request(`https://cache.basetopo/topo/${host}/${encodeURIComponent(title)}`);
  const hit = cache && await cache.match(cacheKey);
  if (hit) return hit;
  let text = null;
  for (let hop = 0; hop < 2; hop++) {
    const r = await fetchImpl(WIKIS[host](title), { headers: { 'User-Agent': UA } });
    if (r.status === 404) return new Response('Page introuvable', { status: 404 });
    if (!r.ok) return new Response('Wiki indisponible', { status: 502 });
    text = await r.text();
    const redirect = text.match(/^#(?:REDIRECT|REDIRECTION|REDIRECCIÓN)\s*\[\[([^\]|#]+)/i);
    if (!redirect) break;
    title = redirect[1].trim().replace(/ /g, '_');
  }
  const res = new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': `public, max-age=${TOPO_TTL}` } });
  if (cache) await cache.put(cacheKey, res.clone());
  return res;
}

// Traduction d'un topo en wikitexte : la structure (titres, listes, tableaux, liens externes) est gardée,
// le texte de chaque ligne est traduit. Gras, italique et liens internes sont réduits à leur texte.
const TR_MODEL = '@cf/meta/m2m100-1.2b', TR_MAX = 300;
// Morceaux de 400 caractères au plus, coupés entre deux phrases
function chunks(text) {
  const out = []; let cur = '';
  for (const s of text.match(/[^.!?]+[.!?]*\s*/g) || [text]) { if (cur && (cur + s).length > 400) { out.push(cur); cur = ''; } cur += s; }
  if (cur) out.push(cur);
  return out;
}
export function cleanWikitext(src) {
  let t = String(src || '').replace(/\r/g, '');
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  for (let i = 0; i < 6 && /\{\{[^{}]*\}\}/.test(t); i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[(?:File|Fichier|Image|Archivo|Imagen|Category|Catégorie|Categoría)\s*:[^\]]*\]\]/gi, '');
  return t.replace(/__[A-Z]+__/g, '').replace(/<\/?(?:gallery|center|div|span|small|big|br\s*\/?)[^>]*>/gi, '\n');
}
export async function translateWikitext(src, from, to, ai) {
  const lines = cleanWikitext(src).split('\n'), segs = [];
  // un segment = texte à traduire ; les liens externes [url libellé] restent tels quels
  const seg = s => {
    s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/'{2,5}/g, '');
    return s.split(/(\[https?:\/\/[^\]]*\])/).map(p => {
      if (p.startsWith('[') || !/\p{L}{2,}/u.test(p) || segs.length >= TR_MAX) return () => p;
      const x = { text: p.trim() }; segs.push(x);
      const lead = p.match(/^\s*/)[0], trail = p.match(/\s*$/)[0];
      return () => lead + (x.out || x.text) + trail;
    });
  };
  const rebuilt = lines.map(raw => {
    const line = raw.trim();
    if (!line || /^\{\||^\|\}|^\|-|^\|\+/.test(line)) return () => raw;
    const h = line.match(/^(={2,6})\s*(.*?)\s*\1$/);
    if (h) { const p = seg(h[2]); return () => `${h[1]} ${p.map(f => f()).join('')} ${h[1]}`; }
    const l = line.match(/^([*#:]+)\s*(.*)$/);
    if (l) { const p = seg(l[2]); return () => `${l[1]} ${p.map(f => f()).join('')}`; }
    if (/^[|!]/.test(line)) {
      const cells = line.replace(/^[|!]\s*/, '').split(/\s*(?:\|\||!!)\s*/).map(c => seg(c.replace(/^[^|]*\|(?!\|)/, '').trim()));
      return () => '| ' + cells.map(p => p.map(f => f()).join('')).join(' || ');
    }
    const p = seg(line); return () => p.map(f => f()).join('');
  });
  const todo = [...new Set(segs.map(x => x.text))], done = new Map();
  const one = async text => {
    try {
      let r = '';
      for (const c of chunks(text)) r += ((await ai.run(TR_MODEL, { text: c.trim(), source_lang: from, target_lang: to }))?.translated_text || c).trim() + ' ';
      done.set(text, r.trim());
    } catch { done.set(text, text); }
  };
  for (let k = 0; k < todo.length; k += 6) await Promise.all(todo.slice(k, k + 6).map(one));
  for (const x of segs) x.out = done.get(x.text);
  return rebuilt.map(f => f()).join('\n');
}

// GET /api/exits?v=<version connue> -> 304 si rien n'a changé, sinon la base complète
export async function handleExits(request, fetchImpl = fetch, cache = globalThis.caches?.default) {
  const known = new URL(request.url).searchParams.get('v');
  const cacheKey = new Request(`https://cache.basetopo/exits-v${KML_FORMAT}`);
  let res = cache && await cache.match(cacheKey);
  if (!res) {
    const r = await fetchImpl(KML_URL, { headers: { 'User-Agent': UA } });
    if (!r.ok) return new Response('Carte source indisponible', { status: 502 });
    const data = kmlToExits(await r.text());
    if (data.count < 100) return new Response('Carte source illisible', { status: 502 }); // garde-fou si Google change son format
    data.at = new Date().toISOString(); data.fmt = KML_FORMAT;
    res = new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${EXITS_TTL}`, 'X-Exits-Version': data.v } });
    if (cache) await cache.put(cacheKey, res.clone());
  }
  if (known && res.headers.get('X-Exits-Version') === known) return new Response(null, { status: 304 });
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/topo') return handleTopo(request, fetch, caches.default, env.AI);
    if (request.method === 'GET' && url.pathname === '/api/exits') return handleExits(request);
    return env.ASSETS.fetch(request);
  },
};
