import type { ArduinoWiring } from "@t3tools/contracts";

export type WireKind = "power" | "ground" | "signal";

const GROUND = /^(?:gnd|g|ground|-|−)(?:[ _.-]?\d)?$/i;
const POWER = /^(?:\+?\d(?:[.,]\d)?v\d?|3v3|vin|vcc|vbus|vsys|vu|vdd|\+)$/i;

export const wireKind = (pin: string): WireKind =>
  GROUND.test(pin) ? "ground" : POWER.test(pin) ? "power" : "signal";

const pinKey = (pin: string) => pin.trim().toUpperCase();

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface BoardPin extends Point {
  readonly pin: string;
  readonly kind: WireKind;
  /** The colour of its wires; null for power and ground, which have their own. */
  readonly color: number | null;
}
export interface PartBox {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly pins: ReadonlyArray<Point & { readonly name: string }>;
}
export interface Wire {
  /** `part:leg`, both by position. */
  readonly id: string;
  readonly part: number;
  readonly from: string;
  readonly to: string;
  readonly leg: string;
  readonly via: string | null;
  readonly kind: WireKind;
  readonly color: number | null;
  readonly path: string;
  /** Where the wire meets a shared line; null when it runs straight to the board. */
  readonly joint: Point | null;
  readonly viaAt: Point | null;
}
export interface Rail {
  readonly pin: string;
  readonly kind: WireKind;
  readonly color: number | null;
  readonly path: string;
  readonly parts: ReadonlyArray<number>;
}
export interface WiringLayout {
  readonly width: number;
  readonly height: number;
  readonly board: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly boardPins: ReadonlyArray<BoardPin>;
  readonly parts: ReadonlyArray<PartBox>;
  readonly rails: ReadonlyArray<Rail>;
  readonly wires: ReadonlyArray<Wire>;
}

const MARGIN = 14;
const BOARD_WIDTH = 132;
const PART_WIDTH = 190;
const PIN_STEP = 20;
const NAME_ROOM = 20;
const PART_HEAD = 44;
const PART_FOOT = 12;
const PART_GAP = 14;
const LANE_STEP = 11;
const VIA_ROOM = 66;
const CORNER = 5;

/** Right, down or up, right again, with rounded corners. */
function elbow(from: Point, laneX: number, to: Point): string {
  const drop = to.y - from.y;
  if (Math.abs(drop) < 1) return `M${from.x} ${from.y}H${to.x}`;
  const r = Math.min(CORNER, Math.abs(drop) / 2, laneX - from.x, to.x - laneX);
  const down = Math.sign(drop);
  return [
    `M${from.x} ${from.y}H${laneX - r}`,
    `Q${laneX} ${from.y} ${laneX} ${from.y + down * r}`,
    `V${to.y - down * r}`,
    `Q${laneX} ${to.y} ${laneX + r} ${to.y}`,
    `H${to.x}`,
  ].join("");
}

/**
 * Places a sketch's wiring: the board on the left, its parts in a column on the right. Power runs
 * over the top and ground under the bottom, so no signal wire crosses them on the way, and signal
 * wires take their lanes in an order that keeps them from crossing each other.
 */
