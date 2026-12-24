"""Primitives.  Every function returns a mesh object with identity transform (vertices in
world space), smooth-shaded with sharp edges by angle, and accepts the common placement
keywords ``loc, rot, axis, spin, scale, name, mat`` (see ``core.xform``), plus ``smooth``
(sharp-edge angle in degrees, default 35).

Curved parts take ``segs``; choose it by on-screen size: 12-16 for bolts/pipes, 24-32 for
barrels/drums, 48-64 for large rings."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from .core import V, mesh_object, new_object, xform
from .ops import bevel_edges, clean, shade

__all__ = [
    'box', 'rounded_box', 'tapered_box', 'wedge', 'cylinder', 'cone', 'tube', 'torus', 'sphere', 'ico',
    'capsule', 'lathe', 'extrude_polygon', 'prism', 'hex_prism', 'loft', 'pipe', 'sweep', 'plane',
    'fillet_path', 'smooth_path', 'arc_points', 'circle_points', 'rect_points', 'cut_rect_points',
    'helix_points', 'resample_path', 'sag_points', 'inset_points',
]


# --------------------------------------------------------------------------------------------
# shared finishing
# --------------------------------------------------------------------------------------------

def _done(obj, kw, bevel=0.0, segs=2, angle=30.0, default_name=None):
    """Apply the common keyword arguments shared by all primitives / kit parts."""
    from .materials import assign
    name = kw.pop('name', None) or default_name
    mat = kw.pop('mat', None)
    smooth = kw.pop('smooth', None)
    place = {k: kw.pop(k) for k in ('loc', 'rot', 'axis', 'spin', 'scale', 'pivot') if k in kw}
    if kw:
        raise TypeError(f'unknown keyword argument(s): {sorted(kw)}')
    if smooth is not None:
        obj['_smooth'] = float(smooth)
    if place.get('scale') is not None:
        xform(obj, scale=place.pop('scale'))
    if bevel and bevel > 0:
        bevel_edges(obj, bevel, segs, angle)
    else:
        shade(obj)
    if place:
        xform(obj, **place)
    if mat:
        assign(obj, mat)
    if name:
        obj.name = name
        obj.data.name = name
    return obj


def _from_bm(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return new_object(name, me)


def _recalc(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


# --------------------------------------------------------------------------------------------
# path / outline helpers (pure geometry, return lists of tuples)
# --------------------------------------------------------------------------------------------

def circle_points(r, n=32, z=None, start=0.0):
    """``n`` points on a circle of radius ``r`` in XY (3D points when ``z`` is given)."""
    out = []
    for i in range(n):
        a = math.radians(start) + 2 * math.pi * i / n
        p = (r * math.cos(a), r * math.sin(a))
        out.append(p if z is None else (p[0], p[1], z))
    return out


def arc_points(r, a0, a1, n=12, center=(0.0, 0.0)):
    """Points on a 2D arc from angle ``a0`` to ``a1`` (degrees, CCW from +X), ends included."""
    return [(center[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / (n - 1))),
             center[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / (n - 1)))) for i in range(n)]


def rect_points(w, h, center=(0.0, 0.0)):
    """Corner points of a ``w`` x ``h`` rectangle (CCW)."""
    cx, cy = center
    return [(cx - w / 2, cy - h / 2), (cx + w / 2, cy - h / 2), (cx + w / 2, cy + h / 2), (cx - w / 2, cy + h / 2)]


def cut_rect_points(w, h, cut=0.05, center=(0.0, 0.0)):
    """Rectangle outline with chamfered corners - the classic sci-fi armour-panel shape.
    ``cut`` is one size or four (bottom-left, bottom-right, top-right, top-left); 0 keeps a
    corner square."""
    c = (cut,) * 4 if isinstance(cut, (int, float)) else tuple(cut)
    cx, cy = center
    x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2
    pts = []
    for (px, py, k, dx, dy) in ((x0, y0, c[0], 1, 1), (x1, y0, c[1], -1, 1), (x1, y1, c[2], -1, -1), (x0, y1, c[3], 1, -1)):
        if k <= 0:
            pts.append((px, py))
        elif dx * dy > 0:
            pts += [(px, py + dy * k), (px + dx * k, py)]
        else:
            pts += [(px + dx * k, py), (px, py + dy * k)]
    return pts


def inset_points(points, d):
    """Offset a closed 2D outline inwards by ``d`` metres (negative grows it).  Returns the
    new outline, or None when the shape is too small to survive the inset."""
    pts = [np.array((float(p[0]), float(p[1]))) for p in points]
    # drop duplicate / collinear points first
    clean_pts = []
    n = len(pts)
    for i in range(n):
        a, b, c = pts[i - 1], pts[i], pts[(i + 1) % n]
        e1, e2 = b - a, c - b
        l1, l2 = np.linalg.norm(e1), np.linalg.norm(e2)
        if l1 < 1e-6:
            continue
        if l2 > 1e-6 and abs(e1[0] * e2[1] - e1[1] * e2[0]) / (l1 * l2) < 1e-4 and np.dot(e1, e2) > 0:
            continue
        clean_pts.append(b)
    pts = clean_pts
    n = len(pts)
    if n < 3:
        return None
    area = 0.5 * sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    sgn = 1.0 if area > 0 else -1.0
    out = []
    for i in range(n):
        a, b, c = pts[i - 1], pts[i], pts[(i + 1) % n]
        e1 = (b - a) / np.linalg.norm(b - a)
        e2 = (c - b) / np.linalg.norm(c - b)
        n1 = np.array((-e1[1], e1[0])) * sgn
        n2 = np.array((-e2[1], e2[0])) * sgn
        den = 1.0 + float(np.dot(n1, n2))
        if den < 0.05:
            return None
        out.append(b + (n1 + n2) * (d / den))
    # reject if any edge flipped direction (shape collapsed)
    for i in range(n):
        if np.dot(out[(i + 1) % n] - out[i], pts[(i + 1) % n] - pts[i]) <= 1e-9:
            return None
    return [tuple(p) for p in out]


def resample_path(points, spacing):
    """Re-sample a 3D polyline at (approximately) even ``spacing``; returns points."""
    P = np.array([tuple(V(p)) for p in points], dtype=float)
    d = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(d)])
    n = max(2, int(round(s[-1] / max(spacing, 1e-6))) + 1)
    t = np.linspace(0.0, s[-1], n)
    return [tuple(np.array([np.interp(x, s, P[:, k]) for k in range(3)])) for x in t]


def sag_points(p0, p1, sag=0.1, n=12):
    """Points of a hanging cable from ``p0`` to ``p1`` that droops ``sag`` metres (world -Z)
    at mid-span."""
    a, b = V(p0), V(p1)
    out = []
    for i in range(n + 1):
        t = i / n
        p = a.lerp(b, t)
        p.z -= sag * 4 * t * (1 - t)
        out.append(tuple(p))
    return out


def helix_points(r, pitch, turns, n_per_turn=24, r_end=None, start=0.0):
    """3D points along a helix around +Z starting at z=0 (``r_end`` tapers the radius)."""
    n = max(2, int(round(turns * n_per_turn)))
    out = []
    for i in range(n + 1):
        t = i / n
        a = math.radians(start) + 2 * math.pi * turns * t
        rr = r + ((r_end - r) * t if r_end is not None else 0.0)
        out.append((rr * math.cos(a), rr * math.sin(a), pitch * turns * t))
    return out


def fillet_path(points, radius=0.0, segs=4, closed=False):
    """Round the corners of a 2D or 3D polyline.

    Each point may carry its own corner radius as an extra last component
    ((x, y, r) for 2D input when ``radius`` is None is ambiguous, so pass per-point radii as
    a list via ``radius=[r0, r1, ...]``).  Radii are clamped to half the adjacent edges.
    Returns a list of tuples of the same dimension."""
    pts = [np.array(p, dtype=float) for p in points]
    n = len(pts)
    if n < 3:
        return [tuple(p) for p in pts]
    radii = list(radius) if isinstance(radius, (list, tuple)) else [radius] * n
    out = []
    rng = range(n) if closed else range(1, n - 1)
    if not closed:
        out.append(tuple(pts[0]))
    for i in rng:
        p = pts[i]
        a = pts[(i - 1) % n]
        b = pts[(i + 1) % n]
        r = radii[i] or 0.0
        u = a - p
        v = b - p
        lu = np.linalg.norm(u)
        lv = np.linalg.norm(v)
        if r <= 1e-9 or lu < 1e-9 or lv < 1e-9:
            out.append(tuple(p))
            continue
        u /= lu
        v /= lv
        cosang = float(np.clip(np.dot(u, v), -1.0, 1.0))
        ang = math.acos(cosang)  # interior angle at the corner
        if ang > math.pi - 1e-3 or ang < 1e-3:
            out.append(tuple(p))
            continue
        d = r / math.tan(ang / 2)
        ia, ib = (i - 1) % n, (i + 1) % n
        free_a = (not closed and ia == 0) or not (radii[ia] or 0.0)
        free_b = (not closed and ib == n - 1) or not (radii[ib] or 0.0)
        dmax = min(lu * (1.0 if free_a else 0.5), lv * (1.0 if free_b else 0.5))
        if d > dmax:
            d = dmax
            r = d * math.tan(ang / 2)
        t1 = p + u * d
        t2 = p + v * d
        bis = u + v
        bis /= np.linalg.norm(bis)
        c = p + bis * (r / math.sin(ang / 2))
        v1 = t1 - c
        v2 = t2 - c
        sweep = math.pi - ang
        k = max(1, int(segs))
        for j in range(k + 1):
            t = j / k
            # slerp between v1 and v2
            s0 = math.sin((1 - t) * sweep) / math.sin(sweep)
            s1 = math.sin(t * sweep) / math.sin(sweep)
            out.append(tuple(c + v1 * s0 + v2 * s1))
    if not closed:
        out.append(tuple(pts[-1]))
    return out


def smooth_path(points, samples=8, closed=False):
    """Catmull-Rom spline through 3D (or 2D) points; ``samples`` per span.  Returns points."""
    P = [np.array(p, dtype=float) for p in points]
    n = len(P)
    if n < 3:
        return [tuple(p) for p in P]
    out = []
    spans = n if closed else n - 1
    for i in range(spans):
        if closed:
            p0, p1, p2, p3 = P[(i - 1) % n], P[i], P[(i + 1) % n], P[(i + 2) % n]
        else:
            p1, p2 = P[i], P[i + 1]
            p0 = P[i - 1] if i > 0 else p1 * 2 - p2
            p3 = P[i + 2] if i + 2 < n else p2 * 2 - p1
        for j in range(samples):
            t = j / samples
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                                    (-p0 + 3 * p1 - 3 * p2 + p3) * t3)))
    if not closed:
        out.append(tuple(P[-1]))
    return out


# --------------------------------------------------------------------------------------------
# boxes
# --------------------------------------------------------------------------------------------

def box(size, bevel=0.0, segs=2, **kw):
    """Box centred on ``loc``.  ``size`` = (x, y, z); ``bevel`` rounds all 12 edges."""
    sx, sy, sz = (size, size, size) if isinstance(size, (int, float)) else size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    return _done(_from_bm(bm, 'box'), kw, bevel, segs)


def tapered_box(size, top=(1.0, 1.0), shift=(0.0, 0.0), bevel=0.0, segs=2, **kw):
    """Box whose top face is scaled by ``top`` = (sx, sy) and slid by ``shift`` = (dx, dy)
    metres - the workhorse for sloped armour, housings and pedestals."""
    sx, sy, sz = size
    tx, ty = (top, top) if isinstance(top, (int, float)) else top
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x = v.co.x * sx * tx + shift[0]
            v.co.y = v.co.y * sy * ty + shift[1]
        else:
            v.co.x *= sx
            v.co.y *= sy
        v.co.z *= sz
    return _done(_from_bm(bm, 'tapered_box'), kw, bevel, segs)


def wedge(size, bevel=0.0, segs=2, **kw):
    """Right-angle ramp: full height at +Y, zero at -Y.  ``size`` = (x, y, z), centred in
    X/Y, base at z=0."""
    sx, sy, sz = size
    o = extrude_polygon([(-sy / 2, 0), (sy / 2, 0), (sy / 2, sz)], sx, plane='YZ')
    return _done(o, kw, bevel, segs, default_name='wedge')


def rounded_box(size, radius, segs=4, bevel=0.0, bevel_segs=2, **kw):
    """Box with its four vertical edges rounded by ``radius`` (plan-view rounded rectangle),
    centred on ``loc``; ``bevel`` additionally softens the top / bottom rims."""
    sx, sy, sz = size
    radius = min(radius, sx / 2 - 1e-4, sy / 2 - 1e-4)
    pts = fillet_path(rect_points(sx, sy), radius, segs, closed=True)
    o = extrude_polygon(pts, sz, loc=(0, 0, -sz / 2))
    o['_smooth'] = 35.0
    if bevel > 0:
        bevel_edges(o, bevel, bevel_segs, 60.0)
    return _done(o, kw, 0, default_name='rounded_box')


def plane(size, **kw):
    """Flat quad in XY centred on ``loc`` (normal +Z).  ``size`` = (x, y)."""
    sx, sy = (size, size) if isinstance(size, (int, float)) else size
    o = mesh_object('plane', [(-sx / 2, -sy / 2, 0), (sx / 2, -sy / 2, 0), (sx / 2, sy / 2, 0), (-sx / 2, sy / 2, 0)],
                    [(0, 1, 2, 3)])
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# solids of revolution
# --------------------------------------------------------------------------------------------

def lathe(profile, segs=32, fillet=0.0, fillet_segs=3, closed=False, arc=None, cap=True, **kw):
    """Spin a profile of (radius, z) points around the Z axis.

    * Points may be (r, z) or (r, z, corner_radius): corners are rounded in the profile
      itself, which is the cheapest way to get perfect bevels on turned parts.
      ``fillet`` is the default corner radius for points that do not carry one.
    * A point with r = 0 becomes a pole; open ends with r > 0 are capped with an n-gon
      when ``cap`` is true.
    * ``closed=True`` treats the profile as a closed loop (ring-shaped cross-section).
    * ``arc=(a0, a1)`` in degrees builds only that sector (closed profiles get end caps) -
      curved armour plates, partial flanges."""
    pts2 = [(float(p[0]), float(p[1])) for p in profile]
    radii = [(float(p[2]) if len(p) > 2 else fillet) for p in profile]
    if any(r > 0 for r in radii):
        pts2 = fillet_path(pts2, radii, fillet_segs, closed=closed)
    # drop consecutive duplicates
    prof = []
    for p in pts2:
        if not prof or abs(p[0] - prof[-1][0]) > 1e-7 or abs(p[1] - prof[-1][1]) > 1e-7:
            prof.append((max(p[0], 0.0), p[1]))
    if closed and len(prof) > 1 and abs(prof[0][0] - prof[-1][0]) < 1e-7 and abs(prof[0][1] - prof[-1][1]) < 1e-7:
        prof.pop()
    full = arc is None
    a0, a1 = (0.0, 360.0) if full else arc
    n_ang = segs if full else segs + 1
    bm = bmesh.new()
    rings = []
    for (r, z) in prof:
        if r < 1e-7:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v] * n_ang)
        else:
            ring = []
            for i in range(n_ang):
                a = math.radians(a0 + (a1 - a0) * i / segs)
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
            rings.append(ring)
    npr = len(rings)
    pairs = [(j, (j + 1) % npr) for j in range(npr if closed else npr - 1)]
    n_side = segs if full else segs
    for (j0, j1) in pairs:
        ra, rb = rings[j0], rings[j1]
        for i in range(n_side):
            i2 = (i + 1) % n_ang
            quad = [ra[i], ra[i2], rb[i2], rb[i]]
            uniq = []
            for v in quad:
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                try:
                    bm.faces.new(uniq)
                except ValueError:
                    pass
    if not closed and cap and full:
        for ring in (rings[0], rings[-1]):
            if ring[0] is not ring[1]:
                try:
                    bm.faces.new(ring)
                except ValueError:
                    pass
    if not full and closed:
        for i in (0, n_ang - 1):
            loop = []
            for ring in rings:
                if ring[i] not in loop:
                    loop.append(ring[i])
            if len(loop) >= 3:
                try:
                    bm.faces.new(loop)
                except ValueError:
                    pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _done(_from_bm(bm, 'lathe'), kw)


def cylinder(r, h=None, segs=32, bevel=0.0, bevel_segs=2, r2=None, between=None, **kw):
    """Cylinder along +Z centred on ``loc``; ``r2`` gives a different top radius (taper).
    ``bevel`` rounds the two rims.  ``between=(p0, p1)`` places it from point to point
    (overrides ``h`` / ``loc`` / ``axis``)."""
    if between is not None:
        p0, p1 = V(between[0]), V(between[1])
        h = (p1 - p0).length
        kw['loc'] = (p0 + p1) * 0.5
        kw['axis'] = p1 - p0
    rt = r if r2 is None else r2
    kw.setdefault('name', 'cylinder')
    b = min(bevel, h * 0.45, r * 0.45, max(rt, 1e-4) * 0.45) if bevel else 0.0
    if b <= 0:
        return lathe([(r, -h / 2), (rt, h / 2)], segs, **kw)
    # tangent lengths of the two rim fillets so the cap ring sits exactly where the fillet starts
    side = math.atan2(h, rt - r)                      # direction of the wall in the (r, z) plane
    d0 = b / math.tan((math.pi - side) / 2)           # bottom corner: between -r and the wall
    d1 = b / math.tan(side / 2)                       # top corner: between the wall and -r
    prof = [(max(r - d0, r * 0.05), -h / 2), (r, -h / 2, b), (rt, h / 2, b), (max(rt - d1, rt * 0.05), h / 2)]
    return lathe(prof, segs, fillet_segs=bevel_segs, **kw)


def cone(r1, r2, h, segs=32, bevel=0.0, bevel_segs=2, **kw):
    """Truncated cone along +Z (``r1`` bottom, ``r2`` top; r2 = 0 makes a point)."""
    kw.setdefault('name', 'cone')
    if r2 <= 1e-6:
        return lathe([(r1, -h / 2, bevel), (0.0, h / 2)], segs, fillet_segs=bevel_segs, **kw)
    return cylinder(r1, h, segs, bevel, bevel_segs, r2=r2, **kw)


def tube(r_outer, r_inner, h=None, segs=32, bevel=0.0, bevel_segs=2, between=None, arc=None, **kw):
    """Hollow cylinder / ring along +Z centred on ``loc`` (``arc=(a0, a1)`` for a sector)."""
    if between is not None:
        p0, p1 = V(between[0]), V(between[1])
        h = (p1 - p0).length
        kw['loc'] = (p0 + p1) * 0.5
        kw['axis'] = p1 - p0
    b = min(bevel, h * 0.45, (r_outer - r_inner) * 0.45) if bevel else 0.0
    prof = [(r_inner, -h / 2, b), (r_outer, -h / 2, b), (r_outer, h / 2, b), (r_inner, h / 2, b)]
    kw.setdefault('name', 'tube')
    return lathe(prof, segs, fillet_segs=bevel_segs, closed=True, arc=arc, **kw)


def torus(R, r, segs=48, ring_segs=12, **kw):
    """Torus around +Z: major radius ``R``, tube radius ``r``."""
    prof = [(R + r * math.cos(2 * math.pi * i / ring_segs), r * math.sin(2 * math.pi * i / ring_segs))
            for i in range(ring_segs)]
    kw.setdefault('name', 'torus')
    kw.setdefault('smooth', 60.0)
    return lathe(prof, segs, closed=True, **kw)


def sphere(r, segs=32, rings=16, **kw):
    """UV sphere (use ``scale=(x, y, z)`` for ellipsoids)."""
    prof = [(r * math.sin(math.pi * i / rings), -r * math.cos(math.pi * i / rings)) for i in range(rings + 1)]
    prof[0] = (0.0, -r)
    prof[-1] = (0.0, r)
    kw.setdefault('name', 'sphere')
    kw.setdefault('smooth', 180.0)
    return lathe(prof, segs, **kw)


def ico(r, subdiv=2, **kw):
    """Icosphere - even triangles, the right base for rocks and blobby organics."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    kw.setdefault('smooth', 180.0)
    return _done(_from_bm(bm, 'ico'), kw)


