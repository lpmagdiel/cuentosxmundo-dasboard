#!/usr/bin/env node
'use strict';
/**
 * Converts the old «panel-de-control.md» (and optionally «listado-cuentos.md») into the dashboard JSON format.
 *
 *   node scripts/panel-a-json.js panel-de-control.md [listado-cuentos.md] > datos.json
 *
 * Then import datos.json from the dashboard («Importar») or with:  npm run importar -- datos.json
 */
const fs = require('fs');

function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(s => s.trim());
}
const checked = s => /\[x\]/i.test(s || '');
const dash = s => (!s || s === '—' || s === '-' ? null : s);

function section(md, startRe, endRe) {
  const start = md.search(startRe);
  if (start < 0) return '';
  const rest = md.slice(start);
  const end = rest.slice(1).search(endRe);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

function pubState(isPublished) { return isPublished ? { estado: 'publicado' } : {}; }

function estadoOriginal(s) {
  if (/voces a medias/i.test(s)) return 'voces';
  if (/guion/i.test(s)) return 'guion';
  if (/listo|✅/.test(s)) return 'video';
  return 'idea';
}

function parseOriginales(md) {
  const sec = section(md, /^## 2\./m, /^## /m);
  const out = [];
  for (const line of sec.split('\n')) {
    const m = line.match(/^\|\s*O(\d+)\s*\|/);
    if (!m) continue;
    const c = cells(line);
    const [estilo, voces] = (dash(c[3]) || '').split('/').map(s => s && s.trim());
    const pubs = [];
    [['tiktok', c[7]], ['shorts', c[8]], ['youtube', c[9]]].forEach(([p, v]) => { if (checked(v)) pubs.push({ plataforma: p, estado: 'publicado' }); });
    out.push({
      codigo: 'O' + m[1], serie: 'original', numero: Number(m[1]), titulo: c[1], tema: dash(c[2]),
      estilo: estilo || null, voces: voces || null, estado: estadoOriginal(c[4]),
      dur_corto: dash(c[5]), dur_youtube: dash(c[6]), publicaciones: pubs,
    });
  }
  return out;
}

function parsePopulares(md) {
  const sec = section(md, /^## 3\./m, /^## /m);
  const out = [];
  for (const line of sec.split('\n')) {
    const m = line.match(/^\|\s*(\d+)\s*\|/);
    if (!m) continue;
    const c = cells(line);
    const guion = /✅/.test(c[2]);
    const video = checked(c[3]);
    const pubs = [];
    [['tiktok', c[4]], ['shorts', c[5]], ['youtube', c[6]]].forEach(([p, v]) => { if (checked(v)) pubs.push({ plataforma: p, estado: 'publicado' }); });
    out.push({
      codigo: 'P' + m[1], serie: 'popular', numero: Number(m[1]), titulo: c[1],
      estado: video ? 'video' : guion ? 'guion' : 'idea', publicaciones: pubs,
    });
  }
  return out;
}

// «- Campo: `texto`» or «- Campo: texto»
function field(block, name) {
  const re = new RegExp('^- ' + name + '[^:]*:\\s*(.+)$', 'mi');
  const m = block.match(re);
  if (!m) return null;
  let v = m[1].trim();
  const bt = v.match(/^`([^`]*)`$/);
  if (bt) return bt[1];
  const path = v.match(/^`([^`]+)`\s*(?:\((.*)\))?\.?$/);   // `portadas/x.jpg` («TEXTO»).
  if (path) return path[2] ? `${path[1]} — ${path[2]}` : path[1];
  const q = v.match(/^«(.*)»$/);
  if (q) return q[1];
  return v;
}

function parseTextos(md) {
  const sec = section(md, /^## 6\./m, /^## \d/m);
  const blocks = sec.split(/^### Nº\s*/m).slice(1);
  const map = {};
  for (const b of blocks) {
    const num = Number(b.match(/^(\d+)/)[1]);
    const part = name => {
      const i = b.search(new RegExp('^\\*\\*' + name + '\\*\\*\\s*$', 'm'));
      if (i < 0) return '';
      const rest = b.slice(i).split('\n').slice(1).join('\n');
      const j = rest.search(/^\*\*[^*]+\*\*\s*$/m);
      return j < 0 ? rest : rest.slice(0, j);
    };
    const tk = part('TikTok'); const sh = part('YouTube Shorts'); const yt = part('YouTube');
    const pubs = [];
    if (tk) pubs.push({ plataforma: 'tiktok', descripcion: field(tk, 'Descripción'), portada: field(tk, 'Portada'), comentario_fijado: field(tk, 'Comentario fijado') });
    if (sh) pubs.push({ plataforma: 'shorts', titulo: field(sh, 'Título'), descripcion: field(sh, 'Descripción') });
    if (yt) {
      const code = yt.match(/```\n?([\s\S]*?)```/);
      let descripcion = null; let capitulos = null;
      if (code) {
        const lines = code[1].trim().split('\n');
        const firstCh = lines.findIndex(l => /^\d+:\d{2}\s/.test(l.trim()));
        if (firstCh >= 0) {
          capitulos = lines.slice(firstCh).join('\n').trim();
          descripcion = lines.slice(0, firstCh).join('\n').trim();
        } else descripcion = code[1].trim();
      }
      pubs.push({ plataforma: 'youtube', titulo: field(yt, 'Título'), descripcion, capitulos,
        etiquetas: field(yt, 'Etiquetas'), portada: field(yt, 'Miniatura'), comentario_fijado: field(yt, 'Comentario fijado') });
    }
    map[num] = pubs.map(p => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null && v !== '')));
  }
  return map;
}

function parseListado(md) {
  // «27. ~~La ratita presumida (España, tradición oral)~~ ✅»
  const info = {};
  for (const line of md.split('\n')) {
    const m = line.match(/^(\d+)\.\s+(~~)?(.+?)(~~)?\s*(✅)?\s*$/);
    if (!m) continue;
    const t = m[3].match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    info[Number(m[1])] = { titulo: t ? t[1].trim() : m[3].trim(), origen: t ? t[2].trim() : null, hecho: !!m[5] };
  }
  return info;
}

function ajustes(md) {
  const out = {};
  const upd = md.match(/\*\*Última actualización:\*\*\s*(.+)/); if (upd) out.panel_actualizado = upd[1].trim();
  const saldo = md.match(/\*\*Saldo ElevenLabs[^*]*\*\*:?\s*(.+)/); if (saldo) out.saldo_elevenlabs = saldo[0].replace(/^- /, '').replace(/\*\*/g, '').trim();
  const voces = md.match(/^- \*\*Voces:\*\*\s*(.+)$/m); if (voces) out.voces = voces[1].replace(/\*\*/g, '').trim();
  const estilo = md.match(/^- \*\*Estilo visual predeterminado:\*\*\s*(.+)$/m); if (estilo) out.estilo_visual = estilo[1].replace(/\*\*/g, '').trim();
  const cal = section(md, /^## 5\./m, /^---|^## /m); if (cal) out.calendario = cal.replace(/^## 5\.[^\n]*\n/, '').trim();
  return out;
}

function main() {
  const [panelPath, listadoPath] = process.argv.slice(2);
  if (!panelPath) { console.error('Uso: node scripts/panel-a-json.js panel-de-control.md [listado-cuentos.md] > datos.json'); process.exit(1); }
  const md = fs.readFileSync(panelPath, 'utf8');
  const originales = parseOriginales(md);
  const populares = parsePopulares(md);
  const textos = parseTextos(md);
  for (const c of originales) {
    const t = textos[c.numero] || [];
    for (const p of t) {
      const existing = c.publicaciones.find(x => x.plataforma === p.plataforma);
      if (existing) Object.assign(existing, p); else c.publicaciones.push(p);
    }
  }
  if (listadoPath) {
    const info = parseListado(fs.readFileSync(listadoPath, 'utf8'));
    for (const c of populares) {
      const i = info[c.numero];
      if (!i) continue;
      if (i.origen) c.origen = i.origen;
      // the listado is newer than the panel: a ticked tale there has script, video and covers
      if (i.hecho && c.estado !== 'publicado') c.estado = 'video';
    }
  }
  const out = { formato: 'cuentosxmundo-dashboard', version: 1, origen: panelPath, ajustes: ajustes(md), cuentos: [...originales, ...populares] };
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

if (require.main === module) main();
module.exports = { parseOriginales, parsePopulares, parseTextos, parseListado };
