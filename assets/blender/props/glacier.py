"""Glacier props -> public/models/prop_glacier_*.glb
Ice spires (faceted shards frozen together), snow-capped rocks, a frozen antenna wreck, an 8 m ice arch."""
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _props_wild_a_kit import *


def shard(base, tip, r, seed, sides=6, flat=0.72, waist=0.0, bevel=0.022, shoulders=3, mat='ice', rime=0.0):
    """One ice blade: hull of irregular polygon rings between two points, split by shoulder fractures, thin bevels
    that catch the light.  ``flat`` squashes the section into a blade."""
    rnd = random.Random(seed * 613 + 17)
    b, t = Vector(base), Vector(tip)
    d = t - b
    L = d.length
    R3 = orient(axis=d, spin=0).to_3x3() @ Matrix.Rotation(rnd.uniform(0, TAU), 3, 'Z')
    bm = bmesh.new()
    angs = [TAU * (k + rnd.uniform(-0.28, 0.28)) / sides for k in range(sides)]
    rad = [rnd.uniform(0.8, 1.12) for _ in angs]
    prof = [(0.0, 1.0), (rnd.uniform(0.22, 0.34), 0.95 + waist), (rnd.uniform(0.5, 0.6), 0.72), (rnd.uniform(0.76, 0.84), 0.4)][:shoulders + 1]
    for z, q in prof:
        for a, w in zip(angs, rad):
            zz = z * L + rnd.uniform(-0.05, 0.05) * L * (z > 0)
            k = q * w * r * rnd.uniform(0.93, 1.05)
            bm.verts.new(b + R3 @ Vector((math.cos(a) * k, math.sin(a) * k * flat, zz)))
    e = r * 0.1                                         # chisel edge, not a needle
    for s in (-1, 1):
        bm.verts.new(b + R3 @ Vector((s * e, rnd.uniform(-1, 1) * e, L * (1.0 - 0.03 * (s > 0)))))
    bmesh.ops.convex_hull(bm, input=bm.verts[:])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(7), verts=bm.verts[:], edges=bm.edges[:])
    o = from_bm(bm, 'shard', 18, mat)
    # fracture steps: slice a corner off
    if L > 1.6:
        for i in range(2):
            a = rnd.uniform(0, TAU)
            n = R3 @ Vector((math.cos(a), math.sin(a) * 1.0, rnd.uniform(0.25, 0.7))).normalized()
            p = b + R3 @ Vector((math.cos(a) * r * 0.62, math.sin(a) * r * 0.62 * flat, L * rnd.uniform(0.3, 0.68)))
            bm = bmesh.new()
            bm.from_mesh(o.data)
            res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=p, plane_no=n, clear_outer=True)
            ed = [x for x in res['geom_cut'] if isinstance(x, bmesh.types.BMEdge)]
            if ed:
                bmesh.ops.holes_fill(bm, edges=ed)
            hi = max((v.co - b).dot(d.normalized()) for v in bm.verts) if bm.verts else 0
            if hi > L * 0.93:                           # keep the tip
                bm.to_mesh(o.data)
            bm.free()
    if bevel:
        bevel_edges(o, bevel, 1, 16)
    o['_smooth'] = 16.0
    shade(o, 16)
    assign(o, mat)
    if rime:                                            # wind-packed snow rides the chiselled ridges
        o.data.materials.append(mat_of('snow'))
        for f in o.data.polygons:
            ln = max((o.data.vertices[a].co - o.data.vertices[c].co).length for a, c in f.edge_keys)
            if f.area / max(ln, 1e-6) < bevel * 1.9 and (f.center - b).dot(d) / (L * L) > rime:
                f.material_index = 1
    return o


def drift(rx, ry, h, seed, tris=420, z0=-0.16):
    """Wind-packed snow apron at the foot of something."""
    n = 26
    verts, faces = [], []
    for j in range(n + 1):
        for i in range(n + 1):
            u, v = 2 * i / n - 1, 2 * j / n - 1
            # square -> disc
            x, y = u * math.sqrt(1 - v * v / 2), v * math.sqrt(1 - u * u / 2)
            rr = math.hypot(x, y)
            w = 1 + 0.22 * fbm((x * 1.2, y * 1.2, seed), 1.0, seed, 2)
            px, py = x * rx * w, y * ry * w
            hh = h * (1 - rr ** 1.6) * (1 + 0.55 * fbm((px, py, seed), 1.5, seed, 3)) + 0.05 * math.sin(px * 3.1 + py * 5.0 + 2 * fbm((px, py, 1), 1.5, seed, 2)) * (1 - rr)
            verts.append((px, py, hh + z0 * sstep(0.72, 1.0, rr)))
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append((a, a + 1, a + n + 2, a + n + 1))
    o = mesh_object('drift', verts, faces)
    o['_smooth'] = 180.0
    shade(o, 180)
    decimate(o, tris=tris)
    assign(o, 'snow')
    return o


