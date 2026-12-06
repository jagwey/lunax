import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { eventStreamResponse } from "../eventStreamResponse.ts";
import * as LunaxVoiceLoopService from "./LunaxVoiceLoopService.ts";

export const LUNAX_VOICE_SPEAK_PATH = "/api/voice/speak" as const;
export const LUNAX_VOICE_INTERRUPT_PATH = "/api/voice/interrupt" as const;
export const LUNAX_VOICE_CONFIG_PATH = "/api/voice/config" as const;
export const LUNAX_VOICE_LOOP_STATUS_PATH = "/api/voice/loop/status" as const;
const LUNAX_VOICE_LOOP_EVENTS_PATH = "/api/voice/loop/events" as const;

const decodeSpeakBodyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(LunaxVoiceLoopService.VoiceSpeakRequest),
);
const decodeInterruptBodyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(LunaxVoiceLoopService.VoiceInterruptRequest),
);
const decodeVoiceConfigPatchJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(LunaxVoiceLoopService.VoiceConfigPatch),
);
const encodeVoiceLoopSseJson = Schema.encodeEffect(
  Schema.fromJsonString(LunaxVoiceLoopService.VoiceLoopSseEvent),
);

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

const handleGetLoopStatus = Effect.fn("lunaxVoiceLoop.http.getStatus")(function* () {
  const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
  const snapshot = yield* voiceLoop.getStatus;
  return jsonOk(snapshot);
});

const handleGetVoiceConfig = Effect.fn("lunaxVoiceLoop.http.getConfig")(function* () {
  const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
  const snapshot = yield* voiceLoop.getStatus;
  return jsonOk(snapshot);
});

const handlePostVoiceConfig = Effect.fn("lunaxVoiceLoop.http.postConfig")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeVoiceConfigPatchJson(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(
      400,
      "invalid_config_payload",
      "Expected JSON body with optional 'ttsMode', 'autoSpeakReplies', 'voice', 'rate', or 'volume'.",
    );
  }
  return yield* voiceLoop.updateConfig(parsed.success).pipe(
    Effect.map((snapshot) => jsonOk(snapshot)),
    Effect.catch((error) => Effect.succeed(jsonError(400, error.code, error.message))),
  );
});

const handlePostSpeak = Effect.fn("lunaxVoiceLoop.http.postSpeak")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeSpeakBodyJson(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(400, "invalid_speak_payload", "Expected JSON body with string 'text'.");
  }
  return yield* voiceLoop.speak(parsed.success).pipe(
    Effect.map((result) => jsonOk(result)),
    Effect.catch((error) => {
      const status =
        error.code === "invalid_text" || error.code === "invalid_options"
          ? 400
          : error.code === "tts_unavailable"
            ? 503
            : 500;
      return Effect.succeed(jsonError(status, error.code, error.message));
    }),
  );
});

const handlePostInterrupt = Effect.fn("lunaxVoiceLoop.http.postInterrupt")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
  const raw = yield* readBodyText(request);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const trimmed = raw.value.trim();
  let reason: string | null = null;
  if (trimmed.length > 0) {
    const parsed = yield* decodeInterruptBodyJson(trimmed).pipe(Effect.result);
    if (parsed._tag === "Failure") {
      return jsonError(
        400,
        "invalid_interrupt_payload",
        "Expected empty body or JSON object with optional 'reason'.",
      );
    }
    reason = parsed.success.reason ?? null;
  }
  const result = yield* voiceLoop.interrupt(reason);
  return jsonOk(result);
});

const handleGetLoopEvents = Effect.fn("lunaxVoiceLoop.http.getEvents")(function* () {
  const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
  const stream: Stream.Stream<LunaxVoiceLoopService.VoiceLoopSseEvent> = Stream.unwrap(
    Effect.gen(function* () {
      const liveEvents = yield* voiceLoop.subscribeEvents;
      const initialSnapshot = yield* voiceLoop.getStatus;
      return Stream.concat(
        Stream.make({
          type: "status",
          snapshot: initialSnapshot,
        } satisfies LunaxVoiceLoopService.VoiceLoopSseEvent),
        liveEvents,
      );
    }),
  );
  return eventStreamResponse(stream, encodeVoiceLoopSseJson);
});

