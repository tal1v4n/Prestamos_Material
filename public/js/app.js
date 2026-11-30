// PrestaLab: navegación, pantallas y lógica principal

// ---------------------------------------------------------------
// Variables de la aplicación
// ---------------------------------------------------------------
let paginaActual = "inicio";
let materiales = [];
let prestamos = [];
let fotos = [];
let pendientes = [];
let sincronizando = false;
let servidorDisponible = null;
let estadoAPI = "Cargando datos guardados...";

// Filtros de las pantallas
let filtroCategoria = "Todas";
let filtroHistorial = "Todos";
let busquedaInventario = "";
let busquedaHistorial = "";

// Selección actual
let materialParaPrestar = "";
let prestamoParaDevolver = "";
let materialEditando = "";

const CATEGORIAS = ["Proyección", "Cómputo", "Audio", "Accesorios"];

// Ilustración según la categoría del material
const imagenes = {
    "Proyección": "/assets/proyeccion.svg",
    "Cómputo": "/assets/computo.svg",
    "Audio": "/assets/audio.svg",
    "Accesorios": "/assets/accesorios.svg"
};

// ---------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------

// Mensaje corto en la parte inferior de la pantalla
let temporizadorMensaje = null;
function mostrarMensaje(texto) {
    const aviso = document.getElementById("toast");
    aviso.textContent = texto;
    aviso.classList.add("visible");
    clearTimeout(temporizadorMensaje);
    temporizadorMensaje = setTimeout(() => {
        aviso.classList.remove("visible");
    }, 3500);
}

// Vibración del dispositivo (solo funciona en teléfonos compatibles)
function vibrar(patron) {
    if ("vibrate" in navigator) {
        navigator.vibrate(patron);
    }
}

function formatoFecha(valor) {
    if (!valor) return "—";
    return new Date(valor).toLocaleString("es-MX", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
    });
}

// Convierte una fecha al formato que usa <input type="datetime-local">
function aInputFecha(fecha) {
    let local = new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
}

function crear(etiqueta, clase, texto) {
    let elemento = document.createElement(etiqueta);
    if (clase) elemento.className = clase;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
}

function buscarMaterial(id) {
    return materiales.find(m => m.id === id);
}

function buscarPrestamo(id) {
    return prestamos.find(p => p.id === id);
}

function estaVencido(prestamo) {
    return prestamo.estado === "activo" && Date.now() > new Date(prestamo.fechaLimite).getTime();
}

// IDs con cambios que aún no llegan al servidor
function idsPendientes() {
    return idsProtegidos(pendientes);
}

function sinConexion() {
    return !navigator.onLine || servidorDisponible === false;
}

// ---------------------------------------------------------------
// Navegación: se muestra una pantalla y se ocultan las demás
// ---------------------------------------------------------------
function mostrarPantalla(nombre) {
    Apagar();
    paginaActual = nombre;

    let pantallas = ["Inicio", "Inventario", "Prestar", "Devolver", "Historial", "Ajustes"];
    pantallas.forEach(pantalla => {
        document.getElementById("pantalla" + pantalla).hidden = pantalla.toLowerCase() !== nombre;
        let boton = document.getElementById("btn" + pantalla);
        if (boton) boton.classList.toggle("active", pantalla.toLowerCase() === nombre);
    });

    if (nombre === "prestar") reiniciarPrestamo();
    if (nombre === "devolver" && !buscarPrestamo(prestamoParaDevolver)) prestamoParaDevolver = "";
    if (nombre === "inventario") cerrarFormularioMaterial();

    dibujarPantalla();
    actualizarEncabezado();
    window.scrollTo(0, 0);
}

// Vuelve a dibujar el contenido de la pantalla actual sin reiniciar formularios
function dibujarPantalla() {
    if (paginaActual === "inicio") mostrarInicio();
    if (paginaActual === "inventario") mostrarInventario();
    if (paginaActual === "prestar") mostrarPrestar();
    if (paginaActual === "devolver") mostrarDevolver();
    if (paginaActual === "historial") mostrarHistorial();
    if (paginaActual === "ajustes") mostrarAjustes();
}

// Indicador de conexión y número de operaciones pendientes
function actualizarEncabezado() {
    const estado = document.getElementById("networkStatus");

    if (navigator.onLine && servidorDisponible !== false) {
        estado.textContent = servidorDisponible === true ? "● En línea" : "● Verificando";
        estado.classList.remove("off");
    }
    else {
        estado.textContent = navigator.onLine ? "● Servidor no disponible" : "● Sin conexión";
        estado.classList.add("off");
    }

    const insignia = document.getElementById("pendingBadge");
    insignia.textContent = pendientes.length;
    insignia.hidden = pendientes.length === 0;
    insignia.title = pendientes.length + " operaciones pendientes de sincronizar";
}