def icicle(p, L, r, seed=0):
    p = Vector(p)
    return pipe([p + Vector((0, 0, 0.08)), p - Vector((0, 0, L * 0.3)), p - Vector((0.02, 0.01, L * 0.7)), p - Vector((0, 0, L))], [r, r * 0.72, r * 0.3, 0.004],
                segs=6, smooth=40, mat='ice')


SPIRES = {
    # base, tip, radius ... first entry is the hero blade
    'a': dict(seed=3, drift=(2.0, 1.7, 0.3), stubs=((-1.15, -.75, 1.7, .6), (1.05, .75, 2.4, .62), (.6, -1.0, 1.2, .5)), sh=[
        ((0, 0, -.3), (.35, -.2, 8.2), 1.02, 7), ((.55, .3, -.3), (1.25, .55, 5.4), .72, 6), ((-.6, .2, -.3), (-.75, .35, 4.6), .7, 6),
        ((.05, -.7, -.3), (.05, -1.35, 3.6), .6, 6), ((-.55, -.5, -.3), (-1.3, -1.15, 2.7), .46, 5), ((1.0, -.35, -.3), (1.95, -.8, 2.3), .42, 5),
        ((-.2, .9, -.3), (-.25, 1.7, 2.6), .48, 6), ((.85, .9, -.3), (1.6, 1.65, 1.6), .32, 5), ((-1.2, .1, -.3), (-2.0, .15, 1.4), .3, 5),
        ((.7, -1.0, -.3), (1.05, -1.6, 1.25), .27, 5)]),
    'b': dict(seed=8, drift=(2.2, 1.6, 0.28), stubs=((-.95, .75, 1.7, .55), (.95, -.75, 2.1, .6), (-.85, -.8, 1.1, .5)), sh=[
        ((-.45, 0, -.3), (-1.25, .1, 5.9), .85, 6), ((.45, .1, -.3), (1.05, -.1, 5.1), .8, 7), ((0, .45, -.3), (.05, .85, 4.1), .72, 6),
        ((0, -.55, -.3), (-.15, -1.1, 3.1), .62, 6), ((1.15, .3, -.3), (2.2, .65, 2.7), .46, 5), ((-1.2, -.2, -.3), (-2.35, -.45, 2.4), .45, 5),
        ((.75, -.75, -.3), (1.35, -1.5, 1.7), .36, 5), ((-.8, .8, -.3), (-1.35, 1.5, 1.7), .36, 5), ((.6, 1.0, -.3), (.95, 1.75, 1.2), .28, 5)]),
    'c': dict(seed=15, drift=(1.6, 1.4, 0.25), stubs=((.75, .75, 1.3, .5), (-.8, -.45, .95, .45)), sh=[
        ((0, 0, -.3), (-.55, .3, 3.7), .7, 6), ((.5, -.2, -.3), (1.15, -.5, 2.7), .52, 6), ((-.35, -.5, -.3), (-.85, -1.2, 2.2), .46, 6),
        ((.2, .6, -.3), (.5, 1.35, 2.0), .42, 5), ((-.7, .35, -.3), (-1.55, .8, 1.5), .34, 5), ((.95, .4, -.3), (1.75, .75, 1.2), .28, 5),
        ((.3, -.9, -.3), (.5, -1.6, 1.0), .25, 5)]),
}


