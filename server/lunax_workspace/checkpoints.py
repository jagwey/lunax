"""Per-turn checkpoints for session worktrees (T3 Code style turn revert).

Before every agent turn the session worktree is snapshotted, untracked files included and
ignored files excluded, into a commit on the hidden ref
`refs/lunax/checkpoints/<sessionId>/<turnIndex>`. A temporary index (`GIT_INDEX_FILE`) is
used, so the user's index and HEAD never change.

Restore rewrites changed files and removes files created since the snapshot. It refuses
paths that would overwrite ignored files or directories in the current worktree.
"""
from __future__ import annotations

import asyncio
import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

from . import git_service
from .errors import ConflictError, NotFoundError, ValidationError

try:
    from localefmt import chu
except ModuleNotFoundError as exc:
    if exc.name != "localefmt":
        raise

    def chu(vi: str, en: str, **values: Any) -> str:
        """English fallback for standalone imports outside the dashboard server."""
        return en.format(**values) if values else en

REF_ROOT = "refs/lunax/checkpoints"
MAX_CHECKPOINTS = 50
MAX_TURN = 1_000_000
PREVIEW_MAX_FILES = 200
_MAX_DIFF_CHARS = 512_000
_TREE_TIMEOUT = 180.0
_SESSION_ID_RE = re.compile(r"^ses_[0-9a-f]{12}$")
_SHA_RE = re.compile(r"^[0-9a-f]{40,64}$")
_IDENTITY = {
    "GIT_AUTHOR_NAME": "Lunax",
    "GIT_AUTHOR_EMAIL": "lunax@local",
    "GIT_COMMITTER_NAME": "Lunax",
    "GIT_COMMITTER_EMAIL": "lunax@local",
}


def valid_session_id(session_id: str) -> str:
    sid = str(session_id or "")
    if not _SESSION_ID_RE.fullmatch(sid):
        raise ValidationError(chu("Mã phiên không hợp lệ.", "Invalid session id."))
    return sid


def valid_turn(turn: Any) -> int:
    try:
        value = int(turn)
    except (TypeError, ValueError):
        value = 0
    if isinstance(turn, bool) or value < 1 or value > MAX_TURN or str(turn).strip() != str(value):
        raise ValidationError(chu("Số lượt không hợp lệ.", "Invalid turn index."))
    return value


def checkpoint_ref(session_id: str, turn: int) -> str:
    return f"{REF_ROOT}/{valid_session_id(session_id)}/{valid_turn(turn)}"


async def _git(cwd: str | Path, *args: str, env: dict[str, str] | None = None, timeout: float = 60.0) -> str:
    try:
        rc, out, err = await git_service._run_git(cwd, *args, env_extra=env, timeout=timeout)
    except git_service.GitError as exc:
        raise ConflictError(str(exc)) from exc
    if rc != 0:
        raise ConflictError(chu("Lệnh Git thất bại: {error}", "Git command failed: {error}", error=(err or out).strip()[:400]))
    return out


async def _git_stdin(cwd: str | Path, args: list[str], data: bytes, env: dict[str, str]) -> None:
    proc = await asyncio.create_subprocess_exec(
        "git", "-c", "core.quotepath=false", "--work-tree", str(cwd), *args,
        cwd=str(cwd),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=git_service._git_env(env),
        **git_service._no_window_kwargs(),
    )
    try:
        _, err_b = await git_service._communicate_git(proc, _TREE_TIMEOUT, data)
    except asyncio.TimeoutError:
        raise ConflictError(chu("Git hết thời gian chờ.", "Git timed out."))
    if proc.returncode:
        detail = err_b.decode("utf-8", "replace").strip()[:400]
        raise ConflictError(chu("Lệnh Git thất bại: {error}", "Git command failed: {error}", error=detail))


