import { crearStore } from './store.js';
import * as C from './calc.js';
import { prepararImportacion } from './importar.js';
import { crearMaleta } from './maleta.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { turnos: [], clientes: [], productos: [], operadores: [], tiposTurno: [], metas: [], causas: [], usuarios: [], config: C.config({}), maleta: [], maletaCfg: {} };
const MOTIVOS = ['Falla mecánica', 'Falta de fruta', 'Falta de material de embalaje', 'Cambio de formato', 'Limpieza / sanitización', 'Colación', 'Corte de energía', 'Problema de calidad', 'Otro'];
let store, yo = null, esAdmin = false, iniciado = false, histSel = null, firmaDet = '';
let selId = (() => { try { return localStorage.getItem('cp-turno') || null; } catch { return null; } })();
const setSel = id => { selId = id; try { id ? localStorage.setItem('cp-turno', id) : localStorage.removeItem('cp-turno'); } catch { /* sin almacenamiento */ } };

/* ---------- utilidades de interfaz ---------- */
let tToast;
function toast(msg, err = false) {
  const el = $('#toast'); el.textContent = msg; el.className = 'toast on' + (err ? ' err' : '');
  clearTimeout(tToast); tToast = setTimeout(() => { el.className = 'toast'; }, err ? 5000 : 2600);
}
const falla = e => { console.error(e); toast(mensajeError(e), true); };
function mensajeError(e) {
  const c = String(e?.code || '');
  if (c.includes('permission-denied')) return 'No tienes permiso para esta acción.';
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return 'Se cerró la ventana de ingreso.';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Correo o contraseña incorrectos.';
  if (c.includes('unauthorized-domain')) return 'Este dominio no está autorizado en Firebase (Authentication → Settings → Authorized domains).';
  return 'Error: ' + (e?.message || e);
}
// Confirmación de dos toques (los diálogos del navegador bloquean en iPhone al usar la app instalada).
let armado = null;
function confirmar(clave, btn, texto = '¿Seguro? Toca de nuevo') {
  if (armado && armado.clave === clave && Date.now() - armado.t < 4000) { armado = null; return true; }
  armado = { clave, t: Date.now() };
  const orig = btn.textContent; btn.textContent = texto;
  setTimeout(() => { if (btn.isConnected && btn.textContent === texto) btn.textContent = orig; }, 4000);
  return false;
}
const numOrNull = v => (v === '' || v == null) ? null : (Number.isFinite(Number(v)) ? Number(v) : null);
const corto = email => String(email || '').split('@')[0];
const activos = arr => arr.filter(x => x.activo !== false);
const porNombre = arr => [...arr].sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
const opciones = (arr, actual) => {
  const lista = porNombre(activos(arr)).map(x => x.nombre);
  if (actual && !lista.includes(actual)) lista.unshift(actual);
  return '<option value="">Seleccionar…</option>' + lista.map(n => `<option${n === actual ? ' selected' : ''}>${esc(n)}</option>`).join('');
};
const etiquetaTurno = t => `${C.fechaCorta(t.fecha)} · ${t.turno || '—'} · ${t.cliente || '—'} · ${t.producto || '—'} · ${t.operador || '—'}`;
const chip = (v, cls, proy = false, txt) => `<span class="chip ${cls}${proy ? ' proy' : ''}">${txt ?? (cls === 'gris' ? 'Sin datos' : { verde: 'Verde', amarillo: 'Amarillo', rojo: 'Rojo' }[cls] + ' · ' + C.pct(v))}</span>`;
const chipV = (v, proy) => chip(v, C.color(v, S.config), proy);
// Rendimiento real (kg envasados / kg a proceso), coloreado contra la meta de rendimiento.
const chipRend = r => r == null ? chip(null, 'gris') : chip(r, C.color(Math.min(r / (S.config.metaRendimiento || 1), 1), S.config), false, C.pct(r));
// Merma en % con su cantidad; color según el control (100% − merma) con los umbrales del semáforo.
const chipMerma = (m, u) => m.pct == null ? chip(null, 'gris') : chip(m.pct, C.color(1 - m.pct, S.config), false, `${C.pct(m.pct)} · ${C.fmt(m.cant, u === 'kg' ? 1 : 0)} ${u}`);

/* ---------- navegación ---------- */
const VISTAS = ['turno', 'maleta', 'registro', 'causas', 'historial', 'catalogos', 'ajustes'];
function ruta() {
  let v = location.hash.slice(1);
  if (!VISTAS.includes(v) || (v === 'ajustes' && !esAdmin)) v = 'turno';
  VISTAS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + v));
  if (v === 'registro' && !fT.rid.value && !fT.fecha.value) prepararNuevoTurno();
  render();
}
addEventListener('hashchange', ruta);

/* ---------- arranque y sesión ---------- */
(async () => {
  try { store = await crearStore(); } catch (e) { $('#modo').textContent = 'No se pudo cargar Firebase'; falla(e); return; }
  $('#modo').textContent = store.modo === 'demo' ? 'Modo demostración · datos solo en este equipo' : 'Datos compartidos en línea';
  $('#panelDemo').hidden = store.modo !== 'demo';
  store.onAuth(async u => {
    if (!u) { yo = null; mostrarLogin(''); return; }
    let p = null;
    try { p = await store.perfil(u.email); } catch (e) { console.error(e); }
    if (!p) { mostrarLogin(`La cuenta ${u.email} no tiene acceso. Pide a un administrador que la agregue en Ajustes → Usuarios.`); $('#salir').hidden = false; return; }
    yo = { ...u, rol: p.rol, nombre: p.nombre || u.nombre }; esAdmin = p.rol === 'admin';
    $('#quien').textContent = `${yo.nombre || yo.email}${esAdmin ? ' · admin' : ''}`;
    $('#salir').hidden = store.modo === 'demo';
    $('#login').hidden = true; $('#app').hidden = false;
    $$('[data-admin]').forEach(el => { if (!el.closest('form#formTurno')) el.hidden = !esAdmin; });
    iniciar(); ruta();
  });
})();
function mostrarLogin(msg) { $('#app').hidden = true; $('#login').hidden = false; $('#loginMsg').textContent = msg; $('#quien').textContent = ''; }
$('#btnGoogle').onclick = () => store.loginGoogle().catch(falla);
$('#formLogin').onsubmit = e => { e.preventDefault(); const f = e.target; store.loginEmail(f.email.value.trim(), f.pass.value).catch(falla); };
$('#btnRecuperar').onclick = () => { const e = $('#formLogin').email.value.trim(); if (!e) return toast('Escribe tu correo primero', true); store.recuperar(e).then(() => toast('Te enviamos un correo para restablecer la contraseña')).catch(falla); };
$('#salir').onclick = () => store.logout().then(() => location.reload());
const conexion = () => { const a = $('#aviso'); a.hidden = navigator.onLine; a.textContent = 'Sin conexión. Lo que registres se guarda en este teléfono y se envía al volver la señal.'; };
addEventListener('online', conexion); addEventListener('offline', conexion); conexion();

function iniciar() {
  if (iniciado) return; iniciado = true;
  const err = e => { console.error(e); toast(mensajeError(e), true); };
  store.listen('turnos', { orden: 'inicio', dir: 'desc', limite: 500 }, a => { S.turnos = a; render(); }, err);
  store.listen('causas', { orden: 'creado', dir: 'desc', limite: 500 }, a => { S.causas = a; render(); }, err);
  for (const c of ['clientes', 'productos', 'operadores', 'tiposTurno', 'metas']) store.listen(c, {}, a => { S[c] = a; render(); }, err);
  store.listenDoc('config', 'general', d => { S.config = C.config(d); llenarConfig(); render(); }, err);
  store.listen('maleta', { orden: 't', dir: 'desc', limite: 400 }, a => { S.maleta = a; render(); }, err);
  store.listenDoc('config', 'maleta', d => { S.maletaCfg = d || {}; maleta.llenarAjustes(); render(); }, err);
  if (esAdmin) store.listen('usuarios', {}, a => { S.usuarios = a.sort((x, y) => x.id.localeCompare(y.id)); render(); }, err);
  setInterval(() => { if (!$('#v-turno').hidden) renderTurno(); }, 30000);
}

let pendiente = false;
function render() {
  if (pendiente || !yo) return; pendiente = true;
  requestAnimationFrame(() => {
    pendiente = false;
    renderSelectores();
    if (!$('#v-turno').hidden) renderTurno();
    if (!$('#v-maleta').hidden) maleta.render();
    if (!$('#v-causas').hidden) renderCausas();
    if (!$('#v-historial').hidden) renderHistorial();
    if (!$('#v-catalogos').hidden) renderCatalogos();
    if (!$('#v-ajustes').hidden) renderUsuarios();
  });
}

