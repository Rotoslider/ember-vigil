"""Helpers for orbital.py: a low-poly mesh batcher (many small parts -> one mesh, no hidden faces) and
the station parts shared by several props (docking ring, porthole, shell panels, quilted blanket).

Hull convention: the axis runs along X; angle ``a`` (degrees) is measured from the zenith (+Z) towards +Y."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from mathutils import Matrix, Vector  # noqa: E402


def tube_surf(r):
    """Surface function of a cylinder around X: (x, angle, height) -> point."""
    def f(u, v, h):
        a = math.radians(v)
        return (u, (r + h) * math.sin(a), (r + h) * math.cos(a))
    return f


def flat_surf(origin, ux, uy):
    """Plane through ``origin`` spanned by directions ``ux`` / ``uy``; h goes along ux x uy."""
    o, x, y = V(origin), V(ux).normalized(), V(uy).normalized()
    n = x.cross(y)
    return lambda u, v, h: tuple(o + x * u + y * v + n * h)


class Batch:
    """Collects faces of many parts, one material each, into a single mesh object."""

    def __init__(self):
        self.v, self.f, self.m, self.names = [], [], [], []

    def _mat(self, name):
        if name not in self.names:
            self.names.append(name)
        return self.names.index(name)

    def add(self, verts, faces, mat):
        i0, k = len(self.v), self._mat(mat)
        self.v += [tuple(p) for p in verts]
        self.f += [tuple(i0 + i for i in f) for f in faces]
        self.m += [k] * len(faces)

    def plate(self, surf, u0, u1, v0, v1, t, chu=0.0, chv=0.0, ch=0.0, nu=1, nv=1, base=-0.01, mat='hull_primary'):
        """Raised panel on a surface function: top, chamfer (``ch`` high, chu / chv wide), skirt to ``base``. No underside."""
        V_, F = [], []
        for j in range(nv + 1):
            for i in range(nu + 1):
                V_.append(surf(u0 + chu + (u1 - u0 - 2 * chu) * i / nu, v0 + chv + (v1 - v0 - 2 * chv) * j / nv, t))
        w = nu + 1
        for j in range(nv):
            for i in range(nu):
                F.append((j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i))
        loop = [i for i in range(nu)] + [j * w + nu for j in range(nv)] + [nv * w + i for i in range(nu, 0, -1)] + [j * w for j in range(nv, 0, -1)]
        uv = [(i / nu, 0) for i in range(nu)] + [(1, j / nv) for j in range(nv)] + [(i / nu, 1) for i in range(nu, 0, -1)] + [(0, j / nv) for j in range(nv, 0, -1)]
        n, prev = len(loop), loop
        for h in ([t - ch, base] if ch else [base]):
            i0 = len(V_)
            V_ += [surf(u0 + (u1 - u0) * a, v0 + (v1 - v0) * b, h) for a, b in uv]
            cur = list(range(i0, i0 + n))
            F += [(cur[k], cur[(k + 1) % n], prev[(k + 1) % n], prev[k]) for k in range(n)]
            prev = cur
        self.add(V_, F, mat)

    def quilt(self, surf, u0, u1, v0, v1, nu, nv, h=0.05, base=0.02, mat='copper', wob=0.4):
        """Pillowed thermal blanket: every cell rises from its stitched border to a soft centre."""
        V_, F = [], []
        w = nu + 1
        J = lambda s: 0.30 * math.sin(s * 12.9898 + len(self.v)) if 0 < wob else 0.0          # crinkle, deterministic
        for j in range(nv + 1):
            for i in range(nu + 1):
                V_.append(surf(u0 + (u1 - u0) * i / nu, v0 + (v1 - v0) * j / nv, base))
        for j in range(nv):
            for i in range(nu):
                k = len(V_)
                V_.append(surf(u0 + (u1 - u0) * (i + .5 + J(k)) / nu, v0 + (v1 - v0) * (j + .5 + J(k * 1.7 + 3)) / nv, base + h * (1 - wob / 2 + wob * ((i * 7 + j * 5) % 3) / 2)))
                q = (j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i)
                F += [(q[e], q[(e + 1) % 4], k) for e in range(4)]
        self.add(V_, F, mat)

    def strut(self, p0, p1, r=0.05, n=6, mat='metal_bare', cap=False, r1=None):
        a, b = V(p0), V(p1)
        d = (b - a).normalized()
        s = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))).normalized()
        t = d.cross(s)
        V_ = []
        for p, rr in ((a, r), (b, r if r1 is None else r1)):
            V_ += [p + (s * math.cos(2 * math.pi * k / n) + t * math.sin(2 * math.pi * k / n)) * rr for k in range(n)]
        F = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
        if cap:
            F += [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
        self.add(V_, F, mat)

    def box(self, c, size, mat='metal_dark', m=None):
        x, y, z = (s / 2 for s in size)
        V_ = [Vector((sx * x, sy * y, sz * z)) for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
        V_ = [((m @ p) if m else p) + V(c) for p in V_]
        self.add(V_, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], mat)

    def object(self, name='batch', smooth=32.0):
        o = mesh_object(name, self.v, self.f)
        for n in self.names:
            o.data.materials.append(mat(n))
        o.data.polygons.foreach_set('material_index', self.m)
        shade(o, smooth)
        return o


def ring(profile, segs=24, **kw):
    """Turned ring with an open bore (``lathe`` alone would cap the bore with a disc)."""
    return lathe(profile, segs, closed=True, fillet_segs=1, **kw)


def beacon(r=0.09, h=0.16, lens_mat='emissive_secondary', **kw):
    """Marker light at a tenth of the cost of ``warning_light``."""
    return xform(join([lathe([(r * 1.3, 0), (r * 1.3, h * 0.28), (r, h * 0.36)], 10, mat='metal_dark', cap=False),
                       lathe([(r, h * 0.3), (r * 0.9, h * 0.68), (r * 0.5, h * 0.94), (0, h)], 10, mat=lens_mat, smooth=180)]),
                 loc=kw.get('loc', (0, 0, 0)), axis=kw.get('axis', (0, 0, 1)))


def ram(p0, p1, r=0.1):
    """Light hydraulic ram: barrel, gland, bright rod (the lib ``piston`` costs 850 triangles)."""
    a, b = V(p0), V(p1)
    m = a.lerp(b, 0.56)
    B = Batch()
    B.strut(a, m, r, 12, 'metal_dark', cap=True)
    B.strut(a.lerp(b, 0.50), a.lerp(b, 0.59), r * 1.2, 12, 'metal_dark', cap=True)
    B.strut(m, b, r * 0.55, 10, 'metal_bare', cap=True)
    P = [B.object()]
    for p in (a, b):
        P.append(cylinder(r * 0.95, r * 1.7, segs=12, bevel=r * 0.12, bevel_segs=1, loc=p, axis=(0, 0, 1) if abs((b - a).z) < 0.3 else (1, 0, 0), mat='metal_bare'))
    return join(P)


def radial(r, a):
    a = math.radians(a)
    return (0.0, r * math.sin(a), r * math.cos(a))


def on_hull(x, r, a):
    p = radial(r, a)
    return (x, p[1], p[2])


def docking_ring(x, sgn, r=1.15, petals=3):
    """Androgynous docking port on the hull end at ``x`` facing ``sgn`` * X: collar, light ring, guide petals, recessed hatch."""
    P = [lathe([(r * 1.16, -0.12), (r * 1.16, 0.10, .02), (r * 1.02, 0.14), (r * 1.02, 0.36), (r * 1.10, 0.40, .02),
                (r * 1.10, 0.56, .02), (r * 0.90, 0.56, .02), (r * 0.86, 0.30), (r * 0.86, 0.12), (0, 0.12)], 24, fillet_segs=1, cap=False, mat='metal_dark')]
    P.append(ring([(r * 1.09, 0.44), (r * 1.13, 0.445), (r * 1.13, 0.515), (r * 1.09, 0.52)], mat='metal_bare'))
    P.append(ring([(r * 1.0, 0.19), (r * 1.05, 0.20), (r * 1.05, 0.30), (r * 1.0, 0.31)], mat='light_strip'))
    P.append(ring([(r * 0.87, 0.30), (r * 0.87, 0.36), (r * 0.80, 0.36), (r * 0.80, 0.30)], mat='light_strip'))
    P.append(lathe([(0, 0.27), (r * 0.60, 0.25), (r * 0.66, 0.22), (r * 0.68, 0.11)], 20, cap=False, mat='hull_primary'))
    P.append(ring([(r * 0.44, 0.24), (r * 0.44, 0.285), (r * 0.52, 0.28), (r * 0.52, 0.23)], 20, mat='hull_accent'))
    P.append(lathe([(0, 0.31), (r * 0.18, 0.30)], 12, cap=False, mat='screen'))
    P.append(ring([(r * 0.17, 0.25), (r * 0.17, 0.33), (r * 0.25, 0.33), (r * 0.27, 0.24)], 12, mat='metal_bare'))
    B = Batch()
    for i in range(petals):
        a0 = i * 360 / petals + 90
        f = lambda u, v, h, a0=a0: ((r * (0.93 - 0.10 * u) - h) * math.cos(math.radians(a0 + v * (1 - 0.45 * u))),
                                    (r * (0.93 - 0.10 * u) - h) * math.sin(math.radians(a0 + v * (1 - 0.45 * u))), 0.50 + 0.36 * u)
        B.plate(f, 0, 1, 24, -24, 0.05, nv=3, base=0.0, mat='hull_accent')
        B.plate(f, 0, 1, -24, 24, 0.0, nv=3, base=-0.05, mat='metal_dark')
    P.append(B.object())
    P.append(bolt_circle(r * 1.09, 6, r=0.045, h=0.03, loc=(0, 0, 0.12)))
    return xform(join(P), loc=(x, 0, 0), axis=(sgn, 0, 0))


def porthole(x, r_hull, a, r=0.30, lit=True):
    """Round window with a stepped frame and four clamps."""
    P = [lathe([(r * 1.62, -0.05), (r * 1.60, 0.05), (r * 1.34, 0.08), (r * 1.26, 0.14), (r * 1.04, 0.14), (r * 0.98, 0.02)], 16, cap=False, mat='metal_dark'),
         lathe([(0, 0.075), (r * 0.6, 0.06), (r * 1.0, 0.03)], 16, cap=False, mat='screen' if lit else 'glass_dark', smooth=180)]
    B = Batch()
    for k in range(4):
        m = Matrix.Rotation(math.radians(45 + 90 * k), 3, 'Z')
        B.box(m @ Vector((r * 1.42, 0, 0.08)), (r * 0.5, r * 0.28, 0.07), 'metal_bare', m)
    P.append(B.object())
    return xform(join(P), loc=on_hull(x, r_hull, a), axis=radial(1, a))


def window_bay(x, r_hull, a, w=1.3, h=0.62, panes=3, mat_glass='screen'):
    """Wide observation window: chamfered frame, mullions, glowing panes, brow visor."""
    out = cut_rect_points(w, h, 0.12)
    fr = extrude_polygon(out, 0.16, bevel=0.02, segs=1, holes=[cut_rect_points(w - 0.2, h - 0.2, 0.06)], mat='metal_dark')
    P = [fr, xform(plane((w - 0.18, h - 0.18), mat=mat_glass), loc=(0, 0, 0.075))]
    for i in range(1, panes):
        P.append(box((0.05, h - 0.16, 0.07), loc=(-w / 2 + 0.1 + (w - 0.2) * i / panes, 0, 0.10), mat='metal_dark'))
    P.append(wedge((w * 0.9, 0.16, 0.10), loc=(0, h / 2 + 0.03, 0.10), mat='hull_accent'))
    return xform(join(P), loc=on_hull(x, r_hull, a), axis=radial(1, a))


def rail(B, p0, p1, n, off=0.12, r=0.022, mat='metal_dark'):
    """EVA handrail: one bar on stubs; appended to a batch."""
    a, b, n = V(p0), V(p1), V(n).normalized()
    B.strut(a + n * off, b + n * off, r, 6, mat, cap=True)
    k = max(2, round((b - a).length / 0.8) + 1)
    for i in range(k):
        p = a.lerp(b, (i + 0.5) / k)
        B.strut(p - n * 0.02, p + n * off, r * 0.9, 4, mat)
