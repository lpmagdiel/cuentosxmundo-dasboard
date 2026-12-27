'use strict';
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DEFAULT_PATH = process.env.CXM_DB || path.join(__dirname, '..', 'data', 'cuentosxmundo.sqlite');

const SERIES = ['original', 'popular'];
const ESTADOS = ['idea', 'guion', 'voces', 'video', 'publicado'];
const PLATAFORMAS = ['tiktok', 'shorts', 'youtube'];
const ESTADOS_PUB = ['pendiente', 'programado', 'publicado'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cuentos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo        TEXT NOT NULL UNIQUE,            -- O15, P27…
  serie         TEXT NOT NULL CHECK (serie IN ('original','popular')),
  numero        INTEGER,                          -- 15, 27… (para ordenar)
  titulo        TEXT NOT NULL,
  tema          TEXT,                             -- qué enseña / moraleja
  origen        TEXT,                             -- país o tradición (populares) o autor del texto
  estilo        TEXT,
  voces         TEXT,
  escenario     TEXT,
  estado        TEXT NOT NULL DEFAULT 'idea' CHECK (estado IN ('idea','guion','voces','video','publicado')),
  dur_corto     TEXT,
  dur_youtube   TEXT,
  archivo_corto   TEXT,
  archivo_youtube TEXT,
  portada_vertical   TEXT,
  portada_horizontal TEXT,
  notas         TEXT,
  creado        TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS publicaciones (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  cuento_id         INTEGER NOT NULL REFERENCES cuentos(id) ON DELETE CASCADE,
  plataforma        TEXT NOT NULL CHECK (plataforma IN ('tiktok','shorts','youtube')),
  estado            TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','programado','publicado')),
  titulo            TEXT,
  descripcion       TEXT,
  etiquetas         TEXT,
  capitulos         TEXT,
  comentario_fijado TEXT,
  portada           TEXT,
  fecha_programada  TEXT,      -- ISO: 2026-12-26T18:00
  fecha_publicada   TEXT,
  url               TEXT,
  notas             TEXT,
  actualizado       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (cuento_id, plataforma)
);

CREATE TABLE IF NOT EXISTS metricas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  publicacion_id  INTEGER NOT NULL REFERENCES publicaciones(id) ON DELETE CASCADE,
  fecha           TEXT NOT NULL,          -- día de la medición (YYYY-MM-DD)
  vistas          INTEGER,
  me_gusta        INTEGER,
  comentarios     INTEGER,
  compartidos     INTEGER,
  suscriptores    INTEGER,                -- suscriptores ganados con este vídeo
  retencion       REAL,                   -- % de visualización media
  horas           REAL,                   -- horas de visualización
  impresiones     INTEGER,                -- impresiones de la miniatura
  ctr             REAL,                   -- % de clics de la miniatura
  notas           TEXT,
  UNIQUE (publicacion_id, fecha)
);

-- Datos del canal de YouTube por fecha. vistas_dia es lo de ese día; el resto son totales acumulados hasta esa fecha.
CREATE TABLE IF NOT EXISTS canal (
  fecha         TEXT PRIMARY KEY,         -- YYYY-MM-DD
  vistas_dia    INTEGER,
  vistas        INTEGER,
  horas_largos  REAL,                     -- solo vídeos largos: las que cuentan para monetizar
  horas         REAL,                     -- largos + Shorts
  suscriptores  INTEGER,
  impresiones   INTEGER,
  ctr           REAL,
  notas         TEXT
);

-- Datos de la cuenta de TikTok por fecha. seguidores es el total ese día; el resto es lo de ese día.
CREATE TABLE IF NOT EXISTS canal_tiktok (
  fecha           TEXT PRIMARY KEY,       -- YYYY-MM-DD
  vistas_dia      INTEGER,
  visitas_perfil  INTEGER,
  me_gusta        INTEGER,
  comentarios     INTEGER,
  compartidos     INTEGER,
  seguidores      INTEGER
);

CREATE TABLE IF NOT EXISTS ajustes (
  clave TEXT PRIMARY KEY,
  valor TEXT
);

CREATE INDEX IF NOT EXISTS idx_pub_cuento ON publicaciones(cuento_id);
CREATE INDEX IF NOT EXISTS idx_met_pub ON metricas(publicacion_id);
`;

function open(file = DEFAULT_PATH) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  // Bases de datos creadas antes de la pestaña Estadísticas: añadir las columnas nuevas sin tocar los datos.
  const cols = new Set(db.prepare('PRAGMA table_info(metricas)').all().map(c => c.name));
  for (const [name, type] of [['horas', 'REAL'], ['impresiones', 'INTEGER'], ['ctr', 'REAL']]) {
    if (!cols.has(name)) db.exec(`ALTER TABLE metricas ADD COLUMN ${name} ${type}`);
  }
  return db;
}

module.exports = { open, SERIES, ESTADOS, PLATAFORMAS, ESTADOS_PUB, DEFAULT_PATH };
