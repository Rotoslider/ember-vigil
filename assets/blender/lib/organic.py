"""Organic kit - shells, spikes, limbs, crystals, rocks, blobs and branches for the Chorus
and for biome props.  Same conventions as the rest of the library: parts are returned as
mesh objects with identity transform and take ``loc, rot, axis, spin, scale, name, mat``.
Everything random takes a ``seed`` and is deterministic."""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

from .core import V, mesh_object, new_object, xform
from .materials import assign
from .ops import bevel_edges, clean, decimate, delete, displace, join, shade, solidify, subdivide, tri_count
from .prims import _done, _from_bm, ico, loft, pipe, smooth_path, sweep

__all__ = ['shell_plate', 'shell_segments', 'spike', 'claw', 'limb', 'crystal', 'crystal_cluster', 'rock', 'blob',
           'branch', 'tendril']


# --------------------------------------------------------------------------------------------
# carapace
# --------------------------------------------------------------------------------------------

def shell_plate(length=1.0, width=0.8, height=0.3, thickness=0.04, taper=0.6, ridge=0.0, flare=0.08, sharp=1.6,
                segs=(12, 10), **kw):
    """Domed carapace plate: runs along local +Y (front at -length/2), arches up +Z over
    z=0, ``width`` across X at the front, narrowing to ``width * taper`` at the back.

    ``ridge``  : extra height of a dorsal keel along the centre line (0 = smooth dome);
    ``flare``  : how much the rim kicks outwards (lip);  ``sharp`` : > 1 flattens the top and
    steepens the sides.  The plate is a closed solid ``thickness`` thick - overlap several
    for a segmented shell (see ``shell_segments``)."""
    nu, nv = segs
    rings = []
    for j in range(nv + 1):
        v = j / nv
        w = width * (1 + (taper - 1) * v) * (0.55 + 0.45 * math.sin(math.pi * (0.12 + 0.88 * v)) ** 0.6) / 1.0
        hgt = height * (0.35 + 0.65 * math.sin(math.pi * (0.1 + 0.8 * v)))
        y = (v - 0.5) * length
        ring = []
        for i in range(nu + 1):
            u = -1 + 2 * i / nu
            x = u * w / 2
            z = hgt * (1 - abs(u) ** (2 * sharp))
            z += ridge * max(0.0, 1 - abs(u) * 3.5) ** 2 * math.sin(math.pi * min(1.0, 0.1 + v))
            # rim flare: push the edge outwards and slightly up
            e = max(0.0, abs(u) - 0.8) / 0.2
            x += math.copysign(flare * width * e * e, u)
            z += flare * height * e * e * 0.6
            ring.append((x, y, z))
        rings.append(ring)
    verts = [p for ring in rings for p in ring]
    faces = []
    m = nu + 1
    for j in range(nv):
        for i in range(nu):
            a = j * m + i
            faces.append((a, a + 1, a + m + 1, a + m))
    o = mesh_object('shell', verts, faces)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o['_smooth'] = 50.0
    solidify(o, thickness, offset=-1.0)
    kw.setdefault('mat', 'chitin_dark')
    kw.setdefault('name', 'shell')
    return _done(o, kw)


def shell_segments(count=4, length=0.6, width=0.7, height=0.25, overlap=0.35, shrink=0.85, droop=8.0, **plate_kw):
    """A run of overlapping shell plates along +Y, each ``shrink`` times the previous and
    pitched ``droop`` degrees further down - abdomens, tails, armoured backs.

    Returns a list of (object, joint) where ``joint`` is the world point at the plate's
    front where it hinges on the previous one - pass it to ``part(..., origin=joint)``."""
    out = []
    pos = Vector((0, 0, 0))
    ang = 0.0
    L, W, H = length, width, height
    for k in range(count):
        o = shell_plate(L, W, H, **dict(plate_kw))
        xform(o, loc=(0, L / 2, 0))                       # hinge at the front edge
        xform(o, rot=(-ang, 0, 0), loc=pos)
        joint = pos.copy()
        out.append((o, joint))
        step = Vector((0, L * (1 - overlap), 0))
        step.rotate(Matrix.Rotation(math.radians(-ang), 3, 'X'))
        pos = pos + step
        ang += droop
        L, W, H = L * shrink, W * shrink, H * shrink
    return out


# --------------------------------------------------------------------------------------------
# spikes, claws, limbs, tendrils
# --------------------------------------------------------------------------------------------