def capsule(r, h, segs=24, rings=6, between=None, **kw):
    """Capsule along +Z, total length ``h`` including the two hemispherical ends."""
    if between is not None:
        p0, p1 = V(between[0]), V(between[1])
        h = (p1 - p0).length + 2 * r
        kw['loc'] = (p0 + p1) * 0.5
        kw['axis'] = p1 - p0
    half = max(h / 2 - r, 0.0)
    prof = []
    for i in range(rings + 1):
        a = math.pi / 2 * i / rings
        prof.append((r * math.sin(a), -half - r * math.cos(a)))
    for i in range(rings + 1):
        a = math.pi / 2 * (1 - i / rings)
        prof.append((r * math.sin(a), half + r * math.cos(a)))
    prof[0] = (0.0, -half - r)
    prof[-1] = (0.0, half + r)
    kw.setdefault('name', 'capsule')
    kw.setdefault('smooth', 180.0)
    return lathe(prof, segs, **kw)


# --------------------------------------------------------------------------------------------
# extrusions
# --------------------------------------------------------------------------------------------

def extrude_polygon(points, height, bevel=0.0, segs=2, fillet=0.0, fillet_segs=4, plane='XY', center=False,
                    holes=None, **kw):
    """Extrude a 2D outline into a solid.

    ``plane='XY'`` extrudes along +Z from z=0 (points are (x, y)), or centred on z=0 with
    ``center=True``;
    ``plane='YZ'`` takes (y, z) side-profile points and extrudes along X (centred on X by
    default - ideal for turret / housing silhouettes);
    ``plane='XZ'`` takes (x, z) front-profile points and extrudes along Y (centred).
    ``fillet`` rounds the outline corners (number, or per-point list); ``bevel`` rounds all
    resulting edges.
    ``holes`` : list of outlines to punch through (same plane)."""
    pts = [(float(p[0]), float(p[1])) for p in points]
    if fillet:
        pts = fillet_path(pts, fillet, fillet_segs, closed=True)
    if holes:
        return _extrude_with_holes(pts, holes, height, bevel, segs, plane, center, kw)
    bm = bmesh.new()
    verts = [bm.verts.new((p[0], p[1], 0.0)) for p in pts]
    face = bm.faces.new(verts)
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
    for v in top:
        v.co.z += height
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = _from_bm(bm, 'extrusion')
    return _extrude_finish(o, height, bevel, segs, plane, center, kw)


