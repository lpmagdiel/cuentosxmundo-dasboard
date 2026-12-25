'use strict';
/* Dashboard «Cuentos por el mundo» — vanilla JS front-end over the local JSON API. */

const ESTADOS = { idea: 'Idea', guion: 'Guion', voces: 'Voces', video: 'Vídeo listo', publicado: 'Publicado' };
const PLATS = { tiktok: 'TikTok', shorts: 'Shorts', youtube: 'YouTube' };
const EPUB = { pendiente: 'Pendiente', programado: 'Programado', publicado: 'Publicado' };
const LIMITS = { tiktok: { descripcion: 4000 }, shorts: { titulo: 100, descripcion: 5000 }, youtube: { titulo: 100, descripcion: 5000, etiquetas: 500 } };

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtN = n => (n == null ? '—' : Number(n).toLocaleString('es-ES'));

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' }, ...opts,
    body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (error ? ' error' : '');
  clearTimeout(t._h); t._h = setTimeout(() => (t.className = ''), 2600);
}

function fmtFecha(s, conHora = true) {
  if (!s) return '';
  const d = new Date(s.length <= 10 ? s + 'T12:00' : s);
  if (isNaN(d)) return s;
  const o = { weekday: 'short', day: 'numeric', month: 'short' };
  if (conHora && s.length > 10) Object.assign(o, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleString('es-ES', o);
}
const badge = e => `<span class="badge e-${e}">${ESTADOS[e] || e}</span>`;
const chip = (estado, plat) => {
  const ico = estado === 'publicado' ? '✓' : estado === 'programado' ? '⏱' : '·';
  return `<span class="chip ${estado || ''}" title="${PLATS[plat]}: ${EPUB[estado] || 'Sin datos'}">${ico}</span>`;
};

/* ---------------- navigation ---------------- */
function show(view) {
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  ({ resumen: loadResumen, cuentos: loadCuentos, estadisticas: loadEstadisticas, calendario: loadCalendario, ajustes: loadAjustes })[view]?.();
  history.replaceState(null, '', '#' + view);
}
$$('.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));

/* ---------------- resumen ---------------- */
async function loadResumen() {
  const r = await api('/resumen');
  const count = (serie, estado) => r.porEstado.filter(x => (!serie || x.serie === serie) && (!estado || x.estado === estado)).reduce((a, x) => a + x.n, 0);
  const pub = plat => r.pubs.filter(x => x.plataforma === plat && x.estado === 'publicado').reduce((a, x) => a + x.n, 0);
  const vistas = r.metricas.reduce((a, x) => a + (x.vistas || 0), 0);
  const subs = r.metricas.reduce((a, x) => a + (x.suscriptores || 0), 0);
  const conVideo = count(null, 'video') + count(null, 'publicado');
  $('#kpis').innerHTML = `
    <div class="card"><div class="big">${r.totalCuentos}</div><div class="lbl">Cuentos en total</div>
      <div class="sub">${count('original')} de Tico · ${count('popular')} populares</div></div>
    <div class="card blue"><div class="big">${count(null, 'video')}</div><div class="lbl">Vídeos listos sin publicar del todo</div>
      <div class="sub">${conVideo} con vídeo · ${count(null, 'guion') + count(null, 'voces')} en preparación</div></div>
    <div class="card green"><div class="big">${pub('tiktok')} · ${pub('shorts')} · ${pub('youtube')}</div><div class="lbl">Publicados: TikTok · Shorts · YouTube</div>
      <div class="sub">${count(null, 'publicado')} cuentos en las tres plataformas</div></div>
    <div class="card pink"><div class="big">${fmtN(vistas)}</div><div class="lbl">Vistas (última medición)</div>
      <div class="sub">${r.metricas.map(m => `${PLATS[m.plataforma]} ${fmtN(m.vistas)}`).join(' · ') || 'Aún no hay métricas'}</div></div>
    <div class="card violet"><div class="big">${fmtN(subs)}</div><div class="lbl">Suscriptores ganados</div>
      <div class="sub">según las métricas anotadas</div></div>`;
  const li = (items, fn, vacio) => items.length ? items.map(fn).join('') : `<li class="empty">${vacio}</li>`;
  const listos = r.listosSinPublicar;
  $('#listos').innerHTML = li(listos.slice(0, 8), x => `<li data-cod="${x.codigo}"><b>${x.codigo}</b> ${esc(x.titulo)}</li>`, 'No hay vídeos pendientes de publicar.')
    + (listos.length > 8 ? `<li class="more" id="ver-listos">y ${listos.length - 8} más → ver en Cuentos</li>` : '');
  $('#ver-listos')?.addEventListener('click', () => { $('#f-estado').value = 'video'; show('cuentos'); });
  $('#proximas').innerHTML = li(r.proximas, x => `<li data-cod="${x.codigo}"><span class="plat ${x.plataforma}">${PLATS[x.plataforma]}</span><b>${x.codigo}</b> ${esc(x.titulo)}<span class="when">${fmtFecha(x.fecha_programada)}</span></li>`, 'No hay nada programado. Pon una fecha en la ficha de un cuento.');
  $('#ultimas').innerHTML = li(r.ultimas, x => `<li data-cod="${x.codigo}"><span class="plat ${x.plataforma}">${PLATS[x.plataforma]}</span><b>${x.codigo}</b> ${esc(x.titulo)}<span class="when">${fmtFecha(x.fecha_publicada, false)}</span></li>`, 'Todavía no has marcado nada como publicado.');
  $('#top').innerHTML = li(r.top, x => `<li data-cod="${x.codigo}"><span class="plat ${x.plataforma}">${PLATS[x.plataforma]}</span><b>${x.codigo}</b> ${esc(x.titulo)}<span class="when">${fmtN(x.vistas)} vistas</span></li>`, 'Anota métricas en la ficha de cada cuento para ver aquí los más vistos.');
  const aj = r.ajustes || {};
  const avisos = ['saldo_elevenlabs', 'panel_actualizado'].filter(k => aj[k]).map(k => `<p><b>${k.replace(/_/g, ' ')}:</b> ${esc(aj[k])}</p>`).join('');
  $('#avisos').innerHTML = avisos ? `<h3>Notas</h3>${avisos}` : '';
  $('#avisos').style.display = avisos ? '' : 'none';
}
document.addEventListener('click', e => {
  const li = e.target.closest('[data-cod]');
  if (li && !e.target.closest('dialog')) openCuento(li.dataset.cod);
});

/* ---------------- cuentos ---------------- */
let filtroTimer;
async function loadCuentos() {
  const params = new URLSearchParams();
  if ($('#f-q').value) params.set('q', $('#f-q').value);
  if ($('#f-serie').value) params.set('serie', $('#f-serie').value);
  if ($('#f-estado').value) params.set('estado', $('#f-estado').value);
  const rows = await api('/cuentos?' + params);
  $('#tabla-cuentos tbody').innerHTML = rows.length ? rows.map(c => `
    <tr data-cod="${c.codigo}">
      <td class="cod ${c.serie === 'original' ? 'serie-o' : 'serie-p'}">${c.codigo}</td>
      <td>${esc(c.titulo)}</td>
      <td class="tema">${esc(c.tema || c.origen || '')}</td>
      <td>${badge(c.estado)}</td>
      <td>${c.dur_corto || '—'}</td><td>${c.dur_youtube || '—'}</td>
      <td>${chip(c.pub_tiktok, 'tiktok')}</td><td>${chip(c.pub_shorts, 'shorts')}</td><td>${chip(c.pub_youtube, 'youtube')}</td>
      <td class="num">${c.vistas ? fmtN(c.vistas) : '—'}</td>
    </tr>`).join('') : '<tr><td colspan="10" class="empty">No hay cuentos con esos filtros. Importa un JSON o crea uno nuevo.</td></tr>';
}
$('#f-estado').innerHTML += Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('#f-q').addEventListener('input', () => { clearTimeout(filtroTimer); filtroTimer = setTimeout(loadCuentos, 200); });
$('#f-serie').addEventListener('change', loadCuentos);
$('#f-estado').addEventListener('change', loadCuentos);
$('#btn-nuevo').addEventListener('click', () => openCuento(null));

/* ---------------- detail dialog ---------------- */
let current = null; let currentTab = 'ficha';

function field(name, label, value, { type = 'text', wide = false, rows = 0, options = null, limit = 0, copy = false } = {}) {
  let input;
  if (options) input = `<select name="${name}">${Object.entries(options).map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
  else if (rows) input = `<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`;
  else input = `<input name="${name}" type="${type}" value="${esc(value)}">`;
  const extras = `${limit ? `<span class="counter" data-limit="${limit}"></span>` : ''}${copy ? `<button type="button" class="copy" data-copy="${name}">Copiar</button>` : ''}`;
  return `<label class="${wide ? 'wide' : ''}"><span>${label}<span>${extras}</span></span>${input}</label>`;
}

function formData(form) {
  const o = {};
  for (const el of form.elements) if (el.name) o[el.name] = el.value;
  return o;
}

async function openCuento(codigo) {
  current = codigo ? await api('/cuentos/' + encodeURIComponent(codigo)) : null;
  currentTab = 'ficha';
  renderDetalle();
  const d = $('#detalle');
  if (!d.open) d.showModal();
}

function renderDetalle() {
  const c = current;
  $('#d-titulo').textContent = c ? `${c.codigo} · ${c.titulo}` : 'Nuevo cuento';
  const tabs = [['ficha', 'Ficha']].concat(c ? Object.entries(PLATS).map(([k, v]) => {
    const p = c.publicaciones.find(x => x.plataforma === k);
    return [k, `${v} ${p && p.estado === 'publicado' ? '✓' : p && p.estado === 'programado' ? '⏱' : ''}`];
  }) : []);
  $('#d-tabs').innerHTML = tabs.map(([k, v]) => `<button type="button" data-tab="${k}" class="${k === currentTab ? 'active' : ''}">${v}</button>`).join('');
  $$('#d-tabs button').forEach(b => b.addEventListener('click', () => { currentTab = b.dataset.tab; renderDetalle(); }));
  $('#d-content').innerHTML = currentTab === 'ficha' ? fichaHTML(c) : pubHTML(c, currentTab);
  bindForm();
}

function fichaHTML(c = {}) {
  c = c || {};
  return `<form id="f-ficha" class="form">
    ${field('codigo', 'Código (O18, P31…)', c.codigo, {})}
    ${field('titulo', 'Título', c.titulo, {})}
    ${field('serie', 'Serie', c.serie || 'original', { options: { original: 'Aprende con Tico', popular: 'Cuento popular' } })}
    ${field('estado', 'Estado', c.estado || 'idea', { options: ESTADOS })}
    ${field('tema', 'Qué enseña / moraleja', c.tema, {})}
    ${field('origen', 'Origen (país, tradición o autor)', c.origen, {})}
    ${field('estilo', 'Estilo visual', c.estilo, {})}
    ${field('voces', 'Voces', c.voces, {})}
    ${field('escenario', 'Escenario', c.escenario, {})}
    ${field('dur_corto', 'Duración corto', c.dur_corto, {})}
    ${field('dur_youtube', 'Duración YouTube', c.dur_youtube, {})}
    ${field('archivo_corto', 'Archivo corto', c.archivo_corto, {})}
    ${field('archivo_youtube', 'Archivo YouTube', c.archivo_youtube, {})}
    ${field('portada_vertical', 'Portada vertical', c.portada_vertical, {})}
    ${field('portada_horizontal', 'Portada horizontal', c.portada_horizontal, {})}
    ${field('notas', 'Notas', c.notas, { wide: true, rows: 3 })}
  </form>
  <div class="actions">
    ${current ? '<button type="button" class="danger" id="btn-borrar">Borrar cuento</button>' : ''}
    <button type="button" class="primary" id="btn-guardar-ficha">Guardar</button>
  </div>`;
}

function pubHTML(c, plat) {
  const p = c.publicaciones.find(x => x.plataforma === plat) || {};
  const L = LIMITS[plat] || {};
  const yt = plat === 'youtube';
  const met = p.metricas || [];
  return `<form id="f-pub" class="form">
    ${field('estado', 'Estado', p.estado || 'pendiente', { options: EPUB })}
    ${field('fecha_programada', 'Fecha programada', p.fecha_programada, { type: 'datetime-local' })}
    ${field('fecha_publicada', 'Fecha publicada', p.fecha_publicada, { type: 'date' })}
    ${field('url', 'Enlace', p.url, { type: 'url' })}
    ${plat !== 'tiktok' ? field('titulo', 'Título', p.titulo, { wide: true, limit: L.titulo, copy: true }) : ''}
    ${field('descripcion', 'Descripción', p.descripcion, { wide: true, rows: yt ? 7 : 4, limit: L.descripcion, copy: true })}
    ${yt ? field('capitulos', 'Capítulos (van al final de la descripción)', p.capitulos, { wide: true, rows: 6, copy: true }) : ''}
    ${yt ? field('etiquetas', 'Etiquetas', p.etiquetas, { wide: true, rows: 2, limit: L.etiquetas, copy: true }) : ''}
    ${plat !== 'shorts' ? field('comentario_fijado', 'Comentario fijado', p.comentario_fijado, { wide: true, copy: true }) : ''}
    ${field('portada', plat === 'youtube' ? 'Miniatura' : 'Portada', p.portada, { wide: true })}
    ${field('notas', 'Notas', p.notas, { wide: true, rows: 2 })}
  </form>
  <div class="actions">
    ${yt ? '<button type="button" id="btn-copiar-todo">Copiar descripción + capítulos</button>' : ''}
    <button type="button" id="btn-publicado">Marcar como publicado hoy</button>
    <button type="button" class="primary" id="btn-guardar-pub">Guardar</button>
  </div>
  <h3 class="mt">Métricas</h3>
  ${p.id ? `<div class="scroll"><table class="metricas">
    <thead><tr><th>Fecha</th><th>Vistas</th><th>Me gusta</th><th>Comentarios</th><th>Compartidos</th><th>Suscriptores</th><th>Retención %</th><th>Horas</th><th>Impresiones</th><th>CTR %</th><th></th></tr></thead>
    <tbody>
      ${met.map(m => `<tr><td>${m.fecha}</td><td>${fmtN(m.vistas)}</td><td>${fmtN(m.me_gusta)}</td><td>${fmtN(m.comentarios)}</td><td>${fmtN(m.compartidos)}</td><td>${fmtN(m.suscriptores)}</td><td>${fmtN(m.retencion)}</td><td>${fmtN(m.horas)}</td><td>${fmtN(m.impresiones)}</td><td>${fmtN(m.ctr)}</td>
        <td><button type="button" class="small danger" data-delmet="${m.id}">✕</button></td></tr>`).join('')}
      <tr id="met-new">
        <td><input type="date" name="fecha" value="${new Date().toISOString().slice(0, 10)}"></td>
        <td><input type="number" min="0" name="vistas"></td><td><input type="number" min="0" name="me_gusta"></td>
        <td><input type="number" min="0" name="comentarios"></td><td><input type="number" min="0" name="compartidos"></td>
        <td><input type="number" min="0" name="suscriptores"></td><td><input type="number" min="0" max="100" step="0.1" name="retencion"></td>
        <td><input type="number" min="0" step="any" name="horas"></td><td><input type="number" min="0" name="impresiones"></td><td><input type="number" min="0" max="100" step="any" name="ctr"></td>
        <td><button type="button" class="small primary" id="btn-add-met">Añadir</button></td>
      </tr>
    </tbody></table></div>
    <p class="hint">Si anotas otra medición con la misma fecha, se sustituye.</p>`
    : '<p class="hint">Guarda la publicación para poder anotar métricas.</p>'}`;
}

function bindForm() {
  $$('#d-content [data-limit]').forEach(span => {
    const input = span.closest('label').querySelector('input,textarea');
    const upd = () => { const n = input.value.length; const max = Number(span.dataset.limit); span.textContent = `${n}/${max}`; span.classList.toggle('over', n > max); };
    input.addEventListener('input', upd); upd();
  });
  $$('#d-content [data-copy]').forEach(b => b.addEventListener('click', () => {
    const v = $(`#d-content [name="${b.dataset.copy}"]`).value;
    navigator.clipboard.writeText(v).then(() => toast('Copiado'), () => toast('No se pudo copiar', true));
  }));
  $('#btn-guardar-ficha')?.addEventListener('click', guardarFicha);
  $('#btn-borrar')?.addEventListener('click', borrarCuento);
  $('#btn-guardar-pub')?.addEventListener('click', () => guardarPub());
  $('#btn-publicado')?.addEventListener('click', () => guardarPub({ estado: 'publicado', fecha_publicada: new Date().toISOString().slice(0, 10) }));
  $('#btn-copiar-todo')?.addEventListener('click', () => {
    const f = formData($('#f-pub'));
    navigator.clipboard.writeText([f.descripcion, f.capitulos].filter(Boolean).join('\n\n')).then(() => toast('Descripción y capítulos copiados'));
  });
  $('#btn-add-met')?.addEventListener('click', addMetrica);
  $$('[data-delmet]').forEach(b => b.addEventListener('click', async () => {
    await api('/metricas/' + b.dataset.delmet, { method: 'DELETE' });
    await refreshCurrent(); toast('Medición borrada');
  }));
}

