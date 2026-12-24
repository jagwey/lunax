import { useGT } from "gt-react";
import { Volume2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "../ui/button";
import type { ArduinoBoard } from "./arduinoBoards";
import type { LessonId } from "./arduinoLessons";

const WIDTH = 360;
const HEIGHT = 130;
const SIGNAL = "var(--primary)";

interface Figure {
  readonly control: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly initial: number;
  /** The control's own value, then what follows from it. */
  readonly read: (value: number) => ReadonlyArray<readonly [label: string, value: string]>;
  readonly draw: (value: number) => ReactNode;
}

/** A square wave between two levels: `on` of every `period` high, across the whole width. */
function squareWave(period: number, on: number, left = 16, right = WIDTH - 16): string {
  const high = 34;
  const low = 96;
  let path = `M${left} ${low}`;
  for (let x = left; x < right; x += period) {
    if (on > 0.5) path += `V${high}H${Math.min(x + on, right)}`;
    if (on < period - 0.5 && x + on < right) path += `V${low}H${Math.min(x + period, right)}`;
  }
  return path;
}

const wave = (path: string) => (
  <path
    d={path}
    fill="none"
    stroke={SIGNAL}
    strokeWidth="2"
    strokeLinejoin="round"
    strokeLinecap="round"
  />
);

const lamp = (x: number, brightness: number) => (
  <>
    <circle cx={x} cy="65" r="26" fill={SIGNAL} fillOpacity={brightness * 0.28} />
    <circle cx={x} cy="65" r="15" fill={SIGNAL} fillOpacity={brightness} stroke={SIGNAL} />
  </>
);

const levels = (
  <g className="fill-muted-foreground font-mono text-3xs">
    <text x={16} y={24}>
      HIGH
    </text>
    <text x={16} y={114}>
      LOW
    </text>
  </g>
);

function playTone(frequency: number) {
  const audio = new AudioContext();
  const source = audio.createOscillator();
  const volume = audio.createGain();
  source.type = "square";
  source.frequency.value = frequency;
  volume.gain.setValueAtTime(0.06, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.6);
  source.connect(volume).connect(audio.destination);
  source.start();
  source.stop(audio.currentTime + 0.6);
  source.addEventListener("ended", () => void audio.close());
}

function lessonFigures(
  gt: ReturnType<typeof useGT>,
  board: ArduinoBoard,
): Record<LessonId, Figure> {
  const supply = board.power === "5V" ? 5 : 3.3;
  return {
    blink: {
      control: gt("Pause"),
      min: 50,
      max: 1000,
      step: 50,
      initial: 500,
      read: (value) => [
        [gt("Pause"), `${value} ms`],
        [gt("Blinks per second"), `${Number((1000 / (value * 2)).toFixed(1))}`],
      ],
      draw: (value) => (
        <>
          {levels}
          {wave(squareWave((value * 2 * (WIDTH - 32)) / 4000, (value * (WIDTH - 32)) / 4000))}
        </>
      ),
    },
    button: {
      control: gt("Button"),
      min: 0,
      max: 1,
      step: 1,
      initial: 0,
      read: (value) => [
        [gt("Button"), value === 1 ? gt("pressed") : gt("released")],
        ["digitalRead()", value === 1 ? "LOW" : "HIGH"],
      ],
      draw: (value) => (
        <g fill="none" stroke="var(--muted-foreground)" strokeWidth="2" strokeLinecap="round">
          <path d="M150 14v10l-7 4 14 7-14 7 14 7-7 4v12M150 65H60" />
          <path d="M150 65v14M150 101v13M138 114h24M143 119h14M147 124h6" />
          <path d={value === 1 ? "M150 79v22" : "m150 101-16-20"} stroke={SIGNAL} />
          <circle cx="150" cy="65" r="3" fill="var(--muted-foreground)" />
          <g stroke="none" className="fill-muted-foreground font-mono text-3xs">
            <text x="164" y="20">
              {board.power}
            </text>
            <text x="170" y="118">
              GND
            </text>
            <text x="24" y="69">
              {board.pins.button}
            </text>
          </g>
          <g stroke="none">{lamp(292, value)}</g>
        </g>
      ),
    },
    fade: {
      control: "analogWrite()",
      min: 0,
      max: 255,
      step: 1,
      initial: 90,
      read: (value) => [
        ["analogWrite()", `${value}`],
        [gt("Time on"), `${Math.round((value / 255) * 100)}%`],
        [gt("Average voltage"), `${((value / 255) * supply).toFixed(1)} V`],
      ],
      draw: (value) => (
        <>
          {levels}
          {wave(squareWave(52, (value / 255) * 52, 16, 276))}
          {lamp(318, value / 255)}
        </>
      ),
    },
    knob: {
      control: gt("Knob"),
      min: 0,
      max: 100,
      step: 1,
      initial: 40,
      read: (value) => [
        [gt("Knob"), `${value}%`],
        [gt("Voltage on the pin"), `${((value / 100) * supply).toFixed(2)} V`],
        ["analogRead()", `${Math.round((value / 100) * board.analogMax)}`],
      ],
      draw: (value) => {
        const angle = ((value / 100) * 270 - 135) * (Math.PI / 180);
        return (
          <>
            <circle cx="70" cy="65" r="36" fill="var(--card)" stroke="var(--border)" />
            <line
              x1="70"
              y1="65"
              x2={70 + Math.sin(angle) * 30}
              y2={65 - Math.cos(angle) * 30}
              stroke={SIGNAL}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <rect x="160" y="53" width="176" height="24" rx="4" fill="var(--muted)" />
            <rect
              x="160"
              y="53"
              width={Math.max(value * 1.76, 1)}
              height="24"
              rx="4"
              fill={SIGNAL}
            />
            <g className="fill-muted-foreground font-mono text-3xs">
              <text x="160" y="94">
                0 V
              </text>
              <text x="336" y="94" textAnchor="end">
                {supply} V
              </text>
            </g>
          </>
        );
      },
    },
    distance: {
      control: gt("Distance"),
      min: 2,
      max: 200,
      step: 1,
      initial: 60,
      read: (value) => [
        [gt("Distance"), `${value} cm`],
        [gt("Echo time"), `${value * 58} µs`],
      ],
      draw: (value) => {
        const wall = 78 + value * 1.25;
        const arcs = Math.max(1, Math.floor((wall - 66) / 26));
        return (
          <>
            <g fill="none" stroke="var(--muted-foreground)" strokeWidth="2">
              <rect x="16" y="35" width="30" height="60" rx="4" fill="var(--card)" />
              <circle cx="31" cy="51" r="9" />
              <circle cx="31" cy="79" r="9" />
            </g>
            <rect x={wall} y="22" width="8" height="86" rx="2" fill="var(--muted-foreground)" />
            {Array.from({ length: arcs }, (_, index) => (
              <path
                key={index}
                d={`M${58 + index * 26} 40q12 25 0 50`}
                fill="none"
                stroke={SIGNAL}
                strokeOpacity={1 - index * 0.08}
                strokeWidth="2"
                strokeLinecap="round"
              />
            ))}
          </>
        );
      },
    },
    servo: {
      control: gt("Angle"),
      min: 0,
      max: 180,
      step: 1,
      initial: 60,
      read: (value) => [
        [gt("Angle"), `${value}°`],
        [gt("Pulse width"), `${Math.round(544 + (value / 180) * 1856)} µs`],
      ],
      draw: (value) => {
        const angle = (value * Math.PI) / 180;
        return (
          <>
            <path
              d="M24 96a56 56 0 0 1 112 0"
              fill="none"
              stroke="var(--border)"
              strokeWidth="2"
              strokeDasharray="2 5"
            />
            <rect x="58" y="96" width="44" height="26" rx="3" fill="var(--muted)" />
            <line
              x1="80"
              y1="96"
              x2={80 - Math.cos(angle) * 50}
              y2={96 - Math.sin(angle) * 50}
              stroke={SIGNAL}
              strokeWidth="6"
              strokeLinecap="round"
            />
            <circle cx="80" cy="96" r="6" fill="var(--foreground)" />
            {wave(squareWave(84, 8 + (value / 180) * 26, 172, WIDTH - 16))}
          </>
        );
      },
    },
    melody: {
      control: gt("Pitch"),
      min: 100,
      max: 1000,
      step: 10,
      initial: 440,
      read: (value) => [
        [gt("Pitch"), `${value} Hz`],
        [gt("One flip"), `${Math.round(500_000 / value)} µs`],
      ],
      draw: (value) => (
        <>
          {levels}
          {wave(squareWave(12_000 / value, 6_000 / value))}
        </>
      ),
    },
  };
}

/** The one idea of a lesson as something to move: drag the control and watch what follows. */
export function LessonFigure({
  lesson,
  board,
}: {
  readonly lesson: LessonId;
  readonly board: ArduinoBoard;
}) {
  const gt = useGT();
  const figure = lessonFigures(gt, board)[lesson];
  const [value, setValue] = useState(figure.initial);
  return (
    <figure className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden className="h-auto w-full">
        {figure.draw(value)}
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <input
          type="range"
          aria-label={figure.control}
          min={figure.min}
          max={figure.max}
          step={figure.step}
          value={value}
          onChange={(event) => setValue(event.currentTarget.valueAsNumber)}
          className="h-5 min-w-32 flex-1 cursor-pointer accent-primary"
        />
        {lesson === "melody" ? (
          <Button size="xs" variant="outline" onClick={() => playTone(value)}>
            <Volume2Icon />
            {gt("Listen")}
          </Button>
        ) : null}
        <dl aria-live="polite" className="flex w-full flex-wrap gap-x-5 gap-y-1 text-xs">
          {figure.read(value).map(([label, reading]) => (
            <div key={label} className="flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono font-medium tabular-nums">{reading}</dd>
            </div>
          ))}
        </dl>
      </figcaption>
    </figure>
  );
}