def spike(length=0.4, r=0.05, bend=0.0, flat=1.0, power=1.2, segs=8, rings=7, **kw):
    """Tapered spike along +Z from z=0, curving towards +Y by ``bend`` degrees over its
    length.  ``flat`` < 1 squashes it in X into a blade; ``power`` shapes the taper
    (1 = cone, > 1 = needle-like tip, < 1 = thorn)."""
    pts = []
    for i in range(rings + 1):
        t = i / rings
        a = math.radians(bend) * t
        if abs(bend) > 1e-3:
            R = length / math.radians(bend)
            pts.append((0.0, R * (1 - math.cos(a)), R * math.sin(a)))
        else:
            pts.append((0.0, 0.0, length * t))
    o = pipe(pts, lambda t: r * max(1 - t, 0.0) ** power, segs=segs, smooth=60.0)
    if flat != 1.0:
        xform(o, scale=(flat, 1.0, 1.0))
    kw.setdefault('mat', 'chitin_light')
    kw.setdefault('name', 'spike')
    return _done(o, kw)


def claw(length=0.5, r=0.07, bend=70.0, flat=0.6, **kw):
    """Hooked, blade-flattened claw / mandible / talon (a bent ``spike``)."""
    kw.setdefault('name', 'claw')
    return spike(length, r, bend=bend, flat=flat, power=0.9, segs=8, rings=10, **kw)


def limb(p0, p1, r0=0.08, r1=0.05, bulge=0.25, flat=0.8, knuckle=0.3, segs=10, rings=8, **kw):
    """Rigid leg / arm segment running from world joint ``p0`` to joint ``p1`` (exactly what
    the enemy spec wants: geometry along the line pivot -> child pivot).

    ``r0`` / ``r1`` : radius at each end;  ``bulge`` : muscle swell in the first third;
    ``knuckle`` : extra ball swelling at both joints;  ``flat`` < 1 squashes it sideways
    into a blade-like oval (insect legs are taller than wide)."""
    a, b = V(p0), V(p1)
    L = (b - a).length

    def rad(t):
        base = r0 + (r1 - r0) * t
        swell = 1 + bulge * math.exp(-((t - 0.3) / 0.22) ** 2)
        kn = 1 + knuckle * (math.exp(-(t / 0.08) ** 2) + math.exp(-((1 - t) / 0.08) ** 2))
        cap = min(1.0, math.sin(math.pi * min(t, 1 - t) / 0.12) if min(t, 1 - t) < 0.06 else 1.0)
        return base * swell * kn * max(cap, 0.0)
    ts = [0.0, 0.03, 0.08] + [i / rings for i in range(1, rings)] + [0.92, 0.97, 1.0]
    ts = sorted(set(round(t, 4) for t in ts))
    pts = [a.lerp(b, t) for t in ts]
    unit = [(math.cos(2 * math.pi * k / segs) * flat, math.sin(2 * math.pi * k / segs)) for k in range(segs)]
    radii = [rad(t) for t in ts]
    radii[0] = radii[-1] = 0.0
    from .prims import _sweep_mesh
    up = (0, 0, 1) if abs((b - a).normalized().z) < 0.95 else (0, 1, 0)
    o = _sweep_mesh(np.array([tuple(p) for p in pts]), lambda i, t: [(u * radii[i], v * radii[i]) for (u, v) in unit],
                    caps=True, up=up, name='limb')
    o['_smooth'] = 180.0
    kw.setdefault('mat', 'chitin_dark')
    kw.setdefault('name', 'limb')
    return _done(o, kw)


def tendril(points, r=0.04, tip=0.0, segs=8, samples=6, **kw):
    """Smooth tapering tentacle / root / vine through world ``points`` (radius ``r`` at the
    start to ``tip`` at the end)."""
    o = pipe(points, lambda t: r + (tip - r) * t ** 0.8, segs=segs, curve=True, samples=samples, smooth=180.0)
    kw.setdefault('mat', 'flesh')
    kw.setdefault('name', 'tendril')
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# crystals
# --------------------------------------------------------------------------------------------

