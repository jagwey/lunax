/* ==========================================================================
   Lunax HUD home - core layer.
   Owns the style registry, the graph -> HudModel adapter, the action
   dispatcher, hit testing, mount/unmount inside #lunax-workspace-root, the
   bottom command bar, the shared tooltip/toast and visibility pausing.
   Style renderers (lunax-hud-panel/orbit/net.js) register through
   LunaxHud.register(name, renderer). No fake numbers: a missing graph gives
   null counts, which renderers print as NO_DATA (an en dash).
   ========================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.LunaxHud = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (root) {
  "use strict";

  var STYLES = ["panel", "orbit", "net", "off"];
  var STORAGE_KEY = "lunax.home.style";
  var DEFAULT_STYLE = "panel";
  var NO_DATA = "–"; // shown when a count has no data source (never a fake number)

  // One dock definition shared by every renderer. `key` is the i18n label key.
  var DOCK = [
    { key: "hud.dock.chat", act: "go:chat", icon: "chat" },
    { key: "hud.dock.code", act: "code", icon: "code" },
    { key: "hud.dock.agents", act: "go:teams", icon: "agents" },
    { key: "hud.dock.tasks", act: "go:tasks", icon: "tasks" },
    { key: "hud.dock.brain", act: "go:files", icon: "brain" },
    { key: "hud.dock.terminal", act: "go:terminal", icon: "terminal" },
    { key: "hud.dock.camera", act: "camera", icon: "camera" },
    { key: "hud.dock.connect", act: "go:mcp", icon: "connect" },
    { key: "hud.dock.settings", act: "go:settings", icon: "settings" },
  ];

  // Keys written out in full (no concatenation) so test_i18n can check every one.
  var QUICK = [
    { name: "calendar", label: "hud.ql.calendar", act: "ask:hud.q.calendar" }, { name: "mail", label: "hud.ql.mail", act: "ask:hud.q.mail" },
    { name: "task", label: "hud.ql.task", act: "ask:hud.q.task" }, { name: "remind", label: "hud.ql.remind", act: "ask:hud.q.remind" },
    { name: "phone", label: "hud.ql.phone", act: "ask:hud.q.phone" }, { name: "screen", label: "hud.ql.screen", act: "ask:hud.q.screen" },
    { name: "test", label: "hud.ql.test", act: "ask:hud.q.test" }, { name: "research", label: "hud.ql.research", act: "ask:hud.q.research" },
    { name: "note", label: "hud.ql.note", act: "ask:hud.q.note" }, { name: "report", label: "hud.ql.report", act: "ask:hud.q.report" },
  ];

  // Small stroke icons (24x24) for DOM renderers. Canvas renderers can draw their own.
  var P = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';
  var ICONS = {
    chat: P + '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    code: P + '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg>',
    agents: P + '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="10" r="2.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 20c0-2 1-3.6 3-4.3"/></svg>',
    tasks: P + '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/></svg>',
    brain: P + '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/></svg>',
    terminal: P + '<path d="m4 17 6-5-6-5M12 19h8"/></svg>',
    camera: P + '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    connect: P + '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
    settings: P + '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3.6 14H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  };

  var ACTIVE_STATUSES = { running: 0, planning: 0, awaiting_approval: 0 }, READY_PROVIDER = { ready: 1, running: 1 };

  /* ---------------- i18n ---------------- */

  function tw(key, vars) {
    try {
      if (root && typeof root.t === "function") {
        var got = root.t(key, vars);
        if (got && got !== key) return got;
      }
    } catch (e) {}
    return key;
  }

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------------- Style ---------------- */

  function validStyle(s) {
    return STYLES.indexOf(s) >= 0 ? s : DEFAULT_STYLE;
  }

  function getStyle() {
    try { return validStyle(root.localStorage.getItem(STORAGE_KEY)); } catch (e) { return DEFAULT_STYLE; }
  }

  // Small windows fall back to lighter styles; the stored choice is never rewritten here.
  function resolveStyle(stored, width) {
    var s = validStyle(stored);
    if (s === "off") return "off";
    var w = typeof width === "number" && isFinite(width) ? width : 1400;
    if (w < 600 && (s === "panel" || s === "orbit")) return "net";
    if (s === "panel" && w < 900) return "orbit";
    return s;
  }

  /* ---------------- Model ---------------- */

  function num(v) {
    return typeof v === "number" && isFinite(v) ? v : null;
  }

  function emptySummary() {
    return { activeAgents: null, runningCommands: null, pendingApprovals: null, readyProviders: null, totalProviders: null };
  }

  function toHudModel(graph) {
    var model = { agents: [], approvals: [], providers: [], summary: emptySummary(), feed: [] };
    if (!graph || !Array.isArray(graph.nodes)) return model;
    var agents = [];
    graph.nodes.forEach(function (n, i) {
      if (!n || typeof n !== "object") return;
      if (n.kind === "session" || n.kind === "subagent") {
        var sid = String(n.session_id || n.raw_id || String(n.id || "").replace(/^sess:/, ""));
        if (!sid) return;
        agents.push({
          id: String(n.id || "sess:" + sid),
          sessionId: sid,
          label: String(n.label || n.title || sid),
          provider: String(n.provider_id || ""),
          model: String(n.model || ""),
          status: String(n.status || "waiting"),
          activity: String(n.current_activity || ""),
          approvals: num(n.pending_approvals) || 0,
          act: "session:" + sid,
          _i: i,
        });
      } else if (n.kind === "approval") {
        var aid = String(n.raw_id || String(n.id || "").replace(/^(appr|ap):/, ""));
        if (!aid) return;
        model.approvals.push({
          id: aid,
          label: String(n.label || n.summary || aid),
          sessionId: n.session_id ? String(n.session_id) : "",
          approveAct: "decide:approve:" + aid,
          denyAct: "decide:deny:" + aid,
        });
      } else if (n.kind === "provider") {
        var pid = String(n.raw_id || String(n.id || "").replace(/^prov:/, ""));
        if (!pid) return;
        model.providers.push({ id: pid, label: String(n.label || pid), ready: READY_PROVIDER[n.status] === 1 });
      }
    });
    agents.sort(function (a, b) {
      var ra = a.status in ACTIVE_STATUSES ? 0 : 1;
      var rb = b.status in ACTIVE_STATUSES ? 0 : 1;
      return ra - rb || a._i - b._i;
    });
    model.agents = agents.map(function (a) { delete a._i; return a; });
    model.feed = model.agents
      .filter(function (a) { return a.activity; })
      .slice(0, 8)
      .map(function (a) { return a.label + ": " + a.activity; });
    var s = graph.summary;
    if (s && typeof s === "object") {
      model.summary = {
        activeAgents: num(s.active_agents),
        runningCommands: num(s.running_commands),
        pendingApprovals: num(s.pending_approvals),
        readyProviders: num(s.ready_providers),
        totalProviders: num(s.total_providers),
      };
    }
    return model;
  }

  /* ---------------- Actions ---------------- */

  var BARE = { code: 1, mind: 1, "new": 1, camera: 1 };
  var WITH_ARG = { go: 1, ask: 1, say: 1, session: 1 };

  function parseAction(str) {
    if (typeof str !== "string" || !str) return null;
    var i = str.indexOf(":");
    var type = i < 0 ? str : str.slice(0, i);
    var rest = i < 0 ? "" : str.slice(i + 1);
    if (BARE[type]) return i < 0 ? { type: type, arg: "", arg2: "" } : null;
    if (WITH_ARG[type]) return rest ? { type: type, arg: rest, arg2: "" } : null;
    if (type === "decide") {
      var j = rest.indexOf(":");
      var decision = j < 0 ? "" : rest.slice(0, j);
      var id = j < 0 ? "" : rest.slice(j + 1);
      if ((decision === "approve" || decision === "deny") && id) return { type: type, arg: decision, arg2: id };
    }
    return null;
  }

  function pick(deps, key, fallback) {
    return deps && Object.prototype.hasOwnProperty.call(deps, key) ? deps[key] : fallback;
  }

  function defaultWs() {
    return root && root.LunaxWorkspace && root.LunaxWorkspace.app ? root.LunaxWorkspace.app : null;
  }

  function defaultNav() {
    try { return root.Alpine && root.Alpine.store("nav") ? root.Alpine.store("nav") : null; } catch (e) { return null; }
  }

  function sendText(text, ws, send, doc) {
    if (ws && typeof ws.openPage === "function") ws.openPage("chat");
    if (typeof send === "function") { send(text); return; }
    var input = doc && typeof doc.getElementById === "function" ? doc.getElementById("chatInput") : null;
    if (input) {
      input.value = text;
      if (typeof input.focus === "function") input.focus();
    }
  }

  // Runs one action string. deps = { ws, nav, send, t, doc } (globals when omitted).
  function dispatch(str, deps) {
    var a = parseAction(str);
    if (!a) return false;
    var ws = pick(deps, "ws", defaultWs());
    var send = pick(deps, "send", root && root.ReiSend);
    var t = pick(deps, "t", tw) || tw;
    var doc = pick(deps, "doc", root && root.document);
    try {
      switch (a.type) {
        case "go":
          if (ws && typeof ws.openPage === "function") ws.openPage(a.arg);
          else { var nav = pick(deps, "nav", defaultNav()); if (nav) nav.go(a.arg); }
          return true;
        case "ask": sendText(t(a.arg), ws, send, doc); return true;
        case "say": sendText(a.arg, ws, send, doc); return true;
        case "code": if (ws) ws.setCenterView("chat"); return !!ws;
        case "mind": if (ws) ws.setCenterView("mind"); return !!ws;
        case "session": if (ws) ws.selectSession(a.arg); return !!ws;
        case "decide": if (ws) ws.decide(a.arg2, a.arg); return !!ws;
        case "new": if (ws) ws.newSession(); return !!ws;
        case "camera": if (ws) ws.setMode("classic", "mascot"); return !!ws;
      }
    } catch (e) {
      try { console.warn("[LunaxHud] action failed", str, e); } catch (e2) {}
    }
    return false;
  }

  // Nearest item whose radius contains the point, or null.
  function hitTest(items, x, y) {
    var best = null;
    var bestD = Infinity;
    (items || []).forEach(function (it) {
      if (!it || !it.act) return;
      var dx = x - it.x;
      var dy = y - it.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d <= (it.r || 0) && d < bestD) { best = it.act; bestD = d; }
    });
    return best;
  }

  /* ---------------- Registry + mount ---------------- */

  var renderers = {}, H = { rootEl: null, stage: null, tipEl: null, toastEl: null, renderer: null, name: "",
    model: toHudModel(null), unsubGraph: null, resizeTimer: null, toastTimer: null, bound: false };

  function register(name, renderer) {
    if (!name || !renderer || typeof renderer.mount !== "function") return;
    renderers[name] = renderer;
    if (H.rootEl && !H.renderer) swapRenderer(true);
    else if (H.rootEl && H.name === name) swapRenderer(true);
  }

  function getModel() { return H.model; }

  function reducedMotion() {
    try { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
  }

  function isVisible() {
    var doc = root.document;
    return !doc || doc.visibilityState !== "hidden";
  }

  function showTip(text, x, y) {
    if (!H.tipEl) return;
    if (!text) { H.tipEl.hidden = true; return; }
    H.tipEl.textContent = text;
    H.tipEl.hidden = false;
    H.tipEl.style.left = Math.round(x + 14) + "px";
    H.tipEl.style.top = Math.round(y + 14) + "px";
  }

  function toast(text) {
    if (!H.toastEl || !text) return;
    H.toastEl.textContent = text;
    H.toastEl.classList.add("show");
    clearTimeout(H.toastTimer);
    H.toastTimer = setTimeout(function () { if (H.toastEl) H.toastEl.classList.remove("show"); }, 2400);
  }

  var STATUS_KEYS = { running: "hud.st.running", planning: "hud.st.planning", waiting: "hud.st.waiting", awaiting_approval: "hud.st.awaiting_approval",
    error: "hud.st.error", failed: "hud.st.failed", completed: "hud.st.completed", done: "hud.st.done", idle: "hud.st.idle" };
  // Agent status -> readable label (hud.st.*); unknown states stay as the raw value.
  function statusText(st) {
    var s = String(st || "");
    var key = Object.prototype.hasOwnProperty.call(STATUS_KEYS, s) ? STATUS_KEYS[s] : "", got = key ? tw(key) : key;
    return !key || got === key ? s : got;
  }

  function rendererApi() {
    return { dispatch: function (s) { return dispatch(s); }, t: tw, status: statusText, reducedMotion: reducedMotion(), hitTest: hitTest,
      tip: showTip, toast: toast, dock: DOCK, quick: QUICK, icons: ICONS, getModel: getModel };
  }

  // Built-in fallback while a style renderer is missing: real counts, real actions, no canvas.
  var basicRenderer = {
    mount: function (el) { this.el = el; },
    update: function (m) {
      if (!this.el) return;
      var dash = function (v) { return v === null ? NO_DATA : String(v); };
      var s = m.summary;
      var agents = m.agents.slice(0, 12).map(function (a) {
        return '<button type="button" class="lx-hud-chip" data-hud-act="' + escHtml(a.act) + '" data-hud-tip="' +
          escHtml(a.provider + (a.model ? " / " + a.model : "")) + '">' + escHtml(a.label) + " <small>" + escHtml(a.status) + "</small></button>";
      }).join("");
      var quick = QUICK.map(function (q) {
        return '<button type="button" class="lx-hud-chip" data-hud-act="' + q.act + '">' + escHtml(tw(q.label)) + "</button>";
      }).join("");
      this.el.innerHTML =
        '<div class="lx-hud-basic">' +
          '<div class="lx-hud-stats">' +
            "<span>" + escHtml(tw("hud.agents")) + " <b>" + dash(s.activeAgents) + "</b></span>" +
            '<span data-hud-act="code">' + escHtml(tw("hud.approvals")) + " <b>" + dash(s.pendingApprovals) + "</b></span>" +
            "<span>" + escHtml(tw("hud.providers")) + " <b>" + dash(s.readyProviders) + "/" + dash(s.totalProviders) + "</b></span>" +
          "</div>" +
          '<div class="lx-hud-row">' + (agents || '<span class="lx-hud-empty">' + escHtml(tw("hud.empty")) + "</span>") +
            '<button type="button" class="lx-hud-chip" data-hud-act="new">+ ' + escHtml(tw("hud.lbl.new_agent")) + "</button></div>" +
          '<div class="lx-hud-row">' + quick + "</div>" +
          '<nav class="lx-hud-dock">' + DOCK.map(function (d) {
            return '<button type="button" data-hud-act="' + d.act + '">' + ICONS[d.icon] + "<span>" + escHtml(tw(d.key)) + "</span></button>";
          }).join("") + "</nav>" +
        "</div>";
    },
    setActive: function () {},
    destroy: function () { if (this.el) this.el.innerHTML = ""; this.el = null; },
  };

  function swapRenderer(force) {
    if (!H.stage) return;
    var name = resolveStyle(getStyle(), root.innerWidth);
    if (name === "off") { unmount(); return; }
    var next = renderers[name] || basicRenderer;
    if (!force && next === H.renderer && name === H.name) return;
    if (H.renderer) { try { H.renderer.destroy(); } catch (e) {} }
    H.stage.innerHTML = "";
    H.name = name;
    H.renderer = next;
    H.rootEl.setAttribute("data-hud-style", name);
    try {
      next.mount(H.stage, rendererApi());
      next.update(H.model);
      next.setActive(isVisible());
    } catch (e) {
      try { console.warn("[LunaxHud] renderer failed", name, e); } catch (e2) {}
    }
  }

  function onRootClick(e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-hud-act]") : null;
    if (!el || !H.rootEl || !H.rootEl.contains(el)) return;
    e.preventDefault();
    dispatch(el.getAttribute("data-hud-act"));
  }

  function onRootOver(e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-hud-tip]") : null;
    if (el && el.getAttribute("data-hud-tip")) showTip(el.getAttribute("data-hud-tip"), e.clientX, e.clientY);
    else if (e.target && e.target.tagName !== "CANVAS") showTip(null);
  }

  function onBarSubmit(e) {
    e.preventDefault();
    var input = H.rootEl && H.rootEl.querySelector("#lxHudBarInput");
    var text = input ? String(input.value || "").trim() : "";
    if (!text) return;
    input.value = "";
    dispatch("say:" + text);
  }

  function onVisibility() { if (H.renderer) { try { H.renderer.setActive(isVisible()); } catch (e) {} } }

  function onResize() {
    clearTimeout(H.resizeTimer);
    H.resizeTimer = setTimeout(function () { swapRenderer(false); }, 150);
  }

  function mount() {
    var doc = root.document;
    if (!doc || getStyle() === "off") return;
    var wsRoot = doc.getElementById("lunax-workspace-root");
    if (!wsRoot) return;
    if (!H.rootEl) {
      var el = doc.getElementById("lunax-hud-root") || doc.createElement("div");
      el.id = "lunax-hud-root";
      el.className = "lx-hud-root";
      el.innerHTML =
        '<div class="lx-hud-stage"></div>' +
        '<div class="lx-hud-tip" hidden></div>' +
        '<div class="lx-hud-toast" role="status" aria-live="polite"></div>' +
        '<form class="lx-hud-bar" autocomplete="off">' +
          '<input id="lxHudBarInput" type="text" placeholder="' + escHtml(tw("hud.bar_ph")) + '" aria-label="' + escHtml(tw("hud.bar_ph")) + '">' +
          '<button type="submit" aria-label="' + escHtml(tw("hud.bar_ph")) + '">' + ICONS.chat + "</button>" +
        "</form>";
      if (el.parentNode !== wsRoot) wsRoot.appendChild(el);
      H.rootEl = el;
      H.stage = el.querySelector(".lx-hud-stage");
      H.tipEl = el.querySelector(".lx-hud-tip");
      H.toastEl = el.querySelector(".lx-hud-toast");
      el.addEventListener("click", onRootClick);
      el.addEventListener("mouseover", onRootOver);
      el.querySelector(".lx-hud-bar").addEventListener("submit", onBarSubmit);
      doc.addEventListener("visibilitychange", onVisibility);
      root.addEventListener("resize", onResize);
    }
    var ws = defaultWs();
    if (!H.unsubGraph && ws && typeof ws.onGraph === "function") {
      H.unsubGraph = ws.onGraph(function (g) {
        H.model = toHudModel(g);
        if (H.renderer) { try { H.renderer.update(H.model); } catch (e) {} }
      });
    }
    swapRenderer(true);
  }

  function unmount() {
    if (H.unsubGraph) { try { H.unsubGraph(); } catch (e) {} H.unsubGraph = null; }
    if (H.renderer) {
      try { H.renderer.setActive(false); H.renderer.destroy(); } catch (e) {}
      H.renderer = null;
    }
    H.name = "";
    if (H.rootEl) {
      var doc = root.document;
      if (doc) doc.removeEventListener("visibilitychange", onVisibility);
      root.removeEventListener("resize", onResize);
      if (H.rootEl.parentNode) H.rootEl.parentNode.removeChild(H.rootEl);
    }
    clearTimeout(H.resizeTimer);
    clearTimeout(H.toastTimer);
    H.rootEl = H.stage = H.tipEl = H.toastEl = null;
  }

  function setStyle(name) {
    var s = validStyle(name);
    try { root.localStorage.setItem(STORAGE_KEY, s); } catch (e) {}
    try {
      if (typeof root.dispatchEvent === "function" && typeof CustomEvent === "function") {
        root.dispatchEvent(new CustomEvent("lunax-home-style-change", { detail: { style: s } }));
      }
    } catch (e) {}
    if (!H.rootEl) return;
    if (s === "off") {
      unmount();
      var ws = defaultWs();
      if (ws && typeof ws.setCenterView === "function") ws.setCenterView("chat");
    } else {
      swapRenderer(false);
    }
  }

  function bindGlobal() {
    if (H.bound || !root || typeof root.addEventListener !== "function" || !root.document) return;
    H.bound = true;
    root.addEventListener("lunax-hud-view", function (e) {
      if (e && e.detail && e.detail.on) mount();
      else unmount();
    });
    // Workspace may already be in the hud view if this script loads after it mounted.
    var ws = defaultWs();
    var st = ws && typeof ws.getState === "function" ? ws.getState() : null;
    if (st && st.mounted && st.mode === "workspace" && st.centerView === "hud") mount();
  }
  bindGlobal();

  return {
    STYLES: STYLES,
    STORAGE_KEY: STORAGE_KEY,
    NO_DATA: NO_DATA,
    DOCK: DOCK,
    QUICK: QUICK,
    ICONS: ICONS,
    getStyle: getStyle,
    setStyle: setStyle,
    resolveStyle: resolveStyle,
    toHudModel: toHudModel,
    statusText: statusText,
    parseAction: parseAction,
    dispatch: dispatch,
    hitTest: hitTest,
    register: register,
    getModel: getModel,
    mount: mount,
    unmount: unmount,
  };
});
