import type { ArduinoWiring } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { seriesColor } from "./arduinoColors";
import { PartGlyph } from "./PartGlyph";
import { type BoardPin, layoutWiring, type Wire, type WireKind } from "./wiringLayout";

const wireColor = (wire: { readonly kind: WireKind; readonly color: number | null }) =>
  wire.kind === "power"
    ? "var(--destructive)"
    : wire.kind === "ground"
      ? "var(--muted-foreground)"
      : seriesColor(wire.color ?? 0);

const clipped = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

/** The live reading that belongs to a part: a value printed under its label, or one of its legs. */
const MAX_WIDTH = 640;
/** Keeps a small drawing, such as a board on its own, from filling the whole pane. */
const MAX_ZOOM = 1.6;

function readingOf(
  wiring: ArduinoWiring,
  index: number,
  readings: ReadonlyMap<string, number> | undefined,
): string | null {
  const part = wiring.parts[index];
  if (part === undefined || readings === undefined) return null;
  const label = part.label.toLowerCase();
  for (const [name, value] of readings) {
    const key = name.toLowerCase();
    if (key.length > 1 && (label.includes(key) || key.includes(label))) {
      return `${Number(value.toFixed(2))}`;
    }
  }
  return null;
}

/** A wire over a gap in whatever runs beneath it, so a crossing never looks like a join. */
function Line({ d, color, faded }: { d: string; color: string; faded: boolean }) {
  return (
    <g className={cn("transition-opacity", faded && "opacity-20")} fill="none">
      <path d={d} stroke="var(--background)" strokeWidth="6" />
      <path d={d} stroke={color} strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

function Board({
  name,
  box,
}: {
  readonly name: string;
  readonly box: { x: number; y: number; width: number; height: number };
}) {
  const chipY = box.y + box.height / 2;
  return (
    <g>
      <rect {...box} rx="10" fill="var(--card)" stroke="var(--border)" />
      <rect
        x={box.x + 6}
        y={box.y + 6}
        width={box.width - 12}
        height={box.height - 12}
        rx="6"
        fill="none"
        stroke="var(--primary)"
        strokeOpacity="0.25"
      />
      <rect
        x={box.x - 4}
        y={box.y + 18}
        width="22"
        height="26"
        rx="2"
        fill="var(--muted)"
        stroke="var(--border)"
      />
      <g transform={`translate(${box.x + 34} ${chipY})`}>
        <rect x="-15" y="-22" width="30" height="44" rx="3" fill="var(--muted)" />
        <path
          d="M-15-16h-5M-15-8h-5M-15 0h-5M-15 8h-5M-15 16h-5M15-16h5M15-8h5M15 0h5M15 8h5M15 16h5"
          stroke="var(--muted-foreground)"
          strokeOpacity="0.6"
        />
        <circle cx="-8" cy="-15" r="2" fill="var(--primary)" />
      </g>
      <text
        x={box.x + 14}
        y={box.y + box.height - 16}
        className="fill-foreground text-2xs font-medium"
      >
        {clipped(name, 19)}
      </text>
    </g>
  );
}

/** Drawn over the wires, whose dark edge would otherwise cut into the pads. */
function BoardPins({ pins }: { readonly pins: ReadonlyArray<BoardPin> }) {
  return (
    <g>
      {pins.map((pin) => (
        <g key={pin.pin}>
          <rect
            x={pin.x - 10}
            y={pin.y - 6}
            width="12"
            height="12"
            rx="2"
            fill="var(--background)"
            stroke={wireColor(pin)}
          />
          <text
            x={pin.x - 16}
            y={pin.y + 3.5}
            textAnchor="end"
            className="fill-foreground font-mono text-3xs"
          >
            {pin.pin === "LED_BUILTIN" ? "LED" : clipped(pin.pin, 7)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** The part's name gives way first: which leg goes where is what the reader is here for. */
function wireSentence(wire: Wire) {
  return (
    <>
      <span className="min-w-0 truncate font-medium text-foreground">{wire.from}</span>{" "}
      <span className="shrink-0 font-mono">
        {wire.leg}
        {wire.via === null ? null : ` → ${wire.via}`}
        {" → "}
        <span className="text-foreground">{wire.to}</span>
      </span>
    </>
  );
}

/**
 * A sketch's wiring as a picture and as a list to tick off while building it. The list carries
 * everything the picture shows, so it is also the picture's text.
 */
export function WiringDiagram({
  wiring,
  boardName,
  readings,
  checklist = true,
}: {
  readonly wiring: ArduinoWiring;
  readonly boardName: string;
  readonly readings?: ReadonlyMap<string, number> | undefined;
  readonly checklist?: boolean;
}) {
  const gt = useGT();
  const [active, setActive] = useState<number | null>(null);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const layout = layoutWiring(wiring);
  const faded = (parts: ReadonlyArray<number>) => active !== null && !parts.includes(active);
  const toggle = (id: string) =>
    setDone((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        role="img"
        aria-label={gt("Wiring diagram")}
        className="mx-auto h-auto w-full"
        style={{ maxWidth: Math.min(layout.width * MAX_ZOOM, MAX_WIDTH) }}
      >
        <Board name={boardName} box={layout.board} />
        {layout.rails.map((rail) => (
          <Line key={rail.pin} d={rail.path} color={wireColor(rail)} faded={faded(rail.parts)} />
        ))}
        {layout.wires.map((wire) => (
          <Line
            key={wire.id}
            d={wire.path}
            color={wireColor(wire)}
            faded={faded([wire.part]) || done.has(wire.id)}
          />
        ))}
        <BoardPins pins={layout.boardPins} />
        {layout.wires.map((wire) =>
          wire.joint === null ? null : (
            <circle
              key={wire.id}
              cx={wire.joint.x}
              cy={wire.joint.y}
              r="3.5"
              fill={wireColor(wire)}
              className={cn("transition-opacity", faded([wire.part]) && "opacity-20")}
            />
          ),
        )}
        {layout.wires.map((wire) =>
          wire.viaAt === null || wire.via === null ? null : (
            <g
              key={wire.id}
              transform={`translate(${wire.viaAt.x} ${wire.viaAt.y})`}
              className={cn("transition-opacity", faded([wire.part]) && "opacity-20")}
            >
              <rect
                x="-23"
                y="-8"
                width="46"
                height="16"
                rx="8"
                fill="var(--background)"
                stroke={wireColor(wire)}
              />
              <text y="3.5" textAnchor="middle" className="fill-foreground font-mono text-3xs">
                {clipped(wire.via, 7)}
              </text>
            </g>
          ),
        )}
        {layout.parts.map((box) => {
          const part = wiring.parts[box.index]!;
          const reading = readingOf(wiring, box.index, readings);
          return (
            <g
              key={box.index}
              className={cn("transition-opacity", faded([box.index]) && "opacity-35")}
              onPointerEnter={() => setActive(box.index)}
              onPointerLeave={() => setActive(null)}
            >
              <rect
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx="8"
                fill="var(--card)"
                stroke={active === box.index ? "var(--primary)" : "var(--border)"}
              />
              <g
                transform={`translate(${box.x + box.width - 42} ${box.y + 6})`}
                className="text-primary"
              >
                <PartGlyph type={part.type} />
              </g>
              <text x={box.x + 14} y={box.y + 24} className="fill-foreground text-xs font-medium">
                {clipped(part.label, 20)}
              </text>
              {box.pins.map((pin, at) => (
                <g key={`${box.index}:${pin.name}:${pin.x}:${pin.y}`}>
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r="4"
                    fill="var(--card)"
                    stroke={wireColor(layout.wires.find((w) => w.id === `${box.index}:${at}`)!)}
                    strokeWidth="1.5"
                  />
                  <text
                    x={pin.x + 12}
                    y={pin.y + 3.5}
                    className="fill-muted-foreground font-mono text-3xs"
                  >
                    {clipped(pin.name, 10)}
                  </text>
                </g>
              ))}
              {reading === null ? null : (
                <text
                  x={box.x + box.width - 14}
                  y={box.y + box.height - 14}
                  textAnchor="end"
                  className="fill-foreground font-mono text-sm font-semibold tabular-nums"
                >
                  {reading}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {checklist && layout.wires.length > 0 ? (
        <div className="@container min-w-0">
          <p className="mb-1 flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
            <T>Tick each wire as you place it</T>
            <span className="tabular-nums">
              <T>
                <Var>{done.size}</Var> of <Var>{layout.wires.length}</Var>
              </T>
            </span>
          </p>
          <ul className="grid gap-x-3 @md:grid-cols-2">
            {layout.wires.map((wire) => (
              <li key={wire.id}>
                <label
                  className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-xs text-muted-foreground hover:bg-accent/50 has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring"
                  onPointerEnter={() => setActive(wire.part)}
                  onPointerLeave={() => setActive(null)}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={done.has(wire.id)}
                    onChange={() => toggle(wire.id)}
                  />
                  <span
                    aria-hidden
                    className="flex size-3.5 shrink-0 items-center justify-center rounded-full border-2"
                    style={{ borderColor: wireColor(wire) }}
                  >
                    {done.has(wire.id) ? <CheckIcon className="size-2.5" strokeWidth={3} /> : null}
                  </span>
                  <span
                    className={cn(
                      "flex min-w-0 gap-1.5 overflow-hidden",
                      done.has(wire.id) && "line-through",
                    )}
                  >
                    {wireSentence(wire)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {(wiring.notes ?? []).length > 0 ? (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {(wiring.notes ?? []).map((note) => (
            <li key={note} className="border-s-2 border-primary/40 ps-2">
              {note}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
