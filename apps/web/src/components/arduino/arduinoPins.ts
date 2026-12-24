import type { ArduinoWiring, ArduinoWiringPart, ArduinoWiringPin } from "@t3tools/contracts";

const PIN = String.raw`(?:A\d{1,2}|D\d{1,2}|GPIO\d{1,2}|\d{1,2}|LED_BUILTIN)`;
const CONSTANT = new RegExp(
  String.raw`(?:#define\s+(\w+)\s+(${PIN})\b)|(?:\b(?:int|byte|long|short|char|u?int(?:8|16|32)_t|gpio_num_t)\s+(\w+)\s*=\s*(${PIN})\s*;)`,
  "g",
);
const CALL =
  /\b(pinMode|digitalWrite|digitalRead|analogWrite|analogRead|tone|pulseIn)\s*\(\s*(\w+)\s*(?:,\s*(\w+))?|\b(\w+)\.attach\s*\(\s*(\w+)/g;

const withoutComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, "");

/** `STATUS_LED_PIN` and `statusLedPin` both read as "status led". */
const humanName = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\bpin\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

interface PinUse {
  readonly pin: string;
  readonly name: string;
  readonly calls: Set<string>;
  pullup: boolean;
}

const GROUND: ArduinoWiringPin = { name: "GND", to: "GND" };

function partOf(use: PinUse, power: string): ArduinoWiringPart {
  const label = use.name === "" ? `Pin ${use.pin}` : use.name;
  const wire = (type: string, pins: ReadonlyArray<ArduinoWiringPin>): ArduinoWiringPart => ({
    type,
    label,
    pins: [...pins],
  });
  const named = (pattern: RegExp) => pattern.test(use.name);
  if (use.calls.has("attach") || named(/servo/)) {
    return wire("servo", [{ name: "PWM", to: use.pin }, { name: "VCC", to: power }, GROUND]);
  }
  if (use.calls.has("tone") || named(/buzz|speaker|piezo/)) {
    return wire("buzzer", [{ name: "+", to: use.pin }, GROUND]);
  }
  if (use.pin === "LED_BUILTIN" || named(/\bled\b|light|lamp/)) {
    // The built-in LED is on the board already, so nothing hangs on it.
    if (use.pin === "LED_BUILTIN") return wire("led", [{ name: "+", to: use.pin }]);
    return wire("led", [{ name: "+", to: use.pin, via: "220Ω" }, GROUND]);
  }
  if (use.pullup || named(/button|btn|switch|buton/)) {
    return wire("button", [{ name: "1", to: use.pin }, ...(use.pullup ? [GROUND] : [])]);
  }
  if (named(/relay|role\b/)) return wire("relay", [{ name: "IN", to: use.pin }]);
  if (named(/motor/)) return wire("motor", [{ name: "IN", to: use.pin }]);
  if (named(/ldr|photo/)) return wire("ldr", [{ name: "OUT", to: use.pin }]);
  if (named(/pot\b|potentiometer|knob/)) {
    return wire("potentiometer", [{ name: "OUT", to: use.pin }]);
  }
  if (named(/dht|temp|lm35|ds18/)) return wire("temperature", [{ name: "DATA", to: use.pin }]);
  if (named(/\bpir\b|motion/)) return wire("motion", [{ name: "OUT", to: use.pin }]);
  return wire("module", [{ name: "SIG", to: use.pin }]);
}

/**
 * What a sketch without a `wiring.json` uses, read from its pin calls. The code does not say how a
 * part is powered, so a part gets only the legs its kind always has.
 */
export function wiringFromCode(code: string, power: string): ArduinoWiring | null {
  const source = withoutComments(code);
  const pins = new Map<string, string>();
  for (const [, macro, macroPin, name, pin] of source.matchAll(CONSTANT)) {
    const key = macro ?? name;
    const value = macroPin ?? pin;
    if (key !== undefined && value !== undefined) pins.set(key, value);
  }
  const uses = new Map<string, PinUse>();
  for (const [, call, argument, mode, object, attached] of source.matchAll(CALL)) {
    const word = argument ?? attached ?? "";
    const named = pins.get(word);
    const pin = named ?? (new RegExp(`^${PIN}$`).test(word) ? word : undefined);
    if (pin === undefined) continue;
    const name =
      named !== undefined ? humanName(word) : object === undefined ? "" : humanName(object);
    const use = uses.get(pin) ?? { pin, name, calls: new Set<string>(), pullup: false };
    use.calls.add(call ?? "attach");
    if (mode === "INPUT_PULLUP") use.pullup = true;
    uses.set(pin, use);
  }
  if (uses.size === 0) return null;

  const all = [...uses.values()];
  const trigger = all.find((use) => /trig/.test(use.name));
  const echo = all.find((use) => /echo/.test(use.name));
  const parts: Array<ArduinoWiringPart> = [];
  for (const use of all) {
    if (trigger !== undefined && echo !== undefined && (use === trigger || use === echo)) {
      if (use !== all.find((other) => other === trigger || other === echo)) continue;
      parts.push({
        type: "ultrasonic",
        // oxlint-disable-next-line t3code/no-untranslated-copy -- the part number printed on the sensor
        label: "HC-SR04",
        pins: [
          { name: "VCC", to: power },
          { name: "TRIG", to: trigger.pin },
          { name: "ECHO", to: echo.pin },
          GROUND,
        ],
      });
      continue;
    }
    parts.push(partOf(use, power));
  }
  return { parts: parts.slice(0, 16) };
}
