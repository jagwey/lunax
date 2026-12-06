import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import {
  LunaxEventBus,
  layerFromConfig,
  parseSensordEventLine,
  type LunaxSystemEvent,
} from "./LunaxEventBus.ts";

describe("LunaxEventBus", () => {
  it("parses sensord NDJSON lines and ignores sensor_ready or malformed input", () => {
    const ready = parseSensordEventLine(
      JSON.stringify({
        type: "sensor_ready",
        timestampMs: 1700000000000,
        intervalMs: 1000,
        once: false,
      }),
    );
    assert.isTrue(Option.isNone(ready));

    const win = parseSensordEventLine(
      JSON.stringify({
        type: "window_focused",
        timestampMs: 1700000001000,
        hwnd: 42,
        processName: "Code",
        title: "lunax-dev",
      }),
    );
    assert.isTrue(Option.isSome(win));
    if (Option.isSome(win) && win.value.type === "window_focused") {
      assert.equal(win.value.hwnd, 42);
      assert.equal(win.value.processName, "Code");
      assert.equal(win.value.source, "sensord");
    }

    const idle = parseSensordEventLine(
      JSON.stringify({
        type: "idle_changed",
        timestampMs: 1700000062000,
        idleSeconds: 62,
        state: "idle",
        thresholdSeconds: 60,
      }),
    );
    assert.isTrue(Option.isSome(idle));
    if (Option.isSome(idle) && idle.value.type === "idle_changed") {
      assert.equal(idle.value.state, "idle");
      assert.equal(idle.value.thresholdSeconds, 60);
    }

    assert.isTrue(Option.isNone(parseSensordEventLine("not json")));
    assert.isTrue(Option.isNone(parseSensordEventLine("")));
  });

  it.effect("publishes typed events to PubSub stream and maintains bounded rolling history", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const bus = yield* LunaxEventBus;

        const subscriberFiber = yield* bus.stream.pipe(
          Stream.take(2),
          Stream.runCollect,
          Effect.forkScoped,
        );
        // Yield once so PubSub subscription is active before publishing.
        yield* Effect.yieldNow;

        yield* bus.publish({
          type: "rfid_tapped",
          uid: "04:AA:BB:CC",
          label: "Osman badge",
        });
        yield* bus.publish({
          type: "presence_changed",
          present: true,
          state: "arrived",
          confidence: 0.94,
        });
        yield* bus.publish({
          type: "approval_decided",
          approvalId: "appr_1",
          routineId: "routine_1",
          decision: "approved",
          note: "Go ahead",
        });

        const received = yield* Fiber.join(subscriberFiber);
        assert.equal(received.length, 2);
        assert.equal(received[0]?.type, "rfid_tapped");
        assert.equal(received[1]?.type, "presence_changed");

        // History limit = 2 keeps the two most recent events newest-first.
        const recent = yield* bus.listRecent(10);
        assert.equal(recent.length, 2);
        assert.equal(recent[0]?.type, "approval_decided");
        assert.equal(recent[1]?.type, "presence_changed");

        // Without ChildProcessSpawner in test environment, startSensordWatcher no-ops gracefully.
        const started = yield* bus.startSensordWatcher();
        assert.isFalse(started);
      }).pipe(Effect.provide(layerFromConfig({ historyLimit: 2 }))),
    ),
  );

  it.effect("ingests NDJSON sensor lines from ChildProcessSpawner via startSensordWatcher", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const bus = yield* LunaxEventBus;
        const collectFiber = yield* bus.stream.pipe(
          Stream.take(2),
          Stream.runCollect,
          Effect.forkScoped,
        );
        yield* Effect.yieldNow;

        const started = yield* bus.startSensordWatcher({
          binaryPath: "/mock/lunax-os",
          once: true,
        });
        assert.isTrue(started);

        const events: ReadonlyArray<LunaxSystemEvent> = yield* Fiber.join(collectFiber);
        assert.equal(events.length, 2);
        assert.equal(events[0]?.type, "window_focused");
        assert.equal(events[1]?.type, "power_changed");

        const recent = yield* bus.listRecent(5);
        assert.equal(recent.length, 2);
        assert.equal(recent[0]?.type, "power_changed");
      }).pipe(
        Effect.provide(layerFromConfig()),
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          ChildProcessSpawner.make(() =>
            Effect.succeed({
              pid: ChildProcessSpawner.ProcessId(12345),
              stdout: Stream.fromIterable([
                new TextEncoder().encode(
                  `${[
                    JSON.stringify({
                      type: "sensor_ready",
                      timestampMs: 1700000000000,
                      intervalMs: 1000,
                      once: true,
                    }),
                    JSON.stringify({
                      type: "window_focused",
                      timestampMs: 1700000001000,
                      hwnd: 999,
                      processName: "chrome",
                      title: "Lunax Dashboard",
                    }),
                    JSON.stringify({
                      type: "power_changed",
                      timestampMs: 1700000002000,
                      hasBattery: true,
                      acPowerConnected: false,
                      chargePercent: 54,
                      status: "discharging",
                    }),
                  ].join("\n")}\n`,
                ),
              ]),
              stderr: Stream.empty,
              all: Stream.empty,
              stdin: undefined as never,
              exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
              isRunning: Effect.succeed(false),
              kill: () => Effect.void,
              getInputFd: () => undefined as never,
              getOutputFd: () => Stream.empty,
              unref: Effect.void,
            } as unknown as ChildProcessSpawner.ChildProcessHandle),
          ),
        ),
      ),
    ),
  );
});