def _extrude_finish(o, height, bevel, segs, plane, center, kw):
    from mathutils import Matrix
    plane = plane.upper()
    if plane == 'XY':
        if center:
            o.data.transform(Matrix.Translation((0, 0, -height / 2)))
    elif plane == 'YZ':
        # (u, v, w) -> (w - h/2, u, v)
        o.data.transform(Matrix(((0, 0, 1, -height / 2), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    elif plane == 'XZ':
        # (u, v, w) -> (u, h/2 - w, v)
        o.data.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, height / 2), (0, 1, 0, 0), (0, 0, 0, 1))))
    else:
        raise ValueError("plane must be 'XY', 'YZ' or 'XZ'")
    if o.data.polygons and _signed_volume(o.data) < 0:
        o.data.flip_normals()
    o.data.update()
    return _done(o, kw, bevel, segs, default_name='extrusion')


def _signed_volume(me):
    vol = 0.0
    vs = me.vertices
    for p in me.polygons:
        idx = p.vertices
        a = vs[idx[0]].co
        for k in range(1, len(idx) - 1):
            vol += a.dot(vs[idx[k]].co.cross(vs[idx[k + 1]].co))
    return vol


def _extrude_with_holes(pts, holes, height, bevel, segs, plane, center, kw):
    from .ops import boolean
    outer = extrude_polygon(pts, height)
    cutters = []
    for h in holes:
        c = extrude_polygon(h, height + 0.02, loc=(0, 0, -0.01))
        cutters.append(c)
    boolean(outer, cutters, 'DIFFERENCE')
    return _extrude_finish(outer, height, bevel, segs, plane, center, kw)


