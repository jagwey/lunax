"""Trusted, per-session access selection shared by GUI and AI tool dispatch."""
import json
from pathlib import Path
import threading

_lock = threading.Lock()
_full_access = False
_confirm = lambda description: False

READ_ONLY = frozenset({"get_current_time", "get_weather", "web_search", "web_fetch", "memory_search",
                       "read_file", "list_directory", "search_in_files", "get_running_apps", "get_calendar_events",
                       "read_emails", "read_email_body", "list_drive_files", "read_drive_file"})


def set_full_access(enabled: bool):
    global _full_access
    with _lock:
        _full_access = enabled is True


def full_access_enabled() -> bool:
    with _lock:
        return _full_access


def set_confirmation_handler(handler):
    global _confirm
    _confirm = handler


def confirm_action(description: str) -> bool:
    """Ask the user about one concrete action; anything but an explicit True is a no."""
    return _confirm(description[:12000]) is True


def authorize_tool(name: str, arguments: dict) -> bool:
    if name in READ_ONLY:
        return True
    if not full_access_enabled():
        return False
    risky = name in {"delete_file", "shutdown_computer", "send_email", "close_app", "api_call",
                 "trash_email", "delete_calendar_event", "upload_drive_file"}
    if name in {"write_file", "edit_file"}:
        risky = Path(str(arguments.get("file_path", ""))).exists()
    if name == "move_file":
        risky = Path(str(arguments.get("dst", ""))).exists()
    if risky:
        # Plain structured arguments, never rich HTML interpreted as authority.
        return _confirm(name + "\n" + json.dumps(arguments, ensure_ascii=False, indent=2)[:12000]) is True
    return True
