import type { ArduinoWiring, ArduinoWiringPart } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { ArduinoBoard } from "./arduinoBoards";

export type LessonId = "blink" | "button" | "fade" | "knob" | "distance" | "servo" | "melody";

interface LessonBuild {
  readonly code: string;
  readonly wiring: ArduinoWiring;
}
export interface ArduinoLesson {
  readonly id: LessonId;
  /** Also the first choice for the sketch's folder name. */
  readonly sketch: string;
  readonly title: string;
  readonly goal: string;
  readonly how: string;
  readonly next: string;
  /** `resolve` turns the labels and notes into the reader's language, since they go into a file. */
  readonly build: (board: ArduinoBoard, resolve: (text: string) => string) => LessonBuild;
}

const LED = msg("LED");
const LED_NOTE = msg("The long leg of the LED is the plus side.");

const ledPart = (board: ArduinoBoard, label: string): ArduinoWiringPart => ({
  type: "led",
  label,
  pins: [
    { name: "+", to: board.pins.led, via: "220Ω" },
    { name: "-", to: "GND" },
  ],
});

const volts = (board: ArduinoBoard) => (board.power === "5V" ? "5.0" : "3.3");

export const ARDUINO_LESSONS: ReadonlyArray<ArduinoLesson> = [
  {
    id: "blink",
    sketch: "blink",
    title: msg("Make a light blink"),
    goal: msg("Switch a pin on and off, and set the rhythm."),
    how: msg(
      "A pin set to OUTPUT is a switch in the board's hands. HIGH puts voltage on it and the LED lights up, LOW takes it away. delay() holds the state for that many milliseconds.",
    ),
    next: msg("Give HIGH and LOW different times and make a heartbeat."),
    build: (board, resolve) => ({
      code: `const int LED_PIN = ${board.pins.led};
const int PAUSE_MS = 500;

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(PAUSE_MS);
  digitalWrite(LED_PIN, LOW);
  delay(PAUSE_MS);
}
`,
      wiring: { parts: [ledPart(board, resolve(LED))], notes: [resolve(LED_NOTE)] },
    }),
  },
  {
    id: "button",
    sketch: "button_light",
    title: msg("Read a button"),
    goal: msg("Turn the light on only while a button is held."),
    how: msg(
      "INPUT_PULLUP holds the pin at HIGH through a resistor inside the chip. Pressing the button ties the pin to ground, so it reads LOW. Without that resistor the pin floats and reads noise.",
    ),
    next: msg("Make one press switch the light on and the next one switch it off."),
    build: (board, resolve) => ({
      code: `const int LED_PIN = ${board.pins.led};
const int BUTTON_PIN = ${board.pins.button};

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
}

void loop() {
  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  digitalWrite(LED_PIN, pressed ? HIGH : LOW);
}
`,
      wiring: {
        parts: [
          ledPart(board, resolve(LED)),
          {
            type: "button",
            label: resolve(msg("Button")),
            pins: [
              { name: "1", to: board.pins.button },
              { name: "2", to: "GND" },
            ],
          },
        ],
        notes: [resolve(LED_NOTE)],
      },
    }),
  },
  {
    id: "fade",
    sketch: "fade",
    title: msg("Dim a light"),
    goal: msg("Set brightness with a pin that only knows on and off."),
    how: msg(
      "analogWrite() switches the pin hundreds of times a second. The longer it stays on in each round, the brighter the LED looks. That share is called the duty cycle, from 0 to 255.",
    ),
    next: msg("Fade in fast and out slowly, like breathing."),
    build: (board, resolve) => ({
      code: `const int LED_PIN = ${board.pins.led};

int brightness = 0;
int step = 5;

void setup() {
  Serial.begin(9600);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  analogWrite(LED_PIN, brightness);
  Serial.print("brightness:");
  Serial.println(brightness);

  brightness += step;
  if (brightness <= 0 || brightness >= 255) {
    step = -step;
  }
  delay(30);
}
`,
      wiring: { parts: [ledPart(board, resolve(LED))], notes: [resolve(LED_NOTE)] },
    }),
  },
  {
    id: "knob",
    sketch: "knob_reader",
    title: msg("Measure a voltage"),
    goal: msg("Read a knob and watch its value as a live chart."),
    how: msg(
      "The knob splits the supply in two, and its middle leg carries the part you dial in. analogRead() turns that voltage into a number, so half a turn gives half of the full scale.",
    ),
    next: msg("Use the reading to set how fast the light blinks."),
    build: (board, resolve) => ({
      code: `const int KNOB_PIN = ${board.pins.analog};
const float SUPPLY_VOLTS = ${volts(board)};
const float FULL_SCALE = ${board.analogMax}.0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int reading = analogRead(KNOB_PIN);
  float voltage = reading * SUPPLY_VOLTS / FULL_SCALE;

  Serial.print("reading:");
  Serial.print(reading);
  Serial.print(" voltage:");
  Serial.println(voltage);
  delay(100);
}
`,
      wiring: {
        parts: [
          {
            type: "potentiometer",
            label: resolve(msg("Knob")),
            pins: [
              { name: "1", to: board.power },
              { name: "2", to: board.pins.analog },
              { name: "3", to: "GND" },
            ],
          },
        ],
        notes: [resolve(msg("The middle leg of the knob goes to the analog pin."))],
      },
    }),
  },
  {
    id: "distance",
    sketch: "distance_meter",
    title: msg("Measure distance with sound"),
    goal: msg("Time an echo and turn it into centimetres."),
    how: msg(
      "The sensor sends a click too high to hear and holds ECHO at HIGH until it comes back. Sound needs about 58 microseconds for every centimetre there and back, so distance is time divided by 58.",
    ),
    next: msg("Add a buzzer that beeps faster as something comes closer."),
    build: (board, resolve) => ({
      code: `const int TRIG_PIN = ${board.pins.trigger};
const int ECHO_PIN = ${board.pins.echo};

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  // No echo within 30 ms means nothing is in range.
  unsigned long echo = pulseIn(ECHO_PIN, HIGH, 30000);
  if (echo > 0) {
    Serial.print("distance:");
    Serial.println(echo / 58.0);
  }
  delay(100);
}
`,
      wiring: {
        parts: [
          {
            type: "ultrasonic",
            label: resolve(msg("Distance sensor")),
            pins: [
              { name: "VCC", to: board.power },
              { name: "TRIG", to: board.pins.trigger },
              { name: "ECHO", to: board.pins.echo },
              { name: "GND", to: "GND" },
            ],
          },
        ],
        notes:
          board.power === "5V"
            ? []
            : [
                resolve(
                  msg(
                    "Use the HC-SR04P, which runs on 3.3 V. The older HC-SR04 answers with 5 V and can damage this board.",
                  ),
                ),
              ],
      },
    }),
  },
  {
    id: "servo",
    sketch: "servo_sweep",
    title: msg("Turn a servo"),
    goal: msg("Send an arm to an exact angle."),
    how: msg(
      "A servo listens for a pulse 50 times a second. The width of the pulse is the angle: short for one end, long for the other. The servo library turns degrees into that width for you.",
    ),
    next: msg("Point the arm with the knob from the voltage lesson."),
    build: (board, resolve) => ({
      code: `#include <${board.fqbn.startsWith("esp32:") ? "ESP32Servo" : "Servo"}.h>

const int SERVO_PIN = ${board.pins.servo};

Servo arm;

void setup() {
  Serial.begin(9600);
  arm.attach(SERVO_PIN);
}

void moveTo(int angle) {
  arm.write(angle);
  Serial.print("angle:");
  Serial.println(angle);
  delay(20);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 2) moveTo(angle);
  for (int angle = 180; angle >= 0; angle -= 2) moveTo(angle);
}
`,
      wiring: {
        parts: [
          {
            type: "servo",
            label: resolve(msg("Servo")),
            pins: [
              { name: "PWM", to: board.pins.servo },
              { name: "VCC", to: board.usbPower },
              { name: "GND", to: "GND" },
            ],
          },
        ],
        notes: [
          resolve(
            msg(
              "One small servo can run from the board. Give bigger ones their own 5 V supply and join the grounds.",
            ),
          ),
        ],
      },
    }),
  },
  {
    id: "melody",
    sketch: "melody",
    title: msg("Play a melody"),
    goal: msg("Turn numbers into notes on a buzzer."),
    how: msg(
      "tone() flips the pin on and off at the speed you ask for, and the buzzer moves the air with it. 440 flips a second is the note A, and doubling the number goes up one octave.",
    ),
    next: msg("Write the first bar of a song you know."),
    build: (board, resolve) => ({
      code: `const int BUZZER_PIN = ${board.pins.buzzer};
const int NOTES[] = { 262, 294, 330, 349, 392, 440, 494, 523 };
const int NOTE_MS = 250;

void setup() {
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  for (int note : NOTES) {
    tone(BUZZER_PIN, note);
    delay(NOTE_MS);
    noTone(BUZZER_PIN);
    delay(40);
  }
  delay(1500);
}
`,
      wiring: {
        parts: [
          {
            type: "buzzer",
            label: resolve(msg("Buzzer")),
            pins: [
              { name: "+", to: board.pins.buzzer, via: "100Ω" },
              { name: "-", to: "GND" },
            ],
          },
        ],
        notes: [resolve(msg("Use a passive buzzer. An active one only knows a single note."))],
      },
    }),
  },
];
