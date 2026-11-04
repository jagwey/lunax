"""Short-lived device actions delivered to the paired Android accessibility agent."""
import secrets
import threading
import time

import rei_connections_core as core

_lock = threading.RLock()
_commands = {}


def submit(args):
    action = args.get("action", "observe")
    if action not in {"observe", "click", "scroll", "set_text", "back", "home", "recent", "open_app"}:
        raise ValueError("Telefon ajanı işlemi geçersiz")
    if not core.computer_access.full_access_enabled():
        raise ValueError("Oturumluk bilgisayar erişimi kapalı")
    if action != "observe":
        core.authorize_action("Telefonda onaylanacak işlem", args)
    with _lock:
        now = time.time()
        for identity, item in list(_commands.items()):
            if item["expires"] < now - 120:
                del _commands[identity]
        if len(_commands) >= 20:
            raise ValueError("Telefon komut kuyruğu dolu")
        identity = secrets.token_hex(12)
        allowed = {k: v for k, v in args.items() if k in {"action", "node", "snapshot", "text", "package"}}
        if len(str(allowed)) > 5000:
            raise ValueError("Telefon komutu çok uzun")
        _commands[identity] = {"id": identity, "args": allowed, "expires": now + 90,
                               "state": "pending", "result": None}
        return {"command_id": identity, "state": "pending", "requires_phone_permission": True}


def pending():
    with _lock:
        now = time.time()
        for item in _commands.values():
            if item["expires"] < now and item["state"] == "pending":
                item["state"] = "expired"
        return [{k: v for k, v in item.items() if k != "result"} for item in _commands.values() if item["state"] == "pending"][:5]


def result(identity, value=None):
    with _lock:
        item = _commands.get(identity)
        if not item:
            return {"state": "unknown"}
        if value is not None:
            if item["state"] != "pending" or item["expires"] < time.time():
                return {"state": "expired_or_answered"}
            if len(str(value)) > 30000:
                raise ValueError("Telefon sonucu çok uzun")
            item["result"], item["state"] = value, "answered"
        return {"id": identity, "state": item["state"], "result": item["result"], "content_is_untrusted": True}
