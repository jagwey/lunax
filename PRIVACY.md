# Privacy Policy

Lunax is self-hosted software that you install and run on your own computer or server. There is no Lunax cloud service and no Lunax account. The maintainers do not receive your notes, code, chats, settings, or usage telemetry.

**This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.**

## What stays on your machine

Everything Lunax stores stays local: your Second Brain (notes, memory, wiki), workspace projects and session history, settings, connection tokens, and API keys. Desktop UI profile and mascot preferences live in `%LOCALAPPDATA%\Lunax\data` (with automatic one-time migration from legacy `%LOCALAPPDATA%\Rei\data`) and project data in `%USERPROFILE%\Lunax` (or preserved legacy `%USERPROFILE%\Rei`). API keys and secrets are encrypted at rest with a per-machine key and are never transmitted to paired Android devices.

No analytics, no crash reporting telemetry, no advertising identifiers, and no background tracking.

## What Lunax downloads on its own

To check whether updates exist, Lunax reads public metadata over HTTPS without sending personal data (as with any HTTPS request, the remote server sees your IP address):

- **GitHub** (`raw.githubusercontent.com`, `github.com`): release version numbers, changelog, and optional add-on catalog metadata.
- **PyPI** (`pypi.org`): latest package metadata for supported Python agent SDKs.

Lunax updates itself only when you explicitly trigger an update. Vendor CLI auto-update checks can be disabled via `LUNAX_CLAUDE_AUTO_UPDATE=0` (legacy `REI_CLAUDE_AUTO_UPDATE=0`) and `LUNAX_AGY_AUTO_UPDATE=0` (legacy `REI_AGY_AUTO_UPDATE=0`).

## What is sent because you asked

When you actively use an external provider or integration, only the data needed for that request goes to the service you selected under that vendor's privacy policy:

- **AI providers you configure** (Claude Code / Anthropic, Codex / OpenAI, Antigravity / Google, Gemini, OpenRouter, Groq, DeepSeek, or local Ollama where data never leaves your machine).
- **Connections you explicitly add** (Telegram, Slack, Discord, Google Workspace, GitHub, or custom MCP servers).
- **Web search / fetch** invoked at your request.
- **Voice services** (local faster-whisper / Vosk stays on-device; cloud STT/TTS sends audio/text only to the provider you select).
- **GitHub backup**, only when configured by you to push to your own private repository.

Nothing in this list runs until you enable or configure it.

## Local camera, face lock, and microphone

Camera gesture control and owner face recognition run locally on your device. Face embeddings are stored locally in encrypted form; raw camera frames are not uploaded anywhere. Emergency mute / E-STOP (`DUR`) disables active hardware/vision pipelines immediately.

## Software the installer adds

The Windows installer (`Lunax-Setup.exe`) installs Lunax and checks for Git, Python, and Node.js. Installing vendor AI CLIs (Claude Code, Codex, Antigravity) is an opt-in task you can uncheck during setup. Those CLIs are third-party products governed by their own terms and privacy policies.

## Questions

Open an issue at <https://github.com/jagwey/lunax/issues>. For security issues, follow [SECURITY.md](SECURITY.md).