// ---------------------------------------------------------------
// Tarjetas generadas con JavaScript
// ---------------------------------------------------------------
function crearTarjetaMaterial(material) {
    let prestado = material.estado === "prestado";
    let prestamo = prestado ? buscarPrestamo(material.prestamoId) : null;
    let pendiente = idsPendientes().includes(material.id);

    let tarjeta = crear("article", "card material-card" + (prestado ? " is-loaned" : ""));

    let portada = crear("div", "card-cover");
    let imagen = document.createElement("img");
    imagen.src = imagenes[material.categoria] || imagenes["Accesorios"];
    imagen.alt = "";
    portada.appendChild(imagen);
    portada.appendChild(crear("span", "badge " + (prestado ? "warn" : "ok"), prestado ? "Prestado" : "Disponible"));
    tarjeta.appendChild(portada);

    let cuerpo = crear("div", "card-body");
    cuerpo.appendChild(crear("div", "meta", material.categoria));
    cuerpo.appendChild(crear("h3", "", material.nombre));
    cuerpo.appendChild(crear("p", "subtle", material.descripcion || "Sin descripción."));

    if (prestamo) {
        let quien = crear("p", "loan-info");
        quien.textContent = "Lo tiene " + prestamo.solicitante + " (" + prestamo.matricula + ") · devuelve " +
            formatoFecha(prestamo.fechaLimite);
        if (estaVencido(prestamo)) quien.classList.add("danger-text");
        cuerpo.appendChild(quien);
    }
    if (pendiente) {
        cuerpo.appendChild(crear("span", "pill pending", "⏳ Cambios sin sincronizar"));
    }

    let acciones = crear("div", "card-foot");
    let botonPrestar = crear("button", "btn small", "Prestar");
    botonPrestar.type = "button";
    // El botón NO se desactiva: así se puede demostrar el bloqueo de un segundo préstamo
    botonPrestar.onclick = () => abrirPrestamo(material.id);
    acciones.appendChild(botonPrestar);

    if (prestado) {
        let botonDevolver = crear("button", "btn secondary small", "Devolver");
        botonDevolver.type = "button";
        botonDevolver.onclick = () => abrirDevolucion(material.prestamoId);
        acciones.appendChild(botonDevolver);
    }
    else {
        let botonEditar = crear("button", "text-btn", "Editar");
        botonEditar.type = "button";
        botonEditar.onclick = () => abrirFormularioMaterial(material.id);
        acciones.appendChild(botonEditar);
    }
    cuerpo.appendChild(acciones);
    tarjeta.appendChild(cuerpo);
    return tarjeta;
}

function crearTarjetaPrestamo(prestamo, conAcciones) {
    let vencido = estaVencido(prestamo);
    let pendiente = idsPendientes().includes(prestamo.id);
    let tarjeta = crear("article", "card loan-card" + (vencido ? " is-overdue" : ""));
    let cuerpo = crear("div", "card-body");

    let cabeza = crear("div", "flex spaced");
    cabeza.appendChild(crear("h3", "", prestamo.materialNombre));
    let etiqueta = vencido ? ["Vencido", "danger"] :
        prestamo.estado === "activo" ? ["Activo", "warn"] : ["Devuelto", "ok"];
    cabeza.appendChild(crear("span", "badge " + etiqueta[1], etiqueta[0]));
    cuerpo.appendChild(cabeza);

    cuerpo.appendChild(crear("p", "", prestamo.solicitante + " · " + prestamo.matricula +
        (prestamo.grupo ? " · " + prestamo.grupo : "")));

    let datos = crear("dl", "loan-dates");
    let filas = [
        ["Prestado", formatoFecha(prestamo.fechaPrestamo)],
        ["Límite", formatoFecha(prestamo.fechaLimite)],
        ["Devuelto", formatoFecha(prestamo.fechaDevolucion)]
    ];
    if (prestamo.aula) filas.push(["Lugar", prestamo.aula]);
    filas.forEach(fila => {
        datos.appendChild(crear("dt", "", fila[0]));
        datos.appendChild(crear("dd", "", fila[1]));
    });
    cuerpo.appendChild(datos);

    if (prestamo.observaciones) {
        cuerpo.appendChild(crear("p", "subtle", "Observaciones: " + prestamo.observaciones));
    }

    let marcas = crear("div", "flex");
    if (prestamo.registradoOffline) marcas.appendChild(crear("span", "pill", "📴 Registrado sin conexión"));
    if (pendiente) marcas.appendChild(crear("span", "pill pending", "⏳ Pendiente de sincronizar"));
    if (marcas.children.length) cuerpo.appendChild(marcas);

    // Evidencias fotográficas guardadas en IndexedDB
    let evidencias = fotos.filter(f => f.prestamoId === prestamo.id);
    if (evidencias.length) {
        let galeria = crear("div", "gallery");
        evidencias.forEach(foto => {
            let figura = document.createElement("figure");
            let imagen = document.createElement("img");
            imagen.src = foto.data;
            imagen.alt = "Evidencia de " + foto.tipo;
            figura.appendChild(imagen);
            figura.appendChild(crear("figcaption", "", foto.tipo === "salida" ? "Al prestar" : "Al devolver"));
            galeria.appendChild(figura);
        });
        cuerpo.appendChild(galeria);
    }

    let acciones = crear("div", "card-foot");
    if (conAcciones && prestamo.estado === "activo") {
        let boton = crear("button", "btn small", "Registrar devolución");
        boton.type = "button";
        boton.onclick = () => abrirDevolucion(prestamo.id);
        acciones.appendChild(boton);
    }
    if (!pendiente) {
        let enlace = crear("a", "text-btn", "Comprobante del servidor ↗");
        enlace.href = "/comprobante/" + encodeURIComponent(prestamo.id);
        enlace.target = "_blank";
        enlace.rel = "noopener";
        acciones.appendChild(enlace);
    }
    if (acciones.children.length) cuerpo.appendChild(acciones);

    tarjeta.appendChild(cuerpo);
    return tarjeta;
}

