<p align="center">
  <img src="./assets/prod/lunax-black-web-icon-192x192.png" width="96" height="96" alt="Lunax crimson crescent logo" />
</p>

<h1 align="center">Lunax</h1>

<p align="center">
  Personal multi-agent AI operating environment for Windows desktop, web, and Android.
</p>

<p align="center">
  <strong>v4.6.0 · Lunax Cloud Hub & Autonomous OS</strong>
</p>

<p align="center">
  <a href="https://github.com/jagwey/lunax-releases/releases"><strong>Downloads</strong></a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="./docs/LUNAX_VISION_V2_PROPOSAL.md">Vision v2</a> ·
  <a href="./docs/user/remote-access.md">Remote Access</a>
</p>

---

**Lunax** runs your local AI agents on your machine and unifies them behind one high-performance workspace across **Windows and Linux Desktop**, **Web**, and **Android**. Start a multi-agent workflow at your desk, control windows and shortcuts with **Lunax Vision v2**, talk to it with the **voice loop**, and approve or steer running sessions from your phone over LAN, Tailscale, or SSH.

## Core Capabilities

- **Multi-Agent Workspace.** Drive Claude Code, Codex, Antigravity, Cursor, OpenCode, Grok, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) provider from a single dark command surface. Switch models mid-thread, coordinate subagents, and keep your own subscriptions.
- **Windows & Linux Desktop, Web & Android.** One local Effect/Node orchestration server (`apps/server`) serves the Electron desktop shell (`apps/desktop`), React/Vite web client (`apps/web`), and native Android companion (`apps/mobile`, `com.jagwey.lunax`).
- **Lunax Vision v2.** Isolated Rust sidecar (`native/lunax-vision`) that turns hand gestures into mouse input on Windows and Linux: a click lands where you aimed before your fingers closed, the pointer rests when your hand does, and FaceGuard, GameGuard, and `E-STOP` keep it in check.
- **Git & Checkpoint Safety.** Per-thread Git worktrees, inline diff review, automatic per-turn hidden Git checkpoints, and one-click commit/push/PR workflows.
- **Remote Ready.** Pair your Android device or remote browser securely via scoped pairing tokens over your local network, Tailscale, or SSH tunnels.
- **Local-First & Privacy-Preserving.** Everything runs on your hardware with explicit permission boundaries, DPAPI/keychain secret storage, and zero cloud token resale.

## What's New in v4.6

- **Agent roles**: Settings → Agent roles holds a team of sub-agent roles (Researcher, Builder, Reviewer, Tester, Designer, Bug hunter, Writer), each with its own instructions and, if you like, its own model. Add your own, or type `/team` in a chat to split a task between them. See the [guide](docs/user/agent-roles.md).
- **Arduino**: a workshop page that writes, wires, compiles and uploads sketches for Arduino, ESP32, ESP8266 and Pico boards, with a parts list your agents build from. See the [guide](docs/user/arduino.md).
- **Hand control rebuilt**: steadier pointer, cleaner clicks and drags, and mouse control on Linux as well as Windows.
- **Phones stay paired**: a paired phone is no longer signed out after a set time. Revoke a lost one in Settings → Sharing & access.

## What's New in v4.5

- **Neural network home:** Running agents appear as nodes, with their subagents as satellites around them.
- **Native Vision v2:** The Python sidecar is gone. `native/lunax-vision` is a single Rust binary, so there is no Python runtime to install.
- **Turkish on Android:** The companion follows the device language and ships a complete Turkish translation.
- **Self-healing Quick Tunnel (4.5.1):** Lunax probes its `trycloudflare.com` URL and restarts the tunnel when it stops answering.
- **Linked environments** are on by default.

## What's New in v4.4.0 · Lunax Cloud Hub

