// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for hardware persistence verification.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { HttpRouter } from "effect/http";

import { makeLunaxHardwareRoutes } from "./LunaxHardwareHttpRoutes.ts";
import {
  LED_SAFE_BRIGHTNESS_CAP,
  LunaxHardwareService,
  clampLedBrightness,
  clampServoAngle,
  layerWithOptions,
  normalizeRfidUid,
  type HardwareStatusPayload,
  type SerialBridgeBackend,
  type SerialPortInfo,
} from "./LunaxHardwareService.ts";

const makeTempDir = () =>
  NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-hardware-test-"));

const cleanupDir = (dir: string) => {
  try {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore Windows transient cleanup errors.
  }
};

function makeFakeSerialBackend() {
  const sentFrames: Array<Record<string, unknown>> = [];
  let estopCount = 0;
  let connectedPort: string | null = null;
  const ports: ReadonlyArray<SerialPortInfo> = [
    {
      port: "COM7",
      description: "USB JTAG/serial debug unit (ESP32-S3)",
      chip: "ESP32-S3 Native USB",
      vid: 0x303a,
      pid: 0x1001,
      espLikely: true,
    },
  ];

  const backend: SerialBridgeBackend = {
    listPorts: () => Effect.succeed(ports),
    isAvailable: () => Effect.succeed(true),
    startSession: (input) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          connectedPort = input.port;
          return {
            sendFrame: (frame) =>
              Effect.sync(() => {
                sentFrames.push(frame);
              }),
            estop: () =>
              Effect.sync(() => {
                estopCount += 1;
              }),
            stop: Effect.sync(() => {
              connectedPort = null;
            }),
          };
        }),
        () =>
          Effect.sync(() => {
            connectedPort = null;
          }),
      ),
  };

  return {
    backend,
    sentFrames,
    getEstopCount: () => estopCount,
    getConnectedPort: () => connectedPort,
  };
}

describe("LunaxHardwareService helpers", () => {
  it("normalizes valid RFID UIDs and rejects invalid ones", () => {
    assert.strictEqual(normalizeRfidUid("04 a1 b2 c3"), "04:A1:B2:C3");
    assert.strictEqual(normalizeRfidUid("04-a1-b2-c3"), "04:A1:B2:C3");
    assert.strictEqual(normalizeRfidUid("abc"), "");
    assert.strictEqual(normalizeRfidUid("12"), "");
  });

  it("enforces LED safety brightness cap and servo range clamping", () => {
    assert.strictEqual(clampLedBrightness(255), LED_SAFE_BRIGHTNESS_CAP);
    assert.strictEqual(clampLedBrightness(220), 220);
    assert.strictEqual(clampLedBrightness(-10), 0);
    assert.strictEqual(clampLedBrightness("nope", 120), 120);

    assert.strictEqual(clampServoAngle(250, 20, 160), 160);
    assert.strictEqual(clampServoAngle(5, 20, 160), 20);
    assert.strictEqual(clampServoAngle(100, 20, 160), 100);
  });
});

