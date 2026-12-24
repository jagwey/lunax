import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** A sketch is a folder that holds an `.ino` file of the same name, so its name is a file name. */
export const ArduinoSketchName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/),
);
export type ArduinoSketchName = typeof ArduinoSketchName.Type;

/** `vendor:architecture`, the package that teaches arduino-cli a family of boards. */
export const ArduinoCoreId = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/),
);
export type ArduinoCoreId = typeof ArduinoCoreId.Type;

/** A library's name in Arduino's library list, which allows spaces. */
export const ArduinoLibraryName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,99}$/),
);
export type ArduinoLibraryName = typeof ArduinoLibraryName.Type;

/** `vendor:architecture:board[:options]`. */
export const ArduinoBoardName = Schema.String.check(
  Schema.isPattern(
    /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}(?::[A-Za-z0-9][A-Za-z0-9_.-]{0,63}){2}(?::[A-Za-z0-9_.=,-]{1,200})?$/,
  ),
);
export type ArduinoBoardName = typeof ArduinoBoardName.Type;

/** `COM3`, `/dev/ttyACM0` or a network address. Never starts with a dash, so it is never a flag. */
export const ArduinoPortAddress = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9/][A-Za-z0-9/._:-]{0,127}$/),
);
export type ArduinoPortAddress = typeof ArduinoPortAddress.Type;

const ARDUINO_SKETCH_CODE_MAX_LENGTH = 400_000;
export const ARDUINO_BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000,
  921600, 1000000, 2000000,
] as const;

/** The parts Lunax can draw; anything else is drawn as a labelled module. */
export const ARDUINO_PART_TYPES = [
  "led",
  "rgb-led",
  "button",
  "potentiometer",
  "resistor",
  "ldr",
  "buzzer",
  "servo",
  "motor",
  "relay",
  "ultrasonic",
  "temperature",
  "motion",
  "display",
  "rfid",
  "ir",
  "module",
] as const;

export const ArduinoWiringPin = Schema.Struct({
  /** The part's own leg, as printed on it: `+`, `TRIG`, `SDA`. */
  name: TrimmedNonEmptyString,
  /** The board pin it goes to: `9`, `A0`, `GND`, `5V`, `3V3`. */
  to: TrimmedNonEmptyString,
  /** What sits on the wire, such as `220Ω`. */
  via: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ArduinoWiringPin = typeof ArduinoWiringPin.Type;

export const ArduinoWiringPart = Schema.Struct({
  /** One of `ARDUINO_PART_TYPES`; a type this build does not know still loads. */
  type: TrimmedNonEmptyString,
  label: TrimmedNonEmptyString,
  pins: Schema.Array(ArduinoWiringPin).check(Schema.isMaxLength(16)),
});
export type ArduinoWiringPart = typeof ArduinoWiringPart.Type;

/** `wiring.json` beside a sketch: what to connect where, drawn as a diagram. */
export const ArduinoWiring = Schema.Struct({
  parts: Schema.Array(ArduinoWiringPart).check(Schema.isMaxLength(16)),
  notes: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(8))),
});
export type ArduinoWiring = typeof ArduinoWiring.Type;

export const ArduinoTool = Schema.Struct({
  path: Schema.NullOr(Schema.String),
  version: Schema.NullOr(Schema.String),
  /** Lunax can download it for this computer's system and processor. */
  installable: Schema.Boolean,
});
export type ArduinoTool = typeof ArduinoTool.Type;

export const ArduinoPort = Schema.Struct({
  address: Schema.String,
  protocol: Schema.String,
  /** The board arduino-cli recognised by its USB id; clones often have none. */
  boardName: Schema.NullOr(Schema.String),
  fqbn: Schema.NullOr(Schema.String),
});
export type ArduinoPort = typeof ArduinoPort.Type;

export const ArduinoProblem = Schema.Struct({
  severity: Schema.Literals(["error", "warning"]),
  message: Schema.String,
  file: Schema.String,
  line: Schema.Number,
});
export type ArduinoProblem = typeof ArduinoProblem.Type;

export const ArduinoMemoryUse = Schema.Struct({ used: Schema.Number, max: Schema.Number });
export type ArduinoMemoryUse = typeof ArduinoMemoryUse.Type;

export const ArduinoJob = Schema.Struct({
  id: Schema.Number,
  kind: Schema.Literals(["install-tool", "install-core", "install-library", "compile", "upload"]),
  /** The sketch, the board package, the library or the tool this job works on. */
  target: Schema.String,
  status: Schema.Literals(["running", "succeeded", "failed", "cancelled"]),
  /** Why it failed, where Lunax can name a way out. */
  failure: Schema.NullOr(Schema.Literals(["core-missing", "library-missing", "port", "download"])),
  /** The board package or library to install, when Lunax knows which one it is. */
  missing: Schema.NullOr(Schema.String),
  flash: Schema.NullOr(ArduinoMemoryUse),
  ram: Schema.NullOr(ArduinoMemoryUse),
  problems: Schema.Array(ArduinoProblem),
});
export type ArduinoJob = typeof ArduinoJob.Type;

export const ArduinoMonitor = Schema.Struct({
  port: Schema.String,
  baud: Schema.Number,
  status: Schema.Literals(["open", "paused", "failed"]),
});
export type ArduinoMonitor = typeof ArduinoMonitor.Type;

