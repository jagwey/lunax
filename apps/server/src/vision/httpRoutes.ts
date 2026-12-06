import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { eventStreamResponse } from "../eventStreamResponse.ts";
import { GestureBinding, VisionConfigPatch, VisionSseEvent } from "@t3tools/shared/lunaxVision";
import * as LunaxVisionService from "./LunaxVisionService.ts";

const LUNAX_VISION_ROUTE_PREFIX = "/api/lunax/vision";

const MuteBodySchema = Schema.Struct({
  muted: Schema.Boolean,
});

const GameGuardBodySchema = Schema.Struct({
  paused: Schema.Boolean,
  reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const GesturesBodySchema = Schema.Union([
  Schema.Array(GestureBinding),
  Schema.Struct({ bindings: Schema.Array(GestureBinding) }),
  Schema.Struct({ gestures: Schema.Array(GestureBinding) }),
]);

const SnapshotBodySchema = Schema.Struct({
  maxWidth: Schema.optionalKey(Schema.Number),
  quality: Schema.optionalKey(Schema.Number),
});

const decodeConfigPatchJson = Schema.decodeUnknownEffect(Schema.fromJsonString(VisionConfigPatch));
const decodeMuteBodyJson = Schema.decodeUnknownEffect(Schema.fromJsonString(MuteBodySchema));
const decodeGameGuardBodyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(GameGuardBodySchema),
);
const decodeGesturesBodyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(GesturesBodySchema),
);
const decodeSnapshotBodyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SnapshotBodySchema),
);
const encodeSseEventJson = Schema.encodeEffect(Schema.fromJsonString(VisionSseEvent));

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

const handleGetStatus = Effect.fn("lunaxVision.http.getStatus")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const snapshot = yield* vision.getStatus;
  return jsonOk(snapshot);
});

const handleGetFrame = Effect.fn("lunaxVision.http.getFrame")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const frame = yield* vision.getLatestFrame;
  if (frame === null) {
    return jsonOk({
      available: false,
      frameDataUrl: null,
      width: null,
      height: null,
      timestampMs: null,
    });
  }
  return jsonOk({
    available: true,
    frameDataUrl: `data:image/jpeg;base64,${frame.jpegBase64}`,
    width: frame.width,
    height: frame.height,
    timestampMs: frame.timestampMs,
  });
});

const handlePostSnapshot = Effect.fn("lunaxVision.http.postSnapshot")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const trimmed = raw.value.trim();
  let options: LunaxVisionService.VisionSnapshotOptions = {};
  if (trimmed.length > 0) {
    const parsed = yield* decodeSnapshotBodyJson(trimmed).pipe(Effect.result);
    if (parsed._tag === "Failure") {
      return jsonError(
        400,
        "invalid_snapshot_payload",
        "Expected empty body or JSON object with optional 'maxWidth' and 'quality'.",
      );
    }
    options = parsed.success;
  }
  return yield* vision.captureSnapshot(options).pipe(
    Effect.map((result) =>
      jsonOk({
        ok: true,
        available: true,
        ...result,
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(
        jsonError(error.operation === "vision_muted" ? 409 : 503, error.operation, error.detail),
      ),
    ),
  );
});

const handleGetConfig = Effect.fn("lunaxVision.http.getConfig")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  return yield* vision.getConfig.pipe(
    Effect.map((config) => jsonOk(config)),
    Effect.catch((error) => Effect.succeed(jsonError(500, "config_read_failed", error.message))),
  );
});

const handlePostConfig = Effect.fn("lunaxVision.http.postConfig")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const patch = yield* decodeConfigPatchJson(raw.value).pipe(Effect.result);
  if (patch._tag === "Failure") {
    return jsonError(400, "invalid_config_patch", "Invalid vision configuration payload.");
  }
  return yield* vision.updateConfig(patch.success).pipe(
    Effect.map((config) => jsonOk(config)),
    Effect.catch((error) =>
      Effect.succeed(
        jsonError(
          error.operation === "validate_config" ? 400 : 500,
          error.operation,
          error.message,
        ),
      ),
    ),
  );
});

const handlePostStart = Effect.fn("lunaxVision.http.postStart")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const snapshot = yield* vision.start;
  return jsonOk(snapshot);
});

const handlePostStop = Effect.fn("lunaxVision.http.postStop")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const snapshot = yield* vision.stop;
  return jsonOk(snapshot);
});