- **Cloudflare Workers + D1 Cloud Hub (`services/lunax-hub`):** Sign in with GitHub from any browser (e.g., at school), desktop, or Android phone. Tracks your designated **Primary PC** (`isPrimary`), syncs local & GitHub repositories, and holds an offline task queue + Workers AI assistant when your PC is powered off.
- **Zero-VPN Cloudflare Quick Tunnel (`apps/server/src/cloud/LunaxCloudHubService.ts`):** Spawns and monitors `cloudflared tunnel --url http://127.0.0.1:3888` with automatic reconnect, HMAC-SHA256 replay-guarded bridge pairing (`/api/lunax/cloud/bridge-mint`), and instant one-time QR / browser pairing links.
- **Offline GitHub Workspace:** Browse repository trees, view/edit files, commit directly onto safe `lunax-cloud/...` branches via GitHub API, and queue tasks for your Primary PC even while your home PC is off.
- **Android & Desktop Integration:** Added the **Bulut & GitHub** tab in the Web Control Center (`LunaxControlCenterTabs`) and one-tap **Sign in with GitHub → Connect Primary PC** in the Android companion (`apps/mobile`).

## What's New in v4.3.0 · Autonomous OS

4.3.0 turns Lunax from a workspace into a local operating layer: it can act on the desktop, find your devices, speak, remember, run routines on its own, and survive provider quota limits. Every new capability is **off or gated by default** and sits behind the same session + scope authentication as the rest of the server.

### 1. Vision v2 OS Control

- `native/lunax-vision/src/win32_control.rs` turns gestures into real input, through Win32 `SendInput` / `SetWindowPos` on Windows and a virtual `/dev/uinput` device on Linux: cursor move, left/right/double click, drag, vertical scroll, tab navigation, and window grab, move, snap, and fling across monitors.
- `native/lunax-vision/src/game_guard.rs` pauses control automatically when a fullscreen (borderless or exclusive D3D) window is in front, or when a game or capture process is running (`obs64.exe`, `obs32.exe`, Streamlabs, XSplit, `cs2.exe`, `VALORANT-Win64-Shipping.exe`, and more, plus your own `gameGuardDenylist`). Linux checks processes only, because Wayland hides which window is in front.

### 2. LAN & Tailnet Mesh

- `LunaxMdnsAdvertiser` is a zero-dependency mDNS / DNS-SD responder that advertises the server as `_lunax._tcp.local` on private interfaces.
- `LunaxFirewallHelper` checks and creates the Windows Firewall rule `Lunax Server (TCP 3888 Private)`.
- Tailscale Serve HTTPS (`packages/tailscale`) publishes the local server on your tailnet at `https://<machine>.<tailnet>.ts.net` (port 443 by default).
- The Android companion (`apps/mobile/src/features/connection/lanDiscovery.ts`) discovers servers by probing known hosts, Tailscale hints, and your private `/24` Wi-Fi subnet on port `3888`, and ranks Tailscale HTTPS above tailnet and plain LAN.

### 3. Voice Loop & Wake Hotkey

- `LunaxVoiceLoopService` speaks replies with the local OS TTS engine (Windows SAPI, macOS `say`, `espeak-ng` / `espeak` / `spd-say` on Linux) and supports instant **barge-in**: a new utterance or `/api/voice/interrupt` kills the current speech.
- The desktop app registers the global wake hotkey **`Ctrl+Shift+Space`** (`CommandOrControl+Shift+Space`) through `DesktopVoiceWakeHotkey`.
- `LunaxVoiceHud` in the web client shows listening / speaking / barge-in state, uses the browser speech recognizer for input, and connects to the Vision SSE stream (`open_palm` / `pinch`) as a hands-free gesture wake bridge.

### 4. Long-Term Memory

- `LunaxMemoryStore` keeps durable memories in a local SQLite database (`node:sqlite`) with FTS5 full-text search at `~/.lunax/memory.sqlite` and injects top-K relevant memories automatically into new threads (bounded by a character budget).
- Kinds: `preference`, `goal`, `decision`, `fact`, `task`. Sources: `manual`, `brain_seed`, `agent`, `routine`. Entries are deduplicated and capped (4,000 chars content, 180 chars title, 16 tags).
- On first run it seeds once from `~/.lunax/brain/BRAIN.md` if that file exists.

### 5. Proactive Routines & Provider Failover

- `LunaxProactiveScheduler` runs routines on an interval, persisted in `~/.lunax/routines.json`. Built-ins: **Daily System Briefing** (every 24 h), **Disk & Service Watchdog** (every 60 min), and **Workspace Repo Check** (every 120 min, requires approval). You can add `custom_prompt` routines; built-ins can be disabled but not deleted.
- Routines marked `requiresApproval` stop in `awaiting_approval` until you approve or reject them.
- `LunaxProviderFailover` detects quota, rate-limit, `429`, and capacity errors and moves the turn to the next provider in the chain, putting the failed one on a 15-minute cooldown. Default chain: `claudeAgent · claude-opus-5-5` → `antigravity · gemini-4-argon` → `antigravity_2 · gemini-4-argon` → `codex · gpt-6.2-sol`. Policy lives in `~/.lunax/failover-policy.json`.

