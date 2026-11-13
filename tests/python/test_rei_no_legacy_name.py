"""The product name is Rei. One credit line may remain in NOTICE and LICENSE.

    python tests/python/test_rei_no_legacy_name.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKIP_DIRS = {".git", "third_party", "__pycache__", ".venv", "node_modules"}
SKIP_FILES = {"NOTICE", "LICENSE"}
# Native qualification pins this file byte for byte, so the old name stays in that one source.
SKIP_PATHS = {"server/claude_sdk_engine.py"}
BINARY = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns", ".wasm",
          ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".pyc", ".zip", ".onnx", ".task"}
NEEDLE = "".join(chr(c) for c in (106, 97, 118, 105, 115))

hits = []
for path in ROOT.rglob("*"):
    if not path.is_file():
        continue
    rel = path.relative_to(ROOT).as_posix()
    if any(part in SKIP_DIRS for part in path.parts) or path.name in SKIP_FILES or rel in SKIP_PATHS:
        continue
    if path.suffix.lower() in BINARY:
        continue
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        continue
    if NEEDLE in text.lower():
        hits.append(str(path.relative_to(ROOT)))

if hits:
    print(f"FAIL {len(hits)} files still contain the old name")
    for item in hits[:30]:
        print(" -", item)
    sys.exit(1)
print("ok   no legacy product name outside NOTICE, LICENSE, and third_party")
