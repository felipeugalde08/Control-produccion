// Importa la planilla de la versión Apps Script (descargada como .xlsx) al formato de esta app.
import { horario, hoy } from './calc.js';

const SHEETJS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let cargando;
function cargarSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return cargando ??= new Promise((ok, mal) => {
    const s = document.createElement('script'); s.src = SHEETJS;
    s.onload = () => ok(window.XLSX); s.onerror = () => mal(new Error('No se pudo cargar el lector de Excel (revisa la conexión)'));
    document.head.appendChild(s);
  });
}

const n = v => (v === '' || v == null || !Number.isFinite(Number(v))) ? null : Number(v);
const txt = v => v == null ? '' : String(v).trim();
const activo = v => !(v === false || String(v).trim().toLowerCase() === 'false');
// Las fechas de Excel llegan con segundos de error: se redondean al minuto.
function ms(v) {
  if (v instanceof Date) return Math.round(v.getTime() / 60000) * 60000;
  if (typeof v === 'string' && v.trim()) { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; }
  return null;
}
function fecha(v) {
  if (v instanceof Date) return hoy(new Date(ms(v)));
  const s = txt(v); if (/^\d{4}-\d{2}-\d{2}/.test(s)) { const t = new Date(s); return s.length > 10 && Number.isFinite(t.getTime()) ? hoy(t) : s.slice(0, 10); }
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return s;
}
const idSeguro = (v, nuevo) => { const s = txt(v).replace(/[/\s]/g, '-'); return s && s !== '.' && s !== '..' ? s.slice(0, 200) : nuevo(); };
// Horario sugerido por nombre para tipos de turno (la planilla antigua no los tenía).
const horasPorNombre = nombre => /noche/i.test(nombre) ? ['20:00', '08:00'] : /tarde/i.test(nombre) ? ['14:00', '22:00'] : ['08:00', '20:00'];

