import {
  ArduinoErrorCode,
  type ArduinoMaterials,
  ArduinoMaterialsFile,
  type ArduinoSaveMaterialsBody,
  ArduinoWiring,
  type ArduinoCreateSketchBody,
  type ArduinoJob,
  type ArduinoLine,
  type ArduinoMonitor,
  type ArduinoMonitorBody,
  type ArduinoPort,
  type ArduinoRunBody,
  type ArduinoSketch,
  type ArduinoSketchFile,
  type ArduinoWorkshopEvent,
  type ArduinoWorkshopState,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { cliArchiveTarCommand } from "@t3tools/shared/cliRelease";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import { resolveCommandPath } from "@t3tools/shared/shell";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Hashes a download as it streams past.
import * as NodeCrypto from "node:crypto";

import * as ServerConfig from "../config.ts";
import {
  failureOf,
  parseCores,
  parseMemory,
  parsePorts,
  parseProblem,
  parseVersion,
  takeLines,
} from "./arduinoCliOutput.ts";
import { ARDUINO_CLI_VERSION, arduinoCliAsset, EXTRA_CORE_INDEXES } from "./arduinoCliRelease.ts";
import { ARDUINO_WORKSHOP_GUIDE } from "./arduinoWorkshopGuide.ts";
import * as LunaxHardwareService from "./LunaxHardwareService.ts";

const LINES_KEPT = 1_000;
/** A board can print faster than any screen can show; the rest of a burst is dropped. */
const LINES_PER_BATCH = 200;
const PROBLEMS_KEPT = 50;
const OUTPUT_KEPT = 200_000;
const DOWNLOAD_LIMIT = 100 * 1024 * 1024;
/** After an upload, boards with their own USB vanish for a moment before the port is back. */
const REOPEN_ATTEMPTS = 8;

export class ArduinoWorkshopError extends Schema.TaggedError<ArduinoWorkshopError>()(
  "ArduinoWorkshopError",
  {
    code: ArduinoErrorCode,
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

const isArduinoWorkshopError = Schema.is(ArduinoWorkshopError);

const workshopError = (code: ArduinoErrorCode, detail: string, cause?: unknown) =>
  new ArduinoWorkshopError({ code, detail, ...(cause === undefined ? {} : { cause }) });

const encodeWiring = Schema.encodeEffect(fromJsonStringPretty(ArduinoWiring));
const decodeWiring = Schema.decodeUnknownOption(Schema.fromJsonString(ArduinoWiring));

const encodeMaterials = Schema.encodeEffect(fromJsonStringPretty(ArduinoMaterialsFile));
const decodeMaterials = Schema.decodeUnknownOption(Schema.fromJsonString(ArduinoMaterialsFile));

const revisionOf = (code: string) =>
  NodeCrypto.createHash("sha256").update(code).digest("hex").slice(0, 16);

export class ArduinoWorkshopService extends Context.Service<
  ArduinoWorkshopService,
  {
    /** Looks again for the tool and the installed board packages. */
    readonly refresh: Effect.Effect<ArduinoWorkshopState>;
    /** Makes the workshop folder and the guide agents read there. */
    readonly prepareWorkspace: Effect.Effect<ArduinoWorkshopState, ArduinoWorkshopError>;
    readonly listPorts: Effect.Effect<ReadonlyArray<ArduinoPort>, ArduinoWorkshopError>;
    readonly listSketches: Effect.Effect<ReadonlyArray<ArduinoSketch>>;
    readonly readSketch: (name: string) => Effect.Effect<ArduinoSketchFile, ArduinoWorkshopError>;
    readonly createSketch: (
      input: ArduinoCreateSketchBody,
    ) => Effect.Effect<ArduinoSketchFile, ArduinoWorkshopError>;
    readonly saveSketch: (input: {
      readonly name: string;
      readonly code: string;
      readonly revision: string;
    }) => Effect.Effect<ArduinoSketchFile, ArduinoWorkshopError>;
    /** The parts the user owns or has to buy. Agents keep the same file. */
    readonly readMaterials: Effect.Effect<ArduinoMaterials>;
    readonly saveMaterials: (
      input: ArduinoSaveMaterialsBody,
    ) => Effect.Effect<ArduinoMaterials, ArduinoWorkshopError>;
    readonly installTool: Effect.Effect<ArduinoWorkshopState, ArduinoWorkshopError>;
    readonly installCore: (
      core: string,
    ) => Effect.Effect<ArduinoWorkshopState, ArduinoWorkshopError>;
    readonly installLibrary: (
      library: string,
    ) => Effect.Effect<ArduinoWorkshopState, ArduinoWorkshopError>;
    readonly run: (
      input: ArduinoRunBody,
    ) => Effect.Effect<ArduinoWorkshopState, ArduinoWorkshopError>;
    readonly cancelJob: Effect.Effect<ArduinoWorkshopState>;
    readonly openMonitor: (
      input: ArduinoMonitorBody,
    ) => Effect.Effect<ArduinoWorkshopState, ArduinoWorkshopError>;
    readonly closeMonitor: Effect.Effect<ArduinoWorkshopState>;
    readonly send: (text: string) => Effect.Effect<void, ArduinoWorkshopError>;
    readonly subscribe: Effect.Effect<Stream.Stream<ArduinoWorkshopEvent>, never, Scope.Scope>;
  }
>()("t3/hardware/ArduinoWorkshopService") {}

interface OpenMonitor {
  readonly input: ArduinoMonitorBody;
  readonly fiber: Fiber.Fiber<void>;
  readonly stdin: Queue.Queue<string>;
}

const make = Effect.fn("arduinoWorkshop.make")(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const http = yield* HttpClient.HttpClient;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const platform = yield* HostProcess.Platform;
  const architecture = yield* HostProcess.Architecture;
  const environment = yield* HostProcess.Environment;
  const serviceScope = yield* Effect.scope;

  const workspaceRoot = path.join(config.baseDir, "projects", "arduino-workshop");
  const toolDirectory = path.join(config.baseDir, "tools", "arduino-cli");
  const asset = arduinoCliAsset(platform, architecture);
  const managedTool =
    asset === null ? null : path.join(toolDirectory, ARDUINO_CLI_VERSION, asset.executable);

  const state = yield* SubscriptionRef.make<ArduinoWorkshopState>({
    workspaceRoot,
    tool: { path: null, version: null, installable: asset !== null },
    cores: [],
    job: null,
    monitor: null,
  });
  const lineEvents = yield* PubSub.sliding<ReadonlyArray<ArduinoLine>>(64);
  const history = yield* Ref.make<{
    readonly next: number;
    readonly lines: ReadonlyArray<ArduinoLine>;
  }>({ next: 1, lines: [] });
  const jobFiber = yield* Ref.make<Fiber.Fiber<void> | null>(null);
  const openMonitorRef = yield* Ref.make<OpenMonitor | null>(null);

  const print = Effect.fnUntraced(function* (
    source: ArduinoLine["source"],
    texts: ReadonlyArray<string>,
  ) {
    if (texts.length === 0) return;
    const added = yield* Ref.modify(history, (current) => {
      const lines = texts.map((text, index) => ({ seq: current.next + index, source, text }));
      return [
        lines,
        {
          next: current.next + lines.length,
          lines: [...current.lines, ...lines].slice(-LINES_KEPT),
        },
      ];
    });
    yield* PubSub.publish(lineEvents, added);
  });

  const updateJob = (id: number, change: (job: ArduinoJob) => ArduinoJob) =>
    SubscriptionRef.update(state, (current) =>
      current.job?.id === id ? { ...current, job: change(current.job) } : current,
    );

  /** Runs the tool to its end and hands back what it printed. */
  const capture = (tool: string, args: ReadonlyArray<string>) =>
    spawner
      .string(ChildProcess.make(tool, [...args], { forceKillAfter: "1 second" }))
      .pipe(Effect.timeout("30 seconds"));

  /** Runs the tool with its output on the console. */
  const runTool = Effect.fnUntraced(function* (
    tool: string,
    args: ReadonlyArray<string>,
    onLine: (line: string) => Effect.Effect<void> = () => Effect.void,
  ) {
    const child = yield* spawner
      .spawn(ChildProcess.make(tool, [...args], { forceKillAfter: "2 seconds" }))
      .pipe(
        Effect.mapError((cause) => workshopError("failed", "Could not start arduino-cli.", cause)),
      );
    const output = yield* Ref.make("");
    const pending = yield* Ref.make("");
    const consume = Effect.fnUntraced(function* (lines: ReadonlyArray<string>) {
      const shown = lines.map((line) => line.trimEnd()).filter((line) => line !== "");
      yield* print("tool", shown.slice(-LINES_PER_BATCH));
      yield* Effect.forEach(shown, onLine, { discard: true });
      yield* Ref.update(output, (text) => `${text}${shown.join("\n")}\n`.slice(-OUTPUT_KEPT));
    });
    yield* child.all.pipe(
      Stream.decodeText(),
      Stream.runForEach((chunk) =>
        Effect.gen(function* () {
          const { lines, rest } = takeLines(yield* Ref.get(pending), chunk);
          yield* Ref.set(pending, rest);
          yield* consume(lines);
        }),
      ),
      Effect.mapError((cause) => workshopError("failed", "Lost arduino-cli's output.", cause)),
    );
    yield* consume([yield* Ref.get(pending)]);
    const code = yield* child.exitCode.pipe(
      Effect.mapError((cause) => workshopError("failed", "arduino-cli did not finish.", cause)),
    );
    return { succeeded: Number(code) === 0, output: yield* Ref.get(output) };
  }, Effect.scoped);

  const findTool = Effect.gen(function* () {
    const onPath = yield* resolveCommandPath("arduino-cli", { env: environment }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
    );
    for (const candidate of [onPath, managedTool]) {
      if (candidate === null) continue;
      if (!(yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false)))) continue;
      const version = yield* capture(candidate, ["version", "--json"]).pipe(
        Effect.map(parseVersion),
        Effect.orElseSucceed(() => null),
      );
      // Before 1.0 the tool answered in another shape.
      if (version !== null && !version.startsWith("0.")) return { path: candidate, version };
    }
    return { path: null, version: null };
  });

  const refreshCores = Effect.gen(function* () {
    const tool = (yield* SubscriptionRef.get(state)).tool.path;
    const cores =
      tool === null
        ? []
        : yield* capture(tool, ["core", "list", "--json"]).pipe(
            Effect.map(parseCores),
            Effect.orElseSucceed(() => []),
          );
    yield* SubscriptionRef.update(state, (current) => ({ ...current, cores }));
  });

  const refresh = Effect.gen(function* () {
    const tool = yield* findTool;
    yield* SubscriptionRef.update(state, (current) => ({
      ...current,
      tool: { ...tool, installable: asset !== null },
    }));
    yield* refreshCores;
    return yield* SubscriptionRef.get(state);
  }).pipe(Effect.withSpan("arduinoWorkshop.refresh"));

  const requireTool = Effect.gen(function* () {
    const known = (yield* SubscriptionRef.get(state)).tool.path;
    const tool = known ?? (yield* refresh).tool.path;
    return tool === null
      ? yield* workshopError("tool_missing", "arduino-cli is not installed on this computer.")
      : tool;
  });

  /** One job at a time: two of them would fight over the board and the build folder. */
  const startJob = Effect.fnUntraced(function* (
    kind: ArduinoJob["kind"],
    target: string,
    work: (
      id: number,
    ) => Effect.Effect<
      { readonly succeeded: boolean; readonly output: string },
      ArduinoWorkshopError
    >,
  ) {
    const id = yield* SubscriptionRef.modify(state, (current) => {
      if (current.job?.status === "running") return [null, current];
      const next = (current.job?.id ?? 0) + 1;
      return [
        next,
        {
          ...current,
          job: {
            id: next,
            kind,
            target,
            status: "running" as const,
            failure: null,
            missing: null,
            flash: null,
            ram: null,
            problems: [],
          },
        },
      ];
    });
    if (id === null)
      return yield* workshopError("busy", "Another Arduino job is still running. Let it finish.");
    const fiber = yield* work(id).pipe(
      Effect.catch((error) =>
        print("error", [error.detail]).pipe(Effect.as({ succeeded: false, output: error.detail })),
      ),
      Effect.onExit((exit) =>
        Exit.isSuccess(exit)
          ? updateJob(id, (job) => ({
              ...job,
              status: exit.value.succeeded ? "succeeded" : "failed",
              ...(exit.value.succeeded ? {} : failureOf(exit.value.output)),
            }))
          : updateJob(id, (job) => ({
              ...job,
              status: Cause.hasInterruptsOnly(exit.cause) ? "cancelled" : "failed",
            })),
      ),
      Effect.asVoid,
      // Started at once, so that a cancel right after still reaches `onExit`.
      Effect.forkIn(serviceScope, { startImmediately: true }),
    );
    yield* Ref.set(jobFiber, fiber);
    return yield* SubscriptionRef.get(state);
  });

  const setMonitor = (monitor: ArduinoMonitor | null) =>
    SubscriptionRef.update(state, (current) => ({ ...current, monitor }));

  /** Listens until the port closes or someone stops it. */
  const listen = Effect.fnUntraced(function* (
    tool: string,
    input: ArduinoMonitorBody,
    stdin: Queue.Queue<string>,
  ) {
    const child = yield* spawner.spawn(
      ChildProcess.make(
        tool,
        ["monitor", "-p", input.port, "--config", `baudrate=${input.baud}`, "--quiet", "--raw"],
        { forceKillAfter: "1 second" },
      ),
    );
    yield* Stream.fromQueue(stdin).pipe(
      Stream.encodeText,
      Stream.run(child.stdin),
      Effect.ignore,
      Effect.forkScoped,
    );
    const errors = yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.runFold(
        () => "",
        (text, chunk) => `${text}${chunk}`.slice(-2_000),
      ),
      Effect.orElseSucceed(() => ""),
      Effect.forkScoped,
    );
    const heardAnything = yield* Ref.make(false);
    const pending = yield* Ref.make("");
    const lastChunkAt = yield* Ref.make(0);
    // A prompt such as "Name: " never ends its line, so a quiet second shows it.
    yield* Effect.gen(function* () {
      const rest = yield* Ref.get(pending);
      const quietFor = (yield* Clock.currentTimeMillis) - (yield* Ref.get(lastChunkAt));
      if (rest === "" || quietFor < 1_000) return;
      yield* Ref.set(pending, "");
      yield* print("board", [rest]);
    }).pipe(Effect.delay("500 millis"), Effect.forever, Effect.forkScoped);
    yield* child.stdout.pipe(
      Stream.decodeText(),
      Stream.groupedWithin(512, "80 millis"),
      Stream.runForEach((chunks) =>
        Effect.gen(function* () {
          yield* Ref.set(heardAnything, true);
          yield* Ref.set(lastChunkAt, yield* Clock.currentTimeMillis);
          const { lines, rest } = takeLines(yield* Ref.get(pending), chunks.join(""));
          yield* Ref.set(pending, rest);
          yield* print("board", lines.slice(-LINES_PER_BATCH));
        }),
      ),
    );
    yield* child.exitCode;
    return {
      heardAnything: yield* Ref.get(heardAnything),
      reason: (yield* Fiber.join(errors)).trim(),
    };
  }, Effect.scoped);

  const startMonitor = Effect.fnUntraced(function* (
    tool: string,
    input: ArduinoMonitorBody,
    attempts: number,
  ) {
    const stdin = yield* Queue.unbounded<string>();
    const session = Effect.gen(function* () {
      let result = yield* listen(tool, input, stdin);
      for (let attempt = 1; attempt < attempts && !result.heardAnything; attempt += 1) {
        yield* Effect.sleep("500 millis");
        result = yield* listen(tool, input, stdin);
      }
      return result.reason;
    }).pipe(Effect.catch((cause) => Effect.succeed(String(cause))));
    yield* setMonitor({ port: input.port, baud: input.baud, status: "open" });
    const fiber = yield* session.pipe(
      Effect.flatMap((reason) =>
        Effect.gen(function* () {
          yield* print("error", [reason === "" ? `${input.port} closed.` : reason]);
          yield* Ref.set(openMonitorRef, null);
          yield* setMonitor({ port: input.port, baud: input.baud, status: "failed" });
        }),
      ),
      Effect.forkIn(serviceScope),
    );
    yield* Ref.set(openMonitorRef, { input, fiber, stdin });
  });

  const stopMonitor = Effect.gen(function* () {
    const open = yield* Ref.getAndSet(openMonitorRef, null);
    if (open !== null) yield* Fiber.interrupt(open.fiber);
    return open;
  });

  const assertPortFree = Effect.fnUntraced(function* (port: string) {
    const status = yield* hardware.getStatus();
    if (status.serialActive.some((active) => active.port === port))
      return yield* workshopError(
        "port_in_use",
        `The robot connection is using ${port}. Disconnect the robot first.`,
      );
  });

  const sketchDirectory = (name: string) => path.join(workspaceRoot, name);
  const sketchFile = (name: string) => path.join(workspaceRoot, name, `${name}.ino`);

  const writeFile = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.mapError((cause) => workshopError("failed", `Could not write ${filePath}.`, cause)),
    );

  const prepareWorkspace = Effect.gen(function* () {
    const guides = [
      ["AGENTS.md", ARDUINO_WORKSHOP_GUIDE],
      ["CLAUDE.md", "@AGENTS.md\n"],
    ] as const;
    for (const [name, contents] of guides) {
      const filePath = path.join(workspaceRoot, name);
      // The user may have made it their own.
      if (!(yield* fs.exists(filePath).pipe(Effect.orElseSucceed(() => false))))
        yield* writeFile(filePath, contents);
    }
    return yield* SubscriptionRef.get(state);
  }).pipe(Effect.withSpan("arduinoWorkshop.prepareWorkspace"));

  const readSketch = Effect.fn("arduinoWorkshop.readSketch")(function* (name: string) {
    const code = yield* fs
      .readFileString(sketchFile(name))
      .pipe(Effect.mapError((cause) => workshopError("not_found", "That sketch is gone.", cause)));
    const wiringText = yield* fs
      .readFileString(path.join(sketchDirectory(name), "wiring.json"))
      .pipe(Effect.option);
    const wiring = Option.flatMap(wiringText, decodeWiring);
    return {
      name,
      path: sketchDirectory(name),
      code,
      revision: revisionOf(code),
      wiring: Option.getOrNull(wiring),
      wiringBroken: Option.isSome(wiringText) && Option.isNone(wiring),
    };
  });

  const materialsFile = path.join(workspaceRoot, "materials.json");
  const readMaterials = Effect.gen(function* () {
    const text = Option.getOrNull(yield* fs.readFileString(materialsFile).pipe(Effect.option));
    if (text === null) return { materials: [], revision: null, broken: false };
    const revision = revisionOf(text);
    return Option.match(decodeMaterials(text), {
      onNone: () => ({ materials: [], revision, broken: true }),
      onSome: ({ materials }) => ({ materials, revision, broken: false }),
    });
  }).pipe(Effect.withSpan("arduinoWorkshop.readMaterials"));

  const modifiedAt = (filePath: string) =>
    fs
      .stat(filePath)
      .pipe(
        Effect.map((info) =>
          Option.match(info.mtime, { onNone: () => 0, onSome: (time) => time.getTime() }),
        ),
      );

  const installTool = Effect.gen(function* () {
    if (asset === null || managedTool === null)
      return yield* workshopError(
        "failed",
        "Lunax has no arduino-cli download for this computer. Install it from arduino.cc.",
      );
    const download = Effect.gen(function* () {
      yield* print("tool", [`arduino-cli ${ARDUINO_CLI_VERSION} ← ${asset.url}`]);
      yield* fs.makeDirectory(toolDirectory, { recursive: true });
      const staging = yield* fs.makeTempDirectoryScoped({
        directory: toolDirectory,
        prefix: ".install-",
      });
      const archive = path.join(staging, "download");
      const hash = NodeCrypto.createHash("sha256");
      let bytes = 0;
      const response = yield* http
        .execute(HttpClientRequest.get(asset.url))
        .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
      yield* response.stream.pipe(
        Stream.tap((chunk) => {
          bytes += chunk.byteLength;
          hash.update(chunk);
          return bytes > DOWNLOAD_LIMIT
            ? Effect.fail(workshopError("failed", "The download is larger than it should be."))
            : Effect.void;
        }),
        Stream.run(fs.sink(archive, { flag: "wx", mode: 0o600 })),
      );
      if (hash.digest("hex") !== asset.sha256)
        return yield* workshopError(
          "failed",
          "The download does not match Arduino's checksum. Nothing was installed.",
        );
      const unpacked = path.join(staging, "unpacked");
      yield* fs.makeDirectory(unpacked);
      yield* spawner.string(
        ChildProcess.make(cliArchiveTarCommand(platform, environment), [
          asset.zip ? "-xf" : "-xzf",
          archive,
          "-C",
          unpacked,
          asset.executable,
        ]),
      );
      const executable = path.join(unpacked, asset.executable);
      if (platform !== "win32") yield* fs.chmod(executable, 0o755);
      if (parseVersion(yield* capture(executable, ["version", "--json"])) === null)
        return yield* workshopError("failed", "The downloaded arduino-cli does not start.");
      const destination = path.dirname(managedTool);
      yield* fs.remove(destination, { recursive: true, force: true });
      yield* fs.rename(unpacked, destination);
    }).pipe(
      Effect.scoped,
      Effect.timeout("10 minutes"),
      Effect.mapError((cause) =>
        isArduinoWorkshopError(cause)
          ? cause
          : workshopError("failed", "Error downloading arduino-cli. Check the connection.", cause),
      ),
    );
    return yield* startJob("install-tool", `arduino-cli ${ARDUINO_CLI_VERSION}`, () =>
      download.pipe(
        Effect.andThen(refresh),
        Effect.andThen(print("tool", ["arduino-cli ✓"])),
        Effect.as({ succeeded: true, output: "" }),
      ),
    );
  }).pipe(Effect.withSpan("arduinoWorkshop.installTool"));

  const installCore = Effect.fn("arduinoWorkshop.installCore")(function* (core: string) {
    const tool = yield* requireTool;
    const extraIndex = EXTRA_CORE_INDEXES[core];
    const extra = extraIndex === undefined ? [] : ["--additional-urls", extraIndex];
    return yield* startJob("install-core", core, () =>
      Effect.gen(function* () {
        const index = yield* runTool(tool, ["core", "update-index", "--no-color", ...extra]);
        if (!index.succeeded) return index;
        const installed = yield* runTool(tool, ["core", "install", core, "--no-color", ...extra]);
        yield* refreshCores;
        return installed;
      }),
    );
  });

  const installLibrary = Effect.fn("arduinoWorkshop.installLibrary")(function* (library: string) {
    const tool = yield* requireTool;
    return yield* startJob("install-library", library, () =>
      Effect.gen(function* () {
        const index = yield* runTool(tool, ["lib", "update-index", "--no-color"]);
        return index.succeeded
          ? yield* runTool(tool, ["lib", "install", library, "--no-color"])
          : index;
      }),
    );
  });

  const run = Effect.fn("arduinoWorkshop.run")(function* (input: ArduinoRunBody) {
    const tool = yield* requireTool;
    yield* readSketch(input.sketch);
    if (input.port !== null) yield* assertPortFree(input.port);
    const build = (id: number) =>
      runTool(
        tool,
        [
          "compile",
          "--no-color",
          "--warnings",
          "default",
          "-b",
          input.fqbn,
          ...(input.port === null ? [] : ["--upload", "-p", input.port]),
          sketchDirectory(input.sketch),
        ],
        (line) => {
          const memory = parseMemory(line);
          if (memory !== null)
            return updateJob(id, (job) => ({ ...job, [memory.kind]: memory.use }));
          const problem = parseProblem(line);
          return problem === null
            ? Effect.void
            : updateJob(id, (job) =>
                job.problems.length >= PROBLEMS_KEPT
                  ? job
                  : { ...job, problems: [...job.problems, problem] },
              );
        },
      );
    return yield* startJob(input.port === null ? "compile" : "upload", input.sketch, (id) =>
      Effect.gen(function* () {
        const open = yield* Ref.get(openMonitorRef);
        if (input.port === null || open?.input.port !== input.port) return yield* build(id);
        // The monitor holds the port the upload needs.
        yield* stopMonitor;
        yield* setMonitor({ port: open.input.port, baud: open.input.baud, status: "paused" });
        return yield* build(id).pipe(
          Effect.ensuring(
            Effect.gen(function* () {
              const monitor = (yield* SubscriptionRef.get(state)).monitor;
              if (monitor?.status === "paused")
                yield* startMonitor(tool, open.input, REOPEN_ATTEMPTS);
            }),
          ),
        );
      }),
    );
  });

  return ArduinoWorkshopService.of({
    refresh,
    prepareWorkspace,
    readSketch,
    readMaterials,
    saveMaterials: Effect.fn("arduinoWorkshop.saveMaterials")(function* ({ materials, revision }) {
      if ((yield* readMaterials).revision !== revision)
        return yield* workshopError("conflict", "The material list changed since you opened it.");
      yield* prepareWorkspace;
      const text = yield* encodeMaterials({ materials }).pipe(
        Effect.mapError((cause) => workshopError("invalid_input", "Invalid materials.", cause)),
      );
      yield* writeFile(materialsFile, `${text}\n`);
      return yield* readMaterials;
    }),
    installTool,
    installCore,
    installLibrary,
    run,
    listPorts: Effect.gen(function* () {
      const tool = yield* requireTool;
      return yield* capture(tool, ["board", "list", "--json"]).pipe(
        Effect.map(parsePorts),
        Effect.mapError((cause) =>
          workshopError("failed", "Could not list the connected boards.", cause),
        ),
      );
    }).pipe(Effect.withSpan("arduinoWorkshop.listPorts")),
    listSketches: Effect.gen(function* () {
      const names = yield* fs.readDirectory(workspaceRoot).pipe(Effect.orElseSucceed(() => []));
      const sketches = yield* Effect.forEach(
        names,
        (name) =>
          Effect.all([
            modifiedAt(sketchFile(name)),
            modifiedAt(path.join(sketchDirectory(name), "wiring.json")).pipe(
              Effect.orElseSucceed(() => 0),
            ),
          ]).pipe(
            // A diagram that changed alone has to be read again too.
            Effect.map((times) => ({ name, updatedAt: Math.max(...times) })),
            Effect.option,
          ),
        { concurrency: 8 },
      );
      return sketches
        .flatMap(Option.toArray)
        .toSorted((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
    }).pipe(Effect.withSpan("arduinoWorkshop.listSketches")),
    createSketch: Effect.fn("arduinoWorkshop.createSketch")(function* (input) {
      yield* prepareWorkspace;
      yield* fs
        .makeDirectory(sketchDirectory(input.name))
        .pipe(
          Effect.mapError((cause) =>
            workshopError("conflict", "A sketch with that name is already there.", cause),
          ),
        );
      yield* writeFile(sketchFile(input.name), input.code);
      if (input.wiring !== null) {
        const wiring = yield* encodeWiring(input.wiring).pipe(
          Effect.mapError((cause) => workshopError("invalid_input", "Invalid wiring.", cause)),
        );
        yield* writeFile(path.join(sketchDirectory(input.name), "wiring.json"), `${wiring}\n`);
      }
      return yield* readSketch(input.name);
    }),
    saveSketch: Effect.fn("arduinoWorkshop.saveSketch")(function* (input) {
      const current = yield* readSketch(input.name);
      if (current.revision !== input.revision)
        return yield* workshopError("conflict", "The sketch changed on disk since you opened it.");
      yield* writeFile(sketchFile(input.name), input.code);
      return yield* readSketch(input.name);
    }),
    cancelJob: Effect.gen(function* () {
      const fiber = yield* Ref.get(jobFiber);
      if (fiber !== null) yield* Fiber.interrupt(fiber);
      return yield* SubscriptionRef.get(state);
    }).pipe(Effect.withSpan("arduinoWorkshop.cancelJob")),
    openMonitor: Effect.fn("arduinoWorkshop.openMonitor")(function* (input) {
      const tool = yield* requireTool;
      const job = (yield* SubscriptionRef.get(state)).job;
      if (job?.kind === "upload" && job.status === "running")
        return yield* workshopError("busy", "Wait for the upload to finish.");
      yield* assertPortFree(input.port);
      yield* stopMonitor;
      yield* startMonitor(tool, input, 1);
      return yield* SubscriptionRef.get(state);
    }),
    closeMonitor: Effect.gen(function* () {
      yield* stopMonitor;
      yield* setMonitor(null);
      return yield* SubscriptionRef.get(state);
    }).pipe(Effect.withSpan("arduinoWorkshop.closeMonitor")),
    send: Effect.fn("arduinoWorkshop.send")(function* (text) {
      const open = yield* Ref.get(openMonitorRef);
      if (open === null) return yield* workshopError("not_found", "Open the serial monitor first.");
      yield* Queue.offer(open.stdin, `${text}\n`);
      yield* print("sent", [text]);
    }),
    subscribe: Effect.gen(function* () {
      // Without a look, a missing tool in the state may only mean that nobody looked yet.
      if ((yield* SubscriptionRef.get(state)).tool.path === null) yield* refresh;
      const subscription = yield* PubSub.subscribe(lineEvents);
      const kept = (yield* Ref.get(history)).lines;
      const last = kept.at(-1)?.seq ?? 0;
      const lines = Stream.fromSubscription(subscription).pipe(
        Stream.map((added) => added.filter((line) => line.seq > last)),
        Stream.filter((added) => added.length > 0),
        Stream.map((added) => ({ type: "lines" as const, lines: added })),
      );
      const states = SubscriptionRef.changes(state).pipe(
        Stream.map((current) => ({ type: "state" as const, state: current })),
      );
      return Stream.make({ type: "history" as const, lines: kept }).pipe(
        Stream.concat(Stream.merge(states, lines)),
      );
    }),
  });
});

export const layer = Layer.effect(ArduinoWorkshopService, make());
