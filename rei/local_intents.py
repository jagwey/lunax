"""Small deterministic Turkish controls that don't require an API or model."""
import unicodedata

INTENTS = {
    "kamerayi ac": "camera_open", "kamerayi kapat": "camera_stop",
    "el kontrolunu ac": "hands_on", "el kontrolunu kapat": "hands_off",
    "robot moduna gec": "robot", "robot gorunumune gec": "robot",
    "maskot moduna gec": "robot", "maskot gorunumune gec": "robot",
    "karakter moduna gec": "robot",
    "jarvis moduna gec": "jarvis", "kontrol panelini ac": "jarvis",
    "ayarlari ac": "settings", "dosyalarimi ac": "files",
    "oyun modunu ac": "game_on", "oyun modunu kapat": "game_off",
    "gorev gecmisini goster": "history", "gorevleri goster": "tasks",
    "not defterini ac": "notepad", "notdefterini ac": "notepad",
    "hesap makinesini ac": "calculator",
}


def local_intent(text: str) -> str | None:
    text = text.casefold().replace("ı", "i").replace("i\u0307", "i")
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    text = text.strip(" .!?\n\t")
    for prefix in ("jarvis ", "rei ", "rey "):
        if text.startswith(prefix):
            text = text[len(prefix):]
            break
    return INTENTS.get(" ".join(text.split()))
