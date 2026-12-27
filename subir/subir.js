(function () {
  var PASOS = [
    { id: "a", titulo: "Antes de grabar" },
    { id: "b", titulo: "Grabar y subir" },
    { id: "c", titulo: "Así lo ve el cliente" },
    { id: "d", titulo: "Compartir" },
  ];
  var ALIAS = { a: "a", b: "b", c: "c", d: "d", guia: "a", antes: "a", grabar: "b", cliente: "c", compartir: "d" };

  var tabs = [];
  var panels = [];
  for (var p = 0; p < PASOS.length; p++) {
    tabs.push(document.getElementById("tab-" + PASOS[p].id));
    panels.push(document.getElementById("panel-" + PASOS[p].id));
  }
  var tablist = document.querySelector(".pasos-nav");
  var actual = "";

  function pasoDesdeHash() {
    var raw = (location.hash || "").replace(/^#/, "").toLowerCase();
    var step = ALIAS[raw];
    if (!step) return { step: "a", redirect: false };
    return { step: step, redirect: step !== raw };
  }

  function indice(id) {
    for (var i = 0; i < PASOS.length; i++) {
      if (PASOS[i].id === id) return i;
    }
    return 0;
  }

  function aplicar(nombre) {
    var changed = nombre !== actual;
    actual = nombre;
    var index = indice(nombre);
    document.documentElement.setAttribute("data-step", nombre);
    for (var i = 0; i < tabs.length; i++) {
      var on = i === index;
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
      tabs[i].tabIndex = on ? 0 : -1;
      tabs[i].dataset.state = i < index ? "done" : on ? "active" : "todo";
      tabs[i].setAttribute(
        "aria-label",
        PASOS[i].id.toUpperCase() + " · " + PASOS[i].titulo + (i < index ? ", hecho" : "")
      );
      panels[i].tabIndex = on ? 0 : -1;
    }
    if (changed) window.scrollTo(0, 0);
  }

  function ir(nombre, focoTitulo) {
    if (indice(nombre) < 0) return;
    if (nombre !== actual) aplicar(nombre);
    if (location.hash !== "#" + nombre) location.hash = nombre;
    if (focoTitulo) {
      var heading = document.getElementById("titulo-" + nombre);
      if (heading) heading.focus();
    }
  }

  var inicial = pasoDesdeHash();
  if (inicial.redirect) location.replace("#" + inicial.step);
  aplicar(inicial.step);

  tablist.addEventListener("click", function (event) {
    var button = event.target.closest("button[role=tab]");
    if (!button) return;
    ir(button.id.replace("tab-", ""), false);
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
    ir(PASOS[next].id, false);
  });

  window.addEventListener("hashchange", function () {
    var parsed = pasoDesdeHash();
    if (parsed.redirect) {
      location.replace("#" + parsed.step);
      return;
    }
    if (parsed.step !== actual) aplicar(parsed.step);
  });

  var siguientes = document.querySelectorAll("[data-ir]");
  for (var s = 0; s < siguientes.length; s++) {
    siguientes[s].addEventListener("click", function () {
      ir(this.getAttribute("data-ir"), true);
    });
  }

  iniciarDibujo();

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var clientId = DEFAULT_CLIENT;
  var pedido = "";
  try {
    pedido = (new URLSearchParams(location.search).get("client") || "").trim();
  } catch (ignore) {
    pedido = "";
  }

  var placaEl = document.getElementById("placa");
  var placaError = document.getElementById("placa-error");
  var precioEl = document.getElementById("precio");
  var subastaEl = document.getElementById("subasta");
  var subastaError = document.getElementById("subasta-error");
  var aviso = document.getElementById("aviso-demo");
  var enviarBtn = document.getElementById("enviar");
  var archivos = { exterior: null, techo: null, interior: null };
  var localListo = false;
  var progreso = document.getElementById("progreso");
  var barra = document.getElementById("barra");
  var avance = document.getElementById("avance");
  var errorEl = document.getElementById("error");
  var resultado = document.getElementById("resultado");
  var notaResultado = document.getElementById("nota-resultado");
  var notaCompartir = document.getElementById("nota-compartir");
  var visor = document.getElementById("visor");
  var copiarBtn = document.getElementById("copiar");
  var codigoEl = document.getElementById("codigo");
  var otroBtn = document.getElementById("otro");
  var compartir = document.getElementById("compartir");
  var bloqueGaleria = document.getElementById("bloque-galeria");
  var galeriaNota = document.getElementById("galeria-nota");
  var codigoGaleriaEl = document.getElementById("codigo-galeria");
  var copiarGaleriaBtn = document.getElementById("copiar-galeria");

  var archivo = null;
  var objectUrl = "";
  var enlaceVisor = "";
  var codigoEmbed = "";
  var enlaceGaleria = "";
  var codigoGaleria = "";
  var visorCar = "";
  var visorClient = "";
  var flujoListo = false;
  var qrUrl = "";
  var qrOrigen = null;

  var modal = document.getElementById("qr-modal");
  var qrCanvas = document.getElementById("qr-canvas");
  var qrUrlEl = document.getElementById("qr-url");
  var qrDescargar = document.getElementById("qr-descargar");
  var qrCerrar = document.getElementById("qr-cerrar");

  if (!UPLOAD_URL) aviso.hidden = false;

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
        var opt = document.createElement("option");
        opt.value = item.id;
        if (item.title) opt.label = item.title;
        datalist.appendChild(opt);
      }
    })
    .catch(function () {});

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }

  function botonesVista(desactivar) {
    var nodes = document.querySelectorAll(".btn-grabar-vista, .btn-elegir-vista");
    for (var i = 0; i < nodes.length; i++) nodes[i].disabled = desactivar;
  }

  document.querySelectorAll(".btn-grabar-vista").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelector('.grabar-vista[data-vista="' + btn.getAttribute("data-vista") + '"]').click();
    });
  });
  document.querySelectorAll(".btn-elegir-vista").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelector('.elegir-vista[data-vista="' + btn.getAttribute("data-vista") + '"]').click();
    });
  });
  document.querySelectorAll(".grabar-vista, .elegir-vista").forEach(function (input) {
    input.addEventListener("change", function () {
      var vista = input.getAttribute("data-vista");
      var file = input.files && input.files[0];
      if (!file) return;
      archivos[vista] = file;
      var estado = document.querySelector('.estado-vista[data-vista="' + vista + '"]');
      estado.textContent = (file.name || "video") + " · " + formatoPeso(file.size);
      errorEl.hidden = true;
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
    borrarVistaLocal().then(function () {
      location.reload();
    }).catch(function () {
      location.reload();
    });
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

  prepararCompartir(compartir, enlaceActual);
  prepararCompartir(document.getElementById("share-galeria"), function () {
    return enlaceGaleria;
  }, true);

  fetch("../clients.json", { cache: "no-store" })
    .then(function (res) {
      if (!res.ok) throw new Error("clients.json " + res.status);
      return res.json();
    })
    .then(function (clients) {
      if (pedido && Object.prototype.hasOwnProperty.call(clients, pedido)) {
        var entry = clients[pedido];
        if (!entry || entry.active !== true) {
          mostrarApagado();
          return;
        }
        clientId = pedido;
        pintarMarca(entry);
      }
      arrancar();
    })
    .catch(function () {
      arrancar();
    });

  function mostrarApagado() {
    document.documentElement.setAttribute("data-marca", "apagado");
    document.getElementById("app").hidden = true;
    document.getElementById("apagado").hidden = false;
  }

  function arrancar() {
    if (flujoListo) return;
    flujoListo = true;
    document.documentElement.setAttribute("data-marca", "lista");
    leerVistaLocal().then(function (data) {
      if (data && data.vistas && data.vistas.exterior && data.vistas.exterior.length >= 2) {
        localListo = true;
        if (data.placa) placaEl.value = data.placa;
        mostrarVistaLocal(data.placa || "");
        return;
      }
      syncVisor("fortuner", clientId);
      syncCompartir();
    }).catch(function () {
      syncVisor("fortuner", clientId);
      syncCompartir();
    });
  }

  function mostrarVistaLocal(placa) {
    localListo = true;
    visorCar = "local";
    visorClient = clientId;
    visor.src = "../viewer/?local=1&client=" + encodeURIComponent(clientId);
    visor.title = "Vista 360 de este carro";
    var lead = document.getElementById("cliente-lead");
    if (lead) lead.textContent = "Esta es la vista de este carro, preparada en este teléfono.";
    notaResultado.textContent = "Listo. Puedes girar este carro en el paso C. La vista queda solo en este teléfono.";
    notaCompartir.textContent = "Esta vista solo está en este teléfono. No hay un enlace, un QR ni un código que abra este carro en otro aparato.";
    codigoEl.hidden = true;
    compartir.hidden = true;
    bloqueGaleria.hidden = true;
    resultado.hidden = false;
    if (placa) placaEl.value = placa;
  }

  function pintarMarca(entry) {
    var accent = colorSeguro(entry.accent);
    if (accent) {
      document.documentElement.style.setProperty("--accent", accent);
      document.documentElement.style.setProperty("--accent-ink", tintaSobre(accent));
      var theme = document.querySelector('meta[name="theme-color"]');
      if (theme) theme.setAttribute("content", accent);
    }
    var marca = document.getElementById("marca");
    marca.className = "marca con-cliente";
    marca.textContent = "";
    var src = resolverLogo(entry.logo);
    if (src) {
      var img = document.createElement("img");
      img.className = "logo";
      img.alt = "";
      img.src = src;
      img.addEventListener("error", function () {
        img.remove();
      });
      marca.appendChild(img);
    }
    var textos = document.createElement("span");
    textos.className = "textos";
    var nombre = document.createElement("span");
    nombre.className = "nombre-cliente";
    nombre.textContent = entry.name || "Visor 360";
    var credito = document.createElement("span");
    credito.className = "credito";
    credito.textContent = "con Visor 360";
    textos.appendChild(nombre);
    textos.appendChild(credito);
    marca.appendChild(textos);
    if (entry.name) document.title = entry.name + " · Visor 360";
  }

  function resolverLogo(path) {
    if (!path || typeof path !== "string") return "";
    var clean = path.trim();
    if (/^https:\/\/[^\s]+$/i.test(clean)) return clean;
    if (clean.indexOf("..") !== -1) return "";
    if (/^[a-zA-Z0-9][a-zA-Z0-9._/-]*\.(svg|png|webp|jpe?g)$/i.test(clean)) return "../" + clean;
    return "";
  }

  function colorSeguro(value) {
    if (typeof value !== "string") return "";
    var v = value.trim();
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) return v;
    return "";
  }

  function tintaSobre(hex) {
    var h = hex.slice(1);
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (h.length === 8) h = h.slice(0, 6);
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    var y = (r * 299 + g * 587 + b * 114) / 1000;
    return y > 170 ? "#1c1916" : "#ffffff";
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
    if (!carId) return;
    if (!archivos.exterior) {
      errorEl.hidden = false;
      errorEl.textContent = "Agrega el video del exterior. El techo y el interior son opcionales.";
      return;
    }
    var subasta = subastaLista();
    if (subasta === null) return;
    var precio = (precioEl.value || "").trim();
    enviarBtn.disabled = true;
    botonesVista(true);
    errorEl.hidden = true;
    progreso.hidden = false;
    avance.textContent = "Preparando…";
    barra.style.width = "0%";

    var orden = ["exterior", "techo", "interior"];
    var vistas = {};
    var indice = 0;
    var presentes = orden.filter(function (nombre) { return !!archivos[nombre]; });

    function siguiente() {
      if (indice >= presentes.length) {
        return guardarVistaLocal({ placa: carId, precio: precio, vistas: vistas }).then(function () {
          mostrarVistaLocal(carId);
          if (UPLOAD_URL) {
            return uploadVideo(archivos.exterior, {
              carId: carId,
              clientId: clientId,
              placa: carId,
              precio: precio,
              subasta: subasta,
            }).then(function (result) {
              if (result && !result.demo) {
                notaCompartir.textContent = "El video ya se subió. La vista de este teléfono es la que ves en el paso C.";
                mostrarResultado(result, carId, precio, subasta);
                // The uploaded car can be shared. The local preview stays in step C.
                codigoEl.hidden = false;
                compartir.hidden = false;
              }
            }).catch(function (err) {
              errorEl.hidden = false;
              errorEl.textContent = "La vista quedó en este teléfono, pero no se pudo subir. " + ((err && err.message) || "");
            });
          }
        });
      }
      var nombre = presentes[indice];
      avance.textContent = "Preparando " + nombre + "…";
      return extraerCuadros(archivos[nombre], function (hechos, total) {
        var base = indice / presentes.length;
        var parte = (hechos / total) / presentes.length;
        var pct = Math.round((base + parte) * 100);
        barra.style.width = pct + "%";
        avance.textContent = "Preparando " + nombre + "… " + pct + "%";
      }).then(function (cuadros) {
        vistas[nombre] = cuadros;
        indice += 1;
        return siguiente();
      });
    }

    siguiente()
      .catch(function (err) {
        progreso.hidden = true;
        avance.textContent = "";
        errorEl.hidden = false;
        errorEl.textContent = (err && err.message) || "No se pudo preparar este video. Prueba con otro.";
      })
      .then(function () {
        enviarBtn.disabled = false;
        botonesVista(false);
      });
  }

  function mostrarResultado(result, placaEscrita, precio, subasta) {
    var car = result.carId || "fortuner";
    var cliente = result.clientId || clientId;
    enlaceVisor = absoluteViewer(car, cliente);
    syncVisor(car, cliente);
    var extra = [];
    if (precio) extra.push("Precio: " + precio);
    if (subasta) extra.push("Subasta: " + subasta);
    var detalle = extra.length ? " " + extra.join(". ") + "." : "";
    if (result.demo) {
      notaResultado.textContent = "Listo. Es el carro de ejemplo (anotaste " + placaEscrita + ")." + detalle;
      notaCompartir.textContent =
        "Demostración con el carro de ejemplo (anotaste " +
        placaEscrita +
        ")." +
        detalle +
        " El código ya se puede pegar y abre ese ejemplo.";
    } else {
      notaResultado.textContent = "Listo. El video ya se puede ver y compartir." + detalle;
      notaCompartir.textContent = "Copia el código y pégalo en la ficha del carro, o comparte el enlace." + detalle;
    }
    if (subasta) {
      enlaceGaleria = absoluteGallery(subasta);
      codigoGaleria = unaLineaGaleria(enlaceGaleria);
      codigoGaleriaEl.textContent = codigoGaleria;
      galeriaNota.textContent = "Un código para todos los carros de " + subasta + ".";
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
    syncCompartir();
    resultado.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }


  function subastaLista() {
    var id = slugSubasta(subastaEl.value);
    if ((subastaEl.value || "").trim() && !id) {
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

  function unaLineaGaleria(url) {
    return (
      '<iframe src="' +
      url +
      '" title="Galería de la subasta" style="width:100%;min-height:70vh;border:0" allowfullscreen></iframe>'
    );
  }

  function enlaceActual() {
    return enlaceVisor || absoluteViewer("fortuner", clientId);
  }

  function syncVisor(car, cliente) {
    if (localListo) return;
    if (visorCar === car && visorClient === cliente && visor.getAttribute("src")) return;
    visorCar = car;
    visorClient = cliente;
    visor.src = previewViewer(car, cliente);
  }

  function syncCompartir() {
    codigoEmbed = unaLinea(enlaceActual());
    codigoEl.textContent = codigoEmbed;
    if (compartir._refrescar) compartir._refrescar();
  }

  function absoluteViewer(carId, idCliente) {
    return (
      SITE_BASE +
      "/viewer/?car=" +
      encodeURIComponent(carId) +
      "&client=" +
      encodeURIComponent(idCliente)
    );
  }

  function previewViewer(carId, idCliente) {
    var query = "car=" + encodeURIComponent(carId) + "&client=" + encodeURIComponent(idCliente);
    if (location.hostname.endsWith("github.io")) return absoluteViewer(carId, idCliente);
    return "../viewer/?" + query;
  }

  function unaLinea(url) {
    return (
      '<iframe src="' +
      url +
      '" title="Vista 360" style="width:100%;max-width:360px;aspect-ratio:9/16;border:0" allowfullscreen></iframe>'
    );
  }

  function mensajeWhatsApp(url) {
    return "Mira este carro en 360°: " + url;
  }

  function mensajeGaleria(url) {
    return "Mira los carros de la subasta: " + url;
  }

  function prepararCompartir(root, getUrl, galeria) {
    var wa = root.querySelector("[data-wa]");
    var copyBtn = root.querySelector("[data-copy-link]");
    var qrBtn = root.querySelector("[data-qr]");
    function mensaje(url) {
      return galeria ? mensajeGaleria(url) : mensajeWhatsApp(url);
    }
    function refrescar() {
      var url = getUrl();
      if (url) wa.href = "https://wa.me/?text=" + encodeURIComponent(mensaje(url));
    }
    refrescar();
    copyBtn.addEventListener("click", function () {
      copyText(getUrl()).then(function () {
        confirmar(copyBtn, "Copiado ✓", "Copiar enlace");
      });
    });
    qrBtn.addEventListener("click", function () {
      abrirQr(getUrl(), qrBtn, galeria
        ? "Al escanearlo se abre la galería."
        : "Al escanearlo se abre el visor.");
    });
    root._refrescar = refrescar;
  }

  function abrirQr(url, origen, texto) {
    qrUrl = url;
    qrOrigen = origen;
    var qrTexto = document.getElementById("qr-texto");
    if (qrTexto && texto) qrTexto.textContent = texto;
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
    var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
      if (reduceMotion) {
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
        item.orbita.setAttribute("transform", "rotate(" + deg + " " + item.cx + " " + item.cy + ")");
        item.arco.style.strokeDashoffset = String(item.circ * (1 - t));
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
})();
