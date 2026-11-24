/* ==========================================================================
   Lunax HUD "orbit" home style (from mockup v2).
   Canvas: degree ring, rotating rings, radar sweep, the Lunax core (`mind`)
   and up to 16 agents on orbit slots, then a "+N" hotspot (`go:teams`).
   DOM: four corner panels that assemble when the mouse comes near (agents
   `go:teams`, approvals with approve/deny acts, providers `go:models`, quick
   commands `ask:hud.q.*`) and the shared 9-button dock row.
   Numbers come only from HudModel.summary; a null shows LunaxHud.NO_DATA.
   Reduced motion: no sweep, no pulses, no rAF loop, one static frame per update.
   ========================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof root === "object") {
    root.LunaxHudOrbit = api;
    if (root.LunaxHud && typeof root.LunaxHud.register === "function") root.LunaxHud.register("orbit", api.renderer);
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (root) {
  "use strict";

  var CAP = 16;
  var SLOTS = 16;
  var DOCK_H = 64;
  var C1 = "#3fe8ff", C2 = "#ff9b3d", CG = "#2bffb0", CR = "#ff5d6c", CM = "#4b8696";
  var TAU = Math.PI * 2;

  var S = null; // live state while mounted

  /* ---------------- helpers ---------------- */

  function tw(k) { return S && S.api && typeof S.api.t === "function" ? S.api.t(k) : k; }
  function noData() { return (root && root.LunaxHud && root.LunaxHud.NO_DATA) || "–"; }
  function dash(v) { return typeof v === "number" && isFinite(v) ? String(v) : noData(); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function cut(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function rgba(h, a) { var n = parseInt(h.slice(1), 16); return "rgba(" + (n >> 16) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")"; }

  function isWorking(a) { return a.status === "running" || a.status === "planning"; }
  function agentColor(a) {
    if (a.status === "awaiting_approval" || a.approvals > 0) return C2;
    if (a.status === "error" || a.status === "failed") return CR;
    return isWorking(a) ? C1 : CM;
  }
  function agentTip(a) {
    var eng = a.provider + (a.model ? " / " + a.model : "");
    return a.label + (eng ? " · " + tw("hud.lbl.engine") + ": " + eng : "") + (a.activity ? " · " + a.activity : "");
  }

  /* ---------------- layout (pure) ---------------- */

  function geom(w, h) {
    var W = Math.max(1, +w || 0);
    var H = Math.max(1, +h || 0);
    var usable = H > 420 ? H - DOCK_H : H;
    return { w: W, h: H, cx: W / 2, cy: usable / 2 + 10, R: Math.max(40, Math.min(W * 0.29, usable * 0.36)) };
  }

  // Slots spread out as agents arrive: 0, 5, 10, 15, 4, ... (5 is coprime with 16).
  function slotXY(g, i) {
    var q = -Math.PI / 2 + ((i * 5) % SLOTS) / SLOTS * TAU;
    return { x: g.cx + Math.cos(q) * g.R, y: g.cy + Math.sin(q) * g.R, q: q };
  }

  // Canvas hotspots only; DOM panels carry their own data-hud-act.
  function layout(model, w, h) {
    var agents = model && Array.isArray(model.agents) ? model.agents : [];
    var g = geom(w, h);
    var items = [{ x: g.cx, y: g.cy, r: Math.max(24, g.R * 0.3), act: "mind", kind: "core" }];
    agents.slice(0, CAP).forEach(function (a, i) {
      var p = slotXY(g, i);
      items.push({ x: p.x, y: p.y, r: 22, q: p.q, act: a.act || "session:" + a.sessionId, kind: "agent", agent: a });
    });
    var overflow = Math.max(0, agents.length - CAP);
    if (overflow) items.push({ x: g.cx, y: g.cy + g.R * 0.64, r: 18, act: "go:teams", kind: "more", n: overflow });
    return { items: items, overflow: overflow, geom: g };
  }

  /* ---------------- DOM ---------------- */

  function panelHtml(id, act) {
    return '<section class="lxh-o-pn lxh-o-' + id + '"' + (act ? ' data-hud-act="' + act + '"' : "") + ">" +
      '<i class="k"></i><i class="k"></i><i class="k"></i><i class="k"></i><div class="lxh-o-bg"></div>' +
      '<div class="lxh-o-t"></div><div class="lxh-o-body"></div></section>';
  }

  function shellHtml(api) {
    var dock = (api.dock || []).map(function (d) {
      return '<button type="button" data-hud-act="' + esc(d.act) + '">' + ((api.icons || {})[d.icon] || "") +
        "<span>" + esc(tw(d.key)) + "</span></button>";
    }).join("");
    return '<canvas class="lxh-o-cv"></canvas>' +
      '<header class="lxh-o-top"><div><b class="lxh-o-brand" data-hud-act="mind">LUNAX</b>' +
        '<small>' + esc(tw("hud.lbl.core")) + "</small></div>" +
        '<div class="lxh-o-clock"><b></b><small></small></div></header>' +
      panelHtml("pa", "go:teams") + panelHtml("pb", "go:models") + panelHtml("pc", "") + panelHtml("pd", "") +
      '<nav class="lxh-o-dock">' + dock + "</nav>";
  }

  function fill(sel, title, body) {
    var el = S.box.querySelector(sel);
    if (!el) return;
    el.querySelector(".lxh-o-t").innerHTML = title;
    el.querySelector(".lxh-o-body").innerHTML = body;
  }

  function renderPanels(m) {
    var s = m.summary || {};
    var rows = m.agents.slice(0, 5).map(function (a) {
      return '<button type="button" class="it row" data-hud-act="' + esc(a.act) + '" data-hud-tip="' + esc(agentTip(a)) + '">' +
        "<span>" + esc(cut(a.label, 20)) + '</span><i class="lxh-o-dot" style="color:' + agentColor(a) + '">●</i></button>';
    }).join("");
    fill(".lxh-o-pa", esc(tw("hud.agents")) + " <b>" + dash(s.activeAgents) + "</b>",
      (rows || '<div class="it mu">' + esc(tw("hud.empty")) + "</div>") +
      '<button type="button" class="it lxh-o-new" data-hud-act="new">+ ' + esc(tw("hud.lbl.new_agent")) + "</button>");

    var prov = m.providers.slice(0, 6).map(function (p) {
      return '<div class="it row"><span>' + esc(cut(p.label, 22)) + '</span><i class="lxh-o-dot ' + (p.ready ? "ok" : "mu") + '">' +
        (p.ready ? "●" : "○") + "</i></div>";
    }).join("");
    fill(".lxh-o-pb", esc(tw("hud.providers")) + " <b>" + dash(s.readyProviders) + "/" + dash(s.totalProviders) + "</b>",
      prov || '<div class="it mu">' + noData() + "</div>");

    var appr = m.approvals.slice(0, 4).map(function (a) {
      return '<div class="it row" data-hud-tip="' + esc(a.label) + '"><span>' + esc(cut(a.label, 18)) + "</span><span>" +
        '<button type="button" class="lxh-o-yes" data-hud-act="' + esc(a.approveAct) + '" aria-label="' + esc(tw("hud.approve")) +
        '" data-hud-tip="' + esc(tw("hud.approve") + ": " + a.label) + '">✓</button>' +
        '<button type="button" class="lxh-o-no" data-hud-act="' + esc(a.denyAct) + '" aria-label="' + esc(tw("hud.deny")) +
        '" data-hud-tip="' + esc(tw("hud.deny") + ": " + a.label) + '">✕</button>' +
        "</span></div>";
    }).join("");
    var more = m.approvals.length > 4 ? '<button type="button" class="it mu" data-hud-act="code">+' +
      (m.approvals.length - 4) + " " + esc(tw("hud.more")) + "</button>" : "";
    fill(".lxh-o-pc", esc(tw("hud.approvals")) + " <b>" + dash(s.pendingApprovals) + "</b>",
      (appr || '<div class="it mu">' + esc(tw("hud.no_approvals")) + "</div>") + more);

    var quick = (S.api.quick || []).map(function (q) {
      return '<button type="button" class="it" data-hud-act="' + esc(q.act) + '">' + esc(tw(q.label)) + "</button>";
    }).join("");
    fill(".lxh-o-pd", esc(tw("hud.lbl.commands")), '<div class="lxh-o-ql">' + quick + "</div>");
  }

  function tickClock() {
    if (!S) return;
    var el = S.box.querySelector(".lxh-o-clock");
    if (!el) return;
    var d = new Date();
    var lang = (root.document && root.document.documentElement && root.document.documentElement.lang) || undefined;
    el.querySelector("b").textContent = d.toTimeString().slice(0, 8);
    try { el.querySelector("small").textContent = d.toLocaleDateString(lang, { weekday: "long", day: "2-digit", month: "long" }); } catch (e) {}
  }

  /* ---------------- canvas ---------------- */

  function near(px, py, rad) { return Math.max(0, 1 - Math.hypot(px - S.mx, py - S.my) / rad); }
  function arc(c, X, Y, r, a0, a1, w, col) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(X, Y, Math.max(0, r), a0, a1); c.stroke(); }
  function seg(c, X, Y, r, n, gap, w, col, rot, part) {
    var s = TAU / n;
    for (var i = 0; i < n * (part == null ? 1 : part); i++) arc(c, X, Y, r, rot + i * s, rot + (i + 1) * s - gap, w, col);
  }
  function hexP(c, X, Y, r, rot) {
    c.beginPath();
    for (var i = 0; i < 6; i++) { var q = rot + Math.PI / 3 * i; c.lineTo(X + Math.cos(q) * r, Y + Math.sin(q) * r); }
    c.closePath();
  }

  function sizeCanvas() {
    var w = S.box.clientWidth || 1;
    var h = S.box.clientHeight || 1;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    if (w !== S.w || h !== S.h || dpr !== S.dpr) {
      S.w = w; S.h = h; S.dpr = dpr;
      S.cv.width = Math.round(w * dpr);
      S.cv.height = Math.round(h * dpr);
    }
    S.L = layout(S.model, w, h);
  }

  function drawRings(c, g, t, e, hk) {
    var X0 = g.cx, Y0 = g.cy, r = g.R;
    c.font = "9px ui-monospace,monospace";
    c.textAlign = "center";
    for (var i = 0; i < 180; i++) {
      var q = i / 180 * TAU, r1 = r * 1.22 * e, len = i % 15 === 0 ? 12 : i % 5 === 0 ? 6 : 3;
      c.strokeStyle = rgba(C1, i % 15 === 0 ? 0.7 : 0.25);
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(X0 + Math.cos(q) * r1, Y0 + Math.sin(q) * r1);
      c.lineTo(X0 + Math.cos(q) * (r1 + len), Y0 + Math.sin(q) * (r1 + len)); c.stroke();
      if (i % 15 === 0 && e > 0.9) {
        c.fillStyle = rgba(C1, 0.5);
        c.fillText(String(i * 2).padStart(3, "0"), X0 + Math.cos(q) * (r1 + 22), Y0 + Math.sin(q) * (r1 + 22) + 3);
      }
    }
    seg(c, X0, Y0, r * 1.12 * e, 48, 0.03, 2, rgba(C1, 0.45 + hk * 0.3), t * 0.00012, e);
    arc(c, X0, Y0, r * 1.06 * e, t * -0.0004, t * -0.0004 + Math.PI * 0.6, 4, rgba(C2, 0.7));
    arc(c, X0, Y0, r * 1.06 * e, t * -0.0004 + Math.PI, t * -0.0004 + Math.PI * 1.25, 4, rgba(C2, 0.4));
    arc(c, X0, Y0, r * e, 0, TAU, 1, rgba(C1, 0.25));
    seg(c, X0, Y0, r * 0.78 * e, 6, 0.25, 10, rgba(C1, 0.12 + hk * 0.12), t * -0.00025);
    seg(c, X0, Y0, r * 0.78 * e, 120, 0.02, 1.2, rgba(C1, 0.35), t * 0.0002, 0.7);
    c.setLineDash([2, 6]); arc(c, X0, Y0, r * 0.62 * e, 0, TAU, 1, rgba(C1, 0.4)); c.setLineDash([]);
    seg(c, X0, Y0, r * 0.5 * e, 3, 0.6, 3, rgba(C1, 0.7), t * 0.0009);
  }

  function drawCore(c, g, t, e) {
    var X0 = g.cx, Y0 = g.cy;
    var cr = g.R * 0.3 * (1 + Math.sin(t * 0.003) * 0.05) * e;
    var gr = c.createRadialGradient(X0, Y0, 0, X0, Y0, cr * 1.6);
    gr.addColorStop(0, "rgba(220,255,255,.9)"); gr.addColorStop(0.25, "rgba(63,232,255,.55)");
    gr.addColorStop(0.7, "rgba(63,232,255,.08)"); gr.addColorStop(1, "rgba(63,232,255,0)");
    c.fillStyle = gr; c.beginPath(); c.arc(X0, Y0, cr * 1.6, 0, TAU); c.fill();
    for (var i = 0; i < 10; i++) { var q = i / 10 * TAU + t * 0.0006; arc(c, X0, Y0, cr * 0.72, q, q + 0.38, 2, rgba(C1, 0.55)); }
    c.fillStyle = "#02121a"; c.beginPath(); c.arc(X0, Y0, cr * 0.58, 0, TAU); c.fill();
    c.strokeStyle = C1; c.lineWidth = 1.2; c.stroke();
    var s = S.model && S.model.summary ? S.model.summary.activeAgents : null;
    c.textAlign = "center"; c.fillStyle = "#e8fdff"; c.shadowColor = C1; c.shadowBlur = 14;
    c.font = "700 " + Math.max(10, Math.round(cr * 0.5)) + "px ui-monospace,monospace";
    c.fillText(typeof s === "number" ? String(s).padStart(2, "0") : noData(), X0, Y0 + cr * 0.12);
    c.shadowBlur = 0;
    c.font = "600 9px ui-monospace,monospace"; c.fillStyle = rgba(C1, 0.85);
    c.fillText(cut(tw("hud.agents"), 18), X0, Y0 + cr * 0.36);
  }

  function drawAgent(c, it, t, sw, idx) {
    var a = it.agent, col = agentColor(a), k = near(it.x, it.y, 80), sc = 1 + k * 0.5;
    var d = (((sw - it.q) % TAU) + TAU) % TAU, flash = S.reduced ? 0 : d < 0.25 ? 1 - d / 0.25 : 0;
    c.save(); c.translate(it.x, it.y); c.scale(sc, sc);
    c.fillStyle = "rgba(2,18,26,.9)"; hexP(c, 0, 0, 15, Math.PI / 6); c.fill();
    c.strokeStyle = rgba(col, 0.6 + flash * 0.4); c.lineWidth = 1.3; c.stroke();
    // Working agents get a turning arc (indeterminate), idle ones a faint full ring: no fake progress.
    if (isWorking(a)) { var q0 = t * 0.004 + idx; arc(c, 0, 0, 19, q0, q0 + Math.PI * 0.7, 2, col); }
    else arc(c, 0, 0, 19, 0, TAU, 1, rgba(col, 0.35));
    var bob = Math.sin(t * 0.008 + idx) * 1.2, bl = (t / 1000 + idx * 0.7) % 3.2 < 0.1 ? 0.4 : 2.2;
    c.fillStyle = col; c.fillRect(-5, -4 + bob, 10, 7);
    c.fillStyle = "#02121a"; c.fillRect(-3, -2 + bob, 2, bl); c.fillRect(1, -2 + bob, 2, bl);
    c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -4 + bob); c.lineTo(0, -8 + bob); c.stroke();
    if (isWorking(a)) {
      var w = Math.sin(t * 0.018 + idx) * 2.5;
      c.beginPath(); c.moveTo(-5, bob); c.lineTo(-8, w + bob); c.moveTo(5, bob); c.lineTo(8, -w + bob); c.stroke();
    }
    if (flash > 0) { c.globalAlpha = flash * 0.6; c.strokeStyle = "#fff"; hexP(c, 0, 0, 15 + flash * 8, Math.PI / 6); c.stroke(); }
    c.restore();
    c.globalAlpha = 0.6; c.fillStyle = rgba(col, 0.9); c.font = "600 8px ui-monospace,monospace"; c.textAlign = "center";
    c.fillText(cut(a.label, 16), it.x, it.y + 30); c.globalAlpha = 1;
  }

  function callout(c, it, t) {
    var g = S.L.geom, a = it.agent, col = agentColor(a);
    if (S.hovId !== it.act) { S.hovId = it.act; S.hovT = t; }
    var k = Math.min(1, (t - S.hovT) / 350), side = it.x > g.cx ? 1 : -1;
    var ex = it.x + side * 40, ey = it.y - 40, fx = ex + side * 60 * k;
    c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); c.moveTo(it.x, it.y); c.lineTo(ex, ey); c.lineTo(fx, ey); c.stroke();
    if (k < 1) return;
    var w = 196, h = 60, bx = side > 0 ? fx : fx - w, by = ey - h / 2;
    bx = Math.max(4, Math.min(g.w - w - 4, bx)); by = Math.max(4, Math.min(g.h - h - 4, by));
    c.fillStyle = "rgba(2,20,30,.92)"; c.fillRect(bx, by, w, h);
    c.strokeStyle = rgba(col, 0.8); c.strokeRect(bx, by, w, h);
    c.fillStyle = col; c.fillRect(bx, by, 3, h);
    c.textAlign = "left"; c.fillStyle = "#e8fdff"; c.font = "700 12px ui-monospace,monospace";
    c.fillText(cut(a.label, 24), bx + 10, by + 17);
    c.font = "10px ui-monospace,monospace"; c.fillStyle = rgba(C1, 0.8);
    c.fillText(cut(a.provider + (a.model ? " / " + a.model : ""), 30), bx + 10, by + 33);
    c.fillStyle = a.approvals > 0 ? C2 : CG;
    c.fillText(cut(a.activity || (a.approvals > 0 ? tw("hud.lbl.approval") : ""), 30), bx + 10, by + 48);
  }

  function draw(now) {
    if (!S || !S.ctx) return;
    sizeCanvas();
    var c = S.ctx, g = S.L.geom, still = S.reduced, t = still ? 0 : now || 0;
    if (!still) S.boot = Math.min(1, S.boot + 0.012);
    var e = still ? 1 : 1 - Math.pow(1 - S.boot, 3);
    var X0 = g.cx, Y0 = g.cy, r = g.R, i;
    c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    c.clearRect(0, 0, g.w, g.h);
    c.strokeStyle = "rgba(63,232,255,.04)"; c.lineWidth = 1; c.beginPath();
    for (i = 0; i < g.w; i += 40) { c.moveTo(i, 0); c.lineTo(i, g.h); }
    for (i = 0; i < g.h; i += 40) { c.moveTo(0, i); c.lineTo(g.w, i); }
    c.stroke();
    if (S.mx > 0 && !still) {
      var cg = c.createRadialGradient(S.mx, S.my, 0, S.mx, S.my, 160);
      cg.addColorStop(0, "rgba(63,232,255,.10)"); cg.addColorStop(1, "rgba(63,232,255,0)");
      c.fillStyle = cg; c.fillRect(0, 0, g.w, g.h);
    }
    drawRings(c, g, t, e, near(X0, Y0, r * 1.4));
    var sw = t * 0.0012;
    if (!still) {
      c.save(); c.beginPath(); c.moveTo(X0, Y0); c.arc(X0, Y0, r, sw - 0.6, sw); c.closePath();
      var sg = c.createRadialGradient(X0, Y0, 0, X0, Y0, r);
      sg.addColorStop(0, "rgba(63,232,255,0)"); sg.addColorStop(1, "rgba(63,232,255,.13)");
      c.fillStyle = sg; c.fill(); c.restore();
    }
    var agents = S.L.items.filter(function (it) { return it.kind === "agent"; });
    var byAct = {};
    agents.forEach(function (it) {
      byAct[it.act] = it;
      c.strokeStyle = rgba(agentColor(it.agent), 0.18); c.lineWidth = 1; c.beginPath();
      c.moveTo(X0 + Math.cos(it.q) * r * 0.5, Y0 + Math.sin(it.q) * r * 0.5); c.lineTo(it.x, it.y); c.stroke();
      if (!still && isWorking(it.agent) && S.pulses.length < 40 && Math.random() < 0.05) {
        S.pulses.push({ act: it.act, k: 0, out: Math.random() < 0.5 });
      }
    });
    S.pulses = still ? [] : S.pulses.filter(function (p) { return byAct[p.act] && (p.k += 0.018) < 1; });
    S.pulses.forEach(function (p) {
      var q = byAct[p.act].q, k = p.out ? p.k : 1 - p.k, rr = r * 0.5 + r * 0.5 * k;
      c.fillStyle = "#e8fdff"; c.shadowColor = C1; c.shadowBlur = 12;
      c.beginPath(); c.arc(X0 + Math.cos(q) * rr, Y0 + Math.sin(q) * rr, 2, 0, TAU); c.fill(); c.shadowBlur = 0;
    });
    drawCore(c, g, t, e);
    agents.forEach(function (it, idx) { drawAgent(c, it, t, sw, idx); });
    S.L.items.forEach(function (it) {
      if (it.kind !== "more") return;
      c.fillStyle = "rgba(2,18,26,.92)"; c.beginPath(); c.arc(it.x, it.y, it.r, 0, TAU); c.fill();
      c.strokeStyle = rgba(C1, 0.6 + near(it.x, it.y, 60) * 0.4); c.lineWidth = 1.2; c.stroke();
      c.fillStyle = "#e8fdff"; c.font = "700 11px ui-monospace,monospace"; c.textAlign = "center";
      c.fillText("+" + it.n, it.x, it.y + 4);
    });
    if (!agents.length) {
      c.fillStyle = rgba(C1, 0.6); c.font = "11px ui-monospace,monospace"; c.textAlign = "center";
      c.fillText(tw("hud.empty"), X0, Y0 + r * 0.64 + 4);
    }
    if (!still && S.hov && S.hov.kind === "agent") callout(c, S.hov, t);
    if (!still && S.mx > 0) {
      c.strokeStyle = rgba(C1, 0.7); c.lineWidth = 1;
      for (i = 0; i < 3; i++) { var q = i * TAU / 3 + t * 0.003; c.beginPath(); c.arc(S.mx, S.my, 16, q, q + 1.2); c.stroke(); }
    }
  }

  /* ---------------- loop + events ---------------- */

  function loop(now) {
    if (!S || !S.active || S.reduced) { if (S) S.raf = 0; return; }
    draw(now);
    S.raf = root.requestAnimationFrame(loop);
  }
  function start() { if (S && !S.raf && S.active && !S.reduced && root.requestAnimationFrame) S.raf = root.requestAnimationFrame(loop); }
  function stop() { if (S && S.raf) { root.cancelAnimationFrame(S.raf); S.raf = 0; } }
  function redrawIfIdle() { if (S && !S.raf) draw(root.performance ? root.performance.now() : 0); }

  function pickItem(x, y) {
    var best = null, bestD = Infinity;
    S.L.items.forEach(function (it) {
      var d = Math.hypot(x - it.x, y - it.y);
      if (d <= it.r && d < bestD) { best = it; bestD = d; }
    });
    return best;
  }

  function itemTip(it) {
    if (it.kind === "agent") return agentTip(it.agent);
    if (it.kind === "more") return "+" + it.n + " " + tw("hud.more");
    return tw("hud.lbl.core");
  }

  function onMove(e) {
    var b = S.box.getBoundingClientRect();
    S.mx = e.clientX - b.left; S.my = e.clientY - b.top;
    S.box.querySelectorAll(".lxh-o-pn").forEach(function (el) {
      var p = el.getBoundingClientRect();
      var px = p.left - b.left + p.width / 2, py = p.top - b.top + p.height / 2;
      el.classList.toggle("on", Math.hypot(px - S.mx, py - S.my) < 210);
    });
    if (e.target !== S.cv) { S.hov = null; return; }
    var it = pickItem(S.mx, S.my);
    S.hov = it;
    S.cv.style.cursor = it ? "pointer" : "crosshair";
    if (S.api.tip) {
      if (it && (S.reduced || it.kind !== "agent")) S.api.tip(itemTip(it), e.clientX, e.clientY);
      else S.api.tip(null);
    }
    if (S.reduced) redrawIfIdle();
  }

  function onLeave() {
    if (!S) return;
    S.mx = S.my = -1e4; S.hov = null;
    S.box.querySelectorAll(".lxh-o-pn.on").forEach(function (el) { el.classList.remove("on"); });
    if (S.api.tip) S.api.tip(null);
    redrawIfIdle();
  }

  function onClick(e) {
    var b = S.cv.getBoundingClientRect();
    var act = S.api.hitTest ? S.api.hitTest(S.L.items, e.clientX - b.left, e.clientY - b.top) : null;
    if (act && S.api.dispatch) S.api.dispatch(act);
  }

  function onResize() { if (S) redrawIfIdle(); }

  /* ---------------- renderer contract ---------------- */

  var renderer = {
    mount: function (stage, api) {
      if (S) renderer.destroy();
      api = api || {};
      S = { api: api, stage: stage, reduced: !!api.reducedMotion, model: null, L: layout(null, 1, 1),
        raf: 0, active: false, mx: -1e4, my: -1e4, pulses: [], boot: 0, hov: null, hovId: "", hovT: 0,
        w: 0, h: 0, dpr: 1, ro: null, clock: 0 };
      var box = stage.ownerDocument.createElement("div");
      box.className = "lxh-o" + (S.reduced ? " lxh-o-still" : "");
      S.box = box;
      box.innerHTML = shellHtml(api);
      stage.appendChild(box);
      S.cv = box.querySelector(".lxh-o-cv");
      S.ctx = S.cv.getContext ? S.cv.getContext("2d") : null;
      box.addEventListener("pointermove", onMove);
      box.addEventListener("pointerleave", onLeave);
      S.cv.addEventListener("click", onClick);
      if (typeof root.ResizeObserver === "function") { S.ro = new root.ResizeObserver(onResize); S.ro.observe(box); }
      else root.addEventListener("resize", onResize);
      tickClock();
    },
    update: function (model) {
      if (!S) return;
      S.model = model || { agents: [], approvals: [], providers: [], summary: {}, feed: [] };
      S.model.agents = S.model.agents || []; S.model.approvals = S.model.approvals || []; S.model.providers = S.model.providers || [];
      renderPanels(S.model);
      redrawIfIdle();
    },
    setActive: function (on) {
      if (!S) return;
      S.active = !!on;
      clearInterval(S.clock); S.clock = 0;
      if (S.active) { tickClock(); S.clock = setInterval(tickClock, 1000); start(); }
      else stop();
      redrawIfIdle();
    },
    destroy: function () {
      if (!S) return;
      stop();
      clearInterval(S.clock);
      if (S.ro) S.ro.disconnect(); else root.removeEventListener("resize", onResize);
      if (S.api.tip) S.api.tip(null);
      if (S.box && S.box.parentNode) S.box.parentNode.removeChild(S.box);
      S = null;
    },
  };

  return { renderer: renderer, layout: layout, CAP: CAP };
});
