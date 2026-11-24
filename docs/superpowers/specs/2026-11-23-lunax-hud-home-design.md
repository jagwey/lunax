# Lunax HUD home screen - design

Date: 2026-11-23. Status: approved by the owner in chat ("yap knk").

## Intent

The owner wants the home screen to be a live, animated HUD of the agents that are running right now,
in the style of a sci-fi assistant desktop, with **every element interactive** (no decorative dead
buttons). On top of that, **two or three different home layouts** the user can pick from Settings.
Every visible "Jarvis" and "T3" name goes; the product says Lunax everywhere.

## Goals

- Full-screen HUD as the home view of the Lunax workspace, fed by the real `/mind-graph` +
  `/mind-stream` data (active agent count, sessions, approvals, providers, metrics).
- Three selectable styles plus "off":
  - `panel` - dense panel HUD (mockup v4): top ruler, left widgets, central reactor with an agent
    wing on the left and a quick-command list on the right, right panels, 9-button dock.
  - `orbit` - radial HUD (mockup v2): degree ring, radar sweep, agents on orbit slots, four corner
    panels that assemble on mouse approach.
  - `net` - minimal neural net (mockup v1): core, provider hubs, agent bots with pulses.
  - `off` - current workspace (chat center), no HUD.
- Every hotspot does something real:
  - Dock: SOHBET → chat bar, KOD → workspace (code area), AJANLAR → `teams`, GÖREVLER → `tasks`,
    BEYİN → `files`, TERMİNAL → `terminal`, KAMERA → `camera` (Settings camera tab),
    BAĞLANTI → `mcp`, AYARLAR → `settings`.
  - Quick commands (right list) send a ready prompt to Lunax (calendar today, mail summary, new
    task, reminder, connect phone, read screen, run tests, research, take note, daily report).
  - Agent node → opens that session in the workspace. Approval → approve/deny card.
    Core → Canlı Zihin Ağı (mind view). "+ Yeni ajan" → new workspace session.
  - Command box → sends the typed text through the workspace composer.
- Settings → Appearance gets a "Home screen" segment with the four choices; choice persists in
  `localStorage` key `lunax.home.style` (default `panel`).
- Rename visible Jarvis/T3 strings: settings HUD label, the workspace header
  "Lunax T3 × J.A.R.V.I.S. Çalışma Alanı", `jarvis-core.js` → `lunax-hud-core.js`, `data-hud="jarvis"`
  → `data-hud="lunax"` (old stored value migrates), graph.js `*_JARVIS` identifiers.

## Non-goals / anti-goals

- No Marvel/Stark/Iron Man names, logos or suit silhouette.
- No fake numbers in the shipped HUD: a widget without a data source shows "-" or hides, it never
  invents values (the mockup's disk/notes numbers were placeholders).
- Do not rename the Vietnamese "T3" (= Tuesday, `dr.w2`, `nv.wd.tue`) or internal server milestone
  labels like "T3 phần J" that never reach the screen.
- No new server endpoints for v1; reuse `/mind-graph`, `/mind-stream`, existing approval + session APIs.

## Constraints

- Vanilla JS, no build step; files under 500 lines each.
- New screen text goes through `t()` with keys in `dashboard/i18n/{tr,en,vi}.json`
  (`tests/js/test_i18n.mjs`).
- Canvas must pause when the tab is hidden or the HUD is not shown (no idle CPU burn).
- `prefers-reduced-motion`: drop the sweep/pulse animation, keep the layout.
- PR adds `changelog.d/lunax-hud-home.md`, never touches VERSION/CHANGELOG.

## Approaches considered

1. **Separate HUD module + thin bridge from the workspace (picked).** `lunax-hud-home.js` owns the
   overlay, data adapter, actions and style switch; one renderer file per style. The workspace
   exposes `window.LunaxWorkspace` (graph getter + subscribe, sendPrompt, selectSession, decide,
   newSession, showCenter). Keeps `lunax-workspace.js` (3228 lines) from growing and lets styles be
   added without touching it.
2. Grow `lunax-mind-network.js` with HUD modes. Rejected: already 1145 lines and is the mind view's
   controller; mixing would make both harder to change.
3. Make the HUD a separate rail page (`nav.go("hud")`). Rejected: the workspace already holds the
   live stream and session actions; a separate page would duplicate the SSE connection and state.

## Shape of the build

- `dashboard/lunax-hud-home.js` - mount/unmount the full-screen layer inside workspace mode, style
  registry (`LunaxHud.register(name, renderer)`), data adapter (graph → `{agents, approvals,
  providers, metrics, summary}`), action dispatcher (`go`, `ask`, `openSession`, `decide`,
  `newSession`, `showMind`, `camera`), visibility/reduced-motion handling, a "Ana ekran" toggle to get
  back to the HUD from the workspace.
- `dashboard/lunax-hud-panel.js`, `lunax-hud-orbit.js`, `lunax-hud-net.js` - renderers. Each exposes
  `{mount(root, api), update(model), destroy()}`; hit-testing returns an action descriptor that the
  core dispatches.
- `dashboard/lunax-hud-home.css` - overlay, panels, toast, chat slide-up bar.
- `lunax-workspace.js` - add the bridge object and a `centerView` "hud" path that hides the 3 panes
  while the HUD is up; no other behaviour change.
- `console.js renderThemeBox` - add the home-style segment; rename the HUD labels.

## Left to the builder

- Exact visual tuning per style, panel sizes at small widths (below ~900px the panel style falls
  back to `orbit`, below ~600px to `net`).
- How the chat slide-up bar reuses the workspace composer (preferred: focus the real composer in a
  bottom sheet rather than a second input).

## Calls made by Claude (owner can override)

- Default style `panel`. Builder check subagent skipped because the owner asked to proceed.
