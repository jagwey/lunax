// Run: node tests/js/test_lunax_hud_net.mjs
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
const R = require(path.join(ROOT, "dashboard/lunax-hud-net.js"));

check("renderer contract", ["mount", "update", "setActive", "destroy"].every((k) => typeof R.renderer[k] === "function"));

const many = HUD.toHudModel({ nodes: Array.from({ length: 30 }, (_, i) =>
  ({ id: "sess:" + i, kind: "session", session_id: String(i), label: "s" + i, status: "running" })) });
const L = R.layout(many, 1270, 698);
const agents = L.items.filter((i) => i.act.startsWith("session:")).length;
check("caps agents at 24", agents === 24, String(agents));
check("overflow 6 + go:teams", L.overflow === 6 && L.items.some((i) => i.act === "go:teams"), String(L.overflow));
check("core is mind", L.items.some((i) => i.act === "mind"));
check("empty model gives items", R.layout(HUD.toHudModel(null), 1270, 698).items.length > 0);
check("no dead acts", L.items.every((i) => HUD.parseAction(i.act)));

// Provider hubs: one per provider, act go:models, agents grouped under their hub.
const withHubs = Object.assign({}, many, {
  providers: [{ id: "claude", label: "Claude Code", ready: true }, { id: "codex", label: "Codex", ready: false }],
  agents: many.agents.map((a, i) => Object.assign({}, a, { provider: i % 2 ? "codex" : "claude" })),
});
const H = R.layout(withHubs, 1270, 698);
check("hub per provider", H.items.filter((i) => i.kind === "hub" && i.act === "go:models").length === 2);
check("agents linked to hub", H.items.filter((i) => i.kind === "agent").every((i) => i.hub && i.hub.provider.id === i.agent.provider));
check("tiny stage ok", R.layout(many, 0, 0).items.length > 0);

if (failures) { console.log(`FAIL ${failures} check(s)`); process.exit(1); }
console.log("OK - lunax hud net");
