<p align="center">
  <img src="./assets/prod/lunax-black-web-icon-192x192.png" width="96" height="96" alt="Lunax crimson crescent logo" />
</p>

<h1 align="center">Lunax</h1>

<p align="center">
  Personal multi-agent AI operating environment for Windows desktop, web, and Android.
</p>

<p align="center">
  <a href="https://github.com/jagwey/lunax-releases/releases"><strong>Downloads</strong></a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="./docs/LUNAX_VISION_V2_PROPOSAL.md">Vision v2</a> ·
  <a href="./docs/user/remote-access.md">Remote Access</a>
</p>

---

**Lunax** runs your local AI agents on your machine and unifies them behind one high-performance workspace across **Windows Desktop**, **Web**, and **Android**. Start a multi-agent workflow at your desk, control windows and shortcuts with **Lunax Vision v2**, and approve or steer running sessions from your phone over LAN, Tailscale, or SSH.

## Core Capabilities

- **Multi-Agent Workspace.** Drive Claude Code, Codex, Antigravity, Cursor, OpenCode, Grok, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) provider from a single dark command surface. Switch models mid-thread, coordinate subagents, and keep your own subscriptions.
- **Windows Desktop, Web & Android.** One local Effect/Node orchestration server (`apps/server`) serves the Electron desktop shell (`apps/desktop`), React/Vite web client (`apps/web`), and native Android companion (`apps/mobile`, `com.jagwey.lunax`).
- **Lunax Vision v2.** Isolated sidecar (`services/vision-v2`) with 3D palm-plane normalization, true `dcutoff` OneEuro filtering, pre-pinch lookback freeze, deterministic gesture state machine, FaceGuard / GameGuard protection, and hardware-level `E-STOP` camera kill.
- **Git & Checkpoint Safety.** Per-thread Git worktrees, inline diff review, automatic per-turn hidden Git checkpoints, and one-click commit/push/PR workflows.
- **Remote Ready.** Pair your Android device or remote browser securely via scoped pairing tokens over your local network, Tailscale, or SSH tunnels.
- **Local-First & Privacy-Preserving.** Everything runs on your hardware with explicit permission boundaries, DPAPI/keychain secret storage, and zero cloud token resale.

## Architecture

| Layer | Path | Role |
| :--- | :--- | :--- |
| **Orchestration Server** | `apps/server` | Event-sourced Effect/Node WebSocket & HTTP server, provider adapters, MCP server, auth/pairing, Vision v2 bridge |
| **Web Client** | `apps/web` | React 19 + Vite UI, thread workspace, diff viewer, terminal, Lunax Vision panel |
| **Windows Desktop** | `apps/desktop` | Electron shell wrapping the web client, embedded server runner, tray/shortcuts, native IPC |
| **Android Companion** | `apps/mobile` | React Native (`com.jagwey.lunax`) remote controller for threads, approvals, diffs, and notifications |
| **Vision v2 Sidecar** | `services/vision-v2` | Isolated camera/hand-tracking perception, 3D gesture FSM, and NDJSON stdio bridge |
| **Native Monitor** | `native/resource-monitor` | Rust sidecar binary for low-overhead CPU/RAM/process telemetry |
| **Shared Packages** | `packages/*` | Effect schemas (`contracts`), shared utilities (`shared`), client runtime, provider & forge adapters, SSH/Tailscale |

## Downloads

Pre-built Windows installers (`Lunax-Setup-<version>-x64.exe`) and Android companion packages (`Lunax-<version>-android.apk`) are published to [**jagwey/lunax-releases**](https://github.com/jagwey/lunax-releases/releases).

## Development

### Prerequisites

- Node.js `26.x` & `pnpm` `12.x` (`vp` / Vite+ toolchain)
- Rust stable toolchain (for `native/resource-monitor`)
- Python `3.12+` (for `services/vision-v2` tests and sidecar)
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
python services/vision-v2/test_vision_v2.py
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
