"""Google Drive: list/search, read text, upload."""
from __future__ import annotations

import json
import mimetypes
from pathlib import Path
from typing import Any
from urllib.parse import quote

import requests

from services import google_auth

DRIVE_API = "https://www.googleapis.com/drive/v3/files"
UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files"
MAX_TEXT_CHARS = 50000
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
# Google-native types have no bytes; export them as text.
EXPORT_TYPES = {
    "application/vnd.google-apps.document": "text/plain",
    "application/vnd.google-apps.spreadsheet": "text/csv",
    "application/vnd.google-apps.presentation": "text/plain",
}


def _drive_query(query: str) -> str:
    q = "trashed = false"
    if query:
        safe = query.replace("\\", "\\\\").replace("'", "\\'")
        q += f" and (name contains '{safe}' or fullText contains '{safe}')"
    return q


def _take(chunks, limit: int):
    size = 0
    for chunk in chunks:
        yield chunk
        size += len(chunk)
        if size >= limit:
            return


class DriveService:
    def list_files(self, query: str = "", max_results: int = 20) -> list[dict[str, Any]]:
        google_auth.require_scope(google_auth.DRIVE_SCOPE)
        response = google_auth.request_with_auth(
            requests.get, DRIVE_API,
            params={"q": _drive_query(query), "pageSize": max(1, min(int(max_results), 100)),
                    "fields": "files(id,name,mimeType,modifiedTime,size,webViewLink)",
                    "orderBy": "modifiedTime desc"},
            timeout=30,
        )
        return list(response.json().get("files", []))

    def read_file(self, file_id: str) -> dict[str, Any]:
        google_auth.require_scope(google_auth.DRIVE_SCOPE)
        fid = quote(file_id, safe="")
        meta = google_auth.request_with_auth(
            requests.get, f"{DRIVE_API}/{fid}", params={"fields": "id,name,mimeType"}, timeout=30,
        ).json()
        mime = meta.get("mimeType", "")
        if mime in EXPORT_TYPES:
            response = google_auth.request_with_auth(
                requests.get, f"{DRIVE_API}/{fid}/export", params={"mimeType": EXPORT_TYPES[mime]}, timeout=60, stream=True,
            )
        elif mime.startswith("text/") or mime == "application/json":
            response = google_auth.request_with_auth(
                requests.get, f"{DRIVE_API}/{fid}", params={"alt": "media"}, timeout=60, stream=True,
            )
        else:
            return {**meta, "text": "", "note": "binary file; not read as text"}
        # Stream so a huge file is never fully loaded; UTF-8 text uses at most 4 bytes per char.
        with response:
            data = b"".join(_take(response.iter_content(65536), MAX_TEXT_CHARS * 4))
        return {**meta, "text": data.decode(response.encoding or "utf-8", errors="ignore")[:MAX_TEXT_CHARS]}

    def upload_file(self, local_path: str, folder_id: str = "") -> dict[str, Any]:
        google_auth.require_scope(google_auth.DRIVE_SCOPE)
        path = Path(local_path).expanduser()
        if not path.is_file():
            raise FileNotFoundError(str(path))
        if path.stat().st_size > MAX_UPLOAD_BYTES:
            raise ValueError("file larger than 50 MB")
        metadata: dict[str, Any] = {"name": path.name}
        if folder_id:
            metadata["parents"] = [folder_id]
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        response = google_auth.request_with_auth(
            requests.post, UPLOAD_API,
            params={"uploadType": "multipart", "fields": "id,name,webViewLink"},
            files={"metadata": (None, json.dumps(metadata), "application/json"),
                   "file": (path.name, path.read_bytes(), mime)},
            timeout=120,
        )
        return dict(response.json())


def get_drive_service() -> DriveService:
    return DriveService()
