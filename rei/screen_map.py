"""Physical (UI Automation) pixels to Qt 6 logical pixels; Qt keeps each screen's native origin."""


def physical_to_logical(rect, screens):
    """rect=(x, y, w, h) physical; screens=[(x, y, w, h, ratio)] logical. None when off-screen."""
    x, y, w, h = rect
    for sx, sy, sw, sh, ratio in screens:
        if sx <= x < sx + sw * ratio and sy <= y < sy + sh * ratio:
            return (round(sx + (x - sx) / ratio), round(sy + (y - sy) / ratio), round(w / ratio), round(h / ratio))
    return None
