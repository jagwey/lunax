import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import {
  LunaxMemoryKindSchema,
  LunaxMemorySourceSchema,
  LunaxMemoryStore,
  MEMORY_KINDS,
  type LunaxMemoryKind,
} from "./LunaxMemoryStore.ts";

const LUNAX_MEMORY_ROUTE_PREFIX = "/api/lunax/memory";
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const MemoryUpsertBodySchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  kind: Schema.optional(LunaxMemoryKindSchema),
  title: Schema.optional(Schema.String),
  content: Schema.String,
  tags: Schema.optional(Schema.Array(Schema.String)),
  importance: Schema.optional(Schema.Number),
  source: Schema.optional(LunaxMemorySourceSchema),
  dedupeKey: Schema.optional(Schema.String),
});

const decodeUpsertBodyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(MemoryUpsertBodySchema),
);

const jsonOk = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: NO_STORE_HEADERS });

const jsonError = (
  status: number,
  code: string,
  message: string,
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe({ error: code, message }, { status, headers: NO_STORE_HEADERS });

const parseRequestUrl = (request: HttpServerRequest.HttpServerRequest): URL =>
  new URL(request.url, "http://localhost");

const handleGetMemories = Effect.fn("lunaxMemory.http.list")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const store = yield* LunaxMemoryStore;
  const url = parseRequestUrl(request);
  const query = url.searchParams.get("q") ?? url.searchParams.get("query") ?? undefined;
  const rawKind = url.searchParams.get("kind") ?? undefined;
  const kind: LunaxMemoryKind | undefined =
    rawKind && MEMORY_KINDS.includes(rawKind as LunaxMemoryKind)
      ? (rawKind as LunaxMemoryKind)
      : undefined;
  if (rawKind && !kind) {
    return jsonError(400, "invalid_kind", `Unsupported memory kind: ${rawKind}`);
  }
  const tag = url.searchParams.get("tag") ?? undefined;
  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit !== null ? Number.parseInt(rawLimit, 10) : undefined;
  if (rawLimit !== null && (!Number.isFinite(limit) || (limit ?? 0) < 1)) {
    return jsonError(400, "invalid_limit", "Query parameter 'limit' must be a positive integer.");
  }

  return yield* Effect.all({
    memories: store.list({ query, kind, tag, limit }),
    stats: store.stats,
  }).pipe(
    Effect.map(({ memories, stats }) => jsonOk({ memories, total: memories.length, stats })),
    Effect.catch((error) => Effect.succeed(jsonError(500, error.operation, error.detail))),
  );
});

const handlePostMemory = Effect.fn("lunaxMemory.http.upsert")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const store = yield* LunaxMemoryStore;
  const raw = yield* request.text.pipe(Effect.option);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const decoded = yield* decodeUpsertBodyJson(raw.value).pipe(Effect.result);
  if (decoded._tag === "Failure") {
    return jsonError(400, "invalid_memory_payload", "Invalid memory JSON payload.");
  }
  return yield* store.upsert(decoded.success).pipe(
    Effect.map(({ record, created }) => jsonOk({ memory: record, created }, created ? 201 : 200)),
    Effect.catch((error) =>
      Effect.succeed(
        jsonError(error.operation === "validate" ? 400 : 500, error.operation, error.detail),
      ),
    ),
  );
});

const handleDeleteMemory = Effect.fn("lunaxMemory.http.delete")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const store = yield* LunaxMemoryStore;
  const pathname = parseRequestUrl(request).pathname;
  const rawId = pathname.startsWith(`${LUNAX_MEMORY_ROUTE_PREFIX}/`)
    ? pathname.slice(LUNAX_MEMORY_ROUTE_PREFIX.length + 1)
    : "";
  const id = decodeURIComponent(rawId).trim();
  if (id.length === 0 || id.includes("/")) {
    return jsonError(400, "invalid_id", "Missing or invalid memory id.");
  }
  return yield* store.remove(id).pipe(
    Effect.map((deleted) =>
      deleted
        ? jsonOk({ deleted: true, id })
        : jsonError(404, "not_found", `Memory not found: ${id}`),
    ),
    Effect.catch((error) => Effect.succeed(jsonError(500, error.operation, error.detail))),
  );
});

export type LunaxMemoryRouteScope = "read" | "operate";

export interface LunaxMemoryRouteOptions<E, R> {
  readonly authorize?: (scope: LunaxMemoryRouteScope) => Effect.Effect<void, E, R>;
}

export const makeLunaxMemoryRoutes = <E = never, R = never>(
  options: LunaxMemoryRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const store = yield* LunaxMemoryStore;
      const guarded =
        (scope: LunaxMemoryRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
          Effect.provideService(
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect,
            LunaxMemoryStore,
            store,
          );
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add(
          "GET",
          LUNAX_MEMORY_ROUTE_PREFIX,
          read(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleGetMemories)),
        ),
        HttpRouter.add(
          "POST",
          LUNAX_MEMORY_ROUTE_PREFIX,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostMemory)),
        ),
        HttpRouter.add(
          "DELETE",
          `${LUNAX_MEMORY_ROUTE_PREFIX}/:id`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleDeleteMemory)),
        ),
      );
    }),
  );
