// Service Worker de PrestaLab
// - Caché estático: archivos esenciales que se descargan al instalar.
// - Caché dinámico: recursos que se consultan durante el uso (p. ej. el reporte del servidor).
// - Las rutas /api/ siempre van a la red; los datos offline viven en IndexedDB.
const CACHE = "prestalab-estatico-v1";
const CACHE_DINAMICO = "prestalab-dinamico-v1";

const ARCHIVOS = [
    "/",
    "/index.html",
    "/splash.html",
    "/style.css",
    "/manifest.json",
    "/js/app.js",
    "/js/api.js",
    "/js/db.js",
    "/js/camera.js",
    "/assets/icon.svg",
    "/assets/icon-192.png",
    "/assets/icon-512.png",
    "/assets/icon-maskable-512.png",
    "/assets/hero.svg",
    "/assets/proyeccion.svg",
    "/assets/computo.svg",
    "/assets/audio.svg",
    "/assets/accesorios.svg"
];

// Instalación: guarda el caché estático
self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ARCHIVOS)));
});

// Activación: borra versiones anteriores del caché
self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(nombres => {
        return Promise.all(nombres.map(nombre => {
            if (nombre.startsWith("prestalab-") && nombre !== CACHE && nombre !== CACHE_DINAMICO) {
                return caches.delete(nombre);
            }
        }));
    }).then(() => self.clients.claim()));
});

// Guarda una copia en el caché dinámico (máximo 40 elementos)
async function guardarEnDinamico(peticion, respuesta) {
    let cache = await caches.open(CACHE_DINAMICO);
    await cache.put(peticion, respuesta);
    let claves = await cache.keys();
    if (claves.length > 40) await cache.delete(claves[0]);
}

self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    let url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    // API: siempre a la red (la app usa IndexedDB si falla)
    if (url.pathname.startsWith("/api/")) return;

    // Vistas del servidor: primero la red; sin conexión se muestra la última copia
    if (url.pathname === "/reporte" || url.pathname.startsWith("/comprobante/")) {
        event.respondWith(fetch(event.request).then(respuesta => {
            if (respuesta.ok) guardarEnDinamico(event.request, respuesta.clone());
            return respuesta;
        }).catch(async () => {
            let copia = await caches.match(event.request);
            return copia || new Response(
                "<!DOCTYPE html><meta charset='utf-8'><meta name='viewport' content='width=device-width'>" +
                "<body style='font-family:system-ui;padding:30px'><h1>Sin conexión</h1>" +
                "<p>Este reporte se genera en el servidor y aún no se ha consultado con Internet.</p>" +
                "<a href='/'>Volver a la aplicación</a></body>",
                { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
        }));
        return;
    }

    // Archivos de la aplicación: primero el caché, después la red
    event.respondWith((async () => {
        let respuesta = await caches.match(event.request, { ignoreSearch: true });
        if (respuesta) return respuesta;
        try {
            let nueva = await fetch(event.request);
            if (nueva.ok) guardarEnDinamico(event.request, nueva.clone());
            return nueva;
        }
        catch (error) {
            if (event.request.mode === "navigate") return caches.match("/index.html");
            return new Response("Sin conexión", { status: 503 });
        }
    })());
});

self.addEventListener("message", event => {
    if (event.data && event.data.tipo === "ACTIVAR_NUEVA_VERSION") self.skipWaiting();
});

// Background Sync: cuando vuelve la conexión, pide a la ventana abierta que envíe los pendientes
self.addEventListener("sync", event => {
    if (event.tag === "pendientes") event.waitUntil(enviaMsg());
});

async function enviaMsg() {
    let clientes = await self.clients.matchAll({ type: "window" });
    clientes.forEach(cliente => cliente.postMessage({ tipo: "ENVIAR_PENDIENTES" }));
}

// Al tocar una notificación se abre (o enfoca) la aplicación
self.addEventListener("notificationclick", event => {
    event.notification.close();
    event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clientes => {
        if (clientes.length > 0) return clientes[0].focus();
        return self.clients.openWindow("/index.html");
    }));
});
