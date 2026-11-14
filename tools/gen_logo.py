#!/usr/bin/env python3
"""Generate Rei logo, favicon, PWA icons, and SVG emblem from the Kaedehara Kazuha icon pack.

    python tools/gen_logo.py

Outputs:
  dashboard/logo.png      - 512x512 main logo
  dashboard/favicon.png   - 64x64 favicon
  dashboard/icon-192.png  - 192x192 PWA icon
  dashboard/icon-512.png  - 512x512 PWA icon
  dashboard/logo.svg      - crisp SVG wrapper around 128x128 Kazuha icon
"""

from __future__ import annotations

import base64
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "dashboard"
MASCOT_ICONS = OUT_DIR / "mascot" / "icons"
MASTER_ICON = MASCOT_ICONS / "kazuha-icon-512.png"


def _load_icon(size: int) -> Image.Image:
    exact = MASCOT_ICONS / f"kazuha-icon-{size}.png"
    if exact.exists():
        return Image.open(exact).convert("RGBA")
    src = MASTER_ICON if MASTER_ICON.exists() else (OUT_DIR / "mascot" / "portrait.png")
    img = Image.open(src).convert("RGBA")
    if img.size != (size, size):
        img = img.resize((size, size), Image.Resampling.LANCZOS)
    return img


def main() -> int:
    for name, size in [
        ("logo.png", 512),
        ("favicon.png", 64),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ]:
        p = OUT_DIR / name
        _load_icon(size).save(p, format="PNG")
        print(f"  {p.relative_to(ROOT)}  {size}x{size}")

    svg_img = _load_icon(128)
    buf = BytesIO()
    svg_img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">\n'
        '  <image width="128" height="128" image-rendering="pixelated" '
        f'href="data:image/png;base64,{b64}"/>\n'
        "</svg>\n"
    )
    svg_path = OUT_DIR / "logo.svg"
    svg_path.write_text(svg, encoding="utf-8")
    print(f"  {svg_path.relative_to(ROOT)}  128x128")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
