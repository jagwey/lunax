"""Frozen application entry point, with a non-GUI version probe for installers."""
import json
from pathlib import Path
import sys

if len(sys.argv) == 3 and sys.argv[1] == "--rei-report-version":
    from rei import __version__
    Path(sys.argv[2]).write_text(json.dumps({"version": __version__}), encoding="utf-8")
    raise SystemExit(0)

from Main import main

if __name__ == "__main__":
    raise SystemExit(main())
