import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import {
  APPROVAL_DECISIONS,
  LunaxApprovalDecisionSchema,
  LunaxProactiveScheduler,
  LunaxRoutineKindSchema,
  LunaxRoutineTriggerEventSchema,
} from "./LunaxProactiveScheduler.ts";
import { FailoverChainEntrySchema, LunaxProviderFailoverService } from "./LunaxProviderFailover.ts";

const LUNAX_ROUTINES_ROUTE_PREFIX = "/api/lunax/routines";
const LUNAX_FAILOVER_ROUTE_PREFIX = "/api/lunax/failover";
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const RoutineUpsertBodySchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  name: Schema.String,
  description: Schema.optional(Schema.String),
  kind: Schema.optional(LunaxRoutineKindSchema),
  intervalMinutes: Schema.optional(Schema.Number),
  enabled: Schema.optional(Schema.Boolean),
  requiresApproval: Schema.optional(Schema.Boolean),
  targetPath: Schema.optional(Schema.String),
  prompt: Schema.optional(Schema.String),
  triggerEvent: Schema.optional(LunaxRoutineTriggerEventSchema),
  triggerMatch: Schema.optional(Schema.String),
});

const ToggleBodySchema = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
});

const ApprovalDecisionBodySchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  decision: LunaxApprovalDecisionSchema,
  note: Schema.optional(Schema.String),
});

const FailoverPolicyPatchBodySchema = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
  cooldownMs: Schema.optional(Schema.Number),
  windowMs: Schema.optional(Schema.Number),
  chain: Schema.optional(Schema.Array(FailoverChainEntrySchema)),
  clearCooldown: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
});

const decodeRoutineUpsert = Schema.decodeUnknownEffect(
  Schema.fromJsonString(RoutineUpsertBodySchema),
);
const decodeToggleBody = Schema.decodeUnknownEffect(Schema.fromJsonString(ToggleBodySchema));
const decodeApprovalDecision = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ApprovalDecisionBodySchema),
);
const decodeFailoverPatch = Schema.decodeUnknownEffect(
  Schema.fromJsonString(FailoverPolicyPatchBodySchema),
);

const jsonOk = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: NO_STORE_HEADERS });

const jsonError = (
  status: number,
  code: string,
  message: string,
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe({ error: code, message }, { status, headers: NO_STORE_HEADERS });

const parsePathname = (request: HttpServerRequest.HttpServerRequest): string =>
  new URL(request.url, "http://localhost").pathname;

const extractSegment = (pathname: string, prefix: string, suffix = ""): string => {
  if (!pathname.startsWith(prefix)) return "";
  let inner = pathname.slice(prefix.length);
  if (suffix && inner.endsWith(suffix)) {
    inner = inner.slice(0, inner.length - suffix.length);
  }
  return decodeURIComponent(inner).replace(/^\/+|\/+$/g, "");
};

const mapProactiveError = (error: { readonly operation: string; readonly detail: string }) => {
  const status =
    error.operation === "not_found"
      ? 404
      : error.operation === "forbidden"
        ? 403
        : error.operation === "validate"
          ? 400
          : 500;
  return jsonError(status, error.operation, error.detail);
};

const handleGetRoutines = Effect.fn("lunaxProactive.http.list")(function* () {
  const proactive = yield* LunaxProactiveScheduler;
  const failoverOpt = yield* Effect.serviceOption(LunaxProviderFailoverService);
  const snapshot = yield* proactive.getSnapshot;
  const failover = Option.isSome(failoverOpt)
    ? {
        policy: yield* failoverOpt.value.getPolicy,
        cooldowns: yield* failoverOpt.value.getCooldowns,
      }
    : undefined;
  return jsonOk({ ...snapshot, ...(failover ? { failover } : {}) });
});

const handlePostRoutine = Effect.fn("lunaxProactive.http.upsert")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const proactive = yield* LunaxProactiveScheduler;
  const raw = yield* request.text.pipe(Effect.option);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const decoded = yield* decodeRoutineUpsert(raw.value).pipe(Effect.result);
  if (decoded._tag === "Failure") {
    return jsonError(400, "invalid_routine_payload", "Invalid routine payload.");
  }
  return yield* proactive.upsertRoutine(decoded.success).pipe(
    Effect.map((routine) => jsonOk({ routine }, 201)),
    Effect.catch((error) => Effect.succeed(mapProactiveError(error))),
  );
});

