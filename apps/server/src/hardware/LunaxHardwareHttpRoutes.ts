import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { eventStreamResponse } from "../eventStreamResponse.ts";
import * as LunaxHardwareService from "./LunaxHardwareService.ts";

const LUNAX_HARDWARE_ROUTE_PREFIX = "/api/lunax/hardware";
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const ConnectSerialBodySchema = Schema.Struct({
  port: Schema.String,
  baud: Schema.optional(Schema.Number),
  deviceId: Schema.optional(Schema.String),
  autoReconnect: Schema.optional(Schema.Boolean),
});

const SendCommandBodySchema = Schema.Struct({
  deviceId: Schema.optional(Schema.String),
  command: Schema.String,
  payload: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const SetAiSyncBodySchema = Schema.Struct({
  enabled: Schema.Boolean,
});

const UpdateAllowlistBodySchema = Schema.Struct({
  allowlist: Schema.Array(Schema.String),
});

const SaveIrBodySchema = Schema.Struct({
  name: Schema.String,
  protocol: Schema.optional(Schema.String),
  address: Schema.optional(Schema.String),
  command: Schema.optional(Schema.String),
  rawHex: Schema.optional(Schema.String),
  bits: Schema.optional(Schema.Number),
});

const SaveRfidBodySchema = Schema.Struct({
  uid: Schema.String,
  name: Schema.optional(Schema.String),
  authorized: Schema.optional(Schema.Boolean),
  actionExpression: Schema.optional(Schema.NullOr(Schema.String)),
  actionLedMode: Schema.optional(Schema.NullOr(Schema.String)),
  actionKind: Schema.optional(LunaxHardwareService.HardwareRfidActionKind),
  actionPayload: Schema.optional(Schema.NullOr(Schema.String)),
});

const IngestFrameBodySchema = Schema.Struct({
  deviceId: Schema.optional(Schema.String),
  transport: Schema.optional(Schema.Literals(["serial", "wifi"])),
  frame: Schema.Record(Schema.String, Schema.Unknown),
});

const decodeConnectSerial = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ConnectSerialBodySchema),
);
const decodeSendCommand = Schema.decodeUnknownEffect(Schema.fromJsonString(SendCommandBodySchema));
const decodeSetAiSync = Schema.decodeUnknownEffect(Schema.fromJsonString(SetAiSyncBodySchema));
const decodeUpdateAllowlist = Schema.decodeUnknownEffect(
  Schema.fromJsonString(UpdateAllowlistBodySchema),
);
const decodeSaveIr = Schema.decodeUnknownEffect(Schema.fromJsonString(SaveIrBodySchema));
const decodeSaveRfid = Schema.decodeUnknownEffect(Schema.fromJsonString(SaveRfidBodySchema));
const decodeIngestFrame = Schema.decodeUnknownEffect(Schema.fromJsonString(IngestFrameBodySchema));
const encodeHardwareSseJson = Schema.encodeEffect(
  Schema.fromJsonString(LunaxHardwareService.HardwareSseEvent),
);

const jsonResponse = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: NO_STORE_HEADERS });

const jsonError = (
  status: number,
  code: string,
  message: string,
): HttpServerResponse.HttpServerResponse =>
  jsonResponse({ ok: false, error: code, message }, status);

function mapHardwareError(
  err: LunaxHardwareService.LunaxHardwareError,
): HttpServerResponse.HttpServerResponse {
  const status =
    err.operation === "invalid_input"
      ? 400
      : err.operation === "not_found"
        ? 404
        : err.operation === "bridge_unavailable"
          ? 503
          : err.operation === "serial_connect"
            ? 502
            : 500;
  return jsonError(status, err.operation, err.detail);
}

function parseUrl(request: HttpServerRequest.HttpServerRequest): URL {
  return new URL(request.url, "http://127.0.0.1");
}

