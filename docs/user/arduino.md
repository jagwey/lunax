# Arduino

Write, wire, compile and upload sketches for Arduino, ESP32, ESP8266 and Pico boards from one page. Open it with **Arduino** in the sidebar, from the command palette, or from the Lunax control center.

The board plugs into the computer your Lunax server runs on. A phone or another PC connected to that server can use the page too.

## First time

Press **Install the Arduino tool**. Lunax downloads Arduino's own `arduino-cli`, checks the file against Arduino's published checksum and keeps it in its own data folder. An `arduino-cli` you already have is used instead.

Each board family then needs its support package once. Lunax offers the button when a build asks for it. The ESP32 package is large, so the first install takes a while.

On Linux your user must be allowed to open serial ports. If an upload says permission denied, add yourself to the `dialout` group (`uucp` on Arch) and sign in again.

## Pick a board

The board list searches by name and by memory, so `N16R8`, `R8M16`, `S3` or `Nano` all work. `N16R8` means 16 MB flash and 8 MB PSRAM; the shop name `R8M16` is the same thing the other way round, and picking the right one sets both for you.

An Uno or Mega names itself when you plug it in. Most ESP32 boards only say "ESP32", so pick the exact one yourself. STM32, Teensy and ATtiny boards are not in the list.

## Bench

- **Write the code** turns a sentence into a sketch. **Work as a team** splits the job between your [agent roles](./agent-roles.md).
- **Compile** and **Upload** run on the open sketch. When a build fails, the panel names what is missing and offers to install it, or hands the error to an agent.
- **Monitor** shows what the board prints and lets you write back. **Graph** plots lines such as `temperature:23.4`.
- The chat beside the sketch is an ordinary Lunax thread in the Arduino project, with its own model picker.

## Wiring diagram

The diagram is drawn from `wiring.json` in the sketch's folder, or from the code when there is none. Name a part under the diagram, or say it in the chat ("add an HC-SR04 to the diagram"), and an agent looks up its real pins, picks free ones on your board and draws it. It does not change your code unless you ask.

Agents make mistakes with pins and voltages. Compare the diagram with the part in your hand before you connect power, and never wire mains voltage from it.

## Parts

**Parts** holds what you own and what you still need to buy. Add a part by hand, or paste an order, a shopping cart or a plain sentence and an agent sorts it into the list.

Agents build from this list. When something is missing they use the closest part you have and say what changes, or put the right part under **To buy**.

## Lessons

Short lessons with moving pictures: blink, button, dimming, voltage, distance, servo and sound. Each one shows a photo of the part, then the wiring and code for the board you picked.

## Where the files are

Sketches live in `projects/arduino-workshop` inside the Lunax data folder (`~/.lunax/app` for the desktop app), one folder per sketch with its `.ino` and `wiring.json`. `materials.json` holds the parts list. They are plain files, so the Arduino IDE opens the same sketches.
