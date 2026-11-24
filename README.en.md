<div align="center">

# Lunax

**A personal AI agent with a swappable brain.** It reads from the sources you connect, reports on your business and life, and does the work for you.

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/python-3.12-3776ab?logo=python&logoColor=white)](requirements.txt)
[![MCP](https://img.shields.io/badge/tools-Model%20Context%20Protocol-8b5cf6)](https://modelcontextprotocol.io)

[Download](https://github.com/jagwey/lunax/releases/latest) · [Quickstart](QUICKSTART.en.md) · [Türkçe](README.md) · [Tiếng Việt](docs/i18n/vi/README.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md)

![Lunax home screen, panel style](docs/images/hud-panel.png)

</div>

## What is Lunax?

Lunax is an agent that runs on your own machine or server. It is not tied to one industry: it reports with real numbers from whatever sources you connect (sales, ads, calendar, email, notes, finance).

- **Swappable brain:** pick the main model on the Models page and change it any time.
- **Same toolkit for every brain:** connected MCPs, files, skills, the task queue, reminders, loops and plugins reach every engine through the MCP Hub.
- **Second Brain:** notes, wiki and long-term memory live in the same vault.

## 11 engines

| On a plan you already have | With an API key |
|---|---|
| Claude Code | OpenRouter |
| ChatGPT (via Codex) | OpenAI API |
| Grok Build | Anthropic API |
| Antigravity CLI | Google Gemini |
| | Groq |
| | DeepSeek |
| | Ollama (Ollama Cloud) |

The CLI engines bring their own shell, web and parallel sub-agents. The API engines get a shell (`rei_terminal`), web search and vault tools from Lunax.

## Home screen (HUD)

The home screen has three styles, chosen under **Theme menu > Home screen style**. Off opens the chat directly. On narrow screens panel falls back to orbit (below 900px), then to net (below 600px).

| Panel | Orbit | Net |
|---|---|---|
| ![Panel](docs/images/hud-panel.png) | ![Orbit](docs/images/hud-orbit.png) | ![Net](docs/images/hud-net.png) |

## Workspace

Where you run agents on code projects.

![Workspace with an open session](docs/images/workspace.png)

- **Projects and sessions:** each session picks an engine and a model, and can run in its own Git worktree.
- **Checkpoints:** every turn leaves a checkpoint you can revert to.
- **Persistent terminal:** a real terminal (PTY) kept alive on the server for each session; it survives a page refresh.
- **Approvals:** in Supervised mode, tool calls wait for your approval.
- **Image attachments:** up to 6 images per message (PNG, JPEG, GIF, WebP, up to 8MB).
- **Effort:** low, medium, high, max.
- **Git:** Commit and Push buttons; Open PR when `gh` is installed.

## Phone

- **Pairing QR:** on the login screen, shown only to a browser on the same machine. Scan it with the Android app to pair.
- **Android app:** server status, Workspace sessions, pending approvals and emergency stop (E-STOP).

![Login screen with the QR blurred](docs/images/login-qr.png)

<sub>The QR and pairing code are hidden in this image.</sub>

## Install

All files: **[github.com/jagwey/lunax/releases/latest](https://github.com/jagwey/lunax/releases/latest)**

### Windows

1. Download `Lunax-Setup-<version>.exe` from the latest release and run it.
2. The wizard sets up the Python environment and can put a Lunax icon on the Desktop.

From a terminal instead:

```powershell
irm https://raw.githubusercontent.com/jagwey/lunax/main/packaging/windows/get-lunax.ps1 | iex
```

To install from source: clone the repo, then run `powershell -ExecutionPolicy Bypass -File install.ps1`. Open it with `Lunax.bat`, start it with Windows with `lunax-autostart.bat install`, stop it with `stop-lunax.bat`.

If you install another CLI engine later (Codex, for example), restart Lunax: the running process keeps the old PATH.

### Android

1. Download `Lunax-<version>-android.apk` from the latest release to your phone and install it.
2. Scan the QR on the login screen of your computer with the app.

### Linux / VPS

```bash
git clone https://github.com/jagwey/lunax.git
cd lunax
./install.sh
```

`install.sh` installs Python, Node and the Claude Code CLI, prepares a virtual environment and registers a systemd service (default port 7777).

### Docker

```bash
git clone https://github.com/jagwey/lunax.git
cd lunax
docker compose -f docker-compose.build.yml up -d --build
```

More detail, macOS included: [QUICKSTART.en.md](QUICKSTART.en.md) · Server setup: [DEPLOY.en.md](DEPLOY.en.md)

## Docs

- [Quickstart](QUICKSTART.en.md)
- [Architecture](ARCHITECTURE.md)
- [Environment variables](docs/en/16-env-configuration.md)
- [Contributing](CONTRIBUTING.md)

## Security, privacy, license

- Report vulnerabilities through [SECURITY.md](SECURITY.md), not a public issue.
- [Code signing policy](docs/code-signing-policy.md) · [Privacy policy](PRIVACY.md)
- **MIT License** ([LICENSE](LICENSE)). Upstream attribution is kept in [NOTICE](NOTICE).
