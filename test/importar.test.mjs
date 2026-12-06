// Prueba del mapeo de la planilla Apps Script → Firestore, con un lector de Excel simulado.
import assert from 'node:assert/strict';
const hojas = {
  turnos: [{ ID: 'abc-1', Fecha: new Date(2026, 11, 5, 23, 59, 59, 900), Turno: 'Noche', Cliente: 'WoolWorths', Producto: 'Arandano', Operador: 'Fel', Inicio: '', Fin: '', MetaKg: '', KgProceso: 1000, KgEnvasados: 950, BolsasProducidas: 690, BolsasConsumidas: '', CajasProducidas: '', CajasConsumidas: '', Estado: 'En producción', Observaciones: '', Creado: '', MetaBolsas: 10120, MetaCajas: '', BolsasPorCaja: 10, KgPorBolsa: '', CierreReal: '' },
           { ID: 'abc-2', Fecha: '2026-11-05T03:00:00.000Z', Turno: 'Día', Cliente: 'WoolWorths', Producto: 'Arandano', Operador: 'Fel', Inicio: new Date(2026, 10, 5, 8), Fin: new Date(2026, 10, 5, 20), BolsasProducidas: 10200, Estado: 'Finalizado', MetaBolsas: 10120, BolsasPorCaja: 10, CierreReal: new Date(2026, 10, 5, 20, 5) }],
  detenciones: [{ ID: 'd1', TurnoID: 'abc-2', Inicio: new Date(2026, 10, 5, 10), Fin: new Date(2026, 10, 5, 10, 30), Motivo: 'Falla', Observaciones: '' }],
  causas: [{ ID: 'k1', TurnoID: 'abc-2', Fecha: '2026-11-05', Categoria: 'Mecánica', Descripcion: 'x', Unidad: 'bolsas', Cantidad: 5, Minutos: 3 }],
  clientes: [{ ID: 'c1', Nombre: 'WoolWorths', Activo: true }], productos: [{ ID: 'p1', Nombre: 'Arandano', Activo: 'false', BolsasPorCaja: 10, KgPorBolsa: 0.125 }],
  tiposTurno: [{ ID: 't1', Nombre: 'Noche', Activo: true }, { ID: 't2', Nombre: 'Día', Activo: true }], metas: [], operadores: [],
  config: [{ Clave: 'PesoToneladas', Valor: 0.5 }, { Clave: 'MetaRendimiento', Valor: 0.9 }],
};
globalThis.window = { XLSX: { read: () => ({ SheetNames: Object.keys(hojas), Sheets: Object.fromEntries(Object.keys(hojas).map(k => [k, k])) }), utils: { sheet_to_json: k => hojas[k] } } };
const { prepararImportacion } = await import('../js/importar.js');
let n = 0;
const r = await prepararImportacion({ arrayBuffer: async () => new ArrayBuffer(0) }, () => 'gen' + n++);
const get = (col, id) => r.items.find(x => x.col === col && x.id === id)?.data;
const t1 = get('turnos', 'abc-1'), t2 = get('turnos', 'abc-2');
assert.equal(t1.fecha, '2026-12-06');                       // fecha con segundos de error se redondea
assert.equal(new Date(t1.inicio).getHours(), 20);          // sin Inicio: se toma del horario Noche
assert.equal(t1.fin - t1.inicio, 12 * 3600000);
assert.equal(t1.lecturas[0].c, 690);
assert.equal(t2.fecha, '2026-11-05');                      // ISO UTC → fecha local de Chile
assert.equal(t2.detenciones.length, 1);
assert.equal(t2.lecturas[0].t, new Date(2026, 10, 5, 20, 5).getTime());
assert.equal(get('productos', 'p1').activo, false);
assert.equal(get('config', 'general').pesos.cumplimiento, 0.5);
assert.equal(get('causas', 'k1').cantidad, 5);
console.log(r.resumen.join('\n')); console.log('OK importación');
