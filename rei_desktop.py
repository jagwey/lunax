"""Backwards-compatible desktop entrypoint wrapper for Lunax (lunax_desktop.py).

Keeps legacy imports (`from rei_desktop import ...`), test patches
(`patch('rei_desktop.time.monotonic', ...)`), and CLI invocations working 100%.
"""
from __future__ import annotations

import time  # noqa: F401 - preserve patch('rei_desktop.time.monotonic', ...)
import lunax_desktop as _lunax_desktop
from lunax_desktop import *  # noqa: F401,F403

if __name__ == "__main__":
    raise SystemExit(_lunax_desktop.main())
