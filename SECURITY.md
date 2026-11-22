# Security Policy

Lunax runs local AI coding agents and personal assistant tools with access to your workspace and configured connections, so security reports are treated with high priority.

## Reporting a vulnerability

**Please do not open a public issue for a security vulnerability.** Report it privately:

1. Open a private advisory at **[Security -> Report a vulnerability](https://github.com/jagwey/lunax/security/advisories/new)** on `jagwey/lunax`.
2. If private advisories are unavailable, open a minimal issue requesting a private security contact without disclosing exploit details.

Please include the Lunax version (`VERSION` file or **Settings -> Updates**), deployment mode (Windows desktop, local server, LAN companion, Docker), reproduction steps, and expected impact.

## Supported versions

Security fixes are delivered on the active `main` branch and latest release series (`3.2.x` / `3.3.0-dev` Lunax Next).

## Security architecture & scope notes

- **Localhost / LAN boundary**: By default Lunax binds locally and refuses public internet origins unless explicitly configured (`LUNAX_EXPOSE_PUBLIC=1` / legacy `REI_EXPOSE_PUBLIC=1`). Proxy forwarding headers are never trusted to bypass local pairing or loopback checks.
- **Android Companion least-privilege boundary**: Paired mobile devices authenticate with a scoped pairing token stored in Android KeyStore. Provider API keys are never transmitted to or stored on mobile devices, and companion tokens cannot access unrestricted desktop terminal/file endpoints.
- **Desktop WebEngine permissions**: `lunax_desktop.py` restricts `QWebEnginePage` feature grants exclusively to localhost (`127.0.0.1`, `localhost`, `::1`) and allowlists only audio/video capture and desktop notifications.
- **Approval-gated actions & secret protection**: Destructive tool operations and Git worktree merges are approval-gated; stored secrets use per-machine encryption (Fernet + Windows DPAPI wrapping in Lunax Next).
- **Documented by-design capabilities**: CLI engines (Claude Code, Codex, Antigravity) can run shell commands within configured scopes, user plugins execute Python inside the server once enabled (`LUNAX_ENABLE_USER_PLUGINS=false` / `REI_ENABLE_USER_PLUGINS=false` disables them), and **Full access** connectors can act on connected accounts. Any bypass of login, CSRF, DNS-rebinding, pairing, plugin, or permission gates is strictly in scope for security reports.
