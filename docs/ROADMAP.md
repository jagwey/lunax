# Lunax roadmap

3.0.0 is the Lunax dashboard with Lunax chrome, local gestures, the device bus, PC control, and ADB. Later hardware is specified here so the firmware sketches match the parts.

## v3.1 arc reactor

- Board: ESP32-S3.
- Light: WS2812B ring, 24 to 35 LEDs.
- Power: 5V, 2–3A supply. Do not power the ring from the USB port alone.
- Data: 330 ohm resistor in series, 1000 µF capacitor across the strip, 3.3V to 5V level shifter.
- Case: diffuser so the ring reads as one glow.
- Behavior already in 3.0.0: mode colors from the state bus, fixed privacy color while the camera or mic is live, focus color for the remaining time, idle if the socket goes quiet for 3 seconds.

## v3.2 desk robot

- Board: ESP32-S3.
- Motion: two MG90S servos on a PCA9685. Separate 5V servo supply, common ground.
- Face: GC9A01 round display.
- Look-at uses the hand (and, when enabled, face) point already published on the bus.

## Later

- Spoken morning and evening briefing.
- Dev mode: "Lunax, son PR" opens the current pull request.
- A workout summary pulled from the watch.

## Acceptance already measured in 3.0.0

- Gesture to action is logged and flagged when it is not under 150 ms (`rei/metrics.py`, `POST /rei/metrics`).
- Mock arc and mock robot receive bus snapshots (Cihazlar panel, no hardware).
- Arc reactor firmware falls back to idle on disconnect (`firmware/arc_reactor/arc_reactor.ino`).
- MediaPipe runs the lite hand model at 15 fps. This PC has 8 GB of RAM; the delegate is CPU so the GPU is left for everything else.
- Face presence stays off. A second face model is not shipped; turn it on in `gestures.json` only after a lite model is added under `dashboard/vendor/mediapipe/`.
