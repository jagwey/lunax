/* ==========================================================================
   Lunax HUD "net" home style (from mockup v1, the live mind network).
   Canvas: the Lunax core (`mind`), one hub per provider (`go:models`), up to
   24 agent bots linked to their provider hub with pulses along the links,
   then a "+N" hotspot (`go:teams`). DOM: a top bar with real counts and a
   compact dock row. This is also the small-window fallback, so it stays light.
   Numbers come only from HudModel.summary; a null shows LunaxHud.NO_DATA.
   Reduced motion: no pulses, no rAF loop, one static frame per update.
   ========================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof root === "object") {
    root.LunaxHudNet = api;
    if (root.LunaxHud && typeof root.LunaxHud.register === "function") root.LunaxHud.register("net", api.renderer);
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (root) {
  "use strict";

  var CAP = 24;
  var HUB_CAP = 8;
  var DOCK_H = 56;
  var TOP_H = 44;
  var C1 = "#00e5ff", CW = "#ff9e2c", CR = "#ff5d6c", CM = "#4b8a9c";
  var PALETTE = ["#ff9e2c", "#10e89b", "#60a5fa", "#c084fc", "#f472b6", "#facc15", "#34d399", "#fb7185"];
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
  function waits(a) { return a.status === "awaiting_approval" || a.approvals > 0; }
  function agentTip(a) {
    var eng = a.provider + (a.model ? " / " + a.model : "");
    return a.label + (eng ? " · " + eng : "") + (a.activity ? " · " + a.activity : "");
  }

  /* ---------------- layout (pure) ---------------- */

  function geom(w, h) {
    var W = Math.max(1, +w || 0);
    var H = Math.max(1, +h || 0);
    var top = H > 300 ? TOP_H : 0;
    var usable = H > 360 ? H - DOCK_H - top : H;
    return { w: W, h: H, cx: W / 2, cy: top + usable / 2, R: Math.max(40, Math.min(W, usable) * 0.4) };
  }

  // Canvas hotspots: core, provider hubs, agent bots, "+N". Agents without a
  // known provider hub form one extra group linked straight to the core.
  function layout(model, w, h) {
    var m = model || {};
    var agents = Array.isArray(m.agents) ? m.agents : [];
    var providers = (Array.isArray(m.providers) ? m.providers : []).slice(0, HUB_CAP);
    var g = geom(w, h);
    var core = { x: g.cx, y: g.cy, r: Math.max(20, g.R * 0.3), act: "mind", kind: "core" };
    var items = [core];
    var hubOf = {};
    var n = providers.length;
    providers.forEach(function (p, i) {
      var a = -Math.PI / 2 + i * TAU / n;
      var hub = { x: g.cx + Math.cos(a) * g.R * 0.42, y: g.cy + Math.sin(a) * g.R * 0.42, r: 16, a: a,
        act: "go:models", kind: "hub", provider: p, color: PALETTE[i % PALETTE.length] };
      hubOf[p.id] = hub;
      items.push(hub);
    });
    var shown = agents.slice(0, CAP);
    var groups = {};
    var order = [];
    shown.forEach(function (a) {
      var key = hubOf[a.provider] ? a.provider : "";
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(a);
    });
    var orphanAngle = n ? -Math.PI / 2 + TAU / (2 * n) : -Math.PI / 2;
    var slots = n + (groups[""] ? 1 : 0);
    order.forEach(function (key) {
      var list = groups[key];
      var hub = key ? hubOf[key] : null;
      var k = list.length;
      var center = hub ? hub.a : orphanAngle;
      var step;
      if (slots <= 1 && !hub && !n) step = TAU / Math.max(1, k);
      else step = k > 1 ? Math.min(0.35, (TAU / Math.max(1, slots)) * 0.85 / (k - 1)) : 0;
      list.forEach(function (a, j) {
        var q = center + (j - (k - 1) / 2) * step;
        var rr = g.R * (j % 2 ? 0.98 : 0.8);
        items.push({ x: g.cx + Math.cos(q) * rr, y: g.cy + Math.sin(q) * rr * 0.86, r: 18, act: a.act || "session:" + a.sessionId,
          kind: "agent", agent: a, hub: hub, color: hub ? hub.color : C1 });
      });
    });
    var overflow = Math.max(0, agents.length - CAP);
    if (overflow) {
      items.push({ x: g.cx, y: Math.min(g.h - (g.h > 360 ? DOCK_H : 0) - 20, g.cy + g.R * 1.1), r: 18,
        act: "go:teams", kind: "more", n: overflow });
    }
    return { items: items, overflow: overflow, geom: g };
  }

  /* ---------------- DOM ---------------- */

  function shellHtml(api) {
    var dock = (api.dock || []).map(function (d) {
      var label = esc(tw(d.key));
      return '<button type="button" data-hud-act="' + esc(d.act) + '" data-hud-tip="' + label + '" aria-label="' + label + '">' +
        ((api.icons || {})[d.icon] || "") + "<span>" + label + "</span></button>";
    }).join("");
    return '<canvas class="lxh-n-cv"></canvas>' +
      '<header class="lxh-n-top"><b class="lxh-n-brand" data-hud-act="mind">LUNAX</b><div class="lxh-n-pills"></div></header>' +
      '<div class="lxh-n-feed" aria-live="polite"></div>' +
      '<nav class="lxh-n-dock">' + dock + "</nav>";
  }

  function renderDom(m) {
    var s = m.summary || {};
    var pills = S.box.querySelector(".lxh-n-pills");
    if (pills) {
      pills.innerHTML =
        '<button type="button" class="lxh-n-pill" data-hud-act="go:teams">' + esc(tw("hud.agents")) + " <b>" + dash(s.activeAgents) + "</b></button>" +
        '<button type="button" class="lxh-n-pill' + (s.pendingApprovals > 0 ? " warn" : "") + '" data-hud-act="code"' +
          (s.pendingApprovals > 0 ? "" : ' data-hud-tip="' + esc(tw("hud.no_approvals")) + '"') + ">" +
          esc(tw("hud.approvals")) + " <b>" + dash(s.pendingApprovals) + "</b></button>" +
        '<button type="button" class="lxh-n-pill" data-hud-act="go:models">' + esc(tw("hud.providers")) + " <b>" +
          dash(s.readyProviders) + "/" + dash(s.totalProviders) + "</b></button>";
    }
    var feed = S.box.querySelector(".lxh-n-feed");
    if (feed) {
      feed.innerHTML = (m.feed || []).slice(0, 3).map(function (line, i) {
        return '<div style="opacity:' + (1 - i * 0.25) + '">' + esc(cut(line, 64)) + "</div>";
      }).join("");
    }
  }

  /* ---------------- canvas ---------------- */

  function near(px, py, rad) { return Math.max(0, 1 - Math.hypot(px - S.mx, py - S.my) / rad); }
  function hex(c, px, py, r) {
    c.beginPath();
    for (var i = 0; i < 6; i++) { var q = Math.PI / 3 * i + Math.PI / 6; c.lineTo(px + Math.cos(q) * r, py + Math.sin(q) * r); }
    c.closePath();
  }
  function ctrl(A, B) { return [(A.x + B.x) / 2 + (B.y - A.y) * 0.12, (A.y + B.y) / 2 - (B.x - A.x) * 0.12]; }
  function link(c, A, B, col, w) {
    var m = ctrl(A, B);
    c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(A.x, A.y); c.quadraticCurveTo(m[0], m[1], B.x, B.y); c.stroke();
  }
  function onCurve(A, B, k) {
    var m = ctrl(A, B), u = 1 - k;
    return [u * u * A.x + 2 * u * k * m[0] + k * k * B.x, u * u * A.y + 2 * u * k * m[1] + k * k * B.y];
  }
  function glow(c, X, Y, r, col) { c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 10; c.beginPath(); c.arc(X, Y, r, 0, TAU); c.fill(); c.shadowBlur = 0; }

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

  function drawBackdrop(c, g, t, core) {
    var s = 26, gx, gy;
    if (S.mx > 0) {
      for (gy = -1; gy < g.h / (s * 1.5) + 1; gy++) {
        for (gx = -1; gx < g.w / (s * 1.73) + 1; gx++) {
          var px = gx * s * 1.732 + (gy % 2 ? s * 0.866 : 0), py = gy * s * 1.5, k = near(px, py, 190);
          if (k > 0.02) { c.strokeStyle = "rgba(0,229,255," + k * 0.35 + ")"; c.lineWidth = 1; hex(c, px, py, s * 0.92 * (0.6 + k * 0.4)); c.stroke(); }
        }
      }
    }
    var rr = g.R, hk = near(core.x, core.y, rr * 1.3);
    c.save(); c.translate(core.x, core.y);
    [[rr * 1.05, 0.0001, [4, 10]], [rr * 0.6, -0.00018, [2, 6]], [rr * 0.25, 0.0004, [16, 8]]].forEach(function (ring) {
      c.rotate(t * ring[1]); c.setLineDash(ring[2]); c.strokeStyle = "rgba(0,229,255," + (0.18 + hk * 0.25) + ")"; c.lineWidth = 1;
      c.beginPath(); c.arc(0, 0, ring[0], 0, TAU); c.stroke(); c.rotate(-t * ring[1]);
    });
    c.setLineDash([]);
    c.strokeStyle = "rgba(95,243,255,.35)";
    for (var i = 0; i < 72; i++) {
      var q = i / 72 * TAU + t * 0.00003, r1 = rr * 1.1, r2 = r1 + (i % 6 ? 4 : 10);
      c.beginPath(); c.moveTo(Math.cos(q) * r1, Math.sin(q) * r1); c.lineTo(Math.cos(q) * r2, Math.sin(q) * r2); c.stroke();
    }
    c.restore();
  }

  function drawBot(c, it, t, idx) {
    var a = it.agent, col = it.color, k = near(it.x, it.y, 90), sc = 1 + k * 0.7;
    c.save(); c.translate(it.x, it.y); c.scale(sc, sc);
    // Working bots get a turning arc, idle ones a faint ring: no fake progress value.
    c.lineWidth = 2;
    if (isWorking(a)) { var q0 = t * 0.004 + idx; c.strokeStyle = rgba(col, 0.6); c.beginPath(); c.arc(0, 0, 13, q0, q0 + Math.PI * 0.7); c.stroke(); }
    else { c.strokeStyle = rgba(col, 0.2); c.beginPath(); c.arc(0, 0, 13, 0, TAU); c.stroke(); }
    c.fillStyle = "#061a24"; c.strokeStyle = a.status === "error" || a.status === "failed" ? CR : col; c.lineWidth = 1.3;
    c.beginPath();
    if (c.roundRect) c.roundRect(-7, -6, 14, 11, 3); else c.rect(-7, -6, 14, 11);
    c.fill(); c.stroke();
    var bob = Math.sin(t * 0.01 + idx) * 1.5;
    c.beginPath(); c.moveTo(0, -6); c.lineTo(0, -9 + bob); c.stroke();
    glow(c, 0, -10 + bob, 1.6, waits(a) ? CW : col);
    var blink = (t / 1000 + idx) % 3 < 0.12 ? 0.3 : 2;
    c.fillStyle = col; c.fillRect(-4, -2, 2.5, blink); c.fillRect(1.5, -2, 2.5, blink);
    if (isWorking(a)) {
      var w = Math.sin(t * 0.02 + idx) * 3;
      c.beginPath(); c.moveTo(-7, 1); c.lineTo(-10, 1 + w); c.moveTo(7, 1); c.lineTo(10, 1 - w); c.stroke();
    }
    c.restore();
    c.globalAlpha = 0.55; c.fillStyle = rgba(col, 0.9); c.font = "600 8px ui-monospace,monospace"; c.textAlign = "center";
    c.fillText(cut(a.label, 16), it.x, it.y + 24); c.globalAlpha = 1;
  }

  function card(c, it, g) {
    var a = it.agent, w = 176, h = 46;
    var X = Math.max(4, Math.min(g.w - w - 4, it.x + 18)), Y = Math.max(4, Math.min(g.h - h - 4, it.y - 26));
    c.fillStyle = "rgba(3,18,26,.9)"; c.strokeStyle = rgba(it.color, 0.8); c.lineWidth = 1;
    c.beginPath(); c.moveTo(X + 8, Y); c.lineTo(X + w, Y); c.lineTo(X + w, Y + h - 8); c.lineTo(X + w - 8, Y + h);
    c.lineTo(X, Y + h); c.lineTo(X, Y + 8); c.closePath(); c.fill(); c.stroke();
    c.textAlign = "left"; c.fillStyle = "#e9ffff"; c.font = "700 11px ui-monospace,monospace";
    c.fillText(cut(a.label, 24), X + 8, Y + 16);
    c.fillStyle = waits(a) ? CW : "#10e89b"; c.font = "10px ui-monospace,monospace";
    c.fillText(cut(a.activity || a.provider + (a.model ? " / " + a.model : ""), 28), X + 8, Y + 32);
  }

  function draw(now) {
    if (!S || !S.ctx) return;
    sizeCanvas();
    var c = S.ctx, g = S.L.geom, still = S.reduced, t = still ? 0 : now || 0;
    var items = S.L.items, core = items[0];
    var hubs = items.filter(function (it) { return it.kind === "hub"; });
    var bots = items.filter(function (it) { return it.kind === "agent"; });
    c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    c.clearRect(0, 0, g.w, g.h);
    drawBackdrop(c, g, t, core);
    hubs.forEach(function (h) { link(c, core, h, "rgba(0,229,255,.35)", 1.4); });
    var byAct = {};
    bots.forEach(function (b) {
      byAct[b.act] = b;
      link(c, b.hub || core, b, rgba(b.color, 0.25), 1);
      if (!still && isWorking(b.agent) && S.pulses.length < 48 && Math.random() < 0.04) {
        S.pulses.push({ act: b.act, inward: Math.random() < 0.5, k: 0 });
      }
    });
    S.pulses = still ? [] : S.pulses.filter(function (p) { return byAct[p.act] && (p.k += 0.02) < 1; });
    S.pulses.forEach(function (p) {
      var b = byAct[p.act], from = b.hub || core;
      // Inward pulses travel core -> hub, outward ones hub -> bot.
      var pt = p.inward && b.hub ? onCurve(core, b.hub, p.k) : onCurve(from, b, p.k);
      glow(c, pt[0], pt[1], 2.4, b.color);
    });
    var cr = g.R * 0.13 * (1 + Math.sin(t * 0.004) * 0.06);
    var gr = c.createRadialGradient(core.x, core.y, 0, core.x, core.y, cr * 2.6);
    gr.addColorStop(0, "rgba(180,255,255,.95)"); gr.addColorStop(0.35, "rgba(0,229,255,.5)"); gr.addColorStop(1, "rgba(0,229,255,0)");
    c.fillStyle = gr; c.beginPath(); c.arc(core.x, core.y, cr * 2.6, 0, TAU); c.fill();
    c.strokeStyle = "#5ff3ff"; c.lineWidth = 1.5; hex(c, core.x, core.y, cr); c.stroke();
    c.fillStyle = "#e9ffff"; c.font = "700 11px ui-monospace,monospace"; c.textAlign = "center";
    c.fillText("LUNAX", core.x, core.y + 4);
    hubs.forEach(function (h) {
      var on = h.provider.ready, col = on ? h.color : CM, k = near(h.x, h.y, 60);
      c.strokeStyle = col; c.lineWidth = 1.5 + k; hex(c, h.x, h.y, 11 + k * 3); c.stroke();
      if (on) glow(c, h.x, h.y, 2, col);
      c.fillStyle = rgba(col, 0.9); c.font = "10px ui-monospace,monospace"; c.textAlign = "center";
      c.fillText(cut(h.provider.label, 14), h.x, h.y - 17);
    });
    bots.forEach(function (b, idx) { drawBot(c, b, t, idx); });
    items.forEach(function (it) {
      if (it.kind !== "more") return;
      c.fillStyle = "rgba(3,18,26,.92)"; c.beginPath(); c.arc(it.x, it.y, it.r, 0, TAU); c.fill();
      c.strokeStyle = rgba(C1, 0.6 + near(it.x, it.y, 60) * 0.4); c.lineWidth = 1.2; c.stroke();
      c.fillStyle = "#e9ffff"; c.font = "700 11px ui-monospace,monospace"; c.textAlign = "center";
      c.fillText("+" + it.n, it.x, it.y + 4);
    });
    if (!bots.length) {
      c.fillStyle = "rgba(95,243,255,.6)"; c.font = "11px ui-monospace,monospace"; c.textAlign = "center";
      c.fillText(tw("hud.empty"), core.x, core.y + g.R * 0.75);
    }
    if (!still && S.hov && S.hov.kind === "agent") card(c, S.hov, g);
    if (!still && S.mx > 0) {
      c.strokeStyle = "rgba(95,243,255,.6)"; c.lineWidth = 1;
      var r = 14 + Math.sin(t * 0.006) * 2;
      for (var i = 0; i < 4; i++) { var q = i * Math.PI / 2 + t * 0.002; c.beginPath(); c.arc(S.mx, S.my, r, q, q + 0.9); c.stroke(); }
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
    if (it.kind === "hub") return it.provider.label + " · " + tw("hud.lbl.models");
    if (it.kind === "more") return "+" + it.n + " " + tw("hud.more");
    return tw("hud.lbl.core");
  }

  function onMove(e) {
    var b = S.box.getBoundingClientRect();
    S.mx = e.clientX - b.left; S.my = e.clientY - b.top;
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
        raf: 0, active: false, mx: -1e4, my: -1e4, pulses: [], hov: null, w: 0, h: 0, dpr: 1, ro: null };
      var box = stage.ownerDocument.createElement("div");
      box.className = "lxh-n" + (S.reduced ? " lxh-n-still" : "");
      S.box = box;
      box.innerHTML = shellHtml(api);
      stage.appendChild(box);
      S.cv = box.querySelector(".lxh-n-cv");
      S.ctx = S.cv.getContext ? S.cv.getContext("2d") : null;
      box.addEventListener("pointermove", onMove);
      box.addEventListener("pointerleave", onLeave);
      S.cv.addEventListener("click", onClick);
      if (typeof root.ResizeObserver === "function") { S.ro = new root.ResizeObserver(onResize); S.ro.observe(box); }
      else root.addEventListener("resize", onResize);
    },
    update: function (model) {
      if (!S) return;
      S.model = model || { agents: [], approvals: [], providers: [], summary: {}, feed: [] };
      S.model.agents = S.model.agents || []; S.model.providers = S.model.providers || [];
      renderDom(S.model);
      redrawIfIdle();
    },
    setActive: function (on) {
      if (!S) return;
      S.active = !!on;
      if (S.active) start(); else stop();
      redrawIfIdle();
    },
    destroy: function () {
      if (!S) return;
      stop();
      if (S.ro) S.ro.disconnect(); else root.removeEventListener("resize", onResize);
      if (S.api.tip) S.api.tip(null);
      if (S.box && S.box.parentNode) S.box.parentNode.removeChild(S.box);
      S = null;
    },
  };

  return { renderer: renderer, layout: layout, CAP: CAP };
});
