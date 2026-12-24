"""Dune Sea props -> public/models/prop_dunes_{mesa_a,mesa_b,mesa_c,pillar,coral_a,coral_b,rib_arch}.glb"""
import os, sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
from _props_wild_b_common import *


# ------------------------------------------------------------------ banded sandstone

def bedding(seed, top, thick=(0.28, 0.95)):
    """Stack of beds (z0, z1, protrusion, hardness) alternating hard ledges and soft recesses."""
    rnd = random.Random(seed)
    z, beds, hard = GROUND - 1.0, [], True
    while z < top + 2:
        t = rnd.uniform(*thick) * (1.0 if hard else 0.5)
        beds.append((z, z + t, rnd.uniform(0.0, 0.16) if hard else -rnd.uniform(0.16, 0.4), 1.0 if hard else 0.15))
        z += t
        hard = not hard
    return beds


def bed_profile(z, beds, soft=0.05):
    """(protrusion, hardness, bed index) at height z, with slightly rounded lips."""
    p, h, idx = np.zeros(z.shape), np.zeros(z.shape), np.zeros(z.shape)
    for i, (z0, z1, pr, ha) in enumerate(beds):
        w = sstep(z0 - soft, z0 + soft, z) * (1 - sstep(z1 - soft, z1 + soft, z))
        # hard beds overhang: undercut at the bottom, worn lip on top
        t = np.clip((z - z0) / (z1 - z0), 0, 1)
        lip = -0.10 * t ** 5 if ha > 0.5 else 0.0
        p, h = p + w * (pr + lip), h + w * ha
        idx = np.where((z >= z0) & (z < z1), i, idx)
    return p, h, idx


def sandstone(lobes, seed, box, tris, vox=0.055, batter=0.10, talus=0.9, dip=(0.03, 0.02), block=1.25, plan=0.35, thick=(0.28, 0.95),
              taper=None, fine=0.07, relief=1.0, crumbs=1.0, mat='sand_stone', angle=40):
    """Layered rock: `lobes` = [(x, y, radius, top height, (sx, sy))] merged in plan; every lobe has its own flat top."""
    beds = bedding(seed, max(l[3] for l in lobes), thick)

    def base(x, y, z):
        wx = x + 0.35 * plan * 2 * noise3(x * 0.45, y * 0.45, z * 0.12, seed) + 0.12 * noise3(x * 1.3, y * 1.3, z * 0.3, seed + 1)
        wy = y + 0.35 * plan * 2 * noise3(x * 0.45 + 9, y * 0.45, z * 0.12, seed + 2) + 0.12 * noise3(x * 1.3, y * 1.3 + 7, z * 0.3, seed + 3)
        d = None
        for (cx, cy, r, top, (sx, sy)) in lobes:
            q = np.sqrt(((wx - cx) / sx) ** 2 + ((wy - cy) / sy) ** 2)
            zz = np.maximum(z, 0)
            rr = r - batter * zz + (taper(zz / top) if taper else 0.0)
            side = (q - rr) * min(sx, sy)
            roof = z - top - 0.10 * noise3(x * 0.9, y * 0.9, 0 * x, seed + 5) + 0.05 * q
            e = smax(side, roof, 0.16)
            d = e if d is None else smin(d, e, 0.18)
        return d

    def detail(x, y, z, d):
        zz = z + dip[0] * x + dip[1] * y + 0.07 * noise3(x * 0.5, y * 0.5, 0 * x, seed + 8)
        p, h, idx = bed_profile(zz, beds)
        # vertical joints break the hard beds into blocks; each block stands out a little differently
        f1, f2, rid = voronoi(x / block, y / block, idx * 3.7 + 0.5, seed + 20, 0.95)
        gap = 1 - sstep(0.0, 0.10, f2 - f1)
        up = sstep(0.1, 0.5, zz)
        d = d - relief * p + relief * h * up * ((rid - 0.35) * 0.30 + gap * 0.22)
        # a few deep gullies run through every bed
        g1, g2, _ = voronoi(x / 2.7, y / 2.7, 0 * x + 0.5, seed + 31, 0.9)
        d = d + relief * up * 0.28 * (1 - sstep(0.0, 0.13, g2 - g1))
        d = d + fine * fbm(x * 1.9, y * 1.9, z * 2.6, seed + 40, 3) * 1.4
        # talus apron
        if talus:
            t = np.exp(-np.maximum(z - GROUND, 0) / 0.38)
            d = d - talus * t * (0.55 + 0.45 * noise3(x * 0.8, y * 0.8, 0 * x, seed + 50)) + 0.10 * t * (voronoi(x * 2.4, y * 2.4, z * 2.4, seed + 60)[0] - 0.4)
        return d
    return sculpt(box[0], box[1], vox, base, detail, band=1.3, tris=tris, mat=mat, angle=angle, crumbs=crumbs)


