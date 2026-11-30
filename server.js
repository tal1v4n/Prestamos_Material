// Servidor Node.js de PrestaLab - Control de préstamo de material
// Sin dependencias externas: solo los módulos http, fs y path de Node.
const http = require("http");
const fs = require("fs");
const path = require("path");

const PUERTO = process.env.PORT || 3000;
const CARPETA_PUBLICA = path.join(__dirname, "public");
const ARCHIVO_DATOS = path.join(__dirname, "data", "db.json");
const ARCHIVO_INICIAL = path.join(__dirname, "data", "db.inicial.json");

// La primera vez se crea db.json a partir del inventario inicial
if (!fs.existsSync(ARCHIVO_DATOS) && fs.existsSync(ARCHIVO_INICIAL)) {
    fs.copyFileSync(ARCHIVO_INICIAL, ARCHIVO_DATOS);
}

const TIPOS = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon"
};

const CATEGORIAS = ["Proyección", "Cómputo", "Audio", "Accesorios"];

// ---------------------------------------------------------------
// Lectura y escritura de la "base de datos" (archivo JSON)
// ---------------------------------------------------------------
function leerDatos() {
    if (!fs.existsSync(ARCHIVO_DATOS)) {
        return { materials: [], loans: [], processed: [] };
    }
    let datos = JSON.parse(fs.readFileSync(ARCHIVO_DATOS, "utf8"));
    if (!datos.materials) datos.materials = [];
    if (!datos.loans) datos.loans = [];
    if (!datos.processed) datos.processed = [];
    return datos;
}

function guardarDatos(datos) {
    fs.mkdirSync(path.dirname(ARCHIVO_DATOS), { recursive: true });
    fs.writeFileSync(ARCHIVO_DATOS, JSON.stringify(datos, null, 2));
}

// Evita que un texto se interprete como HTML en las vistas del servidor
function limpiar(texto) {
    return String(texto === undefined || texto === null ? "" : texto)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function leerCuerpo(req) {
    return new Promise((resolve, reject) => {
        let cuerpo = "";
        req.on("data", parte => {
            cuerpo += parte;
            // Límite de 1 MB para evitar peticiones enormes
            if (cuerpo.length > 1000000) {
                reject(new Error("Cuerpo demasiado grande"));
                req.destroy();
            }
        });
        req.on("end", () => {
            try {
                resolve(JSON.parse(cuerpo || "{}"));
            }
            catch (error) {
                reject(error);
            }
        });
    });
}

function responderJSON(res, estado, datos) {
    res.writeHead(estado, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
    });
    res.end(JSON.stringify(datos));
}

function responderHTML(res, estado, html) {
    res.writeHead(estado, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
    });
    res.end(html);
}

// ---------------------------------------------------------------
// Validaciones
// ---------------------------------------------------------------
function texto(valor, maximo) {
    return String(valor || "").trim().slice(0, maximo);
}

function fechaValida(valor) {
    return !isNaN(new Date(valor).getTime());
}

function validarMaterial(material) {
    if (!material || !String(material.id).startsWith("mat-") || !texto(material.nombre, 80)) {
        return null;
    }
    return {
        id: String(material.id),
        nombre: texto(material.nombre, 80),
        categoria: CATEGORIAS.includes(material.categoria) ? material.categoria : "Accesorios",
        descripcion: texto(material.descripcion, 300),
        estado: "disponible",
        prestamoId: null
    };
}

function validarPrestamo(prestamo) {
    if (!prestamo || !String(prestamo.id).startsWith("pre-") ||
        !texto(prestamo.solicitante, 80) || !texto(prestamo.matricula, 20) ||
        !fechaValida(prestamo.fechaPrestamo) || !fechaValida(prestamo.fechaLimite)) {
        return null;
    }
    return {
        id: String(prestamo.id),
        materialId: String(prestamo.materialId),
        materialNombre: texto(prestamo.materialNombre, 80),
        solicitante: texto(prestamo.solicitante, 80),
        matricula: texto(prestamo.matricula, 20),
        grupo: texto(prestamo.grupo, 20),
        aula: texto(prestamo.aula, 40),
        fechaPrestamo: new Date(prestamo.fechaPrestamo).toISOString(),
        fechaLimite: new Date(prestamo.fechaLimite).toISOString(),
        fechaDevolucion: null,
        observaciones: "",
        estado: "activo",
        registradoOffline: Boolean(prestamo.registradoOffline)
    };
}

