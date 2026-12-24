"""Wing surfaces for the flying Chorus (wisp, manta): one parametric airfoil that skins, armour plates, veins and thorns all share.

``Wing(le, te, thick)`` spans the space between a leading- and a trailing-edge curve of the LEFT wing.  Every part is placed by the
coordinates (s, c): s = 0 root .. 1 tip, c = 0 leading .. 1 trailing edge, so nothing floats and nothing needs world numbers."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from mathutils import Vector  # noqa: E402
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._chorus_common import _build, _tube, _frame  # noqa: E402

__all__ = ['Wing', 'vein', 'flap_props', 'wing_nodes']


def vein(points, r0, r1, mats=('chitin_dark',), segs=5, bone=None):
    """Tapering tube through world ``points``; the last ``bone`` fraction turns chitin_light.  Ends in a point."""
    P = [V(p) for p in points]
    n = len(P) - 1
    rings, m = [], []
    for i in range(n):
        s, u = _frame(P[min(i + 1, n)] - P[max(i - 1, 0)], (0, 0, 1))
        r = r0 + (r1 - r0) * i / n
        rings.append([tuple(P[i] + (s * math.cos(2 * math.pi * k / segs) + u * math.sin(2 * math.pi * k / segs)) * r) for k in range(segs)])
        m.append('chitin_light' if bone and i / n >= 1 - bone else mats[min(i, len(mats) - 1)])
    return _tube(rings, m, 'vein', 60.0, tip=tuple(P[-1]))


class Wing:
    """``thick`` = (root, tip) half thickness; ``camber`` = arch as a fraction of the chord; the trailing edge is scalloped inwards by
    ``scallop`` (fraction of the chord) between ``ribs`` equal bays, which leaves a cusp at every rib."""

    def __init__(self, le, te, thick=(0.05, 0.01), camber=0.06, scallop=0.12, ribs=4, edge=0.004):
        self.le, self.te = [[V(p) for p in smooth_path([tuple(q) for q in e], 12)] for e in (le, te)]
        self.thick, self.camber, self.scallop, self.ribs, self.edge = thick, camber, scallop, ribs, edge

    @staticmethod
    def _on(curve, s):
        f = min(max(s, 0.0), 1.0) * (len(curve) - 1)
        i = min(int(f), len(curve) - 2)
        return curve[i].lerp(curve[i + 1], f - i)

    def mid(self, s, c):
        a, b = self._on(self.le, s), self._on(self.te, s)
        b = b.lerp(a, self.scallop * abs(math.sin(math.pi * self.ribs * s)))
        return a.lerp(b, c) + Vector((0, 0, 1)) * self.camber * 4 * c * (1 - c) * (b - a).length

    def n(self, s, c):
        s, c, e = min(max(s, 0.03), 0.94), min(max(c, 0.05), 0.95), 0.02
        v = (self.mid(s + e, c) - self.mid(s - e, c)).cross(self.mid(s, c + e) - self.mid(s, c - e)).normalized()
        return v if v.z > 0 else -v

    def half(self, s, c):
        t = self.thick[0] + (self.thick[1] - self.thick[0]) * min(max(s, 0), 1)
        c = min(max(c, 0.0), 1.0)
        return t * math.sqrt(c) * (1 - c) / 0.385 + self.edge

    def at(self, s, c, h=0.0, side=1):
        """Point ``h`` above the top (side=1) or below the bottom (side=-1) skin."""
        return self.mid(s, c) + self.n(s, c) * side * (self.half(s, c) + h)

    def skin(self, s0, s1, ns, cs, mat_at, jitter=0.0, seed=0, smooth=40.0):
        """Closed airfoil solid between s0 and s1; ``cs`` = chord break points, ``mat_at(s, c, top)`` = material per cell.
        ``jitter`` displaces inner vertices along the normal: cut-crystal facets (use a small ``smooth``)."""
        rnd = random.Random(seed)
        ss = ns if isinstance(ns, (list, tuple)) else [s0 + (s1 - s0) * i / ns for i in range(ns + 1)]
        cc = [(c, 1) for c in cs] + [(c, -1) for c in cs[-2:0:-1]]
        m = len(cc)
        verts, faces, mats = [], [], []
        for s in ss:
            bump = {c: rnd.uniform(-jitter, jitter) if 0 < c < 1 else 0 for c in cs}
            verts += [tuple(self.at(s, c, 0, side) + self.n(s, c) * bump[c]) for c, side in cc]
        for i in range(len(ss) - 1):
            for k in range(m):
                k2 = (k + 1) % m
                faces.append((i * m + k, i * m + k2, i * m + m + k2, i * m + m + k))
                mats.append(mat_at((ss[i] + ss[i + 1]) / 2, (cc[k][0] + cc[k2][0]) / 2, cc[k][1] > 0 and cc[k2][1] > 0 or cc[k][0] == 0))
        for i in (0, len(ss) - 1):
            faces.append(tuple(range(i * m, i * m + m)))
            mats.append(mats[0])
        return _build('wing_skin', verts, faces, mats, smooth)

    def plate(self, s0, s1, c0, c1, t=0.02, clear=0.006, lift=0.02, point=0.0, nc=8, nv=3, rim='chitin_light', rim_w=0.03, mat='chitin_dark', band='chitin_mid',
              step=0.45, ribs=0.0, side=1):
        """Armour scute lying on the wing: its OUTER edge (s1) is raised over the next scute and carries the bone rim.  ``c0`` / ``c1`` may be (root, tip) pairs."""
        a0, a1 = c0 if isinstance(c0, tuple) else (c0, c0)
        b0, b1 = c1 if isinstance(c1, tuple) else (c1, c1)
        span = (self.mid(s1, 0.4) - self.mid(s0, 0.4)).length
        rw = min(0.35, rim_w / span)
        prof = [(0.0, 0.0, mat)] + [(k / nv * (1 - rw), 0.6 * t, mat) for k in range(1, nv)]
        if step:
            prof = [p for p in prof if abs(p[0] - step) > 0.14] + [(step, 1.15 * t, mat), (step + 0.02, 0.5 * t, band)]
            prof.sort()
            prof = [(v, o, band if v > step else m) for v, o, m in prof]
        prof += [(1 - rw, 0.6 * t, rim), (1 - rw * 0.8, 1.15 * t, rim), (1 - rw * 0.25, 1.25 * t, rim), (1.0, 0.8 * t, rim), (0.995, -0.2 * t, mat),
                 (1 - rw, -0.45 * t, mat), (0.0, -0.45 * t, mat)]
        rings = []
        for i in range(nc + 1):
            q = i / nc
            e = abs(2 * q - 1)
            thin = 1 - 0.7 * max(0.0, (e - 0.75) / 0.25) ** 2
            fade = 1 - 0.5 * e ** 1.5
            ring = []
            for v, o, m in prof:
                if m == rim and v < 0.99:
                    v = 1 - (1 - v) * fade
                s = s0 + (s1 - s0) * v * (1 + point * (1 - e ** 1.6) - point * 0.4)
                c = (a0 + (a1 - a0) * v) * (1 - q) + (b0 + (b1 - b0) * v) * q
                rib = ribs * (0.5 + 0.5 * math.cos(math.pi * nc * q)) * v
                ring.append(tuple(self.at(s, c, clear + lift * v ** 2.5 + rib + t * 0.5 + o * thin, side)))
            rings.append(ring)
        n = len(prof)
        faces, fm = [], []
        for i in range(nc):
            for k in range(n):
                k2 = (k + 1) % n
                faces.append((i * n + k, i * n + k2, (i + 1) * n + k2, (i + 1) * n + k))
                fm.append(prof[k][2])
        for i in (0, nc):
            faces.append(tuple(range(i * n, i * n + n)))
            fm.append(mat)
        return _build('scute', [p for r in rings for p in r], faces, fm, 38.0)

    def rib(self, s, r0, r1, c0=0.05, over=0.06, s_root=None, n=6, bone=0.34, mat='chitin_dark', h=0.0, side=1):
        """Vein from (s_root, c0) to the trailing edge at ``s``, its bone tip reaching ``over`` metres past the edge.
        ``h`` None = run in the middle of the skin (shows on both faces), else ride that far above the skin."""
        sr = s if s_root is None else s_root
        P = []
        for i in range(n + 1):
            q = i / n
            a, b = sr + (s - sr) * q ** 0.8, c0 + (1 - c0) * q
            P.append(self.mid(a, b) if h is None else self.at(a, b, h, side))
        P.append(P[-1] + (P[-1] - P[-2]).normalized() * over)
        return vein(P, r0, r1, (mat,), bone=bone)

    def spar(self, s0, s1, r0, r1, n=12, bone=0.3, over=0.0, segs=7, mat='chitin_dark'):
        P = [self.mid(s0 + (s1 - s0) * i / n, 0.0) for i in range(n + 1)]
        if over:
            P.append(P[-1] + (P[-1] - P[-2]).normalized() * over)
        return vein(P, r0, r1, (mat,), segs=segs, bone=bone)


def flap_props(angle):
    return {'motion': 'flap', 'axis': 'Y', 'angle': angle}


def wing_nodes(parents, i, pivot, objs, angle):
    """wing_L<i> / wing_R<i> from left-side ``objs``; ``parents`` = (left parent, right parent)."""
    L = join(objs)
    R = mirrored(L, 'X')
    return (part(f'wing_L{i}', L, parent=parents[0], origin=pivot, props=flap_props(angle)),
            part(f'wing_R{i}', R, parent=parents[1], origin=flip(pivot), props=flap_props(-angle)))
