#!/usr/bin/env node
'use strict';
// Import a JSON file into the local SQLite database from the command line.
//   npm run importar -- datos.json            (fusionar: actualiza y añade)
//   npm run importar -- datos.json --reemplazar  (borra todo y carga el archivo)
const fs = require('fs');
const { open, DEFAULT_PATH } = require('../src/db');
const { makeRepo } = require('../src/repo');

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
if (!file) { console.error('Uso: npm run importar -- archivo.json [--reemplazar]'); process.exit(1); }
const modo = args.includes('--reemplazar') ? 'reemplazar' : 'fusionar';
const repo = makeRepo(open());
const res = repo.importar(fs.readFileSync(file, 'utf8'), { modo });
console.log(`Base de datos: ${DEFAULT_PATH}`);
console.log(`Cuentos: ${res.cuentos.creados} nuevos, ${res.cuentos.actualizados} actualizados`);
console.log(`Publicaciones: ${res.publicaciones.creadas} nuevas, ${res.publicaciones.actualizadas} actualizadas`);
console.log(`Métricas: ${res.metricas.creadas} nuevas, ${res.metricas.actualizadas} actualizadas`);
console.log(`Datos del canal: ${res.canal.creadas} nuevos, ${res.canal.actualizadas} actualizados`);
console.log(`Datos de TikTok: ${res.canal_tiktok.creadas} días nuevos, ${res.canal_tiktok.actualizadas} actualizados`);
if (res.errores.length) { console.log('Avisos:'); res.errores.forEach(e => console.log('  - ' + e)); }
