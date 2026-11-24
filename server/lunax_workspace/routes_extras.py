"""Extra workspace routes: session rename/delete, branches, attachments, git actions."""
from __future__ import annotations

import asyncio
import json
from typing import Any, Callable

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import ValidationError

from .errors import WorkspaceError, WorktreeDirtyError
from .extras import ATTACH_MAX_JSON_BYTES, chu
from .models import (
    AttachmentUploadRequest,
    CheckpointRestoreRequest,
    GitCommitRequest,
    GitPullRequestRequest,
    GitPushRequest,
    SessionUpdateRequest,
)


def register_extra_routes(api: APIRouter, orch: Callable[[], Any], raise_http: Callable[[WorkspaceError], None]) -> None:
    @api.get("/projects/{project_id}/branches")
    async def project_branches(project_id: str) -> dict[str, Any]:
        try:
            return await orch().list_branches(project_id)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.patch("/sessions/{session_id}")
    async def rename_session(session_id: str, body: SessionUpdateRequest) -> dict[str, Any]:
        try:
            return {"session": await orch().rename_session(session_id, body.title)}
        except WorkspaceError as exc:
            raise_http(exc)

    @api.delete("/sessions/{session_id}")
    async def delete_session(session_id: str, force: bool = Query(default=False)) -> dict[str, Any]:
        try:
            workspace = orch()
            with workspace.session_operation(session_id):
                return await workspace.delete_session(session_id, force=force)
        except WorktreeDirtyError as exc:
            raise HTTPException(status_code=409, detail={"code": "worktree_dirty", "message": str(exc)}) from exc
        except WorkspaceError as exc:
            raise_http(exc)

    @api.post("/attachments")
    async def upload_attachment(request: Request) -> dict[str, Any]:
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > ATTACH_MAX_JSON_BYTES:
                raise HTTPException(status_code=413, detail=chu("Ảnh tải lên vượt quá giới hạn.", "Image upload exceeds the size limit."))
            raw.extend(chunk)
        try:
            payload = json.loads(raw)
            if not isinstance(payload, dict):
                raise ValueError("Expected a JSON object.")
            body = AttachmentUploadRequest(**payload)
        except (ValueError, ValidationError) as exc:
            raise HTTPException(status_code=422, detail=chu("Dữ liệu tải ảnh không hợp lệ.", "Invalid image upload.")) from exc
        try:
            att = await asyncio.to_thread(orch().save_attachment, name=body.name, mime=body.mime, data_base64=body.data_base64)
            return {"attachment": att}
        except WorkspaceError as exc:
            raise_http(exc)

    @api.delete("/attachments/{attachment_id}")
    async def delete_attachment(attachment_id: str) -> dict[str, Any]:
        try:
            return orch().delete_attachment(attachment_id)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.get("/sessions/{session_id}/git")
    async def session_git_status(session_id: str) -> dict[str, Any]:
        try:
            return await orch().session_git_status(session_id)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.post("/sessions/{session_id}/git/commit")
    async def session_git_commit(session_id: str, body: GitCommitRequest) -> dict[str, Any]:
        try:
            workspace = orch()
            with workspace.session_operation(session_id):
                return await workspace.session_git_commit(session_id, body.message)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.post("/sessions/{session_id}/git/push")
    async def session_git_push(session_id: str, body: GitPushRequest) -> dict[str, Any]:
        try:
            workspace = orch()
            with workspace.session_operation(session_id):
                return await workspace.session_git_push(session_id)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.post("/sessions/{session_id}/git/pr")
    async def session_git_pr(session_id: str, body: GitPullRequestRequest) -> dict[str, Any]:
        try:
            workspace = orch()
            with workspace.session_operation(session_id):
                return await workspace.session_git_pr(session_id, title=body.title, body=body.body)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.get("/sessions/{session_id}/checkpoints")
    async def session_checkpoints(session_id: str) -> dict[str, Any]:
        try:
            return await orch().list_session_checkpoints(session_id)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.get("/sessions/{session_id}/checkpoints/{turn}/preview")
    async def session_checkpoint_preview(session_id: str, turn: str) -> dict[str, Any]:
        try:
            return await orch().preview_checkpoint_restore(session_id, turn)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.get("/sessions/{session_id}/checkpoints/{turn}/diff")
    async def session_checkpoint_diff(session_id: str, turn: str, to: str = Query(default="")) -> dict[str, Any]:
        try:
            return await orch().checkpoint_diff(session_id, turn, to or None)
        except WorkspaceError as exc:
            raise_http(exc)

    @api.post("/sessions/{session_id}/checkpoints/{turn}/restore")
    async def session_checkpoint_restore(session_id: str, turn: str, body: CheckpointRestoreRequest) -> dict[str, Any]:
        try:
            workspace = orch()
            with workspace.session_operation(session_id):
                return await workspace.restore_session_checkpoint(session_id, turn)
        except WorkspaceError as exc:
            raise_http(exc)
