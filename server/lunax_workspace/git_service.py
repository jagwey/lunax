"""Lunax Workspace Git ve Worktree izolasyon servisi (Windows güvenli, async)."""
from __future__ import annotations

import asyncio
import os
import re
import shutil
import subprocess
import tempfile
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Any

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_MAX_DIFF_CHARS = 512_000
_MAX_UNTRACKED_FILE_BYTES = 131_072


class GitError(RuntimeError):
    """Kullanıcıya gösterilebilir Git işlem hatası."""


class WorktreeDirtyError(GitError):
    """Worktree temizliği ayrıca yıkıcı işlem onayı gerektiriyor."""


def _git_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = os.environ.copy()
    # Workspace commands choose their repository and index from cwd, or a caller's temporary index.
    for name in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_NAMESPACE",
                 "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX"):
        env.pop(name, None)
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["PYTHONUTF8"] = "1"
    env["NO_COLOR"] = "1"
    env["FORCE_COLOR"] = "0"
    if extra:
        env.update(extra)
    return env


def _no_window_kwargs() -> dict[str, Any]:
    return {"creationflags": CREATE_NO_WINDOW} if os.name == "nt" else {}


async def _communicate_git(
    proc: asyncio.subprocess.Process, timeout: float, data: bytes | None = None,
) -> tuple[bytes, bytes]:
    pending = asyncio.create_task(proc.communicate(data))
    try:
        return await asyncio.wait_for(asyncio.shield(pending), timeout=timeout)
    except (asyncio.CancelledError, asyncio.TimeoutError):
        with suppress(ProcessLookupError):
            proc.kill()
        # The readers must drain the pipes before the transport can close, including on Windows.
        await pending
        raise


async def _run_git(
    cwd: str | Path,
    *args: str,
    timeout: float = 30.0,
    env_extra: dict[str, str] | None = None,
) -> tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        "git",
        "-c",
        "core.quotepath=false",
        *args,
        cwd=str(cwd),
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=_git_env(env_extra),
        **_no_window_kwargs(),
    )
    try:
        out_b, err_b = await _communicate_git(proc, timeout)
    except asyncio.TimeoutError:
        raise GitError(f"Git komutu zaman aşımına uğradı: git {' '.join(args[:3])}")
    return (
        int(proc.returncode or 0),
        out_b.decode("utf-8", errors="replace"),
        err_b.decode("utf-8", errors="replace"),
    )


def _slugify(raw: str, max_len: int = 24) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", (raw or "").strip().lower()).strip("-")
    return cleaned[:max_len].strip("-")


async def inspect_repo(path: str | Path) -> dict[str, Any]:
    """Klasörün git durumunu, dalını, kirli dosyalarını ve son commit'lerini döndürür."""
    p = Path(path)
    empty = {
        "is_git_repo": False,
        "branch": None,
        "dirty": False,
        "untracked": [],
        "modified": [],
        "staged": [],
        "recent_commits": [],
    }
    if not p.is_dir():
        return empty

    rc, out, _ = await _run_git(p, "rev-parse", "--is-inside-work-tree")
    if rc != 0 or out.strip().lower() != "true":
        return empty

    rc_br, out_br, _ = await _run_git(p, "symbolic-ref", "--quiet", "HEAD")
    if rc_br == 0 and out_br.strip():
        branch = out_br.strip().removeprefix("refs/heads/")
    else:
        rc_head, out_head, _ = await _run_git(p, "rev-parse", "--short", "HEAD")
        branch = out_head.strip() if rc_head == 0 and out_head.strip() else "HEAD"

    rc_st, out_st, _ = await _run_git(p, "status", "--porcelain=v1", "-uall")
    untracked: list[str] = []
    modified: list[str] = []
    staged: list[str] = []
    if rc_st == 0:
        for line in out_st.splitlines():
            if len(line) < 4:
                continue
            x, y = line[0], line[1]
            fname = line[3:].strip()
            if " -> " in fname:
                fname = fname.split(" -> ", 1)[1].strip()
            if x == "?" and y == "?":
                untracked.append(fname)
            else:
                if x not in (" ", "?"):
                    staged.append(fname)
                if y not in (" ", "?"):
                    modified.append(fname)

    recent_commits: list[dict[str, str]] = []
    rc_log, out_log, _ = await _run_git(
        p,
        "log",
        "-n",
        "10",
        "--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI",
    )
    if rc_log == 0 and out_log.strip():
        for line in out_log.splitlines():
            parts = line.split("\x1f")
            if len(parts) >= 5:
                recent_commits.append(
                    {
                        "sha": parts[0],
                        "short_sha": parts[1],
                        "subject": parts[2],
                        "author": parts[3],
                        "date": parts[4],
                    }
                )

    return {
        "is_git_repo": True,
        "branch": branch,
        "dirty": bool(untracked or modified or staged),
        "untracked": untracked,
        "modified": modified,
        "staged": staged,
        "recent_commits": recent_commits,
    }