def crystal(r=0.12, h=0.6, sides=6, tip=0.3, taper=0.8, irregular=0.15, bevel=0.0, seed=0, **kw):
    """Faceted crystal prism along +Z from z=0 with a pointed, slightly off-centre tip.
    ``tip`` = fraction of the height taken by the point, ``taper`` = shoulder radius /
    base radius, ``irregular`` = random variation of the facets.  ``bevel`` (e.g. 0.006)
    adds a thin edge highlight that also catches the baked edge-wear channel."""
    rnd = random.Random(seed * 7919 + 13)
    bm = bmesh.new()
    ang = [2 * math.pi * (i + rnd.uniform(-irregular, irregular) * 0.6) / sides for i in range(sides)]
    rad = [r * (1 + rnd.uniform(-irregular, irregular)) for _ in range(sides)]
    base = [bm.verts.new((rad[i] * math.cos(ang[i]), rad[i] * math.sin(ang[i]), 0.0)) for i in range(sides)]
    zs = h * (1 - tip)
    sh = [bm.verts.new((rad[i] * taper * math.cos(ang[i]), rad[i] * taper * math.sin(ang[i]),
                        zs * (1 + rnd.uniform(-irregular, irregular) * 0.25))) for i in range(sides)]
    apex = bm.verts.new((r * rnd.uniform(-irregular, irregular), r * rnd.uniform(-irregular, irregular), h))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((base[i], base[j], sh[j], sh[i]))
        bm.faces.new((sh[i], sh[j], apex))
    bm.faces.new(base[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = _from_bm(bm, 'crystal')
    o['_smooth'] = 12.0
    if bevel > 0:
        bevel_edges(o, bevel, 1, 12.0)
    kw.setdefault('mat', 'crystal')
    kw.setdefault('name', 'crystal')
    return _done(o, kw)


def crystal_cluster(count=7, r=0.1, h=0.6, spread=0.22, lean=32.0, seed=0, core=True, bevel=0.0, **kw):
    """Cluster of crystals growing out of the origin along +Z: one dominant shard with
    smaller ones leaning outwards up to ``lean`` degrees.  ``core=True`` adds a few thin
    bright ``crystal_core`` shards in the middle.  Deterministic per ``seed``."""
    rnd = random.Random(seed * 104729 + 7)
    parts = []
    for k in range(count):
        if k == 0:
            s, ang, dist, tilt = 1.0, 0.0, 0.0, rnd.uniform(0, lean * 0.15)
        else:
            s = rnd.uniform(0.35, 0.75)
            ang = 2 * math.pi * (k + rnd.uniform(-0.3, 0.3)) / max(count - 1, 1)
            dist = spread * rnd.uniform(0.55, 1.0)
            tilt = lean * rnd.uniform(0.45, 1.0)
        c = crystal(r * s * rnd.uniform(0.85, 1.15), h * s * rnd.uniform(0.8, 1.2), sides=rnd.choice((5, 6, 6, 7)),
                    tip=rnd.uniform(0.22, 0.4), taper=rnd.uniform(0.7, 0.9), seed=seed * 31 + k, bevel=bevel)
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        axis = (Vector((0, 0, 1)) * math.cos(math.radians(tilt)) + d * math.sin(math.radians(tilt)))
        xform(c, spin=rnd.uniform(0, 360))
        xform(c, axis=axis, loc=d * dist - Vector((0, 0, r * 0.3)))
        parts.append(c)
    o = join(parts)
    assign(o, kw.pop('mat', 'crystal'))
    if core:
        cores = []
        for k in range(3):
            c = crystal(r * 0.28, h * rnd.uniform(0.5, 0.8), sides=5, tip=0.3, seed=seed * 17 + k + 100)
            ang = 2 * math.pi * k / 3 + rnd.uniform(0, 1)
            d = Vector((math.cos(ang), math.sin(ang), 0.0))
            xform(c, axis=Vector((0, 0, 1)) + d * 0.25, loc=d * r * 0.9)
            cores.append(c)
        cj = join(cores)
        assign(cj, 'crystal_core')
        o = join([o, cj])
    kw.setdefault('name', 'crystal_cluster')
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# rocks and blobs
# --------------------------------------------------------------------------------------------

def rock(size=(1.0, 0.8, 0.6), seed=0, detail=3, roughness=0.3, cuts=5, flat_bottom=True, tris=700, smooth_angle=38.0,
         **kw):
    """Noise-displaced, chisel-cut rock centred on ``loc`` in XY and sitting on z=0.

    ``size``  : overall (x, y, z);  ``roughness`` : displacement as a fraction of size;
    ``cuts``  : number of random planar cuts (flat fracture facets - what makes it read as
    rock instead of a potato);  ``tris`` : decimation budget;  ``smooth_angle`` : lower =
    more faceted."""
    rnd = random.Random(seed * 2654435761 % (2 ** 31))
    sx, sy, sz = size
    o = ico(0.5, subdiv=detail)
    xform(o, scale=(sx, sy, sz * (2.0 if flat_bottom else 1.0)))
    s = (sx + sy + sz) / 3
    displace(o, strength=s * roughness, scale=s * 0.9, seed=seed, octaves=3)
    displace(o, strength=s * roughness * 0.25, scale=s * 0.22, seed=seed + 11, octaves=2)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for _ in range(cuts):
        n = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.2, 1))).normalized()
        d = rnd.uniform(0.3, 0.46)
        co = Vector((n.x * sx * d, n.y * sy * d, n.z * sz * d * (2.0 if flat_bottom else 1.0)))
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=n, clear_outer=True)
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges)
    if flat_bottom:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, 0), plane_no=(0, 0, -1), clear_outer=True)
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o['_smooth'] = smooth_angle
    if tris:
        decimate(o, tris=tris)
    shade(o, smooth_angle)
    kw.setdefault('mat', 'rock')
    kw.setdefault('name', 'rock')
    return _done(o, kw)


