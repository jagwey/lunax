"""Workspace extras: session rename/delete, branch list, project scripts, image attachments,
reasoning effort and commit/push/PR for a session worktree.

Mixed into WorkspaceOrchestrator so it can use `self.store`, `self.state_dir`,
`self._session_tasks`, `self._emit_event` and `self._require_project`.
"""
from __future__ import annotations

import asyncio
import base64
import binascii
import os
import re
import shutil
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from . import git_service
from .errors import ConflictError, NotFoundError, ValidationError, WorktreeDirtyError
from .models import new_id, redact_secrets
from .turn_options import ATTACH_TYPES, EFFORT_LEVELS

try:
    from localefmt import chu
except ModuleNotFoundError as exc:
    if exc.name != "localefmt":
        raise

    def chu(vi: str, en: str, **values: Any) -> str:
        """English fallback for standalone imports outside the dashboard server."""
        return en.format(**values) if values else en

ATTACH_MAX_BYTES = 8 * 1024 * 1024
ATTACH_MAX_JSON_BYTES = ((ATTACH_MAX_BYTES + 2) // 3) * 4 + 4096
ATTACH_MAX_PER_TURN = 6
ATTACH_KEEP_SECONDS = 7 * 24 * 3600
_ATTACH_ID_RE = re.compile(r"^att_[0-9a-f]{12}$")

SCRIPTS_MAX = 20
SCRIPT_NAME_MAX = 40
SCRIPT_COMMAND_MAX = 2000

_AGENT_BRANCH_PREFIX = "lunax/agent-"


def _image_magic_ok(mime: str, data: bytes) -> bool:
    if mime == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if mime == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff")
    if mime == "image/gif":
        return data.startswith(b"GIF87a") or data.startswith(b"GIF89a")
    if mime == "image/webp":
        return len(data) > 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


def normalize_scripts(raw: Any) -> list[dict[str, str]]:
    """Clean a project's script list: [{name, command}], trimmed, deduplicated, capped."""
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    if not isinstance(raw, list):
        return out
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = re.sub(r"\s+", " ", str(item.get("name") or "")).strip()[:SCRIPT_NAME_MAX]
        command = str(item.get("command") or "").strip()[:SCRIPT_COMMAND_MAX]
        if not name or not command or name.lower() in seen:
            continue
        seen.add(name.lower())
        out.append({"name": name, "command": command})
        if len(out) >= SCRIPTS_MAX:
            break
    return out


def _clip(text: str, limit: int = 4000) -> str:
    text = redact_secrets(text or "").strip()
    return text if len(text) <= limit else text[-limit:]


class WorkspaceExtrasMixin:
    # ------------------------------------------------------------------
    # Project settings / scripts
    # ------------------------------------------------------------------

    @staticmethod
    def normalize_project_settings(settings: dict[str, Any] | None) -> dict[str, Any] | None:
        if settings is None:
            return None
        out = dict(settings)
        if "scripts" in out:
            out["scripts"] = normalize_scripts(out.get("scripts"))
        return out

    # ------------------------------------------------------------------
    # Session rename / delete
    # ------------------------------------------------------------------

    def _require_session(self, session_id: str) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(chu("Không tìm thấy phiên: {session}", "Session not found: {session}", session=session_id))
        return session

    @property
    def pty_manager(self) -> Any:
        """Interactive PTY terminals, created on first use (see pty_manager.py)."""
        mgr = getattr(self, "_pty_manager_obj", None)
        if mgr is None:
            from .pty_manager import PtyManager

            mgr = PtyManager()
            self._pty_manager_obj = mgr
        return mgr

    async def close_session_terminals(self, session_id: str) -> int:
        mgr = getattr(self, "_pty_manager_obj", None)
        if mgr is None:
            return 0
        return await asyncio.to_thread(mgr.kill_session, session_id)

    async def close_all_terminals(self) -> None:
        mgr = getattr(self, "_pty_manager_obj", None)
        if mgr is not None:
            await asyncio.to_thread(mgr.shutdown)

    def _session_busy(self, session_id: str) -> bool:
        task = self._session_tasks.get(session_id)
        return (task is not None and not task.done()) or self.store.session_has_running_terminal(session_id)

    @contextmanager
    def session_operation(self, session_id: str | None, *, allow_running: bool = False):
        if session_id is None:
            raise ConflictError(chu("Yêu cầu phê duyệt không có phiên.", "The approval has no session."))
        if session_id in self._session_operations or (not allow_running and self._session_busy(session_id)):
            raise ConflictError(chu("Phiên đang thực hiện một thao tác khác.", "A session operation is already in progress."))
        self._session_operations.add(session_id)
        try:
            yield
        finally:
            self._session_operations.discard(session_id)

    async def rename_session(self, session_id: str, title: str) -> dict[str, Any]:
        self._require_session(session_id)
        clean = re.sub(r"\s+", " ", title or "").strip()[:120]
        if not clean:
            raise ValidationError(chu("Tên phiên không được để trống.", "Enter a session name."))
        return self.store.update_session(session_id, title=clean) or self._require_session(session_id)

    async def delete_session(self, session_id: str, *, force: bool = False) -> dict[str, Any]:
        session = self._require_session(session_id)
        if self._session_busy(session_id):
            raise ConflictError(chu("Hãy dừng phiên trước khi xóa.", "Stop the session before deleting it."))
        # A live shell keeps the worktree folder open (Windows refuses to remove it).
        await self.close_session_terminals(session_id)
        if session.get("worktree_path") or session.get("worktree_branch"):
            proj = self.store.get_project(session["project_id"])
            if proj:
                try:
                    await git_service.cleanup_worktree(
                        repo_path=proj["path"],
                        worktree_path=session.get("worktree_path"),
                        branch=session.get("worktree_branch"),
                        force=force,
                    )
                except git_service.WorktreeDirtyError as exc:
                    raise WorktreeDirtyError(str(exc)) from exc
                except git_service.GitError as exc:
                    raise ConflictError(str(exc)) from exc
        await self.drop_session_checkpoints(session)
        forget = getattr(self, "forget_approval_scopes", None)
        if callable(forget):
            forget(session_id)
        self.store.delete_session(session_id)
        return {"ok": True, "deleted": session_id}

    # ------------------------------------------------------------------
    # Branches (merge target picker)
    # ------------------------------------------------------------------

    async def list_branches(self, project_id: str) -> dict[str, Any]:
        proj = self._require_project(project_id)
        repo = proj["path"]
        info = await git_service.inspect_repo(repo)
        if not info.get("is_git_repo"):
            return {"current": None, "branches": []}
        rc, out, _ = await git_service._run_git(repo, "for-each-ref", "--format=%(refname)", "refs/heads")
        names = [ref.removeprefix("refs/heads/") for ref in out.splitlines()] if rc == 0 else []
        branches = [n for n in names if not n.startswith(_AGENT_BRANCH_PREFIX)]
        current = info.get("branch")
        return {"current": current if current in branches else None, "branches": branches}

    # ------------------------------------------------------------------
    # Image attachments
    # ------------------------------------------------------------------

    @property
    def attachments_dir(self) -> Path:
        path = Path(self.state_dir).resolve() / "lunax_attachments"
        path.mkdir(parents=True, exist_ok=True)
        if path.resolve() != path:
            raise ValidationError(chu("Thư mục lưu tệp đính kèm không hợp lệ.", "Invalid attachment storage directory."))
        return path

    def _prune_attachments(self) -> None:
        cutoff = time.time() - ATTACH_KEEP_SECONDS
        for item in self.attachments_dir.glob("att_*"):
            try:
                if item.is_file() and item.stat().st_mtime < cutoff:
                    item.unlink()
            except OSError:
                continue

    def _attachment_path(self, attachment_id: str) -> Path | None:
        aid = str(attachment_id or "").strip()
        if not _ATTACH_ID_RE.fullmatch(aid):
            return None
        for ext in ATTACH_TYPES.values():
            candidate = self.attachments_dir / f"{aid}{ext}"
            if not candidate.is_symlink() and candidate.is_file():
                return candidate
        return None

    def save_attachment(self, *, name: str, mime: str, data_base64: str) -> dict[str, Any]:
        mime_clean = str(mime or "").strip().lower()
        ext = ATTACH_TYPES.get(mime_clean)
        if not ext:
            raise ValidationError(chu("Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WebP.", "Attach a PNG, JPEG, GIF, or WebP image."))
        raw = str(data_base64 or "")
        if "," in raw[:80] and raw.startswith("data:"):
            raw = raw.split(",", 1)[1]
        if len(raw) > (ATTACH_MAX_BYTES * 4) // 3 + 8:
            raise ValidationError(chu("Ảnh vượt quá 8 MB.", "The image exceeds 8 MB."))
        try:
            data = base64.b64decode(raw, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValidationError(chu("Không đọc được dữ liệu ảnh.", "The image data could not be read.")) from exc
        if not data or len(data) > ATTACH_MAX_BYTES:
            raise ValidationError(chu("Ảnh trống hoặc vượt quá 8 MB.", "The image is empty or exceeds 8 MB."))
        if not _image_magic_ok(mime_clean, data):
            raise ValidationError(chu("Nội dung tệp không khớp với định dạng ảnh.", "The file does not match the declared image type."))
        self._prune_attachments()
        aid = new_id("att")
        path = self.attachments_dir / f"{aid}{ext}"
        with path.open("xb") as target:
            target.write(data)
        label = str(name or "").replace("\\", "/").rsplit("/", 1)[-1].strip()[:80] or f"{aid}{ext}"
        return {"id": aid, "name": label, "mime": mime_clean, "size": len(data)}

    def delete_attachment(self, attachment_id: str) -> dict[str, Any]:
        path = self._attachment_path(attachment_id)
        if path is None:
            raise NotFoundError(chu("Không tìm thấy tệp đính kèm.", "Attachment not found."))
        path.unlink(missing_ok=True)
        return {"ok": True}

    def build_turn_options(
        self,
        *,
        effort: str | None = None,
        attachments: list[str] | None = None,
    ) -> dict[str, Any]:
        opts: dict[str, Any] = {}
        if effort:
            level = str(effort).strip().lower()
            if level not in EFFORT_LEVELS:
                raise ValidationError(chu("Mức suy luận không hợp lệ: {effort}", "Invalid reasoning effort: {effort}", effort=effort))
            opts["turn_effort"] = level
        ids = [str(a) for a in (attachments or []) if str(a or "").strip()]
        if len(ids) > ATTACH_MAX_PER_TURN:
            raise ValidationError(chu("Mỗi tin nhắn chỉ chứa tối đa {n} ảnh.", "Attach up to {n} images per message.", n=ATTACH_MAX_PER_TURN))
        paths: list[str] = []
        for aid in ids:
            path = self._attachment_path(aid)
            if path is None:
                raise ValidationError(chu("Không tìm thấy ảnh. Hãy đính kèm lại.", "Image not found. Attach it again."))
            paths.append(str(path.resolve()))
        if paths:
            opts["turn_images"] = paths
        return opts

    # ------------------------------------------------------------------
    # Commit / push / PR for a session worktree
    # ------------------------------------------------------------------

    async def _require_worktree_session(self, session_id: str) -> dict[str, Any]:
        session = self._require_session(session_id)
        wt = session.get("worktree_path")
        branch = session.get("worktree_branch")
        if not wt or not branch or not (Path(wt) / ".git").is_file():
            raise ValidationError(chu("Phiên này không có worktree Git riêng.", "This session has no isolated Git worktree."))
        try:
            ref = await git_service.local_branch_ref(wt, branch)
        except git_service.GitError as exc:
            raise ValidationError(str(exc)) from exc
        rc, head, _ = await git_service._run_git(wt, "symbolic-ref", "--quiet", "HEAD")
        if rc != 0 or head.strip() != ref:
            raise ConflictError(chu("Worktree không còn ở nhánh của phiên.", "The worktree no longer has the session branch checked out."))
        return session

    async def _upstream(self, wt: str) -> str | None:
        rc, out, _ = await git_service._run_git(wt, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
        return out.strip() if rc == 0 and out.strip() else None

    async def session_git_status(self, session_id: str) -> dict[str, Any]:
        session = await self._require_worktree_session(session_id)
        wt = session["worktree_path"]
        info = await git_service.inspect_repo(wt)
        rc_o, _, _ = await git_service._run_git(wt, "remote", "get-url", "origin")
        upstream = await self._upstream(wt)
        ahead = 0
        if upstream:
            rc_a, out_a, _ = await git_service._run_git(wt, "rev-list", "--count", f"{upstream}..HEAD")
            ahead = int(out_a.strip()) if rc_a == 0 and out_a.strip().isdigit() else 0
        return {
            "branch": session["worktree_branch"],
            "base_branch": session.get("base_branch"),
            "dirty": bool(info.get("dirty")),
            "has_origin": rc_o == 0,
            "upstream": upstream,
            "ahead": ahead,
            "gh_available": bool(shutil.which("gh.exe" if os.name == "nt" else "gh")),
        }

    async def session_git_commit(self, session_id: str, message: str) -> dict[str, Any]:
        session = await self._require_worktree_session(session_id)
        if self._session_busy(session_id):
            raise ConflictError(chu("Hãy chờ tác nhân chạy xong trước khi commit.", "Wait for the agent to finish before committing."))
        msg = (message or "").strip()
        if not msg or "\0" in msg:
            raise ValidationError(chu("Thông điệp commit trống hoặc không hợp lệ.", "Enter a valid commit message."))
        wt = session["worktree_path"]
        rc, _, err = await git_service._run_git(wt, "add", "-A")
        if rc != 0:
            raise ConflictError(chu("Không thể đưa tệp vào vùng chờ: {error}", "Could not stage files: {error}", error=_clip(err, 600)))
        rc, out, err = await git_service._run_git(wt, "commit", "-m", msg[:4000], timeout=120.0)
        if rc != 0:
            detail = _clip(err or out, 600) or chu("Lỗi không xác định", "Unknown error")
            if "nothing to commit" in (out + err):
                raise ValidationError(chu("Không có thay đổi để commit.", "There are no changes to commit."))
            raise ConflictError(chu("Commit thất bại: {error}", "Commit failed: {error}", error=detail))
        _, sha, _ = await git_service._run_git(wt, "rev-parse", "--short", "HEAD")
        await self._emit_event(session_id, "git_commit", f"{sha.strip()} {msg.splitlines()[0][:80]}", {"sha": sha.strip()})
        return {"ok": True, "sha": sha.strip()}

    async def session_git_push(self, session_id: str) -> dict[str, Any]:
        session = await self._require_worktree_session(session_id)
        wt = session["worktree_path"]
        rc_o, _, _ = await git_service._run_git(wt, "remote", "get-url", "origin")
        if rc_o != 0:
            raise ValidationError(chu("Kho mã chưa có remote origin.", "This repository has no origin remote."))
        branch = session["worktree_branch"]
        ref = f"refs/heads/{branch}"
        rc, out, err = await git_service._run_git(wt, "push", "-u", "--", "origin", f"{ref}:{ref}", timeout=180.0)
        if rc != 0:
            detail = _clip(err or out, 800) or chu("Lỗi không xác định", "Unknown error")
            raise ConflictError(chu("Push thất bại: {error}", "Push failed: {error}", error=detail))
        await self._emit_event(session_id, "git_push", f"origin/{branch}", {"branch": branch})
        return {"ok": True, "branch": branch, "output": _clip(err or out, 1200)}

    async def session_git_pr(self, session_id: str, *, title: str, body: str = "") -> dict[str, Any]:
        session = await self._require_worktree_session(session_id)
        gh = shutil.which("gh.exe" if os.name == "nt" else "gh")
        if not gh:
            raise ValidationError(chu("Chưa cài đặt GitHub CLI (gh).", "GitHub CLI (gh) is not installed."))
        clean_title = (title or "").strip()[:200]
        if not clean_title or "\0" in clean_title or "\0" in body:
            raise ValidationError(chu("Tiêu đề hoặc nội dung PR không hợp lệ.", "Enter a valid PR title and body."))
        wt = session["worktree_path"]
        if await self._upstream(wt) != f"origin/{session['worktree_branch']}":
            raise ValidationError(chu("Hãy push nhánh lên origin trước khi mở PR.", "Push the branch to origin before opening a PR."))
        args = ["pr", "create", f"--head={session['worktree_branch']}", f"--title={clean_title}", f"--body={body.strip()}"]
        base = session.get("base_branch")
        if base and base != "HEAD":
            try:
                await git_service.local_branch_ref(wt, base)
            except git_service.GitError as exc:
                raise ValidationError(str(exc)) from exc
            args.append(f"--base={base}")
        rc, out, err = await _run_gh(gh, wt, args)
        if rc != 0:
            detail = _clip(err or out, 800) or chu("Lỗi không xác định", "Unknown error")
            raise ConflictError(chu("Không thể mở PR: {error}", "Could not open the PR: {error}", error=detail))
        url = ""
        for line in reversed(out.strip().splitlines()):
            candidate = line.strip()
            try:
                hostname = urlsplit(candidate).hostname
            except ValueError:
                continue
            if candidate.startswith("https://") and hostname:
                url = candidate
                break
        await self._emit_event(session_id, "git_pr", url or clean_title, {"url": url})
        return {"ok": True, "url": url}


async def _run_gh(gh: str, cwd: str, args: list[str], timeout: float = 120.0) -> tuple[int, str, str]:
    env = dict(os.environ)
    env["GH_PROMPT_DISABLED"] = "1"
    env["GIT_TERMINAL_PROMPT"] = "0"
    proc = await asyncio.create_subprocess_exec(
        gh,
        *args,
        cwd=cwd,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=env,
        **git_service._no_window_kwargs(),
    )
    try:
        out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        return 1, "", chu("GitHub CLI hết thời gian chờ.", "GitHub CLI timed out.")
    return int(proc.returncode or 0), out_b.decode("utf-8", "replace"), err_b.decode("utf-8", "replace")
