/* Lunax workspace: tool approval cards for "Güvenli" sessions (T3 Code style).
 * Pure render and data helpers; lunax-workspace.js owns state, fetches and click handling.
 * A Claude Code turn parks on each tool call that needs permission; the server stores it as
 * a `tool_permission` approval and these helpers draw the card: tool name, command or path,
 * a short preview, and the three answers (approve, deny, always allow this kind in this
 * session). Every agent string goes through esc(): nothing from the agent reaches innerHTML
 * unescaped. Every label goes through the `t(key, fallback)` callback the caller passes in. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LunaxWsApprovals = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var INTERACTIVE_KINDS = { tool_permission: true, acp_permission: true };
  var PREVIEW_MAX_LINES = 40;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function tr(t, key, fallback) {
    return typeof t === "function" ? t(key, fallback) : fallback;
  }

  function fill(text, vars) {
    return String(text).replace(/\{(\w+)\}/g, function (m, k) {
      return vars && vars[k] != null ? String(vars[k]) : m;
    });
  }

  function isToolApproval(ap) {
    return !!(ap && INTERACTIVE_KINDS[String(ap.kind || "").toLowerCase()]);
  }

  function toolInfo(ap) {
    var tool = ap && ap.tool && typeof ap.tool === "object" ? ap.tool : {};
    return {
      name: String(tool.tool_name || ""),
      scope: String(tool.scope || ""),
      previewKind: String(tool.preview_kind || "text"),
    };
  }

  /* Human name of an "always allow" bucket. */
  function scopeLabel(scope, t) {
    var s = String(scope || "");
    if (s === "command") return tr(t, "lxws.appr.scope_command", "komutlar");
    if (s === "edit") return tr(t, "lxws.appr.scope_edit", "dosya düzenlemeleri");
    if (s === "web") return tr(t, "lxws.appr.scope_web", "web erişimi");
    if (s.indexOf("mcp:") === 0) return fill(tr(t, "lxws.appr.scope_mcp", "MCP {name}"), { name: s.slice(4).replace("__", " / ") });
    if (s.indexOf("tool:") === 0) return s.slice(5);
    return s;
  }

  function clipLines(text, max) {
    var lines = String(text || "").split("\n");
    if (lines.length <= max) return { text: lines.join("\n"), more: 0 };
    return { text: lines.slice(0, max).join("\n"), more: lines.length - max };
  }

  /* Preview block. A diff is coloured line by line; everything else is a plain <pre>. */
  function renderPreview(ap, t) {
    var raw = String((ap && ap.diff_preview) || "");
    if (!raw) return "";
    var info = toolInfo(ap);
    var clip = clipLines(raw, PREVIEW_MAX_LINES);
    var body;
    if (info.previewKind === "diff") {
      body = clip.text.split("\n").map(function (ln) {
        var cls = "ctx";
        if (ln.indexOf("+++") === 0 || ln.indexOf("---") === 0) cls = "file";
        else if (ln.indexOf("@@") === 0) cls = "hunk";
        else if (ln.charAt(0) === "+") cls = "add";
        else if (ln.charAt(0) === "-") cls = "del";
        return '<span class="lx-appr-ln ' + cls + '">' + esc(ln) + "</span>";
      }).join("\n");
    } else {
      body = esc(clip.text);
    }
    var more = clip.more
      ? '<div class="lx-appr-more">' + esc(fill(tr(t, "lxws.appr.more_lines", "+{n} satır daha"), { n: clip.more })) + "</div>"
      : "";
    return '<pre class="lx-appr-preview ' + esc(info.previewKind) + '">' + body + "</pre>" + more;
  }

  /* Full card for a pending tool approval. `opts.compact` drops the note field (modal list). */
  function renderCard(ap, t, opts) {
    var o = opts || {};
    var a = ap && typeof ap === "object" ? ap : {};
    var id = esc(a.id || "");
    var info = toolInfo(a);
    var risk = String(a.risk_level || "medium").toLowerCase();
    var riskLabel = risk === "high" || risk === "critical"
      ? tr(t, "lxws.appr.risk_high", "Yüksek risk")
      : (risk === "low" ? tr(t, "lxws.appr.risk_low", "Düşük risk") : tr(t, "lxws.appr.risk_medium", "Orta risk"));
    var riskTone = risk === "high" || risk === "critical" ? "crimson" : (risk === "low" ? "emerald" : "amber");
    var toolName = info.name || String(a.kind || "");
    var always = info.scope
      ? '<button type="button" class="lx-btn lx-appr-always' + (o.compact ? " lx-btn-xs" : "") + '" data-lx-decide="approve_always" data-lx-approval-id="' + id + '" title="' +
          esc(tr(t, "lxws.appr.always_hint", "Yalnız bu oturumda geçerli. Oturum silinince veya sunucu yeniden başlayınca biter.")) + '">' +
          esc(fill(tr(t, "lxws.appr.always", "Bu oturumda hep onayla ({scope})"), { scope: scopeLabel(info.scope, t) })) +
        "</button>"
      : "";
    var xs = o.compact ? " lx-btn-xs" : "";
    return (
      '<div class="lx-approval-card lx-appr-tool" data-lx-approval-card="' + id + '">' +
        '<div class="lx-approval-head">' +
          '<div class="lx-approval-title">' +
            "<span>" + esc(tr(t, "lxws.appr.title", "Araç izni")) + "</span>" +
            '<span class="lx-appr-tool-name">' + esc(toolName) + "</span>" +
          "</div>" +
          '<span class="lx-pill ' + riskTone + '">' + esc(riskLabel) + "</span>" +
        "</div>" +
        (a.target ? '<div class="lx-appr-target"><code>' + esc(a.target) + "</code></div>" : "") +
        renderPreview(a, t) +
        '<div class="lx-appr-timeout">' + esc(tr(t, "lxws.appr.timeout_note", "10 dakika içinde karar verilmezse reddedilir.")) + "</div>" +
        '<div class="lx-approval-actions">' +
          (o.compact ? "" : '<input class="lx-input" data-lx-approval-note="' + id + '" placeholder="' + esc(tr(t, "lxws.appr.note", "Karar notu (isteğe bağlı)")) + '">') +
          '<button type="button" class="lx-btn lx-btn-emerald' + xs + '" data-lx-decide="approve" data-lx-approval-id="' + id + '">' + esc(tr(t, "lxws.appr.approve", "Onayla")) + "</button>" +
          '<button type="button" class="lx-btn lx-btn-crimson' + xs + '" data-lx-decide="deny" data-lx-approval-id="' + id + '">' + esc(tr(t, "lxws.appr.deny", "Reddet")) + "</button>" +
          always +
        "</div>" +
      "</div>"
    );
  }

  /* { session_id: pending count } for the session list badge. */
  function pendingBySession(list) {
    var out = {};
    (Array.isArray(list) ? list : []).forEach(function (ap) {
      if (!ap || String(ap.status || "pending").toLowerCase() !== "pending" || !ap.session_id) return;
      out[ap.session_id] = (out[ap.session_id] || 0) + 1;
    });
    return out;
  }

  function renderBadge(count, t) {
    var n = Number(count) || 0;
    if (n <= 0) return "";
    var label = fill(tr(t, "lxws.appr.badge", "{n} onay bekliyor"), { n: n });
    return '<span class="lx-appr-badge" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + esc(n) + "</span>";
  }

  /* Request body for POST /approvals/{id}/decide. */
  function decidePayload(decision, note) {
    var d = String(decision || "");
    if (d === "approve_always") return { decision: "approve", remember: true, note: note || "" };
    return { decision: d === "approve" ? "approve" : "deny", note: note || "" };
  }

  function decisionToast(decision, t) {
    if (decision === "approve_always") return { text: tr(t, "lxws.appr.toast_always", "Onaylandı. Bu türü bu oturumda bir daha sormayacak."), tone: "ok" };
    if (decision === "approve") return { text: tr(t, "lxws.appr.toast_approve", "İşlem onaylandı."), tone: "ok" };
    return { text: tr(t, "lxws.appr.toast_deny", "İşlem reddedildi."), tone: "warn" };
  }

  return {
    esc: esc,
    isToolApproval: isToolApproval,
    toolInfo: toolInfo,
    scopeLabel: scopeLabel,
    renderPreview: renderPreview,
    renderCard: renderCard,
    pendingBySession: pendingBySession,
    renderBadge: renderBadge,
    decidePayload: decidePayload,
    decisionToast: decisionToast,
  };
});
