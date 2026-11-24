/* Lunax workspace: T3 gap helpers (session menu, scripts bar, merge target, reasoning
 * effort, image attachments, worktree git actions). Pure render and data helpers only;
 * lunax-workspace.js owns state, fetches and click handling. Every label goes through the
 * `t(key, fallback)` callback the caller passes in. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LunaxWsT3 = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var EFFORT_LEVELS = ["low", "medium", "high", "max"];
  var IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
  var MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  var MAX_IMAGES = 6;
  var MAX_SCRIPTS = 20;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function tr(t, key, fallback) {
    return typeof t === "function" ? t(key, fallback) : fallback;
  }

  /* ---------------- Session card actions ---------------- */
  function renderSessionActions(sessionId, t) {
    var id = esc(sessionId);
    return (
      '<span class="lx-sess-acts">' +
        '<button type="button" class="lx-mini-btn" data-lx-act="session-rename" data-lx-sid="' + id + '" title="' +
          esc(tr(t, "lxws.t3.rename", "Yeniden adlandır")) + '" aria-label="' + esc(tr(t, "lxws.t3.rename", "Yeniden adlandır")) + '">✎</button>' +
        '<button type="button" class="lx-mini-btn danger" data-lx-act="session-delete" data-lx-sid="' + id + '" title="' +
          esc(tr(t, "lxws.t3.delete", "Sil")) + '" aria-label="' + esc(tr(t, "lxws.t3.delete", "Sil")) + '">×</button>' +
      "</span>"
    );
  }

  /* ---------------- Project scripts ---------------- */
  function projectScripts(project) {
    var list = project && project.settings && Array.isArray(project.settings.scripts) ? project.settings.scripts : [];
    return list.filter(function (s) { return s && typeof s.name === "string" && s.name && typeof s.command === "string" && s.command; });
  }

  function addScript(settings, name, command) {
    var base = Object.assign({}, settings || {});
    var cleanName = String(name || "").replace(/\s+/g, " ").trim().slice(0, 40);
    var cleanCmd = String(command || "").trim().slice(0, 2000);
    if (!cleanName || !cleanCmd) return null;
    var list = (Array.isArray(base.scripts) ? base.scripts : []).filter(function (s) {
      return s && String(s.name || "").toLowerCase() !== cleanName.toLowerCase();
    });
    list.push({ name: cleanName, command: cleanCmd });
    base.scripts = list.slice(-MAX_SCRIPTS);
    return base;
  }

  function removeScript(settings, name) {
    var base = Object.assign({}, settings || {});
    base.scripts = (Array.isArray(base.scripts) ? base.scripts : []).filter(function (s) {
      return s && s.name !== name;
    });
    return base;
  }

  function renderScriptsBar(project, t) {
    if (!project) return "";
    var scripts = projectScripts(project);
    var btns = scripts.map(function (s, i) {
      return (
        '<span class="lx-script-chip">' +
          '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="script-run" data-lx-script="' + i + '" title="' + esc(s.command) + '">▶ ' + esc(s.name) + "</button>" +
          '<button type="button" class="lx-mini-btn" data-lx-act="script-remove" data-lx-script="' + i + '" title="' +
            esc(tr(t, "lxws.t3.script_remove", "Betiği kaldır")) + '" aria-label="' + esc(tr(t, "lxws.t3.script_remove", "Betiği kaldır")) + '">×</button>' +
        "</span>"
      );
    }).join("");
    return (
      '<div class="lx-scripts-bar">' +
        '<span class="lx-scripts-label">' + esc(tr(t, "lxws.t3.scripts", "Betikler")) + "</span>" +
        btns +
        '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="script-add">+ ' + esc(tr(t, "lxws.t3.script_add", "Betik ekle")) + "</button>" +
      "</div>"
    );
  }

  /* ---------------- Merge target ---------------- */
  function pickMergeTarget(info, current, fallback) {
    var list = info && Array.isArray(info.branches) ? info.branches : [];
    if (current && list.indexOf(current) >= 0) return current;
    if (info && info.current && list.indexOf(info.current) >= 0) return info.current;
    if (fallback && list.indexOf(fallback) >= 0) return fallback;
    return list[0] || "";
  }

  function renderBranchSelect(info, selected, t) {
    var list = info && Array.isArray(info.branches) ? info.branches : [];
    if (!list.length) return "";
    var label = tr(t, "lxws.t3.merge_target", "Hedef dal");
    return (
      '<label class="lx-merge-target">' + esc(label) +
        '<select class="lx-select" id="lxMergeTarget" aria-label="' + esc(label) + '">' +
          list.map(function (b) {
            return '<option value="' + esc(b) + '"' + (b === selected ? " selected" : "") + ">" + esc(b) + "</option>";
          }).join("") +
        "</select>" +
      "</label>"
    );
  }

  /* ---------------- Reasoning effort ---------------- */
  function renderEffortSelect(provider, current, t) {
    if (!provider || !provider.supports_effort) return "";
    var names = {
      low: tr(t, "lxws.t3.effort_low", "Düşük"),
      medium: tr(t, "lxws.t3.effort_medium", "Orta"),
      high: tr(t, "lxws.t3.effort_high", "Yüksek"),
      max: tr(t, "lxws.t3.effort_max", "En yüksek"),
    };
    var label = tr(t, "lxws.t3.effort", "Düşünme");
    return (
      '<select class="lx-select" id="lxCompEffort" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
        '<option value=""' + (!current ? " selected" : "") + ">" + esc(tr(t, "lxws.t3.effort_default", "Varsayılan düşünme")) + "</option>" +
        EFFORT_LEVELS.map(function (lvl) {
          return '<option value="' + lvl + '"' + (current === lvl ? " selected" : "") + ">" + esc(label + ": " + names[lvl]) + "</option>";
        }).join("") +
      "</select>"
    );
  }

  function effortFor(provider, current) {
    return provider && provider.supports_effort && EFFORT_LEVELS.indexOf(current) >= 0 ? current : undefined;
  }

  /* ---------------- Image attachments ---------------- */
  function imageFilesFrom(list) {
    var out = [];
    if (!list) return out;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var file = item && typeof item.getAsFile === "function" ? (item.kind === "file" ? item.getAsFile() : null) : item;
      if (file && IMAGE_TYPES.indexOf(file.type) >= 0) out.push(file);
    }
    return out;
  }

  function checkImageFile(file) {
    if (!file || IMAGE_TYPES.indexOf(file.type) < 0) return "type";
    if (!file.size || file.size > MAX_IMAGE_BYTES) return "size";
    return "";
  }

  function readFileBase64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || "");
        var comma = s.indexOf(",");
        resolve(comma >= 0 ? s.slice(comma + 1) : s);
      };
      fr.onerror = function () { reject(fr.error || new Error("read failed")); };
      fr.readAsDataURL(file);
    });
  }

  function renderAttachButton(provider, t, disabled) {
    if (!provider || !provider.supports_images) return "";
    var label = tr(t, "lxws.t3.attach", "Görsel ekle");
    return (
      '<button type="button" class="lx-toggle-chip" data-lx-act="attach-pick" title="' + esc(label) + '"' +
        (disabled ? " disabled" : "") + '>🖼 ' + esc(label) + "</button>" +
      '<input type="file" id="lxAttachInput" accept="' + IMAGE_TYPES.join(",") + '" multiple hidden>'
    );
  }

  function renderAttachStrip(provider, attachments, t) {
    if (!provider || !provider.supports_images || !attachments || !attachments.length) return "";
    var rm = tr(t, "lxws.t3.attach_remove", "Görseli kaldır");
    return (
      '<div class="lx-attach-strip">' +
        attachments.map(function (a) {
          return (
            '<span class="lx-attach-thumb" title="' + esc(a.name) + '">' +
              (a.url ? '<img src="' + esc(a.url) + '" alt="' + esc(a.name) + '">' : '<span class="lx-attach-ph">…</span>') +
              '<button type="button" data-lx-act="attach-remove" data-lx-att="' + esc(a.id) + '" title="' + esc(rm) + '" aria-label="' + esc(rm) + '">×</button>' +
            "</span>"
          );
        }).join("") +
      "</div>"
    );
  }

  function attachmentIdsFor(provider, attachments) {
    if (!provider || !provider.supports_images || !attachments) return [];
    return attachments.filter(function (a) { return a && a.id; }).map(function (a) { return a.id; }).slice(0, MAX_IMAGES);
  }

  /* ---------------- Worktree git actions ---------------- */
  function renderGitActions(session, git, opts, t) {
    if (!session || !session.worktree_path || !git) return "";
    opts = opts || {};
    var busy = !!opts.busy;
    var canPush = git.has_origin && !busy;
    var canPr = git.has_origin && git.upstream === "origin/" + git.branch && !busy;
    var status = [];
    if (!git.has_origin) status.push(tr(t, "lxws.t3.no_origin", "origin tanımlı değil"));
    if (git.upstream && git.ahead) status.push(git.ahead + " " + tr(t, "lxws.t3.ahead", "commit push bekliyor"));
    return (
      '<div class="lx-card lx-git-acts">' +
        '<div class="lx-card-head"><span>' + esc(tr(t, "lxws.t3.git_title", "Worktree Git")) + "</span>" +
          '<span class="lx-pill ' + (git.dirty ? "amber" : "emerald") + '">' +
            esc(git.dirty ? tr(t, "lxws.t3.dirty", "Kaydedilmemiş değişiklik") : tr(t, "lxws.t3.clean", "Temiz")) +
          "</span>" +
        "</div>" +
        '<div style="display:flex;gap:6px">' +
          '<input class="lx-input" id="lxGitCommitMsg" placeholder="' + esc(tr(t, "lxws.t3.commit_ph", "Commit mesajı")) + '" value="' + esc(opts.message || "") + '">' +
          '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="git-commit"' + (!git.dirty || busy ? " disabled" : "") + ">" + esc(tr(t, "lxws.t3.commit", "Commit")) + "</button>" +
        "</div>" +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
          '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="git-push"' + (!canPush ? " disabled" : "") + ">" + esc(tr(t, "lxws.t3.push", "Push")) + "</button>" +
          (git.gh_available
            ? '<button type="button" class="lx-btn lx-btn-xs" data-lx-act="git-pr"' + (!canPr ? " disabled" : "") + ">" + esc(tr(t, "lxws.t3.pr", "PR aç")) + "</button>"
            : "") +
          (opts.prUrl && /^https:\/\//.test(opts.prUrl)
            ? '<a class="lx-btn lx-btn-xs" target="_blank" rel="noopener" href="' + esc(opts.prUrl) + '">' +
                esc(tr(t, "lxws.t3.pr_view", "PR’ı görüntüle")) + "</a>"
            : "") +
          (status.length ? '<span class="lx-git-note">' + esc(status.join(" · ")) + "</span>" : "") +
        "</div>" +
      "</div>"
    );
  }

  return {
    EFFORT_LEVELS: EFFORT_LEVELS,
    IMAGE_TYPES: IMAGE_TYPES,
    MAX_IMAGE_BYTES: MAX_IMAGE_BYTES,
    MAX_IMAGES: MAX_IMAGES,
    renderSessionActions: renderSessionActions,
    projectScripts: projectScripts,
    addScript: addScript,
    removeScript: removeScript,
    renderScriptsBar: renderScriptsBar,
    pickMergeTarget: pickMergeTarget,
    renderBranchSelect: renderBranchSelect,
    renderEffortSelect: renderEffortSelect,
    effortFor: effortFor,
    imageFilesFrom: imageFilesFrom,
    checkImageFile: checkImageFile,
    readFileBase64: readFileBase64,
    renderAttachButton: renderAttachButton,
    renderAttachStrip: renderAttachStrip,
    attachmentIdsFor: attachmentIdsFor,
    renderGitActions: renderGitActions,
  };
});
