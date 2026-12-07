# Control de Producción 4.0 (GitHub Pages + Firebase)

Versión nueva de la app de Apps Script. Es una página web estática: **GitHub Pages** la publica gratis en un link y **Firebase** guarda los datos y controla quién entra. Los celulares de todos los operarios ven lo mismo en vivo, y si se corta la señal, lo que se registra queda guardado en el teléfono y se envía al volver la conexión.

## Pruébala antes de configurar nada

Abre `index.html` desde un servidor local, o súbela a GitHub Pages tal como está (paso 1). Mientras `js/firebase-config.js` esté vacío, la app funciona en **modo demostración**: trae datos de ejemplo y lo que registres queda solo en ese navegador.

---

## 1. Publicar en GitHub Pages (5 min)

1. Crea una cuenta en <https://github.com> si no tienes.
2. Arriba a la derecha toca **+ → New repository**. Nombre: `control-produccion`. Déjalo **Public** (GitHub Pages gratis requiere repositorio público; los datos NO quedan públicos, viven en Firebase protegidos por usuario). Toca **Create repository**.
3. En el repositorio nuevo toca **uploading an existing file**, arrastra **todo el contenido** de esta carpeta (las carpetas `css`, `js`, `test` y los archivos sueltos) y toca **Commit changes**.
4. Ve a **Settings → Pages**. En *Source* elige **Deploy from a branch**, rama **main**, carpeta **/ (root)** → **Save**.
5. En 1–2 minutos aparece el link: `https://TU-USUARIO.github.io/control-produccion/`. Ábrelo: verás el modo demostración.

## 2. Crear la base de datos en Firebase (10 min)

1. Entra a <https://console.firebase.google.com> con tu cuenta de Google → **Crear un proyecto** (ej. `control-produccion`). Google Analytics no es necesario.
2. **Firestore Database → Crear base de datos** → ubicación `southamerica-east1 (São Paulo)` o la más cercana → modo **producción**.
3. En Firestore, pestaña **Reglas**: borra lo que hay, pega el contenido de `firestore.rules` y toca **Publicar**.
4. **Authentication → Comenzar**. En *Método de acceso* activa **Google**. Si algún operario no tiene cuenta Google, activa también **Correo electrónico/contraseña** y créale el usuario en la pestaña *Users*.
5. **Authentication → Configuración → Dominios autorizados → Agregar dominio**: `TU-USUARIO.github.io`.
6. **⚙ Configuración del proyecto → General → Tus apps → ícono web `</>`**. Registra la app (sin Hosting). Copia el bloque `firebaseConfig`.
7. En GitHub abre `js/firebase-config.js` → ícono del lápiz → pega tus valores en lugar de los vacíos → **Commit changes**.

## 3. Darte acceso como administrador (2 min)

Las reglas solo dejan entrar a los correos registrados. El primero se crea a mano:

1. Firestore → **Iniciar colección** → ID de colección: `usuarios`.
2. ID del documento: **tu correo en minúsculas** (ej. `felipe@gmail.com`).
3. Campos: `rol` (string) = `admin` y `nombre` (string) = tu nombre → **Guardar**.

Abre el link de la app e ingresa. Desde **Ajustes → Usuarios con acceso** agregas a los demás (operador o administrador) sin volver a la consola.

## 4. Traer tus datos de la planilla (opcional)

1. En Google Sheets abre la planilla *Control de Producción* → **Archivo → Descargar → Microsoft Excel (.xlsx)**.
2. En la app: **Ajustes → Importar desde la planilla** → elige el archivo → revisa el resumen → **Importar**.
3. Revisa en **Catálogos** el horario de cada tipo de turno (la planilla no lo guardaba) y en **Historial** los turnos que sigan abiertos.

Importar dos veces no duplica: cada registro conserva su ID.

## 5. Instalarla en el celular

- **iPhone (Safari):** botón Compartir → **Agregar a inicio**.
- **Android (Chrome):** menú ⋮ → **Agregar a la pantalla principal**.

---

## Qué cambió respecto a la versión Apps Script

| Antes | Ahora |
|---|---|
| Velocidades y proyecciones en «—» si el turno no tenía Inicio/Fin. | Al abrir un turno, inicio y fin se completan con el horario del tipo de turno (Catálogos) y son obligatorios. Una sola lectura basta para calcular. |
| Solo se guardaba el último contador. | Se guarda **cada lectura** con hora y autor: tabla de lecturas, ritmo entre lecturas, gráfico y «Deshacer». |
| Velocidad medida hasta «ahora», aunque la lectura fuera de hace una hora. | Se mide hasta la hora de la última lectura, así una lectura antigua no hace parecer más lenta la línea. |
| El semáforo marcaba rojo un turno recién empezado (6,8%). | Un turno en curso muestra el **cumplimiento proyectado** (chip con borde). El definitivo aparece al finalizar. |
| Fechas como `2026-12-06T03:00:00.000Z`. | Fechas locales `06/12/2026`. |
| Detenciones solo con inicio y fin escritos a mano. | Botón **Detener línea / Reanudar** en vivo, y también registro de detenciones pasadas. |
| KPI «Sin datos» sin decir por qué. | El cierre pide kg a proceso, kg envasados, bolsas y cajas consumidas. Si falta algo, el historial dice qué. |
| Un contador menor se rechazaba sin salida. | Casilla «El contador se reinició»: suma lo anterior. |
| Cualquiera con el link podía usarla. | Solo entran correos autorizados. Operador registra; administrador edita catálogos, ajustes y elimina. |

**Nuevo en 4.2: Maleta de herramientas.** Revisión al ingreso y a la salida de cada turno con dos fotos (maleta abierta y caja de puntas abierta) y un checklist numerado (93 ítems por defecto, configurable en Ajustes). Cada ítem queda OK, Falta o Dañado; si no está OK se exige una observación. La salida se compara con el ingreso y marca lo que faltó durante el turno. Las fotos se comprimen en el teléfono y se guardan en Firestore, sin necesitar el plan de pago.

Se mantienen: catálogos (clientes, productos, operadores, tipos de turno, metas), meta automática por cliente y producto, KPI ponderado 40/30/10/20 con meta de rendimiento 95% (editable en Ajustes), análisis de pérdidas, causas con ranking, comparación por tipo de turno y resumen por WhatsApp.

## Estructura

```
index.html            página
css/app.css           estilos
js/firebase-config.js tu configuración de Firebase (único archivo que editas)
js/calc.js            cálculos (velocidades, proyecciones, KPI, semáforo, WhatsApp)
js/store.js           conexión a Firebase / modo demostración
js/importar.js        importador de la planilla .xlsx
js/maleta.js          revisión de maleta de herramientas (fotos y checklist)
js/app.js             interfaz
firestore.rules       reglas de seguridad para pegar en Firebase
test/                 pruebas: node test/calc.test.mjs y node test/importar.test.mjs
```

## Costos

El plan gratuito de Firebase (Spark) y GitHub Pages cubren de sobra una planta con varios turnos diarios. Firebase solo cobra si activas el plan de pago (Blaze), y esta app no lo necesita.