describe("LunaxHardwareService & HttpRoutes", () => {
  it.effect(
    "starts with honest null telemetry offline, enforces LED/E-STOP safety, and persists IR/RFID",
    () =>
      Effect.gen(function* () {
        const dir = makeTempDir();
        const fake = makeFakeSerialBackend();
        const serviceLayer = layerWithOptions({
          baseDir: dir,
          serialBackend: fake.backend,
        }).pipe(Layer.provide(NodeServices.layer));

        try {
          yield* Effect.gen(function* () {
            const hw = yield* LunaxHardwareService;

            const initial = yield* hw.getStatus();
            assert.isFalse(initial.telemetry.connected);
            assert.isNull(initial.telemetry.touch);
            assert.isNull(initial.telemetry.distanceMm);
            assert.isNull(initial.telemetry.motion);
            assert.isNull(initial.telemetry.rfidUid);
            assert.isNull(initial.telemetry.chip.model);
            assert.isNull(initial.telemetry.chip.freeHeapKb);

            yield* hw.connectSerial({ port: "COM7", baud: 115200, deviceId: "robot-1" });
            assert.strictEqual(fake.getConnectedPort(), "COM7");

            const ledStatus = yield* hw.sendCommand({
              command: "led",
              payload: { mode: "breathe", color: "#dc143c", brightness: 255 },
            });
            assert.strictEqual(ledStatus.telemetry.led.brightness, LED_SAFE_BRIGHTNESS_CAP);
            assert.deepStrictEqual(fake.sentFrames.at(-1), {
              v: 1,
              type: "led",
              mode: "breathe",
              color: "#dc143c",
              brightness: LED_SAFE_BRIGHTNESS_CAP,
            });

            yield* hw.sendCommand({ command: "relay", payload: { state: true } });
            yield* hw.sendCommand({ command: "servo", payload: { pan: 145, tilt: 45, speed: 70 } });

            const savedCard = yield* hw.saveRfidCard({
              uid: "04-a1-b2-c3",
              name: "Master Key",
              authorized: true,
              actionExpression: "happy",
              actionLedMode: "crimson_moon",
              actionKind: "routine",
              actionPayload: "morning-briefing",
            });
            assert.strictEqual(savedCard.uid, "04:A1:B2:C3");
            assert.strictEqual(savedCard.actionKind, "routine");
            assert.strictEqual(savedCard.actionPayload, "morning-briefing");

            const afterRfid = yield* hw.ingestFrame(
              "robot-1",
              {
                rfid_uid: "04a1b2c3",
                chip_model: "ESP32-S3-WROOM-1",
                free_heap_kb: 192,
                distance_mm: 340,
                touch: true,
              },
              "serial",
            );
            assert.isTrue(afterRfid.telemetry.connected);
            assert.strictEqual(afterRfid.telemetry.rfidUid, "04:A1:B2:C3");
            assert.strictEqual(afterRfid.telemetry.expression, "happy");
            assert.strictEqual(afterRfid.telemetry.led.mode, "crimson_moon");
            assert.strictEqual(afterRfid.telemetry.distanceMm, 340);
            assert.isTrue(afterRfid.telemetry.touch);
            assert.strictEqual(afterRfid.telemetry.chip.model, "ESP32-S3-WROOM-1");

            const afterEstop = yield* hw.emergencyStop();
            assert.strictEqual(fake.getEstopCount(), 1);
            assert.isFalse(afterEstop.telemetry.relay);
            assert.strictEqual(afterEstop.telemetry.expression, "error");
            assert.strictEqual(afterEstop.telemetry.led.mode, "error");
            assert.strictEqual(afterEstop.telemetry.servo.pan, 90);
            assert.strictEqual(afterEstop.telemetry.servo.tilt, 90);
            assert.isTrue(afterEstop.telemetry.servo.stopped);

            const irSaved = yield* hw.saveIrCommand({
              name: "TV Power",
              protocol: "NEC",
              address: "0x04",
              command: "0x08",
              bits: 32,
            });
            assert.strictEqual(irSaved.name, "TV Power");
            yield* hw.disconnectSerial();
          }).pipe(Effect.provide(serviceLayer));

          // Verify IR + RFID persistence across restart
          const reloadedLayer = layerWithOptions({
            baseDir: dir,
            serialBackend: fake.backend,
          }).pipe(Layer.provide(NodeServices.layer));

          yield* Effect.gen(function* () {
            const hw = yield* LunaxHardwareService;
            const reloaded = yield* hw.getStatus();
            assert.strictEqual(reloaded.irCommands.length, 1);
            assert.strictEqual(reloaded.irCommands[0]?.name, "TV Power");
            assert.strictEqual(reloaded.rfidCards.length, 1);
            assert.strictEqual(reloaded.rfidCards[0]?.uid, "04:A1:B2:C3");
            assert.strictEqual(reloaded.rfidCards[0]?.actionKind, "routine");
            assert.strictEqual(reloaded.rfidCards[0]?.actionPayload, "morning-briefing");
          }).pipe(Effect.provide(reloadedLayer));
        } finally {
          cleanupDir(dir);
        }
      }),
  );

  it.effect(
    "publishes touch_rising_edge, rfid_tapped, and motion_changed events via subscribeEvents",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dir = makeTempDir();
          const fake = makeFakeSerialBackend();
          const serviceLayer = layerWithOptions({
            baseDir: dir,
            serialBackend: fake.backend,
          }).pipe(Layer.provide(NodeServices.layer));

          try {
            yield* Effect.gen(function* () {
              const hw = yield* LunaxHardwareService;
              const events = yield* hw.subscribeEvents;

              yield* hw.saveRfidCard({
                uid: "04:B1:C2:D3",
                name: "Lock Card",
                authorized: true,
                actionKind: "lock_pc",
              });

              // First frame with touch=true, motion=true, and rfid_uid emits all 3 events.
              yield* hw.ingestFrame("robot-1", {
                touch: true,
                motion: true,
                rfid_uid: "04b1c2d3",
              });

              // Second frame with touch=true (held) and motion=true (unchanged) must NOT re-emit rising edge or motion_changed.
              yield* hw.ingestFrame("robot-1", {
                touch: true,
                motion: true,
              });

              // Third frame with touch=false, motion=false emits motion_changed(false).
              yield* hw.ingestFrame("robot-1", {
                touch: false,
                motion: false,
              });

              const collected = Array.from(yield* events.pipe(Stream.take(4), Stream.runCollect));
              assert.deepStrictEqual(
                collected.map((e) => e.type),
                ["touch_rising_edge", "motion_changed", "rfid_tapped", "motion_changed"],
              );
              const rfidEvent = collected.find((e) => e.type === "rfid_tapped");
              assert.isDefined(rfidEvent);
              if (rfidEvent?.type === "rfid_tapped") {
                assert.strictEqual(rfidEvent.uid, "04:B1:C2:D3");
                assert.isTrue(rfidEvent.authorized);
                assert.strictEqual(rfidEvent.card?.actionKind, "lock_pc");
              }
            }).pipe(Effect.provide(serviceLayer));
          } finally {
            cleanupDir(dir);
          }
        }),
      ),
  );

  it.effect("serves full /api/lunax/hardware HTTP lifecycle cleanly", () =>
    Effect.gen(function* () {
      const dir = makeTempDir();
      const fake = makeFakeSerialBackend();
      const appLayer = makeLunaxHardwareRoutes().pipe(
        Layer.provide(
          layerWithOptions({
            baseDir: dir,
            serialBackend: fake.backend,
          }).pipe(Layer.provide(NodeServices.layer)),
        ),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });

      try {
        const statusRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/hardware/status")),
        );
        assert.strictEqual(statusRes.status, 200);
        const statusJson = (yield* Effect.promise(() => statusRes.json())) as HardwareStatusPayload;
        assert.isTrue(statusJson.ok);
        assert.isTrue(statusJson.bridgeAvailable);
        assert.isAtLeast(statusJson.devices.length, 4);
        assert.isFalse(statusJson.devices.find((d) => d.id === "robot-1")?.simulation ?? true);
        assert.isTrue(statusJson.devices.find((d) => d.id === "mock-robot")?.simulation ?? false);

        const portsRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/hardware/serial/ports")),
        );
        assert.strictEqual(portsRes.status, 200);
        const portsJson = (yield* Effect.promise(() => portsRes.json())) as {
          ports: ReadonlyArray<SerialPortInfo>;
        };
        assert.strictEqual(portsJson.ports[0]?.port, "COM7");

        const connectRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/serial/connect", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ port: "COM7", baud: 115200 }),
            }),
          ),
        );
        assert.strictEqual(connectRes.status, 200);

        const simCmdRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/command", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                deviceId: "mock-robot",
                command: "expression",
                payload: { value: "speaking" },
              }),
            }),
          ),
        );
        assert.strictEqual(simCmdRes.status, 200);

        const irPostRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/ir", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: "AC Toggle", protocol: "NEC", command: "0x1A" }),
            }),
          ),
        );
        assert.strictEqual(irPostRes.status, 201);
        const irPostJson = (yield* Effect.promise(() => irPostRes.json())) as {
          command: { id: string };
        };

        const irDelRes = yield* Effect.promise(() =>
          handler(
            new Request(`http://localhost/api/lunax/hardware/ir/${irPostJson.command.id}`, {
              method: "DELETE",
            }),
          ),
        );
        assert.strictEqual(irDelRes.status, 200);

        const irDelMissingRes = yield* Effect.promise(() =>
          handler(
            new Request(`http://localhost/api/lunax/hardware/ir/${irPostJson.command.id}`, {
              method: "DELETE",
            }),
          ),
        );
        assert.strictEqual(irDelMissingRes.status, 404);

        const rfidPostRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/rfid", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ uid: "04 a1 b2 c3", name: "Desk Card" }),
            }),
          ),
        );
        assert.strictEqual(rfidPostRes.status, 201);

        const rfidDelRes = yield* Effect.promise(() =>
          handler(
            new Request(
              `http://localhost/api/lunax/hardware/rfid/${encodeURIComponent("04:A1:B2:C3")}`,
              { method: "DELETE" },
            ),
          ),
        );
        assert.strictEqual(rfidDelRes.status, 200);

        const syncRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/sync", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: false }),
            }),
          ),
        );
        assert.strictEqual(syncRes.status, 200);
        const syncJson = (yield* Effect.promise(() => syncRes.json())) as HardwareStatusPayload;
        assert.isFalse(syncJson.aiSync);

        const allowRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/allowlist", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ allowlist: ["robot-1", "custom-node-2"] }),
            }),
          ),
        );
        assert.strictEqual(allowRes.status, 200);
        const allowJson = (yield* Effect.promise(() => allowRes.json())) as HardwareStatusPayload;
        assert.deepStrictEqual(allowJson.allowlist, ["robot-1", "custom-node-2"]);

        const estopRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/hardware/estop", { method: "POST" })),
        );
        assert.strictEqual(estopRes.status, 200);

        const discRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/hardware/serial/disconnect", {
              method: "POST",
            }),
          ),
        );
        assert.strictEqual(discRes.status, 200);
      } finally {
        yield* Effect.promise(() => dispose());
        cleanupDir(dir);
      }
    }),
  );
});
