import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as LunaxFirewallHelper from "./LunaxFirewallHelper.ts";
import * as LunaxMdnsAdvertiser from "./LunaxMdnsAdvertiser.ts";
import {
  handleLunaxMeshHttpRequest,
  layerLunaxMeshRoutes,
  makeLunaxMeshRoutes,
  type LunaxMeshStatusResponse,
} from "./LunaxMeshHttpRoutes.ts";

const textEncoder = new TextEncoder();

function mockChildHandle(result: { stdout?: string; stderr?: string; code?: number }) {
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(result.code ?? 0)),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: Stream.make(textEncoder.encode(result.stdout ?? "")),
    stderr: Stream.make(textEncoder.encode(result.stderr ?? "")),
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });
}

function makeFakeMdnsSocket(): LunaxMdnsAdvertiser.MdnsUdpSocket {
  return {
    bind: (_port, callback) => callback(),
    addMembership: () => {},
    setMulticastTTL: () => {},
    setMulticastLoopback: () => {},
    send: (_msg, _port, _address, callback) => callback?.(null),
    on: () => {},
    close: (callback) => callback?.(),
  };
}

function makeMeshTestLayer(options?: {
  readonly platform?: NodeJS.Platform;
  readonly tailscaleHandler?: (
    command: string,
    args: ReadonlyArray<string>,
  ) => { stdout?: string; stderr?: string; code?: number };
  readonly firewallRunner?: LunaxFirewallHelper.FirewallCommandRunner;
}) {
  const platform = options?.platform ?? "win32";
  const platformLayer = Layer.succeed(HostProcess.Platform, platform);
  const spawnerLayer = Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make((command) => {
      const cmd = command as unknown as {
        readonly command: string;
        readonly args: ReadonlyArray<string>;
      };
      const result = options?.tailscaleHandler
        ? options.tailscaleHandler(cmd.command, cmd.args)
        : { stdout: "{}" };
      return Effect.succeed(mockChildHandle(result));
    }),
  );
  const mdnsLayer = LunaxMdnsAdvertiser.layerWithOptions({
    autoStart: true,
    port: 3888,
    hostname: "osman-pc",
    instanceId: "env-mesh-test",
    version: "4.3.0",
    addresses: ["192.168.1.50"],
    announceIntervalMs: 0,
    socketFactory: makeFakeMdnsSocket,
  });
  const firewallLayer = LunaxFirewallHelper.layerWithOptions({
    defaultPort: 3888,
    commandRunner:
      options?.firewallRunner ??
      (() => Effect.succeed({ stdout: "[]", stderr: "", code: 0, timedOut: false })),
  });
  return Layer.mergeAll(mdnsLayer, firewallLayer, spawnerLayer, platformLayer).pipe(
    Layer.provideMerge(platformLayer),
  );
}

