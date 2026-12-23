import {
  decryptSecret,
  encryptSecret,
  hmacSha256Hex,
  randomToken,
  sha256Hex,
  timingSafeEqual,
} from "./crypto.ts";
import type { Env } from "./env.ts";
import {
  commitGitHubFile,
  exchangeGitHubCode,
  fetchGitHubFile,
  fetchGitHubRepos,
  fetchGitHubTree,
  fetchGitHubUser,
  type GitHubRepoSummary,
} from "./github.ts";
import {
  decodeBase64Bytes,
  LUNAX_FAVICON_32_PNG_BASE64,
  LUNAX_LOGO_192_PNG_BASE64,
} from "./logoAsset.ts";
import { buildQrSvgSpec } from "./qr.ts";
import { renderHubPortalHtml } from "./ui.ts";

const SESSION_COOKIE_NAME = "lunax_hub_session";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const EXCHANGE_CODE_TTL_MS = 2 * 60 * 1000;
/** A login lasts this long after its last use: `resolveAuthenticatedUser` renews it. */
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const HOST_ONLINE_WINDOW_MS = 75 * 1000;

interface UserRow {
  readonly id: string;
  readonly github_login: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly avatar_url: string | null;
  readonly github_token_enc: string;
  readonly github_scopes: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface HostRow {
  readonly id: string;
  readonly user_id: string;
  readonly label: string;
  readonly role: string;
  readonly is_primary: number;
  readonly platform: string | null;
  readonly version: string | null;
  readonly tunnel_url: string | null;
  readonly lan_urls_json: string;
  readonly tailscale_url: string | null;
  readonly host_secret_hash: string;
  readonly bridge_secret_enc: string;
  readonly last_seen_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface AccountProjectRow {
  readonly id: string;
  readonly user_id: string;
  readonly name: string;
  readonly github_full_name: string | null;
  readonly clone_url: string | null;
  readonly default_branch: string;
  readonly is_private: number;
  readonly host_id: string | null;
  readonly local_path: string | null;
  readonly description: string | null;
  readonly pinned: number;
  readonly last_synced_at: string | null;
  readonly updated_at: string;
}

interface OfflineQueueRow {
  readonly id: string;
  readonly user_id: string;
  readonly project_id: string | null;
  readonly github_full_name: string | null;
  readonly prompt: string;
  readonly target_branch: string | null;
  readonly status: string;
  readonly result_summary: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface HubDeps {
  readonly fetchImpl?: typeof fetch;
}

function nowIso(): string {
  return new Date().toISOString();
}

function isAllowedCorsOrigin(origin: string | null, selfOrigin: string): string | null {
  if (!origin) return null;
  if (origin === selfOrigin) return origin;
  if (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return origin;
  if (/^lunax(?:-dev|-preview)?:\/\/app$/i.test(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(origin)) return origin;
  return null;
}

function withCorsHeaders(request: Request, response: Response, selfOrigin: string): Response {
  const allowedOrigin = isAllowedCorsOrigin(request.headers.get("origin"), selfOrigin);
  if (!allowedOrigin) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", allowedOrigin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function json(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function jsonError(status: number, code: string, message: string): Response {
  return json({ ok: false, error: code, message }, status);
}

function parseCookies(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, decodeURIComponent(val));
  }
  return map;
}

export function isValidRedirectUri(redirectUri: string, clientKind: string): boolean {
  if (clientKind === "web") {
    return redirectUri === "/";
  }
  if (
    redirectUri === "lunax://cloud-auth" ||
    redirectUri === "lunax-dev://cloud-auth" ||
    redirectUri === "lunax-preview://cloud-auth"
  ) {
    return clientKind === "mobile" || clientKind === "desktop";
  }
  if (clientKind === "desktop") {
    return /^http:\/\/127\.0\.0\.1:\d{1,5}\/api\/lunax\/cloud\/oauth-callback$/.test(redirectUri);
  }
  return false;
}

export function isSafePublicTunnelUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\/+$/g, "");
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "::" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd")
  ) {
    return null;
  }
  const octets = host.split(".");
  if (octets.length === 4 && octets.every((o) => /^\d{1,3}$/.test(o))) {
    const a = Number(octets[0]);
    const b = Number(octets[1]);
    if (
      a === 127 ||
      a === 0 ||
      a === 10 ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return null;
    }
  }
  parsed.pathname = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/+$/g, "");
}

function serializeHost(row: HostRow) {
  let lanUrls: string[] = [];
  try {
    const parsed = JSON.parse(row.lan_urls_json);
    if (Array.isArray(parsed)) {
      lanUrls = parsed.filter((u): u is string => typeof u === "string");
    }
  } catch {
    lanUrls = [];
  }
  const lastSeenMs = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
  const online = Boolean(
    row.last_seen_at &&
    Number.isFinite(lastSeenMs) &&
    Date.now() - lastSeenMs <= HOST_ONLINE_WINDOW_MS,
  );
  return {
    id: row.id,
    label: row.label,
    role: row.role,
    isPrimary: row.is_primary === 1,
    platform: row.platform,
    version: row.version,
    tunnelUrl: row.tunnel_url,
    hasTunnel: Boolean(row.tunnel_url),
    lanUrls,
    tailscaleUrl: row.tailscale_url,
    lastSeenAt: row.last_seen_at,
    online,
  };
}

function serializeUser(row: UserRow) {
  return {
    id: row.id,
    githubLogin: row.github_login,
    name: row.name,
    email: row.email,
    avatarUrl: row.avatar_url,
  };
}