async def has_commits(repo_path: str | Path) -> bool:
    rc, _, _ = await _run_git(repo_path, "rev-parse", "--verify", "HEAD")
    return rc == 0


async def local_branch_ref(repo: str | Path, branch: str) -> str:
    ref = f"refs/heads/{branch}"
    if not branch or branch.startswith("-") or "\0" in branch:
        raise GitError("Invalid local branch name.")
    rc, _, _ = await _run_git(repo, "check-ref-format", ref)
    if rc == 0:
        rc, _, _ = await _run_git(repo, "show-ref", "--verify", "--quiet", ref)
    if rc != 0:
        raise GitError(f"Local branch does not exist: {branch}")
    return ref


@asynccontextmanager
async def _merge_checkout(repo: Path, branch: str, ref: str):
    rc, output, error = await _run_git(repo, "worktree", "list", "--porcelain", "-z")
    if rc != 0:
        raise GitError(error.strip())
    for entry in output.split("\0\0"):
        fields = entry.split("\0")
        if fields[0].startswith("worktree ") and f"branch {ref}" in fields:
            yield Path(fields[0][len("worktree "):])
            return
    tmp = Path(tempfile.mkdtemp(prefix="lunax-merge-"))
    checkout = tmp / "checkout"
    try:
        rc, _, error = await _run_git(repo, "worktree", "add", "--", str(checkout), branch)
        if rc != 0:
            raise GitError(error.strip())
        try:
            yield checkout
        finally:
            await _run_git(repo, "worktree", "remove", str(checkout))
    finally:
        if not checkout.exists():
            tmp.rmdir()


async def create_worktree(
    repo_path: str | Path,
    base_dir: str | Path,
    session_id: str,
    provider_id: str,
    slug: str = "",
) -> dict[str, str]:
    """Ana depodaki kaydedilmemiş dosyalara dokunmadan izole Lunax worktree oluşturur."""
    repo = Path(repo_path).resolve()
    info = await inspect_repo(repo)
    if not info["is_git_repo"]:
        raise GitError("Bu proje bir Git deposu değil; izole worktree oluşturulamadı.")
    if not await has_commits(repo):
        raise GitError("Git deposunda henüz hiç commit yok; worktree oluşturmak için en az bir commit gerekli.")

    rc, base, _ = await _run_git(repo, "symbolic-ref", "--quiet", "HEAD")
    base_branch = base.strip().removeprefix("refs/heads/") if rc == 0 else "HEAD"
    prov_part = _slugify(provider_id, 18) or "agent"
    slug_part = _slugify(slug, 20)
    short_id = re.sub(r"[^a-zA-Z0-9]", "", session_id)[-8:] or "work"
    branch_name = (
        f"lunax/agent-{prov_part}-{slug_part}-{short_id}"
        if slug_part
        else f"lunax/agent-{prov_part}-{short_id}"
    )

    wt_root = Path(base_dir).resolve()
    wt_root.mkdir(parents=True, exist_ok=True)
    wt_dir_name = branch_name.replace("/", "-")
    worktree_path = wt_root / wt_dir_name
    if worktree_path.exists():
        worktree_path = wt_root / f"{wt_dir_name}-{short_id}"

    rc, _, err = await _run_git(
        repo,
        "worktree",
        "add",
        "-b",
        branch_name,
        str(worktree_path),
        "HEAD",
    )
    if rc != 0:
        raise GitError(f"Git worktree oluşturulamadı: {err.strip() or 'bilinmeyen hata'}")

    return {
        "worktree_path": str(worktree_path),
        "worktree_branch": branch_name,
        "base_branch": base_branch,
    }