async function refreshCurrent() {
  current = await api('/cuentos/' + encodeURIComponent(current.codigo));
  renderDetalle(); refreshViews();
}
function refreshViews() {
  const v = $('.view.active').id.replace('view-', '');
  if (v === 'cuentos') loadCuentos(); else if (v === 'resumen') loadResumen(); else if (v === 'calendario') loadCalendario();
}

async function guardarFicha() {
  const f = formData($('#f-ficha'));
  try {
    if (!f.codigo || !f.titulo) throw new Error('El código y el título son obligatorios.');
    if (current && f.codigo.toUpperCase() !== current.codigo) throw new Error('El código no se puede cambiar. Crea un cuento nuevo si lo necesitas.');
    if (!current) {
      const exists = await fetch('/api/cuentos/' + encodeURIComponent(f.codigo));
      if (exists.ok) throw new Error(`Ya existe un cuento con el código ${f.codigo.toUpperCase()}.`);
    }
    const r = await api('/cuentos/' + encodeURIComponent(f.codigo), { method: 'PUT', body: f });
    current = await api('/cuentos/' + encodeURIComponent(r.cuento.codigo));
    renderDetalle(); refreshViews(); toast('Cuento guardado');
  } catch (e) { toast(e.message, true); }
}

async function borrarCuento() {
  if (!confirm(`¿Borrar ${current.codigo} «${current.titulo}» con todas sus publicaciones y métricas?`)) return;
  await api('/cuentos/' + encodeURIComponent(current.codigo), { method: 'DELETE' });
  $('#detalle').close(); refreshViews(); toast('Cuento borrado');
}

