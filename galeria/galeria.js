(function () {
  var MESES = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ];

  var params = new URLSearchParams(location.search);
  var subastaId = params.get("subasta") || "";

  var logoEl = document.getElementById("logo");
  var casaEl = document.getElementById("casa");
  var tituloEl = document.getElementById("titulo");
  var cuandoEl = document.getElementById("cuando");
  var cierraEl = document.getElementById("cierra");
  var buscarLabel = document.querySelector(".buscar");
  var buscarEl = document.getElementById("buscar");
  var mensajeEl = document.getElementById("mensaje");
  var salidaEl = document.getElementById("salida");
  var salidaFecha = document.getElementById("salida-fecha");
  var salidaLink = document.getElementById("salida-link");
  var vacioEl = document.getElementById("vacio");
  var gridEl = document.getElementById("grid");
  var modalEl = document.getElementById("modal");
  var volverBtn = document.getElementById("volver");
  var modalTitulo = document.getElementById("modal-titulo");
  var visorEl = document.getElementById("visor");

  var clientId = "";
  var abierto = false;
  var origen = null;
  var indice = [];
  var manifiestos = {};
  var MENSAJE_NO = "No encontramos esta subasta. Revisa el enlace o pide uno nuevo.";

  if (!/^[A-Za-z0-9_-]+$/.test(subastaId)) {
    estado(MENSAJE_NO, true);
    return;
  }

  // El índice dice qué archivos existen, para no pedir uno que no está.
  fetchJson("../subastas/index.json").then(function (indexRes) {
    indice = indexRes.ok && Array.isArray(indexRes.data) ? indexRes.data : [];
    if (indexRes.ok && !listaTiene(indice, subastaId)) {
      estado(MENSAJE_NO, true);
      return null;
    }
    return Promise.all([
      fetchJson("../subastas/" + encodeURIComponent(subastaId) + ".json"),
      fetchJson("../clients.json"),
    ]);
  }).then(function (result) {
    if (!result) return;
    var auctionRes = result[0];
    var clientsRes = result[1];
    if (!auctionRes.ok || !auctionValida(auctionRes.data)) {
      estado(MENSAJE_NO, true);
      return;
    }
    var auction = auctionRes.data;
    if (!clientsRes.ok || !clientsRes.data) {
      estado("Vista 360 no disponible", true);
      return;
    }
    var client = clientsRes.data[auction.client];
    if (!client || !client.active) {
      estado("Vista 360 no disponible", true);
      document.body.classList.add("apagado");
      return;
    }
    clientId = auction.client;
    pintarMarca(client);
    var nombre = auction.title || "Subasta";
    tituloEl.textContent = nombre;
    document.title = nombre + " — Visor 360";
    setMeta("og:title", document.title);
    pintarCuando(auction);
    if (yaCerro(auction.cierre)) {
      mensajeEl.textContent = "Esta subasta ya terminó";
      mensajeEl.hidden = false;
      salidaFecha.textContent = "Cerró el " + formatoFecha(auction.cierre);
      var otra = otraActiva(auction.client);
      salidaLink.href = otra ? "?subasta=" + encodeURIComponent(otra) : "../";
      salidaEl.hidden = false;
      document.body.classList.add("cerrada");
      return;
    }
    pintarChip(auction.cierre);
    buscarLabel.hidden = false;
    return precargarManifiestos(auction.cars).then(function () {
      pintarGrid(auction.cars);
    });
  }).catch(function () {
    estado(MENSAJE_NO, true);
  });

  buscarEl.addEventListener("input", filtrar);

  volverBtn.addEventListener("click", pedirCierre);
  modalEl.addEventListener("click", function (event) {
    if (event.target === modalEl) pedirCierre();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && abierto) {
      event.preventDefault();
      pedirCierre();
    }
  });
  window.addEventListener("popstate", function () {
    if (!abierto) return;
    ocultarModal();
  });

  function fetchJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (res) {
      if (!res.ok) return { ok: false, status: res.status, data: null };
      return res.json().then(function (data) {
        return { ok: true, status: res.status, data: data };
      });
    });
  }

  function listaTiene(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return true;
    }
    return false;
  }

  function auctionValida(data) {
    return !!(data && typeof data.client === "string" && data.client && Array.isArray(data.cars));
  }

  function estado(texto, centrar) {
    mensajeEl.textContent = texto;
    mensajeEl.hidden = false;
    if (centrar) document.body.classList.add("centrado");
  }

  function setMeta(prop, content) {
    var el = document.querySelector('meta[property="' + prop + '"]');
    if (!el) return;
    el.setAttribute("content", content);
  }

  function pintarMarca(client) {
    var name = client.name || "";
    casaEl.textContent = name;
    if (name) logoEl.alt = "";
    var accent = client.accent || "";
    if (/^#[0-9a-fA-F]{3,8}$/.test(accent)) {
      var colores = coloresDeAcento(accent);
      var root = document.documentElement;
      root.style.setProperty("--accent", accent);
      root.style.setProperty("--on-accent", colores.texto);
      root.style.setProperty("--focus", colores.foco);
      var theme = document.querySelector('meta[name="theme-color"]');
      if (theme) theme.setAttribute("content", accent);
    }
    var logo = client.logo || "";
    if (logoSeguro(logo)) {
      logoEl.src = "../" + logo.replace(/^\//, "");
      logoEl.hidden = false;
    }
  }

  function logoSeguro(path) {
    if (!path || typeof path !== "string") return false;
    if (path.indexOf("..") !== -1 || path.indexOf("\\") !== -1 || path.indexOf("://") !== -1) return false;
    return /^[\w./-]+$/.test(path);
  }

  function pintarCuando(auction) {
    var partes = [];
    if (auction.date) partes.push(formatoFecha(auction.date));
    if (auction.cierre && !yaCerro(auction.cierre)) {
      partes.push("Cierra el " + formatoFecha(auction.cierre));
    }
    if (!partes.length) return;
    cuandoEl.textContent = partes.join(" · ");
    cuandoEl.hidden = false;
  }

  function formatoFecha(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
    if (!match) return String(value || "");
    var mes = MESES[Number(match[2]) - 1];
    if (!mes) return String(value);
    return Number(match[3]) + " de " + mes + " de " + match[1];
  }

  function yaCerro(cierre) {
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(cierre || ""));
    if (!match) return false;
    var fin = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59);
    return Date.now() > fin.getTime();
  }

  function miles(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function textoPrecio(value) {
    if (value === null || value === undefined || String(value).trim() === "") return "";
    if (typeof value === "number" && isFinite(value)) return "$ " + miles(value);
    var text = String(value).trim();
    if (/^\d+$/.test(text)) return "$ " + miles(Number(text));
    return text;
  }

  function otraActiva(client) {
    for (var i = 0; i < indice.length; i++) {
      var item = indice[i];
      if (!item || item.id === subastaId || item.picker === false) continue;
      if (item.client === client) return item.id;
    }
    return "";
  }

  function pintarChip(cierre) {
    var texto = textoCierre(cierre);
    if (!texto) return;
    cierraEl.textContent = texto;
    cierraEl.hidden = false;
  }

  function textoCierre(cierre) {
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(cierre || ""));
    if (!match) return "";
    var fin = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    var hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    fin.setHours(0, 0, 0, 0);
    var dias = Math.round((fin.getTime() - hoy.getTime()) / 86400000);
    if (dias < 0) return "";
    if (dias === 0) return "Cierra hoy";
    if (dias === 1) return "Cierra en 1 día";
    return "Cierra en " + dias + " días";
  }

  function precargarManifiestos(cars) {
    var ids = [];
    for (var i = 0; i < cars.length; i++) {
      var id = cars[i] && cars[i].car;
      if (id && ids.indexOf(id) === -1) ids.push(id);
    }
    return Promise.all(ids.map(function (id) {
      return fetchJson("../cars/" + encodeURIComponent(id) + "/manifest.json").then(function (res) {
        manifiestos[id] = res.ok ? res.data : null;
      });
    }));
  }

  function tieneInterior(car) {
    var data = manifiestos[car];
    return !!(data && data.views && data.views.interior && data.views.interior.count);
  }

  function normalizar(value) {
    return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function filtrar() {
    var q = normalizar(buscarEl.value).trim();
    var cards = gridEl.querySelectorAll(".card");
    var visibles = 0;
    for (var i = 0; i < cards.length; i++) {
      var texto = cards[i].dataset.busca || "";
      var show = !q || texto.indexOf(q) !== -1;
      cards[i].classList.toggle("fuera", !show);
      if (show) visibles += 1;
    }
    vacioEl.hidden = visibles !== 0;
  }

  function posterUrl(car) {
    var data = manifiestos[car];
    if (data && data.poster) {
      return "../cars/" + encodeURIComponent(car) + "/" + String(data.poster).replace(/^\//, "");
    }
    return frameCero(car, "640");
  }

  function frameCero(car, width) {
    return "../cars/" + encodeURIComponent(car) + "/frames/" + width + "/000.webp";
  }

  function pintarGrid(cars) {
    var fragment = document.createDocumentFragment();
    var shown = 0;
    for (var i = 0; i < cars.length; i++) {
      var item = cars[i];
      if (!item || typeof item.car !== "string" || !item.car) continue;
      fragment.appendChild(crearCard(item, shown));
      shown += 1;
    }
    gridEl.appendChild(fragment);
    if (!shown) {
      mensajeEl.textContent = "Esta subasta todavía no tiene carros.";
      mensajeEl.hidden = false;
    }
  }

  function crearCard(item, index) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "card";
    button.dataset.busca = normalizar((item.title || "") + " " + (item.placa || "") + " " + (item.car || ""));

    var insignia = document.createElement("span");
    insignia.className = "insignia";
    insignia.textContent = tieneInterior(item.car) ? "360° · Interior" : "360°";

    var poster = document.createElement("span");
    poster.className = "poster";
    var img = document.createElement("img");
    img.alt = "";
    img.width = 640;
    img.height = 1138;
    img.decoding = "async";
    if (index < 4) img.loading = "eager";
    else {
      img.loading = "lazy";
      img.fetchPriority = "low";
    }
    img.src = posterUrl(item.car);
    img.addEventListener("error", function () {
      if (img.dataset.tried === "720") {
        img.remove();
        return;
      }
      if (img.dataset.tried === "640") {
        img.dataset.tried = "720";
        img.src = frameCero(item.car, "720");
        return;
      }
      img.dataset.tried = "640";
      img.src = frameCero(item.car, "640");
    });
    poster.appendChild(img);
    if (item.note && /^ejemplo$/i.test(String(item.note).trim())) {
      var pill = document.createElement("span");
      pill.className = "ejemplo-pill";
      pill.textContent = "EJEMPLO";
      poster.appendChild(pill);
    }

    var text = document.createElement("span");
    text.className = "card-text";
    var title = document.createElement("span");
    title.className = "card-title";
    title.textContent = item.title || item.car;
    text.appendChild(title);
    if (item.placa) {
      var placa = document.createElement("span");
      placa.className = "placa";
      placa.textContent = String(item.placa);
      text.appendChild(placa);
    }
    var precioTxt = textoPrecio(item.precio);
    if (precioTxt) {
      var precio = document.createElement("span");
      precio.className = "precio";
      precio.textContent = precioTxt;
      text.appendChild(precio);
    }
    if (item.note && !/^ejemplo$/i.test(String(item.note).trim())) {
      var nota = document.createElement("span");
      nota.className = "nota";
      nota.textContent = String(item.note);
      text.appendChild(nota);
    }

    button.appendChild(insignia);
    button.appendChild(poster);
    button.appendChild(text);
    button.addEventListener("click", function () {
      abrir(item, button);
    });
    return button;
  }

  function abrir(item, button) {
    origen = button;
    modalTitulo.textContent = item.title || "Vehículo";

    vaciarVisor();
    var frame = document.createElement("iframe");
    frame.title = "Vista 360 de " + (item.title || "vehículo");
    frame.setAttribute("allowfullscreen", "");
    frame.allow = "fullscreen";
    var query = "car=" + encodeURIComponent(item.car) + "&client=" + encodeURIComponent(clientId) + "&auto=0";
    if (item.title) query += "&titulo=" + encodeURIComponent(item.title);
    if (item.placa) query += "&placa=" + encodeURIComponent(item.placa);
    if (item.precio !== null && item.precio !== undefined && String(item.precio).trim() !== "") {
      query += "&precio=" + encodeURIComponent(item.precio);
    }
    frame.src = "../viewer/?" + query;
    visorEl.appendChild(frame);

    modalEl.hidden = false;
    document.body.classList.add("modal-abierto");
    if (!abierto) history.pushState({ galeria: "visor" }, "");
    abierto = true;
    volverBtn.focus();
  }

  function pedirCierre() {
    if (history.state && history.state.galeria === "visor") {
      history.back();
      return;
    }
    ocultarModal();
  }

  function ocultarModal() {
    abierto = false;
    modalEl.hidden = true;
    document.body.classList.remove("modal-abierto");
    vaciarVisor();
    if (origen) origen.focus();
  }

  function vaciarVisor() {
    var frame = visorEl.querySelector("iframe");
    if (!frame) return;
    frame.src = "about:blank";
    frame.remove();
  }
})();
