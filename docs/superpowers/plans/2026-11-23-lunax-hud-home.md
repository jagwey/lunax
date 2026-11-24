# Lunax HUD Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Lunax workspace home a full-screen, live, fully interactive HUD of the running agents, with three selectable styles (`panel`, `orbit`, `net`) plus `off`, and remove every visible Jarvis/T3 name.

**Architecture:** A new core module `lunax-hud-home.js` owns the HUD layer, the graph → model adapter, the action dispatcher and the style switch. Each style is its own renderer file. `lunax-workspace.js` only gains a small bridge (graph subscribe, page/session/approval actions) and a `"hud"` center view. Settings gets a "Home screen" segment.

**Tech Stack:** Vanilla JS (UMD pattern like `lunax-workspace.js`), Canvas 2D, CSS, Node test scripts in `tests/js/`, i18n JSON dictionaries.

**Spec:** `docs/superpowers/specs/2026-11-23-lunax-hud-home-design.md`

## Global Constraints

- Vanilla JS, no build step, **every new or touched-new file under 500 lines**.
- All new screen text goes through `t()` with keys in `dashboard/i18n/tr.json`, `en.json` and `vi.json`. `tests/js/test_i18n.mjs` must still pass.
- No Marvel/Stark/Iron Man names, logos or suit silhouette anywhere.
- No fake numbers: a widget without a data source shows `-` or hides.
- Canvas loops stop when the tab is hidden or the HUD is not on screen.
- `prefers-reduced-motion: reduce` turns off the sweep and pulse animation but keeps the layout.
- Do not rename the Vietnamese "T3" (Tuesday: `dr.w2`, `nv.wd.tue`), internal server labels like "T3 phần J", or the voice wake words in `voice-*.js`. "jarvis" stays a wake word.
- No new server endpoints. Reuse `/mind-graph`, `/mind-stream` and the existing approval and session calls.
- Style key: `localStorage` `lunax.home.style`, values `panel | orbit | net | off`, default `panel`.
- HUD theme key: `localStorage` `lunax.hud`. Stored value `jarvis` migrates to `lunax`. The attribute becomes `data-hud="lunax"`.
- Never edit `VERSION` or `CHANGELOG*`. Add `changelog.d/lunax-hud-home.md` (`bump: minor`).
- Code identifiers in English. The em dash (U+2014) never appears in new text.
- Commit only when the owner asks. The commit steps below run only after that approval.

## Review Focus

1. **Zero agents / no graph yet** (server down, first load). The HUD renders its frame with "-" counts and an empty-state line, never throws, and never shows mockup numbers. Pinned in Task 2 (`toHudModel(null)`) and in each renderer's `layout` test with an empty model.
2. **Many agents (40+ sessions).** Layouts cap the visible nodes (panel 12, orbit 16, net 24) and show a "+N" overflow hotspot that opens `teams`. Pinned in Tasks 3 to 5.
3. **Small window.** Below 900px wide, `panel` falls back to `orbit`; below 600px, to `net`. The stored choice is not overwritten. Pinned in Task 2 (`resolveStyle`).
4. **Old stored values.** `lunax.hud = "jarvis"` and an unknown `lunax.home.style` both resolve without breaking the theme (`lunax` and `panel`). Pinned in Tasks 2 and 6.
5. **Quick command clicked with no project selected.** `ask:` goes to the main Lunax chat (`window.ReiSend`), not the workspace composer, so the "select a project" warning never blocks it. If `ReiSend` is missing, the text lands in `#chatInput` and gets focus. Pinned in Task 2 (`dispatch` with a missing `send`).

---

## File Structure