async def _has_head(wt: Path) -> bool:
    rc, _, _ = await git_service._run_git(wt, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
    return rc == 0


async def snapshot_tree(wt: str | Path) -> str:
    """Tree id of the worktree as it is on disk (untracked in, ignored out), via a temp index."""
    path = Path(wt).resolve()
    tmp_dir = tempfile.mkdtemp(prefix="lunax-cp-")
    env = {"GIT_INDEX_FILE": str(Path(tmp_dir) / "index")}
    try:
        if await _has_head(path):
            await _git(path, "read-tree", "HEAD", env=env, timeout=_TREE_TIMEOUT)
        await _git(path, "--work-tree", str(path), "add", "-A", "--", ".", env=env, timeout=_TREE_TIMEOUT)
        return (await _git(path, "write-tree", env=env, timeout=_TREE_TIMEOUT)).strip()
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


async def create_checkpoint(wt: str | Path, session_id: str, turn: int) -> str:
    ref = checkpoint_ref(session_id, turn)
    path = Path(wt)
    tree = await snapshot_tree(path)
    args = ["commit-tree", tree, "-m", f"lunax checkpoint {session_id} turn {turn}"]
    if await _has_head(path):
        args[2:2] = ["-p", "HEAD"]
    sha = (await _git(path, *args, env=_IDENTITY)).strip()
    await _git(path, "update-ref", "-m", "lunax checkpoint", ref, sha)
    return sha


async def list_checkpoints(cwd: str | Path, session_id: str) -> list[dict[str, Any]]:
    pattern = f"{REF_ROOT}/{valid_session_id(session_id)}"
    prefix = pattern + "/"
    rc, out, _ = await git_service._run_git(
        cwd, "for-each-ref", "--format=%(refname)%09%(objectname)%09%(creatordate:iso-strict)", pattern
    )
    if rc != 0:
        return []
    items: list[dict[str, Any]] = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) < 2:
            continue
        tail = parts[0][len(prefix):]
        if not parts[0].startswith(prefix) or not re.fullmatch(r"[1-9][0-9]{0,6}", tail):
            continue
        if int(tail) > MAX_TURN or not _SHA_RE.fullmatch(parts[1].strip()):
            continue
        items.append({"turn": int(tail), "sha": parts[1].strip(), "created_at": parts[2].strip() if len(parts) > 2 else ""})
    items.sort(key=lambda item: item["turn"])
    return items


async def delete_checkpoints(cwd: str | Path, session_id: str, *, after_turn: int | None = None) -> list[int]:
    removed: list[int] = []
    for item in await list_checkpoints(cwd, session_id):
        if after_turn is not None and item["turn"] <= after_turn:
            continue
        rc, _, _ = await git_service._run_git(cwd, "update-ref", "-d", checkpoint_ref(session_id, item["turn"]))
        if rc == 0:
            removed.append(item["turn"])
    return removed


async def prune_checkpoints(cwd: str | Path, session_id: str, keep: int = MAX_CHECKPOINTS) -> list[int]:
    items = await list_checkpoints(cwd, session_id)
    removed: list[int] = []
    for item in items[: max(0, len(items) - keep)]:
        rc, _, _ = await git_service._run_git(cwd, "update-ref", "-d", checkpoint_ref(session_id, item["turn"]))
        if rc == 0:
            removed.append(item["turn"])
    return removed