function extractTailParam(request: HttpServerRequest.HttpServerRequest, prefix: string): string {
  const pathname = parseUrl(request).pathname;
  if (!pathname.startsWith(prefix)) return "";
  const raw = pathname.slice(prefix.length).replace(/^\/+|\/+$/g, "");
  if (!raw || raw.includes("/")) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

const readJsonBody = Effect.fn("lunaxHardware.http.readJsonBody")(function* <A, E, R>(
  request: HttpServerRequest.HttpServerRequest,
  decode: (raw: string) => Effect.Effect<A, E, R>,
  invalidMessage: string,
) {
  const raw = yield* request.text.pipe(Effect.option);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decode(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(400, "invalid_body", invalidMessage);
  }
  return parsed.success as A | HttpServerResponse.HttpServerResponse;
});

function isErrorResponse(value: unknown): value is HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.isHttpServerResponse(value);
}

export type LunaxHardwareRouteScope = "read" | "operate";

export interface LunaxHardwareRouteOptions<E, R> {
  readonly authorize?: (scope: LunaxHardwareRouteScope) => Effect.Effect<void, E, R>;
}

const handleGetStatus = Effect.fn("lunaxHardware.http.status")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const deviceId = parseUrl(request).searchParams.get("deviceId")?.trim() || undefined;
  return jsonResponse(yield* hardware.getStatus(deviceId));
});

const handleGetSerialPorts = Effect.fn("lunaxHardware.http.serialPorts")(function* () {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  return jsonResponse(yield* hardware.listSerialPorts());
});

const handleConnectSerial = Effect.fn("lunaxHardware.http.connectSerial")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeConnectSerial,
    "Expected JSON body with 'port' and optional 'baud', 'deviceId', 'autoReconnect'.",
  );
  if (isErrorResponse(body)) return body;

  return yield* hardware.connectSerial(body).pipe(
    Effect.map((status) => jsonResponse(status)),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleDisconnectSerial = Effect.fn("lunaxHardware.http.disconnectSerial")(function* () {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  return jsonResponse(yield* hardware.disconnectSerial());
});

const handleSendCommand = Effect.fn("lunaxHardware.http.command")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeSendCommand,
    "Expected JSON body with 'command' and optional 'deviceId', 'payload'.",
  );
  if (isErrorResponse(body)) return body;

  return yield* hardware.sendCommand(body).pipe(
    Effect.map((status) => jsonResponse(status)),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleEmergencyStop = Effect.fn("lunaxHardware.http.estop")(function* () {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  return jsonResponse(yield* hardware.emergencyStop());
});

const handleSetAiSync = Effect.fn("lunaxHardware.http.sync")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeSetAiSync,
    "Expected JSON body with boolean 'enabled'.",
  );
  if (isErrorResponse(body)) return body;

  return yield* hardware.setAiSync(body.enabled).pipe(
    Effect.map((status) => jsonResponse(status)),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleUpdateAllowlist = Effect.fn("lunaxHardware.http.allowlist")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeUpdateAllowlist,
    "Expected JSON body with 'allowlist' string array.",
  );
  if (isErrorResponse(body)) return body;

  return yield* hardware.updateAllowlist(body.allowlist).pipe(
    Effect.map((status) => jsonResponse(status)),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleListIr = Effect.fn("lunaxHardware.http.listIr")(function* () {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const status = yield* hardware.getStatus();
  return jsonResponse({ ok: true, commands: status.irCommands });
});

const handleSaveIr = Effect.fn("lunaxHardware.http.saveIr")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeSaveIr,
    "Expected JSON body with 'name' and optional IR fields.",
  );
  if (isErrorResponse(body)) return body;

  return yield* hardware.saveIrCommand(body).pipe(
    Effect.map((command) => jsonResponse({ ok: true, command }, 201)),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleDeleteIr = Effect.fn("lunaxHardware.http.deleteIr")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const id = extractTailParam(request, `${LUNAX_HARDWARE_ROUTE_PREFIX}/ir/`);
  if (!id) {
    return jsonError(400, "invalid_id", "Missing IR command id.");
  }
  return yield* hardware.deleteIrCommand(id).pipe(
    Effect.map((deleted) =>
      deleted
        ? jsonResponse({ ok: true, deleted: true, id })
        : jsonError(404, "not_found", `IR command not found: ${id}`),
    ),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleListRfid = Effect.fn("lunaxHardware.http.listRfid")(function* () {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const status = yield* hardware.getStatus();
  return jsonResponse({ ok: true, cards: status.rfidCards });
});

const handleSaveRfid = Effect.fn("lunaxHardware.http.saveRfid")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeSaveRfid,
    "Expected JSON body with 'uid' and optional RFID card fields.",
  );
  if (isErrorResponse(body)) return body;

  return yield* hardware.saveRfidCard(body).pipe(
    Effect.map((card) => jsonResponse({ ok: true, card }, 201)),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleDeleteRfid = Effect.fn("lunaxHardware.http.deleteRfid")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const uid = extractTailParam(request, `${LUNAX_HARDWARE_ROUTE_PREFIX}/rfid/`);
  if (!uid) {
    return jsonError(400, "invalid_uid", "Missing RFID card UID.");
  }
  return yield* hardware.deleteRfidCard(uid).pipe(
    Effect.map((deleted) =>
      deleted
        ? jsonResponse({ ok: true, deleted: true, uid })
        : jsonError(404, "not_found", `RFID card not found: ${uid}`),
    ),
    Effect.catch((err) => Effect.succeed(mapHardwareError(err))),
  );
});

