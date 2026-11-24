/* Lunax HUD rename (Task 6): no visible Jarvis name left in the HUD theme files, the old
 * core file is gone, the home-style keys exist, and the inline boot script migrates the old
 * stored value without spelling it out.
 *
 *   node tests/js/test_lunax_hud_rename.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond || !detail ? "" : "  [" + detail + "]"}`);
  if (!cond) failures++;
}

const files = ["console.js", "graph.js", "index.html", "lunax-workspace.js", "lunax-hud-core.js", "console.css",
  "style.css", "pet.js", "i18n/tr.json", "i18n/en.json", "i18n/vi.json"];
for (const f of files) {
  const s = fs.readFileSync(path.join(ROOT, "dashboard", f), "utf8");
  const hit = s.replace(/isJarvis/g, "").match(/j\.?a\.?r\.?v\.?i\.?s/i);
  check("no jarvis in " + f, !hit, hit ? hit[0] : "");
}
check("old core gone", !fs.existsSync(path.join(ROOT, "dashboard", "jarvis-core.js")));
check("new core present", fs.existsSync(path.join(ROOT, "dashboard", "lunax-hud-core.js")));

const dicts = {};
for (const lang of ["tr", "en", "vi"]) {
  dicts[lang] = JSON.parse(fs.readFileSync(path.join(ROOT, "dashboard", "i18n", lang + ".json"), "utf8"));
}
const HOME_KEYS = ["home_title", "home_panel", "home_panel_d", "home_orbit", "home_orbit_d",
  "home_net", "home_net_d", "home_off", "home_off_d", "hud_lunax", "hud_lunax_d"];
for (const lang of Object.keys(dicts)) {
  const missing = HOME_KEYS.filter(k => typeof dicts[lang]["settings.theme." + k] !== "string");
  check(`[${lang}] home + hud keys`, !missing.length, missing.join(", "));
  check(`[${lang}] old hud keys removed`, !Object.keys(dicts[lang]).some(k => /hud_j/.test(k)));
  check(`[${lang}] pet hologram keys`, ["title", "desc", "btn"].every(k => typeof dicts[lang]["pet.holo." + k] === "string"));
}
check("T3 tuesday kept", typeof dicts.vi["dr.w2"] === "string" && typeof dicts.vi["nv.wd.tue"] === "string");

const html = fs.readFileSync(path.join(ROOT, "dashboard", "index.html"), "utf8");
check("migration", /'jarvis'/.test(html) === false && /data-hud','lunax'/.test(html));
check("index loads lunax-hud-core.js", /src="\/static\/lunax-hud-core\.js/.test(html));

const core = fs.readFileSync(path.join(ROOT, "dashboard", "lunax-hud-core.js"), "utf8");
check("core: isLunax + isJarvis alias", /isLunax:\s*isLunax/.test(core) && /isJarvis:\s*isLunax/.test(core));
check("core: canvas id + bound flag", core.includes('"lunaxArcCore"') && core.includes("_lunaxBound"));
check("core: migrates legacy stored value", /LEGACY_HUD/.test(core) && /=== LEGACY_HUD/.test(core));

const css = fs.readFileSync(path.join(ROOT, "dashboard", "style.css"), "utf8")
  + fs.readFileSync(path.join(ROOT, "dashboard", "console.css"), "utf8");
check("css uses data-hud lunax", /\[data-hud="lunax"\]/.test(css) && /#lunaxArcCore/.test(css));

const con = fs.readFileSync(path.join(ROOT, "dashboard", "console.js"), "utf8");
check("settings: home-style buttons", ["panel", "orbit", "net", "off"].every(v => con.includes(`homeBtn("${v}"`))
  && con.includes("data-home-style") && /LunaxHud\.setStyle|L\.setStyle\(/.test(con));

if (failures) {
  console.log(`FAIL ${failures} check(s)`);
  process.exit(1);
}
console.log("OK - test_lunax_hud_rename: all checks passed");