def mesa(v):
    r = root(f'prop_dunes_mesa_{v}')
    if v == 'a':        # broad table: two terraces and a detached step
        P = [sandstone([(0.0, 0.2, 3.0, 4.3, (1.15, 0.85)), (-2.3, -0.9, 1.75, 2.6, (1.0, 1.0)), (2.6, -1.3, 1.25, 1.35, (1.2, 0.9))],
                       3, ((-5.4, -4.6, GROUND), (5.4, 4.6, 5.2)), 5200)]
        P += boulders(9, (3.4, 4.6), (0.35, 0.95), 1, 'sand_stone')
    elif v == 'b':      # tall butte with a shoulder and a needle
        P = [sandstone([(0.3, 0.2, 2.15, 7.6, (1.05, 0.9)), (-1.5, -0.8, 1.55, 4.7, (1.0, 0.95)), (1.9, -1.6, 0.85, 3.3, (1, 1)), (-0.2, 1.7, 1.4, 2.3, (1.3, 0.9))],
                       11, ((-4.3, -4.3, GROUND), (4.5, 4.3, 8.6)), 5600, batter=0.12, thick=(0.4, 1.3), block=1.1)]
        P += boulders(8, (2.9, 3.8), (0.35, 0.9), 2, 'sand_stone')
    else:               # wind-split fins: three parallel blades with slots between them
        P = [sandstone([(-1.5, 0.3, 1.0, 5.6, (0.95, 2.6)), (0.6, -0.2, 1.0, 4.4, (0.85, 2.35)), (2.45, 0.4, 1.15, 2.6, (0.85, 1.75))],
                       23, ((-4.4, -4.4, GROUND), (4.6, 4.6, 6.6)), 5400, batter=0.07, dip=(0.10, 0.04), thick=(0.3, 0.95), plan=0.3, block=1.6, relief=0.78)]
        P += boulders(8, (3.0, 4.0), (0.3, 0.85), 3, 'sand_stone')
    part('mesa', P, parent=r)
    return r


def pillar():
    r = root('prop_dunes_pillar')
    neck = lambda t: -0.44 * np.exp(-((t - 0.66) / 0.17) ** 2) - 0.12 * np.exp(-((t - 0.30) / 0.12) ** 2) + 0.42 * sstep(0.80, 0.90, t)
    small = lambda t: -0.20 * np.exp(-((t - 0.6) / 0.2) ** 2) + 0.26 * sstep(0.78, 0.9, t)
    kw = dict(batter=0.0, talus=0.5, plan=0.30, block=1.5, thick=(0.16, 0.62), fine=0.075, vox=0.045, angle=50, relief=0.48)
    P = [sandstone([(0, 0, 1.0, 7.0, (1.05, 0.95))], 5, ((-2.5, -2.5, GROUND), (2.5, 2.5, 7.8)), 3000, taper=neck, dip=(0.05, 0.03), **kw)]
    b = sandstone([(0, 0, 0.70, 3.9, (1, 1))], 9, ((-1.7, -1.7, GROUND), (1.7, 1.7, 4.6)), 1100, taper=small, dip=(-0.04, 0.05), **kw)
    c = sandstone([(0, 0, 0.66, 2.2, (1.1, 0.9))], 14, ((-1.6, -1.6, GROUND), (1.6, 1.6, 2.9)), 700, taper=small, **kw)
    P += [xform(b, loc=(1.75, -0.75, 0), rot=(0, 3, 0)), xform(c, loc=(-1.35, -1.2, 0), rot=(4, -3, 30))]
    P += boulders(6, (1.6, 2.6), (0.25, 0.6), 4, 'sand_stone')
    part('pillar', P, parent=r)
    return r


# ------------------------------------------------------------------ dry coral (space colonisation growth)

