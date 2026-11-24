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

  function readMigratedStorage(newKey, legacyKey, fallback) {
    try {
      var val = localStorage.getItem(newKey);
      if (val !== null && val !== "") return val;
      var oldVal = localStorage.getItem(legacyKey);
      if (oldVal !== null && oldVal !== "") {
        localStorage.setItem(newKey, oldVal);
        return oldVal;
      }
    } catch (e) {}
    return fallback;
  }

  function writeMigratedStorage(newKey, legacyKey, val) {
    try {
      localStorage.setItem(newKey, val);
      localStorage.setItem(legacyKey, val);
    } catch (e) {}
  }

  function token(forceRefresh) {
    try {
      if (forceRefresh) {
        sessionStorage.removeItem("lunax_token");
        sessionStorage.removeItem("rei_token");
      } else {
        var saved = sessionStorage.getItem("lunax_token") || sessionStorage.getItem("rei_token");
        if (saved) {
          sessionStorage.setItem("lunax_token", saved);
          return Promise.resolve(saved);
        }
      }
      var params = new URLSearchParams(location.search);
      var q = params.get("lunax_token") || params.get("rei_token");
      if (q && !forceRefresh) {
        sessionStorage.setItem("lunax_token", q);
        sessionStorage.setItem("rei_token", q);
        return Promise.resolve(q);
      }
    } catch (e) {}
    return fetch("/rei/token").then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
      if (j && j.token) {
        try {
          sessionStorage.setItem("lunax_token", j.token);
          sessionStorage.setItem("rei_token", j.token);
        } catch (e2) {}
        return j.token;
      }
      return "";
    }).catch(function () { return ""; });
  }

  function _jsonWithRetry(path, buildOpts) {
    return token(false).then(function (tok) {
      return fetch(path, buildOpts(tok)).then(function (r) {
        if (r.status === 401) {
          return token(true).then(function (fresh) {
            return fetch(path, buildOpts(fresh));
          });
        }
        return r;
      });
    }).then(function (r) {
      return r.json().catch(function () {
        return { ok: false, error: "Sunucu yanıtı okunamadı (HTTP " + r.status + ")." };
      });
    });
  }

  function call(path, body) {
    return _jsonWithRetry(path, function (tok) {
      return {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Rei-Token": tok },
        body: JSON.stringify(body || {})
      };
    });
  }

  function get(path) {
    return _jsonWithRetry(path, function (tok) {
      return { headers: { "X-Rei-Token": tok } };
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
      if (!list.length) out.textContent = "-";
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
      call("/rei/phone", bodyArgs).then(function (res) {
        if (res && res.error === "owner only") {
          out.textContent = "Yüz kilidi aktif: USB ADB kontrolleri için kameraya görünün (QR ve Wi-Fi PIN eşleştirmesi aşağıda hazır).";
          return;
        }
        out.textContent = res.ok ? (res.stdout || "İşlem tamamlandı.") : (res.error || res.stderr || "Telefon işlemi başarısız.");
        if (op === "reverse" && res.ok) out.textContent = "USB tüneli açıldı (adb reverse tcp:7777 -> tcp:7777). Telefondaki Lunax uygulamasında http://127.0.0.1:7777 adresiyle bağlanabilirsin.";
        if (op === "devices" && res.ok && !(res.stdout || "").match(/\s(device|unauthorized|offline)\b/)) out.textContent = "Bağlı telefon bulunamadı. USB kablosunu bağla ve telefondaki USB hata ayıklama iznini onayla. Wi-Fi bağlantısı için iki cihaz aynı ağda olmalı.";
      }).catch(function () { out.textContent = "Lunax sunucusuna ulaşılamadı. Bağlantıyı tekrar dene."; });
    }
    run("devices");
    row(body, label("rei.adb_devices", "adb devices", "Cihazları listele (ADB)"), function () { run("devices"); });
    row(body, label("rei.adb_reverse", "USB tunnel (adb reverse 7777)", "USB Tüneli Aç (adb reverse 7777)"), function () { run("reverse", { port: 7777 }); });
    row(body, label("rei.phone_info", "info", "Telefon bilgisi"), function () { run("info"); });
    row(body, label("rei.phone_notifs", "notifications", "Bildirimler"), function () { run("notifications"); });
    row(body, label("rei.phone_shot", "screenshot", "Ekran görüntüsü"), function () { run("screenshot"); });
    row(body, label("rei.phone_mirror", "scrcpy", "Ekranı yansıt (scrcpy)"), function () { run("scrcpy"); });
    var host = document.createElement("input");
    host.placeholder = label("rei.phone_ip", "Phone 192.168.1.20", "Telefon IP (örn. 192.168.1.20)");
    host.className = "rei-input";
    host.value = readMigratedStorage("lunax.phone_ip", "rei.phone_ip", "192.168.0.20");
    body.appendChild(host);
    row(body, label("rei.adb_connect", "adb connect", "Kablosuz bağlan (ADB)"), function () {
      if (host.value.trim()) writeMigratedStorage("lunax.phone_ip", "rei.phone_ip", host.value.trim());
      run("connect", { host: host.value });
    });
    var pairInfo = document.createElement("div");
    pairInfo.className = "rei-note";
    body.appendChild(pairInfo);
    var qr = document.createElement("div");
    qr.className = "rei-qr";
    body.appendChild(qr);
    function copyText(btn, originalText, textToCopy) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(textToCopy).then(function () {
          btn.textContent = "Kopyalandı!";
          setTimeout(function () { btn.textContent = originalText; }, 1800);
        }).catch(function () { out.textContent = textToCopy; });
      } else {
        out.textContent = textToCopy;
      }
    }
    get("/rei/pair").then(function (res) {
      if (!res || !res.payload) {
        pairInfo.textContent = "Eşleştirme bilgisi alınamadı. Sunucuyu yeniden başlat veya sayfayı yenile.";
        return;
      }
      var primaryUrl = "http://" + res.host + ":" + res.port;
      var lines = [
        "Bilgisayar LAN Adresi: " + primaryUrl,
        "6 Haneli Eşleştirme Kodu: " + (res.code || "------")
      ];
      if (Array.isArray(res.hosts) && res.hosts.length > 1) {
        lines.push("Diğer Ağ IP'leri: " + res.hosts.map(function (h) { return "http://" + h + ":" + res.port; }).join(", "));
      }
      pairInfo.textContent = lines.join("\n");
      var copyUrlLabel = "LAN Adresini Kopyala (" + primaryUrl + ")";
      var copyUrlBtn = row(body, copyUrlLabel, function () { copyText(copyUrlBtn, copyUrlLabel, primaryUrl); });
      body.insertBefore(copyUrlBtn, qr);
      var copyLinkLabel = "Eşleştirme Bağlantısını Kopyala (lunax://pair)";
      var copyBtn = row(body, copyLinkLabel, function () { copyText(copyBtn, copyLinkLabel, res.payload); });
      body.insertBefore(copyBtn, qr);
      if (res.network && (!res.network.firewall_ok || res.network.wifi_public)) {
        var fwNote = document.createElement("div");
        fwNote.className = "rei-note";
        var warnParts = [];
        if (res.network.wifi_public) warnParts.push("Wi-Fi ağı şu an 'Ortak (Public)' profilinde görünüyor.");
        if (!res.network.firewall_ok) warnParts.push("Windows Güvenlik Duvarında TCP " + res.port + " için gelen izin kuralı yok.");
        warnParts.push("Wi-Fi ile bağlanmak için aşağıdaki butonla port " + res.port + " iznini açın (veya USB kablosu + 'USB Tüneli Aç' kullanın).");
        fwNote.textContent = warnParts.join(" ");
        body.insertBefore(fwNote, qr);
        if (!res.network.firewall_ok) {
          var autoFwBtn = row(body, "Güvenlik Duvarını Otomatik Aç (TCP " + res.port + ")", function () {
            autoFwBtn.disabled = true;
            autoFwBtn.textContent = "Yönetici izni bekleniyor...";
            call("/rei/firewall", {}).then(function (fwRes) {
              if (fwRes && fwRes.firewall_ok) {
                autoFwBtn.textContent = "TCP " + res.port + " Açıldı";
                fwNote.textContent = "Windows Güvenlik Duvarında TCP " + res.port + " izni aktif. Şimdi telefondan QR kodu okutabilirsiniz.";
              } else {
                autoFwBtn.disabled = false;
                autoFwBtn.textContent = "Güvenlik Duvarını Otomatik Aç (TCP " + res.port + ")";
                fwNote.textContent = (fwRes && fwRes.error) ? ("İzin açılamadı: " + fwRes.error) : fwNote.textContent;
              }
            }).catch(function () {
              autoFwBtn.disabled = false;
              autoFwBtn.textContent = "Güvenlik Duvarını Otomatik Aç (TCP " + res.port + ")";
            });
          });
          body.insertBefore(autoFwBtn, qr);
        }
        if (res.network.firewall_cmd) {
          var fwBtnLabel = "Güvenlik Duvarı Komutunu Kopyala (Yönetici PowerShell)";
          var fwBtn = row(body, fwBtnLabel, function () { copyText(fwBtn, fwBtnLabel, res.network.firewall_cmd); });
          body.insertBefore(fwBtn, qr);
        }
      }
      qr.textContent = "";
      var title = document.createElement("p");
      title.textContent = label("rei.pair", "Scan this QR in the Lunax phone app", "Lunax telefon uygulamasında bu QR kodu okut");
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
    var liveBox = document.createElement("div");
    liveBox.className = "rei-hand-live idle";
    body.appendChild(liveBox);
    var guide = document.createElement("div");
    guide.className = "rei-gesture-guide";
    var COMMANDS = [
      ["point", "Sağ İşaret Parmağı", "İmleci yönet (Sol el asla oynatmaz)"],
      ["clutch", "Sağ Yumruk · Debriyaj", "İmleci olduğu yerde dondur (elini yeniden konumla)"],
      ["pinch", "Sol OK (Baş+İşaret)", "Sol tık (basılı tut = sol sürükle)"],
      ["left_v", "Sol V İşareti (İşaret+Orta)", "Sağ tık"],
      ["left_fist", "Sol Yumruk", "Çift sol tık"],
      ["two", "Sağ İki Parmak (V)", "Kaydır + hızlı savurarak sekme değiştir"],
      ["open_palm", "Açık Avuç", "El hazır / Lunax sesli dinlemeyi uyandır"],
      ["thumb_down", "Başparmak Aşağı", "Acil gizlilik (kamera + mikrofonu sustur)"]
    ];
    guide.innerHTML = "<div class='rei-gesture-guide-title'>İki Elli Komutlar Rehberi</div><div class='rei-cmd-grid'></div>";
    var cmdGrid = guide.querySelector(".rei-cmd-grid");
    var cmdRows = {};
    COMMANDS.forEach(function (item) {
      var r = document.createElement("div");
      r.className = "rei-cmd-item" + (item[0] === "clutch" ? " clutch" : "");
      r.dataset.pose = item[0];
      r.innerHTML = "<b></b><span></span>";
      r.querySelector("b").textContent = item[1];
      r.querySelector("span").textContent = item[2];
      cmdGrid.appendChild(r);
      cmdRows[item[0]] = r;
    });
    var largeBtn = null;
    function syncLargeBtn() {
      if (!largeBtn) return;
      var on = !!(G && G.isLargeMode && G.isLargeMode());
      largeBtn.textContent = on ? "Büyük Kamerayı Küçült" : "Büyük Kamera Modu";
    }
    function paintStats() {
      var m = (G && G.getMetrics) ? G.getMetrics() : { targetFps: c.fps, actualFps: 0, lastLatencyMs: 0, extrapolated: 0, running: false, muted: false, handCount: 0, rawPose: "none", rightPose: "none", leftPose: "none", clutchActive: false, leftDragging: false, rawConfidence: 0, lastAction: "", native: false, cameraBackend: "", captureFps: 0, osControl: false, inReiWindow: true, largeMode: false };
      var st = m.modelError || (m.muted ? "Acil sessiz" : (m.running ? (m.native ? "Aktif (Arka Plan · " + (m.cameraBackend || "Yerel") + ")" : "Aktif (Tarayıcı)") : "Kapalı"));
      stats.textContent = "Durum: " + st + " | Kamera: " + (m.captureFps || m.actualFps) + " FPS | İşlem: " + m.actualFps + " FPS | Gecikme: " + m.lastLatencyMs + " ms | Mod: " + (m.twoHandMode === false ? "Tek El" : "İki El") + " (" + (m.osControl ? (m.inReiWindow ? "Masaüstü + Lunax" : "Dış Uygulama") : "Lunax") + ")";
      var rPose = m.rightPose && m.rightPose !== "none" ? m.rightPose : "";
      var lPose = m.leftPose && m.leftPose !== "none" && m.leftPose !== "other" ? m.leftPose : "";
      var activePose = (m.clutchActive ? "clutch" : "") || lPose || rPose || (m.rawPose && m.rawPose !== "none" ? m.rawPose : "");
      if (m.handCount > 0) {
        liveBox.classList.remove("idle");
        var parts = ["Algılanan El: " + m.handCount];
        if (rPose) parts.push("Sağ: " + ((G && G.poseLabel && G.poseLabel(rPose)) || rPose));
        if (lPose) parts.push("Sol: " + ((G && G.poseLabel && G.poseLabel(lPose)) || lPose));
        if (m.lastAction) parts.push("Son: " + ((G && G.poseLabel && G.poseLabel(m.lastAction)) || m.lastAction));
        liveBox.textContent = parts.join(" | ");
      } else {
        liveBox.classList.add("idle");
        liveBox.textContent = "El bekleniyor - elinizi kamera kadrajına getirin." + (m.lastAction ? " Son: " + ((G && G.poseLabel && G.poseLabel(m.lastAction)) || m.lastAction) : "");
      }
      Object.keys(cmdRows).forEach(function (k) {
        var hit = (k === activePose) || (k === rPose) || (k === lPose) || (k === "pinch" && lPose === "left_drag") || (k === "open_palm" && lPose === "left_ready");
        cmdRows[k].classList.toggle("active", !!hit);
      });
      syncLargeBtn();
    }
    paintStats();
    var statTimer = setInterval(function () {
      if (cameraPanel.hidden) { clearInterval(statTimer); return; }
      paintStats();
    }, 250);

    var actRow = document.createElement("div");
    actRow.className = "rei-cam-actions";
    body.appendChild(actRow);
    row(actRow, "Kamerayı Aç", function () {
      if (G && G.start) G.start().then(paintStats);
    });
    row(actRow, "Kamerayı Kapat", function () {
      if (G && G.stop) { G.stop(); paintStats(); }
    });
    row(actRow, "Büyük Kamera Modu", function () {
      if (G && G.setLargeMode) G.setLargeMode(!G.isLargeMode());
      paintStats();
    });
    largeBtn = actRow.lastElementChild;
    syncLargeBtn();
    row(actRow, "Acil Sustur", function () {
      if (G && G.mute) { G.mute(); paintStats(); }
    });
    row(actRow, "El Modelini Yeniden Yükle", function () {
      if (G && G.reloadModel) G.reloadModel().then(paintStats);
    });
    body.appendChild(guide);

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

    addSelect("Baskın (İmleç) El", [
      ["right", "Sağ El (İmleç + Debriyaj) / Sol El (Tık)"],
      ["left", "Sol El (İmleç + Debriyaj) / Sağ El (Tık)"]
    ], c.dominant || "right", function (val) {
      if (G && G.setConfig) G.setConfig({ dominant: val });
    });

    var twoRow = document.createElement("label");
    twoRow.className = "rei-cam-check";
    twoRow.innerHTML = "<input type='checkbox'> <span>İki el modu (Sol el YALNIZCA tık - OK sol, V sağ, Yumruk çift tık)</span>";
    var twoCb = twoRow.querySelector("input");
    twoCb.checked = c.twoHandMode !== false;
    twoCb.onchange = function () {
      if (G && G.setConfig) G.setConfig({ twoHandMode: twoCb.checked });
      paintStats();
    };
    body.appendChild(twoRow);

    var osRow = document.createElement("label");
    osRow.className = "rei-cam-check";
    osRow.innerHTML = "<input type='checkbox'> <span>Uygulama dışında da sistem faresi ve tıklamaları yönet</span>";
    var osCb = osRow.querySelector("input");
    osCb.checked = c.osControl !== false;
    osCb.onchange = function () {
      if (G && G.setConfig) G.setConfig({ osControl: osCb.checked });
      paintStats();
    };
    body.appendChild(osRow);

    var scRow = document.createElement("label");
    scRow.className = "rei-cam-check";
    scRow.innerHTML = "<input type='checkbox'> <span>Klavye kısayollarına izin ver (Ctrl+Tab sekme / Enter)</span>";
    var scCb = scRow.querySelector("input");
    scCb.checked = c.osShortcuts !== false;
    scCb.onchange = function () {
      if (G && G.setConfig) G.setConfig({ osShortcuts: scCb.checked });
      paintStats();
    };
    body.appendChild(scRow);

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

  function closeOtherPanels(keep) {
    document.querySelectorAll(".rei-panel").forEach(function (el) {
      if (el !== keep) el.hidden = true;
    });
  }

  function boot() {
    devices = panel("reiDevices", label("rei.devices", "Devices", "Cihazlar"));
    phone = panel("reiPhone", label("rei.phone", "Phone", "Telefon"));
    cameraPanel = panel("reiCameraPanel", label("rei.camera_panel", "Camera & Hand", "Kamera ve El"));
    // The workspace footer opens these panels too. Expose them before the nav-bar check below,
    // so the buttons still work on layouts that have no .hud-top-right to host the nav buttons.
    window.LunaxPanels = {
      open: function (kind) {
        var map = { devices: [devices, showDevices], phone: [phone, showPhone], camera: [cameraPanel, showCameraPanel] };
        var hit = map[kind];
        if (!hit) return false;
        closeOtherPanels(hit[0]);
        if (hit[0].hidden) hit[1](); else hit[0].hidden = true;
        return true;
      },
    };
    var bar = document.querySelector(".hud-top-right");
    if (!bar) return;
    var wrap = document.createElement("div");
    wrap.className = "rei-nav";
    var a = document.createElement("button");
    a.type = "button";
    a.className = "rei-nav-btn";
    a.dataset.reiPanel = "devices";
    a.textContent = label("rei.devices", "Devices", "Cihazlar");
    a.onclick = function () { closeOtherPanels(devices); if (devices.hidden) showDevices(); else devices.hidden = true; };
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rei-nav-btn";
    b.dataset.reiPanel = "phone";
    b.textContent = label("rei.phone", "Phone", "Telefon");
    b.onclick = function () { closeOtherPanels(phone); if (phone.hidden) showPhone(); else phone.hidden = true; };
    var cBtn = document.createElement("button");
    cBtn.type = "button";
    cBtn.className = "rei-nav-btn";
    cBtn.dataset.reiPanel = "camera";
    cBtn.textContent = label("rei.camera_panel", "Camera & Hand", "Kamera ve El");
    cBtn.onclick = function () { closeOtherPanels(cameraPanel); if (cameraPanel.hidden) showCameraPanel(); else cameraPanel.hidden = true; };
    wrap.appendChild(a);
    wrap.appendChild(b);
    wrap.appendChild(cBtn);
    var faceBtn = document.getElementById("reiFaceBtn");
    if (faceBtn) wrap.appendChild(faceBtn);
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
      if (/QtWebEngine/i.test(navigator.userAgent || "")) return;
      if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) return;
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