export const ArduinoWorkshopState = Schema.Struct({
  workspaceRoot: Schema.String,
  tool: ArduinoTool,
  cores: Schema.Array(Schema.Struct({ id: Schema.String, version: Schema.String })),
  job: Schema.NullOr(ArduinoJob),
  monitor: Schema.NullOr(ArduinoMonitor),
});
export type ArduinoWorkshopState = typeof ArduinoWorkshopState.Type;

export const ArduinoLine = Schema.Struct({
  seq: Schema.Number,
  /** `board` came over the serial port, `sent` went the other way, the rest is the tool talking. */
  source: Schema.Literals(["tool", "board", "sent", "error"]),
  text: Schema.String,
});
export type ArduinoLine = typeof ArduinoLine.Type;

export const ArduinoWorkshopEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("state"), state: ArduinoWorkshopState }),
  /** Everything still kept, sent once when a screen connects; it replaces what the screen had. */
  Schema.Struct({ type: Schema.Literal("history"), lines: Schema.Array(ArduinoLine) }),
  Schema.Struct({ type: Schema.Literal("lines"), lines: Schema.Array(ArduinoLine) }),
]);
export type ArduinoWorkshopEvent = typeof ArduinoWorkshopEvent.Type;

export const ArduinoSketch = Schema.Struct({
  name: Schema.String,
  updatedAt: Schema.Number,
});
export type ArduinoSketch = typeof ArduinoSketch.Type;

export const ArduinoSketchFile = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  code: Schema.String,
  /** Changes with the code; a save names the one it started from. */
  revision: Schema.String,
  wiring: Schema.NullOr(ArduinoWiring),
  /** `wiring.json` is there but cannot be read. */
  wiringBroken: Schema.Boolean,
});
export type ArduinoSketchFile = typeof ArduinoSketchFile.Type;

export const ArduinoMaterial = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  /** One when left out. */
  quantity: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000 })),
  ),
  /** `buy` puts it on the shopping list. The user has it when this is left out. */
  status: Schema.optionalKey(Schema.Literals(["have", "buy"])),
  /** Why it is needed, its markings, or what it can stand in for. */
  note: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
});
export type ArduinoMaterial = typeof ArduinoMaterial.Type;

/** `materials.json` in the workshop folder: the parts the user owns and the ones still to buy. */
export const ArduinoMaterialsFile = Schema.Struct({
  materials: Schema.Array(ArduinoMaterial).check(Schema.isMaxLength(2_000)),
});

export const ArduinoMaterials = Schema.Struct({
  materials: Schema.Array(ArduinoMaterial),
  /** Changes with the file, and is null while there is none; a save names the one it started from. */
  revision: Schema.NullOr(Schema.String),
  /** `materials.json` is there but cannot be read. */
  broken: Schema.Boolean,
});
export type ArduinoMaterials = typeof ArduinoMaterials.Type;

export const ArduinoErrorCode = Schema.Literals([
  "invalid_input",
  "not_found",
  "conflict",
  "busy",
  "port_in_use",
  "tool_missing",
  "failed",
]);
export type ArduinoErrorCode = typeof ArduinoErrorCode.Type;

export const ArduinoErrorBody = Schema.Struct({
  error: ArduinoErrorCode,
  message: Schema.String,
});

export const ArduinoPortsResult = Schema.Struct({ ports: Schema.Array(ArduinoPort) });
export const ArduinoSketchesResult = Schema.Struct({ sketches: Schema.Array(ArduinoSketch) });

export const ArduinoCreateSketchBody = Schema.Struct({
  name: ArduinoSketchName,
  code: Schema.String.check(Schema.isMaxLength(ARDUINO_SKETCH_CODE_MAX_LENGTH)),
  wiring: Schema.NullOr(ArduinoWiring),
});
export type ArduinoCreateSketchBody = typeof ArduinoCreateSketchBody.Type;

export const ArduinoSaveSketchBody = Schema.Struct({
  code: Schema.String.check(Schema.isMaxLength(ARDUINO_SKETCH_CODE_MAX_LENGTH)),
  revision: Schema.String,
});

export const ArduinoSaveMaterialsBody = Schema.Struct({
  ...ArduinoMaterialsFile.fields,
  revision: Schema.NullOr(Schema.String),
});
export type ArduinoSaveMaterialsBody = typeof ArduinoSaveMaterialsBody.Type;

export const ArduinoRunBody = Schema.Struct({
  sketch: ArduinoSketchName,
  fqbn: ArduinoBoardName,
  /** With a port the compiled sketch also goes onto the board. */
  port: Schema.NullOr(ArduinoPortAddress),
});
export type ArduinoRunBody = typeof ArduinoRunBody.Type;

export const ArduinoInstallCoreBody = Schema.Struct({ core: ArduinoCoreId });
export const ArduinoInstallLibraryBody = Schema.Struct({ library: ArduinoLibraryName });

export const ArduinoMonitorBody = Schema.Struct({
  port: ArduinoPortAddress,
  baud: Schema.Literals(ARDUINO_BAUD_RATES),
});
export type ArduinoMonitorBody = typeof ArduinoMonitorBody.Type;

export const ArduinoSendBody = Schema.Struct({
  text: Schema.String.check(Schema.isMaxLength(2_000)),
});
