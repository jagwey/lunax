"""Lunax Workspace sağlayıcı (provider) temel soyut sınıfı ve Windows güvenli alt-süreç yardımcıları."""
from __future__ import annotations

import abc
import asyncio
import os
import signal
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
CREATE_NEW_PROCESS_GROUP = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)

EmitFn = Callable[[str, str, dict[str, Any] | None], Awaitable[None]]
ApprovalCallback = Callable[[str, str, str, str, dict[str, Any]], Awaitable[bool]]


def subprocess_creationflags(*, new_group: bool = False) -> int:
    """Windows için konsol penceresi açmayan creationflags döndürür."""
    if os.name != "nt":
        return 0
    flags = CREATE_NO_WINDOW
    if new_group:
        flags |= CREATE_NEW_PROCESS_GROUP
    return flags


def subprocess_kwargs(*, new_group: bool = False) -> dict[str, Any]:
    """asyncio.create_subprocess_exec için platforma uygun kwargs döndürür."""
    if os.name == "nt":
        return {"creationflags": subprocess_creationflags(new_group=new_group)}
    if new_group:
        return {"start_new_session": True}
    return {}


def clean_subprocess_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    """Alt süreçlerde UTF-8 kodlaması ve renksiz temiz çıktı zorlar."""
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["NO_COLOR"] = "1"
    env["FORCE_COLOR"] = "0"
    env["CLICOLOR"] = "0"
    if extra:
        env.update(extra)
    return env


def build_command_argv(binary_path: str, args: list[str]) -> list[str]:
    """Windows .ps1 / .cmd / .bat sarmalayıcılarını shell=True kullanmadan güvenli argv'ye çevirir."""
    if os.name == "nt":
        lower = binary_path.lower()
        if lower.endswith(".ps1"):
            return [
                "powershell.exe",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                binary_path,
                *args,
            ]
        if lower.endswith((".cmd", ".bat")):
            comspec = os.environ.get("COMSPEC") or "cmd.exe"
            return [comspec, "/d", "/c", binary_path, *args]
    return [binary_path, *args]


async def kill_process_tree(pid: int | None) -> bool:
    """Verilen PID ve tüm alt süreç ağacını platforma uygun şekilde sonlandırır."""
    if not pid or pid <= 0:
        return False
    if os.name == "nt":
        try:
            proc = await asyncio.create_subprocess_exec(
                "taskkill",
                "/T",
                "/F",
                "/PID",
                str(pid),
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL,
                creationflags=CREATE_NO_WINDOW,
            )
            await asyncio.wait_for(proc.wait(), timeout=8.0)
            return True
        except Exception:
            try:
                subprocess.run(
                    ["taskkill", "/T", "/F", "/PID", str(pid)],
                    capture_output=True,
                    timeout=5,
                    creationflags=CREATE_NO_WINDOW,
                )
                return True
            except Exception:
                return False
    try:
        if pid != os.getpgid(0):
            os.killpg(pid, signal.SIGKILL)
            return True
    except ProcessLookupError:
        return True
    except Exception:
        try:
            os.kill(pid, signal.SIGKILL)
            return True
        except Exception:
            return False
    return False


async def run_probe_command(
    binary_path: str,
    args: list[str],
    *,
    timeout: float = 8.0,
    cwd: str | None = None,
) -> tuple[int, str, str]:
    """CLI keşfi ve sağlık kontrolü için kısa ömürlü güvenli alt-süreç çalıştırır."""
    argv = build_command_argv(binary_path, args)
    proc = await asyncio.create_subprocess_exec(
        *argv,
        cwd=cwd,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=clean_subprocess_env(),
        **subprocess_kwargs(new_group=True),
    )
    try:
        out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        await kill_process_tree(proc.pid)
        return -1, "", "Komut zaman aşımına uğradı"
    return (
        int(proc.returncode or 0),
        out_b.decode("utf-8", errors="replace"),
        err_b.decode("utf-8", errors="replace"),
    )


def first_existing_path(candidates: list[str | Path | None], *, allow_batch: bool = True) -> str | None:
    """Aday dosya yollarından diskte var olan ilkini döndürür."""
    for item in candidates:
        if not item:
            continue
        try:
            p = Path(item)
            if not allow_batch and os.name == "nt" and p.suffix.lower() in {".cmd", ".bat"}:
                p = p.with_suffix(".ps1")
            if p.is_file():
                return str(p)
        except Exception:
            continue
    return None


@dataclass
class TurnHandle:
    """Çalışan bir ajan turunun iptal edilebilir tutamacı."""

    proc: asyncio.subprocess.Process | None = None
    pid: int | None = None
    cancel_fn: Callable[[], Awaitable[None]] | None = None
    meta: dict[str, Any] = field(default_factory=dict)


@dataclass
class TurnResult:
    """Bir ajan turunun tamamlanma sonucu."""

    text: str = ""
    provider_session_id: str | None = None
    usage: dict[str, Any] = field(default_factory=dict)
    duration_ms: int = 0
    error: str | None = None
    cancelled: bool = False


class ProviderAdapter(abc.ABC):
    """Tüm Lunax Workspace ajan sağlayıcıları için ortak sözleşme."""

    provider_id: str = ""
    name: str = ""
    supports_acp: bool = False
    supports_resume: bool = False
    # Per-turn reasoning effort / image attachments (see turn_options.py).
    supports_effort: bool = False
    supports_images: bool = False
    install_hint: str = ""

    @abc.abstractmethod
    async def discover(self) -> dict[str, Any]:
        """Sağlayıcının kurulum, sürüm, kimlik ve model durumunu dürüstçe raporlar."""

    async def health(self) -> dict[str, Any]:
        info = await self.discover()
        ok = bool(info.get("installed")) and info.get("auth_status") in (
            "authenticated",
            "ready",
            "api_key",
            "installed",
        )
        return {
            "id": self.provider_id,
            "ok": ok,
            "installed": bool(info.get("installed")),
            "auth_status": info.get("auth_status"),
            "version": info.get("version"),
            "note": info.get("note"),
        }

    async def list_models(self) -> list[str]:
        info = await self.discover()
        return list(info.get("models") or [])

    @abc.abstractmethod
    async def run_turn(
        self,
        session: dict[str, Any],
        prompt: str,
        cwd: str,
        emit: EmitFn,
        cancel_event: asyncio.Event,
        resume_id: str | None = None,
        on_handle: Callable[[TurnHandle], None] | None = None,
        approval_callback: ApprovalCallback | None = None,
    ) -> TurnResult:
        """Verilen çalışma dizininde tek bir ajan turunu çalıştırır ve olayları yayınlar."""

    async def cancel(self, handle: TurnHandle | None) -> None:
        """Aktif alt-süreç ağacını veya özel iptal işlevini sonlandırır."""
        if handle is None:
            return
        if handle.cancel_fn is not None:
            try:
                await handle.cancel_fn()
            except Exception:
                pass
        pid = handle.pid or (handle.proc.pid if handle.proc is not None else None)
        if pid:
            await kill_process_tree(pid)
        if handle.proc is not None and handle.proc.returncode is None:
            try:
                handle.proc.kill()
            except Exception:
                pass

    async def read_usage(self) -> dict[str, Any]:
        info = await self.discover()
        return dict(info.get("usage_info") or {})