function llenarLista(destino, elementos, vacio) {
    const contenedor = document.getElementById(destino);
    contenedor.innerHTML = "";
    if (elementos.length === 0) {
        contenedor.appendChild(crear("p", "hint empty", vacio));
        return;
    }
    let cuadricula = crear("div", "cards");
    elementos.forEach(e => cuadricula.appendChild(e));
    contenedor.appendChild(cuadricula);
}

function crearFiltros(destino, opciones, actual, alElegir) {
    const filtros = document.getElementById(destino);
    filtros.innerHTML = "";
    opciones.forEach(opcion => {
        let boton = crear("button", "chip" + (opcion === actual ? " on" : ""), opcion);
        boton.type = "button";
        boton.onclick = () => alElegir(opcion);
        filtros.appendChild(boton);
    });
}

// ---------------------------------------------------------------
// 1. INICIO (Home)
// ---------------------------------------------------------------
function mostrarInicio() {
    let activos = prestamos.filter(p => p.estado === "activo");
    let vencidos = activos.filter(estaVencido);

    document.getElementById("totalDisponibles").textContent = materiales.filter(m => m.estado === "disponible").length;
    document.getElementById("totalPrestados").textContent = activos.length;
    document.getElementById("totalVencidos").textContent = vencidos.length;
    document.getElementById("totalPendientes").textContent = pendientes.length;
    document.getElementById("inicioEstado").textContent = estadoAPI;

    // Alertas de préstamos vencidos
    const alertas = document.getElementById("alertasVencidos");
    alertas.innerHTML = "";
    vencidos.forEach(p => {
        let alerta = crear("button", "alert");
        alerta.type = "button";
        alerta.textContent = "⚠ " + p.materialNombre + " debió devolverse el " + formatoFecha(p.fechaLimite) +
            " (" + p.solicitante + "). Toca para registrar la devolución.";
        alerta.onclick = () => abrirDevolucion(p.id);
        alertas.appendChild(alerta);
    });

    let recientes = prestamos.slice()
        .sort((a, b) => String(b.fechaPrestamo).localeCompare(String(a.fechaPrestamo)))
        .slice(0, 3)
        .map(p => crearTarjetaPrestamo(p, true));
    llenarLista("recientes", recientes, "Todavía no hay préstamos registrados.");
}

// ---------------------------------------------------------------
// 2. INVENTARIO
// ---------------------------------------------------------------
function mostrarInventario() {
    document.getElementById("inventarioEstado").textContent = estadoAPI;
    document.getElementById("buscarMaterial").value = busquedaInventario;

    crearFiltros("filtrosInventario", ["Todas"].concat(CATEGORIAS, ["Disponibles", "Prestados"]), filtroCategoria, opcion => {
        filtroCategoria = opcion;
        mostrarInventario();
    });

    let texto = busquedaInventario.toLowerCase();
    let lista = materiales.filter(m => {
        let pasa = filtroCategoria === "Todas" ||
            m.categoria === filtroCategoria ||
            (filtroCategoria === "Disponibles" && m.estado === "disponible") ||
            (filtroCategoria === "Prestados" && m.estado === "prestado");
        return pasa && (m.nombre + " " + m.descripcion).toLowerCase().includes(texto);
    }).sort((a, b) => a.nombre.localeCompare(b.nombre));

    llenarLista("listaMateriales", lista.map(crearTarjetaMaterial), "No hay materiales con ese filtro.");
}

function buscarEnInventario() {
    busquedaInventario = document.getElementById("buscarMaterial").value;
    mostrarInventario();
}