| File | Responsibility |
|---|---|
| `dashboard/lunax-hud-home.js` (new) | HUD core: style registry, `toHudModel`, `resolveStyle`, `parseAction`, `dispatch`, `hitTest`, mount/unmount, visibility pause, reduced motion, bottom command bar, "Ana ekran" button |
| `dashboard/lunax-hud-panel.js` (new) | `panel` renderer, from mockup v4. If it passes 450 lines, move the canvas drawing into `lunax-hud-panel-draw.js` |
| `dashboard/lunax-hud-orbit.js` (new) | `orbit` renderer, from mockup v2 |
| `dashboard/lunax-hud-net.js` (new) | `net` renderer, from mockup v1 |
| `dashboard/lunax-hud-home.css` (new) | layer, panels, dock, tooltip/toast, bottom bar, reduced-motion rules |
| `dashboard/lunax-hud-core.js` (rename of `jarvis-core.js`) | theme HUD controller (`window.reiHud`), value `lunax` |
| `dashboard/lunax-workspace.js` | bridge methods, `"hud"` center view, visible-name cleanup |
| `dashboard/console.js` | `renderThemeBox`: home-style segment, HUD label rename |
| `dashboard/graph.js`, `console.css`, `style.css`, `index.html` | `jarvis` → `lunax` identifiers and selectors, script tags |
| `dashboard/i18n/{tr,en,vi}.json` | `hud.*` keys, `settings.theme.home_*` keys, renamed HUD labels |
| `tests/js/test_lunax_hud_home.mjs` (new) | core + renderer layout tests |
| `tests/js/test_lunax_hud_rename.mjs` (new) | no visible Jarvis/T3 strings, migration |
| `changelog.d/lunax-hud-home.md` (new) | release note |

Mockup sources (session scratchpad, copy the drawing code from here):
`C:\Users\Osman\AppData\Local\Temp\claude\f8b2fb0aa2731b63\51bc39c9-0bc2-466c-9314-6de6bfae0c9b\scratchpad\lunax-home-v4.html` (panel), `...\lunax-home-v2.html` (orbit), `...\lunax-home-mockup.html` (net).

## Action strings (shared by every task)

One string format for every hotspot, DOM (`data-hud-act`) or canvas (`hitTest` result):

| Action | Effect (in `dispatch`) |
|---|---|
| `go:<navId>` | `ws.openPage(navId)`: leave workspace mode, `Alpine.store("nav").go(navId)` |
| `ask:<i18nKey>` | `send(t(key))` through `window.ReiSend` after `ws.openPage("chat")`; fallback: fill `#chatInput` and focus |
| `say:<text>` | same as `ask:` but with raw text (bottom bar) |
| `code` | `ws.setCenterView("chat")` (workspace code area) |
| `mind` | `ws.setCenterView("mind")` |
| `session:<sessionId>` | `ws.selectSession(sessionId)` then center view `chat` |
| `decide:approve:<id>` / `decide:deny:<id>` | `ws.decide(id, "approve"|"deny")` |
| `new` | `ws.newSession()` |
| `camera` | `ws.setMode("classic", "mascot")` (opens the real camera panel) |

Dock mapping (panel style, and the bottom row of orbit and net): SOHBET `go:chat`, KOD `code`, AJANLAR `go:teams`, GÖREVLER `go:tasks`, BEYİN `go:files`, TERMİNAL `go:terminal`, KAMERA `camera`, BAĞLANTI `go:mcp`, AYARLAR `go:settings`.

Quick commands (i18n keys, Turkish copy from mockup v4): `hud.q.calendar` "Bugünkü takvimimi göster", `hud.q.mail` "Okunmamış maillerimi özetle", `hud.q.task` "Yeni görev ekle", `hud.q.remind` "Bana hatırlatıcı kur", `hud.q.phone` "Telefonumu bağla", `hud.q.screen` "Ekranıma bak ve özetle", `hud.q.test` "Projeyi test et", `hud.q.research` "İnternette araştır", `hud.q.note` "Bunu not al", `hud.q.report` "Günün raporunu hazırla". Each has a label key `hud.ql.<name>` (Takvimim, Mail özeti, Yeni görev, Hatırlat, Telefon, Ekranı oku, Kod çalıştır, Araştır, Not al, Günlük rapor).

---

### Task 1: Workspace bridge and `"hud"` center view

**Files:**
- Modify: `dashboard/lunax-workspace.js` (app API object near the end, `setCenterView` at 724, `setMode` at 735, `renderCenterPanel` at 2128, `render` at 2762, visible strings at 2, 1985, 2095, 2440-2443)
- Test: `tests/js/test_lunax_hud_home.mjs` (create, bridge section)