def _synthesize_untracked_diff(worktree_path: Path, rel_path: str) -> tuple[str, int]:
    full = worktree_path / rel_path
    try:
        size = full.stat().st_size
    except OSError:
        return "", 0
    if size > _MAX_UNTRACKED_FILE_BYTES:
        header = (
            f"diff --git a/{rel_path} b/{rel_path}\n"
            f"new file mode 100644\n"
            f"--- /dev/null\n"
            f"+++ b/{rel_path}\n"
            f"@@ -0,0 +1 @@\n"
            f"+[Lunax: yeni dosya çok büyük ({size} bayt), önizleme kısaltıldı]\n"
        )
        return header, 1
    try:
        raw = full.read_bytes()
    except OSError:
        return "", 0
    if b"\x00" in raw[:4096]:
        header = (
            f"diff --git a/{rel_path} b/{rel_path}\n"
            f"new file mode 100644\n"
            f"Binary files /dev/null and b/{rel_path} differ\n"
        )
        return header, 0
    text = raw.decode("utf-8", errors="replace")
    lines = text.splitlines()
    count = len(lines)
    if count == 0:
        header = f"diff --git a/{rel_path} b/{rel_path}\nnew file mode 100644\n"
        return header, 0
    body = "\n".join(f"+{ln}" for ln in lines)
    diff_block = (
        f"diff --git a/{rel_path} b/{rel_path}\n"
        f"new file mode 100644\n"
        f"--- /dev/null\n"
        f"+++ b/{rel_path}\n"
        f"@@ -0,0 +1,{count} @@\n"
        f"{body}\n"
    )
    return diff_block, count


async def _snapshot_worktree_commit(worktree_path: Path) -> str | None:
    """Worktree'deki commit edilmemiş değişiklikleri gerçek index'e dokunmadan geçici commit nesnesine alır."""
    st = await inspect_repo(worktree_path)
    if not st["is_git_repo"]:
        return None
    if not st["dirty"]:
        rc, out, _ = await _run_git(worktree_path, "rev-parse", "HEAD")
        return out.strip() if rc == 0 else None

    tmp_dir = tempfile.mkdtemp(prefix="lunax-idx-")
    tmp_index = str(Path(tmp_dir) / "index")
    try:
        env_extra = {"GIT_INDEX_FILE": tmp_index}
        rc_rt, _, _ = await _run_git(worktree_path, "read-tree", "HEAD", env_extra=env_extra)
        if rc_rt != 0:
            return None
        rc_add, _, _ = await _run_git(worktree_path, "add", "-A", env_extra=env_extra)
        if rc_add != 0:
            return None
        rc_wt, tree_oid, _ = await _run_git(worktree_path, "write-tree", env_extra=env_extra)
        if rc_wt != 0 or not tree_oid.strip():
            return None
        rc_ct, commit_oid, _ = await _run_git(
            worktree_path,
            "commit-tree",
            tree_oid.strip(),
            "-p",
            "HEAD",
            "-m",
            "lunax dry-run snapshot",
            env_extra={
                "GIT_AUTHOR_NAME": "Lunax",
                "GIT_AUTHOR_EMAIL": "lunax@local",
                "GIT_COMMITTER_NAME": "Lunax",
                "GIT_COMMITTER_EMAIL": "lunax@local",
            },
        )
        return commit_oid.strip() if rc_ct == 0 and commit_oid.strip() else None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


