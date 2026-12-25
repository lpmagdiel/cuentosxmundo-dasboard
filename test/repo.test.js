'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { open } = require('../src/db');
const { makeRepo } = require('../src/repo');

const fresh = () => makeRepo(open(':memory:'));

test('importa cuentos con publicaciones y métricas', () => {
  const r = fresh();
  const res = r.importar({ cuentos: [{ codigo: 'o15', titulo: 'Tico y los sonidos del jardín', publicaciones: [
    { plataforma: 'youtube', titulo: 'T', metricas: [{ fecha: '2026-12-20', vistas: 10 }] }] }] });
  assert.deepStrictEqual(res.cuentos, { creados: 1, actualizados: 0 });
  assert.strictEqual(res.metricas.creadas, 1);
  const c = r.getCuento('O15');
  assert.strictEqual(c.serie, 'original');
  assert.strictEqual(c.numero, 15);
  assert.strictEqual(c.publicaciones[0].metricas[0].vistas, 10);
});

test('fusionar no borra campos que no vienen en el JSON', () => {
  const r = fresh();
  r.importar([{ codigo: 'P27', titulo: 'La ratita presumida', tema: 'la vanidad' }]);
  r.importar([{ codigo: 'P27', estado: 'video' }]);
  const c = r.getCuento('P27');
  assert.strictEqual(c.tema, 'la vanidad');
  assert.strictEqual(c.estado, 'video');
  assert.strictEqual(c.serie, 'popular');
});

test('publicaciones como objeto por plataforma y errores por cuento', () => {
  const r = fresh();
  const res = r.importar({ cuentos: [
    { codigo: 'O1', titulo: 'A', publicaciones: { tiktok: { descripcion: 'x' } } },
    { codigo: 'O2' },
    { codigo: 'O3', titulo: 'C', estado: 'raro' },
  ] });
  assert.strictEqual(res.cuentos.creados, 1);
  assert.strictEqual(res.errores.length, 2);
  assert.strictEqual(r.getCuento('O1').publicaciones[0].plataforma, 'tiktok');
});

test('publicar en las tres plataformas marca el cuento como publicado', () => {
  const r = fresh();
  r.upsertCuento({ codigo: 'O4', titulo: 'D', estado: 'video' });
  r.upsertPublicacion('O4', 'tiktok', { estado: 'publicado' });
  r.upsertPublicacion('O4', 'shorts', { estado: 'publicado' });
  assert.strictEqual(r.getCuento('O4').estado, 'video');
  r.upsertPublicacion('O4', 'youtube', { estado: 'publicado' });
  const c = r.getCuento('O4');
  assert.strictEqual(c.estado, 'publicado');
  assert.ok(c.publicaciones.every(p => /^\d{4}-\d{2}-\d{2}$/.test(p.fecha_publicada)));
});

test('exportar e importar da los mismos datos', () => {
  const a = fresh();
  a.importar({ ajustes: { saldo: '100' }, cuentos: [{ codigo: 'O5', titulo: 'E', publicaciones: [{ plataforma: 'shorts', titulo: 'S', metricas: [{ fecha: '2026-12-01', vistas: 3, me_gusta: 1 }] }] }] });
  const exp = a.exportar();
  const b = fresh();
  b.importar(JSON.parse(JSON.stringify(exp)));
  const strip = e => { delete e.exportado; return e; };
  assert.deepStrictEqual(strip(b.exportar()), strip(exp));
});

test('datos del canal: importa, valida, exporta y se usan en las estadísticas', () => {
  const r = fresh();
  const res = r.importar({ canal: [{ fecha: '2026-12-11', vistas_dia: 895, horas_largos: 88.2, suscriptores: 19 }, { fecha: 'ayer', vistas: 1 }] });
  assert.deepStrictEqual(res.canal, { creadas: 1, actualizadas: 0 });
  assert.strictEqual(res.errores.length, 1);
  r.upsertCanal({ fecha: '2026-12-11', suscriptores: 20 });
  assert.deepStrictEqual(r.exportar().canal, [{ fecha: '2026-12-11', vistas_dia: 895, horas_largos: 88.2, suscriptores: 20 }]);
  assert.throws(() => r.upsertCanal({ fecha: '2026-12-12' }), /al menos un dato/);
  r.importar([{ codigo: 'P1', titulo: 'C', publicaciones: [{ plataforma: 'youtube', metricas: [{ fecha: '2026-12-01', vistas: 5, ctr: 2.23 }, { fecha: '2026-12-08', vistas: 9 }] }] }]);
  const e = r.estadisticas();
  assert.strictEqual(e.videos[0].vistas, 9);
  assert.strictEqual(e.videos[0].ctr, 2.23); // la última conocida, aunque falte en la medición más reciente
  assert.deepStrictEqual(e.metas, { horas: 8000, suscriptores: 1000 });
});

test('una base de datos anterior recibe las columnas nuevas sin perder datos', () => {
  const Database = require('better-sqlite3');
  const file = require('path').join(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'cxm-')), 'a.sqlite');
  const old = new Database(file);
  old.exec(`CREATE TABLE metricas (id INTEGER PRIMARY KEY AUTOINCREMENT, publicacion_id INTEGER NOT NULL, fecha TEXT NOT NULL, vistas INTEGER,
    me_gusta INTEGER, comentarios INTEGER, compartidos INTEGER, suscriptores INTEGER, retencion REAL, notas TEXT, UNIQUE (publicacion_id, fecha));
    INSERT INTO metricas (publicacion_id, fecha, vistas) VALUES (1, '2026-12-01', 7);`);
  old.close();
  open(file).close();
  const row = open(file).prepare('SELECT vistas, horas, impresiones, ctr FROM metricas').get();
  assert.deepStrictEqual(row, { vistas: 7, horas: null, impresiones: null, ctr: null });
});

test('proyección: ritmo, metas y ventana de 365 días', () => {
  const P = require('../public/proyeccion.js');
  const b = P.base([{ fecha: '2026-11-25', vistas_dia: 67 }, { fecha: '2026-12-11', horas_largos: 88.2, suscriptores: 19 }, { fecha: '2026-12-19', horas_largos: 150, suscriptores: 37 }]);
  assert.ok(Math.abs(b.ritmo - 7.725) < 1e-9);
  const plano = P.proyectar(b, 0);
  assert.strictEqual(plano.fechaHoras, null);
  assert.ok(Math.abs(plano.puntos[1000].horas - 365 * 7.725) < 1e-6);
  assert.strictEqual(P.proyectar(b, 0.2).fechaMonetizar.slice(0, 7), '2027-11');
  assert.strictEqual(P.base([{ fecha: '2026-12-11', suscriptores: 19 }]), null);
});
