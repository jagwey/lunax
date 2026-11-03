"""Google Calendar 서비스 통합 골격."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

import requests

from services import google_auth
from services.google_auth import GoogleAuthRequired

__all__ = ["GoogleAuthRequired", "GoogleCalendarService", "get_calendar_service"]


def _event_time(value: str) -> dict[str, str]:
    # Google rejects a dateTime without offset unless timeZone is set; use the PC's local offset.
    moment = datetime.fromisoformat(value)
    return {"dateTime": (moment if moment.tzinfo else moment.astimezone()).isoformat()}


class GoogleCalendarService:
    def get_events(self, calendar_id: str = "primary", days: int = 7, max_results: int = 10) -> list[dict[str, Any]]:
        now = datetime.now(timezone.utc)
        params = {
            "timeMin": now.isoformat().replace("+00:00", "Z"),
            "timeMax": (now + timedelta(days=int(days))).isoformat().replace("+00:00", "Z"),
            "singleEvents": "true",
            "orderBy": "startTime",
            "maxResults": int(max_results),
        }
        response = google_auth.request_with_auth(
            requests.get,
            f"https://www.googleapis.com/calendar/v3/calendars/{calendar_id}/events",
            params=params,
            timeout=30,
        )
        return list(response.json().get("items", []))

    def create_event(self, summary: str, start: str, end: str, calendar_id: str = "primary", description: str = "") -> dict[str, Any]:
        payload = {
            "summary": summary,
            "description": description,
            "start": _event_time(start),
            "end": _event_time(end),
        }
        response = google_auth.request_with_auth(
            requests.post,
            f"https://www.googleapis.com/calendar/v3/calendars/{calendar_id}/events",
            json=payload,
            timeout=30,
        )
        return dict(response.json())


    @staticmethod
    def _event_url(event_id: str, calendar_id: str) -> str:
        return (f"https://www.googleapis.com/calendar/v3/calendars/{quote(calendar_id, safe='@.')}"
                f"/events/{quote(event_id, safe='')}")

    def update_event(self, event_id: str, calendar_id: str = "primary", summary: str = "",
                     start: str = "", end: str = "", description: str | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {}
        if summary:
            payload["summary"] = summary
        if start:
            payload["start"] = _event_time(start)
        if end:
            payload["end"] = _event_time(end)
        if description is not None:
            payload["description"] = description
        response = google_auth.request_with_auth(
            requests.patch, self._event_url(event_id, calendar_id), json=payload, timeout=30,
        )
        return dict(response.json())

    def delete_event(self, event_id: str, calendar_id: str = "primary") -> None:
        google_auth.request_with_auth(
            requests.delete, self._event_url(event_id, calendar_id), timeout=30,
        )


def get_calendar_service() -> GoogleCalendarService:
    return GoogleCalendarService()
