"""Loadable without rebuilding the installed REI executable."""
import json
import sys
from pathlib import Path
from functools import partial

# The host reloads the entry module; refresh our own helper modules as well.
for helper_name in ("rei_connections_ui", "rei_companion_bridge", "rei_wireless", "rei_remote_commands", "rei_connections_core", "rei_language"):
    previous = sys.modules.get(helper_name)
    expected = Path(__file__).with_name(helper_name + ".py")
    if previous is not None and Path(getattr(previous, "__file__", "")) != expected:
        if helper_name == "rei_connections_ui":
            previous.stop_jobs()
            if getattr(previous, "_panel", None) is not None:
                previous._panel.close()
        elif helper_name in {"rei_companion_bridge", "rei_wireless", "rei_remote_commands"}:
            previous.stop()
        sys.modules.pop(helper_name, None)

import rei_connections_core as core

PLUGIN_INFO = {
    "name": "REI Hesap ve Telefon Bağlantıları",
    "version": "1.3.0",
    "api_version": "1.0",
    "description": "Google Tasks/Kişiler, Telegram, Discord, Spotify, WhatsApp Web ve Android USB araçları.",
}

# (name, description, properties, required, handler)
TOOLS = [
    ("connections_status", "Hesap bağlantılarının ve bağlı telefonun durumunu kontrol et; gizli bilgi döndürmez.", {}, [], lambda a: core.status()),
    ("connections_google_read", "Google görev listelerini/görevlerini veya kişileri oku. kind: tasks/contacts; tasklist boşsa listeleri getirir.",
     {"kind": {"type": "string", "enum": ["tasks", "contacts"]}, "tasklist": {"type": "string"}}, [], core.google_read),
    ("connections_telegram_send", "İzinli Telegram sohbetine bot üzerinden mesaj gönder; alıcı ve içerik için kullanıcı onayı gerekir.",
     {"chat_id": {"type": "string"}, "text": {"type": "string"}}, ["chat_id", "text"], core.telegram_send),
    ("connections_discord_messages", "İzinli Discord kanalındaki mesajları bot üzerinden oku. text verilirse onayla gönder. Kişisel hesap token'ı kullanmaz.",
     {"channel_id": {"type": "string"}, "text": {"type": "string"}, "limit": {"type": "integer"}}, ["channel_id"], core.discord_messages),
    ("connections_spotify", "Spotify oynatma durumunu oku veya kullanıcı onayıyla oynat/duraklat/sonraki/önceki/ses ayarı yap. Bağlı Premium hesap gerekir.",
     {"action": {"type": "string", "enum": ["state", "play", "pause", "next", "previous", "volume"]},
      "volume": {"type": "integer"}}, [], core.spotify_control),
    ("connections_open", "Spotify araması veya WhatsApp Web/sohbet taslağı aç. WhatsApp için phone ülke koduyla numara, text taslak metni; mesaj göndermez. Açmadan önce onay ister.",
     {"service": {"type": "string", "enum": ["spotify", "whatsapp"]}, "text": {"type": "string"},
      "phone": {"type": "string"}}, ["service"], core.open_service),
    ("connections_phone", "İzin verilmiş Android USB telefonu: cihaz/durum, ekran görüntüsü, dosyalar; onayla dokun/kaydır/tuş/uygulama aç/dosya aktar. Bildirim, SMS, özel uygulama veritabanı veya root erişimi sağlamaz. Ekran görüntüsünü analyze_image_file ile incele; gözlemlenmemiş koordinat kullanma.",
     {"action": {"type": "string", "enum": ["devices", "status", "screenshot", "files", "tap", "swipe", "key", "open_app", "download", "upload"]},
      "path": {"type": "string"}, "local_path": {"type": "string"}, "package": {"type": "string"},
      "key": {"type": "string"}, **{k: {"type": "integer"} for k in ("x", "y", "x2", "y2")}},
     [], lambda a: core.AndroidPhone().perform(a)),
]


def handle(handler, args):
    try:
        return json.dumps(handler(args), ensure_ascii=False)[:18000]
    except (core.ConnectionError, ValueError) as exc:
        return json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False)
    except Exception:
        # Third-party errors may contain request URLs with bot credentials.
        return json.dumps({"ok": False, "error": "Bağlantı işlemi tamamlanamadı. Bağlantı panelinden durumu kontrol et."}, ensure_ascii=False)


def register(context):
    from rei_connections_ui import show_panel
    from rei_language import apply_language
    from core.config_manager import ConfigManager
    apply_language(str(ConfigManager.get("language", "tr")))
    # Cowork builds its catalog from the same dispatch handlers as normal chat.
    from agent.cowork_tools import CATALOG
    for name, description, _, _, _ in TOOLS:
        CATALOG[name] = (description, name not in {"connections_status", "connections_google_read"})
    if context.register_menu_action:
        context.register_menu_action("Hesap ve telefon bağlantıları", show_panel)
        context.register_menu_action("Dil: Türkçe", lambda: apply_language("tr"))
        context.register_menu_action("Language: English", lambda: apply_language("en"))
    if context.register_tool:
        for name, description, properties, required, handler in TOOLS:
            schema = {"type": "function", "function": {"name": name, "description": description,
                      "parameters": {"type": "object", "properties": properties, "required": required}}}
            context.register_tool(schema, partial(handle, handler), ["conversation", "automation"])
    if core.load_config().get("companion_enabled"):
        import rei_companion_bridge as bridge
        def find_runner():
            for module_name in ("core.VoiceCommand", "VoiceCommand"):
                state = getattr(sys.modules.get(module_name), "_state", None)
                registry = getattr(state, "command_registry", None)
                runner = next((cmd.run_interaction for cmd in getattr(registry, "commands", [])
                               if callable(getattr(cmd, "run_interaction", None))), None)
                if runner is not None:
                    return runner
            return None
        bridge.start(resolver=find_runner)
        import rei_wireless
        import rei_remote_commands
        rei_remote_commands.start(resolver=find_runner)
        if core.load_config().get("wireless_enabled"):
            try:
                rei_wireless.start(core.load_config().get("wireless_address", ""))
            except Exception:
                pass  # USB remains available; panel shows the actual wireless status.
        if context.app is not None:
            context.app.aboutToQuit.connect(bridge.stop)
            context.app.aboutToQuit.connect(rei_wireless.stop)
            context.app.aboutToQuit.connect(rei_remote_commands.stop)
    return {"show_panel": show_panel}


def unregister(context=None):
    for helper in ("rei_remote_commands", "rei_wireless"):
        if helper in sys.modules:
            sys.modules[helper].stop()
    if "rei_companion_bridge" in sys.modules:
        sys.modules["rei_companion_bridge"].stop()
