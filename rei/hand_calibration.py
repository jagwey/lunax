"""Validated camera movement bounds, independent of the camera backend."""
import math

def validate_bounds(value):
    if not isinstance(value,(list,tuple)) or len(value)!=4:
        return None
    if any(not isinstance(x,(int,float)) or not math.isfinite(x) or not 0<=x<=1 for x in value):
        return None
    left,top,right,bottom=value
    return tuple(value) if right-left>=.15 and bottom-top>=.15 else None

def sample_bounds(points):
    if len(points)<30: return None
    xs=sorted(p[0] for p in points);ys=sorted(p[1] for p in points)
    trim=max(1,len(points)//50)
    return validate_bounds((xs[trim],ys[trim],xs[-trim-1],ys[-trim-1]))