def spire(name, v):
    c = SPIRES[v]
    sd = c['seed']
    r = root(name)
    rnd0 = random.Random(sd + 1)
    S = [shard(b, t, rr * 1.15, sd * 20 + i, sides=n, bevel=0.065 if rr > 0.5 else 0.038, rime=rnd0.uniform(0.12, 0.4)) for i, (b, t, rr, n) in enumerate(c['sh'])]
    # flutes welded to the hero blades
    rnd = random.Random(sd)
    for i, (b, t, rr, n) in enumerate(c['sh'][:3]):
        for k in range((6, 4, 3)[i]):
            a = TAU * (k + rnd.uniform(-0.3, 0.3)) / (6, 4, 3)[i]
            off = Vector((math.cos(a), math.sin(a), 0)) * rr * 0.6
            f = rnd.uniform(0.3, 0.86)
            S.append(shard(Vector(b) + off, Vector(b).lerp(Vector(t), f) + off * 0.75, rr * rnd.uniform(0.36, 0.6), sd * 40 + i * 5 + k, sides=5, bevel=0.026, rime=0.3))
    snowcaps = []
    for i, (x, y, h, rr) in enumerate(c['stubs']):       # snapped-off blades wearing a pillow of snow
        b, t = Vector((x, y, -0.3)), Vector((x * 1.35, y * 1.35, h * 1.5))
        q = shard(b, t, rr, sd * 60 + i, sides=6, flat=0.9)
        nn = Vector((x * 0.25, y * 0.25, 1)).normalized()
        at = b.lerp(t, 0.66)
        bm = bmesh.new()
        bm.from_mesh(q.data)
        res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=at, plane_no=nn, clear_outer=True)
        ed = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        rim = [e.verts[0].co.copy() for e in ed]
        bmesh.ops.holes_fill(bm, edges=ed)
        bm.to_mesh(q.data)
        bm.free()
        shade(q, 16)
        S.append(q)
        cc = sum(rim, Vector()) / max(1, len(rim))
        w = max((p - cc).length for p in rim) * 0.86
        o = ico(1.0, 2)
        displace(o, 0.22, 0.9, sd + i, 2)
        xform(o, scale=(w, w * 0.8, 0.07 + w * 0.22))
        o['_smooth'] = 180.0
        assign(shade(o, 180), 'snow')
        snowcaps.append(xform(o, axis=tuple(nn), loc=tuple(cc)))
    for q in S:                                          # hoar frost: heavier towards the tips, some blades stay clear
        hi = max(v.co.z for v in q.data.vertices)
        amt = rnd.uniform(0.6, 1.3)
        paint(q, dirt=lambda c, hi=hi, amt=amt: min(1.0, amt * (0.25 + sstep(0.35, 1.0, c.z / hi) * 1.1 + 0.35 * fbm(c, 0.9, sd, 2))))
    ice = join(S)
    P = [snowcaps, ice, drift(*c['drift'], sd), pebbles(6, c['drift'][1] * 0.75, c['drift'][0] * 1.05, (0.14, 0.42), sd, 'ice', z=0.02)]
    part('spire', P, parent=r)
    return r


ROCKS = {
    'a': dict(ch=[((0, 0, .55), (2.2, 1.7, 1.8), (6, -6, 20)), ((.95, .3, .3), (1.3, 1.3, 1.1), (0, -12, 50)), ((-.75, -.55, .2), (1.3, 1.0, .9), (12, 0, 10))],
              seed=5, tris=1000, snow=850),
    'b': dict(ch=[((0, 0, .3), (3.1, 1.9, 1.1), (3, 8, -14)), ((-.6, .4, .75), (1.7, 1.3, .8), (0, 6, 25)), ((1.2, -.45, .1), (1.2, 1.1, .8), (0, 0, 60))],
              seed=11, tris=1000, snow=900),
    'c': dict(ch=[((0, 0, .9), (1.3, 1.1, 2.6), (-6, 9, 30)), ((-.6, .3, .5), (1.1, 1.0, 1.7), (8, -10, 10)), ((.6, -.35, .25), (1.2, 1.0, 1.1), (0, 8, 0)),
                  ((.1, .85, .1), (.9, .7, .6), (0, 0, 25))], seed=19, tris=1100, snow=750),
}


def snow_rock(name, v):
    c = ROCKS[v]
    sd = c['seed']
    r = root(name)
    o = fuse([chunk(p, s, sd * 10 + i, points=14, rot=q, boxy=0.65) for i, (p, s, q) in enumerate(c['ch'])], 0.05)
    erode(o, 0.045, 1.1, sd, strata=0.06, strata_h=0.34, dip=(-0.22, 0.12))
    erode(o, 0.012, 0.25, sd + 1)
    floor_cut(o, -0.25)
    snow = cover(o, 'snow', thick=0.19, start=0.34, full=0.62, patch=0.14, patch_scale=1.2, seed=sd, tris=c['snow'], zmin=0.0, relax=14, lump=0.3, lump_scale=0.8,
                 sink=0.06)
    reduce(o, c['tris'], 32, 'rock_dark')
    P = [o, snow, pebbles(4, 1.3, 1.75, (0.16, 0.36), sd, 'rock_dark', z=0.02)]
    part('boulder', P, parent=r)
    return r


