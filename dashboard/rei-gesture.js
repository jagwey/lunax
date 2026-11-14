/* Camera and hand gestures. Frames stay in this browser. Model is the local lite file.
   Camera starts on. Ctrl+Shift+H toggles it. Ctrl+Shift+M hard-mutes camera and mic.
   Open palm OR the wake word "Rei" starts listening. Other gestures do not wait for both. */
(function () {
  "use strict";
  var L = window.ReiGestureLogic;
  if (!L) return;

  var cfg = {
    enabled: true, fps: 20, holdMs: 220, confidence: 0.72,
    sensitivity: 1.25, deadzone: 0.004, fastMode: false, extrapolate: true,
    voiceOnEither: true, voiceEnabled: true, facePresence: false, map: L.DEFAULT_MAP
  };
  var video = null;
  var stream = null;
  var hud = null;
  var timer = null;
  var rafId = 0;
  var lastVideoTime = -1;
  var landmarker = null;
  var loading = false;
  var modelError = "";
  var lastInference = 0;
  var hardMute = false;
  var lastGesture = "none";
  var debouncer = L.createDebouncer(cfg.holdMs);
  var swiper = L.createSwipe(0.18, 700);
  var lastWake = 0;
  var smooth = L.createOneEuro ? L.createOneEuro(1.35, 0.25) : null;
  var dominant = "right";
  try { dominant = localStorage.getItem("rei.hand") || "right"; } catch (e) {}
  var trail = [];
  var prevHandDist = 0;
  var lastPt = null;
  var lastPtTime = 0;
  var vx = 0, vy = 0;
  var missedFrames = 0;
  var fpsFrames = 0, fpsWindowStart = 0;
  var metrics = { targetFps: 60, actualFps: 0, lastLatencyMs: 0, extrapolated: 0 };

  function loadLocalCfg() {
    try {
      var raw = localStorage.getItem("rei.gesture.cfg");
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;
      if (typeof saved.fps === "number") cfg.fps = Math.max(10, Math.min(60, Math.round(saved.fps)));
      if (typeof saved.holdMs === "number") cfg.holdMs = Math.max(100, Math.min(800, Math.round(saved.holdMs)));
      if (typeof saved.confidence === "number") cfg.confidence = Math.max(0.45, Math.min(0.95, saved.confidence));
      if (typeof saved.sensitivity === "number") cfg.sensitivity = Math.max(0.6, Math.min(2.2, saved.sensitivity));
      if (typeof saved.deadzone === "number") cfg.deadzone = Math.max(0, Math.min(0.02, saved.deadzone));
      if (typeof saved.fastMode === "boolean") cfg.fastMode = saved.fastMode;
      if (typeof saved.extrapolate === "boolean") cfg.extrapolate = saved.extrapolate;
      if (typeof saved.enabled === "boolean") cfg.enabled = saved.enabled;
      if (saved.dominant === "left" || saved.dominant === "right") dominant = saved.dominant;
    } catch (e) {}
  }

  function saveLocalCfg() {
    try {
      localStorage.setItem("rei.gesture.cfg", JSON.stringify({
        enabled: cfg.enabled,
        fps: cfg.fps,
        holdMs: cfg.holdMs,
        confidence: cfg.confidence,
        sensitivity: cfg.sensitivity,
        deadzone: cfg.deadzone,
        fastMode: cfg.fastMode,
        extrapolate: cfg.extrapolate,
        dominant: dominant
      }));
      localStorage.setItem("rei.hand", dominant);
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

  function ensureHud() {
    if (hud) return hud;
    hud = document.createElement("div");
    hud.id = "reiHud";
    hud.setAttribute("role", "status");
    hud.innerHTML = '<span class="rei-dot"></span><span class="rei-hud-text"></span><span class="rei-gesture"></span>';
    document.body.appendChild(hud);
    return hud;
  }

  function paint(text, gesture) {
    var el = ensureHud();
    el.classList.toggle("on", !!stream && !hardMute);
    el.classList.toggle("mute", hardMute);
    el.querySelector(".rei-hud-text").textContent = text;
    el.querySelector(".rei-gesture").textContent = gesture || "";
    var bar = el.querySelector(".rei-bar");
    if (!bar) {
      bar = document.createElement("i");
      bar.className = "rei-bar";
      el.appendChild(bar);
    }
    var conf = (typeof gesture === "object" && gesture) ? 0 : (window._reiConf || 0);
    bar.style.width = Math.round(conf * 48) + "px";
  }

  function token() {
    try {
      var saved = sessionStorage.getItem("rei_token");
      if (saved) return Promise.resolve(saved);
      var q = new URLSearchParams(location.search).get("rei_token");
      if (q) { sessionStorage.setItem("rei_token", q); return Promise.resolve(q); }
    } catch (e) {}
    return fetch("/rei/token").then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
      if (j && j.token) {
        try { sessionStorage.setItem("rei_token", j.token); } catch (e) {}
        return j.token;
      }
      return "";
    }).catch(function () { return ""; });
  }

  function post(path, body) {
    return token().then(function (tok) {
      return fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Rei-Token": tok },
        body: JSON.stringify(body || {})
      });
    }).catch(function () {});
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
    var wake = /\brei\b/i.test(raw);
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
        var sm = smooth(pointer.x, pointer.y, now);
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
    if (!name) {
      paint(stream ? label("rei.camera_on", "Camera on", "Kamera açık") : label("rei.camera_off", "Camera off", "Kamera kapalı"), pose.name === "none" ? "" : pose.name);
      return;
    }
    if (name === "open_palm" && L.voiceTrigger({ gesture: "open_palm", wake: (now - lastWake) < 4000 }, cfg)) startVoice();
    var action = L.actionFor(name, cfg.map) || (L.EXTRA && L.EXTRA[name]) || "";
    if (action && action !== "pointer") runAction(action, pointer);
    paint(label("rei.camera_on", "Camera on", "Kamera açık"), name);
    publish({ state: name === "open_palm" ? "listening" : "gesture", gesture: name, pointer: pointer || {} });
  }

  async function loadModel() {
    if (landmarker || loading) return landmarker;
    loading = true;
    try {
      modelError = "";
      var vision = await import("/static/vendor/mediapipe/vision_bundle.mjs");
      var files = await vision.FilesetResolver.forVisionTasks("/static/vendor/mediapipe/wasm");
      landmarker = await vision.HandLandmarker.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: "/static/vendor/mediapipe/hand_landmarker.task",
          delegate: "CPU"
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
    } catch (e) {
      landmarker = null;
      modelError = "El modeli yüklenemedi: " + (e.message || String(e));
      console.warn(modelError);
    }
    loading = false;
    return landmarker;
  }

  function loop() {
    if (!video || video.readyState < 2 || !landmarker) return;
    if (video.currentTime === lastVideoTime) return;

    var t0 = performance.now();
    if (t0 - lastInference < 1000 / cfg.fps) return;
    lastInference = t0;
    lastVideoTime = video.currentTime;
    var result;
    try { result = landmarker.detectForVideo(video, t0); }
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
    if (!hands || !hands.length) {
      consider({ name: "none", confidence: 0, landmarks: null });
      return;
    }
    function pack(hand) { return hand.map(function (p) { return { x: p.x, y: p.y, z: p.z || 0 }; }); }
    var lm = pack(hands[0]);
    var pose = L.classifyHand(lm);
    pose.landmarks = lm;
    if (hands[1]) {
      var otherLm = pack(hands[1]);
      var other = L.classifyHand(otherLm);
      other.x = otherLm[8] ? otherLm[8].x : otherLm[0].x;
      pose.x = lm[8] ? lm[8].x : lm[0].x;
      pose.other = other;
    }
    if (lm[8] && trail.length) pose.dy = lm[8].y - trail[trail.length - 1].y;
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
    if (typeof patch.sensitivity === "number") cfg.sensitivity = Math.max(0.6, Math.min(2.2, patch.sensitivity));
    if (typeof patch.deadzone === "number") cfg.deadzone = Math.max(0, Math.min(0.02, patch.deadzone));
    if (typeof patch.fastMode === "boolean") cfg.fastMode = patch.fastMode;
    if (typeof patch.extrapolate === "boolean") cfg.extrapolate = patch.extrapolate;
    if (typeof patch.enabled === "boolean") cfg.enabled = patch.enabled;
    if (patch.dominant === "left" || patch.dominant === "right") dominant = patch.dominant;
    saveLocalCfg();
    if (stream && !hardMute) startLoop();
    return cfg;
  }

  function boot() {
    fetch("/static/gestures.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        cfg.enabled = j.enabled !== false;
        cfg.fps = j.fps || 20;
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
        if (cfg.enabled) startCamera();
        else paint(label("rei.camera_off", "Camera off", "Kamera kapalı"), "");
      });
  }

  window.ReiGesture = {
    start: function () { clearMute(); return startCamera(); },
    stop: stopCamera,
    mute: hardMuteNow,
    consider: consider,
    setConfig: setConfig,
    getConfig: function () { return Object.assign({}, cfg, { dominant: dominant }); },
    getMetrics: function () { return Object.assign({}, metrics, { running: !!stream && !!landmarker, muted: hardMute, modelError: modelError }); },
    isRunning: function () { return !!stream && !hardMute; },
    config: function () { return cfg; }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
