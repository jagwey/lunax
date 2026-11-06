"""Validated camera movement bounds, independent of the camera backend."""
import math


def validate_bounds(value):
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        return None
    if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) or not 0 <= x <= 1 for x in value):
        return None
    left, top, right, bottom = value
    return tuple(value) if right-left >= .15 and bottom-top >= .15 else None


def sample_bounds(points):
    valid = []
    for point in points:
        if not isinstance(point, (list, tuple)) or len(point) < 2:
            continue
        if all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and 0 <= v <= 1 for v in point[:2]):
            valid.append(point)
    if len(valid) < 30:
        return None
    xs = sorted(p[0] for p in valid)
    ys = sorted(p[1] for p in valid)
    trim = max(1, len(valid)//50)
    return validate_bounds((xs[trim], ys[trim], xs[-trim-1], ys[-trim-1]))
