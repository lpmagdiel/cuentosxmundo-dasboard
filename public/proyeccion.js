'use strict';
/* Proyección hacia la monetización. Sin dependencias: lo usan el navegador y las pruebas.
 * Modelo: las horas diarias de vídeos largos crecen un % fijo al mes; las horas que cuentan son las de los
 * últimos 365 días; los suscriptores crecen en proporción a las horas nuevas. Son escenarios, no predicciones. */
(function (root) {
  const DIA = 86400000;
  const MES = 365.25 / 12;
  const toDay = s => Math.round(Date.parse(s + 'T00:00:00Z') / DIA);
  const toISO = d => new Date(d * DIA).toISOString().slice(0, 10);

  // Punto de partida a partir de las mediciones del canal. null si faltan horas o hay menos de 5 días de historia.
  // estreno: fecha del primer vídeo publicado, por si el canal empezó antes de la primera medición.
  function base(canal, estreno = null) {
    const med = canal.filter(r => r.horas_largos != null);
    if (!med.length) return null;
    const ult = med[med.length - 1];
    const primer = canal.find(r => (r.vistas_dia || 0) > 0 || (r.vistas || 0) > 0 || (r.horas_largos || 0) > 0) || ult;
    const desde = estreno && estreno < primer.fecha ? estreno : primer.fecha;
    const inicio = toDay(desde);
    const fin = toDay(ult.fecha);
    // Dos mediciones muy seguidas dan un ritmo engañoso: se compara con la última de hace 5 días o más.
    const ant = med.filter(r => fin - toDay(r.fecha) >= 5).pop();
    if (!ant && fin - inicio < 5) return null;
    const conSubs = canal.filter(r => r.suscriptores != null);
    const subs = conSubs.length ? conSubs[conSubs.length - 1].suscriptores : null;
    const ambos = med.filter(r => r.suscriptores != null && r.horas_largos > 0).pop(); // misma fecha para las dos cifras
    const ritmo = ant ? (ult.horas_largos - ant.horas_largos) / (fin - toDay(ant.fecha)) : ult.horas_largos / (fin - inicio + 1);
    return {
      fecha: ult.fecha, desde: ant ? ant.fecha : desde, horas: ult.horas_largos, suscriptores: subs,
      ritmo: Math.max(0, ritmo), subsPorHora: ambos ? ambos.suscriptores / ambos.horas_largos : null, inicio, fin,
      mediciones: med.length,
    };
  }

  // Serie diaria simulada. crecimiento: 0.2 = +20 % al mes.
  function proyectar(b, crecimiento, { dias = 1095, metaHoras = 8000, metaSubs = 1000 } = {}) {
    const n0 = Math.max(1, b.fin - b.inicio + 1);
    const porDia = Array(n0).fill(b.horas / n0); // las horas ya hechas, repartidas por igual
    let ventana = b.horas;
    let subs = b.suscriptores;
    const out = { crecimiento, puntos: [{ fecha: b.fecha, horas: ventana, suscriptores: subs }], fechaHoras: null, fechaSubs: null };
    if (ventana >= metaHoras) out.fechaHoras = b.fecha;
    if (subs != null && subs >= metaSubs) out.fechaSubs = b.fecha;
    for (let d = 1; d <= dias; d++) {
      const h = Math.min(b.ritmo * Math.pow(1 + crecimiento, d / MES), 1e6);
      porDia.push(h);
      ventana += h;
      if (porDia.length > 365) ventana -= porDia[porDia.length - 366];
      if (subs != null && b.subsPorHora != null) subs += h * b.subsPorHora;
      const fecha = toISO(b.fin + d);
      if (!out.fechaHoras && ventana >= metaHoras) out.fechaHoras = fecha;
      if (!out.fechaSubs && subs != null && subs >= metaSubs) out.fechaSubs = fecha;
      out.puntos.push({ fecha, horas: ventana, suscriptores: subs });
    }
    // Monetizar exige las dos cosas a la vez; con un ritmo que no baja, una meta alcanzada se mantiene.
    out.fechaMonetizar = out.fechaHoras && out.fechaSubs ? (out.fechaHoras > out.fechaSubs ? out.fechaHoras : out.fechaSubs) : null;
    return out;
  }

  const api = { base, proyectar, toDay, toISO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Proyeccion = api;
})(typeof window !== 'undefined' ? window : globalThis);
