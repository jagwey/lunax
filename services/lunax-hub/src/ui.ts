export function renderHubPortalHtml(input: {
  readonly githubConfigured: boolean;
  readonly origin: string;
}): string {
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Lunax Cloud Hub</title>
  <link rel="icon" type="image/png" href="/favicon.png" />
  <link rel="apple-touch-icon" href="/logo.png" />
  <style>
    :root {
      color-scheme: dark;
      --bg: #08090d;
      --card: #11131b;
      --card-2: #171a25;
      --border: rgba(255, 255, 255, 0.09);
      --text: #f4f5f8;
      --muted: #9aa1b2;
      --accent: #e11d48;
      --accent-soft: rgba(225, 29, 72, 0.16);
      --ok: #10b981;
      --ok-soft: rgba(16, 185, 129, 0.15);
      --warn: #f59e0b;
      --warn-soft: rgba(245, 158, 11, 0.15);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top right, rgba(225,29,72,0.12), transparent 38%), var(--bg);
      color: var(--text);
      line-height: 1.45;
      min-height: 100vh;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 16px 64px; }
    .topbar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; flex-wrap: wrap; margin-bottom: 24px;
      padding: 14px 18px; border: 1px solid var(--border);
      background: var(--card); border-radius: 16px;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-title { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
    .brand-sub { font-size: 12px; color: var(--muted); }
    .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .grid { display: grid; grid-template-columns: 1fr; gap: 18px; }
    @media (min-width: 900px) { .grid-2 { grid-template-columns: 1.05fr 1fr; } }
    .card {
      background: var(--card); border: 1px solid var(--border);
      border-radius: 16px; padding: 18px;
    }
    .card h2 { margin: 0 0 10px; font-size: 16px; }
    .card h3 { margin: 0 0 8px; font-size: 14px; color: var(--muted); font-weight: 600; }
    .muted { color: var(--muted); font-size: 13px; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px;
      border: 1px solid var(--border); background: var(--card-2); color: var(--muted);
    }
    .pill.ok { color: #34d399; background: var(--ok-soft); border-color: rgba(16,185,129,0.35); }
    .pill.warn { color: #fbbf24; background: var(--warn-soft); border-color: rgba(245,158,11,0.35); }
    .pill.accent { color: #fb7185; background: var(--accent-soft); border-color: rgba(225,29,72,0.35); }
    .btn {
      appearance: none; border: 1px solid var(--border); background: var(--card-2);
      color: var(--text); border-radius: 10px; padding: 9px 14px; font-size: 13px;
      font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex;
      align-items: center; gap: 7px; transition: opacity 0.15s, border-color 0.15s;
    }
    .btn:hover { border-color: rgba(255,255,255,0.22); }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary {
      background: var(--accent); border-color: var(--accent); color: #fff;
    }
    .btn-sm { padding: 6px 10px; font-size: 12px; border-radius: 8px; }
    .input, textarea {
      width: 100%; background: #0c0e14; color: var(--text);
      border: 1px solid var(--border); border-radius: 10px;
      padding: 9px 12px; font-size: 13px; font-family: inherit;
    }
    textarea.code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; min-height: 260px; }
    .list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; max-height: 460px; overflow: auto; }
    .item {
      border: 1px solid var(--border); background: var(--card-2); border-radius: 12px;
      padding: 11px 13px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .item-main { min-width: 0; flex: 1; }
    .item-title { font-weight: 600; font-size: 13.5px; word-break: break-word; }
    .item-sub { color: var(--muted); font-size: 12px; margin-top: 2px; word-break: break-word; }
    .avatar { width: 28px; height: 28px; border-radius: 999px; border: 1px solid var(--border); }
    .qr-box {
      margin-top: 12px; padding: 14px; border-radius: 12px; border: 1px solid var(--border);
      background: #0c0e14; display: flex; gap: 16px; align-items: center; flex-wrap: wrap;
    }
    .qr-svg-wrap { background: #fff; padding: 8px; border-radius: 10px; display: inline-flex; }
    .tree-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); background: #0d1017;
      cursor: pointer; font-size: 13px;
    }
    .tree-row:hover { border-color: rgba(255,255,255,0.22); }
    .hidden { display: none !important; }
    .banner {
      padding: 10px 14px; border-radius: 10px; font-size: 13px;
      border: 1px solid rgba(225,29,72,0.35); background: var(--accent-soft); color: #fecdd3;
      margin-bottom: 14px;
    }
    .hero { max-width: 540px; margin: 56px auto; text-align: center; padding: 32px 24px; }
    .chat-reply {
      white-space: pre-wrap; background: #0c0e14; border: 1px solid var(--border);
      border-radius: 10px; padding: 12px; font-size: 13px; margin-top: 10px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <div class="brand">
        <img src="/logo.png" alt="Lunax" width="36" height="36" style="border-radius:10px;border:1px solid var(--border);display:block;" />
        <div>
          <div class="brand-title">Lunax Cloud Hub</div>
          <div class="brand-sub">Ana PC Tüneli · Hesap Projeleri · GitHub Çalışma Alanı</div>
        </div>
      </div>
      <div id="userControls" class="row hidden">
        <img id="userAvatar" class="avatar hidden" alt="" />
        <span id="userLogin" class="pill accent"></span>
        <button id="refreshAllBtn" class="btn btn-sm" type="button">Yenile</button>
        <button id="logoutBtn" class="btn btn-sm" type="button">Çıkış</button>
      </div>
    </div>

    <div id="statusBanner" class="banner hidden"></div>

    <div id="signedOutView" class="card hero hidden">
      <img src="/logo.png" alt="Lunax" width="64" height="64" style="border-radius:16px;border:1px solid var(--border);margin:0 auto 14px;display:block;" />
      <h2 style="font-size:22px;margin-bottom:8px;">Hesabınla Her Yerden Bağlan</h2>
      <p class="muted" style="margin-bottom:20px;">
        Evdeki Ana Bilgisayarın açıkken tarayıcıdan veya telefondan tek tıkla bağlan; kapalıyken bile GitHub projelerini gör, düzenle, yeni dala commit at veya görev kuyruğuna bırak.
      </p>
      <a id="githubSignInBtn" class="btn btn-primary" href="/auth/github?client=web&redirect=/">
        GitHub ile Giriş Yap
      </a>
      <p id="oauthMissingNote" class="muted hidden" style="margin-top:16px;">
        Not: Bu Cloudflare Worker'da <code>GITHUB_CLIENT_ID</code> / <code>GITHUB_CLIENT_SECRET</code> henüz tanımlanmamış.
      </p>
    </div>

    <div id="signedInView" class="grid hidden">
      <div class="grid grid-2">
        <div class="card">
          <div class="row" style="justify-content:space-between;margin-bottom:10px;">
            <h2 style="margin:0;">Ana Bilgisayar (Primary PC)</h2>
            <span id="primaryStateBadge" class="pill">Kontrol ediliyor</span>
          </div>
          <div id="primaryHostBox" class="muted">Henüz bağlı bir bilgisayar yok. Masaüstü Lunax uygulamasından “Bulut & GitHub” sekmesine girip GitHub ile bağla.</div>
          <div id="primaryActions" class="row hidden" style="margin-top:14px;">
            <button id="openPrimaryWebBtn" class="btn btn-primary" type="button">Ana PC'yi Aç (Tarayıcı)</button>
            <button id="mintPhoneQrBtn" class="btn" type="button">Telefon QR / Bağlantı Kodu</button>
          </div>
          <div id="pairingResultBox" class="qr-box hidden">
            <div id="qrSvgMount" class="qr-svg-wrap"></div>
            <div style="flex:1;min-width:210px;">
              <div style="font-weight:600;font-size:13px;margin-bottom:4px;">Tek Kullanımlık Uzaktan Bağlantı</div>
              <div class="muted" id="pairingMetaText"></div>
              <div class="row" style="margin-top:8px;">
                <a id="openDirectWebAnchor" class="btn btn-primary btn-sm" target="_blank" rel="noopener">Tarayıcıda Aç</a>
                <a id="openMobileAppAnchor" class="btn btn-sm">Lunax Mobil'de Aç</a>
                <button id="copyPairingUrlBtn" class="btn btn-sm" type="button">URL Kopyala</button>
              </div>
              <div class="item-sub" id="pairingCodeText" style="margin-top:6px;"></div>
            </div>
          </div>
          <div id="otherHostsWrap" class="hidden" style="margin-top:16px;">
            <h3>Kayıtlı Ortamlar</h3>
            <div id="hostsList" class="list" style="max-height:220px;"></div>
          </div>
        </div>

        <div class="card">
          <div class="row" style="justify-content:space-between;margin-bottom:8px;">
            <h2 style="margin:0;">Çevrimdışı Görev & Bulut AI</h2>
            <span class="pill accent">PC Kapalıyken Hazır</span>
          </div>
          <form id="queueForm" class="row" style="gap:8px;margin-bottom:12px;">
            <input id="queuePromptInput" class="input" placeholder="Ana PC açılınca yapılacak görev veya not ekle..." required />
            <button class="btn btn-primary btn-sm" type="submit">Kuyruğa Ekle</button>
          </form>
          <div id="queueList" class="list" style="max-height:170px;"></div>
          <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
          <h3>Bulut AI Asistan (Workers AI)</h3>
          <form id="cloudChatForm" class="row" style="gap:8px;">
            <input id="cloudChatInput" class="input" placeholder="Açık repo/dosya hakkında sor veya fikir al..." required />
            <button id="cloudChatBtn" class="btn btn-sm" type="submit">Sor</button>
          </form>
          <div id="cloudChatReply" class="chat-reply hidden"></div>
        </div>
      </div>

      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:10px;">
          <div>
            <h2 style="margin:0;">Hesap Projeleri & GitHub Repoları</h2>
            <div class="muted">Ana PC kapalıyken de tüm GitHub repolarını gezip yeni <code>lunax-cloud/...</code> dalına commit atabilirsin.</div>
          </div>
          <div class="row">
            <input id="projectSearchInput" class="input" style="width:230px;" placeholder="Proje veya repo ara..." />
          </div>
        </div>
        <div class="grid grid-2">
          <div>
            <div id="projectsList" class="list"></div>
          </div>
          <div id="repoDrawer" class="card" style="background:var(--card-2);margin:0;">
            <div id="repoEmptyState" class="muted">Soldan bir GitHub projesi seçerek dosyaları görüntüleyebilir, düzenleyip güvenli dalda commit atabilirsin.</div>
            <div id="repoWorkspace" class="hidden">
              <div class="row" style="justify-content:space-between;margin-bottom:8px;">
                <div>
                  <div id="repoTitle" style="font-weight:700;font-size:15px;"></div>
                  <div id="repoBranchLabel" class="muted"></div>
                </div>
                <div class="row">
                  <a id="repoGitHubLink" class="btn btn-sm" target="_blank" rel="noopener">GitHub</a>
                  <a id="repoCodespaceLink" class="btn btn-sm" target="_blank" rel="noopener">Codespaces</a>
                </div>
              </div>
              <div class="row" style="margin-bottom:8px;">
                <button id="repoUpBtn" class="btn btn-sm" type="button">Üst Klasör</button>
                <span id="repoPathLabel" class="pill">/</span>
              </div>
              <div id="repoTreeList" class="list" style="max-height:190px;margin-bottom:12px;"></div>
              <div id="fileEditorBox" class="hidden">
                <div class="row" style="justify-content:space-between;margin-bottom:6px;">
                  <span id="editingFilePath" class="pill accent"></span>
                  <span id="editingFileStatus" class="muted"></span>
                </div>
                <textarea id="fileContentArea" class="code"></textarea>
                <div class="row" style="margin-top:8px;">
                  <input id="commitMessageInput" class="input" style="flex:1;" placeholder="Commit mesajı (lunax-cloud dalına kaydedilir)" />
                  <button id="commitFileBtn" class="btn btn-primary btn-sm" type="button">lunax-cloud Dalına Commit At</button>
                </div>
                <div id="commitResultText" class="item-sub" style="margin-top:6px;"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    const INITIAL_GITHUB_CONFIGURED = ${JSON.stringify(input.githubConfigured)};
    const state = {
      me: null,
      projects: [],
      queue: [],
      selectedRepo: null,
      selectedBranch: "main",
      currentPath: "",
      selectedFile: null,
      lastPairingUrl: "",
    };

    const $ = (id) => document.getElementById(id);

    function showBanner(msg) {
      const el = $("statusBanner");
      if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
      el.textContent = msg;
      el.classList.remove("hidden");
    }

    async function api(path, options = {}) {
      const res = await fetch(path, {
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(options.headers || {}) },
        ...options,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || ("İstek başarısız (" + res.status + ")"));
      }
      return data;
    }

    function formatRelative(iso) {
      if (!iso) return "bilinmiyor";
      const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
      if (diffSec < 60) return diffSec + " sn önce";
      const min = Math.round(diffSec / 60);
      if (min < 60) return min + " dk önce";
      const hr = Math.round(min / 60);
      return hr + " sa önce";
    }

    function renderHosts() {
      const me = state.me;
      const primary = me?.primaryHost || null;
      const badge = $("primaryStateBadge");
      const box = $("primaryHostBox");
      const actions = $("primaryActions");
      if (!primary) {
        badge.className = "pill warn";
        badge.textContent = "Bağlı PC Yok";
        box.textContent = "Henüz bir Ana Bilgisayar kayıtlı değil. Evdeki PC'de Lunax → Kontrol Merkezi → Bulut & GitHub sekmesinden bağla.";
        actions.classList.add("hidden");
      } else {
        const online = Boolean(primary.online && primary.hasTunnel);
        badge.className = online ? "pill ok" : "pill warn";
        badge.textContent = online ? "Çevrimiçi · Tünel Hazır" : "Çevrimdışı";
        box.textContent = primary.label + " · v" + (primary.version || "?") + " · Son görülme: " + formatRelative(primary.lastSeenAt);
        actions.classList.remove("hidden");
        $("openPrimaryWebBtn").disabled = !online;
        $("mintPhoneQrBtn").disabled = !online;
      }

      const hosts = me?.hosts || [];
      const wrap = $("otherHostsWrap");
      const list = $("hostsList");
      list.replaceChildren();
      if (hosts.length === 0) {
        wrap.classList.add("hidden");
        return;
      }
      wrap.classList.remove("hidden");
      for (const h of hosts) {
        const row = document.createElement("div");
        row.className = "item";
        const main = document.createElement("div");
        main.className = "item-main";
        const title = document.createElement("div");
        title.className = "item-title";
        title.textContent = h.label + (h.isPrimary ? " ★ Ana PC" : "");
        const sub = document.createElement("div");
        sub.className = "item-sub";
        sub.textContent = (h.online && h.hasTunnel ? "Çevrimiçi" : "Çevrimdışı") + " · " + (h.platform || "bilgisayar") + " · " + formatRelative(h.lastSeenAt);
        main.append(title, sub);
        const btns = document.createElement("div");
        btns.className = "row";
        if (!h.isPrimary) {
          const mkBtn = document.createElement("button");
          mkBtn.className = "btn btn-sm";
          mkBtn.textContent = "Ana PC Yap";
          mkBtn.onclick = async () => {
            await api("/api/hosts/" + encodeURIComponent(h.id) + "/set-primary", { method: "POST" });
            await loadAll();
          };
          btns.append(mkBtn);
        }
        const delBtn = document.createElement("button");
        delBtn.className = "btn btn-sm";
        delBtn.textContent = "Kaldır";
        delBtn.onclick = async () => {
          await api("/api/hosts/" + encodeURIComponent(h.id), { method: "DELETE" });
          await loadAll();
        };
        btns.append(delBtn);
        row.append(main, btns);
        list.append(row);
      }
    }

    function renderQrSvg(spec) {
      const mount = $("qrSvgMount");
      mount.replaceChildren();
      if (!spec || !spec.viewBox || !spec.path) return;
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", spec.viewBox);
      svg.setAttribute("width", "132");
      svg.setAttribute("height", "132");
      svg.setAttribute("shape-rendering", "crispEdges");
      const bg = document.createElementNS(ns, "rect");
      bg.setAttribute("width", String(spec.size));
      bg.setAttribute("height", String(spec.size));
      bg.setAttribute("fill", "#ffffff");
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", spec.path);
      p.setAttribute("fill", "#000000");
      svg.append(bg, p);
      mount.append(svg);
    }

    async function mintAndDisplay(openBrowser) {
      const primary = state.me?.primaryHost;
      if (!primary) return;
      showBanner("");
      try {
        const res = await api("/api/hosts/" + encodeURIComponent(primary.id) + "/mint-pairing", {
          method: "POST",
          body: JSON.stringify({ clientKind: openBrowser ? "web" : "mobile" }),
        });
        state.lastPairingUrl = res.pairingUrl || "";
        $("pairingResultBox").classList.remove("hidden");
        renderQrSvg(res.qr);
        $("pairingMetaText").textContent = primary.label + " için bağlantı bileti hazır (5 dk geçerli).";
        $("openDirectWebAnchor").href = res.directWebUrl;
        $("openMobileAppAnchor").href = res.pairingAppLink;
        $("pairingCodeText").textContent = "Kod: " + res.code;
        if (openBrowser && res.directWebUrl) {
          window.open(res.directWebUrl, "_blank", "noopener");
        }
      } catch (err) {
        showBanner("Ana PC bağlantı bileti alınamadı: " + err.message);
      }
    }

    function renderProjects() {
      const q = ($("projectSearchInput").value || "").trim().toLowerCase();
      const list = $("projectsList");
      list.replaceChildren();
      const filtered = state.projects.filter((p) => {
        if (!q) return true;
        return (p.name || "").toLowerCase().includes(q) || (p.githubFullName || "").toLowerCase().includes(q);
      });
      if (filtered.length === 0) {
        const empty = document.createElement("div");
        empty.className = "muted";
        empty.textContent = "Eşleşen proje veya GitHub deposu bulunamadı.";
        list.append(empty);
        return;
      }
      for (const p of filtered) {
        const row = document.createElement("div");
        row.className = "item";
        const main = document.createElement("div");
        main.className = "item-main";
        const title = document.createElement("div");
        title.className = "item-title";
        title.textContent = p.githubFullName || p.name;
        const sub = document.createElement("div");
        sub.className = "item-sub";
        const tags = [];
        if (p.hasHostSync) tags.push("Ana PC");
        if (p.hasGithub) tags.push(p.isPrivate ? "GitHub Özel" : "GitHub Açık");
        if (p.pinned) tags.push("Sabitli");
        if (p.localPath) tags.push(p.localPath);
        sub.textContent = tags.join(" · ") || p.defaultBranch || "main";
        main.append(title, sub);
        const btns = document.createElement("div");
        btns.className = "row";
        if (p.githubFullName) {
          const pinBtn = document.createElement("button");
          pinBtn.className = "btn btn-sm";
          pinBtn.textContent = p.pinned ? "Sabitli" : "Sabitle";
          pinBtn.onclick = async () => {
            await api("/api/projects/pin", {
              method: "POST",
              body: JSON.stringify({
                githubFullName: p.githubFullName,
                name: p.name,
                cloneUrl: p.cloneUrl,
                defaultBranch: p.defaultBranch,
                isPrivate: p.isPrivate,
                description: p.description,
                pinned: !p.pinned,
              }),
            });
            await loadProjects();
          };
          const openBtn = document.createElement("button");
          openBtn.className = "btn btn-primary btn-sm";
          openBtn.textContent = "Bulutta Aç";
          openBtn.onclick = () => selectRepo(p);
          btns.append(pinBtn, openBtn);
        }
        row.append(main, btns);
        list.append(row);
      }
    }

    async function selectRepo(project) {
      state.selectedRepo = project.githubFullName;
      state.selectedBranch = project.defaultBranch || "main";
      state.currentPath = "";
      state.selectedFile = null;
      $("repoEmptyState").classList.add("hidden");
      $("repoWorkspace").classList.remove("hidden");
      $("fileEditorBox").classList.add("hidden");
      $("repoTitle").textContent = project.githubFullName;
      $("repoBranchLabel").textContent = "Varsayılan dal: " + state.selectedBranch;
      $("repoGitHubLink").href = "https://github.com/" + project.githubFullName;
      $("repoCodespaceLink").href = "https://github.com/codespaces/new?repo=" + encodeURIComponent(project.githubFullName);
      await loadRepoTree("");
    }

    async function loadRepoTree(path) {
      if (!state.selectedRepo) return;
      state.currentPath = path;
      $("repoPathLabel").textContent = "/" + path;
      const parts = state.selectedRepo.split("/");
      const tree = $("repoTreeList");
      tree.replaceChildren();
      try {
        const res = await api(
          "/api/github/repos/" + encodeURIComponent(parts[0]) + "/" + encodeURIComponent(parts[1]) +
          "/tree?path=" + encodeURIComponent(path) + "&ref=" + encodeURIComponent(state.selectedBranch),
        );
        for (const item of res.entries || []) {
          const row = document.createElement("div");
          row.className = "tree-row";
          const left = document.createElement("span");
          left.textContent = (item.type === "dir" ? "📁 " : "📄 ") + item.name;
          const right = document.createElement("span");
          right.className = "muted";
          right.textContent = item.type === "dir" ? "Klasör" : String(item.size) + " B";
          row.append(left, right);
          row.onclick = () => {
            if (item.type === "dir") loadRepoTree(item.path);
            else loadRepoFile(item.path);
          };
          tree.append(row);
        }
      } catch (err) {
        showBanner("Repo klasörü yüklenemedi: " + err.message);
      }
    }

    async function loadRepoFile(path) {
      if (!state.selectedRepo) return;
      const parts = state.selectedRepo.split("/");
      try {
        const file = await api(
          "/api/github/repos/" + encodeURIComponent(parts[0]) + "/" + encodeURIComponent(parts[1]) +
          "/file?path=" + encodeURIComponent(path) + "&ref=" + encodeURIComponent(state.selectedBranch),
        );
        state.selectedFile = file;
        $("fileEditorBox").classList.remove("hidden");
        $("editingFilePath").textContent = file.path;
        $("editingFileStatus").textContent = String(file.size) + " bayt";
        $("fileContentArea").value = file.content || "";
        $("commitResultText").textContent = "";
      } catch (err) {
        showBanner("Dosya okunamadı: " + err.message);
      }
    }

    function renderQueue() {
      const list = $("queueList");
      list.replaceChildren();
      if (!state.queue.length) {
        const empty = document.createElement("div");
        empty.className = "muted";
        empty.textContent = "Bekleyen çevrimdışı görev yok.";
        list.append(empty);
        return;
      }
      for (const item of state.queue) {
        const row = document.createElement("div");
        row.className = "item";
        const main = document.createElement("div");
        main.className = "item-main";
        const t = document.createElement("div");
        t.className = "item-title";
        t.textContent = item.prompt;
        const s = document.createElement("div");
        s.className = "item-sub";
        s.textContent = (item.githubFullName ? item.githubFullName + " · " : "") + item.status + " · " + formatRelative(item.createdAt);
        main.append(t, s);
        row.append(main);
        list.append(row);
      }
    }

    async function loadProjects() {
      const res = await api("/api/projects");
      state.projects = res.projects || [];
      if (res.githubError) {
        showBanner("GitHub API uyarısı: " + res.githubError + " (Önbellekteki hesap projeleri gösteriliyor)");
      }
      renderProjects();
    }

    async function loadQueue() {
      const res = await api("/api/offline-queue");
      state.queue = res.items || [];
      renderQueue();
    }

    async function loadAll() {
      const me = await api("/api/me").catch(() => null);
      if (!me || !me.user) {
        $("userControls").classList.add("hidden");
        $("signedInView").classList.add("hidden");
        $("signedOutView").classList.remove("hidden");
        if (!INITIAL_GITHUB_CONFIGURED) $("oauthMissingNote").classList.remove("hidden");
        return;
      }
      state.me = me;
      $("signedOutView").classList.add("hidden");
      $("signedInView").classList.remove("hidden");
      $("userControls").classList.remove("hidden");
      $("userLogin").textContent = "@" + me.user.githubLogin;
      if (me.user.avatarUrl) {
        $("userAvatar").src = me.user.avatarUrl;
        $("userAvatar").classList.remove("hidden");
      }
      renderHosts();
      await Promise.all([loadProjects(), loadQueue()]);
    }

    $("refreshAllBtn").onclick = () => void loadAll();
    $("logoutBtn").onclick = async () => {
      await api("/api/auth/logout", { method: "POST" }).catch(() => null);
      window.location.reload();
    };
    $("openPrimaryWebBtn").onclick = () => void mintAndDisplay(true);
    $("mintPhoneQrBtn").onclick = () => void mintAndDisplay(false);
    $("copyPairingUrlBtn").onclick = async () => {
      if (!state.lastPairingUrl) return;
      await navigator.clipboard.writeText(state.lastPairingUrl).catch(() => null);
      $("pairingMetaText").textContent = "Bağlantı URL'si panoya kopyalandı.";
    };
    $("projectSearchInput").oninput = () => renderProjects();
    $("repoUpBtn").onclick = () => {
      if (!state.currentPath) return;
      const parts = state.currentPath.split("/").filter(Boolean);
      parts.pop();
      void loadRepoTree(parts.join("/"));
    };
    $("commitFileBtn").onclick = async () => {
      if (!state.selectedRepo || !state.selectedFile) return;
      const parts = state.selectedRepo.split("/");
      $("commitFileBtn").disabled = true;
      try {
        const res = await api(
          "/api/github/repos/" + encodeURIComponent(parts[0]) + "/" + encodeURIComponent(parts[1]) + "/file",
          {
            method: "PUT",
            body: JSON.stringify({
              path: state.selectedFile.path,
              content: $("fileContentArea").value,
              message: $("commitMessageInput").value.trim() || ("Lunax Cloud: update " + state.selectedFile.path),
              baseBranch: state.selectedBranch,
              createBranch: true,
            }),
          },
        );
        $("commitResultText").textContent = "Commit edildi → dal: " + res.branch;
      } catch (err) {
        showBanner("Commit hatası: " + err.message);
      } finally {
        $("commitFileBtn").disabled = false;
      }
    };
    $("queueForm").onsubmit = async (e) => {
      e.preventDefault();
      const prompt = $("queuePromptInput").value.trim();
      if (!prompt) return;
      await api("/api/offline-queue", {
        method: "POST",
        body: JSON.stringify({ prompt, githubFullName: state.selectedRepo || undefined }),
      });
      $("queuePromptInput").value = "";
      await loadQueue();
    };
    $("cloudChatForm").onsubmit = async (e) => {
      e.preventDefault();
      const prompt = $("cloudChatInput").value.trim();
      if (!prompt) return;
      $("cloudChatBtn").disabled = true;
      try {
        const res = await api("/api/cloud-chat", {
          method: "POST",
          body: JSON.stringify({
            prompt,
            repoFullName: state.selectedRepo || undefined,
            filePath: state.selectedFile?.path || undefined,
            fileContent: state.selectedFile ? $("fileContentArea").value.slice(0, 8000) : undefined,
          }),
        });
        const box = $("cloudChatReply");
        box.textContent = res.reply || "(yanıt boş)";
        box.classList.remove("hidden");
      } catch (err) {
        showBanner("Bulut AI hatası: " + err.message);
      } finally {
        $("cloudChatBtn").disabled = false;
      }
    };

    void loadAll();
  </script>
</body>
</html>`;
}
