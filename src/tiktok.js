'use strict';
// Lee la exportación de TikTok Studio (CSV, Excel o ZIP): Content (vídeos), Overview (días) y Followers (seguidores).
const { ValidationError } = require('./repo');
const { unzip, esZip, parseCSV, norm, num, fecha, suma, sinNulos } = require('./youtube');

// Cabeceras en inglés o español, sin acentos. El orden importa: gana la primera que encaja.
const COLS = {
  fecha: /^(date|fecha|dia)$/,
  enlace: /(link|enlace|url)/,
  publicado: /(post(ed)? (time|date)|publish|publicacion|publicado)/,
  titulo: /(title|titulo|caption|descripcion)/,
  perfil: /(profile views|perfil)/,
  gusta: /(likes|me gusta)/,
  coment: /(comments|comentarios)/,
  comp: /(shares|compartid|veces compartido)/,
  nuevos: /^(new followers|nuevos seguidores)$/,
  seguidores: /^(total )?(followers|seguidores)( totales)?$/,
  vistas: /^(total |video )*(views|plays)$|^(total de |numero de )?(visualizaciones|reproducciones|vistas|visitas)( (totales|de(l| los)? videos?))*$/,
};
function columnas(cab) {
  const out = {};
  cab.map(norm).forEach((h, i) => { for (const [k, re] of Object.entries(COLS)) if (re.test(h)) { if (out[k] === undefined) out[k] = i; break; } });
  return out;
}
function tipo(c) {
  if (c.enlace !== undefined && c.vistas !== undefined) return 'videos';
  if (c.fecha !== undefined && c.vistas !== undefined && (c.perfil !== undefined || c.gusta !== undefined)) return 'dias';
  if (c.fecha !== undefined && c.seguidores !== undefined) return 'seguidores';
  return null;
}

// Primera hoja de un Excel, como filas de texto.
function parseXLSX(buf) {
  const des = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
  const textos = x => [...x.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => des(m[1])).join('');
  const f = unzip(buf, /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/i);
  const comp = f.find(a => /sharedStrings/i.test(a.nombre));
  const hoja = f.filter(a => /sheet\d+\.xml$/i.test(a.nombre)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'en', { numeric: true }))[0];
  if (!hoja) return [];
  const ss = comp ? [...comp.datos.toString('utf8').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => textos(m[1])) : [];
  return [...hoja.datos.toString('utf8').matchAll(/<(?:\w+:)?row[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)].map(r => {
    const fila = [];
    for (const m of r[1].matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const at = m[1] || ''; const ref = (at.match(/\br="([A-Z]+)/) || [])[1];
      const col = ref ? [...ref].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : fila.length;
      const v = ((m[2] || '').match(/<(?:\w+:)?v[^>]*>([^<]*)</) || [])[1];
      fila[col] = /\bt="s"/.test(at) ? ss[Number(v)] || '' : /\bt="inlineStr"/.test(at) ? textos(m[2] || '') : des(v || '');
    }
    return Array.from(fila, x => x ?? '');
  });
}

/** Tablas de TikTok que hay en un archivo; [] si no es de TikTok. */
function tablas(a) {
  let filas;
  if (esZip(a)) {
    const dentro = unzip(a.datos, /\.(csv|xlsx)$|^xl\/workbook\.xml$/i);
    if (dentro.some(x => x.nombre === 'xl/workbook.xml')) filas = [parseXLSX(a.datos)];
    else return dentro.flatMap(x => tablas({ ...x, fecha: a.fecha }));
  } else filas = [parseCSV(a.datos.toString('utf8'))];
  return filas.filter(f => f.length).map(f => ({ c: columnas(f[0]), f: f.slice(1), fecha: a.fecha }))
    .map(t => ({ ...t, tipo: tipo(t.c) })).filter(t => t.tipo);
}

const MES = 'jan|ene|feb|mar|apr|abr|may|jun|jul|aug|ago|sep|oct|nov|dec|dic';
// TikTok escribe «December 19», «19 de diciembre», «2026-12-19», «12/19/2026» o el número de serie de Excel. Sin año: la última vez que pasó.
function fechaTk(s, hasta) {
  const t = String(s || '').trim();
  if (/^\d{5}(\.\d+)?$/.test(t)) return new Date((Math.floor(Number(t)) - 25569) * 86400000).toISOString().slice(0, 10);
  const b = t.match(/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})/);
  if (b) {
    const p = n => String(n).padStart(2, '0');
    if (b[1].length === 4) return `${b[1]}-${p(b[2])}-${p(b[3])}`;
    if (b[3].length !== 4) return null;
    const [d, m] = Number(b[1]) > 12 ? [b[1], b[2]] : Number(b[2]) > 12 ? [b[2], b[1]] : [b[1], b[2]]; // ambigua: día/mes
    return `${b[3]}-${p(m)}-${p(d)}`;
  }
  if (/\d{4}/.test(t)) return fecha(t);
  const n = norm(t); const m = n.match(new RegExp(`\\b(${MES})`)); const d = n.match(/\d{1,2}/);
  if (!m || !d) return null;
  const y = Number(hasta.slice(0, 4)); const f = fecha(`${m[1]} ${d[0]} ${y}`);
  return f > hasta ? fecha(`${m[1]} ${d[0]} ${y - 1}`) : f;
}