### 6. Lunax OS MCP

- `apps/server/src/mcp/lunaxOs/` exposes audited native OS tools to agents: `lunax_list_windows`, `lunax_active_window`, `lunax_focus_window`, `lunax_capture_screen`, `lunax_clipboard_get`, `lunax_clipboard_set`, `lunax_media_audio`, `lunax_system_status`, `lunax_android_status`, `lunax_app_launch`, `lunax_power_control`.
- Every tool belongs to a permission scope set to `allow`, `approval`, or `deny` (see the safety table below). Every call is written to `~/.lunax/os-mcp-audit.jsonl`; the policy lives in `~/.lunax/os-mcp-policy.json`.
- The web **Control Center** (`LunaxControlCenterTabs`) has **Memory**, **Routines**, **Mesh**, and **OS MCP** tabs to manage all of the above.

## Safety & Permission Boundaries

All `/api/lunax/*` and `/api/voice/*` routes require an authenticated session. `GET` routes need the orchestration **read** scope; every route that changes state needs the orchestration **operate** scope.

| Area                                                                               | Default                   | Boundary                                                                                                                                                                                                                       |
| :--------------------------------------------------------------------------------- | :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vision OS input**                                                                | `osControlEnabled: false` | A single hard gate blocks every mouse and key event unless OS control is enabled **and** not muted, not paused by GameGuard, and no clutch is held. If a gate trips mid-drag, only the held button or window grab is released. |
| **GameGuard**                                                                      | `gameGuardEnabled: true`  | Fullscreen apps and game / capture processes pause OS control automatically.                                                                                                                                                   |
| **Camera**                                                                         | Off until started         | `POST /api/lunax/vision/stop` stops the sidecar, `E-STOP` kills the camera, and `LUNAX_VISION_DISABLE_CAMERA=1` disables it entirely.                                                                                          |
| **Firewall**                                                                       | `Private` profile only    | The **Public** profile is never opened unless you send `allowPublicProfile: true`. If the server is not elevated, Lunax returns the exact elevated command for you to run.                                                     |
| **OS MCP: `read_context`, `android_bridge`**                                       | `allow`                   | Window list, active window, screenshot, system and Android status.                                                                                                                                                             |
| **OS MCP: `clipboard_read`, `clipboard_write`, `window_control`, `media_control`** | `approval`                | Needs your approval. Approving issues a short-lived ticket bound to that tool and its arguments; a bare `approved: true` is ignored. Clipboard reads are capped at 65,536 chars by default.                                    |
| **OS MCP: `app_launch`, `power_control`**                                          | `deny`                    | Disabled until you enable them in the policy. Apps launch without shell interpolation; power actions are limited to `lock_screen`, `sleep`, `display_off`.                                                                     |
| **Routines**                                                                       | Built-ins enabled         | Routines with `requiresApproval` never act until approved; built-ins cannot be deleted.                                                                                                                                        |

## HTTP Endpoints (v4.3.0)

