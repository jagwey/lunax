"""Small separate executable: wait for REI, verify again, run setup, restart REI."""
import ctypes
import os
from pathlib import Path
import subprocess
import sys

from .updates import Release, RELEASES_URL, installed_location, verify_installer


def wait_for_parent(parent_pid: int):
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = [ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.OpenProcess(0x100000, False, parent_pid)
    if not handle:
        if ctypes.get_last_error() == 87:  # process already exited
            return
        raise OSError("REI süreci beklenemedi")
    try:
        if kernel.WaitForSingleObject(handle, 120_000) != 0:
            raise TimeoutError("REI kapanmadı; güncelleme iptal edildi")
    finally:
        kernel.CloseHandle(handle)


def apply_update(installer: Path, release: Release, executable: Path, parent_pid: int,
                 *, wait=wait_for_parent, run=subprocess.run):
    if not installed_location(executable):
        raise PermissionError("Yalnızca REI kurulum konumu güncellenebilir")
    wait(parent_pid)
    if not verify_installer(installer, release) or installer.name != release.name:
        raise ValueError("İndirilmiş kurulum dosyası doğrulanamadı")
    result = run([str(installer), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
                 shell=False, timeout=600)
    if result.returncode not in (0, 3010):
        raise RuntimeError("Kurulum tamamlanamadı")


def main():
    if os.name != "nt" or len(sys.argv) != 7:
        return 2
    installer, version, digest, size, app, parent = sys.argv[1:]
    executable = Path(app)
    release = Release(version, f"REI-Setup-{version}.exe",
                      f"{RELEASES_URL}/download/v{version}/REI-Setup-{version}.exe",
                      int(size), digest, f"{RELEASES_URL}/tag/v{version}").validate()
    if not installed_location(executable):
        return 2
    result = 0
    try:
        apply_update(Path(installer), release, executable, int(parent))
    except Exception:
        result = 1
        (Path(installer).parent / "update-error.txt").write_text(
            "Güncelleme uygulanamadı. Önceki sürüm korunuyor.\n", encoding="utf-8")
    finally:
        if executable.is_file():
            subprocess.Popen([str(executable)], env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"},
                             creationflags=subprocess.CREATE_NO_WINDOW)
    return result