function leerTiktok(ts, nombres = []) {
  const hoy = new Date(Date.now() + 86400000).toISOString().slice(0, 10); // margen por la zona horaria
  const enNombre = nombres.flatMap(n => String(n).match(/\d{4}-\d{2}-\d{2}/g) || []).sort().pop();
  const descarga = ts.map(t => t.fecha).filter(f => /^\d{4}-\d{2}-\d{2}$/.test(f || '')).sort().pop() || enNombre || new Date().toISOString().slice(0, 10);
  const hasta = descarga > hoy ? hoy : descarga;
  const dias = new Map(); const videos = new Map();
  for (const { c, f, tipo: tp } of ts) for (const r of f) {
    const g = k => (c[k] === undefined ? null : r[c[k]]);
    if (tp === 'videos') {
      const url = String(g('enlace') || '').trim(); const titulo = String(g('titulo') || '').trim();
      if (!url && !titulo) continue;
      const v = { id: (url.match(/video\/(\d+)/) || [])[1] || url, url, titulo, pub: fechaTk(g('publicado'), hasta), vistas: num(g('vistas')), me_gusta: num(g('gusta')), comentarios: num(g('coment')), compartidos: num(g('comp')), suscriptores: num(g('nuevos')) };
      const k = v.id || titulo; const ya = videos.get(k);
      if (!ya || (v.vistas || 0) >= (ya.vistas || 0)) videos.set(k, v);
    } else {
      const d = fechaTk(g('fecha'), hasta); if (!d) continue;
      const x = dias.get(d) || { fecha: d };
      Object.assign(x, sinNulos(tp === 'dias' ? { vistas_dia: num(g('vistas')), visitas_perfil: num(g('perfil')), me_gusta: num(g('gusta')), comentarios: num(g('coment')), compartidos: num(g('comp')) } : { seguidores: num(g('seguidores')) }));
      dias.set(d, x);
    }
  }
  if (!videos.size && !dias.size) throw new ValidationError('El archivo de TikTok no tiene datos en ese periodo.');
  const canal = [...dias.values()].filter(d => Object.keys(d).length > 1).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  // Los totales por vídeo son los del día de la descarga.
  return { videos: [...videos.values()], canal, dia: videos.size || !canal.length ? hasta : canal[canal.length - 1].fecha };
}

// En TikTok el «título» es la descripción: se empareja por enlace, por la descripción guardada en el panel o por el nombre del cuento.
function buscador(cuentos) {
  const pubs = cuentos.map(c => ({ c, p: c.publicaciones.find(x => x.plataforma === 'tiktok') || {} }));
  const nombres = cuentos.map(c => ({ c, t: norm(c.titulo) })).filter(x => x.t).sort((a, b) => b.t.length - a.t.length);
  return v => {
    const url = v.id && pubs.find(x => x.p.url && x.p.url.includes(v.id));
    if (url) return url.c;
    const t = norm(v.titulo);
    const parecido = pubs.map(({ c, p }) => {
      const d = norm(p.descripcion); let n = 0;
      while (n < d.length && n < t.length && d[n] === t[n]) n++;
      return { c, n };
    }).sort((a, b) => b.n - a.n);
    if (parecido.length && parecido[0].n >= 20 && parecido[0].n > (parecido[1] ? parecido[1].n : 0)) return parecido[0].c;
    const hit = nombres.find(x => ` ${t} `.includes(` ${x.t} `));
    return hit && hit.c;
  };
}

function aplicarTiktok(repo, { videos, canal, dia }) {
  const previos = new Map(repo.estadisticas().tiktok.map(r => [r.fecha, r]));
  for (const r of canal) for (const k of ['vistas_dia', 'visitas_perfil', 'me_gusta', 'comentarios', 'compartidos']) { // el último día puede estar a medias
    const antes = previos.get(r.fecha);
    if (r[k] != null && antes && antes[k] > r[k]) r[k] = antes[k];
  }
  const buscar = buscador(repo.exportar().cuentos); const grupos = new Map(); const sinCuento = [];
  for (const v of videos) {
    const c = buscar(v);
    if (!c) { sinCuento.push(v.titulo || v.url); continue; }
    if (!grupos.has(c.codigo)) grupos.set(c.codigo, { c, xs: [] });
    grupos.get(c.codigo).xs.push(v);
  }
  const cuentos = [...grupos.values()].map(({ c, xs }) => {
    const previa = c.publicaciones.find(p => p.plataforma === 'tiktok') || {};
    const m = { fecha: dia };
    for (const k of ['vistas', 'me_gusta', 'comentarios', 'compartidos', 'suscriptores']) { const s = suma(xs, k); m[k] = s == null ? null : Math.max(0, s); }
    if (xs.length > 1) m.notas = `Suma de ${xs.length} vídeos de TikTok.`;
    const conDatos = Object.keys(sinNulos(m)).length > 1;
    return { codigo: c.codigo, publicaciones: [sinNulos({ plataforma: 'tiktok', estado: 'publicado',
      fecha_publicada: previa.fecha_publicada || xs.map(x => x.pub).filter(Boolean).sort()[0] || dia,
      url: previa.url ? null : xs[0].url || null, metricas: conDatos ? [sinNulos(m)] : [] })] };
  });
  const res = repo.importar({ canal_tiktok: canal, cuentos });
  return { plataforma: 'tiktok', fecha: dia, videos: videos.length, emparejados: videos.length - sinCuento.length, dias: canal.length, sinCuento, aviso: null, errores: res.errores };
}

module.exports = { tablas, leerTiktok, aplicarTiktok, fechaTk };
