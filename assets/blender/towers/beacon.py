"""Beacon tower, Mk I / II / III  ->  public/models/tower_beacon_mk{1,2,3}.glb

Support comms mast: three armoured buttress legs sweep up from wide anchor feet into a braced lattice mast around a
glowing wave-guide.  On top a slewing antenna head (1 / 2 / 3 dishes with phased-array panels) turns below a caged
lantern, and a projector crown floats 1 / 2 / 3 segmented holo rings around the lantern - the "broadcast" sign that
reads from the gameplay camera.

    .tools/blender/blender -b --python assets/blender/towers/beacon.py -- --only mk3

Node tree
    tower_beacon_mk<n>
    |- base                 foundation, legs, lattice, gallery, mast post, lantern cage, projector arms
    |- glow_mast            wave-guide, leg inlays, console lights
    |- glow_lantern         Fresnel core of the lantern + projector tips
    |- glow_warn            amber obstruction lights
    |- yaw                  empty on the bearing (the tower never aims)
    |  `- spin_head         empty {Z, 0.5}: head_body + glow_head (feed horns, status bars)
    |- anim_holo1..N        empty {slide Z}: rises when the tower is active
    |  `- spin_holo1..N     empty {Z}: glow_holo1..N (segmented light ring)
    `- fx_main              lantern centre;   fx_dish1..N = feed horns, fx_vent = plinth vent
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_e_kit import *  # noqa: E402,F401,F403

CFG = {
    1: dict(s=1.00, zm=2.30, w=0.25, d=0.20, th=0.024, dishes=(270,), panels=(90,), dr=0.50, reach=0.44, holo=[(0.66, 0.62)], lan=1.0, whips=1),
    2: dict(s=1.03, zm=2.68, w=0.28, d=0.22, th=0.028, dishes=(270, 90), panels=(0, 180), dr=0.52, reach=0.47, holo=[(0.66, 0.62), (0.90, -0.42)], lan=1.12, whips=2),
    3: dict(s=1.11, zm=3.05, w=0.32, d=0.25, th=0.034, dishes=(270, 30, 150), panels=(330, 90, 210), dr=0.56, reach=0.55, holo=[(0.66, 0.62), (0.92, -0.42), (1.18, 0.30)], lan=1.28, whips=3),
}
LEGS = (90, 210, 330)
GAPS = (270, 30, 150)          # front console, two power bays


def whip(h, **kw):
    """Whip antenna at a fifth of the triangles of ``lib.antenna``."""
    return xform(join([lathe([(0.020, 0), (0.020, 0.03), (0.011, 0.045), (0.011, 0.10), (0.0065, 0.11), (0.005, h)], 8, cap=False, mat='metal_dark'),
                       lathe([(0, h - 0.012), (0.012, h), (0, h + 0.014)], 8, smooth=120, mat='emissive_secondary')]), **kw)


def turn(p, a):
    c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
    return (p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2])


class Leg:
    def __init__(self, c):
        s, zm = c['s'], c['zm']
        self.c = c
        self.sp = Spine([(1.40 * s, 0.10), (1.16 * s, 0.30), (0.74 * s, 0.74), (0.455 * s, 1.28), (0.315 * s, lerp(1.28, zm, 0.50)), (0.255 * s, zm)])

    def W(self, t):
        return self.c['w'] * lerp(1.0, 0.40, min(1, t * 1.15))

    def D(self, t):
        return self.c['d'] * lerp(1.0, 0.42, min(1, t * 1.15))

    def t_at(self, z):
        lo, hi = 0.0, 1.0
        for _ in range(30):
            m = (lo + hi) / 2
            lo, hi = (m, hi) if self.sp.pos(m)[2] < z else (lo, m)
        return lo


# =============================================================================================
def build_foundation(mk, c):
    s, th = c['s'], c['th']
    S = [extrude_polygon(ngon(1.10 * s, 6), 0.07, bevel=0.012, mat='metal_dark'),
         extrude_polygon(ngon(0.99 * s, 6), 0.06, bevel=0.012, loc=(0, 0, 0.06), mat='hull_secondary'),
         bolt_circle(1.005 * s, 6, r=0.022, loc=(0, 0, 0.069))]
    # ---- hexagonal equipment plinth with applique armour
    a = 0.70 * s
    core = loft([[(x, y, 0.11) for x, y in ngon(a, 6)], [(x * 0.70, y * 0.70, 0.66) for x, y in ngon(a, 6)]], mat='hull_secondary', smooth=30)

    def holes(cn, n, loc2):
        if n.y < -0.5 and abs(n.x) < 0.2:                   # front: console bay
            u, v = loc2((0, cn.y, cn.z))
            return [cut_rect_points(0.27, 0.19, 0.03, center=(u, v))]
        return None
    pl = face_plates(core, inset=0.03, thickness=th, chamfer=0.01, cut=0.05, holes=holes, select=lambda cn, n, ar: abs(n.z) < 0.8)
    S.append(pl)
    bevel_edges(core, 0.014, 2)
    S.append(core)
    sl = math.atan2(0.30 * a * math.cos(math.radians(30)), 0.55)
    ap = lambda z: a * math.cos(math.radians(30)) * lerp(1.0, 0.70, (z - 0.11) / 0.55)      # noqa: E731  apothem at height z
    for k in range(6):
        ang = 30 + 60 * k
        n = turn((math.cos(sl), 0, math.sin(sl)), ang)
        if ang == 270:                                      # front console: screen, keys, light bar
            nn = n
            p = turn((ap(0.385) + 0.004, 0, 0.385), ang)
            S.append(armor_plate(cut_rect_points(0.265, 0.185, 0.028), 0.010, 0.0, axis=nn, loc=p, mat='carbon'))
            S.append(armor_plate(rect_points(0.20, 0.085), 0.010, 0.003, segs=1, axis=nn, loc=off(turn((ap(0.415) + 0.004, 0, 0.415), ang), nn, 0.008), mat='screen'))
            S.append(armor_plate(rect_points(0.20, 0.022), 0.012, 0.003, segs=1, axis=nn, loc=off(turn((ap(0.325) + 0.004, 0, 0.325), ang), nn, 0.008), mat='emissive_primary'))
        elif ang in (30, 150):
            S.append(vent((0.26, 0.17), slats=5, depth=0.03, frame=0.014, axis=n, loc=off(turn((ap(0.40), 0, 0.40), ang), n, th - 0.004)))
        else:
            S.append(inlay(0.24, 0.07, k=0.03, axis=n, loc=off(turn((ap(0.47), 0, 0.47), ang), n, th - 0.002)))
        S.append(bolts([off(turn((ap(z), sy * w, z), ang), n, th - 0.001) for z, w in ((0.18, 0.24 * s), (0.58, 0.165 * s)) for sy in (-1, 1)], r=0.012, normal=n))
    # ---- plinth cap: stepped collar, copper bus ring, insulator foot of the wave-guide
    S.append(lathe([(0.50 * s, 0.64), (0.50 * s, 0.685, 0.01), (0.41 * s, 0.72, 0.01), (0.30, 0.72), (0.30, 0.77, 0.01), (0.12, 0.77)], 32, cap=False, fillet_segs=1, mat='metal_dark'))
    S.append(torus(0.35, 0.024, segs=32, ring_segs=6, loc=(0, 0, 0.735), mat='copper'))
    S.append(bolt_circle(0.455 * s, 12, r=0.012, loc=(0, 0, 0.700), start=15))
    pf = []
    for i in range(4):
        z, r = 0.76 + i * 0.055, 0.215 - 0.022 * i
        pf += [(r - 0.06, z), (r, z + 0.014, 0.007), (r, z + 0.036, 0.007), (r - 0.06, z + 0.053)]
    S.append(lathe(pf, 28, cap=False, fillet_segs=2, mat='ceramic'))
    # ---- power bays: capacitor bottles in cradles (gaps 30 / 150), cable drum + junction box beside the console
    for g in (30, 150):
        P = [box((0.30, 0.50 + 0.09 * mk, 0.05), bevel=0.010, segs=1, loc=(1.02 * s, 0, 0.125), mat='metal_dark')]
        k = (2, 3, 4)[mk - 1]
        for i in range(k):
            y = (i - (k - 1) / 2) * 0.165
            h = 0.36 + 0.05 * mk
            r = 0.066
            o = lathe([(0, 0.14), (r + 0.010, 0.14), (r + 0.010, 0.19, 0.005), (r, 0.20), (r, 0.10 + h * 0.60), (r + 0.007, 0.105 + h * 0.60, 0.003), (r + 0.007, 0.11 + h * 0.72, 0.003),
                       (r, 0.115 + h * 0.72), (r, 0.10 + h, 0.022), (0.026, 0.125 + h), (0.026, 0.155 + h, 0.005), (0, 0.155 + h)], 12, fillet_segs=1, loc=(1.02 * s, y, 0), mat='hull_primary')
            assign_faces(o, 'metal_dark', lambda p, n, f: p.z < 0.196)
            assign_faces(o, 'hull_accent', lambda p, n, f, h=h: 0.101 + h * 0.60 < p.z < 0.114 + h * 0.72)
            assign_faces(o, 'metal_bare', lambda p, n, f, h=h: p.z > 0.12 + h)
            P.append(o)
            P.append(pipe([(1.02 * s, y, 0.14 + h), (1.02 * s, y, 0.21 + h), (0.80 * s, y * 0.8, 0.21 + h), (0.56 * s, y * 0.55, 0.60)], 0.014, segs=6, fillet=0.05, fillet_segs=3, mat='copper'))
        w = 0.165 * k + 0.04
        P.append(box((0.03, w, 0.04), bevel=0.006, segs=1, loc=(1.02 * s + 0.088, 0, 0.30), mat='metal_bare'))
        for sy in (-1, 1):
            P.append(box((0.19, 0.026, 0.22), bevel=0.006, segs=1, loc=(1.02 * s, sy * w / 2, 0.23), mat='metal_dark'))
        S.append(place(P, rot=(0, 0, g)))
    S.append(box((0.62, 0.24, 0.045), bevel=0.010, segs=1, loc=(0, -0.90 * s, 0.135), mat='metal_dark'))        # front step
    S.append(armor_plate(rect_points(0.56, 0.06), 0.006, 0.0, loc=(0, -0.975 * s, 0.155), mat='hazard'))
    S.append(armor_plate(rect_points(0.56, 0.115), 0.006, 0.0, loc=(0, -0.875 * s, 0.155), mat='metal_bare'))
    return S


def build_leg(mk, c, L):
    """One buttress along +X, from the anchor foot to the top of the mast."""
    s, th, sp = c['s'], c['th'], L.sp
    W, D = L.W, L.D
    S = [sp.loft(0.0, 1.0, lambda t: rect_sec(W(t), D(t), 0.030 * lerp(1, 0.5, t)), n=17, mat='metal_dark')]
    # armour shells with dark gaps
    t1 = L.t_at(0.66)
    t2, t3, t4 = L.t_at(1.18), L.t_at(1.62), L.t_at(lerp(1.62, c['zm'], 0.52))
    shells = [(0.085, t1), (t1 + 0.022, t2), (t2 + 0.022, t3)] + ([(t3 + 0.022, t4)] if mk >= 2 else [])
    for i, (a, b) in enumerate(shells):
        S.append(sp.loft(a, b, lambda t: channel_sec(W(t), D(t), th * lerp(1, 0.75, t), D(t) * (0.82 - 0.22 * abs(2 * (t - a) / (b - a) - 1) ** 3), 0.045 * lerp(1, .6, t)), n=5, bevel=0.007, segs=1,
                         mat='hull_primary'))
        pts = [(t, sy) for t in (a + 0.018, b - 0.018) for sy in (-1, 1)]
        for t, sy in pts:
            p, _, N = sp.at(t)
            S.append(bolts([sp.point(t, sy * (W(t) / 2 - 0.036), D(t) / 2 + th * lerp(1, .75, t) + 0.002)], r=0.011, normal=N))
        lo, hi = lerp(a, b, 0.20), lerp(a, b, 0.80)
        gl = i == 1
        S.append(sp.loft(lo, hi, lambda t: strip_sec(W(t) * 0.36 + 0.02, 0.012, D(t) / 2 + th * lerp(1, .75, t) + 0.003), n=6, mat='metal_dark'))
        S.append(sp.loft(lo + 0.006, hi - 0.006, lambda t: strip_sec(W(t) * (0.20 if gl else 0.36), 0.012, D(t) / 2 + th * lerp(1, .75, t) + 0.009), n=6,
                         mat='emissive_primary' if gl else 'hull_accent'))
    # cable riser on the inner face
    S.append(pipe([sp.point(t, W(t) * 0.22, -D(t) / 2 - 0.012) for t in (0.10, 0.2, 0.3, 0.42, 0.55, 0.7, 0.85, 0.97)], 0.013, segs=5, curve=True, samples=2, mat='rubber'))
    S.append(pipe([sp.point(t, -W(t) * 0.18, -D(t) / 2 - 0.010) for t in (0.10, 0.2, 0.3, 0.42, 0.55, 0.7, 0.85, 0.97)], 0.011, segs=5, curve=True, samples=2, mat='copper'))
    # anchor foot: slab, clevis cheeks, pin, hazard toe, anchor bolts
    S.append(box((0.54 * s, c['w'] + 0.24, 0.075), bevel=0.014, segs=1, loc=(1.355 * s, 0, 0.0375), mat='metal_dark'))
    S.append(box((0.42 * s, c['w'] + 0.13, 0.05), bevel=0.010, segs=1, loc=(1.32 * s, 0, 0.09), mat='hull_secondary'))
    S.append(bolts([(x * s, sy * (c['w'] / 2 + 0.090), 0.074) for x in (1.17, 1.36, 1.55) for sy in (-1, 1)], r=0.021))
    for sy in (-1, 1):
        y = sy * (c['w'] / 2 + 0.030)
        o = [(1.14 * s, 0.10), (1.50 * s, 0.10), (1.505 * s, 0.17), (1.40 * s, 0.33), (1.28 * s, 0.37), (1.16 * s, 0.33)]
        S.append(extrude_polygon(o, 0.040, plane='XZ', bevel=0.010, segs=1, center=True, loc=(0, y, 0), mat='hull_primary'))
        S.append(cylinder(0.052, 0.036, segs=16, bevel=0.008, bevel_segs=1, axis=(0, sy, 0), loc=(1.29 * s, y + sy * 0.030, 0.225), mat='metal_dark'))
        S.append(cylinder(0.028, 0.024, segs=12, bevel=0.005, bevel_segs=1, axis=(0, sy, 0), loc=(1.29 * s, y + sy * 0.052, 0.225), mat='metal_bare'))
    S.append(wedge((c['w'] * 0.96, 0.13, 0.12), bevel=0.010, rot=(0, 0, 90), loc=(1.50 * s, 0, 0.072), mat='hazard'))
    if mk >= 2:                                             # shock ram from the plinth cap to the leg
        q = sp.point(L.t_at(0.56), 0, -D(0.2) / 2)
        S.append(ram((0.50 * s, 0, 0.30), (q[0], 0, q[2] - 0.10), r=0.036, segs=10))
    if mk == 3:                                             # sector antennas on the outer face, high on the leg
        t = L.t_at(lerp(1.62, c['zm'], 0.78))
        p, T, N = sp.at(t)
        q = off(p, N, D(t) / 2 + 0.05)
        S.append(place([box((0.10, 0.12, 0.05), bevel=0.006, segs=1, mat='metal_dark'),
                        rounded_box((0.165, 0.40, 0.055), 0.03, segs=3, bevel=0.010, loc=(0, 0, 0.045), mat='hull_primary'),
                        inlay(0.27, 0.055, k=0.02, spin=90, loc=(0, 0, 0.071), glow=False)], axis=N, loc=q))
    return S


def build_lattice(mk, c, L):
    """Ring frames and X bracing between the legs, wave-guide in the middle."""
    S = []
    zm, sp = c['zm'], L.sp
    z0 = 0.98
    n = 3 + mk
    zs = [z0]
    for i in range(n):                                      # bays shrink towards the top like a real mast
        zs.append(zs[-1] + (zm - 0.05 - z0) * (1.25 - 0.5 * i / (n - 1)) / n)
    ts = [L.t_at(z) for z in zs]
    ang = LEGS[0]
    for i, t in enumerate(ts):
        k = 0.30
        for sg in (0,):
            a = turn(sp.point(t, L.W(t) * k), ang)
            b = turn(sp.point(t, -L.W(t) * k), ang + 120)
            S.append(strut(a, b, 0.019, 8, 'metal_bare' if i % 2 else 'metal_dark'))
        if i == len(ts) - 1:
            break
        t2 = ts[i + 1]
        w1, w2 = L.W(t) * k, L.W(t2) * k
        S.append(strut(turn(sp.point(t, w1), ang), turn(sp.point(t2, -w2), ang + 120), 0.0135, 6))
        S.append(strut(turn(sp.point(t2, w2), ang), turn(sp.point(t, -w1), ang + 120), 0.0135, 6))
        # gusset where the diagonals cross
        m = [turn(sp.point(t, w1), ang), turn(sp.point(t2, -w2), ang + 120), turn(sp.point(t2, w2), ang), turn(sp.point(t, -w1), ang + 120)]
        k2 = math.dist(m[0], m[3]) / (math.dist(m[0], m[3]) + math.dist(m[1], m[2]))
        q = [lerp(m[0][j], m[1][j], k2) for j in range(3)]
        nn = turn((1, 0, 0.12), ang + 60)
        S.append(cylinder(0.034, 0.016, segs=10, bevel=0.003, bevel_segs=1, axis=nn, loc=q, mat='hull_accent'))
    S = [join(S)]
    radial_array(S[0], 3)
    # wave-guide: light column in ceramic / metal clamps
    top = zm + 0.05
    S.append(lathe([(0.044, 0.95), (0.044, top)], 16, cap=False, mat='emissive_primary'))
    m = 5 + 2 * mk
    for i in range(m):
        z = lerp(1.03, zm - 0.10, i / (m - 1))
        S.append(lathe([(0.040, z - 0.032), (0.070, z - 0.032, 0.006), (0.070, z + 0.032, 0.006), (0.040, z + 0.032)], 16, cap=False, fillet_segs=1, mat='metal_dark' if i % 2 else 'ceramic'))
    S.append(coil(0.095, 0.011, turns=5, pitch=0.048, segs=5, per_turn=13, loc=(0, 0, 1.05), mat='copper'))
    # ladder up the rear leg
    rungs = []
    tl = [lerp(L.t_at(1.75 if mk == 1 else 2.0), 0.985, i / 9) for i in range(10)]
    for sy in (-1, 1):
        rungs.append(pipe([sp.point(t, sy * 0.062, L.D(t) / 2 + 0.062) for t in tl], 0.008, segs=5, mat='metal_bare'))
    for t in tl:
        rungs.append(strut(sp.point(t, 0.062, L.D(t) / 2 + 0.062), sp.point(t, -0.062, L.D(t) / 2 + 0.062), 0.007, 5, 'metal_bare'))
    for t in (tl[1], tl[5], tl[8]):
        for sy in (-1, 1):
            rungs.append(strut(sp.point(t, sy * 0.062, L.D(t) / 2 + 0.062), sp.point(t, sy * 0.03, 0), 0.007, 5))
    S.append(place(rungs, rot=(0, 0, 90)))
    return S


def build_top(mk, c):
    """Static top: gallery, mast post through the slewing head, lantern, projector crown."""
    zm, k = c['zm'], c['lan']
    S = []
    rg = 0.45 + 0.035 * mk
    # ---- gallery: dished platform, plates, railing
    S.append(lathe([(0.10, zm - 0.10), (0.30, zm - 0.10, 0.01), (rg - 0.04, zm - 0.015, 0.01), (rg, zm - 0.010, 0.006), (rg, zm + 0.035, 0.008), (rg - 0.045, zm + 0.040), (0.26, zm + 0.040), (0.10, zm + 0.040)],
                   36, cap=False, fillet_segs=1, mat='metal_dark'))
    for i in range(6):
        S.append(annular(0.285, rg - 0.018, zm + 0.036, zm + 0.056, 60 * i + 3, 60 * i + 57, bevel=0.005, segs=5, mat='hull_primary' if i % 2 else 'hull_secondary'))
    S.append(tube(rg + 0.010, rg - 0.004, 0.030, segs=40, loc=(0, 0, zm + 0.012), mat='hull_accent'))
    rr, hr = rg - 0.022, 0.19
    for i in range(12):
        a = 30 * i + 15
        S.append(strut(polar(rr, a, zm + 0.03), polar(rr + 0.012, a, zm + hr), 0.0075, 6, 'metal_bare'))
    for z, dr, r in ((hr, 0.012, 0.0095), (hr * 0.60, 0.008, 0.006)):
        S.append(torus(rr + dr, r, segs=32, ring_segs=5, loc=(0, 0, zm + z), mat='metal_bare'))
    for i in range(3):                                      # corbels under the gallery
        S.append(place([extrude_polygon([(0.20, zm - 0.24), (0.27, zm - 0.24), (rg - 0.03, zm - 0.03), (0.20, zm - 0.03)], 0.05, plane='XZ', bevel=0.007, segs=1, center=True, mat='hull_secondary')], rot=(0, 0, 30 + 120 * i)))
        S.append(beacon(0.026, loc=polar(rg - 0.035, 90 + 120 * i, zm + 0.056)))
    # ---- bearing race and post up to the lantern
    S.append(lathe([(0.10, zm + 0.03), (0.255, zm + 0.03), (0.255, zm + 0.075, 0.008), (0.20, zm + 0.085), (0.10, zm + 0.085)], 32, cap=False, fillet_segs=2, mat='metal_bare'))
    zl = zm + 0.575 + 1.08 * c['dr']                         # lantern floor; the projector arms clear the turning dishes
    S.append(cylinder(0.075, between=((0, 0, zm), (0, 0, zl)), segs=18, mat='metal_dark'))
    for z in (zl - 0.215, zl - 0.30):
        S.append(lathe([(0.07, z - 0.022), (0.098, z - 0.022, 0.006), (0.098, z + 0.022, 0.006), (0.07, z + 0.022)], 18, cap=False, fillet_segs=1, mat='copper'))
    # ---- lantern: flared cup, ribbed core, cage, roof with finial
    rc, h = 0.19 * k, 0.40 * k
    S.append(lathe([(0.07, zl - 0.17), (0.115, zl - 0.16, 0.01), (0.12, zl - 0.09), (rc * 1.10, zl - 0.03, 0.012), (rc * 1.28, zl - 0.015, 0.008), (rc * 1.28, zl + 0.030, 0.010), (rc * 1.02, zl + 0.045), (0.05, zl + 0.045)],
                   32, cap=False, fillet_segs=1, mat='hull_primary'))
    S.append(tube(rc * 1.30, rc * 1.2, 0.016, segs=32, loc=(0, 0, zl + 0.007), mat='hull_accent'))
    nf = 5
    pf = [(0.03, zl + 0.045)]                               # Fresnel barrel: stacked lens rings bulging at the middle
    for i in range(nf):
        z0, z1 = zl + 0.05 + (h - 0.06) * i / nf, zl + 0.05 + (h - 0.06) * (i + 1) / nf
        m = math.sin(math.pi * (i + 0.5) / nf)
        r = rc * lerp(0.50, 0.80, m)
        pf += [(r * 0.86, z0 + 0.002), (r, lerp(z0, z1, 0.30)), (r, lerp(z0, z1, 0.70)), (r * 0.86, z1 - 0.002)]
    pf.append((0.03, zl + h - 0.01))
    S.append(lathe(pf, 28, cap=False, smooth=40, mat='emissive_primary'))
    for i in range(1, nf):                                  # dark lens frames keep the core from blowing out to one white blob
        z = zl + 0.05 + (h - 0.06) * i / nf
        r = rc * lerp(0.50, 0.80, math.sin(math.pi * i / nf)) * 1.02
        S.append(lathe([(r * 0.8, z - 0.008), (r, z - 0.008), (r, z + 0.008), (r * 0.8, z + 0.008)], 24, cap=False, mat='metal_dark'))
    zc = zl + 0.045 + h * 0.5
    nr = 5 + mk
    for i in range(nr):                                     # cage ribs bowed outwards
        rib = sweep(rect_points(0.026, 0.034), [(rc * 1.10, 0, zl + 0.02), (rc * 1.20, 0, zl + h * 0.35), (rc * 1.20, 0, zl + h * 0.70), (rc * 0.98, 0, zl + h + 0.02)], curve=True, samples=3, up=(0, 1, 0), mat='metal_dark')
        S.append(xform(rib, rot=(0, 0, 360 / nr * i + 90)))
    S.append(torus(rc * 1.205, 0.010, segs=28, ring_segs=5, loc=(0, 0, zl + h * 0.53), mat='metal_bare'))
    zt = zl + h
    S.append(lathe([(0.03, zt - 0.015), (rc * 1.20, zt - 0.010, 0.006), (rc * 1.32, zt + 0.012, 0.008), (rc * 1.28, zt + 0.045, 0.010), (rc * 0.80, zt + 0.115, 0.02), (rc * 0.42, zt + 0.150), (rc * 0.42, zt + 0.185, 0.008),
                    (rc * 0.24, zt + 0.205), (0, zt + 0.205)], 28, cap=False, fillet_segs=2, mat='hull_primary'))
    for i in range(nr):
        n = turn((0.55, 0, 0.83), 360 / nr * (i + 0.5) + 90)
        S.append(inlay(0.105 * k, 0.050 * k, k=0.012, axis=n, spin=90, loc=turn((rc * 1.03, 0, zt + 0.087), 360 / nr * (i + 0.5) + 90)))
    S.append(torus(rc * 0.44, 0.012, segs=20, ring_segs=6, loc=(0, 0, zt + 0.168), mat='metal_bare'))
    # finial: tapered spike with corona rings
    zs = zt + 0.20
    H = 0.50 + 0.10 * mk
    S.append(lathe([(0.030, zs), (0.022, zs + H * 0.45), (0.012, zs + H * 0.5), (0.006, zs + H - 0.04), (0, zs + H - 0.04)], 10, cap=False, mat='metal_bare'))
    for i in range(1 + mk):
        S.append(torus(0.062 - 0.010 * i, 0.0085, segs=18, ring_segs=6, loc=(0, 0, zs + 0.09 + 0.07 * i), mat='copper'))
        S.append(cylinder(0.060 - 0.010 * i, 0.006, segs=6, loc=(0, 0, zs + 0.09 + 0.07 * i), mat='metal_dark'))
    S.append(beacon(0.017, loc=(0, 0, zs + H - 0.05)))
    # ---- projector crown: arms with emitter heads that throw the holo rings upwards
    na = 3 if mk == 1 else (4 if mk == 2 else 6)
    ra = c['holo'][0][0]
    for i in range(na):
        ri = c['holo'][min(mk - 1, i % mk) if mk > 1 else 0][0] if mk > 1 else ra
        zb = zl - 0.10
        P = [extrude_polygon([(0.09, zb - 0.055), (0.09, zb + 0.035), (ri * 0.55, zb + 0.055), (ri - 0.02, zb + 0.030), (ri - 0.02, zb - 0.012), (ri * 0.5, zb - 0.010)], 0.040, plane='XZ', center=True, bevel=0.005, segs=1,
                             mat='hull_secondary'),
             armor_plate(slit(ri * 0.50, 0.030, k=0.012), 0.010, 0.003, segs=1, loc=(ri * 0.52, 0, zb + 0.047), axis=(0.03, 0, 1), spin=0, mat='hull_primary'),
             lathe([(0, -0.045), (0.034, -0.040, 0.006), (0.048, -0.005, 0.006), (0.048, 0.040, 0.006), (0.036, 0.046), (0.030, 0.030), (0, 0.030)], 12, fillet_segs=1, loc=(ri, 0, zb + 0.010), mat='metal_dark'),
             lathe([(0.029, 0.034), (0.018, 0.047), (0, 0.052)], 14, cap=False, smooth=80, loc=(ri, 0, zb + 0.010), mat='emissive_primary')]
        S.append(place(P, rot=(0, 0, 90 + 360 / na * i)))
    return S, zl, zc


def build_dish(R):
    """Parabolic dish at the origin looking along +Z; its mount faces -Z."""
    dp = R * 0.40
    n = 7
    ins = [(R * (n - i) / n, dp * ((n - i) / n) ** 2) for i in range(n)] + [(0, 0)]
    outer = [(0, -0.022)] + [(R * i / n, dp * (i / n) ** 2 - 0.022) for i in range(1, n)] + [(R + 0.004, dp - 0.020)]
    sh = lathe(outer + ins, 32, smooth=40, mat='hull_primary')
    assign_faces(sh, 'hull_secondary', lambda p, nn, f: nn.z < 0.1 or 0.40 * R < math.hypot(p.x, p.y) < 0.58 * R)
    S = [sh]
    S.append(lathe([(R - 0.020, dp - 0.020), (R + 0.014, dp - 0.026, 0.006), (R + 0.018, dp + 0.012, 0.007), (R - 0.012, dp + 0.012, 0.005)], 32, closed=True, fillet_segs=1, mat='hull_accent'))
    seam = loft([[(R * q, sy * 0.0045, dp * q * q + dz) for sy, dz in ((-1, -0.004), (1, -0.004), (1, 0.0045), (-1, 0.0045))] for q in (0.16, 0.38, 0.60, 0.80, 0.96)], mat='metal_dark')
    radial_array(seam, 8)                                  # petal seams give the bowl its depth
    S.append(seam)
    S.append(tube(R * 0.575, R * 0.555, 0.010, segs=32, loc=(0, 0, dp * 0.32 + 0.002), mat='metal_bare'))
    rib = extrude_polygon([(0.08, -0.075), (R * 0.45, -0.030 + dp * 0.10), (R * 0.97, dp - 0.045), (R * 0.97, dp - 0.018), (R * 0.45, dp * 0.20 - 0.015), (0.08, -0.018)], 0.016, plane='XZ', center=True, mat='metal_dark')
    radial_array(rib, 6)

    S.append(rib)
    S.append(lathe([(0, -0.115), (0.085, -0.115, 0.008), (0.105, -0.075, 0.008), (0.105, -0.020, 0.006), (0, -0.018)], 20, fillet_segs=1, mat='metal_dark'))
    # feed horn on three struts
    zf = dp + R * 0.36
    for a in (90, 210, 330):
        S.append(strut(polar(R * 0.80, a, dp * 0.64), polar(0.035, a, zf + 0.01), 0.0085, 6, 'metal_bare'))
    S.append(lathe([(0.026, zf - 0.060), (0.046, zf - 0.070, 0.004), (0.050, zf - 0.050, 0.004), (0.032, zf - 0.010), (0.036, zf + 0.045, 0.008), (0, zf + 0.055)], 16, cap=False, fillet_segs=1, mat='metal_dark'))
    S.append(lathe([(0, zf - 0.078), (0.018, zf - 0.074), (0.034, zf - 0.060), (0.028, zf - 0.050)], 14, cap=False, smooth=70, mat='emissive_primary'))
    S.append(lathe([(0.052, 0.012), (0.052, 0.040, 0.006), (0.030, 0.050), (0, 0.050)], 16, cap=False, mat='metal_dark'))
    S.append(lathe([(0.076, 0.012), (0.076, 0.020), (0.058, 0.020), (0.058, 0.012)], 20, cap=False, mat='emissive_primary'))
    return S, zf


def build_head(mk, c):
    """Slewing antenna head: hub drum, dishes on yokes, phased-array panels between them."""
    zm, R = c['zm'], c['dr']
    zh = zm + 0.36
    S, feeds = [], []
    S.append(lathe([(0.085, zm + 0.088), (0.235, zm + 0.088, 0.008), (0.235, zm + 0.13, 0.008), (0.175, zm + 0.16, 0.008), (0.165, zm + 0.50, 0.012), (0.195, zm + 0.525, 0.006), (0.195, zm + 0.565, 0.010),
                    (0.110, zm + 0.60, 0.010), (0.085, zm + 0.60)], 30, cap=False, fillet_segs=1, mat='hull_secondary'))
    S.append(tube(0.205, 0.19, 0.022, segs=32, loc=(0, 0, zm + 0.545), mat='hull_accent'))
    S.append(gear_ring(0.232, teeth=26, depth=0.018, height=0.026, width=0.03, loc=(0, 0, zm + 0.109), mat='metal_bare'))
    el = 28.0
    for a in c['dishes']:
        D, zf = build_dish(R)
        d0 = c['reach']
        ax = (math.cos(math.radians(el)), 0, math.sin(math.radians(el)))
        P = [xform(join(D), axis=ax, loc=(d0, 0, zh + 0.02))]
        back = off((d0, 0, zh + 0.02), ax, -0.10)
        for sy in (-1, 1):                                  # yoke cheeks + trunnion
            P.append(extrude_polygon([(0.13, zh - 0.12), (0.13, zh + 0.11), (back[0] - 0.03, zh + 0.055), (back[0] + 0.045, back[2] + 0.01), (back[0] + 0.02, back[2] - 0.05), (back[0] - 0.05, zh - 0.10)], 0.026, plane='XZ',
                                     center=True, bevel=0.005, segs=1, loc=(0, sy * 0.085, 0), mat='hull_primary'))
            P.append(cylinder(0.036, 0.022, segs=14, bevel=0.005, bevel_segs=1, axis=(0, sy, 0), loc=(back[0], sy * 0.103, back[2]), mat='metal_bare'))
        P.append(cylinder(0.024, 0.20, segs=10, axis=(0, 1, 0), loc=back, mat='metal_bare'))
        P.append(ram((0.17, 0, zm + 0.19), (d0 + 0.055, 0, zh - 0.10), r=0.022, segs=10))
        S.append(place(P, rot=(0, 0, a)))
        f = off((d0, 0, zh + 0.02), ax, zf)
        feeds.append(turn(f, a))
    for a in c['panels']:                                   # phased-array panel: tray, 2 x 4 tiles, hood
        pw, ph = 0.34, 0.40 + 0.02 * mk
        P = [rounded_box((pw, ph, 0.045), 0.025, segs=2, bevel=0.008, bevel_segs=1, loc=(0, 0, 0), mat='hull_primary'),
             box((pw - 0.055, ph - 0.055, 0.012), loc=(0, 0, 0.022), mat='carbon')]
        for ix in range(3):
            for iy in range(4):
                P.append(armor_plate(cut_rect_points(0.080, 0.080, 0.014), 0.012, 0.0, loc=((ix - 1) * 0.093, (iy - 1.5) * 0.093 * ph / 0.42, 0.026), mat='hull_accent' if (ix + iy) % 2 else 'metal_bare'))
        P.append(heat_sink((pw * 0.7, ph * 0.6, 0.05), fins=6, rot=(180, 0, 0), loc=(0, 0, -0.018)))
        P.append(strip_light(pw * 0.72, 0.026, 0.010, rot=(-90, 0, 0), loc=(0, ph / 2 - 0.003, 0.0)))
        n = (math.cos(math.radians(14)), 0, math.sin(math.radians(14)))
        q = (0.37, 0, zh + 0.02)
        P = [place(P, axis=n, loc=q), box((0.20, 0.09, 0.10), bevel=0.010, segs=1, loc=(0.235, 0, zh), mat='metal_dark')]
        S.append(place(P, rot=(0, 0, a)))
    for i in range(c['whips']):                             # whip antennas on the hub shoulder
        a = c['panels'][i % len(c['panels'])] + 28
        S.append(whip(0.30 + 0.03 * mk, axis=turn((0.9, 0, 1), a), loc=polar(0.165, a, zm + 0.555)))
    return S, feeds


def build_holo(i, R):
    """Segmented light ring: long arcs, a thin inner dashed ring and inward chevrons."""
    G = []
    n = 3 + i
    for k in range(n):
        a = 360 / n * k
        h = 180 / n - 7
        w = 0.017 if i % 2 else 0.010                       # wide and fine rings alternate
        G.append(lathe([(R - w, -0.006), (R + w, -0.006), (R + w, 0.006), (R - w, 0.006)], max(6, int(h / 3.2)), closed=True, arc=(a - h, a + h), mat='emissive_primary'))
        # chevron marker in the gap, pointing outwards
        ch = extrude_polygon([(R + 0.035, 0), (R - 0.012, 0.034), (R - 0.034, 0.034), (R + 0.010, 0), (R - 0.034, -0.034), (R - 0.012, -0.034)], 0.010, center=True, mat='emissive_primary')
        G.append(xform(ch, rot=(0, 0, a + 180 / n)))
        for j in range(5):                                  # inner scale ticks
            b = a - h * 0.62 + h * 1.24 * j / 4
            G.append(xform(box((0.034 if j % 2 else 0.052, 0.009, 0.007), loc=(R - 0.052, 0, 0), mat='emissive_primary'), rot=(0, 0, b)))
    return G


def build(mk):
    c = CFG[mk]
    r = root(f'tower_beacon_mk{mk}')
    L = Leg(c)
    S = build_foundation(mk, c)
    S.append(arrayed(build_leg(mk, c, L), LEGS))
    S += build_lattice(mk, c, L)
    T, zl, zc = build_top(mk, c)
    base = join(S + T)
    glow = extract_material(base, 'emissive_primary')
    warn = extract_material(base, 'emissive_secondary')
    lant = extract_faces(glow, lambda p, n, f: p.z > zl - 0.2)
    part('base', base, parent=r)
    part('glow_mast', glow, parent=r, origin=(0, 0, 1.0))
    part('glow_lantern', lant, parent=r, origin=(0, 0, zc))
    part('glow_warn', warn, parent=r, origin=(0, 0, c['zm']))
    P = (0, 0, c['zm'] + 0.088)
    yaw = empty('yaw', P, parent=r)
    H, feeds = build_head(mk, c)
    head = join(H)
    hg = extract_material(head, 'emissive_primary')
    ht = extract_material(head, 'emissive_secondary')       # antenna tips stay with the head
    e = empty('spin_head', P, parent=yaw, props={'axis': 'Z', 'speed': 0.5})
    part('head_body', [head] + ([ht] if ht else []), parent=e, origin=P)
    part('glow_head', hg, parent=e, origin=P)
    for i, f in enumerate(feeds, 1):
        empty(f'fx_dish{i}', f, parent=e)
    for i, (R, sp) in enumerate(c['holo'], 1):
        q = (0, 0, zl + 0.07 + 0.13 * (i - 1))
        an = empty(f'anim_holo{i}', q, parent=r, props={'motion': 'slide', 'axis': 'Z', 'dist': 0.10 + 0.05 * (i - 1)})
        s = empty(f'spin_holo{i}', q, parent=an, props={'axis': 'Z', 'speed': sp})
        part(f'glow_holo{i}', [xform(o, loc=q) for o in build_holo(i, R)], parent=s, origin=q)
    empty('fx_main', (0, 0, zc), parent=r)
    empty('fx_vent', turn((0.62 * c['s'], 0, 0.45), 30), parent=r)
    return r


if __name__ == '__main__':
    tame_bake([('head_body', 'hull_primary', 0.75, 0.45, 0.15), ('head_body', 'hull_secondary', 0.6, 0.6, 0.3), ('head_body', 'hull_accent', 0.0, 0.4, 1.0)])
    for mk in (1, 2, 3):
        name = f'tower_beacon_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0xe0a845, 0xffd27a)                       # Beacon gold (preview tint only)
        finish(build(mk), name, kind='tower', focus=(0, 0, CFG[mk]['zm'] + 0.55), zoom=2.4)
