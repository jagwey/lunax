/* Lunax HUD home: workspace bridge + HUD core tests.
 *
 *   node tests/js/test_lunax_hud_home.mjs
 */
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

// ---- 1. Workspace bridge (Task 1) ----
const LX = require(path.join(ROOT, "dashboard", "lunax-workspace.js"));
check("normalize hud", LX.normalizeCenterView("hud") === "hud");
check("normalize mind", LX.normalizeCenterView("mind") === "mind");
check("normalize junk", LX.normalizeCenterView("x") === "chat");
const bus = LX.createGraphBus(); let got = null;
const off = bus.subscribe(g => { got = g; });
bus.emit({ nodes: [] }); check("bus emits", got && Array.isArray(got.nodes));
off(); bus.emit({ nodes: [1] }); check("bus unsubscribes", got.nodes.length === 0);
check("bus last", bus.last().nodes.length === 1);
check("app bridge", ["getGraph","onGraph","openPage","selectSession","decide","newSession"].every(k => typeof LX.app[k] === "function"));
check("app getGraph null before load", LX.app.getGraph() === null);
const src = fs.readFileSync(path.join(ROOT, "dashboard", "lunax-workspace.js"), "utf8");
check("no visible JARVIS", !/J\.A\.R\.V\.I\.S|T3 ×/.test(src));
check("hud pill in header", src.includes('data-lx-center="hud"'));

// ---- 2. HUD core (Task 2) ----
const HUD = require(path.join(ROOT, "dashboard", "lunax-hud-home.js"));
check("styles", JSON.stringify(HUD.STYLES) === JSON.stringify(["panel","orbit","net","off"]));
check("storage key", HUD.STORAGE_KEY === "lunax.home.style");
check("resolve default", HUD.resolveStyle("weird", 1400) === "panel");
check("resolve panel narrow", HUD.resolveStyle("panel", 800) === "orbit");
check("resolve tiny", HUD.resolveStyle("orbit", 500) === "net");
check("resolve off", HUD.resolveStyle("off", 400) === "off");
check("resolve net wide", HUD.resolveStyle("net", 1400) === "net");
const empty = HUD.toHudModel(null);
check("empty agents", empty.agents.length === 0 && empty.summary.activeAgents === null);
check("empty summary all null", Object.values(empty.summary).every(v => v === null));
check("empty feed array", Array.isArray(empty.feed) && Array.isArray(empty.approvals) && Array.isArray(empty.providers));
const g = { nodes: [
  { id: "sess:a", kind: "session", session_id: "a", label: "A", status: "waiting" },
  { id: "sess:b", kind: "session", session_id: "b", label: "B", status: "running", provider_id: "claude" },
  { id: "ap:1", kind: "approval", raw_id: "1", session_id: "b", label: "rm" },
  { id: "prov:claude", kind: "provider", label: "Claude", status: "ready" } ],
  summary: { active_agents: 1, running_commands: 0, pending_approvals: 1, ready_providers: 1, total_providers: 1 } };
const m = HUD.toHudModel(g);
check("running first", m.agents[0].sessionId === "b");
check("agent act", m.agents[0].act === "session:b");
check("approval acts", m.approvals[0].approveAct === "decide:approve:1");
check("approval deny act", m.approvals[0].denyAct === "decide:deny:1");
check("summary", m.summary.pendingApprovals === 1);
check("summary zero kept", m.summary.runningCommands === 0);
check("provider ready", m.providers[0].ready === true && m.providers[0].id === "claude");
check("graph without summary -> nulls", HUD.toHudModel({ nodes: [] }).summary.activeAgents === null);
check("parse go", HUD.parseAction("go:tasks").type === "go");
check("parse decide", HUD.parseAction("decide:deny:7").arg2 === "7");
check("parse junk", HUD.parseAction("") === null);
check("parse unknown", HUD.parseAction("explode:now") === null);
const calls = [];
const ws = { openPage: id => calls.push("page:" + id), setCenterView: v => calls.push("view:" + v),
  selectSession: id => calls.push("sel:" + id), decide: (i, d) => calls.push(d + ":" + i),
  newSession: () => calls.push("new"), setMode: (m, t) => calls.push(m + ":" + t) };