| Method         | Path                                                             | Purpose                                                                                    |
| :------------- | :--------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `GET`          | `/api/lunax/vision/status`                                       | Sidecar, camera, and venv readiness                                                        |
| `GET` / `POST` | `/api/lunax/vision/config`                                       | Read / patch Vision config (incl. `osControlEnabled`, `gameGuardEnabled`)                  |
| `POST`         | `/api/lunax/vision/start` · `/api/lunax/vision/stop`             | Start / stop the Vision sidecar                                                            |
| `POST`         | `/api/lunax/vision/mute`                                         | Mute or unmute gesture dispatch                                                            |
| `POST`         | `/api/lunax/vision/game-guard`                                   | Toggle GameGuard                                                                           |
| `GET` / `PUT`  | `/api/lunax/vision/gestures`                                     | Read / replace gesture bindings                                                            |
| `GET`          | `/api/lunax/vision/events`                                       | Recent Vision events                                                                       |
| `GET`          | `/api/lunax/mesh/status`                                         | mDNS, Tailscale Serve, and firewall status                                                 |
| `POST`         | `/api/lunax/mesh/tailscale-serve`                                | `{ "enabled": true, "servePort"?: 443 }` turns tailnet HTTPS on or off                     |
| `POST`         | `/api/lunax/mesh/firewall`                                       | `{ "action": "ensure", "port"?: 3888, "allowPublicProfile"?: false }`                      |
| `POST`         | `/api/voice/speak`                                               | `{ "text": "...", "voice"?, "rate"?, "volume"?, "interruptExisting"? }`                    |
| `POST`         | `/api/voice/interrupt`                                           | Barge-in: stop current speech                                                              |
| `GET`          | `/api/voice/loop/status` · `/api/voice/loop/events`              | Voice loop state and events                                                                |
| `GET` / `POST` | `/api/lunax/memory`                                              | Search (`q`, `kind`, `tag`, `limit`) / add a memory                                        |
| `DELETE`       | `/api/lunax/memory/:id`                                          | Delete a memory                                                                            |
| `GET` / `POST` | `/api/lunax/routines`                                            | List / create routines                                                                     |
| `POST`         | `/api/lunax/routines/:id/toggle` · `/api/lunax/routines/:id/run` | Enable or disable / run now                                                                |
| `DELETE`       | `/api/lunax/routines/:id`                                        | Delete a custom routine                                                                    |
| `GET` / `POST` | `/api/lunax/routines/approvals`                                  | Pending approvals / decide one (`{ "id", "decision": "approved" \| "rejected", "note"? }`) |
| `POST`         | `/api/lunax/routines/approvals/:id`                              | Decide one approval by path id (`{ "decision", "note"? }`)                                 |
| `GET` / `PUT`  | `/api/lunax/failover`                                            | Read / patch the failover policy (`clearCooldown` clears one or all cooldowns)             |
| `GET`          | `/api/lunax/os-mcp/tools`                                        | Tool list with scope and current mode                                                      |
| `GET` / `PUT`  | `/api/lunax/os-mcp/policy`                                       | Read / patch scopes, `maxClipboardChars`, `defaultTimeoutMs`                               |
| `GET`          | `/api/lunax/os-mcp/audit`                                        | Audit log entries                                                                          |
| `GET`          | `/api/lunax/os-mcp/approvals`                                    | Approval requests, filtered by `status`                                                    |
| `POST`         | `/api/lunax/os-mcp/approvals/:id/decide`                         | `{ "decision": "approved" \| "rejected", "note"? }`; approving returns the ticket `token`  |
| `POST`         | `/api/lunax/os-mcp/invoke`                                       | `{ "tool": "lunax_active_window", "args"?: {}, "approvalToken"?: "..." }`                  |

## Architecture

| Layer                    | Path                      | Role                                                                                                                                                                                    |
| :----------------------- | :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Orchestration Server** | `apps/server`             | Event-sourced Effect/Node WebSocket & HTTP server, provider adapters and failover, MCP servers (incl. Lunax OS MCP), memory, routines, voice loop, mesh, auth/pairing, Vision v2 bridge |
| **Web Client**           | `apps/web`                | React 19 + Vite UI, thread workspace, diff viewer, terminal, Lunax Vision panel, Voice HUD, Control Center                                                                              |
| **Windows Desktop**      | `apps/desktop`            | Electron shell wrapping the web client, embedded server runner, tray/shortcuts, voice wake hotkey, native IPC                                                                           |
| **Android Companion**    | `apps/mobile`             | React Native (`com.jagwey.lunax`) remote controller for threads, approvals, diffs, notifications, and LAN / tailnet discovery                                                           |
| **Vision v2 Sidecar**    | `native/lunax-vision`     | Isolated Rust camera/hand-tracking perception, 3D gesture FSM, mouse and window control, GameGuard, and NDJSON stdio bridge                                                             |
| **Cloud Hub**            | `services/lunax-hub`      | Cloudflare Workers + D1 remote hub (`lunax.kage95.com`) for GitHub OAuth, Primary PC tracking, offline repo/task queue, and Quick Tunnel pairing                                        |
| **Native Monitor**       | `native/resource-monitor` | Rust sidecar binary for low-overhead CPU/RAM/process telemetry                                                                                                                          |
| **Shared Packages**      | `packages/*`              | Effect schemas (`contracts`), shared utilities (`shared`), client runtime, provider & forge adapters, SSH/Tailscale                                                                     |