function abrirFormularioMaterial(id) {
    materialEditando = id || "";
    let material = buscarMaterial(materialEditando);
    const formulario = document.getElementById("materialForm");
    formulario.reset();
    document.getElementById("materialTitulo").textContent = material ? "Editar material" : "Agregar material";
    document.getElementById("btnEliminarMaterial").hidden = !material;
    if (material) {
        document.getElementById("materialNombre").value = material.nombre;
        document.getElementById("materialCategoria").value = material.categoria;
        document.getElementById("materialDescripcion").value = material.descripcion;
    }
    document.getElementById("panelMaterial").hidden = false;
    document.getElementById("materialNombre").focus();
}

function cerrarFormularioMaterial() {
    materialEditando = "";
    document.getElementById("panelMaterial").hidden = true;
}

// Alta o edición de un material
async function guardarMaterial(event) {
    event.preventDefault();
    let datos = {
        nombre: document.getElementById("materialNombre").value.trim(),
        categoria: document.getElementById("materialCategoria").value,
        descripcion: document.getElementById("materialDescripcion").value.trim()
    };
    let existente = buscarMaterial(materialEditando);
    let material;
    let operacion;

    if (existente) {
        material = { ...existente, ...datos };
        operacion = crearPendiente({ tipo: "editarMaterial", materialId: material.id, cambios: datos });
    }
    else {
        material = { id: "mat-" + Date.now(), ...datos, estado: "disponible", prestamoId: null };
        operacion = crearPendiente({ tipo: "agregarMaterial", material: material });
    }

    await guardarJuntos([
        { tabla: "materials", dato: material },
        { tabla: "pending", dato: operacion }
    ]);
    await despuesDeGuardar(existente ? "Material actualizado." : "Material agregado al inventario.");
    cerrarFormularioMaterial();
    mostrarInventario();
}

async function eliminarMaterial() {
    let material = buscarMaterial(materialEditando);
    if (!material) return;
    if (material.estado === "prestado") {
        mostrarMensaje("No se puede eliminar un material prestado.");
        return;
    }
    if (!confirm("¿Eliminar " + material.nombre + " del inventario?")) return;

    let operacion = crearPendiente({ tipo: "eliminarMaterial", materialId: material.id, materialNombre: material.nombre });
    await guardarJuntos([
        { tabla: "materials", borrar: material.id },
        { tabla: "pending", dato: operacion }
    ]);
    await despuesDeGuardar("Material eliminado.");
    cerrarFormularioMaterial();
    mostrarInventario();
}

// ---------------------------------------------------------------
// 3. PRESTAR
// ---------------------------------------------------------------
function abrirPrestamo(materialId) {
    mostrarPantalla("prestar");
    document.getElementById("prestamoMaterial").value = materialId;
    revisarMaterialElegido();
}

function reiniciarPrestamo() {
    document.getElementById("prestamoForm").reset();
    fotoTemporal.prestamo = null;
    mostrarVistaPrevia("prestamo");
    document.getElementById("avisoBloqueo").hidden = true;

    // Fecha límite sugerida: dentro de 2 horas
    let limite = new Date(Date.now() + 2 * 3600000);
    document.getElementById("prestamoLimite").value = aInputFecha(limite);
    document.getElementById("prestamoLimite").min = aInputFecha(new Date());
}

// Llena la lista de materiales conservando la selección actual
function mostrarPrestar() {
    const lista = document.getElementById("prestamoMaterial");
    let seleccionado = lista.value;
    lista.innerHTML = "";

    let opcionVacia = crear("option", "", "Selecciona un material");
    opcionVacia.value = "";
    lista.appendChild(opcionVacia);

    materiales.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach(m => {
        let opcion = crear("option", "", m.nombre + (m.estado === "prestado" ? " — PRESTADO" : " — disponible"));
        opcion.value = m.id;
        lista.appendChild(opcion);
    });
    if (buscarMaterial(seleccionado)) lista.value = seleccionado;
    revisarMaterialElegido();
}

// Muestra el estado del material elegido antes de enviar el formulario
function revisarMaterialElegido() {
    let material = buscarMaterial(document.getElementById("prestamoMaterial").value);
    const estado = document.getElementById("estadoMaterialElegido");
    estado.className = "hint";
    if (!material) {
        estado.textContent = "";
        return;
    }
    if (material.estado === "prestado") {
        let p = buscarPrestamo(material.prestamoId);
        estado.textContent = "Este material ya está prestado" + (p ? " a " + p.solicitante + "." : ".");
        estado.classList.add("danger-text");
    }
    else {
        estado.textContent = "Disponible para préstamo.";
        estado.classList.add("ok-text");
    }
}