const handleToggleRoutine = Effect.fn("lunaxProactive.http.toggle")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const proactive = yield* LunaxProactiveScheduler;
  const id = extractSegment(parsePathname(request), `${LUNAX_ROUTINES_ROUTE_PREFIX}/`, "/toggle");
  if (!id || id.includes("/")) {
    return jsonError(400, "invalid_id", "Missing routine id.");
  }
  const raw = yield* request.text.pipe(Effect.option);
  let enabled: boolean | undefined;
  if (Option.isSome(raw) && raw.value.trim().length > 0) {
    const decoded = yield* decodeToggleBody(raw.value).pipe(Effect.result);
    if (decoded._tag === "Failure") {
      return jsonError(400, "invalid_toggle_payload", "Expected optional boolean 'enabled'.");
    }
    enabled = decoded.success.enabled;
  }
  return yield* proactive.toggleRoutine(id, enabled).pipe(
    Effect.map((routine) => jsonOk({ routine })),
    Effect.catch((error) => Effect.succeed(mapProactiveError(error))),
  );
});

const handleRunRoutine = Effect.fn("lunaxProactive.http.run")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const proactive = yield* LunaxProactiveScheduler;
  const id = extractSegment(parsePathname(request), `${LUNAX_ROUTINES_ROUTE_PREFIX}/`, "/run");
  if (!id || id.includes("/")) {
    return jsonError(400, "invalid_id", "Missing routine id.");
  }
  return yield* proactive.runRoutineNow(id, "manual").pipe(
    Effect.map((result) => jsonOk(result)),
    Effect.catch((error) => Effect.succeed(mapProactiveError(error))),
  );
});

const handleDeleteRoutine = Effect.fn("lunaxProactive.http.delete")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const proactive = yield* LunaxProactiveScheduler;
  const id = extractSegment(parsePathname(request), `${LUNAX_ROUTINES_ROUTE_PREFIX}/`);
  if (!id || id.includes("/")) {
    return jsonError(400, "invalid_id", "Missing routine id.");
  }
  return yield* proactive.deleteRoutine(id).pipe(
    Effect.map((deleted) =>
      deleted
        ? jsonOk({ deleted: true, id })
        : jsonError(404, "not_found", `Routine not found: ${id}`),
    ),
    Effect.catch((error) => Effect.succeed(mapProactiveError(error))),
  );
});

const handleGetApprovals = Effect.fn("lunaxProactive.http.listApprovals")(function* () {
  const proactive = yield* LunaxProactiveScheduler;
  const approvals = yield* proactive.listApprovals;
  return jsonOk({
    approvals,
    pendingCount: approvals.filter((item) => item.status === "pending").length,
  });
});

const handlePostApprovalDecision = Effect.fn("lunaxProactive.http.decideApproval")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const proactive = yield* LunaxProactiveScheduler;
  const pathId = extractSegment(parsePathname(request), `${LUNAX_ROUTINES_ROUTE_PREFIX}/approvals`);
  const raw = yield* request.text.pipe(Effect.option);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const decoded = yield* decodeApprovalDecision(raw.value).pipe(Effect.result);
  if (decoded._tag === "Failure") {
    return jsonError(
      400,
      "invalid_approval_payload",
      `Expected JSON with decision (${APPROVAL_DECISIONS.join(" | ")}).`,
    );
  }
  const id = (pathId || decoded.success.id || "").trim();
  if (!id || id.includes("/")) {
    return jsonError(400, "invalid_id", "Missing approval id.");
  }
  return yield* proactive.decideApproval(id, decoded.success.decision, decoded.success.note).pipe(
    Effect.map((approval) => jsonOk({ approval })),
    Effect.catch((error) => Effect.succeed(mapProactiveError(error))),
  );
});