**Interfaces:**
- Produces on `window.LunaxWorkspace.app` (and the exported `api` for tests):
  - `normalizeCenterView(v: string) -> "hud" | "mind" | "chat"` (exported pure helper, unknown → `"chat"`)
  - `createGraphBus() -> { emit(graph), subscribe(fn) -> unsubscribe, last() }` (exported pure helper)
  - `app.getGraph() -> object | null` (last `S.mindGraph`)
  - `app.onGraph(fn: (graph) => void) -> () => void` (calls `fn` right away if a graph exists)
  - `app.openPage(navId: string) -> void` (`setMode("classic")` then `nav.go(navId)`)
  - `app.selectSession(sessionId: string) -> Promise<void>` (wraps `selectSession(id, true)`)
  - `app.decide(approvalId: string, decision: "approve"|"deny") -> Promise<void>` (wraps `handleDecideApproval`)
  - `app.newSession() -> void` (reuses the handler of the existing new-session button in the left panel)
  - `app.setMode`, `app.setCenterView` (already there; `setCenterView` now accepts `"hud"`)
  - DOM event `lunax-hud-view` on `window` with `detail: { on: boolean }` whenever the center view enters or leaves `"hud"`

- [ ] **Step 1: Write the failing test**

```js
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
const src = fs.readFileSync(path.join(ROOT, "dashboard", "lunax-workspace.js"), "utf8");
check("no visible JARVIS", !/J\.A\.R\.V\.I\.S|T3 ×/.test(src));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/js/test_lunax_hud_home.mjs`
Expected: FAIL, `normalizeCenterView is not a function`.

- [ ] **Step 3: Implement the bridge**

`setCenterView` uses `normalizeCenterView`. `"hud"` also opens the mind stream. Wherever `S.mindGraph` is assigned (`loadMindGraph` ~858, `openMindStream` ~1082), call `graphBus.emit(S.mindGraph)`. In `render`, when `S.centerView === "hud"`, add body class `lx-hud-on` (CSS hides the three panes) and skip pane rendering. Fire `lunax-hud-view` on every change. The stored `lunax.workspace.center` may now be `hud`. Rename the visible strings: header to "Lunax Çalışma Alanı", line 2095 to "Lunax ·", line 2443 to "Lunax Telemetri", top comment to "Lunax Workspace". These go through existing patterns; do not add new bare Vietnamese.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/js/test_lunax_hud_home.mjs && node tests/js/test_lunax_workspace_ui.mjs`
Expected: both print 0 failures.

- [ ] **Step 5: Commit** (only after owner approval)

```bash
git add dashboard/lunax-workspace.js tests/js/test_lunax_hud_home.mjs
git commit -m "feat(workspace): expose HUD bridge and hud center view"
```

---

### Task 2: HUD core `lunax-hud-home.js`

**Files:**
- Create: `dashboard/lunax-hud-home.js`, `dashboard/lunax-hud-home.css`
- Modify: `dashboard/index.html` (after line 1270: the CSS link, then `lunax-hud-home.js?v=1` and the three renderer scripts)
- Modify: `dashboard/i18n/{tr,en,vi}.json` (`hud.*` keys: quick commands, dock labels `hud.dock.*`, `hud.empty`, `hud.agents`, `hud.approvals`, `hud.providers`, `hud.bar_ph`, `hud.home_btn`, `hud.more`)
- Test: `tests/js/test_lunax_hud_home.mjs` (core section)

**Interfaces:**
- Consumes: Task 1 `LunaxWorkspace.app.*`, `window.ReiSend(text)`, `Alpine.store("nav")`, `window.t`.
- Produces `window.LunaxHud` (also `module.exports`):
  - `STYLES = ["panel","orbit","net","off"]`, `STORAGE_KEY = "lunax.home.style"`
  - `getStyle() -> string`, `setStyle(name) -> void` (persists and fires `lunax-home-style-change` with `detail.style`)
  - `resolveStyle(stored: string, width: number) -> "panel"|"orbit"|"net"|"off"` (unknown → `panel`; `panel` <900 → `orbit`; `panel|orbit` <600 → `net`; `off` stays `off`)
  - `toHudModel(graph | null) -> { agents: Agent[], approvals: Approval[], providers: Provider[], summary: Summary, feed: string[] }`
    - `Agent = { id, sessionId, label, provider, model, status, activity, approvals, act }`, `act = "session:<sessionId>"`, built from nodes of kind `session` and `subagent`, running/planning/awaiting_approval first
    - `Approval = { id, label, sessionId, approveAct, denyAct }` from kind `approval`
    - `Provider = { id, label, ready }` from kind `provider`
    - `Summary = { activeAgents, runningCommands, pendingApprovals, readyProviders, totalProviders }`, each `number | null` (`null` when the graph is missing, so the UI renders "-")
  - `parseAction(str) -> { type, arg, arg2 } | null`
  - `dispatch(str, deps?) -> boolean` where `deps = { ws, nav, send, t, doc }` defaults to the globals (tests inject fakes)
  - `hitTest(items: {x,y,r,act}[], x, y) -> string | null` (nearest item whose radius contains the point)
  - `register(name, renderer)` where `renderer = { mount(root, api), update(model), setActive(on: boolean), destroy() }` and `api = { dispatch, t, reducedMotion: boolean, hitTest }`
  - `mount()`/`unmount()`: mount on `lunax-hud-view` with `on:true` when style is not `off`

- [ ] **Step 1: Write the failing tests**

```js
const HUD = require(path.join(ROOT, "dashboard", "lunax-hud-home.js"));
check("resolve default", HUD.resolveStyle("weird", 1400) === "panel");
check("resolve panel narrow", HUD.resolveStyle("panel", 800) === "orbit");
check("resolve tiny", HUD.resolveStyle("orbit", 500) === "net");
check("resolve off", HUD.resolveStyle("off", 400) === "off");
const empty = HUD.toHudModel(null);
check("empty agents", empty.agents.length === 0 && empty.summary.activeAgents === null);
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
check("summary", m.summary.pendingApprovals === 1);
check("parse go", HUD.parseAction("go:tasks").type === "go");
check("parse decide", HUD.parseAction("decide:deny:7").arg2 === "7");
check("parse junk", HUD.parseAction("") === null);
const calls = [];
const ws = { openPage: id => calls.push("page:" + id), setCenterView: v => calls.push("view:" + v),
  selectSession: id => calls.push("sel:" + id), decide: (i, d) => calls.push(d + ":" + i),
  newSession: () => calls.push("new"), setMode: (m, t) => calls.push(m + ":" + t) };
