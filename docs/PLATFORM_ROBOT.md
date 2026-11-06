# Robot Engine / Robot Studio

Evaluation and local verification: 2026-11-05. Robot operation is optional and disconnected at startup. No physical port was opened, actuator moved or firmware flashed during this implementation.

## Delivered software

`rei/robot.py` contains the protocol adapter, strict command validation and executable state simulation. `desktop/ui/robot_studio.py` supplies the live Qt controls, worker queue, sensor/status view and animated face. `firmware/rei_robot/rei_robot.ino` is an **uncompiled, unflashed reference** targeting the Mega 2560, with actuators disabled by default. Firmware compilation and board qualification are separate pending steps.

Simulation genuinely changes state and returns a matching ACK: servo channel 0 changes from 90 to 45, RGB/LED change, motors expire, ESTOP latches and reset is explicit. Simulated sensor readings are marked simulated. They are not measured physical values. Motor expiry is evaluated when the simulation processes the next transaction; UI status polling is 700 ms, so this is not a real-time motor model.

The six face states are idle, listening, thinking, speaking, error and sleeping. Qt paints and animates them locally; no model or network call is needed. A selected desktop monitor can display a fullscreen face; Escape closes it. A mini HDMI panel must first appear as a Windows monitor. This is display output, not an Arduino-driven HDMI renderer. Physical panel, multiple-monitor scaling and unplug behavior remain unverified.

## Integration contract

```python
from rei.robot import RobotController
robot = RobotController(approve=host_confirmation_callback)
robot.connect_simulation()
ack = robot.command("servo", channel=0, angle=45)
assert ack["simulated"] and ack["state"]["servos"]["0"] == 45
robot.emergency_stop()
robot.close()
```

The callback receives a concrete port/action/argument description and must return exactly `True`. Missing callbacks, strings and other truthy values deny access. Simulation is local and needs no physical approval. Serial connection itself and every physical state mutation require approval through the existing host policy. Observation and emergency stopping bypass mutation approval. Servo/motor commands also require an explicitly confirmed physical stop/mechanical-limit interlock. Checking the box records the user's assertion; software cannot verify wiring.

`RobotStudio(approve=None, parent=None)` takes the same callback. Its `.emergency_stop()` and `.shutdown()` hooks are nonblocking for the GUI. The worker performs all ordinary I/O. Shutdown synchronously invalidates in-flight approvals, then attempts stop and disconnect in the background. Retained worker references prevent a live QThread from being destroyed with its widget. A callback that never returns can retain its worker; it cannot issue a delayed movement after shutdown.

Controller methods: `discover()`, `connect_simulation()`, `connect_serial(port, safety_confirmed=False)`, `command(action, **args)`, `snapshot()`, `events()`, `disconnect()`, `emergency_stop()`, `cancel_pending()`, `close()`. Closing permanently retires the controller. Reconnecting is manual and creates no movement replay. A serial status handshake failure closes the connection. Discovery inspects port metadata only and does not establish a connection.

`RobotGraphAdapter(controller)` shares the UI's controller. It creates its one-thread pool only on first execution; the queue is bounded to eight unfinished jobs and retains at most about forty recent finished results. Payloads are `{"action":"servo","arguments":{"channel":0,"angle":45}}`; explicit `connect_simulation` and `disconnect` are supported. Physical connection remains in Robot Studio. Physical graph actions are ASK, simulation is MONITOR, and every actual physical mutation still passes the controller's host approval. Cancellation/deadline immediately latch stop, invalidate pending approval and request an independent ESTOP without replay. Only a real matching ACK verifies commands; disconnect verifies actual disconnected state. Graph status never reports a cancelled/timed-out command as verified. Register this optional adapter on demand, not during application startup.

## Serial protocol

115200 baud, default 8-N-1, UTF-8 JSON object per newline. Example request:

```json
{"id":"0123456789abcdef0123456789abcdef","command":"servo","arguments":{"channel":0,"angle":45}}
```

