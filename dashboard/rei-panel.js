/* Devices, phone, and focus. Injected beside the existing dashboard, not a new rail id. */
(function () {
  "use strict";

  function label(key, en, tr) {
    if (window.t) {
      var v = window.t(key);
      if (v && v !== key) return v;
    }
    return (document.documentElement.lang || "").toLowerCase().indexOf("tr") === 0 ? tr : en;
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
        try { sessionStorage.setItem("rei_token", j.token); } catch (e2) {}
        return j.token;
      }
      return "";
    }).catch(function () { return ""; });
  }

  function call(path, body) {
    return token().then(function (tok) {
      return fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Rei-Token": tok },
        body: JSON.stringify(body || {})
      }).then(function (r) { return r.json().catch(function () { return { ok: false, error: "Sunucu yanıtı okunamadı (HTTP " + r.status + ")." }; }); });
    });
  }

  function get(path) {
    return token().then(function (tok) {
      return fetch(path, { headers: { "X-Rei-Token": tok } })
        .then(function (r) { return r.json().catch(function () { return { ok: false, error: "Sunucu yanıtı okunamadı (HTTP " + r.status + ")." }; }); });
    });
  }

  function panel(id, title) {
    var el = document.createElement("section");
    el.id = id;
    el.className = "rei-panel";
    el.hidden = true;
    el.innerHTML = '<header><b></b><button type="button" class="rei-x" aria-label="close">×</button></header><div class="rei-body"></div>';
    el.querySelector("b").textContent = title;
    el.querySelector(".rei-x").onclick = function () { el.hidden = true; };
    document.body.appendChild(el);
    return el;
  }

  function row(parent, text, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rei-btn";
    b.textContent = text;
    b.onclick = fn;
    parent.appendChild(b);
    return b;
  }

  function note(parent) {
    var p = document.createElement("pre");
    p.className = "rei-note";
    parent.appendChild(p);
    return p;
  }

  var devices, phone, cameraPanel, soundWas;

  function showDevices() {
    devices.hidden = false;
    var body = devices.querySelector(".rei-body");
    body.innerHTML = "";
    var out = note(body);
    get("/rei/devices").then(function (j) {
      var list = (j && j.devices) || [];
      if (!list.length) out.textContent = "—";
      list.forEach(function (d) {
        var line = document.createElement("div");
        line.className = "rei-dev";
        line.textContent = (d.mock ? "sim " : "") + d.kind + " · " + d.id + (d.connected ? " · bağlı" : "");
        body.insertBefore(line, out);
        row(body, "Test et: " + d.id, function () {
          var cmd = d.kind === "desk_robot" ? "look_at" : "set_mode";
          var payload = d.kind === "desk_robot" ? { x: 0.2, y: 0.4 } : { mode: "listening" };
          call("/rei/devices/" + encodeURIComponent(d.id) + "/command", { command: cmd, payload: payload })
            .then(function (res) { out.textContent = JSON.stringify(res, null, 2); });
        });
      });
    });
    row(body, label("rei.focus", "Focus 25 min", "Odak modu (25 dk)"), function () {
      call("/rei/focus", { minutes: 25 }).then(function () { setFocus(true); });
    });
    row(body, label("rei.focus_off", "Focus off", "Odak modunu kapat"), function () {
      call("/rei/focus", { stop: true }).then(function () { setFocus(false); });
    });
    row(body, label("rei.estop", "E-stop", "Acil durdur (E-stop)"), function () {
      call("/rei/estop", {}).then(function (res) { out.textContent = JSON.stringify(res, null, 2); });
    });
  }

  function setFocus(on) {
    document.documentElement.classList.toggle("rei-focus", !!on);
    if (window.ReiSound && window.ReiSound.set) {
      if (on) {
        soundWas = true;
        window.ReiSound.set(false);
      } else if (soundWas) {
        window.ReiSound.set(true);
      }
    }
  }

  function showPhone() {
    phone.hidden = false;
    var body = phone.querySelector(".rei-body");
    body.innerHTML = "";
    var out = note(body);
    function run(op, extra) {
      var bodyArgs = Object.assign({ op: op }, extra || {});
      call("/rei/phone", bodyArgs).then(function (res) { out.textContent = res.ok ? (res.stdout || "İşlem tamamlandı.") : (res.error || res.stderr || "Telefon işlemi başarısız.");
        if (op === "devices" && res.ok && !(res.stdout || "").match(/\s(device|unauthorized|offline)\b/)) out.textContent = "Bağlı telefon bulunamadı. USB kablosunu bağla ve telefondaki USB hata ayıklama iznini onayla. Wi-Fi bağlantısı için iki cihaz aynı ağda olmalı.";
      }).catch(function () { out.textContent = "REI sunucusuna ulaşılamadı. Bağlantıyı tekrar dene."; });
    }
    run("devices");
    row(body, label("rei.adb_devices", "adb devices", "Cihazları listele (ADB)"), function () { run("devices"); });
    row(body, label("rei.phone_info", "info", "Telefon bilgisi"), function () { run("info"); });
    row(body, label("rei.phone_notifs", "notifications", "Bildirimler"), function () { run("notifications"); });
    row(body, label("rei.phone_shot", "screenshot", "Ekran görüntüsü"), function () { run("screenshot"); });
    row(body, label("rei.phone_mirror", "scrcpy", "Ekranı yansıt (scrcpy)"), function () { run("scrcpy"); });
    var host = document.createElement("input");
    host.placeholder = label("rei.phone_ip", "Phone 192.168.1.20", "Telefon IP (örn. 192.168.1.20)");
    host.className = "rei-input";
    body.appendChild(host);
    row(body, label("rei.adb_connect", "adb connect", "Kablosuz bağlan (ADB)"), function () { run("connect", { host: host.value }); });
    var qr = document.createElement("div");
    qr.className = "rei-qr";
    body.appendChild(qr);
    get("/rei/pair").then(function (res) {
      if (!res || !res.payload) return;
      qr.textContent = "";
      var title = document.createElement("p");
      title.textContent = label("rei.pair", "Scan this QR in the Rei phone app", "Rei telefon uygulamasinda bu QR kodu okut");
      qr.appendChild(title);
      if (res.svg) {
        var holder = document.createElement("div");
        holder.innerHTML = res.svg;
        qr.appendChild(holder);
      }
      var line = document.createElement("p");
      line.textContent = res.host + ":" + res.port;
      qr.appendChild(line);
    });
  }

  function showCameraPanel() {
    cameraPanel.hidden = false;
    var body = cameraPanel.querySelector(".rei-body");
    body.innerHTML = "";
    var G = window.ReiGesture;
    var c = (G && G.getConfig) ? G.getConfig() : {
      fps: 60, holdMs: 220, confidence: 0.72, sensitivity: 1.25, fastMode: true, extrapolate: true, dominant: "right"
    };

    var stats = document.createElement("div");
    stats.className = "rei-cam-stats";
    body.appendChild(stats);
    function paintStats() {
      var m = (G && G.getMetrics) ? G.getMetrics() : { targetFps: c.fps, actualFps: 0, lastLatencyMs: 0, extrapolated: 0, running: false, muted: false };
      var st = m.modelError || (m.muted ? "Acil sessiz" : (m.running ? "Aktif" : "Kapalı"));
      stats.textContent = "Durum: " + st + " | Hedef: " + m.targetFps + " FPS | Gerçek: " + m.actualFps + " FPS | Gecikme: " + m.lastLatencyMs + " ms | Tahmin: " + m.extrapolated;
    }
    paintStats();
    var statTimer = setInterval(function () {
      if (cameraPanel.hidden) { clearInterval(statTimer); return; }
      paintStats();
    }, 500);

    var actRow = document.createElement("div");
    actRow.className = "rei-cam-actions";
    body.appendChild(actRow);
    row(actRow, "Kamerayı Aç", function () {
      if (G && G.start) G.start().then(paintStats);
    });
    row(actRow, "Kamerayı Kapat", function () {
      if (G && G.stop) { G.stop(); paintStats(); }
    });
    row(actRow, "Acil Sustur", function () {
      if (G && G.mute) { G.mute(); paintStats(); }
    });

    function addSelect(lblText, options, currentVal, onChange) {
      var grp = document.createElement("label");
      grp.className = "rei-cam-field";
      grp.innerHTML = "<span></span><select class='rei-input'></select>";
      grp.querySelector("span").textContent = lblText;
      var sel = grp.querySelector("select");
      options.forEach(function (opt) {
        var o = document.createElement("option");
        o.value = String(opt[0]);
        o.textContent = opt[1];
        if (String(opt[0]) === String(currentVal)) o.selected = true;
        sel.appendChild(o);
      });
      sel.onchange = function () { onChange(sel.value); paintStats(); };
      body.appendChild(grp);
    }

    function addSlider(lblText, min, max, step, val, unit, onInput) {
      var grp = document.createElement("label");
      grp.className = "rei-cam-field";
      grp.innerHTML = "<span></span><input type='range'>";
      var sp = grp.querySelector("span");
      var inp = grp.querySelector("input");
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(val);
      sp.textContent = lblText + ": " + val + unit;
      inp.oninput = function () {
        var v = Number(inp.value);
        sp.textContent = lblText + ": " + v + unit;
        onInput(v);
        paintStats();
      };
      body.appendChild(grp);
    }

    addSelect("Kamera ve Takip Hızı", [
      [60, "60 FPS Hızlı El Takibi (Önerilen)"],
      [30, "30 FPS Dengeli Mod"],
      [15, "15 FPS Güç Tasarrufu"]
    ], c.fps >= 45 ? 60 : (c.fps >= 24 ? 30 : 15), function (val) {
      var n = Number(val);
      if (G && G.setConfig) G.setConfig({ fps: n, fastMode: n >= 45 });
    });

    addSlider("İmleç Hassasiyeti", 0.8, 2.0, 0.05, c.sensitivity || 1.25, "x", function (v) {
      if (G && G.setConfig) G.setConfig({ sensitivity: v });
    });

    addSlider("Komut Bekleme Süresi", 140, 400, 10, c.holdMs || 220, " ms", function (v) {
      if (G && G.setConfig) G.setConfig({ holdMs: v });
    });

    addSlider("Hareket Güven Eşiği", 0.55, 0.90, 0.01, c.confidence || 0.72, "", function (v) {
      if (G && G.setConfig) G.setConfig({ confidence: v });
    });

    addSelect("Baskın El", [
      ["right", "Sağ El"],
      ["left", "Sol El"]
    ], c.dominant || "right", function (val) {
      if (G && G.setConfig) G.setConfig({ dominant: val });
    });

    var extRow = document.createElement("label");
    extRow.className = "rei-cam-check";
    extRow.innerHTML = "<input type='checkbox'> <span>Hızlı savurmada 1-2 kare kayıp tahmini kullan</span>";
    var cb = extRow.querySelector("input");
    cb.checked = c.extrapolate !== false;
    cb.onchange = function () {
      if (G && G.setConfig) G.setConfig({ extrapolate: cb.checked });
      paintStats();
    };
    body.appendChild(extRow);

    var tips = document.createElement("div");
    tips.className = "rei-note";
    tips.textContent = "Hız optimizasyon ipuçları:\n"
      + "1. Hızlı el hareketlerinde kamerayı 60 FPS modunda tutun (OneEuro 1.35 / 0.25 adaptif filtre).\n"
      + "2. Kameranın yüz ve eli doğrudan karşıdan aydınlatması MediaPipe algılama süresini düşürür.\n"
      + "3. İmleç geride kalırsa İmleç Hassasiyetini 1.4x-1.6x aralığına çıkarın.\n"
      + "4. Kısayollar: Ctrl+Shift+M (Acil sustur) | Ctrl+Shift+H (Kamerayı aç/kapat).";
    body.appendChild(tips);
  }

  function boot() {
    devices = panel("reiDevices", label("rei.devices", "Devices", "Cihazlar"));
    phone = panel("reiPhone", label("rei.phone", "Phone", "Telefon"));
    cameraPanel = panel("reiCameraPanel", label("rei.camera_panel", "Camera & Hand", "Kamera ve El"));
    var bar = document.querySelector(".hud-top-right");
    if (!bar) return;
    var wrap = document.createElement("div");
    wrap.className = "rei-nav";
    var a = document.createElement("button");
    a.type = "button";
    a.className = "rei-nav-btn";
    a.dataset.reiPanel = "devices";
    a.textContent = label("rei.devices", "Devices", "Cihazlar");
    a.onclick = function () { phone.hidden = true; cameraPanel.hidden = true; if (devices.hidden) showDevices(); else devices.hidden = true; };
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rei-nav-btn";
    b.dataset.reiPanel = "phone";
    b.textContent = label("rei.phone", "Phone", "Telefon");
    b.onclick = function () { devices.hidden = true; cameraPanel.hidden = true; if (phone.hidden) showPhone(); else phone.hidden = true; };
    var cBtn = document.createElement("button");
    cBtn.type = "button";
    cBtn.className = "rei-nav-btn";
    cBtn.dataset.reiPanel = "camera";
    cBtn.textContent = label("rei.camera_panel", "Camera & Hand", "Kamera ve El");
    cBtn.onclick = function () { devices.hidden = true; phone.hidden = true; if (cameraPanel.hidden) showCameraPanel(); else cameraPanel.hidden = true; };
    wrap.appendChild(a);
    wrap.appendChild(b);
    wrap.appendChild(cBtn);
    bar.insertBefore(wrap, bar.firstChild);
    window.ReiStt = {
      n: 0,
      nextLang: function (voice) {
        if (!voice || !voice.setRecognitionLang) return;
        this.n += 1;
        var lang = (this.n % 4 === 0) ? "en-US" : "tr-TR";
        if (voice.lang !== lang) voice.setRecognitionLang(lang);
      }
    };
    function voiceOn() {
      var btn = document.getElementById("voiceBtn");
      if (btn && !btn.classList.contains("handsfree") && !btn.classList.contains("in-call")) btn.click();
    }
    setTimeout(voiceOn, 800);
    setInterval(function () {
      get("/rei/state").then(function (s) {
        if (!s || !s.focus) return;
        setFocus(!!s.focus.active);
      }).catch(function () {});
    }, 5000);
  }

  window.addEventListener("rei:i18n", function () {
    var btns = document.querySelectorAll(".rei-nav-btn");
    btns.forEach(function (btn) {
      var k = btn.dataset.reiPanel;
      if (k === "devices") btn.textContent = label("rei.devices", "Devices", "Cihazlar");
      else if (k === "phone") btn.textContent = label("rei.phone", "Phone", "Telefon");
      else if (k === "camera") btn.textContent = label("rei.camera_panel", "Camera & Hand", "Kamera ve El");
    });
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