def grow(attractors, start, seed, step=0.2, reach=1.6, kill=0.34, up=0.12, trunk=1.0, limit=900):
    """Space-colonisation skeleton: [(position, parent index)].  Grows a bare trunk of `trunk` metres, then towards the
    attractor points until each has been reached."""
    rnd = np.random.default_rng(seed)
    P, par = [np.array(start, float)], [-1]
    d = np.array([rnd.uniform(-.12, .12), rnd.uniform(-.12, .12), 1.0])
    while P[-1][2] < start[2] + trunk:
        d = d + rnd.normal(0, 0.10, 3) * (1, 1, 0)
        d /= np.linalg.norm(d)
        P.append(P[-1] + d * step)
        par.append(len(P) - 2)
    A = np.array(attractors, float)
    for _ in range(140):
        if not len(A) or len(P) > limit:
            break
        N = np.array(P)
        D = np.linalg.norm(A[:, None] - N[None], axis=2)
        near, dist = D.argmin(axis=1), D.min(axis=1)
        r = reach if len(P) > 25 else 9.0
        grew = False
        for i in np.unique(near[dist < r]):
            v = A[(near == i) & (dist < r)] - N[i]
            v = (v / np.linalg.norm(v, axis=1)[:, None]).sum(axis=0)
            v = v / max(np.linalg.norm(v), 1e-6) + (0, 0, up) + rnd.normal(0, 0.10, 3)
            q = N[i] + v / np.linalg.norm(v) * step
            if np.linalg.norm(np.array(P) - q, axis=1).min() < step * 0.45:
                continue
            P.append(q)
            par.append(int(i))
            grew = True
        A = A[dist > kill]
        if not grew:
            break
    return P, par


def limbs(P, par, tip_r, trunk_r):
    """Capsules [(a, b, ra, rb)] of a skeleton with pipe-model radii."""
    n = len(P)
    kids = [0] * n
    w = [0.0] * n
    for i in range(n - 1, -1, -1):
        w[i] = max(w[i], 1.0)
        if par[i] >= 0:
            w[par[i]] += w[i]
            kids[par[i]] += 1
    e = math.log(trunk_r / tip_r) / math.log(max(w[0], 2))
    rad = [tip_r * x ** e for x in w]
    out = [(P[par[i]], P[i], min(rad[par[i]], rad[i] * 1.35), rad[i]) for i in range(n) if par[i] >= 0]
    return out, [i for i in range(n) if not kids[i]], rad


def coral(v):
    r = root(f'prop_dunes_coral_{v}')
    rnd = np.random.default_rng(7 if v == 'a' else 21)
    S = []
    if v == 'a':        # staghorn colony: splayed stems, each with an upswept crown of antlers
        stems = [((0.10, 0.0), (0.2, 0.1), 5.2, 1.35, 1.0), ((0.34, -0.2), (1.55, -0.75), 4.1, 1.05, .8), ((-0.34, -0.1), (-1.5, -0.55), 4.4, 1.1, .85),
                 ((0.0, 0.36), (0.25, 1.65), 3.7, 1.0, .75), ((-0.25, 0.3), (-1.15, 1.1), 2.6, .7, .55)]
        for j, (b, c, top, R, q) in enumerate(stems):
            A = []
            while len(A) < 85 * q + 20:
                p = rnd.uniform(-1, 1, 3)
                if 0.3 < np.linalg.norm(p) < 1:
                    A.append((c[0] + p[0] * R, c[1] + p[1] * R, top - 1.35 * q + p[2] * 1.4 * q))
            P, par = grow(A, (b[0], b[1], -0.35), 7 + j, step=0.21, trunk=0.95 * q, up=0.55, kill=0.36)
            seg, tips, rad = limbs(P, par, 0.066, 0.27 * q)
            S += seg
            S += [(P[i], P[i] + np.array([0, 0, 0.13]), 0.076, 0.06) for i in tips]      # blunt live tips
        lo, hi, k, tris = (-3.0, -2.9, -0.35), (3.1, 3.1, 5.7), 0.05, 5600
    else:               # table coral: flat lattice shelves on a fluted stem, bristling with fingers
        A = []
        for cx, cy, z, R, n in ((0.3, 0.15, 3.35, 2.6, 520), (-1.35, -1.0, 2.1, 1.55, 210)):
            for _ in range(n):
                a = rnd.uniform(0, 2 * math.pi)
                q = R * math.sqrt(rnd.uniform(0.01, 1)) * (1 + 0.12 * math.sin(3 * a + cx))
                A.append((cx + q * math.cos(a), cy + q * math.sin(a), z + 0.05 * q * q + rnd.uniform(-.05, .05)))
        P, par = grow(A, (0, 0, -0.35), 21, step=0.17, trunk=1.0, up=0.0, kill=0.24, reach=1.7, limit=1500)
        S, tips, rad = limbs(P, par, 0.062, 0.40)
        for i, p in enumerate(P):
            if p[2] > 1.9 and rad[i] < 0.2 and rnd.random() < 0.30:
                S.append((p, p + np.array([rnd.uniform(-.06, .06), rnd.uniform(-.06, .06), rnd.uniform(0.18, 0.34) + rad[i]]), 0.060, 0.045))
        lo, hi, k, tris = (-3.3, -3.1, -0.35), (3.4, 3.2, 4.3), 0.06, 6000
    # holdfast: buttress roots melting into the ground
    for j in range(8):
        a, L = 2 * math.pi * (j + rnd.uniform(-.3, .3)) / 8, rnd.uniform(0.75, 1.25)
        c, s = math.cos(a), math.sin(a)
        S += [((c * .16, s * .16, .75), (c * .42, s * .42, .20), .15, .15), ((c * .42, s * .42, .20), (c * L, s * L, -.15), .15, .07)]
    vox = 0.042

    def ribbed(x, y, z, d):     # pores and knuckles
        f1, _, _ = voronoi(x * 6.5, y * 6.5, z * 5.0, 3)
        return d + 0.030 * (0.45 - f1) + 0.045 * noise3(x * 2.6, y * 2.6, z * 1.6, 9) + 0.10 * (0.4 - np.abs(noise3(x * 2.4, y * 2.4, z * 0.5, 11))) * sstep(2.6, 1.6, z)
    o = sculpt(lo, hi, vox, lambda x, y, z: skeleton_field(S, lo, hi, vox, k), ribbed, band=0.2, tris=tris, mat='chitin_light', angle=180, name='coral', relax=1)
    part('coral', o, parent=r)
    return r


