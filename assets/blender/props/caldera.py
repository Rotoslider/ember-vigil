"""Caldera Forge props -> public/models/prop_caldera_{basalt_a,basalt_b,basalt_c,vent,slag,shard_a,shard_b}.glb"""
import os, sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
from _props_wild_b_common import *


# ------------------------------------------------------------------ columnar basalt

def clip_poly(poly, p, n):
    """Keep the part of a convex 2D polygon with (q - p).n <= 0."""
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        da, db = (a - p) @ n, (b - p) @ n
        if da <= 0:
            out.append(a)
        if da * db < 0:
            out.append(a + (b - a) * (da / (da - db)))
    return out


def cells(R, size, seed, jitter=0.24, sx=1.0, sy=1.0):
    """Relaxed Voronoi honeycomb: [(centre, polygon, neighbour indices)] - real basalt has 5-, 6- and 7-sided columns."""
    rnd = np.random.default_rng(seed)
    pts = []
    m = int(max(R * sx, R * sy) / size) + 4
    for q in range(-m, m + 1):
        for r in range(-m, m + 1):
            p = np.array([size * 1.5 * q, size * math.sqrt(3) * (r + (q % 2) / 2)]) + rnd.uniform(-1, 1, 2) * size * jitter * 1.9
            if abs(p[0]) < R * sx + 3 * size and abs(p[1]) < R * sy + 3 * size:
                pts.append(p)
    pts = np.array(pts)
    out = []
    for i, p in enumerate(pts):
        poly = [p + np.array(c) * size * 2.6 for c in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        near = [j for j in np.argsort(np.linalg.norm(pts - p, axis=1))[1:14]]
        for j in near:
            n = pts[j] - p
            poly = clip_poly(poly, (p + pts[j]) / 2, n / np.linalg.norm(n))
        nb = [int(j) for j in near if any(abs((q - (p + pts[j]) / 2) @ (pts[j] - p)) < 1e-6 for q in poly)]
        # melt very short sides
        slim = [q for k, q in enumerate(poly) if np.linalg.norm(q - poly[k - 1]) > size * 0.16]
        out.append((p, slim if len(slim) >= 4 else poly, nb))
    return out


def column(poly, z0, top, seed, gap=0.022, chip=0.05, tilt=0.06, seg=(0.8, 1.7), across=None):
    """One column between z0 and `top`: cross joints, a chipped rim and a slightly dished, tilted top."""
    rnd = random.Random(seed)
    P = np.array(poly)
    c = P.mean(axis=0)
    r = np.linalg.norm(P - c, axis=1).mean()
    k0 = 1 - gap / r
    ta, tm = rnd.uniform(0, 6.28), tilt * rnd.random()
    slope = np.array([math.cos(ta), math.sin(ta)]) * tm
    n = len(P)
    rings = []

    def ring(z, k, off=(0, 0), tilted=0.0, drop=None):
        q = c + (P - c) * k + np.array(off)
        rings.append([(q[i][0], q[i][1], z + tilted * float((q[i] - c) @ slope) - (drop[i] if drop else 0)) for i in range(n)])
    ring(z0, k0)
    off, z = np.zeros(2), z0 + rnd.uniform(0.3, 0.9)
    while z < top - 0.35:                       # cross joint: a groove, and the next drum sits a touch out of line
        w = rnd.uniform(0.018, 0.03)
        ring(z - w, k0, off, 0.6)
        ring(z, k0 - 0.075, off, 0.6)
        off = np.array([rnd.uniform(-1, 1), rnd.uniform(-1, 1)]) * 0.022
        ring(z + w, k0 * rnd.uniform(0.975, 1.0), off, 0.6)
        z += rnd.uniform(*seg)
    drop = [chip * rnd.uniform(0.4, 1.0) + (rnd.uniform(0.06, 0.16) if rnd.random() < 0.10 else 0) for _ in range(n)]
    ring(top, k0, off, 1.0, drop)
    ring(top, k0 - chip * 0.8 / r, off, 1.0, [d * 0.12 for d in drop])
    V_ = [p for g in rings for p in g]
    F = []
    for j in range(len(rings) - 1):
        for i in range(n):
            if across and max(rings[j + 1][i][2], rings[j + 1][(i + 1) % n][2]) < min(across[i], top) - 0.5:
                continue                        # buried between two columns
            a, b = j * n + i, j * n + (i + 1) % n
            F.append((a, b, b + n, a + n))
    m = (len(rings) - 1) * n
    F.append(tuple(m + i for i in range(n)))
    o = mesh_object('col', V_, F)
    o['_smooth'] = 28.0
    assign(o, 'basalt')
    return o


def fallen(r, length, loc, yaw, seed, pitch=4):
    """Toppled column drum lying on the ground."""
    rnd = random.Random(seed)
    n = rnd.choice((5, 6, 6))
    poly = [np.array([math.cos(2 * math.pi * (i + rnd.uniform(-.12, .12)) / n), math.sin(2 * math.pi * (i + rnd.uniform(-.12, .12)) / n)]) * r for i in range(n)]
    o = column(poly, 0, length, seed, tilt=0.35)
    bm = bmesh.new()                            # close the foot
    bm.from_mesh(o.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    xform(o, rot=(0, 90 - pitch, 0), loc=(-length / 2, 0, r * 0.62))
    return xform(o, rot=(0, 0, yaw), loc=loc)


def basalt(v):
    r = root(f'prop_caldera_basalt_{v}')
    rnd = random.Random({'a': 4, 'b': 15, 'c': 26}[v])
    seed = rnd.randrange(999)
    nz = lambda x, y, f, s: float(noise3(np.array([x * f]), np.array([y * f]), np.array([s * 1.7]), seed)[0])
    if v == 'a':        # giant's causeway: a low stepped terrace falling away to one side
        C = cells(2.7, 0.42, seed, sx=1.2, sy=0.95)
        shape = lambda x, y: (3.1 * (1 - ((x + .5) / 3.4) ** 2 - ((y - .5) / 2.6) ** 2) + 0.55 * nz(x, y, .55, 1)) if (x / 1.15) ** 2 + (y / .95) ** 2 < 7.0 else -1
        flare = 0.02
    elif v == 'b':      # bastion: a tight crown of tall columns with a skirt of broken ones
        C = cells(2.4, 0.40, seed)
        shape = lambda x, y: (5.7 * max(0.0, 1 - ((x * x + y * y) / 6.2)) ** 0.55 + 0.9 * nz(x, y, .8, 2)) if x * x + y * y < 6.0 else -1
        flare = -0.028
    else:               # organ pipes: a crescent wall, highest at the back, with a floor of stumps in its lap
        C = cells(3.2, 0.40, seed, sx=1.1, sy=0.9)
        def shape(x, y):
            q, a = math.hypot(x, y + 1.0), math.atan2(y + 1.0, x)
            if 1.75 < q < 3.15 and y > -1.3:
                return 7.6 * (0.50 + 0.5 * max(0, math.sin(a + 0.35)) ** 1.3) * (1 - 0.16 * abs(q - 2.3)) + 1.0 * nz(x, y, .9, 3)
            return (0.75 + 0.55 * nz(x, y, 1.1, 4)) if q <= 1.75 and y > -1.9 else -1
        flare = -0.012
    h = []
    for (p, poly, nb) in C:
        z = shape(*p)
        if z > 0.25:
            z = max(0.22, z * rnd.uniform(0.84, 1.08) * (rnd.uniform(0.45, 0.75) if rnd.random() < 0.12 else 1))
            z = round(z / 0.17) * 0.17 + rnd.uniform(-.03, .03)      # tops break along shared cooling levels
        h.append(z if z > 0.2 else -1.0)
    B = []
    for i, (p, poly, nb) in enumerate(C):
        if h[i] < 0:
            continue
        low = min([h[j] for j in nb if j < len(h)] + [h[i]])
        across = []
        for k, q in enumerate(poly):            # height of the column on the far side of every face
            m = (q + poly[(k + 1) % len(poly)]) / 2
            j = min(nb, key=lambda j: np.linalg.norm(C[j][0] - m))
            across.append(h[j])
        B.append(column(poly, max(GROUND, low - 0.5) if low > 0 else GROUND, h[i], seed * 7 + i, across=across))
    o = join(B)
    for vv in o.data.vertices:                  # the bundle fans slightly and bows, as cooling columns do
        z = max(vv.co.z, 0)
        k = 1 - flare * z
        vv.co.x = vv.co.x * k + (0.010 * z * z if v == 'c' else -0.006 * z * z)
        vv.co.y = vv.co.y * k + (0.008 * z * z if v == 'c' else 0.004 * z * z)
    P = [o]
    if v == 'a':
        P += [fallen(.36, 1.5, (2.45, -1.95, 0), 25, 5), fallen(.32, 0.9, (-2.5, -2.0, 0), -60, 6, -8)]
        P += boulders(7, (2.9, 3.9), (0.25, 0.55), 3, 'basalt', 50)
    elif v == 'b':
        P += [fallen(.36, 2.1, (2.3, -2.4, 0), 40, 8, 6), fallen(.34, 1.1, (-2.9, -1.3, 0), 100, 9)]
        P += boulders(8, (2.6, 3.5), (0.25, 0.6), 7, 'basalt', 50)
    else:
        P += [fallen(.36, 2.4, (1.0, -3.0, 0), 12, 12, 5), fallen(.35, 1.2, (-1.7, -3.2, 0), -35, 13, 9)]
        P += boulders(8, (2.7, 3.7), (0.25, 0.6), 9, 'basalt', 50, spread=(180, 360))
    part('basalt', P, parent=r)
    return r


# ------------------------------------------------------------------ molten rock

def vent():
    r = root('prop_caldera_vent')
    seed = 6

    def cone_d(x, y, z):
        q = np.sqrt(x * x + y * y)
        a = np.arctan2(y, x)
        w = q * (1 - 0.16 * noise3(np.cos(a) * 1.2, np.sin(a) * 1.2, 0 * x, seed) - 0.05 * noise3(np.cos(a) * 4, np.sin(a) * 4, z * .5, seed + 1))
        rim = 2.25 + 0.38 * noise3(np.cos(a) * 1.4 + 5, np.sin(a) * 1.4, 0 * x, seed + 2)
        hgt = np.interp(w, [0.0, 0.72, 0.98, 1.25, 1.8, 2.5, 3.2, 3.9, 4.6], [0.62, 0.70, 0.97, 1.0, 0.62, 0.30, 0.10, -0.03, -0.30])
        return (z - hgt * rim) * 0.62

    notch = lambda z: -1.15 + 0.22 * np.sin(z * 2.6)          # heading of the main lava spill

    def rock_d(x, y, z, d):
        q, a = np.sqrt(x * x + y * y), np.arctan2(y, x)
        out = sstep(0.75, 1.1, q)
        # welded spatter: overlapping clots, thickest on the rim
        f1, f2, rid = voronoi(x * 2.1, y * 2.1, z * 2.9, seed + 3)
        d = d - (0.62 - f1) * 0.34 * (0.45 + 0.9 * np.exp(-((q - 1.15) / 0.6) ** 2)) * out
        # ropy tongues running down the flanks
        d = d - 0.10 * out * (1 - np.abs(noise3(np.cos(a) * 3.4, np.sin(a) * 3.4, q * 0.35, seed + 4)) * 2.2) * sstep(3.9, 2.0, q)
        # glowing fissures: radial cracks and one open spill channel
        c1, c2, cid = voronoi(np.cos(a) * 2.6 + 0.2 * noise3(x * 1.4, y * 1.4, z, seed + 5), np.sin(a) * 2.6, q * 0.42, seed + 7, 0.95)
        crack = (1 - sstep(0.025, 0.10, c2 - c1)) * sstep(1.0, 1.4, q) * sstep(3.5, 2.3, q + 0.8 * noise3(x * .9, y * .9, 0 * x, seed + 9))
        da = np.abs(np.angle(np.exp(1j * (a - (-1.15 + 0.20 * np.sin(q * 2.7))))))
        spill = (1 - sstep(0.17, 0.32, da * q / (0.75 + 0.30 * q))) * sstep(0.5, 0.8, q) * sstep(4.2, 3.5, q)
        levee = np.exp(-((da * q / (0.75 + 0.30 * q) - 0.40) / 0.10) ** 2) * sstep(1.2, 1.6, q) * sstep(4.0, 3.0, q)
        d = d + 0.34 * np.maximum(crack, spill) - 0.10 * levee
        return d + 0.05 * fbm(x * 2.2, y * 2.2, z * 2.2, seed + 12, 2)

    def lava_d(x, y, z):
        q = np.sqrt(x * x + y * y)
        pool = np.maximum(z - (1.74 + 0.03 * noise3(x * 2, y * 2, z, 4)), q - 1.3)
        skin = cone_d(x, y, z) + 0.13 + 0.03 * noise3(x * 1.7, y * 1.7, z * 1.7, seed + 20) + 2.0 * (1 - sstep(3.9, 3.3, q))
        return np.minimum(pool, skin)
    lo, hi = (-4.3, -4.3, GROUND), (4.3, 4.3, 3.3)
    rockm = sculpt(lo, hi, 0.05, cone_d, rock_d, band=0.6, tris=5200, mat='basalt', angle=60, name='vent')
    lava = sculpt(lo, hi, 0.09, lava_d, tris=900, crumbs=0.0, mat='lava_glow', angle=180, name='lava', relax=1)
    part('vent', [rockm] + boulders(9, (3.0, 4.2), (0.22, 0.6), 21, 'basalt', 60), parent=r)
    part('glow_lava', lava, parent=r)
    empty('fx_main', (0, 0, 1.75), parent=r)
    return r


def slag():
    r = root('prop_caldera_slag')
    seed = 9
    B = [(0.1, 0.1, 0.25, 1.35, .95), (1.15, -0.45, 0.1, 0.95, .7), (-1.15, -0.35, 0.1, 1.0, .75), (-0.35, 1.05, 0.1, 0.95, .7), (0.55, -1.15, 0, 0.8, .55),
         (0.25, 0.25, 0.95, 0.75, .75), (-0.55, -0.1, 0.8, 0.55, .7), (1.75, 0.55, 0, 0.62, .6), (-1.75, 0.65, 0, 0.6, .55)]

    def heap(x, y, z):
        d = np.full(x.shape, 9.0)
        for cx, cy, cz, rr, f in B:
            d = smin(d, (np.sqrt((x - cx) ** 2 + (y - cy) ** 2 + ((z - cz) / f) ** 2) - rr) * 0.85, 0.16)
        return d

    def crust(x, y, z, d):
        wx, wy = x + 0.16 * noise3(x * 1.8, y * 1.8, z * 1.8, seed), y + 0.16 * noise3(x * 1.8 + 7, y * 1.8, z * 1.8, seed + 1)
        f1, f2, rid = voronoi(wx * 1.35, wy * 1.35, z * 1.35, seed + 2, 0.95)
        hot = sstep(-0.28, 0.20, noise3(x * 0.8, y * 0.8, z * 0.8, seed + 3))          # seams only glow open in places
        seam = 1 - sstep(0.03, 0.125, f2 - f1)
        d = d + seam * (0.10 + 0.26 * hot) - (rid - 0.5) * 0.15
        # clinker: frothy, ropy skin on every plate
        g1, _, _ = voronoi(x * 4.6, y * 4.6, z * 4.6, seed + 5)
        d = d + 0.05 * (g1 - 0.45) - 0.045 * np.abs(noise3(x * 2.1 + rid * 9, y * 5.5, z * 5.5, seed + 6))
        return d - 0.35 * np.exp(-np.maximum(z - GROUND, 0) / 0.22) * (0.4 + noise3(x * 1.4, y * 1.4, 0 * x, seed + 8))
    lo, hi = (-2.9, -2.6, GROUND), (2.9, 2.6, 2.2)
    o = sculpt(lo, hi, 0.04, heap, crust, band=0.5, tris=3600, mat='basalt', angle=55, name='slag')
    lava = sculpt(lo, hi, 0.075, lambda x, y, z: heap(x, y, z) + 0.165 + 0.02 * noise3(x * 2, y * 2, z * 2, 5) + 0.6 * sstep(0.25, -0.1, z), tris=500, crumbs=0.0, mat='lava_glow', angle=180, name='lava', relax=1)
    part('slag', [o] + boulders(8, (2.1, 2.9), (0.18, 0.45), 31, 'basalt', 50), parent=r)
    part('glow_lava', lava, parent=r)
    return r


# ------------------------------------------------------------------ obsidian

def blade(h, w, seed, thick=0.5, scoops=3):
    """Volcanic-glass splinter along +Z from z=0: flat fracture planes, a raking point, and conchoidal scoops."""
    rnd = random.Random(seed * 131 + 9)
    n = rnd.choice((5, 6))
    base = [(w * math.cos(2 * math.pi * (i + rnd.uniform(-.3, .3)) / n), thick * w * math.sin(2 * math.pi * (i + rnd.uniform(-.3, .3)) / n)) for i in range(n)]
    o = extrude_polygon(base, h * 1.05, mat='glass_dark', smooth=20)
    bm = bmesh.new()
    bm.from_mesh(o.data)

    def chop(co, no):
        res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=V(no).normalized(), clear_outer=True)
        e = [q for q in res['geom_cut'] if isinstance(q, bmesh.types.BMEdge)]
        if e:
            bmesh.ops.holes_fill(bm, edges=e)
    a0 = rnd.uniform(-.5, .5)
    tipx = w * rnd.uniform(-.35, .35)
    for k, (a, s) in enumerate(((a0, .42), (a0 + math.pi * 1.02, .22), (a0 + 1.75, .20), (a0 - 1.5, .26))):   # raking facets meeting near the tip
        chop((tipx + math.cos(a) * w * .06, math.sin(a) * thick * w * .06, h), (math.cos(a), math.sin(a), s * rnd.uniform(.8, 1.2)))
    for k in range(2):                                                                             # long shears along the flanks
        a = rnd.uniform(0, 6.28)
        chop((math.cos(a) * w * .62, math.sin(a) * thick * w * .62, h * .4), (math.cos(a), math.sin(a), rnd.uniform(-.10, .16)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    cutters = []
    for k in range(scoops):
        a, R = rnd.uniform(0, 6.28), w * rnd.uniform(1.0, 1.7)
        z = h * (0.16 + 0.55 * (k + rnd.random() * .7) / max(scoops, 1))
        lim = w * (1 - z / h * .75)
        d = math.hypot(math.cos(a) * lim, math.sin(a) * lim * thick) + R - w * rnd.uniform(0.16, 0.30)
        cutters.append(ico(R, 2, loc=(math.cos(a) * d, math.sin(a) * d, z), scale=(1, 1, 1.25), mat='glass_dark'))
    for c in cutters:
        boolean(o, [c])
    o['_smooth'] = 20.0
    bevel_edges(o, 0.014, 1, 24)
    return o


def shard(v):
    r = root(f'prop_caldera_shard_{v}')
    rnd = random.Random(3 if v == 'a' else 18)
    # (height, half width, x, y, lean deg, lean heading deg)
    if v == 'a':        # crown: one dominant spear in a radiating burst
        L = [(3.9, .50, 0, .05, 5, 60), (2.9, .40, -.50, .10, 21, 170), (2.5, .38, .52, -.12, 26, -10), (2.0, .36, .05, -.52, 34, -85), (1.7, .30, -.35, -.50, 42, -130),
             (1.9, .32, .30, .50, 30, 60), (1.2, .26, .85, -.45, 50, -35), (1.1, .24, -.85, -.25, 54, 195)]
    else:               # rake: a row of slabs all sheared the same way
        L = [(2.5, .62, .10, .15, 40, 10), (2.1, .55, -.75, .30, 34, 5), (1.8, .50, .75, -.25, 48, -4), (1.5, .42, -1.30, -.20, 30, 20), (1.2, .36, .10, -.75, 55, -30),
             (1.0, .30, 1.45, .25, 60, 12), (.9, .28, -.55, -.75, 44, -60)]
    P = []
    for i, (h, w, x, y, lean, head) in enumerate(L):
        b = blade(h + .25, w, i + (0 if v == 'a' else 40), thick=0.55 if v == 'a' else 0.40, scoops=3 if h > 1.8 else 1)
        t, a = math.radians(lean), math.radians(head)
        xform(b, spin=rnd.uniform(0, 360) if v == 'a' else head + 90 + rnd.uniform(-14, 14))
        P.append(xform(b, axis=(math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)), loc=(x, y, -.22)))
    for i in range(9):                          # flakes on the ground
        a, q = rnd.uniform(0, 6.28), rnd.uniform(1.1, 1.9)
        c = blade(rnd.uniform(.35, .7), rnd.uniform(.12, .2), 80 + i, scoops=0)
        P.append(xform(c, axis=(rnd.uniform(-1, 1), rnd.uniform(-1, 1), .18), loc=(q * math.cos(a), q * math.sin(a), .05)))
    glass = join(P)

    def mound(x, y, z):
        q = np.sqrt((x / (1.35 if v == 'a' else 1.75)) ** 2 + (y / 1.2) ** 2)
        return (z - 0.42 * (1 - q * q) - 0.12 * noise3(x * 1.8, y * 1.8, z, 5)) * .8
    foot = sculpt((-2.1, -1.7, -.3), (2.1, 1.7, .9), .05, mound, lambda x, y, z, d: d - .16 * (voronoi(x * 2.2, y * 2.2, z * 2.2, 4)[2] - .5) + .10 * (voronoi(x * 2.2, y * 2.2, z * 2.2, 4)[0] - .4), tris=420, mat='rock_dark', angle=30, name='foot')
    part('shards', glass, parent=r)
    part('foot', foot, parent=r)
    return r


BUILD = {
    'prop_caldera_basalt_a': lambda: basalt('a'), 'prop_caldera_basalt_b': lambda: basalt('b'), 'prop_caldera_basalt_c': lambda: basalt('c'),
    'prop_caldera_vent': vent, 'prop_caldera_slag': slag, 'prop_caldera_shard_a': lambda: shard('a'), 'prop_caldera_shard_b': lambda: shard('b'),
}

if __name__ == '__main__':
    for name, fn in BUILD.items():
        if wants(name):
            reset_scene(seed=1)
            if 'basalt' in name:
                ship(fn(), name, wear=(2.5, 12.0), cavity=(3, 14), relax=False, soot=0.22, worn=0.6)
            elif 'shard' in name:
                ship(fn(), name, wear=(8, 40), cavity=(4, 20), relax=False, soot=0.45, worn=0.7)
            else:
                ship(fn(), name, wear=(4, 20), cavity=(1.5, 9.0), soot=0.6, worn=0.5)
