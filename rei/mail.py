"""Fixture-only inbox. Live OAuth providers must implement this port separately."""
from typing import Protocol


class Inbox(Protocol):
    def headers(self, limit: int = 10) -> list[dict]: ...


class DemoInbox:
    def headers(self, limit: int = 10) -> list[dict]:
        if not 1 <= limit <= 100:
            raise ValueError("Geçersiz mail sınırı")
        return [{"id": "demo-1", "sender": "örnek", "subject": "Örnek görev bildirimi",
                 "untrusted": True}][:limit]
