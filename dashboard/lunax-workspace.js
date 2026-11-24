/* ==========================================================================
   Lunax Workspace - code clarity x holographic web UI
   Binds exclusively to /api/lunax/workspace/* with ZERO fake data.
   Includes live Canli Zihin Agi (/mind-graph & /mind-stream SSE) + Classic mode.
   ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.LunaxWorkspace = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  var API_BASE = "/api/lunax/workspace";

  var API_ENDPOINTS = {
    health: API_BASE + "/health",
    projects: API_BASE + "/projects",
    providers: API_BASE + "/providers",
    sessions: API_BASE + "/sessions",
    approvals: API_BASE + "/approvals",
    coordinatorPlan: API_BASE + "/coordinator/plan",
    coordinatorExecute: API_BASE + "/coordinator/execute",
    coordinatorPlans: API_BASE + "/coordinator/plans",
    terminalRun: API_BASE + "/terminal/run",
    terminalRuns: API_BASE + "/terminal/runs",
    system: API_BASE + "/system",
    mindGraph: API_BASE + "/mind-graph",
    mindStream: API_BASE + "/mind-stream",
    estop: API_BASE + "/estop",
  };

  var LEGACY_STORAGE_MAP = [
    ["rei.theme", "lunax.theme"],
    ["rei.theme.schedule", "lunax.theme.schedule"],
    ["rei.hud", "lunax.hud"],
    ["rei.ui_lang", "lunax.ui_lang"],
    ["rei.phone_ip", "lunax.phone_ip"],
    ["rei.gesture.cfg", "lunax.gesture.cfg"],
    ["rei.cam.large", "lunax.cam.large"],
    ["rei.hand", "lunax.hand"],
    ["rei.voice", "lunax.voice"],
  ];

  var STATUS_META = {
    waiting: { label: "Bekliyor", en: "Waiting", tone: "muted", active: true },
    planning: { label: "Planlıyor", en: "Planning", tone: "violet", active: true },
    running: { label: "Çalışıyor", en: "Running", tone: "cyan", active: true },
    awaiting_approval: { label: "Onay Bekliyor", en: "Awaiting Approval", tone: "amber", active: true },
    completed: { label: "Tamamlandı", en: "Completed", tone: "emerald", active: false },
    error: { label: "Hata Oluştu", en: "Error", tone: "crimson", active: false },
    cancelled: { label: "İptal Edildi", en: "Cancelled", tone: "slate", active: false },
  };

  var PERMISSION_LABELS = {
    supervised: "Güvenli",
    plan: "Plan / Salt Okunur",
    read_only: "Plan / Salt Okunur",
    auto_edit: "Otomatik Düzenleme",
    accept_edits: "Otomatik Düzenleme",
    autonomous: "Otonom",
  };

  var APPROVAL_KIND_LABELS = {
    git_merge: "Git Birleştirme",
    shell_command: "Kabuk Komutu",
    terminal_command: "Terminal Komutu",
    command: "Riskli Komut",
    file_write: "Dosya Değişikliği",
    worktree_cleanup: "Worktree Temizliği",
  };

  var RISK_META = {
    low: { label: "Düşük Risk", tone: "emerald" },
    medium: { label: "Orta Risk", tone: "amber" },
    high: { label: "Yüksek Risk", tone: "crimson" },
    critical: { label: "Kritik Risk", tone: "crimson" },
  };

  var PROVIDER_INSTALL_DEFAULTS = {
    "claude-code": "npm install -g @anthropic-ai/claude-code && claude login",
    codex: "npm install -g @openai/codex && codex login",
    "gemini-cli": "npm install -g @google/gemini-cli && gemini",
    opencode: "go install github.com/opencode-ai/opencode@latest",
    ollama: "https://ollama.com/download adresinden Ollama kurun ve `ollama serve` çalıştırın",
    "antigravity-acp": "Antigravity CLI (agy) kurulumunu yapın ve hesabınızla giriş yapın",
  };

  /* ------------------------------------------------------------------------
     Pure Exported Helpers (100% unit-testable in Node.js without DOM)
     ------------------------------------------------------------------------ */

  function escHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function statusMeta(status) {
    var key = String(status || "waiting").toLowerCase();
    return STATUS_META[key] || { label: key || "Bilinmiyor", en: key || "Unknown", tone: "muted", active: false };
  }

  function statusLabelTr(status) {
    return statusMeta(status).label;
  }

  function permissionModeLabelTr(mode) {
    var key = String(mode || "supervised").toLowerCase();
    return PERMISSION_LABELS[key] || key;
  }

  function toApiPermissionMode(mode) {
    var key = String(mode || "supervised").toLowerCase();
    if (key === "plan") return "read_only";
    if (key === "auto_edit") return "accept_edits";
    if (key === "read_only" || key === "accept_edits" || key === "autonomous" || key === "supervised") return key;
    return "supervised";
  }

  var CUSTOM_MODEL_VALUE = "__custom__";

  // <option> list for the composer model picker. Always ends with "Other..." so a model the
  // provider did not list can still be typed; a custom current value stays selected.
  function buildModelOptions(models, current, labels) {
    var list = Array.isArray(models) ? models.slice() : [];
    var cur = String(current || "");
    var lb = labels || {};
    var html = list.length ? "" : '<option value=""' + (cur ? "" : " selected") + ">" + escHtml(lb.def || "Default model") + "</option>";
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    html += list.map(function (m) {
      return '<option value="' + escHtml(m) + '"' + (cur === m ? " selected" : "") + ">" + escHtml(m) + "</option>";
    }).join("");
    html += '<option value="' + CUSTOM_MODEL_VALUE + '"' + (lb.customOn && !cur ? " selected" : "") + ">" + escHtml(lb.other || "Other...") + "</option>";
    return html;
  }

  function migrateLegacyStorage(storage) {
    var migrated = [];
    if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
      return { migrated: migrated };
    }
    for (var i = 0; i < LEGACY_STORAGE_MAP.length; i++) {
      var oldKey = LEGACY_STORAGE_MAP[i][0];
      var newKey = LEGACY_STORAGE_MAP[i][1];
      try {
        var existing = storage.getItem(newKey);
        if (existing === null || existing === "") {
          var legacy = storage.getItem(oldKey);
          if (legacy !== null && legacy !== "") {
            storage.setItem(newKey, legacy);
            migrated.push(newKey);
          }
        }
      } catch (e) {}
    }
    return { migrated: migrated };
  }

  function buildProviderBadge(provider) {
    var p = provider && typeof provider === "object" ? provider : {};
    var installed = !!p.installed;
    var auth = String(p.auth_status || "").toLowerCase();
    if (!installed) {
      return {
        id: String(p.id || ""),
        name: String(p.name || p.id || "Sağlayıcı"),
        installed: false,
        ready: false,
        state: "uninstalled",
        tone: "muted",
        dotClass: "muted",
        statusText: "Kurulu değil",
        installHint: String(p.install_hint || PROVIDER_INSTALL_DEFAULTS[p.id] || ""),
      };
    }
    var isReady = auth === "authenticated" || auth === "ready" || auth === "logged_in" || auth === "ok" || auth === "local" || auth === "available" || auth === "connected";
    if (isReady) {
      return {
        id: String(p.id || ""),
        name: String(p.name || p.id || "Sağlayıcı"),
        installed: true,
        ready: true,
        state: "ready",
        tone: "emerald",
        dotClass: "emerald",
        statusText: "Hazır",
        installHint: String(p.install_hint || ""),
      };
    }
    var needsAuth = auth === "unauthenticated" || auth === "login_required" || auth === "needs_auth" || auth === "missing_key" || auth === "not_logged_in";
    if (needsAuth) {
      return {
        id: String(p.id || ""),
        name: String(p.name || p.id || "Sağlayıcı"),
        installed: true,
        ready: false,
        state: "needs_auth",
        tone: "amber",
        dotClass: "amber",
        statusText: "Giriş gerekli",
        installHint: String(p.install_hint || ""),
      };
    }
    return {
      id: String(p.id || ""),
      name: String(p.name || p.id || "Sağlayıcı"),
      installed: true,
      ready: false,
      state: "installed",
      tone: "cyan",
      dotClass: "cyan",
      statusText: p.auth_status ? String(p.auth_status) : "Kurulu",
      installHint: String(p.install_hint || ""),
    };
  }

  function formatUnifiedDiff(diffText) {
    var raw = String(diffText || "");
    if (!raw.trim()) {
      return { lines: [], added: 0, removed: 0, html: '<div class="lx-empty">Henüz kaydedilmiş kod değişikliği (diff) yok.</div>' };
    }
    var split = raw.replace(/\r\n/g, "\n").split("\n");
    var lines = [];
    var added = 0;
    var removed = 0;
    var out = ['<div class="lx-diff-box">'];
    for (var i = 0; i < split.length; i++) {
      var line = split[i];
      var type = "ctx";
      if (line.indexOf("diff --git ") === 0 || line.indexOf("--- ") === 0 || line.indexOf("+++ ") === 0 || line.indexOf("index ") === 0) {
        type = "file";
      } else if (line.indexOf("@@") === 0) {
        type = "hunk";
      } else if (line.charAt(0) === "+") {
        type = "add";
        added++;
      } else if (line.charAt(0) === "-") {
        type = "del";
        removed++;
      }
      lines.push({ type: type, text: line });
      out.push('<div class="lx-diff-line ' + type + '">' + escHtml(line || " ") + "</div>");
    }
    out.push("</div>");
    return { lines: lines, added: added, removed: removed, html: out.join("") };
  }

  function renderApprovalSummary(approval) {
    var a = approval && typeof approval === "object" ? approval : {};
    var kindKey = String(a.kind || "action").toLowerCase();
    var kindLabel = APPROVAL_KIND_LABELS[kindKey] || a.kind || "İşlem Onayı";
    var riskKey = String(a.risk_level || "medium").toLowerCase();
    var risk = RISK_META[riskKey] || { label: riskKey || "Orta Risk", tone: "amber" };
    var status = String(a.status || "pending").toLowerCase();
    var statusLabel = status === "approved" ? "Onaylandı" : (status === "denied" ? "Reddedildi" : "Onay Bekliyor");
    var statusTone = status === "approved" ? "emerald" : (status === "denied" ? "crimson" : "amber");
    var target = String(a.target || "");
    var summary = String(a.summary || "");
    var diffHtml = a.diff_preview ? formatUnifiedDiff(a.diff_preview).html : "";
    var html =
      '<div class="lx-approval-head">' +
        '<div class="lx-approval-title">' +
          "<span>" + escHtml(kindLabel) + "</span>" +
          (target ? '<span class="lx-approval-target">' + escHtml(target) + "</span>" : "") +
        "</div>" +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<span class="lx-pill ' + risk.tone + '">' + escHtml(risk.label) + "</span>" +
          '<span class="lx-pill ' + statusTone + '">' + escHtml(statusLabel) + "</span>" +
        "</div>" +
      "</div>" +
      (summary ? '<div style="font-size:12.4px;color:var(--lx-text-2)">' + escHtml(summary) + "</div>" : "") +
      diffHtml;
    return {
      id: String(a.id || ""),
      kindLabel: kindLabel,
      riskLabel: risk.label,
      riskTone: risk.tone,
      status: status,
      statusLabel: statusLabel,
      target: target,
      summary: summary,
      html: html,
    };
  }

  function formatRealUsage(usage, durationMs) {
    var parts = [];
    if (usage && typeof usage === "object") {
      if (typeof usage.input_tokens === "number") parts.push("Girdi: " + usage.input_tokens.toLocaleString("tr-TR") + " tok");
      if (typeof usage.output_tokens === "number") parts.push("Çıktı: " + usage.output_tokens.toLocaleString("tr-TR") + " tok");
      if (typeof usage.total_tokens === "number" && typeof usage.input_tokens !== "number") {
        parts.push("Toplam: " + usage.total_tokens.toLocaleString("tr-TR") + " tok");
      }
      if (typeof usage.cost_usd === "number" && isFinite(usage.cost_usd)) {
        parts.push("Maliyet: $" + usage.cost_usd.toFixed(4));
      }
    }
    if (typeof durationMs === "number" && durationMs > 0) {
      parts.push("Süre: " + (durationMs >= 1000 ? (durationMs / 1000).toFixed(1) + " sn" : Math.round(durationMs) + " ms"));
    }
    return parts.join(" · ");
  }

  function renderMarkdownSafe(text) {
    var src = String(text || "").replace(/\r\n/g, "\n");
    if (!src.trim()) return "";
    var blocks = [];
    var fenced = src.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, function (_, lang, code) {
      var idx = blocks.length;
      blocks.push(
        '<div class="lx-code-wrap">' +
          '<div class="lx-code-head">' +
            "<span>" + escHtml(lang || "kod") + "</span>" +
            '<button type="button" class="lx-btn lx-btn-xs" data-lx-copy-code="' + idx + '">Kopyala</button>' +
          "</div>" +
          '<pre><code data-lx-code-idx="' + idx + '">' + escHtml(code.replace(/\n$/, "")) + "</code></pre>" +
        "</div>"
      );
      return "\u0000CODEBLOCK_" + idx + "\u0000";
    });

    function inlineFmt(str) {
      var s = escHtml(str);
      s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
      return s;
    }

    var lines = fenced.split("\n");
    var html = [];
    var inList = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var codeMatch = /^\u0000CODEBLOCK_(\d+)\u0000$/.exec(ln.trim());
      if (codeMatch) {
        if (inList) { html.push("</ul>"); inList = false; }
        html.push(blocks[Number(codeMatch[1])] || "");
        continue;
      }
      var hMatch = /^(#{1,3})\s+(.+)$/.exec(ln);
      if (hMatch) {
        if (inList) { html.push("</ul>"); inList = false; }
        var lvl = hMatch[1].length;
        html.push("<h" + lvl + ">" + inlineFmt(hMatch[2]) + "</h" + lvl + ">");
        continue;
      }
      var liMatch = /^\s*[-*]\s+(.+)$/.exec(ln);
      if (liMatch) {
        if (!inList) { html.push("<ul>"); inList = true; }
        html.push("<li>" + inlineFmt(liMatch[1]) + "</li>");
        continue;
      }
      if (inList) { html.push("</ul>"); inList = false; }
      if (!ln.trim()) continue;
      html.push("<p>" + inlineFmt(ln) + "</p>");
    }
    if (inList) html.push("</ul>");
    return html.join("").replace(/\u0000CODEBLOCK_(\d+)\u0000/g, function (_, idx) {
      return blocks[Number(idx)] || "";
    });
  }

  function handleServiceWorkerMessage(data, openInboxFn) {
    if (!data || typeof data !== "object") return false;
    if (data.type !== "lunax-open-inbox" && data.type !== "rei-open-inbox") return false;
    if (typeof openInboxFn === "function") {
      openInboxFn(data.url || "/");
    }
    return true;
  }

  function formatTimeShort(ts) {
    if (!ts) return "";
    var d = typeof ts === "number" ? new Date(ts > 1e12 ? ts : ts * 1000) : new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    return d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function formatSizeBytes(bytes) {
    if (typeof bytes !== "number" || !isFinite(bytes)) return "";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function normalizeEvent(raw) {
    if (!raw || typeof raw !== "object") return null;
    var seq = typeof raw.seq === "number" ? raw.seq : (typeof raw.id === "number" ? raw.id : 0);
    var type = String(raw.type || raw.kind || raw.event_type || "info").toLowerCase();
    var payload = (raw.payload && typeof raw.payload === "object") ? raw.payload : ((raw.data && typeof raw.data === "object") ? raw.data : {});
    var text = raw.text != null ? String(raw.text)
      : (raw.content != null ? String(raw.content)
      : (raw.message != null ? String(raw.message)
      : (payload.text != null ? String(payload.text)
      : (payload.delta != null ? String(payload.delta)
      : (payload.content != null ? String(payload.content)
      : (payload.message != null ? String(payload.message) : ""))))));
    return {
      seq: seq,
      type: type,
      role: String(raw.role || payload.role || "").toLowerCase(),
      text: text,
      tool: String(raw.tool || raw.tool_name || payload.tool || payload.name || payload.command || ""),
      args: raw.args || payload.args || payload.input || null,
      output: raw.output != null ? String(raw.output) : (payload.output != null ? String(payload.output) : (payload.result != null ? String(payload.result) : "")),
      error: raw.error != null ? String(raw.error) : (payload.error != null ? String(payload.error) : ""),
      status: raw.status || payload.status || "",
      ts: raw.created_at || raw.timestamp || raw.ts || payload.ts || null,
      raw: raw,
    };
  }

  /* ------------------------------------------------------------------------
     Icons (Clean Inline SVGs)
     ------------------------------------------------------------------------ */
  var ICONS = {
    reactor: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<circle class="lx-ring-cw" cx="12" cy="12" r="9.5" stroke="#00e5ff" stroke-width="1.5" stroke-dasharray="4 3"/>' +
      '<circle class="lx-ring-ccw" cx="12" cy="12" r="6" stroke="#7c9cff" stroke-width="1.6" stroke-dasharray="6 4"/>' +
      '<circle cx="12" cy="12" r="2.3" fill="#cffafe"/>' +
      "</svg>",
    logo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M16.8 15.2A7 7 0 0 1 8.8 7.2a7 7 0 1 0 8 8Z" fill="#00e5ff" stroke="#bae6fd" stroke-width="1.2"/>' +
      "</svg>",
    panelLeft: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/></svg>',
    panelRight: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>',
    layers: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>',
    mind: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M9.6 10.2 6.5 7.5M14.4 10.2l3.1-2.7M9.6 13.8l-3.1 2.7M14.4 13.8l3.1 2.7"/></svg>',
    stop: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><rect x="9" y="9" width="6" height="6" fill="currentColor"/></svg>',
    refresh: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg>',
    folder: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
    file: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/></svg>',
    git: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M6 9v6"/><path d="M18 9a6 6 0 0 1-6 6H6"/></svg>',
    settings: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
    trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>',
    send: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/></svg>',
    shield: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>',
    cpu: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>',
    phone: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/></svg>',
    camera: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/></svg>',
    play: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  };

  /* ------------------------------------------------------------------------
     HUD bridge helpers (pure, exported for tests and lunax-hud-home.js)
     ------------------------------------------------------------------------ */
  function normalizeCenterView(v) {
    return v === "hud" || v === "mind" ? v : "chat";
  }

  // Tiny pub/sub that remembers the last graph so late subscribers render at once.
  function createGraphBus() {
    var subs = [];
    var lastGraph = null;
    return {
      emit: function (graph) {
        lastGraph = graph || null;
        subs.slice().forEach(function (fn) {
          try { fn(lastGraph); } catch (e) {}
        });
      },
      subscribe: function (fn) {
        if (typeof fn !== "function") return function () {};
        subs.push(fn);
        return function () {
          var i = subs.indexOf(fn);
          if (i >= 0) subs.splice(i, 1);
        };
      },
      last: function () { return lastGraph; },
    };
  }

  function hudStyleIsOff() {
    try { return localStorage.getItem("lunax.home.style") === "off"; } catch (e) { return false; }
  }

  function wsT3() {
    if (typeof globalThis !== "undefined" && globalThis.LunaxWsT3) return globalThis.LunaxWsT3;
    if (typeof require === "function") { try { return require("./lunax-ws-t3.js"); } catch (e) {} }
    return null;
  }

  function wsCp() {
    if (typeof globalThis !== "undefined" && globalThis.LunaxWsCheckpoints) return globalThis.LunaxWsCheckpoints;
    if (typeof require === "function") { try { return require("./lunax-ws-checkpoints.js"); } catch (e) {} }
    return null;
  }

  function wsAppr() {
    if (typeof globalThis !== "undefined" && globalThis.LunaxWsApprovals) return globalThis.LunaxWsApprovals;
    if (typeof require === "function") { try { return require("./lunax-ws-approvals.js"); } catch (e) {} }
    return null;
  }

  function wsTerm() {
    if (typeof globalThis !== "undefined" && globalThis.LunaxWsTerminal) return globalThis.LunaxWsTerminal;
    if (typeof require === "function") { try { return require("./lunax-ws-terminal.js"); } catch (e) {} }
    return null;
  }

  function hudText(key, fallback) {
    try {
      if (typeof window !== "undefined" && typeof window.t === "function") {
        var got = window.t(key);
        if (got && got !== key) return got;
      }
    } catch (e) {}
    return fallback;
  }

  /* ------------------------------------------------------------------------
     Interactive Controller
     ------------------------------------------------------------------------ */
  function createWorkspaceApp() {
    var graphBus = createGraphBus();
    var hudViewOn = false;
    var S = {
      mode: "workspace",       // "workspace" | "classic"
      centerView: "chat",      // "chat" | "mind" | "hud"
      leftCollapsed: false,
      rightCollapsed: false,
      rightTab: "git",         // git | files | terminal | tests | system | info
      providersOpen: false,
      expandedProjects: {},

      health: null,
      offlineError: "",
      authRequired: false,
      projects: [],
      selectedProjectId: "",
      providers: [],
      sessions: [],
      selectedSessionId: "",
      ptyCtl: null,
      sessionDetail: null,
      events: [],
      lastSeq: 0,
      sessionApprovals: [],
      pendingApprovals: [],

      // Mind Network state
      mindGraph: null,
      mindFilter: "all",       // all | active | subagents | providers
      mindSelectedNodeId: "",
      mindController: null,
      mindSse: null,
      mindRetryTimer: null,
      mindPollTimer: null,

      // Right panel data
      treeRoot: "",
      treeEntries: [],
      treeSubpath: "",
      treeFilter: "",
      openedFile: null,
      gitInfo: null,
      diffInfo: null,
      terminalRuns: [],
      terminalCmd: "",
      terminalCwd: "",
      testCmd: "",
      systemInfo: null,
      devicesCount: null,

      // Composer
      composerProvider: "",
      composerModel: "",
      composerModelCustom: false,
      useWorktree: true,
      swarmComposer: false,
      permissionMode: "supervised",
      composerText: "",
      sending: false,
      composerEffort: "",
      composerAttachments: [],
      pendingAttachmentFiles: [],
      attachBusy: false,
      branchInfo: null,
      mergeTarget: "",
      sessionGit: null,
      sessionPr: null,
      gitCommitMsg: "",
      gitBusy: false,
      checkpoints: null,
      cpBusy: false,
      cpDiff: null,

      // Popups & Modals
      showAddProject: false,
      addProjectPath: "",
      addProjectName: "",
      addProjectProvider: "",
      modal: null,             // provider | project_settings | coordinator | approvals | cmdk
      cmdkQuery: "",
      coordinatorPlans: [],
      coordinatorInstruction: "",
      coordinatorProviders: [],
      coordinatorPlan: null,
      coordinatorBusy: false,

      // SSE & timers
      sse: null,
      sseSessionId: "",
      sseRetryMs: 2000,
      sseRetryTimer: null,
      pollEventsTimer: null,
      bgTimer: null,
      sysTimer: null,
      termTimer: null,
      rootEl: null,
      returnBtn: null,
      toastEl: null,
      mounted: false,
    };

    function lsGet(k, fallback) {
      try {
        var v = localStorage.getItem(k);
        return v !== null ? v : fallback;
      } catch (e) { return fallback; }
    }

    function lsSet(k, v) {
      try { localStorage.setItem(k, v); } catch (e) {}
    }

    var _tokenInflight = null;

    function getStoredToken() {
      try {
        var ss = typeof sessionStorage !== "undefined" ? sessionStorage : null;
        if (ss) {
          var sTok = ss.getItem("lunax_token") || ss.getItem("rei_token");
          if (sTok) return sTok;
        }
        var lTok = lsGet("lunax_token", "") || lsGet("rei_token", "");
        if (lTok) return lTok;
        if (typeof location !== "undefined" && location.search) {
          var qTok = new URLSearchParams(location.search).get("lunax_token") || new URLSearchParams(location.search).get("rei_token");
          if (qTok) {
            setStoredToken(qTok);
            return qTok;
          }
        }
      } catch (e) {}
      return "";
    }

    function setStoredToken(tok) {
      try {
        if (typeof sessionStorage !== "undefined") {
          if (tok) {
            sessionStorage.setItem("lunax_token", tok);
            sessionStorage.setItem("rei_token", tok);
          } else {
            sessionStorage.removeItem("lunax_token");
            sessionStorage.removeItem("rei_token");
          }
        }
      } catch (e) {}
    }

    function withTokenParam(url) {
      var tok = getStoredToken();
      if (!tok) return url;
      var sep = String(url).indexOf("?") >= 0 ? "&" : "?";
      return url + sep + "lunax_token=" + encodeURIComponent(tok);
    }

    async function bootstrapLoopbackToken(forceRefresh) {
      if (!forceRefresh) {
        var existing = getStoredToken();
        if (existing) return existing;
      } else {
        setStoredToken("");
      }
      if (_tokenInflight && !forceRefresh) return _tokenInflight;
      if (typeof fetch !== "function") return "";
      var run = (async function () {
        try {
          var r = await fetch("/lunax/token", { cache: "no-store" });
          if (!r.ok) return "";
          var j = await r.json().catch(function () { return null; });
          var tok = (j && typeof j.token === "string") ? j.token.trim() : "";
          if (tok) {
            setStoredToken(tok);
            S.authRequired = false;
            return tok;
          }
        } catch (e) {}
        return "";
      })();
      if (!forceRefresh) _tokenInflight = run;
      try {
        return await run;
      } finally {
        if (_tokenInflight === run) _tokenInflight = null;
      }
    }

    function toast(msg, tone) {
      if (!S.toastEl) return;
      var el = document.createElement("div");
      el.className = "lx-toast" + (tone ? " " + tone : "");
      el.textContent = String(msg || "");
      S.toastEl.appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4200);
    }

    async function apiFetch(path, opts) {
      var init = Object.assign({ cache: "no-store" }, opts || {});
      var headers = Object.assign({}, init.headers || {});
      var hadCallerAuth = !!(headers["X-Lunax-Token"] || headers["X-Rei-Token"] || headers["Authorization"]);
      if (!hadCallerAuth) {
        var tok = getStoredToken() || await bootstrapLoopbackToken(false);
        if (tok) headers["X-Lunax-Token"] = tok;
      }
      if (init.body && typeof init.body === "object" && !(init.body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(init.body);
      }
      init.headers = headers;
      var res = await fetch(path, init);
      if (res.status === 401 && !hadCallerAuth) {
        var fresh = await bootstrapLoopbackToken(true);
        if (fresh) {
          headers["X-Lunax-Token"] = fresh;
          init.headers = headers;
          res = await fetch(path, init);
        }
      }
      var data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok) {
        if (res.status === 401) S.authRequired = true;
        var detail = (data && (data.detail || data.error || data.message)) || ("HTTP " + res.status);
        var err = new Error(typeof detail === "string" ? detail : detail.message || JSON.stringify(detail));
        err.status = res.status;
        err.data = data;
        throw err;
      }
      S.authRequired = false;
      return data || {};
    }

    function copyToClipboard(text, label) {
      var val = String(text || "");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(function () {
          toast((label || "Metin") + " panoya kopyalandı.", "ok");
        }).catch(function () { toast("Kopyalama başarısız oldu.", "warn"); });
      } else if (window.ReiCopy && window.ReiCopy.copy) {
        window.ReiCopy.copy(val);
        toast((label || "Metin") + " panoya kopyalandı.", "ok");
      }
    }

    function getSelectedProject() {
      for (var i = 0; i < S.projects.length; i++) {
        if (S.projects[i].id === S.selectedProjectId) return S.projects[i];
      }
      return null;
    }

    function getSelectedSession() {
      if (S.sessionDetail && S.sessionDetail.id === S.selectedSessionId) return S.sessionDetail;
      for (var i = 0; i < S.sessions.length; i++) {
        if (S.sessions[i].id === S.selectedSessionId) return S.sessions[i];
      }
      return null;
    }

    function getProviderById(id) {
      for (var i = 0; i < S.providers.length; i++) {
        if (S.providers[i].id === id) return S.providers[i];
      }
      return null;
    }

    function getMindNodeById(id) {
      var nodes = (S.mindGraph && Array.isArray(S.mindGraph.nodes)) ? S.mindGraph.nodes : [];
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].id === id) return nodes[i];
      }
      return null;
    }

    function getLiveSubagentActivityMap() {
      var map = Object.create(null);
      var nodes = (S.mindGraph && Array.isArray(S.mindGraph.nodes)) ? S.mindGraph.nodes : [];
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].session_id && nodes[i].current_activity) {
          map[nodes[i].session_id] = nodes[i].current_activity;
        }
      }
      return map;
    }

    function getActiveMindNodes() {
      var nodes = (S.mindGraph && Array.isArray(S.mindGraph.nodes)) ? S.mindGraph.nodes : [];
      var active = [];
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if ((n.kind === "session" || n.kind === "subagent") && statusMeta(n.status).active && n.status !== "waiting") {
          active.push(n);
        } else if (n.kind === "terminal" && (n.status === "running" || n.status === "queued")) {
          active.push(n);
        }
      }
      return active;
    }

    /* ---------------- Mode Switching ---------------- */

    function setCenterView(view) {
      var target = normalizeCenterView(view);
      if (target === "hud" && hudStyleIsOff()) target = "chat";
      S.centerView = target;
      lsSet("lunax.workspace.center", target);
      if (target === "mind" || target === "hud") {
        loadMindGraph();
        openMindStream();
      }
      render();
    }

    function setMode(nextMode, target) {
      S.mode = nextMode === "classic" ? "classic" : "workspace";
      lsSet("lunax.workspace.mode", S.mode);
      if (typeof document !== "undefined" && document.body) {
        document.body.classList.toggle("lunax-ws-active", S.mode === "workspace");
      }
      if (S.mode === "classic") {
        destroyMindController();
        closeMindStream();
        closeStream();
        if (target === "brain") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("home"); } catch (e) {}
        } else if (target === "mascot") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("pet"); } catch (e) {}
          var camBtn = document.querySelector('.rei-nav-btn[data-rei-panel="camera"]');
          if (camBtn) camBtn.click();
        } else if (target === "settings") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("settings"); } catch (e) {}
        } else if (target === "camera") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("camera"); } catch (e) {}
        }
      } else {
        if (target === "mind" || target === "chat") S.centerView = target;
        else if (target === "hud") S.centerView = hudStyleIsOff() ? "chat" : "hud";
        refreshCore();
        openMindStream();
      }
      render();
    }

    function openClassicOverlay(kind) {
      var selector = '.rei-nav-btn[data-rei-panel="' + kind + '"]';
      var btn = document.querySelector(selector);
      if (btn) {
        btn.click();
        return;
      }
      // rei-panel.js skips its nav buttons when the layout has no .hud-top-right, but it still
      // builds the panels and exposes them here.
      if (window.LunaxPanels && typeof window.LunaxPanels.open === "function" && window.LunaxPanels.open(kind)) return;
      // Last resort: the real page that hosts the feature.
      setMode("classic", kind === "camera" ? "camera" : "settings");
    }

    // The workspace got a 401: the dashboard session is gone. Show the real login screen
    // (#authOverlay from app.js) when the server says nobody is signed in; otherwise the
    // session is fine and only the local token is stale, so fetch a fresh one and retry.
    async function openLoginScreen() {
      var overlay = typeof document !== "undefined" ? document.getElementById("authOverlay") : null;
      var st = null;
      try { st = await (await fetch("/auth/status", { cache: "no-store" })).json(); } catch (e) { st = null; }
      if (overlay && (!st || !st.authed)) {
        overlay.classList.add("open");
        return;
      }
      await bootstrapLoopbackToken(true);
      refreshCore();
      toast(hudText("lxws.login_already", "Oturum zaten açık, bağlantı yenilendi."), "ok");
    }

    /* ---------------- Data Loading ---------------- */

    async function loadHealth() {
      try {
        S.health = await apiFetch(API_ENDPOINTS.health);
        S.offlineError = "";
        S.authRequired = false;
      } catch (e) {
        S.health = null;
        S.authRequired = !!(e && e.status === 401);
        S.offlineError = S.authRequired
          ? "Oturum doğrulaması gerekiyor."
          : ("Lunax Çalışma Alanı servisine ulaşılamıyor (" + (e.message || "bağlantı hatası") + ").");
      }
    }

    async function loadProjects() {
      try {
        var res = await apiFetch(API_ENDPOINTS.projects);
        S.projects = Array.isArray(res.projects) ? res.projects : [];
        if (S.selectedProjectId && !S.projects.some(function (p) { return p.id === S.selectedProjectId; })) {
          S.selectedProjectId = "";
        }
        if (!S.selectedProjectId && S.projects.length) {
          var savedProj = lsGet("lunax.workspace.project", "");
          var found = S.projects.find(function (p) { return p.id === savedProj; });
          S.selectedProjectId = found ? found.id : S.projects[0].id;
        }
        if (S.selectedProjectId) S.expandedProjects[S.selectedProjectId] = true;
      } catch (e) {
        S.projects = [];
      }
    }

    async function loadProviders(refresh) {
      try {
        var res = await apiFetch(API_ENDPOINTS.providers + "?refresh=" + (refresh ? "true" : "false"));
        S.providers = Array.isArray(res.providers) ? res.providers : [];
        if (!S.composerProvider && S.providers.length) {
          var proj = getSelectedProject();
          var preferred = (proj && proj.default_provider) || "";
          var ready = S.providers.find(function (p) { return buildProviderBadge(p).ready; });
          var firstInst = S.providers.find(function (p) { return p.installed; });
          S.composerProvider = preferred || (ready && ready.id) || (firstInst && firstInst.id) || S.providers[0].id;
          syncComposerModelForProvider();
        }
      } catch (e) {
        S.providers = [];
      }
    }

    function syncComposerModelForProvider() {
      var p = getProviderById(S.composerProvider);
      if (!p) { S.composerModel = ""; return; }
      var models = Array.isArray(p.models) ? p.models : [];
      if (S.composerModel && models.indexOf(S.composerModel) >= 0) return;
      if (S.composerModelCustom) return;
      S.composerModel = p.default_model || models[0] || "";
    }

    async function loadApprovals() {
      try {
        var res = await apiFetch(API_ENDPOINTS.approvals + "?status=pending");
        S.pendingApprovals = Array.isArray(res.approvals) ? res.approvals : [];
      } catch (e) {
        S.pendingApprovals = [];
      }
    }

    async function loadSessions() {
      try {
        var qs = S.selectedProjectId ? ("?project_id=" + encodeURIComponent(S.selectedProjectId)) : "";
        var res = await apiFetch(API_ENDPOINTS.sessions + qs);
        S.sessions = Array.isArray(res.sessions) ? res.sessions : [];
        if (S.selectedSessionId && !S.sessions.some(function (x) { return x.id === S.selectedSessionId; })) {
          closeStream();
          S.selectedSessionId = "";
          S.sessionDetail = null;
          S.events = [];
          S.sessionApprovals = [];
          S.diffInfo = null;
        }
      } catch (e) {
        S.sessions = [];
      }
    }

    async function loadMindGraph() {
      try {
        S.mindGraph = await apiFetch(API_ENDPOINTS.mindGraph);
        graphBus.emit(S.mindGraph);
        if (S.centerView === "mind") updateMindStageInPlace();
        else updateGlobalLiveBadges();
      } catch (e) {}
    }

    async function loadProjectDetails() {
      var pid = S.selectedProjectId;
      if (!pid) {
        S.treeEntries = [];
        S.openedFile = null;
        S.gitInfo = null;
        S.terminalRuns = [];
        S.coordinatorPlans = [];
        return;
      }
      await Promise.all([
        loadProjectTree(""),
        loadProjectGit(),
        loadTerminalRuns(),
        loadCoordinatorPlans(),
      ]);
    }

    async function loadProjectTree(subpath) {
      if (!S.selectedProjectId) return;
      try {
        var res = await apiFetch(
          API_ENDPOINTS.projects + "/" + encodeURIComponent(S.selectedProjectId) +
          "/tree?subpath=" + encodeURIComponent(subpath || "") + "&depth=2"
        );
        S.treeRoot = res.root || "";
        S.treeSubpath = subpath || "";
        S.treeEntries = Array.isArray(res.entries) ? res.entries : [];
      } catch (e) {
        S.treeEntries = [];
      }
    }

    async function loadProjectFile(filePath) {
      if (!S.selectedProjectId || !filePath) return;
      try {
        S.openedFile = await apiFetch(
          API_ENDPOINTS.projects + "/" + encodeURIComponent(S.selectedProjectId) +
          "/file?path=" + encodeURIComponent(filePath)
        );
      } catch (e) {
        toast("Dosya açılamadı: " + e.message, "error");
      }
      render();
    }

    async function loadProjectGit() {
      if (!S.selectedProjectId) return;
      try {
        S.gitInfo = await apiFetch(API_ENDPOINTS.projects + "/" + encodeURIComponent(S.selectedProjectId) + "/git");
      } catch (e) {
        S.gitInfo = null;
      }
    }

    async function loadSessionDiff() {
      var sid = S.selectedSessionId;
      if (!sid) { S.diffInfo = null; S.sessionGit = null; return; }
      await Promise.all([loadSessionGit(), loadProjectBranches()]);
      if (sid !== S.selectedSessionId) return;
      var target = S.mergeTarget;
      var url = sessionUrl(sid) + "/diff" + (target ? "?target_branch=" + encodeURIComponent(target) : "");
      try {
        var diff = await apiFetch(url);
        if (sid === S.selectedSessionId && target === S.mergeTarget) S.diffInfo = diff;
      } catch (e) {
        if (sid === S.selectedSessionId && target === S.mergeTarget) S.diffInfo = null;
      }
    }

    async function loadSessionGit() {
      var sess = getSelectedSession();
      if (!sess || !sess.worktree_path) { S.sessionGit = null; return; }
      try {
        var git = await apiFetch(sessionUrl(sess.id) + "/git");
        if (S.selectedSessionId === sess.id) S.sessionGit = git;
      } catch (e) {
        if (S.selectedSessionId === sess.id) S.sessionGit = null;
      }
    }

    async function loadProjectBranches() {
      var pid = S.selectedProjectId;
      if (!pid) { S.branchInfo = null; return; }
      try {
        var info = await apiFetch(API_ENDPOINTS.projects + "/" + encodeURIComponent(pid) + "/branches");
        if (pid !== S.selectedProjectId) return;
        S.branchInfo = Object.assign({ projectId: pid }, info || {});
      } catch (e) {
        if (pid !== S.selectedProjectId) return;
        S.branchInfo = null;
      }
      var T3 = wsT3();
      var sess = getSelectedSession();
      S.mergeTarget = T3 ? T3.pickMergeTarget(S.branchInfo, S.mergeTarget, sess && sess.base_branch) : "";
    }

    async function loadTerminalRuns() {
      if (!S.selectedProjectId) { S.terminalRuns = []; return; }
      try {
        var res = await apiFetch(API_ENDPOINTS.terminalRuns + "?project_id=" + encodeURIComponent(S.selectedProjectId));
        S.terminalRuns = Array.isArray(res.runs) ? res.runs : [];
        scheduleTerminalPoll();
      } catch (e) {
        S.terminalRuns = [];
      }
    }

    async function loadCoordinatorPlans() {
      if (!S.selectedProjectId) { S.coordinatorPlans = []; return; }
      try {
        var res = await apiFetch(API_ENDPOINTS.coordinatorPlans + "?project_id=" + encodeURIComponent(S.selectedProjectId));
        S.coordinatorPlans = Array.isArray(res.plans) ? res.plans : [];
      } catch (e) {
        S.coordinatorPlans = [];
      }
    }

    async function loadSystemInfo() {
      try {
        S.systemInfo = await apiFetch(API_ENDPOINTS.system);
      } catch (e) {
        S.systemInfo = null;
      }
    }

    async function loadDevicesQuickCount() {
      try {
        var tok = getStoredToken() || await bootstrapLoopbackToken(false);
        var headers = tok ? { "X-Lunax-Token": tok, "X-Rei-Token": tok } : {};
        var r = await fetch("/lunax/devices", { headers: headers, cache: "no-store" });
        if (r.ok) {
          var j = await r.json();
          var list = Array.isArray(j.devices) ? j.devices : [];
          S.devicesCount = list.filter(function (d) { return d && d.connected && !String(d.id || "").startsWith("mock-"); }).length;
        }
      } catch (e) {}
    }

    async function selectProject(projectId) {
      if (!projectId) return;
      S.selectedProjectId = projectId;
      S.branchInfo = null;
      S.mergeTarget = "";
      S.expandedProjects[projectId] = true;
      lsSet("lunax.workspace.project", projectId);
      closeStream();
      S.selectedSessionId = "";
      S.sessionDetail = null;
      S.events = [];
      S.lastSeq = 0;
      S.sessionApprovals = [];
      S.openedFile = null;
      S.diffInfo = null;
      var proj = getSelectedProject();
      if (proj && proj.default_provider) {
        S.composerProvider = proj.default_provider;
        S.composerModel = proj.default_model || "";
        syncComposerModelForProvider();
      }
      render();
      await Promise.all([loadSessions(), loadProjectDetails()]);
      if (S.sessions.length) {
        await selectSession(S.sessions[0].id);
      } else {
        render();
      }
    }

    async function selectSession(sessionId, forceChatView) {
      if (!sessionId) {
        closeStream();
        S.selectedSessionId = "";
        S.sessionDetail = null;
        S.events = [];
        S.lastSeq = 0;
        S.sessionApprovals = [];
        S.diffInfo = null;
        S.checkpoints = null;
        S.cpDiff = null;
        if (forceChatView) S.centerView = "chat";
        render();
        return;
      }
      if (forceChatView) S.centerView = "chat";
      closeStream();
      S.selectedSessionId = sessionId;
      S.events = [];
      S.lastSeq = 0;
      S.sessionApprovals = [];
      S.diffInfo = null;
      S.checkpoints = null;
      S.cpDiff = null;
      render();
      try {
        var res = await apiFetch(API_ENDPOINTS.sessions + "/" + encodeURIComponent(sessionId));
        S.sessionDetail = res.session || null;
        S.sessionApprovals = Array.isArray(res.approvals) ? res.approvals : [];
        var evs = Array.isArray(res.events) ? res.events : [];
        S.events = [];
        S.lastSeq = 0;
        for (var i = 0; i < evs.length; i++) {
          ingestEvent(evs[i], true);
        }
        if (S.sessionDetail) {
          if (S.sessionDetail.provider_id) S.composerProvider = S.sessionDetail.provider_id;
          if (S.sessionDetail.model) S.composerModel = S.sessionDetail.model;
          if (S.sessionDetail.permission_mode) S.permissionMode = S.sessionDetail.permission_mode;
        }
        openStream(sessionId);
        loadCheckpoints().then(renderTimelineOnly);
        if (S.rightTab === "git") loadSessionDiff().then(render);
      } catch (e) {
        toast("Oturum yüklenemedi: " + e.message, "error");
      }
      render();
      scrollTimelineToBottom();
    }

    /* ---------------- Session & Mind Network SSE Streaming ---------------- */

    function closeStream() {
      if (S.sse) {
        try { S.sse.close(); } catch (e) {}
        S.sse = null;
      }
      S.sseSessionId = "";
      if (S.sseRetryTimer) { clearTimeout(S.sseRetryTimer); S.sseRetryTimer = null; }
      if (S.pollEventsTimer) { clearInterval(S.pollEventsTimer); S.pollEventsTimer = null; }
    }

    function closeMindStream() {
      if (S.mindSse) {
        try { S.mindSse.close(); } catch (e) {}
        S.mindSse = null;
      }
      if (S.mindRetryTimer) { clearTimeout(S.mindRetryTimer); S.mindRetryTimer = null; }
      if (S.mindPollTimer) { clearInterval(S.mindPollTimer); S.mindPollTimer = null; }
    }

    function openMindStream() {
      if (S.mode !== "workspace") return;
      if (typeof EventSource === "undefined") {
        if (!S.mindPollTimer) {
          S.mindPollTimer = setInterval(loadMindGraph, 3000);
        }
        return;
      }
      if (S.mindSse) return;
      try {
        var es = new EventSource(withTokenParam(API_ENDPOINTS.mindStream));
        S.mindSse = es;
        var onSnap = function (e) {
          try {
            var next = JSON.parse(e.data);
            S.mindGraph = next;
            graphBus.emit(S.mindGraph);
            if (S.centerView === "mind") updateMindStageInPlace();
            else updateGlobalLiveBadges();
          } catch (err) {}
        };
        es.addEventListener("mind_snapshot", onSnap);
        es.onmessage = onSnap;
        es.onopen = function () {
          if (S.mindPollTimer) { clearInterval(S.mindPollTimer); S.mindPollTimer = null; }
        };
        es.onerror = function () {
          if (S.mindSse === es) {
            try { es.close(); } catch (e2) {}
            S.mindSse = null;
          }
          if (S.mode !== "workspace") return;
          if (!S.mindPollTimer) S.mindPollTimer = setInterval(loadMindGraph, 3500);
          if (!S.mindRetryTimer) {
            S.mindRetryTimer = setTimeout(function () {
              S.mindRetryTimer = null;
              openMindStream();
            }, 5000);
          }
        };
      } catch (e) {
        if (!S.mindPollTimer) S.mindPollTimer = setInterval(loadMindGraph, 3500);
      }
    }

    function ingestEvent(raw, silent) {
      var ev = normalizeEvent(raw);
      if (!ev) return;
      if (ev.seq > 0 && ev.seq <= S.lastSeq) return;
      if (ev.seq > S.lastSeq) S.lastSeq = ev.seq;

      var isDelta = ev.type === "delta" || ev.type === "text_delta" || ev.type === "assistant_delta" || ev.type === "chunk";
      if (isDelta && S.events.length) {
        var prev = S.events[S.events.length - 1];
        if (prev && prev._streamingAssistant) {
          prev.text += ev.text;
          prev.seq = Math.max(prev.seq, ev.seq);
          if (!silent) { renderTimelineOnly(); scrollTimelineToBottom(); }
          return;
        }
      }
      if (isDelta) {
        ev.type = "assistant";
        ev.role = "assistant";
        ev._streamingAssistant = true;
      }
      S.events.push(ev);

      if (ev.status && S.sessionDetail) {
        S.sessionDetail.status = ev.status;
        for (var i = 0; i < S.sessions.length; i++) {
          if (S.sessions[i].id === S.sessionDetail.id) S.sessions[i].status = ev.status;
        }
      }
      if (!silent) {
        var metaEvents = {
          approval_requested: 1,
          approval_decided: 1,
          status: 1,
          completed: 1,
          error: 1,
          cancelled: 1,
          turn_completed: 1,
          session_error: 1,
          session_cancelled: 1,
          git_merged: 1,
          git_merge_failed: 1,
          worktree_cleaned: 1,
          checkpoint_restored: 1,
        };
        if (metaEvents[ev.type]) {
          refreshActiveSessionMeta();
        } else {
          renderTimelineOnly();
          scrollTimelineToBottom();
        }
      }
    }

    async function refreshActiveSessionMeta() {
      var sid = S.selectedSessionId;
      if (!sid) return;
      try {
        var res = await apiFetch(API_ENDPOINTS.sessions + "/" + encodeURIComponent(sid));
        if (S.selectedSessionId !== sid) return;
        if (res.session) S.sessionDetail = res.session;
        if (Array.isArray(res.approvals)) S.sessionApprovals = res.approvals;
        await Promise.all([loadSessions(), loadApprovals(), loadMindGraph(), loadCheckpoints()]);
        if (S.rightTab === "git") await loadSessionDiff();
        if (S.centerView !== "mind") render();
        scrollTimelineToBottom();
      } catch (e) {}
    }

    function startEventPollingFallback(sessionId) {
      if (S.pollEventsTimer) return;
      S.pollEventsTimer = setInterval(async function () {
        if (S.selectedSessionId !== sessionId || S.mode !== "workspace") {
          clearInterval(S.pollEventsTimer);
          S.pollEventsTimer = null;
          return;
        }
        try {
          var res = await apiFetch(
            API_ENDPOINTS.sessions + "/" + encodeURIComponent(sessionId) +
            "/events?since=" + encodeURIComponent(S.lastSeq)
          );
          var list = Array.isArray(res.events) ? res.events : [];
          for (var i = 0; i < list.length; i++) ingestEvent(list[i], false);
          if (typeof res.last_seq === "number" && res.last_seq > S.lastSeq) S.lastSeq = res.last_seq;
        } catch (e) {}
      }, 2500);
    }

    function openStream(sessionId) {
      if (typeof EventSource === "undefined" || !sessionId) {
        startEventPollingFallback(sessionId);
        return;
      }
      closeStream();
      S.sseSessionId = sessionId;
      var url = withTokenParam(API_ENDPOINTS.sessions + "/" + encodeURIComponent(sessionId) + "/stream?since=" + encodeURIComponent(S.lastSeq));
      try {
        var es = new EventSource(url);
        S.sse = es;
        var onEvent = function (e) {
          if (S.selectedSessionId !== sessionId) return;
          try {
            var data = JSON.parse(e.data);
            ingestEvent(data, false);
          } catch (err) {}
        };
        es.addEventListener("session_event", onEvent);
        es.onmessage = onEvent;
        es.onopen = function () {
          S.sseRetryMs = 2000;
          if (S.pollEventsTimer) { clearInterval(S.pollEventsTimer); S.pollEventsTimer = null; }
        };
        es.onerror = function () {
          if (S.sse === es) {
            try { es.close(); } catch (e) {}
            S.sse = null;
          }
          if (S.selectedSessionId !== sessionId) return;
          startEventPollingFallback(sessionId);
          var delay = S.sseRetryMs;
          S.sseRetryMs = Math.min(15000, S.sseRetryMs * 2);
          S.sseRetryTimer = setTimeout(function () {
            if (S.selectedSessionId === sessionId && S.mode === "workspace") {
              openStream(sessionId);
            }
          }, delay);
        };
      } catch (e) {
        startEventPollingFallback(sessionId);
      }
    }

    function scrollTimelineToBottom() {
      if (!S.rootEl) return;
      var box = S.rootEl.querySelector("#lxTimeline");
      if (box) box.scrollTop = box.scrollHeight;
    }

    /* ---------------- Actions ---------------- */

    async function handleAddProject() {
      var p = S.addProjectPath.trim();
      if (!p) { toast("Lütfen geçerli bir proje klasör yolu girin.", "warn"); return; }
      try {
        var res = await apiFetch(API_ENDPOINTS.projects, {
          method: "POST",
          body: {
            path: p,
            name: S.addProjectName.trim() || undefined,
            default_provider: S.addProjectProvider || undefined,
          },
        });
        S.showAddProject = false;
        S.addProjectPath = "";
        S.addProjectName = "";
        await loadProjects();
        if (res.project && res.project.id) {
          await selectProject(res.project.id);
        } else {
          render();
        }
        loadMindGraph();
        toast("Proje eklendi.", "ok");
      } catch (e) {
        toast("Proje eklenemedi: " + e.message, "error");
      }
    }

    async function handleDeleteProject(projectId) {
      if (!projectId) return;
      try {
        await apiFetch(API_ENDPOINTS.projects + "/" + encodeURIComponent(projectId), { method: "DELETE" });
        toast("Proje listeden kaldırıldı.", "ok");
        if (S.selectedProjectId === projectId) S.selectedProjectId = "";
        await loadProjects();
        if (S.selectedProjectId) await selectProject(S.selectedProjectId);
        else {
          S.sessions = [];
          S.selectedSessionId = "";
          S.sessionDetail = null;
          S.events = [];
          render();
        }
        loadMindGraph();
      } catch (e) {
        toast("Proje silinemedi: " + e.message, "error");
      }
    }

    async function handleSaveProjectSettings(projectId, patch) {
      try {
        await apiFetch(API_ENDPOINTS.projects + "/" + encodeURIComponent(projectId), {
          method: "PATCH",
          body: patch,
        });
        S.modal = null;
        await loadProjects();
        toast("Proje ayarları kaydedildi.", "ok");
        render();
      } catch (e) {
        toast("Proje ayarları kaydedilemedi: " + e.message, "error");
      }
    }

    async function handleSendPrompt() {
      var prompt = S.composerText.trim();
      if (!prompt || S.sending || S.attachBusy) return;
      if (!S.selectedProjectId) {
        toast("Önce sol panelden bir proje seçin veya ekleyin.", "warn");
        return;
      }

      // Swarm mode directly drafts a transparent Coordinator Plan from the composer
      if (!S.selectedSessionId && S.swarmComposer) {
        S.coordinatorInstruction = prompt;
        S.composerText = "";
        S.modal = { type: "coordinator" };
        await handleCoordinatorPlan();
        return;
      }

      S.sending = true;
      render();
      try {
        var apiPerm = toApiPermissionMode(S.permissionMode);
        var T3s = wsT3();
        var curSess = getSelectedSession();
        var turnProv = getProviderById((curSess && curSess.provider_id) || S.composerProvider || (S.providers[0] && S.providers[0].id));
        var turnEffort = T3s ? T3s.effortFor(turnProv, S.composerEffort) : undefined;
        var turnAtt = T3s ? T3s.attachmentIdsFor(turnProv, S.composerAttachments) : [];
        if (!S.selectedSessionId) {
          var provId = S.composerProvider || (S.providers[0] && S.providers[0].id) || "claude-code";
          var res = await apiFetch(API_ENDPOINTS.sessions, {
            method: "POST",
            body: {
              project_id: S.selectedProjectId,
              provider_id: provId,
              model: S.composerModel || undefined,
              title: prompt.slice(0, 72),
              prompt: prompt,
              use_worktree: !!S.useWorktree,
              permission_mode: apiPerm,
              effort: turnEffort,
              attachments: turnAtt,
            },
          });
          S.composerText = "";
          clearComposerAttachments();
          await loadSessions();
          if (res.session && res.session.id) {
            await selectSession(res.session.id);
          }
          loadMindGraph();
        } else {
          await apiFetch(API_ENDPOINTS.sessions + "/" + encodeURIComponent(S.selectedSessionId) + "/message", {
            method: "POST",
            body: {
              prompt: prompt,
              model: S.composerModel || undefined,
              permission_mode: apiPerm,
              effort: turnEffort,
              attachments: turnAtt,
            },
          });
          S.composerText = "";
          clearComposerAttachments();
          await refreshActiveSessionMeta();
        }
      } catch (e) {
        toast("Görev gönderilemedi: " + e.message, "error");
      } finally {
        S.sending = false;
        render();
        scrollTimelineToBottom();
      }
    }

    async function handleCancelSession(sessionId) {
      if (!sessionId) return;
      try {
        await apiFetch(API_ENDPOINTS.sessions + "/" + encodeURIComponent(sessionId) + "/cancel", { method: "POST" });
        toast("Seçili ajan durduruldu.", "warn");
        await refreshActiveSessionMeta();
      } catch (e) {
        toast("Ajan durdurulamadı: " + e.message, "error");
      }
    }

    async function handleMergeRequest() {
      if (!S.selectedSessionId || !S.diffInfo || (S.mergeTarget && S.diffInfo.base_branch !== S.mergeTarget)) return;
      try {
        var res = await apiFetch(
          API_ENDPOINTS.sessions + "/" + encodeURIComponent(S.selectedSessionId) + "/merge-request",
          { method: "POST", body: S.mergeTarget ? { target_branch: S.mergeTarget } : {} }
        );
        toast(t3t("lxws.t3.merge_requested", "Birleştirme onayı oluşturuldu."), "ok");
        await refreshActiveSessionMeta();
        if (res.conflict_check && res.conflict_check.can_merge_cleanly === false) {
          toast(t3t("lxws.t3.merge_conflict", "Birleştirmede dosya çakışmaları tespit edildi."), "warn");
        }
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      }
    }

    async function handleWorktreeCleanup(force) {
      if (!S.selectedSessionId) return;
      try {
        await apiFetch(
          API_ENDPOINTS.sessions + "/" + encodeURIComponent(S.selectedSessionId) + "/worktree/cleanup",
          { method: "POST", body: { force: !!force } }
        );
        toast("Worktree temizlendi.", "ok");
        await Promise.all([refreshActiveSessionMeta(), loadProjectGit()]);
        render();
      } catch (e) {
        toast("Worktree temizlenemedi: " + e.message, "error");
      }
    }

    /* ---------------- T3 gap handlers: session menu, scripts, attachments, git ---------------- */
    function t3t(key, fallback) { return hudText(key, fallback); }

    function sessionUrl(sid) { return API_ENDPOINTS.sessions + "/" + encodeURIComponent(sid); }

    /* ---------------- Turn checkpoints (lunax-ws-checkpoints.js) ---------------- */
    async function loadCheckpoints() {
      var sid = S.selectedSessionId;
      if (!sid) { S.checkpoints = null; return; }
      try {
        var res = await apiFetch(sessionUrl(sid) + "/checkpoints");
        if (S.selectedSessionId === sid) S.checkpoints = res || null;
      } catch (e) {
        if (S.selectedSessionId === sid) S.checkpoints = null;
      }
    }

    function checkpointUrl(sid, turn) {
      return sessionUrl(sid) + "/checkpoints/" + encodeURIComponent(String(turn));
    }

    async function handleCheckpointRestore(turn) {
      var Cp = wsCp();
      var sid = S.selectedSessionId;
      if (!Cp || !turn || S.cpBusy || !sid) return;
      var url = checkpointUrl(sid, turn);
      S.cpBusy = true;
      renderTimelineOnly();
      try {
        var preview = await apiFetch(url + "/preview");
        if (S.selectedSessionId !== sid) return;
        if (!window.confirm(Cp.formatConfirm(turn, preview, t3t))) return;
        var res = await apiFetch(url + "/restore", { method: "POST", body: { confirmed: true } });
        if (S.selectedSessionId === sid) S.cpDiff = null;
        toast(t3t("lxws.cp.restored", "Dosyalar bu turdan önceki hâline döndü.") + " (" + ((res && res.file_count) || 0) + ")", "ok");
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      } finally {
        S.cpBusy = false;
        if (S.selectedSessionId === sid) await refreshActiveSessionMeta();
        renderTimelineOnly();
      }
    }

    async function handleCheckpointDiff(turn) {
      if (!turn || !S.selectedSessionId) return;
      if (S.cpDiff && S.cpDiff.turn === turn) { S.cpDiff = null; renderTimelineOnly(); return; }
      var sid = S.selectedSessionId;
      var pending = { turn: turn, loading: true };
      S.cpDiff = pending;
      renderTimelineOnly();
      try {
        var res = await apiFetch(checkpointUrl(sid, turn) + "/diff");
        if (S.selectedSessionId !== sid || S.cpDiff !== pending) return;
        S.cpDiff = Object.assign({ turn: turn }, res || {});
      } catch (e) {
        if (S.selectedSessionId !== sid || S.cpDiff !== pending) return;
        S.cpDiff = { turn: turn, error: e.message };
      }
      renderTimelineOnly();
    }

    function renderCheckpointActions(ev, session, reverted, available) {
      var Cp = wsCp();
      if (!Cp) return "";
      var turn = Cp.turnOf(ev);
      if (!turn) return "";
      var open = !!(S.cpDiff && S.cpDiff.turn === turn);
      var html = Cp.renderTurnActions(turn, {
        available: !!available[turn],
        reverted: !!reverted[turn],
        running: !!(S.checkpoints && S.checkpoints.running) || statusMeta(session.status).active,
        busy: S.cpBusy,
        diffOpen: open,
      }, t3t);
      if (open && !reverted[turn]) {
        html += Cp.renderDiffPanel(S.cpDiff, function (d) { return formatUnifiedDiff(d).html; }, t3t);
      }
      return html;
    }

    async function handleRenameSession(sid) {
      var sess = S.sessions.find(function (x) { return x.id === sid; });
      if (!sess) return;
      var next = window.prompt(t3t("lxws.t3.rename_prompt", "Oturumun yeni adı:"), sess.title || "");
      if (next == null) return;
      next = next.trim();
      if (!next || next === sess.title) return;
      try {
        await apiFetch(sessionUrl(sid), { method: "PATCH", body: { title: next } });
        toast(t3t("lxws.t3.renamed", "Oturum adı güncellendi."), "ok");
        await loadSessions();
        if (S.selectedSessionId === sid) await refreshActiveSessionMeta();
        render();
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      }
    }

    async function handleDeleteSession(sid) {
      if (!sid || !window.confirm(t3t("lxws.t3.delete_confirm", "Bu oturum ve geçmişi silinsin mi?"))) return;
      try {
        try {
          await apiFetch(sessionUrl(sid), { method: "DELETE" });
        } catch (e) {
          if (e.data?.detail?.code !== "worktree_dirty") throw e;
          var force = t3t("lxws.t3.delete_force", "Worktree'de kaydedilmemiş ya da birleştirilmemiş iş var. Yine de silinsin mi?");
          if (!window.confirm(force + "\n\n" + e.message)) return;
          await apiFetch(sessionUrl(sid) + "?force=true", { method: "DELETE" });
        }
        toast(t3t("lxws.t3.deleted", "Oturum silindi."), "ok");
        var wasSelected = S.selectedSessionId === sid;
        await loadSessions();
        if (wasSelected) await selectSession("", false);
        loadMindGraph();
        render();
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      }
    }

    async function saveProjectScripts(nextSettings) {
      var proj = getSelectedProject();
      if (!proj || !nextSettings) return;
      try {
        await apiFetch(API_ENDPOINTS.projects + "/" + encodeURIComponent(proj.id), { method: "PATCH", body: { settings: nextSettings } });
        await loadProjects();
        toast(t3t("lxws.t3.script_saved", "Betikler kaydedildi."), "ok");
        render();
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      }
    }

    function handleAddScript() {
      var T3 = wsT3();
      var proj = getSelectedProject();
      if (!T3 || !proj) return;
      var name = window.prompt(t3t("lxws.t3.script_name_prompt", "Betik adı (örn. test):"), "");
      if (!name || !name.trim()) return;
      var cmd = window.prompt(t3t("lxws.t3.script_cmd_prompt", "Çalıştırılacak komut:"), "");
      if (!cmd || !cmd.trim()) return;
      saveProjectScripts(T3.addScript(proj.settings, name, cmd));
    }

    function handleRemoveScript(index) {
      var T3 = wsT3();
      var proj = getSelectedProject();
      var script = T3 && proj ? T3.projectScripts(proj)[index] : null;
      if (!script) return;
      if (!window.confirm(t3t("lxws.t3.script_remove_confirm", "Bu betik kaldırılsın mı?") + "\n" + script.name)) return;
      saveProjectScripts(T3.removeScript(proj.settings, script.name));
    }

    async function handleRunScript(index) {
      var T3 = wsT3();
      var proj = getSelectedProject();
      var script = T3 && proj ? T3.projectScripts(proj)[index] : null;
      if (!script) return;
      try {
        var sess = getSelectedSession();
        var res = await apiFetch(API_ENDPOINTS.terminalRun, {
          method: "POST",
          body: { project_id: proj.id, script_name: script.name, session_id: sess && sess.project_id === proj.id ? sess.id : undefined },
        });
        if (S.selectedProjectId !== proj.id) return;
        S.rightCollapsed = false;
        S.rightTab = "terminal";
        if (res.run && res.run.status === "awaiting_approval") {
          toast(t3t("lxws.t3.script_pending", "Betik çalıştırmak için onay bekliyor."), "warn");
        } else {
          toast(t3t("lxws.t3.script_started", "Betik başlatıldı, çıktı terminal sekmesinde."), "ok");
        }
        await Promise.all([loadTerminalRuns(), loadApprovals(), loadMindGraph()]);
        render();
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      }
    }

    function revokeAttachmentUrl(att) {
      if (att && att.url && typeof URL !== "undefined" && URL.revokeObjectURL) {
        try { URL.revokeObjectURL(att.url); } catch (e) {}
      }
    }

    function clearComposerAttachments() {
      S.composerAttachments.forEach(revokeAttachmentUrl);
      S.composerAttachments = [];
    }

    async function handleAttachFiles(files) {
      var T3 = wsT3();
      if (!T3 || !files || !files.length || S.sending || (S.swarmComposer && !S.selectedSessionId)) return;
      var capacity = Math.max(0, T3.MAX_IMAGES - S.composerAttachments.length - S.pendingAttachmentFiles.length - (S.attachBusy ? 1 : 0));
      if (files.length > capacity) toast(t3t("lxws.t3.attach_max", "Bir mesajda en fazla 6 görsel."), "warn");
      S.pendingAttachmentFiles.push.apply(S.pendingAttachmentFiles, files.slice(0, capacity));
      if (S.attachBusy || !S.pendingAttachmentFiles.length) return;
      S.attachBusy = true;
      render();
      while (S.pendingAttachmentFiles.length) {
        var file = S.pendingAttachmentFiles.shift();
        if (S.composerAttachments.length >= T3.MAX_IMAGES) {
          toast(t3t("lxws.t3.attach_max", "Bir mesajda en fazla 6 görsel."), "warn");
          break;
        }
        if (T3.checkImageFile(file)) {
          toast(t3t("lxws.t3.attach_bad", "Yalnız PNG, JPEG, GIF veya WEBP, en fazla 8 MB."), "warn");
          continue;
        }
        try {
          var b64 = await T3.readFileBase64(file);
          var res = await apiFetch(API_BASE + "/attachments", {
            method: "POST",
            body: { name: file.name || "", mime: file.type, data_base64: b64 },
          });
          var att = res.attachment || {};
          if (att.id) {
            var url = (typeof URL !== "undefined" && URL.createObjectURL) ? URL.createObjectURL(file) : "";
            S.composerAttachments.push({ id: att.id, name: att.name || file.name || att.id, url: url });
          }
        } catch (e) {
          toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
        }
      }
      S.attachBusy = false;
      render();
    }

    async function handleRemoveAttachment(attId) {
      if (S.sending) return;
      var idx = S.composerAttachments.findIndex(function (a) { return a.id === attId; });
      if (idx < 0) return;
      revokeAttachmentUrl(S.composerAttachments.splice(idx, 1)[0]);
      render();
      try { await apiFetch(API_BASE + "/attachments/" + encodeURIComponent(attId), { method: "DELETE" }); } catch (e) {}
    }

    async function runSessionGit(path, body, okText) {
      if (!S.selectedSessionId || S.gitBusy) return null;
      S.gitBusy = true;
      render();
      try {
        var res = await apiFetch(sessionUrl(S.selectedSessionId) + "/git/" + path, { method: "POST", body: body || {} });
        if (okText) toast(okText + (res && res.sha ? res.sha.slice(0, 7) : ""), "ok");
        return res;
      } catch (e) {
        toast(t3t("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
        return null;
      } finally {
        S.gitBusy = false;
        await Promise.all([loadSessionDiff(), loadProjectGit()]);
        render();
      }
    }

    async function handleGitCommit() {
      var msg = (S.gitCommitMsg || "").trim() || ((getSelectedSession() || {}).title || "").trim();
      if (!msg) { toast(t3t("lxws.t3.commit_ph", "Commit mesajı"), "warn"); return; }
      var res = await runSessionGit("commit", { message: msg }, t3t("lxws.t3.committed", "Commit alındı: "));
      if (res) {
        S.gitCommitMsg = "";
        render();
      }
    }

    async function handleGitPush() {
      var git = S.sessionGit;
      if (!git) return;
      if (!window.confirm(t3t("lxws.t3.push_confirm", "Bu dal origin'e gönderilsin mi?") + "\n" + git.branch)) return;
      await runSessionGit("push", { confirmed: true }, t3t("lxws.t3.pushed", "Dal origin'e gönderildi."));
    }

    async function handleGitPr() {
      var git = S.sessionGit;
      if (!git || !git.gh_available) return;
      var title = window.prompt(t3t("lxws.t3.pr_title_prompt", "PR başlığı:"), ((getSelectedSession() || {}).title || "").trim());
      if (!title || !title.trim()) return;
      var sid = S.selectedSessionId;
      var res = await runSessionGit("pr", { title: title.trim(), body: "" }, "");
      if (res && res.url) {
        S.sessionPr = { id: sid, url: res.url };
        toast(t3t("lxws.t3.pr_opened", "PR açıldı: ") + res.url, "ok");
        render();
      }
    }

    async function handleDecideApproval(approvalId, decision, note) {
      var Ap = wsAppr();
      try {
        var res = await apiFetch(API_ENDPOINTS.approvals + "/" + encodeURIComponent(approvalId) + "/decide", {
          method: "POST",
          body: Ap ? Ap.decidePayload(decision, note) : { decision: decision === "approve" ? "approve" : "deny", note: note || "" },
        });
        var dt = Ap ? Ap.decisionToast(decision, hudText) : (decision === "approve"
          ? { text: hudText("lxws.appr.toast_approve", "İşlem onaylandı."), tone: "ok" }
          : { text: hudText("lxws.appr.toast_deny", "İşlem reddedildi."), tone: "warn" });
        toast(dt.text, dt.tone);
        await Promise.all([loadApprovals(), refreshActiveSessionMeta(), loadProjectGit()]);
        if (res.result && res.result.error) {
          toast(hudText("lxws.t3.err", "İşlem başarısız: ") + res.result.error, "error");
        }
        render();
      } catch (e) {
        toast(hudText("lxws.t3.err", "İşlem başarısız: ") + e.message, "error");
      }
    }

    async function handleEstop() {
      try {
        var res = await apiFetch(API_ENDPOINTS.estop, { method: "POST", body: {} });
        var cs = typeof res.cancelled_sessions === "number" ? res.cancelled_sessions : 0;
        var cr = typeof res.cancelled_runs === "number" ? res.cancelled_runs : 0;
        toast("ACİL DURDUR uygulandı: " + cs + " oturum, " + cr + " komut durduruldu.", "warn");
      } catch (e) {
        try {
          await fetch("/lunax/estop", { method: "POST" });
          toast("Acil durdurma komutu gönderildi.", "warn");
        } catch (e2) {
          toast("Acil durdurma başarısız: " + e.message, "error");
        }
      }
      await refreshCore();
      render();
    }

    async function handleRunTerminal(isTest) {
      if (!S.selectedProjectId) { toast("Önce bir proje seçin.", "warn"); return; }
      var cmd = (isTest ? S.testCmd : S.terminalCmd).trim();
      if (!cmd) {
        if (isTest) cmd = "pytest";
        else { toast("Çalıştırmak için bir komut yazın.", "warn"); return; }
      }
      try {
        await apiFetch(API_ENDPOINTS.terminalRun, {
          method: "POST",
          body: {
            project_id: S.selectedProjectId,
            command: cmd,
            cwd: (!isTest && S.terminalCwd.trim()) ? S.terminalCwd.trim() : undefined,
            session_id: S.selectedSessionId || undefined,
            is_test: !!isTest,
          },
        });
        if (!isTest) S.terminalCmd = "";
        await Promise.all([loadTerminalRuns(), loadMindGraph()]);
        render();
      } catch (e) {
        toast("Komut başlatılamadı: " + e.message, "error");
      }
    }

    async function handleCancelRun(runId) {
      try {
        await apiFetch(API_ENDPOINTS.terminalRuns + "/" + encodeURIComponent(runId) + "/cancel", { method: "POST" });
        toast("Komut iptal edildi.", "warn");
        await Promise.all([loadTerminalRuns(), loadMindGraph()]);
        render();
      } catch (e) {
        toast("Komut iptal edilemedi: " + e.message, "error");
      }
    }

    async function handleCoordinatorPlan() {
      if (!S.selectedProjectId) { toast("Önce bir proje seçin.", "warn"); return; }
      var instr = S.coordinatorInstruction.trim();
      if (!instr) { toast("Koordinatör için bir görev açıklaması yazın.", "warn"); return; }
      S.coordinatorBusy = true;
      render();
      try {
        var res = await apiFetch(API_ENDPOINTS.coordinatorPlan, {
          method: "POST",
          body: {
            project_id: S.selectedProjectId,
            instruction: instr,
            preferred_providers: S.coordinatorProviders.length ? S.coordinatorProviders : undefined,
          },
        });
        S.coordinatorPlan = res.plan || null;
        await Promise.all([loadCoordinatorPlans(), loadMindGraph()]);
      } catch (e) {
        toast("Plan oluşturulamadı: " + e.message, "error");
      } finally {
        S.coordinatorBusy = false;
        render();
      }
    }

    async function handleCoordinatorExecute(planId) {
      if (!planId) return;
      S.coordinatorBusy = true;
      render();
      try {
        var res = await apiFetch(API_ENDPOINTS.coordinatorExecute, {
          method: "POST",
          body: { plan_id: planId },
        });
        S.coordinatorPlan = res.plan || S.coordinatorPlan;
        S.modal = null;
        S.centerView = "mind";
        toast("Çoklu ajan Swarm başlatıldı - Zihin Ağında canlı izleyebilirsiniz.", "ok");
        await Promise.all([loadCoordinatorPlans(), loadSessions(), loadMindGraph()]);
        openMindStream();
      } catch (e) {
        toast("Plan yürütülemedi: " + e.message, "error");
      } finally {
        S.coordinatorBusy = false;
        render();
      }
    }

    function scheduleTerminalPoll() {
      var hasActive = S.terminalRuns.some(function (r) {
        var st = String(r.status || "").toLowerCase();
        return st === "running" || st === "queued" || st === "pending";
      });
      if (hasActive && !S.termTimer) {
        S.termTimer = setInterval(async function () {
          if (S.mode !== "workspace" || !S.selectedProjectId) return;
          await loadTerminalRuns();
          if (S.centerView !== "mind") render();
        }, 2000);
      } else if (!hasActive && S.termTimer) {
        clearInterval(S.termTimer);
        S.termTimer = null;
      }
    }

    function syncSystemPolling() {
      var need = S.mode === "workspace" && !S.rightCollapsed && S.rightTab === "system";
      if (need && !S.sysTimer) {
        loadSystemInfo().then(function () {
          if (S.centerView !== "mind") render();
        });
        S.sysTimer = setInterval(function () {
          if (document.visibilityState === "hidden") return;
          loadSystemInfo().then(function () {
            if (S.centerView !== "mind") render();
          });
        }, 5000);
      } else if (!need && S.sysTimer) {
        clearInterval(S.sysTimer);
        S.sysTimer = null;
      }
    }

    async function refreshCore() {
      await Promise.all([loadHealth(), loadProjects(), loadProviders(false), loadApprovals(), loadDevicesQuickCount(), loadMindGraph()]);
      if (S.selectedProjectId) {
        await Promise.all([loadSessions(), loadProjectDetails()]);
        if (S.selectedSessionId) {
          await refreshActiveSessionMeta();
        } else if (S.sessions.length) {
          await selectSession(S.sessions[0].id);
        }
      }
      syncSystemPolling();
      openMindStream();
      if (S.centerView !== "mind") render();
    }

    /* ---------------- Mind Network Controller Lifecycle ---------------- */

    function destroyMindController() {
      if (S.mindController) {
        try { S.mindController.destroy(); } catch (e) {}
        S.mindController = null;
      }
    }

    function mountMindControllerIfNeeded() {
      if (!S.rootEl || S.centerView !== "mind") return;
      var canvas = S.rootEl.querySelector("#lxMindCanvas");
      if (!canvas) return;
      if (typeof window === "undefined" || !window.LunaxMindNetwork || typeof window.LunaxMindNetwork.createController !== "function") return;
      destroyMindController();
      S.mindController = window.LunaxMindNetwork.createController(canvas, {
        selectedNodeId: S.mindSelectedNodeId,
        onSelectNode: function (node) {
          S.mindSelectedNodeId = node ? node.id : "";
          updateMindInspectorOnly();
        },
        onOpenSession: function (sessionId) {
          if (sessionId) selectSession(sessionId, true);
        },
      });
      if (S.mindGraph) S.mindController.update(S.mindGraph);
      S.mindController.setFilter(S.mindFilter);
    }

    function updateGlobalLiveBadges() {
      if (!S.rootEl) return;
      var summary = (S.mindGraph && S.mindGraph.summary) || {};
      var activeAgents = typeof summary.active_agents === "number" ? summary.active_agents : 0;
      var badge = S.rootEl.querySelector("#lxMindActiveBadge");
      if (badge) {
        badge.textContent = String(activeAgents);
        badge.hidden = activeAgents <= 0;
      }
      var reactor = S.rootEl.querySelector("#lxArcCoreBadge");
      if (reactor) {
        reactor.classList.toggle("busy", activeAgents > 0);
      }
    }

    function updateMindInspectorOnly() {
      if (!S.rootEl) return;
      var host = S.rootEl.querySelector("#lxMindInspectorHost");
      if (host) host.innerHTML = renderMindInspectorHtml();
    }

    function updateMindStageInPlace() {
      if (!S.rootEl || S.centerView !== "mind") return;
      updateGlobalLiveBadges();
      if (S.mindController && S.mindGraph) {
        S.mindController.update(S.mindGraph);
      }
      var pills = S.rootEl.querySelector("#lxMindSummaryPills");
      if (pills) pills.innerHTML = renderMindSummaryInner();
      var ticker = S.rootEl.querySelector("#lxMindTickerBody");
      if (ticker) ticker.innerHTML = renderMindTickerInner();
      updateMindInspectorOnly();
    }

    /* ---------------- Rendering ---------------- */

    function renderTopBar() {
      var pendingCount = S.pendingApprovals.length;
      var online = !!(S.health && S.health.ok);
      var summary = (S.mindGraph && S.mindGraph.summary) || {};
      var activeAgents = typeof summary.active_agents === "number"
        ? summary.active_agents
        : S.sessions.filter(function (s) { return s.status === "running" || s.status === "planning"; }).length;

      return (
        '<header class="lx-topbar">' +
          '<div class="lx-topbar-left">' +
            '<button type="button" class="lx-icon-btn' + (S.leftCollapsed ? "" : " active") + '" data-lx-act="toggle-left" title="Sol paneli aç/kapat (Ctrl+B)">' + ICONS.panelLeft + "</button>" +
            '<div class="lx-brand">' +
              '<span id="lxArcCoreBadge" class="lx-reactor-badge' + (activeAgents > 0 ? " busy" : "") + '">' + ICONS.reactor + "</span>" +
              '<span class="lx-brand-title"><span class="lx-brand-name">LUNAX</span><span class="lx-brand-sub">NEURAL WORKSPACE</span></span>' +
            "</div>" +
          "</div>" +
          '<nav class="lx-mode-pills" aria-label="Lunax mod seçici">' +
            '<button type="button" class="lx-mode-pill' + (S.mode === "workspace" && S.centerView === "chat" ? " active" : "") + '" data-lx-center="chat">Çalışma Alanı</button>' +
            '<button type="button" class="lx-mode-pill' + (S.mode === "workspace" && S.centerView === "mind" ? " active" : "") + '" data-lx-center="mind">' +
              ICONS.mind + "<span>Zihin Ağı</span>" +
              '<span class="lx-nav-badge" id="lxMindActiveBadge"' + (activeAgents > 0 ? "" : " hidden") + ">" + activeAgents + "</span>" +
            "</button>" +
            (hudStyleIsOff() ? "" :
              '<button type="button" class="lx-mode-pill lx-hud-home-pill' + (S.mode === "workspace" && S.centerView === "hud" ? " active" : "") + '" data-lx-center="hud">' +
                ICONS.reactor + "<span>" + escHtml(hudText("hud.home_btn", "Ana ekran")) + "</span>" +
              "</button>") +
            '<button type="button" class="lx-mode-pill" data-lx-mode="brain">Beyin &amp; Notlar</button>' +
            '<button type="button" class="lx-mode-pill" data-lx-mode="mascot">Cihazlar &amp; Maskot</button>' +
          "</nav>" +
          '<div class="lx-topbar-right">' +
            '<button type="button" class="lx-cmdk-btn" data-lx-act="open-cmdk" title="Hızlı Komut Paleti (Ctrl+K)"><span>Ara / Komut</span><span class="lx-kbd">Ctrl+K</span></button>' +
            '<span class="lx-conn-pill" title="' + escHtml(S.offlineError || (online ? ("Lunax " + (S.health.version || "")) : "Bağlantı kontrol ediliyor")) + '">' +
              '<span class="lx-dot ' + (online ? "emerald" : (S.offlineError ? "crimson" : "amber")) + (online ? " pulse" : "") + '"></span>' +
              "<span>" + (online ? ("v" + escHtml(S.health.version || "")) : (S.offlineError ? "Çevrimdışı" : "...")) + "</span>" +
            "</span>" +
            '<button type="button" class="lx-approval-pill' + (pendingCount > 0 ? " has-pending" : "") + '" data-lx-act="open-approvals" title="Bekleyen onaylar">' +
              ICONS.shield +
              "<span>Onaylar: " + pendingCount + "</span>" +
            "</button>" +
            '<button type="button" class="lx-estop-btn" data-lx-act="estop" title="Tüm aktif ajanları ve çalışan komutları anında durdur">' +
              ICONS.stop +
              "<span>ACİL DURDUR</span>" +
            "</button>" +
            '<button type="button" class="lx-icon-btn' + (S.rightCollapsed ? "" : " active") + '" data-lx-act="toggle-right" title="Sağ paneli aç/kapat (Ctrl+J)">' + ICONS.panelRight + "</button>" +
          "</div>" +
        "</header>"
      );
    }

    function renderSessionCard(s, activityMap, indented) {
      var sm = statusMeta(s.status);
      var active = s.id === S.selectedSessionId;
      var actText = activityMap[s.id] || "";
      var ApB = wsAppr();
      var apprBadge = ApB ? ApB.renderBadge(ApB.pendingBySession(S.pendingApprovals)[s.id] || 0, hudText) : "";
      return (
        '<div class="lx-session-item' + (active ? " active" : "") + '" data-lx-session="' + escHtml(s.id) + '">' +
          '<div class="lx-session-top">' +
            '<span class="lx-session-title">' + (indented ? "↳ " : "") + escHtml(s.title || "İsimsiz görev") + "</span>" +
            apprBadge +
            '<span class="lx-pill ' + sm.tone + '">' +
              (sm.active && s.status !== "waiting" ? '<span class="lx-dot ' + sm.tone + ' pulse"></span>' : "") +
              escHtml(sm.label) +
            "</span>" +
            (wsT3() ? wsT3().renderSessionActions(s.id, hudText) : "") +
          "</div>" +
          '<div class="lx-session-meta">' +
            "<span>" + escHtml(s.provider_id || "") + (s.model ? " · " + escHtml(s.model) : "") + "</span>" +
            (s.worktree_branch ? '<span class="lx-branch-chip">' + escHtml(s.worktree_branch) + "</span>" : "") +
          "</div>" +
          (actText ? '<div class="lx-session-activity">' + escHtml(actText) + "</div>" : "") +
        "</div>"
      );
    }

    function renderLeftPanel() {
      var activityMap = getLiveSubagentActivityMap();
      var projHtml = "";
      if (S.showAddProject) {
        var provOpts = '<option value="">Varsayılan sağlayıcı (otomatik)</option>' +
          S.providers.map(function (p) {
            return '<option value="' + escHtml(p.id) + '"' + (S.addProjectProvider === p.id ? " selected" : "") + ">" + escHtml(p.name) + (p.installed ? "" : " (Kurulu değil)") + "</option>";
          }).join("");
        projHtml +=
          '<div class="lx-add-proj">' +
            '<input class="lx-input" id="lxAddProjPath" placeholder="Proje klasör yolu (örn. C:\\projeler\\uygulama)" value="' + escHtml(S.addProjectPath) + '">' +
            '<input class="lx-input" id="lxAddProjName" placeholder="Görünen ad (isteğe bağlı)" value="' + escHtml(S.addProjectName) + '">' +
            '<select class="lx-select" id="lxAddProjProv">' + provOpts + "</select>" +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="pick-folder-browse">Klasör Seç...</button>' +
              '<button type="button" class="lx-btn lx-btn-xs lx-btn-primary" data-lx-act="save-project" style="margin-left:auto">Ekle</button>' +
              '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="cancel-add-project">İptal</button>' +
            "</div>" +
          "</div>";
      }

      if (!S.projects.length) {
        projHtml += '<div class="lx-empty">Henüz proje eklenmedi. Yukarıdan bir klasör yolu ekleyerek başlayın.</div>';
      } else {
        projHtml += '<div class="lx-row-list">' + S.projects.map(function (p) {
          var isSelProj = p.id === S.selectedProjectId;
          var expanded = isSelProj ? S.expandedProjects[p.id] !== false : !!S.expandedProjects[p.id];
          var branch = p.is_git_repo ? (p.git_branch || "HEAD") : "Git yok";
          var threadsHtml = "";

          if (expanded && isSelProj) {
            var sessById = Object.create(null);
            for (var i = 0; i < S.sessions.length; i++) sessById[S.sessions[i].id] = S.sessions[i];
            var planOwnedSids = Object.create(null);
            var plansHtml = S.coordinatorPlans.slice(0, 4).map(function (pl) {
              var steps = Array.isArray(pl.steps) ? pl.steps : [];
              var childCards = [];
              for (var k = 0; k < steps.length; k++) {
                var st = steps[k];
                if (st.session_id && sessById[st.session_id]) {
                  planOwnedSids[st.session_id] = true;
                  childCards.push(renderSessionCard(sessById[st.session_id], activityMap, true));
                }
              }
              if (!childCards.length) return "";
              return (
                '<div class="lx-plan-branch">' +
                  '<div class="lx-plan-head">' +
                    '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">⚡ ' + escHtml((pl.instruction || "Swarm").slice(0, 32)) + "</span>" +
                    '<span class="lx-pill violet">' + escHtml(pl.status || "") + "</span>" +
                  "</div>" +
                  childCards.join("") +
                "</div>"
              );
            }).join("");

            var standalone = S.sessions.filter(function (s) { return !planOwnedSids[s.id]; });
            threadsHtml =
              '<div class="lx-thread-tree">' +
                plansHtml +
                standalone.map(function (s) { return renderSessionCard(s, activityMap, false); }).join("") +
                (!plansHtml && !standalone.length
                  ? '<div style="font-size:11px;color:var(--lx-text-3);padding:4px">Henüz ajan oturumu yok.</div>'
                  : "") +
              "</div>";
          }

          return (
            '<div class="lx-proj-group' + (isSelProj ? " active" : "") + (expanded ? " expanded" : "") + '">' +
              '<div class="lx-proj-item" data-lx-project="' + escHtml(p.id) + '" title="' + escHtml(p.path || "") + '">' +
                '<span class="lx-proj-caret">▸</span>' +
                '<div class="lx-proj-main">' +
                  '<div class="lx-proj-name">' + escHtml(p.name || p.path || p.id) + "</div>" +
                  '<div class="lx-proj-sub">' +
                    '<span class="lx-branch-chip' + (p.git_dirty ? " dirty" : "") + '">' + ICONS.git + " " + escHtml(branch) + (p.git_dirty ? " *" : "") + "</span>" +
                    (p.active_agents > 0 ? '<span class="lx-pill cyan"><span class="lx-dot cyan pulse"></span>' + p.active_agents + " aktif</span>" : "") +
                  "</div>" +
                "</div>" +
                '<div class="lx-proj-tools">' +
                  '<button type="button" class="lx-tiny-icon" data-lx-proj-settings="' + escHtml(p.id) + '" title="Proje ayarları">' + ICONS.settings + "</button>" +
                  '<button type="button" class="lx-tiny-icon danger" data-lx-proj-del="' + escHtml(p.id) + '" title="Projeyi kaldır">' + ICONS.trash + "</button>" +
                "</div>" +
              "</div>" +
              threadsHtml +
            "</div>"
          );
        }).join("") + "</div>";
      }

      var readyCount = S.providers.filter(function (p) { return buildProviderBadge(p).ready; }).length;
      var provHtml = !S.providersOpen ? "" : (!S.providers.length
        ? '<div class="lx-empty">Sağlayıcı bilgisi alınamadı.</div>'
        : '<div class="lx-row-list">' + S.providers.map(function (p) {
            var b = buildProviderBadge(p);
            return (
              '<button type="button" class="lx-provider-item' + (b.installed ? "" : " uninstalled") + '" data-lx-provider="' + escHtml(p.id) + '">' +
                '<span class="lx-provider-left">' +
                  '<span class="lx-dot ' + b.dotClass + '"></span>' +
                  '<span class="lx-provider-name">' + escHtml(b.name) + "</span>" +
                "</span>" +
                '<span class="lx-pill ' + b.tone + '">' + escHtml(b.statusText) + "</span>" +
              "</button>"
            );
          }).join("") + "</div>");

      return (
        '<aside class="lx-left">' +
          '<div class="lx-left-actions">' +
            '<button type="button" class="lx-btn lx-btn-primary" data-lx-act="new-task">' + ICONS.plus + " Yeni Görev</button>" +
            '<button type="button" class="lx-btn lx-btn-violet" data-lx-act="open-coordinator">' + ICONS.layers + " Swarm Planı</button>" +
          "</div>" +
          '<div class="lx-left-scroll">' +
            "<section>" +
              '<div class="lx-sec-head">' +
                '<span class="lx-sec-title">Projeler &amp; Oturumlar (' + S.projects.length + ")</span>" +
                '<button type="button" class="lx-mini-link" data-lx-act="toggle-add-project">+ Ekle</button>' +
              "</div>" +
              projHtml +
            "</section>" +
            "<section>" +
              '<div class="lx-sec-head">' +
                '<button type="button" class="lx-mini-link" data-lx-act="toggle-providers" style="padding-left:0;color:var(--lx-text-2)">' +
                  (S.providersOpen ? "▾ " : "▸ ") + "Motorlar (" + readyCount + "/" + S.providers.length + " Hazır)" +
                "</button>" +
                '<button type="button" class="lx-mini-link" data-lx-act="refresh-providers" title="Sağlayıcıları tara">' + ICONS.refresh + "</button>" +
              "</div>" +
              provHtml +
            "</section>" +
          "</div>" +
          '<div class="lx-left-foot">' +
            '<button type="button" class="lx-foot-btn" data-lx-overlay="devices">' + ICONS.cpu + "<span>Cihazlar</span></button>" +
            '<button type="button" class="lx-foot-btn" data-lx-overlay="phone">' + ICONS.phone + "<span>Telefon</span></button>" +
            '<button type="button" class="lx-foot-btn" data-lx-overlay="camera">' + ICONS.camera + "<span>Kamera</span></button>" +
            '<button type="button" class="lx-foot-btn" data-lx-mode="settings">' + ICONS.settings + "<span>Ayarlar</span></button>" +
          "</div>" +
        "</aside>"
      );
    }

    /* ---------------- Mind Network Center Stage ---------------- */

    function renderMindSummaryInner() {
      var s = (S.mindGraph && S.mindGraph.summary) || {};
      return (
        '<span><span class="lx-dot ' + (s.active_agents > 0 ? "cyan pulse" : "emerald") + '" style="display:inline-block;margin-right:4px"></span>' + (s.active_agents || 0) + " aktif</span>" +
        "<span>·</span>" +
        "<span>" + (s.total_nodes || 0) + " düğüm</span>" +
        "<span>·</span>" +
        "<span>" + (s.ready_providers || 0) + "/" + (s.total_providers || 0) + " motor</span>"
      );
    }

    function renderMindTickerInner() {
      var feed = (S.mindGraph && Array.isArray(S.mindGraph.recent_feed)) ? S.mindGraph.recent_feed : [];
      if (!feed.length) {
        return '<div class="lx-empty" style="padding:12px">Henüz kaydedilmiş canlı aktivite yok.</div>';
      }
      return feed.slice(0, 12).map(function (f) {
        return (
          '<button type="button" class="lx-feed-row" data-lx-mind-select="' + escHtml(f.node_id || "") + '">' +
            '<span class="lx-dot ' + escHtml(f.tone || "cyan") + '" style="margin-top:4px"></span>' +
            '<span class="lx-feed-main">' +
              '<div class="lx-feed-title">' + escHtml(f.title || f.kind || "Olay") + "</div>" +
              '<div class="lx-feed-detail">' + escHtml(f.detail || "") + "</div>" +
            "</span>" +
            '<span style="font-family:var(--lx-mono);font-size:10px;color:var(--lx-text-3)">' + escHtml(formatTimeShort(f.ts)) + "</span>" +
          "</button>"
        );
      }).join("");
    }

    function renderMindInspectorHtml() {
      if (!S.mindSelectedNodeId) return "";
      var nd = getMindNodeById(S.mindSelectedNodeId);
      if (!nd) return "";
      var style = (typeof window !== "undefined" && window.LunaxMindNetwork && window.LunaxMindNetwork.nodeStatusStyle)
        ? window.LunaxMindNetwork.nodeStatusStyle(nd)
        : { badge: String(nd.status || "").toUpperCase() };
      var sm = statusMeta(nd.status || "waiting");
      var actionBtns = "";
      if ((nd.kind === "session" || nd.kind === "subagent") && nd.session_id) {
        actionBtns += '<button type="button" class="lx-btn lx-btn-primary lx-btn-xs" data-lx-mind-open-sess="' + escHtml(nd.session_id) + '">Thread\'i Aç →</button>';
        if (sm.active && nd.status !== "waiting") {
          actionBtns += '<button type="button" class="lx-btn lx-btn-crimson lx-btn-xs" data-lx-mind-cancel-sess="' + escHtml(nd.session_id) + '">Durdur</button>';
        }
      } else if (nd.kind === "approval" && nd.raw_id) {
        actionBtns += '<button type="button" class="lx-btn lx-btn-emerald lx-btn-xs" data-lx-decide="approve" data-lx-approval-id="' + escHtml(nd.raw_id) + '">Onayla</button>';
        actionBtns += '<button type="button" class="lx-btn lx-btn-crimson lx-btn-xs" data-lx-decide="deny" data-lx-approval-id="' + escHtml(nd.raw_id) + '">Reddet</button>';
      } else if (nd.kind === "project" && nd.raw_id) {
        actionBtns += '<button type="button" class="lx-btn lx-btn-primary lx-btn-xs" data-lx-project="' + escHtml(nd.raw_id) + '">Projeye Git</button>';
      }

      return (
        '<div class="lx-mind-inspector">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
            '<div style="font-weight:700;font-size:13px;color:#ecfeff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(nd.label || nd.id) + "</div>" +
            '<span class="lx-pill ' + sm.tone + '">' + escHtml(style.badge || sm.label) + "</span>" +
          "</div>" +
          '<div class="lx-kv">' +
            '<span class="lx-kv-k">Tür / Rol</span><span class="lx-kv-v">' + escHtml(nd.kind + (nd.role ? " · " + nd.role : "")) + "</span>" +
            (nd.provider_id ? '<span class="lx-kv-k">Sağlayıcı</span><span class="lx-kv-v">' + escHtml(nd.provider_id + (nd.model ? " / " + nd.model : "")) + "</span>" : "") +
            (nd.worktree_branch ? '<span class="lx-kv-k">Worktree</span><span class="lx-kv-v">' + escHtml(nd.worktree_branch) + "</span>" : "") +
            (nd.command ? '<span class="lx-kv-k">Komut</span><span class="lx-kv-v">' + escHtml(nd.command) + "</span>" : "") +
            (nd.summary ? '<span class="lx-kv-k">Özet</span><span class="lx-kv-v">' + escHtml(nd.summary) + "</span>" : "") +
          "</div>" +
          (nd.current_activity
            ? '<div class="lx-term-out" style="max-height:74px;font-size:11px">' + escHtml(nd.current_activity) + "</div>"
            : "") +
          (nd.last_error
            ? '<div style="font-size:11.4px;color:#fda4af">' + escHtml(nd.last_error) + "</div>"
            : "") +
          (actionBtns ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' + actionBtns + "</div>" : "") +
        "</div>"
      );
    }

    function renderMindStage() {
      var filters = [
        ["all", "Tümü"],
        ["active", "Aktif Akış"],
        ["subagents", "Alt-Ajanlar"],
        ["providers", "Motorlar"],
      ];
      return (
        '<div class="lx-mind-stage">' +
          '<canvas id="lxMindCanvas" aria-label="Canlı Alt-Ajan Zihin Ağı"></canvas>' +
          '<div class="lx-mind-toolbar">' +
            filters.map(function (f) {
              return '<button type="button" class="lx-mind-filter' + (S.mindFilter === f[0] ? " active" : "") + '" data-lx-mind-filter="' + f[0] + '">' + f[1] + "</button>";
            }).join("") +
            '<span class="lx-mind-sep"></span>' +
            '<button type="button" class="lx-mind-filter" data-lx-mind-act="focus">Aktife Odakla</button>' +
            '<button type="button" class="lx-mind-filter" data-lx-mind-act="reset">Sıfırla</button>' +
            '<button type="button" class="lx-mind-filter" data-lx-mind-act="zoom-in">＋</button>' +
            '<button type="button" class="lx-mind-filter" data-lx-mind-act="zoom-out">－</button>' +
            '<span class="lx-mind-sep"></span>' +
            '<button type="button" class="lx-mind-filter" data-lx-act="open-coordinator" title="Çoklu Ajan Swarm Planı Başlat">⚡ Swarm Başlat</button>' +
          "</div>" +
          '<div class="lx-mind-summary" id="lxMindSummaryPills">' + renderMindSummaryInner() + "</div>" +
          '<div class="lx-mind-ticker">' +
            '<div class="lx-mind-ticker-head"><span>CANLI ZİHİN AKIŞI</span><span>SSE</span></div>' +
            '<div class="lx-mind-ticker-body" id="lxMindTickerBody">' + renderMindTickerInner() + "</div>" +
          "</div>" +
          '<div class="lx-mind-legend">' +
            '<span><i class="lx-dot emerald pulse"></i> Çalışıyor</span>' +
            '<span><i class="lx-dot amber"></i> Onay</span>' +
            '<span><i class="lx-dot cyan"></i> Hazır</span>' +
            '<span><i class="lx-dot crimson"></i> Hata</span>' +
          "</div>" +
          '<div id="lxMindInspectorHost">' + renderMindInspectorHtml() + "</div>" +
        "</div>"
      );
    }

    /* ---------------- Timeline & Chat Center Stage ---------------- */

    function renderTimelineInner() {
      var session = getSelectedSession();
      if (!session) {
        var proj = getSelectedProject();
        return (
          '<div class="lx-welcome">' +
            '<div class="lx-welcome-logo">' + ICONS.reactor + "</div>" +
            "<h2>Lunax Çalışma Alanı</h2>" +
            "<p>" + (proj
              ? ("Aktif proje: <strong>" + escHtml(proj.name || proj.path) + "</strong>. Tekil ajan başlatın, Swarm ile paralel alt-ajan planlayın veya Zihin Ağı sekmesinden tüm ajanları canlı izleyin.")
              : "1) Sol panelden bir proje ekleyin → 2) Tekli ajan veya Swarm görevi başlatın → 3) Zihin Ağı'nda tüm alt-ajanları canlı izleyin.") +
            "</p>" +
            '<div class="lx-welcome-grid">' +
              '<div class="lx-welcome-card" data-lx-act="focus-composer">' +
                "<b>1. Tekil Ajan Thread</b>" +
                "<span>Seçili modelle izole Git worktree üzerinde gerçek zamanlı görev yürütün.</span>" +
              "</div>" +
              '<div class="lx-welcome-card" data-lx-act="open-coordinator">' +
                "<b>2. Çoklu Ajan Swarm</b>" +
                "<span>Analyst, Implementer ve Reviewer alt-ajanlarını şeffaf planla başlatın.</span>" +
              "</div>" +
              '<div class="lx-welcome-card" data-lx-center="mind">' +
                "<b>3. Canlı Zihin Ağı</b>" +
                "<span>Hangi alt-ajanın hangi araçla çalıştığını gerçek zamanlı nöral ağda izleyin.</span>" +
              "</div>" +
            "</div>" +
          "</div>"
        );
      }

      var parts = [];
      var sessionPending = S.sessionApprovals.filter(function (a) { return String(a.status || "").toLowerCase() === "pending"; });
      for (var i = 0; i < sessionPending.length; i++) {
        var ap = sessionPending[i];
        var ApS = wsAppr();
        if (ApS && ApS.isToolApproval(ap)) { parts.push(ApS.renderCard(ap, hudText)); continue; }
        var sum = renderApprovalSummary(ap);
        parts.push(
          '<div class="lx-approval-card" data-lx-approval-card="' + escHtml(ap.id) + '">' +
            sum.html +
            '<div class="lx-approval-actions">' +
              '<input class="lx-input" data-lx-approval-note="' + escHtml(ap.id) + '" placeholder="Karar notu (isteğe bağlı)">' +
              '<button type="button" class="lx-btn lx-btn-emerald" data-lx-decide="approve" data-lx-approval-id="' + escHtml(ap.id) + '">Onayla</button>' +
              '<button type="button" class="lx-btn lx-btn-crimson" data-lx-decide="deny" data-lx-approval-id="' + escHtml(ap.id) + '">Reddet</button>' +
            "</div>" +
          "</div>"
        );
      }

      if (session.last_error) {
        parts.push(
          '<div class="lx-msg error">' +
            '<div class="lx-msg-head"><span class="lx-msg-role">Hata Bildirimi</span></div>' +
            '<div class="lx-msg-body">' + escHtml(session.last_error) + "</div>" +
          "</div>"
        );
      }

      if (!S.events.length && !session.last_error) {
        parts.push('<div class="lx-empty">Oturum akışı bekleniyor... Aşağıdaki komut alanından mesaj gönderebilirsiniz.</div>');
      }

      var CpMod = wsCp();
      var cpReverted = CpMod ? CpMod.revertedTurns(S.events) : {};
      var cpAvailable = CpMod && S.checkpoints && S.checkpoints.supported ? CpMod.availableTurns(S.checkpoints) : {};
      for (var j = 0; j < S.events.length; j++) {
        var ev = S.events[j];
        var timeStr = formatTimeShort(ev.ts);
        if (ev.type === "user" || ev.type === "user_message" || ev.type === "prompt" || ev.role === "user") {
          parts.push(
            '<div class="lx-msg user">' +
              '<div class="lx-msg-head"><span class="lx-msg-role">Siz</span><span>' + escHtml(timeStr) + "</span></div>" +
              '<div class="lx-msg-body">' + renderMarkdownSafe(ev.text) + "</div>" +
              renderCheckpointActions(ev, session, cpReverted, cpAvailable) +
            "</div>"
          );
        } else if (ev.type === "error" || ev.type === "stderr" || ev.type === "failed" || ev.error) {
          parts.push(
            '<div class="lx-msg error">' +
              '<div class="lx-msg-head"><span class="lx-msg-role">Hata</span><span>' + escHtml(timeStr) + "</span></div>" +
              '<div class="lx-msg-body">' + escHtml(ev.error || ev.text || "Bilinmeyen hata") + "</div>" +
            "</div>"
          );
        } else if (ev.type === "tool_call" || ev.type === "tool_use" || ev.type === "command" || ev.type === "tool_result" || ev.tool) {
          var bodyLines = [];
          if (ev.args) bodyLines.push("Girdi:\n" + (typeof ev.args === "string" ? ev.args : JSON.stringify(ev.args, null, 2)));
          if (ev.output) bodyLines.push("Çıktı:\n" + ev.output);
          if (!bodyLines.length && ev.text) bodyLines.push(ev.text);
          parts.push(
            '<details class="lx-tool-block">' +
              "<summary>" +
                '<span class="lx-tool-name">⚡ ' + escHtml(ev.tool || ev.type) + "</span>" +
                '<span style="font-size:11px;color:var(--lx-text-3)">' + escHtml(timeStr) + "</span>" +
              "</summary>" +
              '<div class="lx-tool-body">' + escHtml(bodyLines.join("\n\n") || "(çıktı yok)") + "</div>" +
            "</details>"
          );
        } else if (ev.type === "assistant" || ev.type === "assistant_message" || ev.type === "message" || ev.type === "output" || ev.role === "assistant") {
          parts.push(
            '<div class="lx-msg">' +
              '<div class="lx-msg-head">' +
                '<span class="lx-msg-role">' + escHtml(session.provider_id || "Ajan") + (session.model ? " · " + escHtml(session.model) : "") + "</span>" +
                "<span>" + escHtml(timeStr) + "</span>" +
              "</div>" +
              '<div class="lx-msg-body">' + renderMarkdownSafe(ev.text) + "</div>" +
            "</div>"
          );
        } else {
          var infoTxt = ev.text || (ev.status ? ("Durum: " + statusLabelTr(ev.status)) : ev.type);
          parts.push(
            '<div class="lx-sys-event">' +
              '<span class="lx-dot cyan"></span>' +
              "<span>" + escHtml(infoTxt) + "</span>" +
              (timeStr ? '<span style="margin-left:auto">' + escHtml(timeStr) + "</span>" : "") +
            "</div>"
          );
        }
      }

      if (session.status === "running" || session.status === "planning") {
        parts.push(
          '<div class="lx-shimmer-card">' +
            '<span class="lx-dot cyan pulse"></span>' +
            "<span>Lunax · " + escHtml(session.provider_id || "ajan") + " aktif görev yürütüyor...</span>" +
          "</div>"
        );
      }

      var realUsage = formatRealUsage(session.usage, session.duration_ms);
      if (realUsage) {
        parts.push('<div class="lx-usage-bar"><span>Gerçek Kullanım:</span><span>' + escHtml(realUsage) + "</span></div>");
      }

      return parts.join("");
    }

    function renderLiveRibbon() {
      var liveNodes = getActiveMindNodes();
      if (!liveNodes.length) return "";
      return (
        '<div class="lx-live-ribbon">' +
          '<span class="lx-live-ribbon-lbl">CANLI AKIŞ (' + liveNodes.length + ")</span>" +
          liveNodes.slice(0, 6).map(function (nd) {
            return (
              '<button type="button" class="lx-live-chip" data-lx-mind-jump="' + escHtml(nd.id) + '">' +
                '<span class="lx-dot cyan pulse"></span>' +
                "<span>" + escHtml(nd.label || nd.id) + "</span>" +
                (nd.current_activity ? '<span style="color:var(--lx-cyan);font-family:var(--lx-mono)">· ' + escHtml(nd.current_activity.slice(0, 28)) + "</span>" : "") +
              "</button>"
            );
          }).join("") +
          '<button type="button" class="lx-mini-link" style="margin-left:auto" data-lx-center="mind">Zihin Ağında İzle →</button>' +
        "</div>"
      );
    }

    function renderCenterPanel() {
      if (S.centerView === "mind") {
        return '<main class="lx-center">' + renderLiveRibbon() + renderMindStage() + "</main>";
      }

      var session = getSelectedSession();
      var sm = session ? statusMeta(session.status) : null;
      var activeProv = getProviderById(S.composerProvider);
      var provBadge = activeProv ? buildProviderBadge(activeProv) : null;
      var models = (activeProv && Array.isArray(activeProv.models)) ? activeProv.models : [];
      var T3c = wsT3();
      var turnProv = session ? (getProviderById(session.provider_id) || activeProv) : activeProv;
      if (!session && S.swarmComposer) turnProv = null;
      var scriptsBar = T3c ? T3c.renderScriptsBar(getSelectedProject(), hudText) : "";

      var headerHtml = session
        ? (
          '<div class="lx-session-header">' +
            '<div class="lx-sh-info">' +
              '<div class="lx-sh-title-row">' +
                '<span class="lx-sh-title">' + escHtml(session.title || "Ajan Oturumu") + "</span>" +
                '<span class="lx-pill ' + sm.tone + '">' + (sm.active ? '<span class="lx-dot ' + sm.tone + ' pulse"></span>' : "") + escHtml(sm.label) + "</span>" +
              "</div>" +
              '<div class="lx-sh-sub">' +
                "<span>" + escHtml(session.provider_id || "") + (session.model ? " / " + escHtml(session.model) : "") + "</span>" +
                (session.worktree_branch ? '<span class="lx-branch-chip">' + ICONS.git + " " + escHtml(session.worktree_branch) + "</span>" : "") +
                '<span class="lx-pill slate">' + escHtml(permissionModeLabelTr(session.permission_mode)) + "</span>" +
              "</div>" +
            "</div>" +
            '<div class="lx-sh-actions">' +
              '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="focus-in-mind">' + ICONS.mind + " Zihin Ağında Gör</button>" +
              (sm.active
                ? '<button type="button" class="lx-btn lx-btn-crimson lx-btn-xs" data-lx-act="cancel-session">Durdur</button>'
                : "") +
              '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="open-git-diff">Diff &amp; Birleştir</button>' +
            "</div>" +
          "</div>"
        )
        : (
          '<div class="lx-session-header">' +
            '<div class="lx-sh-info">' +
              '<div class="lx-sh-title-row"><span class="lx-sh-title">Yeni Ajan Görevi</span></div>' +
              '<div class="lx-sh-sub"><span>' + escHtml((getSelectedProject() && getSelectedProject().path) || "Proje seçilmedi") + "</span></div>" +
            "</div>" +
            '<div class="lx-sh-actions"><button type="button" class="lx-btn lx-btn-xs" data-lx-center="mind">' + ICONS.mind + " Zihin Ağı</button></div>" +
          "</div>"
        );

      var provOptions = S.providers.map(function (p) {
        var b = buildProviderBadge(p);
        return '<option value="' + escHtml(p.id) + '"' + (S.composerProvider === p.id ? " selected" : "") + ">" +
          escHtml(b.name) + (b.installed ? (b.ready ? "" : " (" + b.statusText + ")") : " (Kurulu değil)") +
        "</option>";
      }).join("");

      var modelOptions = buildModelOptions(models, S.composerModel, {
        def: hudText("lxws.model_default", "Varsayılan model"),
        other: hudText("lxws.model_other", "Diğer..."),
        customOn: S.composerModelCustom,
      });

      var warnBanner = (provBadge && !provBadge.installed)
        ? '<div class="lx-composer-warn">Seçili sağlayıcı (' + escHtml(provBadge.name) + ') kurulu değil. Sol paneldeki Motorlar listesinden kurulum adımını görebilirsiniz.</div>'
        : "";

      return (
        '<main class="lx-center">' +
          renderLiveRibbon() +
          headerHtml +
          scriptsBar +
          '<div class="lx-timeline" id="lxTimeline">' + renderTimelineInner() + "</div>" +
          '<div class="lx-composer-wrap">' +
            '<div class="lx-composer">' +
              '<div class="lx-composer-bar">' +
                '<select class="lx-select" id="lxCompProvider" aria-label="Sağlayıcı"' + (session ? " disabled" : "") + ">" + provOptions + "</select>" +
                '<select class="lx-select" id="lxCompModel" aria-label="Model">' + modelOptions + "</select>" +
                (S.composerModelCustom
                  ? '<input class="lx-select" id="lxCompModelCustom" type="text" autocomplete="off" spellcheck="false" value="' + escHtml(S.composerModel) +
                    '" placeholder="' + escHtml(hudText("lxws.model_custom_ph", "Model adı yazın")) + '" aria-label="Model">'
                  : "") +
                '<select class="lx-select" id="lxCompPerm" aria-label="İzin modu" title="' + escHtml((turnProv && turnProv.id) === "codex"
                  ? hudText("lxws.perm.supervised_hint_codex", "Codex Güvenli modda salt okunur çalışır: araç başına onay kanalı yok, dosya yazamaz.")
                  : hudText("lxws.perm.supervised_hint", "Claude Code her riskli araç için onay kartı açar ve cevabını bekler; Codex salt okunur çalışır.")) + '">' +
                  '<option value="supervised"' + (S.permissionMode === "supervised" ? " selected" : "") + ">" + escHtml((turnProv && turnProv.id) === "codex"
                    ? hudText("lxws.perm.supervised_codex", "Güvenli (salt okunur)")
                    : hudText("lxws.perm.supervised", "Güvenli (araçlar onay ister)")) + "</option>" +
                  '<option value="plan"' + (S.permissionMode === "plan" || S.permissionMode === "read_only" ? " selected" : "") + ">Plan / Salt Okunur</option>" +
                  '<option value="auto_edit"' + (S.permissionMode === "auto_edit" || S.permissionMode === "accept_edits" ? " selected" : "") + ">Otomatik Düzenleme</option>" +
                  '<option value="autonomous"' + (S.permissionMode === "autonomous" ? " selected" : "") + ">" + escHtml(hudText("lxws.perm.autonomous", "Tam erişim (onay yok)")) + "</option>" +
                "</select>" +
                (T3c ? T3c.renderEffortSelect(turnProv, S.composerEffort, hudText) : "") +
                (T3c ? T3c.renderAttachButton(turnProv, hudText, S.sending) : "") +
                (!session
                  ? (
                    '<button type="button" class="lx-toggle-chip' + (S.useWorktree ? " on" : "") + '" data-lx-act="toggle-worktree">' + ICONS.git + " Worktree: " + (S.useWorktree ? "Açık" : "Kapalı") + "</button>" +
                    '<button type="button" class="lx-toggle-chip swarm' + (S.swarmComposer ? " on" : "") + '" data-lx-act="toggle-swarm">⚡ Swarm Modu</button>'
                  )
                  : (session.worktree_branch ? '<span class="lx-toggle-chip on">' + ICONS.git + " " + escHtml(session.worktree_branch) + "</span>" : "")) +
              "</div>" +
              (T3c ? T3c.renderAttachStrip(turnProv, S.composerAttachments, hudText) : "") +
              '<div class="lx-composer-input-row">' +
                '<textarea class="lx-composer-ta" id="lxComposerTa" rows="2" placeholder="' +
                  escHtml(session
                    ? "Bu ajana takip talimatı yazın... (Ctrl+Enter)"
                    : (S.swarmComposer
                      ? "Çoklu alt-ajan Swarm planı oluşturmak için görevi tarif edin... (Ctrl+Enter)"
                      : "Yeni ajan görevi yazın... (Ctrl+Enter ile başlat)")) +
                '">' + escHtml(S.composerText) + "</textarea>" +
                '<button type="button" class="lx-btn lx-btn-primary" data-lx-act="send-prompt"' + ((S.sending || S.attachBusy) ? " disabled" : "") + ">" +
                  ICONS.send + "<span>" + (S.attachBusy ? escHtml(t3t("lxws.t3.attach_uploading", "Görseller yükleniyor")) :
                    (S.sending ? "Başlatılıyor" : (S.swarmComposer && !session ? "Planla" : "Gönder"))) + "</span>" +
                "</button>" +
              "</div>" +
              warnBanner +
            "</div>" +
          "</div>" +
        "</main>"
      );
    }

    function renderArcGauge(label, pct, sub) {
      var val = typeof pct === "number" && isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
      var cls = val >= 90 ? "danger" : (val >= 75 ? "warn" : "");
      var r = 26;
      var circ = 2 * Math.PI * r;
      var offset = circ * (1 - val / 100);
      return (
        '<div class="lx-gauge-card">' +
          '<svg class="lx-gauge-svg" viewBox="0 0 66 66">' +
            '<circle class="lx-gauge-bg" cx="33" cy="33" r="' + r + '"/>' +
            '<circle class="lx-gauge-fg ' + cls + '" cx="33" cy="33" r="' + r + '" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"/>' +
          "</svg>" +
          '<div class="lx-gauge-val">' + (pct != null ? Number(pct).toFixed(0) + "%" : "-") + "</div>" +
          '<div class="lx-gauge-lbl">' + escHtml(label) + (sub ? "<br><span>" + escHtml(sub) + "</span>" : "") + "</div>" +
        "</div>"
      );
    }

    function renderRightTabBody() {
      var proj = getSelectedProject();
      var session = getSelectedSession();

      if (S.rightTab === "files") {
        if (!proj) return '<div class="lx-empty">Dosyaları görmek için sol panelden bir proje seçin.</div>';
        var q = S.treeFilter.trim().toLowerCase();
        var filtered = S.treeEntries.filter(function (e) {
          return !q || String(e.path || e.name || "").toLowerCase().indexOf(q) >= 0;
        });
        var backBtn = S.treeSubpath
          ? '<button type="button" class="lx-btn lx-btn-xs" data-lx-tree-up="1">← Üst Klasör</button>'
          : "";
        var listHtml = !filtered.length
          ? '<div class="lx-empty">Klasörde gösterilecek öğe yok.</div>'
          : '<div class="lx-row-list">' + filtered.map(function (entry) {
              var active = S.openedFile && S.openedFile.path === entry.path;
              return (
                '<button type="button" class="lx-tree-row' + (active ? " active" : "") + '" ' +
                  (entry.is_dir ? 'data-lx-open-dir="' + escHtml(entry.path) + '"' : 'data-lx-open-file="' + escHtml(entry.path) + '"') + ">" +
                  '<span class="lx-tree-name">' + (entry.is_dir ? ICONS.folder : ICONS.file) + " " + escHtml(entry.path || entry.name) + "</span>" +
                  '<span style="font-size:10.5px;color:var(--lx-text-3)">' + (entry.is_dir ? "Klasör" : formatSizeBytes(entry.size)) + "</span>" +
                "</button>"
              );
            }).join("") + "</div>";

        var previewHtml = "";
        if (S.openedFile) {
          previewHtml =
            '<div class="lx-file-viewer">' +
              '<div class="lx-code-head">' +
                "<span>" + escHtml(S.openedFile.path) + (S.openedFile.truncated ? " (kısmi önizleme)" : "") + "</span>" +
                '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="copy-opened-file">Kopyala</button>' +
              "</div>" +
              "<pre>" + escHtml(S.openedFile.content || "") + "</pre>" +
            "</div>";
        }

        return (
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Proje Dosyaları</span><div style="display:flex;gap:5px">' + backBtn + '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="refresh-tree">' + ICONS.refresh + "</button></div></div>" +
            '<input class="lx-input" id="lxTreeFilter" placeholder="Dosya adına göre filtrele..." value="' + escHtml(S.treeFilter) + '">' +
            listHtml +
          "</div>" +
          previewHtml
        );
      }

      if (S.rightTab === "git") {
        if (!proj) return '<div class="lx-empty">Git durumunu görmek için bir proje seçin.</div>';
        var gitCard = !S.gitInfo
          ? '<div class="lx-empty">Git bilgisi alınamadı.</div>'
          : (!S.gitInfo.is_git_repo
            ? '<div class="lx-empty">Bu klasör bir Git deposu değil.</div>'
            : (
              '<div class="lx-card">' +
                '<div class="lx-card-head">' +
                  "<span>Depo Durumu</span>" +
                  '<span class="lx-pill ' + (S.gitInfo.dirty ? "amber" : "emerald") + '">' + (S.gitInfo.dirty ? "Değişiklik var" : "Temiz") + "</span>" +
                "</div>" +
                '<div class="lx-kv">' +
                  '<span class="lx-kv-k">Aktif Dal</span><span class="lx-kv-v">' + escHtml(S.gitInfo.branch || "-") + "</span>" +
                  '<span class="lx-kv-k">Sahnelenmiş</span><span class="lx-kv-v">' + ((S.gitInfo.staged || []).length) + "</span>" +
                  '<span class="lx-kv-k">Değiştirilen</span><span class="lx-kv-v">' + ((S.gitInfo.modified || []).length) + "</span>" +
                  '<span class="lx-kv-k">İzlenmeyen</span><span class="lx-kv-v">' + ((S.gitInfo.untracked || []).length) + "</span>" +
                "</div>" +
                ((S.gitInfo.recent_commits && S.gitInfo.recent_commits.length)
                  ? '<div style="font-size:11.3px;color:var(--lx-text-2);border-top:1px solid var(--lx-border);padding-top:7px">' +
                      "<strong>Son Commitler</strong>" +
                      S.gitInfo.recent_commits.slice(0, 5).map(function (c) {
                        var line = typeof c === "string" ? c : ((c.hash || "").slice(0, 7) + " " + (c.subject || c.message || ""));
                        return '<div style="font-family:var(--lx-mono);font-size:11px;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + escHtml(line) + "</div>";
                      }).join("") +
                    "</div>"
                  : "") +
              "</div>"
            ));

        var diffCard = "";
        if (session) {
          var d = S.diffInfo;
          var parsed = d ? formatUnifiedDiff(d.diff || "") : null;
          var conflicts = (d && d.conflict_check && Array.isArray(d.conflict_check.conflicts)) ? d.conflict_check.conflicts : [];
          var canMerge = d && d.conflict_check ? d.conflict_check.can_merge_cleanly !== false : true;
          diffCard =
            '<div class="lx-card">' +
              '<div class="lx-card-head">' +
                "<span>Ajan Worktree Diff</span>" +
                '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="refresh-diff">' + ICONS.refresh + " Yenile</button>" +
              "</div>" +
              (d
                ? (
                  '<div class="lx-kv">' +
                    '<span class="lx-kv-k">Worktree Dalı</span><span class="lx-kv-v">' + escHtml(d.branch || session.worktree_branch || "-") + "</span>" +
                    '<span class="lx-kv-k">Taban Dalı</span><span class="lx-kv-v">' + escHtml(d.base_branch || session.base_branch || "-") + "</span>" +
                    '<span class="lx-kv-k">Çakışma</span><span class="lx-kv-v">' +
                      '<span class="lx-pill ' + (canMerge ? "emerald" : "crimson") + '">' + (canMerge ? "Temiz birleştirilebilir" : ("Çakışma: " + conflicts.length)) + "</span>" +
                    "</span>" +
                  "</div>" +
                  ((d.files && d.files.length)
                    ? '<div class="lx-row-list">' + d.files.map(function (f) {
                        return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:11.3px;padding:3px 6px;border-radius:5px;background:rgba(5,8,17,0.55)">' +
                          '<span style="font-family:var(--lx-mono);overflow:hidden;text-overflow:ellipsis">' + escHtml(f.path) + "</span>" +
                          '<span style="flex:none"><span class="lx-diff-stat-add">+' + (f.added || 0) + '</span> <span class="lx-diff-stat-del">-' + (f.removed || 0) + "</span></span>" +
                        "</div>";
                      }).join("") + "</div>"
                    : "") +
                  parsed.html +
                  '<div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center">' +
                    (session.worktree_path && wsT3() ? wsT3().renderBranchSelect(S.branchInfo, S.mergeTarget, hudText) : "") +
                    (session.worktree_path ? '<button type="button" class="lx-btn lx-btn-primary lx-btn-xs" data-lx-act="merge-request"' +
                      (!d.has_changes || (S.mergeTarget && d.base_branch !== S.mergeTarget) ? " disabled" : "") + ">" +
                      escHtml(t3t("lxws.t3.merge_request", "Birleştirme onayı iste")) + "</button>" : "") +
                    (session.worktree_path ? '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="worktree-cleanup">Worktree Temizle</button>' : "") +
                  "</div>"
                )
                : '<div class="lx-empty">Diff verisi yükleniyor veya bu oturumda worktree yok.</div>') +
            "</div>";
        }
        var gitActs = (session && wsT3())
          ? wsT3().renderGitActions(session, (S.sessionGit && S.sessionGit.branch === session.worktree_branch) ? S.sessionGit : null, {
              busy: S.gitBusy || statusMeta(session.status).active,
              message: S.gitCommitMsg,
              prUrl: S.sessionPr && S.sessionPr.id === session.id ? S.sessionPr.url : "",
            }, hudText)
          : "";
        return gitCard + diffCard + gitActs;
      }

      if (S.rightTab === "terminal") {
        if (!proj) return '<div class="lx-empty">Komut çalıştırmak için bir proje seçin.</div>';
        var runs = S.terminalRuns.filter(function (r) { return !r.is_test; });
        var ptyCard = !wsTerm() ? "" : (S.selectedSessionId
          ? '<div class="lx-card lx-pty-card"><div class="lx-card-head"><span>' + escHtml(hudText("lxws.term.title", "Interactive terminal")) + "</span></div>" +
            '<div id="lxPtySlot" class="lx-pty-slot"></div></div>'
          : '<div class="lx-empty">' + escHtml(hudText("lxws.term.pick_session", "Pick a session to open an interactive terminal in its folder.")) + "</div>");
        return (
          ptyCard +
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Canlı Komut Çalıştır</span></div>' +
            '<input class="lx-input" id="lxTermCmd" placeholder="Örn. git status veya python --version" value="' + escHtml(S.terminalCmd) + '">' +
            '<div style="display:flex;gap:6px">' +
              '<input class="lx-input" id="lxTermCwd" placeholder="Alt klasör / CWD (isteğe bağlı)" value="' + escHtml(S.terminalCwd) + '">' +
              '<button type="button" class="lx-btn lx-btn-primary lx-btn-xs" data-lx-act="run-terminal">' + ICONS.play + " Çalıştır</button>" +
            "</div>" +
          "</div>" +
          (!runs.length
            ? '<div class="lx-empty">Henüz çalıştırılmış terminal komutu yok.</div>'
            : runs.map(renderRunCard).join(""))
        );
      }

      if (S.rightTab === "tests") {
        if (!proj) return '<div class="lx-empty">Test çalıştırmak için bir proje seçin.</div>';
        var testRuns = S.terminalRuns.filter(function (r) { return !!r.is_test; });
        return (
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Proje Testleri</span></div>' +
            '<input class="lx-input" id="lxTestCmd" placeholder="Test komutu (varsayılan: pytest)" value="' + escHtml(S.testCmd) + '">' +
            '<button type="button" class="lx-btn lx-btn-primary" data-lx-act="run-tests">' + ICONS.play + " Proje Testlerini Çalıştır</button>" +
          "</div>" +
          (!testRuns.length
            ? '<div class="lx-empty">Bu projede henüz test çalıştırılmadı.</div>'
            : testRuns.map(renderRunCard).join(""))
        );
      }

      if (S.rightTab === "info") {
        if (!session) return '<div class="lx-empty">Görev ayrıntılarını görmek için bir ajan oturumu seçin.</div>';
        var prov = getProviderById(session.provider_id);
        var realUsage = formatRealUsage(session.usage, session.duration_ms);
        var histHtml = !S.sessionApprovals.length
          ? '<div class="lx-empty">Bu oturum için onay kaydı yok.</div>'
          : S.sessionApprovals.map(function (ap) {
              var s = renderApprovalSummary(ap);
              return '<div class="lx-approval-card decided">' + s.html +
                (ap.decision_note ? '<div style="font-size:11.5px;color:var(--lx-text-2)">Not: ' + escHtml(ap.decision_note) + "</div>" : "") +
              "</div>";
            }).join("");
        return (
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Oturum Kimliği &amp; Worktree</span></div>' +
            '<div class="lx-kv">' +
              '<span class="lx-kv-k">Oturum ID</span><span class="lx-kv-v">' + escHtml(session.id) + "</span>" +
              '<span class="lx-kv-k">Sağlayıcı</span><span class="lx-kv-v">' + escHtml(session.provider_id || "-") + "</span>" +
              '<span class="lx-kv-k">Model</span><span class="lx-kv-v">' + escHtml(session.model || "Varsayılan") + "</span>" +
              '<span class="lx-kv-k">İzin Modu</span><span class="lx-kv-v">' + escHtml(permissionModeLabelTr(session.permission_mode)) + "</span>" +
              '<span class="lx-kv-k">Dizin</span><span class="lx-kv-v">' + escHtml(session.cwd || "-") + "</span>" +
              '<span class="lx-kv-k">Worktree</span><span class="lx-kv-v">' + escHtml(session.worktree_branch || "Yok") + "</span>" +
              '<span class="lx-kv-k">Taban Dalı</span><span class="lx-kv-v">' + escHtml(session.base_branch || "-") + "</span>" +
              '<span class="lx-kv-k">Sağlayıcı Oturumu</span><span class="lx-kv-v">' + escHtml(session.provider_session_id || "-") + "</span>" +
            "</div>" +
          "</div>" +
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Gerçek Kullanım</span></div>' +
            '<div style="font-size:12px;color:var(--lx-text-2)">' + escHtml(realUsage || "Sağlayıcı bu oturum için henüz kullanım verisi bildirmedi.") + "</div>" +
            (prov && (prov.usage_info || prov.note)
              ? '<div style="font-size:11.4px;color:var(--lx-text-3)">' + escHtml(prov.usage_info || prov.note) + "</div>"
              : "") +
          "</div>" +
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Onay Geçmişi (' + S.sessionApprovals.length + ")</span></div>" +
            histHtml +
          "</div>"
        );
      }

      // Telemetry ("system") tab with Lunax circular SVG gauges
      var sys = S.systemInfo;
      if (!sys) {
        return '<div class="lx-card"><div class="lx-card-head"><span>Lunax Telemetri</span><button type="button" class="lx-btn lx-btn-xs" data-lx-act="refresh-system">' + ICONS.refresh + " Yenile</button></div><div class=\"lx-empty\">Sistem verisi henüz alınamadı.</div></div>";
      }
      var gpuText = !sys.gpu ? "GPU algılanmadı"
        : (typeof sys.gpu === "string" ? sys.gpu : (sys.gpu.name || JSON.stringify(sys.gpu)));
      var ramSub = (sys.memory_used_gb != null && sys.memory_total_gb != null)
        ? (Number(sys.memory_used_gb).toFixed(1) + "/" + Number(sys.memory_total_gb).toFixed(0) + "G")
        : "";
      return (
        '<div class="lx-card">' +
          '<div class="lx-card-head"><span>Gerçek Sistem Telemetrisi</span><button type="button" class="lx-btn lx-btn-xs" data-lx-act="refresh-system">' + ICONS.refresh + "</button></div>" +
          '<div class="lx-gauge-grid">' +
            renderArcGauge("CPU", sys.cpu_percent, "") +
            renderArcGauge("RAM", sys.memory_percent, ramSub) +
            renderArcGauge("DİSK", sys.disk_percent, "") +
          "</div>" +
          '<div class="lx-kv" style="padding-top:7px;border-top:1px solid var(--lx-border)">' +
            '<span class="lx-kv-k">GPU</span><span class="lx-kv-v">' + escHtml(gpuText) + "</span>" +
            '<span class="lx-kv-k">Aktif Ajanlar</span><span class="lx-kv-v">' + escHtml(String(sys.active_agents != null ? sys.active_agents : 0)) + "</span>" +
            '<span class="lx-kv-k">Çalışan Komut</span><span class="lx-kv-v">' + escHtml(String(sys.running_commands != null ? sys.running_commands : 0)) + "</span>" +
            '<span class="lx-kv-k">Cihazlar</span><span class="lx-kv-v">' + escHtml(String(S.devicesCount != null ? S.devicesCount : 0)) + "</span>" +
          "</div>" +
        "</div>"
      );
    }

    function renderRunCard(r) {
      var st = String(r.status || "").toLowerCase();
      var isRunning = st === "running" || st === "queued" || st === "pending";
      var ok = !isRunning && r.exit_code === 0;
      var tone = isRunning ? "cyan" : (ok ? "emerald" : (st === "cancelled" ? "slate" : "crimson"));
      var stLabel = isRunning ? "Çalışıyor" : (ok ? "Başarılı (0)" : (st === "cancelled" ? "İptal Edildi" : ("Hata (" + (r.exit_code != null ? r.exit_code : "?") + ")")));
      var dur = (typeof r.duration_ms === "number" && r.duration_ms > 0)
        ? (r.duration_ms >= 1000 ? (r.duration_ms / 1000).toFixed(1) + " sn" : Math.round(r.duration_ms) + " ms")
        : "";
      return (
        '<div class="lx-card">' +
          '<div class="lx-card-head">' +
            '<span style="font-family:var(--lx-mono);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(r.command || "") + "</span>" +
            '<span class="lx-pill ' + tone + '">' + escHtml(stLabel) + "</span>" +
          "</div>" +
          '<div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--lx-text-3)">' +
            "<span>" + escHtml(dur || formatTimeShort(r.created_at)) + "</span>" +
            (isRunning ? '<button type="button" class="lx-btn lx-btn-crimson lx-btn-xs" data-lx-cancel-run="' + escHtml(r.id) + '">İptal Et</button>' : "") +
          "</div>" +
          ((r.stdout || r.stderr)
            ? '<pre class="lx-term-out">' + escHtml(r.stdout || "") + (r.stderr ? '\n<span class="lx-term-err">' + escHtml(r.stderr) + "</span>" : "") + "</pre>"
            : "") +
        "</div>"
      );
    }

    function renderRightPanel() {
      var tabs = [
        ["git", "Git & Diff"],
        ["files", "Dosyalar"],
        ["terminal", "Terminal"],
        ["tests", "Testler"],
        ["system", "Telemetri"],
        ["info", "Bilgi"],
      ];
      return (
        '<aside class="lx-right">' +
          '<div class="lx-tabs" role="tablist">' +
            tabs.map(function (t) {
              return '<button type="button" role="tab" class="lx-tab' + (S.rightTab === t[0] ? " active" : "") + '" data-lx-tab="' + t[0] + '">' + t[1] + "</button>";
            }).join("") +
          "</div>" +
          '<div class="lx-right-body">' + renderRightTabBody() + "</div>" +
        "</aside>"
      );
    }

    function buildCommandPaletteItems() {
      var q = S.cmdkQuery.trim().toLowerCase();
      var items = [
        { id: "go-chat", title: "Çalışma Alanı (Thread Görünümü)", tag: "Görünüm", run: function () { S.modal = null; setCenterView("chat"); } },
        { id: "go-mind", title: "Canlı Zihin Ağı (Alt-Ajan Nöral Harita)", tag: "Görünüm", run: function () { S.modal = null; setCenterView("mind"); } },
        { id: "new-task", title: "Yeni Ajan Görevi Başlat", tag: "Eylem", run: function () { S.modal = null; selectSession("", true); } },
        { id: "open-coord", title: "Çoklu Ajan Swarm Koordinatörü", tag: "Swarm", run: function () { S.modal = { type: "coordinator" }; loadCoordinatorPlans().then(render); } },
        { id: "open-appr", title: "Bekleyen Onayları Görüntüle (" + S.pendingApprovals.length + ")", tag: "Güvenlik", run: function () { S.modal = { type: "approvals" }; loadApprovals().then(render); } },
        { id: "go-brain", title: "Klasik İkinci Beyin & Notlar", tag: "Mod", run: function () { S.modal = null; setMode("classic", "brain"); } },
        { id: "go-mascot", title: "Maskot & Kamera El Kontrolü", tag: "Mod", run: function () { S.modal = null; setMode("classic", "mascot"); } },
        { id: "estop", title: "ACİL DURDUR (Tüm Ajan & Komutları Kes)", tag: "Kritik", run: function () { S.modal = null; handleEstop(); } },
      ];
      for (var p = 0; p < S.projects.length; p++) {
        (function (proj) {
          items.push({
            id: "proj:" + proj.id,
            title: "Proje: " + (proj.name || proj.path),
            tag: proj.git_branch || "Proje",
            run: function () { S.modal = null; selectProject(proj.id); },
          });
        })(S.projects[p]);
      }
      for (var s = 0; s < S.sessions.length; s++) {
        (function (sess) {
          items.push({
            id: "sess:" + sess.id,
            title: "Thread: " + (sess.title || sess.id),
            tag: sess.provider_id || "Ajan",
            run: function () { S.modal = null; selectSession(sess.id, true); },
          });
        })(S.sessions[s]);
      }
      return items.filter(function (it) {
        return !q || it.title.toLowerCase().indexOf(q) >= 0 || it.tag.toLowerCase().indexOf(q) >= 0;
      });
    }

    function renderModal() {
      if (!S.modal) return "";

      if (S.modal.type === "cmdk") {
        var rows = buildCommandPaletteItems();
        return (
          '<div class="lx-modal-backdrop" data-lx-close-modal="1">' +
            '<div class="lx-modal" role="dialog" aria-modal="true" style="width:min(560px,100%)">' +
              '<div class="lx-modal-head"><h3>⌘ Hızlı Komut Paleti</h3><button type="button" class="lx-icon-btn" data-lx-close-modal="1">×</button></div>' +
              '<div class="lx-modal-body">' +
                '<input class="lx-input" id="lxCmdkInput" placeholder="Proje, oturum, Zihin Ağı veya eylem ara..." value="' + escHtml(S.cmdkQuery) + '">' +
                '<div class="lx-row-list">' +
                  rows.slice(0, 14).map(function (it) {
                    return '<button type="button" class="lx-cmdk-row" data-lx-cmdk-id="' + escHtml(it.id) + '">' +
                      "<span>" + escHtml(it.title) + "</span>" +
                      '<span class="lx-pill cyan">' + escHtml(it.tag) + "</span>" +
                    "</button>";
                  }).join("") +
                  (!rows.length ? '<div class="lx-empty">Eşleşen komut bulunamadı.</div>' : "") +
                "</div>" +
              "</div>" +
            "</div>" +
          "</div>"
        );
      }

      if (S.modal.type === "provider") {
        var p = getProviderById(S.modal.id) || S.modal.data;
        if (!p) return "";
        var b = buildProviderBadge(p);
        var hint = b.installHint || PROVIDER_INSTALL_DEFAULTS[p.id] || "Resmi CLI kurulum adımlarını izleyin.";
        return (
          '<div class="lx-modal-backdrop" data-lx-close-modal="1">' +
            '<div class="lx-modal" role="dialog" aria-modal="true">' +
              '<div class="lx-modal-head">' +
                "<h3>" + escHtml(b.name) + ' <span class="lx-pill ' + b.tone + '" style="margin-left:8px">' + escHtml(b.statusText) + "</span></h3>" +
                '<button type="button" class="lx-icon-btn" data-lx-close-modal="1">×</button>' +
              "</div>" +
              '<div class="lx-modal-body">' +
                '<div class="lx-kv">' +
                  '<span class="lx-kv-k">Sağlayıcı ID</span><span class="lx-kv-v">' + escHtml(p.id) + "</span>" +
                  '<span class="lx-kv-k">Kurulu mu?</span><span class="lx-kv-v">' + (p.installed ? "Evet" : "Hayır") + "</span>" +
                  '<span class="lx-kv-k">İkili Yol</span><span class="lx-kv-v">' + escHtml(p.binary_path || "Bulunamadı") + "</span>" +
                  '<span class="lx-kv-k">Sürüm</span><span class="lx-kv-v">' + escHtml(p.version || "-") + "</span>" +
                  '<span class="lx-kv-k">Oturum Durumu</span><span class="lx-kv-v">' + escHtml(p.auth_detail || p.auth_status || "-") + "</span>" +
                  '<span class="lx-kv-k">ACP / Devam</span><span class="lx-kv-v">' + (p.supports_acp ? "ACP Destekli" : "CLI") + " · " + (p.supports_resume ? "Oturum Devamlı" : "Tek Tur") + "</span>" +
                "</div>" +
                (!p.installed
                  ? (
                    '<div class="lx-card">' +
                      '<div class="lx-card-head"><span>Türkçe Kurulum Yönergesi</span><button type="button" class="lx-btn lx-btn-xs" data-lx-copy-hint="' + escHtml(hint) + '">Komutu Kopyala</button></div>' +
                      '<div style="font-size:12.2px;color:var(--lx-text-2)">Bu sağlayıcı makinenizde kurulu görünmüyor. Kurmak için aşağıdaki adımı uygulayıp Yenile butonuna basın:</div>' +
                      '<pre class="lx-term-out">' + escHtml(hint) + "</pre>" +
                    "</div>"
                  )
                  : "") +
                (p.usage_info || p.note
                  ? '<div class="lx-card"><div class="lx-card-head"><span>Not &amp; Kullanım</span></div><div style="font-size:12px;color:var(--lx-text-2)">' + escHtml(p.usage_info || p.note) + "</div></div>"
                  : "") +
                ((Array.isArray(p.models) && p.models.length)
                  ? '<div class="lx-card"><div class="lx-card-head"><span>Modeller (' + p.models.length + ')</span></div><div style="display:flex;flex-wrap:wrap;gap:5px">' +
                      p.models.map(function (m) { return '<span class="lx-pill slate">' + escHtml(m) + "</span>"; }).join("") +
                    "</div></div>"
                  : "") +
              "</div>" +
              '<div class="lx-modal-foot">' +
                '<button type="button" class="lx-btn" data-lx-act="refresh-providers">Durumu Yeniden Tara</button>' +
                '<button type="button" class="lx-btn lx-btn-primary" data-lx-close-modal="1">Kapat</button>' +
              "</div>" +
            "</div>" +
          "</div>"
        );
      }

      if (S.modal.type === "project_settings") {
        var proj = S.projects.find(function (x) { return x.id === S.modal.id; });
        if (!proj) return "";
        var pOpts = '<option value="">Otomatik</option>' + S.providers.map(function (pr) {
          return '<option value="' + escHtml(pr.id) + '"' + (proj.default_provider === pr.id ? " selected" : "") + ">" + escHtml(pr.name) + "</option>";
        }).join("");
        return (
          '<div class="lx-modal-backdrop" data-lx-close-modal="1">' +
            '<div class="lx-modal" role="dialog" aria-modal="true">' +
              '<div class="lx-modal-head"><h3>Proje Ayarları</h3><button type="button" class="lx-icon-btn" data-lx-close-modal="1">×</button></div>' +
              '<div class="lx-modal-body">' +
                '<label style="font-size:12px;color:var(--lx-text-2)">Proje Adı<input class="lx-input" id="lxEditProjName" value="' + escHtml(proj.name || "") + '" style="margin-top:4px"></label>' +
                '<label style="font-size:12px;color:var(--lx-text-2)">Varsayılan Sağlayıcı<select class="lx-select" id="lxEditProjProv" style="margin-top:4px">' + pOpts + "</select></label>" +
                '<label style="font-size:12px;color:var(--lx-text-2)">Varsayılan Model<input class="lx-input" id="lxEditProjModel" placeholder="Boş = sağlayıcı varsayılanı" value="' + escHtml(proj.default_model || "") + '" style="margin-top:4px"></label>' +
              "</div>" +
              '<div class="lx-modal-foot">' +
                '<button type="button" class="lx-btn" data-lx-close-modal="1">İptal</button>' +
                '<button type="button" class="lx-btn lx-btn-primary" data-lx-save-proj-settings="' + escHtml(proj.id) + '">Kaydet</button>' +
              "</div>" +
            "</div>" +
          "</div>"
        );
      }

      if (S.modal.type === "approvals") {
        return (
          '<div class="lx-modal-backdrop" data-lx-close-modal="1">' +
            '<div class="lx-modal" role="dialog" aria-modal="true">' +
              '<div class="lx-modal-head"><h3>Bekleyen İşlem Onayları (' + S.pendingApprovals.length + ')</h3><button type="button" class="lx-icon-btn" data-lx-close-modal="1">×</button></div>' +
              '<div class="lx-modal-body">' +
                (!S.pendingApprovals.length
                  ? '<div class="lx-empty">Şu anda onay bekleyen bir işlem yok.</div>'
                  : S.pendingApprovals.map(function (ap) {
                      var ApM = wsAppr();
                      if (ApM && ApM.isToolApproval(ap)) {
                        return ApM.renderCard(ap, hudText, { compact: true }) +
                          (ap.session_id ? '<div class="lx-approval-actions"><button type="button" class="lx-btn lx-btn-xs" data-lx-jump-session="' + escHtml(ap.session_id) + '">Oturuma Git</button></div>' : "");
                      }
                      var sum = renderApprovalSummary(ap);
                      return (
                        '<div class="lx-approval-card">' +
                          sum.html +
                          '<div class="lx-approval-actions">' +
                            '<input class="lx-input" data-lx-approval-note="' + escHtml(ap.id) + '" placeholder="Not (isteğe bağlı)">' +
                            '<button type="button" class="lx-btn lx-btn-emerald lx-btn-xs" data-lx-decide="approve" data-lx-approval-id="' + escHtml(ap.id) + '">Onayla</button>' +
                            '<button type="button" class="lx-btn lx-btn-crimson lx-btn-xs" data-lx-decide="deny" data-lx-approval-id="' + escHtml(ap.id) + '">Reddet</button>' +
                            (ap.session_id ? '<button type="button" class="lx-btn lx-btn-xs" data-lx-jump-session="' + escHtml(ap.session_id) + '">Oturuma Git</button>' : "") +
                          "</div>" +
                        "</div>"
                      );
                    }).join("")) +
              "</div>" +
              '<div class="lx-modal-foot"><button type="button" class="lx-btn lx-btn-primary" data-lx-close-modal="1">Kapat</button></div>' +
            "</div>" +
          "</div>"
        );
      }

      if (S.modal.type === "coordinator") {
        var plan = S.coordinatorPlan;
        var provChips = S.providers.map(function (p) {
          var b = buildProviderBadge(p);
          var on = S.coordinatorProviders.indexOf(p.id) >= 0;
          return '<button type="button" class="lx-toggle-chip' + (on ? " on" : "") + '" data-lx-coord-prov="' + escHtml(p.id) + '">' +
            '<span class="lx-dot ' + b.dotClass + '"></span> ' + escHtml(b.name) +
          "</button>";
        }).join("");

        var planHtml = "";
        if (plan) {
          var steps = Array.isArray(plan.steps) ? plan.steps : [];
          planHtml =
            '<div class="lx-card">' +
              '<div class="lx-card-head">' +
                "<span>Şeffaf Görev Planı (" + steps.length + " adım)</span>" +
                '<span class="lx-pill violet">' + escHtml(plan.status || "taslak") + "</span>" +
              "</div>" +
              steps.map(function (st, idx) {
                var stm = statusMeta(st.status || "waiting");
                return (
                  '<div class="lx-step-card">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
                      "<strong>" + (idx + 1) + ". " + escHtml(st.title || st.role || "Adım") + "</strong>" +
                      '<div style="display:flex;gap:5px;align-items:center">' +
                        '<span class="lx-pill cyan">' + escHtml(st.provider_id || "") + "</span>" +
                        (st.use_worktree ? '<span class="lx-pill slate">Worktree</span>' : "") +
                        '<span class="lx-pill ' + stm.tone + '">' + escHtml(stm.label) + "</span>" +
                      "</div>" +
                    "</div>" +
                    '<div style="font-size:12px;color:var(--lx-text-2)">' + escHtml(st.prompt || "") + "</div>" +
                    (st.session_id ? '<div><button type="button" class="lx-btn lx-btn-xs" data-lx-jump-session="' + escHtml(st.session_id) + '">Ajan Oturumunu Aç →</button></div>' : "") +
                  "</div>"
                );
              }).join("") +
              (plan.report ? '<div style="font-size:12.2px;color:var(--lx-text-2);padding-top:6px;border-top:1px solid var(--lx-border)">' + renderMarkdownSafe(plan.report) + "</div>" : "") +
              '<div style="display:flex;gap:8px;justify-content:flex-end">' +
                '<button type="button" class="lx-btn lx-btn-emerald" data-lx-exec-plan="' + escHtml(plan.id) + '"' + (S.coordinatorBusy ? " disabled" : "") + ">Planı Onayla ve Zihin Ağında Başlat</button>" +
              "</div>" +
            "</div>";
        }

        var histPlans = S.coordinatorPlans.length
          ? '<div class="lx-card"><div class="lx-card-head"><span>Önceki Koordinatör Planları</span></div>' +
              S.coordinatorPlans.slice(0, 6).map(function (pl) {
                return '<button type="button" class="lx-tree-row" data-lx-open-plan="' + escHtml(pl.id) + '">' +
                  '<span class="lx-tree-name">' + escHtml((pl.instruction || pl.id).slice(0, 72)) + "</span>" +
                  '<span class="lx-pill slate">' + escHtml(pl.status || "") + "</span>" +
                "</button>";
              }).join("") +
            "</div>"
          : "";

        return (
          '<div class="lx-modal-backdrop" data-lx-close-modal="1">' +
            '<div class="lx-modal" role="dialog" aria-modal="true">' +
              '<div class="lx-modal-head"><h3>Çoklu Ajan Swarm Koordinatörü</h3><button type="button" class="lx-icon-btn" data-lx-close-modal="1">×</button></div>' +
              '<div class="lx-modal-body">' +
                '<div style="font-size:12.4px;color:var(--lx-text-2)">Tek cümleyle görevi tarif edin. Lunax önce şeffaf bir çoklu ajan planı çıkarır; siz onaylamadan hiçbir ajan başlatılmaz.</div>' +
                '<textarea class="lx-textarea" id="lxCoordInput" rows="3" placeholder="Örn. Projedeki hataları incele, Claude\'a düzeltme yaptır, Codex\'e test eklet">' + escHtml(S.coordinatorInstruction) + "</textarea>" +
                '<div style="display:flex;flex-wrap:wrap;gap:6px">' + provChips + "</div>" +
                '<div><button type="button" class="lx-btn lx-btn-violet" data-lx-act="coord-plan"' + (S.coordinatorBusy ? " disabled" : "") + ">" +
                  (S.coordinatorBusy ? "Plan hazırlanıyor..." : "Şeffaf Plan Oluştur") +
                "</button></div>" +
                planHtml +
                histPlans +
              "</div>" +
              '<div class="lx-modal-foot"><button type="button" class="lx-btn" data-lx-close-modal="1">Kapat</button></div>' +
            "</div>" +
          "</div>"
        );
      }

      return "";
    }

    function renderTimelineOnly() {
      if (!S.rootEl) return;
      var box = S.rootEl.querySelector("#lxTimeline");
      if (box) box.innerHTML = renderTimelineInner();
    }

    // Body class + `lunax-hud-view` event whenever the center view enters or leaves "hud".
    function syncHudView(on) {
      if (typeof document !== "undefined" && document.body) {
        document.body.classList.toggle("lx-hud-on", !!on);
      }
      if (on === hudViewOn) return;
      hudViewOn = !!on;
      try {
        if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
          window.dispatchEvent(new CustomEvent("lunax-hud-view", { detail: { on: hudViewOn } }));
        }
      } catch (e) {}
    }

    function mountPtyTerminal(refocus) {
      var slot = S.rootEl.querySelector("#lxPtySlot");
      if (S.mode !== "workspace" || !slot || !S.selectedSessionId) {
        if (S.ptyCtl) S.ptyCtl.suspend();
        return;
      }
      var lib = wsTerm();
      if (!lib) return;
      if (!S.ptyCtl) {
        S.ptyCtl = lib.create({ apiFetch: apiFetch, t: hudText, toast: toast });
      }
      S.ptyCtl.attach(slot, S.selectedSessionId);
      if (refocus) S.ptyCtl.focus();
    }

    function render() {
      if (!S.rootEl) return;
      var activeId = document.activeElement && document.activeElement.id;
      var selStart = (document.activeElement && typeof document.activeElement.selectionStart === "number") ? document.activeElement.selectionStart : null;
      var selEnd = (document.activeElement && typeof document.activeElement.selectionEnd === "number") ? document.activeElement.selectionEnd : null;

      destroyMindController();

      var shellCls = "lx-shell" + (S.leftCollapsed ? " left-collapsed" : "") + (S.rightCollapsed ? " right-collapsed" : "");
      var bannerHtml = S.authRequired
        ? '<div class="lx-banner"><span>Lunax Çalışma Alanı için oturum açmanız gerekiyor.</span><div style="display:flex;gap:8px"><button type="button" class="lx-btn lx-btn-primary lx-btn-xs" data-lx-act="open-login">' + escHtml(hudText("lxws.open_login", "Giriş Ekranına Geç")) + '</button><button type="button" class="lx-btn lx-btn-xs" data-lx-act="retry-connect">Yeniden Dene</button></div></div>'
        : (S.offlineError
          ? '<div class="lx-banner"><span>' + escHtml(S.offlineError) + '</span><button type="button" class="lx-btn lx-btn-xs" data-lx-act="retry-connect">Yeniden Bağlan</button></div>'
          : "");

      // The HUD layer (#lunax-hud-root, owned by lunax-hud-home.js) survives re-renders.
      var hudOn = S.mode === "workspace" && S.centerView === "hud";
      var hudEl = S.rootEl.querySelector("#lunax-hud-root");
      if (hudEl && hudEl.parentNode) hudEl.parentNode.removeChild(hudEl);
      // The PTY terminal host (lunax-ws-terminal.js) survives re-renders the same way.
      var ptyFocus = !!(S.ptyCtl && S.ptyCtl.hasFocus());
      if (S.ptyCtl) S.ptyCtl.detach();

      S.rootEl.innerHTML =
        renderTopBar() +
        bannerHtml +
        (hudOn ? "" :
          '<div class="' + shellCls + '">' +
            renderLeftPanel() +
            renderCenterPanel() +
            renderRightPanel() +
          "</div>") +
        renderModal();

      if (hudEl) S.rootEl.appendChild(hudEl);
      syncHudView(hudOn);
      mountPtyTerminal(ptyFocus);

      if (S.mode === "workspace" && S.centerView === "mind") {
        mountMindControllerIfNeeded();
      }

      if (activeId) {
        var nextFocus = S.rootEl.querySelector("#" + activeId);
        if (nextFocus && typeof nextFocus.focus === "function") {
          nextFocus.focus();
          if (selStart !== null && typeof nextFocus.setSelectionRange === "function") {
            try { nextFocus.setSelectionRange(selStart, selEnd); } catch (e) {}
          }
        }
      }
    }

    /* ---------------- Event Delegation ---------------- */

    function bindEvents() {
      if (!S.rootEl) return;

      S.rootEl.addEventListener("input", function (e) {
        var t = e.target;
        if (!t) return;
        if (t.id === "lxComposerTa") S.composerText = t.value;
        else if (t.id === "lxCompModelCustom") S.composerModel = t.value.trim();
        else if (t.id === "lxAddProjPath") S.addProjectPath = t.value;
        else if (t.id === "lxAddProjName") S.addProjectName = t.value;
        else if (t.id === "lxTreeFilter") { S.treeFilter = t.value; render(); }
        else if (t.id === "lxTermCmd") S.terminalCmd = t.value;
        else if (t.id === "lxTermCwd") S.terminalCwd = t.value;
        else if (t.id === "lxTestCmd") S.testCmd = t.value;
        else if (t.id === "lxCoordInput") S.coordinatorInstruction = t.value;
        else if (t.id === "lxCmdkInput") { S.cmdkQuery = t.value; render(); }
        else if (t.id === "lxGitCommitMsg") S.gitCommitMsg = t.value;
      });

      S.rootEl.addEventListener("change", function (e) {
        var t = e.target;
        if (!t) return;
        if (t.id === "lxCompProvider") {
          S.composerProvider = t.value;
          S.composerModelCustom = false;
          syncComposerModelForProvider();
          render();
        } else if (t.id === "lxCompModel") {
          if (t.value === CUSTOM_MODEL_VALUE) {
            S.composerModelCustom = true;
            render();
            var box = document.getElementById("lxCompModelCustom");
            if (box) box.focus();
          } else {
            S.composerModelCustom = false;
            S.composerModel = t.value;
            render();
          }
        } else if (t.id === "lxCompPerm") {
          S.permissionMode = t.value;
        } else if (t.id === "lxAddProjProv") {
          S.addProjectProvider = t.value;
        } else if (t.id === "lxCompEffort") {
          S.composerEffort = t.value;
        } else if (t.id === "lxMergeTarget") {
          S.mergeTarget = t.value;
          loadSessionDiff().then(render);
          render();
        } else if (t.id === "lxAttachInput") {
          var picked = Array.prototype.slice.call(t.files || []);
          t.value = "";
          handleAttachFiles(picked);
        }
      });

      function composerTakesImages() {
        var T3 = wsT3();
        var sess = getSelectedSession();
        var prov = getProviderById((sess && sess.provider_id) || S.composerProvider);
        return !!(T3 && prov && prov.supports_images && !S.sending && (sess || !S.swarmComposer));
      }

      S.rootEl.addEventListener("paste", function (e) {
        if (!e.target || e.target.id !== "lxComposerTa" || !composerTakesImages()) return;
        var files = wsT3().imageFilesFrom(e.clipboardData && e.clipboardData.items);
        if (!files.length) return;
        e.preventDefault();
        handleAttachFiles(files);
      });

      S.rootEl.addEventListener("dragover", function (e) {
        if (e.target && e.target.closest && e.target.closest(".lx-composer") && composerTakesImages()) e.preventDefault();
      });

      S.rootEl.addEventListener("drop", function (e) {
        if (!e.target || !e.target.closest || !e.target.closest(".lx-composer") || !composerTakesImages()) return;
        var files = wsT3().imageFilesFrom(e.dataTransfer && e.dataTransfer.files);
        if (!files.length) return;
        e.preventDefault();
        handleAttachFiles(files);
      });

      S.rootEl.addEventListener("keydown", function (e) {
        if (e.target && e.target.id === "lxComposerTa" && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          handleSendPrompt();
        } else if (e.target && e.target.id === "lxTermCmd" && e.key === "Enter") {
          e.preventDefault();
          handleRunTerminal(false);
        } else if (e.target && e.target.id === "lxAddProjPath" && e.key === "Enter") {
          e.preventDefault();
          handleAddProject();
        }
      });

      S.rootEl.addEventListener("click", function (e) {
        var selector = "[data-lx-act],[data-lx-center],[data-lx-mode],[data-lx-overlay],[data-lx-project],[data-lx-proj-settings],[data-lx-proj-del],[data-lx-provider],[data-lx-session],[data-lx-tab],[data-lx-open-dir],[data-lx-open-file],[data-lx-tree-up],[data-lx-decide],[data-lx-cancel-run],[data-lx-close-modal],[data-lx-copy-code],[data-lx-copy-hint],[data-lx-save-proj-settings],[data-lx-coord-prov],[data-lx-exec-plan],[data-lx-open-plan],[data-lx-jump-session],[data-lx-cmdk-id],[data-lx-mind-filter],[data-lx-mind-act],[data-lx-mind-select],[data-lx-mind-jump],[data-lx-mind-open-sess],[data-lx-mind-cancel-sess]";
        var el = e.target && e.target.closest ? e.target.closest(selector) : null;
        if (!el) return;

        if (el.hasAttribute("data-lx-close-modal")) {
          if (el.classList.contains("lx-modal-backdrop") && e.target !== el) return;
          S.modal = null;
          render();
          return;
        }

        var cmdkId = el.getAttribute("data-lx-cmdk-id");
        if (cmdkId) {
          var foundCmd = buildCommandPaletteItems().find(function (x) { return x.id === cmdkId; });
          if (foundCmd && typeof foundCmd.run === "function") foundCmd.run();
          render();
          return;
        }

        var centerTarget = el.getAttribute("data-lx-center");
        if (centerTarget) {
          setCenterView(centerTarget);
          return;
        }

        var mode = el.getAttribute("data-lx-mode");
        if (mode) {
          if (mode === "workspace") setMode("workspace");
          else setMode("classic", mode);
          return;
        }

        var ov = el.getAttribute("data-lx-overlay");
        if (ov) { openClassicOverlay(ov); return; }

        var mf = el.getAttribute("data-lx-mind-filter");
        if (mf) {
          S.mindFilter = mf;
          if (S.mindController) S.mindController.setFilter(mf);
          render();
          return;
        }

        var mAct = el.getAttribute("data-lx-mind-act");
        if (mAct && S.mindController) {
          if (mAct === "focus") S.mindController.focusActive();
          else if (mAct === "reset") S.mindController.resetView();
          else if (mAct === "zoom-in") S.mindController.zoomBy(1.22);
          else if (mAct === "zoom-out") S.mindController.zoomBy(0.82);
          return;
        }

        var mSel = el.getAttribute("data-lx-mind-select");
        if (mSel) {
          S.mindSelectedNodeId = mSel;
          if (S.mindController) S.mindController.selectNode(mSel);
          updateMindInspectorOnly();
          return;
        }

        var mJump = el.getAttribute("data-lx-mind-jump");
        if (mJump) {
          S.mindSelectedNodeId = mJump;
          setCenterView("mind");
          if (S.mindController) S.mindController.selectNode(mJump);
          return;
        }

        var mOpenSess = el.getAttribute("data-lx-mind-open-sess");
        if (mOpenSess) { selectSession(mOpenSess, true); return; }

        var mCancelSess = el.getAttribute("data-lx-mind-cancel-sess");
        if (mCancelSess) { handleCancelSession(mCancelSess); return; }

        var projSettings = el.getAttribute("data-lx-proj-settings");
        if (projSettings) {
          e.stopPropagation();
          S.modal = { type: "project_settings", id: projSettings };
          render();
          return;
        }

        var projDel = el.getAttribute("data-lx-proj-del");
        if (projDel) {
          e.stopPropagation();
          handleDeleteProject(projDel);
          return;
        }

        var projId = el.getAttribute("data-lx-project");
        if (projId) {
          S.modal = null;
          if (projId === S.selectedProjectId) {
            S.expandedProjects[projId] = S.expandedProjects[projId] === false;
            render();
          } else {
            selectProject(projId);
          }
          return;
        }

        var provId = el.getAttribute("data-lx-provider");
        if (provId) { S.modal = { type: "provider", id: provId }; render(); return; }

        var sessId = el.getAttribute("data-lx-session");
        if (sessId) { selectSession(sessId, true); return; }

        var jumpSid = el.getAttribute("data-lx-jump-session");
        if (jumpSid) {
          S.modal = null;
          selectSession(jumpSid, true);
          return;
        }

        var tab = el.getAttribute("data-lx-tab");
        if (tab) {
          S.rightTab = tab;
          if (tab === "git") Promise.all([loadProjectGit(), loadSessionDiff()]).then(render);
          else if (tab === "terminal" || tab === "tests") loadTerminalRuns().then(render);
          else if (tab === "files" && !S.treeEntries.length) loadProjectTree("").then(render);
          syncSystemPolling();
          render();
          return;
        }

        var dir = el.getAttribute("data-lx-open-dir");
        if (dir !== null) { loadProjectTree(dir).then(render); return; }

        var file = el.getAttribute("data-lx-open-file");
        if (file) { loadProjectFile(file); return; }

        if (el.hasAttribute("data-lx-tree-up")) {
          var parts = S.treeSubpath.replace(/\\/g, "/").split("/").filter(Boolean);
          parts.pop();
          loadProjectTree(parts.join("/")).then(render);
          return;
        }

        var decision = el.getAttribute("data-lx-decide");
        if (decision) {
          var apId = el.getAttribute("data-lx-approval-id");
          var noteEl = S.rootEl.querySelector('[data-lx-approval-note="' + apId + '"]');
          handleDecideApproval(apId, decision, noteEl ? noteEl.value : "");
          return;
        }

        var cancelRun = el.getAttribute("data-lx-cancel-run");
        if (cancelRun) { handleCancelRun(cancelRun); return; }

        var copyCodeIdx = el.getAttribute("data-lx-copy-code");
        if (copyCodeIdx !== null) {
          var codeEl = S.rootEl.querySelector('[data-lx-code-idx="' + copyCodeIdx + '"]');
          if (codeEl) copyToClipboard(codeEl.textContent, "Kod bloğu");
          return;
        }

        var copyHint = el.getAttribute("data-lx-copy-hint");
        if (copyHint) { copyToClipboard(copyHint, "Kurulum komutu"); return; }

        var saveProjId = el.getAttribute("data-lx-save-proj-settings");
        if (saveProjId) {
          var nEl = S.rootEl.querySelector("#lxEditProjName");
          var pEl = S.rootEl.querySelector("#lxEditProjProv");
          var mEl = S.rootEl.querySelector("#lxEditProjModel");
          handleSaveProjectSettings(saveProjId, {
            name: nEl ? nEl.value.trim() : undefined,
            default_provider: pEl ? pEl.value : undefined,
            default_model: mEl ? mEl.value.trim() : undefined,
          });
          return;
        }

        var coordProv = el.getAttribute("data-lx-coord-prov");
        if (coordProv) {
          var idx = S.coordinatorProviders.indexOf(coordProv);
          if (idx >= 0) S.coordinatorProviders.splice(idx, 1);
          else S.coordinatorProviders.push(coordProv);
          render();
          return;
        }

        var execPlanId = el.getAttribute("data-lx-exec-plan");
        if (execPlanId) { handleCoordinatorExecute(execPlanId); return; }

        var openPlanId = el.getAttribute("data-lx-open-plan");
        if (openPlanId) {
          var found = S.coordinatorPlans.find(function (x) { return x.id === openPlanId; });
          if (found) { S.coordinatorPlan = found; render(); }
          return;
        }

        var act = el.getAttribute("data-lx-act");
        if (act === "toggle-left") { S.leftCollapsed = !S.leftCollapsed; render(); }
        else if (act === "toggle-right") { S.rightCollapsed = !S.rightCollapsed; syncSystemPolling(); render(); }
        else if (act === "toggle-providers") { S.providersOpen = !S.providersOpen; render(); }
        else if (act === "toggle-add-project") { S.showAddProject = !S.showAddProject; render(); }
        else if (act === "cancel-add-project") { S.showAddProject = false; render(); }
        else if (act === "save-project") { handleAddProject(); }
        else if (act === "pick-folder-browse") {
          if (window.ReiFolderPicker && window.ReiFolderPicker.open) {
            window.ReiFolderPicker.open({
              demMd: false,
              chon: function (chosenPath) {
                S.addProjectPath = chosenPath;
                render();
                return "";
              },
            });
          } else {
            toast("Klasör seçici kullanılamıyor; yolu yazabilirsiniz.", "warn");
          }
        }
        else if (act === "refresh-providers") { loadProviders(true).then(function () { toast("Sağlayıcılar güncellendi.", "ok"); render(); }); }
        else if (act === "new-task") { selectSession("", true); var ta = S.rootEl.querySelector("#lxComposerTa"); if (ta) ta.focus(); }
        else if (act === "focus-composer") { var ta2 = S.rootEl.querySelector("#lxComposerTa"); if (ta2) ta2.focus(); }
        else if (act === "open-coordinator") { S.modal = { type: "coordinator" }; loadCoordinatorPlans().then(render); render(); }
        else if (act === "open-approvals") { S.modal = { type: "approvals" }; loadApprovals().then(render); render(); }
        else if (act === "open-cmdk") { S.modal = { type: "cmdk" }; S.cmdkQuery = ""; render(); var ci = S.rootEl.querySelector("#lxCmdkInput"); if (ci) ci.focus(); }
        else if (act === "estop") { handleEstop(); }
        else if (act === "toggle-worktree") { S.useWorktree = !S.useWorktree; render(); }
        else if (act === "toggle-swarm") { S.swarmComposer = !S.swarmComposer; render(); }
        else if (act === "send-prompt") { handleSendPrompt(); }
        else if (act === "cancel-session") { handleCancelSession(S.selectedSessionId); }
        else if (act === "focus-in-mind") {
          if (S.selectedSessionId) S.mindSelectedNodeId = "sess:" + S.selectedSessionId;
          setCenterView("mind");
        }
        else if (act === "open-git-diff") { S.rightCollapsed = false; S.rightTab = "git"; Promise.all([loadProjectGit(), loadSessionDiff()]).then(render); render(); }
        else if (act === "refresh-tree") { loadProjectTree(S.treeSubpath).then(render); }
        else if (act === "copy-opened-file") { if (S.openedFile) copyToClipboard(S.openedFile.content || "", S.openedFile.path); }
        else if (act === "refresh-diff") { Promise.all([loadProjectGit(), loadSessionDiff()]).then(render); }
        else if (act === "merge-request") { handleMergeRequest(); }
        else if (act === "session-rename") { e.stopPropagation(); handleRenameSession(el.getAttribute("data-lx-sid")); }
        else if (act === "session-delete") { e.stopPropagation(); handleDeleteSession(el.getAttribute("data-lx-sid")); }
        else if (act === "script-run") { handleRunScript(Number(el.getAttribute("data-lx-script"))); }
        else if (act === "script-add") { handleAddScript(); }
        else if (act === "script-remove") { handleRemoveScript(Number(el.getAttribute("data-lx-script"))); }
        else if (act === "attach-pick") { var fi = S.rootEl.querySelector("#lxAttachInput"); if (fi) fi.click(); }
        else if (act === "attach-remove") { handleRemoveAttachment(el.getAttribute("data-lx-att")); }
        else if (act === "git-commit") { handleGitCommit(); }
        else if (act === "checkpoint-restore") { handleCheckpointRestore(Number(el.getAttribute("data-lx-turn"))); }
        else if (act === "checkpoint-diff") { handleCheckpointDiff(Number(el.getAttribute("data-lx-turn"))); }
        else if (act === "git-push") { handleGitPush(); }
        else if (act === "git-pr") { handleGitPr(); }
        else if (act === "worktree-cleanup") { handleWorktreeCleanup(false); }
        else if (act === "run-terminal") { handleRunTerminal(false); }
        else if (act === "run-tests") { handleRunTerminal(true); }
        else if (act === "refresh-system") { loadSystemInfo().then(render); }
        else if (act === "coord-plan") { handleCoordinatorPlan(); }
        else if (act === "open-login") { openLoginScreen(); }
        else if (act === "retry-connect") { refreshCore(); }
      });

      document.addEventListener("keydown", function (e) {
        if (S.mode !== "workspace") return;
        if (e.key === "Escape" && S.modal) {
          S.modal = null;
          render();
        } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "k" || e.key === "K")) {
          e.preventDefault();
          S.modal = (S.modal && S.modal.type === "cmdk") ? null : { type: "cmdk" };
          S.cmdkQuery = "";
          render();
          if (S.modal) {
            var ci = S.rootEl.querySelector("#lxCmdkInput");
            if (ci) ci.focus();
          }
        } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "b" || e.key === "B")) {
          var tag = (e.target && e.target.tagName) || "";
          if (tag !== "INPUT" && tag !== "TEXTAREA") {
            e.preventDefault();
            S.leftCollapsed = !S.leftCollapsed;
            render();
          }
        } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "j" || e.key === "J")) {
          var tag2 = (e.target && e.target.tagName) || "";
          if (tag2 !== "INPUT" && tag2 !== "TEXTAREA") {
            e.preventDefault();
            S.rightCollapsed = !S.rightCollapsed;
            syncSystemPolling();
            render();
          }
        }
      });
    }

    function mount() {
      if (S.mounted || typeof document === "undefined") return;
      S.rootEl = document.getElementById("lunax-workspace-root");
      if (!S.rootEl) return;
      S.mounted = true;

      migrateLegacyStorage(typeof localStorage !== "undefined" ? localStorage : null);

      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.addEventListener("message", function (ev) {
          var d = ev && ev.data;
          if (d && d.type === "lunax-open-inbox") {
            handleServiceWorkerMessage(d, function (url) {
              setMode("classic", "brain");
              try { if (window.ReiInbox && window.ReiInbox.moTu) window.ReiInbox.moTu(url); } catch (e) {}
            });
          }
        });
      }

      // Dual floating return dock when user visits Classic Brain / Mascot mode
      S.returnBtn = document.createElement("div");
      S.returnBtn.id = "lunax-ws-return-btn";
      S.returnBtn.innerHTML =
        '<button type="button" class="lx-return-pill" data-lx-ret="chat">' + ICONS.logo + "<span>Çalışma Alanı</span></button>" +
        '<button type="button" class="lx-return-pill mind" data-lx-ret="mind">' + ICONS.mind + "<span>Canlı Zihin Ağı</span></button>";
      S.returnBtn.addEventListener("click", function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest("[data-lx-ret]") : null;
        if (b) setMode("workspace", b.getAttribute("data-lx-ret"));
      });
      document.body.appendChild(S.returnBtn);

      S.toastEl = document.createElement("div");
      S.toastEl.className = "lx-toast-wrap";
      document.body.appendChild(S.toastEl);

      var qsView = "";
      try { qsView = new URLSearchParams(window.location.search).get("view") || ""; } catch (e) {}
      var savedMode = qsView === "classic" ? "classic" : lsGet("lunax.workspace.mode", "workspace");
      S.mode = savedMode === "classic" ? "classic" : "workspace";
      var storedCenter = lsGet("lunax.workspace.center", null);
      var startCenter = qsView === "mind" ? "mind"
        : normalizeCenterView(storedCenter === null ? (hudStyleIsOff() ? "chat" : "hud") : storedCenter);
      if (startCenter === "hud" && hudStyleIsOff()) startCenter = "chat";
      S.centerView = startCenter;
      document.body.classList.toggle("lunax-ws-active", S.mode === "workspace");

      bindEvents();
      render();

      if (S.mode === "workspace") {
        refreshCore();
      }

      S.bgTimer = setInterval(function () {
        if (S.mode !== "workspace" || document.visibilityState === "hidden") return;
        Promise.all([loadSessions(), loadApprovals()]).then(function () {
          if (S.centerView !== "mind") render();
          else updateGlobalLiveBadges();
        });
      }, 9000);

      window.addEventListener("beforeunload", function () {
        closeStream();
        closeMindStream();
        destroyMindController();
      });
    }

    function onGraph(fn) {
      var unsub = graphBus.subscribe(fn);
      var g = graphBus.last() || S.mindGraph || null;
      if (g && typeof fn === "function") {
        try { fn(g); } catch (e) {}
      }
      return unsub;
    }

    function openPage(navId) {
      setMode("classic");
      try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go(navId); } catch (e) {}
    }

    function newSession() {
      selectSession("", true);
      var ta = S.rootEl && S.rootEl.querySelector("#lxComposerTa");
      if (ta) ta.focus();
    }

    return {
      mount: mount,
      setMode: setMode,
      setCenterView: setCenterView,
      refresh: refreshCore,
      getState: function () { return S; },
      // HUD bridge (lunax-hud-home.js)
      getGraph: function () { return S.mindGraph || null; },
      onGraph: onGraph,
      openPage: openPage,
      selectSession: function (sessionId) { return selectSession(sessionId, true); },
      decide: function (approvalId, decision) { return handleDecideApproval(approvalId, decision, ""); },
      newSession: newSession,
    };
  }

  var appInstance = createWorkspaceApp();

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { appInstance.mount(); });
    } else {
      appInstance.mount();
    }
  }

  return {
    API_BASE: API_BASE,
    API_ENDPOINTS: API_ENDPOINTS,
    LEGACY_STORAGE_MAP: LEGACY_STORAGE_MAP,
    escHtml: escHtml,
    statusMeta: statusMeta,
    statusLabelTr: statusLabelTr,
    permissionModeLabelTr: permissionModeLabelTr,
    buildModelOptions: buildModelOptions,
    CUSTOM_MODEL_VALUE: CUSTOM_MODEL_VALUE,
    migrateLegacyStorage: migrateLegacyStorage,
    buildProviderBadge: buildProviderBadge,
    formatUnifiedDiff: formatUnifiedDiff,
    renderApprovalSummary: renderApprovalSummary,
    formatRealUsage: formatRealUsage,
    renderMarkdownSafe: renderMarkdownSafe,
    handleServiceWorkerMessage: handleServiceWorkerMessage,
    normalizeEvent: normalizeEvent,
    normalizeCenterView: normalizeCenterView,
    createGraphBus: createGraphBus,
    app: appInstance,
  };
});
