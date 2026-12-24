import type { ArduinoJob, ArduinoMemoryUse, ArduinoPort, ArduinoProblem } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const VersionOutput = Schema.fromJsonString(Schema.Struct({ VersionString: Schema.String }));

const CoreListOutput = Schema.fromJsonString(
  Schema.Struct({
    platforms: Schema.optionalKey(
      Schema.NullOr(
        Schema.Array(
          Schema.Struct({
            id: Schema.String,
            installed_version: Schema.optionalKey(Schema.String),
          }),
        ),
      ),
    ),
  }),
);

const BoardListOutput = Schema.fromJsonString(
  Schema.Struct({
    detected_ports: Schema.optionalKey(
      Schema.NullOr(
        Schema.Array(
          Schema.Struct({
            matching_boards: Schema.optionalKey(
              Schema.Array(
                Schema.Struct({ name: Schema.String, fqbn: Schema.optionalKey(Schema.String) }),
              ),
            ),
            port: Schema.Struct({
              address: Schema.String,
              protocol: Schema.optionalKey(Schema.String),
            }),
          }),
        ),
      ),
    ),
  }),
);

const decodeVersion = Schema.decodeUnknownOption(VersionOutput);
const decodeCoreList = Schema.decodeUnknownOption(CoreListOutput);
const decodeBoardList = Schema.decodeUnknownOption(BoardListOutput);

export const parseVersion = (output: string): string | null =>
  Option.match(decodeVersion(output), { onNone: () => null, onSome: (json) => json.VersionString });

export const parseCores = (output: string): ReadonlyArray<{ id: string; version: string }> =>
  Option.match(decodeCoreList(output), {
    onNone: () => [],
    onSome: (json) =>
      (json.platforms ?? []).flatMap((platform) =>
        platform.installed_version
          ? [{ id: platform.id, version: platform.installed_version }]
          : [],
      ),
  });

export const parsePorts = (output: string): ReadonlyArray<ArduinoPort> =>
  Option.match(decodeBoardList(output), {
    onNone: () => [],
    onSome: (json) =>
      (json.detected_ports ?? []).map(({ port, matching_boards }) => ({
        address: port.address,
        protocol: port.protocol ?? "serial",
        boardName: matching_boards?.[0]?.name ?? null,
        fqbn: matching_boards?.[0]?.fqbn ?? null,
      })),
  });

const PROBLEM = /^(.*?):(\d+):(?:\d+:)? (?:fatal )?(error|warning): (.*)$/;

export function parseProblem(line: string): ArduinoProblem | null {
  const match = PROBLEM.exec(line);
  if (match === null) return null;
  const [, file = "", lineNumber = "0", severity, message = ""] = match;
  return {
    severity: severity === "warning" ? "warning" : "error",
    message,
    file: file.split(/[\\/]/).at(-1) ?? file,
    line: Number(lineNumber),
  };
}

const MEMORY: ReadonlyArray<readonly [kind: "flash" | "ram", pattern: RegExp]> = [
  ["flash", /^Sketch uses (\d+) bytes .*Maximum is (\d+) bytes/],
  ["ram", /^Global variables use (\d+) bytes .*Maximum is (\d+) bytes/],
  // The ESP8266 package prints its own summary.
  ["flash", /^\. Code in flash .*used (\d+) \/ (\d+) bytes/],
  ["ram", /^\. Variables and constants in RAM .*used (\d+) \/ (\d+) bytes/],
];

export function parseMemory(line: string): { kind: "flash" | "ram"; use: ArduinoMemoryUse } | null {
  for (const [kind, pattern] of MEMORY) {
    const match = pattern.exec(line);
    if (match !== null) return { kind, use: { used: Number(match[1]), max: Number(match[2]) } };
  }
  return null;
}

/** Which library brings a header, for the ones sketches ask for most. */
const LIBRARY_OF_HEADER: Readonly<Record<string, string>> = {
  "Servo.h": "Servo",
  "ESP32Servo.h": "ESP32Servo",
  "DHT.h": "DHT sensor library",
  "LiquidCrystal.h": "LiquidCrystal",
  "LiquidCrystal_I2C.h": "LiquidCrystal I2C",
  "Adafruit_NeoPixel.h": "Adafruit NeoPixel",
  "Adafruit_GFX.h": "Adafruit GFX Library",
  "Adafruit_SSD1306.h": "Adafruit SSD1306",
  "Adafruit_BMP280.h": "Adafruit BMP280 Library",
  "Adafruit_BME280.h": "Adafruit BME280 Library",
  "Adafruit_MPU6050.h": "Adafruit MPU6050",
  "U8g2lib.h": "U8g2",
  "FastLED.h": "FastLED",
  "MFRC522.h": "MFRC522",
  "IRremote.h": "IRremote",
  "IRremote.hpp": "IRremote",
  "OneWire.h": "OneWire",
  "DallasTemperature.h": "DallasTemperature",
  "Stepper.h": "Stepper",
  "AccelStepper.h": "AccelStepper",
  "Keypad.h": "Keypad",
  "RTClib.h": "RTClib",
  "ArduinoJson.h": "ArduinoJson",
  "PubSubClient.h": "PubSubClient",
  "TFT_eSPI.h": "TFT_eSPI",
  "HX711.h": "HX711 Arduino Library",
};

/** Why a failed run failed, where the screen can offer a way out. */
export function failureOf(output: string): {
  readonly failure: ArduinoJob["failure"];
  readonly missing: string | null;
} {
  const core = /Platform '([^']*)' not found/i.exec(output);
  if (core !== null) return { failure: "core-missing", missing: core[1] ?? null };
  const header = /error: ([\w./-]+\.hp{0,2}): No such file or directory/.exec(output);
  if (header !== null)
    return { failure: "library-missing", missing: LIBRARY_OF_HEADER[header[1] ?? ""] ?? null };
  if (
    /dial tcp|no such host|Error (?:initializing|updating|downloading)|TLS handshake/i.test(output)
  )
    return { failure: "download", missing: null };
  if (/Failed uploading|uploading error/i.test(output)) return { failure: "port", missing: null };
  return { failure: null, missing: null };
}

/** A board that prints without line breaks still shows up, a stretch at a time. */
const LONGEST_OPEN_LINE = 400;

/** Splits serial text into finished lines, keeping the unfinished one for the next call. */
export function takeLines(
  pending: string,
  chunk: string,
): { readonly lines: ReadonlyArray<string>; readonly rest: string } {
  // A trailing carriage return may be half of a line break.
  const lines = (pending + chunk).split(/\r?\n|\r(?!$)/);
  let rest = lines.pop() ?? "";
  while (rest.length > LONGEST_OPEN_LINE) {
    lines.push(rest.slice(0, LONGEST_OPEN_LINE));
    rest = rest.slice(LONGEST_OPEN_LINE);
  }
  return { lines, rest };
}
