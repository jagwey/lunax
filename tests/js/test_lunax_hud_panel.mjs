/* Lunax HUD home: "panel" renderer layout + draw smoke tests.
 *
 *   node tests/js/test_lunax_hud_panel.mjs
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

const HUD = require(path.join(ROOT, "dashboard", "lunax-hud-home.js"));
const P = require(path.join(ROOT, "dashboard", "lunax-hud-panel.js"));
const D = require(path.join(ROOT, "dashboard", "lunax-hud-panel-draw.js"));

// ---- Task 3 Step 1 ----
const many = HUD.toHudModel({ nodes: Array.from({ length: 30 }, (_, i) =>
  ({ id: "sess:" + i, kind: "session", session_id: String(i), label: "s" + i, status: "running" })) });
const L = P.layout(many, 1270, 698);
check("panel caps agents", L.items.filter(i => i.act.startsWith("session:")).length === 12);
check("panel overflow", L.overflow === 18 && L.items.some(i => i.act === "go:teams"));
check("panel core", L.items.some(i => i.act === "mind"));
const empty = P.layout(HUD.toHudModel(null), 1270, 698);
check("panel empty ok", empty.items.length > 0);
check("panel no dead acts", L.items.every(i => HUD.parseAction(i.act)));

// ---- extra pins ----
check("panel empty has no overflow item", empty.overflow === 0 && !empty.items.some(i => i.kind === "more"));
check("panel empty no dead acts", empty.items.every(i => HUD.parseAction(i.act)));
check("panel quick + dock present", L.quick.length === HUD.QUICK.length && L.dock.length === HUD.DOCK.length);
check("panel garbage model", P.layout(undefined, 0, 0).items.length > 0);
const inStage = L.items.every(i => i.x >= 0 && i.x <= 1270 && i.y >= 0 && i.y <= 698);
check("panel items inside stage", inStage);
check("panel hit core", P.hitItem(L.items, 640, 330).act === "mind");
check("panel hit quick rect", (P.hitItem(L.items, 990, 208) || {}).act === "ask:hud.q.calendar");
check("panel hit miss", P.hitItem(L.items, 5, 690) === null);
check("panel renderer contract", ["mount", "update", "setActive", "destroy"].every(k => typeof P.renderer[k] === "function"));

// Draw smoke test with a recording fake context: must not throw on empty or full models.
function fakeCtx() {
  const noop = () => {};
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "createRadialGradient") return () => ({ addColorStop: noop });
      return noop;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function scene(model, extra = {}) {
  const lay = P.layout(model, 1270, 698);
  return Object.assign({ t: 1000, e: 1, mx: 640, my: 330, now: new Date(2026, 10, 23), reduced: false, hover: null,
    click: null, L: lay, labels: { wing: "A", core: "B", coreValue: HUD.NO_DATA, task: "T", taskValue: HUD.NO_DATA,
      providers: "P", providerRatio: null, providerValue: "–/–", approvals: "Q", approvalValue: "–", approvalHot: false,
      empty: "E", dock: [], quick: [], month: "M", weekday: "W", clock: "00:00", clockSec: "00:00:00" }, pulses: [] }, extra);
}
let threw = "";
try { D.frame(fakeCtx(), scene(HUD.toHudModel(null))); } catch (e) { threw = String(e); }
check("draw empty model", !threw, threw);
threw = "";
try {
  const s = scene(many, { reduced: true });
  s.hover = s.L.agents[0];
  D.frame(fakeCtx(), s);
} catch (e) { threw = String(e); }
check("draw many agents + callout (reduced)", !threw, threw);

// ---- source hygiene ----
for (const f of ["lunax-hud-panel.js", "lunax-hud-panel-draw.js", "lunax-hud-panel.css"]) {
  const src = fs.readFileSync(path.join(ROOT, "dashboard", f), "utf8");
  check(`${f} under 500 lines`, src.split("\n").length < 500);
  check(`${f} has no em dash`, !src.includes("\u2014"));
  check(`${f} has no Marvel names`, !/stark|iron ?man|marvel|jarvis/i.test(src));
}

console.log(failures ? `\n${failures} failure(s)` : "\nall ok");
process.exit(failures ? 1 : 0);
