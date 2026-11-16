/* Owner face enrollment and 2 fps recognition. Frames are sent once and not kept. */
(function () {
  "use strict";

  var state = {
    identity: "absent",
    enrolled: false,
    ownerOnly: true,
    name: "Operatör",
    paused: false,
    lastFace: Date.now(),
    landmarker: null,
    landmarkerReady: false,
    modelError: "",
    faceVisible: false,
    lastEar: null,
    enrolling: false,
    enrollProgress: 0,
    lastError: "",
    arcfaceReady: null
  };
  var video = null;
  var modelPromise = null;
  var lastDetectTs = 0;
  var lastAbsentSent = 0;
  var nativeMode = false;

  function refreshToken() {
    try { sessionStorage.removeItem("rei_token"); } catch (e) {}
    return fetch("/rei/token", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) {
        if (j && j.token) {
          try { sessionStorage.setItem("rei_token", j.token); } catch (e2) {}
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
      }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); });
    });
  }

  function friendlyError(code) {
    var msg = String(code || "");
    if (!msg) return "Yüz kaydı tamamlanamadı.";
    if (msg.indexOf("not live") >= 0) return "Canlılık doğrulaması geçemedi: tarama sırasında 1-2 kez göz kırpın ve başınızı hafifçe oynatın.";
    if (msg.indexOf("need more frames") >= 0) return "Yeterli yüz karesi alınamadı (en az 8 net kare gerekir).";
    if (msg.indexOf("arcface model is not loaded") >= 0) return "ArcFace yüz tanıma modeli yüklenemedi (devices/models/w600k_mbf.onnx).";
    if (msg.indexOf("no usable faces") >= 0) return "Karelerden yüz çıkarılamadı; lütfen kameraya doğrudan bakın.";
    return msg;
  }

  function updatePanelLive() {
    var box = document.getElementById("reiFaceLive");
    if (!box) return;
    var modelText = state.modelError ? "Hata (" + state.modelError + ")"
      : (state.landmarkerReady ? "Hazır" : "Yükleniyor...");
    var visText = state.faceVisible ? "Algılandı" : "Görünmüyor";
    var regText = state.enrolled ? ("Kayıtlı (" + (state.name || "Operatör") + ")") : "Kayıtlı değil";
    var arcText = state.arcfaceReady === false ? " · ArcFace kapalı" : "";
    box.textContent = "Yüz: " + visText + " · Durum: " + regText + " · Model: " + modelText + arcText;
    box.className = "rei-face-live " + (state.faceVisible ? "active" : "idle");
  }

  function label() {
    var el = document.getElementById("reiFaceHud");
    var bar = document.getElementById("reiOpticBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "reiOpticBar";
      document.body.appendChild(bar);
    }
    if (!el) {
      el = document.createElement("div");
      el.id = "reiFaceHud";
      bar.appendChild(el);
    } else if (el.parentNode !== bar) {
      bar.appendChild(el);
    }
    var camOpen = !!(video && video.readyState >= 2);
    if (state.identity === "owner") {
      el.textContent = state.name || "Operatör";
      el.className = "rei-face-hud owner";
    } else if (state.identity === "unknown") {
      el.textContent = "tanınmayan yüz";
      el.className = "rei-face-hud unknown";
    } else if (state.modelError) {
      el.textContent = "yüz modeli hatası";
      el.className = "rei-face-hud error";
    } else if (state.faceVisible && !state.enrolled) {
      el.textContent = "yüz algılandı · kayıtlı değil";
      el.className = "rei-face-hud detected";
    } else if (camOpen && !state.landmarkerReady) {
      el.textContent = "yüz modeli yükleniyor";
      el.className = "rei-face-hud absent";
    } else {
      el.textContent = state.enrolled ? "yüz yok" : "yüz bekleniyor";
      el.className = "rei-face-hud absent";
    }
    updatePanelLive();
  }

  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  function ear(lm) {
    function one(ids) {
      return (dist(lm[ids[1]], lm[ids[5]]) + dist(lm[ids[2]], lm[ids[4]])) / (2 * Math.max(1e-6, dist(lm[ids[0]], lm[ids[3]])));
    }
    if (!lm || lm.length < 400) return null;
    return (one([33, 160, 158, 133, 153, 144]) + one([362, 385, 387, 263, 373, 380])) / 2;
  }

  function boxOf(lm) {
    var minX = 1, minY = 1, maxX = 0, maxY = 0, i;
    for (i = 0; i < lm.length; i += 8) {
      minX = Math.min(minX, lm[i].x); maxX = Math.max(maxX, lm[i].x);
      minY = Math.min(minY, lm[i].y); maxY = Math.max(maxY, lm[i].y);
    }
    return {
      x: minX,
      y: minY,
      w: Math.max(0.05, maxX - minX),
      h: Math.max(0.05, maxY - minY),
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2
    };
  }

  function crop(box) {
    if (!video || !video.videoWidth || !video.videoHeight) return "";
    var canvas = document.createElement("canvas");
    canvas.width = 112;
    canvas.height = 112;
    var g = canvas.getContext("2d");
    var vw = video.videoWidth;
    var vh = video.videoHeight;
    var side = Math.max(24, Math.min(Math.max(box.w * vw, box.h * vh) * 1.4, Math.min(vw, vh)));
    var sx = Math.max(0, Math.min(vw - side, box.cx * vw - side / 2));
    var sy = Math.max(0, Math.min(vh - side, box.cy * vh - side / 2));
    var sw = Math.max(1, Math.min(side, vw - sx));
    var sh = Math.max(1, Math.min(side, vh - sy));
    g.drawImage(video, sx, sy, sw, sh, 0, 0, 112, 112);
    var url = canvas.toDataURL("image/jpeg", 0.85);
    return url.indexOf(",") >= 0 ? url.split(",")[1] : "";
  }

  function greet(name) {
    if (!name || !window.speechSynthesis) return;
    try {
      var utter = new SpeechSynthesisUtterance(name);
      utter.lang = "tr-TR";
      window.speechSynthesis.speak(utter);
    } catch (e) {}
  }

  function apply(found) {
    if (!found) return;
    state.identity = found.identity || "absent";
    if (found.name) state.name = found.name;
    if (found.greet) greet(found.greet);
    label();
  }

  function detect() {
    video = document.getElementById("reiCamera");
    if (!video || !state.landmarker || video.readyState < 2 || !video.videoWidth) {
      state.faceVisible = false;
      return null;
    }
    var detectTs = Math.max(lastDetectTs + 1, Math.floor(performance.now()));
    lastDetectTs = detectTs;
    var result;
    try {
      result = state.landmarker.detectForVideo(video, detectTs);
    } catch (e) {
      state.faceVisible = false;
      state.lastError = String((e && e.message) || e || "detectForVideo failed");
      return null;
    }
    var faces = result && result.faceLandmarks;
    if (!faces || !faces.length) {
      state.faceVisible = false;
      return null;
    }
    state.faceVisible = true;
    var lm = faces[0];
    var shape = boxOf(lm);
    shape.ear = ear(lm);
    state.lastEar = shape.ear;
    shape.jpeg = crop(shape);
    return shape;
  }

  function syncFromVision(v) {
    if (!v || !v.native_available) return;
    nativeMode = true;
    state.landmarkerReady = true;
    state.modelError = v.model_error || "";
    state.faceVisible = !!v.face_present;
    if (v.face_present) state.lastFace = Date.now();
    var f = v.face || {};
    state.enrolled = !!f.enrolled;
    state.ownerOnly = f.owner_only !== false;
    if (f.name) state.name = f.name;
    var p = f.presence || {};
    if (p.identity) state.identity = p.identity;
    if (typeof p.score === "number") state.score = p.score;
    state.paused = !!(state.ownerOnly && state.enrolled && state.identity !== "owner" && (Date.now() - state.lastFace > 60000));
    label();
  }

  window.addEventListener("rei:vision-status", function (e) { syncFromVision(e && e.detail); });

  function tick() {
    if (state.enrolling) return;
    if (nativeMode) return;
    if (window.ReiGesture && window.ReiGesture.getMetrics) {
      var gm = window.ReiGesture.getMetrics();
      if (gm && gm.native) { nativeMode = true; return; }
      if (gm && gm.handCount > 0 && (Date.now() - state.lastFace) < 12000) return;
    }
    var face = detect();
    if (!face) {
      if (state.ownerOnly && state.enrolled && Date.now() - state.lastFace > 60000) {
        if (!state.paused) {
          var btn = document.getElementById("voiceBtn");
          if (btn && (btn.classList.contains("handsfree") || btn.classList.contains("in-call"))) btn.click();
        }
        state.paused = true;
      }
      var now = Date.now();
      if (state.identity !== "absent" || now - lastAbsentSent > 10000) {
        lastAbsentSent = now;
        post("/rei/face/identify", { absent: true }).then(apply).catch(function () {});
      }
      label();
      return;
    }
    state.lastFace = Date.now();
    state.paused = false;
    label();
    post("/rei/face/identify", { jpeg: face.jpeg, x: face.cx, y: face.cy, ear: face.ear }).then(apply).catch(function () {});
  }

  function bootModel() {
    if (modelPromise) return modelPromise;
    modelPromise = new Promise(function (resolve) {
      setTimeout(function () {
        var prev = window._reiMediaPipeQueue || Promise.resolve();
        var job = prev.catch(function () {}).then(function () {
          return import("/static/vendor/mediapipe/vision_bundle.mjs?v=4").then(function (vision) {
            return vision.FilesetResolver.forVisionTasks("/static/vendor/mediapipe/wasm").then(function (files) {
              return vision.FaceLandmarker.createFromOptions(files, {
                baseOptions: {
                  modelAssetPath: "/static/vendor/mediapipe/face_landmarker.task",
                  delegate: "CPU"
                },
                runningMode: "VIDEO",
                numFaces: 2,
                minFaceDetectionConfidence: 0.35,
                minFacePresenceConfidence: 0.35,
                minTrackingConfidence: 0.35,
                outputFaceBlendshapes: false
              });
            });
          }).then(function (marker) {
            state.landmarker = marker;
            state.landmarkerReady = true;
            state.modelError = "";
            label();
            return marker;
          }).catch(function (err) {
            state.landmarker = null;
            state.landmarkerReady = false;
            state.modelError = String((err && err.message) || err || "model_error");
            label();
            return null;
          });
        });
        window._reiMediaPipeQueue = job;
        job.then(resolve);
      }, 300);
    });
    return modelPromise;
  }

  function ensureCameraReady(note) {
    var readyPromise = bootModel();
    video = document.getElementById("reiCamera");
    var camStarted = !!(video && video.readyState >= 2);
    if (!camStarted && window.ReiGesture && typeof window.ReiGesture.start === "function") {
      if (note) note.textContent = "Kamera açılıyor...";
      try { window.ReiGesture.start(); } catch (e) {}
    }
    var startedWait = Date.now();
    return new Promise(function (resolve) {
      function check() {
        video = document.getElementById("reiCamera");
        var vidOk = !!(video && video.readyState >= 2 && video.videoWidth > 0);
        if (vidOk && state.landmarkerReady) return resolve(true);
        if (state.modelError) return resolve(false);
        if (Date.now() - startedWait > 9000) return resolve(vidOk && state.landmarkerReady);
        setTimeout(check, 200);
      }
      readyPromise.then(check);
    });
  }

  function enrollInto(noteEl, btnEl, opts) {
    var note = noteEl || document.getElementById("reiFaceNote");
    var btn = btnEl || document.getElementById("reiFaceEnroll");
    if (state.enrolling) return;
    state.enrolling = true;
    state.enrollProgress = 0;
    if (btn) btn.disabled = true;
    if (note) note.textContent = "Kamera ve yüz modeli hazırlanıyor...";

    if (nativeMode) {
      var targetName = (opts && opts.name) || state.name || "Operatör";
      post("/rei/vision/enroll", { name: targetName, keep_images: false }).then(function () {
        var poll = setInterval(function () {
          token().then(function (tok) {
            return fetch("/rei/vision/enroll/status", { headers: { "X-Rei-Token": tok }, cache: "no-store" })
              .then(function (r) { return r.json(); });
          }).then(function (st) {
            if (!st) return;
            state.enrollProgress = st.collected || 0;
            if (note && st.message) note.textContent = st.message + " (" + state.enrollProgress + " / " + (st.total || 20) + ")";
            if (!st.active && st.done) {
              clearInterval(poll);
              state.enrolling = false;
              if (btn) btn.disabled = false;
              if (st.enrolled_ok) {
                state.enrolled = true;
                state.identity = "owner";
                if (st.name) state.name = st.name;
                var msg = "Yüz kaydedildi (" + (st.total || 20) + " kare).";
                if (note) note.textContent = msg;
                var panelNote = document.getElementById("reiFaceNote");
                if (panelNote && panelNote !== note) panelNote.textContent = msg;
              } else if (note) {
                note.textContent = st.error || st.message || "Yüz kaydedilemedi.";
              }
              label();
            }
          }).catch(function () {});
        }, 160);
      }).catch(function () {
        state.enrolling = false;
        if (btn) btn.disabled = false;
        if (note) note.textContent = "Kayıt başlatılamadı.";
      });
      return;
    }

    ensureCameraReady(note).then(function (ok) {
      if (!ok) {
        state.enrolling = false;
        if (btn) btn.disabled = false;
        if (note) {
          note.textContent = state.modelError
            ? ("Yüz modeli yüklenemedi: " + state.modelError)
            : "Kamera veya yüz modeli başlatılamadı. Lütfen Kamera iznini kontrol edin.";
        }
        label();
        return;
      }

      var frames = [];
      var samples = [];
      var n = 0;
      var minEar = 9;
      var maxEar = 0;
      var captureStartedAt = Date.now();
      if (note) note.textContent = "Kameraya bakın, göz kırpın ve başınızı hafifçe oynatın (0 / 20)";

      var timer = setInterval(function () {
        var face = detect();
        if (face && face.jpeg) {
          frames.push({ jpeg: face.jpeg, x: face.cx, y: face.cy, ear: face.ear });
          samples.push({ x: face.cx, y: face.cy, ear: face.ear });
          if (typeof face.ear === "number") {
            minEar = Math.min(minEar, face.ear);
            maxEar = Math.max(maxEar, face.ear);
          }
          n += 1;
          state.enrollProgress = n;
          if (note) {
            var blinked = (maxEar - minEar) >= 0.08 && minEar < 0.22;
            var hint = blinked ? "Başınızı hafifçe oynatın" : "Lütfen 1 kez göz kırpın ve başınızı hafifçe oynatın";
            note.textContent = hint + " (" + n + " / 20)";
          }
        } else if (Date.now() - captureStartedAt > 18000) {
          clearInterval(timer);
          state.enrolling = false;
          if (btn) btn.disabled = false;
          if (note) note.textContent = "Yüz algılanamadı. Kameranın önünüze baktığından ve ışığın yeterli olduğundan emin olun.";
          label();
          return;
        }
        if (n >= 20) {
          clearInterval(timer);
          if (note) note.textContent = "Yüz doğrulanıyor ve kaydediliyor...";
          var targetName = (opts && opts.name) || state.name || "Operatör";
          post("/rei/face/enroll", { frames: frames, samples: samples, name: targetName, keep_images: false })
            .then(function (res) {
              state.enrolling = false;
              if (btn) btn.disabled = false;
              if (res && res.ok) {
                state.enrolled = true;
                state.identity = "owner";
                if (res.name) state.name = res.name;
                var msg = "Yüz kaydedildi (" + (res.count || 20) + " kare).";
                if (note) note.textContent = msg;
                var panelNote = document.getElementById("reiFaceNote");
                if (panelNote && panelNote !== note) panelNote.textContent = msg;
                label();
              } else {
                var errTxt = friendlyError(res && res.error);
                state.lastError = errTxt;
                if (note) note.textContent = errTxt;
                label();
              }
            })
            .catch(function (err) {
              state.enrolling = false;
              if (btn) btn.disabled = false;
              if (note) note.textContent = "Kayıt sırasında bağlantı hatası: " + ((err && err.message) || "bilinmiyor");
              label();
            });
        }
      }, 260);
    });
  }

  function enroll() {
    return enrollInto(document.getElementById("reiFaceNote"), document.getElementById("reiFaceEnroll"), {});
  }

  function panel() {
    var root = document.createElement("section");
    root.id = "reiFacePanel";
    root.className = "rei-panel";
    root.hidden = true;
    root.innerHTML = '<header><b>Yüz Tanıma ve Kilit</b><button type="button" class="rei-x">×</button></header>'
      + '<div class="rei-body">'
      + '<div id="reiFaceLive" class="rei-face-live idle">Yüz: bekleniyor...</div>'
      + '<p id="reiFaceNote" class="rei-note">Kamerayı açıp "Kaydet (20 kare)" butonuna basın; tarama sırasında göz kırpıp başınızı hafifçe oynatın.</p>'
      + '<div class="rei-cam-actions">'
      + '<button type="button" class="rei-btn" id="reiFaceEnroll">Kaydet (20 kare)</button>'
      + '<button type="button" class="rei-btn" id="reiFaceReset">Sıfırla</button>'
      + '</div></div>';
    document.body.appendChild(root);
    root.querySelector(".rei-x").onclick = function () { root.hidden = true; };
    root.querySelector("#reiFaceEnroll").onclick = enroll;
    root.querySelector("#reiFaceReset").onclick = function () {
      post("/rei/face/reset", {}).then(function () {
        state.enrolled = false;
        state.identity = "absent";
        document.getElementById("reiFaceNote").textContent = "Yüz kaydı silindi.";
        label();
      });
    };
    var btn = document.createElement("button");
    btn.id = "reiFaceBtn";
    btn.type = "button";
    btn.className = "rei-nav-btn";
    btn.textContent = "Yüz";
    btn.onclick = function () {
      var opening = root.hidden;
      document.querySelectorAll(".rei-panel").forEach(function (el) {
        if (el !== root) el.hidden = true;
      });
      root.hidden = !opening;
      if (opening) updatePanelLive();
    };
    var nav = document.querySelector(".rei-nav");
    if (nav) nav.appendChild(btn);
    else document.body.appendChild(btn);
  }

  window.ReiFace = {
    allows: function () {
      if (!state.ownerOnly || !state.enrolled) return true;
      if (state.paused) return false;
      return state.identity === "owner";
    },
    state: function () { return state; },
    enroll: enroll,
    enrollInto: enrollInto,
    bootModel: bootModel
  };

  function boot() {
    panel();
    label();
    getJson("/rei/vision/status").then(function (vs) {
      if (vs && vs.native_available) syncFromVision(vs);
      else bootModel();
    }).catch(function () { bootModel(); });
    getJson("/rei/face").then(function (j) {
      if (!j) return;
      state.enrolled = !!(j && j.enrolled);
      state.ownerOnly = !j || j.owner_only !== false;
      if (j && j.name) state.name = j.name;
      if (j && j.engine && typeof j.engine.model_present === "boolean") {
        state.arcfaceReady = !!(j.engine.onnx && j.engine.model_present);
      }
      label();
    }).catch(function () {});
    setInterval(tick, 1400);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