/* ---------- turno en curso ---------- */
const abiertos = () => S.turnos.filter(t => !C.estaCerrado(t)).sort((a, b) => C.num(b.inicio) - C.num(a.inicio));
function turnoSel() {
  let t = S.turnos.find(x => x.id === selId);
  if (!t) { t = abiertos()[0] || null; if (t) setSel(t.id); }
  return t;
}
function renderSelectores() {
  const t = turnoSel(), ab = abiertos();
  const lista = t && C.estaCerrado(t) ? [t, ...ab] : ab;
  const sel = $('#selTurno');
  sel.innerHTML = lista.length ? lista.map(x => `<option value="${esc(x.id)}"${t && x.id === t.id ? ' selected' : ''}>${esc(etiquetaTurno(x))}${C.estaCerrado(x) ? ' (finalizado)' : ''}</option>`).join('') : '<option value="">Sin turnos abiertos</option>';
  sel.disabled = !lista.length;
  // selectores de formularios (conservan lo elegido)
  const f = $('#formTurno');
  $('#fTurno').innerHTML = opciones(S.tiposTurno, f.turno.value);
  $('#fOperador').innerHTML = opciones(S.operadores, f.operador.value);
  $('#fCliente').innerHTML = opciones(S.clientes, f.cliente.value);
  $('#fProducto').innerHTML = opciones(S.productos, f.producto.value);
  const m = $('#formMeta');
  $('#mCliente').innerHTML = opciones(S.clientes, m.cliente.value);
  $('#mProducto').innerHTML = opciones(S.productos, m.producto.value);
  // si los catálogos llegan después de abrir el formulario, completar horario y meta
  if (!f.rid.value && f.fecha.value && !f.inicio.value) aplicarHorario();
  if (!f.rid.value && f.cliente.value && f.producto.value && f.metaBolsas.value === '' && f.metaCajas.value === '') aplicarMeta();
  const ct = $('#cTurno'), prev = ct.value || t?.id;
  ct.innerHTML = S.turnos.slice(0, 120).map(x => `<option value="${esc(x.id)}"${x.id === prev ? ' selected' : ''}>${esc(etiquetaTurno(x))}</option>`).join('');
}
$('#selTurno').onchange = e => { setSel(e.target.value); firmaDet = ''; $('#formCierre').hidden = true; render(); };

function renderTurno() {
  const t = turnoSel(), ahora = Date.now();
  $('#vacio').hidden = !!t; $('#resumen').hidden = !t; $('#cuerpo').hidden = !t;
  if (!t) return;
  const c = C.calcTurno(t, ahora);
  $('#tInfo').textContent = `${C.fechaCorta(t.fecha)} · ${t.turno || ''} · ${t.cliente || ''} / ${t.producto || ''} · ${t.operador || ''} · turno ${C.hora(c.inicio)}–${C.hora(c.fin)} · producción ${C.hora(c.inicioProd)}–${C.hora(c.finProd)}`;
  $('#tBolsas').textContent = C.fmt0(c.bolsas);
  $('#tMeta').textContent = c.meta ? `de ${C.fmt0(c.meta)} bolsas · ${C.fmt(c.cajas)} cajas` : 'Turno sin meta de bolsas';
  $('#tAvance').textContent = C.pct(c.avance);
  $('#tEstado').textContent = c.cerrado ? 'Finalizado' : c.detencionAbierta ? 'Línea detenida' : c.vencido ? 'Horario terminado: finaliza el turno' : c.produccionTerminada ? `Producción terminada (${C.hora(c.finProd)})` : t.estado === 'Pausado' ? 'Pausado' : !c.lineaPartio && Date.now() < c.inicioProd + 3600000 && !c.ultima ? 'Esperando arranque de línea' : `Quedan ${C.duracion(c.restante)} de producción`;
  const pos = v => Math.max(0, Math.min(100, (v || 0) * 100)) + '%';
  $('#barra .fill').style.width = pos(c.avance);
  const esp = $('#barra .esperado'), pr = $('#barra .proy');
  esp.hidden = c.cerrado || !c.meta; esp.style.left = pos(c.esperadoAhora / c.meta);
  pr.hidden = c.cerrado || c.realistaPct == null; pr.style.left = pos(c.realistaPct);

  $('#ultimaLectura').textContent = c.ultima
    ? `Última lectura: ${C.fmt0(C.num(c.ultima.c))} a las ${C.hora(c.tL)}${c.minutosDesdeLectura > 1 ? ` (hace ${C.duracion(c.minutosDesdeLectura)})` : ''}${c.ultima.por ? ' · ' + corto(c.ultima.por) : ''}`
    : 'Aún no hay lecturas. Guarda la primera para calcular velocidades y proyecciones.';
  $('#contador').placeholder = c.ultima ? `Última: ${C.fmt0(C.num(c.ultima.c))}` : 'Lectura del chequeador';
  $$('#formLectura input, #formLectura button, #btnCerrar').forEach(x => { x.disabled = c.cerrado; });
  $('#btnCerrar').textContent = c.cerrado ? 'Turno finalizado' : 'Finalizar turno';

  renderDetenciones(t, c);
  renderVentana(t, c);
  renderKpis(t, c);
  $('#btnWa').href = 'https://wa.me/?text=' + encodeURIComponent(C.textoWhatsApp(t, ahora));
  renderLecturas(t);
  $('#maletaEstado').innerHTML = maleta.estadoTurno(t);
  $('#cierreMaleta').hidden = c.cerrado || !maleta.faltaSalida(t);
  dibujar();
}