// ---------------------------------------------------------------
// Sincronización: procesa en orden las operaciones hechas sin conexión.
// Cada operación se confirma (aplicada) o se rechaza (con motivo).
// Ambas se guardan en "processed" para no aplicarlas dos veces.
// ---------------------------------------------------------------
function aplicarOperacion(datos, operacion) {
    if (operacion.tipo === "prestar") {
        let prestamo = validarPrestamo(operacion.prestamo);
        if (!prestamo) return "Datos del préstamo incompletos.";

        let material = datos.materials.find(m => m.id === prestamo.materialId);
        if (!material) return "El material ya no existe en el inventario.";
        if (datos.loans.some(p => p.id === prestamo.id)) return null; // ya estaba
        if (material.estado === "prestado") {
            let actual = datos.loans.find(p => p.id === material.prestamoId);
            return "El material ya estaba prestado" +
                (actual ? " a " + actual.solicitante + " (" + actual.matricula + ")." : ".");
        }

        prestamo.materialNombre = material.nombre;
        datos.loans.push(prestamo);
        material.estado = "prestado";
        material.prestamoId = prestamo.id;
        return null;
    }

    if (operacion.tipo === "devolver") {
        let prestamo = datos.loans.find(p => p.id === operacion.prestamoId);
        if (!prestamo) return "El préstamo no existe en el servidor.";
        if (prestamo.estado === "devuelto") return null; // ya estaba devuelto

        prestamo.estado = "devuelto";
        prestamo.fechaDevolucion = fechaValida(operacion.fechaDevolucion)
            ? new Date(operacion.fechaDevolucion).toISOString()
            : new Date().toISOString();
        prestamo.observaciones = texto(operacion.observaciones, 300);

        let material = datos.materials.find(m => m.id === prestamo.materialId);
        if (material && material.prestamoId === prestamo.id) {
            material.estado = "disponible";
            material.prestamoId = null;
        }
        return null;
    }

    if (operacion.tipo === "agregarMaterial") {
        let material = validarMaterial(operacion.material);
        if (!material) return "Datos del material incompletos.";
        if (!datos.materials.some(m => m.id === material.id)) {
            datos.materials.push(material);
        }
        return null;
    }

    if (operacion.tipo === "editarMaterial") {
        let material = datos.materials.find(m => m.id === operacion.materialId);
        if (!material) return "El material no existe.";
        let cambios = validarMaterial({ ...material, ...operacion.cambios, id: material.id });
        if (!cambios) return "Datos del material incompletos.";
        material.nombre = cambios.nombre;
        material.categoria = cambios.categoria;
        material.descripcion = cambios.descripcion;
        return null;
    }

    if (operacion.tipo === "eliminarMaterial") {
        let material = datos.materials.find(m => m.id === operacion.materialId);
        if (!material) return null; // ya no estaba
        if (material.estado === "prestado") return "No se puede eliminar un material prestado.";
        datos.materials = datos.materials.filter(m => m.id !== material.id);
        return null;
    }

    return "Operación desconocida.";
}

function sincronizar(operaciones) {
    let datos = leerDatos();
    let confirmadas = [];
    let rechazadas = [];

    operaciones.forEach(operacion => {
        if (!operacion || !operacion.id) return;

        // Si ya se procesó antes, solo se confirma para no duplicarla
        if (datos.processed.includes(operacion.id)) {
            confirmadas.push(operacion.id);
            return;
        }

        let motivo = aplicarOperacion(datos, operacion);
        datos.processed.push(operacion.id);

        if (motivo) {
            rechazadas.push({ id: operacion.id, tipo: operacion.tipo, motivo: motivo });
        }
        else {
            confirmadas.push(operacion.id);
        }
    });

    // Solo se conservan los últimos 500 IDs procesados
    datos.processed = datos.processed.slice(-500);
    guardarDatos(datos);
    return { confirmadas, rechazadas };
}

// ---------------------------------------------------------------
// Vistas generadas en el servidor
// ---------------------------------------------------------------
function formatoFecha(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("es-MX", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
    });
}

