# Lunax

Lunax is a personal multi-agent AI workspace and desktop/mobile operating environment. A Node/Effect WebSocket & HTTP server wraps local provider CLIs and agents (Claude Code, Codex, Antigravity, Cursor, OpenCode, Grok, Kiro, Pi, Muse Code, fx, and ACP agents) and serves web, Electron desktop, and React Native Android clients, alongside the isolated **Lunax Vision v2** sidecar (`native/lunax-vision`) and Rust resource monitor (`native/resource-monitor`).

## Core principles

### 1. Local-first & bring-your-own-subscriptions

Lunax runs locally on the user's machine and drives the AI providers and subscriptions already authenticated there.

### 2. Performance without compromise

Avoid sending unnecessary payloads over WebSockets, GPU-pegging continuous CSS animations, or unvirtualized lists. Treat dropped frames and stale state labels as bugs.

### 3. Remote ready

The WebSocket server layer enables controlling local agents remotely over LAN, Tailscale, SSH, or relay tunnels. New features must consider local, remote, and multi-device flows.

### 4. Multi-surface

Lunax ships across 3 app surfaces plus local sidecars:

- **Web** (`apps/web`): React 19 + Vite UI served locally by the server or embedded in desktop.
- **Desktop** (`apps/desktop`): Electron shell bundling the server runner, tray/window management, and desktop IPC.
- **Mobile** (`apps/mobile`): React Native Android companion (`com.jagwey.lunax`) connecting to any Lunax server.
- **Vision v2** (`native/lunax-vision`): Isolated Rust perception & deterministic 3D gesture FSM sidecar bridged through `apps/server/src/vision/`.

## Glossary

- **user**: the person using Lunax to direct agents.
- **agent**: a coding or automation agent running inside Lunax.
- **provider**: an agent runtime or CLI harness (Claude Code, Codex, Antigravity, Cursor, OpenCode, ACP, etc.).
- **client**: the web, desktop, or mobile UI.
- **environment**: one running Lunax server and the machine, filesystem, provider credentials, and state it owns.
- **project**: an environment-local workspace record rooted at a directory.
- **thread**: the durable conversation and work history for a project.
- **turn**: one user-to-agent cycle, including follow-up work such as checkpointing.

## Safety rules

1. **Never kill by pattern.** Never `pkill -f` or kill arbitrary PIDs matching a name or worktree string. Kill only a PID you captured at spawn or confirmed via owning port/cwd.
2. **Never write to a live install database.** Read/copy from live userdata only into an isolated dev directory. Never run tests or dev servers against live user state.
3. **Never bake in localhost origins.** Never set `VITE_HTTP_URL` or `VITE_WS_URL` in dev; Vite proxies `/api`, `/ws`, `/oauth`, and `/.well-known` single-origin.

## Hit every surface

Before calling a cross-cutting change done, verify:

- **Entry points**: chat view, Settings, command palette, and keybindings.
- **Clients**: web (`apps/web`), desktop (`apps/desktop`), mobile (`apps/mobile`), and shared `packages/client-runtime`.
- **Providers**: each adapter makes an explicit decision (supported or unsupported).
- **Contracts**: wire schemas live in `packages/contracts`.
- **Reverse states**: every open/mute/pause/snooze path has a clear way out.
- **Connection modes**: local, LAN, Tailscale, SSH, and remote relay.
- **Languages**: translate user-facing keys in `apps/{web,mobile}/src/i18n/translations` (`pnpm exec vp run i18n:check`).
- **Docs**: update affected guides under `docs/` when behavior changes.

## Dev servers & testing

- Install dependencies with `pnpm exec vp install` (worktree setup runs via `t3.json`).
- Start server + web in dev mode with `pnpm exec vp run dev` (or `--share` for tailnet sharing).
- Run targeted tests with `pnpm exec vp test run <files>`.
- Run typecheck with `pnpm exec vp run typecheck` (`effect-tsgo tsrs --noEmit`).
- Run Rust sidecar tests with `cargo test --locked --manifest-path native/<crate>/Cargo.toml`.
- Run `pnpm exec vp run check:changed` before pushing.
- Test rules:
  - Server is event-sourced; drain `OrchestrationEffectWorkerV2.drain` or await persisted events/`Deferred`s — never poll or sleep.
  - `it.effect` runs on `TestClock`; `it.live` is only for real subprocess/network fixtures.
  - Lint rules enforced via `oxlint-plugin-t3code` (`t3code/*` rule prefix — keep plugin intact).
  - Web browser tests (`*.browser.test.tsx`) render with `await using screen = await render(...)` from `apps/web/test/render.tsx`.
  - See [Testing](docs/internals/testing.md) for the complete test guidelines.

## Where code lives

- `apps/server` — Effect/Node WebSocket & HTTP server, orchestration-v2, providers, checkpointing, Vision v2 bridge (`apps/server/src/vision/`). Read [Effect services](docs/internals/effect-services.md).
- `apps/web` — React/Vite UI.
- `apps/desktop` — Electron shell wrapping `apps/web` and bundling `apps/server`.
- `apps/mobile` — React Native Android companion (`com.jagwey.lunax`).
- `native/lunax-vision` — Rust Vision v2 camera/hand-tracking sidecar (NDJSON over stdio).
- `native/lunax-os`, `native/lunax-hardware` — Rust bridges for Win32 OS control and serial hardware.
- `services/lunax-hub` — Cloudflare Workers + D1 Cloud Hub.
- `native/resource-monitor` — Rust sidecar for low-overhead system resource telemetry.
- `packages/contracts` — Effect/Schema wire contracts.
- `packages/shared` — Shared runtime utilities and subpath exports (including `lunaxVision.ts`).
- `packages/client-runtime` — Shared client logic for web and mobile.
- `oxlint-plugin-t3code` — Custom oxlint rules (`t3code/*` prefix used by `vite.config.ts`).

## Architecture & coding conventions

- Complexity belongs at the adapter boundary; orchestration stays pure, transports stay thin (`ws.ts`, HTTP routes, MCP tools decode input and call one service method).
- Client mutations use `createEnvironmentRpcCommand` and `CLIENT_GUARDED_RPC_SCOPES`; the server remains authoritative.
- `apps/web/src/components/ui` components own their look (`shadcn/no-restyle`); layout classes belong on parents.
- Reusable Effect functions use `Effect.fn("Service.operation")` with stable span names.
- Prefer inferred types; avoid `any`.
- Keep comments concise and focused on invariants (`t3code/no-low-value-comments`).
- Read [SECURITY.md](SECURITY.md) before security audits or trust-boundary changes.
