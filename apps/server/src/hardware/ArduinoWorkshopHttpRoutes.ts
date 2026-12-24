import {
  ArduinoCreateSketchBody,
  ArduinoInstallCoreBody,
  ArduinoInstallLibraryBody,
  ArduinoMonitorBody,
  ArduinoRunBody,
  ArduinoSaveMaterialsBody,
  ArduinoSaveSketchBody,
  ArduinoSendBody,
  ArduinoSketchName,
  ArduinoWorkshopEvent,
  type ArduinoErrorCode,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { eventStreamResponse } from "../eventStreamResponse.ts";
import * as ArduinoWorkshopService from "./ArduinoWorkshopService.ts";

const PREFIX = "/api/lunax/arduino";
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const STATUS_OF: Readonly<Record<ArduinoErrorCode, number>> = {
  invalid_input: 400,
  not_found: 404,
  conflict: 409,
  busy: 409,
  port_in_use: 409,
  tool_missing: 409,
  failed: 500,
};

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(ArduinoWorkshopEvent));
const decodeSketchName = Schema.decodeUnknownEffect(ArduinoSketchName);

const json = (body: unknown) => HttpServerResponse.jsonUnsafe(body, { headers: NO_STORE_HEADERS });

const invalidInput = (detail: string, cause: unknown) =>
  new ArduinoWorkshopService.ArduinoWorkshopError({ code: "invalid_input", detail, cause });

const readBody = <S extends Schema.Codec<unknown, unknown>>(schema: S) => {
  const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(schema));
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const text = yield* request.text;
    return yield* decode(text);
  }).pipe(Effect.mapError((cause) => invalidInput("That request is not valid.", cause)));
};

const sketchNameParam = Effect.gen(function* () {
  const params = yield* HttpRouter.params;
  return yield* decodeSketchName(params["name"]);
}).pipe(Effect.mapError((cause) => invalidInput("That is not a sketch name.", cause)));

type ArduinoRouteScope = "read" | "operate";

export const makeArduinoWorkshopRoutes = <E = never, R = never>(
  options: { readonly authorize?: (scope: ArduinoRouteScope) => Effect.Effect<unknown, E, R> } = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const workshop = yield* ArduinoWorkshopService.ArduinoWorkshopService;
      const route = <A, R2>(
        method: "GET" | "POST" | "PUT" | "DELETE",
        path: `/${string}`,
        handler: Effect.Effect<A, ArduinoWorkshopService.ArduinoWorkshopError, R2>,
      ) => {
        const answer = handler.pipe(
          Effect.map((body) => json(body ?? { ok: true })),
          Effect.catchTags({
            ArduinoWorkshopError: (error) =>
              Effect.succeed(
                HttpServerResponse.jsonUnsafe(
                  { error: error.code, message: error.detail },
                  { status: STATUS_OF[error.code], headers: NO_STORE_HEADERS },
                ),
              ),
          }),
        );
        return HttpRouter.add(
          method,
          `${PREFIX}${path}`,
          guarded(method === "GET" ? "read" : "operate", answer),
        );
      };
      const guarded = <A, E2, R2>(scope: ArduinoRouteScope, effect: Effect.Effect<A, E2, R2>) =>
        options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect;

      return Layer.mergeAll(
        HttpRouter.add(
          "GET",
          `${PREFIX}/events`,
          guarded(
            "read",
            Effect.sync(() => eventStreamResponse(Stream.unwrap(workshop.subscribe), encodeEvent)),
          ),
        ),
        route("GET", "/status", workshop.refresh),
        route(
          "GET",
          "/ports",
          Effect.map(workshop.listPorts, (ports) => ({ ports })),
        ),
        route(
          "GET",
          "/sketches",
          Effect.map(workshop.listSketches, (sketches) => ({ sketches })),
        ),
        route("GET", "/sketches/:name", Effect.flatMap(sketchNameParam, workshop.readSketch)),
        route("POST", "/workspace", workshop.prepareWorkspace),
        route(
          "POST",
          "/sketches",
          Effect.flatMap(readBody(ArduinoCreateSketchBody), workshop.createSketch),
        ),
        route(
          "PUT",
          "/sketches/:name",
          Effect.gen(function* () {
            const name = yield* sketchNameParam;
            const body = yield* readBody(ArduinoSaveSketchBody);
            return yield* workshop.saveSketch({ name, ...body });
          }),
        ),
        route("GET", "/materials", workshop.readMaterials),
        route(
          "PUT",
          "/materials",
          Effect.flatMap(readBody(ArduinoSaveMaterialsBody), workshop.saveMaterials),
        ),
        route("POST", "/tool", workshop.installTool),
        route(
          "POST",
          "/cores",
          Effect.flatMap(readBody(ArduinoInstallCoreBody), ({ core }) =>
            workshop.installCore(core),
          ),
        ),
        route(
          "POST",
          "/libraries",
          Effect.flatMap(readBody(ArduinoInstallLibraryBody), ({ library }) =>
            workshop.installLibrary(library),
          ),
        ),
        route("POST", "/run", Effect.flatMap(readBody(ArduinoRunBody), workshop.run)),
        route("DELETE", "/run", workshop.cancelJob),
        route(
          "POST",
          "/monitor",
          Effect.flatMap(readBody(ArduinoMonitorBody), workshop.openMonitor),
        ),
        route("DELETE", "/monitor", workshop.closeMonitor),
        route(
          "POST",
          "/monitor/send",
          Effect.flatMap(readBody(ArduinoSendBody), ({ text }) => workshop.send(text)),
        ),
      );
    }),
  );
