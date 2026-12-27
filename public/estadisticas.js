'use strict';
/* Pestaña «Estadísticas»: indicadores, gráficos SVG y proyecciones. Usa $, $$, esc, fmtN, fmtFecha, api, toast y PLATS de app.js. */

const SERIE = { original: { nombre: 'Aprende con Tico', color: '#257de0' }, popular: { nombre: 'Cuentos populares', color: '#f47230' } };
const PLAT_COLOR = { tiktok: '#00a888', shorts: '#ec4647', youtube: '#6a4ce2' };
const ACENTO = '#6a4ce2';
const NEUTRO = '#8a8a94';
const METRICAS = {
  vistas: { nombre: 'Vistas', f: v => fmtN(v) },
  horas: { nombre: 'Horas de visualización', f: v => `${dec(v)} h` },
  retencion: { nombre: 'Retención', f: v => `${dec(v)} %`, min: 20 },
  ctr: { nombre: 'Clics en la miniatura (CTR)', f: v => `${dec(v, 2)} %`, minImp: 500 },
  suscriptores: { nombre: 'Suscriptores ganados', f: v => fmtN(v) },
  me_gusta: { nombre: 'Me gusta', f: v => fmtN(v) },
  compartidos: { nombre: 'Veces compartido', f: v => fmtN(v) },
};
const EVOL = {
  vistas: { nombre: 'Vistas acumuladas', f: v => fmtN(Math.round(v)) },
  horas_largos: { nombre: 'Horas de vídeos largos', f: v => `${dec(v)} h` },
  suscriptores: { nombre: 'Suscriptores', f: v => fmtN(v) },
};
let est = null;
let estListo = false;

