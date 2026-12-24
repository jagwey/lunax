import type { ArduinoLine } from "@t3tools/contracts";

export interface SerialSample {
  /** The line's own number, so a sample keeps its place while older ones fall off. */
  readonly seq: number;
  readonly values: ReadonlyMap<string, number>;
}
export interface SerialPlot {
  /** In the order they first appeared, so a series keeps its colour. */
  readonly names: ReadonlyArray<string>;
  readonly samples: ReadonlyArray<SerialSample>;
}

const NUMBER = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const PAIR = new RegExp(
  String.raw`([\p{L}_][\p{L}\p{N}_ .°%/()-]{0,31}?)\s*[:=]\s*(${NUMBER})`,
  "gu",
);
const BARE = new RegExp(String.raw`^\s*${NUMBER}(?:[\s,;]+${NUMBER})*\s*$`);

/** The numbers on one line the board printed: `name:value` pairs, or a plain row of numbers. */
export function serialValues(text: string): ReadonlyMap<string, number> {
  const values = new Map<string, number>();
  if (BARE.test(text)) {
    const numbers = text.trim().split(/[\s,;]+/);
    numbers.forEach((value, index) => values.set(`${index + 1}`, Number(value)));
    return values;
  }
  for (const [, name, value] of text.matchAll(PAIR)) {
    if (name !== undefined && value !== undefined) values.set(name.trim(), Number(value));
  }
  return values;
}

const MAX_SERIES = 8;

export function serialPlot(lines: ReadonlyArray<ArduinoLine>, limit = 240): SerialPlot {
  const names: Array<string> = [];
  const samples: Array<SerialSample> = [];
  for (const line of lines) {
    if (line.source !== "board") continue;
    const values = serialValues(line.text);
    if (values.size === 0) continue;
    for (const name of values.keys()) if (!names.includes(name)) names.push(name);
    samples.push({ seq: line.seq, values });
  }
  return { names: names.slice(0, MAX_SERIES), samples: samples.slice(-limit) };
}

const rangeOf = (plot: SerialPlot, name: string) => {
  let min = Infinity;
  let max = -Infinity;
  for (const sample of plot.samples) {
    const value = sample.values.get(name);
    if (value === undefined) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
};

/**
 * Which series share a chart. Series whose sizes are far apart get a chart each: on one axis the
 * small one would be a flat line.
 */
export function plotPanels(plot: SerialPlot): ReadonlyArray<ReadonlyArray<string>> {
  const shown = plot.names.filter((name) => plot.samples.some((sample) => sample.values.has(name)));
  if (shown.length < 2) return shown.map((name) => [name]);
  const sizes = shown.map((name) => {
    const { min, max } = rangeOf(plot, name);
    return Math.max(Math.abs(min), Math.abs(max), 1e-6);
  });
  return Math.max(...sizes) / Math.min(...sizes) <= 5 ? [shown] : shown.map((name) => [name]);
}

/** Round axis steps that cover a panel's values, a little wider than the data when it is flat. */
export function panelTicks(plot: SerialPlot, names: ReadonlyArray<string>): ReadonlyArray<number> {
  let min = Infinity;
  let max = -Infinity;
  for (const name of names) {
    const range = rangeOf(plot, name);
    min = Math.min(min, range.min);
    max = Math.max(max, range.max);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max - min < 1e-9) {
    const pad = Math.max(Math.abs(max) * 0.1, 1);
    min -= pad;
    max += pad;
  }
  const rough = (max - min) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((unit) => unit * power).find((size) => size >= rough) ?? rough;
  const ticks: Array<number> = [];
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  for (let index = first; index <= last; index += 1)
    ticks.push(Number((index * step).toPrecision(12)));
  return ticks;
}
