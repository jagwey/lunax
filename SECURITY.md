# Security

Report vulnerabilities privately via GitHub Security Advisories on [jagwey/lunax](https://github.com/jagwey/lunax/security/advisories). See [.github/SECURITY.md](.github/SECURITY.md).

This document describes the trust model and security boundaries for Lunax. Additional architectural details live in [environment auth](docs/internals/environment-auth.md) and [remote environments](docs/internals/remote.md).

## Trust model

A Lunax environment is a local server running as an OS user. It runs agents and terminals with that user's privileges by design. Clients obtain access through pairing, which issues a scoped session. A full-scope session is equivalent to a shell as the server's user (`terminal:operate` opens a PTY and `orchestration:operate` can run full-access agents). Security focuses on who can obtain a session, scope enforcement, revocation, isolation of untrusted previews, and Vision v2 camera privacy guarantees (`E-STOP` hardware camera release).

## Principals

| Principal                                                  | How it gets in                    | What it may do                                                                                              |
| ---------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Unauthenticated network caller                             | Network                           | Read the environment descriptor, redeem a valid one-time pairing credential, run OAuth flows. Nothing else. |
| Full-scope client (desktop, paired browser or Android app) | Pairing, token exchange           | Everything the server's OS user can do (default grant).                                                     |
| Narrow client                                              | Pairing link with explicit scopes | Only RPCs and routes its scopes permit. Cannot widen its own grant.                                         |
| MCP client (`mcp-client`)                                  | OAuth on `/mcp`                   | Only `/mcp`, within its grant or runtime-mode ceiling.                                                      |
| Linked environment (peer link)                             | OAuth peer link                   | Carries an immutable `linkOrigin` and never exceeds paired access.                                          |
| Managed agent                                              | Thread runtime mode & credential  | Within runtime mode, managed policy, and per-tool MCP permissions.                                          |
| Guest link                                                 | HMAC token for one share          | Read one thread and propose messages. Never a session.                                                      |
| Signed asset URL                                           | Minted with `filesystem:read`     | One file until expiry.                                                                                      |
| Preview pages, HTML renders, file previews, agent output   | Rendered by clients               | Untrusted content; must never execute script in app origin or reach Electron IPC/Node.                      |

## Security boundaries

1. **No credential -> session.** No route or WebSocket may grant access without a valid credential, nor redeem a one-time pairing credential twice.
2. **Scope escalation.** No RPC, HTTP route, or MCP tool may bypass its declared scope.
3. **Mode or policy escalation.** Agents, MCP clients, and peer links must respect runtime-mode and managed-policy ceilings.
4. **Guest escape.** Guest tokens must remain confined to their shared thread.
5. **Revocation.** Revoked sessions, device keys, pairing links, or peer links must stop working immediately.
6. **Credential exposure.** Tokens and secrets must not leak to logs, traces, telemetry, or error messages.
7. **Impersonation & SSRF.** Previews, webhooks, and endpoint discovery must not allow unauthorized host access.
8. **Client-side code execution.** Untrusted rendered content must stay isolated from preload/IPC.
9. **Filesystem write boundaries.** Writes must stay within allowed workspace rules.
10. **Vision privacy.** `E-STOP` must release OS input holds and close the hardware camera handle; remote callers cannot silently unmute a hard-muted camera.

## Enforcement points

- Session issuance, pairing, token exchange: [`auth/http.ts`](apps/server/src/auth/http.ts), [`auth/EnvironmentAuth.ts`](apps/server/src/auth/EnvironmentAuth.ts), [`auth/dpop.ts`](apps/server/src/auth/dpop.ts)
- Per-RPC scopes: [`auth/RpcAuthorization.ts`](apps/server/src/auth/RpcAuthorization.ts)
- MCP: [`auth/McpOAuth.ts`](apps/server/src/auth/McpOAuth.ts), [`mcp/McpToolAccess.ts`](apps/server/src/mcp/McpToolAccess.ts), [`mcp/threadAccess.ts`](apps/server/src/mcp/threadAccess.ts), [`mcp/linkOrigin.ts`](apps/server/src/mcp/linkOrigin.ts)
- Guest links: [`guest/GuestShareService.ts`](apps/server/src/guest/GuestShareService.ts)
- Files and assets: [`workspace/WorkspaceFileSystem.ts`](apps/server/src/workspace/WorkspaceFileSystem.ts), [`assets/AssetAccess.ts`](apps/server/src/assets/AssetAccess.ts)
- Managed policy: [`apps/server/src/policy`](apps/server/src/policy)
- Desktop preview isolation: [`preview/WebviewPreferences.ts`](apps/desktop/src/preview/WebviewPreferences.ts)
- Vision v2 sidecar & policy: [`apps/server/src/vision/LunaxVisionService.ts`](apps/server/src/vision/LunaxVisionService.ts), [`native/lunax-vision/`](native/lunax-vision/)
