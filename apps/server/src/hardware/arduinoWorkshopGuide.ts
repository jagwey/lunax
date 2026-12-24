import { ARDUINO_PART_TYPES } from "@t3tools/contracts";

/** `AGENTS.md` of the workshop folder: how every agent working there finds its way. */
export const ARDUINO_WORKSHOP_GUIDE = `# Arduino workshop

This folder is the user's Arduino workshop in Lunax. Every sketch is a folder that holds an
\`.ino\` file of the same name, and Lunax shows, compiles, uploads and monitors it from there.

\`\`\`
materials.json
my-sketch/
  my-sketch.ino
  wiring.json
\`\`\`

## Rules

- Name a sketch with letters, digits, \`-\` and \`_\` only.
- Write for the board and pins the user named. If they named no pins, pick safe ones for that board
  and avoid its boot, flash and serial pins.
- Give every pin a named constant at the top, such as \`const int LED_PIN = 9;\`.
- Prefer \`millis()\` over long \`delay()\` calls once a sketch does more than one thing.
- Print readings as \`name:value\` pairs, such as \`temperature:23.4 humidity:51\`: Lunax plots them.
- Keep the wiring safe: a resistor for every LED, a transistor and a flyback diode for motors and
  bare relays, a separate supply with a shared ground for servos, and a voltage divider where a 5 V
  signal meets a 3.3 V board. Never wire mains voltage; say that it needs a qualified person.
- Compile before you say it works: \`arduino-cli compile -b <fqbn> <sketch folder>\`. If
  \`arduino-cli\` is not on the PATH, the prompt says where Lunax keeps it. If it is not installed,
  say so and point to the install button.
- When a header is missing, install its library: \`arduino-cli lib install "<name>"\`.
- On an ESP32 that is plugged in by its own USB, \`Serial\` stays silent unless the FQBN has
  \`CDCOnBoot=cdc\`. Say so when the monitor stays empty.
- Do not upload to a board unless the user asks for it. Lunax has a button for that.

## wiring.json

Lunax draws this file as the sketch's wiring diagram. Keep it true to the code.

\`\`\`json
{
  "parts": [
    {
      "type": "led",
      "label": "Status light",
      "pins": [
        { "name": "+", "to": "9", "via": "220Ω" },
        { "name": "-", "to": "GND" }
      ]
    }
  ],
  "notes": ["The long leg of the LED is the plus side."]
}
\`\`\`

- \`type\` is one of: ${ARDUINO_PART_TYPES.join(", ")}. Use \`module\` for anything else.
- \`name\` is the part's own leg, as printed on it.
- \`to\` is the board pin, as printed on the board: \`9\`, \`A0\`, \`GPIO4\`, \`GND\`, \`5V\`, \`3V3\`.
- \`via\` is a small part that sits on the wire. Leave it out for a plain wire.
- Write \`label\` and \`notes\` in the user's language.

When the user asks for a part in the diagram:

1. Find out exactly which part it is. Look up its datasheet or the maker's page for its pins,
   supply voltage and logic level. Do not guess them; if two versions differ, say which one you took.
2. If the sketch has no \`wiring.json\` yet, write one from its code first. Pick free, safe pins on the user's board and add the part to \`wiring.json\`. Keep the other parts
   as they are.
3. Change the code only if the user asked for that too. Otherwise offer it in one sentence.
4. If the board and the part cannot work together as they are, say so before you draw it.

## materials.json

The parts the user owns, and the ones still to buy. Read it before you choose parts.

\`\`\`json
{
  "materials": [
    { "name": "ESP32-S3 N16R8 dev board", "quantity": 1 },
    { "name": "Resistor 220Ω", "quantity": 50 },
    {
      "name": "MG996R servo",
      "quantity": 1,
      "status": "buy",
      "note": "For the arm. The SG90 you have is too weak for it."
    }
  ]
}
\`\`\`

- Build with what is on the list. If the exact part is not there but a similar one is, use that one
  and say what changes: pins, voltage, library, range or accuracy.
- If nothing on the list can do the job, say plainly that the user has to buy it, name one common
  and cheap part, and add it with \`"status": "buy"\` and the reason in \`note\`.
- When the user gives you a list, an order or a shopping cart, turn it into entries: one per part,
  with a short name that keeps the model number and the value, and the quantity in pieces, so a pack
  of 100 counts as 100. Leave out prices, shipping and shop names. Add to what is there, raise the
  quantity of a part that is already listed, and never drop an entry the user did not mention.
- The user says whether they have the parts or still have to buy them. If they do not, a cart is
  \`"status": "buy"\` and an order is theirs.
- If a line is unclear, keep it as written and ask about it at the end.
`;