async def check_merge_conflicts(
    worktree_path: str | Path,
    base_branch: str,
) -> dict[str, Any]:
    """Hedef dala dokunmadan dry-run birleştirme çakışma kontrolü yapar."""
    wt = Path(worktree_path)
    candidate = await _snapshot_worktree_commit(wt)
    if not candidate:
        return {"can_merge_cleanly": True, "conflicts": []}

    rc, out, err = await _run_git(wt, "merge-tree", "--write-tree", base_branch, candidate)
    if rc == 0:
        return {"can_merge_cleanly": True, "conflicts": []}

    combined = f"{out}\n{err}"
    if "unknown option" in combined.lower() or "usage: git merge-tree" in combined.lower():
        # Eski Git sürümleri için güvenli yedek yol
        rc_mb, mb_out, _ = await _run_git(wt, "merge-base", base_branch, candidate)
        if rc_mb != 0 or not mb_out.strip():
            return {"can_merge_cleanly": True, "conflicts": []}
        _, legacy_out, _ = await _run_git(wt, "merge-tree", mb_out.strip(), base_branch, candidate)
        conflicts: list[str] = []
        current_file = ""
        for line in legacy_out.splitlines():
            if line.startswith("  our "):
                parts = line.split()
                if len(parts) >= 4:
                    current_file = parts[-1]
            if "<<<<<<<" in line and current_file and current_file not in conflicts:
                conflicts.append(current_file)
        return {"can_merge_cleanly": not conflicts, "conflicts": conflicts}

    conflicts = []
    for line in out.splitlines():
        m = re.search(r"CONFLICT\s*\([^)]+\):.*?in\s+(.+)$", line)
        if m:
            path_str = m.group(1).strip()
            if path_str and path_str not in conflicts:
                conflicts.append(path_str)
        elif "\t" in line and re.match(r"^[0-7]{6}\s+[0-9a-f]{40}\s+[123]\t", line):
            path_str = line.split("\t", 1)[1].strip()
            if path_str and path_str not in conflicts:
                conflicts.append(path_str)
    if not conflicts:
        # Çakışma oldu ama yol çıkarılamadıysa en az bir açıklama satırı ver
        conflicts = ["(çakışan dosya yolu tespit edildi - birleştirme öncesi inceleyin)"]
    return {"can_merge_cleanly": False, "conflicts": conflicts}


async def get_diff(worktree_path: str | Path, base_branch: str | None = None) -> dict[str, Any]:
    """Worktree değişikliklerinin gerçek unified diff, dosya istatistikleri ve çakışma kontrolünü döndürür."""
    wt = Path(worktree_path)
    info = await inspect_repo(wt)
    if not info["is_git_repo"]:
        return {
            "has_changes": False,
            "branch": None,
            "base_branch": base_branch,
            "files": [],
            "diff": "",
            "conflict_check": {"can_merge_cleanly": True, "conflicts": []},
        }

    branch = info["branch"]
    target_base = base_branch or branch or "HEAD"

    rc_mb, mb_out, _ = await _run_git(wt, "merge-base", target_base, "HEAD")
    diff_ref = mb_out.strip() if rc_mb == 0 and mb_out.strip() else "HEAD"

    status_map: dict[str, str] = {}
    rc_ns, ns_out, _ = await _run_git(wt, "diff", "--name-status", diff_ref)
    if rc_ns == 0:
        for line in ns_out.splitlines():
            parts = line.split("\t")
            if len(parts) < 2:
                continue
            code = parts[0]
            fpath = parts[-1].strip()
            if code.startswith("A"):
                status_map[fpath] = "added"
            elif code.startswith("D"):
                status_map[fpath] = "deleted"
            elif code.startswith("R"):
                status_map[fpath] = "renamed"
            else:
                status_map[fpath] = "modified"

    files_map: dict[str, dict[str, Any]] = {}
    rc_num, num_out, _ = await _run_git(wt, "diff", "--numstat", diff_ref)
    if rc_num == 0:
        for line in num_out.splitlines():
            parts = line.split("\t")
            if len(parts) < 3:
                continue
            added = int(parts[0]) if parts[0].isdigit() else 0
            removed = int(parts[1]) if parts[1].isdigit() else 0
            fpath = parts[-1].strip()
            files_map[fpath] = {
                "path": fpath,
                "status": status_map.get(fpath, "modified"),
                "added": added,
                "removed": removed,
            }

    for fpath, st_label in status_map.items():
        if fpath not in files_map:
            files_map[fpath] = {"path": fpath, "status": st_label, "added": 0, "removed": 0}

    _, diff_text, _ = await _run_git(wt, "diff", diff_ref)
    extra_diffs: list[str] = []

    rc_ut, ut_out, _ = await _run_git(wt, "ls-files", "--others", "--exclude-standard")
    if rc_ut == 0:
        for rel in ut_out.splitlines():
            rel = rel.strip()
            if not rel:
                continue
            syn_diff, added_lines = _synthesize_untracked_diff(wt, rel)
            if syn_diff:
                extra_diffs.append(syn_diff)
            files_map[rel] = {
                "path": rel,
                "status": "untracked",
                "added": added_lines,
                "removed": 0,
            }

    full_diff = diff_text
    if extra_diffs:
        if full_diff and not full_diff.endswith("\n"):
            full_diff += "\n"
        full_diff += "".join(extra_diffs)
    if len(full_diff) > _MAX_DIFF_CHARS:
        full_diff = full_diff[:_MAX_DIFF_CHARS] + "\n... [diff boyutu sınırı nedeniyle kısaltıldı]\n"

    files = sorted(files_map.values(), key=lambda x: x["path"])
    has_changes = bool(files)
    conflict_check = (
        await check_merge_conflicts(wt, target_base)
        if has_changes
        else {"can_merge_cleanly": True, "conflicts": []}
    )
    return {
        "has_changes": has_changes,
        "branch": branch,
        "base_branch": target_base,
        "files": files,
        "diff": full_diff,
        "conflict_check": conflict_check,
    }


