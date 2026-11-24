/* ==========================================================================
   Lunax HUD "panel" style (mockup v4): one 1270 x 698 stage scaled to fit,
   a canvas for rings, wings, agents, dials and the dock, plus DOM panels
   with data-hud-act. Canvas drawing lives in lunax-hud-panel-draw.js.
   layout(model) gives every canvas hotspot in stage units; the core's
   parseAction must accept each act. Numbers come only from the model:
   a null value prints LunaxHud.NO_DATA, never a mockup number.
   ========================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof root === "object") {
    root.LunaxHudPanel = api;
    if (root.LunaxHud && typeof root.LunaxHud.register === "function") root.LunaxHud.register("panel", api.renderer);
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (root) {
  "use strict";

  var SW = 1270, SH = 698, CX = 640, CY = 330;
  var MAX_AGENTS = 12;
  // Fill order that spreads the first agents over the whole wing (from mockup v4).
  var SLOT_ORDER = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
  var NEAR_PX = 70; // panels reach full opacity when the pointer is this close

  function core() {
    if (root && root.LunaxHud) return root.LunaxHud;
    try { return typeof require === "function" ? require("./lunax-hud-home.js") : null; } catch (e) { return null; }
  }
  function noData() { var c = core(); return c && c.NO_DATA ? c.NO_DATA : "–"; }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function clip(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "." : s; }
  function val(v) { return typeof v === "number" && isFinite(v) ? String(v) : noData(); }

  function slotPos(slot) {
    var rows = [195, 240, 285], row = slot % 3, col = Math.floor(slot / 3);
    var q = Math.PI * (0.86 + col / 3 * 0.3), r = rows[row];
    return { x: CX + Math.cos(q) * r, y: CY + Math.sin(q) * r, q: q };
  }

  /* ---------------- Layout (pure, tested) ---------------- */

  // Hotspots in stage units (w/h are the host size; the stage is scaled, so they are informational).
  function layout(model, w, h) {
    var m = model && typeof model === "object" ? model : {};
    var agents = Array.isArray(m.agents) ? m.agents : [];
    var C = core() || {};
    var items = [];
    var date = { kind: "date", x: 62, y: 72, r: 48, act: "ask:hud.q.calendar" };
    var task = { kind: "task", x: 940, y: 96, r: 55, act: "go:tasks" };
    var center = { kind: "core", x: CX, y: CY, r: 60, act: "mind" };
    items.push(date, task, center);
    var shown = agents.slice(0, MAX_AGENTS).map(function (a, i) {
      var p = slotPos(SLOT_ORDER[i]);
      var it = { kind: "agent", x: p.x, y: p.y, q: p.q, r: 20, act: a.act || "session:" + a.sessionId, agent: a };
      items.push(it);
      return it;
    });
    var overflow = Math.max(0, agents.length - MAX_AGENTS);
    var more = null;
    if (overflow > 0) {
      more = { kind: "more", x: 438, y: 477, r: 22, act: "go:teams" };
      items.push(more);
    }
    var quick = (C.QUICK || []).map(function (q, i) {
      var it = { kind: "quick", x: 947, y: 208 + i * 26, r: 13, w: 134, h: 24, act: q.act, name: q.name, label: q.label };
      items.push(it);
      return it;
    });
    var dock = (C.DOCK || []).map(function (d, i) {
      var it = { kind: "dock", x: 70 + i * 141, y: 648, r: 34, act: d.act, key: d.key, icon: d.icon };
      items.push(it);
      return it;
    });
    return { items: items, overflow: overflow, agents: shown, more: more, quick: quick, dock: dock,
      core: center, date: date, task: task, width: w, height: h };
  }

  // Rect items (quick list) first, then the nearest circle.
  function hitItem(items, px, py) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.w && Math.abs(px - it.x) <= it.w / 2 && Math.abs(py - it.y) <= it.h / 2) return it;
    }
    items.forEach(function (it) {
      if (it.w) return;
      var d = Math.hypot(px - it.x, py - it.y);
      if (d <= it.r && d < bestD) { best = it; bestD = d; }
    });
    return best;
  }

  /* ---------------- DOM panels ---------------- */

  var PANELS = [
    { id: "models", left: 8, top: 128, w: 226 },
    { id: "conn", left: 8, top: 300, w: 226 },
    { id: "now", left: 250, top: 30, w: 200 },
    { id: "sys", left: 1018, top: 28, w: 242, act: "go:usage" },
    { id: "inbox", left: 1018, top: 150, w: 242 },
    { id: "proj", left: 820, top: 500, w: 240, act: "code" },
  ];

  function projectName() {
    try {
      var ws = root.LunaxWorkspace && root.LunaxWorkspace.app;
      var S = ws && typeof ws.getState === "function" ? ws.getState() : null;
      if (!S || !Array.isArray(S.projects)) return "";
      var p = S.projects.filter(function (p) { return p && String(p.id) === String(S.selectedProjectId); })[0];
      return p ? String(p.name || p.title || p.id || "") : "";
    } catch (e) { return ""; }
  }

  function row(act, tip, left, right, cls) {
    return '<div class="it row' + (cls ? " " + cls : "") + '"' + (act ? ' data-hud-act="' + esc(act) + '"' : "") +
      (tip ? ' data-hud-tip="' + esc(tip) + '"' : "") + "><span>" + left + "</span><span>" + right + "</span></div>";
  }

  function panelHtml(id, m, t) {
    var s = m.summary || {}, ND = noData();
    if (id === "models") {
      var pv = m.providers || [];
      var body = pv.slice(0, 5).map(function (p) {
        return row("go:models", p.label, esc(clip(p.label, 22)), p.ready ? '<span class="ok">●</span>' : '<span class="mu">○</span>');
      }).join("");
      if (pv.length > 5) body += row("go:models", "", '<span class="mu">+' + (pv.length - 5) + " " + esc(t("hud.more")) + "</span>", "");
      if (!pv.length) body = row("go:models", "", '<span class="mu">' + ND + "</span>", "");
      return { title: t("hud.lbl.models") + " · " + val(s.readyProviders) + "/" + val(s.totalProviders), body: body };
    }
    if (id === "conn") {
      return { title: t("hud.lbl.connections"), body:
        row("go:mcp", "", esc(t("hud.lbl.gmail")), '<span class="mu">›</span>') +
        row("go:mcp", "", esc(t("hud.lbl.calendar")), '<span class="mu">›</span>') +
        row("ask:hud.q.phone", t("hud.q.phone"), esc(t("hud.lbl.phone")), '<span class="mu">›</span>') +
        row("camera", "", esc(t("hud.lbl.camera")), '<span class="mu">›</span>') };
    }
    if (id === "now") {
      var a = (m.agents || []).filter(function (x) { return x.activity; })[0] || (m.agents || [])[0];
      if (!a) return { title: t("hud.lbl.now"), body: '<div class="it mu">' + esc(t("hud.empty")) + "</div>" };
      var meta = [a.provider, a.model].filter(Boolean).join(" / ");
      return { title: t("hud.lbl.now"), body: '<div class="it" data-hud-act="' + esc(a.act) + '" data-hud-tip="' + esc(t("hud.lbl.status") + ": " + (root.LunaxHud && root.LunaxHud.statusText ? root.LunaxHud.statusText(a.status) : a.status) + (meta ? " · " + t("hud.lbl.engine") + ": " + meta : "")) + '">' +
        '<span class="hi">' + esc(clip(a.label, 24)) + "</span>" + (meta ? '<br><span class="mu">' + esc(clip(meta, 28)) + "</span>" : "") +
        (a.activity ? '<br><span class="mu">' + esc(clip(a.activity, 56)) + "</span>" : "") + "</div>" };
    }
    if (id === "sys") {
      var ratio = typeof s.readyProviders === "number" && s.totalProviders > 0 ? Math.min(1, s.readyProviders / s.totalProviders) : 0;
      return { title: t("hud.lbl.system"), body:
        '<div class="it"><div class="row"><span>' + esc(t("hud.agents")) + "</span><span>" + val(s.activeAgents) + "</span></div></div>" +
        '<div class="it"><div class="row"><span>' + esc(t("hud.approvals")) + '</span><span class="' + (s.pendingApprovals > 0 ? "wa" : "") + '">' + val(s.pendingApprovals) + "</span></div></div>" +
        '<div class="it"><div class="row"><span>' + esc(t("hud.providers")) + "</span><span>" + val(s.readyProviders) + "/" + val(s.totalProviders) + "</span></div>" +
        '<div class="bar"><b style="width:' + Math.round(ratio * 100) + '%"></b></div></div>' };
    }
    if (id === "inbox") {
      var ap = (m.approvals || [])[0];
      var apRow = ap
        ? '<div class="it row" data-hud-act="' + esc(ap.approveAct) + '" data-hud-tip="' + esc(ap.label) + '"><span><span class="hi">' + esc(t("hud.lbl.approval")) +
          '</span> <span class="wa">· ' + esc(clip(ap.label, 20)) + '</span></span><span class="lxh-p-deny" role="button" data-hud-act="' + esc(ap.denyAct) + '" aria-label="' + esc(t("hud.lbl.deny")) + '" data-hud-tip="' + esc(t("hud.lbl.deny") + ": " + ap.label) + '">×</span></div>'
        : '<div class="it"><span class="hi">' + esc(t("hud.lbl.approval")) + '</span> <span class="mu">· ' + (s.pendingApprovals > 0 ? val(s.pendingApprovals) : esc(t("hud.no_approvals"))) + "</span></div>";
      return { title: t("hud.lbl.inbox"), body:
        '<div class="it" data-hud-act="ask:hud.q.mail" data-hud-tip="' + esc(t("hud.q.mail")) + '"><span class="hi">' + esc(t("hud.lbl.gmail")) + '</span> <span class="mu">›</span></div>' +
        '<div class="it" data-hud-act="ask:hud.q.calendar" data-hud-tip="' + esc(t("hud.q.calendar")) + '"><span class="hi">' + esc(t("hud.lbl.calendar")) + '</span> <span class="mu">›</span></div>' +
        apRow +
        '<div class="it" data-hud-act="go:tasks"><span class="hi">' + esc(t("hud.lbl.task")) + '</span> <span class="mu">›</span></div>' };
    }
    var pn = projectName();
    return { title: t("hud.lbl.project"), body: '<div class="it hi">' + esc(pn ? clip(pn, 30) : ND) + "</div>" };
  }

  /* ---------------- Renderer ---------------- */

  function upper(s, lang) { try { return String(s).toLocaleUpperCase(lang || undefined); } catch (e) { return String(s).toUpperCase(); } }
  function lang() { try { return (root.document && root.document.documentElement.lang) || undefined; } catch (e) { return undefined; } }
  var raf = function (f) { return root.requestAnimationFrame ? root.requestAnimationFrame(f) : setTimeout(function () { f(Date.now()); }, 16); };
  var caf = function (id) { if (root.cancelAnimationFrame) root.cancelAnimationFrame(id); else clearTimeout(id); };
  function now() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }

  function Renderer() { this.R = null; }

  Renderer.prototype.mount = function (stageEl, api) {
    var doc = stageEl.ownerDocument || root.document, self = this;
    var R = this.R = { el: stageEl, api: api, t: api.t || function (k) { return k; }, reduced: !!api.reducedMotion,
      model: (api.getModel && api.getModel()) || core().toHudModel(null), L: null, active: false, raf: 0, pending: 0,
      clockTimer: 0, boot: 0, mx: -1e4, my: -1e4, s: 1, k: 1, hover: null, click: null, pulses: [], labels: null, sec: -1, panels: {} };
    R.fit = doc.createElement("div");
    R.fit.className = "lxh-p-fit";
    R.st = doc.createElement("div");
    R.st.className = "lxh-p-st";
    R.canvas = doc.createElement("canvas");
    R.st.appendChild(R.canvas);
    PANELS.forEach(function (p) {
      var el = doc.createElement("div");
      el.className = "lxh-p-pn";
      el.style.left = p.left + "px"; el.style.top = p.top + "px"; el.style.width = p.w + "px";
      if (p.act) el.setAttribute("data-hud-act", p.act);
      el.innerHTML = '<i class="k"></i><i class="k"></i><i class="k"></i><i class="k"></i><div class="bg"></div><div class="t"></div><div class="b"></div>';
      R.st.appendChild(el);
      R.panels[p.id] = { el: el, t: el.querySelector(".t"), b: el.querySelector(".b"), html: "" };
    });
    var btn = doc.createElement("button");
    btn.type = "button"; btn.className = "lxh-p-new"; btn.setAttribute("data-hud-act", "new");
    btn.textContent = "+ " + upper(R.t("hud.lbl.new_agent"), lang());
    R.st.appendChild(btn);
    R.fit.appendChild(R.st);
    stageEl.appendChild(R.fit);
    R.ctx = R.canvas.getContext ? R.canvas.getContext("2d") : null;

    R.onMove = function (e) { self._move(e); };
    R.onLeave = function () { R.mx = R.my = -1e4; R.hover = null; R.canvas.style.cursor = ""; api.tip(null); self._panelsNear(); self._kick(); };
    R.onClick = function (e) { self._click(e); };
    R.onResize = function () { self._fit(); self._kick(); };
    R.st.addEventListener("pointermove", R.onMove);
    R.st.addEventListener("pointerleave", R.onLeave);
    R.canvas.addEventListener("click", R.onClick);
    if (typeof root.ResizeObserver === "function") { R.ro = new root.ResizeObserver(R.onResize); R.ro.observe(stageEl); }
    else if (root.addEventListener) root.addEventListener("resize", R.onResize);
    this._fit();
    this.update(R.model);
  };

  Renderer.prototype._fit = function () {
    var R = this.R;
    if (!R) return;
    var w = R.el.clientWidth || SW, h = R.el.clientHeight || SH, s = Math.min(w / SW, h / SH);
    if (!(s > 0)) s = 1;
    R.s = s;
    R.st.style.transform = "scale(" + s + ")";
    R.st.style.left = Math.round((w - SW * s) / 2) + "px";
    R.st.style.top = Math.round((h - SH * s) / 2) + "px";
    R.k = Math.min(2.5, Math.max(1, (root.devicePixelRatio || 1) * s));
    R.canvas.width = Math.round(SW * R.k);
    R.canvas.height = Math.round(SH * R.k);
  };

  Renderer.prototype._labels = function () {
    var R = this.R, t = R.t, m = R.model, s = m.summary || {}, lg = lang(), C = core() || {};
    var ratio = typeof s.readyProviders === "number" && s.totalProviders > 0 ? Math.min(1, s.readyProviders / s.totalProviders) : null;
    var av = val(s.activeAgents);
    R.labels = {
      wing: upper(t("hud.dock.agents"), lg), core: upper(t("hud.agents"), lg),
      coreValue: av.length === 1 && av !== noData() ? "0" + av : av,
      task: upper(t("hud.lbl.task"), lg), taskValue: noData(),
      providers: upper(t("hud.providers"), lg), providerRatio: ratio,
      providerValue: val(s.readyProviders) + "/" + val(s.totalProviders),
      approvals: upper(t("hud.approvals"), lg), approvalValue: val(s.pendingApprovals), approvalHot: s.pendingApprovals > 0,
      empty: t("hud.empty"),
      dock: (C.DOCK || []).map(function (d) { return t(d.key); }),
      quick: (C.QUICK || []).map(function (q) { return t(q.label); }),
      month: "", weekday: "", clock: "", clockSec: "",
    };
    R.sec = -1;
  };

  Renderer.prototype._clock = function (d) {
    var R = this.R, sec = Math.floor(d.getTime() / 1000);
    if (sec === R.sec) return;
    R.sec = sec;
    var lg = lang(), L = R.labels, ts = d.toTimeString();
    L.clock = ts.slice(0, 5); L.clockSec = ts.slice(0, 8);
    try {
      L.month = upper(d.toLocaleDateString(lg, { month: "long" }), lg);
      L.weekday = upper(d.toLocaleDateString(lg, { weekday: "long" }), lg) + " · " + d.getFullYear();
    } catch (e) { L.month = String(d.getMonth() + 1); L.weekday = String(d.getFullYear()); }
  };

  Renderer.prototype._draw = function (ts) {
    var R = this.R, D = root.LunaxHudPanelDraw;
    if (!R || !R.ctx || !D || !R.L) return;
    var d = new Date();
    this._clock(d);
    R.ctx.setTransform(R.k, 0, 0, R.k, 0, 0);
    var e = R.reduced ? 1 : 1 - Math.pow(1 - R.boot, 3);
    try {
      D.frame(R.ctx, { t: R.reduced ? 0 : ts, e: e, mx: R.mx, my: R.my, now: d, reduced: R.reduced, hover: R.hover,
        click: R.click, L: R.L, labels: R.labels, pulses: R.pulses, wingHover: false });
    } catch (err) {
      try { console.warn("[LunaxHudPanel] draw failed", err); } catch (e2) {}
    }
  };

  Renderer.prototype._loop = function (ts) {
    var R = this.R, self = this;
    R.raf = 0;
    if (!R.active) return;
    R.boot = Math.min(1, R.boot + 0.015);
    this._draw(ts);
    R.raf = raf(function (t2) { self._loop(t2); });
  };

  // Reduced motion: one static frame on demand (model update, hover, clock tick).
  Renderer.prototype._kick = function () {
    var R = this.R, self = this;
    if (!R || !R.active || !R.reduced || R.pending) return;
    R.pending = raf(function () { R.pending = 0; self._draw(now()); });
  };

  Renderer.prototype._panelsNear = function () {
    var R = this.R;
    Object.keys(R.panels).forEach(function (id) {
      var el = R.panels[id].el, L = el.offsetLeft, T = el.offsetTop, W = el.offsetWidth, H = el.offsetHeight;
      var dx = Math.max(L - R.mx, 0, R.mx - (L + W)), dy = Math.max(T - R.my, 0, R.my - (T + H));
      el.classList.toggle("on", Math.hypot(dx, dy) < NEAR_PX);
    });
  };

  Renderer.prototype._toStage = function (e) {
    var r = this.R.st.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.R.s, y: (e.clientY - r.top) / this.R.s };
  };

  Renderer.prototype._tipText = function (it) {
    var t = this.R.t, a = it.agent;
    switch (it.kind) {
      case "agent": return a.label + ([a.provider, a.model].filter(Boolean).length ? " · " + [a.provider, a.model].filter(Boolean).join(" / ") : "");
      case "quick": return t(it.act.slice(4)); // act is "ask:<i18n key>"
      case "dock": return t(it.key);
      case "core": return t("hud.lbl.core");
      case "more": return "+" + this.R.L.overflow + " " + t("hud.more");
      case "date": return t("hud.q.calendar");
      case "task": return t("hud.lbl.task");
    }
    return "";
  };

  Renderer.prototype._move = function (e) {
    var R = this.R, p = this._toStage(e);
    R.mx = p.x; R.my = p.y;
    this._panelsNear();
    var onCanvas = e.target === R.canvas;
    var it = onCanvas && R.L ? hitItem(R.L.items, p.x, p.y) : null;
    if (it !== R.hover) {
      R.hover = it;
      R.canvas.style.cursor = it ? "pointer" : "";
      if (onCanvas) R.api.tip(it ? this._tipText(it) : null, e.clientX, e.clientY);
    } else if (it) R.api.tip(this._tipText(it), e.clientX, e.clientY);
    this._kick();
  };

  Renderer.prototype._click = function (e) {
    var R = this.R, p = this._toStage(e), it = R.L ? hitItem(R.L.items, p.x, p.y) : null;
    if (!it) return;
    e.preventDefault();
    R.click = { it: it, t: now() };
    R.api.dispatch(it.act);
    this._kick();
  };

  Renderer.prototype.update = function (model) {
    var R = this.R;
    if (!R) return;
    R.model = model && typeof model === "object" ? model : core().toHudModel(null);
    R.L = layout(R.model, R.el.clientWidth, R.el.clientHeight);
    R.hover = R.mx > 0 ? hitItem(R.L.items, R.mx, R.my) : null;
    this._labels();
    var t = R.t, m = R.model;
    PANELS.forEach(function (p) {
      var P = R.panels[p.id], c = panelHtml(p.id, m, t), html = esc(c.title) + "\u0000" + c.body;
      if (html === P.html) return;
      P.html = html;
      P.t.textContent = upper(c.title, lang());
      P.b.innerHTML = c.body;
    });
    this._kick();
  };

  Renderer.prototype.setActive = function (on) {
    var R = this.R, self = this;
    if (!R) return;
    R.active = !!on;
    if (!R.active) {
      if (R.raf) { caf(R.raf); R.raf = 0; }
      if (R.pending) { caf(R.pending); R.pending = 0; }
      if (R.clockTimer) { clearInterval(R.clockTimer); R.clockTimer = 0; }
      return;
    }
    if (R.reduced) {
      if (!R.clockTimer) R.clockTimer = setInterval(function () { self._kick(); }, 30000);
      this._kick();
    } else if (!R.raf) {
      R.raf = raf(function (t2) { self._loop(t2); });
    }
  };

  Renderer.prototype.destroy = function () {
    var R = this.R;
    if (!R) return;
    this.setActive(false);
    R.st.removeEventListener("pointermove", R.onMove);
    R.st.removeEventListener("pointerleave", R.onLeave);
    R.canvas.removeEventListener("click", R.onClick);
    if (R.ro) R.ro.disconnect();
    else if (root.removeEventListener) root.removeEventListener("resize", R.onResize);
    if (R.fit.parentNode) R.fit.parentNode.removeChild(R.fit);
    try { R.api.tip(null); } catch (e) {}
    this.R = null;
  };

  // The core calls mount/update/setActive/destroy on this object; one stage at a time.
  var renderer = new Renderer();

  return { renderer: renderer, layout: layout, hitItem: hitItem, MAX_AGENTS: MAX_AGENTS };
});