// Calcula si el préstamo está vencido y cuánto tiempo duró
function analizarPrestamo(prestamo, ahora) {
    let inicio = new Date(prestamo.fechaPrestamo).getTime();
    let limite = new Date(prestamo.fechaLimite).getTime();
    let fin = prestamo.fechaDevolucion ? new Date(prestamo.fechaDevolucion).getTime() : ahora;
    let horas = Math.max(0, (fin - inicio) / 3600000);
    let vencido = prestamo.estado === "activo" && ahora > limite;
    let tarde = prestamo.estado === "devuelto" && fin > limite;
    return {
        duracion: horas < 24 ? horas.toFixed(1) + " h" : (horas / 24).toFixed(1) + " días",
        vencido: vencido,
        tarde: tarde,
        etiqueta: vencido ? "Vencido" : tarde ? "Devuelto tarde" :
            prestamo.estado === "activo" ? "Activo" : "Devuelto"
    };
}

function plantilla(titulo, contenido) {
    return `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#0f5c6e">
    <title>${limpiar(titulo)} | PrestaLab</title>
    <link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
    <style>
        * { box-sizing: border-box; }
        body { font: 15px/1.5 system-ui, Segoe UI, Arial, sans-serif; margin: 0; color: #15323a; background: #f3f8f9; }
        header { background: #0f5c6e; color: white; padding: 22px 20px; }
        header a { color: #bfe9f0; }
        main { max-width: 1000px; margin: auto; padding: 20px 16px 60px; }
        h1 { margin: 6px 0 0; font-size: 26px; }
        h2 { color: #0f5c6e; margin-top: 34px; }
        .tarjetas { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
        .tarjeta { background: white; border-radius: 14px; padding: 16px; box-shadow: 0 6px 20px rgba(15,92,110,.08); }
        .tarjeta b { display: block; font-size: 28px; color: #0f5c6e; }
        .tabla { overflow-x: auto; background: white; border-radius: 14px; box-shadow: 0 6px 20px rgba(15,92,110,.08); }
        table { width: 100%; border-collapse: collapse; min-width: 640px; }
        td, th { padding: 11px 12px; border-bottom: 1px solid #e1edf0; text-align: left; vertical-align: top; }
        th { background: #e7f3f5; font-size: 13px; text-transform: uppercase; letter-spacing: .03em; }
        .etq { display: inline-block; padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; background: #ddf4e6; color: #1b6b3a; }
        .etq.activo { background: #fff1cc; color: #8a5a00; }
        .etq.vencido, .etq.tarde { background: #fde0e0; color: #9b1c1c; }
        .nota { color: #5b7780; font-size: 13px; }
        a { color: #0f5c6e; }
        dl { display: grid; grid-template-columns: 170px 1fr; gap: 8px 14px; background: white; padding: 20px; border-radius: 14px; }
        dt { font-weight: 700; color: #5b7780; }
        dd { margin: 0; }
        @media (max-width: 560px) { dl { grid-template-columns: 1fr; } dt { margin-top: 8px; } }
        @media print { header a, .no-imprimir { display: none; } body { background: white; } }
    </style>
</head>
<body>
${contenido}
</body>
</html>`;
}