async def merge_worktree(
    repo_path: str | Path,
    worktree_path: str | Path,
    worktree_branch: str,
    target_branch: str | None = None,
) -> dict[str, Any]:
    """Onaylanan worktree dalını ana depoya güvenli biçimde birleştirir.

    - Ana depoda kaydedilmemiş kullanıcı değişikliği varsa birleştirmeyi reddeder.
    - Çakışma olursa `git merge --abort` ile ana depoyu ve worktree'yi korur.
    """
    repo = Path(repo_path).resolve()
    wt = Path(worktree_path).resolve()

    repo_info = await inspect_repo(repo)
    if not repo_info["is_git_repo"]:
        return {
            "ok": False,
            "merged": False,
            "conflicts": [],
            "error": "Hedef klasör geçerli bir Git deposu değil.",
        }

    dest_branch = target_branch or repo_info["branch"] or ""
    try:
        dest_ref = await local_branch_ref(repo, dest_branch)
        source_ref = await local_branch_ref(repo, worktree_branch)
        if dest_ref == source_ref:
            raise GitError("Select a different target branch.")
        async with _merge_checkout(repo, dest_branch, dest_ref) as dest:
            return await _merge_into_checkout(dest, dest_branch, dest_ref, wt, worktree_branch, source_ref)
    except GitError as exc:
        return {"ok": False, "merged": False, "conflicts": [], "error": str(exc)}


async def _merge_into_checkout(
    repo: Path, dest_branch: str, dest_ref: str, wt: Path, worktree_branch: str, source_ref: str,
) -> dict[str, Any]:
    info = await inspect_repo(repo)
    rc, checked_out, _ = await _run_git(repo, "symbolic-ref", "HEAD")
    if not info["is_git_repo"] or rc != 0 or checked_out.strip() != dest_ref:
        raise GitError("The target checkout no longer has the selected branch.")
    rc, _, _ = await _run_git(repo, "rev-parse", "--verify", "MERGE_HEAD")
    if info["dirty"] or rc == 0:
        raise GitError("Hedef worktree'de kaydedilmemiş değişiklikler veya devam eden bir birleştirme var.")

    if wt.is_dir():
        wt_info = await inspect_repo(wt)
        rc, checked_out, _ = await _run_git(wt, "symbolic-ref", "HEAD")
        if rc != 0 or checked_out.strip() != source_ref:
            raise GitError("The agent checkout no longer has the session branch.")
        if wt_info["dirty"]:
            rc_add, _, err_add = await _run_git(wt, "add", "-A")
            if rc_add != 0:
                return {
                    "ok": False,
                    "merged": False,
                    "conflicts": [],
                    "error": f"Worktree değişiklikleri hazırlanırken hata oluştu: {err_add.strip()}",
                }
            rc_cm, _, err_cm = await _run_git(
                wt,
                "-c",
                "user.name=Lunax Workspace",
                "-c",
                "user.email=lunax@local",
                "commit",
                "-m",
                f"Lunax: worktree değişiklikleri ({worktree_branch})",
            )
            if rc_cm != 0 and "nothing to commit" not in err_cm.lower():
                return {
                    "ok": False,
                    "merged": False,
                    "conflicts": [],
                    "error": f"Worktree commit oluşturulamadı: {err_cm.strip()}",
                }

    rc_cnt, cnt_out, _ = await _run_git(repo, "rev-list", "--count", f"{dest_ref}..{source_ref}")
    if rc_cnt == 0 and cnt_out.strip() == "0":
        return {
            "ok": True,
            "merged": False,
            "already_up_to_date": True,
            "target_branch": dest_branch,
            "worktree_branch": worktree_branch,
            "conflicts": [],
            "message": "Hedef dal zaten güncel; birleştirilecek yeni commit yok.",
        }

    rc_m, out_m, err_m = await _run_git(
        repo,
        "-c",
        "user.name=Lunax Workspace",
        "-c",
        "user.email=lunax@local",
        "merge",
        "--no-ff",
        "-m",
        f"Lunax: {worktree_branch} dalı birleştirildi",
        "--",
        source_ref,
    )
    if rc_m != 0:
        _, conf_out, _ = await _run_git(repo, "diff", "--name-only", "--diff-filter=U")
        conflicts = [line.strip() for line in conf_out.splitlines() if line.strip()]
        if not conflicts:
            for line in f"{out_m}\n{err_m}".splitlines():
                m = re.search(r"CONFLICT\s*\([^)]+\):.*?in\s+(.+)$", line)
                if m and m.group(1).strip() not in conflicts:
                    conflicts.append(m.group(1).strip())
        rc, _, _ = await _run_git(repo, "rev-parse", "--verify", "MERGE_HEAD")
        error = (err_m or out_m).strip()
        if rc == 0:
            rc_abort, _, err_abort = await _run_git(repo, "merge", "--abort")
            if rc_abort != 0:
                error = f"Birleştirme geri alınamadı: {err_abort.strip()}"
            elif conflicts:
                error = "Birleştirme çakışması tespit edildi ve işlem geri alındı."
        return {
            "ok": False,
            "merged": False,
            "conflicts": conflicts,
            "target_branch": dest_branch,
            "worktree_branch": worktree_branch,
            "error": error,
        }

    _, head_sha, _ = await _run_git(repo, "rev-parse", "HEAD")
    return {
        "ok": True,
        "merged": True,
        "commit": head_sha.strip(),
        "target_branch": dest_branch,
        "worktree_branch": worktree_branch,
        "conflicts": [],
    }


