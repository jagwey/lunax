#!/usr/bin/env python3
"""Build the desktop app and Android icons from the Kaedehara Kazuha icon pack.

    python packaging/make_icons.py

Writes packaging/assets/rei.ico (Windows installer and shortcuts), packaging/assets/rei.icns
and REI.app/Contents/Resources/rei.icns (macOS), android/app/src/main/res/drawable/rei_icon.png,
and the Windows setup wizard pictures: wizard-<pct>.bmp and wizard-small-<pct>.bmp.
"""
from pathlib import Path
import shutil

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "dashboard" / "icon-512.png"
KAZUHA_ICO = ROOT / "dashboard" / "mascot" / "kazuha.ico"
KAZUHA_256 = ROOT / "dashboard" / "mascot" / "icons" / "kazuha-icon-256.png"
ANDROID_ICON = ROOT / "android" / "app" / "src" / "main" / "res" / "drawable" / "rei_icon.png"
OUT = ROOT / "packaging" / "assets"

WIZ_BIG = (164, 314)
WIZ_SMALL = (55, 55)
SCALES = (100, 125, 150, 175, 200, 225, 250)
BG_DARK = (12, 20, 24)       # #0C1418 deep Kazuha slate
ACCENT = (224, 72, 46)       # #E0482E autumn maple accent
FONT_CANDIDATES = (
    "C:/Windows/Fonts/segoeuib.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/usr/share/fonts/opentype/inter/Inter-Bold.otf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
)


def _font(size: int):
    for f in FONT_CANDIDATES:
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def _wizard_big(logo: Image.Image, pct: int) -> Image.Image:
    w, h = (round(v * pct / 100) for v in WIZ_BIG)
    img = Image.new("RGB", (w, h), BG_DARK)
    d = ImageDraw.Draw(img)
    d.rectangle([0, h - max(3, h // 80), w, h], fill=ACCENT)
    side = round(w * 0.74)
    mark = logo.resize((side, side), Image.Resampling.LANCZOS)
    top = round(h * 0.20)
    img.paste(mark, ((w - side) // 2, top), mark)
    font = _font(round(w * 0.16))
    text = "REI"
    tw = d.textlength(text, font=font)
    d.text(((w - tw) / 2, top + side + round(h * 0.06)), text, font=font, fill=(244, 246, 248))
    return img


def _wizard_small(logo: Image.Image, pct: int) -> Image.Image:
    w, h = (round(v * pct / 100) for v in WIZ_SMALL)
    img = Image.new("RGB", (w, h), (255, 255, 255))
    side = round(w * 0.88)
    mark = logo.resize((side, side), Image.Resampling.LANCZOS)
    img.paste(mark, ((w - side) // 2, (h - side) // 2), mark)
    return img


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC).convert("RGBA")
    if KAZUHA_ICO.exists():
        shutil.copyfile(KAZUHA_ICO, OUT / "rei.ico")
    else:
        img.save(OUT / "rei.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    img.save(OUT / "rei.icns")
    res = ROOT / "REI.app" / "Contents" / "Resources"
    res.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(OUT / "rei.icns", res / "rei.icns")

    if ANDROID_ICON.parent.exists():
        if KAZUHA_256.exists():
            shutil.copyfile(KAZUHA_256, ANDROID_ICON)
        else:
            img.resize((256, 256), Image.Resampling.LANCZOS).save(ANDROID_ICON, format="PNG")

    for pct in SCALES:
        _wizard_big(img, pct).save(OUT / f"wizard-{pct}.bmp")
        _wizard_small(img, pct).save(OUT / f"wizard-small-{pct}.bmp")
    print("wrote", OUT / "rei.ico", OUT / "rei.icns", f"and {2 * len(SCALES)} wizard pictures")


if __name__ == "__main__":
    main()
