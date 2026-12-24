import { describe, expect, it } from "vite-plus/test";

import {
  baudOf,
  freeSketchName,
  isDirty,
  isStale,
  likelyPort,
  openSketch,
  receiveSketch,
  sketchCode,
} from "./sketchFile.logic";

const file = (code: string, revision: string, name = "blink") => ({
  name,
  path: `/workshop/${name}/${name}.ino`,
  code,
  revision,
  wiring: null,
  wiringBroken: false,
});
const typed = (draft: string) => ({ ...openSketch(file("old", "1")), draft });

describe("sketch in the editor", () => {
  it("shows what an agent wrote when nothing was typed", () => {
    const now = receiveSketch(openSketch(file("old", "1")), file("new", "2"));
    expect(sketchCode(now)).toBe("new");
    expect(isStale(now)).toBe(false);
  });

  it("keeps what the person typed and says the file moved on", () => {
    const now = receiveSketch(typed("mine"), file("new", "2"));
    expect(sketchCode(now)).toBe("mine");
    expect(isDirty(now)).toBe(true);
    expect(isStale(now)).toBe(true);
  });

  it("is clean again once the file holds the draft, without a new caret", () => {
    const before = typed("mine");
    const now = receiveSketch(before, file("mine", "2"));
    expect(isDirty(now)).toBe(false);
    expect(isStale(now)).toBe(false);
    expect(now.shown).toBe(before.shown);
  });

  it("drops the draft of another sketch", () => {
    expect(sketchCode(receiveSketch(typed("mine"), file("b", "1", "other")))).toBe("b");
  });
});

describe("guesses from a sketch and its board", () => {
  it("reads the speed of the serial port", () => {
    expect(baudOf("void setup() { Serial.begin(115200); }")).toBe(115_200);
    expect(baudOf("Serial2 . begin( 9600 );")).toBe(9_600);
    expect(baudOf("Serial.begin(BAUD);")).toBeNull();
  });

  it("prefers the port that names a board and skips built-in ones", () => {
    const port = (address: string, fqbn: string | null = null) => ({
      address,
      protocol: "serial",
      boardName: null,
      fqbn,
    });
    const builtIn = port("/dev/ttyS0");
    const usb = port("/dev/ttyUSB0");
    const uno = port("/dev/ttyACM0", "arduino:avr:uno");
    expect(likelyPort([builtIn, usb, uno])).toBe(uno);
    expect(likelyPort([builtIn, usb])).toBe(usb);
    expect(likelyPort([builtIn])).toBeNull();
  });

  it("finds a free name", () => {
    expect(freeSketchName("servo", [])).toBe("servo");
    expect(freeSketchName("servo", ["Servo", "servo-2"])).toBe("servo-3");
  });
});
