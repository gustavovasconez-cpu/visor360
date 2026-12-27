(function () {
  var params = new URLSearchParams(location.search);
  var carId = params.get("car") || "";
  var clientId = params.get("client") || "";
  var statsUrl = typeof STATS_URL === "string" ? STATS_URL : "";
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var autoEnabled = params.get("auto") !== "0" && !reduceMotion;

  var messageEl = document.getElementById("message");
  var viewerEl = document.getElementById("viewer");
  var imgEl = document.getElementById("frame");
  var hintEl = document.getElementById("hint");
  var fullBtn = document.getElementById("full");
  var progressEl = document.getElementById("progress");
  var barEl = document.getElementById("bar");
  var labelEl = document.getElementById("label");

  var PX_PER_FRAME = 14;
  var MOMENTUM_FRICTION = 0.92;
  var MOMENTUM_MIN = 0.02;
  var AUTO_MS = 340;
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
      var payload = JSON.stringify({
        event: event,
        client: data.client,
        car: data.car,
      });
      navigator.sendBeacon(statsUrl, new Blob([payload], { type: "application/json" }));
    } catch (ignore) {}
  }

  function pickSize(sizes) {
    if (!sizes || !sizes.length) return null;
    var sorted = sizes.slice().sort(function (a, b) {
      return a.width - b.width;
    });
    var smallScreen = window.matchMedia("(max-width: 700px)").matches;
    return smallScreen ? sorted[0] : sorted[sorted.length - 1];
  }

  function frameUrl(car, size, index) {
    var name = String(index).padStart(3, "0") + ".webp";
    return "../cars/" + encodeURIComponent(car) + "/" + size.dir + "/" + name;
  }

  function nearestLoaded(loaded, index, count) {
    if (loaded[index]) return index;
    for (var d = 1; d < count; d++) {
      var a = (index + d) % count;
      if (loaded[a]) return a;
      var b = (index - d + count) % count;
      if (loaded[b]) return b;
    }
    return 0;
  }

  fetch("../clients.json", { cache: "no-store" })
    .then(function (res) {
      if (!res.ok) throw new Error("clients.json " + res.status);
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
      if (!carId) {
        showUnavailable();
        return;
      }
      return fetch("../cars/" + encodeURIComponent(carId) + "/manifest.json").then(function (res) {
        if (!res.ok) throw new Error("manifest " + res.status);
        return res.json();
      });
    })
    .then(function (manifest) {
      if (!manifest) return;
      startViewer(manifest);
    })
    .catch(function () {
      showUnavailable();
    });

  function startViewer(manifest) {
    var count = manifest.count;
    var size = pickSize(manifest.sizes);
    if (!count || !size) {
      showUnavailable();
      return;
    }

    var loaded = new Array(count);
    var current = 0;
    var shown = -1;
    var loadedCount = 0;
    var dragging = false;
    var lastX = 0;
    var lastT = 0;
    var remainder = 0;
    var velocity = 0;
    var momentumId = 0;
    var hintHidden = false;
    var dragDistance = 0;
    var userTookOver = false;
    var autoTimer = 0;

    function show(index) {
      current = ((index % count) + count) % count;
      var use = nearestLoaded(loaded, current, count);
      if (use === shown || !loaded[use]) return;
      imgEl.src = loaded[use].src;
      imgEl.dataset.frame = String(use);
      shown = use;
    }

    function setProgress() {
      var pct = Math.round((loadedCount / count) * 100);
      barEl.style.width = pct + "%";
      labelEl.textContent = loadedCount + " / " + count;
      if (loadedCount >= count) {
        progressEl.classList.add("done");
        labelEl.textContent = "";
      }
    }

    function loadOne(index) {
      if (loaded[index]) return Promise.resolve(loaded[index]);
      return new Promise(function (resolve, reject) {
        var image = new Image();
        image.onload = function () {
          if (!loaded[index]) {
            loaded[index] = image;
            loadedCount += 1;
            setProgress();
          }
          resolve(image);
        };
        image.onerror = reject;
        image.src = frameUrl(carId, size, index);
      });
    }

    function loadRest() {
      var order = [];
      for (var i = 1; i < count; i++) order.push(i);
      var cursor = 0;
      var workers = 4;
      function next() {
        if (cursor >= order.length) return Promise.resolve();
        var index = order[cursor++];
        return loadOne(index).then(next, next);
      }
      var jobs = [];
      for (var w = 0; w < workers; w++) jobs.push(next());
      return Promise.all(jobs);
    }

    function hideHint() {
      if (hintHidden) return;
      hintHidden = true;
      hintEl.classList.add("off");
      track("girar", { client: clientId, car: carId });
    }

    function stopMomentum() {
      if (momentumId) {
        cancelAnimationFrame(momentumId);
        momentumId = 0;
      }
    }

    function stopAuto() {
      userTookOver = true;
      if (autoTimer) {
        clearTimeout(autoTimer);
        autoTimer = 0;
      }
    }

    function autoStep() {
      if (userTookOver) return;
      show(current + 1);
      autoTimer = setTimeout(autoStep, AUTO_MS);
    }

    function tickMomentum() {
      velocity *= MOMENTUM_FRICTION;
      remainder += velocity;
      var step = remainder > 0 ? Math.floor(remainder) : Math.ceil(remainder);
      if (step !== 0) {
        remainder -= step;
        show(current + step);
      }
      if (Math.abs(velocity) < MOMENTUM_MIN) {
        momentumId = 0;
        velocity = 0;
        remainder = 0;
        return;
      }
      momentumId = requestAnimationFrame(tickMomentum);
    }

    viewerEl.addEventListener("pointerdown", function (event) {
      if (event.target === fullBtn) return;
      dragging = true;
      dragDistance = 0;
      viewerEl.classList.add("dragging");
      viewerEl.setPointerCapture(event.pointerId);
      lastX = event.clientX;
      lastT = event.timeStamp;
      remainder = 0;
      velocity = 0;
      stopMomentum();
      stopAuto();
    });

    viewerEl.addEventListener("pointermove", function (event) {
      if (!dragging) return;
      var dx = event.clientX - lastX;
      var dt = Math.max(1, event.timeStamp - lastT);
      lastX = event.clientX;
      lastT = event.timeStamp;
      dragDistance += Math.abs(dx);
      if (dragDistance > 8) hideHint();
      remainder += -dx / PX_PER_FRAME;
      var step = remainder > 0 ? Math.floor(remainder) : Math.ceil(remainder);
      if (step !== 0) {
        remainder -= step;
        show(current + step);
      }
      velocity = -dx / PX_PER_FRAME;
      if (dt > 40) velocity *= 16 / dt;
    });

    function endDrag(event) {
      if (!dragging) return;
      dragging = false;
      viewerEl.classList.remove("dragging");
      try {
        viewerEl.releasePointerCapture(event.pointerId);
      } catch (ignore) {}
      if (Math.abs(velocity) > MOMENTUM_MIN) {
        stopMomentum();
        momentumId = requestAnimationFrame(tickMomentum);
      }
    }

    viewerEl.addEventListener("pointerup", endDrag);
    viewerEl.addEventListener("pointercancel", endDrag);
    viewerEl.addEventListener("lostpointercapture", function () {
      dragging = false;
      viewerEl.classList.remove("dragging");
    });

    document.addEventListener("keydown", function (event) {
      if (viewerEl.hidden) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      stopAuto();
      stopMomentum();
      hideHint();
      show(current + (event.key === "ArrowRight" ? -1 : 1));
    });

    fullBtn.addEventListener("pointerdown", function (event) {
      event.stopPropagation();
    });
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

    messageEl.hidden = true;
    viewerEl.hidden = false;
    mostrarLogo();
    setProgress();
    track("abrir", { client: clientId, car: carId });

    loadOne(0)
      .then(function () {
        show(0);
        if (autoEnabled) autoTimer = setTimeout(autoStep, AUTO_MS);
        return loadRest();
      })
      .catch(function () {
        showUnavailable();
      });
  }
})();
