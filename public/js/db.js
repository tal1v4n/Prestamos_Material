// Base de datos local con IndexedDB
// Tablas: materials (inventario), loans (préstamos), photos (evidencias)
// y pending (operaciones pendientes de enviar al servidor).
const NOMBRE_BD = "PrestaLabDB";
const VERSION_BD = 1;
let baseDatos = null;

// Abre la base de datos y crea las tablas la primera vez
function abrirBD() {
    return new Promise((resolve, reject) => {
        if (baseDatos) {
            resolve(baseDatos);
            return;
        }

        let solicitud = indexedDB.open(NOMBRE_BD, VERSION_BD);

        solicitud.onupgradeneeded = event => {
            let bd = event.target.result;
            let tablas = ["materials", "loans", "photos", "pending"];
            tablas.forEach(tabla => {
                if (!bd.objectStoreNames.contains(tabla)) {
                    let almacen = bd.createObjectStore(tabla, { keyPath: "id" });
                    // Índice para buscar las fotos de un préstamo
                    if (tabla === "photos") {
                        almacen.createIndex("prestamoId", "prestamoId", { unique: false });
                    }
                }
            });
        };

        solicitud.onsuccess = event => {
            baseDatos = event.target.result;
            resolve(baseDatos);
        };

        solicitud.onerror = () => reject(solicitud.error);
    });
}

// Guarda o actualiza un registro (put inserta o reemplaza)
async function guardarDato(tabla, dato) {
    let bd = await abrirBD();
    return new Promise((resolve, reject) => {
        let transaccion = bd.transaction(tabla, "readwrite");
        transaccion.objectStore(tabla).put(dato);
        transaccion.oncomplete = () => resolve(dato);
        transaccion.onerror = () => reject(transaccion.error);
    });
}

// Guarda varios registros de distintas tablas en UNA sola transacción.
// Así el préstamo, el material y la operación pendiente se guardan juntos o no se guarda nada.
async function guardarJuntos(cambios) {
    let bd = await abrirBD();
    let tablas = [...new Set(cambios.map(c => c.tabla))];
    return new Promise((resolve, reject) => {
        let transaccion = bd.transaction(tablas, "readwrite");
        cambios.forEach(c => {
            if (c.borrar) transaccion.objectStore(c.tabla).delete(c.borrar);
            else transaccion.objectStore(c.tabla).put(c.dato);
        });
        transaccion.oncomplete = () => resolve();
        transaccion.onerror = () => reject(transaccion.error);
        transaccion.onabort = () => reject(transaccion.error);
    });
}

// Lee un registro por su id
async function leerDato(tabla, id) {
    let bd = await abrirBD();
    return new Promise((resolve, reject) => {
        let solicitud = bd.transaction(tabla, "readonly").objectStore(tabla).get(id);
        solicitud.onsuccess = () => resolve(solicitud.result);
        solicitud.onerror = () => reject(solicitud.error);
    });
}

// Lee todos los registros de una tabla
async function leerTodos(tabla) {
    let bd = await abrirBD();
    return new Promise((resolve, reject) => {
        let solicitud = bd.transaction(tabla, "readonly").objectStore(tabla).getAll();
        solicitud.onsuccess = () => resolve(solicitud.result);
        solicitud.onerror = () => reject(solicitud.error);
    });
}

// Consulta por índice: fotos de un préstamo
async function leerFotosDePrestamo(prestamoId) {
    let bd = await abrirBD();
    return new Promise((resolve, reject) => {
        let indice = bd.transaction("photos", "readonly").objectStore("photos").index("prestamoId");
        let solicitud = indice.getAll(prestamoId);
        solicitud.onsuccess = () => resolve(solicitud.result);
        solicitud.onerror = () => reject(solicitud.error);
    });
}

// Borra un registro por su id
async function borrarDato(tabla, id) {
    let bd = await abrirBD();
    return new Promise((resolve, reject) => {
        let transaccion = bd.transaction(tabla, "readwrite");
        transaccion.objectStore(tabla).delete(id);
        transaccion.oncomplete = () => resolve();
        transaccion.onerror = () => reject(transaccion.error);
    });
}

// IDs que tienen una operación pendiente: el servidor todavía no los conoce
// o tiene una versión anterior, así que NO se deben sobrescribir.
function idsProtegidos(operaciones) {
    let ids = [];
    operaciones.forEach(op => {
        if (op.tipo === "prestar") ids.push(op.prestamo.id, op.prestamo.materialId);
        if (op.tipo === "devolver") ids.push(op.prestamoId, op.materialId);
        if (op.tipo === "agregarMaterial") ids.push(op.material.id);
        if (op.tipo === "editarMaterial" || op.tipo === "eliminarMaterial") ids.push(op.materialId);
    });
    return ids;
}

// Compara la lista recibida del servidor con la copia local de una tabla.
// Inserta o actualiza lo que cambió y elimina lo que ya no existe en el servidor,
// excepto los registros con operaciones pendientes.
async function compararRegistros(tabla, nuevos, prefijo) {
    let locales = await leerTodos(tabla);
    let protegidos = idsProtegidos(await leerTodos("pending"));

    for (let nuevo of nuevos) {
        if (protegidos.includes(nuevo.id)) continue;
        let anterior = locales.find(registro => registro.id === nuevo.id);
        if (!anterior || JSON.stringify(anterior) !== JSON.stringify(nuevo)) {
            await guardarDato(tabla, nuevo);
            console.log("Registro actualizado:", tabla, nuevo.id);
        }
    }

    for (let anterior of locales) {
        if (anterior.id.startsWith(prefijo) && !protegidos.includes(anterior.id) &&
            !nuevos.some(nuevo => nuevo.id === anterior.id)) {
            await borrarDato(tabla, anterior.id);
            console.log("Registro eliminado:", tabla, anterior.id);
        }
    }
}