const deps = { ws, send: s => calls.push("send:" + s), t: k => "T(" + k + ")" };
HUD.dispatch("go:tasks", deps); HUD.dispatch("code", deps); HUD.dispatch("camera", deps);
HUD.dispatch("ask:hud.q.mail", deps); HUD.dispatch("decide:approve:9", deps);
check("dispatch calls", JSON.stringify(calls) === JSON.stringify(
  ["page:tasks","view:chat","classic:mascot","page:chat","send:T(hud.q.mail)","approve:9"]));
const input = { value: "", focus() { this.f = true; } };
HUD.dispatch("say:merhaba", { ws, send: null, t: k => k, doc: { getElementById: () => input } });
check("send fallback", input.value === "merhaba" && input.f);
check("hit", HUD.hitTest([{ x: 10, y: 10, r: 5, act: "new" }], 12, 11) === "new");
check("miss", HUD.hitTest([{ x: 10, y: 10, r: 5, act: "new" }], 40, 40) === null);
```

- [ ] **Step 2: Run to verify it fails**

Run: `node tests/js/test_lunax_hud_home.mjs`
Expected: FAIL, `Cannot find module ... lunax-hud-home.js`.

- [ ] **Step 3: Implement the core**

UMD wrapper like `lunax-workspace.js`. Mounting adds `#lunax-hud-root` inside `#lunax-workspace-root`. The core owns:
- the bottom command bar: input with placeholder `t("hud.bar_ph")`; Enter dispatches `say:<text>`;
- the shared tooltip/toast (`data-hud-tip`);
- one delegated click listener for `[data-hud-act]`;
- `visibilitychange` → `renderer.setActive(false|true)`;
- a `resize` re-run of `resolveStyle` that swaps the renderer without saving;
- the "Ana ekran" button (`t("hud.home_btn")`), added to the workspace header, which calls `setCenterView("hud")`.

