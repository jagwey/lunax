/* Workspace button fixes: login screen, panel fallback, custom model, permission modes,
 * and the loopback-only phone pairing QR on the login screen.
 *
 *   node tests/js/test_lunax_ws_fixes.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const LX = require(path.join(ROOT, "dashboard", "lunax-workspace.js"));
const ws = read("dashboard/lunax-workspace.js");
const panel = read("dashboard/rei-panel.js");
const app = read("dashboard/app.js");
const dicts = ["tr", "en", "vi"].map((l) => [l, JSON.parse(read(`dashboard/i18n/${l}.json`))]);

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond || !detail ? "" : "  [" + detail + "]"}`);
  if (!cond) failures++;
}

// 1. Login button opens the real login overlay, not the home page.
check("open-login calls openLoginScreen", ws.includes('act === "open-login") { openLoginScreen(); }'));
check("openLoginScreen opens #authOverlay when not signed in",
  /async function openLoginScreen\(\)[\s\S]{0,600}getElementById\("authOverlay"\)[\s\S]{0,400}classList\.add\("open"\)/.test(ws));
check("open-login no longer routes to home", !ws.includes('act === "open-login") { setMode("classic", "brain")'));

// 2. Panel buttons work without .hud-top-right.
check("rei-panel exposes LunaxPanels before the nav-bar early return",
  panel.indexOf("window.LunaxPanels") > 0 && panel.indexOf("window.LunaxPanels") < panel.indexOf('querySelector(".hud-top-right")'));
check("openClassicOverlay falls back to LunaxPanels then a real page",
  ws.includes("window.LunaxPanels.open(kind)") && ws.includes('setMode("classic", kind === "camera" ? "camera" : "settings")'));
check("old 'panel not loaded' dead-end toast is gone", !ws.includes("modül paneli henüz yüklenmedi"));
check("setMode classic supports camera target", ws.includes('target === "camera"') && ws.includes('go("camera")'));

// 3. Dead devices branch removed.
check('dead mode === "devices" branch removed', !ws.includes('mode === "devices"'));

// 4. Custom model option.
const none = LX.buildModelOptions([], "", { def: "D", other: "O" });
check("no models: default + Other", none.includes('<option value="" selected>D</option>') && none.includes(`value="${LX.CUSTOM_MODEL_VALUE}"`));
const some = LX.buildModelOptions(["a", "b"], "b", { other: "O" });
check("listed model stays selected, Other appended", some.includes('value="b" selected') && some.endsWith(">O</option>") && !some.includes('value=""'));
const custom = LX.buildModelOptions(["a"], "my-model", { other: "O" });
check("custom current model is kept and selected", custom.includes('value="my-model" selected'));
const esc = LX.buildModelOptions([], "<x>", {});
check("custom model value is escaped", !esc.includes("<x>") && esc.includes("&lt;x&gt;"));
const on = LX.buildModelOptions(["a"], "", { customOn: true });
check("custom mode with empty value selects Other", on.includes(`value="${LX.CUSTOM_MODEL_VALUE}" selected`));
check("custom model text input wired", ws.includes('id="lxCompModelCustom"') && ws.includes('t.id === "lxCompModelCustom") S.composerModel'));
check("provider list reload keeps a typed model", ws.includes("if (S.composerModelCustom) return;"));

// 5. Permission modes: honest label + Full access option.
check("supervised label is honest", LX.permissionModeLabelTr("supervised") === "Güvenli");
check("composer offers autonomous (full access)", ws.includes('<option value="autonomous"'));
check("autonomous passes through to the API", ws.includes('key === "autonomous"'));

// 6. Login screen pairing QR comes from the loopback-only route.
check("login screen fetches /lunax/login-pair", app.includes('fetch("/lunax/login-pair"'));
check("login QR is only drawn when the server says available", app.includes("if (!d || !d.available || !d.payload) return;"));
check("login screen never calls the token route itself", !/authOverlay[\s\S]{0,3000}fetch\("\/lunax\/token"/.test(app));

// i18n keys exist in all three dictionaries.
const keys = ["lxws.open_login", "lxws.login_already", "lxws.model_default", "lxws.model_other", "lxws.model_custom_ph",
  "lxws.perm.supervised", "lxws.perm.supervised_hint", "lxws.perm.autonomous", "auth.pair_title", "auth.pair_code"];
for (const [l, d] of dicts) {
  const miss = keys.filter((k) => !(k in d));
  check(`${l}.json has all new keys`, miss.length === 0, miss.join(", "));
  check(`${l}.json new values have no em dash`, keys.every((k) => !String(d[k] || "").includes("\u2014")));
}
// Older lines in these files predate the rule; check only the blocks this change added.
const seg = (src, a, n) => { const i = src.indexOf(a); return i < 0 ? "" : src.slice(i, i + n); };
const added = [seg(ws, "async function openLoginScreen", 900), seg(ws, "function buildModelOptions", 900),
  seg(panel, "window.LunaxPanels", 600), seg(app, "// Phone pairing QR on the login screen", 2200)];
check("new blocks found", added.every((x) => x.length > 0));
check("no em dash in the added JS blocks", !added.some((x) => x.includes("\u2014")));

console.log(failures ? `\n${failures} FAIL` : "\nall ok");
process.exit(failures ? 1 : 0);
