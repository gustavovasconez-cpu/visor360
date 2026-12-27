(function () {
  var nombres = ["antes", "grabar", "cliente", "compartir"];
  var tabs = [
    document.getElementById("tab-antes"),
    document.getElementById("tab-grabar"),
    document.getElementById("tab-cliente"),
    document.getElementById("tab-compartir"),
  ];
  var panels = [
    document.getElementById("panel-antes"),
    document.getElementById("panel-grabar"),
    document.getElementById("panel-cliente"),
    document.getElementById("panel-compartir"),
  ];
  var tablist = document.querySelector(".tabbar");
  var actual = tabDesdeHash();

  function tabDesdeHash() {
    var h = (location.hash || "").replace("#", "");
    if (h === "guia") return "antes";
    return nombres.indexOf(h) === -1 ? "grabar" : h;
  }

  function aplicar(nombre) {
    actual = nombre;
    document.documentElement.setAttribute("data-tab", nombre);
    for (var i = 0; i < tabs.length; i++) {
      var on = nombres[i] === nombre;
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
      tabs[i].tabIndex = on ? 0 : -1;
      panels[i].tabIndex = on ? 0 : -1;
    }
    if (nombre === "cliente") cargarCliente();
    window.scrollTo(0, 0);
  }

  function cargarCliente() {
    var frame = document.querySelector("#panel-cliente iframe");
    if (!frame) return;
    var destino = vistaLocalLista
      ? "../viewer/?local=1&client=" + encodeURIComponent(clienteId) + "&auto=0"
      : frame.getAttribute("data-src");
    if (frame.getAttribute("src") === destino) return;
    frame.src = destino;
  }

  function mostrarClienteLocal() {
    var lead = document.getElementById("cliente-lead");
    var nota = document.getElementById("cliente-nota");
    if (lead) lead.textContent = "Esta es la vista de este carro, preparada en este teléfono.";
    if (nota) nota.textContent = "Solo en este teléfono. Arrastra para girar.";
    var ayuda = document.querySelector("#panel-cliente .cliente > div:last-child .lead");
    if (ayuda) ayuda.textContent = "Puedes girar el exterior y, si los grabaste, ver el techo y el interior. Esta vista no se puede enviar: está solo en este teléfono.";
    var frame = document.querySelector("#panel-cliente iframe");
    if (frame) frame.removeAttribute("src");
    if (actual === "cliente") cargarCliente();
  }

  function mostrarCompartirLocal() {
    nota.textContent = "La vista de este carro está solo en este teléfono. No hay un enlace, un código QR ni un código para la página web, porque el video no se subió.";
    var share = document.getElementById("share-carro");
    var detalle = document.querySelector("#panel-compartir .para-web");
    if (share) share.hidden = true;
    if (detalle) detalle.hidden = true;
    bloqueGaleria.hidden = true;
  }

  function ir(nombre) {
    if (nombre !== actual) aplicar(nombre);
    if (location.hash !== "#" + nombre) location.hash = nombre;
  }

  aplicar(actual);

  tablist.addEventListener("click", function (event) {
    var button = event.target.closest("button[role=tab]");
    if (!button) return;
    ir(button.id.replace("tab-", ""));
  });

  tablist.addEventListener("keydown", function (event) {
    var index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    var next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    tabs[next].focus();
    ir(nombres[next]);
  });

  window.addEventListener("hashchange", function () {
    var nombre = tabDesdeHash();
    if (nombre !== actual) aplicar(nombre);
  });

  iniciarDibujo();

  var placaEl = document.getElementById("placa");
  var placaError = document.getElementById("placa-error");
  var precioEl = document.getElementById("precio");
  var subastaEl = document.getElementById("subasta");
  var subastaError = document.getElementById("subasta-error");
  var aviso = document.getElementById("aviso-demo");
  var avisoCliente = document.getElementById("aviso-cliente");
  var enviarBtn = document.getElementById("enviar");
  var progreso = document.getElementById("progreso");
  var barra = document.getElementById("barra");
  var avance = document.getElementById("avance");
  var errorEl = document.getElementById("error");
  var resultado = document.getElementById("resultado");
  var nota = document.getElementById("resultado-nota");
  var copiarBtn = document.getElementById("copiar");
  var codigoEl = document.getElementById("codigo");
  var otroBtn = document.getElementById("otro");
  var bloqueGaleria = document.getElementById("bloque-galeria");
  var galeriaNota = document.getElementById("galeria-nota");
  var codigoGaleriaEl = document.getElementById("codigo-galeria");
  var copiarGaleriaBtn = document.getElementById("copiar-galeria");
  var qrTexto = document.getElementById("qr-texto");

  var titulosSubasta = {};
  var archivos = { exterior: null, techo: null, interior: null };
  var vistaLocalLista = false;
  var subidaRemotaOk = false;
  var clienteId = new URLSearchParams(location.search).get("client") || DEFAULT_CLIENT;
  var clienteActivo = true;
  var enlaceVisor = "";
  var codigoEmbed = "";
  var enlaceGaleria = "";
  var codigoGaleria = "";
  var qrUrl = "";
  var qrOrigen = null;

  var modal = document.getElementById("qr-modal");
  var qrCanvas = document.getElementById("qr-canvas");
  var qrUrlEl = document.getElementById("qr-url");
  var qrDescargar = document.getElementById("qr-descargar");
  var qrCerrar = document.getElementById("qr-cerrar");

  if (!UPLOAD_URL) aviso.hidden = false;

  fetch("../clients.json", { cache: "no-store" })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (clients) {
      var client = clients && clients[clienteId];
      if (!client || !client.active) {
        clienteActivo = false;
        avisoCliente.hidden = false;
        document.getElementById("panel-grabar").hidden = true;
      }
    })
    .catch(function () {});

  leerVistaLocal().then(function (data) {
    if (data && data.vistas && data.vistas.exterior) {
      vistaLocalLista = true;
      mostrarClienteLocal();
      mostrarCompartirLocal();
    }
  }).catch(function () {});

  fetch("../subastas/index.json")
    .then(function (res) {
      if (!res.ok) return null;
      return res.json();
    })
    .then(function (lista) {
      if (!Array.isArray(lista)) return;
      var datalist = document.getElementById("subastas-lista");
      for (var i = 0; i < lista.length; i++) {
        var item = lista[i];
        if (!item || !item.id || item.picker === false) continue;
        titulosSubasta[item.id] = item.title || "";
        var opt = document.createElement("option");
        opt.value = item.title || item.id;
        opt.label = item.title || item.id;
        opt.dataset.id = item.id;
        datalist.appendChild(opt);
      }
    })
    .catch(function () {});

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }

  var demoUrl = absoluteViewer("fortuner", DEFAULT_CLIENT);
  enlaceVisor = demoUrl;
  codigoEmbed = unaLinea(demoUrl);
  codigoEl.textContent = codigoEmbed;
  prepararCompartir(document.getElementById("share-carro"), function () {
    return enlaceVisor;
  }, mensajeWhatsApp);
  prepararCompartir(document.getElementById("share-galeria"), function () {
    return enlaceGaleria;
  }, mensajeGaleria);

  precioEl.addEventListener("input", function () {
    var digits = precioEl.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    precioEl.dataset.limpio = digits;
    precioEl.value = digits ? miles(digits) : "";
  });

  document.getElementById("panel-grabar").addEventListener("click", function (event) {
    var grabar = event.target.closest(".btn-grabar-vista");
    var elegir = event.target.closest(".btn-elegir-vista");
    if (!grabar && !elegir) return;
    var vista = (grabar || elegir).getAttribute("data-vista");
    var input = document.querySelector((grabar ? ".grabar-vista" : ".elegir-vista") + "[data-vista='" + vista + "']");
    if (input) input.click();
  });
  document.querySelectorAll(".grabar-vista, .elegir-vista").forEach(function (input) {
    input.addEventListener("change", function () {
      tomarArchivo(input.getAttribute("data-vista"), input.files && input.files[0]);
    });
  });

  enviarBtn.addEventListener("click", enviar);
  copiarBtn.addEventListener("click", function () {
    copyText(codigoEmbed).then(function () {
      confirmar(copiarBtn, "Copiado ✓", "Copiar código");
    });
  });
  copiarGaleriaBtn.addEventListener("click", function () {
    copyText(codigoGaleria).then(function () {
      confirmar(copiarGaleriaBtn, "Copiado ✓", "Copiar código");
    });
  });
  otroBtn.addEventListener("click", function () {
    borrarVistaLocal().then(function () { location.reload(); }).catch(function () { location.reload(); });
  });

  qrDescargar.addEventListener("click", function () {
    var a = document.createElement("a");
    a.href = qrCanvas.toDataURL("image/png");
    a.download = "visor-360-qr.png";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  });
  qrCerrar.addEventListener("click", cerrarQr);
  modal.addEventListener("click", function (event) {
    if (event.target === modal) cerrarQr();
  });

  function tomarArchivo(vista, file) {
    if (!file || !vista) return;
    archivos[vista] = file;
    var estado = document.querySelector(".estado-vista[data-vista='" + vista + "']");
    if (estado) estado.textContent = (file.name || "video") + " · " + formatoPeso(file.size);
    errorEl.hidden = true;
    resultado.hidden = true;
    enviarBtn.disabled = false;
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
    if (!clienteActivo) return;
    var carId = placaLista();
    if (!carId) return;
    if (!archivos.exterior) {
      errorEl.hidden = false;
      errorEl.textContent = "Graba o elige el video del exterior. Es obligatorio.";
      return;
    }
    var subasta = subastaLista();
    if (subasta === null) return;
    var precio = precioEl.dataset.limpio || "";
    var orden = ["exterior", "techo", "interior"].filter(function (nombre) { return archivos[nombre]; });
    var vistas = {};
    var hecho = 0;
    enviarBtn.disabled = true;
    errorEl.hidden = true;
    progreso.hidden = false;
    barra.style.width = "0%";
    avance.textContent = "Preparando…";

    function paso(nombre, fraccionVista) {
      var total = orden.length;
      var fraccion = (hecho + fraccionVista) / total;
      var pct = Math.round(fraccion * 100);
      barra.style.width = pct + "%";
      avance.textContent = "Preparando " + nombre + "… " + pct + "%";
    }

    function siguiente(i) {
      if (i >= orden.length) return Promise.resolve();
      var nombre = orden[i];
      paso(nombre, 0);
      return extraerCuadros(archivos[nombre], function (f) { paso(nombre, f); }).then(function (blobs) {
        vistas[nombre] = blobs;
        hecho += 1;
        return siguiente(i + 1);
      });
    }

    siguiente(0)
      .then(function () {
        return guardarVistaLocal({
          placa: carId,
          precio: precio ? Number(precio) : "",
          vistas: vistas,
          creado: Date.now(),
        });
      })
      .then(function () {
        vistaLocalLista = true;
        subidaRemotaOk = false;
        mostrarClienteLocal();
        if (!UPLOAD_URL) {
          mostrarResultadoLocal(carId, precio);
          return;
        }
        avance.textContent = "Subiendo…";
        return uploadVideo(archivos.exterior, {
          carId: carId,
          clientId: clienteId,
          placa: carId,
          precio: precio ? Number(precio) : "",
          subasta: subasta,
          onProgress: function (fraction) {
            var pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
            barra.style.width = pct + "%";
            avance.textContent = "Subiendo… " + pct + "%";
          },
        }).then(function (result) {
          subidaRemotaOk = true;
          mostrarResultado(result, carId, precio, subasta);
        });
      })
      .catch(function (err) {
        enviarBtn.disabled = false;
        progreso.hidden = true;
        avance.textContent = "";
        errorEl.hidden = false;
        errorEl.textContent = (err && err.message) || "No se pudo preparar el video. Intenta otra vez.";
      });
  }

  function mostrarResultadoLocal(carId, precio) {
    enviarBtn.disabled = false;
    progreso.hidden = true;
    avance.textContent = "";
    resultado.hidden = false;
    mostrarCompartirLocal();
    if (precio) nota.textContent += " Precio: $ " + miles(precio) + ".";
    ir("cliente");
  }

  function mostrarResultado(result, placaEscrita, precio, subasta) {
    var carId = result.carId;
    var clientId = result.clientId || DEFAULT_CLIENT;
    enlaceVisor = absoluteViewer(carId, clientId);
    codigoEmbed = unaLinea(enlaceVisor);
    codigoEl.textContent = codigoEmbed;
    var extra = [];
    if (precio) extra.push("Precio: $ " + miles(precio));
    var detalle = extra.length ? " " + extra.join(". ") + "." : "";
    if (result.demo) {
      nota.textContent =
        "Demostración con el carro de ejemplo (anotaste " +
        placaEscrita +
        ")." +
        detalle +
        " El enlace de abajo abre ese ejemplo.";
    } else {
      nota.textContent = "Comparte el enlace o copia el código para la ficha." + detalle;
    }
    if (subasta) {
      var nombreSubasta = nombreDeSubasta(subasta);
      enlaceGaleria = absoluteGallery(subasta);
      codigoGaleria = unaLineaGaleria(enlaceGaleria);
      codigoGaleriaEl.textContent = codigoGaleria;
      document.getElementById("galeria-titulo").textContent = nombreSubasta;
      galeriaNota.textContent = "Un enlace para todos los carros de " + nombreSubasta + ".";
      bloqueGaleria.hidden = false;
      if (document.getElementById("share-galeria")._refrescar) {
        document.getElementById("share-galeria")._refrescar();
      }
    } else {
      enlaceGaleria = "";
      codigoGaleria = "";
      bloqueGaleria.hidden = true;
    }
    resultado.hidden = false;
    var share = document.getElementById("share-carro");
    var detalle = document.querySelector("#panel-compartir .para-web");
    if (share) share.hidden = false;
    if (detalle) detalle.hidden = false;
    if (document.getElementById("share-carro")._refrescar) {
      document.getElementById("share-carro")._refrescar();
    }
    ir("compartir");
  }

  function miles(valor) {
    return String(valor).replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function nombreDeSubasta(id) {
    if (titulosSubasta[id]) return titulosSubasta[id];
    var escrito = (subastaEl.value || "").trim();
    if (escrito && slugSubasta(escrito) === id && escrito !== id) return escrito;
    return "la subasta";
  }

  function subastaLista() {
    var escrito = (subastaEl.value || "").trim();
    if (!escrito) {
      subastaError.hidden = true;
      return "";
    }
    var idConocido = "";
    Object.keys(titulosSubasta).forEach(function (id) {
      if (titulosSubasta[id] === escrito || id === escrito) idConocido = id;
    });
    var id = idConocido || slugSubasta(escrito);
    if (!id) {
      subastaError.hidden = false;
      subastaEl.focus();
      return null;
    }
    subastaError.hidden = true;
    return id;
  }

  function slugSubasta(raw) {
    var text = (raw || "").trim().toLowerCase();
    if (!text) return "";
    try {
      text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    } catch (ignore) {}
    return text.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  }

  function absoluteGallery(id) {
    return SITE_BASE + "/galeria/?subasta=" + encodeURIComponent(id);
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

  function unaLinea(url) {
    return (
      '<iframe src="' +
      url +
      '" title="Vista 360" style="width:100%;max-width:360px;aspect-ratio:9/16;border:0" allowfullscreen></iframe>'
    );
  }

  function unaLineaGaleria(url) {
    return (
      '<iframe src="' +
      url +
      '" title="Galería de la subasta" style="width:100%;min-height:70vh;border:0" allowfullscreen></iframe>'
    );
  }

  function mensajeWhatsApp(url) {
    return "Mira este carro en 360°: " + url;
  }

  function mensajeGaleria(url) {
    return "Mira los carros de la subasta: " + url;
  }

  function prepararCompartir(root, getUrl, mensaje) {
    if (!mensaje) mensaje = mensajeWhatsApp;
    var wa = root.querySelector("[data-wa]");
    var copyBtn = root.querySelector("[data-copy-link]");
    var qrBtn = root.querySelector("[data-qr]");
    function refrescar() {
      var url = getUrl();
      if (url) wa.href = "https://wa.me/?text=" + encodeURIComponent(mensaje(url));
    }
    refrescar();
    copyBtn.addEventListener("click", function () {
      var url = getUrl();
      if (!url) return;
      copyText(url).then(function () {
        confirmar(copyBtn, "Copiado ✓", "Copiar enlace");
      });
    });
    qrBtn.addEventListener("click", function () {
      var url = getUrl();
      if (!url) return;
      abrirQr(url, qrBtn, mensaje === mensajeGaleria
        ? "Al escanearlo se abre la galería."
        : "Al escanearlo se abre el visor.");
    });
    root._refrescar = refrescar;
  }

  function abrirQr(url, origen, texto) {
    qrUrl = url;
    qrOrigen = origen;
    if (texto) qrTexto.textContent = texto;
    dibujarQr(url);
    qrUrlEl.textContent = url;
    modal.hidden = false;
    qrCerrar.focus();
    document.addEventListener("keydown", teclaQr);
  }

  function cerrarQr() {
    modal.hidden = true;
    document.removeEventListener("keydown", teclaQr);
    if (qrOrigen) qrOrigen.focus();
  }

  function teclaQr(event) {
    if (event.key === "Escape") cerrarQr();
  }

  function dibujarQr(url) {
    var qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    var n = qr.getModuleCount();
    var quiet = 4;
    var scale = 8;
    var size = (n + quiet * 2) * scale;
    qrCanvas.width = size;
    qrCanvas.height = size;
    var ctx = qrCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#1c1916";
    for (var row = 0; row < n; row++) {
      for (var col = 0; col < n; col++) {
        if (qr.isDark(row, col)) {
          ctx.fillRect((col + quiet) * scale, (row + quiet) * scale, scale, scale);
        }
      }
    }
  }

  function confirmar(button, mensaje, original) {
    button.textContent = mensaje;
    clearTimeout(button._timer);
    button._timer = setTimeout(function () {
      button.textContent = original;
    }, 2500);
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

  function iniciarDibujo() {
    var origen = document.querySelector("#panel-grabar .esquema");
    var hueco = document.getElementById("guia-esquema");
    if (origen && hueco) hueco.appendChild(origen.cloneNode(true));

    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var svgs = document.querySelectorAll(".diagrama");
    var items = [];
    for (var i = 0; i < svgs.length; i++) {
      var svg = svgs[i];
      var cx = parseFloat(svg.getAttribute("data-cx"));
      var cy = parseFloat(svg.getAttribute("data-cy"));
      var radio = parseFloat(svg.getAttribute("data-r"));
      var arco = svg.querySelector(".arco");
      var orbita = svg.querySelector(".orbita");
      var circ = 2 * Math.PI * radio;
      arco.style.strokeDasharray = String(circ);
      if (reduce) {
        arco.style.strokeDashoffset = "0";
        continue;
      }
      items.push({ orbita: orbita, arco: arco, cx: cx, cy: cy, circ: circ });
    }
    if (!items.length) return;
    var dur = 8000;
    var start = 0;
    function frame(now) {
      if (!start) start = now;
      var t = ((now - start) % dur) / dur;
      var deg = (t * 360).toFixed(3);
      for (var j = 0; j < items.length; j++) {
        var item = items[j];
        item.orbita.setAttribute(
          "transform",
          "rotate(" + deg + " " + item.cx + " " + item.cy + ")"
        );
        item.arco.style.strokeDashoffset = String(item.circ * (1 - t));
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
})();
