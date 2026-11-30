(function () {
  const params = new URLSearchParams(location.search);
  const carId = params.get("car") || "";
  const clientId = params.get("client") || "";

  const messageEl = document.getElementById("message");
  const viewerEl = document.getElementById("viewer");
  const imgEl = document.getElementById("frame");
  const hintEl = document.getElementById("hint");
  const progressEl = document.getElementById("progress");
  const barEl = document.getElementById("bar");
  const labelEl = document.getElementById("label");

  const PX_PER_FRAME = 14;
  const MOMENTUM_FRICTION = 0.92;
  const MOMENTUM_MIN = 0.02;

  function showUnavailable() {
    messageEl.hidden = false;
    viewerEl.hidden = true;
  }

  function pickSize(sizes) {
    if (!sizes || !sizes.length) return null;
    const sorted = sizes.slice().sort((a, b) => a.width - b.width);
    const smallScreen = window.matchMedia("(max-width: 700px)").matches;
    return smallScreen ? sorted[0] : sorted[sorted.length - 1];
  }

  function frameUrl(car, size, index) {
    const name = String(index).padStart(3, "0") + ".webp";
    return "../cars/" + encodeURIComponent(car) + "/" + size.dir + "/" + name;
  }

  function nearestLoaded(loaded, index, count) {
    if (loaded[index]) return index;
    for (let d = 1; d < count; d++) {
      const a = (index + d) % count;
      if (loaded[a]) return a;
      const b = (index - d + count) % count;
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
      const client = clients[clientId];
      if (!client || !client.active) {
        showUnavailable();
        return;
      }
      if (!carId) {
        showUnavailable();
        return;
      }
      return fetch("../cars/" + encodeURIComponent(carId) + "/manifest.json").then(
        function (res) {
          if (!res.ok) throw new Error("manifest " + res.status);
          return res.json();
        }
      );
    })
    .then(function (manifest) {
      if (!manifest) return;
      startViewer(manifest);
    })
    .catch(function () {
      showUnavailable();
    });

  function startViewer(manifest) {
    const count = manifest.count;
    const size = pickSize(manifest.sizes);
    if (!count || !size) {
      showUnavailable();
      return;
    }

    const loaded = new Array(count);
    let current = 0;
    let shown = -1;
    let loadedCount = 0;
    let dragging = false;
    let lastX = 0;
    let lastT = 0;
    let remainder = 0;
    let velocity = 0;
    let momentumId = 0;
    let hintHidden = false;

    function show(index) {
      current = ((index % count) + count) % count;
      const use = nearestLoaded(loaded, current, count);
      if (use === shown || !loaded[use]) return;
      imgEl.src = loaded[use].src;
      imgEl.dataset.frame = String(use);
      shown = use;
    }

    function setProgress() {
      const pct = Math.round((loadedCount / count) * 100);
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
        const image = new Image();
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
      const order = [];
      for (let i = 1; i < count; i++) order.push(i);
      let cursor = 0;
      const workers = 4;
      function next() {
        if (cursor >= order.length) return Promise.resolve();
        const index = order[cursor++];
        return loadOne(index).then(next, next);
      }
      const jobs = [];
      for (let w = 0; w < workers; w++) jobs.push(next());
      return Promise.all(jobs);
    }

    function hideHint() {
      if (hintHidden) return;
      hintHidden = true;
      hintEl.classList.add("off");
    }

    function stopMomentum() {
      if (momentumId) {
        cancelAnimationFrame(momentumId);
        momentumId = 0;
      }
    }

    function tickMomentum(now) {
      velocity *= MOMENTUM_FRICTION;
      remainder += velocity;
      const step = remainder > 0 ? Math.floor(remainder) : Math.ceil(remainder);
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
      dragging = true;
      viewerEl.classList.add("dragging");
      viewerEl.setPointerCapture(event.pointerId);
      lastX = event.clientX;
      lastT = event.timeStamp;
      remainder = 0;
      velocity = 0;
      stopMomentum();
      hideHint();
    });

    viewerEl.addEventListener("pointermove", function (event) {
      if (!dragging) return;
      const dx = event.clientX - lastX;
      const dt = Math.max(1, event.timeStamp - lastT);
      lastX = event.clientX;
      lastT = event.timeStamp;
      remainder += -dx / PX_PER_FRAME;
      const step = remainder > 0 ? Math.floor(remainder) : Math.ceil(remainder);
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

    messageEl.hidden = true;
    viewerEl.hidden = false;
    setProgress();

    loadOne(0).then(function () {
      show(0);
      return loadRest();
    }).catch(function () {
      showUnavailable();
    });
  }
})();