export function layoutWiring(wiring: ArduinoWiring): WiringLayout {
  const uses = new Map<string, { pin: string; kind: WireKind; parts: Array<number> }>();
  wiring.parts.forEach((part, index) => {
    for (const leg of part.pins) {
      const key = pinKey(leg.to);
      const use = uses.get(key) ?? { pin: leg.to.trim(), kind: wireKind(leg.to.trim()), parts: [] };
      use.parts.push(index);
      uses.set(key, use);
    }
  });
  const entries = [...uses.entries()];
  const byKind = (kind: WireKind) => entries.filter(([, use]) => use.kind === kind);
  const power = byKind("power");
  const signal = byKind("signal");
  const ground = byKind("ground");
  const colors = new Map(signal.map(([key], index) => [key, index] as const));
  // A pin that several legs share is one line with branches, not one wire per leg.
  const shared = [...power, ...signal.filter(([, use]) => use.parts.length > 1), ...ground];
  const lanes = signal.filter(([, use]) => use.parts.length === 1);

  const boardRight = MARGIN + BOARD_WIDTH;
  const laneStart = boardRight + 18;
  const railStart = laneStart + lanes.length * LANE_STEP + (lanes.length > 0 ? 6 : 0);
  const partsLeft = railStart + shared.length * LANE_STEP + VIA_ROOM;

  const stackTop = MARGIN + 8 + power.length * PIN_STEP;
  let y = stackTop;
  const parts: Array<PartBox> = wiring.parts.map((part, index) => {
    const height = PART_HEAD + Math.max(part.pins.length, 1) * PIN_STEP + PART_FOOT - 8;
    const box: PartBox = {
      index,
      x: partsLeft,
      y,
      width: PART_WIDTH,
      height,
      pins: part.pins.map((leg, at) => ({
        name: leg.name,
        x: partsLeft,
        y: y + PART_HEAD + at * PIN_STEP + 4,
      })),
    };
    y += height + PART_GAP;
    return box;
  });
  const stackBottom = Math.max(y - PART_GAP, stackTop + signal.length * PIN_STEP + 74);

  // Signal pins sit around the middle of the parts they lead to, never closer than a step.
  const signalTop =
    stackTop + Math.max(50, (stackBottom - stackTop - (signal.length - 1) * PIN_STEP) / 2);
  const boardPins = new Map<string, BoardPin>();
  power.forEach(([key, use], index) =>
    boardPins.set(key, {
      pin: use.pin,
      kind: "power",
      color: null,
      x: boardRight,
      y: MARGIN + 10 + index * PIN_STEP,
    }),
  );
  signal.forEach(([key, use], index) =>
    boardPins.set(key, {
      pin: use.pin,
      kind: "signal",
      color: colors.get(key) ?? null,
      x: boardRight,
      y: signalTop + index * PIN_STEP,
    }),
  );
  ground.forEach(([key, use], index) =>
    boardPins.set(key, {
      pin: use.pin,
      kind: "ground",
      color: null,
      x: boardRight,
      y: stackBottom + 16 + index * PIN_STEP,
    }),
  );
  // The board's name stands under its last pin.
  const bottom = stackBottom + 6 + Math.max(ground.length * PIN_STEP, 6) + NAME_ROOM;

  const legAt = (key: string): Point | undefined => {
    for (const [partIndex, part] of wiring.parts.entries()) {
      const at = part.pins.findIndex((leg) => pinKey(leg.to) === key);
      if (at !== -1) return parts[partIndex]?.pins[at];
    }
    return undefined;
  };
  // Wires that climb take their lanes from left to right, wires that fall from right to left.
  const climbs = lanes.filter(([key]) => (legAt(key)?.y ?? 0) < (boardPins.get(key)?.y ?? 0));
  const falls = lanes.filter((lane) => !climbs.includes(lane)).toReversed();
  const laneX = new Map(
    [...climbs, ...falls].map(([key], index) => [key, laneStart + index * LANE_STEP] as const),
  );
  const railX = new Map(
    shared.map(([key], index) => [key, railStart + index * LANE_STEP] as const),
  );

  const rails: Array<Rail> = shared.map(([key, use]) => {
    const x = railX.get(key) ?? railStart;
    const pin = boardPins.get(key)!;
    const ys = wiring.parts.flatMap((part, index) =>
      part.pins.flatMap((leg, at) =>
        pinKey(leg.to) === key ? [parts[index]?.pins[at]?.y ?? pin.y] : [],
      ),
    );
    const top = Math.min(...ys, pin.y);
    const low = Math.max(...ys, pin.y);
    // One curve where the line leaves the pin; a line that goes both ways meets it square.
    const straight = top < pin.y && low > pin.y;
    const down = low > pin.y ? 1 : -1;
    const end = down === 1 ? low : top;
    const path =
      straight || Math.abs(end - pin.y) < CORNER * 2
        ? `M${pin.x} ${pin.y}H${x}M${x} ${top}V${low}`
        : `M${pin.x} ${pin.y}H${x - CORNER}Q${x} ${pin.y} ${x} ${pin.y + down * CORNER}V${end}`;
    return { pin: use.pin, kind: use.kind, color: colors.get(key) ?? null, path, parts: use.parts };
  });

  const wires: Array<Wire> = wiring.parts.flatMap((part, index) =>
    part.pins.map((leg, at): Wire => {
      const key = pinKey(leg.to);
      const end = parts[index]!.pins[at]!;
      const rail = railX.get(key);
      return {
        id: `${index}:${at}`,
        part: index,
        from: part.label,
        leg: leg.name,
        to: leg.to.trim(),
        via: leg.via ?? null,
        kind: wireKind(leg.to.trim()),
        color: colors.get(key) ?? null,
        path:
          rail === undefined
            ? elbow(boardPins.get(key)!, laneX.get(key) ?? laneStart, end)
            : `M${rail} ${end.y}H${end.x}`,
        joint: rail === undefined ? null : { x: rail, y: end.y },
        viaAt: leg.via === undefined ? null : { x: partsLeft - VIA_ROOM / 2, y: end.y },
      };
    }),
  );

  return {
    width: parts.length === 0 ? boardRight + MARGIN : partsLeft + PART_WIDTH + MARGIN,
    height: bottom + MARGIN,
    board: { x: MARGIN, y: MARGIN - 6, width: BOARD_WIDTH, height: bottom - MARGIN + 12 },
    boardPins: [...boardPins.values()],
    parts,
    rails,
    wires,
  };
}