// Se impide prestar un material que ya está prestado (aunque no haya Internet)
function bloquearPrestamo(material) {
    let prestamo = buscarPrestamo(material.prestamoId);
    let detalle = prestamo
        ? "Lo tiene " + prestamo.solicitante + " (" + prestamo.matricula + ") desde el " + formatoFecha(prestamo.fechaPrestamo) +
          "; primero registra su devolución."
        : "Primero registra su devolución.";

    const aviso = document.getElementById("avisoBloqueo");
    aviso.hidden = false;
    document.getElementById("avisoBloqueoTexto").textContent = material.nombre + " no está disponible. " + detalle;
    document.getElementById("btnIrDevolucion").onclick = () => abrirDevolucion(material.prestamoId);

    vibrar([200, 100, 200]);
    mostrarMensaje("Préstamo bloqueado: " + material.nombre + " ya está prestado.");
    notificar("Préstamo bloqueado", material.nombre + " ya está prestado. " + detalle, "bloqueo-" + material.id);
}

async function registrarPrestamo(event) {
    event.preventDefault();

    let material = buscarMaterial(document.getElementById("prestamoMaterial").value);
    if (!material) {
        mostrarMensaje("Selecciona un material.");
        return;
    }

    // Se vuelve a leer de IndexedDB por si otra pestaña lo cambió
    let guardado = await leerDato("materials", material.id);
    if (guardado) material = guardado;

    if (material.estado === "prestado") {
        bloquearPrestamo(material);
        return;
    }

    let limite = new Date(document.getElementById("prestamoLimite").value);
    if (isNaN(limite.getTime()) || limite.getTime() <= Date.now()) {
        mostrarMensaje("La fecha límite debe ser posterior a este momento.");
        return;
    }

    let offline = sinConexion();
    let prestamo = {
        id: "pre-" + Date.now(),
        materialId: material.id,
        materialNombre: material.nombre,
        solicitante: document.getElementById("prestamoNombre").value.trim(),
        matricula: document.getElementById("prestamoMatricula").value.trim().toUpperCase(),
        grupo: document.getElementById("prestamoGrupo").value.trim().toUpperCase(),
        aula: document.getElementById("prestamoAula").value.trim(),
        fechaPrestamo: new Date().toISOString(),
        fechaLimite: limite.toISOString(),
        fechaDevolucion: null,
        observaciones: "",
        estado: "activo",
        registradoOffline: offline
    };
    let materialActualizado = { ...material, estado: "prestado", prestamoId: prestamo.id };
    let operacion = crearPendiente({ tipo: "prestar", prestamo: prestamo });

    // Préstamo, material, evidencia y operación pendiente en una sola transacción
    let cambios = [
        { tabla: "loans", dato: prestamo },
        { tabla: "materials", dato: materialActualizado },
        { tabla: "pending", dato: operacion }
    ];
    if (fotoTemporal.prestamo) {
        cambios.push({ tabla: "photos", dato: {
            id: "foto-" + Date.now() + "-salida", prestamoId: prestamo.id, tipo: "salida",
            data: fotoTemporal.prestamo, fecha: Date.now()
        }});
    }
    await guardarJuntos(cambios);
    fotoTemporal.prestamo = null;
    vibrar(100);

    if (offline) {
        notificar("Préstamo guardado sin conexión",
            material.nombre + " prestado a " + prestamo.solicitante + ". Se enviará al servidor al recuperar la conexión.");
    }
    await despuesDeGuardar(offline ? "Préstamo guardado en este dispositivo." : "Préstamo registrado.");
    mostrarPantalla("historial");
}

// ---------------------------------------------------------------
// 4. DEVOLVER
// ---------------------------------------------------------------
function abrirDevolucion(prestamoId) {
    prestamoParaDevolver = prestamoId || "";
    mostrarPantalla("devolver");
    document.getElementById("devolucionForm").reset();
    fotoTemporal.devolucion = null;
    mostrarVistaPrevia("devolucion");
    if (prestamoParaDevolver) {
        document.getElementById("panelDevolucion").scrollIntoView({ behavior: "smooth" });
    }
}

function mostrarDevolver() {
    let activos = prestamos.filter(p => p.estado === "activo")
        .sort((a, b) => String(a.fechaLimite).localeCompare(String(b.fechaLimite)));
    llenarLista("listaActivos", activos.map(p => crearTarjetaPrestamo(p, true)), "No hay materiales prestados en este momento.");

    let prestamo = buscarPrestamo(prestamoParaDevolver);
    const panel = document.getElementById("panelDevolucion");
    if (!prestamo || prestamo.estado !== "activo") {
        panel.hidden = true;
        return;
    }
    panel.hidden = false;
    document.getElementById("devolucionResumen").textContent =
        prestamo.materialNombre + " · prestado a " + prestamo.solicitante + " (" + prestamo.matricula + ") el " +
        formatoFecha(prestamo.fechaPrestamo) + ". Fecha límite: " + formatoFecha(prestamo.fechaLimite) + ".";
    document.getElementById("devolucionVencido").hidden = !estaVencido(prestamo);
}