const handlePostMute = Effect.fn("lunaxVision.http.postMute")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const trimmed = raw.value.trim();
  let muted: boolean;
  if (trimmed.length === 0) {
    const current = yield* vision.getStatus;
    muted = !current.muted;
  } else {
    const parsed = yield* decodeMuteBodyJson(trimmed).pipe(Effect.result);
    if (parsed._tag === "Failure") {
      return jsonError(400, "invalid_mute_payload", "Expected JSON body with boolean 'muted'.");
    }
    muted = parsed.success.muted;
  }
  const snapshot = yield* vision.setMuted(muted);
  return jsonOk(snapshot);
});

const handlePostGameGuard = Effect.fn("lunaxVision.http.postGameGuard")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeGameGuardBodyJson(raw.value.trim()).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_game_guard_payload",
      "Expected JSON body with boolean 'paused' and optional 'reason'.",
    );
  }
  const snapshot = yield* vision.setGameGuardPaused(parsed.success.paused, parsed.success.reason);
  return jsonOk(snapshot);
});

const handleGetGestures = Effect.fn("lunaxVision.http.getGestures")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  return yield* vision.getGestures.pipe(
    Effect.map((bindings) => jsonOk({ bindings })),
    Effect.catch((error) => Effect.succeed(jsonError(500, "gestures_read_failed", error.message))),
  );
});

const handlePutGestures = Effect.fn("lunaxVision.http.putGestures")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeGesturesBodyJson(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_gestures_payload",
      "Expected a gesture bindings array or { bindings: [...] }.",
    );
  }
  const payload = parsed.success;
  const bindings =
    "bindings" in payload ? payload.bindings : "gestures" in payload ? payload.gestures : payload;
  return yield* vision.updateGestures(bindings).pipe(
    Effect.map((saved) => jsonOk({ bindings: saved })),
    Effect.catch((error) =>
      Effect.succeed(
        jsonError(
          error.operation === "validate_gestures" || error.operation === "validate_config"
            ? 400
            : 500,
          error.operation,
          error.message,
        ),
      ),
    ),
  );
});

const handleGetEvents = Effect.fn("lunaxVision.http.getEvents")(function* () {
  const vision = yield* LunaxVisionService.LunaxVisionService;
  // Subscribe before reading the initial snapshot so no event emitted between
  // snapshot read and stream attachment can be missed.
  const stream: Stream.Stream<VisionSseEvent> = Stream.unwrap(
    Effect.gen(function* () {
      const liveEvents = yield* vision.subscribeEvents;
      const initialSnapshot = yield* vision.getStatus;
      return Stream.concat(
        Stream.make({ type: "status", snapshot: initialSnapshot } satisfies VisionSseEvent),
        liveEvents,
      );
    }),
  );
  return eventStreamResponse(stream, encodeSseEventJson);
});

/**
 * Dispatches `/api/lunax/vision/*` requests directly from a custom HTTP handler.
 * Returns `Option.none()` for paths outside `/api/lunax/vision`.
 */
