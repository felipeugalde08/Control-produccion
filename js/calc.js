// Cálculos de producción. Sin dependencias: se prueba con `node test/calc.test.mjs`.

export const num = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const nfs = {};
const nf = d => (nfs[d] ??= new Intl.NumberFormat('es-CL', { maximumFractionDigits: d }));
export const fmt = (v, d = 1) => (v == null || !Number.isFinite(v)) ? '—' : nf(d).format(v);
export const fmt0 = v => fmt(v, 0);
export const pct = (v, d = 1) => (v == null || !Number.isFinite(v)) ? '—' : nf(d).format(v * 100) + '%';
const pad = x => String(x).padStart(2, '0');
export const hora = ms => { if (!ms) return '—'; const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
export const fechaCorta = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : (s || 'Sin fecha'); };
export const hoy = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const aInputLocal = ms => { if (!ms) return ''; const d = new Date(ms); return `${hoy(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const deInputLocal = s => { if (!s) return null; const t = new Date(s).getTime(); return Number.isFinite(t) ? t : null; };
export const duracion = min => { if (min == null || !Number.isFinite(min)) return '—'; const m = Math.max(0, Math.round(min)); const h = Math.floor(m / 60); return h ? `${h} h ${pad(m % 60)} min` : `${m} min`; };

/** Inicio y fin de un turno a partir de su fecha y horario (HH:MM). Si el fin es antes del inicio, cruza medianoche. */
export function horario(fecha, horaInicio, horaFin) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha || '');
  if (!m || !horaInicio || !horaFin) return { inicio: null, fin: null };
  const [h1, m1] = horaInicio.split(':').map(Number), [h2, m2] = horaFin.split(':').map(Number);
  const inicio = new Date(+m[1], +m[2] - 1, +m[3], h1, m1).getTime();
  let fin = new Date(+m[1], +m[2] - 1, +m[3], h2, m2).getTime();
  if (fin <= inicio) fin = new Date(+m[1], +m[2] - 1, +m[3] + 1, h2, m2).getTime();
  return { inicio, fin };
}

/** Bolsas buenas a partir de las lecturas del contador. Una lectura marcada `reinicio` suma lo acumulado antes del reinicio. */
export function bolsasBuenas(lecturas) {
  let acumulado = 0, previo = 0;
  for (const l of ordenarLecturas(lecturas)) { if (l.reinicio) acumulado += previo; previo = num(l.c); }
  return acumulado + previo;
}
export const ordenarLecturas = l => [...(l || [])].sort((a, b) => num(a.t) - num(b.t));

export function metaBolsas(t) {
  return num(t.metaBolsas) || (num(t.metaCajas) && num(t.bolsasPorCaja) ? num(t.metaCajas) * num(t.bolsasPorCaja) : 0);
}

/** Minutos detenidos dentro de [desde, hasta]. Fusiona solapamientos para no descontar dos veces. Una detención abierta llega hasta `hasta`. */
export function minutosDetenidos(detenciones, desde, hasta) {
  if (!desde || !hasta || hasta <= desde) return 0;
  const r = (detenciones || [])
    .map(d => [Math.max(num(d.inicio), desde), Math.min(d.fin ? num(d.fin) : hasta, hasta)])
    .filter(([a, b]) => a && b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, a = null, b = null;
  for (const [x, y] of r) {
    if (a === null) { a = x; b = y; } else if (x <= b) b = Math.max(b, y); else { total += b - a; a = x; b = y; }
  }
  if (a !== null) total += b - a;
  return total / 60000;
}

/** Inicio y término de la producción (no del turno). */
export function ventana(t) {
  const inicio = num(t.inicio) || null, fin = num(t.fin) || null;
  const inicioProd = num(t.inicioProduccion) || inicio;
  let finProd = num(t.finProduccion) || fin;
  if (inicioProd && finProd && finProd <= inicioProd) finProd = fin;
  return { inicioProd, finProd };
}
/** Fecha y hora para una hora HH:MM escrita dentro de un turno (resuelve los turnos que cruzan medianoche). */
export function horaEnTurno(t, hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); if (!m || !num(t.inicio)) return null;
  const base = new Date(num(t.inicio));
  const cand = [-1, 0, 1].map(d => new Date(base.getFullYear(), base.getMonth(), base.getDate() + d, +m[1], +m[2]).getTime());
  const centro = (num(t.inicio) + (num(t.fin) || num(t.inicio))) / 2;
  return cand.sort((a, b) => Math.abs(a - centro) - Math.abs(b - centro))[0];
}

export const estaCerrado = t => String(t.estado || '').toLowerCase() === 'finalizado';
export const detencionAbierta = t => (t.detenciones || []).find(d => !d.fin) || null;

/**
 * Indicadores en vivo de un turno.
 * Las velocidades se miden hasta la hora de la última lectura (no hasta "ahora"), para que una lectura
 * antigua no haga parecer más lenta la línea. La velocidad necesaria sí usa el tiempo que queda desde ahora.
 */
export function calcTurno(t, ahora = Date.now()) {
  const lecturas = ordenarLecturas(t.lecturas);
  const bolsas = bolsasBuenas(lecturas);
  const ultima = lecturas[lecturas.length - 1] || null;
  const tL = ultima ? num(ultima.t) : null;
  const per = num(t.bolsasPorCaja), meta = metaBolsas(t);
  const cerrado = estaCerrado(t);
  const inicio = num(t.inicio) || null, fin = num(t.fin) || null;
  // Ventana de producción: desde que la línea parte hasta el término anticipado.
  // Sin datos, se usa el horario del turno.
  const { inicioProd, finProd } = ventana(t);
  const ref = cerrado ? (num(t.cierreReal) || tL || ahora) : ahora;
  const detenidoMin = inicioProd ? minutosDetenidos(t.detenciones, inicioProd, ref) : 0;
  const transcurrido = inicio && ref > inicio ? (ref - inicio) / 60000 : null;

  let general = null, efectiva = null, disponibilidad = null;
  if (inicioProd && tL && tL > inicioProd) {
    const el = (tL - inicioProd) / 60000, run = el - minutosDetenidos(t.detenciones, inicioProd, tL);
    if (el >= 1) { general = bolsas / el; disponibilidad = Math.max(0, Math.min(1, run / el)); }
    if (run >= 1) efectiva = bolsas / run;
  }
  const restanteDesdeLectura = !cerrado && finProd && tL ? Math.max(0, (finProd - Math.max(tL, inicioProd || tL)) / 60000) : 0;
  const detenidoDesdeLectura = !cerrado && tL ? minutosDetenidos(t.detenciones, tL, Math.min(ahora, finProd || ahora)) : 0;
  const realista = general != null ? bolsas + general * restanteDesdeLectura : null;
  const sinDetenciones = efectiva != null ? bolsas + efectiva * Math.max(0, restanteDesdeLectura - detenidoDesdeLectura) : null;
  const restante = !cerrado && finProd ? Math.max(0, (finProd - Math.max(ahora, inicioProd || ahora)) / 60000) : null;
  const pendientes = meta ? Math.max(0, meta - bolsas) : null;
  const necesaria = meta && restante > 0 ? pendientes / restante : null;
  const esperadoAhora = meta && inicioProd && finProd > inicioProd ? meta * Math.min(1, Math.max(0, ((cerrado ? finProd : ahora) - inicioProd) / (finProd - inicioProd))) : null;

  return {
    bolsas, meta, per, cerrado, inicio, fin, ultima, tL,
    cajas: per ? bolsas / per : null,
    pendientes, avance: meta ? bolsas / meta : null,
    detenidoMin, transcurrido, disponibilidad, general, efectiva, necesaria, restante,
    realista, realistaPct: realista != null && meta ? realista / meta : null,
    sinDetenciones, sinDetencionesPct: sinDetenciones != null && meta ? sinDetenciones / meta : null,
    esperadoAhora, vencido: !cerrado && fin && ahora > fin,
    inicioProd, finProd, produccionTerminada: !cerrado && finProd && ahora >= finProd,
    lineaPartio: !!num(t.inicioProduccion),
    arranqueTardio: num(t.inicioProduccion) && inicio ? Math.max(0, (num(t.inicioProduccion) - inicio) / 60000) : null,
    cierreAnticipado: fin && finProd ? Math.max(0, (fin - finProd) / 60000) : 0,
    minutosDesdeLectura: tL ? (ahora - tL) / 60000 : null,
    detencionAbierta: detencionAbierta(t),
  };
}

export const CONFIG_BASE = {
  pesos: { cumplimiento: 0.4, rendimiento: 0.3, mermaCajas: 0.1, mermaBolsas: 0.2 },
  metaRendimiento: 0.95, verde: 0.95, amarillo: 0.85,
};
export function config(c) {
  c = c || {};
  return { ...CONFIG_BASE, ...c, pesos: { ...CONFIG_BASE.pesos, ...(c.pesos || {}) } };
}

export const NOMBRES_KPI = { cumplimiento: 'Cumplimiento meta', rendimiento: 'Rendimiento fruta', mermaCajas: 'Control merma cajas', mermaBolsas: 'Control merma bolsas' };

/**
 * KPI ponderado (misma fórmula que la versión de Apps Script):
 * cumplimiento = bolsas / meta (o kg / meta kg), rendimiento = (kg envasados / kg a proceso) / meta de rendimiento,
 * merma cajas = cajas producidas / consumidas, merma bolsas = bolsas buenas / consumidas. Todos topados en 100%.
 * Solo se califica cuando están los cuatro componentes; si falta alguno se informa cuál.
 */
export function kpi(t, cfgIn) {
  const cfg = config(cfgIn);
  const meta = metaBolsas(t), bolsas = bolsasBuenas(t.lecturas);
  const kg = num(t.kgEnvasados), metaKg = num(t.metaKg), proc = num(t.kgProceso);
  const bc = num(t.bolsasConsumidas), cp = num(t.cajasProducidas), cc = num(t.cajasConsumidas);
  const rendReal = proc ? kg / proc : null;
  const comp = {
    cumplimiento: meta ? Math.min(bolsas / meta, 1) : (metaKg ? Math.min(kg / metaKg, 1) : null),
    rendimiento: rendReal == null ? null : Math.min(Math.max(rendReal / (cfg.metaRendimiento || 1), 0), 1),
    mermaCajas: cc ? Math.min(cp / cc, 1) : null,
    mermaBolsas: bc ? Math.min(bolsas / bc, 1) : null,
  };
  const faltan = Object.keys(comp).filter(k => comp[k] == null);
  const pesoTotal = Object.values(cfg.pesos).reduce((a, b) => a + num(b), 0) || 1;
  const total = faltan.length ? null : Object.keys(comp).reduce((s, k) => s + comp[k] * num(cfg.pesos[k]), 0) / pesoTotal;
  const puntosPerdidos = Object.fromEntries(Object.keys(comp).map(k => [k, comp[k] == null ? null : (1 - comp[k]) * num(cfg.pesos[k]) / pesoTotal * 100]));
  return { ...comp, rendReal, total, faltan, puntosPerdidos };
}

/**
 * Rendimiento real y mermas de un turno.
 * Merma kg = (kg a proceso − kg envasados) / kg a proceso.
 * Merma bolsas = (bolsas consumidas − bolsas buenas) / bolsas consumidas.
 * Merma cajas = (cajas consumidas − cajas producidas) / cajas consumidas.
 * Sin el dato base (proceso o consumidas) queda en null.
 */
export function mermas(t) {
  const proc = num(t.kgProceso), kg = num(t.kgEnvasados), bc = num(t.bolsasConsumidas), cc = num(t.cajasConsumidas);
  const m = (perdida, base) => base > 0 ? { cant: Math.max(0, perdida), pct: Math.max(0, perdida) / base } : { cant: null, pct: null };
  return {
    rendimiento: proc > 0 ? kg / proc : null,
    kg: m(proc - kg, proc), bolsas: m(bc - bolsasBuenas(t.lecturas), bc), cajas: m(cc - num(t.cajasProducidas), cc),
  };
}
/** Rendimiento y mermas ponderados de varios turnos (suma de pérdidas / suma de bases, solo turnos con dato). */
export function mermasTotales(turnos) {
  const s = { proc: 0, kg: 0, bc: 0, bb: 0, cc: 0, cp: 0, nK: 0, nB: 0, nC: 0 };
  for (const t of turnos) {
    if (num(t.kgProceso) > 0) { s.proc += num(t.kgProceso); s.kg += num(t.kgEnvasados); s.nK++; }
    if (num(t.bolsasConsumidas) > 0) { s.bc += num(t.bolsasConsumidas); s.bb += bolsasBuenas(t.lecturas); s.nB++; }
    if (num(t.cajasConsumidas) > 0) { s.cc += num(t.cajasConsumidas); s.cp += num(t.cajasProducidas); s.nC++; }
  }
  const m = (perdida, base, n) => base > 0 ? { cant: Math.max(0, perdida), pct: Math.max(0, perdida) / base, n } : { cant: null, pct: null, n };
  return { rendimiento: s.proc > 0 ? s.kg / s.proc : null, nRend: s.nK, kg: m(s.proc - s.kg, s.proc, s.nK), bolsas: m(s.bc - s.bb, s.bc, s.nB), cajas: m(s.cc - s.cp, s.cc, s.nC) };
}

/** Pérdidas físicas en sus propias unidades (no se suman entre sí). */
export function perdidas(t) {
  const proc = num(t.kgProceso), kg = num(t.kgEnvasados), bc = num(t.bolsasConsumidas), cc = num(t.cajasConsumidas);
  return {
    fruta: proc > 0 ? Math.max(0, proc - kg) : null,
    bolsas: bc > 0 ? Math.max(0, bc - bolsasBuenas(t.lecturas)) : null,
    cajas: cc > 0 ? Math.max(0, cc - num(t.cajasProducidas)) : null,
  };
}

/** Color del semáforo: 'verde' | 'amarillo' | 'rojo' | 'gris'. */
export function color(v, cfgIn) {
  const cfg = config(cfgIn);
  if (v == null || !Number.isFinite(v)) return 'gris';
  return v >= cfg.verde ? 'verde' : v >= cfg.amarillo ? 'amarillo' : 'rojo';
}

/** Cumplimiento que muestra el semáforo: real si el turno está finalizado, proyectado si sigue en curso. */
export function cumplimientoSemaforo(t, cfgIn, ahora = Date.now()) {
  const c = calcTurno(t, ahora);
  if (c.cerrado) return { valor: kpi(t, cfgIn).cumplimiento, proyectado: false };
  return { valor: c.realistaPct, proyectado: true };
}

export function textoWhatsApp(t, ahora = Date.now()) {
  const c = calcTurno(t, ahora);
  const v = (x, suf = '') => x == null ? 'Sin datos' : fmt(x) + suf;
  const lineas = [
    '*RESUMEN DE PRODUCCIÓN*',
    `Fecha: ${fechaCorta(t.fecha)} · Turno: ${t.turno || '—'}`,
    `Operador: ${t.operador || '—'}`,
    `Cliente / producto: ${t.cliente || '—'} / ${t.producto || '—'}`,
    `Horario: ${hora(c.inicio)}–${hora(c.fin)} · Producción: ${hora(c.inicioProd)}–${hora(c.finProd)} · Estado: ${t.estado || '—'}`,
    `Última lectura: ${c.tL ? hora(c.tL) : 'sin lecturas'}`,
    '', '*Avance*',
    `Meta: ${c.meta ? fmt0(c.meta) + ' bolsas' : 'Sin meta'}`,
    `Bolsas buenas: ${fmt0(c.bolsas)} (${c.meta ? pct(c.avance) : 'sin meta'})`,
    `Cajas equivalentes: ${c.per ? fmt(c.cajas) : 'Sin conversión'}`,
    `Bolsas pendientes: ${c.meta ? fmt0(c.pendientes) : 'Sin meta'}`,
    '', '*Velocidad y detenciones*',
    `Detenciones: ${fmt0(c.detenidoMin)} min${c.detencionAbierta ? ' (línea detenida ahora)' : ''}`,
    `Disponibilidad: ${pct(c.disponibilidad)}`,
    `Velocidad general: ${v(c.general, ' bol/min')}`,
    `Velocidad efectiva: ${v(c.efectiva, ' bol/min')}`,
  ];
  if (!c.cerrado) lineas.push(`Velocidad necesaria: ${v(c.necesaria, ' bol/min')}`, '', '*Proyección de cierre*',
    `Realista: ${c.realista == null ? 'Sin datos' : fmt0(c.realista) + ' bolsas / ' + pct(c.realistaPct)}`,
    `Sin nuevas detenciones: ${c.sinDetenciones == null ? 'Sin datos' : fmt0(c.sinDetenciones) + ' bolsas / ' + pct(c.sinDetencionesPct)}`);
  lineas.push('', 'Enviado ' + fechaCorta(hoy(new Date(ahora))) + ' ' + hora(ahora) + '. Proyecciones estimadas.');
  return lineas.join('\n');
}
