/* Lunax Workspace UI & Rebrand unit + contract tests.
 *
 *   node tests/js/test_lunax_workspace_ui.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const LX = require(path.join(ROOT, "dashboard", "lunax-workspace.js"));

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond || !detail ? "" : "  [" + detail + "]"}`);
  if (!cond) failures++;
}

// ---- 1. Exported helpers ----
check("exports API_BASE and API_ENDPOINTS",
  LX.API_BASE === "/api/lunax/workspace" && LX.API_ENDPOINTS.estop === "/api/lunax/workspace/estop");

check("statusLabelTr maps all 7 session statuses to Turkish",
  LX.statusLabelTr("waiting") === "Bekliyor"
  && LX.statusLabelTr("planning") === "Planlıyor"
  && LX.statusLabelTr("running") === "Çalışıyor"
  && LX.statusLabelTr("awaiting_approval") === "Onay Bekliyor"
  && LX.statusLabelTr("completed") === "Tamamlandı"
  && LX.statusLabelTr("error") === "Hata Oluştu"
  && LX.statusLabelTr("cancelled") === "İptal Edildi");

check("permissionModeLabelTr maps supervised/plan/auto_edit",
  LX.permissionModeLabelTr("supervised") === "Gözetimli"
  && LX.permissionModeLabelTr("plan") === "Plan / Salt Okunur"
  && LX.permissionModeLabelTr("auto_edit") === "Otomatik Düzenleme");

// ---- 2. formatUnifiedDiff ----
const diffSample = [
  "diff --git a/app.py b/app.py",
  "--- a/app.py",
  "+++ b/app.py",
  "@@ -1,2 +1,3 @@",
  " line1",
  "-old <script>alert(1)</script>",
  "+new_ok()",
  "+extra_line()",
].join("\n");
const parsedDiff = LX.formatUnifiedDiff(diffSample);
check("formatUnifiedDiff counts added/removed lines accurately",
  parsedDiff.added === 2 && parsedDiff.removed === 1 && parsedDiff.lines.length === 8);
check("formatUnifiedDiff escapes HTML and renders add/del/hunk classes",
  !parsedDiff.html.includes("<script>")
  && parsedDiff.html.includes("&lt;script&gt;")
  && parsedDiff.html.includes('class="lx-diff-line add"')
  && parsedDiff.html.includes('class="lx-diff-line del"')
  && parsedDiff.html.includes('class="lx-diff-line hunk"'));
check("formatUnifiedDiff returns honest empty state for blank diff",
  LX.formatUnifiedDiff("").lines.length === 0 && LX.formatUnifiedDiff("").html.includes("lx-empty"));

// ---- 3. migrateLegacyStorage ----
{
  const backing = new Map([
    ["rei.theme", "dark"],
    ["rei.phone_ip", "192.168.1.44"],
    ["rei.hand", "left"],
    ["lunax.theme", "light"], // must NOT be overwritten
  ]);
  const fakeStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => { backing.set(k, String(v)); },
  };
  const res = LX.migrateLegacyStorage(fakeStorage);
  check("migrateLegacyStorage copies missing lunax.* keys without clobbering existing ones",
    backing.get("lunax.phone_ip") === "192.168.1.44"
    && backing.get("lunax.hand") === "left"
    && backing.get("lunax.theme") === "light"
    && res.migrated.includes("lunax.phone_ip")
    && !res.migrated.includes("lunax.theme"));
}

// ---- 4. buildProviderBadge (honest installed/uninstalled/auth states) ----
{
  const uninstalled = LX.buildProviderBadge({ id: "codex", name: "OpenAI Codex", installed: false, auth_status: "none" });
  const ready = LX.buildProviderBadge({ id: "claude-code", name: "Claude Code", installed: true, auth_status: "authenticated" });
  const needsAuth = LX.buildProviderBadge({ id: "gemini-cli", name: "Gemini CLI", installed: true, auth_status: "unauthenticated" });
  check("buildProviderBadge reports uninstalled provider honestly with installHint",
    !uninstalled.installed && !uninstalled.ready && uninstalled.statusText === "Kurulu değil" && uninstalled.installHint.length > 5);
  check("buildProviderBadge reports installed+authenticated provider as Hazır (emerald)",
    ready.installed && ready.ready && ready.tone === "emerald" && ready.statusText === "Hazır");
  check("buildProviderBadge reports installed+unauthenticated provider as Giriş gerekli (amber)",
    needsAuth.installed && !needsAuth.ready && needsAuth.tone === "amber" && needsAuth.statusText === "Giriş gerekli");
}

// ---- 5. renderApprovalSummary ----
{
  const ap = LX.renderApprovalSummary({
    id: "ap-1",
    kind: "git_merge",
    target: "lunax/agent-1 -> main",
    summary: "2 dosya değişti",
    risk_level: "high",
    status: "pending",
    diff_preview: "+fixed bug\n-old bug",
  });
  check("renderApprovalSummary produces Turkish labels, risk pill, and diff preview",
    ap.kindLabel === "Git Birleştirme"
    && ap.riskLabel === "Yüksek Risk"
    && ap.statusLabel === "Onay Bekliyor"
    && ap.html.includes("lunax/agent-1 -&gt; main")
    && ap.html.includes("lx-diff-line add"));
}

// ---- 6. renderMarkdownSafe & formatRealUsage & SW message fallback ----
{
  const md = LX.renderMarkdownSafe("Merhaba **Lunax** `cmd` <img src=x onerror=alert(1)>\n```js\nconst x = 1;\n```");
  check("renderMarkdownSafe escapes HTML injection and formats code blocks with copy button",
    !md.includes("<img") && md.includes("<strong>Lunax</strong>") && md.includes("data-lx-copy-code"));
  check("formatRealUsage returns empty string when no real backend usage exists (zero fake data)",
    LX.formatRealUsage(null, 0) === "" && LX.formatRealUsage({}, null) === "");
  check("formatRealUsage renders real provider tokens/cost/duration",
    LX.formatRealUsage({ input_tokens: 120, output_tokens: 45, cost_usd: 0.0025 }, 1850).includes("$0.0025"));

  const opened = [];
  check("handleServiceWorkerMessage accepts lunax-open-inbox and legacy rei-open-inbox",
    LX.handleServiceWorkerMessage({ type: "lunax-open-inbox", url: "/?a=1" }, (u) => opened.push(u)) === true
    && LX.handleServiceWorkerMessage({ type: "rei-open-inbox", url: "/?b=2" }, (u) => opened.push(u)) === true
    && LX.handleServiceWorkerMessage({ type: "other" }, (u) => opened.push(u)) === false
    && opened.length === 2);
}

// ---- 7. Contract & Rebrand verification on dashboard files ----
{
  const manifest = JSON.parse(read("dashboard/manifest.json"));
  check('manifest.json uses name="Lunax" and short_name="Lunax" with zero "Rei"',
    manifest.name === "Lunax" && manifest.short_name === "Lunax" && !/\brei\b/i.test(JSON.stringify(manifest)));

  const sw = read("dashboard/sw.js");
  check('sw.js uses cache "lunax-shell-v1", cleans old "rei-khung-*", tag "lunax", message "lunax-open-inbox"',
    sw.includes('const KHO = "lunax-shell-v1"')
    && sw.includes('rei-khung-')
    && sw.includes('tag: d.tag || "lunax"')
    && sw.includes('type: "lunax-open-inbox"'));

  const html = read("dashboard/index.html");
  check("index.html mounts lunax-workspace.css, lunax-workspace.js, and #lunax-workspace-root",
    html.includes('/static/lunax-workspace.css?v=1')
    && html.includes('/static/lunax-workspace.js?v=1')
    && html.includes('<div id="lunax-workspace-root"></div>'));
  check("index.html preserves required legacy scripts and updates user-facing Rei strings",
    html.includes("<title>Lunax</title>")
    && html.includes("stop-lunax.bat")
    && html.includes("LUNAX_ADMIN_PASSWORD")
    && !html.includes("stop-rei.bat")
    && !html.includes("REI_ADMIN_PASSWORD")
    && html.includes("/static/app.js")
    && html.includes("/static/console.js")
    && html.includes("/static/coding.js")
    && html.includes("/static/rei-panel.js")
    && html.includes("/static/rei-gesture.js")
    && html.includes("/static/vendor/alpinejs-3.14.1.min.js"));

  const panelJs = read("dashboard/rei-panel.js");
  const gestureJs = read("dashboard/rei-gesture.js");
  check("rei-panel.js uses (lunax://pair), lunax.phone_ip migration, and no visible Rei brand",
    panelJs.includes("(lunax://pair)")
    && !panelJs.includes("(rei://pair)")
    && panelJs.includes("lunax.phone_ip")
    && !panelJs.includes(': "Rei"'));
  check("rei-gesture.js uses lunax wakeword and migrates rei.* storage to lunax.*",
    gestureJs.includes("lunax.cam.large")
    && gestureJs.includes("lunax.gesture.cfg")
    && gestureJs.includes("lunax.hand")
    && !gestureJs.includes("|rei)\\b"));

  const wsSrc = read("dashboard/lunax-workspace.js");
  const requiredPaths = [
    "/health", "/projects", "/providers", "/sessions", "/approvals",
    "/coordinator/plan", "/coordinator/execute", "/coordinator/plans",
    "/terminal/run", "/terminal/runs", "/system", "/estop",
    "/tree?subpath=", "/file?path=", "/git", "/diff", "/merge-request",
    "/worktree/cleanup", "/stream?since=", "/events?since=", "/message", "/cancel", "/decide",
  ];
  const missingEndpoints = requiredPaths.filter((p) => !wsSrc.includes(p));
  check("lunax-workspace.js wires all shared /api/lunax/workspace/* endpoints",
    missingEndpoints.length === 0, missingEndpoints.join(", "));

  for (const lang of ["tr", "en", "vi"]) {
    const dict = JSON.parse(read(`dashboard/i18n/${lang}.json`));
    const raw = JSON.stringify(dict);
    check(`i18n/${lang}.json has zero stop-rei.bat / REI_ADMIN_PASSWORD / rei.local`,
      !raw.includes("stop-rei.bat") && !raw.includes("REI_ADMIN_PASSWORD") && !raw.includes("rei.local"));
  }
}

console.log("");
if (failures) {
  console.log(`FAIL ${failures} check(s)`);
  process.exit(1);
}
console.log("OK - test_lunax_workspace_ui: all checks passed");
