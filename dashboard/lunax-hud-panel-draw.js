/* ==========================================================================
   Lunax HUD "panel" style - canvas drawing (ported from mockup v4).
   Pure drawing: lunax-hud-panel.js owns the layout, data and events and calls
   LunaxHudPanelDraw.frame(ctx, scene) once per animation frame (or once per
   model update with reduced motion). All positions are in stage units
   (1270 x 698); the caller has already applied the scale transform.
   ========================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.LunaxHudPanelDraw = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  var SW = 1270, SH = 698, CX = 640, CY = 330;
  var B = "#38b6ff", BB = "#9fe2ff", O = "#ffb347", G = "#3dffb5", R = "#ff5d6c", W = "#e6f6ff";
  var TAU = Math.PI * 2;
  var L0 = Math.PI * 0.82, L1 = Math.PI * 1.2, R0 = -Math.PI * 0.2, R1 = Math.PI * 0.2;
  // Dock icon index (mockup numbering) per LunaxHud.DOCK icon name.
  var DOCK_ICON = { chat: 0, code: 9, agents: 1, tasks: 2, brain: 3, terminal: 10, camera: 7, connect: 11, settings: 8 };

  var x = null; // current 2D context, set by frame()

  function rgba(h, a) {
    var n = parseInt(h.slice(1), 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function arc(X, Y, r, a0, a1, w, c) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.arc(X, Y, Math.max(0, r), a0, a1); x.stroke(); }
  function segs(X, Y, r, n, gap, w, c, rot, fr) {
    var k = TAU / n, lim = n * (fr || 1);
    for (var i = 0; i < lim; i++) arc(X, Y, r, rot + i * k, rot + (i + 1) * k - gap, w, c);
  }
  function txt(t, X, Y, sz, c, al, wt) {
    x.font = (wt || 400) + " " + sz + "px ui-monospace,Consolas,monospace";
    x.fillStyle = c; x.textAlign = al || "center"; x.fillText(String(t), X, Y);
  }
  function glowOn(c, b) { x.shadowColor = c; x.shadowBlur = b; }
  function glowOff() { x.shadowBlur = 0; }
  function near(S, X, Y, Rd) { return Math.max(0, 1 - Math.hypot(X - S.mx, Y - S.my) / Rd); }
  function sector(X, Y, r0, r1, a0, a1) { x.beginPath(); x.arc(X, Y, r1, a0, a1); x.arc(X, Y, r0, a1, a0, true); x.closePath(); }
  function inSector(S, r0, r1, a0, a1) {
    var d = Math.hypot(S.mx - CX, S.my - CY), a = Math.atan2(S.my - CY, S.mx - CX);
    if (a < a0) a += TAU;
    return d > r0 && d < r1 && a > a0 && a < a1;
  }
  function clip(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "." : s; }
  function rr(X, Y, w, h, r) { if (x.roundRect) x.roundRect(X, Y, w, h, r); else x.rect(X, Y, w, h); }

  function statusColor(st) {
    if (st === "awaiting_approval") return O;
    if (st === "error" || st === "failed") return R;
    if (st === "running" || st === "planning") return B;
    return rgba(B, 0.5);
  }

  function icon(i, X, Y, c) {
    x.save(); x.translate(X, Y); x.strokeStyle = c; x.fillStyle = c; x.lineWidth = 1.8; x.beginPath();
    var k, q;
    switch (i) {
      case 0: rr(-11, -9, 22, 14, 4); x.moveTo(-4, 5); x.lineTo(-8, 11); x.lineTo(2, 5); break;
      case 1: [[0, -9], [-9, 6], [9, 6]].forEach(function (p) { x.moveTo(p[0] + 3.5, p[1]); x.arc(p[0], p[1], 3.5, 0, 7); x.moveTo(0, 0); x.lineTo(p[0] * 0.6, p[1] * 0.6); }); x.moveTo(3, 0); x.arc(0, 0, 3, 0, 7); break;
      case 2: for (k = 0; k < 3; k++) { x.moveTo(-10, -7 + k * 7); x.lineTo(-7, -4 + k * 7); x.lineTo(-3, -10 + k * 7); x.moveTo(1, -6 + k * 7); x.lineTo(11, -6 + k * 7); } break;
      case 3: for (k = 0; k < 6; k++) { q = k * Math.PI / 3; x.moveTo(0, 0); x.lineTo(Math.cos(q) * 10, Math.sin(q) * 10); } x.moveTo(13, 0); x.arc(0, 0, 13, 0, 7); break;
      case 7: rr(-11, -6, 22, 15, 3); x.moveTo(5, 1.5); x.arc(0, 1.5, 5, 0, 7); x.moveTo(-5, -6); x.lineTo(-3, -9); x.lineTo(3, -9); x.lineTo(5, -6); break;
      case 8: for (k = 0; k < 8; k++) { q = k * Math.PI / 4; x.moveTo(Math.cos(q) * 8, Math.sin(q) * 8); x.lineTo(Math.cos(q) * 12, Math.sin(q) * 12); } x.moveTo(8, 0); x.arc(0, 0, 8, 0, 7); x.moveTo(3, 0); x.arc(0, 0, 3, 0, 7); break;
      case 9: x.moveTo(-5, -8); x.lineTo(-12, 0); x.lineTo(-5, 8); x.moveTo(5, -8); x.lineTo(12, 0); x.lineTo(5, 8); x.moveTo(2, -10); x.lineTo(-2, 10); break;
      case 10: x.rect(-12, -9, 24, 18); x.moveTo(-7, -3); x.lineTo(-3, 0); x.lineTo(-7, 3); x.moveTo(-1, 4); x.lineTo(6, 4); break;
      case 11: x.moveTo(-4, -12); x.lineTo(-4, -6); x.moveTo(4, -12); x.lineTo(4, -6); rr(-8, -6, 16, 9, 3); x.moveTo(0, 3); x.lineTo(0, 12); break;
    }
    x.stroke(); x.restore();
  }

  /* ---------------- background + chrome ---------------- */

  function background(S) {
    x.clearRect(0, 0, SW, SH);
    x.strokeStyle = "rgba(56,182,255,.045)"; x.lineWidth = 1;
    var i;
    for (i = 0; i < SW; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, SH); x.stroke(); }
    for (i = 0; i < SH; i += 32) { x.beginPath(); x.moveTo(0, i); x.lineTo(SW, i); x.stroke(); }
    if (S.mx > 0) {
      var g = x.createRadialGradient(S.mx, S.my, 0, S.mx, S.my, 170);
      g.addColorStop(0, "rgba(56,182,255,.10)"); g.addColorStop(1, "rgba(56,182,255,0)");
      x.fillStyle = g; x.fillRect(0, 0, SW, SH);
    }
    // top ruler
    x.strokeStyle = rgba(B, 0.5); x.beginPath(); x.moveTo(0, 14); x.lineTo(SW, 14); x.stroke();
    for (i = 1; i <= 30; i++) {
      var X = i * 41.5 - 20;
      x.beginPath(); x.moveTo(X, 14); x.lineTo(X, 20); x.stroke();
      txt(String(i).padStart(2, "0"), X, 11, 8, rgba(B, 0.6));
    }
  }

  function dials(S) {
    var t = S.t, e = S.e, now = S.now, d = S.L.date, td = S.L.task;
    // date dial -> calendar question
    var k = near(S, d.x, d.y, 90), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    segs(d.x, d.y, 46 * e, 40, 0.05, 2, rgba(B, 0.5 + k * 0.4), t * 0.0002);
    arc(d.x, d.y, 40 * e, -Math.PI / 2, -Math.PI / 2 + TAU * (now.getDate() / dim), 4, BB);
    arc(d.x, d.y, 34 * e, 0, 7, 1, rgba(B, 0.4));
    txt(S.labels.month, d.x, d.y - 8, 9, rgba(BB, 0.9), "center", 600);
    glowOn(B, 10); txt(String(now.getDate()).padStart(2, "0"), d.x, d.y + 16, 24, W, "center", 700); glowOff();
    // big clock + weekday
    glowOn(B, 12); txt(S.labels.clock, 122, 70, 30, W, "left", 400); glowOff();
    txt(S.labels.weekday, 122, 88, 11, rgba(B, 0.75), "left", 400);
    // task dial -> tasks page (no task count in the model: NO_DATA)
    var tk = near(S, td.x, td.y, 100);
    segs(td.x, td.y, 52 * e, 30, 0.06, 2, rgba(B, 0.45 + tk * 0.4), -t * 0.0003);
    arc(td.x, td.y, 45 * e, 0, 7, 6, rgba(B, 0.12 + tk * 0.15));
    glowOn(B, 12); txt(S.labels.taskValue, td.x, td.y + 8, 26, W, "center", 700); glowOff();
    txt(S.labels.task, td.x, td.y + 24, 8, rgba(BB, 0.85), "center", 600);
    // brand plate + seconds clock
    x.globalAlpha = e; x.strokeStyle = rgba(B, 0.6); x.lineWidth = 1.2; x.beginPath();
    x.moveTo(540, 26); x.lineTo(740, 26); x.lineTo(726, 50); x.lineTo(554, 50); x.closePath();
    x.fillStyle = rgba(B, 0.08); x.fill(); x.stroke();
    glowOn(B, 16); txt("L U N A X", 640, 45, 18, BB, "center", 800); glowOff(); x.globalAlpha = 1;
    txt(S.labels.clockSec, CX, CY - 150, 13, rgba(BB, 0.9), "center", 600);
  }

  /* ---------------- wings, agents, core ---------------- */

  function wings(S) {
    var e = S.e, hl = inSector(S, 150, 310, L0, L1), hr = inSector(S, 150, 300, R0, R1) || (S.mx > 880 && S.mx < 1040 && S.my > 200 && S.my < 470);
    S.wingHover = hl;
    x.globalAlpha = e;
    sector(CX, CY, 150, 310 * e, L0, L1); x.fillStyle = rgba(B, hl ? 0.1 : 0.05); x.fill();
    x.strokeStyle = rgba(B, hl ? 0.8 : 0.45); x.lineWidth = 1.2; x.stroke();
    sector(CX, CY, 300, 310 * e, L0, L1); x.fillStyle = rgba(B, 0.25); x.fill();
    segs(CX, CY, 162, 90, 0.015, 6, rgba(B, 0.18), 0, 0.999);
    for (var k = 0; k <= 8; k++) {
      var q = L0 + (L1 - L0) * k / 8;
      x.strokeStyle = rgba(B, 0.25); x.lineWidth = 1; x.beginPath();
      x.moveTo(CX + Math.cos(q) * 300, CY + Math.sin(q) * 300); x.lineTo(CX + Math.cos(q) * 318, CY + Math.sin(q) * 318); x.stroke();
    }
    x.save(); x.translate(CX + Math.cos(L0 - 0.03) * 230, CY + Math.sin(L0 - 0.03) * 230); x.rotate(L0 - 0.03 - Math.PI * 1.5);
    txt(S.labels.wing, 0, 0, 10, rgba(B, 0.9), "center", 700); x.restore();
    sector(CX, CY, 150, 260 * e, R0, R1); x.fillStyle = rgba(B, hr ? 0.1 : 0.05); x.fill();
    x.strokeStyle = rgba(B, hr ? 0.8 : 0.45); x.lineWidth = 1.2; x.stroke();
    segs(CX, CY, 250, 60, 0.02, 8, rgba(B, 0.16), R0, 0.999);
    x.globalAlpha = 1;
    if (!S.L.agents.length) txt(S.labels.empty, CX - 230, CY + 4, 10, rgba(BB, 0.7), "center", 400);
  }

  function quickMenu(S) {
    var n = S.L.quick.length;
    S.L.quick.forEach(function (it, i) {
      var Y = it.y + 4, X = 905, hv = S.hover === it;
      var q = R0 + (R1 - R0) * (i + 0.5) / n, ex = CX + Math.cos(q) * 262, ey = CY + Math.sin(q) * 262;
      x.strokeStyle = rgba(B, hv ? 0.9 : 0.3); x.lineWidth = 1; x.beginPath();
      x.moveTo(ex, ey); x.lineTo(X - 24, Y - 4); x.lineTo(X - 8, Y - 4); x.stroke();
      x.fillStyle = hv ? BB : rgba(B, 0.5); x.fillRect(X - 6, Y - 8, 6, 6);
      if (hv) { x.fillStyle = rgba(B, 0.18); x.fillRect(X + 4, Y - 14, 126, 18); glowOn(B, 8); }
      txt(S.labels.quick[i] || "", X + 8, Y, 11, hv ? W : rgba(BB, 0.75 * S.e), "left", hv ? 700 : 400); glowOff();
    });
  }

  function agents(S) {
    var t = S.t, motion = !S.reduced, hov = null;
    S.pulses = (S.pulses || []).filter(function (p) { return p.it.agent && (p.k += 0.02) < 1; });
    S.L.agents.forEach(function (it, idx) {
      var a = it.agent, c = statusColor(a.status), q = it.q;
      var ax = it.x + (motion ? Math.cos(q + Math.PI / 2) * Math.sin(t * 0.0008 + idx) * 2 : 0);
      var ay = it.y + (motion ? Math.sin(q + Math.PI / 2) * Math.sin(t * 0.0008 + idx) * 2 : 0);
      it.dx = ax; it.dy = ay;
      x.strokeStyle = a.status === "awaiting_approval" ? rgba(O, 0.35) : rgba(B, 0.25); x.lineWidth = 1; x.beginPath();
      x.moveTo(CX + Math.cos(q) * 118, CY + Math.sin(q) * 118);
      x.quadraticCurveTo(CX + Math.cos(q + 0.06) * 170, CY + Math.sin(q + 0.06) * 170, ax, ay); x.stroke();
      if (motion && (a.status === "running" || a.status === "planning") && Math.random() < 0.04) S.pulses.push({ it: it, k: 0 });
    });
    S.pulses.forEach(function (p) {
      var q = p.it.q, r = 118 + (Math.hypot(p.it.x - CX, p.it.y - CY) - 118) * p.k;
      glowOn(B, 10); x.fillStyle = W; x.beginPath(); x.arc(CX + Math.cos(q) * r, CY + Math.sin(q) * r, 2, 0, 7); x.fill(); glowOff();
    });
    S.L.agents.forEach(function (it, idx) {
      var a = it.agent, ax = it.dx, ay = it.dy, k = near(S, ax, ay, 60), c = statusColor(a.status), sc = (1 + k * 0.45) * S.e;
      var appr = a.status === "awaiting_approval", busy = a.status === "running" || a.status === "planning";
      if (S.hover === it) hov = it;
      x.save(); x.translate(ax, ay); x.scale(sc, sc);
      x.fillStyle = "rgba(3,20,43,.92)"; x.beginPath();
      for (var i = 0; i < 6; i++) { var h = Math.PI / 3 * i; x.lineTo(Math.cos(h) * 15, Math.sin(h) * 15); }
      x.closePath(); x.fill(); x.strokeStyle = c; x.lineWidth = 1.2; x.stroke();
      if (appr) arc(0, 0, 18, 0, TAU, 2, O);
      else if (busy) { var s0 = motion ? t * 0.004 + idx : -Math.PI / 2; arc(0, 0, 18, s0, s0 + 2.2, 2, c); }
      var bob = motion ? Math.sin(t * 0.008 + idx) * 1.2 : 0, bl = motion && (t / 1000 + idx * 0.7) % 3.2 < 0.1 ? 0.4 : 2.2;
      x.fillStyle = c; x.fillRect(-5, -4 + bob, 10, 7);
      x.fillStyle = "#03142b"; x.fillRect(-3, -2 + bob, 2, bl); x.fillRect(1, -2 + bob, 2, bl);
      x.strokeStyle = c; x.lineWidth = 1; x.beginPath(); x.moveTo(0, -4 + bob); x.lineTo(0, -8 + bob);
      if (busy) { var w = motion ? Math.sin(t * 0.018 + idx) * 2.5 : 1.5; x.moveTo(-5, bob); x.lineTo(-8, w + bob); x.moveTo(5, bob); x.lineTo(8, -w + bob); }
      x.stroke(); x.restore();
      if (S.wingHover || k > 0.2) txt(clip(a.label, 16), ax, ay + 28, 8, c, "center", 600);
    });
    var m = S.L.more;
    if (m) {
      var mh = S.hover === m;
      x.fillStyle = "rgba(3,20,43,.92)"; x.beginPath(); x.arc(m.x, m.y, m.r - 4, 0, TAU); x.fill();
      arc(m.x, m.y, m.r - 4, 0, TAU, 1.2, mh ? BB : rgba(B, 0.7));
      if (mh) glowOn(B, 10);
      txt("+" + S.L.overflow, m.x, m.y + 4, 11, mh ? W : BB, "center", 700); glowOff();
    }
    if (hov) callout(S, hov);
  }

  function callout(S, it) {
    var a = it.agent, c = statusColor(a.status), ax = it.dx, ay = it.dy;
    var ex = ax - 30, ey = ay - 34, fx = ex - 50, w = 196, h = 74, bx = Math.max(4, fx - w), by = Math.max(24, ey - h / 2);
    x.strokeStyle = c; x.lineWidth = 1; x.beginPath(); x.moveTo(ax, ay); x.lineTo(ex, ey); x.lineTo(fx, ey); x.stroke();
    x.fillStyle = "rgba(3,20,43,.95)"; x.fillRect(bx, by, w, h); x.strokeStyle = c; x.strokeRect(bx, by, w, h);
    x.fillStyle = c; x.fillRect(bx + w - 3, by, 3, h);
    txt(clip(a.label, 22), bx + 10, by + 17, 12, W, "left", 700);
    txt(clip([a.provider, a.model].filter(Boolean).join(" / "), 28), bx + 10, by + 33, 10, rgba(BB, 0.8), "left");
    var hud = typeof window !== "undefined" ? window.LunaxHud : null;
    txt(clip(hud && hud.statusText ? hud.statusText(a.status) : a.status, 28), bx + 10, by + 48, 10, a.status === "running" ? G : c, "left");
    if (a.activity) txt(clip(a.activity, 28), bx + 10, by + 63, 9, rgba(BB, 0.6), "left");
  }

  function core(S) {
    var t = S.t, e = S.e, k = near(S, CX, CY, 180), i, q;
    for (i = 0; i < 120; i++) {
      q = i / 120 * TAU; var r1 = 128 * e, l = i % 10 === 0 ? 9 : 3;
      x.strokeStyle = rgba(B, i % 10 === 0 ? 0.7 : 0.3); x.lineWidth = 1; x.beginPath();
      x.moveTo(CX + Math.cos(q) * r1, CY + Math.sin(q) * r1); x.lineTo(CX + Math.cos(q) * (r1 + l), CY + Math.sin(q) * (r1 + l)); x.stroke();
    }
    segs(CX, CY, 118 * e, 36, 0.04, 3, rgba(B, 0.5 + k * 0.3), t * 0.00025);
    arc(CX, CY, 108 * e, -t * 0.0006, -t * 0.0006 + 2.1, 5, rgba(BB, 0.55));
    arc(CX, CY, 108 * e, -t * 0.0006 + 3.4, -t * 0.0006 + 4.2, 5, rgba(BB, 0.3));
    x.setLineDash([2, 5]); arc(CX, CY, 94 * e, 0, 7, 1, rgba(B, 0.45)); x.setLineDash([]);
    segs(CX, CY, 80 * e, 6, 0.3, 10, rgba(B, 0.15 + k * 0.1), -t * 0.0003);
    var pu = S.reduced ? 1 : 1 + Math.sin(t * 0.003) * 0.05, cr = 56 * pu * e;
    var g = x.createRadialGradient(CX, CY, 0, CX, CY, Math.max(1, cr * 1.7));
    g.addColorStop(0, "rgba(220,245,255,.95)"); g.addColorStop(0.3, "rgba(56,182,255,.55)"); g.addColorStop(1, "rgba(56,182,255,0)");
    x.fillStyle = g; x.beginPath(); x.arc(CX, CY, cr * 1.7, 0, 7); x.fill();
    for (i = 0; i < 10; i++) { q = i / 10 * TAU + t * 0.0007; arc(CX, CY, cr * 0.78, q, q + 0.4, 3, rgba(BB, 0.7)); }
    x.fillStyle = "#021226"; x.beginPath(); x.arc(CX, CY, cr * 0.6, 0, 7); x.fill(); x.strokeStyle = BB; x.lineWidth = 1.2; x.stroke();
    glowOn(B, 14); txt(S.labels.coreValue, CX, CY + 9, 26, W, "center", 700); glowOff();
    txt(S.labels.core, CX, CY + 24, 7, rgba(BB, 0.9), "center", 600);
    // honest bars under the left wing: ready models and pending approvals
    var X = 400, Y = 520, pr = S.labels.providerRatio;
    txt(S.labels.providers, X, Y, 9, rgba(B, 0.8), "left", 600);
    x.fillStyle = rgba(B, 0.18); x.fillRect(X + 130, Y - 8, 120, 8);
    if (pr !== null) { x.fillStyle = B; x.fillRect(X + 130, Y - 8, 120 * pr * e, 8); }
    txt(S.labels.providerValue, X + 258, Y, 9, BB, "left", 700);
    txt(S.labels.approvals, X, Y + 22, 9, rgba(B, 0.8), "left", 600);
    txt(S.labels.approvalValue, X + 258, Y + 22, 9, S.labels.approvalHot ? O : BB, "left", 700);
  }

  function dock(S) {
    var t = S.t, e = S.e;
    S.L.dock.forEach(function (it, i) {
      var X = it.x, Y = it.y, k = near(S, X, Y, 70), hv = S.hover === it;
      var ck = S.click && S.click.it === it ? Math.max(0, 1 - (t - S.click.t) / 600) : 0, sc = (1 + k * 0.18 + ck * 0.15) * e;
      x.save(); x.translate(X, Y); x.scale(sc, sc); x.translate(-X, -Y);
      x.fillStyle = rgba("#03142b", 0.9); x.beginPath(); x.arc(X, Y, 34, 0, 7); x.fill();
      segs(X, Y, 36, 3, 0.5, 3, rgba(B, 0.5 + k * 0.5), t * (0.0006 + k * 0.004) + i);
      segs(X, Y, 30, 24, 0.08, 1.5, rgba(B, 0.25 + k * 0.4), -t * 0.0004);
      arc(X, Y, 25, 0, 7, 1, rgba(BB, 0.3 + k * 0.5));
      if (hv) glowOn(B, 14);
      icon(DOCK_ICON[it.icon] != null ? DOCK_ICON[it.icon] : 0, X, Y, hv ? BB : rgba(B, 0.85)); glowOff();
      if (ck > 0) { x.globalAlpha = ck; arc(X, Y, 36 + (1 - ck) * 30, 0, 7, 2, BB); x.globalAlpha = 1; }
      x.restore();
      txt(S.labels.dock[i] || "", X, Y + 50, 9, rgba(B, 0.35 + k * 0.65), "center", 600);
    });
  }

  function reticle(S) {
    if (S.mx <= 0) return;
    x.strokeStyle = rgba(BB, 0.7); x.lineWidth = 1;
    for (var i = 0; i < 3; i++) { var q = i * TAU / 3 + S.t * 0.003; x.beginPath(); x.arc(S.mx, S.my, 14, q, q + 1.2); x.stroke(); }
    txt((S.mx | 0) + "." + (S.my | 0), S.mx + 20, S.my - 10, 8, rgba(B, 0.7), "left");
  }

  // scene: { t, e, mx, my, now, reduced, hover, click, L (layout), labels, pulses }
  function frame(ctx, S) {
    x = ctx;
    background(S); dials(S); wings(S); quickMenu(S); agents(S); core(S); dock(S); reticle(S);
    x = null;
  }

  return { SW: SW, SH: SH, CX: CX, CY: CY, L0: L0, L1: L1, R0: R0, R1: R1, frame: frame };
});
