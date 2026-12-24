import type { ArduinoLine } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  ARDUINO_BOARDS,
  boardOf,
  boardOnPort,
  coreOf,
  findBoards,
  MORE_ARDUINO_BOARDS,
} from "./arduinoBoards";
import { wiringFromCode } from "./arduinoPins";
import { panelTicks, plotPanels, serialPlot, serialValues } from "./serialSeries";
import { layoutWiring, wireKind } from "./wiringLayout";

const board = (text: string, seq = 0): ArduinoLine => ({ seq, source: "board", text });

describe("wiringFromCode", () => {
  it("reads parts from the pins a sketch names", () => {
    const wiring = wiringFromCode(
      `#include <Servo.h>
      const int STATUS_LED_PIN = 9; // pinMode(3, OUTPUT)
      #define BUTTON_PIN 2
      Servo doorServo;
      void setup() {
        pinMode(STATUS_LED_PIN, OUTPUT);
        pinMode(BUTTON_PIN, INPUT_PULLUP);
        doorServo.attach(6);
      }`,
      "5V",
    );
    expect(wiring?.parts.map((part) => [part.type, part.label, part.pins[0]?.to])).toEqual([
      ["led", "status led", "9"],
      ["button", "button", "2"],
      ["servo", "door servo", "6"],
    ]);
  });

  it("joins a trigger and an echo pin into one distance sensor", () => {
    const wiring = wiringFromCode(
      `const int TRIG_PIN = 7; const int ECHO_PIN = 8;
      void loop() { digitalWrite(TRIG_PIN, HIGH); pulseIn(ECHO_PIN, HIGH); }`,
      "5V",
    );
    expect(wiring?.parts).toHaveLength(1);
    expect(wiring?.parts[0]).toMatchObject({ type: "ultrasonic" });
  });

  it("says nothing about a sketch without pins", () => {
    expect(wiringFromCode("void setup() {} void loop() {}", "5V")).toBeNull();
  });
});

describe("serial values", () => {
  it("reads named values, plain rows and nothing from words", () => {
    expect([...serialValues("temperature:23.4 humidity: 51")]).toEqual([
      ["temperature", 23.4],
      ["humidity", 51],
    ]);
    expect([...serialValues("12, -3.5")]).toEqual([
      ["1", 12],
      ["2", -3.5],
    ]);
    expect(serialValues("Ready!").size).toBe(0);
  });

  it("gives series of very different sizes a chart each", () => {
    const near = serialPlot([board("a:10 b:20", 1), board("a:12 b:22", 2)]);
    expect(plotPanels(near)).toEqual([["a", "b"]]);
    const far = serialPlot([board("volts:3.2 raw:900", 1), board("volts:3.1 raw:880", 2)]);
    expect(plotPanels(far)).toEqual([["volts"], ["raw"]]);
  });

  it("covers the values with round steps", () => {
    const plot = serialPlot([board("a:3"), board("a:97")]);
    const ticks = panelTicks(plot, ["a"]);
    expect(ticks[0]).toBeLessThanOrEqual(3);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(97);
    expect(ticks).toEqual([0, 50, 100]);
    expect(panelTicks(serialPlot([board("a:5")]), ["a"]).length).toBeGreaterThan(1);
  });
});

describe("boards", () => {
  it("lists every board once", () => {
    const all = [...ARDUINO_BOARDS, ...MORE_ARDUINO_BOARDS].map((board) => board.fqbn);
    expect(all.filter((fqbn, index) => all.indexOf(fqbn) !== index)).toEqual([]);
  });

  it("finds a module by its memory, in the order people write it", () => {
    for (const query of ["N16R8", "r8m16", "r8n16 s3", "S3 16MB 8MB"]) {
      expect(findBoards(query).map((board) => board.name)).toContain("ESP32-S3 N16R8 / N16R16");
    }
    expect(findBoards("")).toBe(ARDUINO_BOARDS);
    expect(findBoards("no such board")).toEqual([]);
  });

  it("does not take the family an ESP32 port reports for its board", () => {
    expect(boardOnPort({ fqbn: "esp32:esp32:esp32_family" })).toBeNull();
    expect(boardOnPort({ fqbn: "arduino:avr:uno" })).toBe("arduino:avr:uno");
    expect(boardOnPort(null)).toBeNull();
  });

  it("finds a board with options and its package", () => {
    expect(boardOf("esp32:esp32:esp32:PSRAM=enabled")?.name).toBe("ESP32 Dev Module");
    expect(boardOf("arduino:avr:nano:cpu=atmega328old")?.name).toContain("old bootloader");
    expect(coreOf("arduino:avr:uno")).toBe("arduino:avr");
    expect(new Set(ARDUINO_BOARDS.map((entry) => entry.fqbn)).size).toBe(ARDUINO_BOARDS.length);
  });
});

describe("layoutWiring", () => {
  const wiring = {
    parts: [
      {
        type: "led",
        label: "Light",
        pins: [
          { name: "+", to: "9", via: "220Ω" },
          { name: "-", to: "GND" },
        ],
      },
      {
        type: "ultrasonic",
        label: "Distance",
        pins: [
          { name: "VCC", to: "5V" },
          { name: "TRIG", to: "7" },
          { name: "ECHO", to: "8" },
          { name: "GND", to: "gnd" },
        ],
      },
      {
        type: "display",
        label: "Screen",
        pins: [
          { name: "VCC", to: "5V" },
          { name: "SDA", to: "A4" },
          { name: "SCL", to: "A5" },
          { name: "GND", to: "GND" },
        ],
      },
    ],
  };

  it("draws one line for a pin that several legs share", () => {
    const layout = layoutWiring(wiring);
    expect(layout.wires).toHaveLength(10);
    expect(layout.rails.map((rail) => rail.kind)).toEqual(["power", "ground"]);
    expect(layout.boardPins.map((pin) => pin.pin)).toEqual([
      "5V",
      "9",
      "7",
      "8",
      "A4",
      "A5",
      "GND",
    ]);
    expect(layout.wires.filter((wire) => wire.joint !== null)).toHaveLength(5);
  });

  it("keeps signal wires from crossing each other", () => {
    const layout = layoutWiring(wiring);
    const segments = layout.wires
      .filter((wire) => wire.joint === null)
      .map((wire) => {
        const pin = layout.boardPins.find((entry) => entry.pin === wire.to)!;
        const [part, leg] = wire.id.split(":").map(Number);
        const end = layout.parts[part!]!.pins[leg!]!;
        const lane = Number(/Q(\d+(?:\.\d+)?)/.exec(wire.path)?.[1] ?? end.x);
        return { pin, end, lane };
      });
    for (const a of segments) {
      for (const b of segments) {
        if (a === b) continue;
        // `a`'s run from the board crosses `b`'s lane.
        const inLane = (y: number) =>
          y > Math.min(b.pin.y, b.end.y) && y < Math.max(b.pin.y, b.end.y);
        expect(b.lane < a.lane && inLane(a.pin.y)).toBe(false);
        expect(b.lane > a.lane && inLane(a.end.y)).toBe(false);
      }
    }
  });

  it("tells power and ground from signals", () => {
    expect(["5V", "3V3", "VIN", "3.3V"].map(wireKind)).toEqual(Array(4).fill("power"));
    expect(["GND", "gnd2"].map(wireKind)).toEqual(["ground", "ground"]);
    expect(["A0", "13", "SDA", "GPIO4"].map(wireKind)).toEqual(Array(4).fill("signal"));
  });
});
