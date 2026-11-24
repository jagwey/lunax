// Run: node tests/js/test_lunax_ws_terminal.mjs
// Interactive PTY terminal UI: toolbar view, pywinpty message, ws URL without token, wiring.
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

const Term = require(path.join(ROOT, "dashboard/lunax-ws-terminal.js"));
const t = (k, f) => f;
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const ws = read("dashboard/lunax-workspace.js");
const html = read("dashboard/index.html");
const css = read("dashboard/lunax-workspace.css");
const src = read("dashboard/lunax-ws-terminal.js");
const dicts = Object.fromEntries(["tr", "en", "vi"].map((l) => [l, JSON.parse(read(`dashboard/i18n/${l}.json`))]));

// Unavailable backend: a clear message, no dead buttons
const missing = Term.renderBar(t, { availability: { available: false, reason: "pywinpty_missing", max: 8, live: 0 }, terminals: [], status: {} });
check("pywinpty missing shows install hint", /pywinpty/.test(missing));
check("unavailable renders no buttons", !/<button/.test(missing));
const unsup = Term.renderBar(t, { availability: { available: false, reason: "unsupported", max: 8, live: 0 }, terminals: [], status: {} });
check("unsupported has its own text", /no PTY support/.test(unsup) && !/<button/.test(unsup));
check("loading state before availability", /Loading/.test(Term.renderBar(t, { terminals: [], status: {} })));

// Tabs and actions
const two = [{ id: "a1", index: 1, exited: false }, { id: "b2", index: 2, exited: true }];
const bar = Term.renderBar(t, { availability: { available: true, max: 8, live: 1 }, terminals: two, active: "a1", status: { a1: "open" } });
check("one tab per terminal", (bar.match(/data-lxpty-act="select"/g) || []).length === 2);
check("tab label uses index", /Shell 1/.test(bar) && /Shell 2/.test(bar));
check("active tab marked", /lx-pty-tab active live/.test(bar));
check("exited tab marked", /lx-pty-tab exited/.test(bar));
check("new, restart and kill buttons", /data-lxpty-act="new"/.test(bar) && /data-lxpty-act="restart"/.test(bar) && /data-lxpty-act="kill"/.test(bar));
const full = Term.renderBar(t, { availability: { available: true, max: 2, live: 2 }, terminals: two, active: "a1", status: {} });
check("at the cap the new button becomes a note", !/data-lxpty-act="new"/.test(full) && /Limit of 2/.test(full));
const lost = Term.renderBar(t, { availability: { available: true, max: 8, live: 1 }, terminals: two, active: "a1", status: { a1: "lost" } });
check("lost connection offers reconnect", /data-lxpty-act="reconnect"/.test(lost));
const empty = Term.renderBar(t, { availability: { available: true, max: 8, live: 0 }, terminals: [], status: {} });
check("empty session explains itself", /No terminal yet/.test(empty) && !/data-lxpty-act="kill"/.test(empty));
check("labels are escaped", !/<script/.test(Term.renderBar((k, f) => (k === "lxws.term.tab" ? "<script>{n}" : f),
  { availability: { available: true, max: 8, live: 1 }, terminals: [two[0]], active: "a1", status: {} })));

// URL and backoff
const u = Term.wsUrl({ protocol: "https:", host: "lunax.local:8443" }, "s 1", "t1");
check("https maps to wss", u.startsWith("wss://lunax.local:8443/"));
check("http maps to ws", Term.wsUrl({ protocol: "http:", host: "127.0.0.1:8000" }, "s", "t").startsWith("ws://127.0.0.1:8000/"));
check("ws path encodes ids", u.endsWith("/sessions/s%201/terminals/t1/ws"));
check("no token or ticket in the URL", !/[?&](token|ticket|key)=/.test(u) && !u.includes("?"));
check("retry backoff grows", Term.retryDelay(0) === 500 && Term.retryDelay(2) === 2000);
check("retry backoff capped at 10s", Term.retryDelay(30) === 10000);
check("ticket sent as the first message", /type:\s*"auth"/.test(src) && /ticket/.test(src));

// i18n: every key used exists in tr, en and vi
const keys = [...new Set([...src.matchAll(/"(lxws\.term\.[a-z_]+)"/g)].map((m) => m[1]))];
check("module uses lxws.term keys", keys.length >= 10, String(keys.length));
for (const lang of ["tr", "en", "vi"]) {
  const miss = keys.filter((k) => typeof dicts[lang][k] !== "string" || !dicts[lang][k]);
  check(`${lang} has all terminal keys`, miss.length === 0, miss.join(","));
}
const wsKeys = [...ws.matchAll(/"(lxws\.term\.[a-z_]+)"/g)].map((m) => m[1]);
check("workspace terminal keys exist", wsKeys.every((k) => dicts.en[k] && dicts.tr[k] && dicts.vi[k]), wsKeys.join(","));

// Wiring
const iTerm = html.indexOf("/static/lunax-ws-terminal.js?v=");
const iWs = html.indexOf("/static/lunax-workspace.js?v=");
check("index loads terminal before workspace", iTerm > 0 && iWs > iTerm);
check("workspace has the pty slot", ws.includes('id="lxPtySlot"'));
check("workspace detaches before re-render", /S\.ptyCtl\.detach\(\)/.test(ws) && /S\.ptyCtl\.attach\(slot/.test(ws));
check("css styles the terminal", /\.lx-pty-slot/.test(css) && /\.lx-pty-tab/.test(css));

// House rules
for (const [name, text] of [["module", src], ["css", css], ["test", read("tests/js/test_lunax_ws_terminal.mjs")]]) {
  check(`${name} has no em dash`, !text.includes(String.fromCharCode(0x2014)));
}
check("module under 500 lines", src.split("\n").length < 500);

console.log(failures ? `\n${failures} FAIL` : "\nall ok");
process.exit(failures ? 1 : 0);
