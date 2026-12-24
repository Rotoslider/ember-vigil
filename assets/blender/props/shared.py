"""Shared props that dress the terrain of every biome -> public/models/prop_shared_*.glb

    crate_a   armoured cargo case            crate_b   power-cell rack (glowing canisters)
    barrels   fuel drum cluster on a pallet  dish      derelict comms dish, 12 m, dish turns slowly
    dropship  crashed Vigil dropship, 18 m, broken amidships with its frames exposed

The first three are instanced a dozen times or more per map, so they stay near 2k triangles.

    .tools/blender/blender -b --python assets/blender/props/shared.py -- --only dropship
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'kit'))
from _kit_blocks_common import *  # noqa: E402,F401,F403

SLIM = {'pipe': 'metal_dark', 'plate_trim': 'metal_dark', 'carbon': 'rubber', 'grating': 'metal_dark'}


# ================================================================================= skin panels
def panels(quads, gap=0.03, t=0.05, c=0.014, inner='metal_dark'):
    """Hull skin.  ``quads`` = [(four outer corners, counter-clockwise from outside, material)].  Every quad becomes its own
    plate - inset by ``gap``, chamfered by ``c``, ``t`` thick - for about 20 triangles.  One object per material."""
    by = {}
    for q, m in quads:
        q = [V(p) for p in q]
        n = (q[2] - q[0]).cross(q[3] - q[1])
        if n.length < 1e-9:
            continue
        n.normalize()

        def inset(d):
            out = []
            for i in range(4):
                a, p, b = q[i - 1], q[i], q[(i + 1) % 4]
                e0, e1 = (a - p), (b - p)
                l0, l1 = max(e0.length, 1e-6), max(e1.length, 1e-6)
                out.append(p + e0 / l0 * min(d, l0 * 0.4) + e1 / l1 * min(d, l1 * 0.4))
            return out
        rings = [inset(gap + c), [p - n * c for p in inset(gap)], [p - n * t for p in inset(gap)]]
        vs, fs, fi = by.setdefault(m, ([], [], None))
        vi, fj, _ = by.setdefault(inner, ([], [], None))
        k = len(vs)
        for r_ in rings:
            vs += [tuple(p) for p in r_]
        fs.append((k, k + 1, k + 2, k + 3))
        for j in (0, 4):
            for i in range(4):
                i2 = (i + 1) % 4
                fs.append((k + j + i, k + j + 4 + i, k + j + 4 + i2, k + j + i2))
        k = len(vi)
        vi += [tuple(p) for p in rings[2]]
        fj.append((k + 3, k + 2, k + 1, k))
    out = []
    for m, (vs, fs, _) in by.items():
        o = mesh_object('skin', vs, fs)
        shade(o)
        assign(o, m)
        out.append(o)
    return out


# ================================================================================= small props
def crate_a(r):
    """Armoured cargo case, 1.8 x 1.2 x 1.15 m: ribbed shell, corner bumpers, latches, status bar."""
    L, W, H = 1.72, 1.16, 1.02
    z0 = 0.10
    S = []
    prof = [(-W / 2 + 0.10, z0), (-W / 2, z0 + 0.10), (-W / 2, H - 0.10), (-W / 2 + 0.10, H), (W / 2 - 0.10, H), (W / 2, H - 0.10), (W / 2, z0 + 0.10), (W / 2 - 0.10, z0)]
    core = extrude_polygon(prof, L, plane='YZ', mat='hull_secondary')
    S.append(face_plates(core, inset=0.05, thickness=0.03, chamfer=0.01, segs=1, cut=0.06, min_area=0.2, select=lambda c, n, a: n.z > -0.5))
    S.append(core)
    for sx in (-1, 1):                                   # end frames and corner bumpers
        hoop = [(y * 1.07, H / 2 + (z - H / 2) * 1.08) for y, z in prof]
        S.append(extrude_polygon(hoop, 0.13, plane='YZ', loc=(sx * (L / 2 - 0.03), 0, 0), bevel=0.016, segs=1, mat='metal_dark'))
        S.append(bx((0.04, W * 0.62, H * 0.52), (sx * (L / 2 + 0.035), 0, H / 2 + 0.04), 'hull_primary', 0.012))
        S.append(bx((0.03, 0.44, 0.10), (sx * (L / 2 + 0.05), 0, H * 0.32), 'hazard', 0))
        S.append(handle((sx * (L / 2 + 0.05), -0.18, 0.72), (sx * (L / 2 + 0.05), 0.18, 0.72), standoff=0.07, r=0.018, normal=(sx, 0, 0), segs=5, feet=False))
        for sy in (-1, 1):
            S.append(bx((0.30, 0.22, 0.14), (sx * (L / 2 - 0.16), sy * (W / 2 - 0.13), 0.06), 'rubber', 0.02))
    for x in (-0.36, 0.36):                              # wrap straps with latches
        hoop = [(y * 1.05, H / 2 + (z - H / 2) * 1.075) for y, z in prof]
        S.append(extrude_polygon(hoop, 0.10, plane='YZ', loc=(x, 0, 0), bevel=0.010, segs=1, mat='metal_dark'))
        for sy in (-1, 1):
            S.append(bx((0.13, 0.05, 0.20), (x, sy * (W / 2 + 0.035), H * 0.70), 'metal_bare', 0.012))
            S.append(bx((0.07, 0.03, 0.08), (x, sy * (W / 2 + 0.065), H * 0.65), 'hull_accent', 0))
    S.append(bx((0.50, W * 0.55, 0.03), (0, 0, H + 0.035), 'hull_accent', 0.01))
    S.append(bx((0.32, 0.05, 0.03), (0, -0.16, H + 0.048), 'light_strip', 0))
    S.append(bx((0.32, 0.20, 0.02), (0, 0.10, H + 0.048), 'metal_dark', 0))
    S.append(bx((0.34, 0.03, 0.20), (0, -W / 2 - 0.032, 0.62), 'metal_dark', 0.008))
    S.append(bx((0.26, 0.02, 0.05), (0, -W / 2 - 0.046, 0.65), 'light_strip', 0))
    part('body', slim(S, SLIM), parent=r)


def crate_b(r):
    """Power-cell rack: tubular cage on skids holding four upright canisters with glowing windows."""
    L, W, H = 1.36, 1.36, 1.30
    S = [bx((L, W, 0.10), (0, 0, 0.20), 'metal_dark', 0.02), bx((L - 0.1, W - 0.1, 0.03), (0, 0, 0.262), 'grating', 0)]
    for sy in (-1, 1):
        S.append(bx((L + 0.16, 0.18, 0.18), (0, sy * (W / 2 - 0.16), 0.07), 'hazard', 0.02))
    a, b = L / 2 - 0.05, W / 2 - 0.05
    cor = [(-a, -b), (a, -b), (a, b), (-a, b)]
    for x, y in cor:
        S.append(bx((0.09, 0.09, H - 0.2), (x, y, 0.2 + (H - 0.2) / 2), 'hull_primary', 0.014))
        S.append(bx((0.15, 0.15, 0.10), (x, y, H), 'metal_dark', 0.02))
    for i in range(4):
        (x0, y0), (x1, y1) = cor[i], cor[(i + 1) % 4]
        S.append(beam((x0, y0, H - 0.01), (x1, y1, H - 0.01), 0.07, 0.07, 'hull_primary', 0.012))
        S.append(beam((x0, y0, 0.66), (x1, y1, 0.66), 0.045, 0.045, 'metal_dark'))
    for i, (x, y) in enumerate(((-0.29, -0.29), (0.30, -0.28), (0.28, 0.30), (-0.30, 0.29))):
        h = 1.22 if i != 1 else 0.98
        R = 0.255
        S.append(lathe([(R, 0.25), (R, 0.44), (R - 0.03, 0.46), (R - 0.03, 0.50), (R - 0.03, 0.78), (R - 0.03, h - 0.22), (R, h - 0.20), (R, h - 0.06), (R - 0.05, h), (0.10, h + 0.01), (0.10, h + 0.08), (0, h + 0.08)], 16,
                       loc=(x, y, 0), mat='hull_secondary' if i % 2 else 'hull_primary'))
        for k in range(4):                               # windows between the cage ribs of the cell
            q = math.radians(90 * k + 45)
            S.append(bx((0.02, 0.07, h - 0.80), (x + (R - 0.028) * math.cos(q), y + (R - 0.028) * math.sin(q), h / 2 + 0.13), 'light_strip', 0, rot=(0, 0, 90 * k + 45)))
        S.append(lathe([(R - 0.02, h - 0.17), (R + 0.012, h - 0.16), (R + 0.012, h - 0.10), (R - 0.02, h - 0.09)], 16, cap=False, loc=(x, y, 0), mat='hull_accent'))
        S.append(bx((0.26, 0.05, 0.05), (x, y, h + 0.09), 'metal_bare', 0, rot=(0, 0, 25 + 70 * i)))
    S.append(pipe([(-0.29, -0.29, 1.32), (-0.1, -0.1, 1.42), (0.12, 0.14, 1.44), (0.28, 0.30, 1.32)], 0.03, segs=5, curve=True, samples=3, mat='rubber'))
    S.append(bx((0.42, 0.05, 0.28), (0, -W / 2 - 0.0, 0.80), 'metal_dark', 0.012))
    S.append(bx((0.30, 0.02, 0.14), (0, -W / 2 - 0.03, 0.83), 'screen', 0))
    part('body', slim(S, SLIM), parent=r)


def drum(mat_, band='metal_dark'):
    R, H = 0.33, 0.98
    P = [lathe([(R + 0.012, 0), (R + 0.012, 0.04), (R - 0.005, 0.055), (R - 0.005, 0.30), (R + 0.018, 0.33), (R - 0.005, 0.36), (R - 0.005, 0.62), (R + 0.018, 0.65), (R - 0.005, 0.68),
                (R - 0.005, H - 0.055), (R + 0.012, H - 0.04), (R + 0.012, H), (R - 0.03, H), (R - 0.03, H - 0.035), (0, H - 0.035)], 14, mat=mat_),
         cylinder(0.05, 0.04, segs=8, loc=(0.18, 0.05, H - 0.02), mat='metal_bare'), cylinder(0.03, 0.03, segs=6, loc=(-0.2, -0.04, H - 0.02), mat='metal_bare')]
    assign_faces(P[0], band, lambda c, n, f: 0.37 < c.z < 0.61 and band != 'metal_dark')
    return join(P)


def barrels(r):
    """Fuel drums: four on a pallet with a strap, one tipped over beside it, one standing apart."""
    S = []
    for y in (-0.62, 0, 0.62):
        S.append(bx((1.62, 0.12, 0.12), (0, y, 0.06), 'metal_dark', 0))
    for i in range(6):
        S.append(bx((0.22, 1.48, 0.04), (-0.675 + i * 0.27, 0, 0.14), 'hull_secondary', 0.008))
    for x, y, m, b, rot in ((-0.36, -0.36, 'hull_accent', 'hazard', 20), (0.36, -0.35, 'hull_primary', 'hull_accent', 100), (-0.35, 0.37, 'hull_primary', 'hull_accent', 210), (0.37, 0.36, 'hull_accent', 'hazard', 300)):
        S.append(xform(drum(m, b), rot=(0, 0, rot), loc=(x, y, 0.16)))
    S.append(xform(drum('metal_bare', 'hull_accent'), rot=(0, 0, 40), loc=(0.02, 0.0, 1.135)))
    ring = fillet_path([(-0.72, -0.71), (0.72, -0.71), (0.72, 0.72), (-0.72, 0.72)], 0.30, 3, closed=True)
    S.append(sweep([(-0.008, -0.04), (0.010, -0.04), (0.010, 0.04), (-0.008, 0.04)], [(x, y, 0.94) for x, y in ring], closed=True, mat='rubber'))
    S.append(bx((0.16, 0.05, 0.12), (0.1, -0.725, 0.94), 'metal_bare', 0.01))
    S.append(xform(drum('hull_primary', 'hazard'), rot=(0, 90, 0), loc=(-0.6, 0, 0)))
    xform(S[-1], rot=(0, 0, -24), loc=(0.35, -1.28, 0.335))
    S.append(xform(drum('hull_accent', 'hazard'), rot=(0, 0, 70), loc=(1.28, 0.30, -0.01)))
    S.append(pipe([(1.28, 0.30, 1.0), (1.36, 0.22, 1.30), (1.52, 0.10, 1.12), (1.60, -0.02, 0.5), (1.5, -0.3, 0.04), (1.15, -0.55, 0.035), (0.95, -0.3, 0.035)], 0.03, segs=6, curve=True, samples=4, mat='rubber'))
    S.append(cy(0.045, 0.26, (1.28, 0.30, 1.08), 'metal_bare', 8, 0))
    part('body', slim(S, SLIM), parent=r)


# ================================================================================= comms dish
def dish_landmark(r):
    """Derelict deep-space dish.  Everything above the azimuth bearing is ``spin_dish``."""
    rng = random.Random(4)
    S = []
    # ---- foundation and drum tower
    S.append(extrude_polygon(circle_points(3.5, 8, start=22.5), 0.95, bevel=0.06, segs=1, loc=(0, 0, -0.55), mat='concrete'))
    S.append(extrude_polygon(circle_points(2.7, 8, start=22.5), 0.28, bevel=0.05, segs=1, loc=(0, 0, 0.38), mat='concrete'))
    S.append(bolt_circle(2.45, 16, r=0.07, loc=(0, 0, 0.65)))
    S.append(lathe([(2.05, 0.62), (2.05, 0.92), (1.80, 1.02), (1.62, 2.2), (1.45, 3.4), (1.40, 3.75), (1.78, 4.00), (1.78, 4.24), (0, 4.24)], 32, mat='hull_secondary'))
    slope = math.degrees(math.atan2(0.35, 2.4))
    for k in range(8):                                   # conical armour staves, one hatch
        a = 45 * k - 90
        for z, h, ra, rb in ((1.08, 1.15, 1.795, 1.63), (2.33, 1.0, 1.605, 1.46)):
            if k == 3 and z > 2:
                continue
            S.append(arc_plate(ra, 0.06, a - 19.5, a + 19.5, h, z=z, r_top=rb, bevel=0.014, segs=5, mat='hull_primary' if (k, z > 2) != (5, True) else 'hull_accent'))
    S.append(bx((0.92, 0.16, 1.55), (0, -1.80, 1.45), 'metal_dark', 0.03, rot=(-slope, 0, 0)))          # door + stair
    S.append(bx((0.70, 0.12, 1.34), (0, -1.86, 1.43), 'hull_accent', 0.02, rot=(-slope, 0, 0)))
    S.append(bx((0.56, 0.05, 0.07), (0, -2.02, 2.34), 'light_strip', 0))
    for y, z in ((-2.66, 0.53), (-3.42, 0.27), (-3.78, 0.12)):
        S.append(bx((1.25, 0.36, 0.08), (0, y, z), 'metal_bare', 0.012))
    for sx in (-1, 1):
        S.append(beam((sx * 0.64, -3.1, 0.40), (sx * 0.64, -4.0, 0.0), 0.06, 0.16, 'metal_dark'))
        S.append(pipe([(sx * 0.64, -2.40, 0.6), (sx * 0.64, -2.40, 1.62), (sx * 0.64, -3.85, 1.0), (sx * 0.64, -3.85, 0.05)], 0.03, segs=6, fillet=0.12, fillet_segs=2, mat='metal_bare'))
    # service ring under the bearing
    S.append(tube(2.62, 1.40, 0.08, segs=28, loc=(0, 0, 3.72), mat='grating'))
    S.append(tube(2.66, 2.58, 0.18, segs=28, loc=(0, 0, 3.72), mat='metal_dark'))
    pts = [(2.6 * math.cos(math.radians(a)), 2.6 * math.sin(math.radians(a))) for a in range(-60, 241, 20)]
    S += guard_rail(pts, 3.78, h=0.95, mat='metal_bare', r=0.03)
    for a in range(0, 360, 45):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        S.append(beam((2.5 * ca, 2.5 * sa, 3.66), (1.52 * ca, 1.52 * sa, 2.75), 0.09, 0.09))
    S += ladder(1.21, -1.21, 0.62, 4.6, n=(0.7071, -0.7071, 0), w=0.5, step=0.36, standoff=0.62)
    S.append(gear_ring(1.66, teeth=44, depth=0.07, height=0.16, width=0.14, loc=(0, 0, 4.33), mat='metal_bare'))
    for a in (60, 240):
        S.append(cylinder(0.2, 0.9, segs=12, loc=(1.95 * math.cos(math.radians(a)), 1.95 * math.sin(math.radians(a)), 4.15), mat='metal_dark'))
    # ground kit: generator hut, cable trunk
    S.append(cabinet((-2.35, 1.2, 0.40), (1.3, 0.85, 1.5), face='-X', body='hull_primary'))
    S.append(pipe([(-1.9, 0.9, 0.9), (-1.6, 0.8, 1.2), (-1.55, 0.72, 2.4), (-1.35, 0.65, 3.7)], 0.07, segs=8, curve=True, samples=4, mat='rubber'))
    # ---- turning head: turntable, yoke, drives
    T = []
    T.append(lathe([(0, 4.24), (1.60, 4.26), (1.60, 4.40), (1.72, 4.44), (1.72, 4.62), (1.55, 4.72), (0, 4.72)], 32, mat='metal_dark'))
    T.append(bx((2.7, 2.0, 0.55), (0, 0.1, 4.96), 'hull_secondary', 0.08))
    T.append(bx((1.5, 2.12, 0.34), (0, 0.1, 4.98), 'hull_accent', 0.03))
    piv = V((0, 0.0, 7.25))
    for sx in (-1, 1):
        arm = extrude_polygon([(-0.95, 4.8), (1.15, 4.8), (0.62, 7.55), (0.35, 7.85), (-0.35, 7.85), (-0.62, 7.55)], 0.42, plane='YZ', loc=(sx * 1.35, 0, 0), mat='hull_secondary')
        T.append(face_plates(arm, inset=0.09, thickness=0.05, chamfer=0.015, segs=1, cut=0.12, select=lambda c, n, a, s=sx: n.x * s > 0.5 or abs(n.y) > 0.6))
        T.append(arm)
        T.append(cylinder(0.52, 0.34, segs=20, bevel=0.03, bevel_segs=1, axis=(1, 0, 0), loc=(sx * 1.52, 0, piv.z), mat='metal_dark'))
        T.append(cylinder(0.30, 0.2, segs=16, bevel=0.03, bevel_segs=1, axis=(1, 0, 0), loc=(sx * 1.70, 0, piv.z), mat='hull_accent'))
        T.append(bolt_circle(0.42, 8, r=0.045, axis=(sx, 0, 0), loc=(sx * 1.685, 0, piv.z)))
    # ---- reflector in its own frame (opens along +Z), then tilted
    R0, DEP, N = 4.55, 1.35, 24
    f = lambda q: DEP * (q / R0) ** 2
    rad = [0.62, 1.7, 2.75, 3.7, R0]
    quads = []
    gone = {(5, 3), (6, 3), (6, 2), (17, 3)}             # weather-torn panels show the back structure
    for k in range(N):
        a0, a1 = 2 * math.pi * k / N, 2 * math.pi * (k + 1) / N
        for j in range(4):
            if (k, j) in gone:
                continue
            p = [(rr * math.cos(a), rr * math.sin(a), f(rr)) for rr, a in ((rad[j], a0), (rad[j + 1], a0), (rad[j + 1], a1), (rad[j], a1))]
            quads.append((p, 'hull_accent' if j == 3 and k % 6 == 1 else 'hull_primary'))
    D = panels(quads, gap=0.022, t=0.05, c=0.010, inner='hull_secondary')
    D.append(lathe([(0, 0.02), (0.6, 0.02), (0.66, 0.06), (0.60, 0.12), (0.30, 0.20), (0, 0.20)], 20, mat='metal_dark'))
    for rr, w in ((R0 - 0.02, 0.09), (2.75, 0.08), (1.7, 0.07)):
        z = f(rr) - 0.13
        D.append(lathe([(rr - w, z - w), (rr + w, z - w), (rr + w, z + w * 0.4), (rr - w, z + w * 0.4)], 48, closed=True, mat='metal_dark'))
    for k in range(12):                                  # back trusses
        a = 2 * math.pi * (k + 0.5) / 12
        q = lambda rr, z: (rr * math.cos(a), rr * math.sin(a), z)
        lowr = [q(0.75, -0.95), q(1.7, -0.72), q(2.75, -0.18), q(3.7, f(3.7) - 0.36), q(R0 - 0.05, f(R0) - 0.16)]
        up = [q(0.75, -0.08), q(1.7, f(1.7) - 0.12), q(2.75, f(2.75) - 0.12), q(3.7, f(3.7) - 0.12)]
        for u, v in zip(lowr, lowr[1:]):
            D.append(beam(u, v, 0.075, 0.075, 'metal_dark'))
        for u, v in zip(up, up[1:]):
            D.append(beam(u, v, 0.06, 0.06, 'metal_dark'))
        for i in range(1, 4):
            D.append(beam(lowr[i], up[i], 0.05, 0.05, 'metal_dark'))
            D.append(beam(lowr[i], up[i - 1], 0.045, 0.045, 'metal_dark'))
    D.append(lathe([(0, -1.35), (0.55, -1.35), (0.85, -1.15), (0.92, -0.55), (0.75, -0.05), (0, -0.05)], 24, mat='hull_secondary'))
    D.append(cylinder(0.24, 2.7, segs=16, axis=(1, 0, 0), loc=(0, 0, -0.72), mat='metal_bare'))
    for sx in (-1, 1):                                   # counterweights
        D.append(beam((sx * 0.7, -0.5, -0.9), (sx * 0.7, -0.95, -1.9), 0.16, 0.22, 'metal_dark'))
        D.append(bx((0.46, 0.7, 0.62), (sx * 0.7, -1.0, -2.0), 'hazard', 0.05))
    # feed: quadrapod, horn, sub-reflector
    fz = 3.35
    for k in range(4):
        a = math.radians(90 * k + 45)
        D.append(cylinder(0.05, segs=8, between=((3.2 * math.cos(a), 3.2 * math.sin(a), f(3.2)), (0.32 * math.cos(a), 0.32 * math.sin(a), fz)), mat='metal_bare'))
    D.append(lathe([(0, fz - 0.30), (0.42, fz - 0.16), (0.52, fz), (0.46, fz + 0.12), (0.24, fz + 0.30), (0.20, fz + 0.62), (0, fz + 0.66)], 20, mat='hull_secondary'))
    D.append(tube(0.535, 0.48, 0.05, segs=20, loc=(0, 0, fz + 0.03), mat='light_strip'))
    D.append(lathe([(0.30, 0.18), (0.24, 0.5), (0.16, 0.9), (0.26, 1.25), (0.22, 1.27), (0.10, 0.95), (0, 0.95)], 16, mat='hull_accent'))
    D += lamp((0, 0, fz + 0.70), 0.12)
    ax = V((0, -0.72, 0.70)).normalized()
    D = xform(join(D), axis=tuple(ax), loc=tuple(piv + ax * 0.72))
    T.append(D)
    T.append(piston((0, 0.95, 5.2), tuple(piv - ax * 0.35 + V((0, 0.42, -0.3))), r=0.14))
    for sx in (-1, 1):
        T.append(pipe([(sx * 0.9, 0.85, 5.2), (sx * 1.0, 1.0, 6.2), (sx * 0.8, 0.75, 6.8), (sx * 0.55, 0.55, 6.7)], 0.055, segs=6, curve=True, samples=4, mat='rubber'))
    part('base', slim(S, SLIM), parent=r)
    part('spin_dish', slim(T, SLIM), parent=r, origin=(0, 0, 4.3), props={'axis': 'Z', 'speed': 0.12})
    empty('fx_main', tuple(piv + ax * (0.72 + fz)), parent=r)


# ================================================================================= dropship
#: hull stations: y, half width, z bottom, z top
STATIONS = [(-9.0, 0.62, 0.75, 1.45), (-8.1, 1.20, 0.45, 2.10), (-6.9, 1.68, 0.25, 2.95), (-5.6, 2.00, 0.15, 3.62), (-4.2, 2.20, 0.10, 3.92), (-1.0, 2.30, 0.10, 4.0), (4.2, 2.30, 0.10, 4.0),
            (5.8, 2.20, 0.35, 3.98), (7.2, 1.95, 0.75, 3.85), (8.4, 1.62, 1.15, 3.65)]
#: cross-section (u = fraction of the half width, v = fraction of the height), counter-clockwise seen from the front (-Y looking +Y, +X right)
SECTION = [(0.0, 0.0), (0.62, 0.0), (1.0, 0.20), (1.0, 0.56), (0.70, 0.96), (0.0, 1.02), (-0.70, 0.96), (-1.0, 0.56), (-1.0, 0.20), (-0.62, 0.0)]
NF = len(SECTION)


def station(y):
    for a, b in zip(STATIONS, STATIONS[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            t = t
            return [a[i] + (b[i] - a[i]) * t for i in range(1, 4)]
    return list(STATIONS[0 if y < 0 else -1][1:])


def hull_pt(y, i, off=0.0):
    hw, zb, zt = station(y)
    u, v = SECTION[i % NF]
    h = zt - zb
    k = 1 + off / max(hw, 0.3)
    return ((hw + off) * u, y, zb + h / 2 + (h * v - h / 2) * (1 + off / max(h / 2, 0.3)))


def frame(y, w=0.13, d=0.24, a=0, b=NF, mat_='metal_dark'):
    """Ring frame at station y, facets a..b, as a flat I-section-ish hoop."""
    P = []
    for i in range(a, b):
        p, q = hull_pt(y, i, -0.05), hull_pt(y, i + 1, -0.05)
        p2, q2 = hull_pt(y, i, -0.05 - d), hull_pt(y, i + 1, -0.05 - d)
        o = [(p[0], p[1] - w / 2, p[2]), (q[0], q[1] - w / 2, q[2]), (q2[0], q2[1] - w / 2, q2[2]), (p2[0], p2[1] - w / 2, p2[2])]
        o2 = [(x, y_ + w, z) for x, y_, z in o]
        P.append(loft([o, o2], mat=mat_))
    return P


def nacelle(R=0.92, L=3.1):
    """Lift engine along -Y (intake) .. +Y (nozzle), centred on the origin."""
    P = [lathe([(R * 0.80, -L * 0.36), (R * 0.84, -L * 0.48), (R * 0.93, -L * 0.52), (R * 1.02, -L * 0.48), (R * 1.08, -L * 0.36), (R * 1.08, L * 0.02), (R * 1.0, L * 0.20), (R * 0.86, L * 0.24), (R * 0.86, L * 0.28),
                (R * 0.80, L * 0.34), (R * 0.66, L * 0.50), (R * 0.58, L * 0.50), (R * 0.66, L * 0.30), (0, L * 0.30)], 28, cap=False, axis=(0, 1, 0), mat='hull_secondary')]
    assign_faces(P[0], 'metal_heat', lambda c, n, f: c.y > L * 0.23)
    assign_faces(P[0], 'metal_bare', lambda c, n, f: c.y < -L * 0.46)
    for k in range(6):                                   # cowl plates
        pl = arc_plate(R * 1.075, 0.05, 60 * k + 4, 60 * k + 56, L * 0.36, z=-L * 0.345, bevel=0.012, segs=6, mat='hull_accent' if k in (1, 4) else 'hull_primary')
        P.append(xform(pl, axis=(0, 1, 0)))
    P.append(cylinder(R * 0.82, 0.03, segs=28, axis=(0, 1, 0), loc=(0, -L * 0.34, 0), mat='rubber'))
    P.append(lathe([(0, -0.34), (0.12, -0.28), (0.24, -0.06), (0.26, 0.06), (0, 0.06)], 16, axis=(0, 1, 0), loc=(0, -L * 0.40, 0), mat='metal_bare'))
    for k in range(13):
        b = loft([[(0.2, -0.05, -0.05), (0.2, 0.05, 0.05), (0.2, 0.04, 0.07), (0.2, -0.06, -0.03)], [(R * 0.8, -0.10, -0.03), (R * 0.8, 0.10, 0.05), (R * 0.8, 0.09, 0.07), (R * 0.8, -0.11, -0.01)]], mat='metal_bare')
        xform(b, rot=(0, 0, 360 * k / 13))
        P.append(xform(b, axis=(0, 1, 0), loc=(0, -L * 0.385, 0)))
    return P


def wing(sx, span, tip):
    """Shoulder wing from the hull side outwards (sx = +-1): plated box wing with an actuator and a torn end if ``tip`` is False."""
    P = []
    n = 5
    sec = []
    for i in range(n + 1):
        t = i / n
        x = 1.9 + span * t
        c0, c1 = -4.2 + 0.55 * t, -0.9 - 0.35 * t        # leading / trailing edge
        z, h = 3.0 - 0.10 * t, 0.62 - 0.22 * t
        sec.append((x, c0, c1, z, h))
    core = []
    q = []
    for i, (x, c0, c1, z, h) in enumerate(sec):
        ring = [(c0, 0), (c0 + 0.5, 0.5), (c1 - 0.8, 0.5), (c1, 0.05), (c1 - 0.8, -0.5), (c0 + 0.5, -0.5)]
        core.append([(sx * x, y, z + v * h * 0.86) for y, v in ring])
        if i < n:
            x2, d0, d1, z2, h2 = sec[i + 1]
            ring2 = [(d0, 0), (d0 + 0.5, 0.5), (d1 - 0.8, 0.5), (d1, 0.05), (d1 - 0.8, -0.5), (d0 + 0.5, -0.5)]
            for j in range(6):
                if not tip and i == n - 1 and j in (1, 2, 4):
                    continue
                a, b = ring[j], ring[(j + 1) % 6]
                a2, b2 = ring2[j], ring2[(j + 1) % 6]
                p = [(sx * x, a[0], z + a[1] * h), (sx * x2, a2[0], z2 + a2[1] * h2), (sx * x2, b2[0], z2 + b2[1] * h2), (sx * x, b[0], z + b[1] * h)]
                if sx < 0:
                    p = p[::-1]
                q.append((p, 'hull_accent' if i == 1 and j in (0, 1, 2, 4, 5) else ('hull_primary' if j != 2 else 'hull_secondary')))
    P += panels(q, gap=0.015, t=0.06)
    last = n if tip else n - 1
    P.append(loft(core[:last + 1], mat='hull_secondary'))
    if not tip:                                          # snapped spars
        x, c0, c1, z, h = sec[n - 1]
        for y, l, dz in ((c0 + 0.55, 1.1, -0.35), (c0 + 1.35, 0.7, 0.25), (c1 - 0.9, 0.95, -0.5)):
            P.append(beam((sx * (x - 0.1), y, z), (sx * (x + l * 0.6), y + 0.03, z + 0.02), 0.10, 0.34, 'metal_dark'))
            P.append(beam((sx * (x + l * 0.55), y + 0.03, z + 0.03), (sx * (x + l), y + 0.10, z + dz * 0.6), 0.09, 0.28, 'metal_heat'))
        for k in range(3):
            P.append(pipe([(sx * x, c0 + 0.8 + 0.4 * k, z), (sx * (x + 0.5), c0 + 0.8 + 0.4 * k, z + 0.05), (sx * (x + 0.8), c0 + 0.9 + 0.4 * k, z - 0.6 - 0.3 * k)], 0.035, segs=5, curve=True, samples=4, mat='copper' if k == 1 else 'rubber'))
    return P


def skin_span(ys, skip, rng, mats):
    q = []
    for j, (y0, y1) in enumerate(zip(ys, ys[1:])):
        for i in range(NF):
            if (j, i) in skip:
                continue
            p = [hull_pt(y1, i), hull_pt(y1, i + 1), hull_pt(y0, i + 1), hull_pt(y0, i)]
            q.append((p, mats(j, i)))
    return q


def torn(ys, jobs, rng, open_dir):
    """Ragged leftovers at the fracture: plates cut to splinters and peeled outward."""
    q = []
    for j, i in jobs:
        y0, y1 = ys[j], ys[j + 1]
        if open_dir < 0:
            y0, y1 = y1, y0
        a, b = V(hull_pt(y0, i)), V(hull_pt(y0, i + 1))
        c, d = V(hull_pt(y1, i + 1)), V(hull_pt(y1, i))
        n = (b - a).cross(d - a)
        n.normalize()
        ctr = V((0, (y0 + y1) / 2, 2.0))
        if n.dot((a + c) / 2 - ctr) < 0:
            n = -n
        cuts = [0.0, rng.uniform(0.3, 0.45), rng.uniform(0.6, 0.75), 1.0]
        for u0, u1 in zip(cuts, cuts[1:]):
            l0, l1 = rng.uniform(0.25, 1.0), rng.uniform(0.25, 1.0)
            pe = rng.uniform(0.05, 0.45)
            pa, pb = a.lerp(b, u0), a.lerp(b, u1)
            pd, pc = d.lerp(c, u0), d.lerp(c, u1)
            p = [pa, pb, pb.lerp(pc, l1) + n * pe * l1, pa.lerp(pd, l0) + n * pe * l0]
            if (p[2] - p[0]).cross(p[3] - p[1]).dot(n) < 0:
                p = p[::-1]
            q.append((p, 'metal_heat' if rng.random() < 0.45 else 'hull_secondary'))
    return q


def dropship(r):
    rng = random.Random(11)
    # ======== forward hull
    F = []
    ys = [-9.0, -8.1, -6.9, -5.6, -4.2, -3.13, -2.07, -1.0, -0.1, 0.8, 1.7]
    canopy = {(1, 3), (1, 4), (1, 5), (1, 6), (2, 3), (2, 4), (2, 5), (2, 6)}

    def mf(j, i):
        if i in (0, 9, 1, 8):
            return 'hull_secondary' if i in (0, 9) else 'metal_dark'
        if j >= 6 and i not in (2, 7) and rng.random() < 0.25 * (j - 4):      # soot and bare metal towards the fracture
            return rng.choice(['hull_secondary', 'metal_dark', 'metal_heat'])
        if i in (2, 7) and j in (4, 5, 6):
            return 'hull_accent'
        if j == 3 and i in (4, 5):
            return 'hull_accent'
        return 'hull_primary'
    lost = {(7, 4), (7, 5), (8, 3), (8, 4), (8, 5), (8, 6), (9, 2), (9, 3), (9, 4), (9, 5), (9, 6), (9, 7), (6, 4), (8, 2)}
    F += panels(skin_span(ys, lost | canopy, rng, mf), gap=0.016, t=0.07, c=0.018)
    F += panels(torn(ys, [(7, 4), (7, 5), (8, 3), (8, 6), (9, 2), (9, 7), (6, 4), (8, 2)], rng, 1), gap=0.0, t=0.03, c=0.004, inner='metal_dark')
    # pressure hull under the skin of the intact nose
    F.append(loft([[hull_pt(y, i, -0.10) for i in range(NF)] for y in ys[:7]], mat='hull_secondary'))
    for y in (-1.0, -0.1, 0.8, 1.7):
        F += frame(y)
    for y in (2.6, 3.4):                                  # bare ribs standing in the gap; the last one is only half there
        F += frame(y, a=0, b=NF) if y < 3 else frame(y, a=0, b=4) + frame(y, a=7, b=NF)
    for i, y1 in ((2, 3.2), (3, 2.9), (4, 2.3), (6, 2.8), (7, 3.4), (8, 3.5), (1, 3.5)):   # stringers, sprung at the ends
        p0, p1 = hull_pt(-1.2, i, -0.12), hull_pt(y1, i, -0.12)
        F.append(beam(p0, p1, 0.09, 0.09, 'metal_dark'))
        e = V(p1) + V((rng.uniform(-0.2, 0.2) + 0.25 * (1 if p1[0] > 0 else -1), 0.8, rng.uniform(-0.35, 0.3)))
        F.append(beam(p1, tuple(e), 0.08, 0.08, 'metal_heat'))
    # deck, bulkhead, cargo hold details
    F.append(bx((3.9, 4.6, 0.10), (0, 1.0, 0.78), 'grating', 0.02))
    bh = [hull_pt(-1.35, i, -0.16) for i in range(NF)]
    F.append(loft([bh, [(x, y + 0.12, z) for x, y, z in bh]], mat='hull_secondary'))
    F.append(bx((1.3, 0.12, 2.0), (0, -1.18, 1.85), 'metal_dark', 0.04))
    F.append(bx((1.05, 0.10, 1.76), (0, -1.12, 1.82), 'hazard', 0.03))
    F.append(bx((0.9, 0.05, 0.08), (0, -1.12, 2.98), 'emissive_secondary', 0))
    for sx in (-1, 1):                                   # troop benches, overhead ducts
        F.append(bx((0.55, 3.0, 0.12), (sx * 1.65, 0.55, 1.28), 'hull_secondary', 0.03))
        F.append(bx((0.10, 3.0, 0.75), (sx * 1.92, 0.55, 1.75), 'hull_secondary', 0.03))
        for y in (-0.5, 0.3, 1.1, 1.9):
            F.append(bx((0.09, 0.05, 0.9), (sx * 1.80, y, 1.8), 'hull_accent', 0))
        F.append(pipe([(sx * 1.05, -1.2, 3.45), (sx * 1.05, 1.0, 3.45), (sx * 1.05, 2.6, 3.4), (sx * 1.15, 3.2, 3.0)], 0.13, segs=8, curve=True, samples=3, mat='copper' if sx > 0 else 'pipe'))
    for x, z1, y in ((-0.6, 1.5, 2.1), (0.3, 1.1, 2.7), (0.8, 1.9, 1.5), (-1.0, 1.3, 3.0)):
        F.append(pipe([(x, y - 0.5, 3.6), (x, y, 3.2), (x + 0.1, y + 0.1, z1 + 0.6), (x + 0.22, y + 0.3, z1)], 0.04, segs=5, curve=True, samples=4, mat='rubber'))
    # canopy: dark glass panes in a frame
    F += panels([([hull_pt(ys[j + 1], i, 0.01), hull_pt(ys[j + 1], i + 1, 0.01), hull_pt(ys[j], i + 1, 0.01), hull_pt(ys[j], i, 0.01)], 'glass_dark') for j, i in sorted(canopy)], gap=0.075, t=0.10, c=0.02)
    for j in (1, 2, 3):
        for i in (3, 4, 5, 6):
            F.append(beam(hull_pt(ys[j], i, 0.02), hull_pt(ys[j], i + 1, 0.02), 0.13, 0.12, 'metal_dark'))
    for i in (3, 4, 5, 6, 7):
        for j in (1, 2):
            F.append(beam(hull_pt(ys[j], i, 0.02), hull_pt(ys[j + 1], i, 0.02), 0.11, 0.11, 'metal_dark'))
    # nose sensor chin, side intakes, dorsal spine, hatch, emblem
    F.append(bx((0.9, 0.7, 0.35), (0, -8.75, 0.78), 'metal_dark', 0.08))
    F.append(lens_stack(0.17, 0.32, rings=1, segs=14, glow_mat='light_strip', axis=(0, -1, -0.15), loc=(0.0, -8.95, 1.1)))
    for sx in (-1, 1):
        F.append(louvre((sx * 2.21, -4.9 + 0.22, 1.85), (sx, -0.13, 0), 0.85, 0.8, n=5, depth=0.10))
        F.append(bx((0.03, 1.9, 0.07), (sx * 2.315, -2.0, 1.02), 'light_strip', 0))
        for k in range(3):                               # Vigil chevrons on the shoulder band
            ch = extrude_polygon([(-0.32, 0), (0, 0.34), (0.32, 0), (0.32, 0.15), (0, 0.49), (-0.32, 0.15)], 0.02, mat='hull_primary')
            F.append(xform(ch, axis=(sx, 0, 0), loc=(sx * 2.29, -2.6, 1.05 + 0.25 * k)))
    F.append(tapered_box((0.95, 3.4, 0.42), top=(0.6, 0.85), loc=(0, -3.2, 4.12), bevel=0.05, segs=1, mat='hull_secondary'))
    F.append(heat_sink((0.55, 1.6, 0.2), fins=6, loc=(0, -3.0, 4.32)))
    for i in (3, 6):                                     # escape hatches flush on the shoulders
        a, b, c = V(hull_pt(-3.65, i)), V(hull_pt(-3.65, i + 1)), V(hull_pt(-3.2, i))
        hn = (b - a).cross(c - a).normalized()
        hn = hn if hn.z > 0 else -hn
        m = (a + b) / 2
        F.append(cylinder(0.42, 0.08, segs=20, bevel=0.025, bevel_segs=1, axis=tuple(hn), loc=tuple(m + hn * 0.02), mat='metal_dark'))
        F.append(cylinder(0.30, 0.06, segs=16, bevel=0.02, bevel_segs=1, axis=tuple(hn), loc=tuple(m + hn * 0.06), mat='hazard'))
    F.append(rod((-0.5, -4.4, 3.9), (-0.62, -4.0, 5.3), 0.03, 'metal_bare', 6))
    F += lamp((0, -4.55, 4.02), 0.10)
    # wings: +X intact with its engine, -X torn off short
    F += wing(1, 2.7, True) + wing(-1, 2.4, False)
    eng = xform(join(nacelle()), rot=(-24, 0, 6), loc=(5.15, -2.35, 2.62))
    F.append(eng)
    F.append(piston((3.4, -2.6, 3.15), (4.6, -1.9, 3.1), r=0.12))
    F = join(slim(F, SLIM))
    xform(F, rot=(3.2, 7.0, 4.0), pivot=(0, 0, 1.0), loc=(0, 0, -0.34))

    # ======== aft hull, wrenched away
    A = []
    ya = [4.2, 5.0, 5.9, 6.8, 7.6, 8.4]

    def ma(j, i):
        if i in (0, 9, 1, 8):
            return 'hull_secondary' if i in (0, 9) else 'metal_dark'
        if j <= 1 and rng.random() < 0.6 - 0.25 * j:
            return rng.choice(['hull_secondary', 'metal_dark', 'metal_heat'])
        return 'hull_accent' if j == 3 and i in (2, 3, 4, 5, 6, 7) else 'hull_primary'
    lost = {(0, 4), (0, 5), (0, 3), (0, 6), (0, 7), (1, 5), (1, 6)}
    A += panels(skin_span(ya, lost, rng, ma), gap=0.016, t=0.07, c=0.018)
    A += panels(torn(ya, [(0, 4), (0, 3), (0, 6), (0, 7), (1, 6)], rng, -1), gap=0.0, t=0.03, c=0.004)
    A.append(loft([[hull_pt(y, i, -0.10) for i in range(NF)] for y in ya[2:]], mat='hull_secondary'))
    for y in (3.7, 4.3, 5.0, 5.7):
        A += frame(y) if y > 4 else frame(y, a=0, b=3) + frame(y, a=8, b=NF)
    A.append(bx((3.8, 2.2, 0.10), (0, 4.7, 0.80), 'grating', 0.02))
    A.append(bx((1.5, 0.9, 1.0), (-0.7, 5.1, 1.35), 'hull_primary', 0.05))       # cargo still lashed in
    A.append(bx((1.54, 0.14, 1.04), (-0.7, 5.1, 1.35), 'metal_dark', 0.02))
    A.append(bx((0.8, 0.8, 0.8), (0.95, 5.2, 1.25), 'hull_accent', 0.05))
    A.append(bx((0.6, 0.05, 0.07), (0, 5.52, 3.1), 'emissive_secondary', 0))
    for i, y0 in ((2, 3.3), (4, 3.5), (6, 3.1), (8, 3.4), (1, 3.2)):
        p0, p1 = hull_pt(y0, i, -0.12), hull_pt(5.9, i, -0.12)
        A.append(beam(p0, p1, 0.09, 0.09, 'metal_dark'))
        A.append(beam(p0, tuple(V(p0) + V((rng.uniform(-0.3, 0.3), -0.6, rng.uniform(-0.3, 0.3)))), 0.08, 0.08, 'metal_heat'))
    # main engines: twin bells on a thrust block, tail fins
    A.append(bx((2.9, 0.5, 1.9), (0, 8.5, 2.4), 'metal_dark', 0.10))
    for sx in (-1, 1):
        A.append(lathe([(0.30, 0), (0.42, 0.10), (0.42, 0.30), (0.50, 0.55), (0.64, 0.9), (0.72, 1.25), (0.66, 1.25), (0.52, 0.8), (0.36, 0.45), (0, 0.45)], 24, cap=False, axis=(0, 1, -0.05), loc=(sx * 0.74, 8.65, 2.4), mat='metal_heat'))
        A.append(fins(0.45, 0.57, 3, 0.13, (sx * 0.74, 8.92, 2.39), axis=(0, 1, -0.05), segs=20, mat='metal_bare', t=0.04))
        whole = sx > 0
        z1 = 7.0 if whole else 5.1
        tz = (z1 - 3.4) / 3.6
        fin = [(5.6, 3.4), (8.2, 3.4), (8.2 + 0.9 * tz, 3.4 + 3.6 * tz), (8.0 + 0.6 * tz - 0.9 * 1, 3.4 + 3.6 * tz)]
        if not whole:
            fin = [(5.6, 3.4), (8.2, 3.4), (8.48, 4.35), (7.95, 4.75), (7.55, 4.62), (7.15, 5.05), (6.75, 4.80)]
        fo = extrude_polygon(fin, 0.24, plane='YZ', mat='hull_secondary')
        fp = face_plates(fo, inset=0.10, thickness=0.05, chamfer=0.014, segs=1, select=lambda c, n, a: abs(n.x) > 0.9, mat='hull_primary')
        G = [fo, fp]
        if whole:
            G.append(bx((0.38, 1.35, 0.42), (0, 8.35, 6.35), 'hull_accent', 0.03))
            G += lamp((0, 8.4, 7.0), 0.10)
            G.append(bx((0.36, 0.07, 1.4), (0, 8.42, 4.6), 'light_strip', 0, rot=(-14, 0, 0)))
        A.append(xform(join(G), rot=(0, sx * 17, 0), pivot=(0, 0, 3.4), loc=(sx * 1.25, 0, 0)))
    for sx in (-1, 1):                                   # stub stabilisers
        A.append(tapered_box((0.18, 1.7, 1.5), top=(0.7, 0.6), shift=(0, 0.3), axis=(sx, 0, 0.12), loc=(sx * 2.55, 7.1, 2.2), bevel=0.03, segs=1, mat='hull_secondary'))
    A = join(slim(A, SLIM))
    xform(A, rot=(-4.5, -13.0, -15.0), pivot=(0, 5.5, 1.0), loc=(-0.55, 0.15, -0.42))

    # ======== debris: the torn-off engine, wing tip, plates and spilled cargo
    B = []
    B.append(xform(join(nacelle()), rot=(8, 0, 118), loc=(-5.3, 1.6, 0.62)))
    B.append(xform(bx((2.2, 1.5, 0.22), (0, 0, 0), 'hull_secondary', 0.04), rot=(12, -20, 35), loc=(-4.6, -2.7, 0.22)))
    B.append(xform(bx((1.9, 1.2, 0.26), (0, 0, 0), 'hull_primary', 0.03), rot=(12, -20, 35), loc=(-4.6, -2.7, 0.25)))
    q = []
    for k in range(11):
        a = rng.uniform(0, 6.28)
        d = rng.uniform(3.4, 5.4)
        c = V((d * math.cos(a) * 1.05, 2.4 + d * math.sin(a) * 0.85, rng.uniform(0.0, 0.10)))
        s, t = rng.uniform(0.3, 0.75), rng.uniform(0.2, 0.5)
        e = V((math.cos(a * 3), math.sin(a * 3), rng.uniform(-0.25, 0.25)))
        g = V((-math.sin(a * 3), math.cos(a * 3), rng.uniform(-0.3, 0.3)))
        q.append(([c - e * s - g * t, c + e * s * 0.8 - g * t, c + e * s + g * t * 0.7, c - e * s * 0.6 + g * t], rng.choice(['hull_primary', 'hull_secondary', 'metal_heat', 'hull_accent'])))
    B += panels(q, gap=0.0, t=0.05, c=0.012)
    B.append(xform(bx((1.1, 0.75, 0.7), (0, 0, 0), 'hull_accent', 0.05), rot=(6, 14, 28), loc=(3.6, 3.3, 0.33)))
    B.append(xform(bx((0.8, 0.8, 0.75), (0, 0, 0), 'hull_primary', 0.05), rot=(0, 0, -15), loc=(3.3, 4.7, 0.34)))
    B.append(xform(drum('metal_bare', 'hazard'), rot=(90, 0, 40), loc=(4.6, 4.3, 0.33)))
    part('body', [F, A, slim(B, SLIM)], parent=r)
    empty('fx_main', (0.0, 2.6, 2.6), parent=r)           # smoulder / sparks at the fracture
    empty('fx_smoke', (-5.3, 1.6, 1.3), parent=r)


PROPS = {
    'crate_a': (crate_a, 'prop', dict(budget=(800, 5000), focus=(0.2, -0.5, 0.6), zoom=1.8)),
    'crate_b': (crate_b, 'prop', dict(budget=(800, 5000), focus=(0.1, -0.5, 0.9), zoom=1.8)),
    'barrels': (barrels, 'prop', dict(budget=(800, 5000), focus=(0.3, -0.5, 0.6), zoom=1.8)),
    'dish': (dish_landmark, 'landmark', dict(budget=(2000, 40000), focus=(0, -0.5, 5.6), zoom=2.0)),
    'dropship': (dropship, 'landmark', dict(budget=(2000, 40000), focus=(0, 2.4, 2.2), zoom=2.4)),
}

if __name__ == '__main__':
    for i, (k, (fn, kind, kw)) in enumerate(PROPS.items()):
        name = f'prop_shared_{k}'
        if not wants(name):
            continue
        reset_scene(seed=60 + i)
        signature(0x2f7f92, 0x33d6ff)
        model = root(name)
        fn(model)
        check_normals(meshes_of(model))
        finish(model, name, kind=kind, **kw)
