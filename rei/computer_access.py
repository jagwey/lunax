"""Trusted, per-session access selection shared by GUI and AI tool dispatch."""
import json
from pathlib import Path
import threading
from .core import Permission

_lock = threading.Lock()
_full_access = False
_confirm = lambda description: False

READ_ONLY = frozenset({"get_current_time", "get_weather", "web_search", "web_fetch", "memory_search",
                       "read_file", "list_directory", "search_in_files", "get_running_apps", "get_calendar_events",
                       "read_emails", "read_email_body", "list_drive_files", "read_drive_file"})

MONITORED = frozenset({"launch_app", "focus_window", "adjust_volume", "set_volume", "set_timer", "cancel_timer",
                       "create_directory", "create_folder", "move_file", "write_file", "edit_file",
                       "type_text", "press_key", "mouse_click", "mouse_move", "scroll", "play_youtube"})
BLOCKED = frozenset({"export_credentials", "read_passwords", "dump_cookies", "disable_security", "elevate_privileges"})


def tool_permission(name: str, arguments: dict) -> Permission:
    if name in BLOCKED:
        return Permission.BLOCK
    if name in READ_ONLY or name in {"rei_agent_status", "rei_usage", "rei_system_status", "connections_status", "connections_google_read"}:
        return Permission.SAFE
    if name == "rei_browser":
        return Permission.MONITOR if arguments.get("action") in {"tabs", "observe"} else Permission.ASK
    if name == "rei_windows":
        return Permission.MONITOR if arguments.get("action") in {"windows", "observe", "focus"} else Permission.ASK
    if name in {"write_file", "edit_file"}:
        return Permission.ASK if Path(str(arguments.get("file_path", ""))).exists() else Permission.MONITOR
    if name == "move_file":
        return Permission.ASK if Path(str(arguments.get("dst", ""))).exists() else Permission.MONITOR
    if name in MONITORED:
        return Permission.MONITOR
    return Permission.ASK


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
    permission = tool_permission(name, arguments)
    if permission == Permission.BLOCK:
        return False
    if permission == Permission.SAFE:
        return True
    if not full_access_enabled():
        return False
    if permission == Permission.ASK:
        # Plain structured arguments, never rich HTML interpreted as authority.
        return _confirm(name + "\n" + json.dumps(arguments, ensure_ascii=False, indent=2)[:12000]) is True
    return True
