// Run: node tests/js/test_lunax_ws_t3_gaps.mjs
// T3 gap UI: session rename/delete, scripts bar, merge target, effort, image attachments, git buttons.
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

const T3 = require(path.join(ROOT, "dashboard/lunax-ws-t3.js"));
const t = (k, f) => f;
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const ws = read("dashboard/lunax-workspace.js");
const html = read("dashboard/index.html");
const helperSrc = read("dashboard/lunax-ws-t3.js");
const dicts = Object.fromEntries(["tr", "en", "vi"].map((l) => [l, JSON.parse(read(`dashboard/i18n/${l}.json`))]));

// Session card actions
const acts = T3.renderSessionActions('s"1', t);
check("session actions: rename + delete", acts.includes('data-lx-act="session-rename"') && acts.includes('data-lx-act="session-delete"'));
check("session actions escape id", acts.includes("s&quot;1") && !acts.includes('s"1'));
check("delete asks confirm, then force on dirty-worktree conflict", /handleDeleteSession[\s\S]{0,400}window\.confirm/.test(ws) && /worktree_dirty[\s\S]{0,300}force=true/.test(ws));

// Scripts
const proj = { id: "p1", settings: { keep: 1, scripts: [{ name: "test", command: "npm test" }, { name: "", command: "x" }] } };
check("projectScripts drops invalid", T3.projectScripts(proj).length === 1);
const added = T3.addScript(proj.settings, "  Build  ", "npm run build");
check("addScript keeps other settings", added.keep === 1 && added.scripts.some((s) => s.name === "Build"));
check("addScript replaces same name", T3.addScript(added, "build", "x").scripts.filter((s) => s.name.toLowerCase() === "build").length === 1);
check("addScript rejects empty", T3.addScript({}, " ", "x") === null && T3.addScript({}, "a", " ") === null);
check("removeScript", !T3.removeScript(added, "Build").scripts.some((s) => s.name === "Build"));
const bar = T3.renderScriptsBar(proj, t);
check("scripts bar: run, remove, add", bar.includes('data-lx-act="script-run"') && bar.includes('data-lx-act="script-remove"') && bar.includes('data-lx-act="script-add"'));
check("scripts bar hidden without project", T3.renderScriptsBar(null, t) === "");
check("script run posts to terminal and opens tab", /handleRunScript[\s\S]{0,600}terminalRun[\s\S]{0,400}S\.rightTab = "terminal"/.test(ws));

// Merge target
const info = { current: "main", branches: ["main", "release"] };
check("merge target defaults to current", T3.pickMergeTarget(info, "", "release") === "main");
check("merge target keeps a valid pick", T3.pickMergeTarget(info, "release", "") === "release");
check("merge target drops a stale pick", T3.pickMergeTarget(info, "gone", "") === "main");
const sel = T3.renderBranchSelect(info, "release", t);
check("branch select lists branches", sel.includes('id="lxMergeTarget"') && sel.includes('value="release" selected'));
check("branch select hidden when empty", T3.renderBranchSelect({ branches: [] }, "", t) === "");
check("merge request sends target_branch", ws.includes("target_branch: S.mergeTarget"));

// Effort
check("effort hidden without support", T3.renderEffortSelect({ id: "x" }, "", t) === "" && T3.renderEffortSelect(null, "", t) === "");
const eff = T3.renderEffortSelect({ supports_effort: true }, "high", t);
check("effort select has 4 levels + default", ["low", "medium", "high", "max"].every((l) => eff.includes(`value="${l}"`)) && eff.includes('value=""'));
check("effort select marks current", eff.includes('value="high" selected'));
check("effortFor gates by provider", T3.effortFor({ supports_effort: true }, "max") === "max" && T3.effortFor({}, "max") === undefined && T3.effortFor({ supports_effort: true }, "ultra") === undefined);
check("send passes effort and attachments", (ws.match(/effort: turnEffort/g) || []).length === 2 && (ws.match(/attachments: turnAtt/g) || []).length === 2);

