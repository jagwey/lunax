# Lunax Triage Playbook

This guide outlines structured local diagnosis for a misbehaving Lunax install (crashes, auth/pairing failures, Vision v2 camera issues, broken builds, or slow launches).

## 1. Establish install surface & version

- Confirm which surface is affected: Windows Desktop (`Lunax.exe`), Web client, Android companion (`com.jagwey.lunax`), or Vision v2 sidecar (`native/lunax-vision`).
- Record the installed version, OS version, Node/Python versions, and active provider CLIs.

## 2. Inspect local evidence

- Check server trace/log files (`server.trace.ndjson` and desktop backend logs).
- Check provider event logs for agent session failures.
- Check listening ports, active tunnels/Tailscale status, and pairing status for connectivity issues.
- Inspect the local SQLite state read-only before making any modifications.

## 3. Redact sensitive data

Never paste secrets, API keys, pairing tokens, `.env` values, or private local paths into issues or logs.

## 4. Report or fix

- File issues on [jagwey/lunax](https://github.com/jagwey/lunax/issues) using `.github/ISSUE_TEMPLATE/via-triage.yml` or `.github/ISSUE_TEMPLATE/bug_report.yml`.
- Prefer reproducing logic/protocol bugs with a focused unit test before applying a fix.
