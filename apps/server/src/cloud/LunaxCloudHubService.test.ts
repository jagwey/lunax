// @effect-diagnostics nodeBuiltinImport:off globalTimers:off -- CloudflareTunnelRunner is a plain timer/promise class, tested under vi fake timers.
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type * as NodeChildProcess from "node:child_process";

import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { vi } from "vite-plus/test";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { makeDpopKey } from "../auth/dpop.testkit.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { layerLunaxCloudHubRoutes, makeLunaxCloudHubRoutes } from "./LunaxCloudHubHttpRoutes.ts";
import {
  CloudflareTunnelRunner,
  type CloudflareTunnelRunnerDeps,
  LunaxCloudHubService,
  decodeOfflineQueue,
  extractTryCloudflareUrl,
  layerWithOptions,
  mergeOfflineQueue,
  parseGitHubRemoteUrl,
  verifyBridgeSignature,
} from "./LunaxCloudHubService.ts";

describe("LunaxCloudHubService offline queue", () => {
  it("decodes hub queue items and drops malformed entries", () => {
    const decoded = decodeOfflineQueue([
      { id: " a ", prompt: " hello ", createdAt: "2026-11-30T00:00:00.000Z" },
      { id: "b", prompt: "x", createdAt: "t", source: "mobile", targetThreadId: "thread-1" },
      { id: "", prompt: "empty id", createdAt: "t" },
      { id: "c", prompt: "   ", createdAt: "t" },
      { id: 42, prompt: "bad", createdAt: "t" },
      "garbage",
      null,
    ]);
    assert.deepStrictEqual(decoded, [
      { id: "a", prompt: "hello", createdAt: "2026-11-30T00:00:00.000Z", source: "cloud" },
      { id: "b", prompt: "x", createdAt: "t", source: "mobile", targetThreadId: "thread-1" },
    ]);
    assert.deepStrictEqual(decodeOfflineQueue({ not: "array" }), []);
    assert.deepStrictEqual(decodeOfflineQueue(undefined), []);
  });

  it("merges by id, skips acknowledged ids, and stays bounded", () => {
    const item = (id: string) => ({ id, prompt: id, createdAt: "t", source: "cloud" });
    const merged = mergeOfflineQueue(
      [item("a")],
      [item("a"), item("b"), item("c")],
      new Set(["c"]),
    );
    assert.deepStrictEqual(
      merged.map((entry) => entry.id),
      ["a", "b"],
    );
    const bounded = mergeOfflineQueue([], [item("1"), item("2"), item("3")], new Set(), 2);
    assert.deepStrictEqual(
      bounded.map((entry) => entry.id),
      ["2", "3"],
    );
  });

  it.effect("keeps heartbeat queue items until acknowledged instead of discarding them", () =>
    Effect.gen(function* () {
      const tmpDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-cloud-queue-"));
      const configPath = NodePath.join(tmpDir, "cloud-hub.json");
      NodeFS.writeFileSync(
        configPath,
        JSON.stringify({ hostId: "host-1", hostToken: "token-1" }),
        "utf8",
      );
      const queue = [
        { id: "cmd-1", prompt: "first", createdAt: "2026-11-30T00:00:00.000Z" },
        { id: "cmd-2", prompt: "second", createdAt: "2026-11-30T00:00:01.000Z" },
      ];
      const fetchImpl = (async () =>
        new Response(JSON.stringify({ ok: true, pendingQueue: queue }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;

      try {
        yield* Effect.gen(function* () {
          const hub = yield* LunaxCloudHubService;
          const first = yield* hub.syncNow;
          assert.strictEqual(first.pendingQueueCount, 2);
          const pending = yield* hub.listPendingOfflineCommands;
          assert.deepStrictEqual(
            pending.map((entry) => entry.id),
            ["cmd-1", "cmd-2"],
          );

          assert.strictEqual(yield* hub.acknowledgeOfflineCommand("cmd-1"), true);
          assert.strictEqual(yield* hub.acknowledgeOfflineCommand("missing"), false);

          // Hub still reports cmd-1 on the next heartbeat; it must not come back.
          const second = yield* hub.syncNow;
          assert.strictEqual(second.pendingQueueCount, 1);
          const after = yield* hub.listPendingOfflineCommands;
          assert.deepStrictEqual(
            after.map((entry) => entry.id),
            ["cmd-2"],
          );
        }).pipe(Effect.provide(layerWithOptions({ configPath, autoStart: false, fetchImpl })));
      } finally {
        NodeFS.rmSync(tmpDir, { recursive: true, force: true });
      }
    }),
  );
});

describe("LunaxCloudHubService helpers", () => {
  it("extracts trycloudflare.com URLs cleanly from cloudflared stderr output", () => {
    const url = extractTryCloudflareUrl(
      "2026-11-25T07:00:00Z INF +------------------------------------------------------------+\n" +
        "2026-11-25T07:00:00Z INF |  https://gentle-breeze-1234.trycloudflare.com/             |\n",
    );
    assert.strictEqual(url, "https://gentle-breeze-1234.trycloudflare.com");
    assert.strictEqual(extractTryCloudflareUrl("no url here"), null);
  });

  it("normalizes GitHub SSH and HTTPS remote URLs", () => {
    assert.deepStrictEqual(parseGitHubRemoteUrl("git@github.com:jagwey/lunax.git"), {
      githubFullName: "jagwey/lunax",
      cloneUrl: "https://github.com/jagwey/lunax.git",
    });
    assert.deepStrictEqual(parseGitHubRemoteUrl("https://github.com/jagwey/lunax-releases.git"), {
      githubFullName: "jagwey/lunax-releases",
      cloneUrl: "https://github.com/jagwey/lunax-releases.git",
    });
    assert.strictEqual(parseGitHubRemoteUrl("https://gitlab.com/org/repo.git"), null);
  });

  it("verifies bridge HMAC signatures, enforces timestamp window, and rejects replayed nonces", () => {
    const secret = "bridge-secret-xyz";
    const nowMs = 1_700_000_000_000;
    const ts = String(Math.floor(nowMs / 1000));
    const nonce = "nonce-12345678";
    const sig = NodeCrypto.createHmac("sha256", secret)
      .update(`${ts}.${nonce}.mobile`)
      .digest("hex");
    const seen = new Map<string, number>();

    assert.deepStrictEqual(
      verifyBridgeSignature({
        bridgeSecret: secret,
        timestamp: ts,
        nonce,
        clientKind: "mobile",
        signatureHex: sig,
        nowMs,
        seenNonces: seen,
      }),
      { ok: true },
    );

    assert.deepStrictEqual(
      verifyBridgeSignature({
        bridgeSecret: secret,
        timestamp: ts,
        nonce,
        clientKind: "mobile",
        signatureHex: sig,
        nowMs,
        seenNonces: seen,
      }),
      { ok: false, reason: "replayed_nonce" },
    );

    assert.deepStrictEqual(
      verifyBridgeSignature({
        bridgeSecret: secret,
        timestamp: ts,
        nonce: "nonce-87654321",
        clientKind: "mobile",
        signatureHex: "00".repeat(32),
        nowMs,
        seenNonces: seen,
      }),
      { ok: false, reason: "invalid_signature" },
    );
  });
});

describe("LunaxCloudHubService cloud pairing", () => {
  const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
    Layer.provide(ManagedPolicy.layerTest()),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provide(ServerSecretStore.layer),
    Layer.provide(ServerEnvironment.layerIdentity),
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "lunax-cloud-pairing-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
  );

  it.effect("a phone paired through the cloud account keeps renewing past the first hour", () =>
    Effect.gen(function* () {
      const tmpDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-cloud-pairing-"));
      const configPath = NodePath.join(tmpDir, "cloud-hub.json");
      const bridgeSecret = "bridge-secret";
      NodeFS.writeFileSync(
        configPath,
        JSON.stringify({ hostId: "host-1", hostToken: "token-1", bridgeSecret }),
        "utf8",
      );
      try {
        yield* Effect.gen(function* () {
          const hub = yield* LunaxCloudHubService;
          const auth = yield* EnvironmentAuth.EnvironmentAuth;
          const key = makeDpopKey();
          const minted = yield* hub.verifyAndMintBridgePairing({
            timestamp: "0",
            nonce: "nonce-0123456789",
            clientKind: "mobile",
            signatureHex: NodeCrypto.createHmac("sha256", bridgeSecret)
              .update("0.nonce-0123456789.mobile")
              .digest("hex"),
          });
          const paired = yield* auth.exchangeBootstrapCredentialForAccessToken(
            minted.credential,
            undefined,
            { deviceType: "mobile" },
            { proofKeyThumbprint: key.thumbprint },
          );
          yield* TestClock.adjust("90 days");
          const renewed = yield* auth.renewAccessToken(
            paired.access_token,
            key.thumbprint,
            Effect.void,
          );
          assert.strictEqual(renewed.scope, paired.scope);
        }).pipe(
          Effect.provide(
            layerWithOptions({ configPath, autoStart: false }).pipe(
              Layer.provideMerge(layerEnvironmentAuth),
            ),
          ),
        );
      } finally {
        NodeFS.rmSync(tmpDir, { recursive: true, force: true });
      }
    }),
  );
});

describe("LunaxCloudHubHttpRoutes", () => {
  it.effect("returns cloud hub status and rejects unsigned bridge-mint requests", () =>
    Effect.gen(function* () {
      const tmpDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-cloud-hub-"));
      const configPath = NodePath.join(tmpDir, "cloud-hub.json");

      const webHandler = HttpRouter.toWebHandler(
        layerLunaxCloudHubRoutes.pipe(
          Layer.provide(layerWithOptions({ configPath, autoStart: false })),
        ),
      );

      try {
        const statusRes = yield* Effect.promise(() =>
          webHandler.handler(new Request("http://127.0.0.1:3888/api/lunax/cloud/status")),
        );
        assert.strictEqual(statusRes.status, 200);
        const statusJson = (yield* Effect.promise(() => statusRes.json())) as {
          linked: boolean;
          hubUrl: string;
        };
        assert.strictEqual(statusJson.linked, false);
        assert.strictEqual(statusJson.hubUrl, "https://lunax.kage95.com");

        const bridgeRes = yield* Effect.promise(() =>
          webHandler.handler(
            new Request("http://127.0.0.1:3888/api/lunax/cloud/bridge-mint", {
              method: "POST",
              body: JSON.stringify({ clientKind: "mobile" }),
            }),
          ),
        );
        assert.strictEqual(bridgeRes.status, 401);
      } finally {
        yield* Effect.promise(() => webHandler.dispose());
        NodeFS.rmSync(tmpDir, { recursive: true, force: true });
      }
    }),
  );

  it.effect("enforces authorization guard when authorize wrapper fails", () =>
    Effect.gen(function* () {
      const tmpDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-cloud-auth-"));
      const configPath = NodePath.join(tmpDir, "cloud-hub.json");
      const guardedRoutes = makeLunaxCloudHubRoutes({
        authorize: () =>
          Effect.succeed(HttpServerResponse.text("unauthorized", { status: 401 })).pipe(
            Effect.flatMap((res) => Effect.fail(res)),
          ),
      });
      const webHandler = HttpRouter.toWebHandler(
        guardedRoutes.pipe(Layer.provide(layerWithOptions({ configPath, autoStart: false }))),
      );
      try {
        const res = yield* Effect.promise(() =>
          webHandler.handler(new Request("http://127.0.0.1:3888/api/lunax/cloud/status")),
        );
        assert.strictEqual(res.status, 401);
      } finally {
        yield* Effect.promise(() => webHandler.dispose());
        NodeFS.rmSync(tmpDir, { recursive: true, force: true });
      }
    }),
  );
});

describe("CloudflareTunnelRunner quick-tunnel health check", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  class FakeTunnelProcess extends NodeEvents.EventEmitter {
    readonly stdout = new NodeEvents.EventEmitter();
    readonly stderr = new NodeEvents.EventEmitter();
    killed = false;
    kill(): boolean {
      this.killed = true;
      setTimeout(() => this.emit("exit", null), 0);
      return true;
    }
  }

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  /**
   * Each spawn prints `https://tunnel-<n>.trycloudflare.com` 1ms later.
   * Timings: first probe 15ms after a URL, retry 5ms after a failure,
   * 40ms probe timeout, restart after 2 failures, no DNS grace.
   */
  const makeHarness = (
    isAlive: (url: string) => "ok" | "transport" | "cloudflare-530" | "hang",
    deps: Partial<CloudflareTunnelRunnerDeps> = {},
    printsUrl = () => true,
  ) => {
    const procs: FakeTunnelProcess[] = [];
    const probedUrls: string[] = [];
    const announcedUrls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      probedUrls.push(url);
      const mode = isAlive(url);
      if (mode === "transport") throw new TypeError("fetch failed: getaddrinfo ENOTFOUND");
      if (mode === "hang") return new Promise<Response>(() => {});
      if (mode === "cloudflare-530") return new Response("error code: 1033", { status: 530 });
      return new Response(JSON.stringify({ environmentId: "env-1" }), { status: 200 });
    }) as unknown as typeof fetch;
    const runner = new CloudflareTunnelRunner(
      3888,
      "linux",
      false,
      (url) => {
        announcedUrls.push(url);
      },
      {
        fetchImpl,
        resolveBinary: () => "/fake/cloudflared",
        spawnTunnel: () => {
          const proc = new FakeTunnelProcess();
          procs.push(proc);
          const n = procs.length;
          if (printsUrl()) {
            setTimeout(() => {
              proc.stderr.emit(
                "data",
                Buffer.from(`INF |  https://tunnel-${n}.trycloudflare.com  |\n`, "utf8"),
              );
            }, 1);
          }
          return proc as unknown as NodeChildProcess.ChildProcess;
        },
        startupWaitMs: 500,
        probeIntervalMs: 15,
        probeRetryMs: 5,
        probeTimeoutMs: 40,
        probeGraceMs: 0,
        maxProbeFailures: 2,
        ...deps,
      },
    );
    const start = async () => {
      const pending = runner.start();
      await advance(1);
      return pending;
    };
    return { runner, procs, probedUrls, announcedUrls, start };
  };

  it("restarts the tunnel after consecutive failed probes against a dead hostname", async () => {
    const h = makeHarness((url) => (url.startsWith("https://tunnel-1.") ? "cloudflare-530" : "ok"));
    try {
      assert.strictEqual(await h.start(), "https://tunnel-1.trycloudflare.com");
      await advance(15); // probe #1 fails
      assert.strictEqual(h.procs.length, 1);
      assert.strictEqual(h.runner.healthyTunnelUrl, null);
      await advance(5); // probe #2 fails -> restart
      await advance(5); // replacement prints its URL; killed process exits
      assert.strictEqual(h.procs.length, 2);
      assert.strictEqual(h.procs[0]!.killed, true);
      assert.strictEqual(
        h.probedUrls[0],
        "https://tunnel-1.trycloudflare.com/.well-known/t3/environment",
      );
      // The killed process's exit must not clobber the replacement tunnel.
      await advance(100);
      assert.strictEqual(h.runner.tunnelState, "running");
      assert.strictEqual(h.runner.tunnelUrl, "https://tunnel-2.trycloudflare.com");
      assert.strictEqual(h.runner.healthyTunnelUrl, "https://tunnel-2.trycloudflare.com");
      assert.strictEqual(h.procs.length, 2);
      assert.ok(h.probedUrls.some((u) => u.startsWith("https://tunnel-2.")));
      assert.deepStrictEqual(h.announcedUrls, [
        "https://tunnel-1.trycloudflare.com",
        "https://tunnel-2.trycloudflare.com",
      ]);
    } finally {
      h.runner.dispose();
    }
  });

  it("keeps the tunnel address while this computer itself is offline", async () => {
    let online = true;
    const h = makeHarness(() => (online ? "ok" : "transport"));
    try {
      await h.start();
      online = false;
      await advance(200);
      assert.strictEqual(h.runner.healthyTunnelUrl, null);
      assert.strictEqual(h.procs[0]!.killed, false);
      online = true;
      await advance(20);
      assert.strictEqual(h.procs.length, 1);
      assert.strictEqual(h.runner.healthyTunnelUrl, "https://tunnel-1.trycloudflare.com");
    } finally {
      h.runner.dispose();
    }
  });

  it("keeps a healthy tunnel running", async () => {
    const h = makeHarness(() => "ok");
    try {
      await h.start();
      await advance(100);
      assert.ok(h.probedUrls.length >= 3);
      assert.strictEqual(h.procs.length, 1);
      assert.strictEqual(h.procs[0]!.killed, false);
      assert.strictEqual(h.runner.healthyTunnelUrl, "https://tunnel-1.trycloudflare.com");
    } finally {
      h.runner.dispose();
    }
  });

  it("counts a probe timeout as a failure without overlapping probes", async () => {
    const h = makeHarness(() => "hang", { maxProbeFailures: 3, probeRetryMs: 1_000 });
    try {
      await h.start();
      await advance(15); // probe starts and hangs
      assert.strictEqual(h.probedUrls.length, 1);
      assert.strictEqual(h.runner.healthyTunnelUrl, "https://tunnel-1.trycloudflare.com");
      await advance(40); // timeout -> failure #1
      assert.strictEqual(h.runner.healthyTunnelUrl, null);
      assert.strictEqual(h.runner.tunnelUrl, "https://tunnel-1.trycloudflare.com");
      assert.strictEqual(h.probedUrls.length, 1);
      assert.strictEqual(h.procs.length, 1);
    } finally {
      h.runner.dispose();
    }
  });

  it("does not count failures inside the DNS grace window", async () => {
    const h = makeHarness(() => "transport", { probeGraceMs: 60_000 });
    try {
      await h.start();
      await advance(30_000);
      assert.strictEqual(h.procs.length, 1);
      assert.strictEqual(h.probedUrls.length, 0);
      // Pairing inside the grace window uses the fresh URL without probing.
      assert.strictEqual(await h.runner.ensureHealthyUrl(), "https://tunnel-1.trycloudflare.com");
      assert.strictEqual(h.probedUrls.length, 0);
    } finally {
      h.runner.dispose();
    }
  });

  it("pairing verification restarts a dead tunnel and returns the fresh URL", async () => {
    const h = makeHarness((url) => (url.startsWith("https://tunnel-1.") ? "transport" : "ok"), {
      probeIntervalMs: 3_600_000,
    });
    try {
      await h.start();
      const pending = h.runner.ensureHealthyUrl();
      await advance(5);
      assert.strictEqual(await pending, "https://tunnel-2.trycloudflare.com");
      assert.strictEqual(h.procs.length, 2);
      assert.strictEqual(h.procs[0]!.killed, true);
      assert.deepStrictEqual(h.announcedUrls, [
        "https://tunnel-1.trycloudflare.com",
        "https://tunnel-2.trycloudflare.com",
      ]);
    } finally {
      h.runner.dispose();
    }
  });

  it("pairing verification keeps a healthy URL without restarting", async () => {
    const h = makeHarness(() => "ok", { probeIntervalMs: 3_600_000 });
    try {
      await h.start();
      assert.strictEqual(await h.runner.ensureHealthyUrl(), "https://tunnel-1.trycloudflare.com");
      assert.strictEqual(h.probedUrls.length, 1);
      assert.strictEqual(h.procs.length, 1);
    } finally {
      h.runner.dispose();
    }
  });

  it("pairing verification returns null when the restarted tunnel never prints a URL", async () => {
    let allowUrl = true;
    const h = makeHarness(
      () => "transport",
      { probeIntervalMs: 3_600_000 },
      () => allowUrl,
    );
    try {
      await h.start();
      allowUrl = false;
      const pending = h.runner.ensureHealthyUrl();
      await advance(500); // startupWaitMs
      assert.strictEqual(await pending, null);
      assert.strictEqual(h.procs.length, 2);
      assert.strictEqual(h.runner.tunnelUrl, null);
    } finally {
      h.runner.dispose();
    }
  });

  it("clears the probe timer on dispose", async () => {
    const h = makeHarness(() => "ok");
    await h.start();
    await advance(15);
    assert.strictEqual(h.probedUrls.length, 1);
    h.runner.dispose();
    assert.strictEqual(vi.getTimerCount(), 1); // only the fake process's exit tick
    await advance(1_000);
    assert.strictEqual(h.probedUrls.length, 1);
    assert.strictEqual(h.procs[0]!.killed, true);
    assert.strictEqual(h.runner.tunnelState, "stopped");
    assert.strictEqual(vi.getTimerCount(), 0);
  });
});
