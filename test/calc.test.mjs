import assert from 'node:assert/strict';
import * as C from '../js/calc.js';

const H = 3600000, M = 60000;
const ini = new Date(2026, 11, 6, 0, 0).getTime();
const base = { fecha: '2026-12-06', turno: 'Noche', inicio: ini, fin: ini + 8 * H, metaBolsas: 10120, bolsasPorCaja: 10, estado: 'En producción' };

// Caso de la captura: una sola lectura ya permite calcular velocidades y proyecciones.
let t = { ...base, lecturas: [{ t: ini + 88 * M, c: 690 }] };
let c = C.calcTurno(t, ini + 88 * M);
assert.equal(c.bolsas, 690);
assert.equal(c.cajas, 69);
assert.equal(c.pendientes, 9430);
assert.ok(Math.abs(c.general - 690 / 88) < 1e-9);
assert.equal(c.disponibilidad, 1);
assert.ok(Math.abs(c.necesaria - 9430 / (480 - 88)) < 1e-9);
assert.ok(Math.abs(c.realista - (690 + 690 / 88 * (480 - 88))) < 1e-6);

// Detenciones solapadas no se cuentan dos veces; una abierta llega hasta ahora.
const det = [{ inicio: ini + 10 * M, fin: ini + 30 * M }, { inicio: ini + 20 * M, fin: ini + 40 * M }, { inicio: ini + 60 * M }];
assert.equal(C.minutosDetenidos(det, ini, ini + 70 * M), 40);
t = { ...base, detenciones: det, lecturas: [{ t: ini + 50 * M, c: 400 }] };
c = C.calcTurno(t, ini + 70 * M);
assert.equal(c.detenidoMin, 40);
assert.ok(Math.abs(c.efectiva - 400 / 20) < 1e-9);       // 50 min - 30 detenidos hasta la lectura
assert.ok(Math.abs(c.disponibilidad - 20 / 50) < 1e-9);
assert.ok(c.detencionAbierta);

// Reinicio del contador.
assert.equal(C.bolsasBuenas([{ t: 1, c: 500 }, { t: 2, c: 800 }, { t: 3, c: 100, reinicio: true }, { t: 4, c: 250 }]), 1050);

// Semáforo: en curso es proyectado, no rojo por avance parcial.
t = { ...base, lecturas: [{ t: ini + 4 * H, c: 5000 }] };
const s = C.cumplimientoSemaforo(t, {}, ini + 4 * H);
assert.equal(s.proyectado, true);
assert.ok(Math.abs(s.valor - 10000 / 10120) < 1e-9);
assert.equal(C.color(s.valor), 'verde');

// KPI: solo con los cuatro componentes; misma ponderación que Apps Script.
t = { ...base, estado: 'Finalizado', cierreReal: ini + 8 * H, lecturas: [{ t: ini + 8 * H, c: 9614 }] };
let k = C.kpi(t);
assert.equal(k.total, null);
assert.deepEqual(k.faltan, ['rendimiento', 'mermaCajas', 'mermaBolsas']);
t = { ...t, kgProceso: 1000, kgEnvasados: 950, bolsasConsumidas: 10000, cajasProducidas: 961, cajasConsumidas: 970 };
k = C.kpi(t);
const esperado = 0.4 * (9614 / 10120) + 0.3 * 1 + 0.1 * (961 / 970) + 0.2 * (9614 / 10000);
assert.ok(Math.abs(k.total - esperado) < 1e-12);
assert.equal(C.color(9614 / 10120), 'verde');

// Horario nocturno cruza medianoche.
const h = C.horario('2026-12-05', '20:00', '08:00');
assert.equal(h.fin - h.inicio, 12 * H);
assert.equal(C.fechaCorta('2026-12-06'), '06/12/2026');

// Ventana de producción: partió 12 min tarde y se detiene 20 min antes del fin.
{
  const t = { ...base, inicioProduccion: ini + 12 * M, finProduccion: ini + 8 * H - 20 * M, lecturas: [{ t: ini + 72 * M, c: 1200 }] };
  const c = C.calcTurno(t, ini + 72 * M);
  assert.ok(Math.abs(c.general - 1200 / 60) < 1e-9);                       // 60 min produciendo, no 72
  assert.ok(Math.abs(c.realista - (1200 + 20 * (480 - 20 - 72))) < 1e-6);   // proyecta hasta las 07:40
  assert.equal(c.restante, 480 - 20 - 72);
  assert.ok(Math.abs(c.necesaria - (10120 - 1200) / (480 - 20 - 72)) < 1e-9);
  assert.equal(c.arranqueTardio, 12); assert.equal(c.cierreAnticipado, 20);
  assert.ok(Math.abs(c.esperadoAhora - 10120 * 60 / (480 - 32)) < 1e-6);
  assert.equal(C.calcTurno(t, ini + 470 * M).produccionTerminada, true);
  assert.equal(C.calcTurno(t, ini + 470 * M).necesaria, null);
  // Antes de que parta la línea, el tiempo previo no cuenta como detenido ni baja la disponibilidad.
  assert.equal(C.calcTurno({ ...t, lecturas: [] }, ini + 10 * M).restante, 480 - 20 - 12);
  // Hora escrita dentro de un turno nocturno: 01:30 cae en el día siguiente al inicio (20:00).
  const noche = { inicio: new Date(2026, 11, 5, 20).getTime(), fin: new Date(2026, 11, 6, 8).getTime() };
  assert.equal(C.horaEnTurno(noche, '01:30'), new Date(2026, 11, 6, 1, 30).getTime());
  assert.equal(C.horaEnTurno(noche, '20:10'), new Date(2026, 11, 5, 20, 10).getTime());
}

// Mermas: kg, bolsas y cajas en % y cantidad.
{
  const t = { lecturas: [{ t: 1, c: 9614 }], kgProceso: 1000, kgEnvasados: 950, bolsasConsumidas: 10000, cajasProducidas: 961, cajasConsumidas: 970 };
  const m = C.mermas(t);
  assert.equal(m.rendimiento, 0.95); assert.equal(m.kg.cant, 50); assert.ok(Math.abs(m.kg.pct - 0.05) < 1e-12);
  assert.equal(m.bolsas.cant, 386); assert.ok(Math.abs(m.bolsas.pct - 0.0386) < 1e-12);
  assert.equal(m.cajas.cant, 9); assert.ok(Math.abs(m.cajas.pct - 9 / 970) < 1e-12);
  assert.equal(C.mermas({ lecturas: [] }).kg.pct, null);
  const tot = C.mermasTotales([t, { ...t, kgProceso: 500, kgEnvasados: 400 }, { lecturas: [] }]);
  assert.ok(Math.abs(tot.rendimiento - 1350 / 1500) < 1e-12); assert.equal(tot.kg.n, 2); assert.equal(tot.kg.cant, 150);
}

console.log(C.textoWhatsApp({ ...base, cliente: 'WoolWorths', producto: 'Arándano', operador: 'Felipe', lecturas: [{ t: ini + 88 * M, c: 690 }] }, ini + 90 * M));
console.log('\nOK: todas las pruebas pasaron');