function generarReporte(filtro) {
    let datos = leerDatos();
    let ahora = Date.now();
    let prestamos = datos.loans.slice().sort((a, b) => b.fechaPrestamo.localeCompare(a.fechaPrestamo));
    let analisis = prestamos.map(p => ({ p: p, a: analizarPrestamo(p, ahora) }));

    let activos = analisis.filter(x => x.p.estado === "activo");
    let vencidos = activos.filter(x => x.a.vencido);
    let offline = prestamos.filter(p => p.registradoOffline).length;

    // Material más solicitado
    let conteo = {};
    prestamos.forEach(p => { conteo[p.materialNombre] = (conteo[p.materialNombre] || 0) + 1; });
    let masPedido = Object.keys(conteo).sort((a, b) => conteo[b] - conteo[a])[0];

    if (filtro === "activos") analisis = activos;
    if (filtro === "vencidos") analisis = vencidos;

    let filasInventario = datos.materials.map(m => {
        let prestamo = datos.loans.find(p => p.id === m.prestamoId);
        return "<tr>" +
            "<td>" + limpiar(m.nombre) + "</td>" +
            "<td>" + limpiar(m.categoria) + "</td>" +
            "<td><span class='etq " + (m.estado === "prestado" ? "activo" : "") + "'>" +
            (m.estado === "prestado" ? "Prestado" : "Disponible") + "</span></td>" +
            "<td>" + (prestamo ? limpiar(prestamo.solicitante) + " · " + limpiar(prestamo.matricula) : "—") + "</td>" +
            "<td>" + (conteo[m.nombre] || 0) + "</td>" +
            "</tr>";
    }).join("");

    let filasPrestamos = analisis.map(x => {
        let clase = x.a.vencido ? "vencido" : x.a.tarde ? "tarde" : x.p.estado === "activo" ? "activo" : "";
        return "<tr>" +
            "<td><a href='/comprobante/" + encodeURIComponent(x.p.id) + "'>" + limpiar(x.p.materialNombre) + "</a></td>" +
            "<td>" + limpiar(x.p.solicitante) + "<br><span class='nota'>" + limpiar(x.p.matricula) + " · " + limpiar(x.p.grupo) + "</span></td>" +
            "<td>" + formatoFecha(x.p.fechaPrestamo) + "</td>" +
            "<td>" + formatoFecha(x.p.fechaLimite) + "</td>" +
            "<td>" + formatoFecha(x.p.fechaDevolucion) + "</td>" +
            "<td>" + x.a.duracion + "</td>" +
            "<td><span class='etq " + clase + "'>" + x.a.etiqueta + "</span>" +
            (x.p.registradoOffline ? "<br><span class='nota'>Registrado sin conexión</span>" : "") + "</td>" +
            "</tr>";
    }).join("");

    let titulos = { activos: "Préstamos activos", vencidos: "Préstamos vencidos" };

    return plantilla("Reporte de préstamos", `
<header>
    <a href="/" class="no-imprimir">← Volver a la aplicación</a>
    <h1>Reporte de préstamos de material</h1>
    <div>Generado en el servidor el ${formatoFecha(new Date().toISOString())}</div>
</header>
<main>
    <p class="nota">Esta página HTML se construye en el backend (Node.js): lee data/db.json, calcula estados, vencimientos y duraciones, y envía el resultado ya procesado al navegador.</p>
    <div class="tarjetas">
        <div class="tarjeta"><b>${datos.materials.length}</b>Materiales</div>
        <div class="tarjeta"><b>${datos.materials.filter(m => m.estado === "disponible").length}</b>Disponibles</div>
        <div class="tarjeta"><b>${activos.length}</b>Préstamos activos</div>
        <div class="tarjeta"><b>${vencidos.length}</b>Vencidos</div>
        <div class="tarjeta"><b>${prestamos.length}</b>Préstamos totales</div>
        <div class="tarjeta"><b>${offline}</b>Registrados offline</div>
    </div>
    <p>Material más solicitado: <strong>${masPedido ? limpiar(masPedido) + " (" + conteo[masPedido] + ")" : "—"}</strong></p>

    <h2>Inventario</h2>
    <div class="tabla"><table>
        <thead><tr><th>Material</th><th>Categoría</th><th>Estado</th><th>Lo tiene</th><th>Veces prestado</th></tr></thead>
        <tbody>${filasInventario || "<tr><td colspan='5'>Sin materiales.</td></tr>"}</tbody>
    </table></div>

    <h2>${titulos[filtro] || "Historial de préstamos"}</h2>
    <p class="no-imprimir">Filtrar:
        <a href="/reporte">Todos</a> ·
        <a href="/reporte?filtro=activos">Activos</a> ·
        <a href="/reporte?filtro=vencidos">Vencidos</a>
    </p>
    <div class="tabla"><table>
        <thead><tr><th>Material</th><th>Solicitante</th><th>Préstamo</th><th>Límite</th><th>Devolución</th><th>Duración</th><th>Estado</th></tr></thead>
        <tbody>${filasPrestamos || "<tr><td colspan='7'>Sin préstamos registrados.</td></tr>"}</tbody>
    </table></div>
</main>`);
}

