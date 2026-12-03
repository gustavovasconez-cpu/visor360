(function () {
  var placaEl = document.getElementById("placa");
  var placaError = document.getElementById("placa-error");
  var aviso = document.getElementById("aviso-demo");
  var grabarBtn = document.getElementById("grabar");
  var elegirBtn = document.getElementById("elegir");
  var grabarInput = document.getElementById("grabar-input");
  var elegirInput = document.getElementById("elegir-input");
  var previo = document.getElementById("previo");
  var vista = document.getElementById("vista");
  var nombreEl = document.getElementById("nombre");
  var tamanoEl = document.getElementById("tamano");
  var enviarBtn = document.getElementById("enviar");
  var progreso = document.getElementById("progreso");
  var barra = document.getElementById("barra");
  var avance = document.getElementById("avance");
  var errorEl = document.getElementById("error");
  var resultado = document.getElementById("resultado");
  var nota = document.getElementById("resultado-nota");
  var visor = document.getElementById("visor");
  var copiarBtn = document.getElementById("copiar");
  var compartirBtn = document.getElementById("compartir");
  var codigoEl = document.getElementById("codigo");
  var otroBtn = document.getElementById("otro");

  var archivo = null;
  var objectUrl = "";
  var enlaceVisor = "";
  var codigoEmbed = "";
  var copiarTimer = 0;
  var compartirTimer = 0;

  if (!UPLOAD_URL) aviso.hidden = false;

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }

  grabarBtn.addEventListener("click", function () {
    grabarInput.click();
  });
  elegirBtn.addEventListener("click", function () {
    elegirInput.click();
  });
  grabarInput.addEventListener("change", function () {
    tomarArchivo(grabarInput.files && grabarInput.files[0]);
  });
  elegirInput.addEventListener("change", function () {
    tomarArchivo(elegirInput.files && elegirInput.files[0]);
  });

  enviarBtn.addEventListener("click", enviar);
  copiarBtn.addEventListener("click", copiarCodigo);
  compartirBtn.addEventListener("click", compartirEnlace);
  otroBtn.addEventListener("click", function () {
    location.reload();
  });

  function tomarArchivo(file) {
    if (!file) return;
    archivo = file;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    vista.src = objectUrl;
    nombreEl.textContent = file.name || "video";
    tamanoEl.textContent = formatoPeso(file.size);
    errorEl.hidden = true;
    progreso.hidden = true;
    avance.textContent = "";
    barra.style.width = "0%";
    resultado.hidden = true;
    previo.hidden = false;
    enviarBtn.disabled = false;
    previo.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function placaLista() {
    var limpia = (placaEl.value || "").trim().replace(/\s+/g, "-");
    limpia = limpia.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!limpia) {
      placaError.hidden = false;
      placaEl.focus();
      return "";
    }
    placaError.hidden = true;
    return limpia;
  }

  function enviar() {
    var carId = placaLista();
    if (!carId || !archivo) return;
    enviarBtn.disabled = true;
    grabarBtn.disabled = true;
    elegirBtn.disabled = true;
    errorEl.hidden = true;
    progreso.hidden = false;
    avance.textContent = "Subiendo…";
    barra.style.width = "0%";

    uploadVideo(archivo, {
      carId: carId,
      clientId: DEFAULT_CLIENT,
      onProgress: function (fraction) {
        var pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
        barra.style.width = pct + "%";
        avance.textContent = "Subiendo… " + pct + "%";
      },
    })
      .then(function (result) {
        mostrarResultado(result, carId);
      })
      .catch(function (err) {
        enviarBtn.disabled = false;
        grabarBtn.disabled = false;
        elegirBtn.disabled = false;
        progreso.hidden = true;
        avance.textContent = "";
        errorEl.hidden = false;
        errorEl.textContent = (err && err.message) || "No se pudo subir. Intenta otra vez.";
      });
  }

  function mostrarResultado(result, placaEscrita) {
    var carId = result.carId;
    var clientId = result.clientId || DEFAULT_CLIENT;
    enlaceVisor = absoluteViewer(carId, clientId);
    codigoEmbed = unaLinea(enlaceVisor);
    codigoEl.textContent = codigoEmbed;
    visor.src = previewViewer(carId, clientId);
    if (result.demo) {
      nota.textContent =
        "Demostración con el carro de ejemplo (anotaste " +
        placaEscrita +
        "). El código de abajo ya se puede pegar y abre ese ejemplo.";
    } else {
      nota.textContent = "Copia el código y pégalo en la ficha del carro, o compártelo por WhatsApp.";
    }
    previo.hidden = true;
    resultado.hidden = false;
    resultado.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function absoluteViewer(carId, clientId) {
    return (
      SITE_BASE +
      "/viewer/?car=" +
      encodeURIComponent(carId) +
      "&client=" +
      encodeURIComponent(clientId)
    );
  }

  function previewViewer(carId, clientId) {
    var query =
      "car=" + encodeURIComponent(carId) + "&client=" + encodeURIComponent(clientId);
    if (location.hostname.endsWith("github.io")) return absoluteViewer(carId, clientId);
    return "../viewer/?" + query;
  }

  function unaLinea(url) {
    return (
      '<iframe src="' +
      url +
      '" title="Vista 360" style="width:100%;max-width:360px;aspect-ratio:9/16;border:0" allowfullscreen></iframe>'
    );
  }

  function copiarCodigo() {
    copyText(codigoEmbed).then(function () {
      confirmar(copiarBtn, "Copiado ✓", "Copiar código");
    });
  }

  function compartirEnlace() {
    var data = {
      title: "Vista 360",
      text: "Mira este carro en 360°",
      url: enlaceVisor,
    };
    if (navigator.share) {
      navigator.share(data).catch(function (err) {
        if (err && err.name === "AbortError") return;
        copyText(enlaceVisor).then(function () {
          confirmar(compartirBtn, "Enlace copiado ✓", "Compartir enlace");
        });
      });
      return;
    }
    copyText(enlaceVisor).then(function () {
      confirmar(compartirBtn, "Enlace copiado ✓", "Compartir enlace");
    });
  }

  function confirmar(button, mensaje, original) {
    button.textContent = mensaje;
    var timer = button === copiarBtn ? copiarTimer : compartirTimer;
    clearTimeout(timer);
    timer = setTimeout(function () {
      button.textContent = original;
    }, 2500);
    if (button === copiarBtn) copiarTimer = timer;
    else compartirTimer = timer;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return copyFallback(text);
      });
    }
    return copyFallback(text);
  }

  function copyFallback(text) {
    return new Promise(function (resolve) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
      resolve();
    });
  }

  function formatoPeso(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
})();