`reducedMotion` comes from `matchMedia("(prefers-reduced-motion: reduce)")`. Model updates come from `LunaxWorkspace.app.onGraph(g => renderer.update(toHudModel(g)))`.

- [ ] **Step 4: Run to verify it passes**

Run: `node tests/js/test_lunax_hud_home.mjs && node tests/js/test_i18n.mjs`
Expected: 0 failures in both.

- [ ] **Step 5: Commit** (only after owner approval)

```bash
git add dashboard/lunax-hud-home.js dashboard/lunax-hud-home.css dashboard/index.html dashboard/i18n tests/js/test_lunax_hud_home.mjs
git commit -m "feat(hud): add Lunax HUD core with model adapter and action dispatcher"
```

---

### Task 3: `panel` renderer (mockup v4)

**Files:**
- Create: `dashboard/lunax-hud-panel.js` (plus `lunax-hud-panel-draw.js` if it goes over 450 lines)
- Modify: `dashboard/lunax-hud-home.css` (panel classes, prefix `.lxh-p-`)
- Test: `tests/js/test_lunax_hud_home.mjs` (panel section)

**Interfaces:**
- Consumes: `LunaxHud.register`, `api.dispatch`, `api.hitTest`, `api.t`, `api.reducedMotion`, `HudModel` from Task 2.
- Produces: `LunaxHudPanel = { renderer, layout(model, w, h) -> { items: {x,y,r,act}[], overflow: number } }`, registered as `"panel"`.

Layout from v4 on a 1270x698 stage scaled to fit:
- top ruler;
- left widgets: connections → `go:mcp`, camera row → `camera`, phone row → `ask:hud.q.phone`, notes → `go:files`;
- central core at (640,330) → `mind`;
- agent wing on the left, max 12 agents, then a "+N" item → `go:teams`;
- quick-command list on the right (`ask:hud.q.*`);
- right panels:
  - inbox: Gmail → `ask:hud.q.mail`, Takvim → `ask:hud.q.calendar`, Onay → first approval's `approveAct`, Görev → `go:tasks`;
  - project → `code`;
  - system → `go:usage`;
- task dial → `go:tasks`; date dial → `ask:hud.q.calendar`;
- "+ YENİ AJAN" → `new`;
- the 9-button dock.

Panels sit at idle opacity .38 and reach full opacity when the mouse comes near. Numbers come only from `model.summary`; when a value is `null`, show "-". Disk and notes placeholders are dropped.

- [ ] **Step 1: Write the failing test**

```js
const P = require(path.join(ROOT, "dashboard", "lunax-hud-panel.js"));
const many = HUD.toHudModel({ nodes: Array.from({ length: 30 }, (_, i) =>
  ({ id: "sess:" + i, kind: "session", session_id: String(i), label: "s" + i, status: "running" })) });
const L = P.layout(many, 1270, 698);
check("panel caps agents", L.items.filter(i => i.act.startsWith("session:")).length === 12);
check("panel overflow", L.overflow === 18 && L.items.some(i => i.act === "go:teams"));
check("panel core", L.items.some(i => i.act === "mind"));
check("panel empty ok", P.layout(HUD.toHudModel(null), 1270, 698).items.length > 0);
check("panel no dead acts", L.items.every(i => HUD.parseAction(i.act)));
```

- [ ] **Step 2: Run to verify it fails**

Run: `node tests/js/test_lunax_hud_home.mjs`
Expected: FAIL, `Cannot find module ... lunax-hud-panel.js`.

- [ ] **Step 3: Implement** by porting the v4 drawing into `renderer.mount/update/setActive/destroy`. The DOM panels get `data-hud-act`. Canvas hotspots come from `layout().items`. `setActive(false)` cancels the rAF loop. With `reducedMotion`, draw one static frame per `update`.

- [ ] **Step 4: Run to verify it passes**

Run: `node tests/js/test_lunax_hud_home.mjs`
Expected: 0 failures.

- [ ] **Step 5: Commit** (only after owner approval): `git commit -m "feat(hud): add panel home style"`

---

### Task 4: `orbit` renderer (mockup v2)

