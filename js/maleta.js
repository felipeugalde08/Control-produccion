// Control de maleta de herramientas: revisión al ingreso y a la salida de cada turno,
// con dos fotos y un checklist numerado (por defecto 93 ítems).
// Las fotos se comprimen en el teléfono y se guardan aparte (colección maletaFotos)
// para que el listado de revisiones cargue rápido.
import * as C from './calc.js';

const SIGUIENTE = { OK: 'Falta', Falta: 'Dañado', 'Dañado': 'OK' };
const CLASE = { OK: 'ok', Falta: 'falta', 'Dañado': 'danado' };
export const FOTOS = [['maleta', 'Maleta abierta'], ['puntas', 'Caja de puntas abierta']];

/** Reduce la foto a JPEG liviano (< ~500 KB) para guardarla en Firestore. */
export async function comprimir(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('No se pudo leer la foto')); i.src = url; });
    for (const [max, q] of [[1280, 0.6], [1024, 0.5], [800, 0.45], [640, 0.4]]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', q);
      if (d.length < 650000) return d;
    }
    throw new Error('La foto es demasiado pesada');
  } finally { URL.revokeObjectURL(url); }
}

export function crearMaleta(ctx) {
  const { $, esc, S, toast, falla, confirmar, etiquetaTurno, opciones } = ctx;
  let marcas = {};            // número → { estado, obs }
  let fotos = { maleta: null, puntas: null };
  let verId = null, preTurno = null;
  const f = $('#formMaleta');

  const total = () => Math.max(1, Math.min(300, C.num(S.maletaCfg?.cantidad) || 93));
  const nombre = n => String(S.maletaCfg?.items?.[n - 1] || '').trim();
  const etiqueta = n => nombre(n) ? `${n} · ${nombre(n)}` : `Ítem ${n}`;
  const novedades = m => Object.entries(m || {}).filter(([, v]) => v && v.estado && v.estado !== 'OK').sort((a, b) => a[0] - b[0]);
  const revisionesDe = id => S.maleta.filter(r => r.turnoId === id);
  const tipoSel = () => f.querySelector('[name=tipo]:checked').value;

  /* ---------- estado en «Turno en curso» ---------- */
  function estadoTurno(t) {
    const rs = revisionesDe(t.id);
    const parte = tipo => {
      const r = rs.find(x => x.tipo === tipo);
      if (!r) return `<span class="chip gris">${tipo}: pendiente</span>`;
      return `<span class="chip ${r.novedades ? 'rojo' : 'verde'}">${tipo} ${C.hora(r.t)} · ${r.novedades ? r.novedades + ' novedad' + (r.novedades > 1 ? 'es' : '') : 'todo OK'}</span>`;
    };
    return `<div class="fila-tit"><h3>Maleta de herramientas</h3><a class="btn ghost sm" href="#maleta" data-maleta-turno="${esc(t.id)}">Revisar maleta</a></div><div class="chips">${parte('Ingreso')} ${parte('Salida')}</div>`;
  }
  const faltaSalida = t => !revisionesDe(t.id).some(r => r.tipo === 'Salida');

  /* ---------- formulario ---------- */
  function prefijar(turnoId) { preTurno = turnoId; }
  function sugerirTipo() {
    const id = $('#mlTurno').value;
    const tieneIngreso = revisionesDe(id).some(r => r.tipo === 'Ingreso');
    f.querySelector(`[name=tipo][value=${tieneIngreso ? 'Salida' : 'Ingreso'}]`).checked = true;
  }
  function llenarSelects() {
    const sel = $('#mlTurno');
    const abiertos = S.turnos.filter(t => !C.estaCerrado(t));
    const lista = [...abiertos, ...S.turnos.filter(t => C.estaCerrado(t)).slice(0, 30)];
    let actual = preTurno || sel.value || ctx.turnoSel()?.id || lista[0]?.id;
    sel.innerHTML = lista.length ? lista.map(t => `<option value="${esc(t.id)}"${t.id === actual ? ' selected' : ''}>${esc(etiquetaTurno(t))}${C.estaCerrado(t) ? ' (finalizado)' : ''}</option>`).join('') : '<option value="">No hay turnos</option>';
    if (preTurno) { preTurno = null; sugerirTipo(); }
    const t = S.turnos.find(x => x.id === sel.value);
    const resp = $('#mlResp');
    resp.innerHTML = opciones(S.operadores, resp.value || t?.operador);
  }
  $('#mlTurno').addEventListener('change', () => { sugerirTipo(); const t = S.turnos.find(x => x.id === $('#mlTurno').value); if (t) $('#mlResp').innerHTML = opciones(S.operadores, t.operador); pintarAyuda(); });
  f.querySelectorAll('[name=tipo]').forEach(r => r.addEventListener('change', pintarAyuda));

  function pintarGrid() {
    const n = total();
    $('#mlGrid').innerHTML = Array.from({ length: n }, (_, i) => {
      const k = i + 1, e = marcas[k]?.estado || 'OK';
      return `<button type="button" class="it ${CLASE[e]}" data-n="${k}" aria-label="${esc(etiqueta(k))}: ${e}" title="${esc(etiqueta(k))}">${k}</button>`;
    }).join('');
    pintarResumen(); pintarNovedades();
  }
  function pintarResumen() {
    const nov = novedades(marcas).length, n = total();
    const r = $('#mlResumen'); r.className = 'chip ' + (nov ? 'rojo' : 'verde');
    r.textContent = nov ? `${n - nov} OK · ${nov} con novedad` : `${n} de ${n} OK`;
  }
  function pintarNovedades() {
    const lista = novedades(marcas);
    $('#mlNovedades').innerHTML = lista.length ? '<h3>Novedades</h3>' + lista.map(([k, v]) =>
      `<div class="nov"><div class="nov-tit"><b>${esc(etiqueta(k))}</b><span class="chip ${v.estado === 'Falta' ? 'rojo' : 'amarillo'}">${esc(v.estado)}</span></div>
       <input data-obs="${k}" value="${esc(v.obs || '')}" placeholder="Observación obligatoria (qué pasó, a quién se avisó)" maxlength="300"></div>`).join('') : '';
  }
  // Ayuda para la salida: novedades que ya venían del ingreso.
  function pintarAyuda() {
    const el = $('#mlAyuda'), id = $('#mlTurno').value;
    const ing = revisionesDe(id).find(r => r.tipo === 'Ingreso');
    if (tipoSel() !== 'Salida' || !ing) { el.innerHTML = ''; return; }
    const nov = novedades(ing.items);
    el.innerHTML = nov.length
      ? `<p class="muted">Al ingreso (${C.hora(ing.t)}) había ${nov.length} novedad${nov.length > 1 ? 'es' : ''}: ${nov.map(([k, v]) => esc(k + ' ' + v.estado.toLowerCase())).join(', ')}.</p><button type="button" class="btn ghost sm" id="mlCopiar">Partir desde las novedades del ingreso</button>`
      : `<p class="muted">Al ingreso (${C.hora(ing.t)}) la maleta estaba completa.</p>`;
  }
  $('#mlAyuda').addEventListener('click', e => {
    if (e.target.id !== 'mlCopiar') return;
    const ing = revisionesDe($('#mlTurno').value).find(r => r.tipo === 'Ingreso');
    marcas = {}; for (const [k, v] of novedades(ing?.items)) marcas[k] = { estado: v.estado, obs: v.obs || '' };
    pintarGrid(); toast('Se copiaron las novedades del ingreso');
  });
  $('#mlGrid').addEventListener('click', e => {
    const b = e.target.closest('.it'); if (!b) return;
    const k = +b.dataset.n, e0 = marcas[k]?.estado || 'OK', e1 = SIGUIENTE[e0];
    if (e1 === 'OK') delete marcas[k]; else marcas[k] = { estado: e1, obs: marcas[k]?.obs || '' };
    b.className = 'it ' + CLASE[e1]; b.setAttribute('aria-label', `${etiqueta(k)}: ${e1}`);
    pintarResumen(); pintarNovedades();
  });
  $('#mlNovedades').addEventListener('input', e => { const k = e.target.dataset.obs; if (k && marcas[k]) marcas[k].obs = e.target.value; });
  $('#mlTodoOk').onclick = () => { marcas = {}; pintarGrid(); };

  for (const lab of f.querySelectorAll('.foto')) {
    const input = lab.querySelector('input'), img = lab.querySelector('img'), clave = lab.dataset.foto;
    input.addEventListener('change', async () => {
      const file = input.files[0]; if (!file) return;
      lab.classList.add('cargando');
      try { fotos[clave] = await comprimir(file); img.src = fotos[clave]; img.hidden = false; lab.classList.add('lista'); }
      catch (err) { falla(err); }
      finally { lab.classList.remove('cargando'); input.value = ''; }
    });
  }
  function limpiar() {
    marcas = {}; fotos = { maleta: null, puntas: null };
    f.querySelectorAll('.foto').forEach(l => { l.classList.remove('lista'); const i = l.querySelector('img'); i.hidden = true; i.removeAttribute('src'); });
    f.obs.value = ''; pintarGrid(); sugerirTipo(); pintarAyuda();
  }

  f.onsubmit = e => {
    e.preventDefault();
    const store = ctx.store(), yo = ctx.yo();
    const t = S.turnos.find(x => x.id === $('#mlTurno').value);
    if (!t) return toast('Selecciona el turno', true);
    if (!$('#mlResp').value) return toast('Selecciona el responsable de la revisión', true);
    for (const [clave, txt] of FOTOS) if (!fotos[clave]) return toast(`Falta la foto: ${txt}`, true);
    const nov = novedades(marcas), sinObs = nov.find(([, v]) => !String(v.obs || '').trim());
    if (sinObs) { const i = $(`#mlNovedades [data-obs="${sinObs[0]}"]`); i?.focus(); return toast(`Escribe la observación del ${etiqueta(sinObs[0]).toLowerCase()}`, true); }
    const tipo = tipoSel();
    if (revisionesDe(t.id).some(r => r.tipo === tipo) && !confirmar('mlDup' + t.id + tipo, $('#mlGuardar'), `Ya hay una revisión de ${tipo.toLowerCase()} en este turno. ¿Guardar otra?`)) return;
    const id = store.nuevoId('maleta'), ahora = Date.now();
    const items = Object.fromEntries(nov.map(([k, v]) => [k, { estado: v.estado, obs: v.obs.trim(), nombre: nombre(+k) }]));
    for (const [clave] of FOTOS) store.set('maletaFotos', `${id}-${clave}`, { maletaId: id, foto: fotos[clave], t: ahora }).catch(falla);
    store.set('maleta', id, { turnoId: t.id, fecha: t.fecha, turno: t.turno, cliente: t.cliente, producto: t.producto, tipo, responsable: $('#mlResp').value, t: ahora, por: yo.email, total: total(), novedades: nov.length, items, obs: f.obs.value.trim() }).catch(falla);
    toast(`Revisión de ${tipo.toLowerCase()} guardada${nov.length ? ` con ${nov.length} novedad${nov.length > 1 ? 'es' : ''}` : ': todo OK'}`);
    verId = id; setTimeout(limpiar, 400);
  };

  /* ---------- historial y detalle ---------- */
  $('#mlFiltro').oninput = () => pintarLista();
  function pintarLista() {
    const q = $('#mlFiltro').value.trim().toLowerCase();
    const lista = S.maleta.filter(r => !q || [C.fechaCorta(r.fecha), r.turno, r.tipo, r.responsable, r.cliente].join(' ').toLowerCase().includes(q)).slice(0, 100);
    $('#mlLista').innerHTML = lista.length ? lista.map(r => `<li><button type="button" class="rev${r.id === verId ? ' on' : ''}" data-ver="${esc(r.id)}">
      <span><b>${esc(r.tipo)}</b> · ${esc(C.fechaCorta(r.fecha))} · ${esc(r.turno)}<br><span class="muted chico">${esc(r.responsable)} · ${C.hora(r.t)}</span></span>
      <span class="chip ${r.novedades ? 'rojo' : 'verde'}">${r.novedades ? r.novedades + ' novedad' + (r.novedades > 1 ? 'es' : '') : 'Todo OK'}</span></button></li>`).join('')
      : '<li class="muted">Sin revisiones todavía.</li>';
  }
  $('#mlLista').addEventListener('click', e => { const b = e.target.closest('[data-ver]'); if (!b) return; verId = b.dataset.ver; pintarLista(); pintarDetalle(); $('#mlDetalle').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

  let fotosCargadas = {};
  async function pintarDetalle() {
    const el = $('#mlDetalle'), r = S.maleta.find(x => x.id === verId);
    el.hidden = !r; if (!r) return;
    const ing = r.tipo === 'Salida' ? revisionesDe(r.turnoId).find(x => x.tipo === 'Ingreso') : null;
    const nov = novedades(r.items);
    const marca = k => { if (!ing) return ''; const a = ing.items?.[k]; return a ? `<span class="muted chico"> · ya venía del ingreso (${esc(a.estado.toLowerCase())})</span>` : ' <span class="chip rojo">nuevo desde el ingreso</span>'; };
    const repuestos = ing ? novedades(ing.items).filter(([k]) => !r.items?.[k]) : [];
    el.innerHTML = `<div class="fila-tit"><h2>${esc(r.tipo)} · ${esc(C.fechaCorta(r.fecha))} · ${esc(r.turno)}</h2>${ctx.esAdmin() ? `<button type="button" class="btn ghost peligro sm" id="mlBorrar">Eliminar</button>` : ''}</div>
      <p class="muted">${esc(r.cliente || '')} ${r.producto ? '/ ' + esc(r.producto) : ''} · Responsable: ${esc(r.responsable)} · ${C.hora(r.t)} · registró ${esc(String(r.por || '').split('@')[0])}</p>
      <div class="fotos ver">${FOTOS.map(([k, txt]) => `<figure><img data-foto-de="${esc(r.id)}-${k}" alt="${esc(txt)}"><figcaption>${esc(txt)}</figcaption></figure>`).join('')}</div>
      <h3>${nov.length ? `${nov.length} de ${r.total} ítems con novedad` : `Los ${r.total} ítems OK`}</h3>
      ${nov.length ? `<ul class="lista">${nov.map(([k, v]) => `<li><span><b>${esc(v.nombre ? k + ' · ' + v.nombre : 'Ítem ' + k)}</b> <span class="chip ${v.estado === 'Falta' ? 'rojo' : 'amarillo'}">${esc(v.estado)}</span>${marca(k)}<br><span class="muted">${esc(v.obs)}</span></span></li>`).join('')}</ul>` : ''}
      ${repuestos.length ? `<p class="muted">Repuestos respecto al ingreso: ${repuestos.map(([k]) => esc(k)).join(', ')}.</p>` : ''}
      ${r.obs ? `<p><b>Observación:</b> ${esc(r.obs)}</p>` : ''}`;
    for (const img of el.querySelectorAll('[data-foto-de]')) {
      const key = img.dataset.fotoDe;
      if (fotosCargadas[key]) { img.src = fotosCargadas[key]; continue; }
      ctx.store().get('maletaFotos', key).then(d => {
        if (d?.foto && /^data:image\/jpeg;base64,/.test(d.foto)) { fotosCargadas[key] = d.foto; if (img.isConnected) img.src = d.foto; }
        else if (img.isConnected) img.replaceWith(Object.assign(document.createElement('p'), { className: 'muted', textContent: 'Foto aún no disponible (puede estar subiéndose).' }));
      }).catch(falla);
    }
    const b = $('#mlBorrar');
    if (b) b.onclick = () => {
      if (!confirmar('mlBorrar' + r.id, b, '¿Eliminar revisión y fotos? Toca de nuevo')) return;
      const st = ctx.store();
      Promise.all([st.del('maleta', r.id), ...FOTOS.map(([k]) => st.del('maletaFotos', `${r.id}-${k}`))]).then(() => toast('Revisión eliminada')).catch(falla);
      verId = null; el.hidden = true;
    };
  }

  /* ---------- ajustes del checklist (solo admin) ---------- */
  function llenarAjustes() {
    const a = $('#formMaletaCfg'); if (a.contains(document.activeElement)) return;
    a.cantidad.value = total();
    a.items.value = (S.maletaCfg?.items || []).join('\n');
  }
  $('#formMaletaCfg').onsubmit = e => {
    e.preventDefault(); const a = e.target;
    const cantidad = Math.round(Number(a.cantidad.value));
    if (!(cantidad >= 1 && cantidad <= 300)) return toast('La cantidad de ítems debe estar entre 1 y 300', true);
    const items = a.items.value.split('\n').map(s => s.trim()).slice(0, cantidad);
    while (items.length && !items[items.length - 1]) items.pop();
    ctx.store().set('config', 'maleta', { cantidad, items }).then(() => toast('Checklist guardado')).catch(falla);
  };

  let gridListo = 0;
  function render() {
    llenarSelects(); pintarLista();
    if (gridListo !== total()) { gridListo = total(); pintarGrid(); }
    pintarAyuda();
    if (verId) pintarDetalle();
  }
  return { render, estadoTurno, faltaSalida, prefijar, llenarAjustes, limpiar };
}
