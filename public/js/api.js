// Comunicación con el servidor Node.js (datos remotos) y cola de operaciones pendientes
let enviando = false;

// GET genérico con tiempo límite de 10 segundos y sin caché del navegador
async function consultarServidor(ruta, campo) {
    try {
        let respuesta = await fetch(ruta, { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!respuesta.ok) {
            return null;
        }
        let datos = await respuesta.json();
        return Array.isArray(datos[campo]) ? datos[campo] : null;
    }
    catch (error) {
        console.log("No se pudo consultar " + ruta + ":", error.message);
        return null;
    }
}

// Consulta el inventario de materiales
function consultarMateriales() {
    return consultarServidor("/api/materiales", "materials");
}

// Consulta todos los préstamos
function consultarPrestamos() {
    return consultarServidor("/api/prestamos", "loans");
}

// Crea el objeto de una operación pendiente (aún no se guarda)
function crearPendiente(operacion) {
    operacion.id = "op-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
    operacion.fecha = Date.now();
    return operacion;
}

// Registra la etiqueta "pendientes" para Background Sync
async function RegistrarSync() {
    if (!navigator.serviceWorker) {
        return;
    }
    try {
        const registro = await navigator.serviceWorker.ready;
        if ("sync" in registro) {
            await registro.sync.register("pendientes");
        }
    }
    catch (error) {
        // Si el navegador no lo permite, se envía con el evento online
        console.log("Se sincronizará al reconectar:", error.message);
    }
}

// Envía al servidor las operaciones pendientes en el orden en que se hicieron.
// Devuelve { confirmadas, rechazadas } o null si no se pudo enviar.
async function enviarPendientes() {
    if (enviando || !navigator.onLine) {
        return null;
    }

    let pendientes = await leerTodos("pending");
    if (pendientes.length === 0) {
        return null;
    }

    enviando = true;
    try {
        pendientes.sort((a, b) => (a.fecha || 0) - (b.fecha || 0));
        let respuesta = await fetch("/api/sync", {
            method: "POST",
            signal: AbortSignal.timeout(10000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ operaciones: pendientes })
        });
        if (!respuesta.ok) {
            return null;
        }

        // Se borran las operaciones que el servidor procesó (confirmadas o rechazadas)
        let datos = await respuesta.json();
        let procesadas = datos.confirmadas.concat(datos.rechazadas.map(r => r.id));
        for (let id of procesadas) {
            await borrarDato("pending", id);
        }

        // Se agrega a cada rechazo la descripción de la operación original
        let rechazadas = datos.rechazadas.map(r => {
            let original = pendientes.find(p => p.id === r.id);
            return { ...r, descripcion: original ? describirOperacion(original) : r.tipo };
        });
        return { confirmadas: datos.confirmadas, rechazadas: rechazadas };
    }
    catch (error) {
        console.log("Sincronización pendiente:", error.message);
        return null;
    }
    finally {
        enviando = false;
    }
}

// Texto legible de una operación (se usa en Ajustes y notificaciones)
function describirOperacion(op) {
    if (op.tipo === "prestar") return "Préstamo de " + op.prestamo.materialNombre + " a " + op.prestamo.solicitante;
    if (op.tipo === "devolver") return "Devolución de " + op.materialNombre;
    if (op.tipo === "agregarMaterial") return "Alta de material: " + op.material.nombre;
    if (op.tipo === "editarMaterial") return "Edición de material: " + op.cambios.nombre;
    if (op.tipo === "eliminarMaterial") return "Baja de material: " + op.materialNombre;
    return op.tipo;
}
