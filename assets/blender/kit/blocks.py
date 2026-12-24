"""The six 4 x 4 m structure blocks -> public/models/kit_block_{a..f}.glb

a generator, b tank cluster, c container stack, d pump station, e antenna relay, f vent stack.
Origin = cell centre on the deck.  Everything stays inside +-1.92 m and between 3k and 8k triangles
(about fifteen of these stand on every map).  The engine merges each block per material, so the
material count is the draw-call count: keep it at 11 or below.

    .tools/blender/blender -b --python assets/blender/kit/blocks.py -- --only block_a
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _kit_blocks_common import *  # noqa: E402,F401,F403


#: slots folded together: indistinguishable at any distance this is seen from, and each one is a draw call
SLIM = {'plate_trim': 'metal_dark', 'carbon': 'rubber', 'ceramic': 'hull_primary', 'grating': 'metal_dark', 'plate_floor': 'metal_dark'}


# ============================================================================================= a
def block_a(r):
    """Generator: armoured turbine housing, roof fan, twin exhausts, exposed copper alternator."""
    S = skid()
    z0 = 0.26
    prof = [(-1.16, z0), (-1.16, 1.62), (-0.80, 2.22), (0.80, 2.22), (1.16, 1.62), (1.16, z0)]
    x0, x1 = -1.72, 0.62
    xc, L = (x0 + x1) / 2, x1 - x0
    core = extrude_polygon(prof, L, plane='YZ', loc=(xc, 0, 0), mat='hull_secondary')
    fx = -0.92

    def holes(c, n, to_local):
        if abs(n.y) > 0.95:
            u, v = to_local((xc, c.y, 0.95))
            return [rect_points(1.72, 0.86, center=(u, v))]
        if n.z > 0.95:
            u, v = to_local((fx, 0, 2.22))
            return [[(u + 0.75 * math.cos(math.radians(18 * i)), v + 0.75 * math.sin(math.radians(18 * i))) for i in range(20)]]
        if abs(n.y) > 0.4 and n.z > 0.3:
            u, v = to_local((xc, c.y, c.z))
            return [rect_points(1.5, 0.13, center=(u, v))]
        return None
    S.append(face_plates(core, inset=0.045, thickness=0.045, chamfer=0.014, segs=1, cut=0.09, holes=holes, select=lambda c, n, a: n.z > -0.5))
    S.append(core)
    for sy in (-1, 1):
        S.append(louvre((xc, sy * 1.158, 0.95), (0, sy, 0), 1.66, 0.80, n=6, depth=0.075))
        S.append(bx((L + 0.02, 0.05, 0.10), (xc, sy * 1.17, z0 + 0.06), 'hazard', 0))
        S.append(bolt_row((x0 + 0.17, sy * 1.203, 1.50), (x1 - 0.17, sy * 1.203, 1.50), 3, r=0.026, normal=(0, sy, 0)))
    # structural hoops tie the housing down
    for x in (x0 + 0.02, x1 - 0.02):
        hoop = [(y * 1.055, z + (0.05 if z > 1 else 0)) for y, z in prof]
        inner = [(y * 0.97, z - (0.05 if z > 1 else 0)) for y, z in prof]
        S.append(extrude_polygon(hoop + inner[::-1], 0.10, plane='YZ', loc=(x, 0, 0), bevel=0.014, segs=1, mat='metal_dark'))
    fs, rotor = fan((fx, 0), 0.58, 2.22, blades=7)
    S += fs
    # exhausts: heat-blued, lagged at the foot, raked outward, rain-cut tips
    for sy, h in ((-1, 3.72), (1, 3.36)):
        y = sy * 0.42
        S.append(lathe([(0.25, 2.2), (0.25, 2.34), (0.185, 2.42), (0.185, 2.90), (0.15, 2.93), (0.15, h - 0.36), (0.19, h - 0.33), (0.19, h),
                        (0.155, h), (0.155, h - 0.3), (0, h - 0.3)], 14, fillet_segs=1, loc=(0.27, y, 0), mat='metal_heat'))
        S.append(fins(0.18, 0.24, 3, 0.12, (0.27, y, 2.66), segs=12))
        S.append(beam((0.27, y, h - 0.55), (-0.1, y * 1.2, 2.26), 0.035, mat='metal_dark'))
    S.append(beam((0.27, -0.42, 3.12), (0.27, 0.42, 3.12), 0.05, 0.08, 'metal_dark'))
    # alternator: end bells, ribs and exposed copper stator
    za = 1.12
    S.append(lathe([(0.40, 0.58), (0.74, 0.60, 0.02), (0.74, 0.72, 0.02), (0.63, 0.75)], 24, cap=False, fillet_segs=1, axis=(1, 0, 0), loc=(0, 0, za), mat='metal_dark'))
    S.append(lathe([(0.60, 0.72), (0.60, 1.30)], 24, cap=False, axis=(1, 0, 0), loc=(0, 0, za), mat='copper'))
    for x in (0.83, 0.96, 1.09, 1.22):
        S.append(fins(0.59, 0.645, 1, 0, (x, 0, za), axis=(1, 0, 0), segs=20, mat='copper', t=0.05))
    S.append(lathe([(0.63, 1.28), (0.74, 1.30, 0.02), (0.74, 1.40, 0.02), (0.55, 1.54, 0.03), (0.26, 1.56), (0.22, 1.66, 0.02), (0, 1.66)], 24, fillet_segs=1, axis=(1, 0, 0),
                   loc=(0, 0, za), mat='hull_accent'))
    S.append(bolt_circle(0.44, 6, r=0.034, axis=(1, 0, 0), loc=(1.545, 0, za)))
    for k in range(8):
        a = math.radians(45 * k + 22.5)
        y, z = 0.69 * math.cos(a), za + 0.69 * math.sin(a)
        S.append(beam((0.66, y, z), (1.36, y, z), 0.06, 0.06, 'metal_dark'))
    for x in (0.72, 1.33):
        S.append(tapered_box((0.16, 1.3, 0.5), top=(1, 0.75), loc=(x, 0, 0.48), bevel=0.015, segs=1, mat='metal_dark'))
    # terminal box with insulators and output cables down to the deck
    S.append(bx((0.52, 0.62, 0.24), (1.02, 0, 1.93), 'hull_primary', 0.025))
    for i, y in enumerate((-0.2, 0, 0.2)):
        S.append(lathe([(0.08, 0), (0.05, 0.05), (0.075, 0.08), (0.04, 0.13), (0.03, 0.2), (0, 0.2)], 8, loc=(1.02, y, 2.04), mat='ceramic'))
        S.append(pipe([(1.02, y, 2.2), (1.32 + 0.03 * i, y + 0.05, 2.32), (1.70, y + 0.35, 1.7), (1.72, y + 0.62, 0.7), (1.62, y + 0.72, 0.26)], 0.034, segs=5, curve=True, samples=3, mat='rubber'))
    S.append(bx((0.3, 0.62, 0.12), (1.60, 0.72, 0.32), 'metal_dark', 0.02))
    # control cabinet, day tank
    S.append(cabinet((1.28, -1.22, z0), (0.86, 0.46, 1.28)))
    S.append(lathe([(0, -0.44), (0.16, -0.42, 0.04), (0.24, -0.30, 0.03), (0.24, 0.30, 0.03), (0.16, 0.42, 0.04), (0, 0.44)], 14, fillet_segs=1, axis=(1, 0, 0), loc=(0.98, 1.24, 0.62), mat='metal_bare'))
    for x in (0.78, 1.18):
        S.append(tube(0.255, 0.23, 0.05, segs=16, axis=(1, 0, 0), loc=(x, 1.24, 0.62), mat='metal_dark'))
        S.append(bx((0.08, 0.34, 0.3), (x, 1.24, 0.36), 'metal_dark', 0))
    S.append(pipe([(0.98, 1.24, 0.84), (0.98, 1.24, 1.02), (0.98, 0.9, 1.02), (0.98, 0.72, 1.02)], 0.03, segs=6, fillet=0.08, fillet_segs=2, mat='copper'))
    S += lamp((0.27, 0, 3.16))
    for sy in (-1, 1):                                   # light bar recessed in the shoulder slot
        S.append(xform(box((1.36, 0.05, 0.03), mat='light_strip'), axis=(0, sy * 0.857, 0.514), loc=(xc, sy * 0.985, 1.922)))
    part('body', slim(S, SLIM), parent=r)
    part('spin_fan', rotor, parent=r, origin=(fx, 0, 2.32), props={'axis': 'Z', 'speed': 7.0})
    empty('fx_main', (0.27, -0.42, 3.75), parent=r)
    empty('fx_vent', (0.27, 0.42, 3.4), parent=r)


# ============================================================================================= b
def block_b(r):
    """Tank cluster: tall jacketed silo with crown walkway, pressure sphere on legs, horizontal bullet tank."""
    S = skid(deck='grating')
    z0 = 0.26
    # ---- silo
    X, Y, R, H = -0.78, 0.76, 0.78, 4.55
    S.append(lathe([(R + 0.05, z0), (R + 0.05, z0 + 0.14), (R - 0.04, z0 + 0.2), (R - 0.04, 1.6), (R - 0.04, 2.7), (R - 0.04, H - 0.62), (R * 0.88, H - 0.32), (R * 0.68, H - 0.17),
                    (R * 0.42, H - 0.08), (0.2, H - 0.05), (0.2, H), (0, H)], 26, loc=(X, Y, 0), mat='hull_secondary'))
    assign_faces(S[-1], 'hull_primary', lambda c, n, f: c.z > H - 0.5 and math.hypot(c.x - X, c.y - Y) > 0.36)
    for j, (z, h) in enumerate(((0.54, 1.08), (1.68, 1.08), (2.82, 1.05))):      # insulation jacket in three lifts
        S.append(lathe([(R - 0.05, z), (R, z), (R + 0.015, z + 0.02), (R + 0.015, z + h - 0.02), (R, z + h), (R - 0.05, z + h)], 26, cap=False, loc=(X, Y, 0),
                       mat='hull_accent' if j == 2 else 'hull_primary'))
    for a in (8, 100, 172, 215):                                                 # jacket seams / cable trunks
        S.append(bx((0.07, 0.05, 3.3), (X + (R + 0.02) * math.cos(math.radians(a)), Y + (R + 0.02) * math.sin(math.radians(a)), 2.2), 'metal_dark', 0, rot=(0, 0, a + 90)))
    S.append(bx((0.10, 0.05, 2.9), (X - 0.40, Y - 0.71, 2.1), 'metal_dark', 0.01, spin=0))
    S.append(bx((0.045, 0.05, 2.6), (X - 0.40, Y - 0.722, 2.1), 'light_strip', 0))
    # crown walkway
    zc = H - 0.62
    S.append(tube(R + 0.34, R - 0.06, 0.06, segs=20, loc=(X, Y, zc), mat='grating'))
    S.append(tube(R + 0.36, R + 0.32, 0.12, segs=20, loc=(X, Y, zc), mat='plate_trim'))
    pts = [(X + (R + 0.31) * math.cos(math.radians(a)), Y + (R + 0.31) * math.sin(math.radians(a))) for a in range(-22, 266, 36)]
    S += guard_rail(pts, zc + 0.04, h=0.48, mat='metal_bare', r=0.02)
    for a in range(0, 360, 60):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        S.append(beam((X + (R + 0.3) * ca, Y + (R + 0.3) * sa, zc - 0.03), (X + (R - 0.04) * ca, Y + (R - 0.04) * sa, zc - 0.36), 0.04))
    S += ladder(X + 0.58, Y - 0.58, z0, zc + 0.5, n=(0.7071, -0.7071, 0), standoff=0.27)
    S.append(cy(0.13, 0.26, (X, Y, H + 0.08), 'metal_bare', 12))
    S += lamp((X + 0.32, Y + 0.2, H - 0.13))
    # ---- sphere
    sx, sy, sz, sr = 0.98, 0.86, 1.86, 0.80
    ball = sphere(sr, 24, 12, loc=(sx, sy, sz), mat='hull_primary')
    assign_faces(ball, 'hull_secondary', lambda c, n, f: c.z < sz - 0.32)
    S.append(ball)
    S.append(lathe([(sr - 0.02, -0.06), (sr + 0.05, -0.05, 0.01), (sr + 0.05, 0.05, 0.01), (sr - 0.02, 0.06)], 28, cap=False, fillet_segs=1, loc=(sx, sy, sz), mat='metal_dark'))
    for a in range(18, 378, 72):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        S.append(cylinder(0.06, segs=8, between=((sx + 0.80 * ca, sy + 0.80 * sa, z0), (sx + 0.78 * ca, sy + 0.78 * sa, sz + 0.05)), mat='metal_dark'))
        S.append(cy(0.11, 0.05, (sx + 0.80 * ca, sy + 0.80 * sa, z0 + 0.02), 'metal_dark', 8, 0))
        b = a + 72
        S.append(rod((sx + 0.79 * ca, sy + 0.79 * sa, 0.45), (sx + 0.79 * math.cos(math.radians(b)), sy + 0.79 * math.sin(math.radians(b)), 1.35), 0.018, segs=5))
    S.append(lathe([(0.24, sz + sr - 0.06), (0.24, sz + sr + 0.03, 0.01), (0.10, sz + sr + 0.05), (0.10, sz + sr + 0.2), (0, sz + sr + 0.2)], 14, fillet_segs=1, loc=(sx, sy, 0), mat='metal_dark'))
    S += wheel((sx, sy, sz + sr + 0.34), (0, 0, 1), 0.17)
    # ---- bullet tank
    by, bz, br = -1.08, 0.98, 0.52
    S.append(lathe([(0, -1.62), (0.17, -1.60), (0.33, -1.53), (0.45, -1.41), (0.51, -1.26), (br, -1.12), (br, -0.4), (br, 0.4), (br, 1.12), (0.51, 1.26), (0.45, 1.41), (0.33, 1.53), (0.17, 1.60), (0, 1.62)], 22,
                   axis=(1, 0, 0), loc=(0, by, bz), mat='hull_primary'))
    for x in (-1.0, 1.0):
        S.append(tube(br + 0.03, br - 0.02, 0.12, segs=24, axis=(1, 0, 0), loc=(x, by, bz), mat='metal_dark'))
        S.append(tapered_box((0.2, 0.96, 0.52), top=(1, 0.7), loc=(x, by, 0.5), bevel=0.016, segs=1, mat='metal_dark'))
    S.append(tube(br + 0.012, br - 0.02, 0.34, segs=24, axis=(1, 0, 0), loc=(0.42, by, bz), mat='hull_accent'))
    S.append(bx((1.5, 0.30, 0.04), (0.0, by, bz + br + 0.05), 'grating', 0))
    S += guard_rail([(-0.75, by - 0.15), (0.0, by - 0.15), (0.75, by - 0.15)], bz + br + 0.05, h=0.34, mat='metal_bare', r=0.018)
    S.append(cy(0.15, 0.10, (-1.15, by, bz + br + 0.03), 'metal_bare', 12))
    # ---- pipework
    P = 'pipe'
    S.append(pipe([(-1.15, by, 1.55), (-1.15, by, 1.92), (-1.15, -0.32, 1.92), (-1.15, -0.32, 0.62), (-1.15, 0.05, 0.62)], 0.085, segs=10, fillet=0.16, fillet_segs=3, mat=P))
    S += flange((-1.15, -0.32, 1.3), (0, 0, 1), 0.085, nb=0)
    S.append(pipe([(-0.3, 0.45, 0.62), (0.2, 0.1, 0.62), (0.98, 0.1, 0.62), (0.98, 0.86, 0.62), (0.98, 0.86, 1.1)], 0.085, segs=10, fillet=0.16, fillet_segs=3, mat=P))
    S += flange((0.4, 0.1, 0.62), (1, 0, 0), 0.085, nb=0)
    S += wheel((0.62, 0.1, 0.98), (0, 0, 1), 0.15, stem=0.34)
    S.append(pipe([(sx, sy, sz + sr + 0.12), (sx - 0.36, sy, sz + sr + 0.12), (0.18, sy, sz + sr + 0.12), (0.18, sy, 3.2), (-0.2, sy, 3.2)], 0.055, segs=8, fillet=0.12, fillet_segs=3, mat='copper'))
    S.append(pipe([(1.0, by + 0.3, 0.72), (1.0, -0.35, 0.5), (1.64, -0.35, 0.5), (1.64, -0.35, 0.2)], 0.06, segs=8, fillet=0.12, fillet_segs=2, mat='copper'))
    S.append(cabinet((-1.55, -0.32, z0), (0.5, 0.34, 0.9), face='-X', body='hull_secondary'))
    part('body', slim(S, SLIM), parent=r)
    empty('fx_main', (X, Y, H + 0.25), parent=r)


# ============================================================================================= c
def container(L=3.5, W=1.62, H=1.55, mat_='hull_primary', n=11, doors=True):
    """ISO container at the origin (z from 0): folded corrugated walls and roof, corner castings, doors on +X."""
    P = []
    hw, hl, d = W / 2 - 0.035, L / 2 - 0.08, 0.07
    p = 2 * hl / n
    side = []
    for i in range(n):                                   # trapezoid corrugation
        x = -hl + p * i
        side += [(x + p * 0.08, -hw), (x + p * 0.42, -hw), (x + p * 0.55, -hw + d), (x + p * 0.95, -hw + d)]
    outline = side + [(-x, -y) for x, y in side]
    P.append(extrude_polygon(outline, H - 0.16, loc=(0, 0, 0.08), mat=mat_))
    zr = H - 0.075
    prof = [(-hl, zr - 0.05)] + [(x, zr + (0.0 if y < -hw + d / 2 else -d * 0.8)) for x, y in side] + [(hl, zr - 0.05)]
    P.append(extrude_polygon(prof, 2 * hw - 0.02, plane='XZ', mat=mat_))
    f = mat_
    for sy in (-1, 1):                                   # rails and posts
        for z in (0.07, H - 0.06):
            P.append(bx((L - 0.2, 0.09, 0.12), (0, sy * (W / 2 - 0.045), z), f, 0.012))
        for sx in (-1, 1):
            P.append(bx((0.11, 0.11, H - 0.2), (sx * (L / 2 - 0.055), sy * (W / 2 - 0.055), H / 2), f, 0.012))
            for z in (0.075, H - 0.065):
                P.append(bx((0.19, 0.17, 0.15), (sx * (L / 2 - 0.085), sy * (W / 2 - 0.075), z), 'metal_dark', 0.016))
    for sx in (-1, 1):
        for z in (0.07, H - 0.06):
            P.append(bx((0.10, W - 0.3, 0.12), (sx * (L / 2 - 0.05), 0, z), f, 0))
    if doors:
        x = L / 2 - 0.05
        for sy in (-1, 1):
            P.append(bx((0.05, W / 2 - 0.13, H - 0.28), (x, sy * (W / 4 - 0.055), H / 2), f, 0.014))
            for yy in (0.17, 0.52):
                P.append(rod((x + 0.05, sy * yy, 0.1), (x + 0.05, sy * yy, H - 0.1), 0.018))
                P.append(bx((0.05, 0.06, 0.07), (x + 0.045, sy * yy, H * 0.42), 'metal_dark', 0))
            P.append(bx((0.025, 0.24, 0.035), (x + 0.07, sy * 0.28, H * 0.42), 'metal_bare', 0))
        P.append(bx((0.012, 0.42, 0.2), (x + 0.03, -W * 0.22, H * 0.73), 'hazard', 0))
    for y in (-0.5, -0.25, 0.0, 0.25, 0.5):              # stiffeners on the blind end
        P.append(bx((0.05, 0.10, H - 0.26), (-L / 2 + 0.045, y * W / 1.6, H / 2), f, 0))
    P.append(bx((0.05, W - 0.2, H - 0.2), (-L / 2 + 0.075, 0, H / 2), f, 0))
    return P


def block_c(r):
    """Container stack: two long boxes, a converted workshop module on top, strapped cargo."""
    S = [bx((3.76, 3.7, 0.06), (0, 0, 0.03), 'metal_dark', 0.012)]
    H = 1.5
    for y, m, turn in ((-0.90, 'hull_accent', 0), (0.90, 'hull_secondary', 180)):
        S.append(xform(join(container(3.6, 1.66, H, m, n=9)), rot=(0, 0, turn), loc=(0, y, 0.06)))
        for x in (-1.0, 1.0):
            S.append(bx((0.16, 1.7, 0.05), (x, y, 0.045), 'hazard', 0))
    zt = 0.06 + H
    # ---- workshop module: smooth armoured shell, window band, roof plant
    M = []
    w, d, h = 2.35, 1.72, 1.36
    prof = [(-d / 2, 0.08), (-d / 2, h - 0.26), (-d / 2 + 0.24, h), (d / 2 - 0.24, h), (d / 2, h - 0.26), (d / 2, 0.08)]
    core = extrude_polygon(prof, w, plane='YZ', mat='hull_secondary')

    def holes(c, n, to_local):
        if n.y < -0.95:
            u, v = to_local((-0.25, c.y, 0.72))
            return [rect_points(1.36, 0.42, center=(u, v))]
        return None
    M.append(face_plates(core, inset=0.05, thickness=0.04, chamfer=0.012, segs=1, cut=0.08, holes=holes, select=lambda c, n, a: n.z > -0.5))
    M.append(core)
    M.append(bx((1.40, 0.02, 0.46), (-0.25, -d / 2 - 0.004, 0.72), 'screen', 0))
    for x in (-0.6, -0.25, 0.1):
        M.append(bx((0.04, 0.05, 0.44), (x, -d / 2 - 0.02, 0.72), 'metal_dark', 0))
    M.append(xform(bx((1.6, 0.26, 0.03), (0, 0, 0), 'metal_dark', 0.008), rot=(-28, 0, 0), loc=(-0.25, -d / 2 - 0.13, 1.03)))
    M.append(bx((1.4, 0.03, 0.03), (-0.25, -d / 2 - 0.05, 0.965), 'light_strip', 0))
    M.append(bx((0.06, 0.62, 0.98), (w / 2 + 0.03, 0.25, 0.60), 'hull_accent', 0.015))                # end door
    M.append(bx((0.03, 0.26, 0.2), (w / 2 + 0.06, 0.25, 0.84), 'screen', 0))
    M.append(bx((0.03, 0.05, 0.16), (w / 2 + 0.07, 0.02, 0.56), 'metal_bare', 0))
    M.append(louvre((-w / 2 - 0.038, 0.30, 0.86), (-1, 0, 0), 0.62, 0.40, n=4, depth=0.04, frame=0.035))
    M.append(bx((0.16, 0.42, 0.62), (-w / 2 - 0.10, -0.38, 0.60), 'metal_dark', 0.02))
    M.append(bx((0.02, 0.10, 0.06), (-w / 2 - 0.185, -0.38, 0.78), 'emissive_secondary', 0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            M.append(bx((0.2, 0.2, 0.12), (sx * (w / 2 - 0.12), sy * (d / 2 - 0.12), 0.05), 'metal_dark', 0.014))
    ac, rot_ = fan((-0.55, 0.12), 0.30, h + 0.27, blades=5, ring='metal_dark', h=0.12)                 # roof air plant
    M += [bx((1.05, 1.0, 0.32), (-0.55, 0.12, h + 0.12), 'hull_primary', 0.03)] + ac + rot_
    M.append(louvre((-0.55, -0.375, h + 0.13), (0, -1, 0), 0.8, 0.2, n=3, depth=0.03, frame=0.03))
    M.append(pipe([(0.0, 0.2, h + 0.14), (0.42, 0.2, h + 0.14), (0.42, 0.62, h + 0.14), (0.42, 0.62, h - 0.05)], 0.07, segs=8, fillet=0.12, fillet_segs=2, mat='metal_bare'))
    M.append(antenna(1.0, r=0.012, base=0.05, segs=5, tip=False, loc=(0.85, 0.42, h + 0.03)))
    M += lamp((0.85, -0.42, h + 0.05), 0.055)
    S.append(xform(join(M), rot=(0, 0, 9), loc=(-0.42, 0.10, zt)))
    # ---- cargo on the free end of the roof: crate, drums, straps
    S.append(xform(join([bx((0.62, 0.92, 0.6), (0, 0, 0.32), 'hull_primary', 0.03), bx((0.66, 0.12, 0.64), (0, -0.28, 0.32), 'metal_dark', 0.012),
                         bx((0.66, 0.12, 0.64), (0, 0.28, 0.32), 'metal_dark', 0.012), bx((0.24, 0.3, 0.02), (0, 0, 0.63), 'hull_accent', 0)]), rot=(0, 0, -7), loc=(1.38, -0.95, zt - 0.06)))
    for x, y in ((1.18, 0.62), (1.55, 1.05), (1.14, 1.24)):
        S.append(lathe([(0.17, 0), (0.19, 0.02), (0.19, 0.2), (0.205, 0.22), (0.19, 0.24), (0.19, 0.42), (0.205, 0.44), (0.19, 0.46), (0.19, 0.6), (0.17, 0.62), (0.16, 0.59), (0, 0.59)], 12,
                       loc=(x, y, zt - 0.06), mat='hull_accent' if y > 1.2 else 'metal_bare'))
    S += ladder(-1.45, -1.70, 0.08, zt + 0.1, n=(0, -1, 0), standoff=0.12)
    S.append(bx((1.5, 0.02, 0.045), (0.55, -1.735, H - 0.0), 'light_strip', 0))
    S.append(bx((1.5, 0.02, 0.045), (-0.55, 1.735, H - 0.0), 'light_strip', 0))
    S.append(pipe([(-1.76, -0.15, 0.5), (-1.84, 0.0, 0.85), (-1.7, 0.1, 1.45), (-1.45, 0.12, zt + 0.3)], 0.035, segs=5, curve=True, samples=3, mat='rubber'))
    part('body', slim(S, SLIM), parent=r)
    empty('fx_main', (-0.9, 0.2, zt + h + 0.4), parent=r)


# ============================================================================================= d
def spiral(r0, r1, n=26, a0=-90.0):
    """Volute outline: radius grows from r0 to r1 over one turn, then a tangent discharge nozzle."""
    return [((r0 + (r1 - r0) * i / n) * math.cos(math.radians(a0 + 360 * i / n)), (r0 + (r1 - r0) * i / n) * math.sin(math.radians(a0 + 360 * i / n))) for i in range(n)]


def block_d(r):
    """Pump station: volute pump + finned motor on a concrete plinth, big pipe arches, filters, gate valves."""
    S = [densify(bx((3.7, 3.5, 0.28), (0, 0, 0.14), 'concrete', 0.03), 1.2)]
    for sy in (-1, 1):
        S.append(bx((3.4, 0.035, 0.07), (0, sy * 1.745, 0.215), 'hazard', 0))
        S.append(bx((1.5, 0.02, 0.045), (0, sy * 1.752, 0.12), 'light_strip', 0))
    z0 = 0.28
    # ---- skid, volute, motor (shaft along X at y = -0.55, z = 1.12)
    ay, az = -0.62, 1.14
    S.append(bx((2.9, 1.15, 0.16), (0.32, ay, z0 + 0.06), 'metal_dark', 0.02))
    sp = [(ay + u, az + v) for u, v in spiral(0.58, 0.86, 24, 100)]
    S.append(extrude_polygon(sp, 0.46, plane='YZ', bevel=0.09, segs=2, loc=(-0.72, 0, 0), mat='hull_accent'))
    S.append(lathe([(0, -0.40), (0.30, -0.40), (0.50, -0.44), (0.56, -0.42), (0.56, -0.30), (0.42, -0.26), (0.42, 0.30), (0.52, 0.32), (0.52, 0.40), (0.30, 0.44), (0.20, 0.62), (0, 0.62)], 22, axis=(1, 0, 0), loc=(-0.72, ay, az), mat='hull_secondary'))
    S.append(bolt_circle(0.47, 8, r=0.034, axis=(1, 0, 0), loc=(-0.72 + 0.40, ay, az)))
    S.append(cylinder(0.09, segs=10, between=((-0.2, ay, az), (0.35, ay, az)), mat='metal_bare'))
    S.append(tube(0.30, 0.24, 0.24, segs=16, arc=(-10, 190), axis=(1, 0, 0), loc=(0.10, ay, az), mat='hazard'))
    S.append(lathe([(0.18, 0.28), (0.48, 0.30), (0.52, 0.34), (0.52, 0.44), (0.44, 0.46), (0.44, 1.44), (0.50, 1.46), (0.50, 1.62), (0.42, 1.72), (0.16, 1.74), (0, 1.74)], 22, axis=(1, 0, 0), loc=(0, ay, az),
                   mat='hull_secondary'))
    for k in range(18):                                  # motor cooling ribs
        a = math.radians(20 * k)
        if math.sin(a) > -0.75:
            y, z = ay + 0.475 * math.cos(a), az + 0.475 * math.sin(a)
            S.append(bx((0.96, 0.09, 0.022), (0.95, y, z), 'metal_dark', 0, rot=(20 * k, 0, 0)))
    for rr in (0.12, 0.22, 0.32):                        # fan cowl grille on the motor's end
        S.append(lathe([(rr - 0.03, 1.735), (rr - 0.02, 1.76), (rr + 0.02, 1.76), (rr + 0.03, 1.735)], 18, cap=False, axis=(1, 0, 0), loc=(0, ay, az), mat='metal_bare'))
    S.append(bx((0.02, 0.76, 0.05), (1.755, ay, az), 'metal_bare', 0))
    S.append(bx((0.02, 0.05, 0.76), (1.755, ay, az), 'metal_bare', 0))
    S.append(bx((0.44, 0.34, 0.20), (0.95, ay, az + 0.58), 'hull_primary', 0.025))
    S.append(bx((0.16, 0.12, 0.02), (0.95, ay, az + 0.69), 'light_strip', 0))
    for x in (-0.72, 0.55, 1.35):
        S.append(tapered_box((0.18, 1.0, 0.62), top=(1, 0.66), loc=(x, ay, 0.68), bevel=0.015, segs=1, mat='metal_dark'))
    # ---- suction: from the deck up into the volute eye;  discharge: up, over, down
    R = 0.235
    S.append(pipe([(-1.0, ay, az), (-1.52, ay, az), (-1.52, ay, 0.2)], R, segs=14, fillet=0.30, fillet_segs=4, mat='pipe'))
    S += flange((-1.16, ay, az), (1, 0, 0), R, nb=8, segs=14) + flange((-1.52, ay, 0.36), (0, 0, 1), R, segs=14)
    yv = ay + 0.55
    S.append(pipe([(-0.72, yv, az + 0.1), (-0.72, yv, 2.72), (-0.72, 1.05, 2.72), (-0.72, 1.05, 0.2)], R, segs=14, fillet=0.36, fillet_segs=4, mat='pipe'))
    S += flange((-0.72, yv, 1.62), (0, 0, 1), R, nb=8, segs=14) + flange((-0.72, yv, 2.22), (0, 0, 1), R, segs=14)
    S += flange((-0.72, 1.05, 0.36), (0, 0, 1), R, segs=14) + flange((-0.72, 1.05, 1.92), (0, 0, 1), R, nb=8, segs=14)
    S.append(bx((0.58, 0.58, 0.34), (-0.72, yv, 1.92), 'hull_primary', 0.06))                          # gate valve body + yoke
    S.append(cylinder(0.13, segs=12, between=((-0.97, yv, 1.92), (-1.14, yv, 1.92)), mat='metal_dark'))
    S += wheel((-1.36, yv, 1.92), (-1, 0, 0), 0.28, stem=0.26, mat='hull_accent')
    # ---- twin filter vessels, linked by headers
    for i, x in enumerate((0.42, 1.24)):
        S.append(lathe([(0.24, z0), (0.24, z0 + 0.12), (0.34, z0 + 0.20), (0.36, z0 + 0.3), (0.36, 1.12), (0.36, 1.78), (0.42, 1.79), (0.42, 1.92), (0.36, 1.93), (0.29, 2.08), (0.14, 2.17), (0.08, 2.18), (0.08, 2.3), (0, 2.3)], 20,
                       loc=(x, 1.05, 0), mat='hull_primary'))
        S.append(tube(0.375, 0.34, 0.2, segs=20, loc=(x, 1.05, 1.42), mat='hull_accent'))
        S.append(bolt_circle(0.39, 8, r=0.024, loc=(x, 1.05, 1.918)))
        S.append(bx((0.05, 0.04, 0.72), (x, 0.69, 0.95), 'metal_dark', 0))
        S.append(bx((0.03, 0.04, 0.60), (x, 0.68, 0.95), 'light_strip', 0))
    S.append(pipe([(-0.5, 1.05, 0.72), (1.72, 1.05, 0.72), (1.72, 1.05, 0.2)], 0.12, segs=10, fillet=0.18, fillet_segs=3, mat='pipe'))
    S += flange((-0.32, 1.05, 0.72), (1, 0, 0), 0.12)
    S.append(pipe([(0.42, 1.05, 2.26), (0.42, 1.05, 2.5), (1.24, 1.05, 2.5), (1.24, 1.05, 2.26)], 0.055, segs=8, fillet=0.12, fillet_segs=2, mat='copper'))
    S.append(pipe([(0.83, 1.05, 2.5), (0.83, 0.3, 2.5), (0.83, 0.1, 2.3), (0.83, 0.1, 1.5), (0.83, -0.2, 1.5)], 0.04, segs=6, fillet=0.10, fillet_segs=2, mat='copper'))
    # ---- control kiosk, gauge, beacon
    S.append(cabinet((1.62, 0.14, z0), (0.62, 0.36, 1.18), face='+X', body='hull_primary'))
    S.append(cy(0.13, 0.07, (-0.72, yv - 0.10, 2.50), 'metal_bare', 12, 0.01, axis=(0, -1, 0.2)))
    S += lamp((-0.72, 0.5, 2.96), 0.06)
    part('body', slim(S, SLIM), parent=r)
    empty('fx_main', (-0.72, yv, 2.3), parent=r)


# ============================================================================================= e
def dish(R, depth, segs=22, back='hull_secondary', front='hull_primary', ribs=8):
    """Parabolic dish at the origin opening along +Z: thin shell, rim, back ribs, feed horn on a tripod."""
    pr = [(R * t, depth * t * t) for t in (0.12, 0.35, 0.6, 0.82, 1.0)]
    P = [lathe([(0, -0.03)] + [(r_, z - 0.03) for r_, z in pr] + [(r_, z) for r_, z in reversed(pr)] + [(0, 0)], segs, mat=back)]
    assign_faces(P[0], front, lambda c, n, f: n.z > 0.05)
    P.append(lathe([(R - 0.01, depth - 0.045), (R + 0.03, depth - 0.045), (R + 0.03, depth + 0.02), (R - 0.01, depth + 0.02)], segs, cap=False, mat='metal_dark'))
    for k in range(ribs):
        a = 360 * k / ribs
        rib = extrude_polygon([(R * 0.1, -0.12), (R * 0.1, -0.02), (R * 0.6, depth * 0.36 - 0.02), (R * 0.98, depth - 0.03), (R * 0.6, depth * 0.36 - 0.09)], 0.035, plane='XZ', mat='metal_dark')
        P.append(xform(rib, rot=(0, 0, a)))
    f = R * 0.82
    for k in range(3):
        a = math.radians(120 * k + 30)
        P.append(rod((R * 0.8 * math.cos(a), R * 0.8 * math.sin(a), depth * 0.62), (0.03 * math.cos(a), 0.03 * math.sin(a), f), 0.014, 'metal_bare', 5))
    P.append(lathe([(0.0, f - 0.12), (0.05, f - 0.12), (0.11, f - 0.02), (0.11, f + 0.08), (0.05, f + 0.14), (0, f + 0.14)], 10, mat='metal_dark'))
    return P


def block_e(r):
    """Antenna relay: braced lattice mast with a service platform, sector panels, tracking dish, equipment shelter."""
    S = skid(3.6, 3.6)
    z0 = 0.26
    X, Y = 0.55, 0.62
    # ---- mast
    z1, r0, r1 = 5.0, 0.62, 0.20
    bays = 6

    def pt(i, t):
        q = r0 + (r1 - r0) * t
        a = math.radians(90 + 120 * i)
        return (X + q * math.cos(a), Y + q * math.sin(a), z0 + (z1 - z0) * t)
    S.append(cy(0.86, 0.14, (X, Y, z0 + 0.05), 'metal_dark', 6, 0.03))
    for i in range(3):
        S.append(cylinder(0.055, segs=8, between=(pt(i, 0), pt(i, 1)), mat='hull_primary'))
        S.append(cy(0.12, 0.07, pt(i, 0.028), 'metal_bare', 8, 0))
        for b in range(bays):
            t0, t1 = b / bays, (b + 1) / bays
            S.append(rod(pt(i, t0), pt((i + 1) % 3, t1), 0.022, 'metal_bare', 5))
            S.append(rod(pt(i, t1), pt((i + 1) % 3, t1), 0.025, 'metal_dark', 5))
    # service platform
    zp = 3.36
    S.append(prism(6, 0.70, 0.07, loc=(X, Y, zp), mat='grating'))
    hexa = [(X + 0.67 * math.cos(math.radians(a)), Y + 0.67 * math.sin(math.radians(a))) for a in range(0, 360, 60)]
    S += guard_rail(hexa, zp + 0.03, h=0.42, mat='metal_bare', closed=True, r=0.018)
    for x, y in hexa[::2]:
        S.append(beam((x, y, zp - 0.02), (X + (x - X) * 0.35, Y + (y - Y) * 0.35, zp - 0.6), 0.04))
    S += ladder(X, Y - 0.30, z0 + 0.1, zp + 0.1, n=(0, -1, 0), w=0.32, step=0.34, standoff=0.16)
    # sector panels round the head, light ring, whips, beacon
    for k in range(3):
        a = 120 * k + 30
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        S.append(bx((0.13, 0.30, 1.05), (X + 0.46 * ca, Y + 0.46 * sa, 4.62), 'hull_primary', 0.03, rot=(0, 0, a)))
        S.append(bx((0.03, 0.05, 0.8), (X + 0.53 * ca, Y + 0.53 * sa, 4.62), 'light_strip', 0, rot=(0, 0, a)))
        for z in (4.3, 4.9):
            S.append(beam((X, Y, z), (X + 0.42 * ca, Y + 0.42 * sa, z), 0.05, 0.05))
    S.append(cy(0.30, 0.08, (X, Y, z1 + 0.03), 'metal_dark', 12, 0.015))
    S.append(cylinder(0.05, 0.7, segs=8, r2=0.02, loc=(X, Y, z1 + 0.4), mat='metal_bare'))
    S += lamp((X, Y, z1 + 0.76), 0.07)
    for dx, dy, h in ((0.2, 0.1, 0.75), (-0.18, 0.14, 0.55)):
        S.append(rod((X + dx, Y + dy, z1), (X + dx * 1.1, Y + dy * 1.1, z1 + h), 0.013, 'metal_bare', 5))
    # microwave drums under the platform
    for a, z in ((205, 2.72), (-20, 2.45)):
        ax = (math.cos(math.radians(a)), math.sin(math.radians(a)), 0)
        S.append(lathe([(0.0, -0.10), (0.16, -0.10), (0.28, 0.02), (0.28, 0.20), (0.24, 0.23), (0, 0.26)], 16, axis=ax, loc=(X + 0.48 * ax[0], Y + 0.48 * ax[1], z), mat='hull_primary'))
        S.append(tube(0.295, 0.27, 0.05, segs=16, axis=ax, loc=(X + 0.62 * ax[0], Y + 0.62 * ax[1], z), mat='hull_accent'))
        S.append(beam((X, Y, z), (X + 0.45 * ax[0], Y + 0.45 * ax[1], z), 0.07))
    # ---- tracking dish on its own pedestal
    dx, dy, dz = -0.72, -0.66, 1.70
    S.append(lathe([(0.42, z0), (0.42, z0 + 0.10), (0.26, z0 + 0.24), (0.20, 0.95), (0.30, 1.0), (0.30, 1.12), (0, 1.12)], 16, loc=(dx, dy, 0), mat='hull_secondary'))
    ax = V((-0.30, -0.44, 0.95)).normalized()
    side = V((ax.y, -ax.x, 0)).normalized()
    for s in (-1, 1):
        q = V((dx, dy, 0)) + side * s * 0.23
        S.append(beam((q.x, q.y, 1.08), (q.x, q.y, dz + 0.1), 0.10, 0.20, 'hull_primary', 0.015))
    S.append(rod(tuple(V((dx, dy, dz)) - side * 0.33), tuple(V((dx, dy, dz)) + side * 0.33), 0.08, 'metal_bare', 10))
    S.append(bx((0.34, 0.34, 0.36), tuple(V((dx, dy, dz)) + ax * 0.02), 'metal_dark', 0.03, axis=tuple(ax)))
    S.append(xform(join(dish(1.10, 0.36)), axis=tuple(ax), loc=tuple(V((dx, dy, dz)) + ax * 0.26)))
    # ---- equipment shelter + cable tray to the mast, solar wing
    S.append(cabinet((-1.12, 1.16, z0), (0.95, 0.72, 1.30), face='-X', body='hull_primary'))
    S.append(heat_sink((0.5, 0.42, 0.10), fins=5, loc=(-1.02, 1.16, z0 + 1.33)))
    for k in range(3):
        S.append(pipe([(-0.80, 1.0 + 0.1 * k, 0.75), (-0.5, 1.0 + 0.1 * k, 0.5), (-0.2, 0.95 + 0.06 * k, 0.42), (X - 0.25, Y + 0.12 + 0.05 * k, 0.62), (X - 0.12, Y + 0.10 + 0.05 * k, 1.5)], 0.028, segs=5, curve=True, samples=3, mat='rubber'))
    # deck plates, battery bank, cable reel
    for x, y, w_, d_ in ((-0.85, -0.80, 1.5, 1.5), (0.55, 0.62, 2.0, 1.9), (1.0, -1.1, 1.35, 1.0)):
        S.append(bx((w_, d_, 0.03), (x, y, z0 + 0.012), 'hull_secondary', 0.01))
    for k in range(3):
        S.append(bx((0.30, 0.24, 0.42), (1.50, -0.32 + 0.30 * k, z0 + 0.22), 'hull_primary', 0.02))
        S.append(bx((0.32, 0.20, 0.05), (1.50, -0.32 + 0.30 * k, z0 + 0.45), 'metal_dark', 0))
        S.append(bx((0.02, 0.12, 0.05), (1.655, -0.32 + 0.30 * k, z0 + 0.32), 'light_strip', 0))
    S.append(lathe([(0, -0.19), (0.34, -0.19), (0.34, -0.15), (0.20, -0.14)], 16, axis=(1, 0.35, 0), loc=(0.16, -1.28, z0 + 0.36), mat='hull_accent'))
    S.append(lathe([(0.20, 0.14), (0.34, 0.15), (0.34, 0.19), (0, 0.19)], 16, axis=(1, 0.35, 0), loc=(0.16, -1.28, z0 + 0.36), mat='hull_accent'))
    S.append(lathe([(0.26, -0.14), (0.28, -0.09), (0.26, -0.05), (0.28, 0.0), (0.26, 0.05), (0.28, 0.09), (0.26, 0.14)], 16, cap=False, axis=(1, 0.35, 0), loc=(0.16, -1.28, z0 + 0.36), mat='rubber'))
    pan = [box((1.04, 0.74, 0.04), mat='metal_dark')] + [box((0.49, 0.32, 0.02), loc=(sx * 0.255, sy * 0.17, 0.02), mat='solar_cell') for sx in (-1, 1) for sy in (-1, 1)]
    S.append(xform(join(pan), rot=(32, 0, 0), loc=(1.12, -1.16, 0.86)))
    S.append(rod((1.12, -1.10, z0), (1.12, -1.10, 0.86), 0.05, 'metal_dark', 8))
    part('body', slim(S, SLIM), parent=r)
    empty('fx_main', (X, Y, z1 + 0.85), parent=r)


# ============================================================================================= f
def block_f(r):
    """Vent stack: louvred plenum house, three heat-blued stacks, catwalk between them.
    Stack mouths are at (x, y, z) = (-0.9, 0.55, 4.5), (0.62, 0.7, 3.5), (0.05, -0.75, 5.4): same anchors as the engine's stand-in."""
    S = skid(3.7, 3.5)
    z0 = 0.26
    zr = 1.52
    # ---- plenum house: battered walls, plate skin, louvre banks
    core = loft([[(-1.70, -1.55, z0), (1.70, -1.55, z0), (1.70, 1.55, z0), (-1.70, 1.55, z0)], [(-1.70, -1.55, 1.12), (1.70, -1.55, 1.12), (1.70, 1.55, 1.12), (-1.70, 1.55, 1.12)],
                 [(-1.42, -1.27, zr), (1.42, -1.27, zr), (1.42, 1.27, zr), (-1.42, 1.27, zr)]], mat='hull_secondary')
    S.append(face_plates(core, inset=0.05, thickness=0.04, chamfer=0.012, segs=1, cut=0.08, select=lambda c, n, a: 0.2 < n.z < 0.95, mat='hull_primary'))
    S.append(core)
    for sy in (-1, 1):
        for x in (-0.86, 0.86):
            S.append(louvre((x, sy * 1.545, 0.70), (0, sy, 0), 1.36, 0.66, n=5, depth=0.09))
        S.append(bx((0.16, 0.10, 0.80), (0, sy * 1.57, 0.70), 'hull_accent', 0.015))
    for sx in (-1, 1):
        S.append(bx((0.06, 1.1, 0.70), (sx * 1.70, -0.75, 0.70), 'hull_primary', 0.02))
        S.append(bx((0.06, 1.1, 0.70), (sx * 1.70, 0.75, 0.70), 'hull_primary', 0.02))
        S.append(bx((0.03, 0.06, 0.62), (sx * 1.715, 0, 0.70), 'light_strip', 0))
        S.append(bx((0.02, 0.8, 0.09), (sx * 1.735, -0.75, 0.50), 'hazard', 0))
    # ---- stacks
    stacks = ((-0.90, 0.55, 0.50, 4.5), (0.62, 0.70, 0.40, 3.5), (0.05, -0.75, 0.58, 5.4))
    for i, (x, y, R, h) in enumerate(stacks):
        zz = zr - 0.02
        zm = zr + (h - zr) * 0.50
        n = 22
        S.append(lathe([(R + 0.20, zz), (R + 0.20, zz + 0.09), (R + 0.02, zz + 0.32), (R + 0.02, zm)], n, cap=False, loc=(x, y, 0), mat='hull_primary' if i != 1 else 'hull_accent'))
        S.append(lathe([(R + 0.02, zm), (R + 0.075, zm + 0.01), (R + 0.075, zm + 0.11), (R - 0.03, zm + 0.13)], n, cap=False, loc=(x, y, 0), mat='metal_dark'))
        S.append(lathe([(R - 0.03, zm + 0.12), (R - 0.03, h - 0.62), (R + 0.02, h - 0.56), (R + 0.02, h - 0.50), (R - 0.03, h - 0.46), (R - 0.03, h - 0.30), (R + 0.09, h - 0.12), (R + 0.09, h), (R + 0.03, h),
                        (R - 0.08, h - 0.22), (R - 0.08, h - 0.60)], n, cap=False, loc=(x, y, 0), mat='metal_heat'))
        S.append(tube(R - 0.075, R - 0.115, 0.04, segs=n, loc=(x, y, h - 0.42), mat='emissive_secondary'))
        S.append(cylinder(R - 0.07, 0.02, segs=n, loc=(x, y, h - 0.55), mat='rubber'))
        for k in range(3):                               # baffle vanes in the mouth
            S.append(bx((2 * R - 0.18, 0.03, 0.2), (x, y, h - 0.30), 'metal_dark', 0, rot=(0, 0, 60 * k + 15)))
        if i != 1:                                       # standing seams on the lagging
            for k in range(4):
                a = 90 * k + 40
                S.append(bx((0.05, 0.06, zm - zz - 0.45), (x + (R + 0.03) * math.cos(math.radians(a)), y + (R + 0.03) * math.sin(math.radians(a)), (zm + zz + 0.36) / 2), 'metal_dark', 0, rot=(0, 0, a)))
        S.append(bolt_circle(R + 0.14, 6, r=0.03, loc=(x, y, zz + 0.075)))
    x, y, R, h = stacks[2]
    S.append(tube(R + 0.035, R - 0.02, 0.28, segs=22, loc=(x, y, 3.12), mat='hazard'))
    # ---- catwalk on the tall stack + ladder + ties
    zc = 3.66
    S.append(tube(R + 0.40, R - 0.04, 0.06, segs=18, loc=(x, y, zc), mat='grating'))
    pts = [(x + (R + 0.37) * math.cos(math.radians(a)), y + (R + 0.37) * math.sin(math.radians(a))) for a in range(-60, 241, 50)]
    S += guard_rail(pts, zc + 0.03, h=0.46, mat='metal_bare', r=0.02)
    for a in range(0, 360, 60):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        S.append(beam((x + (R + 0.36) * ca, y + (R + 0.36) * sa, zc - 0.03), (x + (R - 0.04) * ca, y + (R - 0.04) * sa, zc - 0.40), 0.045))
    S += ladder(x, y - R, zr, zc + 0.4, n=(0, -1, 0), standoff=0.16)
    S.append(beam((-0.9, 0.55, 3.0), (0.05, -0.75, 3.0), 0.09, 0.09))
    S.append(beam((0.62, 0.70, 2.86), (0.05, -0.75, 2.86), 0.09, 0.09))
    S.append(beam((-0.9, 0.55, 2.72), (0.62, 0.70, 2.72), 0.09, 0.09))
    S.append(pipe([(-0.38, 1.1, zr), (-0.38, 1.1, 2.0), (-0.1, 1.1, 2.0), (0.62, 1.12, 2.0)], 0.085, segs=8, fillet=0.16, fillet_segs=3, mat='copper'))
    S.append(cabinet((1.28, -1.0, zr - 0.02), (0.5, 0.34, 0.7), face='+X', body='hull_secondary'))
    S += lamp((x + R + 0.37, y, zc + 0.52), 0.06)
    part('body', slim(S, SLIM), parent=r)
    empty('fx_main', (0.05, -0.75, 5.4), parent=r)
    empty('fx_vent1', (-0.90, 0.55, 4.5), parent=r)
    empty('fx_vent2', (0.62, 0.70, 3.5), parent=r)


BLOCKS = {'a': (block_a, (1.0, -0.3, 1.5)), 'b': (block_b, (0.2, -0.6, 1.4)), 'c': (block_c, (0.0, -0.6, 2.0)), 'd': (block_d, (-0.4, -0.5, 1.5)),
          'e': (block_e, (-0.3, -0.2, 1.6)), 'f': (block_f, (0.0, -0.8, 3.4))}

if __name__ == '__main__':
    for i, (k, (fn, focus)) in enumerate(BLOCKS.items()):
        name = f'kit_block_{k}'
        if not wants(name):
            continue
        reset_scene(seed=40 + i)
        signature(0x2f7f92, 0x33d6ff)
        model = root(name)
        fn(model)
        check_normals(meshes_of(model))
        finish(model, name, kind='kit', budget=(1000, 8500), focus=focus, zoom=2.2)
