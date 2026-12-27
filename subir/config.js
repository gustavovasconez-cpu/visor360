// Punto único de la subida. El resto de la página solo llama a uploadVideo.
//
// Cuando tengas el Worker de Cloudflare (R2 con URL firmada), pega aquí su
// dirección. Mientras esté vacía, la página corre en modo demostración:
// no envía el archivo y al final muestra el carro de ejemplo.

var UPLOAD_URL = "";

// Sitio publicado. El código que se copia usa esta base para que el iframe
// funcione en la página del concesionario, no solo aquí.
var SITE_BASE = "https://gustavovasconez-cpu.github.io/visor360";

// Cliente del enlace si la página no trae un ?client= activo.
// La marca (nombre, logo, color) sale de clients.json.
var DEFAULT_CLIENT = "demo";

// Contrato del Worker, cuando UPLOAD_URL apunte a uno:
//   POST JSON { carId, clientId, name, size, type, placa?, precio?, subasta? }
//   responde JSON { uploadUrl, carId?, clientId? }
//   después esta función hace PUT del video a uploadUrl.
// uploadUrl es la URL firmada de R2, de un solo uso.
// precio y subasta son opcionales. La galería (subastas/<id>.json) se arma
// a mano; esta función solo reenvía lo que escribió el concesionario.

function uploadVideo(file, meta) {
  if (!UPLOAD_URL) return demoUpload(file, meta);
  return remoteUpload(file, meta);
}

function demoUpload(file, meta) {
  return new Promise(function (resolve) {
    var started = performance.now();
    var duration = 1100;
    function tick(now) {
      var fraction = Math.min(1, (now - started) / duration);
      if (meta.onProgress) meta.onProgress(fraction);
      if (fraction < 1) {
        requestAnimationFrame(tick);
        return;
      }
      resolve({
        ok: true,
        demo: true,
        carId: "fortuner",
        clientId: meta.clientId || DEFAULT_CLIENT,
      });
    }
    requestAnimationFrame(tick);
  });
}

function remoteUpload(file, meta) {
  return fetch(UPLOAD_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpoSubida(file, meta)),
  })
    .then(function (res) {
      if (!res.ok) throw new Error("No se pudo preparar la subida (" + res.status + ")");
      return res.json();
    })
    .then(function (data) {
      if (!data || !data.uploadUrl) throw new Error("El servidor no entregó uploadUrl");
      return putFile(data.uploadUrl, file, meta.onProgress).then(function () {
        return {
          ok: true,
          demo: false,
          carId: data.carId || meta.carId,
          clientId: data.clientId || meta.clientId || DEFAULT_CLIENT,
        };
      });
    });
}

function cuerpoSubida(file, meta) {
  var body = {
    carId: meta.carId,
    clientId: meta.clientId || DEFAULT_CLIENT,
    name: file.name,
    size: file.size,
    type: file.type || "video/mp4",
  };
  if (meta.placa) body.placa = meta.placa;
  if (meta.precio) body.precio = meta.precio;
  if (meta.subasta) body.subasta = meta.subasta;
  return body;
}

function putFile(url, file, onProgress) {
  return new Promise(function (resolve, reject) {
    var xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = function (event) {
      if (onProgress && event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    };
    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error("La subida falló (" + xhr.status + ")"));
    };
    xhr.onerror = function () {
      reject(new Error("Sin conexión al subir el video"));
    };
    xhr.send(file);
  });
}