# --------------------------------------------------------------------------------------------

def lattice(p0, p1, w0, w1, bays, roll=0.0, leg=0.045, brace=0.024, skip=()):
    """Square lattice mast segment between two points (X-braced)."""
    a, b = Vector(p0), Vector(p1)
    d, s, t = frame(b - a)
    cr, sr = math.cos(math.radians(roll)), math.sin(math.radians(roll))
    s, t = s * cr + t * sr, t * cr - s * sr
    out = []

    def node(i, k):
        f = i / bays
        w = (w0 + (w1 - w0) * f) / 2
        sx, sy = ((1, 1), (-1, 1), (-1, -1), (1, -1))[k % 4]
        return a.lerp(b, f) + s * sx * w + t * sy * w
    for k in range(4):
        out.append(pipe([node(0, k), node(bays, k)], leg, segs=8, smooth=50, mat='metal_dark'))
    for i in range(bays + 1):
        for k in range(4):
            out.append(pipe([node(i, k), node(i, k + 1)], brace, segs=5, smooth=50, mat='metal_bare'))
    for i in range(bays):
        for k in range(4):
            if (i, k) in skip:
                continue
            q = (node(i, k), node(i + 1, k + 1)) if (i + k) % 2 else (node(i, k + 1), node(i + 1, k))
            out.append(pipe(q, brace, segs=5, smooth=50, mat='metal_bare'))
        if i % 2 == 0:                                  # gusset plates + bolts on alternate bays
            for k in range(4):
                p = node(i, k)
                out.append(box((0.13, 0.13, 0.16), bevel=0.012, segs=1, loc=tuple(p), axis=tuple(d), mat='metal_dark'))
    return out


