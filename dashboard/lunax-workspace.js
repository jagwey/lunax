/* ==========================================================================
   Lunax Workspace — Multi-Agent Orchestration & Coding Desktop Web UI
   Binds exclusively to /api/lunax/workspace/* with ZERO fake data.
   Preserves all classic Lunax modules (Second Brain, Voice, Mascot, Hand Control).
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
    supervised: "Gözetimli",
    plan: "Plan / Salt Okunur",
    auto_edit: "Otomatik Düzenleme",
  };

  var APPROVAL_KIND_LABELS = {
    git_merge: "Git Birleştirme",
    shell_command: "Kabuk Komutu",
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
      (summary ? '<div style="font-size:12.6px;color:var(--lx-text-2)">' + escHtml(summary) + "</div>" : "") +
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
     Interactive Lunax Workspace Controller (Browser Runtime)
     ------------------------------------------------------------------------ */

  var ICONS = {
    logo: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M16.8 15.2A7 7 0 0 1 8.8 7.2a7 7 0 1 0 8 8Z" fill="url(#lxGrad)" stroke="#93c5fd" stroke-width="1.4"/>' +
      '<ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-24 12 12)" stroke="#38bdf8" stroke-opacity="0.72" stroke-width="1.25"/>' +
      '<circle cx="19.3" cy="8.7" r="1.6" fill="#7c9cff"/>' +
      '<defs><linearGradient id="lxGrad" x1="5" y1="5" x2="18" y2="18" gradientUnits="userSpaceOnUse"><stop stop-color="#7c9cff"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs>' +
      "</svg>",
    panelLeft: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/></svg>',
    panelRight: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>',
    layers: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>',
    stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><rect x="9" y="9" width="6" height="6" fill="currentColor"/></svg>',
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

  function createWorkspaceApp() {
    var S = {
      mode: "workspace", // "workspace" | "classic"
      leftCollapsed: false,
      rightCollapsed: false,
      rightTab: "files", // files | git | terminal | tests | info | system
      health: null,
      offlineError: "",
      projects: [],
      selectedProjectId: "",
      providers: [],
      sessions: [],
      selectedSessionId: "",
      sessionDetail: null,
      events: [],
      lastSeq: 0,
      sessionApprovals: [],
      pendingApprovals: [],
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
      // Composer state
      composerProvider: "",
      composerModel: "",
      useWorktree: true,
      permissionMode: "supervised",
      composerText: "",
      sending: false,
      // UI popups / forms
      showAddProject: false,
      addProjectPath: "",
      addProjectName: "",
      addProjectProvider: "",
      modal: null, // { type: "provider"|"project_settings"|"coordinator"|"approvals", data: ... }
      coordinatorPlans: [],
      coordinatorInstruction: "",
      coordinatorProviders: [],
      coordinatorPlan: null,
      coordinatorBusy: false,
      // Internals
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
      if (!headers["X-Lunax-Token"] && !headers["X-Rei-Token"] && !headers["Authorization"]) {
        try {
          var tok = (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("lunax_token") || sessionStorage.getItem("rei_token")))
            || lsGet("lunax_token", "")
            || lsGet("rei_token", "");
          if (tok) headers["X-Lunax-Token"] = tok;
        } catch (e) {}
      }
      if (init.body && typeof init.body === "object" && !(init.body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(init.body);
      }
      init.headers = headers;
      var res = await fetch(path, init);
      var data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok) {
        var detail = (data && (data.detail || data.error || data.message)) || ("HTTP " + res.status);
        var err = new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
        err.status = res.status;
        err.data = data;
        throw err;
      }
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

    /* ---------------- Mode Switching ---------------- */

    function setMode(nextMode, target) {
      S.mode = nextMode === "classic" ? "classic" : "workspace";
      lsSet("lunax.workspace.mode", S.mode);
      if (typeof document !== "undefined" && document.body) {
        document.body.classList.toggle("lunax-ws-active", S.mode === "workspace");
      }
      if (S.mode === "classic" && target) {
        if (target === "brain") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("home"); } catch (e) {}
        } else if (target === "mascot") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("pet"); } catch (e) {}
          var camBtn = document.querySelector('.rei-nav-btn[data-rei-panel="camera"]');
          if (camBtn) camBtn.click();
        } else if (target === "settings") {
          try { if (window.Alpine && Alpine.store("nav")) Alpine.store("nav").go("settings"); } catch (e) {}
        }
      }
      if (S.mode === "workspace") {
        refreshCore();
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
      toast("İlgili modül paneli henüz yüklenmedi.", "warn");
    }

    /* ---------------- Data Loading ---------------- */

    async function loadHealth() {
      try {
        S.health = await apiFetch(API_ENDPOINTS.health);
        S.offlineError = "";
      } catch (e) {
        S.health = null;
        S.offlineError = "Lunax Çalışma Alanı servisine ulaşılamıyor (" + (e.message || "bağlantı hatası") + ").";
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
      if (!S.selectedSessionId) { S.diffInfo = null; return; }
      try {
        S.diffInfo = await apiFetch(API_ENDPOINTS.sessions + "/" + encodeURIComponent(S.selectedSessionId) + "/diff");
      } catch (e) {
        S.diffInfo = null;
      }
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
        var tok = "";
        try { tok = sessionStorage.getItem("lunax_token") || sessionStorage.getItem("rei_token") || ""; } catch (e) {}
        var headers = tok ? { "X-Rei-Token": tok } : {};
        var r = await fetch("/rei/devices", { headers: headers, cache: "no-store" });
        if (r.ok) {
          var j = await r.json();
          var list = Array.isArray(j.devices) ? j.devices : [];
          S.devicesCount = list.filter(function (d) { return d && d.connected; }).length;
        }
      } catch (e) {}
    }

    async function selectProject(projectId) {
      if (!projectId) return;
      S.selectedProjectId = projectId;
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

    async function selectSession(sessionId) {
      if (!sessionId) {
        closeStream();
        S.selectedSessionId = "";
        S.sessionDetail = null;
        S.events = [];
        S.lastSeq = 0;
        S.sessionApprovals = [];
        S.diffInfo = null;
        render();
        return;
      }
      closeStream();
      S.selectedSessionId = sessionId;
      S.events = [];
      S.lastSeq = 0;
      S.sessionApprovals = [];
      S.diffInfo = null;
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
        if (S.rightTab === "git") loadSessionDiff().then(render);
      } catch (e) {
        toast("Oturum yüklenemedi: " + e.message, "error");
      }
      render();
      scrollTimelineToBottom();
    }

    /* ---------------- SSE Streaming + Auto-Reconnect + Polling Fallback ---------------- */

    function closeStream() {
      if (S.sse) {
        try { S.sse.close(); } catch (e) {}
        S.sse = null;
      }
      S.sseSessionId = "";
      if (S.sseRetryTimer) { clearTimeout(S.sseRetryTimer); S.sseRetryTimer = null; }
      if (S.pollEventsTimer) { clearInterval(S.pollEventsTimer); S.pollEventsTimer = null; }
    }

    function ingestEvent(raw, silent) {
      var ev = normalizeEvent(raw);
      if (!ev) return;
      if (ev.seq > 0 && ev.seq <= S.lastSeq) return;
      if (ev.seq > S.lastSeq) S.lastSeq = ev.seq;

      // Coalesce streaming text deltas cleanly into previous assistant turn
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
        await Promise.all([loadSessions(), loadApprovals()]);
        if (S.rightTab === "git") await loadSessionDiff();
        render();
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
      var url = API_ENDPOINTS.sessions + "/" + encodeURIComponent(sessionId) + "/stream?since=" + encodeURIComponent(S.lastSeq);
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
      if (!prompt || S.sending) return;
      if (!S.selectedProjectId) {
        toast("Önce sol panelden bir proje seçin veya ekleyin.", "warn");
        return;
      }
      S.sending = true;
      render();
      try {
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
              permission_mode: S.permissionMode || "supervised",
            },
          });
          S.composerText = "";
          await loadSessions();
          if (res.session && res.session.id) {
            await selectSession(res.session.id);
          }
        } else {
          await apiFetch(API_ENDPOINTS.sessions + "/" + encodeURIComponent(S.selectedSessionId) + "/message", {
            method: "POST",
            body: {
              prompt: prompt,
              model: S.composerModel || undefined,
              permission_mode: S.permissionMode || "supervised",
            },
          });
          S.composerText = "";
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
      if (!S.selectedSessionId) return;
      try {
        var res = await apiFetch(
          API_ENDPOINTS.sessions + "/" + encodeURIComponent(S.selectedSessionId) + "/merge-request",
          { method: "POST", body: {} }
        );
        toast("Birleştirme onayı oluşturuldu. Onay kartından inceleyip karar verebilirsiniz.", "ok");
        await refreshActiveSessionMeta();
        if (res.conflict_check && res.conflict_check.can_merge_cleanly === false) {
          toast("Dikkat: Birleştirmede dosya çakışmaları tespit edildi.", "warn");
        }
      } catch (e) {
        toast("Birleştirme isteği oluşturulamadı: " + e.message, "error");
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

    async function handleDecideApproval(approvalId, decision, note) {
      try {
        var res = await apiFetch(API_ENDPOINTS.approvals + "/" + encodeURIComponent(approvalId) + "/decide", {
          method: "POST",
          body: { decision: decision, note: note || "" },
        });
        toast(decision === "approve" ? "İşlem onaylandı." : "İşlem reddedildi.", decision === "approve" ? "ok" : "warn");
        await Promise.all([loadApprovals(), refreshActiveSessionMeta(), loadProjectGit()]);
        if (res.result && res.result.error) {
          toast("Uygulama hatası: " + res.result.error, "error");
        }
        render();
      } catch (e) {
        toast("Onay kararı işlenemedi: " + e.message, "error");
      }
    }

    async function handleEstop() {
      try {
        var res = await apiFetch(API_ENDPOINTS.estop, { method: "POST", body: {} });
        var cs = typeof res.cancelled_sessions === "number" ? res.cancelled_sessions : 0;
        var cr = typeof res.cancelled_runs === "number" ? res.cancelled_runs : 0;
        toast("ACİL DURDUR uygulandı: " + cs + " oturum, " + cr + " komut durduruldu.", "warn");
      } catch (e) {
        // Fallback to global /lunax/estop or /rei/estop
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
        await loadTerminalRuns();
        render();
      } catch (e) {
        toast("Komut başlatılamadı: " + e.message, "error");
      }
    }

    async function handleCancelRun(runId) {
      try {
        await apiFetch(API_ENDPOINTS.terminalRuns + "/" + encodeURIComponent(runId) + "/cancel", { method: "POST" });
        toast("Komut iptal edildi.", "warn");
        await loadTerminalRuns();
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
        await loadCoordinatorPlans();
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
        toast("Koordinatör planı başlatıldı.", "ok");
        await Promise.all([loadCoordinatorPlans(), loadSessions()]);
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
          render();
        }, 2000);
      } else if (!hasActive && S.termTimer) {
        clearInterval(S.termTimer);
        S.termTimer = null;
      }
    }

    function syncSystemPolling() {
      var need = S.mode === "workspace" && !S.rightCollapsed && S.rightTab === "system";
      if (need && !S.sysTimer) {
        loadSystemInfo().then(render);
        S.sysTimer = setInterval(function () {
          if (document.visibilityState === "hidden") return;
          loadSystemInfo().then(render);
        }, 5000);
      } else if (!need && S.sysTimer) {
        clearInterval(S.sysTimer);
        S.sysTimer = null;
      }
    }

    async function refreshCore() {
      await Promise.all([loadHealth(), loadProjects(), loadProviders(false), loadApprovals(), loadDevicesQuickCount()]);
      if (S.selectedProjectId) {
        await Promise.all([loadSessions(), loadProjectDetails()]);
        if (S.selectedSessionId) {
          await refreshActiveSessionMeta();
        } else if (S.sessions.length) {
          await selectSession(S.sessions[0].id);
        }
      }
      syncSystemPolling();
      render();
    }

    /* ---------------- Rendering ---------------- */

    function renderTopBar() {
      var pendingCount = S.pendingApprovals.length;
      var online = !!(S.health && S.health.ok);
      return (
        '<header class="lx-topbar">' +
          '<div class="lx-topbar-left">' +
            '<button type="button" class="lx-icon-btn' + (S.leftCollapsed ? "" : " active") + '" data-lx-act="toggle-left" title="Sol paneli aç/kapat (Ctrl+B)">' + ICONS.panelLeft + "</button>" +
            '<div class="lx-brand">' +
              '<span class="lx-logo">' + ICONS.logo + "</span>" +
              '<span class="lx-brand-name">Lunax</span>' +
              '<span class="lx-brand-badge">Çalışma Alanı</span>' +
            "</div>" +
          "</div>" +
          '<nav class="lx-topbar-center lx-mode-pills" aria-label="Lunax mod seçici">' +
            '<button type="button" class="lx-mode-pill active" data-lx-mode="workspace">Çalışma Alanı</button>' +
            '<button type="button" class="lx-mode-pill" data-lx-mode="brain">Asistan &amp; Beyin</button>' +
            '<button type="button" class="lx-mode-pill" data-lx-mode="mascot">Maskot &amp; El Kontrolü</button>' +
            '<button type="button" class="lx-mode-pill" data-lx-mode="devices">Cihazlar' + (S.devicesCount ? " (" + S.devicesCount + ")" : "") + "</button>" +
          "</nav>" +
          '<div class="lx-topbar-right">' +
            '<span class="lx-conn-pill" title="' + escHtml(S.offlineError || (online ? ("Lunax " + (S.health.version || "")) : "Bağlantı kontrol ediliyor")) + '">' +
              '<span class="lx-dot ' + (online ? "emerald" : (S.offlineError ? "crimson" : "amber")) + '"></span>' +
              "<span>" + (online ? "Canlı" : (S.offlineError ? "Çevrimdışı" : "Bağlanıyor")) + "</span>" +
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

    function renderLeftPanel() {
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
          var active = p.id === S.selectedProjectId;
          var branch = p.is_git_repo ? (p.git_branch || "HEAD") : "Git yok";
          return (
            '<div class="lx-proj-item' + (active ? " active" : "") + '" data-lx-project="' + escHtml(p.id) + '" title="' + escHtml(p.path || "") + '">' +
              '<div class="lx-proj-main">' +
                '<div class="lx-proj-name">' + escHtml(p.name || p.path || p.id) + "</div>" +
                '<div class="lx-proj-sub">' +
                  '<span class="lx-branch-chip' + (p.git_dirty ? " dirty" : "") + '">' + ICONS.git + " " + escHtml(branch) + (p.git_dirty ? " *" : "") + "</span>" +
                  (p.active_agents > 0 ? '<span class="lx-pill cyan">' + p.active_agents + " aktif</span>" : "") +
                "</div>" +
              "</div>" +
              '<div class="lx-proj-tools">' +
                '<button type="button" class="lx-tiny-icon" data-lx-proj-settings="' + escHtml(p.id) + '" title="Proje ayarları">' + ICONS.settings + "</button>" +
                '<button type="button" class="lx-tiny-icon danger" data-lx-proj-del="' + escHtml(p.id) + '" title="Projeyi kaldır">' + ICONS.trash + "</button>" +
              "</div>" +
            "</div>"
          );
        }).join("") + "</div>";
      }

      var provHtml = !S.providers.length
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
          }).join("") + "</div>";

      var sessHtml = !S.sessions.length
        ? '<div class="lx-empty">' + (S.selectedProjectId ? "Bu projede henüz ajan oturumu yok." : "Oturumları görmek için bir proje seçin.") + "</div>"
        : '<div class="lx-row-list">' + S.sessions.map(function (s) {
            var sm = statusMeta(s.status);
            var active = s.id === S.selectedSessionId;
            return (
              '<div class="lx-session-item' + (active ? " active" : "") + '" data-lx-session="' + escHtml(s.id) + '">' +
                '<div class="lx-session-top">' +
                  '<span class="lx-session-title">' + escHtml(s.title || "İsimsiz görev") + "</span>" +
                  '<span class="lx-pill ' + sm.tone + '">' +
                    (sm.active ? '<span class="lx-dot ' + sm.tone + ' pulse"></span>' : "") +
                    escHtml(sm.label) +
                  "</span>" +
                "</div>" +
                '<div class="lx-session-meta">' +
                  "<span>" + escHtml(s.provider_id || "") + (s.model ? " · " + escHtml(s.model) : "") + "</span>" +
                  (s.worktree_branch ? '<span class="lx-branch-chip">' + escHtml(s.worktree_branch) + "</span>" : "") +
                "</div>" +
              "</div>"
            );
          }).join("") + "</div>";

      return (
        '<aside class="lx-left">' +
          '<div class="lx-left-actions">' +
            '<button type="button" class="lx-btn lx-btn-primary" data-lx-act="new-task">' + ICONS.plus + " Yeni Görev</button>" +
            '<button type="button" class="lx-btn lx-btn-violet" data-lx-act="open-coordinator">' + ICONS.layers + " Koordinatör</button>" +
          "</div>" +
          '<div class="lx-left-scroll">' +
            "<section>" +
              '<div class="lx-sec-head">' +
                '<span class="lx-sec-title">Projeler (' + S.projects.length + ")</span>" +
                '<button type="button" class="lx-mini-link" data-lx-act="toggle-add-project">+ Proje Ekle</button>' +
              "</div>" +
              projHtml +
            "</section>" +
            "<section>" +
              '<div class="lx-sec-head">' +
                '<span class="lx-sec-title">Sağlayıcılar &amp; Ajanlar</span>' +
                '<button type="button" class="lx-mini-link" data-lx-act="refresh-providers" title="Sağlayıcı durumlarını yeniden tara">' + ICONS.refresh + " Yenile</button>" +
              "</div>" +
              provHtml +
            "</section>" +
            "<section>" +
              '<div class="lx-sec-head">' +
                '<span class="lx-sec-title">Aktif Ajanlar &amp; Oturumlar (' + S.sessions.length + ")</span>" +
              "</div>" +
              sessHtml +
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

    function renderTimelineInner() {
      var session = getSelectedSession();
      if (!session) {
        var proj = getSelectedProject();
        return (
          '<div class="lx-welcome">' +
            '<div class="lx-welcome-logo">' + ICONS.logo + "</div>" +
            "<h2>Lunax Çoklu Ajan Çalışma Alanı</h2>" +
            "<p>" + (proj
              ? ("Aktif proje: <strong>" + escHtml(proj.name || proj.path) + "</strong>. Aşağıdan yeni bir ajan görevi başlatın veya Çoklu Ajan Koordinatörü ile paralel görev planı oluşturun.")
              : "Başlamak için sol panelden bir proje klasörü ekleyin. Her ajan izole Git worktree dalında güvenle çalışır ve birleştirme işlemleri onayınız olmadan yapılmaz.") +
            "</p>" +
            '<div class="lx-welcome-grid">' +
              '<div class="lx-welcome-card" data-lx-act="focus-composer">' +
                "<b>Tekil Ajan Oturumu</b>" +
                "<span>Kurulu sağlayıcı ve model seçip izole worktree üzerinde canlı akışla görev çalıştırın.</span>" +
              "</div>" +
              '<div class="lx-welcome-card" data-lx-act="open-coordinator">' +
                "<b>Çoklu Ajan Koordinatörü</b>" +
                "<span>Tek cümleyle plan oluşturun, şeffaf adım listesini onaylayın ve paralel ajanları başlatın.</span>" +
              "</div>" +
            "</div>" +
          "</div>"
        );
      }

      var parts = [];
      // Pending approvals for this session first
      var sessionPending = S.sessionApprovals.filter(function (a) { return String(a.status || "").toLowerCase() === "pending"; });
      for (var i = 0; i < sessionPending.length; i++) {
        var ap = sessionPending[i];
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

      // Real error banner if session.last_error is present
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

      for (var j = 0; j < S.events.length; j++) {
        var ev = S.events[j];
        var timeStr = formatTimeShort(ev.ts);
        if (ev.type === "user" || ev.type === "user_message" || ev.type === "prompt" || ev.role === "user") {
          parts.push(
            '<div class="lx-msg user">' +
              '<div class="lx-msg-head"><span class="lx-msg-role">Siz</span><span>' + escHtml(timeStr) + "</span></div>" +
              '<div class="lx-msg-body">' + renderMarkdownSafe(ev.text) + "</div>" +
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

      // Real usage bar (ONLY when backend reports actual usage/duration)
      var realUsage = formatRealUsage(session.usage, session.duration_ms);
      if (realUsage) {
        parts.push('<div class="lx-usage-bar"><span>Gerçek Kullanım:</span><span>' + escHtml(realUsage) + "</span></div>");
      }

      return parts.join("");
    }

    function renderCenterPanel() {
      var session = getSelectedSession();
      var sm = session ? statusMeta(session.status) : null;
      var activeProv = getProviderById(S.composerProvider);
      var provBadge = activeProv ? buildProviderBadge(activeProv) : null;
      var models = (activeProv && Array.isArray(activeProv.models)) ? activeProv.models : [];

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
              (sm.active
                ? '<button type="button" class="lx-btn lx-btn-crimson lx-btn-xs" data-lx-act="cancel-session">Bu Ajanı Durdur</button>'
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
          "</div>"
        );

      var provOptions = S.providers.map(function (p) {
        var b = buildProviderBadge(p);
        return '<option value="' + escHtml(p.id) + '"' + (S.composerProvider === p.id ? " selected" : "") + ">" +
          escHtml(b.name) + (b.installed ? (b.ready ? "" : " (" + b.statusText + ")") : " (Kurulu değil)") +
        "</option>";
      }).join("");

      var modelOptions = models.length
        ? models.map(function (m) {
            return '<option value="' + escHtml(m) + '"' + (S.composerModel === m ? " selected" : "") + ">" + escHtml(m) + "</option>";
          }).join("")
        : '<option value="">Varsayılan model</option>';

      var warnBanner = (provBadge && !provBadge.installed)
        ? '<div class="lx-composer-warn">Seçili sağlayıcı (' + escHtml(provBadge.name) + ') bu bilgisayarda kurulu değil. Sol panelden sağlayıcıya tıklayarak kurulum yönergesini görebilirsiniz.</div>'
        : "";

      return (
        '<main class="lx-center">' +
          headerHtml +
          '<div class="lx-timeline" id="lxTimeline">' + renderTimelineInner() + "</div>" +
          '<div class="lx-composer-wrap">' +
            '<div class="lx-composer">' +
              '<div class="lx-composer-bar">' +
                '<select class="lx-select" id="lxCompProvider" aria-label="Sağlayıcı"' + (session ? " disabled" : "") + ">" + provOptions + "</select>" +
                '<select class="lx-select" id="lxCompModel" aria-label="Model">' + modelOptions + "</select>" +
                '<select class="lx-select" id="lxCompPerm" aria-label="İzin modu">' +
                  '<option value="supervised"' + (S.permissionMode === "supervised" ? " selected" : "") + ">Gözetimli</option>" +
                  '<option value="plan"' + (S.permissionMode === "plan" ? " selected" : "") + ">Plan / Salt Okunur</option>" +
                  '<option value="auto_edit"' + (S.permissionMode === "auto_edit" ? " selected" : "") + ">Otomatik Düzenleme</option>" +
                "</select>" +
                (!session
                  ? '<button type="button" class="lx-toggle-chip' + (S.useWorktree ? " on" : "") + '" data-lx-act="toggle-worktree">' + ICONS.git + " İzole Git Worktree: " + (S.useWorktree ? "Açık" : "Kapalı") + "</button>"
                  : (session.worktree_branch ? '<span class="lx-toggle-chip on">' + ICONS.git + " " + escHtml(session.worktree_branch) + "</span>" : "")) +
              "</div>" +
              '<div class="lx-composer-input-row">' +
                '<textarea class="lx-composer-ta" id="lxComposerTa" rows="2" placeholder="' +
                  escHtml(session ? "Bu ajana takip talimatı yazın... (Ctrl+Enter ile gönder)" : "Yeni ajan görevi yazın... (Ctrl+Enter ile başlat)") +
                '">' + escHtml(S.composerText) + "</textarea>" +
                '<button type="button" class="lx-btn lx-btn-primary" data-lx-act="send-prompt"' + (S.sending ? " disabled" : "") + ">" +
                  ICONS.send + "<span>" + (S.sending ? "Gönderiliyor" : "Gönder") + "</span>" +
                "</button>" +
              "</div>" +
              warnBanner +
            "</div>" +
          "</div>" +
        "</main>"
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
                    '<span class="lx-kv-k">Çakışma Kontrolü</span><span class="lx-kv-v">' +
                      '<span class="lx-pill ' + (canMerge ? "emerald" : "crimson") + '">' + (canMerge ? "Temiz birleştirilebilir" : ("Çakışma: " + conflicts.length)) + "</span>" +
                    "</span>" +
                  "</div>" +
                  ((d.files && d.files.length)
                    ? '<div class="lx-row-list">' + d.files.map(function (f) {
                        return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:11.5px;padding:3px 6px;border-radius:5px;background:rgba(11,13,18,0.45)">' +
                          '<span style="font-family:var(--lx-mono);overflow:hidden;text-overflow:ellipsis">' + escHtml(f.path) + "</span>" +
                          '<span style="flex:none"><span class="lx-diff-stat-add">+' + (f.added || 0) + '</span> <span class="lx-diff-stat-del">-' + (f.removed || 0) + "</span></span>" +
                        "</div>";
                      }).join("") + "</div>"
                    : "") +
                  parsed.html +
                  '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
                    '<button type="button" class="lx-btn lx-btn-primary lx-btn-xs" data-lx-act="merge-request"' + (!d.has_changes ? " disabled" : "") + ">Birleştirme Onayı İste</button>" +
                    (session.worktree_path ? '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="worktree-cleanup">Worktree Temizle</button>' : "") +
                  "</div>"
                )
                : '<div class="lx-empty">Diff verisi yükleniyor veya bu oturumda worktree yok.</div>') +
            "</div>";
        }
        return gitCard + diffCard;
      }

      if (S.rightTab === "terminal") {
        if (!proj) return '<div class="lx-empty">Komut çalıştırmak için bir proje seçin.</div>';
        var runs = S.terminalRuns.filter(function (r) { return !r.is_test; });
        return (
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
              '<span class="lx-kv-k">Çalışma Dizini</span><span class="lx-kv-v">' + escHtml(session.cwd || "-") + "</span>" +
              '<span class="lx-kv-k">Worktree Yolu</span><span class="lx-kv-v">' + escHtml(session.worktree_path || "Kullanılmıyor") + "</span>" +
              '<span class="lx-kv-k">Worktree Dalı</span><span class="lx-kv-v">' + escHtml(session.worktree_branch || "-") + "</span>" +
              '<span class="lx-kv-k">Taban Dalı</span><span class="lx-kv-v">' + escHtml(session.base_branch || "-") + "</span>" +
              '<span class="lx-kv-k">Sağlayıcı Oturumu</span><span class="lx-kv-v">' + escHtml(session.provider_session_id || "-") + "</span>" +
            "</div>" +
          "</div>" +
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Gerçek Kullanım &amp; Limit Notu</span></div>' +
            '<div style="font-size:12.2px;color:var(--lx-text-2)">' + escHtml(realUsage || "Sağlayıcı bu oturum için henüz kullanım verisi bildirmedi.") + "</div>" +
            (prov && (prov.usage_info || prov.note)
              ? '<div style="font-size:11.6px;color:var(--lx-text-3)">' + escHtml(prov.usage_info || prov.note) + "</div>"
              : "") +
          "</div>" +
          '<div class="lx-card">' +
            '<div class="lx-card-head"><span>Onay Geçmişi (' + S.sessionApprovals.length + ")</span></div>" +
            histHtml +
          "</div>"
        );
      }

      // System tab
      var sys = S.systemInfo;
      if (!sys) {
        return '<div class="lx-card"><div class="lx-card-head"><span>Sistem Kaynakları</span><button type="button" class="lx-btn lx-btn-xs" data-lx-act="refresh-system">' + ICONS.refresh + " Yenile</button></div><div class=\"lx-empty\">Sistem verisi henüz alınamadı.</div></div>";
      }
      function meter(label, pct, detail) {
        var val = typeof pct === "number" && isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
        var cls = val >= 90 ? "danger" : (val >= 75 ? "warn" : "");
        return (
          '<div class="lx-meter-row">' +
            '<div class="lx-meter-head"><span>' + escHtml(label) + "</span><b>" + escHtml(detail || (val.toFixed(1) + "%")) + "</b></div>" +
            '<div class="lx-meter-track"><div class="lx-meter-fill ' + cls + '" style="width:' + val + '%"></div></div>' +
          "</div>"
        );
      }
      var gpuText = !sys.gpu ? "GPU bilgisi algılanmadı"
        : (typeof sys.gpu === "string" ? sys.gpu : (sys.gpu.name || JSON.stringify(sys.gpu)));
      return (
        '<div class="lx-card">' +
          '<div class="lx-card-head"><span>Gerçek Sistem Kaynakları</span><button type="button" class="lx-btn lx-btn-xs" data-lx-act="refresh-system">' + ICONS.refresh + "</button></div>" +
          meter("CPU Kullanımı", sys.cpu_percent, (sys.cpu_percent != null ? Number(sys.cpu_percent).toFixed(1) + "%" : "-")) +
          meter("RAM Kullanımı", sys.memory_percent,
            (sys.memory_used_gb != null && sys.memory_total_gb != null)
              ? (Number(sys.memory_used_gb).toFixed(1) + " / " + Number(sys.memory_total_gb).toFixed(1) + " GB (" + Number(sys.memory_percent || 0).toFixed(0) + "%)")
              : (sys.memory_percent != null ? Number(sys.memory_percent).toFixed(1) + "%" : "-")) +
          meter("Disk Kullanımı", sys.disk_percent, (sys.disk_percent != null ? Number(sys.disk_percent).toFixed(1) + "%" : "-")) +
          '<div class="lx-kv" style="padding-top:6px;border-top:1px solid var(--lx-border)">' +
            '<span class="lx-kv-k">GPU</span><span class="lx-kv-v">' + escHtml(gpuText) + "</span>" +
            '<span class="lx-kv-k">Aktif Ajanlar</span><span class="lx-kv-v">' + escHtml(String(sys.active_agents != null ? sys.active_agents : 0)) + "</span>" +
            '<span class="lx-kv-k">Çalışan Komut</span><span class="lx-kv-v">' + escHtml(String(sys.running_commands != null ? sys.running_commands : 0)) + "</span>" +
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
            '<span style="font-family:var(--lx-mono);font-size:11.6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(r.command || "") + "</span>" +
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
        ["files", "Dosyalar"],
        ["git", "Git & Diff"],
        ["terminal", "Terminal"],
        ["tests", "Testler"],
        ["info", "Bilgi"],
        ["system", "Sistem"],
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

    function renderModal() {
      if (!S.modal) return "";
      if (S.modal.type === "provider") {
        var p = getProviderById(S.modal.id) || S.modal.data;
        if (!p) return "";
        var b = buildProviderBadge(p);
        var hint = b.installHint || PROVIDER_INSTALL_DEFAULTS[p.id] || "Resmi CLI kurulum adımlarını izleyin.";
        return (
          '<div class="lx-modal-backdrop" data-lx-close-modal="1">' +
            '<div class="lx-modal" role="dialog" aria-modal="true">' +
              '<div class="lx-modal-head">' +
                '<h3>' + escHtml(b.name) + ' <span class="lx-pill ' + b.tone + '" style="margin-left:8px">' + escHtml(b.statusText) + "</span></h3>" +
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
                      '<div style="font-size:12.4px;color:var(--lx-text-2)">Bu sağlayıcı makinenizde kurulu görünmüyor. Lunax kurulu olmayan araçları sahte olarak çalıştırmaz. Kurmak için aşağıdaki adımı uygulayıp Yenile butonuna basın:</div>' +
                      '<pre class="lx-term-out">' + escHtml(hint) + "</pre>" +
                    "</div>"
                  )
                  : "") +
                (p.usage_info || p.note
                  ? '<div class="lx-card"><div class="lx-card-head"><span>Not &amp; Kullanım Bilgisi</span></div><div style="font-size:12.3px;color:var(--lx-text-2)">' + escHtml(p.usage_info || p.note) + "</div></div>"
                  : "") +
                ((Array.isArray(p.models) && p.models.length)
                  ? '<div class="lx-card"><div class="lx-card-head"><span>Kullanılabilir Modeller (' + p.models.length + ')</span></div><div style="display:flex;flex-wrap:wrap;gap:5px">' +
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
                '<button type="button" class="lx-btn lx-btn-emerald" data-lx-exec-plan="' + escHtml(plan.id) + '"' + (S.coordinatorBusy ? " disabled" : "") + ">Planı Onayla ve Ajanları Başlat</button>" +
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
              '<div class="lx-modal-head"><h3>Çoklu Ajan Koordinatörü</h3><button type="button" class="lx-icon-btn" data-lx-close-modal="1">×</button></div>' +
              '<div class="lx-modal-body">' +
                '<div style="font-size:12.4px;color:var(--lx-text-2)">Tek bir cümleyle görevi tarif edin. Lunax önce şeffaf bir çoklu ajan planı çıkarır; siz onaylamadan hiçbir ajan başlatılmaz.</div>' +
                '<textarea class="lx-textarea" id="lxCoordInput" rows="3" placeholder="Örn. Projedeki hataları incele, Claude\'a düzeltme yaptır, Codex\'e test ve kod kontrolü yaptır">' + escHtml(S.coordinatorInstruction) + "</textarea>" +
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

    function render() {
      if (!S.rootEl) return;
      // Preserve active input focus/selection if user is typing in composer
      var activeId = document.activeElement && document.activeElement.id;
      var selStart = (document.activeElement && typeof document.activeElement.selectionStart === "number") ? document.activeElement.selectionStart : null;
      var selEnd = (document.activeElement && typeof document.activeElement.selectionEnd === "number") ? document.activeElement.selectionEnd : null;

      var shellCls = "lx-shell" + (S.leftCollapsed ? " left-collapsed" : "") + (S.rightCollapsed ? " right-collapsed" : "");
      var bannerHtml = S.offlineError
        ? '<div class="lx-banner"><span>' + escHtml(S.offlineError) + '</span><button type="button" class="lx-btn lx-btn-xs" data-lx-act="retry-connect">Yeniden Bağlan</button></div>'
        : "";

      S.rootEl.innerHTML =
        renderTopBar() +
        bannerHtml +
        '<div class="' + shellCls + '">' +
          renderLeftPanel() +
          renderCenterPanel() +
          renderRightPanel() +
        "</div>" +
        renderModal();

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
        else if (t.id === "lxAddProjPath") S.addProjectPath = t.value;
        else if (t.id === "lxAddProjName") S.addProjectName = t.value;
        else if (t.id === "lxTreeFilter") { S.treeFilter = t.value; render(); }
        else if (t.id === "lxTermCmd") S.terminalCmd = t.value;
        else if (t.id === "lxTermCwd") S.terminalCwd = t.value;
        else if (t.id === "lxTestCmd") S.testCmd = t.value;
        else if (t.id === "lxCoordInput") S.coordinatorInstruction = t.value;
      });

      S.rootEl.addEventListener("change", function (e) {
        var t = e.target;
        if (!t) return;
        if (t.id === "lxCompProvider") {
          S.composerProvider = t.value;
          syncComposerModelForProvider();
          render();
        } else if (t.id === "lxCompModel") {
          S.composerModel = t.value;
        } else if (t.id === "lxCompPerm") {
          S.permissionMode = t.value;
        } else if (t.id === "lxAddProjProv") {
          S.addProjectProvider = t.value;
        }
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
        var el = e.target && e.target.closest ? e.target.closest("[data-lx-act],[data-lx-mode],[data-lx-overlay],[data-lx-project],[data-lx-proj-settings],[data-lx-proj-del],[data-lx-provider],[data-lx-session],[data-lx-tab],[data-lx-open-dir],[data-lx-open-file],[data-lx-tree-up],[data-lx-decide],[data-lx-cancel-run],[data-lx-close-modal],[data-lx-copy-code],[data-lx-copy-hint],[data-lx-save-proj-settings],[data-lx-coord-prov],[data-lx-exec-plan],[data-lx-open-plan],[data-lx-jump-session]") : null;
        if (!el) return;

        // Close modal only when clicking backdrop directly or close button
        if (el.hasAttribute("data-lx-close-modal")) {
          if (el.classList.contains("lx-modal-backdrop") && e.target !== el) return;
          S.modal = null;
          render();
          return;
        }

        var mode = el.getAttribute("data-lx-mode");
        if (mode) {
          if (mode === "workspace") setMode("workspace");
          else if (mode === "devices") openClassicOverlay("devices");
          else setMode("classic", mode);
          return;
        }

        var ov = el.getAttribute("data-lx-overlay");
        if (ov) { openClassicOverlay(ov); return; }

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
        if (projId) { selectProject(projId); return; }

        var provId = el.getAttribute("data-lx-provider");
        if (provId) { S.modal = { type: "provider", id: provId }; render(); return; }

        var sessId = el.getAttribute("data-lx-session");
        if (sessId) { selectSession(sessId); return; }

        var jumpSid = el.getAttribute("data-lx-jump-session");
        if (jumpSid) {
          S.modal = null;
          selectSession(jumpSid);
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
            toast("Klasör seçici kullanılamıyor; klasör yolunu doğrudan yazabilirsiniz.", "warn");
          }
        }
        else if (act === "refresh-providers") { loadProviders(true).then(function () { toast("Sağlayıcılar güncellendi.", "ok"); render(); }); }
        else if (act === "new-task") { selectSession(""); var ta = S.rootEl.querySelector("#lxComposerTa"); if (ta) ta.focus(); }
        else if (act === "focus-composer") { var ta2 = S.rootEl.querySelector("#lxComposerTa"); if (ta2) ta2.focus(); }
        else if (act === "open-coordinator") { S.modal = { type: "coordinator" }; loadCoordinatorPlans().then(render); render(); }
        else if (act === "open-approvals") { S.modal = { type: "approvals" }; loadApprovals().then(render); render(); }
        else if (act === "estop") { handleEstop(); }
        else if (act === "toggle-worktree") { S.useWorktree = !S.useWorktree; render(); }
        else if (act === "send-prompt") { handleSendPrompt(); }
        else if (act === "cancel-session") { handleCancelSession(S.selectedSessionId); }
        else if (act === "open-git-diff") { S.rightCollapsed = false; S.rightTab = "git"; Promise.all([loadProjectGit(), loadSessionDiff()]).then(render); render(); }
        else if (act === "refresh-tree") { loadProjectTree(S.treeSubpath).then(render); }
        else if (act === "copy-opened-file") { if (S.openedFile) copyToClipboard(S.openedFile.content || "", S.openedFile.path); }
        else if (act === "refresh-diff") { Promise.all([loadProjectGit(), loadSessionDiff()]).then(render); }
        else if (act === "merge-request") { handleMergeRequest(); }
        else if (act === "worktree-cleanup") { handleWorktreeCleanup(false); }
        else if (act === "run-terminal") { handleRunTerminal(false); }
        else if (act === "run-tests") { handleRunTerminal(true); }
        else if (act === "refresh-system") { loadSystemInfo().then(render); }
        else if (act === "coord-plan") { handleCoordinatorPlan(); }
        else if (act === "retry-connect") { refreshCore(); }
      });

      document.addEventListener("keydown", function (e) {
        if (S.mode !== "workspace") return;
        if (e.key === "Escape" && S.modal) {
          S.modal = null;
          render();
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

      // Service Worker message bridge: handles "lunax-open-inbox" (and legacy "rei-open-inbox" if push.js didn't)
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

      // Floating quick-return pill when user is in Classic Assistant / Brain mode
      S.returnBtn = document.createElement("button");
      S.returnBtn.id = "lunax-ws-return-btn";
      S.returnBtn.type = "button";
      S.returnBtn.innerHTML = ICONS.logo + "<span>Lunax Çalışma Alanı</span>";
      S.returnBtn.onclick = function () { setMode("workspace"); };
      document.body.appendChild(S.returnBtn);

      S.toastEl = document.createElement("div");
      S.toastEl.className = "lx-toast-wrap";
      document.body.appendChild(S.toastEl);

      // Respect URL ?view=classic or persisted preference (default: Workspace mode)
      var qsView = "";
      try { qsView = new URLSearchParams(window.location.search).get("view") || ""; } catch (e) {}
      var savedMode = qsView === "classic" ? "classic" : lsGet("lunax.workspace.mode", "workspace");
      S.mode = savedMode === "classic" ? "classic" : "workspace";
      document.body.classList.toggle("lunax-ws-active", S.mode === "workspace");

      bindEvents();
      render();

      if (S.mode === "workspace") {
        refreshCore();
      }

      // Lightweight live status sync while workspace is visible
      S.bgTimer = setInterval(function () {
        if (S.mode !== "workspace" || document.visibilityState === "hidden") return;
        Promise.all([loadSessions(), loadApprovals()]).then(render);
      }, 8000);

      window.addEventListener("beforeunload", closeStream);
    }

    return {
      mount: mount,
      setMode: setMode,
      refresh: refreshCore,
      getState: function () { return S; },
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
    migrateLegacyStorage: migrateLegacyStorage,
    buildProviderBadge: buildProviderBadge,
    formatUnifiedDiff: formatUnifiedDiff,
    renderApprovalSummary: renderApprovalSummary,
    formatRealUsage: formatRealUsage,
    renderMarkdownSafe: renderMarkdownSafe,
    handleServiceWorkerMessage: handleServiceWorkerMessage,
    normalizeEvent: normalizeEvent,
    app: appInstance,
  };
});