Device acknowledgement:

```json
{"id":"0123456789abcdef0123456789abcdef","ack":true,"state":{"estopped":false,"servos":{"0":45}}}
```

Sensor event:

```json
{"event":"sensor","values":{"distance_cm":21.5,"stop_switch":false}}
```

Only a matching outstanding string ID and JSON boolean ACK complete a request. Unknown/stale IDs, malformed JSON and oversized or truncated lines do not complete a different request. Receive frames are limited to 4096 bytes; the reference firmware accepts request lines below 384 bytes. Numeric sensor data and identifiers are sanitized and the latest event buffer is capped at 100. Device text is data: it never authorizes tools, changes permissions or becomes executable code.

The action allowlist is status, estop, reset, servo, motor, led, rgb and face. Extra or missing arguments fail before output. Channels are integer 0–3; the reference firmware supports two motor channels only. Host physical servo angles are 45–135 degrees, simulation allows 0–180; reference firmware servo angles are whole degrees. Motor speed is at most ±35 percent with an explicit 1–1000 ms duration. RGB channels are integers 0–255; LED takes `value: true/false`. Face values come from the six-state allowlist. NaN, infinity, boolean numbers and unknown commands are rejected.

There are at most 8 outstanding protocol requests and 12 queued UI jobs. Normal ACK timeout is 2 seconds, ESTOP 0.3 seconds, serial read timeout 0.1 seconds and write timeout 0.3 seconds. No automatic retry is permitted for movement. An ACK timeout is an uncertain outcome: the device may already have acted. The GUI asks for a new explicit operation rather than replaying it. ESTOP has an independent write path so it does not wait behind a normal ACK. Connection epochs reject late ACKs and approvals after stop/disconnect/shutdown. A device-reported stop latches locally; only an explicit approved reset can clear it.

## Current dependency evaluation