export async function prepararImportacion(file, nuevoId) {
  const XLSX = await cargarSheetJS();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const hoja = nombre => { const k = wb.SheetNames.find(x => x.toLowerCase() === nombre.toLowerCase()); return k ? XLSX.utils.sheet_to_json(wb.Sheets[k], { defval: '' }) : []; };
  const items = [], resumen = [];
  const push = (col, id, data) => items.push({ col, id, data });

  const tipos = hoja('tiposTurno').filter(r => txt(r.Nombre));
  const horaDe = {};
  for (const r of tipos) { const [a, b] = horasPorNombre(r.Nombre); horaDe[txt(r.Nombre)] = [a, b]; push('tiposTurno', idSeguro(r.ID, nuevoId), { nombre: txt(r.Nombre), activo: activo(r.Activo), horaInicio: a, horaFin: b }); }
  for (const [hojaN, col] of [['clientes', 'clientes'], ['operadores', 'operadores']])
    for (const r of hoja(hojaN).filter(r => txt(r.Nombre))) push(col, idSeguro(r.ID, nuevoId), { nombre: txt(r.Nombre), activo: activo(r.Activo) });
  for (const r of hoja('productos').filter(r => txt(r.Nombre))) push('productos', idSeguro(r.ID, nuevoId), { nombre: txt(r.Nombre), activo: activo(r.Activo), bolsasPorCaja: n(r.BolsasPorCaja), kgPorBolsa: n(r.KgPorBolsa) });
  for (const r of hoja('metas').filter(r => txt(r.Cliente) && txt(r.Producto))) push('metas', idSeguro(r.ID, nuevoId), { cliente: txt(r.Cliente), producto: txt(r.Producto), metaKg: n(r.Meta_Kilos), metaBolsas: n(r.Meta_Bolsas), metaCajas: n(r.Meta_Cajas), activo: activo(r.Activo) });

  const cfg = Object.fromEntries(hoja('config').map(r => [txt(r.Clave), n(r.Valor)]));
  if (Object.keys(cfg).length) {
    push('config', 'general', { pesos: { cumplimiento: cfg.PesoToneladas ?? 0.4, rendimiento: cfg.PesoRendimiento ?? 0.3, mermaCajas: cfg.PesoMermaCajas ?? 0.1, mermaBolsas: cfg.PesoMermaBolsas ?? 0.2 }, metaRendimiento: cfg.MetaRendimiento ?? 0.95, verde: 0.95, amarillo: 0.85 });
  }

  const dets = {};
  let detN = 0;
  for (const r of hoja('detenciones')) {
    const a = ms(r.Inicio), b = ms(r.Fin); if (!txt(r.TurnoID) || !a || !b || b <= a) continue;
    (dets[txt(r.TurnoID)] ??= []).push({ id: idSeguro(r.ID, nuevoId), inicio: a, fin: b, motivo: txt(r.Motivo) || 'Sin motivo', obs: txt(r.Observaciones) }); detN++;
  }

  let tN = 0, sinHorario = 0, derivado = 0;
  const ahora = Date.now();
  for (const r of hoja('turnos')) {
    if (!txt(r.ID) && !txt(r.Fecha)) continue;
    const id = idSeguro(r.ID, nuevoId), f = fecha(r.Fecha);
    let inicio = ms(r.Inicio), fin = ms(r.Fin);
    if ((!inicio || !fin) && horaDe[txt(r.Turno)]) { derivado++; const h = horario(f, ...horaDe[txt(r.Turno)]); inicio ||= h.inicio; fin ||= h.fin; }
    if (!inicio || !fin) sinHorario++;
    const estado = txt(r.Estado) || 'En producción', cerrado = estado.toLowerCase() === 'finalizado';
    const cierre = ms(r.CierreReal) || (cerrado ? fin : null);
    const bp = n(r.BolsasProducidas);
    push('turnos', id, {
      fecha: f, turno: txt(r.Turno), cliente: txt(r.Cliente), producto: txt(r.Producto), operador: txt(r.Operador),
      inicio, fin, estado, cierreReal: cierre,
      metaBolsas: n(r.MetaBolsas), metaCajas: n(r.MetaCajas), metaKg: n(r.MetaKg), bolsasPorCaja: n(r.BolsasPorCaja), kgPorBolsa: n(r.KgPorBolsa),
      kgProceso: n(r.KgProceso), kgEnvasados: n(r.KgEnvasados), bolsasConsumidas: n(r.BolsasConsumidas), cajasProducidas: n(r.CajasProducidas), cajasConsumidas: n(r.CajasConsumidas),
      observaciones: txt(r.Observaciones), creado: ms(r.Creado) || inicio || ahora,
      lecturas: bp != null ? [{ t: cerrado ? (cierre || fin || ahora) : ahora, c: bp, por: 'importado' }] : [],
      detenciones: dets[txt(r.ID)] || [],
    });
    tN++;
  }
  let cN = 0;
  for (const r of hoja('causas')) {
    if (!txt(r.TurnoID) || !txt(r.Descripcion)) continue;
    push('causas', idSeguro(r.ID, nuevoId), { turnoId: txt(r.TurnoID), fecha: fecha(r.Fecha), categoria: txt(r.Categoria) || 'Otra', equipo: txt(r.Equipo), descripcion: txt(r.Descripcion), unidad: txt(r.Unidad) || 'sin cuantificar', cantidad: n(r.Cantidad) || 0, minutos: n(r.Minutos) || 0, responsable: txt(r.Responsable), accion: txt(r.AccionCorrectiva), creado: ms(r.Creado) || ahora, por: 'importado' });
    cN++;
  }
  const cuenta = c => items.filter(x => x.col === c).length;
  resumen.push(`Turnos: ${tN} · detenciones: ${detN} · causas: ${cN}`);
  resumen.push(`Clientes: ${cuenta('clientes')} · productos: ${cuenta('productos')} · operadores: ${cuenta('operadores')} · tipos de turno: ${cuenta('tiposTurno')} · metas: ${cuenta('metas')}`);
  if (derivado) resumen.push(`${derivado} turnos no tenían inicio/fin y se les asignó el horario de su tipo de turno: revisa los que sigan abiertos (Historial → Editar).`);
  if (sinHorario) resumen.push(`${sinHorario} turnos no tienen inicio/fin: sus velocidades quedarán sin calcular hasta que los edites.`);
  if (tipos.length) resumen.push('A los tipos de turno se les asignó un horario según su nombre (Noche 20:00–08:00, otros 08:00–20:00). Revísalos después en Catálogos.');
  if (!items.length) resumen.push('No se encontraron hojas reconocibles (turnos, detenciones, causas, clientes, productos, metas…).');
  return { items, resumen };
}
