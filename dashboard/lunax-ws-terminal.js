/* Lunax workspace: persistent interactive terminals per session (T3 Code style).
 *
 * The server keeps a real PTY alive per terminal (server/lunax_workspace/pty_manager.py).
 * This module owns one host element that survives workspace re-renders: the workspace moves
 * it into the terminal tab slot after each render and detaches it before the next one.
 * The socket authenticates with a single-use ticket sent as the first message, never in
 * the URL. Each terminal reconnects on its own with a fresh ticket.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LunaxWsTerminal = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var API = "/api/lunax/workspace";
  var MAX_RETRY = 8;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function tr(t, key, fallback) {
    try {
      var got = typeof t === "function" ? t(key, fallback) : "";
      return got && got !== key ? got : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function fill(text, vars) {
    return String(text).replace(/\{(\w+)\}/g, function (m, k) { return vars && k in vars ? String(vars[k]) : m; });
  }

  function retryDelay(attempt) {
    return Math.min(10000, 500 * Math.pow(2, Math.max(0, attempt)));
  }

  function wsUrl(loc, sessionId, terminalId) {
    var proto = loc && loc.protocol === "https:" ? "wss:" : "ws:";
    var host = (loc && loc.host) || "127.0.0.1";
    return proto + "//" + host + API + "/sessions/" + encodeURIComponent(sessionId) +
      "/terminals/" + encodeURIComponent(terminalId) + "/ws";
  }

  function reasonText(t, availability) {
    var reason = availability && availability.reason;
    if (reason === "pywinpty_missing") {
      return tr(t, "lxws.term.need_pywinpty", "The terminal needs pywinpty on Windows. Install it with: pip install pywinpty, then restart Lunax.");
    }
    return tr(t, "lxws.term.unsupported", "This server has no PTY support, so the interactive terminal is off.");
  }

  // Pure view of the toolbar and tabs, testable without a DOM.
  function renderBar(t, view) {
    if (view.loadError) {
      var forbidden = view.loadError === 403;
      var message = forbidden ? tr(t, "lxws.term.owner_only", "Only the owner can open a terminal.") :
        tr(t, "lxws.term.load_failed", "Could not load terminals.");
      var retry = forbidden ? "" : ' <button type="button" class="lx-btn lx-btn-xs" data-lxpty-act="refresh">' +
        esc(tr(t, "lxws.term.reconnect", "Reconnect")) + "</button>";
      return '<div class="lx-pty-msg lx-pty-warn" role="status">' + esc(message) + retry + "</div>";
    }
    if (!view.availability) {
      return '<div class="lx-pty-msg">' + esc(tr(t, "lxws.term.loading", "Loading terminals...")) + "</div>";
    }
    if (!view.availability.available) {
      return '<div class="lx-pty-msg lx-pty-warn" role="status">' + esc(reasonText(t, view.availability)) + "</div>";
    }
    var tabs = (view.terminals || []).map(function (term) {
      var label = fill(tr(t, "lxws.term.tab", "Shell {n}"), { n: term.index });
      var state = term.exited ? " exited" : (view.status[term.id] === "open" ? " live" : "");
      return '<button type="button" role="tab" class="lx-pty-tab' + (term.id === view.active ? " active" : "") + state +
        '" data-lxpty-act="select" data-lxpty-id="' + esc(term.id) + '" aria-selected="' + (term.id === view.active) + '">' +
        esc(label) + "</button>";
    }).join("");
    var full = view.availability.live >= view.availability.max;
    var newBtn = full
      ? '<span class="lx-pty-note">' + esc(fill(tr(t, "lxws.term.limit", "Limit of {n} terminals reached"), { n: view.availability.max })) + "</span>"
      : '<button type="button" class="lx-btn lx-btn-xs" data-lxpty-act="new" title="' + esc(tr(t, "lxws.term.new", "New terminal")) + '">+ ' +
        esc(tr(t, "lxws.term.new", "New terminal")) + "</button>";
    var acts = view.active
      ? '<button type="button" class="lx-btn lx-btn-xs" data-lxpty-act="restart">' + esc(tr(t, "lxws.term.restart", "Restart")) + "</button>" +
        '<button type="button" class="lx-btn lx-btn-xs lx-btn-crimson" data-lxpty-act="kill">' + esc(tr(t, "lxws.term.kill", "Kill")) + "</button>"
      : "";
    var stateLine = "";
    var st = view.active ? view.status[view.active] : "";
    if (st === "retry") stateLine = tr(t, "lxws.term.reconnecting", "Reconnecting...");
    else if (st === "lost") {
      stateLine = tr(t, "lxws.term.disconnected", "Disconnected.");
      acts = '<button type="button" class="lx-btn lx-btn-xs" data-lxpty-act="reconnect">' + esc(tr(t, "lxws.term.reconnect", "Reconnect")) + "</button>" + acts;
    }
    var empty = (view.terminals || []).length ? "" :
      '<div class="lx-pty-msg">' + esc(tr(t, "lxws.term.empty", "No terminal yet. Open one in this session folder.")) + "</div>";
    return '<div class="lx-pty-bar"><div class="lx-pty-tabs" role="tablist">' + tabs + "</div>" +
      '<div class="lx-pty-acts">' + (stateLine ? '<span class="lx-pty-note">' + esc(stateLine) + "</span>" : "") + acts + newBtn + "</div></div>" + empty;
  }

  function create(opts) {
    var o = opts || {};
    var t = o.t;
    var apiFetch = o.apiFetch;
    var doc = o.document || (typeof document !== "undefined" ? document : null);
    var WS = o.WebSocket || (typeof WebSocket !== "undefined" ? WebSocket : null);
    var loc = o.location || (typeof location !== "undefined" ? location : null);
    var loadXterm = o.loadXterm || defaultLoadXterm;

    var host = doc.createElement("div");
    host.className = "lx-pty";
    var barEl = doc.createElement("div");
    var screens = doc.createElement("div");
    screens.className = "lx-pty-screens";
    host.appendChild(barEl);
    host.appendChild(screens);

    var view = { sessionId: "", availability: null, terminals: [], active: "", status: {}, loadError: 0 };
    var attachment = 0;
    var conns = {};   // terminalId -> { xterm, fit, el, ws, attempt, timer, closing }
    var resizeObs = null;

    function drawBar() { barEl.innerHTML = renderBar(t, view); }

    function showActive() {
      Object.keys(conns).forEach(function (id) {
        conns[id].el.style.display = id === view.active ? "" : "none";
      });
      fitActive();
    }

    function fitActive() {
      var c = conns[view.active];
      if (!c || !c.fit || !host.isConnected) return;
      try { c.fit.fit(); } catch (e) {}
    }

    function apply(data) {
      if (!data) return;
      view.loadError = 0;
      if (data.availability) view.availability = data.availability;
      if (data.terminals) view.terminals = data.terminals;
      var ids = view.terminals.map(function (x) { return x.id; });
      Object.keys(conns).forEach(function (id) { if (ids.indexOf(id) < 0) dropConn(id); });
      if (ids.indexOf(view.active) < 0) view.active = ids.length ? ids[ids.length - 1] : "";
    }

    function fail(err) {
      var detail = err && err.data && err.data.detail;
      if (detail && detail.code === "pywinpty_missing") {
        view.availability = { available: false, reason: "pywinpty_missing" };
      }
      if (typeof o.toast === "function") o.toast((detail && detail.message) || (err && err.message) || String(err), "error");
      drawBar();
    }

    function path(suffix) {
      return API + "/sessions/" + encodeURIComponent(view.sessionId) + "/terminals" + (suffix || "");
    }

    async function refresh() {
      var generation = attachment;
      try {
        var data = await apiFetch(path(""));
        if (generation !== attachment) return;
        apply(data);
        drawBar();
        view.terminals.forEach(function (term) { if (!conns[term.id]) connect(term.id); });
        showActive();
      } catch (err) {
        if (generation !== attachment) return;
        if (!view.availability || (err && (err.status === 403 || err.status === 404))) {
          dropAll();
          view.loadError = err && err.status || 500;
          drawBar();
        } else fail(err);
      }
    }

    async function spawn() {
      var sid = view.sessionId;
      var size = guessSize();
      try {
        var data = await apiFetch(path(""), { method: "POST", body: size });
        if (sid !== view.sessionId) return;
        apply(data);
        view.active = data.terminal.id;
        drawBar();
        connect(view.active);
      } catch (err) { if (sid === view.sessionId) fail(err); }
    }

    async function kill(id) {
      if (!id) return;
      var sid = view.sessionId;
      try {
        var data = await apiFetch(path("/" + encodeURIComponent(id)), { method: "DELETE" });
        if (sid !== view.sessionId) return;
        dropConn(id);
        apply(data);
        drawBar();
        showActive();
      } catch (err) { if (sid === view.sessionId) fail(err); }
    }

    async function restart(id) {
      if (!id) return;
      var sid = view.sessionId;
      try {
        var data = await apiFetch(path("/" + encodeURIComponent(id) + "/restart"), { method: "POST" });
        if (sid !== view.sessionId) return;
        dropConn(id);
        apply(data);
        view.active = data.terminal.id;
        drawBar();
        connect(view.active);
      } catch (err) { if (sid === view.sessionId) fail(err); }
    }

    function guessSize() {
      var w = screens.clientWidth || 640;
      var h = screens.clientHeight || 320;
      return { cols: Math.max(20, Math.min(400, Math.floor(w / 8))), rows: Math.max(5, Math.min(200, Math.floor(h / 17))) };
    }

    function ensureScreen(id) {
      if (conns[id]) return Promise.resolve(conns[id]);
      var c = { el: doc.createElement("div"), xterm: null, fit: null, ws: null, attempt: 0, timer: null, closing: false };
      c.el.className = "lx-pty-screen";
      c.el.style.display = id === view.active ? "" : "none";
      screens.appendChild(c.el);
      conns[id] = c;
      return loadXterm().then(function (lib) {
        if (conns[id] !== c) return c;
        c.xterm = new lib.Terminal({ cursorBlink: true, convertEol: false, scrollback: 5000, fontSize: 12,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" });
        c.fit = new lib.FitAddon();
        c.xterm.loadAddon(c.fit);
        c.xterm.open(c.el);
        c.xterm.onData(function (d) { send(c, { type: "in", data: d }); });
        c.xterm.onResize(function (sz) { send(c, { type: "resize", rows: sz.rows, cols: sz.cols }); });
        if (id === view.active) fitActive();
        return c;
      });
    }

    function send(c, msg) {
      if (c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
    }

    async function connect(id) {
      var sid = view.sessionId;
      var c;
      try { c = await ensureScreen(id); } catch (err) {
        if (sid === view.sessionId) {
          dropConn(id);
          view.status[id] = "lost";
          fail(err);
        }
        return;
      }
      if (sid !== view.sessionId || conns[id] !== c || !WS) return;
      if (c.ws && c.ws.readyState <= 1) return;
      var ticket;
      try {
        ticket = (await apiFetch(path("/" + encodeURIComponent(id) + "/ticket"), { method: "POST" })).ticket;
      } catch (err) {
        if (conns[id] !== c) return;
        if (err && err.status === 404) {
          apply({ terminals: view.terminals.filter(function (x) { return x.id !== id; }) });
          drawBar();
          showActive();
          return;
        }
        return scheduleRetry(id, c);
      }
      if (conns[id] !== c || (c.ws && c.ws.readyState <= 1)) return;
      var ws = new WS(wsUrl(loc, sid, id));
      c.ws = ws;
      ws.onopen = function () { ws.send(JSON.stringify({ type: "auth", ticket: ticket })); };
      ws.onmessage = function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.type === "hello") {
          c.attempt = 0;
          view.status[id] = "open";
          if (c.xterm) {
            c.xterm.reset();
            if (msg.scrollback) c.xterm.write(msg.scrollback);
            send(c, { type: "resize", rows: c.xterm.rows, cols: c.xterm.cols });
          }
          drawBar();
        } else if (msg.type === "out") {
          if (c.xterm) c.xterm.write(msg.data);
        } else if (msg.type === "exit") {
          markExited(id);
          if (c.xterm) c.xterm.write("\r\n" + tr(t, "lxws.term.exited", "[process exited]") + "\r\n");
        }
      };
      ws.onclose = function () {
        if (c.ws === ws) c.ws = null;
        if (c.closing || conns[id] !== c || isExited(id)) return;
        scheduleRetry(id, c);
      };
    }

    function scheduleRetry(id, c) {
      if (c.attempt >= MAX_RETRY) { view.status[id] = "lost"; drawBar(); return; }
      view.status[id] = "retry";
      drawBar();
      clearTimeout(c.timer);
      c.timer = setTimeout(function () { if (conns[id] === c) connect(id); }, retryDelay(c.attempt++));
    }

    function isExited(id) {
      return view.terminals.some(function (x) { return x.id === id && x.exited; });
    }

    function markExited(id) {
      var alreadyExited = isExited(id);
      view.terminals.forEach(function (x) { if (x.id === id) x.exited = true; });
      view.status[id] = "exited";
      drawBar();
      if (!alreadyExited && view.availability && view.availability.live >= view.availability.max) refresh();
    }

    function dropConn(id) {
      var c = conns[id];
      if (!c) return;
      c.closing = true;
      clearTimeout(c.timer);
      try { if (c.ws) c.ws.close(); } catch (e) {}
      try { if (c.xterm) c.xterm.dispose(); } catch (e) {}
      if (c.el.parentNode) c.el.parentNode.removeChild(c.el);
      delete conns[id];
      delete view.status[id];
    }

    function dropAll() { Object.keys(conns).forEach(dropConn); }

    host.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("[data-lxpty-act]") : null;
      if (!btn) return;
      ev.stopPropagation();
      var act = btn.getAttribute("data-lxpty-act");
      if (act === "new") spawn();
      else if (act === "refresh") refresh();
      else if (act === "kill") kill(view.active);
      else if (act === "restart") restart(view.active);
      else if (act === "reconnect") { var c = conns[view.active]; if (c) c.attempt = 0; connect(view.active); }
      else if (act === "select") {
        view.active = btn.getAttribute("data-lxpty-id") || "";
        drawBar();
        showActive();
        var cur = conns[view.active];
        if (cur && cur.xterm) cur.xterm.focus();
      }
    });

    if (typeof ResizeObserver === "function") {
      resizeObs = new ResizeObserver(function () { fitActive(); });
      resizeObs.observe(screens);
    }

    return {
      host: host,
      view: view,
      // Move the host into the tab slot for this session. Shells keep running server side.
      attach: function (slot, sessionId) {
        if (host.parentNode !== slot) slot.appendChild(host);
        if (sessionId !== view.sessionId) {
          dropAll();
          attachment++;
          view.sessionId = sessionId;
          view.availability = null;
          view.loadError = 0;
          view.terminals = [];
          view.active = "";
          drawBar();
          refresh();
        } else {
          fitActive();
        }
      },
      focus: function () {
        var c = conns[view.active];
        if (c && c.xterm) c.xterm.focus();
      },
      detach: function () {
        if (host.parentNode) host.parentNode.removeChild(host);
      },
      suspend: function () {
        dropAll();
        attachment++;
        view.sessionId = "";
      },
      hasFocus: function () { return !!(doc.activeElement && host.contains(doc.activeElement)); },
      dispose: function () {
        dropAll();
        attachment++;
        if (resizeObs) resizeObs.disconnect();
        if (host.parentNode) host.parentNode.removeChild(host);
      },
    };
  }

  var _xtermLoad = null;
  function defaultLoadXterm() {
    var w = typeof window !== "undefined" ? window : {};
    if (w.Terminal && w.FitAddon) return Promise.resolve({ Terminal: w.Terminal, FitAddon: w.FitAddon.FitAddon || w.FitAddon });
    if (_xtermLoad) return _xtermLoad;
    _xtermLoad = new Promise(function (ok, bad) {
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "/static/vendor/xterm-5.5.0.css?v=1";
      document.head.appendChild(css);
      script("/static/vendor/xterm-5.5.0.min.js?v=1")
        .then(function () { return script("/static/vendor/xterm-addon-fit-0.10.0.min.js?v=1"); })
        .then(function () { ok({ Terminal: w.Terminal, FitAddon: w.FitAddon.FitAddon || w.FitAddon }); }, bad);
    });
    _xtermLoad.catch(function () { _xtermLoad = null; });
    return _xtermLoad;
  }

  function script(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = function () { bad(new Error(src)); };
      document.head.appendChild(s);
    });
  }

  return { create: create, renderBar: renderBar, wsUrl: wsUrl, retryDelay: retryDelay, reasonText: reasonText };
});
