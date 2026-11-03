"""Optional Windows elevation via the standard UAC consent prompt."""
import ctypes
import subprocess
import sys


def is_admin():
    if sys.platform != 'win32':
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except (AttributeError, OSError):
        return False


def request_elevated_restart(argv):
    if sys.platform != 'win32' or not getattr(sys, 'frozen', False) or is_admin():
        return False
    shell = ctypes.windll.shell32.ShellExecuteW
    shell.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p,
                      ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_int]
    shell.restype = ctypes.c_void_p
    try:
        result = shell(None, 'runas', sys.executable, subprocess.list2cmdline(list(argv)[1:]) or None, None, 1)
        return result is not None and int(result) > 32
    except (AttributeError, OSError, ValueError):
        return False