function renderKpis(t, c) {
  const tile = (lbl, val, sub = '', cls = '') => `<div class="kpi ${cls}"><span>${esc(lbl)}</span><strong>${val}</strong>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const hasta = c.tL ? `a la lectura de las ${C.hora(c.tL)}` : 'sin lecturas';
  let msg = '';
  if (!c.cerrado && c.meta && c.realista != null) {
    msg = c.bolsas >= c.meta ? 'Meta de bolsas alcanzada.'
      : c.realista >= c.meta ? 'A este ritmo se proyecta cumplir la meta.'
      : `A este ritmo faltarían ${C.fmt0(c.meta - c.realista)} bolsas al cierre.` + (c.necesaria != null && c.general != null ? ` Necesitas ${C.fmt(Math.max(0, c.necesaria - c.general))} bol/min más que el promedio.` : '');
  }
  const tiles = [
    tile('Velocidad necesaria', c.necesaria == null ? '—' : C.fmt(c.necesaria) + ' <small style="display:inline">bol/min</small>', c.cerrado ? 'turno finalizado' : c.produccionTerminada ? `producción terminó a las ${C.hora(c.finProd)}` : `para la meta en ${C.duracion(c.restante)} (hasta las ${C.hora(c.finProd)})`, 'clave'),
    tile('Velocidad general', c.general == null ? '—' : C.fmt(c.general), 'bol/min · ' + hasta),
    tile('Velocidad efectiva', c.efectiva == null ? '—' : C.fmt(c.efectiva), 'bol/min sin detenciones'),
    tile('Bolsas pendientes', C.fmt0(c.pendientes), c.per && c.pendientes != null ? C.fmt(c.pendientes / c.per) + ' cajas' : ''),
    tile('Cajas equivalentes', C.fmt(c.cajas), c.per ? `${C.fmt0(c.per)} bolsas por caja` : 'sin formato'),
    tile('Minutos detenidos', C.fmt0(c.detenidoMin) + ' min', `disponibilidad ${C.pct(c.disponibilidad)}`),
    tile('Proyección realista', C.fmt0(c.realista), c.realistaPct == null ? 'bolsas al cierre' : `${C.pct(c.realistaPct)} de la meta`, C.color(c.realistaPct, S.config)),
    tile('Proyección sin nuevas detenciones', C.fmt0(c.sinDetenciones), c.sinDetencionesPct == null ? 'bolsas al cierre' : `${C.pct(c.sinDetencionesPct)} de la meta`, C.color(c.sinDetencionesPct, S.config)),
  ];
  if (C.num(t.kgPorBolsa)) tiles.push(tile('Kg equivalentes', C.fmt(c.bolsas * C.num(t.kgPorBolsa)), 'kg envasados aprox.'));
  if (c.cerrado) { const k = C.kpi(t, S.config); tiles.unshift(tile('KPI del turno', k.total == null ? '—' : C.pct(k.total), k.total == null ? 'falta: ' + k.faltan.map(x => C.NOMBRES_KPI[x].toLowerCase()).join(', ') : 'ponderado', C.color(k.total, S.config))); }
  $('#kpis').innerHTML = (msg ? `<div class="kpi" style="grid-column:1/-1"><span>Situación</span><small style="color:var(--ink);font-size:16px">${esc(msg)}</small></div>` : '') + tiles.join('');
}

// Ventana de producción: cuándo partió la línea y cuándo se detiene antes del fin del turno.
let firmaVen = '';
function renderVentana(t, c) {
  const firma = [t.id, t.inicioProduccion, t.finProduccion, c.cerrado, !!c.ultima].join('|');
  if (firma === firmaVen) return; firmaVen = firma;
  const p = $('#ventana');
  const partio = c.lineaPartio
    ? `Partió a las <b>${C.hora(c.inicioProd)}</b>${c.arranqueTardio >= 1 ? ` · ${C.fmt0(c.arranqueTardio)} min después del inicio del turno` : ''}`
    : `Aún no se marca el arranque: se calcula desde el inicio del turno (${C.hora(c.inicio)}).`;
  p.innerHTML = `<h3>Ventana de producción</h3>
    <p style="margin:0 0 6px">${partio}<br>Término de producción: <b>${C.hora(c.finProd)}</b>${c.cierreAnticipado >= 1 ? ` · ${C.fmt0(c.cierreAnticipado)} min antes del fin del turno (${C.hora(c.fin)})` : ' · al fin del turno'}</p>
    ${!c.lineaPartio && !c.cerrado ? `<button type="button" class="btn grande" data-ven="partio">La línea partió ahora</button>` : ''}
    <details><summary>Ajustar horas de producción</summary>
      <div class="grid2"><label>Partió a las<input type="time" id="venIni" value="${c.lineaPartio ? C.hora(c.inicioProd) : ''}"></label><label>Termina a las<input type="time" id="venFin" value="${C.hora(c.finProd)}"></label></div>
      <div class="fila"><button type="button" class="btn sm" data-ven="guardar">Guardar horas</button>${c.lineaPartio ? '<button type="button" class="btn ghost sm" data-ven="quitar">Quitar arranque</button>' : ''}</div>
      <p class="muted chico">Las proyecciones, la velocidad necesaria y lo esperado a esta hora se calculan solo dentro de esta ventana.</p>
    </details>`;
}
$('#ventana').addEventListener('click', e => {
  const b = e.target.closest('[data-ven]'); if (!b) return;
  const t = turnoSel(); if (!t) return;
  const guardar = d => { firmaVen = ''; store.update('turnos', t.id, d).catch(falla); };
  if (b.dataset.ven === 'partio') { guardar({ inicioProduccion: Date.now() }); toast('Arranque registrado a las ' + C.hora(Date.now())); return; }
  if (b.dataset.ven === 'quitar') { guardar({ inicioProduccion: null }); return; }
  const ini = $('#venIni').value ? C.horaEnTurno(t, $('#venIni').value) : null, fin = C.horaEnTurno(t, $('#venFin').value);
  if (!fin) return toast('Indica la hora de término de producción', true);
  if (ini && fin <= ini) return toast('El término debe ser posterior al arranque', true);
  guardar({ inicioProduccion: ini, finProduccion: fin }); toast('Horas de producción actualizadas');
});

function renderDetenciones(t, c) {
  const firma = t.id + JSON.stringify(t.detenciones || []) + c.cerrado;
  const abierta = c.detencionAbierta;
  if (firma === firmaDet) { // solo refresca el contador de minutos
    const m = $('#detLleva'); if (m && abierta) m.textContent = C.duracion((Date.now() - abierta.inicio) / 60000);
    return;
  }
  firmaDet = firma;
  const lista = [...(t.detenciones || [])].sort((a, b) => b.inicio - a.inicio);
  const filas = lista.map(d => `<li><span>${C.hora(d.inicio)}–${d.fin ? C.hora(d.fin) : 'ahora'} · <b>${C.fmt0(((d.fin || Date.now()) - d.inicio) / 60000)} min</b> · ${esc(d.motivo)}${d.obs ? ' · ' + esc(d.obs) : ''}</span>${c.cerrado && !esAdmin ? '' : `<button type="button" class="lnk peligro" data-acc="borrarDet" data-id="${esc(d.id)}">Quitar</button>`}</li>`).join('');
  const dl = `<datalist id="motivos">${MOTIVOS.map(m => `<option value="${esc(m)}">`).join('')}</datalist>`;
  const p = $('#panelDet');
  p.classList.toggle('det-on', !!abierta && !c.cerrado);
  p.innerHTML = abierta && !c.cerrado
    ? `<strong>Línea detenida desde las ${C.hora(abierta.inicio)}</strong><p style="margin:4px 0 10px">${esc(abierta.motivo)}${abierta.obs ? ' · ' + esc(abierta.obs) : ''} · lleva <b id="detLleva">${C.duracion((Date.now() - abierta.inicio) / 60000)}</b></p>
       <button type="button" class="btn grande" data-acc="reanudar">Reanudar producción</button>${filas ? `<ul class="lista">${filas}</ul>` : ''}`
    : `<h3>Detenciones</h3>${dl}
       ${c.cerrado ? '' : `<div class="fila"><input id="detMotivo" list="motivos" placeholder="Motivo de la detención" style="flex:1 1 200px"><button type="button" class="btn rojo" data-acc="detener">Detener línea</button></div>
       <input id="detObs" placeholder="Observación (opcional)" maxlength="300">`}
       <details${c.cerrado ? ' open' : ''}><summary>Registrar una detención pasada</summary>
         <div class="grid2"><label>Inicio<input id="dpIni" type="datetime-local"></label><label>Fin<input id="dpFin" type="datetime-local"></label></div>
         <label>Motivo<input id="dpMotivo" list="motivos"></label><label>Observación<input id="dpObs" maxlength="300"></label>
         <button type="button" class="btn sm" data-acc="detPasada" style="margin-top:10px">Guardar detención</button></details>
       ${filas ? `<ul class="lista">${filas}</ul>` : '<p class="muted chico">Sin detenciones registradas.</p>'}`;
}

function renderLecturas(t) {
  const L = C.ordenarLecturas(t.lecturas);
  let acc = 0, prev = 0, prevBuenas = 0, prevT = C.num(t.inicio);
  const filas = L.map((l, i) => {
    if (l.reinicio) acc += prev; prev = C.num(l.c);
    const buenas = acc + prev, delta = buenas - prevBuenas, mins = (l.t - prevT) / 60000;
    const r = { l, i, buenas, delta, vel: mins >= 1 ? delta / mins : null };
    prevBuenas = buenas; prevT = l.t; return r;
  }).reverse();
  const cerrado = C.estaCerrado(t);
  $('#tablaLecturas').innerHTML = filas.length ? `<thead><tr><th>Hora</th><th class="n">Contador</th><th class="n">+ bolsas</th><th class="n">bol/min</th><th>Por</th></tr></thead><tbody>` + filas.slice(0, 40).map(r =>
    `<tr><td>${C.hora(r.l.t)}</td><td class="n">${C.fmt0(C.num(r.l.c))}${r.l.reinicio ? ' ↺' : ''}</td><td class="n">${C.fmt0(r.delta)}</td><td class="n">${C.fmt(r.vel)}</td><td>${esc(corto(r.l.por))}</td></tr>`).join('') + '</tbody>'
    : '<tbody><tr><td class="muted">Sin lecturas todavía.</td></tr></tbody>';
  $('#deshacer').innerHTML = filas.length && (!cerrado || esAdmin) ? `<button type="button" class="btn ghost peligro sm" style="white-space:normal" data-acc="borrarLectura">Deshacer última lectura (${C.fmt0(C.num(filas[0].l.c))} a las ${C.hora(filas[0].l.t)})</button>` : '';
}

$('#formLectura').onsubmit = e => {
  e.preventDefault();
  const t = turnoSel(); if (!t || C.estaCerrado(t)) return;
  const v = Number($('#contador').value), reinicio = $('#reinicio').checked;
  if (!Number.isInteger(v) || v < 0) return toast('Ingresa un contador entero, 0 o mayor', true);
  const ult = C.calcTurno(t).ultima;
  if (!reinicio && ult && v < C.num(ult.c)) return toast(`El contador bajó respecto a la lectura anterior (${C.fmt0(C.num(ult.c))}). Si se reinició, marca la casilla.`, true);
  const l = { t: Date.now(), c: v, por: yo.email }; if (reinicio) l.reinicio = true;
  store.agregarLectura(t.id, l).catch(falla);
  $('#contador').value = ''; $('#reinicio').checked = false; $('#contador').blur();
  toast(navigator.onLine ? 'Lectura guardada' : 'Lectura guardada en el teléfono; se enviará al volver la señal');
};

$('#v-turno').addEventListener('click', e => {
  const b = e.target.closest('[data-acc]'); if (!b) return;
  const t = turnoSel(); if (!t) return;
  const dets = [...(t.detenciones || [])], ahora = Date.now();
  const guardar = d => store.update('turnos', t.id, { detenciones: d }).catch(falla);
  switch (b.dataset.acc) {
    case 'detener': {
      const motivo = $('#detMotivo').value.trim(); if (!motivo) { $('#detMotivo').focus(); return toast('Indica el motivo de la detención', true); }
      dets.push({ id: store.nuevoId('d'), inicio: ahora, fin: null, motivo, obs: $('#detObs').value.trim(), por: yo.email });
      guardar(dets); toast('Detención iniciada a las ' + C.hora(ahora)); break;
    }
    case 'reanudar': {
      const d = dets.find(x => !x.fin); if (!d) return;
      d.fin = ahora; guardar(dets); toast(`Producción reanudada · ${C.fmt0((ahora - d.inicio) / 60000)} min detenidos`); break;
    }
    case 'detPasada': {
      const a = C.deInputLocal($('#dpIni').value), z = C.deInputLocal($('#dpFin').value), motivo = $('#dpMotivo').value.trim();
      if (!a || !z || !motivo) return toast('Completa inicio, fin y motivo', true);
      if (z <= a) return toast('La hora de fin debe ser posterior al inicio', true);
      dets.push({ id: store.nuevoId('d'), inicio: a, fin: z, motivo, obs: $('#dpObs').value.trim(), por: yo.email });
      guardar(dets); toast('Detención registrada'); break;
    }
    case 'borrarDet':
      if (!confirmar('det' + b.dataset.id, b, '¿Quitar?')) return;
      guardar(dets.filter(x => x.id !== b.dataset.id)); break;
    case 'borrarLectura': {
      if (!confirmar('lec' + t.id, b, '¿Deshacer?')) return;
      const L = C.ordenarLecturas(t.lecturas), ult = (t.lecturas || []).find(x => x === L[L.length - 1]) || L[L.length - 1];
      store.quitarLectura(t.id, ult).catch(falla); toast('Lectura eliminada'); break;
    }
  }
});

document.addEventListener('click', e => { const a = e.target.closest('[data-maleta-turno]'); if (a) maleta.prefijar(a.dataset.maletaTurno || turnoSel()?.id); }, true);
$('#btnCopiar').onclick = () => { const t = turnoSel(); if (!t) return; navigator.clipboard.writeText(C.textoWhatsApp(t)).then(() => toast('Resumen copiado'), () => toast('No se pudo copiar', true)); };
$('#btnCerrar').onclick = () => {
  const t = turnoSel(); if (!t) return;
  const c = C.calcTurno(t), f = $('#formCierre');
  f.reset(); f.hidden = false;
  f.final.value = c.ultima ? C.num(c.ultima.c) : '';
  if (c.per) f.cajasProducidas.value = Math.floor(c.bolsas / c.per);
  if (C.num(t.kgPorBolsa)) f.kgEnvasados.placeholder = '≈ ' + C.fmt(c.bolsas * C.num(t.kgPorBolsa)) + ' según bolsas';
  ['kgProceso', 'kgEnvasados', 'bolsasConsumidas', 'cajasConsumidas'].forEach(k => { if (t[k] != null) f[k].value = t[k]; });
  f.observaciones.value = t.observaciones || '';
  f.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('#cancelCierre').onclick = () => { $('#formCierre').hidden = true; };
$('#formCierre').onsubmit = e => {
  e.preventDefault();
  const t = turnoSel(), f = e.target; if (!t) return;
  const c = C.calcTurno(t), fin = Number(f.final.value), ahora = Date.now();
  if (!Number.isInteger(fin) || fin < 0) return toast('La lectura final debe ser un entero', true);
  if (c.ultima && fin < C.num(c.ultima.c)) return toast(`La lectura final no puede ser menor que la última (${C.fmt0(C.num(c.ultima.c))})`, true);
  const lecturas = [...(t.lecturas || [])];
  if (!c.ultima || fin !== C.num(c.ultima.c)) lecturas.push({ t: ahora, c: fin, por: yo.email });
  const dets = (t.detenciones || []).map(d => d.fin ? d : { ...d, fin: ahora });
  const datos = { estado: 'Finalizado', cierreReal: ahora, cerradoPor: yo.email, lecturas, detenciones: dets, observaciones: f.observaciones.value.trim() };
  ['kgProceso', 'kgEnvasados', 'bolsasConsumidas', 'cajasProducidas', 'cajasConsumidas'].forEach(k => { datos[k] = numOrNull(f[k].value); });
  store.update('turnos', t.id, datos).catch(falla);
  f.hidden = true; setSel(null); firmaDet = '';
  toast('Turno finalizado. Queda disponible en Historial.');
};

/* gráfico de producción acumulada */
function dibujar() {
  const s = $('#grafico'), t = turnoSel(); if (!t || $('#cuerpo').hidden) return;
  const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  const c = C.calcTurno(t), angosto = W < 520;
  const m = { l: angosto ? 40 : 52, r: angosto ? 10 : 18, t: 14, b: 24 };
  const x0 = c.inicio || (c.ultima ? c.ultima.t : Date.now()), x1 = Math.max(c.fin || 0, c.tL || 0, x0 + 60000);
  const ymax = Math.max(c.meta || 0, c.realista || 0, c.bolsas, 1) * 1.08;
  const X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r), Y = v => H - m.b - v / ymax * (H - m.t - m.b);
  let g = '';
  for (const d of t.detenciones || []) { const a = Math.max(d.inicio, x0), b = Math.min(d.fin || Date.now(), x1); if (b > a) g += `<rect x="${X(a)}" y="${m.t}" width="${Math.max(1, X(b) - X(a))}" height="${H - m.t - m.b}" fill="var(--bad)" opacity=".15"/>`; }
  for (const f of [0, .25, .5, .75, 1]) { const v = (c.meta || ymax / 1.08) * f; g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${angosto ? C.fmt(v / 1000) + 'k' : C.fmt0(v)}</text>`; }
  const pasos = angosto ? 3 : 6;
  for (let i = 0; i <= pasos; i++) { const v = x0 + (x1 - x0) * i / pasos; g += `<text x="${X(v)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === pasos ? 'end' : 'middle'}">${C.hora(v)}</text>`; }
  // tiempo fuera de la ventana de producción (antes del arranque y después del término)
  for (const [a, b] of [[x0, c.inicioProd], [c.finProd, x1]]) if (a && b && b > a) g += `<rect x="${X(a)}" y="${m.t}" width="${X(b) - X(a)}" height="${H - m.t - m.b}" fill="var(--mut)" opacity=".12"/>`;
  if (c.meta && c.inicioProd && c.finProd) g += `<line x1="${X(c.inicioProd)}" y1="${Y(0)}" x2="${X(c.finProd)}" y2="${Y(c.meta)}" stroke="var(--mut)" stroke-dasharray="5 5"/>`;
  let acc = 0, prev = 0;
  const pts = [[c.inicioProd || x0, 0], ...C.ordenarLecturas(t.lecturas).map(l => { if (l.reinicio) acc += prev; prev = C.num(l.c); return [l.t, acc + prev]; })];
  if (!c.cerrado && c.realista != null && c.finProd > c.tL) g += `<line x1="${X(c.tL)}" y1="${Y(c.bolsas)}" x2="${X(c.finProd)}" y2="${Y(c.realista)}" stroke="#d49a16" stroke-width="2" stroke-dasharray="3 4"/>`;
  g += `<polyline fill="none" stroke="var(--acc)" stroke-width="3" stroke-linejoin="round" points="${pts.map(([x, y]) => X(x).toFixed(1) + ',' + Y(y).toFixed(1)).join(' ')}"/>`;
  g += pts.slice(1).map(([x, y]) => `<circle cx="${X(x)}" cy="${Y(y)}" r="3.5" fill="var(--acc)"/>`).join('');
  if (!c.cerrado && Date.now() < x1) g += `<line x1="${X(Date.now())}" x2="${X(Date.now())}" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink)" opacity=".35"/><text x="${X(Date.now()) + 4}" y="${m.t + 10}">ahora</text>`;
  if (c.meta) g += `<text x="${W - m.r}" y="${Y(c.meta) - 6}" text-anchor="end" style="fill:var(--ink);font-weight:600">Meta ${C.fmt0(c.meta)}</text>`;
  s.innerHTML = g;
}
const ro = new ResizeObserver(() => dibujar()); ro.observe($('#fig'));