export const handleLunaxVisionHttpRequest = Effect.fn("lunaxVision.http.handleRequest")(function* (
  request: HttpServerRequest.HttpServerRequest,
  urlPathname: string,
): Effect.fn.Return<
  Option.Option<HttpServerResponse.HttpServerResponse>,
  never,
  LunaxVisionService.LunaxVisionService
> {
  if (
    urlPathname !== LUNAX_VISION_ROUTE_PREFIX &&
    !urlPathname.startsWith(`${LUNAX_VISION_ROUTE_PREFIX}/`)
  ) {
    return Option.none();
  }
  const suffix = urlPathname.slice(LUNAX_VISION_ROUTE_PREFIX.length);
  const method = request.method.toUpperCase();

  switch (suffix) {
    case "/status":
      return Option.some(
        method === "GET"
          ? yield* handleGetStatus()
          : jsonError(405, "method_not_allowed", "Use GET for /status.", { allow: "GET" }),
      );
    case "/frame":
      return Option.some(
        method === "GET"
          ? yield* handleGetFrame()
          : jsonError(405, "method_not_allowed", "Use GET for /frame.", { allow: "GET" }),
      );
    case "/snapshot":
      return Option.some(
        method === "POST"
          ? yield* handlePostSnapshot(request)
          : jsonError(405, "method_not_allowed", "Use POST for /snapshot.", { allow: "POST" }),
      );
    case "/config":
      if (method === "GET") return Option.some(yield* handleGetConfig());
      if (method === "POST") return Option.some(yield* handlePostConfig(request));
      return Option.some(
        jsonError(405, "method_not_allowed", "Use GET or POST for /config.", {
          allow: "GET, POST",
        }),
      );
    case "/start":
      return Option.some(
        method === "POST"
          ? yield* handlePostStart()
          : jsonError(405, "method_not_allowed", "Use POST for /start.", { allow: "POST" }),
      );
    case "/stop":
      return Option.some(
        method === "POST"
          ? yield* handlePostStop()
          : jsonError(405, "method_not_allowed", "Use POST for /stop.", { allow: "POST" }),
      );
    case "/mute":
      return Option.some(
        method === "POST"
          ? yield* handlePostMute(request)
          : jsonError(405, "method_not_allowed", "Use POST for /mute.", { allow: "POST" }),
      );
    case "/game-guard":
      return Option.some(
        method === "POST"
          ? yield* handlePostGameGuard(request)
          : jsonError(405, "method_not_allowed", "Use POST for /game-guard.", { allow: "POST" }),
      );
    case "/gestures":
      if (method === "GET") return Option.some(yield* handleGetGestures());
      if (method === "PUT") return Option.some(yield* handlePutGestures(request));
      return Option.some(
        jsonError(405, "method_not_allowed", "Use GET or PUT for /gestures.", {
          allow: "GET, PUT",
        }),
      );
    case "/events":
      return Option.some(
        method === "GET"
          ? yield* handleGetEvents()
          : jsonError(405, "method_not_allowed", "Use GET for /events.", { allow: "GET" }),
      );
    default:
      return Option.some(jsonError(404, "not_found", `Unknown vision route: ${urlPathname}`));
  }
});

export type LunaxVisionRouteScope = "read" | "operate";

export interface LunaxVisionRouteOptions<E, R> {
  /**
   * Authorizes a request before the handler runs. `read` guards GET routes (status, config,
   * gestures, events); `operate` guards routes that change vision state. Omitted in isolated
   * route tests; the server wires its session/scope authentication here.
   */
  readonly authorize?: (scope: LunaxVisionRouteScope) => Effect.Effect<void, E, R>;
}

/** Effect `HttpRouter` route group matching `apps/server/src/http.ts` conventions. */
export const makeLunaxVisionRoutes = <E = never, R = never>(
  options: LunaxVisionRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const vision = yield* LunaxVisionService.LunaxVisionService;
      const guarded =
        (scope: LunaxVisionRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
          Effect.provideService(
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect,
            LunaxVisionService.LunaxVisionService,
            vision,
          );
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add("GET", `${LUNAX_VISION_ROUTE_PREFIX}/status`, read(handleGetStatus())),
        HttpRouter.add("GET", `${LUNAX_VISION_ROUTE_PREFIX}/frame`, read(handleGetFrame())),
        HttpRouter.add(
          "POST",
          `${LUNAX_VISION_ROUTE_PREFIX}/snapshot`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostSnapshot)),
        ),
        HttpRouter.add("GET", `${LUNAX_VISION_ROUTE_PREFIX}/config`, read(handleGetConfig())),
        HttpRouter.add(
          "POST",
          `${LUNAX_VISION_ROUTE_PREFIX}/config`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostConfig)),
        ),
        HttpRouter.add("POST", `${LUNAX_VISION_ROUTE_PREFIX}/start`, operate(handlePostStart())),
        HttpRouter.add("POST", `${LUNAX_VISION_ROUTE_PREFIX}/stop`, operate(handlePostStop())),
        HttpRouter.add(
          "POST",
          `${LUNAX_VISION_ROUTE_PREFIX}/mute`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostMute)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_VISION_ROUTE_PREFIX}/game-guard`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostGameGuard)),
        ),
        HttpRouter.add("GET", `${LUNAX_VISION_ROUTE_PREFIX}/gestures`, read(handleGetGestures())),
        HttpRouter.add(
          "PUT",
          `${LUNAX_VISION_ROUTE_PREFIX}/gestures`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePutGestures)),
        ),
        HttpRouter.add("GET", `${LUNAX_VISION_ROUTE_PREFIX}/events`, read(handleGetEvents())),
      );
    }),
  );

/** Unauthenticated route group, for isolated tests. The server uses `makeLunaxVisionRoutes`. */
export const layerLunaxVisionRoutes = makeLunaxVisionRoutes();