async function registrarDevolucion(event) {
    event.preventDefault();
    let prestamo = await leerDato("loans", prestamoParaDevolver);
    if (!prestamo || prestamo.estado !== "activo") {
        mostrarMensaje("Este préstamo ya fue devuelto.");
        prestamoParaDevolver = "";
        mostrarDevolver();
        return;
    }

    let estadoMaterial = document.getElementById("devolucionEstado").value;
    let notas = document.getElementById("devolucionNotas").value.trim();
    let observaciones = "Estado: " + estadoMaterial + (notas ? ". " + notas : "");
    let fecha = new Date().toISOString();

    let devuelto = { ...prestamo, estado: "devuelto", fechaDevolucion: fecha, observaciones: observaciones };
    let material = await leerDato("materials", prestamo.materialId);
    let operacion = crearPendiente({
        tipo: "devolver",
        prestamoId: prestamo.id,
        materialId: prestamo.materialId,
        materialNombre: prestamo.materialNombre,
        fechaDevolucion: fecha,
        observaciones: observaciones
    });

    let cambios = [
        { tabla: "loans", dato: devuelto },
        { tabla: "pending", dato: operacion }
    ];
    if (material && material.prestamoId === prestamo.id) {
        cambios.push({ tabla: "materials", dato: { ...material, estado: "disponible", prestamoId: null } });
    }
    if (fotoTemporal.devolucion) {
        cambios.push({ tabla: "photos", dato: {
            id: "foto-" + Date.now() + "-entrada", prestamoId: prestamo.id, tipo: "entrada",
            data: fotoTemporal.devolucion, fecha: Date.now()
        }});
    }
    await guardarJuntos(cambios);
    fotoTemporal.devolucion = null;
    prestamoParaDevolver = "";
    vibrar(100);

    let offline = sinConexion();
    notificar("Devolución registrada" + (offline ? " sin conexión" : ""),
        prestamo.materialNombre + " vuelve a estar disponible." +
        (estadoMaterial !== "Bueno" ? " Se reportó: " + estadoMaterial + "." : ""));
    await despuesDeGuardar(offline ? "Devolución guardada en este dispositivo." : "Devolución registrada.");
    mostrarPantalla("historial");
}

// ---------------------------------------------------------------
// 5. HISTORIAL
// ---------------------------------------------------------------
function mostrarHistorial() {
    document.getElementById("buscarHistorial").value = busquedaHistorial;
    crearFiltros("filtrosHistorial", ["Todos", "Activos", "Vencidos", "Devueltos", "Sin sincronizar"], filtroHistorial, opcion => {
        filtroHistorial = opcion;
        mostrarHistorial();
    });

    let pendientesIds = idsPendientes();
    let texto = busquedaHistorial.toLowerCase();
    let lista = prestamos.filter(p => {
        let pasa = filtroHistorial === "Todos" ||
            (filtroHistorial === "Activos" && p.estado === "activo") ||
            (filtroHistorial === "Vencidos" && estaVencido(p)) ||
            (filtroHistorial === "Devueltos" && p.estado === "devuelto") ||
            (filtroHistorial === "Sin sincronizar" && pendientesIds.includes(p.id));
        let contenido = (p.materialNombre + " " + p.solicitante + " " + p.matricula + " " + p.grupo).toLowerCase();
        return pasa && contenido.includes(texto);
    }).sort((a, b) => String(b.fechaPrestamo).localeCompare(String(a.fechaPrestamo)));

    llenarLista("listaHistorial", lista.map(p => crearTarjetaPrestamo(p, true)), "No hay préstamos con ese filtro.");
}

function buscarEnHistorial() {
    busquedaHistorial = document.getElementById("buscarHistorial").value;
    mostrarHistorial();
}

// ---------------------------------------------------------------
// 6. AJUSTES: notificaciones, sincronización y almacenamiento
// ---------------------------------------------------------------
function mostrarAjustes() {
    let permiso = "Notification" in window ? Notification.permission : "no compatible";
    let textos = { granted: "Activadas", denied: "Bloqueadas en el navegador", default: "Sin activar" };
    document.getElementById("estadoNotificaciones").textContent = "Estado: " + (textos[permiso] || permiso);
    document.getElementById("notifyButton").hidden = permiso === "granted" || permiso === "no compatible";

    document.getElementById("pendingText").textContent = pendientes.length === 1
        ? "1 operación pendiente de enviar."
        : pendientes.length + " operaciones pendientes de enviar.";

    const lista = document.getElementById("listaPendientes");
    lista.innerHTML = "";
    pendientes.forEach(op => {
        lista.appendChild(crear("li", "", describirOperacion(op) + " · " + formatoFecha(op.fecha)));
    });

    const rechazos = document.getElementById("listaRechazos");
    rechazos.innerHTML = "";
    leerRechazos().forEach(r => {
        rechazos.appendChild(crear("li", "", formatoFecha(r.fecha) + " · " + r.descripcion + ": " + r.motivo));
    });
    document.getElementById("seccionRechazos").hidden = rechazos.children.length === 0;

    document.getElementById("ultimaActualizacion").textContent = "Última consulta al servidor: " + fechaConsulta();
    document.getElementById("conteoLocal").textContent =
        materiales.length + " materiales, " + prestamos.length + " préstamos y " + fotos.length +
        " fotos guardados en IndexedDB (PrestaLabDB).";

    if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then(e => {
            document.getElementById("espacioUsado").textContent =
                "Espacio usado: " + (e.usage / 1048576).toFixed(2) + " MB de " + (e.quota / 1048576).toFixed(0) + " MB disponibles.";
        });
    }
}