**Files:** Create `dashboard/lunax-hud-orbit.js`. Modify `lunax-hud-home.css` (prefix `.lxh-o-`). Test in `tests/js/test_lunax_hud_home.mjs`.

**Interfaces:** Same contract as Task 3: `LunaxHudOrbit = { renderer, layout(model, w, h) }`, registered as `"orbit"`.

Layout:
- degree ring and radar sweep (no sweep with reduced motion);
- up to 16 agents on orbit slots, then "+N" → `go:teams`;
- core → `mind`;
- four corner panels that assemble on mouse approach:
  - agents summary → `go:teams`;
  - approvals list with approve/deny acts;
  - providers → `go:models`;
  - quick commands → `ask:hud.q.*`;
- a bottom row with the same 9 dock acts.

- [ ] **Step 1: Write the failing test**: the same five checks as Task 3, using `require(".../lunax-hud-orbit.js")`, a cap of 16 and overflow 14.
- [ ] **Step 2: Run** `node tests/js/test_lunax_hud_home.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** by porting v2 into the renderer contract.
- [ ] **Step 4: Run.** Expected: 0 failures.
- [ ] **Step 5: Commit** (only after owner approval): `git commit -m "feat(hud): add orbit home style"`

---

### Task 5: `net` renderer (mockup v1)

**Files:** Create `dashboard/lunax-hud-net.js`. Modify `lunax-hud-home.css` (prefix `.lxh-n-`). Test in `tests/js/test_lunax_hud_home.mjs`.

**Interfaces:** `LunaxHudNet = { renderer, layout(model, w, h) }`, registered as `"net"`.

Layout:
- core → `mind`;
- one hub per provider → `go:models`;
- up to 24 agent bots linked to their provider hub, with pulses along the links (pulses off with reduced motion);
- "+N" → `go:teams`;
- a compact dock row.

- [ ] **Step 1: Write the failing test**: the same five checks, with a cap of 24 and overflow 6.
- [ ] **Step 2: Run.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement** by porting v1 into the renderer contract.
- [ ] **Step 4: Run.** Expected: 0 failures.
- [ ] **Step 5: Commit** (only after owner approval): `git commit -m "feat(hud): add net home style"`

---

### Task 6: Settings home-style segment and Jarvis → Lunax rename

**Files:**
- Modify: `dashboard/console.js:8503-8560` (`renderThemeBox`)
- Rename: `dashboard/jarvis-core.js` → `dashboard/lunax-hud-core.js`. Inside it: value `lunax`, `isLunax()` (keep `isJarvis` as an alias for one release), canvas id `lunaxArcCore`, `_lunaxBound`.
- Modify: `dashboard/index.html:52` (inline script sets `data-hud="lunax"` and migrates stored `jarvis` to `lunax`), `index.html:1098` (script path)
- Modify: `dashboard/graph.js:31,62,132-140` (`CAT_COLORS_LUNAX`, `INK_LUNAX`, `_isLunaxHud`, attribute `lunax`)
- Modify: `dashboard/console.css:4595-4615`, `dashboard/style.css:5375-5535` (`[data-hud="jarvis"]` → `[data-hud="lunax"]`, `#jarvisArcCore` → `#lunaxArcCore`, comment header)
- Modify: `dashboard/i18n/{tr,en,vi}.json`:
  - rename `settings.theme.hud_jarvis*` → `settings.theme.hud_lunax*`, values "Lunax HUD" plus a short description with no Arc/Jarvis words;
  - add `settings.theme.home_title`, `home_panel`, `home_panel_d`, `home_orbit`, `home_orbit_d`, `home_net`, `home_net_d`, `home_off`, `home_off_d`.
- Test: create `tests/js/test_lunax_hud_rename.mjs`

**Interfaces:**
- Consumes: `LunaxHud.getStyle/setStyle/STYLES` (Task 2).
- Produces: `window.reiHud.mode() -> "lunax" | "classic"`. The segment buttons use `data-home-style="<name>"` and call `LunaxHud.setStyle(name)`.

- [ ] **Step 1: Write the failing test**

