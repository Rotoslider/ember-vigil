"""Helpers shared by the Hearth, Ember core and projectile scripts: armour lofted along a curved rib, gyroscope rings."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403


class Rib:
    """Arc-length parametrised curve in the (r, z) plane (X = r, Z = z).  ``plate`` lofts a rounded rectangular bar along
    it; the normal offset ``n`` is positive on the outer (right-hand) side of the travel direction, ``w`` spans Y."""

    def __init__(self, pts, samples=16):
        P = [(p[0], p[1]) for p in smooth_path([(p[0], 0.0, p[1]) for p in pts], samples) for p in [(p[0], p[2])]]
        self.P, s = P, [0.0]
        for a, b in zip(P, P[1:]):
            s.append(s[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        self.s, self.length = s, s[-1]

    def at(self, t):
        d = min(max(t, 0.0), 1.0) * self.length
        i = 0
        while i < len(self.s) - 2 and self.s[i + 1] < d:
            i += 1
        k = (d - self.s[i]) / max(self.s[i + 1] - self.s[i], 1e-9)
        a, b = self.P[i], self.P[i + 1]
        return a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k

    def frame(self, t):
        a, b = self.at(t - 0.01), self.at(t + 0.01)
        dx, dz = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dz)
        return (dx / ln, dz / ln), (dz / ln, -dx / ln)

    def pt(self, t, n=0.0, y=0.0):
        p, (_, nn) = self.at(t), self.frame(t)
        return p[0] + nn[0] * n, y, p[1] + nn[1] * n

    def normal(self, t):
        n = self.frame(t)[1]
        return n[0], 0.0, n[1]

    def plate(self, t0, t1, w, n0, n1, ch=0.012, steps=6, y=0.0, corner=1, **kw):
        """``w`` / ``n0`` / ``n1`` are numbers or functions of t."""
        f = lambda v: v if callable(v) else (lambda t: v)
        w, n0, n1 = f(w), f(n0), f(n1)
        e = ch / self.length
        ts = [(t0, ch), (t0 + e, 0.0)] + [(t0 + e + (t1 - t0 - 2 * e) * k / steps, 0.0) for k in range(1, steps)] + [(t1 - e, 0.0), (t1, ch)]
        rings = []
        for t, ins in ts:
            hw, a, b = w(t) / 2 - ins, n0(t) + ins, n1(t) - ins
            c = min(ch, (b - a) * 0.45, hw * 0.45)
            sec = fillet_path([(-hw, a), (hw, a), (hw, b), (-hw, b)], c * 1.4, corner, closed=True)
            rings.append([self.pt(t, n, y + s) for s, n in sec])
        o = loft(rings, **kw)
        clean(o, 1e-6, recalc=True)
        return o


def gyro_ring(R, w, th, plates=4, glow='light_strip', plate_mat='hull_primary', body='metal_dark', gap=16, segs=72, bolts_r=0.011,
              axis=(0, 0, 1), loc=(0, 0, 0), spin=0.0, hub='metal_bare', hub_r=None, accent='hull_accent'):
    """Gimbal ring of radius ``R`` around ``axis``: grooved channel body, inlaid glow line on the inside, armour segments on
    the outside and two pivot bosses on its local X axis.  Returns one object."""
    h = w / 2
    g = th * 0.35
    P = [lathe([(R - th / 2, -h, th * .16), (R + th / 2, -h, th * .16), (R + th / 2, h, th * .16), (R - th / 2, h, th * .16),
                (R - th / 2, h * .34), (R - th / 2 + g, h * .30), (R - th / 2 + g, -h * .30), (R - th / 2, -h * .34)],
               segs, fillet_segs=1, closed=True, mat=body)]
    if glow:
        P.append(tube(R - th / 2 + g + .002, R - th / 2 + g * .35, h * .44, segs=segs, mat=glow))
    span = 360.0 / plates
    for k in range(plates):
        a0, a1 = k * span + gap, (k + 1) * span - gap
        P.append(lathe([(R + th * .42, -h * 1.16), (R + th * .82, -h * 1.16, th * .14), (R + th * .82, h * 1.16, th * .14), (R + th * .42, h * 1.16)],
                       max(5, int(segs * (a1 - a0) / 360)), fillet_segs=1, closed=True, arc=(a0, a1), mat=plate_mat))
        if accent:
            m, d = (a0 + a1) / 2, (a1 - a0) * .16
            P.append(lathe([(R + th * .6, -h * .5), (R + th * .88, -h * .5), (R + th * .88, h * .5), (R + th * .6, h * .5)],
                           6, closed=True, arc=(m - d, m + d), mat=accent))
        for a in (a0 + 5, a1 - 5):
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            P.append(bolt(bolts_r, kind='round', axis=(c, s, 0), loc=(c * (R + th * .81), s * (R + th * .81), 0)))
    hr = hub_r or w * .62
    for sx in (-1, 1):
        P.append(lathe([(0, 0), (hr * 1.15, 0, hr * .12), (hr * 1.15, th * .7, hr * .12), (hr * .8, th * .95), (hr * .8, th * 1.25, hr * .1),
                        (hr * .35, th * 1.4), (0, th * 1.4)], 14, fillet_segs=1, axis=(sx, 0, 0), loc=(sx * (R - th * .3), 0, 0), mat=hub))
    o = join(P)
    xform(o, spin=spin)
    return xform(o, axis=axis, loc=loc)
