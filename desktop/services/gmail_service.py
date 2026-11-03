"""Gmail 서비스 통합 골격."""
from __future__ import annotations

import base64
from email.message import EmailMessage
from typing import Any

import requests

from services import google_auth


class GmailService:
    def send_email(self, to: str, subject: str, body: str) -> dict[str, Any]:
        msg = EmailMessage()
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(body)
        raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")
        response = google_auth.request_with_auth(
            requests.post,
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            json={"raw": raw},
            timeout=30,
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
            if not message_id or not all(c in '0123456789abcdefABCDEF' for c in message_id):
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
