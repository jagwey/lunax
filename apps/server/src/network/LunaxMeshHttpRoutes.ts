import * as HostProcess from "@t3tools/shared/HostProcess";
import { buildPairingAppLink } from "@t3tools/shared/remote";
import {
  DEFAULT_TAILSCALE_SERVE_PORT,
  disableTailscaleServeHttps,
  enableTailscaleServeHttps,
  getServeStatus,
  type TailscaleServeHttpsStatus,
} from "@t3tools/tailscale";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import packageJson from "../../package.json" with { type: "json" };
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as LunaxCloudHubService from "../cloud/LunaxCloudHubService.ts";
import * as LunaxFirewallHelper from "./LunaxFirewallHelper.ts";
import * as LunaxMdnsAdvertiser from "./LunaxMdnsAdvertiser.ts";

const LUNAX_MESH_ROUTE_PREFIX = "/api/lunax/mesh";

const PortNumberSchema = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(65_535),
);

const TailscaleServeBodySchema = Schema.Struct({
  enabled: Schema.Boolean,
  servePort: Schema.optional(PortNumberSchema),
});

const FirewallBodySchema = Schema.Struct({
  action: Schema.Literal("ensure"),
  port: Schema.optional(PortNumberSchema),
  allowPublicProfile: Schema.optional(Schema.Boolean),
});

const decodeTailscaleServeBody = Schema.decodeUnknownEffect(
  Schema.fromJsonString(TailscaleServeBodySchema),
);
const decodeFirewallBody = Schema.decodeUnknownEffect(Schema.fromJsonString(FirewallBodySchema));

const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

export interface LunaxMeshPairingLinks {
  readonly primary: string | null;
  readonly cloudflareTunnel?: string | null;
  readonly tailscale: string | null;
  readonly lan: readonly string[];
  readonly all: readonly string[];
}

export interface LunaxMeshStatusResponse {
  readonly port: number;
  readonly hostname: string;
  readonly instanceId: string;
  readonly version: string;
  readonly lanIps: readonly string[];
  readonly lanUrls: readonly string[];
  readonly mdns: LunaxMdnsAdvertiser.LunaxMdnsStatusSnapshot;
  readonly tailscaleServe: TailscaleServeHttpsStatus;
  readonly firewall: LunaxFirewallHelper.LunaxFirewallStatusSnapshot;
  readonly pairingUrls: LunaxMeshPairingLinks;
}

const jsonResponse = (
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...headers },
  });

const jsonError = (
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
  headers?: Record<string, string>,
): HttpServerResponse.HttpServerResponse =>
  jsonResponse({ ok: false, error: code, message, ...extra }, status, headers);

const readBodyText = (request: HttpServerRequest.HttpServerRequest) =>
  request.text.pipe(Effect.option);

function buildPairingLinks(input: {
  readonly lanUrls: readonly string[];
  readonly tailscaleServe: TailscaleServeHttpsStatus;
  readonly cloudflareTunnelUrl?: string | null;
}): LunaxMeshPairingLinks {
  const cloudflareTunnel = input.cloudflareTunnelUrl
    ? buildPairingAppLink(input.cloudflareTunnelUrl)
    : null;
  const tailscale =
    input.tailscaleServe.serveActive && input.tailscaleServe.httpsUrl !== null
      ? buildPairingAppLink(input.tailscaleServe.httpsUrl)
      : null;
  const lan = input.lanUrls.map((url) => buildPairingAppLink(url));
  const all = [
    ...(cloudflareTunnel !== null ? [cloudflareTunnel] : []),
    ...(tailscale !== null ? [tailscale] : []),
    ...lan,
  ];
  return {
    primary: cloudflareTunnel ?? tailscale ?? lan[0] ?? null,
    cloudflareTunnel,
    tailscale,
    lan,
    all,
  };
}

