import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";

import { decryptSecret, encryptSecret, hmacSha256Hex } from "./crypto.ts";
import type { D1Database, D1PreparedStatement, Env } from "./env.ts";
import { handleHubRequest, isSafePublicTunnelUrl, isValidRedirectUri } from "./index.ts";
import { buildQrSvgSpec } from "./qr.ts";

class InMemoryD1 implements D1Database {
  users = new Map<string, Record<string, unknown>>();
  sessions = new Map<string, Record<string, unknown>>();
  oauth_states = new Map<string, Record<string, unknown>>();
  exchange_codes = new Map<string, Record<string, unknown>>();
  hosts = new Map<string, Record<string, unknown>>();
  account_projects = new Map<string, Record<string, unknown>>();
  offline_queue = new Map<string, Record<string, unknown>>();

  prepare(query: string): D1PreparedStatement {
    const db = this;
    let params: unknown[] = [];
    const stmt: D1PreparedStatement = {
      bind(...values: ReadonlyArray<unknown>) {
        params = [...values];
        return stmt;
      },
      async first<T = Record<string, unknown>>() {
        const res = await db.exec(query, params);
        return (res[0] as T | undefined) ?? null;
      },
      async run() {
        await db.exec(query, params);
        return { success: true, meta: { changes: 1 } };
      },
      async all<T = Record<string, unknown>>() {
        const results = await db.exec(query, params);
        return { success: true, results: results as T[] };
      },
    };
    return stmt;
  }

