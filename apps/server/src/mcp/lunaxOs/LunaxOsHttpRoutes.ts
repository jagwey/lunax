import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { requestUrl } from "../../requestUrl.ts";
import {
  LUNAX_OS_PERMISSION_SCOPES,
  LunaxOsPolicyPatchSchema,
  getEnabledScopes,
} from "./LunaxOsPolicy.ts";
import { LunaxApprovalBroker, type LunaxApprovalBrokerShape } from "./LunaxApprovalBroker.ts";
import * as LunaxOsMcpServer from "./LunaxOsMcpServer.ts";

const LUNAX_OS_MCP_ROUTE_PREFIX = "/api/lunax/os-mcp";

const InvokeBodySchema = Schema.Struct({
  tool: Schema.String,
  args: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  /** Legacy flag; only honored when the server allows unverified approvals (tests/mocks). */
  approved: Schema.optional(Schema.Boolean),
  approvalToken: Schema.optional(Schema.String),
  threadId: Schema.optional(Schema.NullOr(Schema.String)),
});

const DecideBodySchema = Schema.Struct({
  decision: Schema.Literals(["approved", "rejected"]),
  note: Schema.optional(Schema.NullOr(Schema.String)),
});

const APPROVAL_STATUSES = ["pending", "approved", "rejected", "expired"] as const;

const decodePolicyPatchJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(LunaxOsPolicyPatchSchema),
);
const decodeInvokeBodyJson = Schema.decodeUnknownEffect(Schema.fromJsonString(InvokeBodySchema));
const decodeDecideBodyJson = Schema.decodeUnknownEffect(Schema.fromJsonString(DecideBodySchema));

const APPROVAL_DECIDE_PATTERN = /^\/approvals\/([^/]+)\/decide$/;

const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const jsonOk = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: NO_STORE_HEADERS });

const jsonError = (
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(
    { error: code, message },
    { status, headers: { ...NO_STORE_HEADERS, ...headers } },
  );

const readBodyText = (request: HttpServerRequest.HttpServerRequest) =>
  request.text.pipe(Effect.option);

const parseAuditLimit = (request: HttpServerRequest.HttpServerRequest): number | undefined => {
  const url = requestUrl(request);
  if (Option.isNone(url)) return undefined;
  const raw = url.value.searchParams.get("limit");
  if (raw === null || raw.trim().length === 0) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
};

const handleGetTools = Effect.fn("lunaxOs.http.getTools")(function* () {
  const server = yield* LunaxOsMcpServer.LunaxOsMcpServer;
  return yield* server.listTools.pipe(
    Effect.map((result) => jsonOk(result)),
    Effect.catch((error) => Effect.succeed(jsonError(500, error.operation, error.message))),
  );
});

const handleGetPolicy = Effect.fn("lunaxOs.http.getPolicy")(function* () {
  const server = yield* LunaxOsMcpServer.LunaxOsMcpServer;
  return yield* server.getPolicy.pipe(
    Effect.map((policy) =>
      jsonOk({
        policy,
        policyPath: server.paths.policyPath,
        enabledScopes: getEnabledScopes(policy),
        availableScopes: LUNAX_OS_PERMISSION_SCOPES,
      }),
    ),
    Effect.catch((error) => Effect.succeed(jsonError(500, error.operation, error.message))),
  );
});

const handlePutPolicy = Effect.fn("lunaxOs.http.putPolicy")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const server = yield* LunaxOsMcpServer.LunaxOsMcpServer;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodePolicyPatchJson(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_policy_payload",
      "Expected JSON policy patch with optional scopes, maxClipboardChars, or defaultTimeoutMs.",
    );
  }
  return yield* server.updatePolicy(parsed.success).pipe(
    Effect.map((policy) =>
      jsonOk({
        policy,
        policyPath: server.paths.policyPath,
        enabledScopes: getEnabledScopes(policy),
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(
        jsonError(
          error.operation === "validate_policy" ? 400 : 500,
          error.operation,
          error.message,
        ),
      ),
    ),
  );
});

const handleGetAudit = Effect.fn("lunaxOs.http.getAudit")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const server = yield* LunaxOsMcpServer.LunaxOsMcpServer;
  const limit = parseAuditLimit(request);
  return yield* server.getAudit(limit).pipe(
    Effect.map((result) => jsonOk(result)),
    Effect.catch((error) => Effect.succeed(jsonError(500, error.operation, error.message))),
  );
});