describe("LunaxMeshHttpRoutes", () => {
  it.effect(
    "serves GET /api/lunax/mesh/status with LAN IPs, mDNS, Tailscale Serve HTTPS, firewall, and lunax://pair URLs",
    () =>
      Effect.gen(function* () {
        const testLayer = makeMeshTestLayer({
          tailscaleHandler: (_cmd, args) => {
            if (args[0] === "status") {
              return {
                stdout: JSON.stringify({
                  BackendState: "Running",
                  Self: {
                    DNSName: "osman-pc.tailnet.ts.net.",
                    TailscaleIPs: ["100.88.1.9"],
                    CapMap: { https: null },
                  },
                }),
              };
            }
            return {
              stdout: JSON.stringify({
                Web: {
                  "osman-pc.tailnet.ts.net:443": {
                    Handlers: { "/": { Proxy: "http://127.0.0.1:3888" } },
                  },
                },
              }),
            };
          },
          firewallRunner: () =>
            Effect.succeed({
              stdout: JSON.stringify([
                {
                  DisplayName: "Lunax Server (TCP 3888 Private)",
                  Enabled: "True",
                  Direction: "Inbound",
                  Action: "Allow",
                  Profile: "Private",
                  LocalPort: "3888",
                  Protocol: "TCP",
                },
              ]),
              stderr: "",
              code: 0,
              timedOut: false,
            }),
        });

        const unrelated = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(new Request("http://localhost/api/health")),
          "/api/health",
        ).pipe(Effect.provide(testLayer));
        assert.isTrue(Option.isNone(unrelated));

        const resOpt = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(new Request("http://localhost/api/lunax/mesh/status")),
          "/api/lunax/mesh/status",
        ).pipe(Effect.provide(testLayer));
        assert.isTrue(Option.isSome(resOpt));
        if (Option.isSome(resOpt)) {
          const webRes = HttpServerResponse.toWeb(resOpt.value);
          assert.equal(webRes.status, 200);
          const payload = (yield* Effect.promise(() => webRes.json())) as LunaxMeshStatusResponse;
          assert.equal(payload.port, 3888);
          assert.equal(payload.hostname, "osman-pc.local");
          assert.deepEqual(payload.lanIps, ["192.168.1.50"]);
          assert.deepEqual(payload.lanUrls, ["http://192.168.1.50:3888"]);
          assert.equal(payload.mdns.active, true);
          assert.equal(payload.mdns.serviceType, "_lunax._tcp.local");
          assert.equal(payload.tailscaleServe.serveActive, true);
          assert.equal(payload.tailscaleServe.httpsUrl, "https://osman-pc.tailnet.ts.net");
          assert.equal(payload.firewall.status, "allowed_private");
          assert.equal(
            payload.pairingUrls.tailscale,
            "lunax://pair?pairingUrl=https%3A%2F%2Fosman-pc.tailnet.ts.net",
          );
          assert.deepEqual(payload.pairingUrls.lan, [
            "lunax://pair?pairingUrl=http%3A%2F%2F192.168.1.50%3A3888",
          ]);
          assert.equal(payload.pairingUrls.primary, payload.pairingUrls.tailscale);
        }
      }),
  );

  it.effect(
    "handles POST /api/lunax/mesh/tailscale-serve enable, disable, and validation errors cleanly",
    () =>
      Effect.gen(function* () {
        let serveActive = false;
        const testLayer = makeMeshTestLayer({
          tailscaleHandler: (_cmd, args) => {
            if (args[0] === "status") {
              return {
                stdout: JSON.stringify({
                  BackendState: "Running",
                  Self: {
                    DNSName: "studio.tail99.ts.net.",
                    TailscaleIPs: ["100.70.0.1"],
                    CapMap: { https: null },
                  },
                }),
              };
            }
            if (args[0] === "serve" && args[1] === "--bg") {
              serveActive = true;
              return { stdout: "https://studio.tail99.ts.net/\n" };
            }
            if (args[0] === "serve" && args.includes("off")) {
              serveActive = false;
              return { stdout: "" };
            }
            return {
              stdout: serveActive
                ? JSON.stringify({
                    Web: {
                      "studio.tail99.ts.net:443": {
                        Handlers: { "/": { Proxy: "http://127.0.0.1:3888" } },
                      },
                    },
                  })
                : "null",
            };
          },
        });

        const enableRes = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(
            new Request("http://localhost/api/lunax/mesh/tailscale-serve", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: true }),
            }),
          ),
          "/api/lunax/mesh/tailscale-serve",
        ).pipe(Effect.provide(testLayer));
        assert.isTrue(Option.isSome(enableRes));
        if (Option.isSome(enableRes)) {
          const web = HttpServerResponse.toWeb(enableRes.value);
          assert.equal(web.status, 200);
          const body = (yield* Effect.promise(() => web.json())) as {
            readonly ok: boolean;
            readonly enabled: boolean;
            readonly tailscaleServe: { readonly httpsUrl: string | null };
          };
          assert.equal(body.ok, true);
          assert.equal(body.enabled, true);
          assert.equal(body.tailscaleServe.httpsUrl, "https://studio.tail99.ts.net");
        }

        const disableRes = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(
            new Request("http://localhost/api/lunax/mesh/tailscale-serve", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: false }),
            }),
          ),
          "/api/lunax/mesh/tailscale-serve",
        ).pipe(Effect.provide(testLayer));
        assert.isTrue(Option.isSome(disableRes));
        if (Option.isSome(disableRes)) {
          const web = HttpServerResponse.toWeb(disableRes.value);
          assert.equal(web.status, 200);
          const body = (yield* Effect.promise(() => web.json())) as {
            readonly ok: boolean;
            readonly enabled: boolean;
            readonly tailscaleServe: { readonly serveActive: boolean };
          };
          assert.equal(body.ok, true);
          assert.equal(body.enabled, false);
          assert.equal(body.tailscaleServe.serveActive, false);
        }

        const badRes = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(
            new Request("http://localhost/api/lunax/mesh/tailscale-serve", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: "yes" }),
            }),
          ),
          "/api/lunax/mesh/tailscale-serve",
        ).pipe(Effect.provide(testLayer));
        assert.isTrue(Option.isSome(badRes));
        if (Option.isSome(badRes)) {
          assert.equal(HttpServerResponse.toWeb(badRes.value).status, 400);
        }
      }),
  );

  it.effect(
    "handles POST /api/lunax/mesh/firewall ensure (success, elevation required 403, invalid payload 400)",
    () =>
      Effect.gen(function* () {
        const deniedLayer = makeMeshTestLayer({
          platform: "win32",
          firewallRunner: ({ args }) => {
            const script = args[args.length - 1] ?? "";
            if (script.includes("ConvertTo-Json")) {
              return Effect.succeed({ stdout: "[]", stderr: "", code: 0, timedOut: false });
            }
            return Effect.succeed({
              stdout: "",
              stderr: "New-NetFirewallRule : Access is denied.",
              code: 1,
              timedOut: false,
            });
          },
        });

        const denied = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(
            new Request("http://localhost/api/lunax/mesh/firewall", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "ensure" }),
            }),
          ),
          "/api/lunax/mesh/firewall",
        ).pipe(Effect.provide(deniedLayer));
        assert.isTrue(Option.isSome(denied));
        if (Option.isSome(denied)) {
          const web = HttpServerResponse.toWeb(denied.value);
          assert.equal(web.status, 403);
          const body = (yield* Effect.promise(() => web.json())) as {
            readonly ok: boolean;
            readonly requiresElevation: boolean;
            readonly elevatedCommand: string | null;
          };
          assert.equal(body.ok, false);
          assert.equal(body.requiresElevation, true);
          assert.include(body.elevatedCommand ?? "", "-Profile Private");
        }

        const invalidAction = yield* handleLunaxMeshHttpRequest(
          HttpServerRequest.fromWeb(
            new Request("http://localhost/api/lunax/mesh/firewall", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "delete-all" }),
            }),
          ),
          "/api/lunax/mesh/firewall",
        ).pipe(Effect.provide(deniedLayer));
        assert.isTrue(Option.isSome(invalidAction));
        if (Option.isSome(invalidAction)) {
          assert.equal(HttpServerResponse.toWeb(invalidAction.value).status, 400);
        }
      }),
  );

  it.effect("authorizes read vs operate scopes in makeLunaxMeshRoutes", () =>
    Effect.gen(function* () {
      const scopes: Array<string> = [];
      const appLayer = makeLunaxMeshRoutes({
        authorize: (scope) =>
          Effect.sync(() => {
            scopes.push(scope);
          }),
      }).pipe(Layer.provide(makeMeshTestLayer()));
      const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });
      try {
        const statusRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/mesh/status")),
        );
        assert.equal(statusRes.status, 200);
        const fwRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/mesh/firewall", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "ensure" }),
            }),
          ),
        );
        assert.isAtLeast(fwRes.status, 200);
        assert.deepEqual(scopes, ["read", "operate"]);
      } finally {
        yield* Effect.promise(() => dispose());
      }
    }),
  );

  it.effect("exposes layerLunaxMeshRoutes for isolated router tests", () =>
    Effect.gen(function* () {
      const { handler, dispose } = HttpRouter.toWebHandler(
        layerLunaxMeshRoutes.pipe(Layer.provide(makeMeshTestLayer())),
        { disableLogger: true },
      );
      try {
        const res = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/mesh/status")),
        );
        assert.equal(res.status, 200);
      } finally {
        yield* Effect.promise(() => dispose());
      }
    }),
  );
});