# ------------------------------------------------------------------ fossil

def rib_arch():
    r = root('prop_dunes_rib_arch')
    rnd = random.Random(12)
    B = []
    # spine: out of the sand at the neck, over the arch, back down into the sand at the tail
    ctrl = [(0.10, -5.0, -0.5), (0.05, -4.3, 1.5), (0, -3.0, 3.9), (0, -1.0, 5.35), (0, 1.0, 5.3), (0.05, 2.8, 4.0), (0.2, 4.1, 2.3), (0.45, 5.0, 0.75), (0.8, 5.8, -0.5)]
    path = resample_path(smooth_path(ctrl, 10), 0.74)
    n = len(path)
    size = lambda t: 0.55 + 0.45 * math.sin(math.pi * min(1, t * 1.15) ** 0.8) if t < 0.87 else 0.55 - (t - 0.87) * 1.6
    for i in range(1, n - 1):
        p, d = V(path[i]), (V(path[i + 1]) - V(path[i - 1])).normalized()
        s = size(i / (n - 1))
        up = V((1, 0, 0)).cross(d).normalized()          # dorsal side of the arch
        if up.z < 0 and abs(d.z) < 0.9:
            up = -up
        k = 0.74 / 2
        # spool-shaped body
        body = lathe([(0, -k * .93), (.27 * s, -k * .93), (.36 * s, -k * .78), (.25 * s, -k * .1), (.25 * s, k * .15), (.36 * s, k * .78), (.27 * s, k * .93), (0, k * .93)], 8, smooth=180, mat='chitin_light')
        # dorsal blade, leaning back; some are snapped off
        h = s * rnd.uniform(0.85, 1.05) * (0.45 if rnd.random() < 0.2 else 1.0)
        blade = tapered_box((0.12 * s, 0.42, h), top=(0.45, 0.62), shift=(0, -0.20 * h), bevel=0.028, segs=1, smooth=70, mat='chitin_light', loc=(0, 0.02, 0.2 * s + h / 2))
        wings = [tapered_box((0.15 * s, 0.24, 0.5 * s), top=(0.5, 0.6), smooth=50, mat='chitin_light', loc=(sx * .42 * s, 0, .1 * s), axis=(sx, 0, .35)) for sx in (-1, 1)]
        xform(body, axis=(0, -1, 0))
        v = join([body, blade] + wings)
        x = d.cross(up).normalized()
        from mathutils import Matrix
        m = Matrix((x, -d, up)).transposed()
        if m.determinant() < 0:
            m = Matrix((-x, -d, up)).transposed()
        xform(v, rot=(m @ Matrix.Rotation(math.radians(rnd.uniform(-5, 5)), 3, 'Y')).to_quaternion(), loc=p)
        B.append(v)
    # ribs: from the spine out, down and in again to the ground
    prof = [(.5, 0), (.36, .62), (0, .95), (-.36, .62), (-.42, 0), (-.36, -.62), (0, -.95), (.36, -.62)]
    pairs = 8
    for i in range(pairs):
        t = i / (pairs - 1)
        k = 3 + round(t * (n - 10))
        c = V(path[k])
        w = 3.45 * (1 - 1.05 * (t - 0.42) ** 2) - 0.1
        for sx in (-1, 1):
            broken = {(1, 1): 0.52, (5, -1): 0.66, (7, 1): 0.45}.get((i, sx), 1.0)
            ww, lean, hh = w * rnd.uniform(0.95, 1.05), 0.7 + rnd.uniform(-.15, .15), c.z
            pts = [(c.x + sx * 0.12, c.y, hh - 0.05), (c.x + sx * ww * .32, c.y + lean * .12, hh * 1.0 + 0.10), (c.x + sx * ww * .74, c.y + lean * .35, hh * .84),
                   (c.x + sx * ww * .99, c.y + lean * .62, hh * .54), (c.x + sx * ww * .97, c.y + lean * .84, hh * .24), (c.x + sx * ww * .72, c.y + lean, -.5)]
            line = resample_path(smooth_path(pts, 8), 0.58)
            line = line[:max(4, int(len(line) * broken))]
            r0 = 0.27 * (0.8 + 0.3 * math.sin(math.pi * (t * .8 + .15)))
            end = 0.62 if broken < 1 else 0.36
            rib = sweep(prof, line, up=(0, 1, 0), smooth=180, mat='chitin_light', scale_fn=lambda q, r0=r0, end=end: r0 * (0.75 + 0.45 * math.sin(math.pi * min(1, q * 1.6)) * (1 - q) - (0.75 - end) * q))
            if broken < 1:      # splintered end
                tip = V(line[-1])
                for vv in rib.data.vertices:
                    if (vv.co - tip).length < r0 * 1.2:
                        vv.co += (tip - V(line[-2])).normalized() * rnd.uniform(-.1, .28)
            B.append(rib)
    # a fallen rib half in the sand
    fallen = [(-3.6, -4.2, .02), (-4.2, -3.2, .24), (-4.35, -2.0, .30), (-4.0, -.9, .18), (-3.3, -.1, -.12)]
    B.append(sweep(prof, resample_path(smooth_path(fallen, 8), 0.4), up=(0, 0, 1), smooth=180, mat='chitin_light', scale_fn=lambda q: 0.25 - 0.08 * q))
    bones = join(B)
    displace(bones, 0.055, 0.5, seed=3, octaves=3)
    # the matrix rock it weathers out of
    slab = sandstone([(0.5, 5.2, 1.5, 0.75, (1.25, 0.95)), (-1.0, 4.4, 0.8, 0.35, (1.4, 0.8)), (0.0, -4.9, 1.1, 0.45, (1.4, 0.8)), (1.3, -4.6, 0.6, 0.2, (1.4, 0.8))], 41, ((-2.6, -6.6, GROUND), (3.2, 7.2, 1.9)), 1500, talus=0.95, block=0.9, thick=(0.2, 0.5), vox=0.06, relief=0.7, crumbs=0.2)
    part('ribs', [bones, slab] + boulders(6, (3.6, 4.8), (0.3, 0.7), 6, 'sand_stone', tris=70), parent=r)
    return r


BUILD = {
    'prop_dunes_mesa_a': lambda: mesa('a'), 'prop_dunes_mesa_b': lambda: mesa('b'), 'prop_dunes_mesa_c': lambda: mesa('c'),
    'prop_dunes_pillar': pillar, 'prop_dunes_coral_a': lambda: coral('a'), 'prop_dunes_coral_b': lambda: coral('b'), 'prop_dunes_rib_arch': rib_arch,
}

if __name__ == '__main__':
    for name, fn in BUILD.items():
        if wants(name):
            reset_scene(seed=1)
            thin = 'coral' in name or 'rib' in name
            ship(fn(), name, wear=(8, 30) if 'coral' in name else (3, 16) if thin else (0.8, 6.0), cavity=(2, 12) if thin else (0.8, 6.0),
                 dirt_max=0.45 if thin else 1.0, ao_min=0.3 if thin else 0.0)
