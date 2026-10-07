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

// GET /topo?u=<page du wiki>[&format=html]
export async function handleTopo(request, fetchImpl = fetch, cache = globalThis.caches?.default) {
  const params = new URL(request.url).searchParams, u = params.get('u'), html = params.get('format') === 'html';
  let host, title;
  try { host = new URL(u).hostname; title = titleFromUrl(u); } catch { return new Response('Adresse invalide', { status: 400 }); }
  if (!WIKIS[host] || !title) return new Response('Source non autorisée', { status: 400 });
  const cacheKey = new Request(`https://cache.basetopo/topo${html ? '-html' : ''}/${host}/${encodeURIComponent(title)}`);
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
  if (html) {
    const r = await fetchImpl(WIKIS[host](title, 'render'), { headers: { 'User-Agent': UA } });
    if (!r.ok) return new Response('Wiki indisponible', { status: 502 });
    text = await r.text();
  }
  // Toujours en texte brut : le HTML du wiki n'est jamais interprété sur notre domaine, l'app l'isole dans un cadre
  const res = new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': `public, max-age=${TOPO_TTL}` } });
  if (cache) await cache.put(cacheKey, res.clone());
  return res;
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
    if (request.method === 'GET' && url.pathname === '/topo') return handleTopo(request);
    if (request.method === 'GET' && url.pathname === '/api/exits') return handleExits(request);
    return env.ASSETS.fetch(request);
  },
};