// Comprobante de un préstamo (segunda vista generada en el servidor)
function generarComprobante(id) {
    let datos = leerDatos();
    let prestamo = datos.loans.find(p => p.id === id);
    if (!prestamo) return null;
    let a = analizarPrestamo(prestamo, Date.now());

    return plantilla("Comprobante " + prestamo.id, `
<header>
    <a href="/reporte" class="no-imprimir">← Volver al reporte</a>
    <h1>Comprobante de préstamo</h1>
    <div>Folio ${limpiar(prestamo.id)}</div>
</header>
<main>
    <dl>
        <dt>Material</dt><dd>${limpiar(prestamo.materialNombre)}</dd>
        <dt>Solicitante</dt><dd>${limpiar(prestamo.solicitante)}</dd>
        <dt>Matrícula</dt><dd>${limpiar(prestamo.matricula)}</dd>
        <dt>Grupo</dt><dd>${limpiar(prestamo.grupo) || "—"}</dd>
        <dt>Aula / lugar de uso</dt><dd>${limpiar(prestamo.aula) || "—"}</dd>
        <dt>Fecha de préstamo</dt><dd>${formatoFecha(prestamo.fechaPrestamo)}</dd>
        <dt>Fecha límite</dt><dd>${formatoFecha(prestamo.fechaLimite)}</dd>
        <dt>Fecha de devolución</dt><dd>${formatoFecha(prestamo.fechaDevolucion)}</dd>
        <dt>Duración</dt><dd>${a.duracion}</dd>
        <dt>Estado</dt><dd>${a.etiqueta}</dd>
        <dt>Observaciones</dt><dd>${limpiar(prestamo.observaciones) || "—"}</dd>
        <dt>Origen</dt><dd>${prestamo.registradoOffline ? "Registrado sin conexión y sincronizado después" : "Registrado en línea"}</dd>
    </dl>
    <p class="no-imprimir"><button onclick="window.print()">Imprimir comprobante</button></p>
</main>`);
}

// ---------------------------------------------------------------
// Archivos estáticos
// ---------------------------------------------------------------
function enviarArchivo(res, ruta) {
    let archivo = ruta === "/" ? "/index.html" : ruta;
    let rutaCompleta = path.join(CARPETA_PUBLICA, archivo);

    // No se permite salir de la carpeta public
    if (!rutaCompleta.startsWith(CARPETA_PUBLICA)) {
        responderJSON(res, 403, { error: "Acceso denegado" });
        return;
    }

    fs.readFile(rutaCompleta, (error, contenido) => {
        if (error) {
            responderJSON(res, 404, { error: "Archivo no encontrado" });
            return;
        }
        res.writeHead(200, {
            "Content-Type": TIPOS[path.extname(rutaCompleta)] || "application/octet-stream",
            "Cache-Control": "no-cache"
        });
        res.end(contenido);
    });
}

// ---------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------
const servidor = http.createServer(async (req, res) => {
    try {
        let url = new URL(req.url, "http://localhost");
        let ruta = decodeURIComponent(url.pathname);

        // Consultar inventario
        if (ruta === "/api/materiales" && req.method === "GET") {
            responderJSON(res, 200, { materials: leerDatos().materials });
        }
        // Consultar préstamos
        else if (ruta === "/api/prestamos" && req.method === "GET") {
            responderJSON(res, 200, { loans: leerDatos().loans });
        }
        // Recibir las operaciones (en línea o pendientes de sin conexión)
        else if (ruta === "/api/sync" && req.method === "POST") {
            let cuerpo = await leerCuerpo(req);
            if (!Array.isArray(cuerpo.operaciones)) {
                responderJSON(res, 400, { error: "Operaciones inválidas" });
                return;
            }
            let resultado = sincronizar(cuerpo.operaciones);
            let datos = leerDatos();
            responderJSON(res, 200, {
                confirmadas: resultado.confirmadas,
                rechazadas: resultado.rechazadas,
                materials: datos.materials,
                loans: datos.loans
            });
        }
        // Vistas HTML generadas en el servidor
        else if (ruta === "/reporte" && req.method === "GET") {
            responderHTML(res, 200, generarReporte(url.searchParams.get("filtro")));
        }
        else if (ruta.startsWith("/comprobante/") && req.method === "GET") {
            let html = generarComprobante(ruta.slice("/comprobante/".length));
            if (html) responderHTML(res, 200, html);
            else responderHTML(res, 404, plantilla("No encontrado",
                "<main><h1>Préstamo no encontrado</h1><p>Puede que aún no se haya sincronizado.</p><a href='/reporte'>Ir al reporte</a></main>"));
        }
        else if (req.method === "GET") {
            enviarArchivo(res, ruta);
        }
        else {
            responderJSON(res, 405, { error: "Método no permitido" });
        }
    }
    catch (error) {
        console.log(error.message);
        responderJSON(res, 400, { error: "Solicitud inválida" });
    }
});

servidor.listen(PUERTO, () => {
    console.log("PrestaLab: http://localhost:" + PUERTO + "/splash.html");
});
