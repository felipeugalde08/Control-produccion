// Capa de datos. Con configuración de Firebase usa Firestore + Authentication;
// sin ella, un almacén de demostración en el navegador con la misma interfaz.
import { firebaseConfig } from './firebase-config.js';
import { horario, hoy } from './calc.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const limpio = o => JSON.parse(JSON.stringify(o)); // quita undefined (Firestore lo rechaza)

export async function crearStore() {
  return firebaseConfig.apiKey && firebaseConfig.projectId ? crearFirebase() : crearDemo();
}

async function crearFirebase() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch { db = F.getFirestore(app); }
  const ref = (col, id) => F.doc(db, col, id);
  return {
    modo: 'firebase',
    onAuth: cb => A.onAuthStateChanged(auth, u => cb(u ? { email: (u.email || '').toLowerCase(), nombre: u.displayName || u.email } : null)),
    loginGoogle: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()),
    loginEmail: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
    recuperar: e => A.sendPasswordResetEmail(auth, e),
    logout: () => A.signOut(auth),
    perfil: async email => { const s = await F.getDoc(ref('usuarios', email)); return s.exists() ? s.data() : null; },
    listen(col, { orden, dir = 'asc', limite } = {}, cb, err) {
      const partes = [F.collection(db, col)];
      if (orden) partes.push(F.orderBy(orden, dir));
      if (limite) partes.push(F.limit(limite));
      return F.onSnapshot(F.query(...partes), { includeMetadataChanges: true },
        s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })), { pendiente: s.metadata.hasPendingWrites, cache: s.metadata.fromCache }), err);
    },
    listenDoc: (col, id, cb, err) => F.onSnapshot(ref(col, id), s => cb(s.exists() ? s.data() : null), err),
    get: async (col, id) => { const d = await F.getDoc(ref(col, id)); return d.exists() ? d.data() : null; },
    nuevoId: col => F.doc(F.collection(db, col)).id,
    set: (col, id, data) => F.setDoc(ref(col, id), limpio(data)),
    update: (col, id, data) => F.updateDoc(ref(col, id), limpio(data)),
    del: (col, id) => F.deleteDoc(ref(col, id)),
    agregarLectura: (id, l) => F.updateDoc(ref('turnos', id), { lecturas: F.arrayUnion(limpio(l)) }),
    quitarLectura: (id, l) => F.updateDoc(ref('turnos', id), { lecturas: F.arrayRemove(l) }),
    async lote(items, progreso) {
      for (let i = 0; i < items.length; i += 400) {
        const b = F.writeBatch(db);
        items.slice(i, i + 400).forEach(x => b.set(ref(x.col, x.id), limpio(x.data)));
        await b.commit(); progreso?.(Math.min(items.length, i + 400), items.length);
      }
    },
  };
}