/* ---------- abrir / editar turno ---------- */
const fT = $('#formTurno');
function prepararNuevoTurno() {
  fT.reset(); fT.rid.value = '';
  fT.fecha.value = C.hoy();
  const ult = S.turnos[0];
  if (ult) { ['cliente', 'producto', 'operador'].forEach(k => { fT[k].innerHTML = opciones(S[k === 'cliente' ? 'clientes' : k === 'producto' ? 'productos' : 'operadores'], ult[k]); }); }
  // turno sugerido según la hora actual
  const h = new Date().getHours(), tipos = porNombre(activos(S.tiposTurno));
  const sug = tipos.find(x => { const a = +String(x.horaInicio).slice(0, 2), b = +String(x.horaFin).slice(0, 2); return a < b ? h >= a && h < b : h >= a || h < b; });
  if (sug) { fT.turno.innerHTML = opciones(S.tiposTurno, sug.nombre); if (h < +String(sug.horaFin).slice(0, 2) && +String(sug.horaInicio).slice(0, 2) > +String(sug.horaFin).slice(0, 2)) fT.fecha.value = C.hoy(new Date(Date.now() - 864e5)); }
  aplicarHorario(); aplicarMeta();
  $('#tituloTurno').textContent = 'Abrir turno'; $('#btnGuardarTurno').textContent = 'Abrir turno';
  $('#camposCierre').hidden = true; $('#btnBorrarTurno').hidden = true;
}
function aplicarHorario() {
  const tipo = S.tiposTurno.find(x => x.nombre === fT.turno.value); if (!tipo) return;
  const h = C.horario(fT.fecha.value, tipo.horaInicio, tipo.horaFin);
  if (h.inicio) { fT.inicio.value = C.aInputLocal(h.inicio); fT.fin.value = C.aInputLocal(h.fin); aplicarCierre(); }
}
// Término de producción = fin del turno menos los minutos de cierre anticipado del tipo de turno.
function aplicarCierre() {
  const tipo = S.tiposTurno.find(x => x.nombre === fT.turno.value), fin = C.deInputLocal(fT.fin.value);
  if (fin) fT.finProduccion.value = C.aInputLocal(fin - C.num(tipo?.minutosCierre) * 60000);
}
function aplicarMeta() {
  const cl = fT.cliente.value.trim().toLowerCase(), pr = fT.producto.value.trim().toLowerCase();
  const m = S.metas.find(x => x.activo !== false && String(x.cliente).toLowerCase() === cl && String(x.producto).toLowerCase() === pr);
  const p = S.productos.find(x => String(x.nombre).toLowerCase() === pr);
  fT.metaBolsas.value = m?.metaBolsas ?? ''; fT.metaCajas.value = m?.metaCajas ?? ''; fT.metaKg.value = m?.metaKg ?? '';
  fT.bolsasPorCaja.value = p?.bolsasPorCaja ?? ''; fT.kgPorBolsa.value = p?.kgPorBolsa ?? '';
  $('#metaOrigen').textContent = !cl || !pr ? 'La meta y el formato se completan solos al elegir cliente y producto.' : m ? 'Meta cargada desde Catálogos → Metas.' : 'No hay meta guardada para esta combinación: ingrésala aquí o créala en Catálogos.';
}
fT.fecha.addEventListener('change', () => { if (!fT.rid.value) aplicarHorario(); });
fT.turno.addEventListener('change', aplicarHorario);
fT.fin.addEventListener('change', () => { if (!fT.rid.value) aplicarCierre(); });
fT.cliente.addEventListener('change', aplicarMeta); fT.producto.addEventListener('change', aplicarMeta);
$('#btnNuevoTurno').onclick = prepararNuevoTurno;