// Attachments
check("attach button hidden without support", T3.renderAttachButton({}, t) === "" && T3.renderAttachStrip({}, [{ id: "a" }], t) === "");
const btn = T3.renderAttachButton({ supports_images: true }, t);
check("attach button + image-only file input", btn.includes('data-lx-act="attach-pick"') && btn.includes('id="lxAttachInput"') && btn.includes("image/png,image/jpeg,image/gif,image/webp"));
const strip = T3.renderAttachStrip({ supports_images: true }, [{ id: "att_1", name: "a.png", url: "blob:x" }], t);
check("thumbnail with remove", strip.includes('<img src="blob:x"') && strip.includes('data-lx-act="attach-remove"') && strip.includes('data-lx-att="att_1"'));
check("checkImageFile", T3.checkImageFile({ type: "image/png", size: 10 }) === "" && T3.checkImageFile({ type: "image/svg+xml", size: 10 }) === "type" && T3.checkImageFile({ type: "image/png", size: 9e6 }) === "size");
check("imageFilesFrom filters", T3.imageFilesFrom([{ type: "image/png" }, { type: "text/plain" }, { kind: "file", getAsFile: () => ({ type: "image/webp" }) }]).length === 2);
const ids = T3.attachmentIdsFor({ supports_images: true }, Array.from({ length: 9 }, (_, i) => ({ id: "att_" + i })));
check("attachment ids capped at 6", ids.length === 6);
check("no ids for providers without images", T3.attachmentIdsFor({}, [{ id: "a" }]).length === 0);
check("paste and drop wired", /addEventListener\("paste"/.test(ws) && /addEventListener\("drop"/.test(ws));

// Git actions
const sess = { id: "s1", worktree_path: "/wt", worktree_branch: "lunax/agent-1" };
check("git actions hidden without worktree", T3.renderGitActions({ id: "s" }, { dirty: true }, {}, t) === "" && T3.renderGitActions(sess, null, {}, t) === "");
const noGh = T3.renderGitActions(sess, { dirty: true, has_origin: true, upstream: null, gh_available: false }, {}, t);
check("PR hidden without gh", !noGh.includes('data-lx-act="git-pr"') && noGh.includes('data-lx-act="git-push"'));
const withGh = T3.renderGitActions(sess, { dirty: false, has_origin: true, branch: sess.worktree_branch, upstream: "origin/" + sess.worktree_branch, ahead: 2, gh_available: true }, {}, t);
check("PR shown with gh", withGh.includes('data-lx-act="git-pr"') && !/data-lx-act="git-pr" disabled/.test(withGh));
check("commit disabled when clean", /data-lx-act="git-commit" disabled/.test(withGh));
const noOrigin = T3.renderGitActions(sess, { dirty: true, has_origin: false, gh_available: true }, {}, t);
check("push disabled without origin", /data-lx-act="git-push" disabled/.test(noOrigin));
check("PR disabled before push", /data-lx-act="git-pr" disabled/.test(noOrigin));
const busy = T3.renderGitActions(sess, { dirty: true, has_origin: true, upstream: "o/x", gh_available: true }, { busy: true }, t);
check("all git buttons disabled while busy", ["git-commit", "git-push", "git-pr"].every((a) => busy.includes(`data-lx-act="${a}" disabled`)));
check("push only from click with confirm", /handleGitPush[\s\S]{0,200}window\.confirm/.test(ws) && (ws.match(/\/git\/" \+ path/g) || []).length === 1);

// Every rendered action has a click handler (no dead buttons)
const rendered = [...helperSrc.matchAll(/data-lx-act="([a-z-]+)"/g)].map((m) => m[1]);
const dead = [...new Set(rendered)].filter((a) => !ws.includes(`act === "${a}"`));
check("no dead buttons", dead.length === 0, dead.join(","));

// Wiring, i18n, rules
check("helper loads before workspace", html.indexOf("/static/lunax-ws-t3.js") > 0 && html.indexOf("/static/lunax-ws-t3.js") < html.indexOf("/static/lunax-workspace.js"));
const keys = [...new Set([...(helperSrc + ws).matchAll(/"(lxws\.t3\.[a-z_]+)"/g)].map((m) => m[1]))];
const missing = keys.filter((k) => !["tr", "en", "vi"].every((l) => typeof dicts[l][k] === "string" && dicts[l][k]));
check("all t3 keys in tr/en/vi", keys.length > 30 && missing.length === 0, missing.join(","));
check("no em dash in new code", !helperSrc.includes("\u2014") && !keys.some((k) => ["tr", "en", "vi"].some((l) => String(dicts[l][k]).includes("\u2014"))));
check("helper under 500 lines, LF", helperSrc.split("\n").length < 500 && !helperSrc.includes("\r\n"));

if (failures) { console.log(`FAIL ${failures} check(s)`); process.exit(1); }
console.log("OK - lunax ws t3 gaps");