def wreck(name):
    """Survey relay that came down in a storm: snapped lattice mast, buried dish, dead equipment cabinet, all iced over."""
    r = root(name)
    P = []
    # stump, still bolted to its footing
    P.append(tapered_box((1.7, 1.7, 0.55), top=(0.86, 0.86), bevel=0.04, loc=(-2.7, 0.2, 0.1), rot=(3, -4, 12), mat='concrete'))
    P += lattice((-2.7, 0.2, 0.35), (-2.5, 0.12, 2.5), 0.86, 0.78, 3, roll=12)
    for k, (dx, dy, L) in enumerate(((.38, .3, .55), (-.36, .34, .3), (-.3, -.38, .7), (.4, -.34, .4))):       # torn legs
        b = Vector((-2.5 + dx, 0.12 + dy, 2.46))
        P.append(pipe([b, b + Vector((0.05, 0, L * 0.5)), b + Vector((0.3 + 0.1 * k, 0.06, L))], [0.045, 0.04, 0.02], segs=7, smooth=50, mat='metal_heat'))
    # fallen mast: hangs from the break, tip buried
    A, B = Vector((-2.05, -0.1, 2.35)), Vector((3.9, -1.35, 0.12))
    P += lattice(A, B, 0.78, 0.5, 9, roll=20, skip=((3, 1), (4, 0), (6, 2)))
    d = (B - A).normalized()
    for f, L in ((0.42, 0.75), (0.68, 0.6)):            # platform collars with paint
        c = A.lerp(B, f)
        P.append(box((L + 0.12, L + 0.12, 0.1), bevel=0.02, segs=1, loc=tuple(c), axis=tuple(d), spin=20, mat='hull_accent'))
    # climbing ladder / cable tray
    d3, s3, t3 = frame(d)
    for sg in (-1, 1):
        P.append(pipe([A.lerp(B, 0.03) + t3 * 0.44 + s3 * 0.14 * sg, A.lerp(B, 0.93) + t3 * 0.3 + s3 * 0.12 * sg], 0.018, segs=5, mat='metal_bare'))
    for i in range(17):
        c = A.lerp(B, 0.05 + 0.87 * i / 16) + t3 * (0.44 - 0.14 * (0.05 + 0.87 * i / 16))
        P.append(pipe([c - s3 * 0.13, c + s3 * 0.13], 0.012, segs=4, mat='metal_bare'))
    # dish, half buried, face up towards the camera
    prof = [(0.0, 0.0, 0), (0.45, 0.05, 0), (0.9, 0.2, 0), (1.3, 0.43, 0), (1.52, 0.6, 0.0), (1.57, 0.62, 0), (1.56, 0.56, 0), (1.3, 0.37, 0), (0.9, 0.14, 0), (0.4, -0.02, 0),
            (0.3, -0.14, 0), (0.0, -0.14, 0)]
    dax, dl = (0.42, -0.5, 0.95), (1.15, 1.45, 0.42)
    dish = lathe([(a, b) for a, b, _ in prof], 40, mat='hull_primary', smooth=40)
    keep = []
    for f in dish.data.polygons:                        # a torn bite out of the rim
        a = math.degrees(math.atan2(f.center.y, f.center.x)) % 360
        rr = math.hypot(f.center.x, f.center.y)
        keep.append(not (200 < a < 236 and rr > 1.0) and not (208 < a < 226 and rr > 0.7))
    bm = bmesh.new()
    bm.from_mesh(dish.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i, k in enumerate(keep) if not k], context='FACES')
    bm.to_mesh(dish.data)
    bm.free()
    parts = [dish]
    for k in range(12):                                 # back ribs
        a = TAU * k / 12
        if 195 < math.degrees(a) < 240:
            continue
        parts.append(pipe([(math.cos(a) * q, math.sin(a) * q, z - 0.055) for q, z in ((0.3, -0.03), (0.9, 0.15), (1.3, 0.38), (1.53, 0.57))], 0.028, segs=5, mat='metal_dark'))
    parts.append(cylinder(0.3, 0.26, 20, bevel=0.02, loc=(0, 0, -0.22), mat='metal_dark'))
    for a in (30, 150, 270):                            # feed tripod (one leg bent)
        x, y = math.cos(math.radians(a)), math.sin(math.radians(a))
        bend = 0.18 if a == 270 else 0.0
        parts.append(pipe([(x * 1.2, y * 1.2, 0.37), (x * 0.65, y * 0.65 - bend, 0.85), (x * 0.1, y * 0.1, 1.28)], 0.024, segs=6, mat='metal_bare'))
    parts += [cylinder(0.13, 0.3, 16, bevel=0.015, loc=(0, 0, 1.32), mat='hull_secondary'), cone(0.07, 0.16, 0.16, 16, loc=(0, 0, 1.12), mat='metal_heat'),
              ring_fins(0.12, 0.17, 4, 0.05, segs=16, loc=(0, 0, 1.36), mat='metal_dark')]
    for q in parts:
        xform(q, axis=dax, loc=dl)
    P += parts
    # equipment cabinet knocked over, door open, one light still alive
    cb = [box((1.0, 0.62, 1.35), bevel=0.03, loc=(0, 0, 0.68), mat='hull_secondary')]
    core = box((1.0, 0.62, 1.35), loc=(0, 0, 0.68))
    cb.append(face_plates(core, inset=0.06, thickness=0.03, chamfer=0.01, cut=0.06, min_area=0.3, mat='hull_primary'))
    delete(core)
    cb.append(vent((0.5, 0.28), 5, loc=(0.0, -0.35, 1.0), axis=(0, -1, 0)))
    cb.append(strip_light(0.34, 0.05, lens_mat='emissive_secondary', loc=(0, -0.345, 0.62), axis=(0, -1, 0)))
    cb.append(box((0.62, 0.02, 0.1), loc=(0, -0.342, 0.36), mat='hazard'))
    cb.append(box((0.5, 0.36, 0.1), bevel=0.015, segs=1, loc=(0, 0, 1.42), mat='metal_dark'))
    cb.append(bolt_row((-0.42, -0.345, 0.12), (0.42, -0.345, 0.12), 5, r=0.018, normal=(0, -1, 0)))
    for q in cb:
        if q:
            xform(q, rot=(-24, 11, 28), loc=(-0.95, 1.75, 0.05))
    P += cb
    # cables torn loose
    P.append(pipe([(-2.3, 0.5, 2.2), (-2.0, 1.0, 1.1), (-1.7, 1.5, 0.3), (-1.2, 1.7, 0.3), (-0.95, 1.8, 0.7)], 0.035, segs=7, curve=True, samples=5, smooth=180, mat='rubber'))
    P.append(pipe([(-0.7, 2.0, 0.35), (-0.1, 2.3, 0.05), (0.6, 2.1, 0.12), (1.0, 1.7, 0.4)], 0.035, segs=7, curve=True, samples=5, smooth=180, mat='rubber'))
    P.append(pipe([A.lerp(B, 0.3) - Vector((0, 0, .3)), A.lerp(B, 0.36) - Vector((0, 0, .8)), A.lerp(B, 0.33) - Vector((0, .1, 1.25))], 0.025, segs=6, curve=True, samples=5,
                  smooth=180, mat='rubber'))
    # snow load and ice
    drifts = [xform(drift(1.7, 1.3, 0.5, 31, tris=260), loc=(-2.7, 0.5, 0)), xform(drift(1.7, 1.5, 0.42, 32, tris=300), loc=(1.5, 1.9, 0)),
              xform(drift(1.5, 1.0, 0.55, 33, tris=260), loc=(3.6, -1.2, 0)), xform(drift(1.4, 1.0, 0.4, 34, tris=220), loc=(-0.9, 2.1, 0))]
    P += drifts
    inn = lathe([(0, 0.13), (0.4, 0.17), (0.75, 0.24), (1.0, 0.31), (1.12, 0.31)], 28, cap=False, mat='snow', smooth=180)       # snow pooled in the dish
    for v in inn.data.vertices:
        v.co.z += 0.09 * fbm(v.co, 0.7, 4, 2)
        k = 1 + 0.18 * fbm((math.atan2(v.co.y, v.co.x), 0, 0), 0.7, 5, 2)
        v.co.x, v.co.y = v.co.x * k - 0.12, v.co.y * k + 0.14
    P.append(xform(inn, axis=dax, loc=dl))
    rnd = random.Random(12)
    for i in range(12):                                 # caked snow along the mast top + icicles under it
        f = (i + rnd.uniform(0.1, 0.9)) / 12
        c = A.lerp(B, f)
        w = 0.39 - 0.14 * f
        s = rnd.uniform(0.26, 0.5)
        o = ico(1, 2)
        displace(o, 0.35, 0.8, i, 2)
        xform(o, scale=(s, w * 0.62, 0.11))
        xform(o, rot=(0, math.degrees(math.asin(-d.z)), math.degrees(math.atan2(d.y, d.x))), loc=tuple(c + Vector((0, 0, w * 1.18))))
        o['_smooth'] = 180.0
        assign(shade(o, 180), 'snow')
        P.append(o)
        if c.z > 0.8:
            for q in range(2):
                e = A.lerp(B, f + q * 0.03) + s3 * rnd.uniform(-1, 1) * w * 0.9 - Vector((0, 0, w * 0.95))
                P.append(icicle(e, rnd.uniform(0.25, 0.6), rnd.uniform(0.03, 0.05)))
    cap_ = ico(1, 2)
    displace(cap_, 0.25, 0.9, 3, 2)
    xform(cap_, scale=(0.56, 0.4, 0.17))
    cap_['_smooth'] = 180.0
    assign(shade(cap_, 180), 'snow')
    P.append(xform(cap_, rot=(-24, 11, 28), loc=(-0.5, 2.25, 1.33)))
    P.append(pebbles(5, 2.2, 3.4, (0.16, 0.4), 6, 'ice', z=0.02))
    part('wreck', P, parent=r)
    return r