function editarTurno(id) {
  const t = S.turnos.find(x => x.id === id); if (!t) return;
  location.hash = 'registro';
  fT.reset(); fT.rid.value = t.id;
  fT.turno.innerHTML = opciones(S.tiposTurno, t.turno); fT.operador.innerHTML = opciones(S.operadores, t.operador);
  fT.cliente.innerHTML = opciones(S.clientes, t.cliente); fT.producto.innerHTML = opciones(S.productos, t.producto);
  for (const k of ['fecha', 'estado', 'metaBolsas', 'metaCajas', 'metaKg', 'bolsasPorCaja', 'kgPorBolsa', 'kgProceso', 'kgEnvasados', 'bolsasConsumidas', 'cajasProducidas', 'cajasConsumidas', 'observaciones']) if (t[k] != null) fT[k].value = t[k];
  fT.inicio.value = C.aInputLocal(t.inicio); fT.fin.value = C.aInputLocal(t.fin);
  fT.inicioProduccion.value = C.aInputLocal(t.inicioProduccion); fT.finProduccion.value = C.aInputLocal(t.finProduccion || t.fin);
  $('#tituloTurno').textContent = 'Editar turno'; $('#btnGuardarTurno').textContent = 'Guardar cambios';
  $('#camposCierre').hidden = false; $('#btnBorrarTurno').hidden = !esAdmin;
  $('#metaOrigen').textContent = 'Las lecturas y detenciones se mantienen. Cambiar la meta aquí no modifica el catálogo.';
  scrollTo({ top: 0 });
}
fT.onsubmit = e => {
  e.preventDefault();
  const inicio = C.deInputLocal(fT.inicio.value), fin = C.deInputLocal(fT.fin.value);
  if (!inicio || !fin || fin <= inicio) return toast('El fin del turno debe ser posterior al inicio', true);
  const inicioProduccion = C.deInputLocal(fT.inicioProduccion.value), finProduccion = C.deInputLocal(fT.finProduccion.value) || fin;
  if (finProduccion <= (inicioProduccion || inicio)) return toast('El término de producción debe ser posterior al inicio', true);
  if (inicioProduccion && (inicioProduccion < inicio - 4 * 3600000 || inicioProduccion > fin)) return toast('El inicio de producción debe quedar dentro del turno', true);
  const d = { fecha: fT.fecha.value, turno: fT.turno.value, operador: fT.operador.value, cliente: fT.cliente.value, producto: fT.producto.value, estado: fT.estado.value, inicio, fin, inicioProduccion, finProduccion, observaciones: fT.observaciones.value.trim() };
  for (const k of ['metaBolsas', 'metaCajas', 'metaKg', 'bolsasPorCaja', 'kgPorBolsa']) d[k] = numOrNull(fT[k].value);
  if (!(C.metaBolsas(d) > 0)) return toast('Ingresa la meta en bolsas (o en cajas con bolsas por caja)', true);
  const id = fT.rid.value;
  if (id) {
    const t = S.turnos.find(x => x.id === id) || {};
    for (const k of ['kgProceso', 'kgEnvasados', 'bolsasConsumidas', 'cajasProducidas', 'cajasConsumidas']) d[k] = numOrNull(fT[k].value);
    if (C.estaCerrado(d) && !t.cierreReal) d.cierreReal = Math.min(Date.now(), fin);
    if (!C.estaCerrado(d) && C.estaCerrado(t)) d.cierreReal = null;
    store.update('turnos', id, d).catch(falla);
    fT.reset(); fT.rid.value = ''; toast('Turno actualizado'); location.hash = 'historial';
  } else {
    const dup = abiertos().find(x => x.fecha === d.fecha && x.turno === d.turno && x.cliente === d.cliente && x.producto === d.producto);
    if (dup && !confirmar('dup', $('#btnGuardarTurno'), 'Ya hay uno igual abierto. ¿Abrir otro?')) return;
    const nid = store.nuevoId('turnos');
    store.set('turnos', nid, { ...d, lecturas: [], detenciones: [], creado: Date.now(), creadoPor: yo.email }).catch(falla);
    setSel(nid); firmaDet = ''; fT.reset(); fT.rid.value = ''; toast('Turno abierto'); location.hash = 'turno';
  }
};
$('#btnBorrarTurno').onclick = e => {
  const id = fT.rid.value; if (!id || !esAdmin) return;
  if (!confirmar('borrarTurno' + id, e.target, '¿Eliminar definitivamente? Toca de nuevo')) return;
  store.del('turnos', id).then(() => toast('Turno eliminado')).catch(falla);
  if (selId === id) setSel(null);
  prepararNuevoTurno(); location.hash = 'historial';
};