async def resolve_checkpoint(cwd: str | Path, session_id: str, turn: int) -> str:
    ref = checkpoint_ref(session_id, turn)
    rc, out, _ = await git_service._run_git(cwd, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
    sha = out.strip()
    if rc != 0 or not _SHA_RE.fullmatch(sha):
        raise NotFoundError(chu("Không tìm thấy điểm lưu của lượt {turn}.", "No checkpoint for turn {turn}.", turn=turn))
    return sha


def _parse_z_pairs(raw: str) -> list[tuple[str, str]]:
    fields = raw.split("\0")
    pairs: list[tuple[str, str]] = []
    for i in range(0, len(fields) - 1, 2):
        if fields[i]:
            pairs.append((fields[i], fields[i + 1]))
    return pairs


async def tree_changes(cwd: str | Path, from_tree: str, to_tree: str) -> list[dict[str, Any]]:
    """Files that differ between two trees, with +/- line counts (binary counts as 0)."""
    status_raw = await _git(cwd, "diff-tree", "-r", "-z", "--no-renames", "--name-status", from_tree, to_tree, timeout=_TREE_TIMEOUT)
    num_raw = await _git(cwd, "diff-tree", "-r", "-z", "--no-renames", "--numstat", from_tree, to_tree, timeout=_TREE_TIMEOUT)
    counts: dict[str, tuple[int, int]] = {}
    for rec in num_raw.split("\0"):
        parts = rec.split("\t", 2)
        if len(parts) == 3 and parts[2]:
            counts[parts[2]] = (int(parts[0]) if parts[0].isdigit() else 0, int(parts[1]) if parts[1].isdigit() else 0)
    names = {"A": "added", "D": "deleted", "M": "modified", "T": "modified"}
    files = []
    for code, rel in _parse_z_pairs(status_raw):
        added, removed = counts.get(rel, (0, 0))
        files.append({"path": rel, "status": names.get(code[:1], "modified"), "added": added, "removed": removed})
    return files


def _summarize(files: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "files": files[:PREVIEW_MAX_FILES],
        "file_count": len(files),
        "added": sum(f["added"] for f in files),
        "removed": sum(f["removed"] for f in files),
        "truncated": len(files) > PREVIEW_MAX_FILES,
    }


async def preview_restore(wt: str | Path, target_sha: str) -> dict[str, Any]:
    current = await snapshot_tree(wt)
    return _summarize(await tree_changes(wt, current, f"{target_sha}^{{tree}}"))


def _inside(root: Path, candidate: Path) -> bool:
    try:
        candidate.relative_to(root)
        return True
    except ValueError:
        return False


def _remove_path(root: Path, rel: str) -> None:
    target = root / rel
    parent = Path(os.path.realpath(target.parent))
    if not _inside(root, parent) or parent == root / ".git":
        raise ValidationError(chu("Đường dẫn nằm ngoài worktree: {path}", "Path is outside the worktree: {path}", path=rel))
    if target.is_symlink() or target.is_file():
        target.unlink()
    cur = target.parent
    while cur != root and _inside(root, cur):
        try:
            cur.rmdir()
        except OSError:
            break
        cur = cur.parent


async def restore_tree(wt: str | Path, target_sha: str) -> dict[str, Any]:
    """Make the worktree files equal the snapshot; HEAD, the real index and ignored files stay."""
    root = Path(os.path.realpath(wt))
    current = await snapshot_tree(root)
    target_tree = f"{target_sha}^{{tree}}"
    files = await tree_changes(root, current, target_tree)
    if not files:
        return _summarize(files)
    ignored_raw = await _git(root, "--work-tree", str(root), "ls-files", "--others", "--ignored",
                             "--exclude-standard", "--directory", "-z", timeout=_TREE_TIMEOUT)
    ignored = {Path(p.rstrip("/")) for p in ignored_raw.split("\0") if p}
    ignored_parents = {parent for p in ignored for parent in p.parents}
    for f in files:
        rel = Path(f["path"])
        if rel in ignored or rel in ignored_parents or any(parent in ignored for parent in rel.parents):
            raise ConflictError(chu(
                "Quay lại sẽ ghi đè lên đường dẫn đang bị Git bỏ qua: {path}",
                "Reverting would overwrite an ignored path: {path}", path=f["path"],
            ))
    to_write = [f["path"] for f in files if f["status"] != "deleted"]
    for f in files:
        if f["status"] == "deleted":
            _remove_path(root, f["path"])
    if to_write:
        tmp_dir = tempfile.mkdtemp(prefix="lunax-cp-")
        env = {"GIT_INDEX_FILE": str(Path(tmp_dir) / "index")}
        try:
            await _git(root, "read-tree", target_tree, env=env, timeout=_TREE_TIMEOUT)
            payload = b"".join(p.encode("utf-8") + b"\0" for p in to_write)
            await _git_stdin(root, ["checkout-index", "-f", "-z", "--stdin"], payload, env)
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)
    return _summarize(files)


async def diff_text(cwd: str | Path, from_ref: str, to_ref: str) -> str:
    text = await _git(cwd, "diff", "--no-color", "--no-renames", from_ref, to_ref, "--", timeout=120.0)
    if len(text) > _MAX_DIFF_CHARS:
        text = text[:_MAX_DIFF_CHARS] + "\n... [diff truncated]\n"
    return text