def prism(sides, r, h, bevel=0.0, segs=2, **kw):
    """Regular ``sides``-gon prism along +Z centred on ``loc`` (``r`` = circumradius; a flat
    faces +X... use ``spin`` to turn it)."""
    o = extrude_polygon(circle_points(r, sides), h, center=True)
    o['_smooth'] = 30.0 if sides <= 10 else 35.0
    return _done(o, kw, bevel, segs, default_name='prism')


def hex_prism(r, h, bevel=0.0, segs=2, **kw):
    """Hexagonal prism (bolt heads, sockets, hex tiles)."""
    kw.setdefault('name', 'hex')
    return prism(6, r, h, bevel, segs, **kw)


def loft(rings, cap=True, closed=False, **kw):
    """Skin a surface through a list of rings (each a list of 3D points, same count, same
    winding).  ``cap`` closes the first / last ring with n-gons, ``closed`` connects the last
    ring back to the first.  The general tool for tapered housings, hulls and limbs."""
    bm = bmesh.new()
    vr = [[bm.verts.new(tuple(p)) for p in ring] for ring in rings]
    m = len(vr[0])
    n = len(vr)
    for j in range(n if closed else n - 1):
        a, b = vr[j], vr[(j + 1) % n]
        for i in range(m):
            i2 = (i + 1) % m
            try:
                bm.faces.new([a[i], a[i2], b[i2], b[i]])
            except ValueError:
                pass
    if cap and not closed:
        for ring in (vr[0], vr[-1]):
            try:
                bm.faces.new(ring)
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _done(_from_bm(bm, 'loft'), kw)