const resolveMeshContext = Effect.fn("lunaxMesh.http.resolveContext")(function* () {
  const serverConfigOpt = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const serverEnvOpt = yield* Effect.serviceOption(ServerEnvironment.ServerEnvironment);
  const mdns = yield* LunaxMdnsAdvertiser.LunaxMdnsAdvertiser;
  const mdnsStatus = yield* mdns.getStatus;
  const platform = yield* HostProcess.Platform;

  const port =
    Option.isSome(serverConfigOpt) && serverConfigOpt.value.port > 0
      ? serverConfigOpt.value.port
      : mdnsStatus.port > 0
        ? mdnsStatus.port
        : ServerConfig.DEFAULT_PORT;
  const servePort = Option.isSome(serverConfigOpt)
    ? serverConfigOpt.value.tailscaleServePort
    : DEFAULT_TAILSCALE_SERVE_PORT;
  const instanceId = Option.isSome(serverEnvOpt)
    ? yield* serverEnvOpt.value.getEnvironmentId
    : mdnsStatus.instanceId;
  const lanIps =
    mdnsStatus.addresses.length > 0
      ? mdnsStatus.addresses
      : LunaxMdnsAdvertiser.collectLanIpv4Addresses({ platform });
  const lanUrls = lanIps.map((ip) => `http://${ip}:${port}`);

  return {
    port,
    servePort,
    instanceId,
    mdnsStatus,
    lanIps,
    lanUrls,
  };
});

const handleGetStatus = Effect.fn("lunaxMesh.http.getStatus")(function* () {
  const ctx = yield* resolveMeshContext();
  const firewallHelper = yield* LunaxFirewallHelper.LunaxFirewallHelper;
  const cloudHubOpt = yield* Effect.serviceOption(LunaxCloudHubService.LunaxCloudHubService);
  const cloudflareTunnelUrl = Option.isSome(cloudHubOpt)
    ? yield* cloudHubOpt.value.getActiveTunnelUrl.pipe(Effect.orElseSucceed(() => null))
    : null;

  const [tailscaleServe, firewall] = yield* Effect.all(
    [
      getServeStatus({ localPort: ctx.port, servePort: ctx.servePort }),
      firewallHelper.getStatus(ctx.port),
    ],
    { concurrency: 2 },
  );

  const pairingUrls = buildPairingLinks({
    lanUrls: ctx.lanUrls,
    tailscaleServe,
    cloudflareTunnelUrl,
  });
  const payload: LunaxMeshStatusResponse = {
    port: ctx.port,
    hostname: ctx.mdnsStatus.hostname,
    instanceId: ctx.instanceId,
    version: packageJson.version,
    lanIps: ctx.lanIps,
    lanUrls: ctx.lanUrls,
    mdns: ctx.mdnsStatus,
    tailscaleServe,
    firewall,
    pairingUrls,
  };
  return jsonResponse(payload);
});