const handleIngestFrame = Effect.fn("lunaxHardware.http.ingest")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const body = yield* readJsonBody(
    request,
    decodeIngestFrame,
    "Expected JSON body with 'frame' object and optional 'deviceId', 'transport'.",
  );
  if (isErrorResponse(body)) return body;

  const deviceId = body.deviceId?.trim() || "robot-1";
  const transport = body.transport ?? "wifi";
  return jsonResponse(yield* hardware.ingestFrame(deviceId, body.frame, transport));
});

const handleGetEvents = Effect.fn("lunaxHardware.http.events")(function* () {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const stream: Stream.Stream<LunaxHardwareService.HardwareSseEvent> = Stream.unwrap(
    hardware.subscribeEvents,
  );
  return eventStreamResponse(stream, encodeHardwareSseJson);
});

export const makeLunaxHardwareRoutes = <E = never, R = never>(
  options: LunaxHardwareRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const hardware = yield* LunaxHardwareService.LunaxHardwareService;
      const provideService = <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
        effect.pipe(Effect.provideService(LunaxHardwareService.LunaxHardwareService, hardware));
      const guarded =
        (scope: LunaxHardwareRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
          provideService(
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect,
          );
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add(
          "GET",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/status`,
          read(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleGetStatus)),
        ),
        HttpRouter.add(
          "GET",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/serial/ports`,
          read(handleGetSerialPorts()),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/serial/connect`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleConnectSerial)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/serial/disconnect`,
          operate(handleDisconnectSerial()),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/command`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleSendCommand)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/estop`,
          operate(handleEmergencyStop()),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/sync`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleSetAiSync)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/allowlist`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleUpdateAllowlist)),
        ),
        HttpRouter.add("GET", `${LUNAX_HARDWARE_ROUTE_PREFIX}/ir`, read(handleListIr())),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/ir`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleSaveIr)),
        ),
        HttpRouter.add(
          "DELETE",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/ir/:id`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleDeleteIr)),
        ),
        HttpRouter.add("GET", `${LUNAX_HARDWARE_ROUTE_PREFIX}/rfid`, read(handleListRfid())),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/rfid`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleSaveRfid)),
        ),
        HttpRouter.add(
          "DELETE",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/rfid/:uid`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleDeleteRfid)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_HARDWARE_ROUTE_PREFIX}/ingest`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleIngestFrame)),
        ),
        HttpRouter.add("GET", `${LUNAX_HARDWARE_ROUTE_PREFIX}/events`, read(handleGetEvents())),
      );
    }),
  );

/** @public */
export const layerLunaxHardwareRoutes = makeLunaxHardwareRoutes();
