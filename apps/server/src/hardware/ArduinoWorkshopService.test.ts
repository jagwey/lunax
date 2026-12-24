import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import type { ArduinoWorkshopEvent, ArduinoWorkshopState } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientResponse, HttpRouter } from "effect/http";

import * as ServerConfig from "../config.ts";
import { failureOf, parseMemory, parseProblem, takeLines } from "./arduinoCliOutput.ts";
import { makeArduinoWorkshopRoutes } from "./ArduinoWorkshopHttpRoutes.ts";
import * as ArduinoWorkshopService from "./ArduinoWorkshopService.ts";
import * as LunaxHardwareService from "./LunaxHardwareService.ts";

// Answers the way arduino-cli 1.6.1 does, and logs how it was called.
const FAKE_CLI = `#!/bin/sh
echo "$*" >> "$(dirname "$0")/calls.log"
for last; do :; done
case "$1 $2" in
  "version --json") echo '{"VersionString":"1.6.1"}' ;;
  "core list") echo '{"platforms":[{"id":"arduino:avr","installed_version":"1.8.8"}]}' ;;
  "board list") echo '{"detected_ports":[{"matching_boards":[{"name":"Arduino Uno","fqbn":"arduino:avr:uno"}],"port":{"address":"/dev/ttyACM0","protocol":"serial"}},{"port":{"address":"/dev/ttyUSB0"}}]}' ;;
  "core install") echo "Platform $3 installed" ;;
  "monitor -p")
    if [ "$3" = "/dev/ttyMISSING" ]; then echo "Port monitor error: command 'open' failed" >&2; exit 1; fi
    echo "temperature:21.5"
    while read -r line; do echo "heard $line"; done ;;
  "compile --no-color")
    if grep -q WAIT "$last"/*.ino; then exec sleep 60; fi
    if grep -q Servo.h "$last"/*.ino; then
      echo "$last/a.ino:1:10: fatal error: Servo.h: No such file or directory" >&2
      echo "Error during build: exit status 1" >&2; exit 1
    fi
    if grep -q pinMod\\( "$last"/*.ino; then
      echo "$last/a.ino:2:14: error: 'pinMod' was not declared in this scope" >&2
      echo "Error during build: exit status 1" >&2; exit 1
    fi
    echo "Sketch uses 1880 bytes (5%) of program storage space. Maximum is 32256 bytes."
    echo "Global variables use 184 bytes (8%) of dynamic memory, leaving 1864 bytes for local variables. Maximum is 2048 bytes." ;;
esac
`;

const UNO = "arduino:avr:uno";

const hardwareUsing = (port: string | null) =>
  Layer.mock(LunaxHardwareService.LunaxHardwareService)({
    getStatus: () =>
      Effect.succeed({
        serialActive: port === null ? [] : [{ port }],
      } as unknown as LunaxHardwareService.HardwareStatusPayload),
  });

const refusingDownloads = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response("not the real archive"))),
  ),
);