### Local data (`~/.lunax/`)

| Path                                        | Owner                                          |
| :------------------------------------------ | :--------------------------------------------- |
| `models/`                                   | `hand_landmarker.task`, `face_landmarker.task` |
| `memory.sqlite`                             | Long-term memory store                         |
| `brain/BRAIN.md`                            | Optional one-time memory seed                  |
| `routines.json`                             | Proactive routines and approvals               |
| `failover-policy.json`                      | Provider failover chain and cooldowns          |
| `os-mcp-policy.json` · `os-mcp-audit.jsonl` | OS MCP permission policy and audit log         |

## Downloads

Pre-built Windows installers (`Lunax-Setup-<version>-x64.exe`) and Android companion packages (`Lunax-<version>-android.apk`) are published to [**jagwey/lunax-releases**](https://github.com/jagwey/lunax-releases/releases).

## Development

### Prerequisites

- Node.js `26.x` & `pnpm` `12.x` (`vp` / Vite+ toolchain)
- Rust stable toolchain (for the sidecars in `native/`)
- JDK 21 + Android SDK (for Android APK builds)

### Quick Start

```powershell
# Install workspace dependencies
pnpm exec vp install

# Start local server + web client in dev mode
pnpm exec vp run dev

# Build desktop bundle
pnpm exec vp run build:desktop

# Run typecheck & tests
pnpm exec vp run typecheck
cargo test --locked --manifest-path native/lunax-vision/Cargo.toml
```

### Vision v2 Runtime Setup

Packaged desktop builds include the `lunax-vision` binary. For a source checkout, build it yourself:

```powershell
cargo build --release --manifest-path native/lunax-vision/Cargo.toml
```

Set `LUNAX_VISION_BINARY` to use a binary elsewhere.

Packaged builds also carry the MediaPipe models. From source, put `hand_landmarker.task` (required) and `face_landmarker.task` (optional, for FaceGuard) in `~/.lunax/models/`, or point `LUNAX_VISION_HAND_MODEL` and `LUNAX_VISION_FACE_MODEL` at them. Check the result with:

```powershell
native/lunax-vision/target/release/lunax-vision --probe
```

Camera capture and mouse control work on Windows and Linux.

#### Linux mouse access

Lunax moves the pointer through a virtual device, so your user needs write access to `/dev/uinput`. Many desktops grant it already (Steam's device rules do). If the Vision panel says it is missing, add a rule and log in again:

```bash
echo 'KERNEL=="uinput", SUBSYSTEM=="misc", TAG+="uaccess", OPTIONS+="static_node=uinput"' | sudo tee /etc/udev/rules.d/60-lunax-uinput.rules
```

Window gestures use your desktop's own shortcuts there: Super+drag to move, Super+arrow to tile, and Super+Shift+arrow to send a window to the next monitor. These are the GNOME defaults.

### Mesh Setup (Windows)

```powershell
# Allow LAN clients on TCP 3888 (Private profile only); run elevated if prompted
New-NetFirewallRule -DisplayName 'Lunax Server (TCP 3888 Private)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3888 -Profile Private

# Publish the server on your tailnet over HTTPS (same as POST /api/lunax/mesh/tailscale-serve)
tailscale serve --bg --https=443 http://127.0.0.1:3888
```

### Packaging

- **Windows NSIS Installer:** `pnpm exec vp run dist:desktop:win:x64 -- --output-dir release-out`
- **Android Release APK:** Build from `apps/mobile/android` with JDK 21 (`.\gradlew.bat assembleRelease`)

## Documentation

- [Documentation Index](./docs/README.md)
- [Install & First Run](./docs/user/install.md)
- [Remote Access (LAN, Tailscale, Pairing)](./docs/user/remote-access.md)
- [Permission Modes](./docs/user/permission-modes.md)
- [Source Control & Worktrees](./docs/user/source-control.md)
- [Lunax Vision v2 Technical Architecture](./docs/LUNAX_VISION_V2_PROPOSAL.md)
- [Development Runbook](./docs/operations/development.md)

## License & Attribution

Licensed under the [MIT License](./LICENSE). See [NOTICE](./NOTICE) for third-party and upstream attribution.
