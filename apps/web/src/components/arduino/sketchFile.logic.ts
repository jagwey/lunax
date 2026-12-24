import { ARDUINO_BAUD_RATES, type ArduinoPort, type ArduinoSketchFile } from "@t3tools/contracts";

export type BaudRate = (typeof ARDUINO_BAUD_RATES)[number];

/** One sketch in the editor: what is on disk, what the editor started from, and what was typed. */
export interface OpenSketch {
  /** The newest version read from the server. */
  readonly disk: ArduinoSketchFile;
  /** The version the draft is measured against. */
  readonly baseline: ArduinoSketchFile;
  /** The text the editor was opened with. Replacing it resets the caret, so a save leaves it. */
  readonly shown: ArduinoSketchFile;
  readonly draft: string | null;
}

export const openSketch = (file: ArduinoSketchFile): OpenSketch => ({
  disk: file,
  baseline: file,
  shown: file,
  draft: null,
});

export const sketchCode = (sketch: OpenSketch) => sketch.draft ?? sketch.baseline.code;
export const isDirty = (sketch: OpenSketch) =>
  sketch.draft !== null && sketch.draft !== sketch.baseline.code;
/** An agent or another window wrote the file while there are changes here that are not saved. */
export const isStale = (sketch: OpenSketch) => sketch.disk.revision !== sketch.baseline.revision;

/** Takes in a version read from disk without ever dropping what the person typed. */
export function receiveSketch(now: OpenSketch | null, file: ArduinoSketchFile): OpenSketch {
  if (now === null || now.disk.name !== file.name) return openSketch(file);
  if (file.code === sketchCode(now)) return { ...now, disk: file, baseline: file };
  return isDirty(now) ? { ...now, disk: file } : openSketch(file);
}

/** `Serial.begin(115200)` in the code says how fast the monitor has to listen. */
export function baudOf(code: string): BaudRate | null {
  const match = /\bSerial\d?\s*\.\s*begin\s*\(\s*(\d+)/.exec(code);
  return ARDUINO_BAUD_RATES.find((rate) => rate === Number(match?.[1])) ?? null;
}

/** The port a board most likely sits on. Linux lists built-in ports nothing is plugged into. */
export function likelyPort(ports: ReadonlyArray<ArduinoPort>): ArduinoPort | null {
  return (
    ports.find((port) => port.fqbn !== null) ??
    ports.find((port) => !/\/ttyS\d+$/.test(port.address)) ??
    null
  );
}

/** `lesson`, then `lesson-2`, `lesson-3`, … */
export function freeSketchName(wanted: string, taken: ReadonlyArray<string>): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  if (!used.has(wanted.toLowerCase())) return wanted;
  let number = 2;
  while (used.has(`${wanted}-${number}`.toLowerCase())) number += 1;
  return `${wanted}-${number}`;
}