# --------------------------------------------------------------------------------------------
# sweeps (pipes, cables, rails, limbs)
# --------------------------------------------------------------------------------------------

def _frames(P, closed=False, up=None):
    """Tangent / normal / binormal per path point.  Rotation-minimising (no twist) unless
    ``up`` is given, in which case the section's +V axis stays aligned with ``up``."""
    P = np.asarray(P, dtype=float)
    n = len(P)
    T = np.zeros_like(P)
    for i in range(n):
        if closed:
            a, b = P[(i - 1) % n], P[(i + 1) % n]
        else:
            a, b = P[max(i - 1, 0)], P[min(i + 1, n - 1)]
        t = b - a
        ln = np.linalg.norm(t)
        T[i] = t / ln if ln > 1e-12 else (T[i - 1] if i else np.array([0, 0, 1.0]))
    N = np.zeros_like(P)
    if up is not None:
        u = np.asarray(up, dtype=float)
        for i in range(n):
            v = u - T[i] * np.dot(u, T[i])
            ln = np.linalg.norm(v)
            if ln < 1e-6:
                v = N[i - 1] if i else np.array([1.0, 0, 0])
                ln = np.linalg.norm(v)
            N[i] = v / ln
    else:
        ref = np.array([0, 0, 1.0])
        if abs(np.dot(ref, T[0])) > 0.9:
            ref = np.array([1.0, 0, 0])
        v = ref - T[0] * np.dot(ref, T[0])
        N[0] = v / np.linalg.norm(v)
        for i in range(n - 1):  # double reflection method
            v1 = P[i + 1] - P[i]
            c1 = np.dot(v1, v1)
            if c1 < 1e-18:
                N[i + 1] = N[i]
                continue
            rL = N[i] - (2 / c1) * np.dot(v1, N[i]) * v1
            tL = T[i] - (2 / c1) * np.dot(v1, T[i]) * v1
            v2 = T[i + 1] - tL
            c2 = np.dot(v2, v2)
            N[i + 1] = rL if c2 < 1e-18 else rL - (2 / c2) * np.dot(v2, rL) * v2
            N[i + 1] /= np.linalg.norm(N[i + 1])
    B = np.cross(T, N)
    return T, N, B


