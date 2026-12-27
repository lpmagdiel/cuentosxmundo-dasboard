'use strict';
// Importa una o varias exportaciones de YouTube Studio y TikTok Studio, reconociendo de cuál es cada archivo.
const { ValidationError } = require('./repo');
const youtube = require('./youtube');
const tiktok = require('./tiktok');

const danado = e => e instanceof RangeError || String(e.code).startsWith('Z_');

// Cada ZIP es una exportación; los archivos sueltos se juntan por plataforma y por el «(1)», «(2)»… del nombre.
function separar(archivos) {
  const grupos = new Map(); const sueltos = [];
  const pon = (k, plataforma, a, ts = []) => {
    if (!grupos.has(k)) grupos.set(k, { plataforma, archivos: [], ts: [] });
    grupos.get(k).archivos.push(a); grupos.get(k).ts.push(...ts);
  };
  archivos.forEach((a, i) => {
    let ts = [];
    try { ts = tiktok.tablas(a); } catch (e) { if (!(e instanceof ValidationError) && !danado(e)) throw e; } // si está dañado, lo avisa el lector de YouTube
    const n = (String(a.nombre).match(/\((\d+)\)\.\w+$/) || [])[1] || '';
    const zip = youtube.esZip(a) && !/\.xlsx$/i.test(a.nombre);
    if (ts.length) pon(zip ? `zip${i}` : `tk${n}`, 'tiktok', a, ts);
    else if (zip) pon(`zip${i}`, 'youtube', a);
    else sueltos.push({ a, i, n, yt: /\.csv$/i.test(a.nombre) && esYoutube(a) });
  });
  for (const { a, i, n, yt } of sueltos) {
    if (yt) pon(`yt${n}`, 'youtube', a);
    // TikTok también descarga archivos que no se usan (país, género, actividad…): se pasan por alto si van con los demás.
    else if ([...grupos.values()].some(g => g.plataforma === 'tiktok') && /\.(csv|xlsx)$/i.test(a.nombre) && /follower|viewer|activity|seguidor|espectador|actividad|gender|territor/i.test(a.nombre)) continue;
    else if (grupos.has(`yt${n}`) || sueltos.some(s => s.yt && s.n === n)) pon(`yt${n}`, 'youtube', a);
    else pon(`otro${i}`, 'youtube', a);
  }
  return [...grupos.values()];
}
function esYoutube(a) {
  try { youtube.leer([a]); return true; } catch { return false; }
}

/** De la más antigua a la más reciente. Si una falla, sigue con las demás. */
function importarVarias(repo, archivos) {
  const leidas = separar(archivos).map(g => {
    const nombre = g.archivos.map(a => a.nombre).join(' + ');
    try {
      return { nombre, plataforma: g.plataforma, datos: g.plataforma === 'tiktok' ? tiktok.leerTiktok(g.ts, g.archivos.map(a => a.nombre)) : youtube.leer(g.archivos) };
    } catch (e) {
      if (e instanceof ValidationError) return { nombre, error: e.message };
      if (danado(e)) return { nombre, error: 'El archivo está dañado o incompleto.' };
      throw e;
    }
  });
  leidas.sort((a, b) => (a.datos ? a.datos.dia : '9') < (b.datos ? b.datos.dia : '9') ? -1 : 1);
  return { exportaciones: leidas.map(({ nombre, plataforma, datos, error }) => {
    if (error) return { nombre, error };
    try { return { nombre, plataforma, ...(plataforma === 'tiktok' ? tiktok.aplicarTiktok(repo, datos) : youtube.aplicar(repo, datos)) }; } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      return { nombre, error: e.message };
    }
  }) };
}

module.exports = { importarVarias };
