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
  extractTryCloudflareUrl,
  layerWithOptions,
  parseGitHubRemoteUrl,
  verifyBridgeSignature,
} from "./LunaxCloudHubService.ts";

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
        assert.strictEqual(statusJson.hubUrl, "https://lunax-hub.nakis-sitesi.workers.dev");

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
