'use strict';
// Lee la exportación de YouTube Studio (ZIP o CSV) y la convierte al formato de importación del dashboard.
const zlib = require('zlib');
const { ValidationError } = require('./repo');

const MAX = 50 * 1024 * 1024;

function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new ValidationError('El ZIP está dañado o incompleto.');
  const out = [];
  let p = buf.readUInt32LE(e + 16);
  for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new ValidationError('El ZIP está dañado o incompleto.');
    const metodo = buf.readUInt16LE(p + 10); const tam = buf.readUInt32LE(p + 20);
    const ln = buf.readUInt16LE(p + 28); const lx = buf.readUInt16LE(p + 30); const lc = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42); const nombre = buf.toString('utf8', p + 46, p + 46 + ln);
    p += 46 + ln + lx + lc;
    if (!/\.csv$/i.test(nombre)) continue;
    const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const datos = buf.subarray(ini, ini + tam);
    if (metodo !== 0 && metodo !== 8) throw new ValidationError('El ZIP usa una compresión que no se puede leer.');
    out.push({ nombre, datos: metodo === 8 ? zlib.inflateRawSync(datos, { maxOutputLength: MAX }) : datos });
  }
  return out;
}

function parseCSV(txt) {
  txt = txt.replace(/^\uFEFF/, '');
  const cab = txt.split(/\r?\n/, 1)[0];
  const sep = [',', ';', '\t'].sort((a, b) => cab.split(b).length - cab.split(a).length)[0];
  const filas = []; let fila = []; let c = ''; let q = false;
  for (let i = 0; i < txt.length; i++) {
    const x = txt[i];
    if (q) { if (x === '"') { if (txt[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; }
    else if (x === '"') q = true;
    else if (x === sep) { fila.push(c); c = ''; }
    else if (x === '\n') { fila.push(c.replace(/\r$/, '')); filas.push(fila); fila = []; c = ''; }
    else c += x;
  }
  if (c || fila.length) { fila.push(c); filas.push(fila); }
  return filas.filter(f => f.some(v => v.trim()));
}

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();

// 1234 · 1234.5 · 1234,5 · 1.234,5 · 1,234.5 (con un solo separador, es el decimal)
function num(s) {
  let t = String(s ?? '').replace(/[%\s\u00a0]/g, '');
  if (!t) return null;
  const c = t.lastIndexOf(','); const p = t.lastIndexOf('.');
  if (c > -1 && p > -1) t = c > p ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else t = t.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const MESES = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
function fecha(s) {
  s = String(s || '').trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/); if (iso) return iso[1];
  const n = norm(s).replace(/\bde\b/g, ' ');
  const m = n.match(/([a-z]{3})[a-z]*/); const nums = n.match(/\d+/g) || [];
  if (!m || !MESES[m[1]] || nums.length < 2) return null;
  return `${nums[1]}-${String(MESES[m[1]]).padStart(2, '0')}-${nums[0].padStart(2, '0')}`;
}
function segundos(s) {
  s = String(s || '').trim();
  return s.includes(':') ? s.split(':').reduce((a, x) => a * 60 + Number(x), 0) : num(s);
}

// Cabeceras en español o inglés.
const COLS = {
  id: /^(contenido|content|video)$/, titulo: /titulo|title/, publicado: /publicacion|publish/, dur: /^(duracion|duration)/,
  vistas: /^(visualizaciones|vistas|views)$/, horas: /tiempo de visualizacion|watch time/, subs: /^(suscriptores|subscribers)$/,
  imp: /^(impresiones|impressions|thumbnail impressions)( de l[ao]s? miniaturas?)?$/, ctr: /porcentaje de clics|click through/, fecha: /^(fecha|date)$/,
};
function columnas(cab) {
  const out = {};
  cab.map(norm).forEach((h, i) => { for (const [k, re] of Object.entries(COLS)) if (out[k] === undefined && re.test(h)) { out[k] = i; break; } });
  return out;
}

function buscador(cuentos) {
  const lista = cuentos.map(c => ({ c, t: norm(c.titulo) })).sort((a, b) => b.t.length - a.t.length);
  return v => {
    const porUrl = cuentos.find(c => c.publicaciones.some(p => p.url && v.id && p.url.includes(v.id)));
    if (porUrl) return porUrl;
    const t = ` ${norm(v.titulo)} `;
    const hit = lista.find(x => x.t && t.includes(` ${x.t} `));
    if (hit) return hit.c;
    // Título distinto en YouTube: comparar con el título guardado de la publicación.
    const ini = t.trim().slice(0, 28);
    return ini.length < 12 ? undefined : cuentos.find(c => c.publicaciones.some(p => p.titulo && norm(p.titulo).startsWith(ini)));
  };
}
function plataforma(v, c) {
  if (/#shorts?\b/i.test(v.titulo)) return 'shorts';
  const corto = c && segundos(c.dur_corto); const largo = c && segundos(c.dur_youtube);
  if (v.dur && corto && largo) return Math.abs(v.dur - corto) < Math.abs(v.dur - largo) ? 'shorts' : 'youtube';
  return v.dur && v.dur <= 180 ? 'shorts' : 'youtube';
}

const suma = (xs, k) => (xs.some(x => x[k] != null) ? xs.reduce((a, x) => a + (x[k] || 0), 0) : null);
const red = (n, d) => (n == null ? null : Number(n.toFixed(d)));
const sinNulos = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));

const esZip = a => a.datos.length > 3 && a.datos.readUInt32LE(0) === 0x04034b50;

// Lee los archivos de UNA exportación. archivos: [{ nombre, datos: Buffer, fecha? }]
function leer(archivos) {
  const csvs = [];
  let nombreFecha = null; let archivoFecha = null;
  for (const a of archivos) {
    const fs = String(a.nombre).match(/\d{4}-\d{2}-\d{2}/g); if (fs) nombreFecha = fs[fs.length - 1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(a.fecha || '')) archivoFecha = a.fecha;
    if (/\.xlsx?$/i.test(a.nombre)) throw new ValidationError('Es un Excel. En YouTube Studio elige «Valores separados por comas (.csv)».');
    if (esZip(a)) csvs.push(...unzip(a.datos));
    else csvs.push(a);
  }
  let tabla = null; let dias = null;
  for (const a of csvs) {
    const f = parseCSV(a.datos.toString('utf8'));
    if (f.length < 2) continue;
    const c = columnas(f[0]);
    if (c.titulo !== undefined && c.fecha === undefined && c.vistas !== undefined) tabla = { f: f.slice(1), c };
    else if (c.fecha !== undefined && c.vistas !== undefined && c.titulo === undefined) dias = { f: f.slice(1), c };
  }
  if (!tabla && !dias) throw new ValidationError('No encuentro estadísticas de vídeos en el archivo. Usa el ZIP que descarga YouTube Studio en Modo avanzado → pestaña Contenido.');

  const canal = [];
  if (dias) for (const r of dias.f) {
    const d = fecha(r[dias.c.fecha]); const v = num(r[dias.c.vistas]);
    if (d && v != null) canal.push({ fecha: d, vistas_dia: v });
  }
  canal.sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  const inicio = canal.length ? canal[0].fecha : null; // primer día del periodo exportado
  while (canal.length && !canal[0].vistas_dia) canal.shift(); // los días antes de estrenar el canal no cuentan
  const dia = (canal.length && canal[canal.length - 1].fecha) || nombreFecha || archivoFecha || new Date().toISOString().slice(0, 10);
  return { tabla, canal, dia, inicio };
}

// Guarda una exportación ya leída. Si no cubre todo el canal, solo aprovecha las vistas diarias.
function aplicar(repo, { tabla, canal, dia, inicio }) {
  const guardado = repo.estadisticas().canal;
  const previas = new Map(guardado.map(r => [r.fecha, r.vistas_dia]));
  for (const r of canal) r.vistas_dia = Math.max(r.vistas_dia, previas.get(r.fecha) || 0); // el último día de una exportación puede estar a medias
  const nDias = canal.length; let aviso = null;
  const cuentos = []; const sinCuento = []; let nVideos = 0;
  if (tabla) {
    const g = (r, k) => (tabla.c[k] === undefined ? '' : r[tabla.c[k]]);
    const filas = tabla.f.map(r => ({ id: String(g(r, 'id')).trim(), titulo: String(g(r, 'titulo') || '').trim(), pub: fecha(g(r, 'publicado')), dur: segundos(g(r, 'dur')),
      vistas: num(g(r, 'vistas')), horas: num(g(r, 'horas')), subs: num(g(r, 'subs')), imp: num(g(r, 'imp')), ctr: num(g(r, 'ctr')) }));
    const total = filas.find(v => !v.titulo && /^total/i.test(v.id));
    const videos = filas.filter(v => v.titulo); nVideos = videos.length;
    const buscar = buscador(repo.exportar().cuentos); const grupos = new Map();
    for (const v of videos) {
      const c = buscar(v); v.plat = plataforma(v, c);
      if (!c) { sinCuento.push(v.titulo); continue; }
      const k = `${c.codigo}|${v.plat}`;
      if (!grupos.has(k)) grupos.set(k, { c, plat: v.plat, xs: [] });
      grupos.get(k).xs.push(v);
    }
    for (const { c, plat, xs } of grupos.values()) {
      const vistas = suma(xs, 'vistas'); const horas = suma(xs, 'horas'); const imp = suma(xs, 'imp');
      const posibles = xs.reduce((a, x) => a + (x.vistas || 0) * (x.dur || 0), 0);
      const previa = c.publicaciones.find(p => p.plataforma === plat) || {};
      cuentos.push({ codigo: c.codigo, publicaciones: [sinNulos({ plataforma: plat, estado: 'publicado',
        fecha_publicada: previa.fecha_publicada || xs.map(x => x.pub).filter(Boolean).sort()[0] || dia,
        metricas: [sinNulos({ fecha: dia, vistas, horas: red(horas, 3), impresiones: imp, suscriptores: xs.some(x => x.subs < 0) ? Math.max(0, suma(xs, 'subs')) : suma(xs, 'subs'),
          ctr: imp ? red(xs.reduce((a, x) => a + (x.imp || 0) * (x.ctr || 0), 0) / imp, 2) : null,
          retencion: posibles && horas != null ? red((100 * horas * 3600) / posibles, 1) : null,
          notas: xs.length > 1 ? `Suma de ${xs.length} versiones subidas a YouTube.` : null })] })] });
    }
    const t = total || { vistas: suma(videos, 'vistas'), horas: suma(videos, 'horas'), subs: suma(videos, 'subs'), imp: suma(videos, 'imp') };
    // Los totales deben ser desde el inicio del canal: si bajan respecto a una medición anterior, el periodo es más corto.
    const antes = guardado.filter(r => r.fecha <= dia && r.vistas != null).pop();
    const estreno = videos.map(v => v.pub).filter(Boolean).sort()[0];
    let motivo = null;
    if (inicio && estreno && estreno < inicio) motivo = `El periodo empieza el ${inicio} y hay vídeos publicados desde el ${estreno}`;
    // Un 2 % de margen: YouTube a veces descuenta vistas no válidas.
    else if (antes && t.vistas != null && t.vistas < antes.vistas * 0.98) motivo = `Suma ${t.vistas} vistas y el ${antes.fecha} ya había ${antes.vistas}`;
    if (motivo) {
      const consejo = 'no cubre todo el canal. En YouTube Studio elige el periodo «Desde el principio» y vuelve a exportar.';
      if (!nDias) throw new ValidationError(`${motivo}: ${consejo} No se ha cambiado nada.`);
      aviso = `${motivo}: ${consejo} Solo se han guardado las vistas diarias.`;
      const r = repo.importar({ canal, cuentos: [] });
      return { fecha: dia, videos: 0, emparejados: 0, dias: nDias, sinCuento: [], aviso, errores: r.errores };
    }
    const largos = videos.filter(v => v.plat === 'youtube');
    const med = sinNulos({ fecha: dia, vistas: t.vistas, horas: red(t.horas, 1), horas_largos: red(suma(largos, 'horas'), 1), suscriptores: t.subs == null ? null : Math.max(0, t.subs), impresiones: t.imp, ctr: t.ctr });
    const ultimo = canal.find(r => r.fecha === dia);
    if (ultimo) Object.assign(ultimo, med); else canal.push(med);
  }
  const res = repo.importar({ canal, cuentos });
  return { fecha: dia, videos: nVideos, emparejados: nVideos - sinCuento.length, dias: nDias, sinCuento, aviso, errores: res.errores };
}

const importarYoutube = (repo, archivos) => aplicar(repo, leer(archivos));

// Reparte los archivos en exportaciones: cada ZIP es una; los CSV sueltos se juntan por el «(1)», «(2)»… del nombre.
function separar(archivos) {
  const grupos = new Map();
  archivos.forEach((a, i) => {
    const m = String(a.nombre).match(/\((\d+)\)\.csv$/i);
    const k = esZip(a) ? `zip${i}` : /\.csv$/i.test(a.nombre) ? `csv${m ? m[1] : ''}` : `otro${i}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(a);
  });
  return [...grupos.values()];
}

/** Importa una o varias exportaciones, de la más antigua a la más reciente. Si una falla, sigue con las demás. */
function importarVarias(repo, archivos) {
  const leidas = separar(archivos).map(g => {
    const nombre = g.map(a => a.nombre).join(' + ');
    try { return { nombre, datos: leer(g) }; } catch (e) {
      if (!(e instanceof ValidationError) && !(e instanceof RangeError) && !String(e.code).startsWith('Z_')) throw e;
      return { nombre, error: e instanceof ValidationError ? e.message : 'El archivo está dañado o incompleto.' };
    }
  });
  leidas.sort((a, b) => (a.datos ? a.datos.dia : '9') < (b.datos ? b.datos.dia : '9') ? -1 : 1);
  return { exportaciones: leidas.map(({ nombre, datos, error }) => {
    if (error) return { nombre, error };
    try { return { nombre, ...aplicar(repo, datos) }; } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      return { nombre, error: e.message };
    }
  }) };
}

module.exports = { importarYoutube, importarVarias, parseCSV, num, fecha };
