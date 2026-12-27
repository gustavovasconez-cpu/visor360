// Saca cuadros de un video en el propio teléfono. Un video a la vez.
// No usa servidor. El ancho se limita para no llenar la memoria.

var CUADROS_LOCAL = 24;
var ANCHO_LOCAL = 640;

function extraerCuadros(file, onProgress) {
  return new Promise(function (resolve, reject) {
    if (!file) {
      reject(new Error("No hay un video para preparar."));
      return;
    }
    var video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("playsinline", "");
    var url = URL.createObjectURL(file);
    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext("2d");
    var listo = false;

    function fallar(texto) {
      if (listo) return;
      listo = true;
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load();
      reject(new Error(texto));
    }

    video.onerror = function () {
      fallar("No se pudo leer este video. Prueba con otro archivo, grabado con el teléfono.");
    };

    video.onloadedmetadata = function () {
      var dur = video.duration;
      if (!isFinite(dur) || dur < 1) {
        fallar("Este video es demasiado corto o no se puede leer. Graba al menos unos segundos.");
        return;
      }
      if (!video.videoWidth || !video.videoHeight) {
        fallar("No se pudo leer la imagen de este video.");
        return;
      }
      var blobs = [];
      var i = 0;
      function siguiente() {
        if (i >= CUADROS_LOCAL) {
          listo = true;
          URL.revokeObjectURL(url);
          video.removeAttribute("src");
          video.load();
          resolve(blobs);
          return;
        }
        // Reparte los cuadros en toda la vuelta. El último no repite el primero.
        var t = (i / CUADROS_LOCAL) * dur;
        if (t > dur - 0.05) t = Math.max(0, dur - 0.05);
        irA(video, t).then(function () {
          return unCuadro(video, canvas, ctx);
        }).then(function (blob) {
          blobs.push(blob);
          i += 1;
          if (onProgress) onProgress(i / CUADROS_LOCAL);
          siguiente();
        }).catch(function (err) {
          fallar((err && err.message) || "No se pudo preparar este video.");
        });
      }
      siguiente();
    };

    video.src = url;
  });
}

function irA(video, t) {
  return new Promise(function (resolve, reject) {
    var hecho = false;
    var timer = setTimeout(function () {
      if (hecho) return;
      hecho = true;
      video.removeEventListener("seeked", alLlegar);
      reject(new Error("El video tardó demasiado en leerse. Intenta otra vez."));
    }, 8000);
    function alLlegar() {
      if (hecho) return;
      hecho = true;
      clearTimeout(timer);
      video.removeEventListener("seeked", alLlegar);
      resolve();
    }
    if (Math.abs(video.currentTime - t) < 0.04 && video.readyState >= 2) {
      alLlegar();
      return;
    }
    video.addEventListener("seeked", alLlegar);
    try {
      video.currentTime = t;
    } catch (err) {
      clearTimeout(timer);
      reject(new Error("No se pudo leer este video."));
    }
  });
}

function unCuadro(video, canvas, ctx) {
  var w = video.videoWidth;
  var h = video.videoHeight;
  var outW = Math.min(ANCHO_LOCAL, w);
  var outH = Math.max(2, Math.round(h * outW / w));
  if (outH % 2) outH += 1;
  canvas.width = outW;
  canvas.height = outH;
  ctx.drawImage(video, 0, 0, outW, outH);
  return new Promise(function (resolve, reject) {
    if (!canvas.toBlob) {
      reject(new Error("Este navegador no puede preparar los cuadros."));
      return;
    }
    canvas.toBlob(function (blob) {
      if (!blob) reject(new Error("No se pudo guardar un cuadro del video."));
      else resolve(blob);
    }, "image/jpeg", 0.72);
  });
}