const deps = { ws, send: s => calls.push("send:" + s), t: k => "T(" + k + ")" };
HUD.dispatch("go:tasks", deps); HUD.dispatch("code", deps); HUD.dispatch("camera", deps);
HUD.dispatch("ask:hud.q.mail", deps); HUD.dispatch("decide:approve:9", deps);
check("dispatch calls", JSON.stringify(calls) === JSON.stringify(
  ["page:tasks","view:chat","classic:mascot","page:chat","send:T(hud.q.mail)","approve:9"]), calls.join(","));
const input = { value: "", focus() { this.f = true; } };
HUD.dispatch("say:merhaba", { ws, send: null, t: k => k, doc: { getElementById: () => input } });
check("send fallback", input.value === "merhaba" && input.f);
check("dispatch junk false", HUD.dispatch("nope", deps) === false);
check("hit", HUD.hitTest([{ x: 10, y: 10, r: 5, act: "new" }], 12, 11) === "new");
check("miss", HUD.hitTest([{ x: 10, y: 10, r: 5, act: "new" }], 40, 40) === null);
check("hit nearest", HUD.hitTest([{ x: 0, y: 0, r: 20, act: "a" }, { x: 10, y: 0, r: 20, act: "b" }], 9, 0) === "b");
check("dock order", HUD.DOCK.map(d => d.act).join(",") ===
  "go:chat,code,go:teams,go:tasks,go:files,go:terminal,camera,go:mcp,go:settings");
check("dock keys", HUD.DOCK.every(d => d.key && d.icon));
check("getModel fn", typeof HUD.getModel === "function" && typeof HUD.register === "function");

// ---- 3. Files, i18n keys, size ----
for (const f of ["lunax-hud-home.js", "lunax-hud-panel.js", "lunax-hud-orbit.js", "lunax-hud-net.js",
  "lunax-hud-home.css", "lunax-hud-panel.css", "lunax-hud-orbit.css", "lunax-hud-net.css"]) {
  const p = path.join(ROOT, "dashboard", f);
  const ok = fs.existsSync(p);
  check(`${f} exists and < 500 lines`, ok && fs.readFileSync(p, "utf8").split("\n").length < 500);
}
const html = fs.readFileSync(path.join(ROOT, "dashboard", "index.html"), "utf8");
check("index.html loads hud core after workspace",
  html.indexOf("/static/lunax-hud-home.js") > html.indexOf("/static/lunax-workspace.js")
  && html.includes("/static/lunax-hud-home.css"));
const KEYS = ["hud.q.calendar","hud.q.mail","hud.q.task","hud.q.remind","hud.q.phone","hud.q.screen",
  "hud.q.test","hud.q.research","hud.q.note","hud.q.report",
  "hud.ql.calendar","hud.ql.mail","hud.ql.task","hud.ql.remind","hud.ql.phone","hud.ql.screen",
  "hud.ql.test","hud.ql.research","hud.ql.note","hud.ql.report",
  ...["chat","code","agents","tasks","brain","terminal","camera","connect","settings"].map(k => "hud.dock." + k),
  "hud.empty","hud.agents","hud.approvals","hud.providers","hud.bar_ph","hud.home_btn","hud.more",
  ...["connections","camera","phone","notes","inbox","gmail","calendar","approval","task","project",
    "system","now","commands","new_agent","models","core"].map(k => "hud.lbl." + k)];
for (const lang of ["tr", "en", "vi"]) {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, "dashboard", "i18n", lang + ".json"), "utf8"));
  const miss = KEYS.filter(k => !(k in dict));
  check(`i18n/${lang}.json has all hud keys`, miss.length === 0, miss.slice(0, 5).join(", "));
}
check("quick keys referenced by HUD.QUICK", HUD.QUICK.length === 10
  && HUD.QUICK.every(q => q.act === "ask:hud.q." + q.name && q.label === "hud.ql." + q.name));

console.log("");
if (failures) {
  console.log(`FAIL ${failures} check(s)`);
  process.exit(1);
}
console.log("OK - test_lunax_hud_home: all checks passed");
