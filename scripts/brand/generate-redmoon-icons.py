"""Regenerate every Lunax brand icon from the red moon logo.

Usage: python scripts/brand/generate-redmoon-icons.py [--preview out.png]

Source: apps/mobile/assets/brand/lunax-redmoon-source.png (1312x1199, black background,
moon + star mark on top, LUNAX wordmark below). App icons use only the mark.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
PRIMARY_SOURCE = ROOT / "assets/brand/lunax-redmoon-source.png"
FALLBACK_SOURCE = ROOT / "apps/mobile/assets/brand/lunax-redmoon-source.png"
SOURCE = PRIMARY_SOURCE if PRIMARY_SOURCE.exists() else FALLBACK_SOURCE
ANDROID_RES = ROOT / "apps/mobile/android/app/src/main/res"

# Geometry of the mark inside the source image (measured).
MARK_CENTER = (648, 422)
MARK_CROP_HALF = 360  # square crop around the mark, glow included
MARK_SOLID_RATIO = 606 / 720  # solid mark diameter relative to the crop
WORDMARK_TOP = 737  # first row of the wordmark; everything from here is blanked
FADE_START = 724


def load_mark_rgb() -> np.ndarray:
    """Square float RGB crop (0..1) of the mark on black, wordmark removed."""
    src = np.asarray(Image.open(SOURCE).convert("RGB")).astype(np.float64) / 255.0
    cx, cy = MARK_CENTER
    h = MARK_CROP_HALF
    out = np.zeros((2 * h, 2 * h, 3))
    y0, y1, x0, x1 = cy - h, cy + h, cx - h, cx + h
    sy0, sx0 = max(y0, 0), max(x0, 0)
    sy1, sx1 = min(y1, src.shape[0]), min(x1, src.shape[1])
    out[sy0 - y0 : sy1 - y0, sx0 - x0 : sx1 - x0] = src[sy0:sy1, sx0:sx1]
    rows = np.arange(y0, y1)
    fade = np.clip((WORDMARK_TOP - rows) / (WORDMARK_TOP - FADE_START), 0.0, 1.0)
    out *= fade[:, None, None]
    out[out < 3 / 255] = 0.0  # kill JPEG-ish noise floor so transparent assets stay clean
    return out


MARK = load_mark_rgb()


def mark_rgba_unpremultiplied() -> Image.Image:
    """Mark with alpha = brightness, so it composites on black exactly like the source."""
    a = MARK.max(axis=2)
    safe = np.where(a > 0, a, 1.0)
    rgb = np.clip(MARK / safe[..., None], 0, 1)
    arr = np.dstack([rgb, a])
    return Image.fromarray((arr * 255).round().astype(np.uint8), "RGBA")


def mark_silhouette() -> Image.Image:
    """White solid silhouette on transparent (monochrome + notification icons)."""
    from scipy import ndimage

    r = MARK[..., 0]
    alpha = np.clip((r - 0.12) / 0.14, 0, 1)
    # Fill the dark crater pockets inside the moon so the silhouette reads as one solid shape,
    # while leaving the large empty disk inside the crescent open.
    yy, xx = np.mgrid[-6:7, -6:7]
    disk = xx * xx + yy * yy <= 36
    solid = ndimage.binary_closing(alpha >= 0.5, structure=disk, iterations=1)
    # Opening the empty area cuts the thin channels that join crater pockets to the inner disk.
    yy, xx = np.mgrid[-9:10, -9:10]
    empty = ndimage.binary_opening(~solid, structure=xx * xx + yy * yy <= 81)
    labels, count = ndimage.label(empty)
    sizes = ndimage.sum(empty, labels, range(1, count + 1))
    keep_empty = np.isin(labels, np.where(sizes >= 8000)[0] + 1)
    # Only fill pockets inside the moon's outer circle (fitted to the left limb), so the thin
    # gap between the moon and the outer arc stays open.
    ys, xs = [], []
    for y in range(solid.shape[0]):
        row = np.where(solid[y])[0]
        if row.size and row[0] < solid.shape[1] * 0.45:
            ys.append(y)
            xs.append(row[0])
    ys_a, xs_a = np.array(ys, float), np.array(xs, float)
    a_mat = np.c_[2 * xs_a, 2 * ys_a, np.ones_like(xs_a)]
    cx, cy, c = np.linalg.lstsq(a_mat, xs_a**2 + ys_a**2, rcond=None)[0]
    rad = np.sqrt(c + cx * cx + cy * cy)
    gy, gx = np.mgrid[0 : solid.shape[0], 0 : solid.shape[1]]
    inside = (gx - cx) ** 2 + (gy - cy) ** 2 <= (rad - 2) ** 2
    # Inner dark disk: robust circle fit to the left boundary of the empty region around the
    # star, dropping points that bulge outward (crater pockets merging into it).
    # Seed on a diagonal from the star centre so the seed is never on a star ray.
    seed_y, seed_x = int(366 * 1), 470
    hole = (labels == labels[seed_y + 50, seed_x]) & inside
    hy, hx = [], []
    for y in range(hole.shape[0]):
        row = np.where(hole[y])[0]
        if row.size:
            hy.append(y)
            hx.append(row[0])
    hy_a, hx_a = np.array(hy, float), np.array(hx, float)
    sel = np.ones_like(hx_a, bool)
    for _ in range(6):
        m = np.c_[2 * hx_a[sel], 2 * hy_a[sel], np.ones(sel.sum())]
        icx, icy, ic = np.linalg.lstsq(m, hx_a[sel] ** 2 + hy_a[sel] ** 2, rcond=None)[0]
        irad = np.sqrt(ic + icx * icx + icy * icy)
        dist = np.hypot(hx_a - icx, hy_a - icy)
        sel = dist <= irad + 2
    print("inner", icx, icy, irad) if __import__("os").environ.get("DBG") else None
    in_hole = (gx - icx) ** 2 + (gy - icy) ** 2 <= (irad + 1) ** 2
    keep_empty = (keep_empty & ~inside) | in_hole | (~solid & ~inside)
    filled = ndimage.gaussian_filter((~keep_empty).astype(np.float64), 1.0)
    # Fill only inside the shape: where the closed mask agrees there is body.
    alpha = np.maximum(alpha, np.where(solid | ~keep_empty, filled, 0.0))
    arr = np.zeros(MARK.shape[:2] + (4,))
    arr[..., :3] = 1.0
    arr[..., 3] = alpha
    return Image.fromarray((arr * 255).round().astype(np.uint8), "RGBA")


MARK_RGBA = mark_rgba_unpremultiplied()
MARK_WHITE = mark_silhouette()


def place(mark: Image.Image, size: int, mark_ratio: float, bg=None) -> Image.Image:
    """Center the mark so its solid body spans mark_ratio of the canvas."""
    crop_px = max(1, round(size * mark_ratio / MARK_SOLID_RATIO))
    scaled = mark.resize((crop_px, crop_px), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), bg if bg else (0, 0, 0, 0))
    off = (size - crop_px) // 2
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if off >= 0:
        layer.paste(scaled, (off, off))
    else:
        layer = scaled.crop((-off, -off, -off + size, -off + size))
    return Image.alpha_composite(canvas, layer)


def rounded(img: Image.Image, inset_ratio: float, radius_ratio: float) -> Image.Image:
    """macOS / web style rounded square with transparent margin."""
    size = img.width
    inset = round(size * inset_ratio)
    inner = size - 2 * inset
    tile = img.resize((inner, inner), Image.LANCZOS)
    scale = 4
    mask = Image.new("L", (inner * scale, inner * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, inner * scale - 1, inner * scale - 1), radius=round(inner * radius_ratio) * scale, fill=255
    )
    mask = mask.resize((inner, inner), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(tile, (inset, inset), mask)
    return out


def circle(img: Image.Image) -> Image.Image:
    size = img.width
    scale = 4
    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * scale - 1, size * scale - 1), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


BLACK = (0, 0, 0, 255)
DEV_BG = (10, 14, 22, 255)
NIGHTLY_BG = (18, 6, 12, 255)


def full_icon(size: int, bg=BLACK) -> Image.Image:
    """Opaque square with the crimson crescent mark, ratio tuned so tiny sizes stay legible."""
    ratio = 0.9 if size <= 32 else 0.84 if size <= 64 else 0.78
    return place(MARK_RGBA, size, ratio, bg)


def rounded_icon(size: int, bg=BLACK) -> Image.Image:
    return rounded(full_icon(size, bg), 31 / 1024 if size >= 256 else 0.0, 0.225)


def save(img: Image.Image, rel: str | Path) -> None:
    path = ROOT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.suffix == ".webp":
        img.save(path, "WEBP", lossless=True, quality=100)
    else:
        img.save(path, optimize=True)
    print("wrote", path.relative_to(ROOT))


def save_ico(rel: str, sizes: list[int], maker) -> None:
    path = ROOT / rel
    big = maker(max(sizes))
    frames = [maker(s) for s in sizes]
    big.save(path, format="ICO", sizes=[(s, s) for s in sizes], append_images=frames)
    print("wrote", path.relative_to(ROOT), sizes)


def main() -> None:
    web_desktop_only = "--web-desktop-only" in sys.argv

    # Expo source assets (apps/mobile/assets), names unchanged so app.config.ts keeps working.
    if not web_desktop_only:
        save(place(MARK_RGBA, 1024, 0.56), "apps/mobile/assets/android-icon-foreground.png")
        save(place(MARK_WHITE, 1024, 0.56), "apps/mobile/assets/android-icon-mark.png")
        save(place(MARK_WHITE, 96, 0.9), "apps/mobile/assets/android-notification-icon.png")
        save(place(MARK_RGBA, 1024, 0.55), "apps/mobile/assets/android-splash-icon-prod.png")

    # Production brand set (assets/prod) used by iOS, desktop and web builds.
    save(full_icon(1024), "assets/prod/black-ios-1024.png")
    save(rounded_icon(1024), "assets/prod/black-macos-1024.png")
    save(rounded_icon(1024), "assets/prod/black-universal-1024.png")
    save(full_icon(180), "assets/prod/lunax-black-web-apple-touch-180.png")
    save(full_icon(16), "assets/prod/lunax-black-web-favicon-16x16.png")
    save(full_icon(32), "assets/prod/lunax-black-web-favicon-32x32.png")
    save(rounded(full_icon(192), 5 / 192, 0.225), "assets/prod/lunax-black-web-icon-192x192.png")
    save(rounded(full_icon(512), 13 / 512, 0.225), "assets/prod/lunax-black-web-icon-512x512.png")
    save_ico("assets/prod/lunax-black-web-favicon.ico", [16, 32, 48], full_icon)
    save_ico("assets/prod/lunax-black-windows.ico", [16, 24, 32, 48, 64, 128, 256], full_icon)
    save_ico("apps/desktop/resources/icon.ico", [16, 24, 32, 48, 64, 128, 256], full_icon)

    # Development & Nightly brand sets (crimson crescent mark on distinct dark canvases).
    dev_icon = lambda s: full_icon(s, DEV_BG)
    nightly_icon = lambda s: full_icon(s, NIGHTLY_BG)
    save(full_icon(1024, DEV_BG), "assets/dev/blueprint-ios-1024.png")
    save(rounded_icon(1024, DEV_BG), "assets/dev/blueprint-macos-1024.png")
    save(rounded_icon(1024, DEV_BG), "assets/dev/blueprint-universal-1024.png")
    save(full_icon(180, DEV_BG), "assets/dev/blueprint-web-apple-touch-180.png")
    save(full_icon(16, DEV_BG), "assets/dev/blueprint-web-favicon-16x16.png")
    save(full_icon(32, DEV_BG), "assets/dev/blueprint-web-favicon-32x32.png")
    save(rounded(full_icon(192, DEV_BG), 5 / 192, 0.225), "assets/dev/blueprint-web-icon-192x192.png")
    save(rounded(full_icon(512, DEV_BG), 13 / 512, 0.225), "assets/dev/blueprint-web-icon-512x512.png")
    save_ico("assets/dev/blueprint-web-favicon.ico", [16, 32, 48], dev_icon)
    save_ico("assets/dev/blueprint-windows.ico", [16, 24, 32, 48, 64, 128, 256], dev_icon)

    save(full_icon(1024, NIGHTLY_BG), "assets/nightly/nightly-ios-1024.png")
    save(rounded_icon(1024, NIGHTLY_BG), "assets/nightly/nightly-macos-1024.png")
    save(rounded_icon(1024, NIGHTLY_BG), "assets/nightly/nightly-universal-1024.png")
    save(full_icon(180, NIGHTLY_BG), "assets/nightly/nightly-web-apple-touch-180.png")
    save(full_icon(16, NIGHTLY_BG), "assets/nightly/nightly-web-favicon-16x16.png")
    save(full_icon(32, NIGHTLY_BG), "assets/nightly/nightly-web-favicon-32x32.png")
    save(rounded(full_icon(192, NIGHTLY_BG), 5 / 192, 0.225), "assets/nightly/nightly-web-icon-192x192.png")
    save(rounded(full_icon(512, NIGHTLY_BG), 13 / 512, 0.225), "assets/nightly/nightly-web-icon-512x512.png")
    save_ico("assets/nightly/nightly-web-favicon.ico", [16, 32, 48], nightly_icon)
    save_ico("assets/nightly/nightly-windows.ico", [16, 24, 32, 48, 64, 128, 256], nightly_icon)

    # Web public copies (identical to the prod set).
    save(full_icon(180), "apps/web/public/apple-touch-icon.png")
    save(full_icon(16), "apps/web/public/favicon-16x16.png")
    save(full_icon(32), "apps/web/public/favicon-32x32.png")
    save(rounded(full_icon(192), 5 / 192, 0.225), "apps/web/public/icon-192x192.png")
    save(rounded(full_icon(512), 13 / 512, 0.225), "apps/web/public/icon-512x512.png")
    save_ico("apps/web/public/favicon.ico", [16, 32, 48], full_icon)

    # Prebuilt Android resources (android/ is gitignored but used by assembleRelease).
    if not web_desktop_only and ANDROID_RES.exists():
        densities = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
        for name, k in densities.items():
            legacy = round(48 * k)
            layer = round(108 * k)
            mip = ANDROID_RES / f"mipmap-{name}"
            fg = place(MARK_RGBA, layer, 0.56)
            save(fg, mip / "ic_launcher_foreground.webp")
            save(place(MARK_WHITE, layer, 0.56), mip / "ic_launcher_monochrome.webp")
            save(full_icon(legacy), mip / "ic_launcher.webp")
            save(circle(full_icon(legacy)), mip / "ic_launcher_round.webp")
            save(fg, mip / "shortcut_icon_foreground.png")
            save(place(MARK_RGBA, layer, 0.56, BLACK), mip / "shortcut_icon.png")
            save(circle(place(MARK_RGBA, layer, 0.56, BLACK)), mip / "shortcut_icon_round.png")
            splash = place(MARK_RGBA, round(288 * k), 0.55)
            save(splash, ANDROID_RES / f"drawable-{name}" / "splashscreen_logo.png")
            save(splash, ANDROID_RES / f"drawable-night-{name}" / "splashscreen_logo.png")
            save(place(MARK_WHITE, round(24 * k), 0.9), ANDROID_RES / f"drawable-{name}" / "notification_icon.png")

    if "--preview" in sys.argv:
        out = Path(sys.argv[sys.argv.index("--preview") + 1])
        render_preview(out)


def render_preview(out: Path) -> None:
    cell = 300
    pad = 24
    label_h = 30
    gray = (40, 40, 46, 255)
    tiles: list[tuple[str, Image.Image]] = []
    fg = Image.open(ROOT / "apps/mobile/assets/android-icon-foreground.png").convert("RGBA")
    adaptive = Image.alpha_composite(Image.new("RGBA", fg.size, BLACK), fg)
    # Launcher view: 72/108 visible window, circle mask.
    vis = adaptive.crop((171, 171, 853, 853))
    tiles.append(("adaptive fg on bg (full layer)", adaptive))
    tiles.append(("adaptive, circle launcher mask", circle(vis)))
    tiles.append(("adaptive, squircle mask", rounded(vis, 0.0, 0.3)))
    mono = Image.open(ROOT / "apps/mobile/assets/android-icon-mark.png").convert("RGBA")
    tiles.append(("monochrome (themed)", Image.alpha_composite(Image.new("RGBA", mono.size, (60, 70, 90, 255)), mono)))
    notif = Image.open(ROOT / "apps/mobile/assets/android-notification-icon.png").convert("RGBA")
    tiles.append(("notification 96px", Image.alpha_composite(Image.new("RGBA", notif.size, (60, 70, 90, 255)), notif)))
    ico = Image.open(ROOT / "apps/desktop/resources/icon.ico")
    ico.size = (256, 256)
    tiles.append(("icon.ico 256", ico.convert("RGBA")))
    small = Image.new("RGBA", (256, 256), gray)
    x = 8
    for s in (16, 24, 32, 48, 64):
        ico.size = (s, s)
        im = ico.convert("RGBA")
        small.alpha_composite(im, (x, 128 - s // 2))
        x += s + 8
        if x > 240:
            break
    tiles.append(("icon.ico 16/24/32/48/64", small))
    tiles.append(("macOS / web rounded", Image.open(ROOT / "assets/prod/black-macos-1024.png").convert("RGBA")))
    tiles.append(("splash (Android 12+)", Image.alpha_composite(
        Image.new("RGBA", (1152, 1152), BLACK),
        Image.open(ANDROID_RES / "drawable-xxxhdpi/splashscreen_logo.png").convert("RGBA")),
    ))
    cols = 3
    rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * (cell + pad) + pad, rows * (cell + pad + label_h) + pad), (24, 24, 28, 255))
    d = ImageDraw.Draw(sheet)
    for i, (label, im) in enumerate(tiles):
        cx = pad + (i % cols) * (cell + pad)
        cy = pad + (i // cols) * (cell + pad + label_h)
        bgtile = Image.new("RGBA", (cell, cell), gray)
        if label.startswith("icon.ico 16"):
            im2 = im
        else:
            im2 = im.copy()
            im2.thumbnail((cell, cell), Image.LANCZOS)
        bgtile.alpha_composite(im2, ((cell - im2.width) // 2, (cell - im2.height) // 2))
        sheet.alpha_composite(bgtile, (cx, cy))
        d.text((cx, cy + cell + 6), label, fill=(230, 230, 230, 255))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.convert("RGB").save(out)
    print("wrote", out)


if __name__ == "__main__":
    main()
