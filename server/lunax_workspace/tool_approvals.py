"""Interactive tool approvals for "Güvenli" (supervised) workspace sessions.

Claude Code runs headless with `--permission-prompt-tool stdio`: every tool call that would
prompt a person arrives on stdout as a `control_request` (subtype `can_use_tool`) and waits
for a `control_response` on stdin. This module turns such a request into an approval record
(scope, target, short preview) and builds the reply. It also keeps the per-session
"always allow this kind" list, which lives in memory only: it never survives a restart and
never applies to another session.

We use the control protocol instead of a separate MCP stdio server because the CLI already
speaks it on the pipes Lunax owns: no extra process, no token to hand a helper script, and
no loopback HTTP call that could be spoofed by another local process.
"""
from __future__ import annotations

import difflib
import json
import threading
from typing import Any

APPROVAL_TIMEOUT_S = 600.0
INTERACTIVE_KINDS = frozenset({"tool_permission", "acp_permission"})
TOOL_KIND = "tool_permission"

PREVIEW_MAX_CHARS = 4000
PREVIEW_MAX_LINES = 80
TARGET_MAX_CHARS = 400

_COMMAND_TOOLS = frozenset({"bash", "powershell", "shell", "bashoutput", "killshell"})
_EDIT_TOOLS = frozenset({"write", "edit", "multiedit", "notebookedit"})
_WEB_TOOLS = frozenset({"webfetch", "websearch"})


def tool_scope(tool_name: str) -> str:
    """Group built-in tool categories and keep each MCP tool's permissions separate."""
    name = str(tool_name or "").strip()
    low = name.lower()
    if low in _COMMAND_TOOLS:
        return "command"
    if low in _EDIT_TOOLS:
        return "edit"
    if low in _WEB_TOOLS:
        return "web"
    if low.startswith("mcp__"):
        return "mcp:" + name[5:]
    return "tool:" + (name or "unknown")


def _clip(text: str, limit: int = PREVIEW_MAX_CHARS) -> str:
    text = str(text or "")
    lines = text.splitlines()
    if len(lines) > PREVIEW_MAX_LINES:
        lines = lines[:PREVIEW_MAX_LINES] + ["..."]
        text = "\n".join(lines)
    if len(text) > limit:
        text = text[:limit] + "\n..."
    return text


def _unified(path: str, old: str, new: str) -> str:
    diff = difflib.unified_diff(
        str(old or "").splitlines(),
        str(new or "").splitlines(),
        fromfile="a/" + path,
        tofile="b/" + path,
        lineterm="",
        n=2,
    )
    return "\n".join(diff)


def describe_tool_call(tool_name: str, tool_input: Any) -> dict[str, Any]:
    """Target, preview text and preview type for an approval card. Never executes anything."""
    data = tool_input if isinstance(tool_input, dict) else {}
    low = str(tool_name or "").lower()
    scope = tool_scope(tool_name)
    target = ""
    preview = ""
    preview_kind = "text"
    risk = "medium"

    if scope == "command":
        target = str(data.get("command") or data.get("cmd") or "")
        preview = target
        preview_kind = "command"
        risk = "high"
    elif scope == "edit":
        path = str(data.get("file_path") or data.get("notebook_path") or data.get("path") or "")
        target = path
        preview_kind = "diff"
        if low == "write":
            body = str(data.get("content") or "")
            preview = "--- /dev/null\n+++ b/" + path + "\n" + "\n".join("+" + ln for ln in body.splitlines())
        elif low == "edit":
            preview = _unified(path, str(data.get("old_string") or ""), str(data.get("new_string") or ""))
        elif low == "multiedit":
            chunks = []
            for item in data.get("edits") or []:
                if isinstance(item, dict):
                    chunks.append(_unified(path, str(item.get("old_string") or ""), str(item.get("new_string") or "")))
            preview = "\n".join(c for c in chunks if c)
        else:
            preview = str(data.get("new_source") or "")
            preview_kind = "text"
    elif scope == "web":
        target = str(data.get("url") or data.get("query") or "")
        preview = str(data.get("prompt") or "")
        risk = "low"
    else:
        try:
            preview = json.dumps(data, ensure_ascii=False, indent=2)
        except (TypeError, ValueError):
            preview = str(data)
        target = str(tool_name or "")

    return {
        "scope": scope,
        "target": _clip(target, TARGET_MAX_CHARS).replace("\n", " ") or str(tool_name or "tool"),
        "preview": _clip(preview),
        "preview_kind": preview_kind,
        "risk_level": risk,
    }


def parse_can_use_tool(ev: Any) -> dict[str, Any] | None:
    """The useful fields of a Claude `control_request` / `can_use_tool` line, or None."""
    if not isinstance(ev, dict) or ev.get("type") != "control_request":
        return None
    req = ev.get("request")
    if not isinstance(req, dict) or req.get("subtype") != "can_use_tool":
        return None
    request_id = ev.get("request_id")
    if not request_id:
        return None
    tool_input = req.get("input")
    return {
        "request_id": str(request_id),
        "tool_name": str(req.get("tool_name") or req.get("display_name") or "tool"),
        "input": tool_input if isinstance(tool_input, dict) else {},
        "description": str(req.get("description") or ""),
        "tool_use_id": str(req.get("tool_use_id") or ""),
    }


def claude_permission_reply(request_id: str, allowed: bool, tool_input: dict[str, Any], message: str = "") -> dict[str, Any]:
    """The control_response Claude Code expects for a can_use_tool request."""
    if allowed:
        decision: dict[str, Any] = {"behavior": "allow", "updatedInput": tool_input}
    else:
        decision = {"behavior": "deny", "message": message or "The user denied this tool call in Lunax."}
    return {
        "type": "control_response",
        "response": {"subtype": "success", "request_id": request_id, "response": decision},
    }


def claude_control_error(request_id: str, error: str) -> dict[str, Any]:
    return {
        "type": "control_response",
        "response": {"subtype": "error", "request_id": str(request_id), "error": error},
    }


def tool_approval_metadata(tool_name: str, tool_input: Any, info: dict[str, Any]) -> dict[str, Any]:
    """Approval metadata: scope and tool name for "always allow", plus the preview."""
    return {
        "tool_name": str(tool_name or "")[:120],
        "scope": info.get("scope") or tool_scope(tool_name),
        "preview_kind": info.get("preview_kind") or "text",
        "preview": info.get("preview") or "",
    }


class SessionAllowList:
    """Per-session "always allow" scopes. In memory only, on purpose."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._scopes: dict[str, set[str]] = {}

    def allow(self, session_id: str, scope: str) -> None:
        if not session_id or not scope:
            return
        with self._lock:
            self._scopes.setdefault(session_id, set()).add(scope)

    def allowed(self, session_id: str, scope: str) -> bool:
        if not session_id or not scope:
            return False
        with self._lock:
            return scope in self._scopes.get(session_id, set())

    def scopes(self, session_id: str) -> list[str]:
        with self._lock:
            return sorted(self._scopes.get(session_id, set()))

    def clear(self, session_id: str) -> None:
        with self._lock:
            self._scopes.pop(session_id, None)