/** A workshop in its own folder, with the fake tool on its PATH unless told otherwise. */
const withWorkshop = <A, E>(
  body: (
    workshop: ArduinoWorkshopService.ArduinoWorkshopService["Service"],
    calls: Effect.Effect<ReadonlyArray<string>>,
  ) => Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
  options: { readonly tool?: boolean; readonly robotPort?: string } = {},
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = yield* fs.makeTempDirectoryScoped({ prefix: "arduino-cli-" });
    if (options.tool !== false) {
      yield* fs.writeFileString(path.join(bin, "arduino-cli"), FAKE_CLI);
      yield* fs.chmod(path.join(bin, "arduino-cli"), 0o755);
    }
    const environment = yield* HostProcess.Environment;
    const PATH = options.tool === false ? bin : `${bin}:${environment["PATH"] ?? ""}`;
    const calls = fs.readFileString(path.join(bin, "calls.log")).pipe(
      Effect.map((text) => text.trim().split("\n")),
      Effect.orElseSucceed(() => []),
    );
    return yield* Effect.gen(function* () {
      return yield* body(yield* ArduinoWorkshopService.ArduinoWorkshopService, calls);
    }).pipe(
      Effect.provide(
        ArduinoWorkshopService.layer.pipe(
          Layer.provide(hardwareUsing(options.robotPort ?? null)),
          Layer.provide(refusingDownloads),
          Layer.provide(ServerConfig.layerTest(bin, { prefix: "arduino-workshop-" })),
          Layer.provide(Layer.succeed(HostProcess.Environment, { ...environment, PATH })),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const stateWhen = (
  workshop: ArduinoWorkshopService.ArduinoWorkshopService["Service"],
  matches: (state: ArduinoWorkshopState) => boolean,
) =>
  Stream.unwrap(workshop.subscribe).pipe(
    Stream.filter((event) => event.type === "state"),
    Stream.map((event) => event.state),
    Stream.filter(matches),
    Stream.take(1),
    Stream.runCollect,
    Effect.map((states) => states[0]!),
    Effect.timeout("20 seconds"),
  );

const jobEnd = (workshop: ArduinoWorkshopService.ArduinoWorkshopService["Service"]) =>
  stateWhen(workshop, (state) => state.job !== null && state.job.status !== "running").pipe(
    Effect.map((state) => state.job!),
  );

const lineSeen = (
  workshop: ArduinoWorkshopService.ArduinoWorkshopService["Service"],
  text: string,
) =>
  Stream.unwrap(workshop.subscribe).pipe(
    Stream.flatMap((event: ArduinoWorkshopEvent) =>
      Stream.fromIterable(event.type === "state" ? [] : event.lines),
    ),
    Stream.filter((line) => line.text.includes(text)),
    Stream.take(1),
    Stream.runCollect,
    Effect.map((lines) => lines[0]!),
    Effect.timeout("20 seconds"),
  );

const sketch = (code: string, name = "blink") => ({ name, code, wiring: null });

describe("arduino-cli output", () => {
  it("reads problems, memory use and the reason a run failed", () => {
    assert.deepStrictEqual(parseProblem("/w/Bad/Bad.ino:1:14: error: 'x' was not declared"), {
      severity: "error",
      message: "'x' was not declared",
      file: "Bad.ino",
      line: 1,
    });
    assert.strictEqual(
      parseProblem(String.raw`C:\w\Bad\Bad.ino:3:1: warning: unused variable`)?.file,
      "Bad.ino",
    );
    assert.isNull(parseProblem("Error during build: exit status 1"));
    assert.deepStrictEqual(
      parseMemory(
        ". Code in flash (default, ICACHE_FLASH_ATTR), used 236036 / 1048576 bytes (22%)",
      ),
      { kind: "flash", use: { used: 236036, max: 1048576 } },
    );
    assert.deepStrictEqual(
      failureOf("Error during build: Platform 'esp32:esp32' not found: platform not installed"),
      { failure: "core-missing", missing: "esp32:esp32" },
    );
    assert.deepStrictEqual(failureOf("a.ino:1:10: fatal error: DHT.h: No such file or directory"), {
      failure: "library-missing",
      missing: "DHT sensor library",
    });
    assert.deepStrictEqual(failureOf("Failed uploading: uploading error: exit status 1"), {
      failure: "port",
      missing: null,
    });
    assert.isNull(failureOf("Error during build: exit status 1").failure);
  });

  it("splits serial text that arrives in pieces", () => {
    const first = takeLines("", "a:1\r\nb:2\r");
    assert.deepStrictEqual(first, { lines: ["a:1"], rest: "b:2\r" });
    assert.deepStrictEqual(takeLines(first.rest, "\nc"), { lines: ["b:2"], rest: "c" });
    assert.isBelow(takeLines("", "x".repeat(5_000)).rest.length, 401);
  });
});

describe("ArduinoWorkshopService", () => {
  it.live("never tells a page that the tool is missing before it has looked", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        const shown = yield* Stream.unwrap(workshop.subscribe).pipe(
          Stream.filter((event) => event.type === "state"),
          Stream.map((event) => event.state.tool.version),
          Stream.take(1),
          Stream.runCollect,
        );
        assert.deepStrictEqual(shown, ["1.6.1"]);
      }),
    ),
  );

  it.live("finds the tool, the board packages and the connected boards", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        const state = yield* workshop.refresh;
        assert.strictEqual(state.tool.version, "1.6.1");
        assert.deepStrictEqual(state.cores, [{ id: "arduino:avr", version: "1.8.8" }]);
        assert.deepStrictEqual(yield* workshop.listPorts, [
          {
            address: "/dev/ttyACM0",
            protocol: "serial",
            boardName: "Arduino Uno",
            fqbn: "arduino:avr:uno",
          },
          { address: "/dev/ttyUSB0", protocol: "serial", boardName: null, fqbn: null },
        ]);
      }),
    ),
  );

  it.live("creates, lists and saves sketches, and refuses to overwrite newer code", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const wiring = {
          parts: [{ type: "led", label: "LED", pins: [{ name: "+", to: "13", via: "220Ω" }] }],
        };
        const created = yield* workshop.createSketch({ name: "blink", code: "// one", wiring });
        assert.deepStrictEqual(created.wiring, wiring);
        assert.include(
          yield* fs.readFileString(path.join(path.dirname(created.path), "AGENTS.md")),
          "wiring.json",
        );
        assert.strictEqual(
          (yield* Effect.flip(workshop.createSketch(sketch("// two")))).code,
          "conflict",
        );

        const saved = yield* workshop.saveSketch({
          name: "blink",
          code: "// two",
          revision: created.revision,
        });
        assert.strictEqual(saved.code, "// two");
        const stale = yield* Effect.flip(
          workshop.saveSketch({ name: "blink", code: "// three", revision: created.revision }),
        );
        assert.strictEqual(stale.code, "conflict");
        assert.strictEqual((yield* workshop.readSketch("blink")).code, "// two");

        const later = 4_000_000_000;
        yield* fs.writeFileString(path.join(created.path, "wiring.json"), "{ half");
        yield* fs.utimes(path.join(created.path, "wiring.json"), later, later);
        const broken = yield* workshop.readSketch("blink");
        assert.isNull(broken.wiring);
        assert.isTrue(broken.wiringBroken);
        assert.deepStrictEqual(yield* workshop.listSketches, [
          { name: "blink", updatedAt: later * 1_000 },
        ]);
      }),
    ),
  );

  it.live("keeps the material list that agents and the page both write", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { workspaceRoot } = yield* workshop.prepareWorkspace;
        const file = path.join(workspaceRoot, "materials.json");
        assert.deepStrictEqual(yield* workshop.readMaterials, {
          materials: [],
          revision: null,
          broken: false,
        });

        const materials = [
          { name: "Uno", quantity: 1 },
          { name: "Servo", status: "buy" as const, note: "For the arm" },
        ];
        const saved = yield* workshop.saveMaterials({ materials, revision: null });
        assert.deepStrictEqual(saved.materials, materials);
        assert.include(yield* fs.readFileString(file), "For the arm");

        yield* fs.writeFileString(file, '{"materials":[{"name":"LED"}]}');
        const stale = yield* Effect.flip(
          workshop.saveMaterials({ materials: [], revision: saved.revision }),
        );
        assert.strictEqual(stale.code, "conflict");
        assert.deepStrictEqual((yield* workshop.readMaterials).materials, [{ name: "LED" }]);

        yield* fs.writeFileString(file, "{ half");
        assert.isTrue((yield* workshop.readMaterials).broken);
      }),
    ),
  );

  it.live("compiles, reports memory use, and uploads only when given a port", () =>
    withWorkshop((workshop, calls) =>
      Effect.gen(function* () {
        yield* workshop.createSketch(sketch("void loop() {}"));
        yield* workshop.run({ sketch: "blink", fqbn: UNO, port: null });
        const compiled = yield* jobEnd(workshop);
        assert.strictEqual(compiled.status, "succeeded");
        assert.deepStrictEqual(compiled.flash, { used: 1880, max: 32256 });
        assert.deepStrictEqual(compiled.ram, { used: 184, max: 2048 });
        assert.isFalse((yield* calls).some((call) => call.includes("--upload")));

        yield* workshop.run({ sketch: "blink", fqbn: UNO, port: "/dev/ttyACM0" });
        yield* stateWhen(
          workshop,
          (state) => state.job?.kind === "upload" && state.job.status === "succeeded",
        );
        assert.isTrue((yield* calls).some((call) => call.includes("--upload -p /dev/ttyACM0")));
      }),
    ),
  );

  it.live("says what is wrong when a sketch does not compile", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        yield* workshop.createSketch(sketch("\nvoid setup() { pinMod(1, 1); }"));
        yield* workshop.run({ sketch: "blink", fqbn: UNO, port: null });
        const failed = yield* jobEnd(workshop);
        assert.strictEqual(failed.status, "failed");
        assert.deepStrictEqual(
          failed.problems.map((problem) => [problem.line, problem.message]),
          [[2, "'pinMod' was not declared in this scope"]],
        );

        yield* workshop.createSketch(sketch("#include <Servo.h>", "arm"));
        yield* workshop.run({ sketch: "arm", fqbn: UNO, port: null });
        const missing = yield* stateWhen(
          workshop,
          (state) => state.job?.target === "arm" && state.job.status === "failed",
        );
        assert.strictEqual(missing.job?.failure, "library-missing");
        assert.strictEqual(missing.job?.missing, "Servo");
      }),
    ),
  );

  it.live("runs one job at a time and can cancel it", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        yield* workshop.createSketch(sketch("// WAIT"));
        yield* workshop.run({ sketch: "blink", fqbn: UNO, port: null });
        const second = yield* Effect.flip(workshop.installCore("esp32:esp32"));
        assert.strictEqual(second.code, "busy");
        assert.strictEqual((yield* workshop.cancelJob).job?.status, "cancelled");
        yield* workshop.installCore("esp32:esp32");
        assert.strictEqual((yield* jobEnd(workshop)).status, "succeeded");
      }),
    ),
  );

  it.live("talks to the board and gives the port up for an upload", () =>
    withWorkshop((workshop, calls) =>
      Effect.gen(function* () {
        yield* workshop.createSketch(sketch("void loop() {}"));
        yield* workshop.openMonitor({ port: "/dev/ttyACM0", baud: 9600 });
        assert.strictEqual((yield* lineSeen(workshop, "temperature:21.5")).source, "board");
        yield* workshop.send("on");
        yield* lineSeen(workshop, "heard on");

        yield* workshop.run({ sketch: "blink", fqbn: UNO, port: "/dev/ttyACM0" });
        yield* jobEnd(workshop);
        yield* stateWhen(workshop, (state) => state.monitor?.status === "open");
        yield* workshop.send("again");
        yield* lineSeen(workshop, "heard again");
        const order = (yield* calls).map((call) => call.split(" ")[0]);
        assert.deepStrictEqual(order.slice(order.indexOf("monitor")), [
          "monitor",
          "compile",
          "monitor",
        ]);
        assert.isNull((yield* workshop.closeMonitor).monitor);
        assert.strictEqual((yield* Effect.flip(workshop.send("late"))).code, "not_found");
      }),
    ),
  );

  it.live("explains a port it cannot open", () =>
    withWorkshop(
      (workshop) =>
        Effect.gen(function* () {
          yield* workshop.openMonitor({ port: "/dev/ttyMISSING", baud: 9600 });
          yield* stateWhen(workshop, (state) => state.monitor?.status === "failed");
          assert.strictEqual((yield* lineSeen(workshop, "Port monitor error")).source, "error");
          const taken = yield* Effect.flip(
            workshop.openMonitor({ port: "/dev/ttyROBOT", baud: 9600 }),
          );
          assert.strictEqual(taken.code, "port_in_use");
        }),
      { robotPort: "/dev/ttyROBOT" },
    ),
  );

  it.live("installs nothing when the download does not match its checksum", () =>
    withWorkshop(
      (workshop) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const missing = yield* Effect.flip(workshop.listPorts);
          assert.strictEqual(missing.code, "tool_missing");
          const { workspaceRoot } = yield* workshop.installTool;
          assert.strictEqual((yield* jobEnd(workshop)).status, "failed");
          yield* lineSeen(workshop, "checksum");
          assert.isNull((yield* workshop.refresh).tool.path);
          const tools = path.join(workspaceRoot, "..", "..", "tools", "arduino-cli");
          assert.deepStrictEqual(yield* fs.readDirectory(tools), []);
        }),
      { tool: false },
    ),
  );
});

