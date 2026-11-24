"""Persistent interactive PTY terminals for workspace sessions.

Each session can own a few real shells (PowerShell on Windows through pywinpty,
``$SHELL`` or bash on POSIX through the stdlib ``pty``). The shell keeps running while
no browser is attached; a reader thread keeps the last ~200 KB of output so a
reconnecting client gets the screen back. Terminals with no client for 30 minutes are
reaped, at most 8 live PTYs exist at once, and everything dies on session delete or
server shutdown.

Lessons carried over from ``server/terminal.py``: kill the process before closing the
fd, never block the event loop on a read, and use list argv only.
"""
from __future__ import annotations

import os
import secrets
import shutil
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable

from .pty_backends import default_factory

IS_WINDOWS = os.name == "nt"
SCROLLBACK_CHARS = 200_000
MAX_TERMINALS = 8
IDLE_SECONDS = 30 * 60
TICKET_TTL = 30.0
REAP_INTERVAL = 60.0

_PS_INIT = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8"


class PtyUnavailableError(RuntimeError):
    """No PTY backend on this machine (pywinpty missing on Windows, or no pty module)."""


class PtyLimitError(RuntimeError):
    """The global live-terminal cap is reached."""


def detect_backend() -> tuple[str | None, str | None]:
    """Return ``(backend, reason)``; backend is ``winpty``, ``posix`` or ``None``."""
    if IS_WINDOWS:
        try:
            import winpty  # noqa: F401
        except Exception:
            return None, "pywinpty_missing"
        return "winpty", None
    try:
        import pty  # noqa: F401
        import termios  # noqa: F401
    except Exception:
        return None, "unsupported"
    return "posix", None


def shell_argv() -> list[str]:
    custom = str(os.getenv("REI_TERMINAL_SHELL", "")).strip()
    if custom:
        return [custom]
    if IS_WINDOWS:
        exe = shutil.which("pwsh") or shutil.which("powershell.exe") or shutil.which("powershell")
        if exe:
            return [exe, "-NoLogo", "-NoExit", "-Command", _PS_INIT]
        return [shutil.which("cmd.exe") or "cmd.exe"]
    sh = str(os.getenv("SHELL", "")).strip()
    if sh and Path(sh).exists():
        return [sh]
    for name in ("bash", "sh"):
        found = shutil.which(name)
        if found:
            return [found]
    return ["/bin/sh"]


def shell_env() -> dict[str, str]:
    try:
        import terminal as _legacy  # server/terminal.py, patches a thin server PATH

        env = dict(_legacy._env())
    except Exception:
        env = dict(os.environ)
        env["TERM"] = "xterm-256color"
        env.setdefault("COLORTERM", "truecolor")
        if not IS_WINDOWS:
            env.setdefault("LANG", "C.UTF-8")
    env["TERM"] = "xterm-256color"
    env["LUNAX_IN_TERMINAL"] = "1"
    return {str(k): str(v) for k, v in env.items()}


def _clamp(rows: Any, cols: Any) -> tuple[int, int]:
    try:
        r = int(rows)
    except Exception:
        r = 24
    try:
        c = int(cols)
    except Exception:
        c = 80
    return max(2, min(r, 500)), max(10, min(c, 1000))


# ----------------------------------------------------------------------
# Terminal and manager
# ----------------------------------------------------------------------

Subscriber = Callable[[str, Any], None]


