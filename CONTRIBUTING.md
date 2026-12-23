# Contributing to Lunax

Thank you for your interest in Lunax.

## Scope

- Keep pull requests focused on one concrete bug fix, performance improvement, or agreed feature.
- Include changes across contracts, server, clients, tests, and docs when a change crosses boundaries.
- Do not commit build outputs (`release-out/`, `dist/`), Python caches (`__pycache__/`, `*.pyc`), or PR-only screenshots.

## Verification

Before opening a pull request:

1. Run targeted tests covering the changed behavior (`pnpm exec vp test run <files>` and/or `cargo test --locked --manifest-path native/<crate>/Cargo.toml`).
2. Run `pnpm exec vp run check:changed` to verify formatting, lint, knip, and typecheck.
3. For UI changes, attach before/after screenshots to the PR description (never commit them to the repository).

## Development Setup

See the [development runbook](docs/operations/development.md).