async def cleanup_worktree(
    repo_path: str | Path,
    worktree_path: str | Path | None,
    branch: str | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """Worktree ve dalını temizler; birleştirilmemiş değişiklik varsa force=False iken reddeder."""
    repo = Path(repo_path).resolve()
    wt = Path(worktree_path).resolve() if worktree_path else None
    if wt == repo or (wt and (wt / ".git").is_dir()):
        raise GitError("The main checkout cannot be removed.")
    branch_ref = None
    if branch:
        if branch.startswith("-") or "\0" in branch:
            raise GitError("Invalid local branch name.")
        rc, _, _ = await _run_git(repo, "show-ref", "--verify", "--quiet", f"refs/heads/{branch}")
        if rc == 0:
            branch_ref = await local_branch_ref(repo, branch)

    if not force:
        if wt and wt.is_dir():
            wt_info = await inspect_repo(wt)
            if wt_info["dirty"]:
                raise WorktreeDirtyError(
                    "Worktree içinde kaydedilmemiş değişiklikler var. "
                    "Önce birleştirin veya force=true ile zorla temizleyin."
                )
        if branch_ref:
            rc, refs, _ = await _run_git(repo, "for-each-ref", f"--contains={branch_ref}", "--format=%(refname)", "refs/heads")
            if rc != 0 or not any(ref != branch_ref and not ref.startswith("refs/heads/lunax/agent-")
                                  for ref in refs.splitlines()):
                raise WorktreeDirtyError(
                    f"'{branch}' dalında birleştirilmemiş commit'ler var. "
                    "Önce birleştirin veya force=true ile zorla temizleyin."
                )

    if wt and wt.exists():
        args = ["worktree", "remove"]
        if force:
            args.append("--force")
        args.append(str(wt))
        rc_rm, _, err_rm = await _run_git(repo, *args)
        if rc_rm != 0:
            raise GitError(f"Worktree kaldırılamadı: {err_rm.strip()}")

    await _run_git(repo, "worktree", "prune")

    if branch_ref:
        rc_br, _, err_br = await _run_git(repo, "branch", "-D", "--", branch)
        if rc_br != 0:
            raise GitError(f"Worktree dalı silinemedi: {err_br.strip()}")

    return {"ok": True}