**pySerial:** the published stable package is 3.5, released 2020-11-23. PyPI identifies Windows support and a BSD license; upstream identifies BSD-3-Clause. The release age warrants real Windows USB-driver/board qualification rather than assuming current Python validation from classifiers. [Published package](https://pypi.org/project/pyserial/), [upstream metadata](https://raw.githubusercontent.com/pyserial/pyserial/master/pyproject.toml).

Current upstream metadata declares Python >=3.10 and classifies 3.10–3.14, distinct from the published 3.5 release's older classifiers. Upstream metadata updates show ongoing repository changes, but do not establish support response times or a new stable release. REI unit tests ran on Python 3.13; Qt simulation ran on Python 3.12. These tests do not validate the real pySerial package/driver path. [Current upstream metadata](https://raw.githubusercontent.com/pyserial/pyserial/master/pyproject.toml).

pySerial is pure Python with a small published wheel (~90.6 kB), suitable for an optional serial adapter. REI imports it only when discovering or connecting physical serial hardware. It is not required for startup, simulation or face display, and was not installed for this work. A deliberate robot-enabled build can add `pyserial==3.5` and retain its license notices. The adapter adds one reader thread only while serial is open; Robot Studio uses one queue worker and an occasional bounded ESTOP thread. Idle animation is ~14 frames/second, paused while hidden. These are implementation bounds, not measured hardware/RAM benchmarks. [Distribution metadata](https://pypi.org/project/pyserial/).

The official API supports Windows COM ports, timeouts and 115200 baud. Opening a port may change RTS/DTR and reset attached boards, which is why connection itself is approved and the firmware must boot with outputs disabled. Port discovery does not prove the connected device is an Arduino or trustworthy. [pySerial API](https://pyserial.readthedocs.io/en/latest/pyserial_api.html).

**Arduino ecosystem:** official Servo metadata currently reports 1.3.0 with broad board architecture support; it uses hardware timers, so a board-specific pin/timer audit is necessary. Servo is LGPL-2.1-or-later; preserve notices and assess distribution obligations if bundling compiled firmware. ArduinoJson 7.x currently reports 7.4.2, architecture-independent and MIT-licensed; the reference uses its v7 API. No Arduino toolchain/library was installed or bundled. [Servo metadata](https://raw.githubusercontent.com/arduino-libraries/Servo/master/library.properties), [Servo license](https://github.com/arduino-libraries/Servo/blob/master/LICENSE.txt), [ArduinoJson metadata](https://raw.githubusercontent.com/bblanchon/ArduinoJson/7.x/library.properties), [ArduinoJson license](https://raw.githubusercontent.com/bblanchon/ArduinoJson/7.x/LICENSE.txt).

An Arduino is not a Windows Python runtime: it runs separately compiled firmware and accepts a narrow serial protocol. No Arduino library executes in the desktop startup path. USB bridges/drivers and Windows 11 behavior vary by actual board. The reference Mega pin map reserves servo 6–9, motor PWM 4/5, motor direction 22/23, RGB 10–12 and supervised stop input 26; this map must be checked against the exact board, timer selection, motor driver and wiring before enabling outputs.

## Hardware stop and firmware boundary

A physical emergency switch must independently interrupt actuator power using correctly rated circuitry. USB, host software, ACKs and a microcontroller input are not a replacement for this circuit. On the reference board, an additional normally closed stop contact to ground is supervised on pin 26 with pull-up: open/broken wire means stopped. Boot is latched stopped; explicit reset requires the contact closed. Stop zeroes motor PWM, detaches servos and clears lights. Servo detachment does not guarantee holding a load; design the mechanism for loss of power. The 45–135 range is a conservative host policy, not proof that a particular linkage is safe.

The reference has a 1500 ms communication watchdog, individual motor deadlines, bounded receive work and duplicate-ID rejection. Outputs remain disabled at compile time (`REI_ENABLE_ACTUATORS 0`); RGB/servo/motor commands return rejection in this configuration. LED_BUILTIN and face metadata still work after reset. Enabling actuators is a manual firmware build choice following board-specific review. A0 is reported as a raw analog reading; it is not calibrated distance/temperature. ACK confirms command processing and reported state, not physical position; encoders/sensors are required to establish actual motion.

Motor/servo supplies and drivers must be selected for the actual load. Arduino's official guidance notes that servo current may exceed board supply capability and that an external supply must share the signal ground. No load rating is inferred from a USB connection. [Arduino power guidance](https://support.arduino.cc/hc/en-us/articles/360017053760-Troubleshoot-servo-motors).

## Verification evidence

- PASS: `py -3.13 -m unittest discover -s tests -p test_robot.py -v` — 11 tests, including state-changing servo45 simulation, motor expiry, validation, exact-True approval, per-target physical approval with fake serial, timeout/no retry, malformed/stale ACKs, numeric sensor bounds, late reset ACK after ESTOP, shutdown during approval, reconnect without replay, actual graph ACK execution, deadline stop before application and cancellation during physical approval.
- PASS: `scripts/robot_ui_smoke.py` in the existing PySide6 Python 3.12 environment — actual QWidget creation/rendering of all six face states, servo45 simulation, selected-screen face window, ESTOP, continued UI heartbeat ticks, asynchronous shutdown measured <0.001 second. Failure labels survive snapshot-only updates and clear on successful ACK. No serial discovery or port open was called.
- SKIP: physical Arduino discovery/connect, real pySerial Windows driver compatibility, board reset timing, servo/motor/sensor measurements, firmware compile/flash, physical stop circuit, mini HDMI hardware and multi-monitor DPI/unplug testing. `arduino-cli` was not available. No physical acceptance claim is made.

Run the simulation checks without hardware. Physical acceptance should start with actuator power disconnected, verify the stop circuit and pin map, compile/flash the reference on the selected board, and then test one bounded actuator with suitable support and sensor feedback. That stage requires the physical device and its operator.