class PtyTerminal:
    def __init__(self, session_id: str, cwd: str, proc: Any, rows: int, cols: int, now: float, index: int) -> None:
        self.id = uuid.uuid4().hex[:12]
        self.session_id = session_id
        self.cwd = cwd
        self.proc = proc
        self.rows, self.cols = rows, cols
        self.index = index
        self.created = now
        self.last_detach = now
        self.exited = False
        self.exit_code: int | None = None
        self._buffer = ""
        self._lock = threading.Lock()
        self._subs: list[Subscriber] = []
        self._thread = threading.Thread(target=self._pump, name=f"lunax-pty-{self.id}", daemon=True)
        self._thread.start()

    # Reader thread: never touches asyncio, subscribers hop threads themselves.
    def _pump(self) -> None:
        while True:
            try:
                data = self.proc.read()
            except Exception:
                self.proc.kill()
                break
            if data is None:
                break
            if data:
                with self._lock:
                    self._buffer = (self._buffer + data)[-SCROLLBACK_CHARS:]
                    subs = list(self._subs)
                for cb in subs:
                    try:
                        cb("out", data)
                    except Exception:
                        pass
        code = None
        try:
            code = self.proc.exit_code()
            close = getattr(self.proc, "close", None)
            if close is not None:
                close()
        except Exception:
            pass
        with self._lock:
            self.exited = True
            self.exit_code = code
            subs = list(self._subs)
        for cb in subs:
            try:
                cb("exit", code)
            except Exception:
                pass

    def attach(self, cb: Subscriber) -> str:
        with self._lock:
            self._subs.append(cb)
            return self._buffer

    def detach(self, cb: Subscriber, now: float) -> None:
        with self._lock:
            if cb in self._subs:
                self._subs.remove(cb)
            if not self._subs:
                self.last_detach = now

    @property
    def clients(self) -> int:
        with self._lock:
            return len(self._subs)

    def scrollback(self) -> str:
        with self._lock:
            return self._buffer

    def write(self, data: str) -> None:
        if not self.exited and data:
            self.proc.write(data)

    def resize(self, rows: Any, cols: Any) -> None:
        r, c = _clamp(rows, cols)
        self.rows, self.cols = r, c
        if not self.exited:
            try:
                self.proc.resize(r, c)
            except Exception:
                pass

    def kill(self, wait: float = 2.0) -> None:
        try:
            self.proc.kill()
        except Exception:
            pass
        self._thread.join(timeout=wait)
        with self._lock:
            self.exited = True

    def public(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "session_id": self.session_id,
            "index": self.index,
            "cwd": self.cwd,
            "rows": self.rows,
            "cols": self.cols,
            "exited": self.exited,
            "exit_code": self.exit_code,
            "clients": self.clients,
            "pid": getattr(self.proc, "pid", None),
        }


