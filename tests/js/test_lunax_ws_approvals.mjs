// Run: node tests/js/test_lunax_ws_approvals.mjs
// Tool approval cards for "Güvenli" sessions: escaping, buttons, payloads, badge, i18n keys.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond || !detail ? "" : "  [" + detail + "]"}`);
  if (!cond) failures++;
}

const Ap = require(path.join(ROOT, "dashboard/lunax-ws-approvals.js"));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const src = read("dashboard/lunax-ws-approvals.js");
const ws = read("dashboard/lunax-workspace.js");
const html = read("dashboard/index.html");
const css = read("dashboard/lunax-workspace.css");
const dicts = Object.fromEntries(["tr", "en", "vi"].map((l) => [l, JSON.parse(read(`dashboard/i18n/${l}.json`))]));
const used = [];
const t = (k, f) => { used.push(k); return f; };

const evil = {
  id: 'ap"1<x>',
  kind: "tool_permission",
  status: "pending",
  session_id: "s1",
  risk_level: "high",
  target: '<script>alert(1)</script>',
  diff_preview: "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-<img src=x onerror=alert(1)>\n+ok",
  tool: { tool_name: "<b>Bash</b>", scope: "command", preview_kind: "diff" },
};
const html1 = Ap.renderCard(evil, t);
check("no raw script tag", !/<script/i.test(html1));
check("no raw img tag", !/<img/i.test(html1));
check("no raw b tag from tool name", !html1.includes("<b>Bash</b>"));
check("target escaped", html1.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
check("id attribute escaped", html1.includes('data-lx-approval-id="ap&quot;1&lt;x&gt;"'));
check("diff lines classed", html1.includes('lx-appr-ln del') && html1.includes('lx-appr-ln add') && html1.includes('lx-appr-ln hunk'));
for (const d of ["approve", "deny", "approve_always"]) {
  check(`button ${d}`, html1.includes(`data-lx-decide="${d}"`));
}
check("high risk pill", html1.includes("lx-pill crimson"));
check("always button names the scope", html1.includes("Bu oturumda hep onayla (komutlar)"));
check("note field in full card", html1.includes("data-lx-approval-note"));
check("compact drops note", !Ap.renderCard(evil, t, { compact: true }).includes("data-lx-approval-note"));
check("no always button without scope", !Ap.renderCard({ ...evil, tool: {} }, t).includes("approve_always"));

const long = { ...evil, tool: { tool_name: "Bash", scope: "command", preview_kind: "command" }, diff_preview: Array.from({ length: 50 }, (_, i) => "l" + i).join("\n") };
const longHtml = Ap.renderCard(long, t);
check("preview clipped at 40 lines", longHtml.includes("l39") && !longHtml.includes("l40"));
check("more lines note", longHtml.includes("+10 satır daha"));

check("isToolApproval", Ap.isToolApproval(evil) && Ap.isToolApproval({ kind: "acp_permission" }) && !Ap.isToolApproval({ kind: "git_merge" }));
check("scope labels", Ap.scopeLabel("edit", t) === "dosya düzenlemeleri" && Ap.scopeLabel("mcp:github__create_issue", t) === "MCP github / create_issue" && Ap.scopeLabel("tool:Glob", t) === "Glob");

check("payload always", JSON.stringify(Ap.decidePayload("approve_always", "n")) === JSON.stringify({ decision: "approve", remember: true, note: "n" }));
check("payload approve", Ap.decidePayload("approve").decision === "approve" && !Ap.decidePayload("approve").remember);
check("payload unknown is deny", Ap.decidePayload("weird").decision === "deny");
check("toast tones", Ap.decisionToast("approve", t).tone === "ok" && Ap.decisionToast("deny", t).tone === "warn");

const counts = Ap.pendingBySession([evil, { ...evil, id: "2" }, { ...evil, id: "3", session_id: "s2" }, { ...evil, id: "4", status: "approved" }]);
check("pending counts", counts.s1 === 2 && counts.s2 === 1 && Object.keys(counts).length === 2);
check("badge renders count", Ap.renderBadge(2, t).includes(">2<") && Ap.renderBadge(2, t).includes("lx-appr-badge"));
check("badge empty at zero", Ap.renderBadge(0, t) === "");

// Every key used has a value in all three languages.
const keys = new Set([...used, ...[...src.matchAll(/"(lxws\.appr\.[a-z_]+)"/g)].map((m) => m[1])]);
for (const k of keys) {
  for (const [l, d] of Object.entries(dicts)) check(`i18n ${l} ${k}`, typeof d[k] === "string" && d[k].length > 0);
}
for (const k of ["lxws.perm.supervised_codex", "lxws.perm.supervised_hint_codex"]) {
  for (const [l, d] of Object.entries(dicts)) check(`i18n ${l} ${k}`, typeof d[k] === "string" && d[k].length > 0);
}

// Wiring.
check("script tag loaded before workspace", html.indexOf("lunax-ws-approvals.js") > 0 && html.indexOf("lunax-ws-approvals.js") < html.indexOf("lunax-workspace.js"));
check("workspace uses decidePayload", ws.includes("decidePayload"));
check("workspace renders badge", ws.includes("renderBadge"));
check("codex read-only tooltip wired", ws.includes("lxws.perm.supervised_hint_codex"));
check("css for badge and preview", css.includes(".lx-appr-badge") && css.includes(".lx-appr-preview"));
const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
check("no innerHTML in helper code", !/innerHTML/.test(code));
check("no em dash", !src.includes(String.fromCharCode(0x2014)));

if (failures) {
  console.log(`\n${failures} FAIL`);
  process.exit(1);
}
console.log("\nall ok");