/**
 * Dispatches Lunax Voice Loop routes (`/api/voice/speak`, `/api/voice/interrupt`,
 * `/api/voice/loop/status`, `/api/voice/loop/events`).
 * Leaves existing `EnvironmentHttpApi` `/api/voice/status` (STT model status) untouched!
 */
export const handleLunaxVoiceLoopHttpRequest = Effect.fn("lunaxVoiceLoop.http.handleRequest")(
  function* (
    request: HttpServerRequest.HttpServerRequest,
    urlPathname: string,
  ): Effect.fn.Return<
    Option.Option<HttpServerResponse.HttpServerResponse>,
    never,
    LunaxVoiceLoopService.LunaxVoiceLoopService
  > {
    const method = request.method.toUpperCase();
    switch (urlPathname) {
      case LUNAX_VOICE_SPEAK_PATH:
        return Option.some(
          method === "POST"
            ? yield* handlePostSpeak(request)
            : jsonError(405, "method_not_allowed", "Use POST for /api/voice/speak.", {
                allow: "POST",
              }),
        );
      case LUNAX_VOICE_INTERRUPT_PATH:
        return Option.some(
          method === "POST"
            ? yield* handlePostInterrupt(request)
            : jsonError(405, "method_not_allowed", "Use POST for /api/voice/interrupt.", {
                allow: "POST",
              }),
        );
      case LUNAX_VOICE_CONFIG_PATH:
        if (method === "GET") return Option.some(yield* handleGetVoiceConfig());
        if (method === "POST") return Option.some(yield* handlePostVoiceConfig(request));
        return Option.some(
          jsonError(405, "method_not_allowed", "Use GET or POST for /api/voice/config.", {
            allow: "GET, POST",
          }),
        );
      case LUNAX_VOICE_LOOP_STATUS_PATH:
        return Option.some(
          method === "GET"
            ? yield* handleGetLoopStatus()
            : jsonError(405, "method_not_allowed", "Use GET for /api/voice/loop/status.", {
                allow: "GET",
              }),
        );
      case LUNAX_VOICE_LOOP_EVENTS_PATH:
        return Option.some(
          method === "GET"
            ? yield* handleGetLoopEvents()
            : jsonError(405, "method_not_allowed", "Use GET for /api/voice/loop/events.", {
                allow: "GET",
              }),
        );
      default:
        return Option.none();
    }
  },
);

export type LunaxVoiceLoopRouteScope = "read" | "operate";

export interface LunaxVoiceLoopRouteOptions<E, R> {
  /**
   * Authorizes a request before the handler runs. `read` guards GET routes (status, events);
   * `operate` guards POST routes (speak, interrupt). Wired in `apps/server/src/http.ts`.
   */
  readonly authorize?: (scope: LunaxVoiceLoopRouteScope) => Effect.Effect<void, E, R>;
}

/** Effect `HttpRouter` route group matching `makeLunaxVisionRoutes` conventions. */
export const makeLunaxVoiceLoopRoutes = <E = never, R = never>(
  options: LunaxVoiceLoopRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const voiceLoop = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
      const guarded =
        (scope: LunaxVoiceLoopRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
          Effect.provideService(
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect,
            LunaxVoiceLoopService.LunaxVoiceLoopService,
            voiceLoop,
          );
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add(
          "POST",
          LUNAX_VOICE_SPEAK_PATH,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostSpeak)),
        ),
        HttpRouter.add(
          "POST",
          LUNAX_VOICE_INTERRUPT_PATH,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostInterrupt)),
        ),
        HttpRouter.add("GET", LUNAX_VOICE_CONFIG_PATH, read(handleGetVoiceConfig())),
        HttpRouter.add(
          "POST",
          LUNAX_VOICE_CONFIG_PATH,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostVoiceConfig)),
        ),
        HttpRouter.add("GET", LUNAX_VOICE_LOOP_STATUS_PATH, read(handleGetLoopStatus())),
        HttpRouter.add("GET", LUNAX_VOICE_LOOP_EVENTS_PATH, read(handleGetLoopEvents())),
      );
    }),
  );