async function guardarPub(extra = {}) {
  const f = { ...formData($('#f-pub')), ...extra };
  try {
    await api(`/cuentos/${encodeURIComponent(current.codigo)}/publicaciones/${currentTab}`, { method: 'PUT', body: f });
    await refreshCurrent(); toast(extra.estado === 'publicado' ? `${PLATS[currentTab]}: marcado como publicado` : 'Publicación guardada');
  } catch (e) { toast(e.message, true); }
}

async function addMetrica() {
  const p = current.publicaciones.find(x => x.plataforma === currentTab);
  const row = $('#met-new');
  const body = {};
  $$('input', row).forEach(i => { if (i.value !== '') body[i.name] = i.value; });
  if (Object.keys(body).length <= 1) return toast('Escribe al menos un dato (vistas, me gusta…)', true);
  try {
    await api(`/publicaciones/${p.id}/metricas`, { method: 'POST', body });
    await refreshCurrent(); toast('Métricas guardadas');
  } catch (e) { toast(e.message, true); }
}

/* ---------------- calendario ---------------- */
async function loadCalendario() {
  const rows = await api('/calendario');
  if (!rows.length) { $('#cal').innerHTML = '<p class="empty">No hay fechas todavía. Abre un cuento y pon una fecha programada en TikTok, Shorts o YouTube.</p>'; return; }
  const byMonth = {};
  for (const r of rows) {
    const f = r.fecha_programada || r.fecha_publicada;
    const k = f.slice(0, 7);
    (byMonth[k] = byMonth[k] || []).push({ ...r, f });
  }
  const hoy = new Date().toISOString().slice(0, 10);
  $('#cal').innerHTML = Object.entries(byMonth).map(([k, items]) => {
    const name = new Date(k + '-15').toLocaleString('es-ES', { month: 'long', year: 'numeric' });
    return `<div class="cal-month"><h4>${name}</h4>${items.map(r => `
      <div class="cal-item" data-cod="${r.codigo}" style="${r.f.slice(0, 10) < hoy && r.estado !== 'publicado' ? 'background:#FFF5F3' : ''}">
        <span>${fmtFecha(r.f)}</span>
        <span class="plat ${r.plataforma}">${PLATS[r.plataforma]}</span>
        <span><b>${r.codigo}</b> ${esc(r.cuento)}</span>
        <span class="badge e-${r.estado === 'publicado' ? 'publicado' : r.estado === 'programado' ? 'guion' : 'idea'}">${EPUB[r.estado]}</span>
      </div>`).join('')}</div>`;
  }).join('');
}

