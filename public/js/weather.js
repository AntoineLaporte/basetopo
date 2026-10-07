// ===== Météo à l'altitude de l'exit (Open-Meteo, sans clé) =====
// Le vent à l'altitude de l'exit est interpolé entre les niveaux de pression du modèle
// (hauteur géopotentielle de chaque niveau), ce qui donne le vent en air libre au-dessus du relief.
const WX_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500];
const WX_SURFACE = ['temperature_2m', 'weather_code', 'is_day', 'precipitation_probability', 'precipitation', 'cloud_cover', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'];
const WX_CODES = {
  0: 'Ciel clair', 1: 'Peu nuageux', 2: 'Partiellement nuageux', 3: 'Couvert', 45: 'Brouillard', 48: 'Brouillard givrant',
  51: 'Bruine faible', 53: 'Bruine', 55: 'Bruine forte', 56: 'Bruine verglaçante', 57: 'Bruine verglaçante',
  61: 'Pluie faible', 63: 'Pluie', 65: 'Pluie forte', 66: 'Pluie verglaçante', 67: 'Pluie verglaçante',
  71: 'Neige faible', 73: 'Neige', 75: 'Neige forte', 77: 'Grains de neige', 80: 'Averses faibles', 81: 'Averses', 82: 'Averses violentes',
  85: 'Averses de neige', 86: 'Averses de neige fortes', 95: 'Orage', 96: 'Orage avec grêle', 99: 'Orage avec grêle',
};
// Pictogramme du ciel (codes météo WMO), soleil ou lune selon le jour ; le texte reste en infobulle
const WXI = {
  cloud: (dark, dy = 0) => `<path transform="translate(0 ${dy})" d="M9.5 25h14a4.6 4.6 0 0 0 .4-9.2 6.4 6.4 0 0 0-12.3-1.5A5.4 5.4 0 0 0 9.5 25z" fill="${dark ? '#90A4AE' : '#E3E9EE'}" stroke="${dark ? '#546E7A' : '#78909C'}" stroke-width="1.2" stroke-linejoin="round"/>`,
  sun: (x, y, r) => `<g stroke="#F5A623" stroke-width="1.8" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return `<path d="M${(x + c * (r + 2.2)).toFixed(1)} ${(y + s * (r + 2.2)).toFixed(1)}L${(x + c * (r + 4.6)).toFixed(1)} ${(y + s * (r + 4.6)).toFixed(1)}"/>`; }).join('')}</g><circle cx="${x}" cy="${y}" r="${r}" fill="#FDB813" stroke="#F5A623" stroke-width="1"/>`,
  moon: (x, y, r) => `<path d="M${x + r * .35} ${y - r}a${r} ${r} 0 1 0 ${r * .65} ${r * 1.55}A${r * .8} ${r * .8} 0 0 1 ${x + r * .35} ${y - r}z" fill="#FFE082" stroke="#C9A227" stroke-width="1"/>`,
  rain: (n, x0 = 11) => `<g stroke="#29B6F6" stroke-width="1.8" stroke-linecap="round">${Array.from({ length: n }, (_, k) => `<path d="M${x0 + k * 4.5} 25l-1.4 4.2"/>`).join('')}</g>`,
  drizzle: () => `<g fill="#29B6F6">${[11, 15.5, 20].map((x, k) => `<circle cx="${x}" cy="${27 + (k % 2) * 2}" r="1.2"/>`).join('')}</g>`,
  snow: (n, x0 = 11) => `<g stroke="#81D4FA" stroke-width="1.4" stroke-linecap="round">${Array.from({ length: n }, (_, k) => { const x = x0 + k * 5, y = 27.5; return `<path d="M${x - 1.8} ${y}h3.6M${x} ${y - 1.8}v3.6M${x - 1.3} ${y - 1.3}l2.6 2.6M${x + 1.3} ${y - 1.3}l-2.6 2.6"/>`; }).join('')}</g>`,
  bolt: () => '<path d="M17.5 20.5l-3.5 5.5h3l-1.6 5 5.3-7h-3.2l2-3.5z" fill="#FFC107" stroke="#E65100" stroke-width=".8" stroke-linejoin="round"/>',
  fog: () => '<g stroke="#90A4AE" stroke-width="1.8" stroke-linecap="round"><path d="M6 24h20M9 28h16"/></g>',
};
function wxIcon(code, day = 1) {
  const sky = (x, y, r) => day ? WXI.sun(x, y, r) : WXI.moon(x, y, r);
  let g;
  if (code === 0) g = sky(16, 16, day ? 6 : 8);
  else if (code === 1 || code === 2) g = sky(code === 1 ? 12 : 11.5, code === 1 ? 11 : 11.5, code === 1 ? 5 : 4.5) + `<g transform="${code === 1 ? 'translate(4 3) scale(.8)' : 'translate(2 1) scale(.9)'}">${WXI.cloud(false)}</g>`;
  else if (code === 3) g = `<g transform="translate(-3 -5) scale(.85)">${WXI.cloud(true)}</g>` + WXI.cloud(false);
  else if (code === 45 || code === 48) g = `<g transform="translate(0 -4)">${WXI.cloud(false)}</g>` + WXI.fog();
  else if (code >= 51 && code <= 57) g = WXI.cloud(false, -4) + WXI.drizzle() + (code >= 56 ? WXI.snow(1, 22) : '');
  else if (code >= 61 && code <= 67) g = WXI.cloud(code >= 63, -4) + WXI.rain(code === 61 ? 2 : 3) + (code >= 66 ? WXI.snow(1, 23) : '');
  else if (code >= 71 && code <= 77) g = WXI.cloud(code >= 75, -4) + WXI.snow(code === 71 ? 2 : 3);
  else if (code >= 80 && code <= 82) g = sky(10, 9, 4) + `<g transform="translate(1 -4)">${WXI.cloud(code === 82)}</g>` + WXI.rain(code === 80 ? 2 : 3, 12);
  else if (code === 85 || code === 86) g = sky(10, 9, 4) + `<g transform="translate(1 -4)">${WXI.cloud(code === 86)}</g>` + WXI.snow(2, 13);
  else if (code >= 95) g = WXI.cloud(true, -4) + WXI.bolt() + (code >= 96 ? '<g fill="#B3E5FC" stroke="#4FC3F7" stroke-width=".6"><circle cx="10" cy="28" r="1.4"/><circle cx="24" cy="28" r="1.4"/></g>' : '');
  else return '';
  const label = esc(t(WX_CODES[code] || 'Temps'));
  return `<svg class="wxi" viewBox="0 0 32 32" role="img" aria-label="${label}"><title>${label}</title>${g}</svg>`;
}
const wxCache = new Map(); // id -> { at, data }

function wxUrl(e) {
  const lv = WX_LEVELS.flatMap(p => [`wind_speed_${p}hPa`, `wind_direction_${p}hPa`, `temperature_${p}hPa`, `geopotential_height_${p}hPa`]);
  return `https://api.open-meteo.com/v1/forecast?latitude=${e.a}&longitude=${e.o}&hourly=${[...WX_SURFACE, ...lv].join(',')}&timezone=auto&forecast_days=3`;
}

// Vent et température à une altitude donnée (m) pour l'heure i, par interpolation linéaire
// des composantes u/v entre les deux niveaux de pression qui l'encadrent.
function wxAt(h, i, alt) {
  const r = Math.PI / 180, pts = [];
  for (const p of WX_LEVELS) {
    const z = h[`geopotential_height_${p}hPa`]?.[i], s = h[`wind_speed_${p}hPa`]?.[i], d = h[`wind_direction_${p}hPa`]?.[i], t = h[`temperature_${p}hPa`]?.[i];
    if ([z, s, d].every(Number.isFinite)) pts.push({ z, u: -s * Math.sin(d * r), v: -s * Math.cos(d * r), t });
  }
  if (!pts.length) return null;
  pts.sort((a, b) => a.z - b.z);
  let lo = pts[0], hi = pts[0];
  if (alt >= pts[pts.length - 1].z) lo = hi = pts[pts.length - 1];
  else if (alt > pts[0].z) for (let k = 1; k < pts.length; k++) if (pts[k].z >= alt) { lo = pts[k - 1]; hi = pts[k]; break; }
  const f = hi.z === lo.z ? 0 : (alt - lo.z) / (hi.z - lo.z), mix = (a, b) => a + (b - a) * f;
  const u = mix(lo.u, hi.u), v = mix(lo.v, hi.v);
  return {
    speed: Math.hypot(u, v),
    dir: (Math.atan2(-u, -v) / r + 360) % 360, // direction d'où vient le vent
    temp: Number.isFinite(lo.t) && Number.isFinite(hi.t) ? mix(lo.t, hi.t) : null,
  };
}

const wxLevel = kmh => kmh < 15 ? 'ok' : kmh < 25 ? 'warn' : 'err';
const wxArrow = dir => `<svg viewBox="0 0 24 24" width="18" height="18" style="transform:rotate(${Math.round(dir + 180)}deg);vertical-align:-4px" aria-hidden="true"><path d="M12 3l6 16-6-4-6 4z" fill="currentColor"/></svg>`;
const wxWind = w => w ? `<span class="wx-${wxLevel(w.speed)}">${wxArrow(w.dir)} <b class="num">${fr(w.speed)}</b> <small>${compass(w.dir)}</small></span>` : '–';

async function openWeather(id) {
  const e = exitById(id); if (!e) return;
  document.querySelector('.wx-pop')?.remove();
  const st = { day: 0, alt: null, data: null };
  const w = document.createElement('div');
  w.className = 'wx-pop';
  w.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="${t("Météo à l'exit")}"><div class="row" style="align-items:flex-start"><div style="flex:1;min-width:0"><h3 style="margin:0">${t('Météo · {n}', { n: esc(e.n) })}</h3><div class="muted small" data-alt>${t('Chargement de la prévision…')}</div></div><button class="btn ghost" data-x>${t('Fermer')}</button></div><div data-body></div></div>`;
  const close = () => { w.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = ev => { if (ev.key === 'Escape') close(); };
  w.addEventListener('click', ev => { if (ev.target === w || ev.target.closest('[data-x]')) close(); const b = ev.target.closest('[data-day]'); if (b) { st.day = +b.dataset.day; draw(); } });
  w.addEventListener('change', ev => { if (ev.target.name === 'alt' && +ev.target.value > 0) { st.alt = Math.round(+ev.target.value); const c = wxCache.get(id); if (c) c.alt = st.alt; draw(); } });
  document.addEventListener('keydown', onKey);
  document.body.append(w);
  w.querySelector('[data-x]').focus();

  function draw() {
    const d = st.data, h = d.hourly, alt = st.alt, land = e.h ? alt - e.h : null;
    w.querySelector('[data-alt]').innerHTML = `<label>${t("Altitude de l'exit")} <input type="number" name="alt" value="${alt}" min="1" step="10" class="num" style="width:90px;padding:4px 8px;font-size:15px"> m</label>${e.h ? t(' · atterro vers {m} m', { m: fr(land) }) : ''}`;
    const days = [...new Set(h.time.map(t => t.slice(0, 10)))];
    const nowKey = new Date(Date.now() + (d.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13); // heure locale de l'exit
    const rows = h.time.map((t, i) => ({ t, i })).filter(r => r.t.startsWith(days[st.day]) && +r.t.slice(11, 13) >= 5 && +r.t.slice(11, 13) <= 22 && (st.day || r.t.slice(0, 13) >= nowKey));
    const cur = h.time.findIndex(t => t.slice(0, 13) === nowKey), ci = cur < 0 ? 0 : cur, cw = wxAt(h, ci, alt);
    const dayLabel = k => cap(new Date(k + 'T12:00').toLocaleDateString(loc(), { weekday: 'long', day: 'numeric' }));
    w.querySelector('[data-body]').innerHTML = `
      <div class="metrics" style="margin:12px 0 8px">
        <div class="metric"><div class="v">${cw ? `${fr(cw.speed)}<small>km/h</small>` : '–'}</div><div class="l">${t("Vent à l'exit")}${cw ? `, ${compass(cw.dir)}` : ''}</div></div>
        <div class="metric"><div class="v">${fr(h.wind_gusts_10m[ci])}<small>km/h</small></div><div class="l">${t('Rafales au sol')}</div></div>
        <div class="metric"><div class="v wx-now">${wxIcon(h.weather_code[ci], h.is_day?.[ci] ?? 1)}${cw?.temp != null ? `${fr(cw.temp)}<small>°C</small>` : '–'}</div><div class="l">${esc(t(WX_CODES[h.weather_code[ci]] || 'Temps'))}</div></div>
      </div>
      <div class="chips">${days.map((k, j) => `<button class="chip" data-day="${j}" aria-pressed="${st.day === j}">${j ? dayLabel(k) : t("Aujourd'hui")}</button>`).join('')}</div>
      <div class="tablewrap"><table class="start wx"><thead><tr><th>${t('Heure')}</th><th>${t('Ciel')}</th><th>${t('Vent exit')}</th>${e.h ? `<th>${t('Vent atterro')}</th>` : ''}<th>${t('Rafales sol')}</th><th>${t('Pluie')}</th><th>${t('Temp. exit')}</th></tr></thead><tbody>
      ${rows.map(({ t: hh, i }) => { const we = wxAt(h, i, alt), wl = e.h ? wxAt(h, i, land) : null; return `<tr${i === cur ? ' class="now"' : ''}><td class="num">${hh.slice(11, 13)} h</td><td class="wx-sky">${wxIcon(h.weather_code[i], h.is_day?.[i] ?? 1)}</td><td>${wxWind(we)}</td>${e.h ? `<td>${wxWind(wl)}</td>` : ''}<td class="num wx-${wxLevel(h.wind_gusts_10m[i])}">${fr(h.wind_gusts_10m[i])}</td><td class="num">${h.precipitation_probability?.[i] != null ? fr(h.precipitation_probability[i]) + ' %' : fr(h.precipitation[i], 1) + ' mm'}</td><td class="num">${we?.temp != null ? fr(we.temp) + '°' : '–'}</td></tr>`; }).join('') || `<tr><td colspan="7" class="muted">${t("Plus de prévision pour aujourd'hui.")}</td></tr>`}
      </tbody></table></div>
      <p class="small muted" style="margin-bottom:0">${t("Vent en km/h, flèche dans le sens où il souffle, lettres d'où il vient. Vent à l'exit et à l'atterro interpolés en air libre depuis les niveaux de pression du modèle ; les rafales sont celles du modèle au sol. Le relief local (falaise, vallée, brise) peut tout changer : c'est une indication, à confirmer sur place. Prévision {src}, mise à jour à {t}.", { src: '<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>', t: fTime.format(new Date(st.at)) })}</p>`;
  }

  try {
    const c = wxCache.get(id);
    if (c && Date.now() - c.at < 30 * 60000) { st.data = c.data; st.at = c.at; }
    else {
      if (!navigator.onLine) throw new Error(t('pas de réseau'));
      const r = await fetch(wxUrl(e));
      if (!r.ok) throw new Error(t('erreur {n}', { n: r.status }));
      st.data = await r.json(); st.at = Date.now();
      if (!st.data.hourly?.time?.length) throw new Error(t('réponse vide'));
      wxCache.set(id, { at: st.at, data: st.data, alt: c?.alt });
    }
    if (!w.isConnected) return;
    // altitude du modèle de terrain (90 m) au point GPS : souvent proche de l'exit, modifiable dans le popup
    st.alt = wxCache.get(id)?.alt || Math.round(Number.isFinite(st.data.elevation) ? st.data.elevation : 0) || 1000;
    draw();
  } catch (err) {
    if (!w.isConnected) return;
    w.querySelector('[data-alt]').textContent = '';
    w.querySelector('[data-body]').innerHTML = `<div class="note err">${t('Météo indisponible pour le moment ({e}).', { e: esc(err.message || t('pas de réseau')) })}</div>`;
  }
}
