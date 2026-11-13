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
      }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); });
    });
  }

  function get(path) {
    return token().then(function (tok) {
      return fetch(path, { headers: { "X-Rei-Token": tok } })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); });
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

  var devices, phone, soundWas;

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
        row(body, "test " + d.id, function () {
          var cmd = d.kind === "desk_robot" ? "look_at" : "set_mode";
          var payload = d.kind === "desk_robot" ? { x: 0.2, y: 0.4 } : { mode: "listening" };
          call("/rei/devices/" + encodeURIComponent(d.id) + "/command", { command: cmd, payload: payload })
            .then(function (res) { out.textContent = JSON.stringify(res, null, 2); });
        });
      });
    });
    row(body, label("rei.focus", "Focus 25 min", "Odak 25 dk"), function () {
      call("/rei/focus", { minutes: 25 }).then(function () { setFocus(true); });
    });
    row(body, "Focus off", function () {
      call("/rei/focus", { stop: true }).then(function () { setFocus(false); });
    });
    row(body, "E-stop", function () {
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
      call("/rei/phone", bodyArgs).then(function (res) { out.textContent = JSON.stringify(res, null, 2); });
    }
    row(body, "adb devices", function () { run("devices"); });
    row(body, "info", function () { run("info"); });
    row(body, "notifications", function () { run("notifications"); });
    row(body, "screenshot", function () { run("screenshot"); });
    row(body, "scrcpy", function () { run("scrcpy"); });
    var host = document.createElement("input");
    host.placeholder = "Phone 192.168.1.20";
    host.className = "rei-input";
    body.appendChild(host);
    row(body, "adb connect", function () { run("connect", { host: host.value }); });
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

  function boot() {
    devices = panel("reiDevices", label("rei.devices", "Devices", "Cihazlar"));
    phone = panel("reiPhone", label("rei.phone", "Phone", "Telefon"));
    var bar = document.querySelector(".hud-top-right");
    if (!bar) return;
    var wrap = document.createElement("div");
    wrap.className = "rei-nav";
    var a = document.createElement("button");
    a.type = "button";
    a.className = "rei-nav-btn";
    a.textContent = label("rei.devices", "Devices", "Cihazlar");
    a.onclick = function () { phone.hidden = true; if (devices.hidden) showDevices(); else devices.hidden = true; };
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rei-nav-btn";
    b.textContent = label("rei.phone", "Phone", "Telefon");
    b.onclick = function () { devices.hidden = true; if (phone.hidden) showPhone(); else phone.hidden = true; };
    wrap.appendChild(a);
    wrap.appendChild(b);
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
    var a = document.querySelector(".rei-nav-btn");
    if (a) a.textContent = label("rei.devices", "Devices", "Cihazlar");
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
