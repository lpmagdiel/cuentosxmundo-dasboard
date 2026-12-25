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
  const una = [{ fecha: '2026-12-11', horas_largos: 85, suscriptores: 19 }];
  assert.strictEqual(P.base(una), null); // una sola medición sin historia no permite calcular el ritmo
  assert.strictEqual(P.base(una, '2026-11-25').ritmo, 5);
});

test('importa la exportación de YouTube Studio (CSV y ZIP)', () => {
  const zlib = require('zlib');
  const { importarYoutube, num, fecha } = require('../src/youtube');
  assert.deepStrictEqual([num('100,691'), num('1.234,5'), num('1,234.5'), num('')], [100.691, 1234.5, 1234.5, null]);
  assert.deepStrictEqual([fecha('Nov 28, 2026'), fecha('28 nov 2026'), fecha('2026-12-01')], ['2026-11-28', '2026-11-28', '2026-12-01']);
  const r = fresh();
  r.importar(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'datos', 'inicial.json'), 'utf8')));
  const tabla = `Contenido,Título del vídeo,Hora de publicación del vídeo,Duración,Visualizaciones,Tiempo de visualización (horas),Suscriptores,Impresiones de la miniatura,Porcentaje de clics de las miniaturas (%)
Total,,,,2150,"25,5",7,30000,"1,65"
a1,Los tres cerditos 🐷 Cuento clásico completo #shorts,"Nov 28, 2026",115,1299,7.241,4,9751,4.69
a2,"Tico y la merienda, Aprende a contar y sumar hasta 5 con un cuento | Para niños","Dec 1, 2026",273,237,2.3118,0,11063,1.76
a3,Tico y la merienda 🍎 Aprende a contar,"Dec 4, 2026",295,27,1.3984,,72,5.56
a4,"Grande y pequeño, arriba y abajo ⬆️ Aprende con Tico","Dec 10, 2026",119,1,0.0004,,34,0
a5,Vídeo de otra cosa,"Dec 10, 2026",400,10,1,,34,0
`;
  const dias = 'Fecha,Visualizaciones\n2026-11-20,0\n2026-12-10,787\n2026-12-11,895\n';
  // ZIP mínimo con los dos CSV
  const partes = []; const central = []; let off = 0;
  for (const [n, t] of [['Datos de la tabla.csv', tabla], ['Totales.csv', dias]]) {
    const nom = Buffer.from(n); const z = zlib.deflateRawSync(Buffer.from(t));
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(z.length, 18); l.writeUInt16LE(nom.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt16LE(nom.length, 28); c.writeUInt32LE(off, 42);
    partes.push(l, nom, z); central.push(c, nom); off += 30 + nom.length + z.length;
  }
  const cen = Buffer.concat(central); const fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(2, 10); fin.writeUInt32LE(off, 16);
  const res = importarYoutube(r, [{ nombre: 'Contenido.zip', datos: Buffer.concat([...partes, cen, fin]) }]);
  assert.strictEqual(res.fecha, '2026-12-11');
  assert.deepStrictEqual(res.sinCuento, ['Vídeo de otra cosa']);
  assert.strictEqual(res.dias, 2);
  const e = r.estadisticas();
  const o2 = e.videos.find(v => v.codigo === 'O2');
  assert.strictEqual(o2.plataforma, 'youtube'); assert.strictEqual(o2.vistas, 264); assert.strictEqual(o2.fecha_publicada, '2026-12-01');
  assert.ok(e.videos.some(v => v.codigo === 'P4' && v.plataforma === 'shorts'));
  assert.ok(e.videos.some(v => v.codigo === 'O7' && v.plataforma === 'shorts'));
  const c = e.canal[e.canal.length - 1];
  assert.deepStrictEqual([c.vistas, c.vistas_dia, c.horas, c.horas_largos, c.suscriptores], [2150, 895, 25.5, 4.7, 7]);
  assert.throws(() => importarYoutube(r, [{ nombre: 'x 2026-12-20.csv', datos: Buffer.from(tabla.replace('2150', '900')) }]), /Desde el principio/);
  assert.throws(() => importarYoutube(r, [{ nombre: 'x.csv', datos: Buffer.from('hola,que\n1,2\n') }]), /No encuentro/);
});

test('importa varias exportaciones a la vez, ordenadas por fecha y sin parar por una mala', () => {
  const { importarVarias } = require('../src/youtube');
  const r = fresh();
  r.importar([{ codigo: 'P1', titulo: 'Caperucita Roja' }]);
  const tabla = (v, h, s) => Buffer.from(`Contenido,Título del vídeo,Hora de publicación del vídeo,Duración,Visualizaciones,Tiempo de visualización (horas),Suscriptores\nTotal,,,,${v},${h},${s}\na,Caperucita Roja 🐺 Cuento completo,"Nov 25, 2026",394,${v},${h},${s}\n`);
  const dias = (...xs) => Buffer.from('Fecha,Visualizaciones\n' + xs.map(x => x.join(',')).join('\n'));
  const { exportaciones: x } = importarVarias(r, [
    { nombre: 'Datos de la tabla (2).csv', datos: tabla(300, 20, 6) }, { nombre: 'Totales (2).csv', datos: dias(['2026-11-24', 0], ['2026-12-19', 200]) },
    { nombre: 'Datos de la tabla.csv', datos: tabla(100, 10, 2) }, { nombre: 'Totales.csv', datos: dias(['2026-11-24', 0], ['2026-12-11', 100]) },
    { nombre: 'Datos de la tabla (3).csv', datos: tabla(400, 5, 1) }, { nombre: 'Totales (3).csv', datos: dias(['2026-12-20', 50], ['2026-12-26', 70]) },
    { nombre: 'notas.csv (4).csv', datos: Buffer.from('a,b\n1,2\n') },
  ]);
  assert.deepStrictEqual(x.map(e => e.fecha), ['2026-12-11', '2026-12-19', '2026-12-26', undefined]);
  assert.match(x[2].aviso, /Desde el principio/); // periodo parcial: solo vistas diarias
  assert.match(x[3].error, /No encuentro/);
  const e = r.estadisticas();
  assert.deepStrictEqual(e.canal.filter(c => c.vistas != null).map(c => [c.fecha, c.vistas, c.horas_largos]), [['2026-12-11', 100, 10], ['2026-12-19', 300, 20]]);
  assert.strictEqual(e.canal[e.canal.length - 1].vistas_dia, 70);
  assert.strictEqual(e.videos[0].vistas, 300);
  assert.strictEqual(r.getCuento('P1').publicaciones[0].metricas.length, 2);
});