const handlePostInvoke = Effect.fn("lunaxOs.http.postInvoke")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const server = yield* LunaxOsMcpServer.LunaxOsMcpServer;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeInvokeBodyJson(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure" || parsed.success.tool.trim().length === 0) {
    return jsonError(
      400,
      "invalid_invoke_payload",
      "Expected JSON body with non-empty 'tool' string and optional 'args' object.",
    );
  }
  const result = yield* server.callTool(parsed.success.tool.trim(), parsed.success.args, {
    approved: parsed.success.approved,
    approvalToken: parsed.success.approvalToken,
    threadId: parsed.success.threadId,
    caller: "http",
  });
  const status = result.ok
    ? 200
    : result.reason === "unknown_tool"
      ? 404
      : result.decision === "deny"
        ? 403
        : result.error?.code === "validation_error"
          ? 400
          : result.outcome === "timeout"
            ? 504
            : 500;
  return jsonOk(result, status);
});

const brokerUnavailable = () =>
  jsonError(503, "approval_broker_unavailable", "Lunax approval broker is not configured.");

const parseApprovalStatus = (
  request: HttpServerRequest.HttpServerRequest,
): (typeof APPROVAL_STATUSES)[number] | undefined => {
  const url = requestUrl(request);
  if (Option.isNone(url)) return undefined;
  const raw = url.value.searchParams.get("status");
  return APPROVAL_STATUSES.find((status) => status === raw);
};

const handleGetApprovals = Effect.fn("lunaxOs.http.getApprovals")(function* (
  request: HttpServerRequest.HttpServerRequest,
  broker: Option.Option<LunaxApprovalBrokerShape>,
) {
  if (Option.isNone(broker)) return brokerUnavailable();
  const status = parseApprovalStatus(request);
  const approvals = yield* broker.value.listApprovals(status ? { status } : undefined);
  return jsonOk({ approvals });
});

const approvalIdFromRequest = (request: HttpServerRequest.HttpServerRequest): string | null => {
  const url = requestUrl(request);
  if (Option.isNone(url)) return null;
  const pathname = url.value.pathname;
  if (!pathname.startsWith(LUNAX_OS_MCP_ROUTE_PREFIX)) return null;
  const match = APPROVAL_DECIDE_PATTERN.exec(pathname.slice(LUNAX_OS_MCP_ROUTE_PREFIX.length));
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};

const handlePostDecide = Effect.fn("lunaxOs.http.postDecide")(function* (
  request: HttpServerRequest.HttpServerRequest,
  broker: Option.Option<LunaxApprovalBrokerShape>,
) {
  if (Option.isNone(broker)) return brokerUnavailable();
  const id = approvalIdFromRequest(request);
  if (!id) return jsonError(400, "invalid_approval_id", "Missing approval id in path.");
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeDecideBodyJson(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_decide_payload",
      "Expected JSON body with decision 'approved' | 'rejected' and optional 'note'.",
    );
  }
  return yield* broker.value.decide(id, parsed.success.decision, parsed.success.note).pipe(
    Effect.map((result) => jsonOk(result)),
    Effect.catch((error) =>
      Effect.succeed(
        jsonError(
          error.code === "not_found" ? 404 : error.code === "invalid_input" ? 400 : 409,
          error.code,
          error.message,
        ),
      ),
    ),
  );
});

/**
 * Dispatches `/api/lunax/os-mcp/*` requests directly from a custom HTTP handler.
 * Returns `Option.none()` for paths outside `/api/lunax/os-mcp`.
 */
