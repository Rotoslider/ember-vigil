"""Shared helpers of the towers-b set (stasis, rail): lofted armour along curved spines."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403


def off(p, n, d):
    """Point ``p`` moved ``d`` along direction ``n``."""
    return (p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d)


def polar(r, a, z=0.0):
    a = math.radians(a)
    return (r * math.cos(a), r * math.sin(a), z)


def lerp(a, b, t):
    return a + (b - a) * t


class Spine:
    """A smooth curve in the XZ plane (control points (r, z)), parametrised 0..1 by arc length.
    ``at(t)`` -> (point, tangent, outward normal); outward is to the right of the travel direction."""

    def __init__(self, ctrl, n=160):
        pts = smooth_path([(r, 0.0, z) for r, z in ctrl], samples=24)
        d = [0.0]
        for a, b in zip(pts, pts[1:]):
            d.append(d[-1] + math.dist(a, b))
        self.pts, self.d, self.length = pts, d, d[-1]

    def pos(self, t):
        s = t * self.length
        i = 0
        while i < len(self.d) - 2 and self.d[i + 1] < s:
            i += 1
        k = (s - self.d[i]) / max(1e-9, self.d[i + 1] - self.d[i])
        a, b = self.pts[i], self.pts[i + 1]
        return (lerp(a[0], b[0], k), 0.0, lerp(a[2], b[2], k))

    def at(self, t):
        a, b = self.pos(max(0.0, t - 0.012)), self.pos(min(1.0, t + 0.012))
        ln = math.dist(a, b)
        T = ((b[0] - a[0]) / ln, 0.0, (b[2] - a[2]) / ln)
        return self.pos(t), T, (T[2], 0.0, -T[0])

    def point(self, t, side=0.0, out=0.0):
        p, _, N = self.at(t)
        return (p[0] + N[0] * out, side, p[2] + N[2] * out)

    def loft(self, t0, t1, section, n=6, bevel=0.0, segs=1, **kw):
        """Loft ``section(t)`` -> [(side, out), ...] along the spine from t0 to t1."""
        rings = []
        for i in range(n + 1):
            t = lerp(t0, t1, i / n)
            p, _, N = self.at(t)
            rings.append([(p[0] + N[0] * v, u, p[2] + N[2] * v) for u, v in section(t)])
        o = loft(rings, cap=True, **kw)
        clean(o, recalc=True)
        if bevel:
            bevel_edges(o, bevel, segs, 32.0)
        return o


def rect_sec(w, d, c=0.03, v=0.0):
    """Chamfered rectangle section, width ``w`` (side), depth ``d`` (outward), centred at out = v."""
    a, b = w / 2, d / 2
    return [(-a, v - b + c), (-a + c, v - b), (a - c, v - b), (a, v - b + c), (a, v + b - c), (a - c, v + b), (-a + c, v + b),
            (-a, v + b - c)]


def channel_sec(w, d, th, skirt, c=0.05):
    """U-shaped armour shell wrapped over the outer face of a ``w`` x ``d`` beam, ``skirt`` deep."""
    a, b, g = w / 2 + 0.006, d / 2 + 0.004, th
    return [(-a - g, b - skirt), (-a - g, b + g - c), (-a - g + c, b + g), (a + g - c, b + g), (a + g, b + g - c), (a + g, b - skirt),
            (a, b - skirt), (a - c * 0.5, b - 0.002), (-a + c * 0.5, b - 0.002), (-a, b - skirt)]


def strip_sec(w, d, v=0.0):
    """Cheap inlay section: a trapezoid whose raised face (sign of ``d``) is slightly narrower."""
    a, b = w / 2, abs(d) / 2
    k = min(0.005, a * 0.3)
    q = [(-a, v - b), (a, v - b), (a - k, v + b), (-a + k, v + b)]
    return q if d > 0 else [(u, 2 * v - o) for u, o in reversed(q)]


def annular(r0, r1, z0, z1, a0, a1, bevel=0.008, segs=None, **kw):
    """Flat ring-sector plate."""
    segs = segs or max(3, int(round((a1 - a0) / 7.5)))
    o = lathe([(r0, z0), (r1, z0), (r1, z1, bevel), (r0, z1, bevel)], segs, closed=True, arc=(a0, a1), fillet_segs=2)
    bevel_edges(o, bevel * 0.7, 1, 55.0)
    kw.setdefault('mat', 'hull_primary')
    assign(o, kw['mat'])
    return o


def arrayed(objs, angles):
    """Copies of the (joined) geometry modelled along +X, turned to each of ``angles`` about Z."""
    src = join(objs)
    out = []
    for a in angles:
        c = copy(src)
        xform(c, rot=(0, 0, a))
        out.append(c)
    delete(src)
    return join(out)


def ram(p0, p1, r=0.04, body=0.55, segs=12, axis=(0, 1, 0)):
    """Lean hydraulic ram (about a third of the triangles of ``lib.piston``), pins along ``axis``."""
    q = tuple(lerp(a, b, body) for a, b in zip(p0, p1))
    q2 = tuple(lerp(a, b, body + 0.05) for a, b in zip(p0, p1))
    q1 = tuple(lerp(a, b, body - 0.04) for a, b in zip(p0, p1))
    return join([cylinder(r, between=(p0, q), segs=segs, mat='metal_dark'),
                 cylinder(r * 1.22, between=(q1, q2), segs=segs, bevel=r * 0.15, bevel_segs=1, mat='hull_accent'),
                 cylinder(r * 0.55, between=(q, p1), segs=10, mat='metal_bare'),
                 cylinder(r * 1.05, r * 1.5, segs=segs, bevel=r * 0.15, bevel_segs=1, axis=axis, loc=p0, mat='metal_dark'),
                 cylinder(r * 0.9, r * 1.4, segs=segs, bevel=r * 0.15, bevel_segs=1, axis=axis, loc=p1, mat='metal_bare')])


def beacon(r=0.03, **kw):
    """Low-poly amber beacon standing on z = 0."""
    return join([lathe([(r * 1.35, 0), (r * 1.35, r * 0.5), (r * 1.05, r * 0.7)], 10, cap=False, mat='metal_dark', **kw),
                 lathe([(r, r * 0.6), (r, r * 1.2), (r * 0.7, r * 1.75), (0, r * 1.95)], 10, cap=False, smooth=80, mat='emissive_secondary', **kw)])
