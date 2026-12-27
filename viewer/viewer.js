(function () {
  var params = new URLSearchParams(location.search);
  var carId = params.get("car") || "";
  var clientId = params.get("client") || "";
  var localMode = params.get("local") === "1";
  var urlsLocales = [];
  var statsUrl = typeof STATS_URL === "string" ? STATS_URL : "";
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var autoEnabled = params.get("auto") !== "0" && !reduceMotion;

  var messageEl = document.getElementById("message");
  var viewerEl = document.getElementById("viewer");
  var posterEl = document.getElementById("poster");
  var frameEl = document.getElementById("frame");
  var incomingEl = document.getElementById("incoming");
  var entrarBtn = document.getElementById("entrar");
  var salirBtn = document.getElementById("salir");
  var fullBtn = document.getElementById("full");
  var progressEl = document.getElementById("progress");
  var barEl = document.getElementById("bar");
  var labelEl = document.getElementById("label");
  var fichaEl = document.getElementById("ficha");
  var fichaNombre = document.getElementById("ficha-nombre");
  var fichaCodigo = document.getElementById("ficha-codigo");
  var fichaPrecio = document.getElementById("ficha-precio");
  var hintEl = document.getElementById("hint");
  var segmentosEl = document.getElementById("segmentos");

  var PX_PER_FRAME = 14;
  var MOMENTUM_FRICTION = 0.92;
  var MOMENTUM_MIN = 0.02;
  var AUTO_MS = 340;
  var KEY_ARRASTRE = "visor360-pista-arrastre";
  var KEY_VISTAS = "visor360-pista-vistas";

  var ICONOS = {
    exterior:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5"/></svg>',
    techo:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M15 20a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M5 20h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5"/><path d="M3 6l9 -4l9 4"/></svg>',
    interior:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M12 14l0 7"/><path d="M10 12l-6.75 -2"/><path d="M14 12l6.75 -2"/></svg>',
  };
  var ETIQUETAS = { exterior: "Exterior", techo: "Techo", interior: "Interior" };
  var clientLogo = "";
  var clientName = "";

  function resolverLogo(path) {
    if (!path || typeof path !== "string") return "";
    var clean = path.trim();
    if (/^https:\/\/[^\s]+$/i.test(clean)) return clean;
    if (clean.indexOf("..") !== -1) return "";
    if (/^[a-zA-Z0-9][a-zA-Z0-9._/-]*\.(svg|png|webp|jpe?g)$/i.test(clean)) return "../" + clean;
    return "";
  }

  function mostrarLogo() {
    var src = resolverLogo(clientLogo);
    if (!src) return;
    var img = document.createElement("img");
    img.className = "client-logo";
    img.alt = clientName || "";
    img.addEventListener("error", function () {
      img.remove();
    });
    img.src = src;
    viewerEl.appendChild(img);
  }

  function showUnavailable() {
    messageEl.hidden = false;
    viewerEl.hidden = true;
  }

  function track(event, data) {
    if (!statsUrl || typeof navigator.sendBeacon !== "function") return;
    try {
      var payload = JSON.stringify({ event: event, client: data.client, car: data.car });
      navigator.sendBeacon(statsUrl, new Blob([payload], { type: "application/json" }));
    } catch (ignore) {}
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

  function textoKm(value) {
    if (value === null || value === undefined || String(value).trim() === "") return "";
    var text = String(value).trim();
    if (/^\d+$/.test(text)) return miles(Number(text)) + " km";
    return text;
  }

  function leerLocal(key) {
    try { return localStorage.getItem(key); } catch (ignore) { return null; }
  }

  function guardarLocal(key, value) {
    try { localStorage.setItem(key, value); } catch (ignore) {}
  }

  function setMeta(prop, content) {
    if (!content) return;
    var el = document.querySelector('meta[property="' + prop + '"]');
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute("property", prop);
      document.head.appendChild(el);
    }
    el.setAttribute("content", content);
  }

  function pickSize(sizes) {
    var sorted = sizes.slice().sort(function (a, b) { return a.width - b.width; });
    var smallScreen = window.matchMedia("(max-width: 700px)").matches;
    return smallScreen ? sorted[0] : sorted[sorted.length - 1];
  }

  function frameUrl(size, index) {
    if (size.urls) return size.urls[index];
    var name = String(index).padStart(3, "0") + ".webp";
    return "../cars/" + encodeURIComponent(carId) + "/" + size.dir + "/" + name;
  }

  function carUrl(rel) {
    return "../cars/" + encodeURIComponent(carId) + "/" + String(rel).replace(/^\//, "");
  }

  function vistasDe(manifest) {
    var out = {};
    var names = ["exterior", "techo", "interior"];
    if (manifest.views) {
      names.forEach(function (name) {
        var view = manifest.views[name];
        if (view && view.count > 1 && view.sizes && view.sizes.length) out[name] = view;
      });
    }
    if (!out.exterior && manifest.count > 1 && manifest.sizes && manifest.sizes.length) {
      out.exterior = {
        count: manifest.count,
        sizes: manifest.sizes,
        ejemplo: false,
        poster: manifest.poster,
        posterWidth: manifest.posterWidth,
        posterHeight: manifest.posterHeight,
      };
    }
    return out;
  }

  function fichaDe(manifest) {
    var lista = params.has("titulo") || params.has("placa") || params.has("precio") || params.has("km");
    if (lista) {
      return {
        title: params.get("titulo") || "",
        placa: params.get("placa") || "",
        precio: params.get("precio") || "",
        km: params.get("km") || "",
      };
    }
    return {
      title: manifest.title || "",
      placa: manifest.placa || manifest.codigo || "",
      precio: manifest.precio,
      km: manifest.km || "",
    };
  }

  fetch("../clients.json", { cache: "no-store" })
    .then(function (res) {
      if (!res.ok) throw new Error("clients");
      return res.json();
    })
    .then(function (clients) {
      var client = clients[clientId];
      if (!client || !client.active) {
        showUnavailable();
        return;
      }
      clientLogo = client.logo || "";
      clientName = client.name || "";
      if (localMode) {
        return leerVistaLocal().then(function (data) {
          if (!data || !data.vistas || !data.vistas.exterior || data.vistas.exterior.length < 2) {
            messageEl.textContent = "No hay una vista preparada en este teléfono.";
            showUnavailable();
            return;
          }
          startViewer(manifiestoLocal(data), client);
        });
      }
      if (!carId) {
        showUnavailable();
        return;
      }
      return fetch("../cars/" + encodeURIComponent(carId) + "/manifest.json").then(function (res) {
        if (!res.ok) throw new Error("manifest");
        return res.json().then(function (manifest) {
          return { manifest: manifest, client: client };
        });
      });
    })
    .then(function (pack) {
      if (!pack) return;
      startViewer(pack.manifest, pack.client);
    })
    .catch(function () {
      showUnavailable();
    });

  function manifiestoLocal(data) {
    var views = {};
    ["exterior", "techo", "interior"].forEach(function (name) {
      var blobs = data.vistas[name];
      if (!blobs || blobs.length < 2) return;
      var urls = blobs.map(function (blob) {
        var url = URL.createObjectURL(blob);
        urlsLocales.push(url);
        return url;
      });
      views[name] = {
        count: urls.length,
        ejemplo: false,
        poster: urls[0],
        sizes: [{ width: 640, urls: urls }],
      };
    });
    return {
      title: data.placa || "Este carro",
      placa: "",
      precio: data.precio,
      views: views,
    };
  }

  function startViewer(manifest, client) {
    var views = vistasDe(manifest);
    if (!views.exterior) {
      showUnavailable();
      return;
    }

    var accent = client.accent && /^#[0-9a-fA-F]{3,8}$/.test(client.accent) ? client.accent : "#14663f";
    var colores = coloresDeAcento(accent);
    var root = document.documentElement;
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--on-accent", colores.texto);
    root.style.setProperty("--focus", colores.foco);
    viewerEl.dataset.contrasteTexto = colores.texto;
    viewerEl.dataset.contrasteFoco = colores.foco;
    viewerEl.dataset.contrasteBlanco = colores.contraBlanco.toFixed(2);
    viewerEl.dataset.contrasteFondo = colores.contraFondo.toFixed(2);

    var ficha = fichaDe(manifest);
    var nombre = ficha.title || "Vehículo";
    viewerEl.setAttribute("aria-label", nombre + ". Gira con las flechas");
    document.title = (ficha.title ? ficha.title + " — " : "") + "Vista 360";
    setMeta("og:title", document.title);
    if (views.exterior.poster && String(views.exterior.poster).indexOf("blob:") !== 0) {
      setMeta("og:image", new URL(carUrl(views.exterior.poster), location.href).href);
    }

    pintarFicha(ficha);

    var packs = {};
    Object.keys(views).forEach(function (name) {
      packs[name] = {
        count: views[name].count,
        size: pickSize(views[name].sizes),
        ejemplo: !!views[name].ejemplo,
        images: [],
        failed: [],
        loaded: 0,
        started: false,
        pasada: false,
      };
    });

    var vista = "exterior";
    var angulo = 0;
    var interiorIndex = 0;
    var shownSrc = "";
    var transicion = false;
    var dragging = false;
    var axis = "";
    var lastX = 0;
    var lastY = 0;
    var lastT = 0;
    var remainder = 0;
    var velocity = 0;
    var momentumId = 0;
    var dragDistance = 0;
    var verticalUsado = false;
    var userTookOver = false;
    var autoTimer = 0;
    var acumulado = 0;
    var vuelta = false;
    var pasaron10 = false;
    var hintCerrada = !!leerLocal(KEY_ARRASTRE);
    var pulsoHecho = !!leerLocal(KEY_VISTAS);

    function indiceDe(name) {
      var count = packs[name].count;
      if (name === "interior") return interiorIndex;
      var i = Math.round(angulo * count);
      i = ((i % count) + count) % count;
      return i;
    }

    function nearest(pack, index) {
      var count = pack.count;
      if (pack.images[index]) return index;
      for (var d = 1; d < count; d++) {
        var a = (index + d) % count;
        if (pack.images[a]) return a;
        var b = (index - d + count) % count;
        if (pack.images[b]) return b;
      }
      return -1;
    }

    function ponerImagen(el, pack, index) {
      var use = nearest(pack, index);
      if (use < 0) return false;
      el.src = pack.images[use].src;
      return true;
    }

    function mostrar() {
      var pack = packs[vista];
      if (!ponerImagen(frameEl, pack, indiceDe(vista))) return false;
      if (frameEl.src !== shownSrc) {
        shownSrc = frameEl.src;
        posterEl.hidden = true;
      }
      viewerEl.dataset.indice = String(indiceDe(vista));
      viewerEl.dataset.vista = vista;
      if (vista === "exterior" && !viewerEl.dataset.tPrimer) {
        viewerEl.dataset.tPrimer = String(Math.round(performance.now()));
        viewerEl.dataset.estado = "primer";
      }
      return true;
    }

    function setProgress(name) {
      var pack = packs[name];
      if (!pack) return;
      var pct = Math.round((pack.loaded / pack.count) * 100);
      barEl.style.width = pct + "%";
      labelEl.textContent = "Cargando " + pct + "%";
      progressEl.classList.toggle("done", pct >= 100);
      progressEl.hidden = pct >= 100;
    }

    function loadOne(name, index) {
      var pack = packs[name];
      if (pack.images[index]) return Promise.resolve(pack.images[index]);
      if (pack.failed[index]) return Promise.resolve(null);
      return new Promise(function (resolve) {
        var image = new Image();
        image.onload = function () {
          if (!pack.images[index]) {
            pack.images[index] = image;
            pack.loaded += 1;
            if (name === vista || transicion) setProgress(name);
            if (name === vista && !transicion) mostrar();
            if (transicion && name !== vista) {
              /* el fundido revisa cuando llega el cuadro */
            }
          }
          resolve(image);
        };
        image.onerror = function () {
          pack.failed[index] = true;
          resolve(null);
        };
        image.src = frameUrl(pack.size, index);
      });
    }

    function cola(name, order) {
      var cursor = 0;
      function next() {
        if (cursor >= order.length) return Promise.resolve();
        var index = order[cursor++];
        return loadOne(name, index).then(next);
      }
      var jobs = [];
      for (var w = 0; w < 4; w++) jobs.push(next());
      return Promise.all(jobs);
    }

    function claves(count) {
      var list = [];
      for (var i = 0; i < count; i += 3) list.push(i);
      return list;
    }

    function cargar(name) {
      var pack = packs[name];
      if (!pack || pack.started) return;
      pack.started = true;
      setProgress(name);
      var keys = claves(pack.count);
      loadOne(name, 0).then(function () {
        if (name === vista) mostrar();
        var restoClaves = keys.filter(function (i) { return i !== 0; });
        return cola(name, restoClaves);
      }).then(function () {
        pack.pasada = true;
        if (name === "exterior" && !viewerEl.dataset.tPasada) {
          viewerEl.dataset.tPasada = String(Math.round(performance.now()));
          viewerEl.dataset.estado = "pasada";
        }
        if (name === vista) mostrar();
        var rest = [];
        for (var i = 0; i < pack.count; i++) {
          if (keys.indexOf(i) === -1) rest.push(i);
        }
        return cola(name, rest);
      }).then(function () {
        if (name === "exterior") {
          viewerEl.dataset.tCompleto = String(Math.round(performance.now()));
          viewerEl.dataset.estado = "completo";
        }
        if (name === vista) {
          setProgress(name);
          mostrar();
        }
      });
    }

    function puedePrefetch() {
      var red = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!red) return true;
      if (red.saveData) return false;
      return red.effectiveType !== "2g" && red.effectiveType !== "slow-2g";
    }

    function prefetch() {
      if (!puedePrefetch()) return;
      var espera = window.requestIdleCallback || function (fn) { setTimeout(fn, 600); };
      espera(function () {
        ["techo", "interior"].forEach(function (name) {
          if (packs[name] && !packs[name].started) loadOne(name, 0);
        });
      });
    }

    function mover(name, pasos) {
      var count = packs[name].count;
      if (!count || !pasos) return;
      if (name === "interior") {
        interiorIndex = (interiorIndex + pasos) % count;
        if (interiorIndex < 0) interiorIndex += count;
      } else {
        angulo = angulo + pasos / count;
        angulo = angulo - Math.floor(angulo);
      }
      acumulado += Math.abs(pasos);
      if (acumulado >= count) vuelta = true;
      mostrar();
      quizasPulso();
    }

    function pararMomentum() {
      if (momentumId) cancelAnimationFrame(momentumId);
      momentumId = 0;
    }

    function pararAuto() {
      userTookOver = true;
      if (autoTimer) clearTimeout(autoTimer);
      autoTimer = 0;
    }

    function autoStep() {
      if (userTookOver || vista !== "exterior" || transicion) return;
      mover("exterior", 1);
      autoTimer = setTimeout(autoStep, AUTO_MS);
    }

    function tickMomentum() {
      velocity *= MOMENTUM_FRICTION;
      remainder += velocity;
      var step = remainder > 0 ? Math.floor(remainder) : Math.ceil(remainder);
      if (step) {
        remainder -= step;
        mover(vista, step);
      }
      if (Math.abs(velocity) < MOMENTUM_MIN) {
        momentumId = 0;
        velocity = 0;
        remainder = 0;
        return;
      }
      momentumId = requestAnimationFrame(tickMomentum);
    }

    function cerrarPista(gesto) {
      if (hintCerrada) return;
      hintCerrada = true;
      hintEl.hidden = true;
      guardarLocal(KEY_ARRASTRE, "1");
      if (gesto) track("girar", { client: clientId, car: carId });
      quizasPulso();
    }

    function quizasPulso() {
      if (pulsoHecho || !hintCerrada) return;
      if (!vuelta && !pasaron10) return;
      if (!packs.techo && !packs.interior) return;
      pulsoHecho = true;
      guardarLocal(KEY_VISTAS, "1");
      var botones = segmentosEl.querySelectorAll("button");
      for (var i = 0; i < botones.length; i++) {
        if (botones[i].dataset.vista !== "exterior") botones[i].classList.add("pulso");
      }
    }

    function pintarControles() {
      var enInterior = vista === "interior";
      viewerEl.classList.toggle("en-interior", enInterior);
      entrarBtn.hidden = !packs.interior || enInterior;
      salirBtn.hidden = !enInterior;
      var botones = segmentosEl.querySelectorAll("button");
      for (var i = 0; i < botones.length; i++) {
        var on = botones[i].dataset.vista === vista;
        botones[i].setAttribute("aria-selected", on ? "true" : "false");
        botones[i].tabIndex = on ? 0 : -1;
      }
      if (!transicion && packs[vista].loaded < packs[vista].count) setProgress(vista);
      else if (packs[vista].loaded >= packs[vista].count) progressEl.classList.add("done");
    }

    function esperarCuadro(name, listo) {
      var pack = packs[name];
      if (nearest(pack, indiceDe(name)) >= 0) {
        listo();
        return;
      }
      cargar(name);
      setProgress(name);
      var intentos = 0;
      var timer = setInterval(function () {
        intentos += 1;
        if (nearest(pack, indiceDe(name)) >= 0 || intentos > 80) {
          clearInterval(timer);
          listo();
        }
      }, 50);
    }

    function fundido(name, ms) {
      esperarCuadro(name, function () {
        if (!ponerImagen(incomingEl, packs[name], indiceDe(name))) {
          transicion = false;
          vista = name;
          mostrar();
          pintarControles();
          return;
        }
        incomingEl.classList.add("entra");
        if (reduceMotion) frameEl.classList.add("sale");
        setTimeout(function () {
          frameEl.className = "";
          frameEl.style.transform = "";
          ponerImagen(frameEl, packs[name], indiceDe(name));
          shownSrc = frameEl.src;
          incomingEl.classList.remove("entra");
          incomingEl.removeAttribute("src");
          posterEl.hidden = true;
          vista = name;
          transicion = false;
          viewerEl.dataset.vista = vista;
          viewerEl.dataset.indice = String(indiceDe(vista));
          pintarControles();
          if (name === "interior") viewerEl.dataset.interior = "1";
        }, ms + 30);
      });
    }

    function irA(name) {
      if (!packs[name] || name === vista || transicion) return;
      pararAuto();
      pararMomentum();
      var desdeInterior = vista === "interior";
      var haciaInterior = name === "interior";
      if (haciaInterior) {
        interiorIndex = 0;
        transicion = true;
        cargar("interior");
        setProgress("interior");
        if (reduceMotion) {
          fundido("interior", 150);
          return;
        }
        frameEl.classList.add("acercar");
        setTimeout(function () { fundido("interior", 250); }, 250);
        return;
      }
      if (desdeInterior) {
        transicion = true;
        cargar(name);
        fundido(name, reduceMotion ? 150 : 250);
        return;
      }
      vista = name;
      cargar(name);
      if (!mostrar()) setProgress(name);
      pintarControles();
    }

    function armarSegmentos() {
      var nombres = ["exterior", "techo", "interior"].filter(function (name) { return packs[name]; });
      if (nombres.length < 2) {
        segmentosEl.hidden = true;
        return;
      }
      segmentosEl.hidden = false;
      nombres.forEach(function (name, i) {
        var button = document.createElement("button");
        button.type = "button";
        button.dataset.vista = name;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", name === "exterior" ? "true" : "false");
        button.tabIndex = name === "exterior" ? 0 : -1;
        button.innerHTML = ICONOS[name] + "<span>" + ETIQUETAS[name] + "</span>";
        button.addEventListener("click", function () { irA(name); });
        segmentosEl.appendChild(button);
        if (i === 0) button.id = "tab-vista-exterior";
      });
      segmentosEl.addEventListener("keydown", function (event) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
        var botones = [].slice.call(segmentosEl.querySelectorAll("button"));
        var index = botones.indexOf(document.activeElement);
        if (index < 0) return;
        event.preventDefault();
        event.stopPropagation();
        var next = index;
        if (event.key === "ArrowRight") next = (index + 1) % botones.length;
        else if (event.key === "ArrowLeft") next = (index - 1 + botones.length) % botones.length;
        else if (event.key === "Home") next = 0;
        else next = botones.length - 1;
        botones[next].focus();
        irA(botones[next].dataset.vista);
      });
    }

    function esControl(target) {
      return !!(target && target.closest && target.closest("button, a, input, summary"));
    }

    viewerEl.addEventListener("pointerdown", function (event) {
      if (esControl(event.target) || transicion) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      dragging = true;
      axis = "";
      verticalUsado = false;
      dragDistance = 0;
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = event.timeStamp;
      remainder = 0;
      velocity = 0;
      pararMomentum();
      pararAuto();
    });

    viewerEl.addEventListener("pointermove", function (event) {
      if (!dragging) return;
      var dx = event.clientX - lastX;
      var dy = event.clientY - lastY;
      if (!axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        var raton = event.pointerType === "mouse";
        if (!raton && Math.abs(dy) > Math.abs(dx)) {
          axis = "scroll";
          dragging = false;
          return;
        }
        if (raton && Math.abs(dy) > Math.abs(dx)) {
          axis = "views";
          return;
        }
        axis = "spin";
        viewerEl.classList.add("dragging");
        try { viewerEl.setPointerCapture(event.pointerId); } catch (ignore) {}
      }
      if (axis === "scroll") return;
      if (axis === "views") {
        if (verticalUsado || vista === "interior") return;
        if (dy > 64 && packs.techo && vista === "exterior") {
          verticalUsado = true;
          irA("techo");
        } else if (dy < -64 && vista === "techo") {
          verticalUsado = true;
          irA("exterior");
        }
        return;
      }
      var stepX = event.clientX - lastX;
      var dt = Math.max(1, event.timeStamp - lastT);
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = event.timeStamp;
      dragDistance += Math.abs(stepX);
      if (dragDistance > 8) cerrarPista(true);
      remainder += -stepX / PX_PER_FRAME;
      var step = remainder > 0 ? Math.floor(remainder) : Math.ceil(remainder);
      if (step) {
        remainder -= step;
        mover(vista, step);
      }
      velocity = -stepX / PX_PER_FRAME;
      if (dt > 40) velocity *= 16 / dt;
    });

    function endDrag(event) {
      if (!dragging && axis !== "spin") {
        dragging = false;
        viewerEl.classList.remove("dragging");
        return;
      }
      dragging = false;
      viewerEl.classList.remove("dragging");
      try { viewerEl.releasePointerCapture(event.pointerId); } catch (ignore) {}
      if (axis === "spin" && Math.abs(velocity) > MOMENTUM_MIN) {
        pararMomentum();
        momentumId = requestAnimationFrame(tickMomentum);
      }
      axis = "";
    }

    viewerEl.addEventListener("pointerup", endDrag);
    viewerEl.addEventListener("pointercancel", endDrag);

    document.addEventListener("keydown", function (event) {
      if (viewerEl.hidden) return;
      if (event.key === "Escape" && vista === "interior") {
        event.preventDefault();
        irA("exterior");
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (segmentosEl.contains(event.target)) return;
      if (esControl(event.target)) return;
      event.preventDefault();
      pararAuto();
      pararMomentum();
      cerrarPista(true);
      mover(vista, event.key === "ArrowRight" ? -1 : 1);
    });

    entrarBtn.addEventListener("click", function () { irA("interior"); });
    salirBtn.addEventListener("click", function () { irA("exterior"); });
    fullBtn.addEventListener("click", function () {
      var active = document.fullscreenElement || document.webkitFullscreenElement;
      if (active) {
        var exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) exit.call(document);
        return;
      }
      var req = viewerEl.requestFullscreen || viewerEl.webkitRequestFullscreen;
      if (req) req.call(viewerEl);
    });

    posterEl.addEventListener("error", function () {
      posterEl.removeAttribute("src");
      posterEl.hidden = true;
    });

    var exterior = views.exterior;
    if (exterior.poster) {
      if (exterior.posterWidth) posterEl.width = exterior.posterWidth;
      if (exterior.posterHeight) posterEl.height = exterior.posterHeight;
      posterEl.src = String(exterior.poster).indexOf("blob:") === 0 ? exterior.poster : carUrl(exterior.poster);
      posterEl.hidden = false;
    }

    armarSegmentos();
    messageEl.hidden = true;
    viewerEl.hidden = false;
    viewerEl.dataset.estado = "poster";
    viewerEl.dataset.vista = "exterior";
    pintarControles();
    if (!hintCerrada) hintEl.hidden = false;
    mostrarLogo();
    track("abrir", { client: clientId, car: carId });

    cargar("exterior");
    prefetch();
    if (!hintCerrada) setTimeout(cerrarPista, 6000);
    setTimeout(function () {
      pasaron10 = true;
      quizasPulso();
    }, 10000);
    if (autoEnabled) autoTimer = setTimeout(autoStep, 700);
  }

  function pintarFicha(ficha) {
    var precio = textoPrecio(ficha.precio);
    var km = textoKm(ficha.km);
    var extra = [ficha.placa, km].filter(Boolean).join(" · ");
    if (!ficha.title && !extra && !precio) {
      fichaEl.hidden = true;
      return;
    }
    fichaNombre.textContent = ficha.title || "";
    fichaNombre.hidden = !ficha.title;
    fichaCodigo.textContent = extra;
    fichaCodigo.hidden = !extra;
    fichaPrecio.textContent = precio;
    fichaPrecio.hidden = !precio;
    fichaEl.hidden = false;
  }
})();