```js
const files = ["console.js","graph.js","index.html","lunax-workspace.js","lunax-hud-core.js","console.css","style.css",
  "i18n/tr.json","i18n/en.json","i18n/vi.json"];
for (const f of files) {
  const s = fs.readFileSync(path.join(ROOT, "dashboard", f), "utf8");
  check("no jarvis in " + f, !/j\.?a\.?r\.?v\.?i\.?s/i.test(s.replace(/isJarvis/g, "")));
}
check("old core gone", !fs.existsSync(path.join(ROOT, "dashboard", "jarvis-core.js")));
const en = JSON.parse(fs.readFileSync(path.join(ROOT, "dashboard/i18n/en.json"), "utf8"));
check("home keys", ["home_title","home_panel","home_orbit","home_net","home_off"].every(k => en["settings.theme." + k]));
check("T3 tuesday kept", typeof JSON.parse(fs.readFileSync(path.join(ROOT, "dashboard/i18n/vi.json"), "utf8"))["dr.w2"] === "string");
const html = fs.readFileSync(path.join(ROOT, "dashboard/index.html"), "utf8");
check("migration", /'jarvis'/.test(html) === false && /data-hud','lunax'/.test(html));
```

The migration check means the inline script compares against the old value through a variable such as `h==='j'+'arvis'`, or reads it through `LEGACY_HUD`. Keep the literal out of the file so the grep test can stay strict.

- [ ] **Step 2: Run to verify it fails**

Run: `node tests/js/test_lunax_hud_rename.mjs`
Expected: FAIL on several files.

- [ ] **Step 3: Implement** the rename and the segment. The segment renders below the HUD theme buttons with four cards, highlights the current `LunaxHud.getStyle()`, and calls `setStyle` on click. Then run `grep -rn "jarvis" tests/python` and update any test that asserts the old visible strings. Leave voice wake-word tests alone.

- [ ] **Step 4: Run to verify it passes**

Run: `node tests/js/test_lunax_hud_rename.mjs && node tests/js/test_i18n.mjs && node tests/js/test_lunax_hud_home.mjs`
Expected: 0 failures each.

- [ ] **Step 5: Commit** (only after owner approval): `git commit -m "feat(settings): home style picker and Lunax HUD rename"`

---

### Task 7: Changelog, progress, full test sweep, live check

**Files:**
- Create: `changelog.d/lunax-hud-home.md`
- Modify: `PROGRESS.md` (changed lines only)

- [ ] **Step 1: Write the changelog fragment**

```markdown
---
bump: minor
title: Live HUD home screen with three selectable styles
---
## vi
### Thêm mới
- Màn hình chính dạng HUD sống: hiện các agent đang chạy, mọi nút đều bấm được (chat, code, camera, tác vụ...).
- Chọn kiểu màn hình chính trong Cài đặt: Bảng, Quỹ đạo, Mạng, Tắt.
### Cải thiện
- Bỏ tên cũ trên giao diện, chỉ còn Lunax.
## en
### Added
- Live HUD home screen: shows the agents running now, every button opens a real feature (chat, code, camera, tasks...).
- Pick the home style in Settings: Panel, Orbit, Net, Off.
### Improved
- Old names removed from the interface; it says Lunax everywhere.
```

- [ ] **Step 2: Validate the fragment**

Run: `python tools/release.py check`
Expected: exit 0.

- [ ] **Step 3: Run the full JS suite**

Run: `for f in tests/js/test_*.mjs tests/js/test_*.js; do node "$f" >/dev/null || echo "FAIL $f"; done`
Expected: no `FAIL` lines. A failure that already exists on the base commit gets noted, not fixed.

- [ ] **Step 4: Live check in the app**

Start the server the usual way. Open the workspace and confirm each of these:
- the HUD shows up;
- the agent count matches `/api/lunax/workspace/mind-graph` `summary.active_agents`;
- every dock button lands on its page;
- a quick command sends to chat;
- switching style in Settings swaps the HUD live;
- at a 700px window, panel falls back to orbit.

- [ ] **Step 5: Update PROGRESS.md** with the new files, the style key and the test file names.

- [ ] **Step 6: Commit** (only after owner approval)

```bash
git add changelog.d/lunax-hud-home.md PROGRESS.md docs/superpowers
git commit -m "docs: changelog and progress for Lunax HUD home"
```
