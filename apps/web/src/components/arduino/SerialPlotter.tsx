import type { ArduinoLine } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { observeResize } from "../../lib/observeResize";
import { Button } from "../ui/button";
import { seriesColor } from "./arduinoColors";
import { panelTicks, plotPanels, serialPlot, type SerialPlot } from "./serialSeries";

const LEFT = 48;
const RIGHT = 12;
const PANEL_MIN = 56;
const GAP = 18;
const TABLE_ROWS = 40;

const shortNumber = (value: number) =>
  Math.abs(value) >= 10_000 ? value.toExponential(1) : `${Number(value.toFixed(2))}`;

function useSize() {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const ref = (element: HTMLElement | null) => {
    if (element === null) return;
    return observeResize(element, ([entry]) => {
      if (entry === undefined) return;
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
  };
  return [ref, size] as const;
}

/** The segments of a series; a sample that lacks it breaks the line instead of bridging it. */
function seriesPath(
  plot: SerialPlot,
  name: string,
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let pen = "M";
  plot.samples.forEach((sample, index) => {
    const value = sample.values.get(name);
    if (value === undefined) return;
    path += `${pen}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
    pen = "L";
  });
  return path;
}

/** What the board prints as numbers, drawn as it arrives. */
export function SerialPlotter({ lines }: { readonly lines: ReadonlyArray<ArduinoLine> }) {
  const gt = useGT();
  const [ref, size] = useSize();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const plot = serialPlot(lines);
  const panels = plotPanels(plot);
  if (panels.length === 0) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        <T>
          Nothing to draw yet. Open the monitor and print values as name:value, such as
          temperature:23.4.
        </T>
      </p>
    );
  }
  const shown = panels.flat();
  const count = plot.samples.length;
  const at = hover === null ? count - 1 : Math.min(hover, count - 1);
  const sample = plot.samples[at];
  const label = (name: string) =>
    /^\d+$/.test(name) ? gt("Value {number}", { number: name }) : name;
  const inner = Math.max(size.width - LEFT - RIGHT, 1);
  const panelHeight = Math.max(
    PANEL_MIN,
    (size.height - GAP * (panels.length - 1) - 16) / panels.length,
  );
  const x = (index: number) => LEFT + (count < 2 ? inner : (index / (count - 1)) * inner);
  const height = panels.length * panelHeight + (panels.length - 1) * GAP + 16;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      <div className="flex shrink-0 items-center gap-x-4 gap-y-1">
        <ul className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 text-xs">
          {shown.map((name) => (
            <li key={name} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-0.5 w-3 rounded-full"
                style={{ background: seriesColor(plot.names.indexOf(name)) }}
              />
              <span className="text-muted-foreground">{label(name)}</span>
              <span className="font-mono font-medium text-foreground tabular-nums">
                {sample?.values.has(name) ? shortNumber(sample.values.get(name)!) : "–"}
              </span>
            </li>
          ))}
        </ul>
        <Button size="xs" variant="ghost" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? gt("Show chart") : gt("Show table")}
        </Button>
      </div>
      {table ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="sticky top-0 bg-background text-muted-foreground">
              <tr>
                {shown.map((name) => (
                  <th key={name} scope="col" className="px-2 py-1 text-end font-medium">
                    {label(name)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono">
              {plot.samples
                .slice(-TABLE_ROWS)
                .toReversed()
                .map((row) => (
                  <tr key={row.seq} className="border-t border-border/50">
                    {shown.map((name) => (
                      <td key={name} className="px-2 py-1 text-end">
                        {row.values.get(name) ?? "–"}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="min-h-24 flex-1 overflow-y-auto">
          {size.width === 0 ? null : (
            <svg
              width={size.width}
              height={height}
              role="img"
              aria-label={gt("Chart of the values the board prints")}
              onPointerMove={(event) => {
                const left = event.currentTarget.getBoundingClientRect().left;
                const ratio = (event.clientX - left - LEFT) / inner;
                setHover(Math.round(Math.min(Math.max(ratio, 0), 1) * (count - 1)));
              }}
              onPointerLeave={() => setHover(null)}
            >
              {panels.map((names, panel) => {
                const top = 8 + panel * (panelHeight + GAP);
                const ticks = panelTicks(plot, names);
                const low = ticks[0]!;
                const high = ticks.at(-1)!;
                const y = (value: number) =>
                  top + panelHeight - ((value - low) / (high - low)) * panelHeight;
                return (
                  <g key={names.join()}>
                    {ticks.map((tick) => (
                      <g key={tick}>
                        <line
                          x1={LEFT}
                          x2={LEFT + inner}
                          y1={y(tick)}
                          y2={y(tick)}
                          stroke="var(--border)"
                        />
                        <text
                          x={LEFT - 8}
                          y={y(tick) + 3.5}
                          textAnchor="end"
                          className="fill-muted-foreground font-mono text-3xs"
                        >
                          {shortNumber(tick)}
                        </text>
                      </g>
                    ))}
                    {names.map((name) => {
                      const color = seriesColor(plot.names.indexOf(name));
                      const value = sample?.values.get(name);
                      return (
                        <g key={name}>
                          <path
                            d={seriesPath(plot, name, x, y)}
                            fill="none"
                            stroke={color}
                            strokeWidth="2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                          {value === undefined ? null : (
                            <circle
                              cx={x(at)}
                              cy={y(value)}
                              r="4"
                              fill={color}
                              stroke="var(--background)"
                              strokeWidth="2"
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
              {hover === null ? null : (
                <line
                  x1={x(at)}
                  x2={x(at)}
                  y1={8}
                  y2={height - 8}
                  stroke="var(--muted-foreground)"
                  strokeOpacity="0.5"
                />
              )}
            </svg>
          )}
        </div>
      )}
    </div>
  );
}
