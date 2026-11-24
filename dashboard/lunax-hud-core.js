/* Lunax HUD controller + core ring canvas (dashboard/lunax-hud-core.js).
   Manages the obsidian-cyan HUD overlay theme (`rei.hud = "lunax" | "classic"`) independently
   of Light/Dark scheduling (`rei.theme`), and renders a 60fps canvas core ring behind `.hud-center`.
   A value stored by older builds is migrated to "lunax" on read (LEGACY_HUD).
*/
(function () {
  "use strict";
  var HUD_KEY = "rei.hud";
  var PREFER_KEY = "rei.hud.prefer";
  var root = document.documentElement;
  var THEME_DARK_HUD = "#050a14";
  var LEGACY_HUD = "j" + "arvis";

  function readHud(k) {
    var v = null;
    try { v = localStorage.getItem(k); } catch (e) { return null; }
    if (v === LEGACY_HUD) { v = "lunax"; writeHud(k, v); }
    return v;
  }
  function writeHud(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  function hudMode() {
    return readHud(HUD_KEY) === "classic" ? "classic" : "lunax";
  }
  function isLunax() {
    return hudMode() === "lunax";
  }

  function syncHudAttr() {
    var j = isLunax();
    if (j) root.setAttribute("data-hud", "lunax");
    else root.removeAttribute("data-hud");
    try {
      var m = document.querySelector('meta[name="theme-color"]');
      if (m && j) m.setAttribute("content", THEME_DARK_HUD);
    } catch (e) {}
    return j;
  }

  function emitHud() {
    var j = isLunax();
    var light = !j && !!(window.reiTheme && window.reiTheme.isLight && window.reiTheme.isLight());
    try {
      window.dispatchEvent(new CustomEvent("rei-hud-change", { detail: { lunax: j, mode: hudMode() } }));
      window.dispatchEvent(new CustomEvent("rei-theme-change", { detail: { light: light, hud: hudMode() } }));
    } catch (e) {}
  }

  function setHudMode(m, silent) {
    var target = m === "classic" ? "classic" : "lunax";
    writeHud(HUD_KEY, target);
    writeHud(PREFER_KEY, target);
    syncHudAttr();
    if (!silent && window.ReiSound && window.ReiSound.play) {
      try { window.ReiSound.play(target === "lunax" ? "hud_open" : "tick"); } catch (e) {}
    }
    emitHud();
    if (_core) _core.syncVisibility();
  }

  window.reiHud = {
    mode: hudMode,
    isLunax: isLunax,
    // Deprecated alias, kept for one release so older callers keep working.
    isJarvis: isLunax,
    setMode: setHudMode,
  };

  // Sync top-bar Sun/Moon toggle cleanly: clicking to go Light leaves the Lunax HUD briefly
  // so Light mode shows bright paper; toggling back to Dark restores the Lunax HUD if preferred.
  var _topToggleArmed = 0;
  function wireTopToggle() {
    var btn = document.getElementById("themeToggle");
    if (!btn || btn._lunaxBound) return;
    btn._lunaxBound = true;
    btn.addEventListener("pointerdown", function () { _topToggleArmed = Date.now(); }, true);
    btn.addEventListener("click", function () { _topToggleArmed = Date.now(); }, true);
    window.addEventListener("rei-theme-change", function (e) {
      if (Date.now() - _topToggleArmed > 600) return;
      _topToggleArmed = 0;
      var toLight = !!(e && e.detail && e.detail.light);
      if (toLight && isLunax()) {
        writeHud(PREFER_KEY, "lunax");
        writeHud(HUD_KEY, "classic");
        syncHudAttr();
        if (_core) _core.syncVisibility();
      } else if (!toLight && readHud(PREFER_KEY) !== "classic") {
        writeHud(HUD_KEY, "lunax");
        syncHudAttr();
        if (_core) _core.syncVisibility();
      }
    });
    window.addEventListener("storage", function (e) {
      if (e.key === HUD_KEY) { syncHudAttr(); emitHud(); if (_core) _core.syncVisibility(); }
    });
  }

  // ---- Core ring canvas inside .hud-center ----
  var STATE_SPEC = {
    idle:      { color: [0, 229, 255],   accent: [56, 189, 248], speed: 0.22, pulse: 0.28, ringAlpha: 0.42 },
    listening: { color: [0, 229, 255],   accent: [16, 232, 155], speed: 0.65, pulse: 0.65, ringAlpha: 0.72 },
    hearing:   { color: [16, 232, 155],  accent: [0, 229, 255],  speed: 0.95, pulse: 0.85, ringAlpha: 0.86 },
    thinking:  { color: [0, 229, 255],   accent: [129, 140, 248], speed: 1.75, pulse: 0.78, ringAlpha: 0.82 },
    writing:   { color: [56, 189, 248],  accent: [0, 229, 255],  speed: 1.45, pulse: 0.72, ringAlpha: 0.76 },
    speaking:  { color: [34, 211, 238],  accent: [103, 232, 249], speed: 1.25, pulse: 0.92, ringAlpha: 0.88 },
    gesture:   { color: [255, 158, 44],  accent: [0, 229, 255],  speed: 1.15, pulse: 0.82, ringAlpha: 0.84 },
    clutch:    { color: [255, 158, 44],  accent: [255, 195, 90], speed: 0.45, pulse: 0.55, ringAlpha: 0.78 },
    error:     { color: [255, 59, 78],   accent: [255, 130, 80], speed: 2.1,  pulse: 1.0,  ringAlpha: 0.92 },
    alert:     { color: [255, 59, 78],   accent: [255, 158, 44], speed: 1.85, pulse: 0.95, ringAlpha: 0.90 },
    estop:     { color: [255, 59, 78],   accent: [255, 59, 78],  speed: 0.0,  pulse: 0.85, ringAlpha: 0.88 },
  };

  function rgba(rgb, a) {
    return "rgba(" + Math.round(rgb[0]) + "," + Math.round(rgb[1]) + "," + Math.round(rgb[2]) + "," + a.toFixed(3) + ")";
  }
  function lerp(a, b, k) { return a + (b - a) * k; }

  function createCore() {
    var center = document.querySelector(".hud-center");
    if (!center) return null;
    var canvas = document.getElementById("lunaxArcCore");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.id = "lunaxArcCore";
      canvas.setAttribute("aria-hidden", "true");
      var sf = document.getElementById("starfield");
      if (sf && sf.nextSibling) center.insertBefore(canvas, sf.nextSibling);
      else center.insertBefore(canvas, center.firstChild);
    }

    var ctx = canvas.getContext("2d");
    if (!ctx) return null;
    var w = 0, h = 0, dpr = 1;
    var angle1 = 0, angle2 = 0, phase = 0;
    var targetState = "idle";
    var curColor = STATE_SPEC.idle.color.slice();
    var curAccent = STATE_SPEC.idle.accent.slice();
    var curSpeed = STATE_SPEC.idle.speed;
    var curPulse = STATE_SPEC.idle.pulse;
    var curAlpha = STATE_SPEC.idle.ringAlpha;
    var rafId = 0, lastT = 0;
    var reduceMotion = false;
    try {
      var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      reduceMotion = !!mq.matches;
      mq.addEventListener("change", function (ev) { reduceMotion = !!ev.matches; });
    } catch (e) {}

    function resize() {
      var rect = center.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(120, Math.round(rect.width));
      h = Math.max(120, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
    }

    function drawFrame(now) {
      rafId = 0;
      if (!isLunax() || document.hidden) return;
      if (!w || !h) resize();
      var dt = lastT ? Math.min(0.08, (now - lastT) / 1000) : 0.016;
      lastT = now;

      var spec = STATE_SPEC[targetState] || STATE_SPEC.idle;
      var k = 1 - Math.exp(-dt * 5.5);
      for (var i = 0; i < 3; i++) {
        curColor[i] = lerp(curColor[i], spec.color[i], k);
        curAccent[i] = lerp(curAccent[i], spec.accent[i], k);
      }
      curSpeed = lerp(curSpeed, spec.speed, k);
      curPulse = lerp(curPulse, spec.pulse, k);
      curAlpha = lerp(curAlpha, spec.ringAlpha, k);

      if (!reduceMotion) {
        angle1 += dt * curSpeed;
        angle2 -= dt * (curSpeed * 1.45 + 0.14);
        phase += dt * (1.8 + curPulse * 3.0);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      var cx = w * 0.5;
      var cy = h * 0.45;
      var baseR = Math.max(68, Math.min(w, h) * 0.24);
      var breath = reduceMotion ? 0 : Math.sin(phase) * (0.04 + 0.045 * curPulse);

      // Soft ambient core bloom
      var glow = ctx.createRadialGradient(cx, cy, baseR * 0.08, cx, cy, baseR * 1.65);
      glow.addColorStop(0, rgba(curColor, 0.17 * curAlpha));
      glow.addColorStop(0.42, rgba(curAccent, 0.06 * curAlpha));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Outer faint dashed telemetry perimeter
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle1 * 0.55);
      ctx.strokeStyle = rgba(curColor, 0.20 * curAlpha);
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 1.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 24 segmented core ring (rotating clockwise)
      var segs = 24;
      var segR = baseR * (0.98 + breath * 0.35);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle1);
      for (var s = 0; s < segs; s++) {
        var a0 = (s / segs) * Math.PI * 2 + 0.045;
        var a1 = ((s + 1) / segs) * Math.PI * 2 - 0.045;
        var hot = (s % 6 === 0);
        ctx.strokeStyle = rgba(hot ? curAccent : curColor, (hot ? 0.62 : 0.28) * curAlpha);
        ctx.lineWidth = hot ? 3.2 : 1.9;
        ctx.beginPath();
        ctx.arc(0, 0, segR, a0, a1);
        ctx.stroke();
      }
      ctx.restore();

      // Middle counter-rotating dual arc scanner
      var midR = baseR * (0.74 - breath * 0.2);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle2);
      ctx.strokeStyle = rgba(curAccent, 0.55 * curAlpha);
      ctx.lineWidth = 1.6;
      for (var d = 0; d < 3; d++) {
        var da = d * (Math.PI * 2 / 3);
        ctx.beginPath();
        ctx.arc(0, 0, midR, da, da + 1.05);
        ctx.stroke();
      }
      // 12 precision crosshair ticks on mid circle
      ctx.strokeStyle = rgba(curColor, 0.34 * curAlpha);
      ctx.lineWidth = 1;
      for (var tk = 0; tk < 12; tk++) {
        var ang = (tk / 12) * Math.PI * 2;
        var rA = midR - 5, rB = midR + (tk % 3 === 0 ? 7 : 3);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * rA, Math.sin(ang) * rA);
        ctx.lineTo(Math.cos(ang) * rB, Math.sin(ang) * rB);
        ctx.stroke();
      }
      ctx.restore();

      // Inner triangular containment ring + pulsating core
      var innerR = baseR * (0.46 + breath * 0.45);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = rgba(curColor, 0.64 * curAlpha);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, innerR, 0, Math.PI * 2);
      ctx.stroke();

      var coreGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, innerR * 0.65);
      coreGrad.addColorStop(0, "rgba(235, 252, 255, " + (0.65 * curAlpha).toFixed(3) + ")");
      coreGrad.addColorStop(0.45, rgba(curColor, 0.32 * curAlpha));
      coreGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, innerR * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (!reduceMotion) schedule();
    }

    function schedule() {
      if (rafId || !isLunax() || document.hidden) return;
      rafId = window.requestAnimationFrame(drawFrame);
    }

    function syncVisibility() {
      var show = isLunax();
      canvas.style.display = show ? "block" : "none";
      if (show) {
        resize();
        lastT = 0;
        if (reduceMotion) drawFrame(performance.now());
        else schedule();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function setState(st) {
      targetState = STATE_SPEC[st] ? st : "idle";
      if (reduceMotion && isLunax()) drawFrame(performance.now());
    }

    try {
      if (window.ResizeObserver) {
        new ResizeObserver(function () { resize(); }).observe(center);
      } else {
        window.addEventListener("resize", resize);
      }
    } catch (e) {
      window.addEventListener("resize", resize);
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && isLunax()) { lastT = 0; schedule(); }
    });
    window.addEventListener("rei:gesture", function () {
      setState("gesture");
      setTimeout(function () { if (targetState === "gesture") setState("idle"); }, 900);
    });

    syncVisibility();
    return { setState: setState, syncVisibility: syncVisibility };
  }

  var _core = null;
  window.ReiArcCore = {
    setState: function (st) { if (_core) _core.setState(st); },
  };

  function boot() {
    syncHudAttr();
    wireTopToggle();
    _core = createCore();
  }

  syncHudAttr();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