  private async exec(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
    const norm = sql.replace(/\s+/g, " ").trim();

    if (norm.startsWith("INSERT INTO users")) {
      const [
        id,
        github_login,
        name,
        email,
        avatar_url,
        github_token_enc,
        github_scopes,
        created_at,
        updated_at,
      ] = params;
      this.users.set(String(id), {
        id,
        github_login,
        name,
        email,
        avatar_url,
        github_token_enc,
        github_scopes,
        created_at,
        updated_at,
      });
      return [];
    }
    if (norm.startsWith("SELECT id FROM users WHERE id = ? OR github_login = ?")) {
      const [id, login] = params;
      for (const row of this.users.values()) {
        if (row.id === id || row.github_login === login) return [{ id: row.id }];
      }
      return [];
    }
    if (norm.startsWith("SELECT * FROM users WHERE id = ?")) {
      const row = this.users.get(String(params[0]));
      return row ? [row] : [];
    }
    if (norm.startsWith("UPDATE users SET")) {
      const [
        github_login,
        name,
        email,
        avatar_url,
        github_token_enc,
        github_scopes,
        updated_at,
        id,
      ] = params;
      const prev = this.users.get(String(id));
      if (prev) {
        this.users.set(String(id), {
          ...prev,
          github_login,
          name,
          email,
          avatar_url,
          github_token_enc,
          github_scopes,
          updated_at,
        });
      }
      return [];
    }

    if (norm.startsWith("INSERT INTO oauth_states")) {
      const [state, client_kind, redirect_uri, local_state, created_at, expires_at] = params;
      this.oauth_states.set(String(state), {
        state,
        client_kind,
        redirect_uri,
        local_state,
        created_at,
        expires_at,
      });
      return [];
    }
    if (
      norm.startsWith(
        "SELECT state, client_kind, redirect_uri, local_state, expires_at FROM oauth_states",
      )
    ) {
      const row = this.oauth_states.get(String(params[0]));
      return row ? [row] : [];
    }
    if (norm.startsWith("DELETE FROM oauth_states")) {
      this.oauth_states.delete(String(params[0]));
      return [];
    }

    if (norm.startsWith("INSERT INTO exchange_codes")) {
      const [code_hash, user_id, client_kind, expires_at, created_at] = params;
      this.exchange_codes.set(String(code_hash), {
        code_hash,
        user_id,
        client_kind,
        expires_at,
        created_at,
      });
      return [];
    }
    if (norm.startsWith("SELECT code_hash, user_id, client_kind, expires_at FROM exchange_codes")) {
      const row = this.exchange_codes.get(String(params[0]));
      return row ? [row] : [];
    }
    if (norm.startsWith("DELETE FROM exchange_codes")) {
      this.exchange_codes.delete(String(params[0]));
      return [];
    }

    if (norm.startsWith("INSERT INTO sessions")) {
      const [id, user_id, client_kind, token_hash, expires_at, created_at, last_used_at] = params;
      this.sessions.set(String(id), {
        id,
        user_id,
        client_kind,
        token_hash,
        expires_at,
        created_at,
        last_used_at,
      });
      return [];
    }
    if (norm.startsWith("SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?")) {
      for (const row of this.sessions.values()) {
        if (row.token_hash === params[0]) return [row];
      }
      return [];
    }
    if (norm.startsWith("UPDATE sessions SET expires_at = ?, last_used_at = ? WHERE id = ?")) {
      const row = this.sessions.get(String(params[2]));
      if (row) Object.assign(row, { expires_at: params[0], last_used_at: params[1] });
      return [];
    }
    if (norm.startsWith("DELETE FROM sessions")) {
      this.sessions.delete(String(params[0]));
      return [];
    }

    if (norm.startsWith("SELECT id, is_primary FROM hosts WHERE user_id = ?")) {
      return [...this.hosts.values()].filter((h) => h.user_id === params[0]);
    }
    if (norm.startsWith("SELECT * FROM hosts WHERE user_id = ?")) {
      return [...this.hosts.values()].filter((h) => h.user_id === params[0]);
    }
    if (norm.startsWith("SELECT * FROM hosts WHERE id = ? AND user_id = ?")) {
      const row = this.hosts.get(String(params[0]));
      return row && row.user_id === params[1] ? [row] : [];
    }
    if (norm.startsWith("SELECT * FROM hosts WHERE id = ?")) {
      const row = this.hosts.get(String(params[0]));
      return row ? [row] : [];
    }
    if (norm.startsWith("SELECT id FROM hosts WHERE id = ? AND user_id = ?")) {
      const row = this.hosts.get(String(params[0]));
      return row && row.user_id === params[1] ? [{ id: row.id }] : [];
    }
    if (norm.startsWith("UPDATE hosts SET is_primary = 0 WHERE user_id = ?")) {
      for (const [k, row] of this.hosts) {
        if (row.user_id === params[0]) this.hosts.set(k, { ...row, is_primary: 0 });
      }
      return [];
    }
    if (norm.startsWith("UPDATE hosts SET is_primary = 1")) {
      const [updated_at, id, user_id] = params;
      const row = this.hosts.get(String(id));
      if (row && row.user_id === user_id)
        this.hosts.set(String(id), { ...row, is_primary: 1, updated_at });
      return [];
    }
    if (norm.startsWith("INSERT INTO hosts")) {
      const [
        id,
        user_id,
        label,
        role,
        is_primary,
        platform,
        version,
        tunnel_url,
        lan_urls_json,
        tailscale_url,
        host_secret_hash,
        bridge_secret_enc,
        last_seen_at,
        created_at,
        updated_at,
      ] = params;
      this.hosts.set(String(id), {
        id,
        user_id,
        label,
        role,
        is_primary,
        platform,
        version,
        tunnel_url,
        lan_urls_json,
        tailscale_url,
        host_secret_hash,
        bridge_secret_enc,
        last_seen_at,
        created_at,
        updated_at,
      });
      return [];
    }
    if (norm.startsWith("UPDATE hosts SET tunnel_url = ?")) {
      const [
        tunnel_url,
        tailscale_url,
        lan_urls_json,
        version,
        platform,
        last_seen_at,
        updated_at,
        id,
      ] = params;
      const row = this.hosts.get(String(id));
      if (row)
        this.hosts.set(String(id), {
          ...row,
          tunnel_url,
          tailscale_url,
          lan_urls_json,
          version,
          platform,
          last_seen_at,
          updated_at,
        });
      return [];
    }
    if (norm.startsWith("UPDATE hosts SET label = ?")) {
      const [
        label,
        role,
        is_primary,
        platform,
        version,
        tunnel_url,
        lan_urls_json,
        tailscale_url,
        host_secret_hash,
        bridge_secret_enc,
        last_seen_at,
        updated_at,
        id,
      ] = params;
      const row = this.hosts.get(String(id));
      if (row)
        this.hosts.set(String(id), {
          ...row,
          label,
          role,
          is_primary,
          platform,
          version,
          tunnel_url,
          lan_urls_json,
          tailscale_url,
          host_secret_hash,
          bridge_secret_enc,
          last_seen_at,
          updated_at,
        });
      return [];
    }
    if (norm.startsWith("DELETE FROM hosts")) {
      const row = this.hosts.get(String(params[0]));
      if (row && row.user_id === params[1]) this.hosts.delete(String(params[0]));
      return [];
    }

    if (norm.startsWith("SELECT id, pinned FROM account_projects WHERE id = ?")) {
      const row = this.account_projects.get(String(params[0]));
      return row ? [{ id: row.id, pinned: row.pinned }] : [];
    }
    if (norm.startsWith("SELECT id FROM account_projects WHERE id = ?")) {
      const row = this.account_projects.get(String(params[0]));
      return row ? [{ id: row.id }] : [];
    }
    if (norm.startsWith("INSERT INTO account_projects")) {
      const [
        id,
        user_id,
        name,
        github_full_name,
        clone_url,
        default_branch,
        is_private,
        host_id,
        local_path,
        description,
        pinned_or_sync,
        last_synced_at_or_upd,
        maybeUpd,
      ] = params;
      const pinned = params.length === 13 ? pinned_or_sync : 0;
      const last_synced_at = params.length === 13 ? last_synced_at_or_upd : pinned_or_sync;
      const updated_at = params.length === 13 ? maybeUpd : last_synced_at_or_upd;
      this.account_projects.set(String(id), {
        id,
        user_id,
        name,
        github_full_name,
        clone_url,
        default_branch,
        is_private,
        host_id,
        local_path,
        description,
        pinned,
        last_synced_at,
        updated_at,
      });
      return [];
    }
    if (norm.startsWith("UPDATE account_projects SET name = ?")) {
      const [
        name,
        github_full_name,
        clone_url,
        default_branch,
        is_private,
        host_id,
        local_path,
        description,
        last_synced_at,
        updated_at,
        id,
      ] = params;
      const row = this.account_projects.get(String(id));
      if (row)
        this.account_projects.set(String(id), {
          ...row,
          name,
          github_full_name,
          clone_url,
          default_branch,
          is_private,
          host_id,
          local_path,
          description,
          last_synced_at,
          updated_at,
        });
      return [];
    }
    if (norm.startsWith("UPDATE account_projects SET pinned = ?")) {
      const [pinned, updated_at, id] = params;
      const row = this.account_projects.get(String(id));
      if (row) this.account_projects.set(String(id), { ...row, pinned, updated_at });
      return [];
    }
    if (norm.startsWith("SELECT * FROM account_projects WHERE user_id = ?")) {
      return [...this.account_projects.values()].filter((p) => p.user_id === params[0]);
    }

    if (norm.startsWith("INSERT INTO offline_queue")) {
      const [
        id,
        user_id,
        project_id,
        github_full_name,
        prompt,
        target_branch,
        created_at,
        updated_at,
      ] = params;
      this.offline_queue.set(String(id), {
        id,
        user_id,
        project_id,
        github_full_name,
        prompt,
        target_branch,
        status: "queued",
        result_summary: null,
        created_at,
        updated_at,
      });
      return [];
    }
    if (norm.startsWith("SELECT * FROM offline_queue WHERE user_id = ? AND status = 'queued'")) {
      return [...this.offline_queue.values()].filter(
        (q) => q.user_id === params[0] && q.status === "queued",
      );
    }
    if (norm.startsWith("SELECT * FROM offline_queue WHERE user_id = ?")) {
      return [...this.offline_queue.values()].filter((q) => q.user_id === params[0]);
    }
    if (norm.startsWith("UPDATE offline_queue SET status = ?")) {
      const [status, result_summary, updated_at, id, user_id] = params;
      const row = this.offline_queue.get(String(id));
      if (row && row.user_id === user_id) {
        this.offline_queue.set(String(id), { ...row, status, result_summary, updated_at });
      }
      return [];
    }

    throw new Error(`Unhandled SQL in test mock: ${norm}`);
  }
}

