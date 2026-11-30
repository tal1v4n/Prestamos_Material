// Cámara: fotografía de evidencia del estado del material
// "prestamo" = foto al entregar el material, "devolucion" = foto al recibirlo de vuelta
let stream = null;
let destino = "prestamo";

// Fotos tomadas que aún no se guardan (se guardan al enviar el formulario)
let fotoTemporal = { prestamo: null, devolucion: null };

// Elementos HTML de la sección que se está usando
function elementosCamara() {
    return {
        video: document.getElementById(destino + "Video"),
        botones: document.getElementById(destino + "Botones"),
        vista: document.getElementById(destino + "Vista")
    };
}

async function Encender(lugar) {
    Apagar();
    destino = lugar;
    const camara = elementosCamara();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        mostrarMensaje("Este navegador no permite usar la cámara (requiere localhost o HTTPS).");
        return;
    }

    try {
        // El navegador pide permiso al usuario la primera vez
        stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
            audio: false
        });
        camara.video.srcObject = stream;
        await camara.video.play();
        camara.video.hidden = false;
        camara.botones.hidden = false;
    }
    catch (err) {
        Apagar();
        let motivo = err.name === "NotAllowedError" ? "No se otorgó permiso para usar la cámara." :
            err.name === "NotFoundError" ? "No se encontró una cámara en el dispositivo." :
            "No se pudo abrir la cámara: " + err.message;
        mostrarMensaje(motivo);
    }
}

function Apagar() {
    if (stream) {
        stream.getTracks().forEach(track => { track.stop() });
    }
    stream = null;

    ["prestamo", "devolucion"].forEach(lugar => {
        const video = document.getElementById(lugar + "Video");
        if (video) {
            video.srcObject = null;
            video.hidden = true;
        }
        const botones = document.getElementById(lugar + "Botones");
        if (botones) botones.hidden = true;
    });
}

// Dibuja una imagen o el video en el canvas, reducida a 800 px como máximo,
// y la convierte en JPEG para que no ocupe tanto espacio en IndexedDB
function reducirImagen(fuente, ancho, alto) {
    const tela = document.getElementById("lienzo");
    const escala = Math.min(1, 800 / Math.max(ancho, alto));
    tela.width = Math.round(ancho * escala);
    tela.height = Math.round(alto * escala);
    tela.getContext("2d").drawImage(fuente, 0, 0, tela.width, tela.height);
    return tela.toDataURL("image/jpeg", 0.7);
}

function TomarFoto() {
    if (!stream) {
        mostrarMensaje("No hay nada por capturar.");
        return;
    }

    const video = elementosCamara().video;
    if (!video.videoWidth) {
        mostrarMensaje("Espera a que la cámara esté lista.");
        return;
    }

    let imagen = reducirImagen(video, video.videoWidth, video.videoHeight);
    Apagar();
    usarImagen(imagen);
}

// Elegir una imagen guardada en el equipo (alternativa a la cámara)
function ElegirImagen(campo, lugar) {
    let archivo = campo.files[0];
    if (!archivo) {
        return;
    }
    destino = lugar;
    let lector = new FileReader();
    lector.onload = () => {
        let img = new Image();
        img.onload = () => usarImagen(reducirImagen(img, img.naturalWidth, img.naturalHeight));
        img.src = lector.result;
    };
    lector.readAsDataURL(archivo);
    campo.value = "";
}

// Muestra la vista previa y conserva la foto hasta que se guarde el formulario
function usarImagen(imagen) {
    fotoTemporal[destino] = imagen;
    mostrarVistaPrevia(destino);
    mostrarMensaje("Foto de evidencia lista.");
}

function mostrarVistaPrevia(lugar) {
    const vista = document.getElementById(lugar + "Vista");
    vista.innerHTML = "";
    if (!fotoTemporal[lugar]) return;

    let figura = document.createElement("figure");
    let imagen = document.createElement("img");
    imagen.src = fotoTemporal[lugar];
    imagen.alt = "Vista previa de la evidencia";
    let quitar = document.createElement("button");
    quitar.type = "button";
    quitar.className = "text-btn";
    quitar.textContent = "Quitar foto";
    quitar.onclick = () => {
        fotoTemporal[lugar] = null;
        mostrarVistaPrevia(lugar);
    };
    figura.appendChild(imagen);
    figura.appendChild(quitar);
    vista.appendChild(figura);
}