function makeSessionCookie(rawToken: string, isHttps: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_TTL_MS / 1000}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

function clearSessionCookie(isHttps: boolean): string {
  const attrs = [`${SESSION_COOKIE_NAME}=`, "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=0"];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

async function resolveAuthenticatedUser(
  request: Request,
  env: Env,
): Promise<{
  readonly user: UserRow;
  readonly sessionId: string;
} | null> {
  let rawToken: string | null = null;
  const authHeader = request.headers.get("authorization") ?? "";
  if (/^Bearer\s+/i.test(authHeader)) {
    rawToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  if (!rawToken) {
    const cookies = parseCookies(request.headers.get("cookie"));
    rawToken = cookies.get(SESSION_COOKIE_NAME) ?? null;
  }
  if (!rawToken) return null;

  const tokenHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawToken);
  const session = await env.DB.prepare(
    "SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?",
  )
    .bind(tokenHash)
    .first<{ id: string; user_id: string; expires_at: string }>();
  if (!session) return null;
  if (Date.parse(session.expires_at) <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(session.id).run();
    return null;
  }

  const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?")
    .bind(session.user_id)
    .first<UserRow>();
  if (!user) return null;
  // Halfway, so that most requests stay free of a database write.
  if (Date.parse(session.expires_at) - Date.now() < SESSION_TTL_MS / 2) {
    await env.DB.prepare("UPDATE sessions SET expires_at = ?, last_used_at = ? WHERE id = ?")
      .bind(new Date(Date.now() + SESSION_TTL_MS).toISOString(), nowIso(), session.id)
      .run();
  }
  return { user, sessionId: session.id };
}

async function resolveAuthenticatedHost(
  request: Request,
  hostId: string,
  env: Env,
): Promise<HostRow | null> {
  const authHeader = request.headers.get("authorization") ?? "";
  if (!/^Bearer\s+/i.test(authHeader)) return null;
  const rawToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!rawToken) return null;

  const host = await env.DB.prepare("SELECT * FROM hosts WHERE id = ?")
    .bind(hostId)
    .first<HostRow>();
  if (!host) return null;
  const providedHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawToken);
  if (!timingSafeEqual(providedHash, host.host_secret_hash)) return null;
  return host;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function handleHubRequest(
  request: Request,
  env: Env,
  deps: HubDeps = {},
): Promise<Response> {
  const url = new URL(request.url);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const githubConfigured = Boolean(
    env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim(),
  );

  if (request.method === "OPTIONS") {
    const allowedOrigin = isAllowedCorsOrigin(request.headers.get("origin"), url.origin);
    return new Response(null, {
      status: 204,
      headers: allowedOrigin
        ? {
            "Access-Control-Allow-Origin": allowedOrigin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type",
            "Access-Control-Max-Age": "86400",
            Vary: "Origin",
          }
        : {},
    });
  }

  const respond = (response: Response) => withCorsHeaders(request, response, url.origin);

  try {
    if (request.method === "GET" && url.pathname === "/health") {
      return respond(
        json({
          ok: true,
          service: "lunax-hub",
          version: "1.0.0",
          githubConfigured,
        }),
      );
    }

    if (request.method === "GET" && url.pathname === "/") {
      return new Response(renderHubPortalHtml({ githubConfigured, origin: url.origin }), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (request.method === "GET" && url.pathname === "/logo.png") {
      return new Response(decodeBase64Bytes(LUNAX_LOGO_192_PNG_BASE64), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    if (
      request.method === "GET" &&
      (url.pathname === "/favicon.png" || url.pathname === "/favicon.ico")
    ) {
      return new Response(decodeBase64Bytes(LUNAX_FAVICON_32_PNG_BASE64), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    if (request.method === "GET" && url.pathname === "/auth/github") {
      if (!githubConfigured) {
        return respond(
          jsonError(
            503,
            "github_oauth_not_configured",
            "GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are required.",
          ),
        );
      }
      const clientKind = (url.searchParams.get("client") ?? "web").trim();
      if (clientKind !== "web" && clientKind !== "desktop" && clientKind !== "mobile") {
        return respond(jsonError(400, "invalid_client_kind", "Invalid client kind."));
      }
      const redirectUri = (
        url.searchParams.get("redirect") ?? (clientKind === "web" ? "/" : "")
      ).trim();
      if (!isValidRedirectUri(redirectUri, clientKind)) {
        return respond(jsonError(400, "invalid_redirect_uri", "Disallowed OAuth redirect URI."));
      }
      const localState = (url.searchParams.get("localState") ?? "").trim().slice(0, 256) || null;
      const state = randomToken(24);
      const now = nowIso();
      const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString();

      await env.DB.prepare(
        "INSERT INTO oauth_states (state, client_kind, redirect_uri, local_state, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
        .bind(state, clientKind, redirectUri, localState, now, expiresAt)
        .run();

      const authorizeUrl = new URL("https://github.com/login/oauth/authorize");
      authorizeUrl.searchParams.set("client_id", env.GITHUB_CLIENT_ID!.trim());
      authorizeUrl.searchParams.set("redirect_uri", `${url.origin}/auth/github/callback`);
      authorizeUrl.searchParams.set("scope", "read:user user:email repo");
      authorizeUrl.searchParams.set("state", state);
      return Response.redirect(authorizeUrl.toString(), 302);
    }

    if (request.method === "GET" && url.pathname === "/auth/github/callback") {
      if (!githubConfigured) {
        return respond(
          jsonError(503, "github_oauth_not_configured", "GitHub OAuth not configured."),
        );
      }
      const oauthError = url.searchParams.get("error");
      if (oauthError) {
        return respond(
          jsonError(
            400,
            "github_oauth_denied",
            url.searchParams.get("error_description") ?? oauthError,
          ),
        );
      }
      const code = (url.searchParams.get("code") ?? "").trim();
      const state = (url.searchParams.get("state") ?? "").trim();
      if (!code || !state) {
        return respond(jsonError(400, "missing_oauth_params", "Missing code or state."));
      }

      const oauthState = await env.DB.prepare(
        "SELECT state, client_kind, redirect_uri, local_state, expires_at FROM oauth_states WHERE state = ?",
      )
        .bind(state)
        .first<{
          state: string;
          client_kind: string;
          redirect_uri: string;
          local_state: string | null;
          expires_at: string;
        }>();
      await env.DB.prepare("DELETE FROM oauth_states WHERE state = ?").bind(state).run();

      if (!oauthState || Date.parse(oauthState.expires_at) <= Date.now()) {
        return respond(jsonError(400, "invalid_oauth_state", "OAuth state expired or invalid."));
      }

      const tokenRes = await exchangeGitHubCode({
        clientId: env.GITHUB_CLIENT_ID!.trim(),
        clientSecret: env.GITHUB_CLIENT_SECRET!.trim(),
        code,
        redirectUri: `${url.origin}/auth/github/callback`,
        fetchImpl,
      });
      const ghUser = await fetchGitHubUser(tokenRes.accessToken, fetchImpl);
      const tokenEnc = await encryptSecret(tokenRes.accessToken, env.HUB_ENCRYPTION_KEY);
      const userId = `gh_${ghUser.id}`;
      const now = nowIso();

      const existing = await env.DB.prepare("SELECT id FROM users WHERE id = ? OR github_login = ?")
        .bind(userId, ghUser.login)
        .first<{ id: string }>();

      const resolvedUserId = existing?.id ?? userId;
      if (existing) {
        await env.DB.prepare(
          "UPDATE users SET github_login = ?, name = ?, email = ?, avatar_url = ?, github_token_enc = ?, github_scopes = ?, updated_at = ? WHERE id = ?",
        )
          .bind(
            ghUser.login,
            ghUser.name,
            ghUser.email,
            ghUser.avatarUrl,
            tokenEnc,
            tokenRes.scope,
            now,
            resolvedUserId,
          )
          .run();
      } else {
        await env.DB.prepare(
          "INSERT INTO users (id, github_login, name, email, avatar_url, github_token_enc, github_scopes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
          .bind(
            resolvedUserId,
            ghUser.login,
            ghUser.name,
            ghUser.email,
            ghUser.avatarUrl,
            tokenEnc,
            tokenRes.scope,
            now,
            now,
          )
          .run();
      }

      if (oauthState.client_kind === "web") {
        const rawSession = randomToken(32);
        const tokenHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawSession);
        const sessionId = `ses_${randomToken(12)}`;
        const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
        await env.DB.prepare(
          "INSERT INTO sessions (id, user_id, client_kind, token_hash, expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
          .bind(sessionId, resolvedUserId, "web", tokenHash, expiresAt, now, now)
          .run();

        const isHttps = url.protocol === "https:";
        return new Response(null, {
          status: 302,
          headers: {
            Location: `${url.origin}/`,
            "Set-Cookie": makeSessionCookie(rawSession, isHttps),
          },
        });
      }

      const rawCode = randomToken(24);
      const codeHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawCode);
      const expiresAt = new Date(Date.now() + EXCHANGE_CODE_TTL_MS).toISOString();
      await env.DB.prepare(
        "INSERT INTO exchange_codes (code_hash, user_id, client_kind, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(codeHash, resolvedUserId, oauthState.client_kind, expiresAt, now)
        .run();

      const target = new URL(oauthState.redirect_uri);
      target.searchParams.set("code", rawCode);
      if (oauthState.local_state) {
        target.searchParams.set("state", oauthState.local_state);
      }
      return Response.redirect(target.toString(), 302);
    }

    if (request.method === "POST" && url.pathname === "/api/auth/exchange") {
      const body = await readJsonBody(request);
      const rawCode = typeof body?.code === "string" ? body.code.trim() : "";
      if (!rawCode) {
        return respond(jsonError(400, "missing_code", "Exchange code is required."));
      }
      const codeHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawCode);
      const row = await env.DB.prepare(
        "SELECT code_hash, user_id, client_kind, expires_at FROM exchange_codes WHERE code_hash = ?",
      )
        .bind(codeHash)
        .first<{ code_hash: string; user_id: string; client_kind: string; expires_at: string }>();
      await env.DB.prepare("DELETE FROM exchange_codes WHERE code_hash = ?").bind(codeHash).run();

      if (!row || Date.parse(row.expires_at) <= Date.now()) {
        return respond(
          jsonError(401, "invalid_exchange_code", "Exchange code is invalid or expired."),
        );
      }

      const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?")
        .bind(row.user_id)
        .first<UserRow>();
      if (!user) {
        return respond(jsonError(401, "user_not_found", "User account no longer exists."));
      }

      const rawSession = randomToken(32);
      const tokenHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawSession);
      const sessionId = `ses_${randomToken(12)}`;
      const now = nowIso();
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      await env.DB.prepare(
        "INSERT INTO sessions (id, user_id, client_kind, token_hash, expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(sessionId, user.id, row.client_kind, tokenHash, expiresAt, now, now)
        .run();

      return respond(
        json({
          token: rawSession,
          expiresAt,
          user: serializeUser(user),
        }),
      );
    }

    if (request.method === "POST" && url.pathname === "/api/auth/logout") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (auth) {
        await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(auth.sessionId).run();
      }
      return respond(
        json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(url.protocol === "https:") }),
      );
    }

    if (request.method === "GET" && url.pathname === "/api/me") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) {
        return respond(jsonError(401, "unauthorized", "Authentication required."));
      }
      const hostRows = await env.DB.prepare(
        "SELECT * FROM hosts WHERE user_id = ? ORDER BY is_primary DESC, updated_at DESC",
      )
        .bind(auth.user.id)
        .all<HostRow>();
      const hosts = (hostRows.results ?? []).map(serializeHost);
      const primaryHost = hosts.find((h) => h.isPrimary) ?? null;
      const fallbackHost = hosts.find((h) => h.role === "cloud_fallback") ?? null;
      return respond(
        json({
          user: serializeUser(auth.user),
          hosts,
          primaryHost,
          fallbackHost,
          githubConfigured,
        }),
      );
    }

    if (request.method === "POST" && url.pathname === "/api/hosts/register") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) {
        return respond(jsonError(401, "unauthorized", "Authentication required."));
      }
      const body = await readJsonBody(request);
      const label =
        typeof body?.label === "string" && body.label.trim()
          ? body.label.trim().slice(0, 80)
          : "Lunax PC";
      const role = body?.role === "cloud_fallback" ? "cloud_fallback" : "primary";
      const environmentId =
        typeof body?.environmentId === "string" ? body.environmentId.trim() : "";
      const requestedHostId = typeof body?.hostId === "string" ? body.hostId.trim() : "";
      const platform =
        typeof body?.platform === "string" ? body.platform.trim().slice(0, 40) : null;
      const version = typeof body?.version === "string" ? body.version.trim().slice(0, 40) : null;
      const tunnelUrl = isSafePublicTunnelUrl(
        typeof body?.tunnelUrl === "string" ? body.tunnelUrl : null,
      );
      const tailscaleUrl = isSafePublicTunnelUrl(
        typeof body?.tailscaleUrl === "string" ? body.tailscaleUrl : null,
      );
      const lanUrls = Array.isArray(body?.lanUrls)
        ? body.lanUrls.filter((u): u is string => typeof u === "string").slice(0, 12)
        : [];

      const existingHosts = await env.DB.prepare(
        "SELECT id, is_primary FROM hosts WHERE user_id = ?",
      )
        .bind(auth.user.id)
        .all<{ id: string; is_primary: number }>();
      const hostList = existingHosts.results ?? [];

      let hostId = "";
      if (requestedHostId && hostList.some((h) => h.id === requestedHostId)) {
        hostId = requestedHostId;
      } else if (environmentId) {
        const digest = await sha256Hex(`${auth.user.id}:${environmentId}`);
        hostId = `host_${digest.slice(0, 20)}`;
      } else {
        hostId = `host_${randomToken(12)}`;
      }

      const rawHostToken = randomToken(32);
      const hostSecretHash = await hmacSha256Hex(env.HUB_SESSION_SECRET, rawHostToken);
      const rawBridgeSecret = randomToken(32);
      const bridgeSecretEnc = await encryptSecret(rawBridgeSecret, env.HUB_ENCRYPTION_KEY);

      const wantsPrimary =
        body?.isPrimary === true || (role === "primary" && hostList.length === 0);
      if (wantsPrimary) {
        await env.DB.prepare("UPDATE hosts SET is_primary = 0 WHERE user_id = ?")
          .bind(auth.user.id)
          .run();
      }
      const isPrimaryInt = wantsPrimary ? 1 : 0;
      const now = nowIso();
      const existsForUser = hostList.some((h) => h.id === hostId);

      if (existsForUser) {
        await env.DB.prepare(
          "UPDATE hosts SET label = ?, role = ?, is_primary = ?, platform = ?, version = ?, tunnel_url = ?, lan_urls_json = ?, tailscale_url = ?, host_secret_hash = ?, bridge_secret_enc = ?, last_seen_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        )
          .bind(
            label,
            role,
            isPrimaryInt,
            platform,
            version,
            tunnelUrl,
            JSON.stringify(lanUrls),
            tailscaleUrl,
            hostSecretHash,
            bridgeSecretEnc,
            now,
            now,
            hostId,
            auth.user.id,
          )
          .run();
      } else {
        await env.DB.prepare(
          "INSERT INTO hosts (id, user_id, label, role, is_primary, platform, version, tunnel_url, lan_urls_json, tailscale_url, host_secret_hash, bridge_secret_enc, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
          .bind(
            hostId,
            auth.user.id,
            label,
            role,
            isPrimaryInt,
            platform,
            version,
            tunnelUrl,
            JSON.stringify(lanUrls),
            tailscaleUrl,
            hostSecretHash,
            bridgeSecretEnc,
            now,
            now,
            now,
          )
          .run();
      }

      return respond(
        json({
          hostId,
          hostToken: rawHostToken,
          bridgeSecret: rawBridgeSecret,
          isPrimary: wantsPrimary,
        }),
      );
    }

    const heartbeatMatch = /^\/api\/hosts\/([^/]+)\/heartbeat$/.exec(url.pathname);
    if (request.method === "POST" && heartbeatMatch) {
      const hostId = decodeURIComponent(heartbeatMatch[1]!);
      const host = await resolveAuthenticatedHost(request, hostId, env);
      if (!host) {
        return respond(jsonError(401, "invalid_host_token", "Invalid host token."));
      }
      const body = await readJsonBody(request);
      const now = nowIso();
      const tunnelUrl =
        body && "tunnelUrl" in body
          ? isSafePublicTunnelUrl(typeof body.tunnelUrl === "string" ? body.tunnelUrl : null)
          : host.tunnel_url;
      const tailscaleUrl =
        body && "tailscaleUrl" in body
          ? isSafePublicTunnelUrl(typeof body.tailscaleUrl === "string" ? body.tailscaleUrl : null)
          : host.tailscale_url;
      const lanUrlsJson = Array.isArray(body?.lanUrls)
        ? JSON.stringify(
            body.lanUrls.filter((u): u is string => typeof u === "string").slice(0, 12),
          )
        : host.lan_urls_json;
      const version =
        typeof body?.version === "string" && body.version.trim()
          ? body.version.trim().slice(0, 40)
          : host.version;
      const platform =
        typeof body?.platform === "string" && body.platform.trim()
          ? body.platform.trim().slice(0, 40)
          : host.platform;

      await env.DB.prepare(
        "UPDATE hosts SET tunnel_url = ?, tailscale_url = ?, lan_urls_json = ?, version = ?, platform = ?, last_seen_at = ?, updated_at = ? WHERE id = ?",
      )
        .bind(tunnelUrl, tailscaleUrl, lanUrlsJson, version, platform, now, now, host.id)
        .run();

      const syncedProjects = Array.isArray(body?.projects) ? body.projects : [];
      for (const rawProj of syncedProjects.slice(0, 80)) {
        if (typeof rawProj !== "object" || rawProj === null) continue;
        const p = rawProj as Record<string, unknown>;
        const name = typeof p.name === "string" ? p.name.trim().slice(0, 120) : "";
        if (!name) continue;
        const githubFullName =
          typeof p.githubFullName === "string" && p.githubFullName.includes("/")
            ? p.githubFullName.trim().slice(0, 160)
            : null;
        const localPath = typeof p.localPath === "string" ? p.localPath.trim().slice(0, 512) : null;
        const cloneUrl =
          typeof p.cloneUrl === "string"
            ? p.cloneUrl.trim().slice(0, 260)
            : githubFullName
              ? `https://github.com/${githubFullName}.git`
              : null;
        const defaultBranch =
          typeof p.defaultBranch === "string" && p.defaultBranch.trim()
            ? p.defaultBranch.trim().slice(0, 80)
            : "main";
        const isPrivate = p.isPrivate === true ? 1 : 0;
        const description =
          typeof p.description === "string" ? p.description.trim().slice(0, 300) : null;
        const keyMaterial = `${host.user_id}:${host.id}:${(githubFullName ?? localPath ?? name).toLowerCase()}`;
        const projectId = `prj_${(await sha256Hex(keyMaterial)).slice(0, 22)}`;

        const existingProj = await env.DB.prepare(
          "SELECT id, pinned FROM account_projects WHERE id = ?",
        )
          .bind(projectId)
          .first<{ id: string; pinned: number }>();

        if (existingProj) {
          await env.DB.prepare(
            "UPDATE account_projects SET name = ?, github_full_name = ?, clone_url = ?, default_branch = ?, is_private = ?, host_id = ?, local_path = ?, description = ?, last_synced_at = ?, updated_at = ? WHERE id = ?",
          )
            .bind(
              name,
              githubFullName,
              cloneUrl,
              defaultBranch,
              isPrivate,
              host.id,
              localPath,
              description,
              now,
              now,
              projectId,
            )
            .run();
        } else {
          await env.DB.prepare(
            "INSERT INTO account_projects (id, user_id, name, github_full_name, clone_url, default_branch, is_private, host_id, local_path, description, pinned, last_synced_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
          )
            .bind(
              projectId,
              host.user_id,
              name,
              githubFullName,
              cloneUrl,
              defaultBranch,
              isPrivate,
              host.id,
              localPath,
              description,
              now,
              now,
            )
            .run();
        }
      }

      const queueRows = await env.DB.prepare(
        "SELECT * FROM offline_queue WHERE user_id = ? AND status = 'queued' ORDER BY created_at ASC LIMIT 25",
      )
        .bind(host.user_id)
        .all<OfflineQueueRow>();

      return respond(
        json({
          ok: true,
          pendingQueue: (queueRows.results ?? []).map((q) => ({
            id: q.id,
            projectId: q.project_id,
            githubFullName: q.github_full_name,
            prompt: q.prompt,
            targetBranch: q.target_branch,
            status: q.status,
            createdAt: q.created_at,
          })),
        }),
      );
    }

    const setPrimaryMatch = /^\/api\/hosts\/([^/]+)\/set-primary$/.exec(url.pathname);
    if (request.method === "POST" && setPrimaryMatch) {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const hostId = decodeURIComponent(setPrimaryMatch[1]!);
      const target = await env.DB.prepare("SELECT id FROM hosts WHERE id = ? AND user_id = ?")
        .bind(hostId, auth.user.id)
        .first<{ id: string }>();
      if (!target) return respond(jsonError(404, "host_not_found", "Host not found."));

      await env.DB.prepare("UPDATE hosts SET is_primary = 0 WHERE user_id = ?")
        .bind(auth.user.id)
        .run();
      await env.DB.prepare(
        "UPDATE hosts SET is_primary = 1, updated_at = ? WHERE id = ? AND user_id = ?",
      )
        .bind(nowIso(), hostId, auth.user.id)
        .run();
      return respond(json({ ok: true, primaryHostId: hostId }));
    }

    const deleteHostMatch = /^\/api\/hosts\/([^/]+)$/.exec(url.pathname);
    if (request.method === "DELETE" && deleteHostMatch) {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const hostId = decodeURIComponent(deleteHostMatch[1]!);
      await env.DB.prepare("DELETE FROM hosts WHERE id = ? AND user_id = ?")
        .bind(hostId, auth.user.id)
        .run();
      return respond(json({ ok: true }));
    }

    const mintMatch = /^\/api\/hosts\/([^/]+)\/mint-pairing$/.exec(url.pathname);
    if (request.method === "POST" && mintMatch) {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const hostId = decodeURIComponent(mintMatch[1]!);
      const host = await env.DB.prepare("SELECT * FROM hosts WHERE id = ? AND user_id = ?")
        .bind(hostId, auth.user.id)
        .first<HostRow>();
      if (!host) return respond(jsonError(404, "host_not_found", "Host not found."));

      const safeTunnel = isSafePublicTunnelUrl(host.tunnel_url);
      if (!safeTunnel) {
        return respond(
          jsonError(503, "host_tunnel_unavailable", "Host has no active HTTPS tunnel URL."),
        );
      }

      const body = await readJsonBody(request);
      const clientKind =
        body?.clientKind === "mobile" || body?.clientKind === "cli" ? body.clientKind : "web";
      const bridgeSecret = await decryptSecret(host.bridge_secret_enc, env.HUB_ENCRYPTION_KEY);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const nonce = randomToken(16);
      const signature = await hmacSha256Hex(bridgeSecret, `${timestamp}.${nonce}.${clientKind}`);

      const bridgeRes = await fetchImpl(`${safeTunnel}/api/lunax/cloud/bridge-mint`, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Lunax-Hub-Timestamp": timestamp,
          "X-Lunax-Hub-Nonce": nonce,
          "X-Lunax-Hub-Signature": signature,
        },
        body: JSON.stringify({ clientKind }),
      }).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        return new Response(JSON.stringify({ message }), { status: 502 });
      });

      const bridgePayload = (await bridgeRes.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!bridgeRes.ok || typeof bridgePayload?.credential !== "string") {
        return respond(
          jsonError(
            502,
            "host_bridge_unreachable",
            typeof bridgePayload?.message === "string"
              ? bridgePayload.message
              : "Could not reach Primary PC tunnel.",
          ),
        );
      }

      const code = bridgePayload.credential;
      const pairingUrl = `${safeTunnel}#token=${code}`;
      const pairingAppLink = `lunax://pair?${new URLSearchParams([["pairingUrl", pairingUrl]]).toString()}`;
      const directWebUrl = `${safeTunnel}/pair#token=${code}`;
      const serialized = serializeHost(host);

      return respond(
        json({
          hostId: host.id,
          label: host.label,
          tunnelUrl: safeTunnel,
          lanUrls: serialized.lanUrls,
          tailscaleUrl: serialized.tailscaleUrl,
          code,
          expiresAt: typeof bridgePayload.expiresAt === "string" ? bridgePayload.expiresAt : null,
          pairingUrl,
          pairingAppLink,
          directWebUrl,
          qr: buildQrSvgSpec(pairingAppLink),
        }),
      );
    }

    if (request.method === "GET" && url.pathname === "/api/projects") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));

      const dbRows = await env.DB.prepare(
        "SELECT * FROM account_projects WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC",
      )
        .bind(auth.user.id)
        .all<AccountProjectRow>();

      let githubRepos: ReadonlyArray<GitHubRepoSummary> = [];
      let githubSynced = false;
      let githubError: string | null = null;

      try {
        const accessToken = await decryptSecret(auth.user.github_token_enc, env.HUB_ENCRYPTION_KEY);
        githubRepos = await fetchGitHubRepos(accessToken, fetchImpl);
        githubSynced = true;
      } catch (err) {
        githubError = err instanceof Error ? err.message : String(err);
      }

      interface MergedProject {
        id: string;
        name: string;
        githubFullName: string | null;
        cloneUrl: string | null;
        defaultBranch: string;
        isPrivate: boolean;
        pinned: boolean;
        hostId: string | null;
        localPath: string | null;
        description: string | null;
        hasHostSync: boolean;
        hasGithub: boolean;
        lastSyncedAt: string | null;
        updatedAt: string;
      }

      const byRepo = new Map<string, MergedProject>();
      const localOnly: MergedProject[] = [];

      for (const row of dbRows.results ?? []) {
        const item: MergedProject = {
          id: row.id,
          name: row.name,
          githubFullName: row.github_full_name,
          cloneUrl: row.clone_url,
          defaultBranch: row.default_branch,
          isPrivate: row.is_private === 1,
          pinned: row.pinned === 1,
          hostId: row.host_id,
          localPath: row.local_path,
          description: row.description,
          hasHostSync: Boolean(row.host_id),
          hasGithub: false,
          lastSyncedAt: row.last_synced_at,
          updatedAt: row.updated_at,
        };
        if (row.github_full_name) {
          const key = row.github_full_name.toLowerCase();
          const prev = byRepo.get(key);
          if (!prev) {
            byRepo.set(key, item);
          } else {
            byRepo.set(key, {
              ...prev,
              pinned: prev.pinned || item.pinned,
              hasHostSync: prev.hasHostSync || item.hasHostSync,
              hostId: prev.hostId ?? item.hostId,
              localPath: prev.localPath ?? item.localPath,
              lastSyncedAt: prev.lastSyncedAt ?? item.lastSyncedAt,
            });
          }
        } else {
          localOnly.push(item);
        }
      }

      for (const repo of githubRepos) {
        const key = repo.fullName.toLowerCase();
        const existing = byRepo.get(key);
        if (existing) {
          existing.hasGithub = true;
          existing.cloneUrl = repo.cloneUrl;
          existing.defaultBranch = repo.defaultBranch;
          existing.isPrivate = repo.isPrivate;
          existing.description = existing.description ?? repo.description;
        } else {
          byRepo.set(key, {
            id: `gh_${repo.fullName}`,
            name: repo.name,
            githubFullName: repo.fullName,
            cloneUrl: repo.cloneUrl,
            defaultBranch: repo.defaultBranch,
            isPrivate: repo.isPrivate,
            pinned: false,
            hostId: null,
            localPath: null,
            description: repo.description,
            hasHostSync: false,
            hasGithub: true,
            lastSyncedAt: null,
            updatedAt: repo.updatedAt ?? nowIso(),
          });
        }
      }

      const merged = [...Array.from(byRepo.values()), ...localOnly].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.hasHostSync !== b.hasHostSync) return a.hasHostSync ? -1 : 1;
        return (b.updatedAt || "").localeCompare(a.updatedAt || "");
      });

      return respond(
        json({
          projects: merged,
          githubSynced,
          githubError,
        }),
      );
    }

    if (request.method === "POST" && url.pathname === "/api/projects/pin") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const body = await readJsonBody(request);
      const githubFullName =
        typeof body?.githubFullName === "string" ? body.githubFullName.trim() : "";
      const name =
        typeof body?.name === "string" && body.name.trim()
          ? body.name.trim()
          : (githubFullName.split("/")[1] ?? "");
      if (!githubFullName || !name) {
        return respond(jsonError(400, "invalid_project", "githubFullName and name are required."));
      }
      const pinned = body?.pinned !== false ? 1 : 0;
      const now = nowIso();
      const id = `pin_${(await sha256Hex(`${auth.user.id}:${githubFullName.toLowerCase()}`)).slice(0, 22)}`;

      const existing = await env.DB.prepare("SELECT id FROM account_projects WHERE id = ?")
        .bind(id)
        .first<{ id: string }>();
      if (existing) {
        await env.DB.prepare("UPDATE account_projects SET pinned = ?, updated_at = ? WHERE id = ?")
          .bind(pinned, now, id)
          .run();
      } else {
        await env.DB.prepare(
          "INSERT INTO account_projects (id, user_id, name, github_full_name, clone_url, default_branch, is_private, host_id, local_path, description, pinned, last_synced_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)",
        )
          .bind(
            id,
            auth.user.id,
            name,
            githubFullName,
            typeof body?.cloneUrl === "string"
              ? body.cloneUrl
              : `https://github.com/${githubFullName}.git`,
            typeof body?.defaultBranch === "string" ? body.defaultBranch : "main",
            body?.isPrivate === true ? 1 : 0,
            typeof body?.description === "string" ? body.description : null,
            pinned,
            now,
            now,
          )
          .run();
      }
      return respond(json({ ok: true, id, pinned: pinned === 1 }));
    }

    const repoTreeMatch = /^\/api\/github\/repos\/([^/]+)\/([^/]+)\/tree$/.exec(url.pathname);
    if (request.method === "GET" && repoTreeMatch) {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const accessToken = await decryptSecret(auth.user.github_token_enc, env.HUB_ENCRYPTION_KEY);
      const entries = await fetchGitHubTree({
        accessToken,
        owner: decodeURIComponent(repoTreeMatch[1]!),
        repo: decodeURIComponent(repoTreeMatch[2]!),
        path: url.searchParams.get("path") ?? "",
        ref: url.searchParams.get("ref") ?? undefined,
        fetchImpl,
      });
      return respond(json({ entries }));
    }

    const repoFileMatch = /^\/api\/github\/repos\/([^/]+)\/([^/]+)\/file$/.exec(url.pathname);
    if (repoFileMatch) {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const accessToken = await decryptSecret(auth.user.github_token_enc, env.HUB_ENCRYPTION_KEY);
      const owner = decodeURIComponent(repoFileMatch[1]!);
      const repo = decodeURIComponent(repoFileMatch[2]!);

      if (request.method === "GET") {
        const file = await fetchGitHubFile({
          accessToken,
          owner,
          repo,
          path: url.searchParams.get("path") ?? "",
          ref: url.searchParams.get("ref") ?? undefined,
          fetchImpl,
        });
        return respond(json(file));
      }

      if (request.method === "PUT") {
        const body = await readJsonBody(request);
        const path = typeof body?.path === "string" ? body.path : "";
        const content = typeof body?.content === "string" ? body.content : "";
        const message =
          typeof body?.message === "string" && body.message.trim()
            ? body.message.trim()
            : `Lunax Cloud: update ${path}`;
        const commit = await commitGitHubFile({
          accessToken,
          owner,
          repo,
          path,
          content,
          message,
          baseBranch: typeof body?.baseBranch === "string" ? body.baseBranch : undefined,
          targetBranch: typeof body?.targetBranch === "string" ? body.targetBranch : undefined,
          sha: typeof body?.sha === "string" ? body.sha : undefined,
          createBranch: body?.createBranch !== false,
          fetchImpl,
        });
        return respond(json({ ok: true, ...commit }));
      }
    }

    if (request.method === "GET" && url.pathname === "/api/offline-queue") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const rows = await env.DB.prepare(
        "SELECT * FROM offline_queue WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
      )
        .bind(auth.user.id)
        .all<OfflineQueueRow>();
      return respond(
        json({
          items: (rows.results ?? []).map((q) => ({
            id: q.id,
            projectId: q.project_id,
            githubFullName: q.github_full_name,
            prompt: q.prompt,
            targetBranch: q.target_branch,
            status: q.status,
            resultSummary: q.result_summary,
            createdAt: q.created_at,
            updatedAt: q.updated_at,
          })),
        }),
      );
    }

    if (request.method === "POST" && url.pathname === "/api/offline-queue") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      const body = await readJsonBody(request);
      const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
      if (!prompt) {
        return respond(jsonError(400, "invalid_prompt", "Task prompt is required."));
      }
      const id = `q_${randomToken(12)}`;
      const now = nowIso();
      const projectId = typeof body?.projectId === "string" ? body.projectId : null;
      const githubFullName = typeof body?.githubFullName === "string" ? body.githubFullName : null;
      const targetBranch = typeof body?.targetBranch === "string" ? body.targetBranch : null;

      await env.DB.prepare(
        "INSERT INTO offline_queue (id, user_id, project_id, github_full_name, prompt, target_branch, status, result_summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'queued', NULL, ?, ?)",
      )
        .bind(id, auth.user.id, projectId, githubFullName, prompt, targetBranch, now, now)
        .run();

      return respond(json({ ok: true, id, status: "queued" }, 201));
    }

    const queueStatusMatch = /^\/api\/offline-queue\/([^/]+)\/status$/.exec(url.pathname);
    if (request.method === "POST" && queueStatusMatch) {
      const queueId = decodeURIComponent(queueStatusMatch[1]!);
      const body = await readJsonBody(request);
      let userId: string | null = null;
      const auth = await resolveAuthenticatedUser(request, env);
      if (auth) {
        userId = auth.user.id;
      } else if (typeof body?.hostId === "string") {
        const host = await resolveAuthenticatedHost(request, body.hostId, env);
        if (host) userId = host.user_id;
      }
      if (!userId) return respond(jsonError(401, "unauthorized", "Authentication required."));

      const status = typeof body?.status === "string" ? body.status : "";
      if (!["queued", "running", "completed", "failed", "cancelled"].includes(status)) {
        return respond(jsonError(400, "invalid_status", "Unsupported queue status."));
      }
      const resultSummary =
        typeof body?.resultSummary === "string" ? body.resultSummary.slice(0, 4000) : null;
      await env.DB.prepare(
        "UPDATE offline_queue SET status = ?, result_summary = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      )
        .bind(status, resultSummary, nowIso(), queueId, userId)
        .run();
      return respond(json({ ok: true, id: queueId, status }));
    }

    if (request.method === "POST" && url.pathname === "/api/cloud-chat") {
      const auth = await resolveAuthenticatedUser(request, env);
      if (!auth) return respond(jsonError(401, "unauthorized", "Authentication required."));
      if (!env.AI) {
        return respond(
          jsonError(503, "ai_binding_unavailable", "Workers AI binding is not configured."),
        );
      }
      const body = await readJsonBody(request);
      const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
      if (!prompt) {
        return respond(jsonError(400, "invalid_prompt", "Prompt is required."));
      }
      const contextLines: string[] = [];
      if (typeof body?.repoFullName === "string") {
        contextLines.push(`Repository: ${body.repoFullName}`);
      }
      if (typeof body?.filePath === "string") {
        contextLines.push(`File: ${body.filePath}`);
      }
      if (typeof body?.fileContent === "string" && body.fileContent.trim()) {
        contextLines.push(`\`\`\`\n${body.fileContent.slice(0, 8000)}\n\`\`\``);
      }

      const messages = [
        {
          role: "system",
          content:
            "Sen Lunax Cloud Hub'ın çevrimdışı yardımcı asistanısın. Kullanıcının ana bilgisayarı kapalıyken GitHub projeleri ve kodları hakkında net, pratik ve Türkçe yanıt ver.",
        },
        {
          role: "user",
          content:
            contextLines.length > 0 ? `${contextLines.join("\n")}\n\nSoru: ${prompt}` : prompt,
        },
      ];

      let usedModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
      let aiOutput: unknown;
      try {
        aiOutput = await env.AI.run(usedModel, { messages });
      } catch {
        usedModel = "@cf/meta/llama-3.1-8b-instruct";
        aiOutput = await env.AI.run(usedModel, { messages });
      }

      const outObj = (
        typeof aiOutput === "object" && aiOutput !== null
          ? (aiOutput as Record<string, unknown>)
          : {}
      ) as Record<string, unknown>;
      const reply =
        typeof outObj.response === "string"
          ? outObj.response
          : Array.isArray(outObj.choices) &&
              typeof (outObj.choices[0] as Record<string, unknown> | undefined)?.message ===
                "object"
            ? String(
                (
                  ((outObj.choices[0] as Record<string, unknown>).message as Record<
                    string,
                    unknown
                  >) ?? {}
                ).content ?? "",
              )
            : String(aiOutput ?? "");

      return respond(json({ reply, model: usedModel }));
    }

    return respond(jsonError(404, "not_found", "Endpoint not found."));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return respond(jsonError(500, "internal_error", message));
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleHubRequest(request, env);
  },
};