describe("Arduino workshop routes", () => {
  it.live("checks names, bodies and permission before touching anything", () =>
    withWorkshop((workshop) =>
      Effect.gen(function* () {
        const scopes: Array<string> = [];
        const { handler, dispose } = HttpRouter.toWebHandler(
          makeArduinoWorkshopRoutes({
            authorize: (scope) => Effect.sync(() => void scopes.push(scope)),
          }).pipe(
            Layer.provide(Layer.succeed(ArduinoWorkshopService.ArduinoWorkshopService, workshop)),
          ),
        );
        yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));
        const call = (method: string, path: string, body?: unknown) =>
          Effect.promise(async () => {
            const response = await handler(
              new Request(`http://localhost/api/lunax/arduino${path}`, {
                method,
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
              }),
            );
            return { status: response.status, body: (await response.json()) as { error?: string } };
          });

        const created = yield* call("POST", "/sketches", sketch("// one"));
        assert.strictEqual(created.status, 200);
        assert.strictEqual((yield* call("GET", "/sketches/blink")).status, 200);
        assert.strictEqual((yield* call("GET", "/sketches/none")).status, 404);
        assert.strictEqual((yield* call("GET", "/sketches/..%2F..%2Fetc")).status, 400);
        for (const body of [
          { sketch: "../x", fqbn: UNO, port: null },
          { sketch: "blink", fqbn: "--build-path", port: null },
          { sketch: "blink", fqbn: UNO, port: "--config-file" },
        ])
          assert.strictEqual((yield* call("POST", "/run", body)).body.error, "invalid_input");
        assert.deepStrictEqual(scopes.slice(0, 2), ["operate", "read"]);
        assert.strictEqual((yield* call("GET", "/materials")).status, 200);
        const unnamed = { materials: [{ name: " " }], revision: null };
        assert.strictEqual((yield* call("PUT", "/materials", unnamed)).status, 400);
      }).pipe(Effect.scoped),
    ),
  );
});
