"""Gmail 서비스 통합 골격."""
from __future__ import annotations

import base64
from email.message import EmailMessage
from typing import Any

import requests

from services import google_auth


GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me"
MAX_BODY_CHARS = 20000


def _valid_id(message_id: str) -> bool:
    return bool(message_id) and all(c in "0123456789abcdefABCDEF" for c in message_id)


def _raw_message(to: str, subject: str, body: str) -> str:
    msg = EmailMessage()
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    return base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")


def _plain_text(payload: dict[str, Any]) -> str:
    """Depth-first search for the first text/plain part."""
    data = payload.get("body", {}).get("data")
    if payload.get("mimeType") == "text/plain" and data:
        return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")
    for part in payload.get("parts") or []:
        text = _plain_text(part)
        if text:
            return text
    return ""


class GmailService:
    def send_email(self, to: str, subject: str, body: str) -> dict[str, Any]:
        response = google_auth.request_with_auth(
            requests.post, f"{GMAIL_API}/messages/send",
            json={"raw": _raw_message(to, subject, body)}, timeout=30,
        )
        return dict(response.json())

    def create_draft(self, to: str, subject: str, body: str) -> dict[str, Any]:
        response = google_auth.request_with_auth(
            requests.post, f"{GMAIL_API}/drafts",
            json={"message": {"raw": _raw_message(to, subject, body)}}, timeout=30,
        )
        return dict(response.json())

    def read_email_body(self, message_id: str) -> dict[str, Any]:
        if not _valid_id(message_id):
            raise ValueError("invalid message id")
        detail = google_auth.request_with_auth(
            requests.get, f"{GMAIL_API}/messages/{message_id}",
            params={"format": "full"}, timeout=30,
        ).json()
        payload = detail.get("payload", {})
        fields = {h.get("name", "").lower(): h.get("value", "")
                  for h in payload.get("headers", []) if isinstance(h, dict)}
        body = _plain_text(payload) or detail.get("snippet", "")
        return {"id": message_id, "from": fields.get("from", ""), "to": fields.get("to", ""),
                "subject": fields.get("subject", ""), "date": fields.get("date", ""),
                "body": body[:MAX_BODY_CHARS]}

    def trash_email(self, message_id: str) -> dict[str, Any]:
        if not _valid_id(message_id):
            raise ValueError("invalid message id")
        response = google_auth.request_with_auth(
            requests.post, f"{GMAIL_API}/messages/{message_id}/trash", timeout=30,
        )
        return dict(response.json())

    def read_emails(self, max_results: int = 5, query: str = "in:inbox") -> list[dict[str, Any]]:
        max_results = max(1, min(int(max_results), 20))
        response = google_auth.request_with_auth(
            requests.get,
            "https://gmail.googleapis.com/gmail/v1/users/me/messages",
            params={"maxResults": max_results, "q": query},
            timeout=30,
        )
        messages = []
        for entry in response.json().get("messages", [])[:max_results]:
            message_id = entry.get('id', '')
            if not _valid_id(message_id):
                continue
            detail = google_auth.request_with_auth(
                requests.get,
                f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{message_id}",
                params={'format': 'metadata', 'metadataHeaders': ['From', 'Subject', 'Date']},
                timeout=30,
            ).json()
            headers = detail.get('payload', {}).get('headers', [])
            fields = {h.get('name', '').lower(): h.get('value', '') for h in headers if isinstance(h, dict)}
            messages.append({'id': message_id, 'from': fields.get('from', ''),
                             'subject': fields.get('subject', ''), 'date': fields.get('date', ''),
                             'snippet': detail.get('snippet', '')})
        return messages


def get_gmail_service() -> GmailService:
    return GmailService()