function dec(n, d = 1) { return n == null ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: d }); }
const corta = s => new Date(s + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const larga = s => new Date(s + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const mes = s => new Date(s + 'T12:00').toLocaleDateString('es-ES', { month: 'short', year: 'numeric' });
const hoyISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const sum = (a, k) => a.reduce((t, x) => t + (x[k] || 0), 0);
const ultimo = k => [...est.canal].reverse().find(r => r[k] != null) || null;
const baseCanal = () => Proyeccion.base(est.canal, est.publicadas.length ? est.publicadas[0].fecha : null);
const vacio = t => `<p class="empty">${t}</p>`;

/* ---------------- piezas de gráfico ---------------- */
function escala(max, n = 4) {
  if (!(max > 0)) return [0, 1];
  const bruto = max / n; const p = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= bruto);
  const t = [];
  for (let v = 0; v < max + paso * 0.999; v += paso) t.push(Number(v.toFixed(6)));
  return t;
}
const eje = v => (v >= 10000 ? `${dec(v / 1000)} mil` : dec(v, 2));

// Hover and keyboard tooltip: any element with data-tip inside #view-estadisticas.
function tip(html, x, y) {
  const t = $('#viz-tip');
  if (!html) { t.style.display = 'none'; return; }
  t.innerHTML = html; t.style.display = 'block';
  const r = t.getBoundingClientRect();
  t.style.left = Math.max(8, Math.min(x + 14, innerWidth - r.width - 8)) + 'px';
  t.style.top = (y - r.height - 12 < 8 ? y + 16 : y - r.height - 12) + 'px';
}
const filaTip = (v, l, color) => `<div>${color ? `<i style="background:${color}"></i>` : ''}<b>${v}</b> ${l}</div>`;

function marco(el, alto, izq = 52, der = 14, sup = 14, inf = 28) {
  const w = Math.max(280, el.clientWidth);
  return { w, h: alto, x0: izq, x1: w - der, y0: alto - inf, y1: sup };
}
const svg = (m, titulo, dentro) => `<svg class="viz" width="${m.w}" height="${m.h}" viewBox="0 0 ${m.w} ${m.h}" role="group" aria-label="${esc(titulo)}">${dentro}</svg>`;
const rejilla = (m, ticks, Y) => ticks.map(t => `<line class="${t ? 'grid' : 'axis'}" x1="${m.x0}" x2="${m.x1}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${m.x0 - 8}" y="${Y(t) + 4}" text-anchor="end">${eje(t)}</text>`).join('');
// Column with a 4px rounded top and a square base.
const columna = (x, y, w, h, c) => {
  const r = Math.min(4, h, w / 2);
  return `<path fill="${c}" d="M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z"/>`;
};

/* Columns (stacked when there is more than one series). datos: [{etiqueta, tip, valores:{k:v}}] */
function columnas(el, titulo, datos, series) {
  const m = marco(el, 230);
  const tot = d => series.reduce((a, s) => a + (d.valores[s.k] || 0), 0);
  const ticks = escala(Math.max(...datos.map(tot)));
  const Y = v => m.y0 - (v / ticks[ticks.length - 1]) * (m.y0 - m.y1);
  const banda = (m.x1 - m.x0) / datos.length;
  const bw = Math.min(24, banda * 0.7);
  const cada = Math.ceil(datos.length / Math.max(1, Math.floor((m.x1 - m.x0) / 62)));
  const iMax = datos.reduce((a, d, i) => (tot(d) > tot(datos[a]) ? i : a), 0);
  let s = rejilla(m, ticks, Y);
  datos.forEach((d, i) => {
    const cx = m.x0 + banda * (i + 0.5); let ac = 0;
    const conValor = series.filter(k => d.valores[k.k]);
    s += `<g class="hit" tabindex="0" role="img" aria-label="${esc(d.aria)}" data-tip="${esc(d.tip)}"><rect x="${cx - banda / 2}" y="${m.y1}" width="${banda}" height="${m.y0 - m.y1}" fill="transparent"/>`;
    conValor.forEach((k, j) => {
      const v = d.valores[k.k]; const y = Y(ac + v); const h = Y(ac) - y - (j ? 2 : 0);
      if (h > 0) s += j === conValor.length - 1 ? columna(cx - bw / 2, y, bw, h, k.color) : `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${h}" fill="${k.color}"/>`;
      ac += v;
    });
    s += '</g>';
    if (i === iMax && ac) s += `<text class="dato" x="${cx}" y="${Y(ac) - 5}" text-anchor="middle">${fmtN(ac)}</text>`;
    if (i % cada === 0) s += `<text x="${cx}" y="${m.y0 + 18}" text-anchor="middle">${d.etiqueta}</text>`;
  });
  el.innerHTML = svg(m, titulo, s);
}

/* Lines over time with crosshair. series: [{nombre,color,puntos:[{fecha,v}]}] */
let clipId = 0;
function lineas(el, titulo, series, { f, meta = null, yMax = null, puntos = false, fEje = corta, alto = 230 } = {}) {
  const m = marco(el, alto, 52, 18);
  const { toDay, toISO } = Proyeccion;
  const dias = series.flatMap(s => s.puntos.map(p => toDay(p.fecha)));
  const d0 = Math.min(...dias); const d1 = Math.max(...dias, d0 + 1);
  const max = yMax || Math.max(...series.flatMap(s => s.puntos.map(p => p.v)), meta ? meta.v : 0);
  const ticks = escala(max); const top = ticks[ticks.length - 1];
  const X = d => m.x0 + ((d - d0) / (d1 - d0)) * (m.x1 - m.x0);
  const Y = v => m.y0 - (v / top) * (m.y0 - m.y1);
  const id = 'clip' + (++clipId);
  let s = rejilla(m, ticks, Y);
  const n = Math.max(2, Math.min(6, Math.floor((m.x1 - m.x0) / 95)));
  for (let i = 0; i < n; i++) {
    const d = Math.round(d0 + ((d1 - d0) * i) / (n - 1));
    s += `<text x="${X(d)}" y="${m.y0 + 18}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${fEje(toISO(d))}</text>`;
  }
  if (meta) s += `<line class="meta" x1="${m.x0}" x2="${m.x1}" y1="${Y(meta.v)}" y2="${Y(meta.v)}"/><text class="dato" x="${m.x0 + 6}" y="${Y(meta.v) - 6}">${meta.nombre}</text>`;
  s += `<clipPath id="${id}"><rect x="${m.x0 - 6}" y="${m.y1 - 6}" width="${m.x1 - m.x0 + 14}" height="${m.y0 - m.y1 + 8}"/></clipPath><g clip-path="url(#${id})">`;
  for (const l of series) {
    s += `<path fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="${l.puntos.map((p, i) => `${i ? 'L' : 'M'}${X(toDay(p.fecha)).toFixed(1)},${Y(p.v).toFixed(1)}`).join('')}"/>`;
    const marcas = puntos ? l.puntos.filter(p => p.medido) : [];
    for (const p of marcas) s += `<circle cx="${X(toDay(p.fecha))}" cy="${Y(p.v)}" r="4.5" fill="${l.color}" stroke="#fff" stroke-width="2"/>`;
  }
  s += `</g><line class="cruz" y1="${m.y1}" y2="${m.y0}" style="display:none"/><rect class="capa" x="${m.x0}" y="${m.y1}" width="${m.x1 - m.x0}" height="${m.y0 - m.y1}" fill="transparent" tabindex="0" role="img" aria-label="${esc(titulo)}. Usa las flechas para recorrer las fechas."/>`;
  el.innerHTML = svg(m, titulo, s);
  const capa = $('.capa', el); const cruz = $('.cruz', el);
  const fechas = [...new Set(dias)].sort((a, b) => a - b); let idx = fechas.length - 1;
  const pinta = () => {
    const d = fechas[idx]; const x = X(d); const r = $('svg', el).getBoundingClientRect();
    cruz.setAttribute('x1', x); cruz.setAttribute('x2', x); cruz.style.display = '';
    const filas = series.map(l => { const p = l.puntos.find(q => toDay(q.fecha) === d); return p ? filaTip(f(p.v), l.nombre, l.color) : ''; }).join('');
    tip(`<small>${larga(toISO(d))}</small>${filas}${meta ? filaTip(f(meta.v), 'meta') : ''}`, r.left + x, r.top + m.y1 + 40);
  };
  const fuera = () => { cruz.style.display = 'none'; tip(); };
  capa.addEventListener('pointermove', e => {
    const d = d0 + ((e.clientX - $('svg', el).getBoundingClientRect().left - m.x0) / (m.x1 - m.x0)) * (d1 - d0);
    idx = fechas.reduce((a, x, i) => (Math.abs(x - d) < Math.abs(fechas[a] - d) ? i : a), 0); pinta();
  });
  capa.addEventListener('pointerleave', fuera); capa.addEventListener('blur', fuera); capa.addEventListener('focus', pinta);
  capa.addEventListener('keydown', e => {
    const paso = Math.max(1, Math.round(fechas.length / 40));
    if (e.key === 'ArrowRight') idx = Math.min(fechas.length - 1, idx + paso); else if (e.key === 'ArrowLeft') idx = Math.max(0, idx - paso); else return;
    e.preventDefault(); pinta();
  });
}
const leyenda = xs => `<div class="leyenda">${xs.map(x => `<span><i style="background:${x.color}"></i>${x.nombre}</span>`).join('')}</div>`;

/* ---------------- secciones ---------------- */
function pintaKpis() {
  const v = ultimo('vistas'); const h = ultimo('horas_largos'); const s = ultimo('suscriptores');
  const b = baseCanal(); const { metas } = est;
  const vs = [...est.canal].reverse().find(r => r.vistas && r.suscriptores != null);
  const med = r => (r ? `a ${larga(r.fecha)}` : 'Añade una medición del canal abajo');
  const barra = (val, max) => `<div class="medidor" role="img" aria-label="${dec((100 * val) / max)} % de la meta"><i style="width:${Math.min(100, (100 * val) / max)}%"></i></div>`;
  const vistasVideos = sum(est.videos.filter(x => x.plataforma !== 'tiktok'), 'vistas');
  $('#est-kpis').innerHTML = `
    <div class="card pink"><div class="big">${fmtN(v ? v.vistas : vistasVideos || null)}</div><div class="lbl">Vistas en YouTube</div><div class="sub">${v ? med(v) : 'suma de los vídeos con métricas'}</div></div>
    <div class="card violet"><div class="big">${h ? dec(h.horas_largos) + ' h' : '—'}</div><div class="lbl">Horas de vídeos largos</div>
      ${h ? barra(h.horas_largos, metas.horas) : ''}<div class="sub">${h ? `${dec((100 * h.horas_largos) / metas.horas)} % de ${fmtN(metas.horas)} h · ` : ''}${med(h)}</div></div>
    <div class="card violet"><div class="big">${s ? fmtN(s.suscriptores) : '—'}</div><div class="lbl">Suscriptores</div>
      ${s ? barra(s.suscriptores, metas.suscriptores) : ''}<div class="sub">${s ? `${dec((100 * s.suscriptores) / metas.suscriptores)} % de ${fmtN(metas.suscriptores)} · ` : ''}${med(s)}</div></div>
    <div class="card blue"><div class="big">${b ? dec(b.ritmo) + ' h' : '—'}</div><div class="lbl">Horas nuevas al día (largos)</div><div class="sub">${b ? `media del ${corta(b.desde)} al ${corta(b.fecha)}` : 'Hacen falta mediciones de horas'}</div></div>
    <div class="card green"><div class="big">${vs ? dec((1000 * vs.suscriptores) / vs.vistas) : '—'}</div><div class="lbl">Suscriptores por cada 1.000 vistas</div><div class="sub">desde el inicio del canal</div></div>`;
}

function pintaEvolucion() {
  const dias = est.canal.filter(r => r.vistas_dia != null);
  const el = $('#g-dias');
  $('#g-dias-sub').textContent = dias.length ? `Del ${corta(dias[0].fecha)} al ${larga(dias[dias.length - 1].fecha)}. Largos y Shorts.` : '';
  if (dias.length) {
    columnas(el, 'Vistas por día en YouTube', dias.map(r => ({ etiqueta: corta(r.fecha), valores: { v: r.vistas_dia },
      aria: `${larga(r.fecha)}: ${fmtN(r.vistas_dia)} vistas`, tip: `<small>${larga(r.fecha)}</small>${filaTip(fmtN(r.vistas_dia), 'vistas')}` })), [{ k: 'v', color: ACENTO }]);
  } else el.innerHTML = vacio('Aún no hay vistas diarias. Vienen en el ZIP de YouTube Studio (archivo «Totales»).');

  const k = $('#est-evol').value; let ac = null; const pts = [];
  for (const r of est.canal) {
    if (k === 'vistas') {
      if (r.vistas != null) ac = r.vistas; else if (r.vistas_dia != null) ac = (ac || 0) + r.vistas_dia; else continue;
      pts.push({ fecha: r.fecha, v: ac, medido: r.vistas != null });
    } else if (r[k] != null) pts.push({ fecha: r.fecha, v: r[k], medido: true });
  }
  const e2 = $('#g-evol');
  if (pts.length > 1) lineas(e2, EVOL[k].nombre, [{ nombre: EVOL[k].nombre.toLowerCase(), color: ACENTO, puntos: pts }], { f: EVOL[k].f, puntos: true });
  else e2.innerHTML = vacio(pts.length ? `Solo hay una medición (${EVOL[k].f(pts[0].v)}). Con dos o más se dibuja la evolución.` : 'Aún no hay mediciones de este dato.');
}

function pintaFormatos() {
  const nombres = { youtube: 'Largo', shorts: 'Short', tiktok: 'TikTok' };
  const grupos = [];
  for (const p of ['youtube', 'shorts', 'tiktok']) for (const s of ['popular', 'original']) {
    const xs = est.videos.filter(v => v.plataforma === p && v.serie === s);
    if (!xs.length) continue;
    const imp = xs.filter(x => x.impresiones && x.ctr != null); const ret = xs.filter(x => x.retencion != null && x.vistas);
    grupos.push({ n: `${nombres[p]} · ${s === 'original' ? 'Tico' : 'popular'}`, videos: xs.length, vistas: sum(xs, 'vistas'), horas: xs.some(x => x.horas != null) ? sum(xs, 'horas') : null,
      ret: ret.length ? ret.reduce((a, x) => a + x.retencion * x.vistas, 0) / sum(ret, 'vistas') : null,
      ctr: imp.length ? imp.reduce((a, x) => a + x.ctr * x.impresiones, 0) / sum(imp, 'impresiones') : null, subs: xs.some(x => x.suscriptores != null) ? sum(xs, 'suscriptores') : null });
  }
  const max = Math.max(1, ...grupos.map(g => g.vistas));
  $('#g-formatos').innerHTML = grupos.length ? `<div class="scroll"><table class="metricas"><thead><tr><th>Formato</th><th>Cuentos</th><th>Vistas</th><th>Horas</th><th>Retención</th><th>CTR</th><th>Subs</th></tr></thead><tbody>${grupos.map(g => `
    <tr><td>${g.n}<div class="mini"><i style="width:${(100 * g.vistas) / max}%"></i></div></td><td>${g.videos}</td><td>${fmtN(g.vistas)}</td><td>${dec(g.horas)}</td><td>${g.ret == null ? '—' : dec(g.ret) + ' %'}</td><td>${g.ctr == null ? '—' : dec(g.ctr, 2) + ' %'}</td><td>${fmtN(g.subs)}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">La barra compara las vistas. Retención ponderada por vistas y CTR por impresiones.</p>` : vacio('Aún no hay métricas de vídeos.');
}

function pintaPublicadas() {
  const el = $('#g-pubs'); const { toDay, toISO } = Proyeccion;
  const lunes = f => { const d = toDay(f); return d - ((d + 3) % 7); }; // day 0 (1-1-1970) was a Thursday
  const sem = {};
  for (const p of est.publicadas) { const l = lunes(p.fecha); (sem[l] = sem[l] || {})[p.plataforma] = (sem[l][p.plataforma] || 0) + 1; }
  const ks = Object.keys(sem).map(Number);
  if (!ks.length) { el.innerHTML = vacio('Aún no hay vídeos marcados como publicados.'); return; }
  const datos = [];
  for (let l = Math.max(Math.min(...ks), Math.max(...ks) - 7 * 25); l <= Math.max(...ks); l += 7) {
    const v = sem[l] || {}; const txt = Object.keys(PLATS).filter(k => v[k]);
    datos.push({ etiqueta: corta(toISO(l)), valores: v, aria: `Semana del ${larga(toISO(l))}: ${txt.map(k => `${v[k]} ${PLATS[k]}`).join(', ') || 'ninguno'}`,
      tip: `<small>Semana del ${larga(toISO(l))}</small>${txt.map(k => filaTip(v[k], PLATS[k], PLAT_COLOR[k])).join('') || 'Ninguno'}` });
  }
  const series = ['youtube', 'shorts', 'tiktok'].filter(k => datos.some(d => d.valores[k])).map(k => ({ k, nombre: PLATS[k], color: PLAT_COLOR[k] }));
  const div = document.createElement('div'); el.innerHTML = leyenda(series); el.append(div);
  columnas(div, 'Vídeos publicados por semana', datos, series);
}

function pintaTop() {
  const k = $('#est-top').value; const pl = $('#est-top-plat').value; const M = METRICAS[k];
  const xs = est.videos.filter(v => v[k] != null && v[k] > 0 && (!pl || v.plataforma === pl) && (!M.min || (v.vistas || 0) >= M.min) && (!M.minImp || (v.impresiones || 0) >= M.minImp))
    .sort((a, b) => b[k] - a[k]).slice(0, 10);
  const max = Math.max(...xs.map(x => x[k]), 0);
  $('#g-top').innerHTML = xs.length ? leyenda(Object.values(SERIE)) + xs.map(x => `
    <button type="button" class="hbar" data-cod="${esc(x.codigo)}" data-tip="${esc(`<small>${esc(x.codigo)} · ${esc(x.titulo)} · ${PLATS[x.plataforma]}</small>${Object.entries(METRICAS).filter(([m]) => x[m] != null).map(([m, d]) => filaTip(d.f(x[m]), d.nombre.toLowerCase())).join('')}`)}">
      <span class="nom"><b>${esc(x.codigo)}</b> ${esc(x.titulo)} <em>${x.plataforma === 'youtube' ? 'Largo' : PLATS[x.plataforma]}</em></span>
      <span class="pista"><i style="width:${(100 * x[k]) / max}%;background:${SERIE[x.serie].color}"></i></span><span class="val">${M.f(x[k])}</span></button>`).join('')
    + (M.min ? `<p class="hint">Solo vídeos con ${M.min} vistas o más.</p>` : M.minImp ? `<p class="hint">Solo vídeos con ${M.minImp} impresiones o más.</p>` : '')
    : vacio('No hay vídeos con este dato.');
}

function pintaDispersion() {
  const el = $('#g-disp');
  const xs = est.videos.filter(v => v.plataforma === 'youtube' && v.impresiones > 0 && v.retencion != null && v.vistas >= 20);
  if (xs.length < 3) { el.innerHTML = vacio('Hacen falta al menos 3 vídeos largos con impresiones y retención.'); return; }
  const div = document.createElement('div'); el.innerHTML = leyenda(Object.values(SERIE)); el.append(div);
  const m = marco(div, 330, 52, 20, 14, 46);
  const l0 = Math.floor(Math.log10(Math.min(...xs.map(x => x.impresiones)))); const l1 = Math.max(l0 + 1, Math.ceil(Math.log10(Math.max(...xs.map(x => x.impresiones)))));
  const ticks = escala(Math.max(...xs.map(x => x.retencion))); const top = ticks[ticks.length - 1];
  const X = v => m.x0 + ((Math.log10(v) - l0) / (l1 - l0)) * (m.x1 - m.x0); const Y = v => m.y0 - (v / top) * (m.y0 - m.y1);
  let s = rejilla(m, ticks, Y);
  for (let l = l0; l <= l1; l++) s += `<line class="grid" x1="${X(10 ** l)}" x2="${X(10 ** l)}" y1="${m.y1}" y2="${m.y0}"/><text x="${X(10 ** l)}" y="${m.y0 + 17}" text-anchor="${l === l1 ? 'end' : 'middle'}">${fmtN(10 ** l)}</text>`;
  s += `<text x="${(m.x0 + m.x1) / 2}" y="${m.h - 6}" text-anchor="middle">Impresiones (cada marca es 10 veces la anterior)</text>`;
  // Label the best-retained videos; skip labels that would collide.
  const cajas = xs.map(v => ({ a: X(v.impresiones) - 7, b: X(v.impresiones) + 7, c: Y(v.retencion) - 7, d: Y(v.retencion) + 7 })); const etiq = new Set([...xs].sort((a, b) => b.retencion - a.retencion).slice(0, 3));
  let textos = '';
  for (const v of xs) {
    const x = X(v.impresiones); const y = Y(v.retencion); const c = SERIE[v.serie].color;
    s += `<g class="hit" tabindex="0" role="img" data-cod="${esc(v.codigo)}" aria-label="${esc(`${v.titulo}: ${fmtN(v.impresiones)} impresiones, retención ${dec(v.retencion)} %`)}" data-tip="${esc(`<small>${esc(v.codigo)} · ${esc(v.titulo)}</small>${filaTip(dec(v.retencion) + ' %', 'retención')}${filaTip(fmtN(v.impresiones), 'impresiones')}${filaTip(fmtN(v.vistas), 'vistas')}`)}"><circle cx="${x}" cy="${y}" r="13" fill="transparent"/><circle cx="${x}" cy="${y}" r="5.5" fill="${c}" stroke="#fff" stroke-width="2"/></g>`;
    if (etiq.has(v)) {
      const t = v.titulo.length > 22 ? v.titulo.slice(0, 21) + '…' : v.titulo; const w = t.length * 6.6;
      const sitio = [[x + 10, y], [x - 10 - w, y], [x - w / 2, y - 16], [x - w / 2, y + 17], [x + 6, y + 15], [x + 6, y - 15]].map(([a, yy]) => ({ a, b: a + w, c: yy - 7, d: yy + 7 }))
        .find(q => q.a >= m.x0 && q.b <= m.x1 && q.c >= 0 && q.d <= m.y0 && !cajas.some(o => o.a < q.b && q.a < o.b && o.c < q.d && q.c < o.d));
      if (sitio) { cajas.push(sitio); textos += `<text class="dato" x="${sitio.a}" y="${sitio.c + 11}">${esc(t)}</text>`; }
    }
  }
  div.innerHTML = svg(m, 'Impresiones y retención de los vídeos largos', s + textos);
}

function pintaTiktok() {
  const dias = est.tiktok.filter(r => r.vistas_dia != null); const seg = est.tiktok.filter(r => r.seguidores != null);
  const vids = est.videos.filter(v => v.plataforma === 'tiktok' && v.vistas != null);
  if (!dias.length && !seg.length && !vids.length) {
    $('#tk-kpis').innerHTML = vacio('Aún no hay datos de TikTok. Usa el botón «Importar estadísticas de TikTok».');
    $('#panel-tk .grid2').hidden = true; return;
  }
  $('#panel-tk .grid2').hidden = false;
  const vistas = sum(vids, 'vistas'); const inter = sum(vids, 'me_gusta') + sum(vids, 'comentarios') + sum(vids, 'compartidos');
  const dato = (v, l, s) => `<div><div class="big">${v}</div><div class="lbl">${l}</div><div class="sub">${s}</div></div>`;
  const u = seg[seg.length - 1]; const aFecha = vids.length ? `a ${larga(vids.map(v => v.fecha).sort().pop())}` : 'falta el archivo «Contenido»';
  const semana = dias.slice(-7);
  $('#tk-kpis').innerHTML = dato(vids.length ? fmtN(vistas) : '—', 'Vistas de los cuentos', vids.length ? `${vids.length} cuentos · ${aFecha}` : aFecha)
    + dato(u ? fmtN(u.seguidores) : '—', 'Seguidores', u ? `a ${larga(u.fecha)}` : 'falta el archivo «Seguidores»')
    + dato(vistas ? `${dec((100 * inter) / vistas)} %` : '—', 'Interacción', 'me gusta, comentarios y compartidos por vista')
    + dato(semana.length ? fmtN(Math.round(sum(semana, 'vistas_dia') / semana.length)) : '—', 'Vistas al día', semana.length ? `media de los últimos ${semana.length} días con datos` : 'falta el archivo «Resumen»');
  if (dias.length) {
    columnas($('#g-tk-dias'), 'Vistas por día en TikTok', dias.slice(-90).map(r => ({ etiqueta: corta(r.fecha), valores: { v: r.vistas_dia }, aria: `${larga(r.fecha)}: ${fmtN(r.vistas_dia)} vistas`,
      tip: `<small>${larga(r.fecha)}</small>${filaTip(fmtN(r.vistas_dia), 'vistas')}${[['visitas_perfil', 'visitas al perfil'], ['me_gusta', 'me gusta'], ['comentarios', 'comentarios'], ['compartidos', 'compartidos']].filter(([k]) => r[k] != null).map(([k, l]) => filaTip(fmtN(r[k]), l)).join('')}` })), [{ k: 'v', color: PLAT_COLOR.tiktok }]);
  } else $('#g-tk-dias').innerHTML = vacio('Vienen en el archivo «Resumen» (Overview).');
  if (seg.length > 1) lineas($('#g-tk-seg'), 'Seguidores en TikTok', [{ nombre: 'seguidores', color: PLAT_COLOR.tiktok, puntos: seg.map(r => ({ fecha: r.fecha, v: r.seguidores })) }], { f: v => fmtN(v) });
  else $('#g-tk-seg').innerHTML = vacio('Vienen en el archivo «Seguidores» (Followers), con dos días o más.');
}

function pintaProyeccion() {
  const b = baseCanal(); const { metas } = est; const g = Number($('#est-crec').value) / 100;
  $('#est-crec-val').textContent = `+${Math.round(g * 100)} % al mes`;
  const cont = $('#g-proy');
  if (!b || b.subsPorHora == null) { cont.innerHTML = vacio('Para calcular proyecciones hacen falta horas de vídeos largos y suscriptores, con 5 días o más de historia del canal.'); return; }
  const o = { metaHoras: metas.horas, metaSubs: metas.suscriptores };
  const tuyo = Proyeccion.proyectar(b, g, o); const cero = Proyeccion.proyectar(b, 0, o);
  const fin = tuyo.fechaMonetizar ? Proyeccion.toDay(tuyo.fechaMonetizar) - b.fin + 60 : 1095;
  const dias = Math.max(365, Math.min(1095, fin));
  const nunca = 'más de 3 años';
  const titular = tuyo.fechaMonetizar ? `Creciendo un ${Math.round(g * 100)} % al mes, cumplirías los dos requisitos hacia <b>${mes(tuyo.fechaMonetizar)}</b>.`
    : g === 0 ? 'Al ritmo actual, sin crecer, <b>no se llega</b> a los dos requisitos en 3 años.' : `Creciendo un ${Math.round(g * 100)} % al mes, harían falta <b>${nunca}</b>.`;
  const series = [...(g > 0 ? [{ nombre: 'Ritmo actual, sin crecer', color: NEUTRO, p: cero }] : []), { nombre: g > 0 ? `Creciendo un ${Math.round(g * 100)} % al mes` : 'Ritmo actual, sin crecer', color: ACENTO, p: tuyo }];
  const corte = k => series.map(s => ({ nombre: s.nombre, color: s.color, puntos: s.p.puntos.slice(0, dias + 1).filter((_, i) => i % 7 === 0 || i === dias).map(p => ({ fecha: p.fecha, v: p[k] })) }));
  cont.innerHTML = `<p class="titular">${titular}</p>${leyenda(series)}<div class="grid2 sin"><div><h4>Horas de vídeos largos (últimos 365 días)</h4><div id="g-ph"></div></div><div><h4>Suscriptores</h4><div id="g-ps"></div></div></div>
    <div class="scroll"><table class="metricas"><thead><tr><th>Crecimiento al mes</th><th>${fmtN(metas.horas)} horas</th><th>${fmtN(metas.suscriptores)} suscriptores</th><th>Los dos requisitos</th></tr></thead><tbody>${[0, 10, 20, 30, 50].map(x => {
      const p = Proyeccion.proyectar(b, x / 100, o); const c = f => (f ? mes(f) : x ? nunca : 'no se llega');
      return `<tr class="${x === Math.round(g * 100) ? 'sel' : ''}"><td>${x ? `+${x} %` : 'Sin crecer'}</td><td>${c(p.fechaHoras)}</td><td>${c(p.fechaSubs)}</td><td><b>${c(p.fechaMonetizar)}</b></td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="hint">Son escenarios, no predicciones. Parten de ${dec(b.horas)} h y ${fmtN(b.suscriptores)} suscriptores (${larga(b.fecha)}), con ${dec(b.ritmo)} h nuevas al día y ${dec(b.subsPorHora, 2)} suscriptores por hora vista.${b.mediciones < 4 ? ` Se apoyan en solo ${b.mediciones === 1 ? 'una medición' : b.mediciones + ' mediciones'}: añade una cada semana para que sean más fiables.` : ''}
    Metas de YouTube para solicitudes desde el 1 de febrero de 2027; se cambian en Ajustes con <code>meta_horas</code> y <code>meta_suscriptores</code>.</p>`;
  const op = (meta, f) => ({ f, meta, yMax: meta.v * 1.15, fEje: mes });
  lineas($('#g-ph'), 'Proyección de horas de vídeos largos', corte('horas'), op({ v: metas.horas, nombre: `Meta: ${fmtN(metas.horas)} h` }, v => `${fmtN(Math.round(v))} h`));
  lineas($('#g-ps'), 'Proyección de suscriptores', corte('suscriptores'), op({ v: metas.suscriptores, nombre: `Meta: ${fmtN(metas.suscriptores)}` }, v => fmtN(Math.round(v))));
}

function pintaCanal() {
  const n = v => (v == null ? '—' : dec(v, 2));
  $('#canal-filas').innerHTML = [...est.canal].reverse().map(r => `<tr><td>${larga(r.fecha)}</td><td>${n(r.vistas_dia)}</td><td>${n(r.vistas)}</td><td>${n(r.horas_largos)}</td><td>${n(r.horas)}</td><td>${n(r.suscriptores)}</td><td>${n(r.impresiones)}</td><td>${n(r.ctr)}</td>
    <td><button type="button" class="small danger" data-delcanal="${r.fecha}" aria-label="Borrar los datos del ${larga(r.fecha)}">✕</button></td></tr>`).join('');
}

function pintaEstadisticas() {
  if (!est || !$('#view-estadisticas').classList.contains('active')) return;
  $('#btn-dic').hidden = est.canal.length > 0;
  tip(); pintaTiktok(); pintaKpis(); pintaEvolucion(); pintaFormatos(); pintaPublicadas(); pintaTop(); pintaDispersion(); pintaProyeccion(); pintaCanal();
}

function preparaEstadisticas() {
  estListo = true;
  const vista = $('#view-estadisticas');
  $('#est-evol').innerHTML = Object.entries(EVOL).map(([k, v]) => `<option value="${k}">${v.nombre}</option>`).join('');
  $('#est-top').innerHTML = Object.entries(METRICAS).map(([k, v]) => `<option value="${k}">${v.nombre}</option>`).join('');
  $('#canal-fecha').value = hoyISO();
  $('#est-evol').addEventListener('change', pintaEvolucion);
  $('#est-top').addEventListener('change', pintaTop); $('#est-top-plat').addEventListener('change', pintaTop);
  $('#est-crec').addEventListener('input', pintaProyeccion);
  const deTip = e => e.target.closest?.('[data-tip]');
  vista.addEventListener('pointermove', e => { const t = deTip(e); if (t) tip(t.dataset.tip, e.clientX, e.clientY); else if (!e.target.closest('.capa')) tip(); });
  vista.addEventListener('pointerleave', () => tip());
  vista.addEventListener('focusin', e => { const t = deTip(e); if (t) { const r = t.getBoundingClientRect(); tip(t.dataset.tip, r.left + r.width / 2, r.top + 20); } });
  vista.addEventListener('focusout', () => tip());
  let h; let ancho = innerWidth;
  addEventListener('resize', () => { if (innerWidth === ancho) return; ancho = innerWidth; clearTimeout(h); h = setTimeout(pintaEstadisticas, 150); });
  $('#detalle').addEventListener('close', () => { if (vista.classList.contains('active')) loadEstadisticas(); });
  $('#btn-yt').addEventListener('click', () => $('#yt-file').click());
  $('#btn-tk').addEventListener('click', () => $('#tk-file').click()); $('#tk-file').addEventListener('change', importaArchivos);
  $('#btn-yt-todas').addEventListener('click', () => $('#yt-todas').click());
  $('#yt-file').addEventListener('change', importaArchivos); $('#yt-todas').addEventListener('change', importaArchivos);
  $('#btn-dic').addEventListener('click', async () => {
    try { await api('/cargar-diciembre', { method: 'POST' }); await loadEstadisticas(); toast('Datos de diciembre cargados'); } catch (e) { toast(e.message, true); }
  });
  $('#f-canal').addEventListener('submit', async e => {
    e.preventDefault();
    const body = {};
    for (const el of e.target.elements) if (el.name && el.value !== '') body[el.name] = el.value;
    try {
      await api('/canal', { method: 'POST', body });
      e.target.reset(); $('#canal-fecha').value = hoyISO();
      await loadEstadisticas(); toast('Medición del canal guardada');
    } catch (err) { toast(err.message, true); }
  });
  $('#canal-filas').addEventListener('click', async e => {
    const f = e.target.dataset.delcanal;
    if (!f || !confirm(`¿Borrar los datos del canal del ${larga(f)}?`)) return;
    try { await api('/canal/' + f, { method: 'DELETE' }); await loadEstadisticas(); toast('Medición borrada'); } catch (err) { toast(err.message, true); }
  });
}

async function importaArchivos(e) {
  const files = [...e.target.files]; const res = $('#yt-res'); const botones = [$('#btn-yt'), $('#btn-tk'), $('#btn-yt-todas')];
  if (!files.length) return;
  botones.forEach(b => (b.disabled = true)); res.textContent = files.length > 1 ? `Importando ${files.length} archivos…` : 'Importando…';
  try {
    const archivos = await Promise.all(files.map(f => new Promise((ok, mal) => {
      const r = new FileReader();
      r.onload = () => ok({ nombre: f.name, fecha: new Date(f.lastModified).toISOString().slice(0, 10), base64: r.result.split(',')[1] || '' });
      r.onerror = () => mal(new Error('No se pudo leer ' + f.name)); r.readAsDataURL(f);
    })));
    const { exportaciones: xs } = await api('/importar-estadisticas', { method: 'POST', body: { archivos } });
    await loadEstadisticas();
    const bien = xs.filter(x => !x.error); const varias = xs.length > 1;
    const linea = r => (r.error ? `<b>No importado.</b> ${esc(r.error)}`
      : `<b>${r.plataforma === 'tiktok' ? 'TikTok' : 'YouTube'}.</b> Datos hasta el ${larga(r.fecha)}: ${[r.videos ? `${r.emparejados} de ${r.videos} vídeos` : '', r.dias ? `vistas de ${r.dias} días` : ''].filter(Boolean).join(' y ')}.`
        + (r.aviso ? `<br><b>Aviso:</b> ${esc(r.aviso)}` : '')
        + (r.errores.length ? `<br><b>Aviso:</b> ${r.errores.map(esc).join('; ')}` : '')
        + (r.sinCuento.length ? `<details><summary>${r.sinCuento.length} vídeos sin cuento en el panel${r.plataforma === 'tiktok' ? '' : ' (sí cuentan en los totales)'}</summary>${r.sinCuento.map(esc).join('<br>')}${r.plataforma === 'tiktok' ? '<br><i>Para reconocer uno, pega su enlace en la publicación de TikTok del cuento y vuelve a importar.</i>' : ''}</details>` : ''));
    res.innerHTML = varias ? `<b>${bien.length} de ${xs.length} exportaciones importadas</b><ul>${xs.map(x => `<li><small>${esc(x.nombre)}</small><br>${linea(x)}</li>`).join('')}</ul>` : linea(xs[0]);
    if (bien.length) toast(varias ? `${bien.length} exportaciones importadas` : 'Estadísticas importadas'); else toast('No se pudo importar', true);
  } catch (err) { res.textContent = err.message; toast('No se pudo importar', true); }
  botones.forEach(b => (b.disabled = false)); e.target.value = '';
}

async function loadEstadisticas() {
  if (!estListo) preparaEstadisticas();
  try { est = await api('/estadisticas'); pintaEstadisticas(); } catch (e) { toast(e.message, true); }
}
