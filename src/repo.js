'use strict';
// Data access: read/write cuentos, publicaciones, métricas y ajustes; import and export JSON.
const { SERIES, ESTADOS, PLATAFORMAS, ESTADOS_PUB } = require('./db');

const CUENTO_FIELDS = ['serie', 'numero', 'titulo', 'tema', 'origen', 'estilo', 'voces', 'escenario', 'estado',
  'dur_corto', 'dur_youtube', 'archivo_corto', 'archivo_youtube', 'portada_vertical', 'portada_horizontal', 'notas'];
const PUB_FIELDS = ['estado', 'titulo', 'descripcion', 'etiquetas', 'capitulos', 'comentario_fijado', 'portada',
  'fecha_programada', 'fecha_publicada', 'url', 'notas'];
const MET_FIELDS = ['vistas', 'me_gusta', 'comentarios', 'compartidos', 'suscriptores', 'retencion', 'horas', 'impresiones', 'ctr', 'notas'];
const CANAL_FIELDS = ['vistas_dia', 'vistas', 'horas_largos', 'horas', 'suscriptores', 'impresiones', 'ctr', 'notas'];
const TIKTOK_FIELDS = ['vistas_dia', 'visitas_perfil', 'me_gusta', 'comentarios', 'compartidos', 'seguidores'];
const ENTEROS = ['visitas_perfil', 'seguidores', 'vistas', 'vistas_dia', 'me_gusta', 'comentarios', 'compartidos', 'suscriptores', 'impresiones'];

class ValidationError extends Error {}

function clean(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'string') { const t = v.trim(); return t === '' ? null : t; }
  return v;
}

function pick(obj, fields) {
  const out = {};
  for (const f of fields) { const v = clean(obj[f]); if (v !== undefined) out[f] = v; }
  return out;
}

function normCodigo(c) {
  if (c === undefined || c === null || String(c).trim() === '') throw new ValidationError('Falta el código del cuento (por ejemplo O15 o P27).');
  return String(c).trim().toUpperCase();
}

function inferSerie(codigo) { return codigo.startsWith('O') ? 'original' : 'popular'; }
function inferNumero(codigo) { const m = codigo.match(/(\d+)/); return m ? Number(m[1]) : null; }

function validateCuento(c) {
  if (c.serie !== undefined && !SERIES.includes(c.serie)) throw new ValidationError(`Serie no válida: ${c.serie}. Usa: ${SERIES.join(', ')}.`);
  if (c.estado !== undefined && c.estado !== null && !ESTADOS.includes(c.estado)) throw new ValidationError(`Estado no válido: ${c.estado}. Usa: ${ESTADOS.join(', ')}.`);
}
function validatePub(p, plataforma) {
  if (!PLATAFORMAS.includes(plataforma)) throw new ValidationError(`Plataforma no válida: ${plataforma}. Usa: ${PLATAFORMAS.join(', ')}.`);
  if (p.estado !== undefined && p.estado !== null && !ESTADOS_PUB.includes(p.estado)) throw new ValidationError(`Estado de publicación no válido: ${p.estado}. Usa: ${ESTADOS_PUB.join(', ')}.`);
}

function validFecha(v) {
  const fecha = clean(v) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ValidationError(`Fecha no válida: ${fecha}. Usa AAAA-MM-DD.`);
  return fecha;
}

// Every measurement except the notes is a number >= 0; counts are rounded to integers.
function numeros(data) {
  for (const k of Object.keys(data)) {
    if (k === 'notas' || data[k] === null) continue;
    const n = Number(data[k]);
    if (!Number.isFinite(n) || n < 0) throw new ValidationError(`${k} debe ser un número positivo.`);
    data[k] = ENTEROS.includes(k) ? Math.round(n) : n;
  }
  return data;
}

const sinNulos = r => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null));

