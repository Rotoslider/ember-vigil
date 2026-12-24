"""Verdant jungle props -> public/models/prop_verdant_*.glb
Everything that grows uses bark / foliage / bio_glow: those sway together in the engine wind."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _props_wild_a_kit import *


def groomed(parts):
    """Jungle look-dev on everything not painted yet: damp mossy bark, deeper greens."""
    for o in parts:
        if o is None or o.data.attributes.get('pw_ao'):
            continue
        m = used_materials(o)
        if 'bark' in m:
            paint(o, dirt=lambda c: 0.5 + 0.35 * fbm(c, 1.1, 3, 2) + 0.3 * sstep(1.6, 0.0, c.z))
        elif m & {'foliage_a', 'foliage_b', 'fungus', 'moss'}:
            paint(o, ao=0.72)
    return parts


def curve_pts(p0, p1, bow, n=4):
    a, b = Vector(p0), Vector(p1)
    return [a.lerp(b, i / n) + Vector(bow) * math.sin(math.pi * i / n) for i in range(n + 1)]


def roots(count, r0, r1, size, seed, mat='bark', start=0.25, z0=0.42):
    """Surface roots that writhe outwards and dive into the soil."""
    rnd = random.Random(seed * 31 + 9)
    out = []
    for i in range(count):
        a = TAU * (i + rnd.uniform(-0.25, 0.25)) / count
        L = rnd.uniform(r0, r1)
        pts = []
        for k in range(6):
            t = k / 5
            aa = a + rnd.uniform(-0.22, 0.22) * t * 1.6
            d = start + L * t
            z = z0 * (1 - t) ** 2.2 + 0.1 * math.sin(t * 7 + i) * (1 - t) - 0.16 * t * t
            pts.append((math.cos(aa) * d, math.sin(aa) * d, z))
        s = size * rnd.uniform(0.75, 1.2)
        out.append(pipe(pts, lambda t, s=s: s * (1 - t) ** 0.7 + 0.015, segs=6, curve=True, samples=2, smooth=70, mat=mat))
    return out


def shelf(p, n, r, seed, mat='foliage_b'):
    """Bracket fungus: half-disc shelf growing out of the bark along horizontal ``n`` with a glowing underside."""
    n = Vector((n[0], n[1], 0)).normalized()
    s = Vector((-n.y, n.x, 0))
    p = Vector(p)
    vt, vu, ft, fu = [], [], [], []
    N = 9
    rows = [0.0, 0.5, 0.85, 1.0]
    for j, f in enumerate(rows):
        for k in range(N):
            a = math.pi * (k / (N - 1) - 0.5) * 1.15
            w = 1 + 0.12 * math.sin(a * 5 + seed)
            q = p - n * 0.1 + (n * math.cos(a) + s * math.sin(a)) * r * f * w
            up = 0.3 * r * (1 - f * f) + 0.05 * r * math.sin(a * 7) * f
            vt.append(tuple(q + Vector((0, 0, up))))
            vu.append(tuple(q + Vector((0, 0, -0.1 * r + (0.03 * r if f == 1 else -0.12 * r * (1 - f)) + up * (f == 1)))))
    for j in range(len(rows) - 1):
        for k in range(N - 1):
            a, b = j * N + k, j * N + k + 1
            ft.append((a, a + N, b + N, b))
            fu.append((a, b, b + N, a + N))
    t = mesh_object('shelf', vt, ft)
    u = mesh_object('shelf_u', vu, fu)
    for o, m in ((t, mat), (u, 'bio_glow')):
        o['_smooth'] = 80.0
        shade(o, 80)
        assign(o, m)
    return [t, u]


def fern_ring(center, count, length, seed, mat='foliage_a', pairs=9, rise=0.55, width=0.17):
    rnd = random.Random(seed * 77 + 1)
    out = []
    cx, cy, cz = center
    for i in range(count):
        a = TAU * (i + rnd.uniform(-0.3, 0.3)) / count
        L = length * rnd.uniform(0.75, 1.15)
        h = rise * L * rnd.uniform(0.75, 1.25)
        sw = rnd.uniform(-0.25, 0.25)
        pts = []
        for k in range(5):
            t = k / 4
            aa = a + sw * t * t
            pts.append((cx + math.cos(aa) * L * (0.04 + t ** 0.9 * 0.96), cy + math.sin(aa) * L * (0.04 + t ** 0.9 * 0.96),
                        cz + h * (2.6 * t - 2.25 * t * t)))
        out.append(frond(pts, width=width * L / length, pairs=pairs, mat=mat))
    return out


# --------------------------------------------------------------------------------------------

def violet_cap(*a, **kw):
    """Caps of the giant fungi wear the violet of the far canopy; the glow underneath stays teal."""
    return cap(*a, top='fungus', crown='fungus', **kw)


def tree_a(name):
    """Broad parasol glow cap, two satellites on side limbs, buttressed ribbed trunk."""
    r = root(name)
    path = [(0, 0, -0.3), (0.05, 0.05, 1.0), (0.42, -0.08, 2.8), (0.5, 0.25, 4.6), (0.15, 0.4, 6.1)]
    rad = lambda t: 0.36 * (1 - t) ** 1.2 + 0.2 + 0.07 * math.sin(t * 9 + 0.5) * (1 - t)
    P = [trunk(path, rad, ribs=9, rib=0.2, twist=26, segs=36, rings=20, seed=1, flare=0.95)]
    P += roots(6, 1.3, 2.1, 0.17, 3)
    P += violet_cap((0.12, 0.42, 6.2), (-0.16, 0.1, 1), 3.3, 1.35, seed=4, segs=64, lobes=5, lobe=0.075, pleats=16, pleat=0.02, spots=56, gills=30, kick=0.06, umbo=0.16,
             tendrils=11, tendril_len=(0.7, 2.0), stem_r=0.24, spot_r=(0.035, 0.115))
    for (t0, end, ax, R, H, sd) in (((0.42, -0.02, 2.7), (2.05, -1.05, 4.15), (0.42, -0.24, 1), 1.35, 0.8, 7),
                                    ((0.5, 0.1, 3.7), (-1.55, -1.15, 4.75), (-0.35, -0.25, 1), 1.0, 0.62, 9),
                                    ((0.3, -0.05, 2.0), (0.1, 1.75, 2.9), (0.0, 0.4, 1), 0.72, 0.5, 11)):
        P.append(pipe(curve_pts(t0, end, (0, 0, -0.35)), lambda t, R=R: 0.1 * R + 0.13 * (1 - t) ** 2 * R + 0.02, segs=9, curve=True, samples=3,
                      smooth=180, mat='bark'))
        P += violet_cap(end, ax, R, H, seed=sd, segs=28, lean=True, lobes=4, pleats=7, pleat=0.03, kick=0.05, umbo=0.12, spots=int(12 * R), gills=18, tendrils=5,
                 tendril_len=(0.35, 0.9), stem_r=0.1 * R + 0.02, thick=0.07, spot_r=(0.09, 0.19))
    for z, a, s in ((1.15, 40, 0.42), (1.6, 75, 0.33), (1.95, 25, 0.27), (1.35, 215, 0.36), (2.5, 250, 0.27)):
        n = (math.cos(math.radians(a)), math.sin(math.radians(a)))
        cx = 0.05 + 0.2 * (z - 1)
        P += shelf((cx + n[0] * 0.42, n[1] * 0.42, z), n, s, a)
    P += fern_ring((0.0, 0.0, 0.25), 7, 1.25, 5)
    part('tree', groomed(P), parent=r)
    return r


def tree_b(name):
    """Tall candelabra: braided trunk that splits into bell-capped arms dripping with light."""
    r = root(name)
    P = []
    # three strands braided around each other, fanning out at the crown
    arms = ((0.25, (1.6, 0.35, 8.3), 1.75, 1.55, 3), (2.4, (-1.5, 1.25, 7.0), 1.45, 1.3, 5), (4.4, (-0.5, -1.85, 5.9), 1.25, 1.1, 7))
    for ph, end, R, H, sd in arms:
        pts = [(0.34 * math.cos(ph) * 1.2, 0.34 * math.sin(ph) * 1.2, -0.3)]
        for k in range(1, 6):
            z = k * 0.82
            a = ph + k * 0.95
            q = 0.27 - 0.015 * k
            pts.append((q * math.cos(a), q * math.sin(a), z))
        b = Vector(pts[-1])
        e = Vector(end)
        out = Vector((e.x - b.x, e.y - b.y, 0))
        pts += [tuple(b + out * 0.35 + Vector((0, 0, (e.z - b.z) * 0.32))), tuple(b + out * 0.85 + Vector((0, 0, (e.z - b.z) * 0.7))), tuple(e)]
        P.append(trunk(pts, lambda t: 0.27 * (1 - t) ** 0.9 + 0.105, ribs=4, rib=0.24, twist=30, segs=16, rings=20, seed=sd, flare=0.8, knots=0.15))
        ax = Vector((end[0] * 0.2, end[1] * 0.2, 1))
        P += violet_cap(end, ax, R, H, seed=sd, segs=36, lobes=6, lobe=0.1, pleats=14, pleat=0.035, bell=0.78, droop=0.42, kick=0.16, umbo=0.1, spots=18, gills=18,
                 tendrils=8, tendril_len=(1.0, 2.7), stem_r=0.13, spot_r=(0.09, 0.2))
    # young buds on short stalks
    for z, a, L, s in ((3.3, 1.0, 0.9, 0.42), (2.4, 3.6, 0.8, 0.34), (4.5, 5.2, 0.85, 0.36)):
        p0 = Vector((0.15 * math.cos(a), 0.15 * math.sin(a), z))
        p1 = Vector((L * math.cos(a), L * math.sin(a), z + 0.75))
        P.append(pipe(curve_pts(p0, p1, (0, 0, -0.2)), lambda t: 0.09 - 0.045 * t, segs=7, curve=True, samples=2, smooth=180, mat='bark'))
        P += violet_cap(p1, (math.cos(a) * 0.3, math.sin(a) * 0.3, 1), s, s * 1.15, seed=int(z * 10), segs=18, lean=True, lobes=4, pleats=6, bell=0.75, kick=0.12, spots=7,
                 gills=10, tendrils=0, stem_r=0.05, thick=0.04, spot_r=(0.2, 0.3), collar=False)
    P += roots(6, 1.1, 1.9, 0.15, 8)
    # glowing sap veins winding up the braid
    for ph in (0.9, 3.4):
        P.append(pipe([((0.43 - 0.02 * k) * math.cos(ph + k * 0.95), (0.43 - 0.02 * k) * math.sin(ph + k * 0.95), 0.25 + k * 0.6) for k in range(7)],
                      lambda t: 0.035 * (1 - t) + 0.012, segs=5, curve=True, samples=3, smooth=180, mat='bio_glow'))
    P += fern_ring((0, 0, 0.2), 8, 1.15, 12, mat='foliage_a')
    part('tree', groomed(P), parent=r)
    return r


def fern(name):
    r = root(name)
    P = fern_ring((0, 0, 0.02), 8, 1.35, 2, pairs=14, rise=0.62, width=0.32)
    P += fern_ring((0.03, 0, 0.05), 5, 0.95, 4, mat='foliage_b', pairs=12, rise=1.15, width=0.24)
    # fiddleheads: glowing spirals still unrolling
    for a, h, s in ((0.6, 0.85, 0.12), (2.9, 1.05, 0.14), (4.7, 0.7, 0.1)):
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = [d * 0.05, d * 0.12 + Vector((0, 0, h * 0.5)), d * 0.18 + Vector((0, 0, h * 0.9))]
        c = pts[-1] + d * s
        for k in range(1, 11):
            q = math.pi - k * 0.72
            rr = s * (1 - k / 12.5)
            pts.append(c + d * math.cos(q) * rr + Vector((0, 0, math.sin(q) * rr)))
        P.append(pipe(pts[:4], lambda t: 0.03 - 0.008 * t, segs=5, curve=True, samples=2, smooth=180, mat='foliage_a'))
        P.append(pipe(pts[2:], lambda t: 0.024 - 0.008 * t, segs=5, curve=False, smooth=180, mat='bio_glow'))
    part('fern', groomed(P), parent=r)
    return r


def vine_arch(name):
    """Two rooted lianas that met, braided and kept growing: a living gate, 5 m high."""
    r = root(name)
    R, HH = 3.7, 4.55
    rnd = random.Random(5)
    P = []

    def spine(t):
        a = math.pi * (1 - t)
        return Vector((math.cos(a) * R * (1 + 0.12 * math.sin(a)), 0.35 * math.sin(t * 5.2), math.sin(a) ** 0.8 * (HH + 0.55) - 0.85))
    for i in range(5):
        ph = TAU * i / 5
        w = (1.0, 0.85, 1.1, 0.7, 0.9)[i]
        pts = []
        for k in range(15):
            t = k / 14
            c = spine(t)
            tan = (spine(min(1, t + 0.02)) - spine(max(0, t - 0.02))).normalized()
            s1 = tan.cross(Vector((0, 1, 0))).normalized()
            s2 = Vector((0, 1, 0))
            loose = 0.36 + 0.55 * (abs(2 * t - 1)) ** 5 + 0.07 * math.sin(i * 3 + t * 9)
            a = ph + t * 7.5
            pts.append(c + (s1 * math.cos(a) + s2 * math.sin(a)) * loose)
        P.append(trunk(pts, lambda t, w=w: w * (0.2 + 0.17 * abs(2 * t - 1) ** 1.5), ribs=4, rib=0.26, twist=70, segs=14, rings=28, seed=i, flare=0.25,
                       knots=0.4))
    for i in range(4):                                 # thin creepers winding the other way
        ph = TAU * i / 4 + 0.4
        pts = []
        for k in range(17):
            t = 0.03 + 0.94 * k / 16
            a = ph - t * 13
            pts.append(spine(t) + Vector((math.cos(a) * math.cos(math.pi * (1 - t)), math.sin(a), math.cos(a) * math.sin(math.pi * t))) * (0.62 + 0.4 * abs(2 * t - 1) ** 4))
        P.append(pipe(pts, lambda t: 0.05 + 0.025 * math.sin(t * 20), segs=5, curve=True, samples=2, smooth=180, mat='foliage_a' if i % 2 else 'foliage_b'))
    for sx in (-1, 1):
        for q in roots(6, 0.9, 1.7, 0.2, 20 + sx, start=0.65, z0=0.55):
            P.append(xform(q, loc=(sx * R * 0.99, 0, 0)))
    # leaves along the crest, hanging fronds and glow strands below
    for i in range(13):
        t = 0.1 + 0.8 * i / 12 + rnd.uniform(-0.02, 0.02)
        c = spine(t)
        side = -1 if i % 2 else 1
        out = Vector((rnd.uniform(-0.5, 0.5), side * rnd.uniform(0.7, 1.1), 0.0)).normalized()
        L = rnd.uniform(0.9, 1.45)
        b = c + Vector((0, 0, 0.35)) + out * 0.2
        P.append(frond([b, b + out * L * 0.4 + Vector((0, 0, 0.32)), b + out * L * 0.8 + Vector((0, 0, 0.15)), b + out * L * 1.05 - Vector((0, 0, 0.3))],
                       width=0.36, pairs=12, mat='foliage_a' if i % 3 else 'foliage_b'))
    for i in range(12):
        t = 0.2 + 0.6 * (i + rnd.uniform(-0.3, 0.3)) / 11
        c = spine(t) + Vector((0, rnd.uniform(-0.35, 0.35), -0.35))
        L = rnd.uniform(0.7, 1.9) * math.sin(math.pi * t)
        if i % 3 == 0:
            P.append(frond([c, c + Vector((0.06, 0.05, -L * 0.4)), c + Vector((-0.04, 0, -L * 0.8)), c + Vector((0, 0, -L * 1.1))], width=0.17, pairs=12,
                           up=(0, 1, 0), mat='foliage_b', droop=0))
        else:
            P.append(pipe([c, c + Vector((0.05, 0.04, -L * 0.4)), c + Vector((-0.03, 0, -L * 0.85)), c + Vector((0, 0, -L * 0.95)), c + Vector((0, 0, -L - 0.06))],
                          [0.03, 0.02, 0.022, 0.085, 0.01], segs=6, curve=True, samples=3, smooth=180, mat='bio_glow'))
    for t, y, s, sd in ((0.27, -0.2, 0.52, 3), (0.36, 0.25, 0.36, 5), (0.68, -0.15, 0.6, 7), (0.79, 0.25, 0.4, 9), (0.52, 0.1, 0.33, 11)):
        c = spine(t) + Vector((0, y, 0.62))
        P.append(pipe([c - Vector((0, y, 0.4)), c], 0.06, segs=6, mat='bark'))
        P += cap(c, (math.cos(math.pi * (1 - t)) * 0.4, y, 1), s, s * 0.6, seed=sd, segs=20, lean=True, lobes=4, pleats=5, umbo=0.1, spots=9, gills=12, tendrils=0,
                 stem_r=0.06, thick=0.05, spot_r=(0.16, 0.28), collar=False)
    part('arch', groomed(P), parent=r)
    return r


def spore_pod(name):
    """Ribbed pods with a split crown full of light, on a leaf rosette."""
    r = root(name)
    P = []
    for (x, y, s, lean, sd) in ((0, 0, 1.0, (0.1, -0.06), 1), (0.62, 0.3, 0.62, (0.38, 0.2), 2), (-0.5, 0.42, 0.48, (-0.35, 0.3), 3)):
        rib = 7
        segs = 28 if s > 0.9 else 14
        prof = [(0.1, -0.12), (0.13, 0.12), (0.12, 0.28), (0.24, 0.42), (0.4, 0.62), (0.44, 0.84), (0.37, 1.04), (0.24, 1.18), (0.19, 1.24), (0.27, 1.36), (0.31, 1.43), (0.27, 1.4), (0.2, 1.3), (0.16, 1.2)]
        rr = []
        for q, z in prof:
            ring = []
            for k in range(segs):
                a = TAU * k / segs
                c = abs(math.sin(rib * a / 2))
                bulge = sstep(0.35, 0.55, z) * (1 - sstep(1.1, 1.25, z))
                rad = q * (1 + bulge * (0.2 * c ** 0.6 - 0.12)) * (1 + 0.05 * math.sin(a + sd))
                zz = z
                if 7 < prof.index((q, z)) < 12:                       # torn crown petals
                    p = abs(math.cos(rib * a / 2)) ** 1.5
                    rad *= 1 + 0.25 * p
                    zz = z - 0.2 * (1 - p) * (z - 1.24) / 0.18 + 0.06 * p if z > 1.35 else z
                ring.append((x + (lean[0] * z * z * 0.5 + rad * math.cos(a)) * s, y + (lean[1] * z * z * 0.5 + rad * math.sin(a)) * s, zz * s))
            rr.append(ring)
        pod = loft(rr, cap=False, mat='foliage_b', smooth=80)
        P.append(pod)
        top = Vector((x + lean[0] * 0.85 * s, y + lean[1] * 0.85 * s, 1.26 * s))
        P.append(xform(sphere(0.2 * s, 14, 8, mat='bio_glow', smooth=180), loc=tuple(top)))
        for k in range(rib):                       # glowing seams in the creases
            a = TAU * k / rib
            pts = [(x + (lean[0] * z * z * 0.5 + (q * 0.885 * (1 + 0.05 * math.sin(a + sd)) + 0.004) * math.cos(a)) * s,
                    y + (lean[1] * z * z * 0.5 + (q * 0.885 * (1 + 0.05 * math.sin(a + sd)) + 0.004) * math.sin(a)) * s, z * s) for q, z in prof[3:8]]
            P.append(pipe(pts, [0.004, 0.022 * s, 0.028 * s, 0.022 * s, 0.004], segs=4, smooth=180, mat='bio_glow'))
        for k in range(3 if s > 0.5 else 2):       # filaments with spore beads
            a = TAU * k / 3 + sd
            e = top + Vector((math.cos(a) * 0.16, math.sin(a) * 0.16, 0.42 + 0.08 * k)) * s
            P.append(pipe([top, top.lerp(e, 0.6) + Vector((0, 0, 0.05 * s)), top.lerp(e, 0.93), e], [0.014 * s, 0.01 * s, 0.045 * s, 0.01], segs=5, smooth=180, mat='bio_glow'))
    P += fern_ring((0, 0, 0.0), 7, 1.0, 21, mat='foliage_a', pairs=7, rise=0.42, width=0.26)
    P += roots(4, 0.4, 0.75, 0.06, 6)
    part('pod', groomed(P), parent=r)
    return r


ROCKS = {
    'a': dict(ch=[((0, 0, .5), (2.1, 1.6, 1.7), (8, 5, 20)), ((-.85, .3, .3), (1.3, 1.3, 1.1), (0, 14, 50)), ((.8, -.45, .2), (1.2, 1.0, .9), (12, 0, 10))],
              seed=3, tris=1000, moss=850),
    'b': dict(ch=[((0, 0, .3), (2.9, 2.0, 1.15), (4, -7, 10)), ((.7, .5, .75), (1.5, 1.2, .8), (0, 10, 35)), ((-1.1, -.5, .15), (1.3, 1.1, .8), (0, 0, 70))],
              seed=8, tris=1000, moss=900),
    'c': dict(ch=[((0, 0, .85), (1.35, 1.15, 2.5), (6, -10, 15)), ((.65, .3, .45), (1.1, 1.0, 1.6), (-8, 12, 40)), ((-.55, -.4, .25), (1.2, 1.0, 1.0), (0, -8, 0)),
                  ((.1, -.8, .1), (.9, .7, .6), (0, 0, 25))], seed=14, tris=1100, moss=750),
}


def mossy_rock(name, v):
    c = ROCKS[v]
    sd = c['seed']
    r = root(name)
    o = fuse([chunk(p, s, sd * 10 + i, points=15, rot=q, boxy=0.6) for i, (p, s, q) in enumerate(c['ch'])], 0.05)
    erode(o, 0.05, 1.1, sd, strata=0.05, strata_h=0.3, dip=(0.18, -0.1))
    erode(o, 0.012, 0.25, sd + 1)
    floor_cut(o, -0.25)
    tree = bvh(o)
    moss = cover(o, 'moss', thick=0.12, start=0.42, full=0.75, patch=0.4, patch_scale=0.9, seed=sd, tris=c['moss'], zmin=0.05)
    reduce(o, c['tris'], 32, 'rock_dark')
    if moss:
        paint(moss, ao=0.5)
    P = [o, moss, pebbles(5, 1.15, 1.6, (0.16, 0.36), sd, 'rock_dark')]
    # little glow caps and a fern on the moss
    rnd = random.Random(sd)
    made = 0
    while made < 5:
        x, y = rnd.uniform(-1.1, 1.1), rnd.uniform(-0.8, 0.8)
        p, n = drop(tree, x, y)
        if p is None or n.z < 0.6 or p.z < 0.3:
            continue
        h = rnd.uniform(0.12, 0.24)
        q = p + Vector((n.x * 0.1, n.y * 0.1, h))
        P.append(pipe([p - n * 0.03, q], 0.018, segs=5, smooth=180, mat='bio_glow'))
        rr = h * 0.5
        P.append(xform(lathe([(0, .55), (.55, .42), (.95, .02), (1, -.12), (.7, -.02), (0, .1)], 9, mat='bio_glow', smooth=180), scale=(rr, rr, rr), axis=(n.x, n.y, 2),
                       loc=tuple(q)))
        made += 1
    a = {'a': (1.15, .75), 'b': (-1.3, .9), 'c': (.75, -.95)}[v]
    P += fern_ring((a[0], a[1], 0), 5, 0.75, sd, pairs=7, width=0.16)
    part('boulder', groomed(P), parent=r)
    return r


MODELS = {
    'prop_verdant_tree_a': (tree_a, dict(focus=(0.3, 0.2, 5.4), zoom=2.0)),
    'prop_verdant_tree_b': (tree_b, dict(focus=(0, 0, 7.0), zoom=2.0)),
    'prop_verdant_fern': (fern, dict(budget=(700, 4000))),
    'prop_verdant_vine_arch': (vine_arch, dict(focus=(0, 0, 4.2), zoom=2.2)),
    'prop_verdant_spore_pod': (spore_pod, dict(budget=(700, 5000))),
    'prop_verdant_rock_a': (lambda n: mossy_rock(n, 'a'), dict(budget=(700, 5000))),
    'prop_verdant_rock_b': (lambda n: mossy_rock(n, 'b'), dict(budget=(700, 5000))),
    'prop_verdant_rock_c': (lambda n: mossy_rock(n, 'c'), dict(budget=(700, 5000))),
}

if __name__ == '__main__':
    for name, (fn, kw) in MODELS.items():
        if wants(name):
            reset_scene(seed=1)
            finish(fn(name), name, kind='prop', **kw)
