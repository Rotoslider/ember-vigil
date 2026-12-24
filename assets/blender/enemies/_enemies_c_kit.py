"""Extra creature parts for shade / brood / burrower, on top of ``_chorus_common``: swept vanes, auger bits, curled embryos."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from mathutils import Vector  # noqa: E402

from lib import *  # noqa: E402,F401,F403
from enemies import _chorus_common as cc  # noqa: E402

__all__ = ['vane', 'auger', 'embryo', 'skin', 'crouch', 'slit_eyes']


def skin(rings, mat_of, name='skin', smooth=40.0, tip=None, tail=None):
    """Closed rings of points -> mesh; ``mat_of(i, k)`` = palette material of the quad between ring i / i+1 and column k / k+1."""
    n = len(rings[0])
    verts, faces, mats = [tuple(p) for r in rings for p in r], [], []
    for i in range(len(rings) - 1):
        for k in range(n):
            a, b = i * n + k, i * n + (k + 1) % n
            faces.append((a, b, b + n, a + n))
            mats.append(mat_of(i, k))
    last = (len(rings) - 1) * n
    if tip is not None:
        verts.append(tuple(tip))
        for k in range(n):
            faces.append((last + k, last + (k + 1) % n, len(verts) - 1))
            mats.append(mat_of(len(rings) - 2, k))
    else:
        faces.append(tuple(range(last, last + n)))
        mats.append(mat_of(len(rings) - 2, 0))
    if tail is not None:
        verts.append(tuple(tail))
        for k in range(n):
            faces.append(((k + 1) % n, k, len(verts) - 1))
            mats.append(mat_of(0, k))
    else:
        faces.append(tuple(range(n))[::-1])
        mats.append(mat_of(0, 0))
    return cc._build(name, verts, faces, mats, smooth)


def vane(points, width, thick, across, mat='chitin_dark', edge='chitin_light', slit=None, slit_mat='crystal', n=9, belly=0.34, root_w=0.42,
         ridges=0.0, barbs=0, barb=0.35):
    """Swept blade plate along world ``points`` (root -> tip): a dark leaf with a stepped bone cutting edge on its ``+across`` side.

    ``width`` / ``thick`` half sizes at the widest point (``belly`` = where along the length);  ``slit`` = (t0, t1) range of a sunken glowing
    groove on both faces;  ``ridges`` growth terraces (fraction of ``thick``);  ``barbs`` saw teeth on the bone edge."""
    path = [V(p) for p in smooth_path([tuple(p) for p in points], 12)]
    m = len(path) - 1
    sec = [(1.0, 0.0), (0.74, 0.42), (0.70, 0.80), (0.16, 1.0), (0.10, 0.62 if slit else 0.98), (-0.08, 0.62 if slit else 0.97), (-0.14, 0.95), (-0.62, 0.62)]
    ring_t = [0.0] + [(k + 1) / n for k in range(n - 1)] + [0.965]
    rings = []
    for j, t in enumerate(ring_t):
        x = t * m
        i = min(int(x), m - 1)
        p, d = path[i].lerp(path[i + 1], x - i), path[min(i + 1, m)] - path[max(i - 1, 0)]
        nrm, ac = cc._frame(d, across)
        w = width * (root_w + (1 - root_w) * math.sin(0.5 * math.pi * t / belly) if t < belly else max(1 - (t - belly) / (1 - belly), 0) ** 0.72)
        th = thick * (1 - t) ** 0.55 * (1 + (ridges if j % 2 else 0))
        q = [(a * (1 + (barb if barbs and a == 1.0 and j % 2 and 0.15 < t < 0.9 else 0)), h) for a, h in sec]
        q = q + [(-1.0, 0.0)] + [(a, -h) for a, h in sec[:0:-1]]
        rings.append([p + ac * w * a + nrm * th * h for a, h in q])
    c = len(rings[0])

    def mt(i, k):
        if k in (0, 1, c - 1, c - 2):
            return edge
        if slit and k in (4, c - 5) and slit[0] <= ring_t[i] <= slit[1]:
            return slit_mat
        return mat
    return skin(rings, mt, 'vane', 34.0, tip=path[-1])


def auger(p0, p1, r, lobes=3, turns=0.9, n=22, depth=0.42, per=4, crest='chitin_light', groove='chitin_dark', power=0.85, slit=None):
    """Spiral drill bit from the base ``p0`` to the point ``p1``: ``lobes`` bone cutting ridges winding around a dark cone."""
    a, b = V(p0), V(p1)
    s, u = cc._frame(b - a, (0, 0, 1))
    c = lobes * per
    prof = [1.0, 0.86, 1 - depth, 0.80 - 0.4 * depth][:per]          # saw-tooth flute: sharp leading crest, scooped behind it
    rings = []
    for i in range(n):
        t = i / n
        k = r * (1 - t) ** power * (1 + 0.10 * math.sin(math.pi * min(t * 3, 1)))
        ph = 2 * math.pi * turns * t
        rings.append([a.lerp(b, t) + (s * math.cos(ph + 2 * math.pi * j / c) + u * math.sin(ph + 2 * math.pi * j / c)) * k * prof[j % per] for j in range(c)])
    return skin(rings, lambda i, k: crest if k % per in (0, per - 1) else (slit if slit and k % per == 2 and 3 < i < n * 0.6 else groove), 'auger', 32.0, tip=b)


def embryo(p, r, yaw=0.0, tilt=0.0, seed=0, plates=5):
    """Curled skitter larva, about ``2 r`` across: big glowing-eyed head tucked against a ribbed, tapering body, limb buds folded inside."""
    import random
    rnd = random.Random(seed)
    out = []
    pts, rad = [], []
    N = 9
    for i in range(N):
        t = i / (N - 1)
        a = math.radians(-40 + 265 * t)
        R = r * (0.62 - 0.16 * t)
        pts.append(Vector((0, math.cos(a) * R, math.sin(a) * R)))
        rad.append(r * (0.40 * (1 - t) ** 0.8 + 0.07) * (1.0 + (0.12 if i % 2 else 0)) * (0.8 if i == 0 else 1.0))
    rings = []
    for i, q in enumerate(pts):
        d = pts[min(i + 1, N - 1)] - pts[max(i - 1, 0)]
        s, u = cc._frame(d, (1, 0, 0))
        rings.append([q + (s * math.cos(2 * math.pi * k / 6) + u * math.sin(2 * math.pi * k / 6)) * rad[i] for k in range(6)])
    out.append(skin(rings, lambda i, k: 'chitin_mid' if i % 2 else 'flesh', 'larva', 75.0))
    head = pts[0] + Vector((0, 0.02 * r, -0.12 * r))
    out.append(sphere(r * 0.40, 8, 6, loc=tuple(head), scale=(0.95, 1.1, 0.9), mat='flesh', smooth=180))
    for sx in (1, -1):
        out.append(sphere(r * 0.14, 6, 4, loc=(sx * r * 0.27, head.y + r * 0.26, head.z - r * 0.02), mat='eye', smooth=180))
        for k in range(2):                                   # folded limb buds
            b = pts[1 + k * 2] * 0.9 + Vector((sx * rad[1 + k * 2] * 0.8, 0, 0))
            out.append(tendril([tuple(b), tuple(b * 0.55 + Vector((sx * r * 0.36, 0, r * 0.1))), tuple(b * 0.15 + Vector((sx * r * 0.18, 0, -r * 0.12)))], r * 0.06, r * 0.02,
                               segs=3, samples=2, mat='chitin_light'))
    o = join(out)
    xform(o, rot=(tilt, rnd.uniform(-20, 20), yaw))
    return xform(o, loc=tuple(p))


def crouch(root, dz):
    """Lower the whole creature by ``dz`` metres while the feet stay on the ground: shins are shortened, everything else moves down."""
    from mathutils import Matrix
    objs = {o.name: o for o in descendants(root, include_self=False)}
    body = objs['body']
    for n, tip in list(objs.items()):
        if n.startswith('leg_') and n.endswith('_tip'):
            shin = objs[n[:-4] + '_b']
            h = -tip.location.z
            k = (h - dz) / h
            shin.data.transform(Matrix.Diagonal((1, 1, k, 1)))
            shin.data.update()
            tip.location.z *= k
    body.location.z -= dz
    return root


def slit_eyes(spots, long=2.6, segs=8, lip='chitin_light'):
    """Narrow glowing eye slits in a raised brow, mirrored.  ``spots`` = [(point, normal, radius, long axis direction), ...]."""
    out = []
    for p, n, r, d in spots:
        p, n = V(p), V(n).normalized()
        s, w = cc._frame(n, d)

        def ring(z, a, b, up=0.0):
            return [p + n * r * z + s * math.cos(2 * math.pi * k / segs) * r * a + w * (math.sin(2 * math.pi * k / segs) * r * b * long + up * r) for k in range(segs)]
        out.append(skin([ring(-0.8, 1.9, 1.5), ring(0.25, 1.7, 1.38), ring(0.55, 1.30, 1.16), ring(0.25, 0.95, 0.98)], lambda i, k: lip if i == 1 else 'chitin_mid', 'eye_lid', 50.0))
        out.append(skin([ring(0.0, 1.0, 1.0), ring(0.35, 0.8, 0.85), ring(0.55, 0.4, 0.55)], lambda i, k: 'eye', 'eye_slit', 180.0))
    return out + [mirrored(o, 'X') for o in out]