const handleGetFailover = Effect.fn("lunaxFailover.http.get")(function* () {
  const failoverOpt = yield* Effect.serviceOption(LunaxProviderFailoverService);
  if (Option.isNone(failoverOpt)) {
    return jsonError(503, "unavailable", "Failover service is unavailable.");
  }
  return jsonOk({
    policy: yield* failoverOpt.value.getPolicy,
    cooldowns: yield* failoverOpt.value.getCooldowns,
  });
});

const handlePutFailover = Effect.fn("lunaxFailover.http.put")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const failoverOpt = yield* Effect.serviceOption(LunaxProviderFailoverService);
  if (Option.isNone(failoverOpt)) {
    return jsonError(503, "unavailable", "Failover service is unavailable.");
  }
  const raw = yield* request.text.pipe(Effect.option);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const decoded = yield* decodeFailoverPatch(raw.value).pipe(Effect.result);
  if (decoded._tag === "Failure") {
    return jsonError(400, "invalid_failover_payload", "Invalid failover policy payload.");
  }
  const { clearCooldown, ...patch } = decoded.success;
  if (clearCooldown === true) {
    yield* failoverOpt.value.clearCooldown();
  } else if (typeof clearCooldown === "string" && clearCooldown.trim().length > 0) {
    yield* failoverOpt.value.clearCooldown(clearCooldown.trim());
  }
  const policy = yield* failoverOpt.value.updatePolicy(patch);
  const cooldowns = yield* failoverOpt.value.getCooldowns;
  return jsonOk({ policy, cooldowns });
});

export type LunaxProactiveRouteScope = "read" | "operate";

export interface LunaxProactiveRouteOptions<E, R> {
  readonly authorize?: (scope: LunaxProactiveRouteScope) => Effect.Effect<void, E, R>;
}

export const makeLunaxProactiveRoutes = <E = never, R = never>(
  options: LunaxProactiveRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const proactive = yield* LunaxProactiveScheduler;
      const failoverOpt = yield* Effect.serviceOption(LunaxProviderFailoverService);
      const guarded =
        (scope: LunaxProactiveRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) => {
          const authEffect = options.authorize
            ? Effect.andThen(options.authorize(scope), effect)
            : effect;
          const withProactive = Effect.provideService(
            authEffect,
            LunaxProactiveScheduler,
            proactive,
          );
          return Option.isSome(failoverOpt)
            ? Effect.provideService(withProactive, LunaxProviderFailoverService, failoverOpt.value)
            : withProactive;
        };
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add("GET", LUNAX_ROUTINES_ROUTE_PREFIX, read(handleGetRoutines())),
        HttpRouter.add(
          "POST",
          LUNAX_ROUTINES_ROUTE_PREFIX,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostRoutine)),
        ),
        HttpRouter.add(
          "GET",
          `${LUNAX_ROUTINES_ROUTE_PREFIX}/approvals`,
          read(handleGetApprovals()),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_ROUTINES_ROUTE_PREFIX}/approvals`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostApprovalDecision)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_ROUTINES_ROUTE_PREFIX}/approvals/:id`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostApprovalDecision)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_ROUTINES_ROUTE_PREFIX}/:id/toggle`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleToggleRoutine)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_ROUTINES_ROUTE_PREFIX}/:id/run`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleRunRoutine)),
        ),
        HttpRouter.add(
          "DELETE",
          `${LUNAX_ROUTINES_ROUTE_PREFIX}/:id`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleDeleteRoutine)),
        ),
        HttpRouter.add("GET", LUNAX_FAILOVER_ROUTE_PREFIX, read(handleGetFailover())),
        HttpRouter.add(
          "PUT",
          LUNAX_FAILOVER_ROUTE_PREFIX,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePutFailover)),
        ),
      );
    }),
  );