class WorkspaceCheckpointsMixin:
    """Orchestrator methods; uses `self.store`, `self.worktrees_dir`, `self._session_busy`,
    `self._require_session`, `self._require_worktree_session` and `self._emit_event`."""

    def _owned_worktree(self, session: dict[str, Any]) -> Path | None:
        """The session's own linked worktree under the Lunax worktrees dir, never the main checkout."""
        wt = session.get("worktree_path")
        if not wt or not session.get("worktree_branch"):
            return None
        real = Path(os.path.realpath(wt))
        base = Path(os.path.realpath(self.worktrees_dir))
        proj = self.store.get_project(session.get("project_id") or "")
        proj_real = Path(os.path.realpath(proj["path"])) if proj and proj.get("path") else None
        if real == base or not _inside(base, real) or (proj_real is not None and real == proj_real):
            return None
        if not (real / ".git").is_file():
            return None
        return real

    def next_turn_index(self, session_id: str) -> int:
        return self.store.count_events(session_id, "user_message") + 1

    async def checkpoint_before_turn(self, session: dict[str, Any], turn: int) -> str | None:
        wt = self._owned_worktree(session)
        if wt is None:
            return None
        sid = session["id"]
        try:
            sha = await create_checkpoint(wt, sid, turn)
            await prune_checkpoints(wt, sid)
            return sha
        except (git_service.GitError, ConflictError, ValidationError, OSError):
            await self._emit_event(
                sid,
                "checkpoint_failed",
                chu("Không tạo được điểm lưu cho lượt này.", "Could not create a checkpoint for this turn."),
                {"turn": turn},
            )
            return None

    def _session_running(self, session: dict[str, Any]) -> bool:
        sid = session["id"]
        return (
            self._session_busy(sid)
            or session.get("status") in ("running", "planning", "awaiting_approval")
            or bool(self.store.list_approvals(status="pending", session_id=sid))
        )

    async def list_session_checkpoints(self, session_id: str) -> dict[str, Any]:
        session = self._require_session(valid_session_id(session_id))
        wt = self._owned_worktree(session)
        items = await list_checkpoints(wt, session_id) if wt is not None else []
        return {
            "supported": wt is not None,
            "running": self._session_running(session),
            "max": MAX_CHECKPOINTS,
            "checkpoints": [{"turn": i["turn"], "sha": i["sha"][:12], "created_at": i["created_at"]} for i in items],
        }

    async def _checkpoint_target(self, session_id: str, turn: Any) -> tuple[dict[str, Any], Path, int, str]:
        session = self._require_session(valid_session_id(session_id))
        index = valid_turn(turn)
        wt = self._owned_worktree(session)
        if wt is None:
            raise ValidationError(chu(
                "Chỉ hoàn tác được trong worktree riêng của phiên.",
                "Turn revert only works in the session's own worktree.",
            ))
        sha = await resolve_checkpoint(wt, session_id, index)
        return session, wt, index, sha

    async def preview_checkpoint_restore(self, session_id: str, turn: Any) -> dict[str, Any]:
        session, wt, index, sha = await self._checkpoint_target(session_id, turn)
        out = await preview_restore(wt, sha)
        out.update({"turn": index, "running": self._session_running(session)})
        return out

    async def restore_session_checkpoint(self, session_id: str, turn: Any) -> dict[str, Any]:
        session, wt, index, sha = await self._checkpoint_target(session_id, turn)
        session = await self._require_worktree_session(session_id)
        if self._session_running(session):
            raise ConflictError(chu("Hãy dừng phiên và xử lý các yêu cầu phê duyệt trước khi hoàn tác.",
                                    "Stop the session and resolve pending approvals before reverting."))
        summary = await restore_tree(wt, sha)
        dropped = await delete_checkpoints(wt, session_id, after_turn=index - 1)
        await self._emit_event(
            session_id,
            "checkpoint_restored",
            chu("Đã quay về trước lượt {turn}.", "Reverted to before turn {turn}.", turn=index),
            {"turn": index, "file_count": summary["file_count"], "dropped": dropped},
        )
        summary.update({"ok": True, "turn": index, "dropped": dropped})
        return summary

    async def checkpoint_diff(self, session_id: str, turn: Any, to_turn: Any = None) -> dict[str, Any]:
        _, wt, index, sha = await self._checkpoint_target(session_id, turn)
        to_index: int | None = None
        if to_turn not in (None, ""):
            to_index = valid_turn(to_turn)
            to_ref = f"{await resolve_checkpoint(wt, session_id, to_index)}^{{tree}}"
        else:
            later = [i for i in await list_checkpoints(wt, session_id) if i["turn"] > index]
            if later:
                to_index = later[0]["turn"]
                to_ref = f"{later[0]['sha']}^{{tree}}"
            else:
                to_ref = await snapshot_tree(wt)
        from_ref = f"{sha}^{{tree}}"
        out = _summarize(await tree_changes(wt, from_ref, to_ref))
        out.update({"turn": index, "to_turn": to_index, "diff": await diff_text(wt, from_ref, to_ref)})
        return out

    async def drop_session_checkpoints(self, session: dict[str, Any]) -> None:
        proj = self.store.get_project(session.get("project_id") or "")
        cwd = session.get("worktree_path") if self._owned_worktree(session) else (proj or {}).get("path")
        if not cwd or not Path(cwd).exists():
            return
        try:
            await delete_checkpoints(cwd, valid_session_id(session["id"]))
        except (git_service.GitError, ValidationError, OSError):
            return