function makeTestEnv(db: InMemoryD1): Env {
  const keyBytes = new Uint8Array(32).fill(7);
  const keyB64 = btoa(String.fromCharCode(...keyBytes));
  return {
    DB: db,
    HUB_SESSION_SECRET: "test-hub-session-secret-0123456789abcdef",
    HUB_ENCRYPTION_KEY: keyB64,
    GITHUB_CLIENT_ID: "gh_client_id",
    GITHUB_CLIENT_SECRET: "gh_client_secret",
  };
}

NodeTest.test("crypto AES-256-GCM roundtrip & QR generator", async () => {
  const keyBytes = new Uint8Array(32).fill(11);
  const keyB64 = btoa(String.fromCharCode(...keyBytes));
  const encrypted = await encryptSecret("gho_secret_token_123", keyB64);
  NodeAssert.ok(encrypted.startsWith("v1."));
  const decrypted = await decryptSecret(encrypted, keyB64);
  NodeAssert.equal(decrypted, "gho_secret_token_123");

  const qr = buildQrSvgSpec(
    "lunax://pair?pairingUrl=https%3A%2F%2Fdemo.trycloudflare.com%23token%3Dabc",
  );
  NodeAssert.ok(qr.size >= 21);
  NodeAssert.ok(qr.path.startsWith("M"));
});