class PtyManager:
    def __init__(
        self,
        *,
        max_terminals: int = MAX_TERMINALS,
        idle_seconds: float = IDLE_SECONDS,
        clock: Callable[[], float] = time.monotonic,
        factory: Callable[..., Any] | None = None,
        backend: tuple[str | None, str | None] | None = None,
    ) -> None:
        self.max_terminals = max_terminals
        self.idle_seconds = idle_seconds
        self.clock = clock
        self.backend, self.reason = backend if backend is not None else detect_backend()
        self.factory = factory or default_factory(self.backend)
        if factory is not None and self.backend is None:
            self.backend, self.reason = "custom", None
        self._terms: dict[str, PtyTerminal] = {}
        self._stopping: set[str] = set()
        self._tickets: dict[str, tuple[str, str, float]] = {}
        self._lock = threading.Lock()
        self._reaper: threading.Thread | None = None
        self._stop = threading.Event()

    # -- availability ---------------------------------------------------
    def availability(self) -> dict[str, Any]:
        ok = self.factory is not None
        return {
            "available": ok,
            "backend": self.backend if ok else None,
            "reason": None if ok else (self.reason or "unsupported"),
            "platform": sys.platform,
            "max": self.max_terminals,
            "live": self.live_count(),
        }

    def live_count(self) -> int:
        with self._lock:
            return self._live_count_locked()

    def _live_count_locked(self) -> int:
        return len(self._stopping) + sum(1 for t in self._terms.values() if not t.exited)

    # -- lifecycle ------------------------------------------------------
    def spawn(self, session_id: str, cwd: str, rows: Any = 24, cols: Any = 80) -> PtyTerminal:
        if self.factory is None:
            raise PtyUnavailableError(self.reason or "unsupported")
        if not Path(cwd).is_dir():
            raise FileNotFoundError(cwd)
        r, c = _clamp(rows, cols)
        with self._lock:
            if self._stop.is_set():
                raise PtyUnavailableError("shutdown")
            if self._live_count_locked() >= self.max_terminals:
                raise PtyLimitError(str(self.max_terminals))
            index = 1 + max((t.index for t in self._terms.values() if t.session_id == session_id), default=0)
            proc = self.factory(shell_argv(), str(cwd), shell_env(), r, c)
            term = PtyTerminal(session_id, str(cwd), proc, r, c, self.clock(), index)
            self._terms[term.id] = term
            self._ensure_reaper()
        return term

    def get(self, terminal_id: str, session_id: str | None = None) -> PtyTerminal | None:
        with self._lock:
            term = self._terms.get(terminal_id)
        if term is None or (session_id is not None and term.session_id != session_id):
            return None
        return term

    def list_for_session(self, session_id: str) -> list[PtyTerminal]:
        with self._lock:
            items = [t for t in self._terms.values() if t.session_id == session_id]
        return sorted(items, key=lambda t: t.index)

    def attach(self, terminal_id: str, session_id: str, callback: Subscriber) -> tuple[PtyTerminal, str] | None:
        with self._lock:
            term = self._terms.get(terminal_id)
            if term is None or term.session_id != session_id:
                return None
            return term, term.attach(callback)

    def _remove_locked(self, terminal_id: str) -> PtyTerminal | None:
        term = self._terms.pop(terminal_id, None)
        if term is not None:
            if not term.exited:
                self._stopping.add(terminal_id)
            self._tickets = {k: v for k, v in self._tickets.items() if v[1] != terminal_id}
        return term

    def _stop_terminal(self, term: PtyTerminal) -> None:
        try:
            term.kill()
        finally:
            with self._lock:
                self._stopping.discard(term.id)

    def kill(self, terminal_id: str) -> bool:
        with self._lock:
            term = self._remove_locked(terminal_id)
        if term is None:
            return False
        self._stop_terminal(term)
        return True

    def restart(self, terminal_id: str, session_id: str, cwd: str) -> PtyTerminal:
        old = self.get(terminal_id, session_id)
        rows, cols = (old.rows, old.cols) if old else (24, 80)
        if old:
            self.kill(old.id)
        return self.spawn(session_id, cwd, rows, cols)

    def kill_session(self, session_id: str) -> int:
        with self._lock:
            ids = [t.id for t in self._terms.values() if t.session_id == session_id]
        for tid in ids:
            self.kill(tid)
        return len(ids)

    def reap(self) -> list[str]:
        now = self.clock()
        with self._lock:
            victims = [
                t.id for t in self._terms.values()
                if t.clients == 0 and now - t.last_detach >= self.idle_seconds
            ]
            terms = [self._remove_locked(tid) for tid in victims]
            self._prune_tickets_locked(now)
        for term in terms:
            if term is not None:
                self._stop_terminal(term)
        return victims

    def shutdown(self) -> None:
        with self._lock:
            self._stop.set()
            ids = list(self._terms)
        for tid in ids:
            self.kill(tid)
        if self._reaper is not None:
            self._reaper.join(timeout=2.0)

    def _ensure_reaper(self) -> None:
        if self._reaper is not None and self._reaper.is_alive():
            return

        def _loop() -> None:
            while not self._stop.wait(REAP_INTERVAL):
                try:
                    self.reap()
                except Exception:
                    pass

        self._reaper = threading.Thread(target=_loop, name="lunax-pty-reaper", daemon=True)
        self._reaper.start()

    # -- tickets: short-lived, single use, bound to one terminal ---------
    def issue_ticket(self, session_id: str, terminal_id: str, ttl: float = TICKET_TTL) -> str:
        ticket = secrets.token_urlsafe(32)
        with self._lock:
            now = self.clock()
            self._prune_tickets_locked(now)
            self._tickets[ticket] = (session_id, terminal_id, now + ttl)
        return ticket

    def redeem_ticket(self, ticket: Any, session_id: str, terminal_id: str) -> bool:
        if not isinstance(ticket, str) or not ticket:
            return False
        with self._lock:
            entry = self._tickets.pop(ticket, None)
            now = self.clock()
        if entry is None:
            return False
        sid, tid, expires = entry
        return sid == session_id and tid == terminal_id and now <= expires

    def _prune_tickets_locked(self, now: float) -> None:
        self._tickets = {k: v for k, v in self._tickets.items() if v[2] >= now}
