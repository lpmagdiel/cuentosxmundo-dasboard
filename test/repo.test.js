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
