"""Low-poly-budget construction helpers shared by kit/blocks.py and props/shared.py.

Everything is single-segment chamfers + weighted normals: at 60-140 m the chamfer highlight is what
reads, and the tiles repeat, so a two-segment bevel is never worth its triangles here."""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403


def bx(size, loc, mat='hull_secondary', b=0.02, **kw):
    """Chamfered box centred on ``loc``; b=0 for tiny parts (12 triangles)."""
    return box(size, bevel=b, segs=1, loc=loc, mat=mat, **kw)


def cy(r, h, loc, mat='metal_dark', segs=16, b=0.015, **kw):
    return cylinder(r, h, segs=segs, bevel=b, bevel_segs=1, loc=loc, mat=mat, **kw)


def beam(p0, p1, w=0.06, h=None, mat='metal_dark', b=0.0):
    p0, p1 = V(p0), V(p1)
    d = p1 - p0
    return box((w, h or w, d.length), bevel=b, segs=1, axis=tuple(d), loc=tuple((p0 + p1) / 2), mat=mat)


def rod(p0, p1, r=0.02, mat='metal_bare', segs=6):
    return cylinder(r, segs=segs, between=(p0, p1), mat=mat)


def flange(loc, axis, r, mat='plate_trim', t=0.09, segs=12, nb=0):
    """Pipe flange pair with a seam, centred on ``loc``; ``nb`` bolt heads."""
    P = [lathe([(r - 0.02, -t / 2), (r + 0.07, -t / 2), (r + 0.07, -0.01), (r + 0.045, 0), (r + 0.07, 0.01), (r + 0.07, t / 2), (r - 0.02, t / 2)], segs, cap=False,
               loc=loc, axis=axis, mat=mat)]
    if nb:
        a = V(axis).normalized()
        P.append(bolt_circle(r + 0.04, nb, r=0.02, loc=tuple(V(loc) + a * (t / 2 - 0.002)), axis=axis))
    return P


def fins(r, R, n, pitch, loc, axis=(0, 0, 1), segs=14, mat='metal_dark', t=0.03):
    """Cooling discs as one open lathe (6 triangles per segment and fin)."""
    pr = []
    for i in range(n):
        z = (i - (n - 1) / 2) * pitch
        pr += [(r, z - t / 2), (R, z - t / 2), (R, z + t / 2), (r, z + t / 2)]
    return lathe(pr, segs, cap=False, loc=loc, axis=axis, mat=mat)


def lamp(loc, r=0.055, mat='emissive_secondary', axis=(0, 0, 1)):
    """Small beacon: dark collar + faceted lens, ~70 triangles."""
    return [cylinder(r * 1.25, r * 0.8, segs=8, loc=loc, axis=axis, mat='metal_dark'),
            lathe([(r, r * 0.3), (r, r * 1.2), (r * 0.6, r * 1.7), (0, r * 1.85)], 8, loc=loc, axis=axis, mat=mat)]


def wheel(loc, axis, r=0.22, mat='hull_accent', stem=0.18):
    """Valve hand wheel with three spokes on a stem reaching back along -axis."""
    a = V(axis).normalized()
    P = [torus(r, 0.024, segs=14, ring_segs=5, loc=loc, axis=axis, mat=mat)]
    sp = [box((2 * r, 0.03, 0.02), rot=(0, 0, k * 60), mat=mat) for k in range(3)]
    P += [xform(s, axis=axis, loc=loc) for s in sp]
    P.append(rod(tuple(V(loc) - a * stem), tuple(V(loc) + a * 0.03), 0.028))
    return P


def ladder(x, y, z0, z1, n=(0, -1, 0), w=0.36, step=0.3, standoff=0.14, mat='metal_bare'):
    """Vertical ladder whose climbing face points along the horizontal ``n``; (x, y) is on the wall."""
    n = V(n)
    side = V((-n.y, n.x, 0))
    c = V((x, y, 0)) + n * standoff
    P = []
    for s in (-1, 1):
        p = c + side * s * w / 2
        P.append(beam((p.x, p.y, z0), (p.x, p.y, z1), 0.04, 0.05, mat))
        for z in (z0 + 0.2, z1 - 0.25):
            q = p - n * (standoff + 0.02)
            P.append(beam((q.x, q.y, z), (p.x, p.y, z), 0.035, 0.035, mat))
    k = int((z1 - z0) / step)
    for i in range(1, k + 1):
        z = z0 + (z1 - z0) * i / (k + 0.6)
        a, b = c - side * w / 2, c + side * w / 2
        P.append(rod((a.x, a.y, z), (b.x, b.y, z), 0.016, mat, segs=5))
    return P


def guard_rail(points, z, h=0.5, mat='hazard', closed=False, r=0.022):
    """Handrail through plan ``points`` standing on height ``z``: posts, top rail, mid rail."""
    pts = [(p[0], p[1]) for p in points]
    P = [pipe([(x, y, z + h) for x, y in pts], r, segs=6, closed=closed, mat=mat),
         pipe([(x, y, z + h * 0.52) for x, y in pts], r * 0.75, segs=5, closed=closed, mat=mat)]
    for x, y in pts:
        P.append(rod((x, y, z - 0.02), (x, y, z + h), r, mat, segs=6))
    return P


