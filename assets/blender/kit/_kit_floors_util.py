"""Low-poly deck-plate helpers for the platform kit (kit/floors.py).

Deck tiles repeat 200-600 times per map, so everything here emits only the faces a player can see:
flush plates (top + one chamfer strip, no underside), pockets with real walls, countersunk bolts.
Everything is modelled at or below its deck level: nothing sticks up into the walk surface."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: F401,F403
from mathutils import Vector
from mathutils.geometry import tessellate_polygon


def poly(verts, faces, mat, smooth=30.0, name='mesh_part'):
    """Raw mesh with one palette material."""
    o = mesh_object(name, verts, faces)
    o['_smooth'] = smooth
    shade(o)
    assign(o, mat)
    return o


def _ccw(p):
    p = [(float(a[0]), float(a[1])) for a in p]
    s = sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))
    return p if s > 0 else p[::-1]


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def cut_rect(x0, y0, x1, y1, c=0.08):
    """Rectangle with chamfered corners; ``c`` = one size or (bl, br, tr, tl)."""
    a, b, d, e = (c,) * 4 if isinstance(c, (int, float)) else c
    out = []
    out += [(x0, y0 + a), (x0 + a, y0)] if a else [(x0, y0)]
    out += [(x1 - b, y0), (x1, y0 + b)] if b else [(x1, y0)]
    out += [(x1, y1 - d), (x1 - d, y1)] if d else [(x1, y1)]
    out += [(x0 + e, y1), (x0, y1 - e)] if e else [(x0, y1)]
    return out


def ngon(r, n, start=0.0, c=(0, 0)):
    return [(c[0] + r * math.cos(math.radians(start) + 2 * math.pi * i / n),
             c[1] + r * math.sin(math.radians(start) + 2 * math.pi * i / n)) for i in range(n)]


def slot(cx, cy, length, width, ang=0.0, cut=0.35):
    """Elongated hexagon-ended slot outline centred on (cx, cy), long axis turned by ``ang`` degrees."""
    h, w, c = length / 2, width / 2, width * cut
    p = [(-h, -w + c), (-h + c, -w), (h - c, -w), (h, -w + c), (h, w - c), (h - c, w), (-h + c, w), (-h, w - c)]
    ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in p]


def turn(p, deg):
    ca, sa = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [(x * ca - y * sa, x * sa + y * ca) for x, y in p]


def plate(outline, mat, z=0.0, ch=0.014, depth=0.05, holes=(), skirt=True, name='deck_plate'):
    """Flush plate: top face at ``z`` (tessellated around ``holes``), a chamfer strip ``ch`` wide and
    deep, then (``skirt``) a wall down to ``z - depth``.  No underside.
    ``holes`` = [(outline, depth, floor_material or None[, chamfer])]: pockets sunk into the plate."""
    outline = _ccw(outline)
    top = inset_points(outline, ch) if ch else outline
    if top is None:
        raise ValueError('plate too small for its chamfer')
    V3, F, extra = [], [], []

    def ring(pts, zz):
        i0 = len(V3)
        V3.extend((x, y, zz) for x, y in pts)
        return list(range(i0, i0 + len(pts)))

    def strip(a, b):              # a = upper ring, b = lower ring, both CCW, facing outwards
        n = len(a)
        for i in range(n):
            j = (i + 1) % n
            F.append((b[i], b[j], a[j], a[i]))
    base = _ccw(outline if len(top) == len(outline) else inset_points(top, -ch))
    # The top face is an island of its own (0.2 mm above the rim it meets): the engine simplifies kit tiles to about
    # 3.5 cm of deviation at the gameplay camera, and chamfers fused to a top face would smear their shading over it.
    loops, idx = [top], [ring(top, z)]
    e = 0.0002
    r0 = r1 = ring(top, z - e)
    if ch:
        r1 = ring(base, z - ch)
        strip(r0, r1)
    if skirt and depth > ch:
        strip(r1, ring(base, z - depth))
    for h in holes:
        o, d, fm = _ccw(h[0]), h[1], h[2]
        hc = h[3] if len(h) > 3 else 0.0
        big = inset_points(o, -hc) if hc else o
        loops.append(big)
        idx.append(ring(big, z))
        a = ring(big, z - e)
        b = a
        if hc:
            b = ring(o, z - hc)
            strip(b, a)           # reversed order = facing the hole's axis
        if d > hc + 1e-5:
            strip(ring(o, z - d), b)
        if fm:
            extra.append(poly([(x, y, z - d) for x, y in o], [tuple(range(len(o)))], fm, name='pocket_floor'))
    flat = [i for r in idx for i in r]
    n_rim = len(F)
    pts = [Vector((p[0], p[1], 0)) for l in loops for p in l]
    if len(loops) == 1 and _convex(top):
        F.append(tuple(idx[0]))
    else:
        for t in tessellate_polygon([[Vector((p[0], p[1], 0)) for p in l] for l in loops]):
            a, b, c = t
            s = (pts[b] - pts[a]).cross(pts[c] - pts[a]).z
            if abs(s) < 1e-9:
                continue
            F.append((flat[a], flat[b], flat[c]) if s > 0 else (flat[a], flat[c], flat[b]))
    o = poly(V3, F, mat, name=name)
    at = o.data.attributes.new('kit_face', 'INT', 'FACE')          # read back by clean_flats: 1 = rim, 2 = flat top
    at.data.foreach_set('value', [1 if o.data.polygons[i].normal.z > 0.1 else 0 for i in range(n_rim)] + [2] * (len(F) - n_rim))
    return join([o] + extra) if extra else o


def _convex(p):
    n = len(p)
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-9:
            return False
    return True


def quad(x0, y0, x1, y1, z, mat):
    return poly([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(0, 1, 2, 3)], mat, name='tray')


def lug(outline, mat, z=0.0, ch=0.01, depth=0.014):
    """Anti-slip lug / inlay: chamfered top, thin sides."""
    return plate(outline, mat, z, ch, depth, skirt=depth > ch + 1e-5, name='lug')


def countersunk(points, r=0.043, z=0.0, mat='plate_trim', d=0.014):
    """(holes, bolts) for flush bolts: hexagonal pockets for ``plate(holes=)`` plus the heads in them."""
    holes = [(ngon(r * 1.5, 6, 17 * i), d, mat) for i, _ in enumerate(points)]
    holes = [([(x + p[0], y + p[1]) for x, y in h[0]], h[1], h[2]) for h, p in zip(holes, points)]
    V3, F = [], []
    for i, p in enumerate(points):
        i0 = len(V3)
        for x, y in ngon(r, 6, 17 * i + 30):
            V3.append((p[0] + x, p[1] + y, z - d))
        for x, y in ngon(r * 0.86, 6, 17 * i + 30):
            V3.append((p[0] + x, p[1] + y, z - 0.002))
        for k in range(6):
            j = (k + 1) % 6
            F.append((i0 + k, i0 + j, i0 + 6 + j, i0 + 6 + k))
        F.append(tuple(range(i0 + 6, i0 + 12)))
    return holes, poly(V3, F, mat, name='flush_bolts')


def extrude_x(profile, x0, x1, mat, ends=True, smooth=30.0, open_ends=()):
    """Extrude a closed (y, z) profile along X. ``open_ends`` = profile edge indices to leave out (hidden faces)."""
    a = sum(profile[i][0] * profile[(i + 1) % len(profile)][1] - profile[(i + 1) % len(profile)][0] * profile[i][1]
            for i in range(len(profile)))
    p = list(profile) if a > 0 else list(profile)[::-1]
    n = len(p)
    v = [(x0, y, z) for y, z in p] + [(x1, y, z) for y, z in p]
    f = []
    for i in range(n):
        j = (i + 1) % n
        if (i if a > 0 else n - 2 - i) % n in open_ends:
            continue
        f.append((i, i + n, j + n, j)[::-1])
    if ends:
        f.append(tuple(range(n))[::-1])
        f.append(tuple(range(n, 2 * n)))
    return poly(v, f, mat, smooth, name='profile')


def b1(size, loc, mat, bevel=0.01, **kw):
    """Box with a one-segment bevel (44 triangles)."""
    return box(size, bevel=bevel, segs=1, loc=loc, mat=mat, **kw)


def strut(p0, p1, w, h, mat, bevel=0.0, up=(0, 0, 1)):
    """Rectangular beam between two points (12 triangles without bevel, 28 with chamfered long edges)."""
    a, b = Vector(p0), Vector(p1)
    d = (b - a).normalized()
    s = d.cross(Vector(up))
    if s.length < 1e-4:
        s = d.cross(Vector((0, 1, 0)))
    s.normalize()
    u = s.cross(d).normalized()
    hw, hh, c = w / 2, h / 2, bevel
    pr = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)] if not c else \
        [(-hw + c, -hh), (hw - c, -hh), (hw, -hh + c), (hw, hh - c), (hw - c, hh), (-hw + c, hh), (-hw, hh - c), (-hw, -hh + c)]
    n = len(pr)
    v = [tuple(q + s * x + u * y) for q in (a, b) for x, y in pr]
    f = [(i, (i + 1) % n, (i + 1) % n + n, i + n)[::-1] for i in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))[::-1]]
    o = poly(v, f, mat, name='strut')
    return clean(o, recalc=True)


def clean_flats(normals=((0, 0, 1),), wear=0.65):
    """Hook into the vertex-colour bake that ``finish`` runs:
    * plate tops get one AO / dirt value per plate and no wear, so distant levels of detail cannot smear them;
    * plate rims (chamfers) get an even wear value (they are detached from the tops, the curvature bake cannot see them);
    * any other face looking along ``normals`` gets no wear; ``wear`` scales the rest, so that the seams between cells do
      not read as a bright 4 m grid from the gameplay camera."""
    import numpy as np
    from lib import pipeline
    from lib.vcolor import bake_vertex_colors as bake

    def wrapped(objs, **kw):
        bake(objs, **kw)
        for o in aslist(objs):
            me = o.data
            att = me.color_attributes['Col']
            col = np.empty(len(me.loops) * 4, dtype=np.float32)
            att.data.foreach_get('color', col)
            col = col.reshape(-1, 4)
            col[:, 1] *= wear
            kf = me.attributes.get('kit_face')
            kind = [d.value for d in kf.data] if kf else [0] * len(me.polygons)
            # islands of flat faces (union-find over shared vertices)
            up = {}

            def find(v):
                while up.setdefault(v, v) != v:
                    up[v] = up[up[v]]
                    v = up[v]
                return v
            tops = [p for p in me.polygons if kind[p.index] == 2]
            for p in tops:
                vs = list(p.vertices)
                for v in vs[1:]:
                    up[find(v)] = find(vs[0])
            isl = {}
            for p in tops:
                isl.setdefault(find(p.vertices[0]), []).extend(p.loop_indices)
            for ls in isl.values():
                if col[ls, 0].min() < 1.0 or col[ls, 2].max() > 0.0:
                    col[ls, 0] = np.percentile(col[ls, 0], 70)
                    col[ls, 2] = np.percentile(col[ls, 2], 30)
            for p in me.polygons:
                sl = slice(p.loop_start, p.loop_start + p.loop_total)
                if kind[p.index] == 1:
                    col[sl, 1] = np.maximum(col[sl, 1], 0.28 * np.clip(col[sl, 0] * 1.6 - 0.5, 0, 1))
                elif kind[p.index] == 2 or any(p.normal.dot(Vector(n)) > 0.9995 for n in normals):
                    col[sl, 1] = 0.0
            att.data.foreach_set('color', col.ravel())
            if kf:
                me.attributes.remove(kf)
            me.update()
    pipeline.bake_vertex_colors = wrapped


def slat(x0, x1, y0, y1, z, mat, ch=0.012):
    """Grate bar along X: flat top and two sloped flanks (6 triangles)."""
    return poly([(x0, y0, z - ch * 2), (x1, y0, z - ch * 2), (x0, y0 + ch, z), (x1, y0 + ch, z), (x0, y1 - ch, z), (x1, y1 - ch, z),
                 (x0, y1, z - ch * 2), (x1, y1, z - ch * 2)], [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6)], mat, name='slat')