// Rechazos del servidor guardados en LocalStorage (últimos 10)
function leerRechazos() {
    try {
        return JSON.parse(localStorage.getItem("rechazos") || "[]");
    }
    catch (error) {
        return [];
    }
}

function guardarRechazos(nuevos) {
    let lista = nuevos.map(r => ({ ...r, fecha: Date.now() })).concat(leerRechazos()).slice(0, 10);
    localStorage.setItem("rechazos", JSON.stringify(lista));
}

function fechaConsulta() {
    let fecha = localStorage.getItem("ultima-consulta");
    if (!fecha) return "sin consulta previa";
    return new Date(fecha).toLocaleString("es-MX");
}

// ---------------------------------------------------------------
// Carga de datos: primero IndexedDB, después el servidor
// ---------------------------------------------------------------
async function cargarDatos(soloLocal) {
    if (!soloLocal && navigator.onLine) {
        let remotosMateriales = await consultarMateriales();
        let remotosPrestamos = remotosMateriales !== null ? await consultarPrestamos() : null;
        servidorDisponible = remotosMateriales !== null && remotosPrestamos !== null;

        // Solo se actualiza la copia local si el servidor respondió correctamente
        if (servidorDisponible) {
            await compararRegistros("materials", remotosMateriales, "mat-");
            await compararRegistros("loans", remotosPrestamos, "pre-");
            localStorage.setItem("ultima-consulta", new Date().toISOString());
        }
    }

    materiales = await leerTodos("materials");
    prestamos = await leerTodos("loans");
    fotos = await leerTodos("photos");
    pendientes = (await leerTodos("pending")).sort((a, b) => (a.fecha || 0) - (b.fecha || 0));
    actualizarEstadoDatos();
}

function actualizarEstadoDatos() {
    let mensaje = !navigator.onLine ? "Sin conexión: trabajando con los datos guardados en el dispositivo." :
        servidorDisponible === false ? "Servidor no disponible: trabajando con datos locales." :
        servidorDisponible === null ? "Mostrando datos locales mientras se consulta el servidor." :
        "Datos actualizados con el servidor.";
    estadoAPI = mensaje + " Última consulta: " + fechaConsulta() + ".";
    actualizarEncabezado();
}

function refrescarPantalla() {
    // No se reinician formularios ni se cierra la cámara durante una actualización
    if (stream) return;
    dibujarPantalla();
    actualizarEstadoDatos();
}

// Después de guardar algo localmente: recarga, intenta sincronizar y avisa
async function despuesDeGuardar(mensaje) {
    await cargarDatos(true);
    mostrarMensaje(mensaje);
    RegistrarSync();
    if (navigator.onLine) sincronizar();
}

// Reconexión: consultar, enviar pendientes, procesar rechazos y refrescar
async function sincronizar() {
    if (sincronizando || !navigator.onLine) return null;
    sincronizando = true;
    try {
        await cargarDatos(false);
        let resultado = null;
        if (servidorDisponible && pendientes.length > 0) {
            resultado = await enviarPendientes();
            if (resultado) {
                await cargarDatos(false);
                if (resultado.confirmadas.length > 0) {
                    notificar("Sincronización completada",
                        resultado.confirmadas.length + " operación(es) guardada(s) en el servidor.", "sync");
                }
                if (resultado.rechazadas.length > 0) {
                    guardarRechazos(resultado.rechazadas);
                    vibrar([300, 100, 300]);
                    resultado.rechazadas.forEach(r => {
                        notificar("Operación rechazada por el servidor", r.descripcion + ". " + r.motivo, "rechazo-" + r.id);
                    });
                    mostrarMensaje(resultado.rechazadas.length + " operación(es) rechazada(s). Revisa Ajustes.");
                }
            }
        }
        comprobarVencidos();
        refrescarPantalla();
        return resultado;
    }
    catch (error) {
        console.log("Error de actualización:", error);
        mostrarMensaje("No se completó la actualización.");
        return null;
    }
    finally {
        sincronizando = false;
    }
}

async function sincronizarAhora() {
    if (!navigator.onLine) {
        mostrarMensaje("Sin conexión. Las operaciones se enviarán al reconectar.");
        return;
    }
    let resultado = await sincronizar();
    if (resultado) {
        mostrarMensaje("Sincronizadas: " + resultado.confirmadas.length + ". Rechazadas: " + resultado.rechazadas.length + ".");
    }
    else if (pendientes.length > 0) {
        mostrarMensaje(pendientes.length + " operaciones pendientes. El servidor no respondió.");
    }
    else {
        mostrarMensaje("Todo está sincronizado.");
    }
}