def skid(w=3.7, d=3.3, h=0.26, deck='plate_floor', strips=True, hazard=True):
    """Transport skid every block stands on: recessed plinth, chequer deck, channel rails, corner shoes,
    a light strip in each long rail.  Top of the deck is z = h."""
    P = [bx((w - 0.24, d - 0.24, h - 0.04), (0, 0, (h - 0.04) / 2), 'metal_dark', 0),
         densify(bx((w - 0.10, d - 0.10, 0.05), (0, 0, h - 0.025), deck, 0.012), 0.9)]
    hw, hd = w / 2, d / 2
    ch = [(-0.06, 0.03), (0.06, 0.03), (0.06, 0.09), (0.02, 0.105), (0.02, h - 0.085), (0.06, h - 0.07), (0.06, h + 0.03), (-0.06, h + 0.03)]
    for s in (-1, 1):
        P.append(extrude_polygon([(s * (hd - 0.06 + y), z) for y, z in ch], w - 0.36, plane='YZ', mat='plate_trim'))
        P.append(extrude_polygon([(s * (hw - 0.06 + y), z) for y, z in ch], d - 0.36, plane='XZ', mat='plate_trim'))
        if strips:
            P.append(bx((w * 0.42, 0.02, 0.045), (0, s * (hd - 0.033), h * 0.55), 'light_strip', 0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            shoe = extrude_polygon([(0, 0), (0.42, 0), (0.42, 0.14), (0.14, 0.42), (0, 0.42)], h + 0.045, bevel=0.018, segs=1, mat='hazard' if hazard else 'metal_dark')
            xform(shoe, rot=(0, 0, {(-1, -1): 0, (1, -1): 90, (1, 1): 180, (-1, 1): 270}[(sx, sy)]), loc=(sx * hw, sy * hd, 0))
            P.append(shoe)
            P.append(bolt(0.045, 0.03, loc=(sx * (hw - 0.14), sy * (hd - 0.14), h + 0.043)))
    return P


def louvre(center, normal, w, h, n=7, depth=0.07, mat='metal_dark', back='carbon', frame=0.06):
    """Big louvre bank: frame bars, angled slats, black backing.  ~200-250 triangles."""
    P = [box((w, h, 0.012), loc=(0, 0, 0.002), mat=back)]
    for s in (-1, 1):
        P.append(box((frame, h + frame, depth), bevel=0.01, segs=1, loc=(s * w / 2, 0, depth / 2), mat='plate_trim'))
        P.append(box((w, frame, depth), loc=(0, s * h / 2, depth / 2 - 0.004), mat='plate_trim'))
    p = (h - frame) / n
    for i in range(n):
        P.append(box((w - frame, p * 1.05, 0.016), rot=(38, 0, 0), loc=(0, -h / 2 + frame / 2 + p * (i + 0.5), depth * 0.5), mat=mat))
    return xform(join(P), axis=normal, loc=center)


def fan(center, r, z, blades=7, mat='metal_bare', ring='hull_primary', h=0.24):
    """Roof fan with its shroud.  Returns (static parts, rotor parts); the rotor turns about +Z at ``center``."""
    x, y = center
    S = [lathe([(r - 0.02, z + 0.02), (r - 0.02, z + h * 0.8), (r + 0.01, z + h), (r + 0.08, z + h), (r + 0.10, z + h - 0.03), (r + 0.17, z - 0.02)], 24,
               fillet_segs=1, cap=False, loc=(x, y, 0), mat=ring),
         cylinder(r, 0.02, segs=24, loc=(x, y, z + 0.012), mat='carbon')]
    for rr in (r * 0.45, r * 0.74):
        S.append(torus(rr, 0.013, segs=20, ring_segs=3, loc=(x, y, z + h - 0.01), mat='metal_dark'))
    for k in range(6):
        a = math.radians(60 * k + 15)
        S.append(beam((x + 0.1 * math.cos(a), y + 0.1 * math.sin(a), z + h - 0.005), (x + (r + 0.03) * math.cos(a), y + (r + 0.03) * math.sin(a), z + h - 0.005),
                      0.03, 0.022, 'metal_dark'))
    S.append(cy(0.13, 0.05, (x, y, z + h), 'metal_dark', 14, 0.012))
    R = [cy(r * 0.24, 0.10, (x, y, z + 0.1), 'metal_dark', 14, 0.02)]
    for k in range(blades):
        q = r / 0.62
        b = loft([[(r * 0.2, -0.07 * q, -0.035), (r * 0.2, 0.07 * q, 0.045), (r * 0.2, 0.066 * q, 0.055), (r * 0.2, -0.074 * q, -0.025)],
                  [(r * 0.92, -0.15 * q, -0.03), (r * 0.92, 0.13 * q, 0.03), (r * 0.92, 0.128 * q, 0.04), (r * 0.92, -0.152 * q, -0.02)]], mat=mat)
        R.append(xform(b, rot=(0, 0, 360 * k / blades), loc=(x, y, z + 0.1)))
    return S, R


def tread(center, size, n, mat='grating'):
    """Open walkway slab: frame + bars."""
    x, y, z = center
    w, d = size
    P = [bx((w, 0.05, 0.07), (x, y + s * (d / 2 - 0.025), z), 'plate_trim', 0) for s in (-1, 1)]
    P += [bx((0.05, d, 0.07), (x + s * (w / 2 - 0.025), y, z), 'plate_trim', 0) for s in (-1, 1)]
    P.append(bx((w - 0.04, d - 0.04, 0.02), (x, y, z + 0.01), mat, 0))
    return P


def cabinet(loc, size, face='-Y', body='hull_primary', screen=True):
    """Control cabinet with sloped console top, screen, status lamps, door and louvres; ``loc`` = centre of its foot, faces -Y."""
    w, d, h = size
    prof = [(-d / 2, 0), (-d / 2, h * 0.62), (-d / 2 + d * 0.28, h), (d / 2, h), (d / 2, 0)]
    P = [extrude_polygon(prof, w, plane='YZ', bevel=0.022, segs=1, mat=body)]
    dy, dz = d * 0.28, h * 0.38
    ln = math.hypot(dy, dz)
    n = (0, -dz / ln, dy / ln)
    c = (0, -d / 2 + dy / 2, h * 0.62 + dz / 2)
    P.append(xform(box((w * 0.82, ln * 0.74, 0.03), bevel=0.008, segs=1, mat='metal_dark'), axis=n, loc=c))
    if screen:
        P.append(xform(box((w * 0.7, ln * 0.52, 0.01), mat='screen'), axis=n, loc=(c[0], c[1] + n[1] * 0.02, c[2] + n[2] * 0.02)))
    P.append(bx((w * 0.78, 0.02, h * 0.44), (0, -d / 2 - 0.004, h * 0.32), 'hull_secondary', 0.006))
    P.append(bx((0.03, 0.03, h * 0.16), (w * 0.26, -d / 2 - 0.025, h * 0.34), 'metal_bare', 0))
    for i in range(3):
        P.append(bx((0.07, 0.02, 0.05), (-w * 0.28 + i * 0.12, -d / 2 - 0.008, h * 0.585), 'emissive_secondary' if i == 0 else 'light_strip', 0))
    P.append(bx((w + 0.05, d * 0.66, 0.05), (0, d * 0.16, h + 0.01), 'metal_dark', 0.012))
    rot = {'-Y': 0, '+X': 90, '+Y': 180, '-X': 270}[face]
    return xform(join(P), rot=(0, 0, rot), loc=loc)


def slim(objs, remap):
    """Merge near-identical palette slots ({from: to}) - every material is one draw call per block - and,
    with KIT_PROFILE=1 in the environment, list the most expensive pieces."""
    flat = []

    def walk(o):
        if isinstance(o, (list, tuple)):
            for q in o:
                walk(q)
        elif o is not None:
            flat.append(o)
    walk(objs)
    for o in flat:
        for slot in o.material_slots:
            if slot.material and slot.material.name in remap:
                slot.material = mat(remap[slot.material.name])
    if os.environ.get('KIT_PROFILE'):
        for t, n, l in sorted(((tri_count([o]), o.name, tuple(round(c, 2) for c in (bounds([o])[0] + bounds([o])[1]) / 2)) for o in flat), reverse=True)[:22]:
            print('   tris', t, n, l)
    return flat


def check_normals(objs, rays=9000, tol=0.004):
    """The engine culls back faces, the studio render does not: shoot rays at the model from all round and list what
    shows its back first (``lathe(cap=False)`` recalculates normals and can turn open bowls inside out)."""
    import random
    from mathutils.bvhtree import BVHTree
    rng = random.Random(5)
    vs, fs, tag = [], [], []
    for o in objs:
        m = o.matrix_world
        k = len(vs)
        vs += [m @ v.co for v in o.data.vertices]
        for f in o.data.polygons:
            fs.append([i + k for i in f.vertices])
            tag.append((o.name, o.material_slots[f.material_index].material.name if o.material_slots else '-'))
    tree = BVHTree.FromPolygons(vs, fs)
    lo, hi = bounds(objs)
    c, R = (lo + hi) / 2, (hi - lo).length
    bad = {}
    for _ in range(rays):
        d = V((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1) + 0.6)).normalized()
        q = V([rng.uniform(lo[i], hi[i]) for i in range(3)])
        hit, n, idx, dist = tree.ray_cast(q + d * R, -d)
        if hit is not None and n.dot(d) < -tol and hit.z > 0.02:
            b = bad.setdefault(tag[idx], [])
            b.append(tuple(round(v, 2) for v in hit))
    total = sum(map(len, bad.values()))
    for k, v in sorted(bad.items(), key=lambda kv: -len(kv[1])):
        print(f'   BACKFACE {k[0]}/{k[1]}: {len(v)} of {rays} rays, e.g. {v[:4]}')
    if not total:
        print('   normals ok')
    return total
