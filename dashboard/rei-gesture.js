/* Camera and hand gestures. Frames stay in this browser. Model is the local lite file.
   Camera starts on. Ctrl+Shift+H toggles it. Ctrl+Shift+M hard-mutes camera and mic.
   Open palm OR the wake word "Lunax" starts listening. Other gestures do not wait for both. */
(function () {
  "use strict";
  var L = window.ReiGestureLogic;
  if (!L) return;

  function readMigrated(newKey, legacyKey) {
    try {
      var val = localStorage.getItem(newKey);
      if (val !== null) return val;
      var oldVal = localStorage.getItem(legacyKey);
      if (oldVal !== null) {
        localStorage.setItem(newKey, oldVal);
        return oldVal;
      }
    } catch (e) {}
    return null;
  }

  function writeMigrated(newKey, legacyKey, val) {
    try {
      localStorage.setItem(newKey, val);
      localStorage.setItem(legacyKey, val);
    } catch (e) {}
  }

  var cfg = {
    enabled: true, fps: 60, holdMs: 220, clickHoldMs: 260, confidence: 0.72,
    sensitivity: 1.35, deadzone: 0.004, fastMode: true, extrapolate: true,
    twoHandMode: true, osControl: true, osShortcuts: true, voiceOnEither: true, voiceEnabled: true, facePresence: false, map: L.DEFAULT_MAP
  };
  var video = null;
  var streamImg = null;
  var zoomBtn = null;
  var largeMode = readMigrated("lunax.cam.large", "rei.cam.large") === "1";
  var framePollTimer = null;
  var streamFallback = false;
  var streamErrCount = 0;
  var stream = null;
  var nativeMode = false;
  var nativeRunning = false;
  var nativePollTimer = null;
  var nativeBusy = false;
  var lastEventSeq = 0;
  var opticBar = null;
  var hud = null;
  var largeDock = null;
  var cursorEl = null;
  var prevClutch = false;
  var timer = null;
  var rafId = 0;
  var lastVideoTime = -1;
  var landmarker = null;
  var loading = false;
  var modelError = "";
  var lastInference = 0;
  var lastDetectTs = 0;
  var hardMute = false;
  var lastGesture = "none";
  var debouncer = L.createDebouncer(cfg.holdMs);
  var swiper = L.createSwipe(0.22, 420);
  var lastWake = 0;
  var smooth = L.createOneEuro ? L.createOneEuro(1.15, 0.35) : null;
  var prevPinchJs = false;
  var prevMidPinchJs = false;
  var CFG_VERSION = 307;
  var dominant = "right";
  var trail = [];
  var prevHandDist = 0;
  var lastPt = null;
  var lastPtTime = 0;
  var vx = 0, vy = 0;
  var missedFrames = 0;
  var fpsFrames = 0, fpsWindowStart = 0;
  var lastHudSig = "";
  var metrics = {
    native: false, cameraBackend: "", captureFps: 0, inReiWindow: true, osControl: true,
    twoHandMode: true, largeMode: largeMode,
    targetFps: 60, actualFps: 0, lastLatencyMs: 0, extrapolated: 0,
    handCount: 0, rawPose: "none", activePose: "none", rightPose: "none", leftPose: "none",
    clutchActive: false, leftDragging: false, rawConfidence: 0,
    lastAction: "", lastActionAt: 0
  };
  var POSE_TR = {
    open_palm: "Açık Avuç · Dinle",
    fist: "Yumruk",
    clutch: "Sağ Yumruk · Debriyaj (İmleç Durdu)",
    pinch: "Sol OK (Baş+İşaret) · Sol Tık",
    middle_pinch: "Baş+Orta · Sağ Tık",
    left_v: "Sol V İşareti (İşaret+Orta) · Sağ Tık",
    left_fist: "Sol Yumruk · Çift Tık",
    left_drag: "Sol OK Basılı Tut · Sürükle",
    left_ready: "Sol El Hazır (Açık Avuç)",
    left_wait: "Sol El · Hazırlanıyor",
    point: "İşaret · İmleç",
    two: "İki Parmak · Kaydır / Savur",
    thumbs_up: "Başparmak Yukarı · Onayla",
    thumb_down: "Başparmak Aşağı · Sustur",
    swipe_left: "Sola Savur · Önceki Sekme",
    swipe_right: "Sağa Savur · Sonraki Sekme",
    swipe_up: "Yukarı Kaydır",
    swipe_down: "Aşağı Kaydır",
    circle: "Daire"
  };

  function poseLabel(name) {
    if (!name || name === "none") return "";
    return POSE_TR[name] || name;
  }

  function loadLocalCfg() {
    try {
      var raw = readMigrated("lunax.gesture.cfg", "rei.gesture.cfg");
      var savedHand = readMigrated("lunax.hand", "rei.hand");
      if (savedHand === "left" || savedHand === "right") dominant = savedHand;
      if (!raw) {
        dominant = "right";
        saveLocalCfg();
        return;
      }
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;
      if ((saved.cfgVer || 0) < CFG_VERSION) {
        dominant = "right";
        saveLocalCfg();
        return;
      }
      if (typeof saved.fps === "number") cfg.fps = Math.max(10, Math.min(60, Math.round(saved.fps)));
      if (typeof saved.holdMs === "number") cfg.holdMs = Math.max(100, Math.min(800, Math.round(saved.holdMs)));
      if (typeof saved.confidence === "number") cfg.confidence = Math.max(0.45, Math.min(0.95, saved.confidence));
      if (typeof saved.sensitivity === "number") cfg.sensitivity = Math.max(0.6, Math.min(2.2, saved.sensitivity));
      if (typeof saved.deadzone === "number") cfg.deadzone = Math.max(0, Math.min(0.02, saved.deadzone));
      if (typeof saved.fastMode === "boolean") cfg.fastMode = saved.fastMode;
      if (typeof saved.extrapolate === "boolean") cfg.extrapolate = saved.extrapolate;
      if (typeof saved.twoHandMode === "boolean") cfg.twoHandMode = saved.twoHandMode;
      if (typeof saved.clickHoldMs === "number") cfg.clickHoldMs = Math.max(150, Math.min(700, Math.round(saved.clickHoldMs)));
      if (typeof saved.osControl === "boolean") cfg.osControl = saved.osControl;
      if (typeof saved.osShortcuts === "boolean") cfg.osShortcuts = saved.osShortcuts;
      if (typeof saved.enabled === "boolean") cfg.enabled = saved.enabled;
      if (saved.dominant === "left" || saved.dominant === "right") dominant = saved.dominant;
    } catch (e) {}
  }

  function saveLocalCfg() {
    try {
      var payload = JSON.stringify({
        cfgVer: CFG_VERSION,
        enabled: cfg.enabled,
        fps: cfg.fps,
        holdMs: cfg.holdMs,
        clickHoldMs: cfg.clickHoldMs,
        confidence: cfg.confidence,
        sensitivity: cfg.sensitivity,
        deadzone: cfg.deadzone,
        fastMode: cfg.fastMode,
        extrapolate: cfg.extrapolate,
        twoHandMode: cfg.twoHandMode,
        osControl: cfg.osControl,
        osShortcuts: cfg.osShortcuts,
        dominant: dominant
      });
      writeMigrated("lunax.gesture.cfg", "rei.gesture.cfg", payload);
      writeMigrated("lunax.hand", "rei.hand", dominant);
    } catch (e) {}
  }

  function label(key, en, tr) {
    if (window.t) {
      var v = window.t(key);
      if (v && v !== key) return v;
    }
    var lang = (document.documentElement.lang || "").toLowerCase();
    return lang.indexOf("tr") === 0 ? tr : en;
  }

  function ensureOpticBar() {
    if (opticBar) return opticBar;
    opticBar = document.getElementById("reiOpticBar");
    if (!opticBar) {
      opticBar = document.createElement("div");
      opticBar.id = "reiOpticBar";
      document.body.appendChild(opticBar);
    }
    var fh = document.getElementById("reiFaceHud");
    if (fh && fh.parentNode !== opticBar) opticBar.appendChild(fh);
    return opticBar;
  }

  function ensureHud() {
    var bar = ensureOpticBar();
    if (hud) {
      if (hud.parentNode !== bar) bar.insertBefore(hud, bar.firstChild);
      return hud;
    }
    hud = document.createElement("div");
    hud.id = "reiHud";
    hud.setAttribute("role", "status");
    hud.innerHTML = '<span class="rei-dot"></span><span class="rei-hud-text"></span><span class="rei-gesture"></span>';
    bar.insertBefore(hud, bar.firstChild);
    return hud;
  }

  function ensureLargeDock() {
    if (largeDock) return largeDock;
    largeDock = document.createElement("div");
    largeDock.id = "reiLargeDock";
    largeDock.innerHTML =
      '<span class="rei-dock-pill" data-dock="right">SAĞ EL: BEKLEMEDE</span>' +
      '<span class="rei-dock-pill" data-dock="left">SOL EL: HAZIR</span>' +
      '<span class="rei-dock-pill" data-dock="fps">0 FPS</span>' +
      '<button type="button" class="rei-dock-estop">' +
        (window.ic ? window.ic("shield", { size: "13px" }) : "") +
        '<span>E-STOP</span></button>';
    var stopBtn = largeDock.querySelector(".rei-dock-estop");
    if (stopBtn) {
      stopBtn.onclick = function () {
        if (window.ReiSound && window.ReiSound.play) try { window.ReiSound.play("power_down"); } catch (e) {}
        post("/rei/estop", {});
      };
    }
    document.body.appendChild(largeDock);
    return largeDock;
  }

  function updateLargeDock() {
    if (!largeMode) return;
    var dock = ensureLargeDock();
    var rEl = dock.querySelector('[data-dock="right"]');
    var lEl = dock.querySelector('[data-dock="left"]');
    var fEl = dock.querySelector('[data-dock="fps"]');
    if (rEl) {
      rEl.textContent = "SAĞ // " + (poseLabel(metrics.rightPose) || (metrics.handCount > 0 ? "İmleç" : "Beklemede"));
      rEl.classList.toggle("clutch", !!metrics.clutchActive);
    }
    if (lEl) {
      lEl.textContent = "SOL // " + (poseLabel(metrics.leftPose) || (metrics.twoHandMode ? "Eylem Hazır" : "Kapalı"));
    }
    if (fEl) {
      fEl.textContent = (metrics.actualFps || 0) + " FPS · " + (metrics.lastLatencyMs || 0) + "ms";
    }
  }

  function ensureCursor() {
    if (cursorEl) return cursorEl;
    cursorEl = document.createElement("div");
    cursorEl.id = "reiCursor";
    cursorEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(cursorEl);
    return cursorEl;
  }

  function updateCursor(pointer, pinching, clutch) {
    var c = ensureCursor();
    if (!pointer || typeof pointer.x !== "number" || typeof pointer.y !== "number") {
      c.classList.remove("on", "pinch", "clutch");
      return;
    }
    var x = Math.max(0.01, Math.min(0.99, pointer.x)) * window.innerWidth;
    var y = Math.max(0.01, Math.min(0.99, pointer.y)) * window.innerHeight;
    c.style.left = Math.round(x) + "px";
    c.style.top = Math.round(y) + "px";
    c.classList.add("on");
    c.classList.toggle("pinch", !!pinching);
    c.classList.toggle("clutch", !!clutch);
  }

  function paint(text, gesture) {
    var el = ensureHud();
    var isLive = nativeMode ? (nativeRunning && !hardMute) : (!!stream && !hardMute);
    var hasHand = metrics.handCount > 0 && isLive;
    var isClutch = !!metrics.clutchActive && isLive;
    var gText = gesture || "";
    var confPct = Math.round(((typeof gesture === "object" && gesture) ? 0 : (window._reiConf || 0)) * 48);
    var sig = (isLive ? "1" : "0") + "|" + (hardMute ? "1" : "0") + "|" + (hasHand ? "1" : "0") + "|" + (isClutch ? "1" : "0") + "|" + text + "|" + gText + "|" + confPct;
    if (sig === lastHudSig) return;
    lastHudSig = sig;
    el.classList.toggle("on", isLive);
    el.classList.toggle("hand", hasHand);
    el.classList.toggle("clutch", isClutch);
    el.classList.toggle("mute", hardMute);
    el.querySelector(".rei-hud-text").textContent = text;
    el.querySelector(".rei-gesture").textContent = gText;
    var bar = el.querySelector(".rei-bar");
    if (!bar) {
      bar = document.createElement("i");
      bar.className = "rei-bar";
      el.appendChild(bar);
    }
    bar.style.width = confPct + "px";
    updateLargeDock();
  }

  function refreshToken() {
    try { sessionStorage.removeItem("rei_token"); } catch (e) {}
    return fetch("/rei/token", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) {
        if (j && j.token) {
          try { sessionStorage.setItem("rei_token", j.token); } catch (e) {}
          return j.token;
        }
        return "";
      })
      .catch(function () { return ""; });
  }

  function token() {
    try {
      var saved = sessionStorage.getItem("rei_token");
      if (saved) return Promise.resolve(saved);
      var q = new URLSearchParams(location.search).get("rei_token");
      if (q) { sessionStorage.setItem("rei_token", q); return Promise.resolve(q); }
    } catch (e) {}
    return refreshToken();
  }

  function post(path, body) {
    return token().then(function (tok) {
      return fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Rei-Token": tok },
        body: JSON.stringify(body || {})
      }).then(function (r) {
        if (r.status === 401) {
          return refreshToken().then(function (tok2) {
            return fetch(path, {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-Rei-Token": tok2 },
              body: JSON.stringify(body || {})
            });
          });
        }
        return r;
      });
    }).catch(function () {});
  }

  function getJson(path) {
    return token().then(function (tok) {
      return fetch(path, { headers: { "X-Rei-Token": tok }, cache: "no-store" }).then(function (r) {
        if (r.status === 401) {
          return refreshToken().then(function (tok2) {
            return fetch(path, { headers: { "X-Rei-Token": tok2 }, cache: "no-store" });
          });
        }
        return r;
      }).then(function (r) { return r.ok ? r.json() : null; });
    }).catch(function () { return null; });
  }

  function stopFrameFallback() {
    if (framePollTimer) { clearTimeout(framePollTimer); framePollTimer = null; }
  }

  function startFrameFallback() {
    stopFrameFallback();
    if (!nativeMode || !nativeRunning) return;
    var step = function () {
      if (!nativeMode || !nativeRunning || !streamImg) { stopFrameFallback(); return; }
      token().then(function (tok) {
        if (!nativeMode || !nativeRunning || !streamImg) return;
        if (document.visibilityState === "hidden") return;
        streamImg.src = "/rei/vision/frame?rei_token=" + encodeURIComponent(tok || "") + "&t=" + Date.now();
      }).finally(function () {
        if (nativeMode && nativeRunning && streamFallback) {
          framePollTimer = setTimeout(step, 180);
        }
      });
    };
    step();
  }

  function syncZoomUi() {
    document.body.classList.toggle("rei-cam-large", !!largeMode);
    metrics.largeMode = !!largeMode;
    if (largeMode) updateLargeDock();
    if (zoomBtn) {
      var icFn = window.ic;
      var icon = icFn ? icFn(largeMode ? "minimize-2" : "maximize", { size: "13px" }) : "";
      zoomBtn.innerHTML = icon + "<span>" + (largeMode ? "Küçült" : "Büyük Kamera") + "</span>";
      zoomBtn.setAttribute("aria-pressed", largeMode ? "true" : "false");
      zoomBtn.title = largeMode ? "Normal boyuta dön (Esc)" : "Büyük Kamera Modu";
    }
    window.dispatchEvent(new CustomEvent("rei:camera-large", { detail: { large: !!largeMode } }));
  }

  function ensureZoomBtn() {
    if (zoomBtn) return zoomBtn;
    zoomBtn = document.createElement("button");
    zoomBtn.id = "reiCamZoomBtn";
    zoomBtn.type = "button";
    zoomBtn.onclick = function (e) {
      e.stopPropagation();
      setLargeMode(!largeMode);
    };
    document.body.appendChild(zoomBtn);
    syncZoomUi();
    return zoomBtn;
  }

  function setLargeMode(on) {
    largeMode = !!on;
    writeMigrated("lunax.cam.large", "rei.cam.large", largeMode ? "1" : "0");
    syncZoomUi();
    return largeMode;
  }

  function mountStreamImg(tok) {
    if (!streamImg) {
      streamImg = document.createElement("img");
      streamImg.id = "reiCameraStream";
      streamImg.alt = "";
      streamImg.title = "Büyük Kamera Modu için tıklayın";
      streamImg.setAttribute("data-ready", "0");
      streamImg.onclick = function () { setLargeMode(!largeMode); };
      streamImg.onload = function () {
        streamErrCount = 0;
        if (streamImg) streamImg.setAttribute("data-ready", "1");
      };
      streamImg.onerror = function () {
        if (!streamImg) return;
        streamImg.setAttribute("data-ready", "0");
        streamErrCount += 1;
        if (streamErrCount === 1) {
          refreshToken().then(function (fresh) {
            if (streamImg && nativeMode && nativeRunning) {
              var retrySrc = "/rei/vision/stream" + (fresh ? ("?rei_token=" + encodeURIComponent(fresh)) : "");
              streamImg.setAttribute("data-src", retrySrc);
              streamImg.src = retrySrc;
            }
          });
        } else if (!streamFallback) {
          streamFallback = true;
          startFrameFallback();
        }
      };
      document.body.appendChild(streamImg);
    }
    ensureZoomBtn();
    syncZoomUi();
    if (streamFallback) return;
    var nextSrc = "/rei/vision/stream" + (tok ? ("?rei_token=" + encodeURIComponent(tok)) : "");
    if (streamImg.getAttribute("data-src") !== nextSrc) {
      streamImg.setAttribute("data-src", nextSrc);
      streamImg.src = nextSrc;
    }
  }

  function unmountStreamImg() {
    stopFrameFallback();
    streamFallback = false;
    streamErrCount = 0;
    if (zoomBtn) { zoomBtn.remove(); zoomBtn = null; }
    if (!streamImg) return;
    streamImg.onclick = null;
    streamImg.onload = null;
    streamImg.onerror = null;
    streamImg.src = "";
    streamImg.removeAttribute("data-src");
    streamImg.remove();
    streamImg = null;
  }

  function applyNativeStatus(s) {
    if (!s || typeof s !== "object") return;
    nativeRunning = !!s.running && !s.muted;
    hardMute = !!s.muted;
    modelError = s.model_error || "";
    metrics.native = true;
    metrics.cameraBackend = s.camera_backend || "";
    metrics.captureFps = Math.round(s.capture_fps || 0);
    metrics.inReiWindow = s.in_rei_window !== false;
    metrics.osControl = !!s.os_control;
    metrics.osShortcuts = s.os_shortcuts !== false;
    metrics.twoHandMode = s.two_hand_mode !== false;
    metrics.largeMode = !!largeMode;
    metrics.targetFps = s.target_fps || cfg.fps;
    metrics.actualFps = Math.round(s.actual_fps || 0);
    metrics.lastLatencyMs = Math.round(s.hand_latency_ms || 0);
    metrics.extrapolated = s.extrapolated || 0;
    metrics.handCount = s.hand_count || 0;
    metrics.rawPose = s.raw_pose || "none";
    metrics.activePose = s.active_pose || "none";
    metrics.rightPose = s.right_pose || "none";
    metrics.leftPose = s.left_pose || "none";
    metrics.clutchActive = !!s.clutch_active;
    metrics.leftDragging = !!s.left_dragging;
    metrics.rawConfidence = s.raw_confidence || 0;
    metrics.lastAction = s.last_action || metrics.lastAction;
    metrics.lastActionAt = s.last_action_at || metrics.lastActionAt;
    window._reiConf = (metrics.rawConfidence || 0) / 100;

    if (nativeRunning) {
      token().then(function (tok) { if (nativeMode && nativeRunning) mountStreamImg(tok); });
    } else {
      unmountStreamImg();
    }

    if (Array.isArray(s.events)) {
      s.events.forEach(function (ev) {
        if (!ev || ev.seq <= lastEventSeq) return;
        lastEventSeq = ev.seq;
        if (ev.action === "wake") startVoice();
        else if (ev.in_rei && (ev.action === "panel_prev" || ev.action === "panel_next" || ev.action === "confirm" || ev.action === "cancel")) {
          runAction(ev.action, ev.pointer);
        } else if (ev.action === "privacy_mute") {
          var btn = document.getElementById("voiceBtn");
          if (btn && (btn.classList.contains("handsfree") || btn.classList.contains("in-call"))) btn.click();
        }
      });
    }
    if (typeof s.event_seq === "number" && s.event_seq > lastEventSeq) lastEventSeq = s.event_seq;

    var osInputBlocked = !!s.os_input_blocked;
    var osInputError = s.os_input_error || 0;
    metrics.osInputBlocked = osInputBlocked;
    metrics.osInputError = osInputError;

    if (s.pointer && nativeRunning && ((metrics.inReiWindow && !metrics.osControl) || osInputBlocked)) {
      updateCursor(s.pointer, metrics.rawPose === "pinch" || metrics.leftDragging, metrics.clutchActive);
    } else {
      updateCursor(null, false, false);
    }
    if (metrics.clutchActive && !prevClutch && window.ReiSound && window.ReiSound.play) {
      try { window.ReiSound.play("clutch_lock"); } catch (e) {}
    }
    prevClutch = !!metrics.clutchActive;
    updateLargeDock();

    if (hardMute) {
      paint(label("rei.muted", "Muted", "Sessiz"), "");
    } else if (nativeRunning) {
      var blockedMsg = osInputBlocked
        ? ("Windows fare engelli" + (osInputError ? (" (hata " + osInputError + ")") : "") + " — Lunax'ı Masaüstünden açın")
        : "";
      var hudPose = blockedMsg || poseLabel(metrics.rawPose) || (metrics.handCount > 0 ? "El algılandı" : "");
      paint(label("rei.camera_on", "Camera on", "Kamera açık"), hudPose || modelError);
    } else {
      paint(label("rei.camera_off", "Camera off", "Kamera kapalı"), modelError);
    }
    window.dispatchEvent(new CustomEvent("rei:vision-status", { detail: s }));
  }

  function pollNativeOnce() {
    if (nativeBusy) return Promise.resolve(null);
    nativeBusy = true;
    return getJson("/rei/vision/status?since=" + encodeURIComponent(lastEventSeq))
      .then(function (s) {
        if (s && s.native) applyNativeStatus(s);
        return s;
      })
      .finally(function () { nativeBusy = false; });
  }

  function startNativePolling() {
    if (nativePollTimer) clearTimeout(nativePollTimer);
    var step = function () {
      if (!nativeMode) return;
      var delay = document.visibilityState === "hidden" ? 800 : 120;
      pollNativeOnce().finally(function () {
        if (nativeMode) nativePollTimer = setTimeout(step, delay);
      });
    };
    nativePollTimer = setTimeout(step, 80);
  }

  function publish(extra) {
    post("/rei/state", extra || {});
  }

  function stopTracks() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    if (video) video.srcObject = null;
  }

  function stopLoop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  function startLoop() {
    stopLoop();
    metrics.targetFps = cfg.fps;
    fpsFrames = 0;
    fpsWindowStart = performance.now();
    if (cfg.fps >= 45 || cfg.fastMode) {
      var step = function () {
        if (!stream || hardMute) { rafId = 0; return; }
        loop();
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    } else {
      timer = setInterval(loop, Math.round(1000 / Math.max(5, cfg.fps)));
    }
  }

  function hardMuteNow() {
    hardMute = true;
    stopTracks();
    stopLoop();
    var btn = document.getElementById("voiceBtn");
    if (btn && (btn.classList.contains("handsfree") || btn.classList.contains("in-call"))) btn.click();
    paint(label("rei.muted", "Muted", "Sessiz"), "");
    publish({ state: "idle", gesture: "privacy_mute", privacy: { camera: false, mic: false, hard_mute: true } });
    post("/rei/privacy/mute", {});
  }

  function clearMute() {
    hardMute = false;
    publish({ privacy: { hard_mute: false } });
  }

  function cycle(dir) {
    var buttons = Array.prototype.slice.call(document.querySelectorAll(".rail-item[data-page]"));
    if (!buttons.length) return;
    var ids = buttons.map(function (b) { return b.getAttribute("data-page"); });
    var active = document.querySelector(".rail-item.active");
    var cur = active ? active.getAttribute("data-page") : ids[0];
    var i = ids.indexOf(cur);
    if (i < 0) i = 0;
    var next = ids[(i + dir + ids.length) % ids.length];
    if (window.ReiNav && window.ReiNav.go) window.ReiNav.go(next);
    else {
      var btn = buttons.filter(function (b) { return b.getAttribute("data-page") === next; })[0];
      if (btn) btn.click();
    }
  }

  function runAction(action, pointer) {
    if (window.ReiFace && window.ReiFace.allows && !window.ReiFace.allows()) return;
    var t0 = Date.now();
    if (action === "wake") startVoice();
    else if (action === "cancel") {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    } else if (action === "click" && pointer) {
      var el = document.elementFromPoint(pointer.x * window.innerWidth, pointer.y * window.innerHeight);
      if (el && el.click) el.click();
    } else if (action === "panel_prev") cycle(-1);
    else if (action === "panel_next") cycle(1);
    else if (action === "confirm") {
      var ok = document.querySelector("[data-rei-confirm], .modal .gcard-btn, button[type=submit]");
      if (ok && ok.click) ok.click();
      window.dispatchEvent(new CustomEvent("rei:confirm"));
    } else if (action === "privacy_mute") hardMuteNow();
    var ms = Date.now() - t0;
    var judged = L.judgeLatency(ms);
    post("/rei/metrics", judged);
  }

  function startVoice() {
    if (window.ReiFace && window.ReiFace.allows && !window.ReiFace.allows()) return;
    var btn = document.getElementById("voiceBtn");
    if (btn && !btn.classList.contains("handsfree") && !btn.classList.contains("in-call")) btn.click();
    publish({ state: "listening", privacy: { mic: true, camera: !!stream, hard_mute: false } });
  }

  function onHeard(text) {
    var raw = String(text || "");
    var wake = /\b(?:lunax|lunaks|luneks|lüneks|lunex|luniks|lunaz|luna\s*x|luna\s*ks)\b/i.test(raw);
    if (wake) lastWake = Date.now();
    if (L.estop(raw, lastGesture)) {
      post("/rei/estop", {});
      post("/rei/wake", { text: raw, gesture: "fist" });
      return;
    }
    if (L.voiceTrigger({ gesture: lastGesture, wake: wake }, cfg)) startVoice();
    post("/rei/wake", { text: raw, gesture: lastGesture });
  }

  window.addEventListener("rei:heard", function (e) { onHeard(e.detail); });
  window.addEventListener("rei:transcript", function (e) { onHeard(e.detail); });

  function consider(sample) {
    if (hardMute || !cfg.enabled) return;
    if (sample && sample.landmarks) {
      if (!metrics.handCount) metrics.handCount = 1;
      metrics.rawPose = sample.name || "none";
      metrics.rawConfidence = Math.round((sample.confidence || 0) * 100);
    } else if (sample && !sample.landmarks) {
      metrics.handCount = 0;
      metrics.rawPose = "none";
      metrics.rawConfidence = 0;
    }
    var pose = sample;
    if (pose.confidence < cfg.confidence) pose = { name: "none", confidence: 0 };
    lastGesture = pose.name;
    window._reiConf = pose.confidence || 0;
    var now = Date.now();
    var pointer = null;
    if (sample.landmarks) {
      missedFrames = 0;
      pointer = L.pointerFromHand ? L.pointerFromHand(sample.landmarks, true, dominant) : L.pointerFrom(sample.landmarks, true);
      if (pointer && smooth) {
        var sx0 = Math.max(0, Math.min(1, 0.5 + (pointer.x - 0.5) * (cfg.sensitivity || 1.35)));
        var sy0 = Math.max(0, Math.min(1, 0.5 + (pointer.y - 0.5) * (cfg.sensitivity || 1.35)));
        var sm = smooth(sx0, sy0, now);
        var stepped = L.cursorStep ? L.cursorStep(sm.x, sm.y, lastPt ? lastPt.x : null, lastPt ? lastPt.y : null, cfg.deadzone, cfg.sensitivity) : { x: sm.x, y: sm.y };
        var gain = L.cursorGain ? L.cursorGain(sm.speed, cfg.sensitivity) : 1;
        if (lastPt && lastPtTime) {
          var dtS = Math.max(0.008, (now - lastPtTime) / 1000);
          vx = (stepped.x - lastPt.x) / dtS;
          vy = (stepped.y - lastPt.y) / dtS;
        }
        lastPt = { x: stepped.x, y: stepped.y };
        lastPtTime = now;
        pointer = { x: stepped.x, y: stepped.y, gain: gain };
      }
      trail.push({ x: pointer ? pointer.x : 0, y: pointer ? pointer.y : 0 });
      if (trail.length > 16) trail.shift();
    } else {
      missedFrames += 1;
      if (cfg.extrapolate && lastPt && missedFrames <= 2 && Math.hypot(vx, vy) > 0.35 && L.predictPoint) {
        var dtMiss = Math.min(0.05, Math.max(0.008, (now - lastPtTime) / 1000));
        var pred = L.predictPoint(lastPt, vx, vy, dtMiss, 0.82);
        if (pred) {
          lastPt = pred;
          lastPtTime = now;
          metrics.extrapolated += 1;
          pointer = { x: pred.x, y: pred.y, gain: L.cursorGain ? L.cursorGain(Math.hypot(vx, vy), cfg.sensitivity) : 1, predicted: true };
          publish({ state: "gesture", gesture: lastGesture === "two" ? "two" : "point", pointer: pointer, privacy: { camera: true, mic: true, hard_mute: false } });
        }
      }
    }
    var swipe = swiper(pose.name, pointer ? pointer.x : 0, now);
    if (pose.name === "two" && pointer) {
      var vertical = L.createSwipe ? null : null;
      if (sample.dy && Math.abs(sample.dy) > 0.18) swipe = sample.dy < 0 ? "swipe_up" : "swipe_down";
    }
    if (L.circleTurns && L.circleTurns(trail) > 0.02) swipe = swipe || "circle";
    if (sample.other && L.twoHand) {
      var pair = L.twoHand(pose, sample.other, prevHandDist);
      prevHandDist = pair.dist;
      if (pair.name && pair.name !== "two_pinch") swipe = pair.name;
    }
    var debounced = debouncer(pose.name, now);
    var name = swipe || (debounced.fire ? pose.name : "");
    if (pose.name === "point" || pose.name === "two") {
      publish({ state: "gesture", gesture: pose.name, pointer: pointer || {}, privacy: { camera: true, mic: true, hard_mute: false } });
    }
    if (pointer && (pose.name === "point" || pose.name === "two" || pose.name === "pinch" || pose.name === "open_palm")) {
      updateCursor(pointer, pose.name === "pinch");
    } else if (!sample.landmarks) {
      updateCursor(null, false);
    }
    if (!name) {
      var hudPose = pose.name !== "none" ? poseLabel(pose.name) : (metrics.handCount > 0 ? "El algılandı" : "");
      paint(stream ? label("rei.camera_on", "Camera on", "Kamera açık") : label("rei.camera_off", "Camera off", "Kamera kapalı"), hudPose);
      return;
    }
    if (name === "open_palm" && L.voiceTrigger({ gesture: "open_palm", wake: (now - lastWake) < 4000 }, cfg)) startVoice();
    var action = L.actionFor(name, cfg.map) || (L.EXTRA && L.EXTRA[name]) || "";
    if (action && action !== "pointer") {
      if ((action === "confirm" || action === "panel_prev" || action === "panel_next") && cfg.osShortcuts === false) {
        action = "";
      }
      if (action) {
        metrics.lastAction = name;
        metrics.lastActionAt = now;
        runAction(action, pointer);
      }
    }
    paint(label("rei.camera_on", "Camera on", "Kamera açık"), poseLabel(name));
    publish({ state: name === "open_palm" ? "listening" : "gesture", gesture: name, pointer: pointer || {} });
  }

  function loadModelOnce() {
    return import("/static/vendor/mediapipe/vision_bundle.mjs?v=4").then(function (vision) {
      return vision.FilesetResolver.forVisionTasks("/static/vendor/mediapipe/wasm").then(function (files) {
        return vision.HandLandmarker.createFromOptions(files, {
          baseOptions: {
            modelAssetPath: "/static/vendor/mediapipe/hand_landmarker.task",
            delegate: "CPU"
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.50
        });
      });
    });
  }

  var loadPromise = null;
  async function loadModel() {
    if (landmarker) return landmarker;
    if (loadPromise) return loadPromise;
    loading = true;
    modelError = "";
    paint(stream ? label("rei.camera_on", "Camera on", "Kamera açık") : label("rei.camera_off", "Camera off", "Kamera kapalı"), "model yükleniyor...");
    var prev = window._reiMediaPipeQueue || Promise.resolve();
    var job = prev.catch(function () {}).then(async function () {
      try {
        try {
          landmarker = await loadModelOnce();
        } catch (firstErr) {
          await new Promise(function (res) { setTimeout(res, 400); });
          landmarker = await loadModelOnce();
        }
        modelError = "";
        paint(stream ? label("rei.camera_on", "Camera on", "Kamera açık") : label("rei.camera_off", "Camera off", "Kamera kapalı"), "lite " + cfg.fps + "fps");
      } catch (e) {
        landmarker = null;
        modelError = "El modeli yüklenemedi: " + (e && e.message ? e.message : String(e));
        paint(stream ? label("rei.camera_on", "Camera on", "Kamera açık") : label("rei.camera_off", "Camera off", "Kamera kapalı"), modelError);
        console.warn(modelError);
      }
      loading = false;
      loadPromise = null;
      return landmarker;
    });
    window._reiMediaPipeQueue = job;
    loadPromise = job;
    return job;
  }

  function loop() {
    if (!video || video.readyState < 2 || !landmarker) return;
    if (video.currentTime === lastVideoTime) return;

    var t0 = performance.now();
    if (t0 - lastInference < 1000 / cfg.fps) return;
    lastInference = t0;
    lastVideoTime = video.currentTime;
    var detectTs = Math.max(lastDetectTs + 1, Math.floor(t0));
    lastDetectTs = detectTs;
    var result;
    try { result = landmarker.detectForVideo(video, detectTs); }
    catch (e) { paint("El algılama hatası", e.message || String(e)); return; }
    metrics.lastLatencyMs = Math.round(performance.now() - t0);
    fpsFrames += 1;
    var elapsed = performance.now() - fpsWindowStart;
    if (elapsed >= 1000) {
      metrics.actualFps = Math.round((fpsFrames * 1000) / elapsed);
      fpsFrames = 0;
      fpsWindowStart = performance.now();
    }
    var hands = result && result.landmarks;
    metrics.handCount = hands ? hands.length : 0;
    if (!hands || !hands.length) {
      metrics.rawPose = "none";
      metrics.activePose = "none";
      metrics.rawConfidence = 0;
      consider({ name: "none", confidence: 0, landmarks: null });
      return;
    }
    function pack(hand) { return hand.map(function (p) { return { x: p.x, y: p.y, z: p.z || 0 }; }); }
    var rawHands = hands.map(pack);
    var rawHanded = (result && result.handedness ? result.handedness : []).map(function (cats) {
      return (cats && cats[0] && (cats[0].categoryName || cats[0].displayName)) || "";
    });
    var picked = L.pickHands ? L.pickHands(rawHands, rawHanded, dominant, false, cfg.twoHandMode !== false) : { pointer: rawHands[0], action: rawHands[1] || null };
    if (!picked.pointer) {
      var soleAct = picked.action;
      var actRes = (soleAct && L.classifyActionHand) ? L.classifyActionHand(soleAct) : { name: "none" };
      var actTag = actRes.name === "vsign" ? "left_v" : (actRes.name === "fist" ? "left_fist" : (actRes.name === "open" ? "left_ready" : actRes.name));
      metrics.rightPose = dominant === "left" ? actTag : "none";
      metrics.leftPose = dominant === "left" ? "none" : actTag;
      metrics.rawPose = actTag;
      metrics.activePose = actTag;
      metrics.rawConfidence = soleAct ? 88 : 0;
      consider({ name: "none", confidence: 0, landmarks: null });
      return;
    }
    var lm = picked.pointer;
    var pose = L.classifyHand(lm, { prevPinch: prevPinchJs, prevMiddlePinch: prevMidPinchJs });
    prevPinchJs = pose.name === "pinch";
    prevMidPinchJs = pose.name === "middle_pinch";
    metrics.rawPose = pose.name || "none";
    metrics.rawConfidence = Math.round((pose.confidence || 0) * 100);
    var actCls = picked.action && (L.classifyActionHand ? L.classifyActionHand(picked.action) : L.classifyHand(picked.action));
    var actLabel = actCls ? (actCls.name === "vsign" ? "left_v" : (actCls.name === "fist" ? "left_fist" : (actCls.name === "open" ? "left_ready" : actCls.name))) : "none";
    if (dominant === "left") {
      metrics.leftPose = metrics.rawPose;
      metrics.rightPose = actLabel;
    } else {
      metrics.rightPose = metrics.rawPose;
      metrics.leftPose = actLabel;
    }
    pose.landmarks = lm;
    if (picked.action && picked.pointer) {
      var otherLm = picked.action;
      var other = L.classifyHand(otherLm);
      other.x = otherLm[8] ? otherLm[8].x : otherLm[0].x;
      pose.x = lm[8] ? lm[8].x : lm[0].x;
      pose.other = other;
    }
    if (lm[8] && trail.length) pose.dy = lm[8].y - trail[trail.length - 1].y;
    metrics.activePose = pose.confidence >= cfg.confidence ? pose.name : "none";
    consider(pose);
  }

  function startCamera() {
    if (hardMute) return Promise.resolve();
    if (stream) return loadModel().then(function () { startLoop(); });
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      paint(label("rei.camera_off", "Camera off", "Kamera kapalı"), "no-camera");
      return Promise.resolve();
    }
    var desiredFps = cfg.fps >= 45 ? 60 : 30;
    var constraints = {
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: desiredFps, min: 24 },
        facingMode: "user"
      },
      audio: false
    };
    return navigator.mediaDevices.getUserMedia(constraints)
      .catch(function () {
        return navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
      })
      .then(function (s) {
        stream = s;
        if (!video) {
          video = document.createElement("video");
          video.id = "reiCamera";
          video.setAttribute("playsinline", "");
          video.muted = true;
          document.body.appendChild(video);
        }
        video.srcObject = s;
        return video.play();
      })
      .then(function () { return loadModel(); })
      .then(function () {
        paint(label("rei.camera_on", "Camera on", "Kamera açık"), landmarker ? ("lite " + cfg.fps + "fps") : modelError);
        publish({ privacy: { camera: true, hard_mute: false } });
        startLoop();
      })
      .catch(function () {
        paint(label("rei.camera_off", "Camera off", "Kamera kapalı"), "denied");
      });
  }

  function stopCamera() {
    stopLoop();
    stopTracks();
    paint(label("rei.camera_off", "Camera off", "Kamera kapalı"), "");
    publish({ privacy: { camera: false } });
  }

  document.addEventListener("keydown", function (e) {
    if (!e.ctrlKey || !e.shiftKey) return;
    var key = (e.key || "").toLowerCase();
    if (key === "m") { e.preventDefault(); if (hardMute) { clearMute(); startCamera(); } else hardMuteNow(); }
    if (key === "h") { e.preventDefault(); if (stream) stopCamera(); else { clearMute(); startCamera(); } }
  });

  function setConfig(patch) {
    if (!patch || typeof patch !== "object") return cfg;
    if (typeof patch.fps === "number") cfg.fps = Math.max(10, Math.min(60, Math.round(patch.fps)));
    if (typeof patch.holdMs === "number") {
      cfg.holdMs = Math.max(100, Math.min(800, Math.round(patch.holdMs)));
      debouncer = L.createDebouncer(cfg.holdMs);
    }
    if (typeof patch.confidence === "number") cfg.confidence = Math.max(0.45, Math.min(0.95, patch.confidence));
    if (typeof patch.clickHoldMs === "number") cfg.clickHoldMs = Math.max(150, Math.min(700, Math.round(patch.clickHoldMs)));
    if (typeof patch.sensitivity === "number") cfg.sensitivity = Math.max(0.6, Math.min(2.2, patch.sensitivity));
    if (typeof patch.deadzone === "number") cfg.deadzone = Math.max(0, Math.min(0.02, patch.deadzone));
    if (typeof patch.fastMode === "boolean") cfg.fastMode = patch.fastMode;
    if (typeof patch.extrapolate === "boolean") cfg.extrapolate = patch.extrapolate;
    if (typeof patch.twoHandMode === "boolean") cfg.twoHandMode = patch.twoHandMode;
    if (typeof patch.osControl === "boolean") cfg.osControl = patch.osControl;
    if (typeof patch.osShortcuts === "boolean") cfg.osShortcuts = patch.osShortcuts;
    if (typeof patch.enabled === "boolean") cfg.enabled = patch.enabled;
    if (patch.dominant === "left" || patch.dominant === "right") dominant = patch.dominant;
    saveLocalCfg();
    if (nativeMode) {
      post("/rei/vision/config", {
        fps: cfg.fps,
        hold_ms: cfg.holdMs,
        click_hold_ms: cfg.clickHoldMs,
        confidence: cfg.confidence,
        sensitivity: cfg.sensitivity,
        deadzone: cfg.deadzone,
        extrapolate: cfg.extrapolate,
        two_hand_mode: cfg.twoHandMode,
        os_control: cfg.osControl,
        os_shortcuts: cfg.osShortcuts,
        dominant: dominant
      }).then(function (r) { return r && r.json ? r.json() : null; }).then(function (s) { if (s && s.native) applyNativeStatus(s); });
      return cfg;
    }
    if (stream && !hardMute) startLoop();
    return cfg;
  }

  function boot() {
    fetch("/static/gestures.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        cfg.enabled = j.enabled !== false;
        cfg.fps = j.fps || 60;
        cfg.holdMs = j.holdMs || 220;
        cfg.confidence = j.confidence || 0.72;
        cfg.voiceOnEither = j.voiceOnEither !== false;
        cfg.facePresence = !!j.facePresence;
        if (j.gestures) cfg.map = j.gestures;
        loadLocalCfg();
        debouncer = L.createDebouncer(cfg.holdMs);
      })
      .catch(function () { loadLocalCfg(); })
      .then(function () {
        return getJson("/rei/vision/status");
      })
      .then(function (s) {
        if (s && s.native_available) {
          nativeMode = true;
          stopLoop();
          stopTracks();
          applyNativeStatus(s);
          startNativePolling();
          if (cfg.enabled && !s.running && !s.muted) {
            post("/rei/vision/start", {}).then(function () { pollNativeOnce(); });
          } else if (
            cfg.osControl !== s.os_control ||
            cfg.osShortcuts !== (s.os_shortcuts !== false) ||
            cfg.twoHandMode !== s.two_hand_mode ||
            cfg.sensitivity !== (s.config && s.config.sensitivity) ||
            dominant !== ((s.config && s.config.dominant) || "right")
          ) {
            setConfig({});
          }
          return;
        }
        if (cfg.enabled) startCamera();
        else paint(label("rei.camera_off", "Camera off", "Kamera kapalı"), "");
      });
  }

  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && largeMode) setLargeMode(false);
  });

  window.ReiGesture = {
    start: function () {
      clearMute();
      if (nativeMode) return post("/rei/vision/start", {}).then(function () { return pollNativeOnce(); });
      return startCamera();
    },
    stop: function () {
      updateCursor(null, false); metrics.handCount = 0; metrics.rawPose = "none"; metrics.rightPose = "none"; metrics.leftPose = "none"; metrics.clutchActive = false;
      if (nativeMode) { unmountStreamImg(); return post("/rei/vision/stop", {}).then(function () { return pollNativeOnce(); }); }
      stopCamera();
    },
    mute: function () {
      updateCursor(null, false); metrics.handCount = 0; metrics.rawPose = "none"; metrics.rightPose = "none"; metrics.leftPose = "none"; metrics.clutchActive = false;
      if (nativeMode) { unmountStreamImg(); return post("/rei/vision/mute", {}).then(function () { return pollNativeOnce(); }); }
      hardMuteNow();
    },
    reloadModel: function () {
      if (nativeMode) return post("/rei/vision/stop", {}).then(function () { return post("/rei/vision/start", {}); }).then(function () { return pollNativeOnce(); });
      landmarker = null;
      loading = false;
      loadPromise = null;
      return loadModel().then(function () { startLoop(); return landmarker; });
    },
    setLargeMode: setLargeMode,
    isLargeMode: function () { return !!largeMode; },
    streamUrl: function () {
      return token().then(function (tok) {
        return "/rei/vision/stream" + (tok ? ("?rei_token=" + encodeURIComponent(tok)) : "");
      });
    },
    poseLabel: poseLabel,
    consider: consider,
    setConfig: setConfig,
    getConfig: function () { return Object.assign({}, cfg, { dominant: dominant, largeMode: !!largeMode }); },
    getMetrics: function () { return Object.assign({}, metrics, { running: nativeMode ? (nativeRunning && !hardMute) : (!!stream && !!landmarker), muted: hardMute, modelError: modelError, largeMode: !!largeMode }); },
    isRunning: function () { return nativeMode ? (nativeRunning && !hardMute) : (!!stream && !hardMute); },
    config: function () { return cfg; }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