// ---------------------------------------------------------------
// Notificaciones (API Notification)
// ---------------------------------------------------------------
async function activarNotificaciones() {
    if (!("Notification" in window)) {
        alert("El navegador no admite notificaciones.");
        return;
    }

    let permiso = await Notification.requestPermission();
    if (permiso === "granted") {
        notificar("PrestaLab", "Notificaciones activadas. Te avisaremos de préstamos, bloqueos, vencimientos y sincronizaciones.");
        mostrarMensaje("Notificaciones activadas.");
    }
    else {
        mostrarMensaje("No se otorgó permiso para notificaciones.");
    }
    if (paginaActual === "ajustes") mostrarAjustes();
}

function notificar(titulo, texto, etiqueta) {
    if (!("Notification" in window) || Notification.permission !== "granted") {
        return;
    }

    let opciones = {
        body: texto,
        icon: "/assets/icon-192.png",
        badge: "/assets/icon-192.png",
        tag: etiqueta || undefined,
        data: { url: "/index.html" }
    };

    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(reg => {
            reg.showNotification(titulo, opciones);
        });
    }
    else {
        new Notification(titulo, opciones);
    }
}

// Avisa una sola vez por cada préstamo que pasó su fecha límite
function comprobarVencidos() {
    let avisados = [];
    try {
        avisados = JSON.parse(localStorage.getItem("vencidos-avisados") || "[]");
    }
    catch (error) {
        avisados = [];
    }
    let nuevos = prestamos.filter(p => estaVencido(p) && !avisados.includes(p.id));
    nuevos.forEach(p => {
        notificar("Préstamo vencido",
            p.materialNombre + " debía devolverse el " + formatoFecha(p.fechaLimite) + ". Lo tiene " +
            p.solicitante + " (" + p.matricula + ").", "vencido-" + p.id);
        avisados.push(p.id);
    });
    if (nuevos.length) {
        vibrar([200, 100, 200]);
        localStorage.setItem("vencidos-avisados", JSON.stringify(avisados.slice(-100)));
    }
}

// ---------------------------------------------------------------
// Service Worker: registro, actualización y mensajes
// ---------------------------------------------------------------
let recargarPorActualizacion = false;
let avisoActualizacionMostrado = false;

function avisarActualizacion(registro) {
    if (avisoActualizacionMostrado || !registro.waiting) {
        return;
    }
    avisoActualizacionMostrado = true;
    if (confirm("Hay una nueva versión de PrestaLab disponible.\n\n¿Deseas actualizar ahora?")) {
        recargarPorActualizacion = true;
        registro.waiting.postMessage({ tipo: "ACTIVAR_NUEVA_VERSION" });
    }
}

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js")
        .then(registro => {
            console.log("Service Worker registrado correctamente.");
            if (registro.waiting && navigator.serviceWorker.controller) {
                avisarActualizacion(registro);
            }
            registro.addEventListener("updatefound", () => {
                const nuevoWorker = registro.installing;
                if (!nuevoWorker) return;
                nuevoWorker.addEventListener("statechange", () => {
                    if (nuevoWorker.state === "installed" && navigator.serviceWorker.controller) {
                        avisarActualizacion(registro);
                    }
                });
            });
        })
        .catch(error => console.log("Error al registrar el Service Worker:", error));

    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (recargarPorActualizacion) window.location.reload();
    });

    // El Service Worker avisa cuando ocurre el evento sync (Background Sync)
    navigator.serviceWorker.addEventListener("message", event => {
        if (event.data && event.data.tipo === "ENVIAR_PENDIENTES") sincronizar();
    });
}

window.addEventListener("offline", () => {
    servidorDisponible = null;
    actualizarEstadoDatos();
    refrescarPantalla();
    mostrarMensaje("Sin conexión. Puedes seguir registrando préstamos.");
});

window.addEventListener("online", () => {
    actualizarEncabezado();
    mostrarMensaje("Conexión recuperada. Sincronizando...");
    sincronizar();
});

// ---------------------------------------------------------------
// Arranque: primero los datos locales, después Internet
// ---------------------------------------------------------------
async function iniciarAplicacion() {
    try {
        await cargarDatos(true);
        mostrarPantalla("inicio");
    }
    catch (error) {
        console.log(error);
        mostrarMensaje("Error al cargar los datos locales.");
    }

    document.getElementById("shell").hidden = false;
    comprobarVencidos();

    if (navigator.onLine) {
        sincronizar();
    }
}

// Reintenta cada minuto mientras la aplicación está abierta
setInterval(() => {
    if (navigator.onLine) sincronizar();
}, 60000);

iniciarAplicacion();