/* ---------- causas ---------- */
$('#formCausa').onsubmit = e => {
  e.preventDefault();
  const f = e.target, t = S.turnos.find(x => x.id === f.turnoId.value);
  if (!t) return toast('Selecciona un turno', true);
  const cantidad = Number(f.cantidad.value || 0), minutos = Number(f.minutos.value || 0);
  if (!(cantidad >= 0) || !(minutos >= 0)) return toast('Cantidad y minutos deben ser 0 o más', true);
  const d = { turnoId: t.id, fecha: t.fecha, turno: t.turno, categoria: f.categoria.value, equipo: f.equipo.value.trim(), unidad: f.unidad.value, cantidad: f.unidad.value === 'sin cuantificar' ? 0 : cantidad, minutos, responsable: f.responsable.value.trim(), descripcion: f.descripcion.value.trim(), accion: f.accion.value.trim(), creado: Date.now(), por: yo.email };
  store.set('causas', store.nuevoId('causas'), d).catch(falla);
  f.reset(); f.turnoId.value = t.id; toast('Causa registrada');
};
$('#cMetrica').onchange = () => renderCausas();
function renderCausas() {
  const met = $('#cMetrica').value, tot = {};
  for (const c of S.causas) { const k = c.categoria || 'Otra'; tot[k] = (tot[k] || 0) + (met === 'conteo' ? 1 : met === 'minutos' ? C.num(c.minutos) : c.unidad === met ? C.num(c.cantidad) : 0); }
  const r = Object.entries(tot).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]), max = r[0]?.[1] || 1;
  $('#ranking').innerHTML = r.length ? r.map(([k, v]) => `<div class="rank-row"><div><span>${esc(k)}</span><b>${C.fmt(v)}</b></div><div class="bar-h" style="width:${v / max * 100}%"></div></div>`).join('') : '<p class="muted">Sin datos para esta medida.</p>';
  const tid = Object.fromEntries(S.turnos.map(t => [t.id, t]));
  $('#tablaCausas').innerHTML = S.causas.length ? '<thead><tr><th>Fecha / turno</th><th>Categoría</th><th>Equipo</th><th class="n">Pérdida</th><th class="n">Min</th><th>Descripción / acción</th><th></th></tr></thead><tbody>' + S.causas.map(c =>
    `<tr><td data-l="Fecha / turno">${esc(C.fechaCorta(c.fecha))} · ${esc(tid[c.turnoId]?.turno || c.turno || '—')}</td><td data-l="Categoría">${esc(c.categoria)}</td><td data-l="Equipo">${esc(c.equipo)}</td><td class="n" data-l="Pérdida">${c.unidad === 'sin cuantificar' ? 'No cuantificada' : C.fmt(C.num(c.cantidad)) + ' ' + esc(c.unidad)}</td><td class="n" data-l="Minutos">${C.fmt(C.num(c.minutos))}</td><td data-l="Descripción">${esc(c.descripcion)}${c.accion ? `<br><span class="muted">Acción: ${esc(c.accion)}</span>` : ''}</td><td>${esAdmin ? `<button type="button" class="lnk peligro" data-borrar-causa="${esc(c.id)}">Eliminar</button>` : ''}</td></tr>`).join('') + '</tbody>' : '<tbody><tr><td class="muted">Sin incidencias registradas.</td></tr></tbody>';
}
$('#tablaCausas').onclick = e => { const b = e.target.closest('[data-borrar-causa]'); if (!b || !confirmar('causa' + b.dataset.borrarCausa, b, '¿Eliminar?')) return; store.del('causas', b.dataset.borrarCausa).catch(falla); };

