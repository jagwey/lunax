"""PTY process backends for pty_manager.py.

Both expose ``read() -> str | None`` (None means EOF, "" means nothing yet), ``write``,
``resize``, ``alive``, ``exit_code`` and ``kill``. Windows uses pywinpty (ConPTY); POSIX
uses the stdlib ``pty`` module with the child as a session leader.
"""
from __future__ import annotations

import os
import subprocess
from typing import Any, Callable


class _WinptyProcess:
    def __init__(self, argv: list[str], cwd: str, env: dict[str, str], rows: int, cols: int) -> None:
        import winpty

        self._p = winpty.PtyProcess.spawn(argv, cwd=cwd, env=env, dimensions=(rows, cols))
        self.pid = getattr(self._p, "pid", None)

    def read(self) -> str | None:
        try:
            data = self._p.read(4096)
        except EOFError:
            return None
        except Exception:
            return None if not self.alive() else ""
        return data if isinstance(data, str) else data.decode("utf-8", "replace")

    def write(self, data: str) -> None:
        self._p.write(data)

    def resize(self, rows: int, cols: int) -> None:
        self._p.setwinsize(rows, cols)

    def alive(self) -> bool:
        try:
            return bool(self._p.isalive())
        except Exception:
            return False

    def exit_code(self) -> int | None:
        return getattr(self._p, "exitstatus", None)

    def kill(self) -> None:
        try:
            self._p.terminate(force=True)
        except Exception:
            pass


class _PosixProcess:
    def __init__(self, argv: list[str], cwd: str, env: dict[str, str], rows: int, cols: int) -> None:
        import codecs
        import pty
        import sys
        import threading

        master, slave = pty.openpty()
        try:
            self._set_size(master, rows, cols)
            # Acquire the controlling terminal in a fresh child, after exec. A preexec_fn
            # can deadlock before exec when the server or the PTY reader has other threads.
            setup = "import fcntl, os, sys, termios\nfcntl.ioctl(0, termios.TIOCSCTTY, 0)\nos.execvpe(sys.argv[1], sys.argv[1:], os.environ)"
            self._proc = subprocess.Popen(
                [sys.executable, "-I", "-c", setup, *argv], cwd=cwd, env=env,
                stdin=slave, stdout=slave, stderr=slave, close_fds=True, start_new_session=True,
            )
        except BaseException:
            os.close(master)
            raise
        finally:
            os.close(slave)
        self._fd = master
        self.pid = self._proc.pid
        self._decoder = codecs.getincrementaldecoder("utf-8")("replace")
        self._closed = False
        self._close_lock = threading.Lock()

    @staticmethod
    def _set_size(fd: int, rows: int, cols: int) -> None:
        import fcntl
        import struct
        import termios

        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def read(self) -> str | None:
        import select

        if self._closed:
            return None
        try:
            ready, _, _ = select.select([self._fd], [], [], 0.5)
        except (OSError, ValueError):
            return None
        if not ready:
            return "" if self.alive() else None
        try:
            chunk = os.read(self._fd, 4096)
        except OSError:
            return None
        if not chunk:
            return None
        return self._decoder.decode(chunk)

    def write(self, data: str) -> None:
        if not self._closed:
            os.write(self._fd, data.encode("utf-8", "replace"))

    def resize(self, rows: int, cols: int) -> None:
        if not self._closed:
            self._set_size(self._fd, rows, cols)

    def alive(self) -> bool:
        return self._proc.poll() is None

    def exit_code(self) -> int | None:
        return self._proc.poll()

    def kill(self) -> None:
        import signal

        if self.alive():
            try:
                os.killpg(self._proc.pid, signal.SIGHUP)
            except Exception:
                pass
            try:
                self._proc.wait(timeout=1.5)
            except Exception:
                try:
                    os.killpg(self._proc.pid, signal.SIGKILL)
                    self._proc.wait(timeout=1.5)
                except (ProcessLookupError, subprocess.TimeoutExpired):
                    pass
        self.close()

    def close(self) -> None:
        with self._close_lock:
            if not self._closed:
                self._closed = True
                os.close(self._fd)


def default_factory(backend: str | None) -> Callable[..., Any] | None:
    if backend == "winpty":
        return _WinptyProcess
    if backend == "posix":
        return _PosixProcess
    return None
