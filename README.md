# PrestaLab — Control de préstamo de material

Aplicación Web Progresiva (PWA) para registrar préstamos y devoluciones de material escolar (proyectores, laptops, bocinas y accesorios) **incluso sin conexión a Internet**. Los movimientos se guardan en el dispositivo y se sincronizan con el servidor al recuperar la conexión.

Proyecto desarrollado para la asignatura **Aplicaciones Web Progresivas** — Universidad Tecnológica de Puebla (Producto 02).

## Características

- **Splash y Home** con identidad visual, contadores y acceso a todos los módulos.
- **Inventario**: consulta, alta, edición y baja de material.
- **Préstamos y devoluciones** con fecha límite y fotografía de evidencia del estado del material.
- **Funciona sin conexión**: registra préstamos offline, conserva el estado al cerrar y abrir la app e impide prestar un material que ya está prestado.
- **Sincronización** automática al reconectar; el servidor rechaza operaciones en conflicto y la app lo notifica.
- **Notificaciones** de préstamo sin conexión, préstamo bloqueado, devolución, sincronización, rechazos y vencimientos.
- **Reporte generado en el servidor** con estadísticas, historial y comprobante imprimible de cada préstamo.
- **Diseño responsivo**: menú superior en escritorio y barra de navegación inferior en móvil.

## Tecnologías

HTML, CSS y JavaScript en el cliente; Node.js (módulos `http`, `fs` y `path`) en el servidor. **No requiere instalar dependencias.**

| Recurso | Uso |
|---|---|
| Service Worker | Caché estático, caché dinámico, Background Sync y clic en notificaciones |
| IndexedDB | Inventario, préstamos, fotografías y operaciones pendientes |
| LocalStorage | Fecha de última consulta, rechazos y avisos de vencimiento |
| Notification API | Avisos de eventos del sistema |
| MediaDevices (cámara) | Fotografía de evidencia al prestar y al devolver |
| Vibration API | Retroalimentación al bloquear o rechazar una operación |

## Instalación y ejecución

Requisito: [Node.js](https://nodejs.org/) 18 o superior.

```bash
git clone <url-del-repositorio>
cd Prestamos_Material
npm start
```

Abrir **http://localhost:3000/splash.html**.

> La cámara, las notificaciones y el Service Worker requieren `localhost` o HTTPS; no abrir los archivos con `file://`.

La primera ejecución crea `data/db.json` a partir de `data/db.inicial.json`. Para reiniciar los datos (con el servidor detenido):

```bash
npm run reset
```

## Estructura

```text
Prestamos_Material/
├── server.js               # API, sincronización y vistas HTML del servidor
├── package.json
├── data/
│   └── db.inicial.json     # Inventario inicial (db.json se genera al ejecutar)
└── public/
    ├── splash.html         # Pantalla Splash
    ├── index.html          # Pantallas: Inicio, Inventario, Prestar, Devolver, Historial, Ajustes
    ├── style.css           # Estilos responsivos
    ├── manifest.json       # Manifiesto de la PWA
    ├── sw.js               # Service Worker
    ├── js/
    │   ├── db.js           # IndexedDB (PrestaLabDB)
    │   ├── api.js          # Consultas al servidor y cola de pendientes
    │   ├── camera.js       # Cámara y evidencias
    │   └── app.js          # Navegación, vistas dinámicas y lógica de préstamos
    └── assets/             # Iconos e ilustraciones
```

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/materiales` | Inventario de materiales |
| GET | `/api/prestamos` | Préstamos registrados |
| POST | `/api/sync` | Recibe operaciones (`prestar`, `devolver`, `agregarMaterial`, `editarMaterial`, `eliminarMaterial`) y devuelve las confirmadas y rechazadas |
| GET | `/reporte` | Reporte HTML generado en el servidor (`?filtro=activos` o `?filtro=vencidos`) |
| GET | `/comprobante/:id` | Comprobante HTML de un préstamo |

## Funcionamiento offline

1. Al instalarse, el Service Worker guarda en el **caché estático** los archivos esenciales.
2. El reporte y los comprobantes usan **red primero** y se guardan en el **caché dinámico** para consultarse sin conexión.
3. Cada préstamo, devolución o cambio se guarda en IndexedDB junto con una operación en la tabla `pending`, en una sola transacción.
4. Al recuperar la conexión (Background Sync, evento `online`, botón *Sincronizar ahora* o reintento cada minuto) las operaciones se envían en orden a `/api/sync`.
5. El servidor procesa cada operación una sola vez (control por ID) y rechaza las que generan conflicto, por ejemplo prestar un material que otro dispositivo ya prestó.

## Escenario de prueba

1. Abrir la aplicación **con conexión** y activar las notificaciones en *Ajustes*.
2. Desconectar la red (DevTools → Network → *Offline*).
3. Prestar el **Proyector Epson**: aparece la notificación *Préstamo guardado sin conexión*.
4. **Cerrar la aplicación y volver a abrirla**: el proyector sigue como *Prestado*.
5. Intentar **prestarlo otra vez**: la operación se bloquea con aviso, notificación y vibración.
6. **Registrar su devolución**: el proyector vuelve a estar *Disponible*.
7. Reconectar: las operaciones se sincronizan y aparecen en `/reporte` como *Registrado sin conexión*.

## Notas

- La primera apertura debe hacerse con conexión para descargar el inventario.
- Las fotografías se guardan solo en el dispositivo (JPEG de 800 px como máximo).
- Firefox y Safari no admiten Background Sync; en ellos la sincronización ocurre con el evento `online`, el botón o el reintento periódico.
- Al modificar archivos de `public/`, incrementar la versión del caché en `sw.js` para que la aplicación ofrezca actualizarse.
