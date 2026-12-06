// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { layerLunaxCloudHubRoutes, makeLunaxCloudHubRoutes } from "./LunaxCloudHubHttpRoutes.ts";
import {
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
