// Run: node tests/js/test_lunax_ws_checkpoints.mjs
// Turn checkpoints UI: per-turn revert/diff actions, reverted marks, restore confirm text.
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

const Cp = require(path.join(ROOT, "dashboard/lunax-ws-checkpoints.js"));
const t = (k, f) => f;
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const ws = read("dashboard/lunax-workspace.js");
const html = read("dashboard/index.html");
const css = read("dashboard/lunax-workspace.css");
const src = read("dashboard/lunax-ws-checkpoints.js");
const dicts = Object.fromEntries(["tr", "en", "vi"].map((l) => [l, JSON.parse(read(`dashboard/i18n/${l}.json`))]));

const user = (turn, seq) => ({ type: "user_message", raw: { kind: "user_message", seq, data: { turn } } });
const restored = (turn, seq) => ({ type: "checkpoint_restored", raw: { kind: "checkpoint_restored", seq, data: { turn } } });

// turnOf
check("turnOf reads data.turn", Cp.turnOf(user(3, 1)) === 3);
check("turnOf rejects junk", Cp.turnOf(user("x", 1)) === 0 && Cp.turnOf(user(0, 1)) === 0 && Cp.turnOf(null) === 0);

// revertedTurns: restore to 2 reverts 2 and 3 seen before it, not turn 4 sent after
const evs = [user(1, 1), user(2, 2), user(3, 3), restored(2, 4), user(4, 5)];
const rev = Cp.revertedTurns(evs);
check("revert marks turns >= N before the restore", rev[2] && rev[3] && !rev[1]);
check("turn sent after a revert stays live", !rev[4]);
check("no restore, nothing reverted", Object.keys(Cp.revertedTurns([user(1, 1)])).length === 0);

// availableTurns
const avail = Cp.availableTurns({ checkpoints: [{ turn: 1 }, { turn: 4 }, { turn: "bad" }] });
check("available turns map", avail[1] && avail[4] && Object.keys(avail).length === 2);

// renderTurnActions
const live = Cp.renderTurnActions(2, { available: true }, t);
check("live turn: revert + diff buttons", live.includes('data-lx-act="checkpoint-restore"') && live.includes('data-lx-act="checkpoint-diff"') && live.includes('data-lx-turn="2"'));
check("revert label", live.includes("Bu turdan önceye dön"));
const running = Cp.renderTurnActions(2, { available: true, running: true }, t);
check("running: no revert button", !running.includes("checkpoint-restore") && running.includes("checkpoint-diff"));
check("no checkpoint: no buttons (no dead buttons)", Cp.renderTurnActions(2, { available: false }, t) === "");
const gone = Cp.renderTurnActions(2, { available: true, reverted: true }, t);
check("reverted turn: badge, no buttons", gone.includes("lx-cp-badge") && !gone.includes("<button"));
check("busy disables buttons", Cp.renderTurnActions(2, { available: true, busy: true }, t).includes(" disabled"));
check("turn 0 renders nothing", Cp.renderTurnActions(0, { available: true }, t) === "");

// formatConfirm
const files = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.txt`, status: i === 0 ? "added" : (i === 1 ? "deleted" : "modified") }));
const text = Cp.formatConfirm(3, { files, file_count: 10, added: 5, removed: 7 }, t);
check("confirm names the turn and stat", text.includes("Tur 3") && text.includes("10 dosya, +5 -7"));
check("confirm caps the file list", text.includes("f7.txt") && !text.includes("f8.txt") && text.includes("2 dosya daha"));
check("confirm status direction", text.includes("f0.txt (geri gelecek)") && text.includes("f1.txt (silinecek)"));
check("confirm explains ignored files and history", text.includes("node_modules") && text.includes("Sohbet"));
check("confirm with no changes", Cp.formatConfirm(1, { files: [], file_count: 0 }, t).includes("fark yok"));

// renderDiffPanel
const panel = Cp.renderDiffPanel({ diff: "+a\n", file_count: 1, added: 1, removed: 0 }, (d) => `<x>${d}</x>`, t);
check("diff panel uses the workspace diff renderer", panel.includes("<x>+a\n</x>") && panel.includes("1 dosya"));
check("diff panel empty + escaped error", Cp.renderDiffPanel({}, null, t).includes("değişmedi") && Cp.renderDiffPanel({ error: "<b>" }, null, t).includes("&lt;b&gt;"));

// Wiring in lunax-workspace.js
check("dispatcher handles checkpoint acts", ws.includes('act === "checkpoint-restore"') && ws.includes('act === "checkpoint-diff"'));
check("restore previews, confirms, then posts confirmed", /handleCheckpointRestore[\s\S]{0,600}\/preview[\s\S]{0,200}window\.confirm[\s\S]{0,200}\/restore[\s\S]{0,80}confirmed: true/.test(ws));
check("user turn renders checkpoint actions", /lx-msg user[\s\S]{0,400}renderCheckpointActions\(ev/.test(ws));
check("checkpoints reload on session select and meta refresh", /openStream\(sessionId\);\s*\n\s*loadCheckpoints\(\)/.test(ws) && /loadMindGraph\(\), loadCheckpoints\(\)/.test(ws));
check("restore event refreshes meta", /checkpoint_restored: 1/.test(ws));

// index.html, css
const iCp = html.indexOf("/static/lunax-ws-checkpoints.js?v=");
check("helper loads before workspace", iCp > 0 && iCp < html.indexOf("/static/lunax-workspace.js"));
check("workspace js/css versions bumped", /lunax-workspace\.js\?v=([3-9]|\d\d)/.test(html) && /lunax-workspace\.css\?v=([3-9]|\d\d)/.test(html));
check("checkpoint styles exist", css.includes(".lx-cp-acts") && css.includes(".lx-cp-diff"));

// i18n + house rules
const keys = [...new Set([...src.matchAll(/"(lxws\.cp\.[a-z_]+)"/g), ...ws.matchAll(/"(lxws\.cp\.[a-z_]+)"/g)].map((m) => m[1]))];
const missing = keys.filter((k) => !["tr", "en", "vi"].every((l) => typeof dicts[l][k] === "string" && dicts[l][k]));
check("all cp keys in tr/en/vi", keys.length >= 15 && missing.length === 0, missing.join(","));
check("placeholders match across languages", keys.every((k) => {
  const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  return ph(dicts.tr[k]) === ph(dicts.en[k]) && ph(dicts.en[k]) === ph(dicts.vi[k]);
}));
const EM_DASH = String.fromCharCode(0x2014);
check("no em dash", !src.includes(EM_DASH) && !keys.some((k) => ["tr", "en", "vi"].some((l) => String(dicts[l][k]).includes(EM_DASH))));
check("helper under 500 lines, LF", src.split("\n").length < 500 && !src.includes("\r\n"));
check("server module under 500 lines", read("server/lunax_workspace/checkpoints.py").split("\n").length < 500);

if (failures) { console.log(`FAIL ${failures} check(s)`); process.exit(1); }
console.log("OK - lunax ws checkpoints");
