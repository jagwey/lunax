// Run: node tests/js/test_lunax_hud_orbit.mjs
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

const HUD = require(path.join(ROOT, "dashboard/lunax-hud-home.js"));
const R = require(path.join(ROOT, "dashboard/lunax-hud-orbit.js"));

check("renderer contract", ["mount", "update", "setActive", "destroy"].every((k) => typeof R.renderer[k] === "function"));

const many = HUD.toHudModel({ nodes: Array.from({ length: 30 }, (_, i) =>
  ({ id: "sess:" + i, kind: "session", session_id: String(i), label: "s" + i, status: "running" })) });
const L = R.layout(many, 1270, 698);
const agents = L.items.filter((i) => i.act.startsWith("session:")).length;
check("caps agents at 16", agents === 16, String(agents));
check("overflow 14 + go:teams", L.overflow === 14 && L.items.some((i) => i.act === "go:teams"), String(L.overflow));
check("core is mind", L.items.some((i) => i.act === "mind"));
check("empty model gives items", R.layout(HUD.toHudModel(null), 1270, 698).items.length > 0);
check("no dead acts", L.items.every((i) => HUD.parseAction(i.act)));
check("items inside stage", L.items.every((i) => i.x >= 0 && i.x <= 1270 && i.y >= 0 && i.y <= 698));
check("tiny stage ok", R.layout(many, 0, 0).items.length > 0);

if (failures) { console.log(`FAIL ${failures} check(s)`); process.exit(1); }
console.log("OK - lunax hud orbit");