def ice_arch(name):
    """Remnant of a collapsed glacier cave: chiselled blue ice, snow on its back, icicles under the span."""
    r = root(name)
    rnd = random.Random(21)
    R, H = 4.6, 7.3
    ch = []
    N = 21

    def spine(t):
        a = math.pi * (1 - t)
        return Vector((math.cos(a) * R * (1 + 0.1 * math.sin(a)) + 0.5 * math.sin(t * 4), 0.55 * math.sin(t * 5 + 0.6), math.sin(a) ** 0.8 * (H - 0.75) - 0.1))
    for i in range(N):
        f = i / (N - 1)                                  # denser towards the feet, where the spine runs fastest
        t = 0.5 + 0.5 * math.copysign(abs(2 * f - 1) ** 0.72, 2 * f - 1)
        w = abs(2 * t - 1)
        s = (1.75 + 1.55 * w ** 1.5) * rnd.uniform(0.9, 1.12)
        tan = (spine(min(1, t + 0.03)) - spine(max(0, t - 0.03)))
        ang = math.degrees(math.atan2(tan.z, tan.x))
        ch.append(chunk(spine(t), (2.7, s * 1.1, s), 300 + i, points=15, rot=(rnd.uniform(-14, 14), -ang + rnd.uniform(-10, 10), rnd.uniform(-12, 12)), boxy=0.6))
    for sx in (-1, 1):                                   # buttress blocks at the feet
        for k in range(4):
            a = rnd.uniform(0, TAU)
            ch.append(chunk((sx * R + math.cos(a) * 1.3, math.sin(a) * 1.15, rnd.uniform(0.0, 0.5)), (rnd.uniform(1.2, 1.9), rnd.uniform(1.1, 1.6), rnd.uniform(1.0, 2.4)),
                            340 + k + sx * 7, points=13, rot=(rnd.uniform(-15, 15), rnd.uniform(-15, 15), rnd.uniform(0, 90)), boxy=0.6))
    o = fuse(ch, 0.1)
    erode(o, 0.1, 1.6, 5, strata=0.06, strata_h=0.8, dip=(0.2, 0.1))
    erode(o, 0.02, 0.4, 6)
    floor_cut(o, -0.3)
    snow = cover(o, 'snow', thick=0.34, start=0.5, full=0.8, patch=0.12, patch_scale=1.8, seed=4, tris=1500, zmin=0.2, relax=14, lump=0.35, lump_scale=1.1, sink=0.1)
    tree = bvh(o)
    P = [snow]
    n = 0
    for i in range(80):
        t = rnd.uniform(0.2, 0.8)
        c = spine(t)
        x, y = c.x + rnd.uniform(-0.3, 0.3), c.y + rnd.uniform(-0.8, 0.8)
        p, nn, _, _ = tree.ray_cast(Vector((x, y, 0.4)), Vector((0, 0, 1)))
        if p is None or p.z < 3 or n > 20:
            continue
        n += 1
        L = rnd.uniform(0.4, 1.0) + 1.3 * max(0, rnd.random() - 0.65) * 2
        P.append(icicle(p, L, 0.05 + 0.06 * L, i))
    reduce(o, 3000, 24, 'ice')
    paint(o, dirt=lambda c: 0.45 + 0.5 * fbm(c, 1.6, 7, 3) + 0.25 * sstep(2.0, 7.0, c.z))
    P += [o, xform(drift(2.3, 1.9, 0.5, 41, tris=300), loc=(-R, 0, 0)), xform(drift(2.3, 1.9, 0.5, 42, tris=300), loc=(R, 0, 0))]
    P.append(pebbles(8, 1.2, 4.0, (0.25, 0.75), 9, 'ice', z=0.04))
    part('arch', P, parent=r)
    return r