def blob(balls, resolution=0.06, tris=None, relax=1, **kw):
    """Fuse spheres into one smooth organic skin (metaballs -> mesh): thoraxes, egg sacs,
    swollen joints, fungal caps.  ``balls`` = list of (x, y, z, radius) or
    (x, y, z, radius, (sx, sy, sz)) for ellipsoids.  ``resolution`` = voxel size in metres
    (smaller = finer); ``tris`` decimates to a budget."""
    mb = bpy.data.metaballs.new('_blob')
    mb.resolution = resolution
    mb.render_resolution = resolution
    mb.threshold = 0.6
    for bdef in balls:
        e = mb.elements.new(type='ELLIPSOID' if len(bdef) > 4 else 'BALL')
        e.co = bdef[:3]
        e.radius = bdef[3] * 1.35       # metaball iso-surface sits inside the nominal radius
        if len(bdef) > 4:
            e.size_x, e.size_y, e.size_z = bdef[4]
    tmp = new_object('_blob', mb)
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.metaballs.remove(mb)
    o = new_object('blob', me)
    clean(o, resolution * 0.05)
    o['_smooth'] = 180.0
    if relax:
        from .ops import smooth
        smooth(o, relax, 0.5)
    if tris:
        decimate(o, tris=tris)
    shade(o, 180.0)
    kw.setdefault('mat', 'flesh')
    kw.setdefault('name', 'blob')
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# branching
# --------------------------------------------------------------------------------------------

def branch(start=(0, 0, 0), direction=(0, 0, 1), length=1.5, r=0.1, depth=3, splits=2, spread=38.0, shrink=0.68,
           wobble=0.25, gravity=0.0, seed=0, segs=7, **kw):
    """Recursive branching structure (trees, coral, antlers, vein networks, roots).

    Grows from ``start`` along ``direction``; every level splits into ``splits`` children
    ``spread`` degrees off-axis, each ``shrink`` times shorter / thinner.  ``wobble`` bends
    the limbs, ``gravity`` > 0 pulls tips up (trees), < 0 lets them droop.

    Returns ``(object, tips)`` where tips is a list of (position Vector, direction Vector,
    radius) at the ends of the last level - hang foliage, caps or crystals there."""
    rnd = random.Random(seed * 48271 + 3)
    parts, tips = [], []

    def grow(p, d, L, rad, level):
        d = d.normalized()
        # a wobbly 4-point path
        side = d.orthogonal().normalized()
        side.rotate(Matrix.Rotation(rnd.uniform(0, 2 * math.pi), 3, d))
        pts = [p.copy()]
        cur = p.copy()
        dd = d.copy()
        for k in range(3):
            bendv = side * rnd.uniform(-wobble, wobble) + Vector((0, 0, gravity * 0.5))
            dd = (dd + bendv * 0.5).normalized()
            cur = cur + dd * (L / 3)
            pts.append(cur.copy())
        r_end = rad * shrink
        parts.append(pipe(pts, [rad, rad * 0.9, (rad + r_end) / 2, r_end], segs=max(4, segs - level), curve=True, samples=3,
                          caps=(level == depth), smooth=180.0))
        if level >= depth:
            tips.append((cur.copy(), dd.copy(), r_end))
            return
        n = splits if level > 0 or splits > 1 else 2
        base_ang = rnd.uniform(0, 2 * math.pi)
        for k in range(n):
            a = base_ang + 2 * math.pi * k / n + rnd.uniform(-0.4, 0.4)
            perp = dd.orthogonal().normalized()
            perp.rotate(Matrix.Rotation(a, 3, dd))
            tilt = math.radians(spread * rnd.uniform(0.7, 1.2))
            nd = (dd * math.cos(tilt) + perp * math.sin(tilt)).normalized()
            grow(cur, nd, L * shrink * rnd.uniform(0.85, 1.1), r_end, level + 1)
    grow(V(start), V(direction), length, r, 0)
    o = join(parts)
    o['_smooth'] = 180.0
    kw.setdefault('mat', 'bark')
    kw.setdefault('name', 'branch')
    return _done(o, kw), tips
