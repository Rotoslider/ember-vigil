"""Helpers shared by warder / mender / hexer (artist enemies-b) on top of ``_chorus_common``.

``curve_loft``   tube along a curved path with its own radius / material stations (sheaths, stalks, arms)
``crystal_beam`` hexagonal, flat-faceted crystal along a curved path, ending in a chisel point
``bipyramid``    double-pointed crystal
``chain``        tendril of rigid links with one node per joint, any name prefix (many tendrils per creature)
``polar_shell``  Shell petal around the vertical axis (bells, caps)
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._chorus_common import _build, _frame, _tube  # noqa: E402

__all__ = ['curve_loft', 'crystal_beam', 'bipyramid', 'chain', 'polar', 'polar_shell', 'path_at']


def polar(r, a, z):
    """Point at radius r, height z; a = degrees, 0 = front (-Y), 90 = its left side (+X)."""
    q = math.radians(a)
    return V((r * math.sin(q), -r * math.cos(q), z))


def path_at(path, t):
    """(point, tangent) at fraction t of the arc length of a polyline."""
    P = [V(p) for p in path]
    L = [(b - a).length for a, b in zip(P, P[1:])]
    s = max(0.0, min(1.0, t)) * sum(L)
    for a, b, q in zip(P, P[1:], L):
        if s <= q or b is P[-1]:
            return a.lerp(b, s / q), (b - a).normalized()
        s -= q


def _smooth_tangent(path, t, e=0.04):
    return (path_at(path, t + e)[0] - path_at(path, t - e)[0]).normalized()


def _rings(path, st, up, segs, spin=0.0):
    out = []
    for s in st:
        t, rs, ru = s[0], s[1], s[2]
        p, _ = path_at(path, t)
        side, u = _frame(_smooth_tangent(path, t), up)
        out.append([tuple(p + side * math.cos(math.radians(spin) + 2 * math.pi * k / segs) * rs +
                          u * math.sin(math.radians(spin) + 2 * math.pi * k / segs) * ru) for k in range(segs)])
    return out


def curve_loft(points, stations, up=(0, 1, 0), segs=8, smooth=50.0, samples=6, tip=False, name='curve'):
    """``stations`` = [(t, r_side, r_up, material of the band starting here), ...] along the splined ``points``."""
    path = smooth_path([tuple(p) for p in points], samples) if len(points) > 2 else points
    rings = _rings(path, stations, up, segs)
    return _tube(rings, [s[3] for s in stations], name, smooth, tip=tuple(path_at(path, 1.0)[0]) if tip else None)


def crystal_beam(points, r, up=(0, 1, 0), t0=0.0, t1=1.0, rings=5, taper=0.8, waist=0.0, tip=0.14, flat=1.0, mat='crystal', bevel=0.0,
                 samples=6, spin=30.0):
    """Curved hexagonal crystal: radius ``r`` at t0, ``r * taper`` at the shoulder, then a point over the last ``tip``."""
    path = smooth_path([tuple(p) for p in points], samples) if len(points) > 2 else points
    st = []
    for i in range(rings):
        f = i / (rings - 1)
        k = r * (1 + (taper - 1) * f) * (1 - waist * math.sin(math.pi * f))
        st.append((t0 + (t1 - tip - t0) * f, k, k * flat))
    st.append((t1 - tip * 0.45, r * taper * 0.62, r * taper * 0.62 * flat))
    o = _tube(_rings(path, st, up, 6, spin), [mat], 'crystal_beam', 9.0, tip=tuple(path_at(path, t1)[0]))
    return bevel_edges(o, bevel, 1, 20.0) if bevel else o


def bipyramid(p, axis, r, h, h2=None, waist=0.12, mat='crystal', spin=0.0, sides=6):
    """Double-pointed crystal centred on ``p``: ``h`` = length forward along ``axis``, ``h2`` = length backward."""
    p, d = V(p), V(axis).normalized()
    h2 = h if h2 is None else h2
    s, u = _frame(d, (0, 0.3, 1))
    ring = lambda z: [tuple(p + d * z + (s * math.cos(math.radians(spin) + 2 * math.pi * k / sides) +      # noqa: E731
                                         u * math.sin(math.radians(spin) + 2 * math.pi * k / sides)) * r) for k in range(sides)]
    return _tube([ring(-h2 * waist), ring(h * waist)], [mat], 'bipyramid', 9.0, tip=tuple(p + d * h), tail=tuple(p - d * h2))


def chain(parent, names, joints, radii, style='bead', segs=7, tip_geo=None, extra=None, up=(0, 1, 0), smooth=70.0, mats=('chitin_dark', 'chitin_light', 'flesh')):
    """Tendril: nodes ``names[0] -> names[1] -> ...`` pivoting at ``joints``.  ``radii`` = one per joint.

    Each link = soft neck + swollen armoured bead with a bone lip at its lower end.  ``tip_geo`` = meshes for the last link,
    ``extra`` = {index: meshes}.  Returns the nodes."""
    J = [V(j) for j in joints]
    armor, rim, soft = mats
    nodes, par = [], parent
    for k in range(len(J) - 1):
        a, b, r0, r1 = J[k], J[k + 1], radii[k], radii[k + 1]
        n = 2 if style == 'bead' else 3
        st = [(-0.5 * r0 / (b - a).length, r0 * 0.4, r0 * 0.4, 0, soft), (0.0, r0 * 0.72, r0 * 0.72, 0, soft)]
        for i in range(n):
            f0, f1 = (i + 0.12) / n, (i + 1) / n
            q0, q1 = r0 + (r1 - r0) * f0, r0 + (r1 - r0) * f1
            st += [(f0, q0 * 0.66, q0 * 0.66, 0, armor), (f0 + (f1 - f0) * 0.30, q0 * 0.95, q0 * 0.95, 0, armor),
                   (f1 - 0.14 / n, q1 * 1.18, q1 * 1.18, 0, rim), (f1 - 0.03 / n, q1 * 1.20, q1 * 1.20, 0, rim), (f1, q1 * 0.70, q1 * 0.70, 0, soft)]
        G = [limb_loft(a, b, st, up=up, segs=segs, smooth=smooth)]
        if k == len(J) - 2:
            G += list(tip_geo or [])
        G += list((extra or {}).get(k, []))
        par = part(names[k], G, parent=par, origin=tuple(a))
        nodes.append(par)
    return nodes


def polar_shell(a, r0, z0, r1, z1, w0, w1, h0=0.10, h1=0.12, **kw):
    """Petal ``Shell`` on a bell: runs from (r0, z0) to (r1, z1) in the vertical plane at angle ``a``, crown facing outwards."""
    p0, p1 = polar(r0, a, z0), polar(r1, a, z1)
    out = polar(1, a, 0)
    d = (p1 - p0).normalized()
    up = (out + V((0, 0, 0.6)))
    up = up - d * up.dot(d)
    return Shell(tuple(p0), tuple(p1), (w0, h0), (w1, h1), up=tuple(up), **kw)