function makeRepo(db) {
  const q = {
    cuentoByCodigo: db.prepare('SELECT * FROM cuentos WHERE codigo = ?'),
    pubsByCuento: db.prepare('SELECT * FROM publicaciones WHERE cuento_id = ? ORDER BY CASE plataforma WHEN \'tiktok\' THEN 1 WHEN \'shorts\' THEN 2 ELSE 3 END'),
    pubByKey: db.prepare('SELECT * FROM publicaciones WHERE cuento_id = ? AND plataforma = ?'),
    metsByPub: db.prepare('SELECT * FROM metricas WHERE publicacion_id = ? ORDER BY fecha'),
  };

  function upsertCuento(input, { replace = false } = {}) {
    const codigo = normCodigo(input.codigo);
    const data = pick(input, CUENTO_FIELDS);
    validateCuento(data);
    const existing = q.cuentoByCodigo.get(codigo);
    if (!existing) {
      if (!data.titulo) throw new ValidationError(`El cuento ${codigo} necesita un título.`);
      data.serie = data.serie || inferSerie(codigo);
      if (data.numero === undefined || data.numero === null) data.numero = inferNumero(codigo);
      data.estado = data.estado || 'idea';
      const cols = ['codigo', ...Object.keys(data)];
      db.prepare(`INSERT INTO cuentos (${cols.join(',')}) VALUES (${cols.map(c => '@' + c).join(',')})`).run({ codigo, ...data });
      return { accion: 'creado', cuento: q.cuentoByCodigo.get(codigo) };
    }
    if (replace) for (const f of CUENTO_FIELDS) if (!(f in data) && !['serie', 'numero', 'titulo', 'estado'].includes(f)) data[f] = null;
    const keys = Object.keys(data);
    if (keys.length) {
      db.prepare(`UPDATE cuentos SET ${keys.map(k => `${k} = @${k}`).join(', ')}, actualizado = datetime('now') WHERE codigo = @codigo`).run({ codigo, ...data });
    }
    return { accion: keys.length ? 'actualizado' : 'sin cambios', cuento: q.cuentoByCodigo.get(codigo) };
  }

  function upsertPublicacion(codigo, plataforma, input) {
    codigo = normCodigo(codigo);
    plataforma = String(plataforma || '').toLowerCase();
    const cuento = q.cuentoByCodigo.get(codigo);
    if (!cuento) throw new ValidationError(`No existe el cuento ${codigo}.`);
    const data = pick(input, PUB_FIELDS);
    validatePub(data, plataforma);
    if (data.estado === 'publicado' && !data.fecha_publicada) {
      const prev = q.pubByKey.get(cuento.id, plataforma);
      if (!prev || !prev.fecha_publicada) data.fecha_publicada = new Date().toISOString().slice(0, 10);
    }
    const existing = q.pubByKey.get(cuento.id, plataforma);
    if (!existing) {
      const cols = ['cuento_id', 'plataforma', ...Object.keys(data)];
      db.prepare(`INSERT INTO publicaciones (${cols.join(',')}) VALUES (${cols.map(c => '@' + c).join(',')})`)
        .run({ cuento_id: cuento.id, plataforma, ...data });
    } else if (Object.keys(data).length) {
      db.prepare(`UPDATE publicaciones SET ${Object.keys(data).map(k => `${k} = @${k}`).join(', ')}, actualizado = datetime('now') WHERE id = @id`)
        .run({ id: existing.id, ...data });
    }
    syncEstadoCuento(cuento.id);
    return { accion: existing ? 'actualizado' : 'creado', publicacion: q.pubByKey.get(cuento.id, plataforma) };
  }

  // A cuento whose three platforms are all published is marked «publicado».
  function syncEstadoCuento(cuentoId) {
    const pubs = q.pubsByCuento.all(cuentoId);
    const all = PLATAFORMAS.every(p => pubs.some(x => x.plataforma === p && x.estado === 'publicado'));
    const c = db.prepare('SELECT estado FROM cuentos WHERE id = ?').get(cuentoId);
    if (all && c.estado !== 'publicado') db.prepare("UPDATE cuentos SET estado = 'publicado', actualizado = datetime('now') WHERE id = ?").run(cuentoId);
    if (!all && c.estado === 'publicado') db.prepare("UPDATE cuentos SET estado = 'video', actualizado = datetime('now') WHERE id = ?").run(cuentoId);
  }

  function upsertMetrica(publicacionId, input) {
    const pub = db.prepare('SELECT * FROM publicaciones WHERE id = ?').get(publicacionId);
    if (!pub) throw new ValidationError(`No existe la publicación ${publicacionId}.`);
    const fecha = validFecha(input.fecha);
    const data = numeros(pick(input, MET_FIELDS));
    const existing = db.prepare('SELECT id FROM metricas WHERE publicacion_id = ? AND fecha = ?').get(publicacionId, fecha);
    if (existing) {
      if (Object.keys(data).length) db.prepare(`UPDATE metricas SET ${Object.keys(data).map(k => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ id: existing.id, ...data });
      return { accion: 'actualizado', id: existing.id };
    }
    const cols = ['publicacion_id', 'fecha', ...Object.keys(data)];
    const r = db.prepare(`INSERT INTO metricas (${cols.join(',')}) VALUES (${cols.map(c => '@' + c).join(',')})`).run({ publicacion_id: publicacionId, fecha, ...data });
    return { accion: 'creado', id: r.lastInsertRowid };
  }

  function upsertDia(tabla, campos, input) {
    const fecha = validFecha(input && input.fecha);
    const data = numeros(pick(input, campos));
    const keys = Object.keys(data);
    if (!keys.length) throw new ValidationError('Escribe al menos un dato del canal (vistas, horas, suscriptores…).');
    const existing = db.prepare(`SELECT fecha FROM ${tabla} WHERE fecha = ?`).get(fecha);
    if (existing) db.prepare(`UPDATE ${tabla} SET ${keys.map(k => `${k} = @${k}`).join(', ')} WHERE fecha = @fecha`).run({ fecha, ...data });
    else db.prepare(`INSERT INTO ${tabla} (fecha,${keys.join(',')}) VALUES (@fecha,${keys.map(k => '@' + k).join(',')})`).run({ fecha, ...data });
    return { accion: existing ? 'actualizado' : 'creado', fecha };
  }
  const upsertCanal = input => upsertDia('canal', CANAL_FIELDS, input);
  const upsertTiktok = input => upsertDia('canal_tiktok', TIKTOK_FIELDS, input);
  const listTiktok = () => db.prepare('SELECT * FROM canal_tiktok ORDER BY fecha').all();
  const listCanal = () => db.prepare('SELECT * FROM canal ORDER BY fecha').all();

  // Raw data for the Estadísticas tab. For each publication, the most recent known value of every metric.
  function estadisticas() {
    const videos = new Map();
    for (const m of db.prepare(`
      SELECT m.*, p.plataforma, p.fecha_publicada, c.codigo, c.titulo, c.serie
      FROM metricas m JOIN publicaciones p ON p.id = m.publicacion_id JOIN cuentos c ON c.id = p.cuento_id
      ORDER BY m.fecha`).all()) {
      const v = videos.get(m.publicacion_id) || { codigo: m.codigo, titulo: m.titulo, serie: m.serie, plataforma: m.plataforma, fecha_publicada: m.fecha_publicada };
      v.fecha = m.fecha;
      for (const f of MET_FIELDS) if (f !== 'notas' && m[f] !== null) v[f] = m[f];
      videos.set(m.publicacion_id, v);
    }
    const publicadas = db.prepare(`
      SELECT plataforma, substr(fecha_publicada, 1, 10) AS fecha FROM publicaciones
      WHERE estado = 'publicado' AND fecha_publicada IS NOT NULL ORDER BY fecha_publicada`).all();
    const aj = getAjustes();
    const meta = (k, def) => (Number(aj[k]) > 0 ? Number(aj[k]) : def);
    return { canal: listCanal(), tiktok: listTiktok(), videos: [...videos.values()], publicadas,
      metas: { horas: meta('meta_horas', 8000), suscriptores: meta('meta_suscriptores', 1000) } };
  }

  function getCuento(codigo) {
    const c = q.cuentoByCodigo.get(normCodigo(codigo));
    if (!c) return null;
    c.publicaciones = q.pubsByCuento.all(c.id).map(p => ({ ...p, metricas: q.metsByPub.all(p.id) }));
    return c;
  }

  function listCuentos({ serie, estado, q: text } = {}) {
    const where = []; const params = {};
    if (serie) { where.push('c.serie = @serie'); params.serie = serie; }
    if (estado) { where.push('c.estado = @estado'); params.estado = estado; }
    if (text) { where.push('(c.titulo LIKE @t OR c.codigo LIKE @t OR c.tema LIKE @t)'); params.t = `%${text}%`; }
    const rows = db.prepare(`
      SELECT c.*,
        (SELECT estado FROM publicaciones p WHERE p.cuento_id = c.id AND p.plataforma = 'tiktok')  AS pub_tiktok,
        (SELECT estado FROM publicaciones p WHERE p.cuento_id = c.id AND p.plataforma = 'shorts')  AS pub_shorts,
        (SELECT estado FROM publicaciones p WHERE p.cuento_id = c.id AND p.plataforma = 'youtube') AS pub_youtube,
        (SELECT COALESCE(SUM(m.vistas),0) FROM metricas m JOIN publicaciones p ON p.id = m.publicacion_id
           WHERE p.cuento_id = c.id AND m.fecha = (SELECT MAX(fecha) FROM metricas m2 WHERE m2.publicacion_id = m.publicacion_id)) AS vistas
      FROM cuentos c ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY c.serie, c.numero, c.codigo`).all(params);
    return rows;
  }

  function deleteCuento(codigo) {
    return db.prepare('DELETE FROM cuentos WHERE codigo = ?').run(normCodigo(codigo)).changes;
  }

  function resumen() {
    const porEstado = db.prepare('SELECT serie, estado, COUNT(*) n FROM cuentos GROUP BY serie, estado').all();
    const pubs = db.prepare('SELECT plataforma, estado, COUNT(*) n FROM publicaciones GROUP BY plataforma, estado').all();
    const totalCuentos = db.prepare('SELECT COUNT(*) n FROM cuentos').get().n;
    const listosSinPublicar = db.prepare(`
      SELECT c.codigo, c.titulo FROM cuentos c
      WHERE c.estado = 'video' ORDER BY c.serie, c.numero`).all();
    const proximas = db.prepare(`
      SELECT p.id, p.plataforma, p.fecha_programada, c.codigo, c.titulo FROM publicaciones p JOIN cuentos c ON c.id = p.cuento_id
      WHERE p.estado = 'programado' AND p.fecha_programada IS NOT NULL ORDER BY p.fecha_programada LIMIT 10`).all();
    const ultimas = db.prepare(`
      SELECT p.id, p.plataforma, p.fecha_publicada, c.codigo, c.titulo FROM publicaciones p JOIN cuentos c ON c.id = p.cuento_id
      WHERE p.estado = 'publicado' ORDER BY p.fecha_publicada DESC LIMIT 10`).all();
    // latest measurement of each publication, summed by platform
    const metricas = db.prepare(`
      SELECT p.plataforma, SUM(m.vistas) vistas, SUM(m.me_gusta) me_gusta, SUM(m.suscriptores) suscriptores
      FROM metricas m JOIN publicaciones p ON p.id = m.publicacion_id
      WHERE m.fecha = (SELECT MAX(fecha) FROM metricas m2 WHERE m2.publicacion_id = m.publicacion_id)
      GROUP BY p.plataforma`).all();
    const top = db.prepare(`
      SELECT c.codigo, c.titulo, p.plataforma, m.vistas FROM metricas m
      JOIN publicaciones p ON p.id = m.publicacion_id JOIN cuentos c ON c.id = p.cuento_id
      WHERE m.fecha = (SELECT MAX(fecha) FROM metricas m2 WHERE m2.publicacion_id = m.publicacion_id) AND m.vistas IS NOT NULL
      ORDER BY m.vistas DESC LIMIT 5`).all();
    return { totalCuentos, porEstado, pubs, listosSinPublicar, proximas, ultimas, metricas, top, ajustes: getAjustes() };
  }

  function calendario() {
    return db.prepare(`
      SELECT p.id, p.plataforma, p.estado, p.fecha_programada, p.fecha_publicada, p.titulo, c.codigo, c.titulo AS cuento, c.serie
      FROM publicaciones p JOIN cuentos c ON c.id = p.cuento_id
      WHERE p.fecha_programada IS NOT NULL OR p.fecha_publicada IS NOT NULL
      ORDER BY COALESCE(p.fecha_programada, p.fecha_publicada)`).all();
  }

  function getAjustes() {
    const o = {};
    for (const r of db.prepare('SELECT clave, valor FROM ajustes ORDER BY clave').all()) o[r.clave] = r.valor;
    return o;
  }
  function setAjustes(obj, { replace = false } = {}) {
    const tx = db.transaction(() => {
      if (replace) db.prepare('DELETE FROM ajustes').run();
      const st = db.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
      const del = db.prepare('DELETE FROM ajustes WHERE clave = ?');
      for (const [k, v] of Object.entries(obj || {})) {
        if (v === null || v === '') del.run(k);
        else st.run(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
    });
    tx();
    return getAjustes();
  }

  /**
   * Import JSON. Accepted shapes:
   *  { cuentos: [ { codigo, titulo, ..., publicaciones: [ { plataforma, ..., metricas: [ {fecha, vistas, ...} ] } ] } ], canal: [ {fecha, vistas_dia, horas_largos, ...} ], ajustes: {…} }
   *  [ { codigo, ... } ]                  (a bare list of cuentos)
   *  { codigo, ... }                      (a single cuento)
   *  publicaciones may also be an object keyed by platform: { tiktok: {...}, youtube: {...} }
   * modo: 'fusionar' (default) updates and adds; 'reemplazar' wipes everything first.
   */
  function importar(payload, { modo = 'fusionar' } = {}) {
    if (typeof payload === 'string') payload = JSON.parse(payload);
    let cuentos; let ajustes;
    const canal = payload && Array.isArray(payload.canal) ? payload.canal : [];
    const tiktok = payload && Array.isArray(payload.canal_tiktok) ? payload.canal_tiktok : [];
    if (Array.isArray(payload)) cuentos = payload;
    else if (payload && Array.isArray(payload.cuentos)) { cuentos = payload.cuentos; ajustes = payload.ajustes; }
    else if (payload && payload.codigo) cuentos = [payload];
    else if (payload && (payload.ajustes || canal.length || tiktok.length)) { cuentos = []; ajustes = payload.ajustes; }
    else throw new ValidationError('El JSON no tiene el formato esperado: necesita una lista «cuentos» (o un cuento con «codigo»).');

    const res = { cuentos: { creados: 0, actualizados: 0 }, publicaciones: { creadas: 0, actualizadas: 0 }, metricas: { creadas: 0, actualizadas: 0 }, canal: { creadas: 0, actualizadas: 0 }, canal_tiktok: { creadas: 0, actualizadas: 0 }, ajustes: 0, errores: [] };
    const tx = db.transaction(() => {
      if (modo === 'reemplazar') { db.prepare('DELETE FROM metricas').run(); db.prepare('DELETE FROM publicaciones').run(); db.prepare('DELETE FROM cuentos').run(); db.prepare('DELETE FROM canal').run(); db.prepare('DELETE FROM canal_tiktok').run(); }
      cuentos.forEach((c, i) => {
        const label = c && c.codigo ? c.codigo : `#${i + 1}`;
        try {
          const r = upsertCuento(c);
          if (r.accion === 'creado') res.cuentos.creados++; else res.cuentos.actualizados++;
          let pubs = c.publicaciones || [];
          if (!Array.isArray(pubs)) pubs = Object.entries(pubs).map(([plataforma, p]) => ({ plataforma, ...p }));
          for (const p of pubs) {
            const pr = upsertPublicacion(r.cuento.codigo, p.plataforma, p);
            if (pr.accion === 'creado') res.publicaciones.creadas++; else res.publicaciones.actualizadas++;
            for (const m of p.metricas || []) {
              const mr = upsertMetrica(pr.publicacion.id, m);
              if (mr.accion === 'creado') res.metricas.creadas++; else res.metricas.actualizadas++;
            }
          }
        } catch (e) {
          if (!(e instanceof ValidationError)) throw e;
          res.errores.push(`${label}: ${e.message}`);
        }
      });
      for (const [filas, guardar, cuenta, nombre] of [[canal, upsertCanal, res.canal, 'canal'], [tiktok, upsertTiktok, res.canal_tiktok, 'canal_tiktok']]) {
        for (const m of filas) {
          try {
            if (guardar(m).accion === 'creado') cuenta.creadas++; else cuenta.actualizadas++;
          } catch (e) {
            if (!(e instanceof ValidationError)) throw e;
            res.errores.push(`${nombre} ${(m && m.fecha) || '(sin fecha)'}: ${e.message}`);
          }
        }
      }
      if (ajustes) { setAjustes(ajustes, { replace: modo === 'reemplazar' }); res.ajustes = Object.keys(ajustes).length; }
    });
    tx();
    return res;
  }

  function exportar() {
    const cuentos = db.prepare('SELECT codigo FROM cuentos ORDER BY serie, numero, codigo').all().map(r => {
      const c = getCuento(r.codigo);
      const out = { codigo: c.codigo };
      for (const f of CUENTO_FIELDS) if (c[f] !== null) out[f] = c[f];
      out.publicaciones = c.publicaciones.map(p => {
        const po = { plataforma: p.plataforma };
        for (const f of PUB_FIELDS) if (p[f] !== null) po[f] = p[f];
        if (p.metricas.length) po.metricas = p.metricas.map(m => {
          const mo = { fecha: m.fecha };
          for (const f of MET_FIELDS) if (m[f] !== null) mo[f] = m[f];
          return mo;
        });
        return po;
      });
      return out;
    });
    return { formato: 'cuentosxmundo-dashboard', version: 1, exportado: new Date().toISOString(), ajustes: getAjustes(),
      canal: listCanal().map(sinNulos), canal_tiktok: listTiktok().map(sinNulos), cuentos };
  }

  return { upsertCuento, upsertPublicacion, upsertMetrica, getCuento, listCuentos, deleteCuento, resumen, calendario,
    getAjustes, setAjustes, importar, exportar, estadisticas, upsertCanal,
    deleteCanal: fecha => db.prepare('DELETE FROM canal WHERE fecha = ?').run(fecha).changes,
    deleteMetrica: id => db.prepare('DELETE FROM metricas WHERE id = ?').run(id).changes };
}

module.exports = { makeRepo, ValidationError };
