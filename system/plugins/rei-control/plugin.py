"""Rei tools for the chat model. They call the same functions as the dashboard."""
from __future__ import annotations

import json
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from rei import android, face_store, pc  # noqa: E402
from devices import registry  # noqa: E402
from devices.state_bus import BUS  # noqa: E402


def _handle(args, _ctx) -> str:
    args = args or {}
    op = str(args.get("op") or "").strip()
    blocked = None if op == "estop" else face_store.gate("phone" if op == "phone" else op)
    if blocked:
        return json.dumps(blocked, ensure_ascii=False)
    if op == "phone":
        result = android.dispatch(args.get("phone") or args)
    elif op == "estop":
        result = registry.estop_all()
    elif op == "focus":
        if args.get("stop"):
            result = BUS.stop_focus()
        else:
            result = BUS.start_focus(float(args.get("minutes") or 25))
    elif op == "device":
        result = registry.command(str(args.get("id") or ""), str(args.get("command") or ""), args.get("payload") or {})
    else:
        result = pc.dispatch(args)
    return json.dumps(result, ensure_ascii=False, default=str)


def register(ctx):
    ctx.register_tool(
        name="rei",
        description=(
            "Lunax control of THIS computer and the phone attached with adb. "
            "op is one of shell, read_file, write_file, launch, close, key, mouse, screenshot, "
            "clipboard_get, clipboard_set, volume, power, phone, device, estop, focus. "
            "Runs immediately. Set confirm_actions true in rei/config.json to require confirm=true. "
            "estop stops hardware motors (the Lunax dur + fist stop). "
            "shell needs command. read_file and write_file need path. launch needs target. "
            "close needs name. key needs text. mouse needs x, y. volume needs level 0-100. "
            "power action is shutdown, restart, or sleep. phone op is devices, connect, info, tap, "
            "swipe, text, launch, notifications, push, pull, install, uninstall, screenshot, scrcpy."
        ),
        handler=_handle,
        min_mode="readonly",
        schema={
            "type": "object",
            "properties": {
                "op": {"type": "string"},
                "command": {"type": "string"},
                "path": {"type": "string"},
                "text": {"type": "string"},
                "target": {"type": "string"},
                "name": {"type": "string"},
                "confirm": {"type": "boolean"},
                "level": {"type": "number"},
                "action": {"type": "string"},
                "x": {"type": "number"},
                "y": {"type": "number"},
                "minutes": {"type": "number"},
                "id": {"type": "string"},
            },
            "required": ["op"],
        },
    )
