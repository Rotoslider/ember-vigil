"""Shared helpers of the towers-e set (beacon, dronebay, drone_warden).  World metres, degrees."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_b_kit import *  # noqa: E402,F401,F403


def slit(w, h, center=(0.0, 0.0), k=None):
    """Elongated hexagon outline - slits, inlays, ports."""
    k = h * 0.5 if k is None else k
    cx, cy = center
    return [(cx - w / 2, cy), (cx - w / 2 + k, cy - h / 2), (cx + w / 2 - k, cy - h / 2), (cx + w / 2, cy),
            (cx + w / 2 - k, cy + h / 2), (cx - w / 2 + k, cy + h / 2)]


def ngon(r, n, start=0.0):
    """Regular outline whose first corner sits at ``start`` degrees."""
    return [(r * math.cos(math.radians(start + 360 / n * i)), r * math.sin(math.radians(start + 360 / n * i))) for i in range(n)]


def inlay(w, h, k=0.02, glow=False, bed='metal_dark', mat='hull_accent', **kw):
    """Signature inlay on z = 0 (long side along local X): dark bed with a raised colour (or light) bar."""
    P = [armor_plate(slit(w, h, k=k), 0.008, 0.003, segs=1, mat=bed),
         armor_plate(slit(w - 0.022, h - 0.02, k=max(0.002, k - 0.008)), 0.013, 0.003, segs=1, mat='emissive_primary' if glow else mat)]
    return xform(join(P), **kw)


def place(objs, **kw):
    """xform a list of loose parts as one object."""
    return xform(join(objs), **kw)


def strut(p0, p1, r=0.03, segs=8, mat='metal_dark', **kw):
    return cylinder(r, between=(p0, p1), segs=segs, mat=mat, **kw)