/* ---------- historial ---------- */
$('#hFiltro').oninput = () => renderHistorial();
function renderHistorial() {
  const cfg = S.config, ahora = Date.now();
  const fin = S.turnos.filter(C.estaCerrado), kpis = fin.map(t => C.kpi(t, cfg).total).filter(v => v != null);
  const prom = kpis.length ? kpis.reduce((a, b) => a + b, 0) / kpis.length : null;
  const ult = S.turnos[0];
  const tile = (l, v, s = '') => `<div class="kpi"><span>${l}</span><strong>${v}</strong>${s ? `<small>${s}</small>` : ''}</div>`;
  $('#hTiles').innerHTML = tile('Turnos registrados', C.fmt0(S.turnos.length), `${C.fmt0(fin.length)} finalizados`)
    + tile('Kg envasados', C.fmt0(S.turnos.reduce((a, t) => a + C.num(t.kgEnvasados), 0)), 'suma de turnos con dato')
    + `<div class="kpi ${C.color(prom, cfg)}"><span>KPI promedio</span><strong>${C.pct(prom)}</strong><small>${kpis.length} de ${fin.length} finalizados con KPI completo</small></div>`
    + tile('Último turno', ult ? esc(ult.turno || '—') : '—', ult ? esc(C.fechaCorta(ult.fecha) + ' · ' + (ult.estado || '')) : '');
  const q0 = $('#hFiltro').value.trim().toLowerCase();
  const mostrados = S.turnos.filter(t => !q0 || [C.fechaCorta(t.fecha), t.fecha, t.turno, t.cliente, t.producto, t.operador, t.estado].join(' ').toLowerCase().includes(q0));
  const mt = C.mermasTotales(mostrados.filter(C.estaCerrado)), alcance = q0 ? 'turnos filtrados' : 'todos los turnos';
  const tileM = (l, m, u) => `<div class="kpi ${m.pct == null ? '' : C.color(1 - m.pct, cfg)}"><span>${l}</span><strong>${C.pct(m.pct)}</strong><small>${m.pct == null ? 'sin datos' : `${C.fmt(m.cant, u === 'kg' ? 0 : 0)} ${u} · ${m.n} turno${m.n === 1 ? '' : 's'} · ${alcance}`}</small></div>`;
  $('#hTiles').innerHTML += `<div class="kpi ${mt.rendimiento == null ? '' : C.color(Math.min(mt.rendimiento / (cfg.metaRendimiento || 1), 1), cfg)}"><span>Rendimiento fruta</span><strong>${C.pct(mt.rendimiento)}</strong><small>${mt.rendimiento == null ? 'sin datos' : `meta ${C.pct(cfg.metaRendimiento)} · ${mt.nRend} turno${mt.nRend === 1 ? '' : 's'} · ${alcance}`}</small></div>`
    + tileM('Merma kilos', mt.kg, 'kg') + tileM('Merma bolsas', mt.bolsas, 'bolsas') + tileM('Merma cajas', mt.cajas, 'cajas');
  $('#hLeyenda').textContent = `Verde ≥ ${C.pct(cfg.verde, 0)} · Amarillo ≥ ${C.pct(cfg.amarillo, 0)} y < ${C.pct(cfg.verde, 0)} · Rojo < ${C.pct(cfg.amarillo, 0)}. Turnos en curso: cumplimiento proyectado (chip con borde). Gris: faltan datos.`;
  const q = $('#hFiltro').value.trim().toLowerCase();
  const lista = S.turnos.filter(t => !q || [C.fechaCorta(t.fecha), t.fecha, t.turno, t.cliente, t.producto, t.operador, t.estado].join(' ').toLowerCase().includes(q));
  const vis = lista.slice(0, 150);
  $('#hMas').textContent = lista.length > vis.length ? `Mostrando ${vis.length} de ${lista.length}. Usa el buscador para encontrar turnos anteriores.` : '';
  $('#tablaHist').innerHTML = '<thead><tr><th>Fecha</th><th>Turno</th><th>Cliente / producto</th><th>Operador</th><th class="n">Bolsas / meta</th><th>Cumplimiento</th><th>Rendimiento</th><th>Merma kg</th><th>Merma bolsas</th><th>Merma cajas</th><th>KPI</th><th class="n">Detenido</th><th></th></tr></thead><tbody>' + vis.map(t => {
    const c = C.calcTurno(t, ahora), k = C.kpi(t, cfg), cu = C.cumplimientoSemaforo(t, cfg, ahora), mm = C.mermas(t);
    const kp = c.cerrado ? (k.total == null ? `<span class="chip gris" title="Falta: ${esc(k.faltan.map(x => C.NOMBRES_KPI[x]).join(', '))}">Incompleto</span>` : chipV(k.total)) : '<span class="chip gris">En curso</span>';
    return `<tr class="${t.id === histSel ? 'sel' : ''}"><td data-l="Fecha">${esc(C.fechaCorta(t.fecha))}</td><td data-l="Turno">${esc(t.turno)}</td><td data-l="Cliente / producto">${esc(t.cliente)} / ${esc(t.producto)}</td><td data-l="Operador">${esc(t.operador)}</td><td class="n" data-l="Bolsas / meta">${C.fmt0(c.bolsas)} / ${C.fmt0(c.meta)}</td><td data-l="Cumplimiento">${chipV(cu.valor, cu.proyectado)}</td><td data-l="Rendimiento">${chipRend(mm.rendimiento)}</td><td data-l="Merma kg">${chipMerma(mm.kg, 'kg')}</td><td data-l="Merma bolsas">${chipMerma(mm.bolsas, 'bolsas')}</td><td data-l="Merma cajas">${chipMerma(mm.cajas, 'cajas')}</td><td data-l="KPI">${kp}</td><td class="n" data-l="Detenido">${C.fmt0(c.detenidoMin)} min</td><td><button type="button" class="lnk" data-ver="${esc(t.id)}">Ver</button>${c.cerrado ? '' : ` <button type="button" class="lnk" data-abrir="${esc(t.id)}">Abrir</button>`} <button type="button" class="lnk" data-editar="${esc(t.id)}">Editar</button></td></tr>`;
  }).join('') + '</tbody>';
  renderDetalle(); renderComparacion();
}
$('#tablaHist').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ver) { histSel = b.dataset.ver; renderHistorial(); $('#detalleTurno').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  if (b.dataset.abrir) { setSel(b.dataset.abrir); firmaDet = ''; location.hash = 'turno'; }
  if (b.dataset.editar) editarTurno(b.dataset.editar);
};
function renderDetalle() {
  const t = S.turnos.find(x => x.id === histSel), el = $('#detalleTurno');
  if (!t) { el.innerHTML = '<h2>Análisis de pérdidas</h2><p class="muted">Toca «Ver» en un turno del semáforo.</p>'; return; }
  const p = C.perdidas(t), k = C.kpi(t, S.config), c = C.calcTurno(t);
  const mm = C.mermas(t);
  const card = (l, v, u, pc) => `<div class="kpi"><span>${l}</span><strong>${v == null ? 'Sin datos' : C.fmt(v) + ' ' + u}</strong>${pc != null ? `<small>${C.pct(pc)} de merma</small>` : ''}</div>`;
  const suma = Object.values(k.puntosPerdidos).reduce((a, b) => a + (b || 0), 0);
  el.innerHTML = `<h2>Análisis de pérdidas</h2><p class="muted">${esc(etiquetaTurno(t))}</p>
    <div class="tiles">${card('Fruta no envasada (estimada)', p.fruta, 'kg', mm.kg.pct)}${card('Bolsas no aprovechadas', p.bolsas, 'unid.', mm.bolsas.pct)}${card('Cajas no aprovechadas', p.cajas, 'unid.', mm.cajas.pct)}${card('Puntos KPI no obtenidos', k.total == null ? null : 100 - k.total * 100, 'pp')}</div>
    <h3>Impacto de cada indicador en el KPI</h3>
    <div class="scroll"><table class="tabla"><thead><tr><th>Indicador</th><th class="n">Peso</th><th class="n">Resultado</th><th class="n">Puntos perdidos</th><th class="n">Participación</th></tr></thead><tbody>${Object.keys(C.NOMBRES_KPI).map(x => `<tr><td>${C.NOMBRES_KPI[x]}</td><td class="n">${C.pct(C.num(S.config.pesos[x]), 0)}</td><td class="n">${C.pct(k[x])}</td><td class="n">${k.puntosPerdidos[x] == null ? 'Sin datos' : C.fmt(k.puntosPerdidos[x]) + ' pp'}</td><td class="n">${k.puntosPerdidos[x] == null || !suma ? '—' : C.pct(k.puntosPerdidos[x] / suma)}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted chico">Rendimiento real: ${C.pct(k.rendReal)} (kg envasados / kg a proceso) frente a una meta de ${C.pct(S.config.metaRendimiento)}. Detenido: ${C.fmt0(c.detenidoMin)} min. Los kilos no envasados pueden incluir diferencias de inventario y rechazos; las pérdidas de fruta, bolsas y cajas no se suman entre sí.</p>
    ${(t.detenciones || []).length ? `<h3>Detenciones</h3><ul class="lista">${t.detenciones.map(d => `<li><span>${C.hora(d.inicio)}–${C.hora(d.fin)} · ${C.fmt0(((d.fin || Date.now()) - d.inicio) / 60000)} min · ${esc(d.motivo)}${d.obs ? ' · ' + esc(d.obs) : ''}</span></li>`).join('')}</ul>` : ''}`;
}
function renderComparacion() {
  const g = {};
  S.turnos.forEach(t => (g[t.turno || 'Sin turno'] ??= []).push(t));
  $('#tablaComp').innerHTML = '<thead><tr><th>Turno</th><th class="n">Registros</th><th class="n">Bolsas buenas</th><th class="n">Kg envasados</th><th>Cumplimiento prom.</th><th>Rendimiento</th><th>Merma kg</th><th>Merma bolsas</th><th>Merma cajas</th><th>KPI prom.</th><th class="n">Detenido prom.</th></tr></thead><tbody>' + Object.entries(g).map(([k, ts]) => {
    const mt = C.mermasTotales(ts.filter(C.estaCerrado));
    const fin = ts.filter(C.estaCerrado), cu = fin.map(t => C.kpi(t, S.config).cumplimiento).filter(v => v != null), kp = fin.map(t => C.kpi(t, S.config).total).filter(v => v != null);
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    return `<tr><td>${esc(k)}</td><td class="n">${ts.length}</td><td class="n">${C.fmt0(ts.reduce((a, t) => a + C.bolsasBuenas(t.lecturas), 0))}</td><td class="n">${C.fmt0(ts.reduce((a, t) => a + C.num(t.kgEnvasados), 0))}</td><td>${chipV(avg(cu))}</td><td>${chipRend(mt.rendimiento)}</td><td>${chipMerma(mt.kg, 'kg')}</td><td>${chipMerma(mt.bolsas, 'bolsas')}</td><td>${chipMerma(mt.cajas, 'cajas')}</td><td>${chipV(avg(kp))} <span class="muted chico">${kp.length}/${fin.length}</span></td><td class="n">${C.fmt0(avg(ts.map(t => C.calcTurno(t).detenidoMin)))} min</td></tr>`;
  }).join('') + '</tbody>';
}
$('#btnCsv').onclick = () => {
  const cols = ['fecha', 'turno', 'cliente', 'producto', 'operador', 'estado', 'inicio', 'fin', 'metaBolsas', 'bolsasBuenas', 'cajas', 'minutosDetenidos', 'kgProceso', 'kgEnvasados', 'bolsasConsumidas', 'cajasProducidas', 'cajasConsumidas', 'rendimientoReal', 'mermaKg', 'mermaKgPct', 'mermaBolsas', 'mermaBolsasPct', 'mermaCajas', 'mermaCajasPct', 'cumplimiento', 'kpiRendimiento', 'kpiControlCajas', 'kpiControlBolsas', 'kpi', 'observaciones'];
  const q = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const n = v => v == null || !Number.isFinite(v) ? '' : String(Math.round(v * 10000) / 10000).replace('.', ',');
  const filas = S.turnos.map(t => { const c = C.calcTurno(t), k = C.kpi(t, S.config), mm = C.mermas(t); return [t.fecha, t.turno, t.cliente, t.producto, t.operador, t.estado, C.aInputLocal(t.inicio).replace('T', ' '), C.aInputLocal(t.fin).replace('T', ' '), t.metaBolsas, c.bolsas, n(c.cajas), n(c.detenidoMin), n(t.kgProceso), n(t.kgEnvasados), t.bolsasConsumidas, t.cajasProducidas, t.cajasConsumidas, n(mm.rendimiento), n(mm.kg.cant), n(mm.kg.pct), n(mm.bolsas.cant), n(mm.bolsas.pct), n(mm.cajas.cant), n(mm.cajas.pct), n(k.cumplimiento), n(k.rendimiento), n(k.mermaCajas), n(k.mermaBolsas), n(k.total), t.observaciones].map(q).join(';'); });
  navigator.clipboard.writeText([cols.join(';'), ...filas].join('\n')).then(() => toast('CSV copiado: pégalo en Excel o Google Sheets'), () => toast('No se pudo copiar', true));
};

/* ---------- catálogos ---------- */
function renderCatalogos() {
  $('#catNota').textContent = esAdmin ? 'Desactivar conserva el historial: el elemento deja de aparecer al abrir turnos.' : 'Solo los administradores pueden modificar catálogos.';
  $$('#v-catalogos input, #v-catalogos select, #v-catalogos button').forEach(x => { if (!x.matches('[data-cat-acc]')) x.disabled = !esAdmin; });
  for (const f of $$('form.cat')) {
    const cat = f.dataset.cat;
    f.querySelector('.lista').innerHTML = porNombre(S[cat]).map(x => `<li><span class="${x.activo === false ? 'inact' : ''}">${esc(x.nombre)}${cat === 'productos' ? ` <span class="muted chico">${C.fmt0(x.bolsasPorCaja)} bol/caja · ${C.fmt(x.kgPorBolsa, 3)} kg</span>` : cat === 'tiposTurno' ? ` <span class="muted chico">${esc(x.horaInicio)}–${esc(x.horaFin)}${C.num(x.minutosCierre) ? ` · para ${C.fmt0(C.num(x.minutosCierre))} min antes` : ''}</span>` : ''}</span>${esAdmin ? `<button type="button" class="lnk" data-cat-acc="editar" data-id="${esc(x.id)}">Editar</button><button type="button" class="lnk" data-cat-acc="toggle" data-id="${esc(x.id)}">${x.activo === false ? 'Activar' : 'Desactivar'}</button>` : ''}</li>`).join('') || '<li class="muted">Vacío</li>';
  }
  $('#tablaMetas').innerHTML = '<thead><tr><th>Cliente</th><th>Producto</th><th class="n">Bolsas</th><th class="n">Cajas</th><th class="n">Kg</th><th></th></tr></thead><tbody>' + [...S.metas].sort((a, b) => (a.cliente + a.producto).localeCompare(b.cliente + b.producto, 'es')).map(m =>
    `<tr><td data-l="Cliente" class="${m.activo === false ? 'muted' : ''}">${esc(m.cliente)}</td><td data-l="Producto">${esc(m.producto)}</td><td class="n" data-l="Meta bolsas">${C.fmt0(m.metaBolsas)}</td><td class="n" data-l="Meta cajas">${C.fmt0(m.metaCajas)}</td><td class="n" data-l="Meta kg">${C.fmt(m.metaKg)}</td><td>${esAdmin ? `<button type="button" class="lnk" data-cat-acc="editarMeta" data-id="${esc(m.id)}">Editar</button><button type="button" class="lnk" data-cat-acc="toggleMeta" data-id="${esc(m.id)}">${m.activo === false ? 'Activar' : 'Desactivar'}</button>` : ''}</td></tr>`).join('') + '</tbody>';
}
$('#v-catalogos').addEventListener('click', e => {
  const b = e.target.closest('[data-cat-acc]'); if (!b || !esAdmin) return;
  const id = b.dataset.id, acc = b.dataset.catAcc;
  if (acc === 'editarMeta' || acc === 'toggleMeta') {
    const m = S.metas.find(x => x.id === id); if (!m) return;
    if (acc === 'toggleMeta') return store.update('metas', id, { activo: m.activo === false }).catch(falla);
    const f = $('#formMeta'); f.rid.value = id; $('#mCliente').innerHTML = opciones(S.clientes, m.cliente); $('#mProducto').innerHTML = opciones(S.productos, m.producto);
    ['metaBolsas', 'metaCajas', 'metaKg'].forEach(k => { f[k].value = m[k] ?? ''; }); f.scrollIntoView({ behavior: 'smooth', block: 'center' }); return;
  }
  const f = b.closest('form.cat'), cat = f.dataset.cat, x = S[cat].find(y => y.id === id); if (!x) return;
  if (acc === 'toggle') return store.update(cat, id, { activo: x.activo === false }).catch(falla);
  f.rid.value = id; for (const el of f.elements) if (el.name && el.name !== 'rid' && x[el.name] != null) el.value = x[el.name];
  f.nombre.focus();
});
for (const f of $$('form.cat')) {
  f.onsubmit = e => {
    e.preventDefault(); if (!esAdmin) return;
    const cat = f.dataset.cat, nombre = f.nombre.value.trim(), id = f.rid.value;
    if (S[cat].some(x => x.id !== id && String(x.nombre).trim().toLowerCase() === nombre.toLowerCase())) return toast('Ya existe ese nombre', true);
    const viejo = S[cat].find(x => x.id === id);
    const d = { nombre, activo: viejo ? viejo.activo !== false : true };
    if (cat === 'productos') { d.bolsasPorCaja = numOrNull(f.bolsasPorCaja.value); d.kgPorBolsa = numOrNull(f.kgPorBolsa.value); }
    if (cat === 'tiposTurno') { d.horaInicio = f.horaInicio.value; d.horaFin = f.horaFin.value; d.minutosCierre = numOrNull(f.minutosCierre.value) || 0; }
    store.set(cat, id || store.nuevoId(cat), d).catch(falla);
    f.reset(); f.rid.value = ''; toast('Guardado');
  };
  f.addEventListener('reset', () => setTimeout(() => { f.rid.value = ''; }));
}
$('#formMeta').onsubmit = e => {
  e.preventDefault(); if (!esAdmin) return;
  const f = e.target, id = f.rid.value;
  const d = { cliente: f.cliente.value, producto: f.producto.value, metaBolsas: numOrNull(f.metaBolsas.value), metaCajas: numOrNull(f.metaCajas.value), metaKg: numOrNull(f.metaKg.value) };
  if (!d.cliente || !d.producto) return toast('Selecciona cliente y producto', true);
  if (!(d.metaBolsas > 0) && !(d.metaCajas > 0)) return toast('Ingresa una meta de bolsas o cajas mayor que cero', true);
  if (S.metas.some(x => x.id !== id && x.cliente === d.cliente && x.producto === d.producto)) return toast('Ya existe una meta para esa combinación: edítala', true);
  d.activo = S.metas.find(x => x.id === id)?.activo !== false;
  store.set('metas', id || store.nuevoId('metas'), d).catch(falla);
  f.reset(); f.rid.value = ''; toast('Meta guardada');
};
$('#formMeta').addEventListener('reset', () => setTimeout(() => { $('#formMeta').rid.value = ''; }));

/* ---------- ajustes ---------- */
function llenarConfig() {
  const f = $('#formConfig'); if (f.contains(document.activeElement)) return;
  const c = S.config;
  for (const k of Object.keys(c.pesos)) f[k].value = Math.round(c.pesos[k] * 1000) / 10;
  f.metaRendimiento.value = c.metaRendimiento * 100; f.verde.value = c.verde * 100; f.amarillo.value = c.amarillo * 100;
}
$('#formConfig').onsubmit = e => {
  e.preventDefault(); const f = e.target, p = k => Number(f[k].value) / 100;
  if (p('amarillo') > p('verde')) return toast('El umbral amarillo debe ser menor que el verde', true);
  store.set('config', 'general', { pesos: { cumplimiento: p('cumplimiento'), rendimiento: p('rendimiento'), mermaCajas: p('mermaCajas'), mermaBolsas: p('mermaBolsas') }, metaRendimiento: p('metaRendimiento'), verde: p('verde'), amarillo: p('amarillo') }).catch(falla);
  toast('Ajustes guardados');
};
function renderUsuarios() {
  $('#listaUsuarios').innerHTML = store.modo === 'demo' ? '<li class="muted">En modo demostración no hay usuarios.</li>' : S.usuarios.map(u => `<li><span>${esc(u.id)}${u.nombre ? ' · ' + esc(u.nombre) : ''} <span class="chip ${u.rol === 'admin' ? 'amarillo' : 'gris'}">${u.rol === 'admin' ? 'Administrador' : 'Operador'}</span></span>${u.id === yo.email ? '<span class="muted chico">tú</span>' : `<button type="button" class="lnk peligro" data-quitar="${esc(u.id)}">Quitar</button>`}</li>`).join('');
}
$('#formUsuario').onsubmit = e => {
  e.preventDefault(); const f = e.target, email = f.email.value.trim().toLowerCase();
  if (store.modo === 'demo') return toast('Conecta Firebase para gestionar usuarios', true);
  store.set('usuarios', email, { rol: f.rol.value, nombre: f.nombre.value.trim() }).catch(falla);
  f.reset(); toast('Acceso guardado para ' + email);
};
$('#listaUsuarios').onclick = e => { const b = e.target.closest('[data-quitar]'); if (!b || !confirmar('u' + b.dataset.quitar, b, '¿Quitar acceso?')) return; store.del('usuarios', b.dataset.quitar).catch(falla); };
$('#btnReiniciarDemo').onclick = e => { if (!confirmar('demo', e.target, '¿Borrar y restaurar? Toca de nuevo')) return; store.reiniciarDemo?.(); setSel(null); toast('Datos de ejemplo restaurados'); };

let importacion = null;
$('#archivoImport').onchange = async e => {
  const file = e.target.files[0]; importacion = null; $('#btnImportar').hidden = true;
  if (!file) return;
  $('#importInfo').textContent = 'Leyendo planilla…';
  try {
    importacion = await prepararImportacion(file, () => store.nuevoId('x'));
    $('#importInfo').innerHTML = importacion.resumen.map(r => `<div>${esc(r)}</div>`).join('');
    $('#btnImportar').hidden = !importacion.items.length;
  } catch (err) { console.error(err); $('#importInfo').textContent = 'No se pudo leer el archivo: ' + (err.message || err); }
};
$('#btnImportar').onclick = async e => {
  if (!importacion) return; const b = e.target; b.disabled = true;
  try {
    await store.lote(importacion.items, (n, t) => { $('#importInfo').textContent = `Importando… ${n} de ${t}`; });
    $('#importInfo').textContent = `Listo: ${importacion.items.length} registros importados. Revisa los horarios de los tipos de turno en Catálogos.`;
    b.hidden = true; $('#archivoImport').value = '';
  } catch (err) { falla(err); } finally { b.disabled = false; }
};

/* ---------- maleta de herramientas ---------- */
const maleta = crearMaleta({ $, esc, S, toast, falla, confirmar, etiquetaTurno, opciones, turnoSel, store: () => store, yo: () => yo, esAdmin: () => esAdmin });