/* ---------------- importar ---------------- */
$('#imp-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (file) $('#imp-text').value = await file.text();
});
$('#btn-importar').addEventListener('click', async () => {
  const txt = $('#imp-text').value.trim();
  if (!txt) return toast('Elige un archivo o pega el JSON', true);
  let data;
  try { data = JSON.parse(txt); } catch (e) { return toast('El JSON no es válido: ' + e.message, true); }
  const modo = $('input[name=modo]:checked').value;
  if (modo === 'reemplazar' && !confirm('Esto borra todos los datos actuales y carga solo el archivo. ¿Seguir?')) return;
  try {
    const r = await api('/importar?modo=' + modo, { method: 'POST', body: data });
    $('#imp-res').textContent =
      `Cuentos: ${r.cuentos.creados} nuevos, ${r.cuentos.actualizados} actualizados\n` +
      `Publicaciones: ${r.publicaciones.creadas} nuevas, ${r.publicaciones.actualizadas} actualizadas\n` +
      `Métricas: ${r.metricas.creadas} nuevas, ${r.metricas.actualizadas} actualizadas\n` +
      (r.canal.creadas + r.canal.actualizadas ? `Datos del canal: ${r.canal.creadas} nuevos, ${r.canal.actualizadas} actualizados\n` : '') +
      (r.ajustes ? `Ajustes: ${r.ajustes}\n` : '') +
      (r.errores.length ? `\nAvisos:\n- ${r.errores.join('\n- ')}` : '');
    toast('Importación terminada');
  } catch (e) { toast(e.message, true); }
});

