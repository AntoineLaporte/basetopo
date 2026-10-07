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

// Langue des wikis, et langues vers lesquelles l'app peut traduire une page
export const WIKI_LANG = { 'www.base-jump.org': 'fr', 'aesbase.miraheze.org': 'es' };
const TARGET_LANGS = ['fr', 'en'];

// GET /topo?u=<page du wiki>[&format=html[&lang=en]]
// lang : page mise en forme traduite automatiquement (Workers AI), si la langue du wiki est différente
export async function handleTopo(request, fetchImpl = fetch, cache = globalThis.caches?.default, ai = null) {
  const url = new URL(request.url), params = url.searchParams, u = params.get('u'), html = params.get('format') === 'html';
  let host, title;
  try { host = new URL(u).hostname; title = titleFromUrl(u); } catch { return new Response('Adresse invalide', { status: 400 }); }
  if (!WIKIS[host] || !title) return new Response('Source non autorisée', { status: 400 });
  const lang = params.get('lang'), from = WIKI_LANG[host];
  if (html && ai && TARGET_LANGS.includes(lang) && lang !== from) {
    const key = new Request(`https://cache.basetopo/topo-html-${lang}/${host}/${encodeURIComponent(title)}`);
    const hit = cache && await cache.match(key);
    if (hit) return hit;
    params.delete('lang');
    const orig = await handleTopo(new Request(url), fetchImpl, cache);
    if (!orig.ok) return orig;
    const res = new Response(await translateHtml(await orig.text(), from, lang, ai), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Translated': `${from}-${lang}`, 'Cache-Control': `public, max-age=${TOPO_TTL}` } });
    if (cache) await cache.put(key, res.clone());
    return res;
  }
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

// Traduction d'une page mise en forme : le texte est découpé entre les balises de structure
// (paragraphes, titres, liens, cellules…) ; gras et italique sont fusionnés dans le texte traduit.
const TR_MODEL = '@cf/meta/m2m100-1.2b', TR_MAX_UNITS = 300;
const INLINE_TAG = /^<\/?(b|i|strong|em|u|small|sup|sub|s)\s*>$/i;
const decodeEnt = s => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Morceaux de 400 caractères au plus, coupés entre deux phrases
function chunks(text) {
  const out = []; let cur = '';
  for (const s of text.match(/[^.!?]+[.!?]*\s*/g) || [text]) { if (cur && (cur + s).length > 400) { out.push(cur); cur = ''; } cur += s; }
  if (cur) out.push(cur);
  return out;
}
export async function translateHtml(html, from, to, ai) {
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');
  const out = [], units = [];
  let run = null;
  const flush = () => {
    if (!run) return;
    const raw = run.join(''), plain = decodeEnt(raw.replace(/<[^>]*>/g, ''));
    if (/\p{L}{2,}/u.test(plain) && units.length < TR_MAX_UNITS) units.push({ i: out.push(raw) - 1, lead: plain.match(/^\s*/)[0], trail: plain.match(/\s*$/)[0], text: plain.trim().replace(/\s+/g, ' ') });
    else out.push(raw);
    run = null;
  };
  for (const part of html.split(/(<[^>]*>)/)) {
    if (!part) continue;
    if (part[0] === '<' && !INLINE_TAG.test(part)) { flush(); out.push(part); }
    else (run ??= []).push(part);
  }
  flush();
  const done = new Map(), todo = [...new Set(units.map(x => x.text))];
  const one = async text => {
    try {
      let r = '';
      for (const c of chunks(text)) r += ((await ai.run(TR_MODEL, { text: c.trim(), source_lang: from, target_lang: to }))?.translated_text || c).trim() + ' ';
      done.set(text, r.trim());
    } catch { done.set(text, text); }
  };
  for (let k = 0; k < todo.length; k += 6) await Promise.all(todo.slice(k, k + 6).map(one));
  for (const x of units) out[x.i] = x.lead + escHtml(done.get(x.text) || x.text) + x.trail;
  return out.join('');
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
