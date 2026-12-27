'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const { open, SERIES, ESTADOS, PLATAFORMAS, ESTADOS_PUB } = require('./src/db');
const { makeRepo, ValidationError } = require('./src/repo');
const { importarVarias } = require('./src/estadisticas');

function createApp(db) {
  const repo = makeRepo(db);
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const wrap = fn => (req, res) => {
    try {
      const out = fn(req, res);
      if (out !== undefined) res.json(out);
    } catch (e) {
      if (e instanceof ValidationError || e instanceof SyntaxError) return res.status(400).json({ error: e.message });
      console.error(e);
      res.status(500).json({ error: 'Error interno: ' + e.message });
    }
  };

  app.get('/api/meta', wrap(() => ({ series: SERIES, estados: ESTADOS, plataformas: PLATAFORMAS, estados_publicacion: ESTADOS_PUB })));
  app.get('/api/resumen', wrap(() => repo.resumen()));
  app.get('/api/calendario', wrap(() => repo.calendario()));

  app.get('/api/cuentos', wrap(req => repo.listCuentos(req.query)));
  app.get('/api/cuentos/:codigo', wrap((req, res) => {
    const c = repo.getCuento(req.params.codigo);
    if (!c) { res.status(404).json({ error: 'No existe ese cuento.' }); return; }
    return c;
  }));
  app.post('/api/cuentos', wrap(req => repo.upsertCuento(req.body)));
  app.put('/api/cuentos/:codigo', wrap(req => repo.upsertCuento({ ...req.body, codigo: req.params.codigo })));
  app.delete('/api/cuentos/:codigo', wrap(req => ({ borrados: repo.deleteCuento(req.params.codigo) })));

  app.put('/api/cuentos/:codigo/publicaciones/:plataforma',
    wrap(req => repo.upsertPublicacion(req.params.codigo, req.params.plataforma, req.body)));
  app.post('/api/publicaciones/:id/metricas', wrap(req => repo.upsertMetrica(Number(req.params.id), req.body)));
  app.delete('/api/metricas/:id', wrap(req => ({ borrados: repo.deleteMetrica(Number(req.params.id)) })));

  app.get('/api/estadisticas', wrap(() => repo.estadisticas()));
  app.post('/api/importar-estadisticas', wrap(req => {
    const archivos = Array.isArray(req.body.archivos) ? req.body.archivos : [];
    if (!archivos.length) throw new ValidationError('Elige el archivo que descargaste de YouTube Studio o TikTok Studio.');
    return importarVarias(repo, archivos.map(a => ({ nombre: String(a.nombre || ''), fecha: a.fecha, datos: Buffer.from(String(a.base64 || ''), 'base64') })));
  }));
  app.post('/api/cargar-diciembre', wrap(() => repo.importar(JSON.parse(fs.readFileSync(path.join(__dirname, 'datos', 'metricas-youtube-2026-12.json'), 'utf8')))));
  app.post('/api/canal', wrap(req => repo.upsertCanal(req.body)));
  app.delete('/api/canal/:fecha', wrap(req => ({ borrados: repo.deleteCanal(req.params.fecha) })));

  app.get('/api/ajustes', wrap(() => repo.getAjustes()));
  app.put('/api/ajustes', wrap(req => repo.setAjustes(req.body)));

  app.post('/api/importar', wrap(req => repo.importar(req.body, { modo: req.query.modo === 'reemplazar' ? 'reemplazar' : 'fusionar' })));
  app.get('/api/exportar', wrap((req, res) => {
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="cuentosxmundo-${stamp}.json"`);
    res.json(repo.exportar());
  }));

  // malformed JSON bodies and other middleware errors → JSON instead of an HTML page
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    const msg = err.type === 'entity.parse.failed' ? 'El JSON no es válido: ' + err.message
      : err.type === 'entity.too.large' ? 'El archivo es demasiado grande (máximo 25 MB).' : err.message;
    res.status(status).json({ error: msg });
  });

  return app;
}

if (require.main === module) {
  const db = open();
  const port = Number(process.env.PORT) || 4321;
  createApp(db).listen(port, '127.0.0.1', () => {
    console.log(`Dashboard de Cuentos por el mundo en http://localhost:${port}`);
  });
}

module.exports = { createApp };