/* ---------------- ajustes ---------------- */
async function loadAjustes() {
  const aj = await api('/ajustes');
  renderAjustes(aj);
}
function renderAjustes(aj) {
  $('#ajustes-list').innerHTML = Object.entries(aj).map(([k, v]) => `
    <div class="aj-row"><b>${esc(k)}</b><textarea data-k="${esc(k)}" rows="${Math.min(8, Math.max(1, Math.ceil(String(v).length / 90)))}">${esc(v)}</textarea>
    <button type="button" class="small danger" data-delaj="${esc(k)}">✕</button></div>`).join('') || '<p class="empty">No hay ajustes guardados.</p>';
  $$('[data-delaj]').forEach(b => b.addEventListener('click', () => { b.closest('.aj-row').querySelector('textarea').value = ''; b.closest('.aj-row').style.opacity = .4; }));
}
$('#aj-add').addEventListener('click', () => {
  const k = $('#aj-clave').value.trim().replace(/\s+/g, '_');
  if (!k) return;
  const cur = {}; $$('#ajustes-list textarea').forEach(t => (cur[t.dataset.k] = t.value));
  cur[k] = cur[k] || ''; renderAjustes(cur); $('#aj-clave').value = '';
  $(`#ajustes-list textarea[data-k="${k}"]`)?.focus();
});
$('#aj-save').addEventListener('click', async () => {
  const o = {}; $$('#ajustes-list textarea').forEach(t => (o[t.dataset.k] = t.value));
  try { renderAjustes(await api('/ajustes', { method: 'PUT', body: o })); toast('Ajustes guardados'); } catch (e) { toast(e.message, true); }
});

/* ---------------- start ---------------- */
show(location.hash.slice(1) || 'resumen');
