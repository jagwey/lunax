/* Lunax workspace: turn checkpoints (T3 Code style revert). Pure render and data helpers;
 * lunax-workspace.js owns state, fetches and click handling. The server snapshots the
 * session worktree before every agent turn; these helpers draw the per-turn actions, the
 * restore confirm text and the inline "changes of this turn" diff. Every label goes through
 * the `t(key, fallback)` callback the caller passes in. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LunaxWsCheckpoints = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CONFIRM_MAX_FILES = 8;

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

  function eventKind(ev) {
    if (!ev) return "";
    var raw = ev.raw && typeof ev.raw === "object" ? ev.raw : ev;
    return String(raw.kind || raw.type || ev.type || "").toLowerCase();
  }

  function eventData(ev) {
    var raw = ev && ev.raw && typeof ev.raw === "object" ? ev.raw : ev;
    return raw && raw.data && typeof raw.data === "object" ? raw.data : {};
  }

  /* Turn index stamped on a user_message event by the server (1-based), or 0. */
  function turnOf(ev) {
    var n = Number(eventData(ev).turn);
    return Number.isInteger(n) && n > 0 ? n : 0;
  }

  /* Turns undone by a later checkpoint_restored event: a restore to turn N reverts every
   * user turn >= N that came before it in the timeline. */
  function revertedTurns(events) {
    var out = {};
    var list = Array.isArray(events) ? events : [];
    var seen = [];
    for (var i = 0; i < list.length; i++) {
      var kind = eventKind(list[i]);
      if (kind === "user_message") {
        var turn = turnOf(list[i]);
        if (turn) seen.push(turn);
      } else if (kind === "checkpoint_restored") {
        var from = Number(eventData(list[i]).turn) || 0;
        if (!from) continue;
        for (var j = 0; j < seen.length; j++) {
          if (seen[j] >= from) out[seen[j]] = true;
        }
      }
    }
    return out;
  }

  /* {turn: true} for every checkpoint the server still holds. */
  function availableTurns(listing) {
    var out = {};
    var items = listing && Array.isArray(listing.checkpoints) ? listing.checkpoints : [];
    for (var i = 0; i < items.length; i++) {
      var n = Number(items[i] && items[i].turn);
      if (Number.isInteger(n) && n > 0) out[n] = true;
    }
    return out;
  }

  /* Actions under a user turn. ctx: {available, reverted, running, busy, diffOpen}.
   * Buttons only render when the action can actually run (no dead buttons). */
  function renderTurnActions(turn, ctx, t) {
    var c = ctx || {};
    if (!turn) return "";
    if (c.reverted) {
      return '<div class="lx-cp-acts"><span class="lx-cp-badge">' +
        esc(tr(t, "lxws.cp.reverted", "Geri alındı")) + "</span></div>";
    }
    if (!c.available) return "";
    var id = esc(String(turn));
    var dis = c.busy ? " disabled" : "";
    var parts = ['<div class="lx-cp-acts">'];
    parts.push(
      '<button type="button" class="lx-mini-btn" data-lx-act="checkpoint-diff" data-lx-turn="' + id + '"' + dis +
        ' aria-expanded="' + (c.diffOpen ? "true" : "false") + '" title="' + esc(tr(t, "lxws.cp.diff_title", "Bu turda dosyalarda ne değişti")) + '">' +
        esc(c.diffOpen ? tr(t, "lxws.cp.diff_hide", "Değişiklikleri gizle") : tr(t, "lxws.cp.diff", "Bu turun değişiklikleri")) +
      "</button>"
    );
    if (!c.running) {
      parts.push(
        '<button type="button" class="lx-mini-btn danger" data-lx-act="checkpoint-restore" data-lx-turn="' + id + '"' + dis +
          ' title="' + esc(tr(t, "lxws.cp.restore_title", "Dosyaları bu tur başlamadan önceki hâline döndür")) + '">' +
          esc(tr(t, "lxws.cp.restore", "Bu turdan önceye dön")) +
        "</button>"
      );
    }
    parts.push("</div>");
    return parts.join("");
  }

  function statusLabel(status, t) {
    // Preview diffs the current files against the checkpoint: "added" exists only in the
    // checkpoint (comes back), "deleted" exists only now (gets removed).
    if (status === "added") return tr(t, "lxws.cp.st_added", "geri gelecek");
    if (status === "deleted") return tr(t, "lxws.cp.st_deleted", "silinecek");
    return tr(t, "lxws.cp.st_modified", "eski hâline dönecek");
  }

  /* Plain-text confirm built from the preview: files that change when reverting. */
  function formatConfirm(turn, preview, t) {
    var p = preview || {};
    var files = Array.isArray(p.files) ? p.files : [];
    var count = Number(p.file_count) || files.length;
    var lines = [fill(tr(t, "lxws.cp.confirm_q", "Tur {turn} başlamadan önceki hâle dönülsün mü?"), { turn: turn })];
    if (!count) {
      lines.push(tr(t, "lxws.cp.confirm_none", "Dosyalarda fark yok."));
    } else {
      lines.push(fill(tr(t, "lxws.cp.confirm_stat", "{n} dosya, +{a} -{r} satır"), {
        n: count, a: Number(p.added) || 0, r: Number(p.removed) || 0,
      }));
      for (var i = 0; i < files.length && i < CONFIRM_MAX_FILES; i++) {
        lines.push("- " + String(files[i].path || "") + " (" + statusLabel(files[i].status, t) + ")");
      }
      if (count > CONFIRM_MAX_FILES) {
        lines.push(fill(tr(t, "lxws.cp.confirm_more", "... ve {n} dosya daha"), { n: count - CONFIRM_MAX_FILES }));
      }
    }
    lines.push("");
    lines.push(tr(t, "lxws.cp.confirm_note", "Yok sayılan dosyalara (node_modules, .env) dokunulmaz. Sohbet geçmişi silinmez; sonraki turlar geri alındı olarak işaretlenir."));
    return lines.join("\n");
  }

  /* Inline diff under a turn. diffHtml is the workspace's own unified diff renderer. */
  function renderDiffPanel(state, diffHtml, t) {
    var s = state || {};
    var body;
    if (s.loading) body = '<div class="lx-empty">' + esc(tr(t, "lxws.cp.loading", "Yükleniyor...")) + "</div>";
    else if (s.error) body = '<div class="lx-empty">' + esc(s.error) + "</div>";
    else if (!s.diff) body = '<div class="lx-empty">' + esc(tr(t, "lxws.cp.no_changes", "Bu turda dosya değişmedi.")) + "</div>";
    else body = typeof diffHtml === "function" ? diffHtml(s.diff) : "<pre>" + esc(s.diff) + "</pre>";
    var stat = s.file_count ? fill(tr(t, "lxws.cp.confirm_stat", "{n} dosya, +{a} -{r} satır"), {
      n: s.file_count, a: Number(s.added) || 0, r: Number(s.removed) || 0,
    }) : "";
    return (
      '<div class="lx-cp-diff">' +
        (stat ? '<div class="lx-cp-diff-head">' + esc(stat) + (s.truncated ? " " + esc(tr(t, "lxws.cp.truncated", "(kısaltıldı)")) : "") + "</div>" : "") +
        body +
      "</div>"
    );
  }

  return {
    CONFIRM_MAX_FILES: CONFIRM_MAX_FILES,
    turnOf: turnOf,
    revertedTurns: revertedTurns,
    availableTurns: availableTurns,
    renderTurnActions: renderTurnActions,
    formatConfirm: formatConfirm,
    renderDiffPanel: renderDiffPanel,
  };
});