function crearDemo() {
  const KEY = 'control-produccion-demo-v1';
  let datos;
  try { datos = JSON.parse(localStorage.getItem(KEY)); } catch { datos = null; }
  if (!datos) datos = semilla();
  const subs = new Set();
  const guardar = () => { try { localStorage.setItem(KEY, JSON.stringify(datos)); } catch { /* sin almacenamiento: queda en memoria */ } };
  const avisar = () => { guardar(); setTimeout(() => subs.forEach(s => s()), 0); };
  const col = c => (datos[c] ??= {});
  let id = 0;
  return {
    modo: 'demo',
    onAuth: cb => { setTimeout(() => cb({ email: 'demo@ejemplo.cl', nombre: 'Usuario demo' }), 0); return () => {}; },
    loginGoogle: async () => {}, loginEmail: async () => {}, recuperar: async () => {}, logout: async () => {},
    perfil: async () => ({ rol: 'admin', nombre: 'Usuario demo' }),
    listen(c, { orden, dir = 'asc', limite } = {}, cb) {
      const s = () => {
        let a = Object.entries(col(c)).map(([id, d]) => ({ id, ...structuredClone(d) }));
        if (orden) a.sort((x, y) => (x[orden] > y[orden] ? 1 : x[orden] < y[orden] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
        cb(limite ? a.slice(0, limite) : a, { pendiente: false, cache: false });
      };
      subs.add(s); s(); return () => subs.delete(s);
    },
    async get(c, i) { return col(c)[i] ? structuredClone(col(c)[i]) : null; },
    listenDoc(c, i, cb) { const s = () => cb(col(c)[i] ? structuredClone(col(c)[i]) : null); subs.add(s); s(); return () => subs.delete(s); },
    nuevoId: () => 'd' + Date.now().toString(36) + (id++).toString(36) + Math.random().toString(36).slice(2, 6),
    async set(c, i, d) { col(c)[i] = limpio(d); avisar(); },
    async update(c, i, d) { if (!col(c)[i]) throw new Error('No existe'); Object.assign(col(c)[i], limpio(d)); avisar(); },
    async del(c, i) { delete col(c)[i]; avisar(); },
    async agregarLectura(i, l) { (col('turnos')[i].lecturas ??= []).push(limpio(l)); avisar(); },
    async quitarLectura(i, l) { const t = col('turnos')[i]; t.lecturas = (t.lecturas || []).filter(x => JSON.stringify(x) !== JSON.stringify(l)); avisar(); },
    async lote(items, progreso) { items.forEach(x => { col(x.col)[x.id] = limpio(x.data); }); avisar(); progreso?.(items.length, items.length); },
    reiniciarDemo() { datos = semilla(); avisar(); },
  };
}

// Datos de ejemplo solo para el modo demostración.
function semilla() {
  const ahora = Date.now(), M = 60000, H = 60 * M;
  const ayer = hoy(new Date(ahora - 24 * H)), anteayer = hoy(new Date(ahora - 48 * H));
  const d = {
    clientes: { c1: { nombre: 'WoolWorths', activo: true }, c2: { nombre: 'Jumbo', activo: true } },
    productos: { p1: { nombre: 'Arándano 125 g', activo: true, bolsasPorCaja: 12, kgPorBolsa: 0.125 }, p2: { nombre: 'Arándano 500 g', activo: true, bolsasPorCaja: 8, kgPorBolsa: 0.5 } },
    operadores: { o1: { nombre: 'Felipe Rojas', activo: true }, o2: { nombre: 'Camila Soto', activo: true } },
    tiposTurno: { t1: { nombre: 'Día', activo: true, horaInicio: '08:00', horaFin: '20:00' }, t2: { nombre: 'Noche', activo: true, horaInicio: '20:00', horaFin: '08:00' } },
    metas: { m1: { cliente: 'WoolWorths', producto: 'Arándano 125 g', metaBolsas: 10120, metaCajas: 843, metaKg: 1265, activo: true }, m2: { cliente: 'Jumbo', producto: 'Arándano 500 g', metaBolsas: 4000, metaCajas: 500, metaKg: 2000, activo: true } },
    config: {}, usuarios: {}, causas: {}, turnos: {},
  };
  const cerrado = (id, fecha, turno, op, bolsas, extra) => {
    const tt = turno === 'Día' ? ['08:00', '20:00'] : ['20:00', '08:00'];
    const { inicio, fin } = horario(fecha, ...tt);
    d.turnos[id] = { fecha, turno, cliente: 'WoolWorths', producto: 'Arándano 125 g', operador: op, inicio, fin, metaBolsas: 10120, metaCajas: 843, metaKg: 1265, bolsasPorCaja: 12, kgPorBolsa: 0.125, estado: 'Finalizado', cierreReal: fin, creado: inicio,
      lecturas: [{ t: inicio + 6 * H, c: Math.round(bolsas * 0.5) }, { t: fin, c: bolsas }],
      detenciones: [{ id: id + 'd', inicio: inicio + 3 * H, fin: inicio + 3 * H + 35 * M, motivo: 'Falla máquina', obs: 'Multicabezal' }], ...extra };
  };
  cerrado('h1', anteayer, 'Día', 'Felipe Rojas', 9850, { kgProceso: 1320, kgEnvasados: 1231, bolsasConsumidas: 9990, cajasProducidas: 820, cajasConsumidas: 826 });
  cerrado('h2', anteayer, 'Noche', 'Camila Soto', 8420, { kgProceso: 1180, kgEnvasados: 1052, bolsasConsumidas: 8700, cajasProducidas: 701, cajasConsumidas: 715 });
  cerrado('h3', ayer, 'Día', 'Felipe Rojas', 10200, { kgProceso: 1350, kgEnvasados: 1275, bolsasConsumidas: 10290, cajasProducidas: 850, cajasConsumidas: 852 });
  cerrado('h4', ayer, 'Noche', 'Camila Soto', 9300, {});
  const inicio = ahora - 4 * H - 10 * M;
  d.turnos.a1 = { fecha: hoy(new Date(inicio)), turno: 'Día', cliente: 'WoolWorths', producto: 'Arándano 125 g', operador: 'Felipe Rojas', inicio, fin: inicio + 12 * H, metaBolsas: 10120, metaCajas: 843, metaKg: 1265, bolsasPorCaja: 12, kgPorBolsa: 0.125, estado: 'En producción', creado: inicio,
    lecturas: [{ t: inicio + 60 * M, c: 820 }, { t: inicio + 125 * M, c: 1590 }, { t: inicio + 190 * M, c: 2210 }, { t: inicio + 240 * M, c: 2880 }],
    detenciones: [{ id: 'a1d', inicio: inicio + 140 * M, fin: inicio + 162 * M, motivo: 'Falta de fruta', obs: '' }] };
  d.causas.k1 = { turnoId: 'h2', fecha: anteayer, categoria: 'Material de embalaje', equipo: 'Termoselladora', descripcion: 'Rollo de film defectuoso', unidad: 'bolsas', cantidad: 180, minutos: 15, responsable: 'Bodega', accion: 'Revisar lote con proveedor', creado: ahora - 30 * H };
  return d;
}
