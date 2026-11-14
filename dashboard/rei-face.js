/* Owner face enrollment and 2 fps recognition. Frames are sent once and not kept. */
(function () {
  "use strict";

  var state = {
    identity: "absent",
    enrolled: false,
    ownerOnly: true,
    name: "Jagwey",
    paused: false,
    lastFace: Date.now(),
    landmarker: null
  };
  var video = null;
  var busy = false;

  function token() {
    try {
      var saved = sessionStorage.getItem("rei_token");
      if (saved) return Promise.resolve(saved);
      var q = new URLSearchParams(location.search).get("rei_token");
      if (q) { sessionStorage.setItem("rei_token", q); return Promise.resolve(q); }
    } catch (e) {}
    return fetch("/rei/token").then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
      if (j && j.token) {
        try { sessionStorage.setItem("rei_token", j.token); } catch (e2) {}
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
      }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); });
    });
  }

  function label() {
    var el = document.getElementById("reiFaceHud");
    if (!el) {
      el = document.createElement("div");
      el.id = "reiFaceHud";
      document.body.appendChild(el);
    }
    if (state.identity === "owner") el.textContent = state.name || "Jagwey";
    else if (state.identity === "unknown") el.textContent = "tanınmayan yüz";
    else el.textContent = state.enrolled ? "yüz yok" : "yüz bekleniyor";
    el.className = "rei-face-hud " + (state.identity || "absent");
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
    return { x: minX, y: minY, w: Math.max(0.05, maxX - minX), h: Math.max(0.05, maxY - minY),
      cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  }

  function crop(box) {
    if (!video || !video.videoWidth) return "";
    var canvas = document.createElement("canvas");
    canvas.width = 112; canvas.height = 112;
    var g = canvas.getContext("2d");
    var vw = video.videoWidth, vh = video.videoHeight;
    var side = Math.max(box.w * vw, box.h * vh) * 1.4;
    var cx = box.cx * vw, cy = box.cy * vh;
    g.drawImage(video, cx - side / 2, cy - side / 2, side, side, 0, 0, 112, 112);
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
    if (!video || !state.landmarker || video.readyState < 2) return null;
    var result;
    try { result = state.landmarker.detectForVideo(video, performance.now()); }
    catch (e) { return null; }
    var faces = result && result.faceLandmarks;
    if (!faces || !faces.length) return null;
    var lm = faces[0];
    var shape = boxOf(lm);
    shape.ear = ear(lm);
    shape.jpeg = crop(shape);
    return shape;
  }

  function tick() {
    var face = detect();
    if (!face) {
      if (Date.now() - state.lastFace > 60000) {
        if (!state.paused) {
          var btn = document.getElementById("voiceBtn");
          if (btn && (btn.classList.contains("handsfree") || btn.classList.contains("in-call"))) btn.click();
        }
        state.paused = true;
      }
      post("/rei/face/identify", { absent: true }).then(apply).catch(function () {});
      return;
    }
    state.lastFace = Date.now();
    state.paused = false;
    post("/rei/face/identify", { jpeg: face.jpeg, x: face.cx, y: face.cy, ear: face.ear }).then(apply);
  }

  function enroll() {
    var note = document.getElementById("reiFaceNote");
    var frames = [];
    var samples = [];
    var n = 0;
    note.textContent = "0 / 20";
    var timer = setInterval(function () {
      var face = detect();
      if (face && face.jpeg) {
        frames.push({ jpeg: face.jpeg, x: face.cx, y: face.cy, ear: face.ear });
        samples.push({ x: face.cx, y: face.cy, ear: face.ear });
        n += 1;
        note.textContent = n + " / 20";
      }
      if (n >= 20) {
        clearInterval(timer);
        post("/rei/face/enroll", { frames: frames, samples: samples, name: state.name, keep_images: false })
          .then(function (res) {
            note.textContent = res.ok ? "kaydedildi" : (res.error || "olmadı");
            if (res.ok) state.enrolled = true;
          });
      }
    }, 280);
  }

  function panel() {
    var root = document.createElement("section");
    root.id = "reiFacePanel";
    root.className = "rei-panel";
    root.hidden = true;
    root.innerHTML = '<header><b>Yüz</b><button type="button" class="rei-x">×</button></header>'
      + '<div class="rei-body"><p id="reiFaceNote" class="rei-note"></p>'
      + '<button type="button" class="rei-btn" id="reiFaceEnroll">Kaydet (20 kare)</button>'
      + '<button type="button" class="rei-btn" id="reiFaceReset">Sıfırla</button></div>';
    document.body.appendChild(root);
    root.querySelector(".rei-x").onclick = function () { root.hidden = true; };
    root.querySelector("#reiFaceEnroll").onclick = enroll;
    root.querySelector("#reiFaceReset").onclick = function () {
      post("/rei/face/reset", {}).then(function () {
        state.enrolled = false;
        state.identity = "absent";
        document.getElementById("reiFaceNote").textContent = "silindi";
        label();
      });
    };
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rei-nav-btn";
    btn.textContent = "Yüz";
    btn.onclick = function () { root.hidden = !root.hidden; };
    var nav = document.querySelector(".rei-nav");
    if (nav) nav.appendChild(btn);
    else document.body.appendChild(btn);
  }

  function bootModel() {
    var visionReady = import("/static/vendor/mediapipe/vision_bundle.mjs");
    visionReady.then(function (vision) {
      return vision.FilesetResolver.forVisionTasks("/static/vendor/mediapipe/wasm").then(function (files) {
        return vision.FaceLandmarker.createFromOptions(files, {
          baseOptions: {
            modelAssetPath: "/static/vendor/mediapipe/face_landmarker.task",
            delegate: "CPU"
          },
          runningMode: "VIDEO",
          numFaces: 2,
          outputFaceBlendshapes: false
        });
      });
    }).then(function (marker) {
      state.landmarker = marker;
    }).catch(function () { state.landmarker = null; });
  }

  window.ReiFace = {
    allows: function () {
      if (!state.ownerOnly || !state.enrolled) return true;
      if (state.paused) return false;
      return state.identity === "owner";
    },
    state: function () { return state; }
  };

  function boot() {
    panel();
    label();
    bootModel();
    token().then(function (tok) {
      return fetch("/rei/face", { headers: { "X-Rei-Token": tok } });
    }).then(function (r) { return r.json(); }).then(function (j) {
      state.enrolled = !!(j && j.enrolled);
      state.ownerOnly = !j || j.owner_only !== false;
      if (j && j.name) state.name = j.name;
      label();
    }).catch(function () {});
    setInterval(tick, 500);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