NodeTest.test("URL validation guards against open redirects & SSRF private IPs", () => {
  NodeAssert.equal(isValidRedirectUri("/", "web"), true);
  NodeAssert.equal(isValidRedirectUri("https://evil.com", "web"), false);
  NodeAssert.equal(isValidRedirectUri("lunax://cloud-auth", "mobile"), true);
  NodeAssert.equal(
    isValidRedirectUri("http://127.0.0.1:3888/api/lunax/cloud/oauth-callback", "desktop"),
    true,
  );
  NodeAssert.equal(
    isValidRedirectUri("http://10.0.0.5:3888/api/lunax/cloud/oauth-callback", "desktop"),
    false,
  );

  NodeAssert.equal(
    isSafePublicTunnelUrl("https://demo-tunnel.trycloudflare.com/"),
    "https://demo-tunnel.trycloudflare.com",
  );
  NodeAssert.equal(isSafePublicTunnelUrl("http://demo-tunnel.trycloudflare.com"), null);
  NodeAssert.equal(isSafePublicTunnelUrl("https://127.0.0.1:3888"), null);
  NodeAssert.equal(isSafePublicTunnelUrl("https://192.168.1.25:3888"), null);
  NodeAssert.equal(isSafePublicTunnelUrl("https://localhost:3888"), null);
});

