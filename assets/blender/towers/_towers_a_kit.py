"""Small shared helpers for the towers-a set (scorch, lance).  World metres, degrees."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403


def off(p, n, d):
    """Point ``p`` moved ``d`` along direction ``n``."""
    return (p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d)


def pol(r, a, z=0.0):
    """Polar -> cartesian (angle in degrees)."""
    return (r * math.cos(math.radians(a)), r * math.sin(math.radians(a)), z)


def slit(w, h, center=(0.0, 0.0), k=None):
    """Elongated hexagon outline - slits, ports, accent inserts."""
    k = h * 0.5 if k is None else k
    cx, cy = center
    return [(cx - w / 2, cy), (cx - w / 2 + k, cy - h / 2), (cx + w / 2 - k, cy - h / 2), (cx + w / 2, cy),
            (cx + w / 2 - k, cy + h / 2), (cx - w / 2 + k, cy + h / 2)]


def circle(r, center=(0.0, 0.0), n=24):
    return [(center[0] + r * math.cos(2 * math.pi * i / n), center[1] + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def dome(r, z, h, a0=0, a1=90, n=6, r_min=0.0):
    """Lathe profile points of an elliptical dome: radius ``r`` at ``z``, rising ``h``."""
    P = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        P.append((max(r * math.cos(a), r_min), z + h * math.sin(a)))
    return P


def fan(r, blades=7, hub=0.28, pitch=32.0, h=0.05):
    """Axial blower wheel around +Z centred on the origin: (metal hub + swept, pitched blades)."""
    rh = r * hub
    bl = extrude_polygon([(rh * 0.8, -r * 0.10), (r * 0.62, -r * 0.20), (r * 0.97, -r * 0.13), (r * 0.985, r * 0.12), (r * 0.6, r * 0.17),
                          (rh * 0.8, r * 0.11)], 0.012, center=True, mat='metal_bare')
    xform(bl, rot=(pitch, 0, 0))
    radial_array(bl, blades)
    H = lathe([(0, -h), (rh, -h), (rh, h * 0.5, 0.01), (rh * 0.55, h * 1.1, 0.01), (0, h * 1.1)], 18, fillet_segs=2, mat='metal_dark')
    return [bl, H]


def handwheel(r=0.06, **kw):
    """Valve hand wheel, flat on z = 0.03, stem down to z = 0."""
    P = [torus(r, r * 0.16, segs=16, ring_segs=6, loc=(0, 0, 0.03), mat='hull_accent'),
         cylinder(r * 0.2, 0.045, segs=8, loc=(0, 0, 0.018), mat='metal_bare')]
    for a in (0, 60, 120):
        P.append(box((2 * r, r * 0.2, r * 0.14), loc=(0, 0, 0.03), rot=(0, 0, a), mat='metal_bare'))
    o = join(P)
    return xform(o, **kw) if kw else o


def split_glow(mesh, name='emissive_primary'):
    """extract_material that also tolerates 'nothing to extract'."""
    return extract_material(mesh, name)