export const handleLunaxOsMcpHttpRequest = Effect.fn("lunaxOs.http.handleRequest")(function* (
  request: HttpServerRequest.HttpServerRequest,
  urlPathname: string,
): Effect.fn.Return<
  Option.Option<HttpServerResponse.HttpServerResponse>,
  never,
  LunaxOsMcpServer.LunaxOsMcpServer
> {
  if (
    urlPathname !== LUNAX_OS_MCP_ROUTE_PREFIX &&
    !urlPathname.startsWith(`${LUNAX_OS_MCP_ROUTE_PREFIX}/`)
  ) {
    return Option.none();
  }
  const suffix = urlPathname.slice(LUNAX_OS_MCP_ROUTE_PREFIX.length);
  const method = request.method.toUpperCase();

  switch (suffix) {
    case "/tools":
      return Option.some(
        method === "GET"
          ? yield* handleGetTools()
          : jsonError(405, "method_not_allowed", "Use GET for /tools.", { allow: "GET" }),
      );
    case "/policy":
      if (method === "GET") return Option.some(yield* handleGetPolicy());
      if (method === "PUT") return Option.some(yield* handlePutPolicy(request));
      return Option.some(
        jsonError(405, "method_not_allowed", "Use GET or PUT for /policy.", {
          allow: "GET, PUT",
        }),
      );
    case "/audit":
      return Option.some(
        method === "GET"
          ? yield* handleGetAudit(request)
          : jsonError(405, "method_not_allowed", "Use GET for /audit.", { allow: "GET" }),
      );
    case "/invoke":
      return Option.some(
        method === "POST"
          ? yield* handlePostInvoke(request)
          : jsonError(405, "method_not_allowed", "Use POST for /invoke.", { allow: "POST" }),
      );
    case "/approvals": {
      if (method !== "GET") {
        return Option.some(
          jsonError(405, "method_not_allowed", "Use GET for /approvals.", { allow: "GET" }),
        );
      }
      const broker = yield* Effect.serviceOption(LunaxApprovalBroker);
      return Option.some(yield* handleGetApprovals(request, broker));
    }
    default:
      if (APPROVAL_DECIDE_PATTERN.test(suffix)) {
        if (method !== "POST") {
          return Option.some(
            jsonError(405, "method_not_allowed", "Use POST for /approvals/:id/decide.", {
              allow: "POST",
            }),
          );
        }
        const broker = yield* Effect.serviceOption(LunaxApprovalBroker);
        return Option.some(yield* handlePostDecide(request, broker));
      }
      return Option.some(jsonError(404, "not_found", `Unknown OS MCP route: ${urlPathname}`));
  }
});

export type LunaxOsMcpRouteScope = "read" | "operate";

export interface LunaxOsMcpRouteOptions<E, R> {
  /**
   * Authorizes a request before the handler runs. `read` guards GET routes (tools, policy, audit);
   * `operate` guards mutating/invoking routes (PUT policy, POST invoke).
   */
  readonly authorize?: (scope: LunaxOsMcpRouteScope) => Effect.Effect<void, E, R>;
}

/** Effect `HttpRouter` route group matching `apps/server/src/http.ts` conventions. */
export const makeLunaxOsMcpRoutes = <E = never, R = never>(
  options: LunaxOsMcpRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const server = yield* LunaxOsMcpServer.LunaxOsMcpServer;
      const broker = yield* Effect.serviceOption(LunaxApprovalBroker);
      const guarded =
        (scope: LunaxOsMcpRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
          Effect.provideService(
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect,
            LunaxOsMcpServer.LunaxOsMcpServer,
            server,
          );
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add("GET", `${LUNAX_OS_MCP_ROUTE_PREFIX}/tools`, read(handleGetTools())),
        HttpRouter.add("GET", `${LUNAX_OS_MCP_ROUTE_PREFIX}/policy`, read(handleGetPolicy())),
        HttpRouter.add(
          "PUT",
          `${LUNAX_OS_MCP_ROUTE_PREFIX}/policy`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePutPolicy)),
        ),
        HttpRouter.add(
          "GET",
          `${LUNAX_OS_MCP_ROUTE_PREFIX}/audit`,
          read(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleGetAudit)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_OS_MCP_ROUTE_PREFIX}/invoke`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostInvoke)),
        ),
        HttpRouter.add(
          "GET",
          `${LUNAX_OS_MCP_ROUTE_PREFIX}/approvals`,
          read(
            Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) =>
              handleGetApprovals(request, broker),
            ),
          ),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_OS_MCP_ROUTE_PREFIX}/approvals/:id/decide`,
          operate(
            Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) =>
              handlePostDecide(request, broker),
            ),
          ),
        ),
      );
    }),
  );

/** Unauthenticated route group, for isolated tests. The server uses `makeLunaxOsMcpRoutes`. */
export const layerLunaxOsMcpRoutes = makeLunaxOsMcpRoutes();