NodeTest.test("a login in use never runs out, and an unused one still does", async (t) => {
  const now = Date.parse("2026-12-23T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const db = new InMemoryD1();
  const env = makeTestEnv(db);
  const day = 24 * 60 * 60 * 1000;
  const signIn = async (token: string, daysLeft: number) => {
    db.sessions.set(token, {
      id: token,
      user_id: "user",
      token_hash: await hmacSha256Hex(env.HUB_SESSION_SECRET, token),
      expires_at: new Date(now + daysLeft * day).toISOString(),
    });
  };
  const daysLeft = (token: string) =>
    (Date.parse(String(db.sessions.get(token)?.expires_at)) - now) / day;
  const me = async (token: string) =>
    (
      await handleHubRequest(
        new Request("https://hub.example.workers.dev/api/me", {
          headers: { Authorization: `Bearer ${token}` },
        }),
        env,
      )
    ).status;
  db.users.set("user", { id: "user", github_login: "dev" });
  await signIn("used", 10);
  await signIn("fresh", 300);
  await signIn("stale", -1);

  NodeAssert.equal(await me("used"), 200);
  NodeAssert.equal(daysLeft("used"), 365);
  NodeAssert.equal(await me("fresh"), 200);
  NodeAssert.equal(daysLeft("fresh"), 300);
  NodeAssert.equal(await me("stale"), 401);
  NodeAssert.equal(db.sessions.has("stale"), false);
});

NodeTest.test(
  "OAuth desktop exchange, primary host switching, heartbeat project sync, bridge HMAC & offline queue",
  async () => {
    const db = new InMemoryD1();
    const env = makeTestEnv(db);

    const healthRes = await handleHubRequest(
      new Request("https://hub.example.workers.dev/health"),
      env,
    );
    NodeAssert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; githubConfigured: boolean };
    NodeAssert.equal(health.ok, true);
    NodeAssert.equal(health.githubConfigured, true);

    const authStart = await handleHubRequest(
      new Request(
        "https://hub.example.workers.dev/auth/github?client=desktop&redirect=" +
          encodeURIComponent("http://127.0.0.1:3888/api/lunax/cloud/oauth-callback") +
          "&localState=xyz987",
      ),
      env,
    );
    NodeAssert.equal(authStart.status, 302);
    const ghAuthorize = new URL(authStart.headers.get("location")!);
    const state = ghAuthorize.searchParams.get("state")!;
    NodeAssert.ok(state.length > 10);

    const mockFetch: typeof fetch = async (input, init) => {
      const target =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target === "https://github.com/login/oauth/access_token") {
        return new Response(
          JSON.stringify({ access_token: "gho_test_token", scope: "repo,read:user" }),
          {
            status: 200,
          },
        );
      }
      if (target === "https://api.github.com/user") {
        return new Response(
          JSON.stringify({
            id: 42,
            login: "jagwey",
            name: "Osman",
            email: "osman@example.com",
            avatar_url: "https://avatars.githubusercontent.com/u/42",
          }),
          { status: 200 },
        );
      }
      if (target.startsWith("https://api.github.com/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "jagwey/lunax",
              name: "lunax",
              owner: { login: "jagwey" },
              clone_url: "https://github.com/jagwey/lunax.git",
              html_url: "https://github.com/jagwey/lunax",
              default_branch: "main",
              private: true,
              description: "Personal OS",
              updated_at: "2026-11-25T10:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      if (target === "https://home-pc.trycloudflare.com/api/lunax/cloud/bridge-mint") {
        const headers = new Headers(init?.headers);
        const ts = headers.get("X-Lunax-Hub-Timestamp") ?? "";
        const nonce = headers.get("X-Lunax-Hub-Nonce") ?? "";
        const sig = headers.get("X-Lunax-Hub-Signature") ?? "";
        NodeAssert.ok(ts && nonce && sig);
        const expectedSig = await hmacSha256Hex(registeredBridgeSecret, `${ts}.${nonce}.mobile`);
        NodeAssert.equal(sig, expectedSig);
        return new Response(
          JSON.stringify({ credential: "pair_one_time_123", expiresAt: "2026-11-25T11:00:00Z" }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch: ${target}`);
    };

    const cbRes = await handleHubRequest(
      new Request(
        `https://hub.example.workers.dev/auth/github/callback?code=gh_code&state=${encodeURIComponent(state)}`,
      ),
      env,
      { fetchImpl: mockFetch },
    );
    NodeAssert.equal(cbRes.status, 302);
    const cbLoc = new URL(cbRes.headers.get("location")!);
    NodeAssert.equal(cbLoc.origin, "http://127.0.0.1:3888");
    NodeAssert.equal(cbLoc.searchParams.get("state"), "xyz987");
    const oneTimeCode = cbLoc.searchParams.get("code")!;

    const exRes = await handleHubRequest(
      new Request("https://hub.example.workers.dev/api/auth/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: oneTimeCode }),
      }),
      env,
    );
    NodeAssert.equal(exRes.status, 200);
    const sessionData = (await exRes.json()) as { token: string; user: { githubLogin: string } };
    NodeAssert.equal(sessionData.user.githubLogin, "jagwey");

    // Reusing exchange code must fail
    const exReuse = await handleHubRequest(
      new Request("https://hub.example.workers.dev/api/auth/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: oneTimeCode }),
      }),
      env,
    );
    NodeAssert.equal(exReuse.status, 401);

    // Register Primary Host
    const regRes = await handleHubRequest(
      new Request("https://hub.example.workers.dev/api/hosts/register", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionData.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          environmentId: "env-home-1",
          label: "Ev Masaüstü PC",
          isPrimary: true,
          platform: "win32",
          version: "4.4.0",
          tunnelUrl: "https://home-pc.trycloudflare.com",
        }),
      }),
      env,
    );
    NodeAssert.equal(regRes.status, 200);
    const reg = (await regRes.json()) as {
      hostId: string;
      hostToken: string;
      bridgeSecret: string;
      isPrimary: boolean;
    };
    NodeAssert.equal(reg.isPrimary, true);
    const registeredBridgeSecret = reg.bridgeSecret;

    // Register second host & verify single primary atomicity
    const reg2Res = await handleHubRequest(
      new Request("https://hub.example.workers.dev/api/hosts/register", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionData.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          environmentId: "env-cloud-2",
          label: "Bulut Yedek Runner",
          role: "cloud_fallback",
          isPrimary: false,
        }),
      }),
      env,
    );
    const reg2 = (await reg2Res.json()) as { hostId: string; isPrimary: boolean };
    NodeAssert.equal(reg2.isPrimary, false);

    // Queue an offline task
    const qRes = await handleHubRequest(
      new Request("https://hub.example.workers.dev/api/offline-queue", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionData.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: "Run tests on boot", githubFullName: "jagwey/lunax" }),
      }),
      env,
    );
    NodeAssert.equal(qRes.status, 201);

    // Heartbeat syncs local project & receives pending queue
    const hbRes = await handleHubRequest(
      new Request(`https://hub.example.workers.dev/api/hosts/${reg.hostId}/heartbeat`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${reg.hostToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tunnelUrl: "https://home-pc.trycloudflare.com",
          projects: [
            {
              name: "lunax",
              githubFullName: "jagwey/lunax",
              localPath: "C:\\Users\\Osman\\lunax-dev",
            },
          ],
        }),
      }),
      env,
    );
    NodeAssert.equal(hbRes.status, 200);
    const hbData = (await hbRes.json()) as { pendingQueue: Array<{ prompt: string }> };
    NodeAssert.equal(hbData.pendingQueue.length, 1);
    NodeAssert.equal(hbData.pendingQueue[0]!.prompt, "Run tests on boot");

    // Merged projects work from cloud + local metadata
    const projRes = await handleHubRequest(
      new Request("https://hub.example.workers.dev/api/projects", {
        headers: { Authorization: `Bearer ${sessionData.token}` },
      }),
      env,
      { fetchImpl: mockFetch },
    );
    NodeAssert.equal(projRes.status, 200);
    const projData = (await projRes.json()) as {
      projects: Array<{ githubFullName: string; hasHostSync: boolean; hasGithub: boolean }>;
    };
    NodeAssert.equal(projData.projects.length, 1);
    NodeAssert.equal(projData.projects[0]!.hasHostSync, true);
    NodeAssert.equal(projData.projects[0]!.hasGithub, true);

    // Mint remote pairing via bridge HMAC
    const mintRes = await handleHubRequest(
      new Request(`https://hub.example.workers.dev/api/hosts/${reg.hostId}/mint-pairing`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionData.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ clientKind: "mobile" }),
      }),
      env,
      { fetchImpl: mockFetch },
    );
    NodeAssert.equal(mintRes.status, 200);
    const minted = (await mintRes.json()) as {
      code: string;
      pairingUrl: string;
      directWebUrl: string;
      qr: { path: string };
    };
    NodeAssert.equal(minted.code, "pair_one_time_123");
    NodeAssert.equal(
      minted.pairingUrl,
      "https://home-pc.trycloudflare.com#token=pair_one_time_123",
    );
    NodeAssert.equal(
      minted.directWebUrl,
      "https://home-pc.trycloudflare.com/pair#token=pair_one_time_123",
    );
    NodeAssert.ok(minted.qr.path.length > 10);
  },
);
