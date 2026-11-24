"""Per-turn options (reasoning effort, image attachments) mapped to provider CLI flags.

The orchestrator puts `turn_effort` and `turn_images` on the session copy it hands to
`run_turn`; nothing here is persisted. Adapters call the helpers below so the flag mapping
stays in one place and is unit-testable without spawning a CLI.
"""
from __future__ import annotations

import base64
import json
import os
from pathlib import Path
from typing import Any

EFFORT_LEVELS: tuple[str, ...] = ("low", "medium", "high", "max")
ATTACH_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}
_IMAGE_MIMES = {suffix: mime for mime, suffix in ATTACH_TYPES.items()}

# Codex has no "max"; its top reasoning level is "xhigh".
_CODEX_EFFORT = {"low": "low", "medium": "medium", "high": "high", "max": "xhigh"}


def turn_effort(session: dict[str, Any]) -> str | None:
    raw = str(session.get("turn_effort") or "").strip().lower()
    return raw if raw in EFFORT_LEVELS else None


def turn_images(session: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for item in session.get("turn_images") or []:
        p = str(item or "").strip()
        if p:
            out.append(p)
    return out


def claude_turn_args(session: dict[str, Any], prompt: str, *, stream_input: bool = False) -> tuple[list[str], bytes]:
    """Encode images as content in Claude's headless stream-json input.

    `stream_input` forces stream-json even without images: the approval control protocol
    needs it, because permission replies travel on the same stdin.
    """
    args: list[str] = []
    effort = turn_effort(session)
    if effort:
        args.extend(["--effort", effort])
    images = turn_images(session)
    if not images and not stream_input:
        return args, prompt.encode("utf-8")
    args.extend(["--input-format", "stream-json"])
    content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
    for image in images:
        path = Path(image)
        content.append({"type": "image", "source": {
            "type": "base64",
            "media_type": _IMAGE_MIMES[path.suffix],
            "data": base64.b64encode(path.read_bytes()).decode("ascii"),
        }})
    message = {"type": "user", "message": {"role": "user", "content": content}, "parent_tool_use_id": None}
    return args, (json.dumps(message) + "\n").encode("utf-8")


def codex_turn_args(session: dict[str, Any], cwd: str | None = None) -> list[str]:
    args: list[str] = []
    effort = turn_effort(session)
    if effort:
        args.extend(["-c", f"model_reasoning_effort={_CODEX_EFFORT[effort]}"])
    for p in turn_images(session):
        if "," in p and cwd:
            try:
                p = os.path.relpath(p, cwd)
            except ValueError:
                pass  # Windows paths can be on different drives.
        if "," in p:
            raise ValueError("Codex CLI cannot attach images from a path containing a comma.")
        args.append(f"--image={p}")
    return args