def _sweep_mesh(P, section_fn, closed=False, caps=True, up=None, name='sweep'):
    """Build a mesh by placing ``section_fn(i, t)`` (list of 2D (u, v) points) at every path
    point; u runs along the frame normal, v along the binormal."""
    P = np.asarray(P, dtype=float)
    n = len(P)
    T, N, B = _frames(P, closed, up)
    if up is not None:
        # with a fixed up the section's v axis is "up": swap so (u, v) = (side, up)
        N, B = B, N
    verts = []
    m = None
    for i in range(n):
        sec = section_fn(i, i / max(n - 1, 1))
        if m is None:
            m = len(sec)
        for (u, v) in sec:
            verts.append(P[i] + N[i] * u + B[i] * v)
    faces = []
    for i in range(n if closed else n - 1):
        a = i * m
        b = ((i + 1) % n) * m
        for k in range(m):
            k2 = (k + 1) % m
            faces.append((a + k, a + k2, b + k2, b + k))
    if caps and not closed:
        faces.append(tuple(range(m - 1, -1, -1)))
        faces.append(tuple(range((n - 1) * m, n * m)))
    o = mesh_object(name, verts, faces)
    clean(o, 1e-6)
    if o.data.polygons and _signed_volume(o.data) < 0:
        o.data.flip_normals()
    return o


