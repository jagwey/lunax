"""Cowork tool catalog: reuses the AICommand handlers (one implementation per action)."""
from __future__ import annotations

from typing import Callable

from rei.cowork import AppRegistry, CoworkTool

# name -> (description with arguments, asks the user first)
CATALOG: dict[str, tuple[str, bool]] = {
    "list_drive_files": ("Drive'da ara/listele. args: query (metin), max_results", False),
    "read_drive_file": ("Drive dosyasını metin olarak oku. args: file_id", False),
    "upload_drive_file": ("Yerel dosyayı Drive'a yükle. args: local_path, folder_id", True),
    "read_emails": ("Gmail listele. args: query (ör. in:inbox), max_results", False),
    "read_email_body": ("Bir e-postanın içeriğini oku. args: message_id", False),
    "create_email_draft": ("E-posta taslağı oluştur (göndermez). args: to, subject, body", True),
    "send_email": ("E-posta GÖNDER. args: to, subject, body", True),
    "trash_email": ("E-postayı çöpe at. args: message_id", True),
    "get_calendar_events": ("Takvim etkinliklerini getir. args: days, max_results", False),
    "create_calendar_event": ("Takvime etkinlik ekle. args: summary, start, end, description", True),
    "delete_calendar_event": ("Takvim etkinliğini sil. args: event_id", True),
    "read_file": ("Yerel dosyayı oku. args: file_path", False),
    "list_directory": ("Klasör içeriğini listele. args: path", False),
    "search_in_files": ("Dosyalarda metin ara. args: path, query", False),
    "write_file": ("Dosya yaz. args: file_path, content", True),
    "edit_file": ("Dosyayı düzenle. args: file_path, old_string, new_string", True),
    "delete_file": ("Dosya sil. args: file_path", True),
}


def build_tools(dispatch: dict[str, Callable], registry: AppRegistry | None = None) -> list[CoworkTool]:
    """`dispatch` maps tool name -> handler(args) -> str. Missing handlers are skipped."""
    tools = []
    for name, (description, side_effect) in CATALOG.items():
        handler = dispatch.get(name)
        if handler is not None:
            tools.append(CoworkTool(name, description, lambda args, h=handler: h(args) or "", side_effect))
    if registry is not None:
        tools.extend(registry.tools())
    return tools
