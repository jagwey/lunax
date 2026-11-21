# Lunax devices

Lunax talks to local hardware with one JSON line per message. Nothing here is exposed to the public internet unless you set `REI_EXPOSE_PUBLIC=1`.

## Bus

States: `idle`, `listening`, `thinking`, `speaking`, `gesture`, `alert`.

The dashboard, the arc reactor, and the desk robot all read the same snapshot (`GET /rei/state`). Privacy (`camera`, `mic`, `hard_mute`) and focus (`active`, `remaining_s`, `total_s`) ride on that snapshot.

While the camera or the mic is live, and hard-mute is off, the reactor color is fixed `#ff2a2a`. During focus mode the color tracks the time left (green, then amber, then red). A hard mute (`Ctrl+Shift+M`, or thumbs down) turns the camera and the mic off.

## Envelope

```json
{"v":1,"type":"hello","id":"arc-1","kind":"arc_reactor"}
{"v":1,"type":"state","mode":"listening","color":"#1f8a4c","brightness":0.75,"privacy_live":true,"focus_remaining_s":0}
{"v":1,"type":"command","command":"estop"}
```

`estop` is the only motor stop. Say "Lunax dur" and make a fist, or press E-stop in Cihazlar. It centers the servos and drops the ring. It does not ask for a confirmation.

## Transports

- Wi-Fi: the board opens `ws://<pc>:7777/rei/devices/ws?rei_token=...` (ESP32, ESP32-S3).
- USB serial: 115200 baud, one JSON object per line. `pyserial` is optional.

The device id must be listed in `rei/config.json` `allowlist`. `mock-arc` and `mock-robot` are on that list so the panel works with no hardware. Add `arc-1` or `robot-1` before a real board can take commands.

## Reference drivers

- `devices/arc_reactor.py` — LED ring modes driven by the bus. If the link is quiet for 3 seconds the firmware returns to idle (`firmware/arc_reactor/arc_reactor.ino`).
- `devices/desk_robot.py` — pan/tilt from the hand/face point, plus a face expression (`firmware/desk_robot/desk_robot.ino`).

Sketches are not compiled in CI.

## Network

`REI.bat` sets `REI_HOST=0.0.0.0` so phones on the same LAN can open the dashboard, and `REI_REQUIRE_TOKEN=1`. Requests whose peer address is a public IP are refused. Loopback and private ranges are allowed.

To open Lunax to the internet (not the default):

```
set REI_EXPOSE_PUBLIC=1
```

The token file is `%USERPROFILE%\.rei\token` (or `~/.rei/token`). The browser on this PC can read it from `GET /rei/token`. Another machine needs `?rei_token=` in the URL once; the cookie is then stored.

`confirm_actions` in `rei/config.json` is `false`. Set it to `true` if you want shell, files, input, and power to wait for `"confirm": true`.
