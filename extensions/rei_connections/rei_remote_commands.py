"""Opt-in inbound bot commands; allowlisted sender + explicit /rei prefix."""
import threading
import time
from datetime import datetime

import rei_connections_core as core

_stop = threading.Event()
_thread = None
_resolver = None
_started = 0


def reply(service, target, text):
    from rei.agent_jobs import redact
    text = redact(str(text))[:3000]
    if service == "telegram":
        return core.api("POST", "https://api.telegram.org/bot" + core.telegram_token(core.load_config()) + "/sendMessage",
                        json={"chat_id": target, "text": text})
    return core.discord_request("POST", "channels/" + target + "/messages", json={"content": text[:1900],
                                                                                  "allowed_mentions": {"parse": []}})


def run(service, target, text):
    if not text.startswith("/rei ") or not text[5:].strip() or len(text) > 2000:
        return
    runner = _resolver() if _resolver else None
    if runner is None:
        reply(service, target, "Bilgisayardaki REI ajanı hazır değil.")
        return
    # Sensitive actions still require the host's concrete confirmation dialog.
    try:
        import rei_companion_bridge as bridge
        if not bridge._busy.acquire(blocking=False):
            reply(service, target, "REI başka bir görevle meşgul; bu komutu tekrar çalıştırmadım.")
            return
        try:
            result = runner(text[5:].strip())
        finally:
            bridge._busy.release()
        reply(service, target, result or "Görev yanıt üretmeden sona erdi; sonucu doğrula.")
    except Exception:
        reply(service, target, "Görev tamamlanamadı. Bilgisayardaki REI durumunu kontrol et.")


def poll():
    while not _stop.is_set():
        try:
            config = core.load_config()
            if config.get("telegram_incoming") and core.telegram_token(config):
                data = core.api("GET", "https://api.telegram.org/bot" + core.telegram_token(config) + "/getUpdates",
                                params={"offset": int(config.get("telegram_offset", 0)), "timeout": 0, "limit": 20})
                for item in data.get("result", []):
                    # Save cursor before execution: never replay a side effect after a crash.
                    core.update_config({"telegram_offset": int(item["update_id"]) + 1})
                    message = item.get("message", {})
                    chat, sender = message.get("chat", {}), message.get("from", {})
                    target = str(chat.get("id", ""))
                    if (chat.get("type") == "private" and str(sender.get("id")) == target
                            and target in config.get("telegram_chats", [])
                            and message.get("date", 0) >= max(_started, config.get("telegram_accept_after", 0))):
                        run("telegram", target, str(message.get("text", "")))
            if config.get("discord_incoming") and config.get("discord_token") and config.get("discord_users"):
                cursors = dict(config.get("discord_cursors", {}))
                for channel in config.get("discord_channels", [])[:5]:
                    messages = core.discord_request("GET", "channels/" + core.numeric_id(channel) + "/messages",
                                                    params={"limit": 10})
                    previous = int(cursors.get(channel, 0))
                    for message in reversed(messages):
                        identity = int(message["id"])
                        cursors[channel] = str(max(identity, int(cursors.get(channel, 0))))
                        core.update_config({"discord_cursors": cursors})
                        author = message.get("author", {})
                        timestamp = datetime.fromisoformat(message.get("timestamp", "").replace("Z", "+00:00")).timestamp()
                        if (previous and identity > previous and timestamp >= max(_started, config.get("discord_accept_after", 0))
                                and not author.get("bot") and str(author.get("id")) in config.get("discord_users", [])):
                            run("discord", channel, str(message.get("content", "")))
        except Exception:
            pass  # Do not log credential-bearing bot request URLs.
        _stop.wait(15)


def start(resolver=None):
    global _thread, _resolver, _started
    _resolver = resolver
    if _thread is None or not _thread.is_alive():
        _started = int(time.time())
        _stop.clear()
        _thread = threading.Thread(target=poll, name="REI-Inbound-Bots", daemon=True)
        _thread.start()


def stop():
    _stop.set()