const handlePostTailscaleServe = Effect.fn("lunaxMesh.http.postTailscaleServe")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeTailscaleServeBody(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_tailscale_serve_payload",
      "Expected JSON body with boolean 'enabled' (and optional 'servePort').",
    );
  }

  const ctx = yield* resolveMeshContext();
  const servePort = parsed.success.servePort ?? ctx.servePort;

  if (parsed.success.enabled) {
    return yield* enableTailscaleServeHttps(ctx.port, { servePort }).pipe(
      Effect.map((tailscaleServe) =>
        jsonResponse({
          ok: true,
          enabled: true,
          tailscaleServe,
          pairingUrls: buildPairingLinks({ lanUrls: ctx.lanUrls, tailscaleServe }),
        }),
      ),
      Effect.catchTags({
        TailscaleServeInvalidPortError: (error) =>
          Effect.succeed(jsonError(400, "invalid_port", error.message)),
        TailscaleServeHttpsDisabledError: (error) =>
          getServeStatus({ localPort: ctx.port, servePort }).pipe(
            Effect.map((tailscaleServe) =>
              jsonError(422, "https_disabled", error.message, { tailscaleServe }),
            ),
          ),
        TailscaleCommandSpawnError: () =>
          getServeStatus({ localPort: ctx.port, servePort }).pipe(
            Effect.map((tailscaleServe) =>
              jsonError(503, "not_installed", "Tailscale CLI was not found on PATH.", {
                tailscaleServe,
              }),
            ),
          ),
        TailscaleCommandTimeoutError: (error) =>
          getServeStatus({ localPort: ctx.port, servePort }).pipe(
            Effect.map((tailscaleServe) =>
              jsonError(504, "timeout", error.message, { tailscaleServe }),
            ),
          ),
        TailscaleCommandExitError: (error) =>
          getServeStatus({ localPort: ctx.port, servePort }).pipe(
            Effect.map((tailscaleServe) => {
              const status = error.stderrDiagnostic === "permission-denied" ? 403 : 503;
              const code = error.stderrDiagnostic ?? "tailscale_serve_failed";
              return jsonError(status, code, tailscaleServe.errorMessage ?? error.message, {
                tailscaleServe,
              });
            }),
          ),
        TailscaleCommandOutputError: (error) =>
          getServeStatus({ localPort: ctx.port, servePort }).pipe(
            Effect.map((tailscaleServe) =>
              jsonError(503, "tailscale_output_error", error.message, { tailscaleServe }),
            ),
          ),
      }),
    );
  }

  return yield* disableTailscaleServeHttps({ localPort: ctx.port, servePort }).pipe(
    Effect.map((tailscaleServe) =>
      jsonResponse({
        ok: true,
        enabled: false,
        tailscaleServe,
        pairingUrls: buildPairingLinks({ lanUrls: ctx.lanUrls, tailscaleServe }),
      }),
    ),
    Effect.catchTags({
      TailscaleCommandSpawnError: () =>
        getServeStatus({ localPort: ctx.port, servePort }).pipe(
          Effect.map((tailscaleServe) =>
            jsonError(503, "not_installed", "Tailscale CLI was not found on PATH.", {
              tailscaleServe,
            }),
          ),
        ),
      TailscaleCommandTimeoutError: (error) =>
        getServeStatus({ localPort: ctx.port, servePort }).pipe(
          Effect.map((tailscaleServe) =>
            jsonError(504, "timeout", error.message, { tailscaleServe }),
          ),
        ),
      TailscaleCommandExitError: (error) =>
        getServeStatus({ localPort: ctx.port, servePort }).pipe(
          Effect.map((tailscaleServe) => {
            const status = error.stderrDiagnostic === "permission-denied" ? 403 : 503;
            const code = error.stderrDiagnostic ?? "tailscale_serve_failed";
            return jsonError(status, code, tailscaleServe.errorMessage ?? error.message, {
              tailscaleServe,
            });
          }),
        ),
      TailscaleCommandOutputError: (error) =>
        getServeStatus({ localPort: ctx.port, servePort }).pipe(
          Effect.map((tailscaleServe) =>
            jsonError(503, "tailscale_output_error", error.message, { tailscaleServe }),
          ),
        ),
    }),
  );
});

const handlePostFirewall = Effect.fn("lunaxMesh.http.postFirewall")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeFirewallBody(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_firewall_payload",
      'Expected JSON body with { action: "ensure" }.',
    );
  }

  const ctx = yield* resolveMeshContext();
  const firewallHelper = yield* LunaxFirewallHelper.LunaxFirewallHelper;
  const result = yield* firewallHelper.ensurePrivateRule({
    port: parsed.success.port ?? ctx.port,
    allowPublicProfile: parsed.success.allowPublicProfile === true,
  });

  if (result.ok) {
    return jsonResponse(result, 200);
  }
  const status = result.requiresElevation
    ? 403
    : result.errorCode === "unsupported_platform"
      ? 501
      : result.errorCode === "invalid_port"
        ? 400
        : 500;
  return jsonResponse({ ...result, error: result.errorCode ?? "firewall_apply_failed" }, status);
});

/**
 * Dispatches `/api/lunax/mesh/*` requests directly from a custom HTTP handler.
 * Returns `Option.none()` for paths outside `/api/lunax/mesh`.
 */