MODELS = {
    'prop_glacier_spire_a': (lambda n: spire(n, 'a'), dict(focus=(0, 0, 2.2), zoom=2.4)),
    'prop_glacier_spire_b': (lambda n: spire(n, 'b'), dict(focus=(0, 0, 1.8), zoom=2.4)),
    'prop_glacier_spire_c': (lambda n: spire(n, 'c'), dict(focus=(0, 0, 1.0), zoom=2.4)),
    'prop_glacier_rock_a': (lambda n: snow_rock(n, 'a'), dict(budget=(700, 5000))),
    'prop_glacier_rock_b': (lambda n: snow_rock(n, 'b'), dict(budget=(700, 5000))),
    'prop_glacier_rock_c': (lambda n: snow_rock(n, 'c'), dict(budget=(700, 5000))),
    'prop_glacier_wreck': (wreck, dict(focus=(0.9, 1.3, 0.9), zoom=2.2)),
    'prop_glacier_arch': (ice_arch, dict(focus=(0, 0, 6.0), zoom=2.4)),
}

if __name__ == '__main__':
    for name, (fn, kw) in MODELS.items():
        if wants(name):
            reset_scene(seed=1)
            res = finish(fn(name), name, kind='prop', **kw)
            if name == 'prop_glacier_arch' and res['glb']:
                # src/world/terrain/biomes.ts looks this one up as prop_glacier_ice_arch
                shutil.copyfile(res['glb'], os.path.join(os.path.dirname(res['glb']), 'prop_glacier_ice_arch.glb'))