def pipe(points, r=0.02, segs=12, fillet=0.0, fillet_segs=5, curve=False, samples=8, closed=False, caps=True, **kw):
    """Round tube along a 3D polyline.

    ``fillet`` rounds the corners with that bend radius (plumbing); ``curve=True`` runs a
    smooth spline through the points instead (cables, tentacles).  ``r`` may be a number, a
    list (one radius per input point, interpolated) or a function ``t -> radius`` with t in
    0..1 along the path - a radius of 0 at an end closes it to a point."""
    pts = [tuple(V(p)) for p in points]
    if curve:
        path = smooth_path(pts, samples, closed)
    elif fillet > 0:
        path = fillet_path(pts, fillet, fillet_segs, closed)
    else:
        path = pts
    P = np.array(path, dtype=float)
    # arc-length parameter for radius lookup
    d = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(d)])
    total = s[-1] if s[-1] > 0 else 1.0
    if callable(r):
        rad = [float(r(x / total)) for x in s]
    elif isinstance(r, (list, tuple)):
        src = np.linspace(0, 1, len(r))
        rad = [float(np.interp(x / total, src, r)) for x in s]
    else:
        rad = [float(r)] * len(P)
    unit = [(math.cos(2 * math.pi * k / segs), math.sin(2 * math.pi * k / segs)) for k in range(segs)]
    o = _sweep_mesh(P, lambda i, t: [(u * max(rad[i], 0.0), v * max(rad[i], 0.0)) for (u, v) in unit],
                    closed=closed, caps=caps, name='pipe')
    kw.setdefault('smooth', 50.0)
    return _done(o, kw)


def sweep(profile, points, fillet=0.0, fillet_segs=5, curve=False, samples=8, closed=False, caps=True,
          up=(0, 0, 1), scale_fn=None, **kw):
    """Sweep a closed 2D ``profile`` ((side, up) points) along a 3D path - rails, trims,
    frames, conduits, ribs.  With ``up`` set (default world Z) the profile never rolls;
    pass ``up=None`` for a twist-free free-space sweep.  ``scale_fn(t)`` scales the section
    along the path (tapers)."""
    pts = [tuple(V(p)) for p in points]
    if curve:
        path = smooth_path(pts, samples, closed)
    elif fillet > 0:
        path = fillet_path(pts, fillet, fillet_segs, closed)
    else:
        path = pts
    prof = [(float(p[0]), float(p[1])) for p in profile]

    def sec(i, t):
        k = scale_fn(t) if scale_fn else 1.0
        return [(u * k, v * k) for (u, v) in prof]
    o = _sweep_mesh(np.array(path, dtype=float), sec, closed=closed, caps=caps, up=up, name='sweep')
    return _done(o, kw)