export const handleLunaxMeshHttpRequest = Effect.fn("lunaxMesh.http.handleRequest")(function* (
  request: HttpServerRequest.HttpServerRequest,
  urlPathname: string,
): Effect.fn.Return<
  Option.Option<HttpServerResponse.HttpServerResponse>,
  never,
  | LunaxMdnsAdvertiser.LunaxMdnsAdvertiser
  | LunaxFirewallHelper.LunaxFirewallHelper
  | ChildProcessSpawner.ChildProcessSpawner
> {
  if (
    urlPathname !== LUNAX_MESH_ROUTE_PREFIX &&
    !urlPathname.startsWith(`${LUNAX_MESH_ROUTE_PREFIX}/`)
  ) {
    return Option.none();
  }

  const suffix = urlPathname.slice(LUNAX_MESH_ROUTE_PREFIX.length);
  const method = request.method.toUpperCase();

  switch (suffix) {
    case "/status":
      return Option.some(
        method === "GET"
          ? yield* handleGetStatus()
          : jsonError(405, "method_not_allowed", "Use GET for /status.", undefined, {
              allow: "GET",
            }),
      );
    case "/tailscale-serve":
      return Option.some(
        method === "POST"
          ? yield* handlePostTailscaleServe(request)
          : jsonError(405, "method_not_allowed", "Use POST for /tailscale-serve.", undefined, {
              allow: "POST",
            }),
      );
    case "/firewall":
      return Option.some(
        method === "POST"
          ? yield* handlePostFirewall(request)
          : jsonError(405, "method_not_allowed", "Use POST for /firewall.", undefined, {
              allow: "POST",
            }),
      );
    default:
      return Option.some(jsonError(404, "not_found", `Unknown mesh route: ${urlPathname}`));
  }
});

export type LunaxMeshRouteScope = "read" | "operate";

export interface LunaxMeshRouteOptions<E, R> {
  /**
   * Authorizes a request before the handler runs. `read` guards GET /status; `operate` guards
   * state-changing POST routes (`/tailscale-serve`, `/firewall`).
   */
  readonly authorize?: (scope: LunaxMeshRouteScope) => Effect.Effect<void, E, R>;
}

/**
 * Effect `HttpRouter` route group matching `apps/server/src/http.ts` (`makeLunaxVisionRoutes`)
 * conventions for clean one-line wiring in `http.ts` and `server.ts`.
 */
export const makeLunaxMeshRoutes = <E = never, R = never>(
  options: LunaxMeshRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const mdns = yield* LunaxMdnsAdvertiser.LunaxMdnsAdvertiser;
      const firewall = yield* LunaxFirewallHelper.LunaxFirewallHelper;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const cloudHubOpt = yield* Effect.serviceOption(LunaxCloudHubService.LunaxCloudHubService);
      const guarded =
        (scope: LunaxMeshRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) => {
          const withServices = (
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect
          ).pipe(
            Effect.provideService(LunaxMdnsAdvertiser.LunaxMdnsAdvertiser, mdns),
            Effect.provideService(LunaxFirewallHelper.LunaxFirewallHelper, firewall),
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          );
          return Option.isSome(cloudHubOpt)
            ? withServices.pipe(
                Effect.provideService(LunaxCloudHubService.LunaxCloudHubService, cloudHubOpt.value),
              )
            : withServices;
        };
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add("GET", `${LUNAX_MESH_ROUTE_PREFIX}/status`, read(handleGetStatus())),
        HttpRouter.add(
          "POST",
          `${LUNAX_MESH_ROUTE_PREFIX}/tailscale-serve`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostTailscaleServe)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_MESH_ROUTE_PREFIX}/firewall`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostFirewall)),
        ),
      );
    }),
  );

/** Combined production services layer for mDNS advertising + Windows Firewall helper. */
export const layerLunaxMeshServices = Layer.mergeAll(
  LunaxMdnsAdvertiser.layer,
  LunaxFirewallHelper.layer,
);

/** Unauthenticated route group for isolated tests. The server wires `makeLunaxMeshRoutes`. */
export const layerLunaxMeshRoutes = makeLunaxMeshRoutes();
