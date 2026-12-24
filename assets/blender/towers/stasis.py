"""Stasis tower, Mk I / II / III  ->  public/models/tower_stasis_mk{1,2,3}.glb

Area-slow field emitter: a low dish holding a pancake field coil, three armoured claw arms that
rise from its rim and curl over a caged energy core, levitating between them inside slowly
turning gimbal rings.  Mk II adds a second ring, flux fins and capacitor bottles; Mk III a third
ring and three secondary tusks.

    .tools/blender/blender -b --python assets/blender/towers/stasis.py -- --only mk3

Node tree
    tower_stasis_mk<n>
    |- base                 foundation, dish, coil, arms
    |- glow_field           light ring in the dish + pedestal lens
    |- glow_arms            inner light channels and emitter tips of the arms
    |- glow_warn            amber beacons
    `- yaw                  empty (the tower is radially symmetric; carries the levitating core)
       |- spin_core         empty {axis: Z}: core_shell + glow_core
       |- spin_ring1..3     empty {axis: Z}: ring1_body + glow_ring1 ...
       `- fx_main           centre of the core;   fx_charge = dish lens, fx_tip1..3 = arm tips
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_b_kit import *  # noqa: E402,F401,F403

CFG = {
    1: dict(s=1.00, cz=1.52, D=0.76, w=0.36, d=0.27, th=0.026, core=0.28, rings=[(0.56, 22, 0.55)], crown=0.00, coils=1, fins=0),
    2: dict(s=1.00, cz=1.62, D=0.88, w=0.39, d=0.29, th=0.030, core=0.29, rings=[(0.52, 58, -0.8), (0.70, 18, 0.5)], crown=0.05,
            coils=2, fins=1),
    3: dict(s=1.05, cz=1.78, D=1.00, w=0.43, d=0.31, th=0.034, core=0.31, rings=[(0.50, 74, 1.0), (0.66, -40, -0.7), (0.84, 15, 0.45)],
            crown=0.10, coils=3, fins=2),
}
ARMS = (90, 210, 330)          # one at the back, two flanking the open front
GAPS = (270, 30, 150)          # front console, two capacitor bays
R_WALL, Z_WALL = 1.10, 0.44


def wall_r(z, s):
    return s * lerp(1.17, 1.08, (z - 0.10) / 0.36)


# =============================================================================================
def build_dish(mk, c):
    s, th = c['s'], c['th']
    S = []
    # ---- foundation with three arm pads
    S.append(extrude_polygon(circle_points(1.30 * s, 12, start=15), 0.06, bevel=0.012, mat='metal_dark'))
    S.append(extrude_polygon(circle_points(1.225 * s, 12, start=15), 0.055, bevel=0.012, loc=(0, 0, 0.052), mat='hull_secondary'))
    # ---- dish: outer wall, rim, funnel, pedestal foot
    S.append(lathe([(wall_r(0.1, s), 0.10), (wall_r(0.44, s), 0.44, 0.012), (1.06 * s, 0.475, 0.01), (0.965 * s, 0.475, 0.008), (0.955 * s, 0.44),
                    (0.905 * s, 0.44), (0.895 * s, 0.46, 0.006), (0.865 * s, 0.46, 0.006), (0.855 * s, 0.40), (0.70 * s, 0.375), (0.52 * s, 0.35),
                    (0.42 * s, 0.35), (0.42 * s, 0.30)], 60, cap=False, fillet_segs=2, mat='hull_secondary'))
    S.append(lathe([(0.957 * s, 0.442), (0.957 * s, 0.456), (0.903 * s, 0.456), (0.903 * s, 0.442)], 60, cap=False, mat='emissive_primary'))
    # ---- pancake field coil: concentric copper turns, clamped by radial bars
    n, r0, r1 = 6, 0.53 * s, 0.845 * s
    prof, step = [(r1 + 0.002, 0.36)], (r1 - r0) / n
    for i in range(n):
        ra = r1 - step * i
        z = lerp(0.425, 0.375, i / (n - 1))
        prof += [(ra, z - 0.03), (ra - step * 0.22, z + 0.004), (ra - step * 0.66, z + 0.004), (ra - step * 0.88, z - 0.03)]
    prof.append((r0 - 0.002, 0.34))
    S.append(lathe(prof, 48, cap=False, smooth=60, mat='copper'))
    nb = 9 if mk == 3 else 6
    for i in range(nb):
        a = 30 + 360 / nb * i
        bar = extrude_polygon([(0.485 * s, 0.33), (0.875 * s, 0.38), (0.875 * s, 0.475), (0.855 * s, 0.485), (0.52 * s, 0.435), (0.485 * s, 0.415)], 0.075,
                              plane='XZ', bevel=0.008, segs=1, mat='metal_dark')
        cap = armor_plate(cut_rect_points(0.05, 0.27, 0.012), 0.014, 0.004, segs=1, axis=(-0.148, 0, 0.989), loc=(0.688 * s, 0, 0.458),
                          mat='hull_primary' if i % 2 else 'hull_accent')
        b = bolts([(0.52 * s, 0, 0.433), (0.852 * s, 0, 0.482)], r=0.013)
        S.append(xform(join([bar, cap, b]), rot=(0, 0, a)))
    # ---- pedestal: ceramic stack, copper throat, upward lens
    S.append(lathe([(0.45 * s, 0.33), (0.45 * s, 0.40, 0.012), (0.37 * s, 0.45, 0.01), (0.33 * s, 0.45), (0.33 * s, 0.50)], 40, cap=False, mat='metal_dark'))
    S.append(bolt_circle(0.405 * s, 12, r=0.013, loc=(0, 0, 0.428), start=15))
    pf = []
    for i in range(3):
        z = 0.45 + i * 0.045
        pf += [(0.27 * s, z), (0.315 * s - i * 0.02, z + 0.012, 0.006), (0.315 * s - i * 0.02, z + 0.030, 0.006), (0.27 * s, z + 0.044)]
    S.append(lathe(pf, 30, cap=False, fillet_segs=1, mat='ceramic'))
    S.append(lathe([(0.27 * s, 0.57), (0.285 * s, 0.585, 0.008), (0.285 * s, 0.625, 0.01), (0.22 * s, 0.655, 0.01), (0.185 * s, 0.655), (0.17 * s, 0.61), (0, 0.61)],
                   30, fillet_segs=2, mat='metal_bare'))
    S.append(lathe([(0.16 * s, 0.61), (0.14 * s, 0.635), (0.08 * s, 0.655), (0, 0.662)], 24, smooth=180, cap=False, mat='emissive_primary'))
    for i in range(3 + mk):                             # iris vanes break the lens up
        S.append(xform(box((0.13 * s, 0.022, 0.03), bevel=0.005, segs=1, loc=(0.125 * s, 0, 0.655), mat='metal_dark'), rot=(0, 0, 360 / (3 + mk) * i)))
    S.append(lathe([(0.066, 0.64), (0.066, 0.672, 0.006), (0.036, 0.672, 0.004), (0.036, 0.64)], 20, cap=False, mat='metal_dark'))
    # ---- wall armour: two plates per gap, rim plates on top, accent line, bolts
    for g in GAPS:
        for sg in (-1, 1):
            a0, a1 = (g + 1.6, g + 37) if sg > 0 else (g - 37, g - 1.6)
            z0, h = 0.15, 0.24
            pl = arc_plate(wall_r(z0, s) - 0.004, th, a0, a1, h, z=z0, r_top=wall_r(z0 + h, s) - 0.004, bevel=0.01)
            am = (a0 + a1) / 2
            p = polar(wall_r(0.27, s) + th, am, 0.27)
            if g != 270:
                cut_slots(pl, p, polar(1, am, 0.24), size=(0.026, 0.13), count=1, depth=0.03, mat='carbon', rounded=False)
                for q in (-5.0, 5.0):
                    cut_slots(pl, polar(wall_r(0.27, s) + th, am + q, 0.27), polar(1, am + q, 0.24), size=(0.026, 0.13), count=1, depth=0.03, mat='carbon', rounded=False)
            S.append(pl)
            b = bolts([polar(wall_r(z, s) + th - 0.001, a, z) for a in (a0 + 3, a1 - 3) for z in (0.185, 0.355)], r=0.012)
            S.append(b)
            S.append(annular(0.972 * s, 1.10 * s, 0.468, 0.468 + th * 0.9, a0, a1, bevel=0.009))
        S.append(annular(1.012 * s, 1.052 * s, 0.468, 0.468 + th * 0.9 + 0.006, g - 27, g + 27, bevel=0.003, mat='hull_accent'))
    # ---- front console
    zc = 0.12
    S.append(tapered_box((0.42, 0.24, 0.30), top=(0.86, 0.45), shift=(0, 0.05), bevel=0.014, loc=(0, -1.215 * s, zc + 0.14), mat='hull_secondary'))
    nrm = (0, -0.90, 0.41)
    S.append(armor_plate(cut_rect_points(0.35, 0.22, 0.03), 0.016, 0.006, axis=nrm, loc=(0, -1.283 * s, zc + 0.15), mat='hull_primary'))
    S.append(armor_plate(rect_points(0.24, 0.105), 0.006, 0.002, segs=1, axis=nrm, loc=(0, -1.300 * s - 0.004, zc + 0.178), mat='screen'))
    S.append(armor_plate(rect_points(0.24, 0.022), 0.006, 0.0, axis=nrm, loc=(0, -1.300 * s - 0.044, zc + 0.095), mat='hazard'))
    # ---- capacitor bays in the two other gaps
    for g in (30, 150):
        P = []
        k = (2, 3, 3)[mk - 1]                         # bottles per bay
        r = (0.064, 0.064, 0.074)[mk - 1]
        for i in range(k):
            y = (i - (k - 1) / 2) * (2 * r + 0.04)
            h = 0.30 + 0.05 * mk
            x = math.sqrt(max(0.1, (1.285 * s) ** 2 - y * y)) - 0.0
            P.append(lathe([(0, 0.09), (r + 0.012, 0.09), (r + 0.012, 0.15, 0.006), (r, 0.16), (r, 0.10 + h * 0.52), (r + 0.006, 0.105 + h * 0.52, 0.003),
                            (r + 0.006, 0.12 + h * 0.62, 0.003), (r, 0.125 + h * 0.62), (r, 0.06 + h, 0.02), (0.03, 0.09 + h, 0.008), (0.03, 0.12 + h, 0.006), (0, 0.12 + h)],
                           14, fillet_segs=1, loc=(x, y, 0), mat='ceramic'))
            assign_faces(P[-1], 'metal_dark', lambda p, nn, f: p.z < 0.158)
            assign_faces(P[-1], 'hull_accent', lambda p, nn, f, h=h, x=x, y=y, r=r: 0.10 + h * 0.52 < p.z < 0.126 + h * 0.62)
            assign_faces(P[-1], 'metal_bare', lambda p, nn, f, h=h: p.z > 0.085 + h)
            P.append(pipe([(x, y, 0.10 + h), (x, y, 0.16 + h), (x - 0.13, y * 0.9, 0.16 + h), (x - 0.24, y * 0.8, 0.44)], 0.013, segs=6, fillet=0.045, fillet_segs=2, mat='copper'))
        w = (2 * r + 0.04) * k + 0.06
        P.append(box((0.045, w, 0.04), bevel=0.008, segs=1, loc=(1.285 * s + 0.052, 0, 0.25), mat='metal_dark'))
        for sy in (-1, 1):
            P.append(box((0.16, 0.03, 0.24), bevel=0.006, segs=1, loc=(1.24 * s, sy * (w / 2 - 0.006), 0.20), mat='metal_dark'))
        S.append(xform(join(P), rot=(0, 0, g)))
    return S


# =============================================================================================
def arm_spine(c, scale=1.0):
    """Claw curve in the (r, z) plane, ending on the 47-degree ray through the core, aimed at it."""
    s, cz, up = c['s'], c['cz'], c['crown']
    k = c['w'] / 0.36
    e = c['D'] + 0.27
    ca, sa = math.cos(math.radians(47)), math.sin(math.radians(47))
    top = cz + sa * (e + 0.20)
    return Spine([(1.24 * s, 0.14), (1.375 * s, 0.50), ((1.475 - 0.03 * c['fins']) * s, lerp(0.5, top, 0.36)), ((1.44 - 0.02 * c['fins']) * s, lerp(0.5, top, 0.68)),
                  (1.235 * s, top - 0.11 + up * 0.3), (ca * (e + 0.24), top + 0.03 + up * 0.3), (ca * e, cz + sa * e)]), (-ca, 0.0, -sa)


def build_arm(mk, c):
    """One claw arm in the XZ plane (rises at +X, curls towards the axis)."""
    s, th = c['s'], c['th']
    sp, aim = arm_spine(c)
    S = []

    def W(t):
        return c['w'] * lerp(1.0, 0.52, t ** 1.1)

    def Dp(t):
        return c['d'] * lerp(1.05, 0.60, t)
    # structural beam
    S.append(sp.loft(0.0, 1.0, lambda t: rect_sec(W(t), Dp(t), 0.035), n=16, mat='metal_dark'))
    # armour shells with dark gaps; a copper winding sits in the widest gap
    plates = [(0.10, 0.315), (0.335, 0.535), (0.665, 0.90)]
    coil_t = (0.553, 0.648)
    for i, (t0, t1) in enumerate(plates):
        def sec(t, t0=t0, t1=t1):
            k = (t - t0) / (t1 - t0)
            return channel_sec(W(t), Dp(t), th, Dp(t) * (0.80 - 0.28 * abs(2 * k - 1) ** 3), 0.06)
        S.append(sp.loft(t0, t1, sec, n=6, bevel=0.009, segs=1, mat='hull_primary'))
        # bolts near the four corners of each shell
        pts = []
        for t in (t0 + 0.022, t1 - 0.022):
            for sy in (-1, 1):
                pts.append((t, sy))
        for t, sy in pts:
            p, _, N = sp.at(t)
            S.append(bolts([sp.point(t, sy * (W(t) / 2 - 0.05), Dp(t) / 2 + th + 0.002)], r=0.012, normal=N))
        # side vents on the lowest shell / signature inlay on the middle one
    # signature inlay: recessed dark bed + colour bar on the two lower shells, chevrons near the crown
    for t0, t1, f in ((0.145, 0.27, 0.44), (0.365, 0.505, 0.42), (0.70, 0.84, 0.40)):
        S.append(sp.loft(t0, t1, lambda t: strip_sec(W(t) * f + 0.03, 0.012, Dp(t) / 2 + th + 0.004), n=5, mat='hull_secondary'))
        S.append(sp.loft(t0 + 0.006, t1 - 0.006, lambda t: strip_sec(W(t) * f, 0.014, Dp(t) / 2 + th + 0.009), n=5, mat='hull_accent'))
    # copper winding: ribbed collar round the beam
    nt = 7
    rings_t = []
    for i in range(nt):
        a, b = coil_t[0] + (coil_t[1] - coil_t[0]) * i / nt, coil_t[0] + (coil_t[1] - coil_t[0]) * (i + 1) / nt
        rings_t += [(a, 0.012), (lerp(a, b, 0.25), 0.034), (lerp(a, b, 0.75), 0.034)]
    rings_t.append((coil_t[1], 0.012))
    rr = []
    for t, g in rings_t:
        p, _, N = sp.at(t)
        rr.append([(p[0] + N[0] * v, u, p[2] + N[2] * v) for u, v in rect_sec(W(t) + 2 * g, Dp(t) + 2 * g, 0.05)])
    wind = loft(rr, mat='copper', smooth=50)
    if mk >= 2:                                         # alternate turns glow once the coil is up-rated
        for i in ((2, 4) if mk == 2 else (1, 3, 5)):
            lo_, hi_ = (sp.pos(lerp(*coil_t, (i + j) / nt))[2] for j in (0.0, 1.0))
            assign_faces(wind, 'emissive_primary', lambda p, n, f: lo_ < p.z < hi_)
    S.append(wind)
    for t in coil_t:                                    # winding cheeks
        S.append(sp.loft(t - 0.008, t + 0.008, lambda q: rect_sec(W(q) + 0.115, Dp(q) + 0.115, 0.055), n=1, bevel=0.004, mat='hull_secondary'))
    # inner light channel: dark bezel rails + glowing strip facing the core
    for t0, t1 in ((0.17, 0.325), (0.345, 0.53), (0.67, 0.86)):
        S.append(sp.loft(t0, t1, lambda t: strip_sec(W(t) * 0.46, -0.03, -Dp(t) / 2 - 0.006), n=6, mat='carbon'))
        S.append(sp.loft(t0 + 0.008, t1 - 0.008, lambda t: strip_sec(W(t) * 0.46 - 0.05, -0.012, -Dp(t) / 2 - 0.022), n=6, mat='emissive_primary'))
    # coolant line along each flank
    for sy in (-1, 1):
        pts = [sp.point(t, sy * (W(t) / 2 + (0.012 if 0.52 > t or t > 0.68 else 0.062)), -Dp(t) * 0.34) for t in (0.06, 0.14, 0.24, 0.34, 0.44, 0.53, 0.60, 0.67, 0.76, 0.86)]
        S.append(pipe(pts, 0.0145, segs=5, curve=True, samples=2, mat='copper' if sy > 0 else 'rubber'))
    # emitter head aimed at the core
    end = sp.pos(1.0)
    k = c['w'] / 0.36
    S.append(lathe([(0.0, -0.10), (0.10 * k, -0.10), (0.115 * k, -0.02, 0.01), (0.115 * k, 0.03, 0.01), (0.07 * k, 0.045), (0.07 * k, 0.06), (0, 0.06)], 16, fillet_segs=1, axis=aim, loc=end,
                   mat='hull_secondary'))
    pf = []
    for i in range(3):
        z = 0.045 + i * 0.036
        q = (0.092 - 0.012 * i) * k
        pf += [(0.05 * k, z), (q, z + 0.008, 0.005), (q, z + 0.024, 0.005), (0.05 * k, z + 0.034)]
    S.append(lathe(pf, 14, fillet_segs=1, cap=False, axis=aim, loc=end, mat='ceramic'))
    S.append(lathe([(0.0, 0.145), (0.058 * k, 0.145), (0.064 * k, 0.155, 0.004), (0.064 * k, 0.185, 0.006), (0.045 * k, 0.195), (0, 0.195)], 14, fillet_segs=1, axis=aim, loc=end, mat='copper'))
    S.append(lathe([(0.046 * k, 0.19), (0.046 * k, 0.205), (0.03 * k, 0.24), (0, 0.262)], 16, smooth=60, axis=aim, loc=end, mat='emissive_primary'))
    # flanking prongs
    for sy in (-1, 1):
        pr = extrude_polygon([(-0.10, -0.06), (0.05, -0.075), (0.20, -0.045), (0.285, -0.008), (0.285, 0.008), (0.16, 0.035), (0.02, 0.06), (-0.10, 0.06)], 0.034, plane='XZ',
                             bevel=0.009, segs=1, mat='hull_primary')
        ang = math.degrees(math.atan2(-aim[2], aim[0]))
        xform(pr, scale=(k, 1, k))
        xform(pr, rot=(0, ang, 0), loc=(end[0], sy * 0.128 * k, end[2]))
        S.append(pr)
        S.append(cylinder(0.034, 0.02, segs=12, bevel=0.004, bevel_segs=1, axis=(0, sy, 0), loc=(end[0], sy * (0.128 * k + 0.02), end[2]), mat='metal_bare'))
    # shoulder housing on the pad, hinge pin, ram
    S.append(box((0.54, c['w'] + 0.22, 0.09), bevel=0.014, loc=(1.36 * s, 0, 0.045), mat='metal_dark'))
    S.append(bolts([(x * s, sy * (c['w'] / 2 + 0.075), 0.088) for x in (1.17, 1.36, 1.55) for sy in (-1, 1)], r=0.020))
    for sy in (-1, 1):
        y = sy * (c['w'] / 2 + 0.045)
        S.append(extrude_polygon([(1.08 * s, 0.07), (1.58 * s, 0.07), (1.575 * s, 0.20), (1.50 * s, 0.47), (1.40 * s, 0.56), (1.27 * s, 0.56), (1.10 * s, 0.46)], 0.055,
                                 plane='XZ', bevel=0.012, segs=1, loc=(0, y, 0), mat='hull_secondary'))
        S.append(extrude_polygon(inset_points([(1.12 * s, 0.10), (1.56 * s, 0.10), (1.55 * s, 0.20), (1.48 * s, 0.45), (1.39 * s, 0.53), (1.28 * s, 0.53), (1.12 * s, 0.44)], 0.012), 0.03,
                                 plane='XZ', bevel=0.009, segs=1, loc=(0, y + sy * 0.034, 0), mat='hull_primary'))
        S.append(cylinder(0.082, 0.05, segs=18, bevel=0.01, bevel_segs=1, axis=(0, sy, 0), loc=(1.345 * s, y + sy * 0.055, 0.40), mat='metal_dark'))
        S.append(cylinder(0.046, 0.03, segs=14, bevel=0.006, bevel_segs=1, axis=(0, sy, 0), loc=(1.345 * s, y + sy * 0.085, 0.40), mat='metal_bare'))
        S.append(bolts([(x * s, y + sy * 0.049, z) for x, z in ((1.18, 0.15), (1.50, 0.15), (1.19, 0.40))], r=0.012, normal=(0, sy, 0)))
    S.append(wedge((c['w'] * 0.92, 0.15, 0.15), bevel=0.012, rot=(0, 0, 90), loc=(1.53 * s, 0, 0.075), mat='hazard'))
    # hydraulic ram from the dish rim to the inside of the arm
    q = sp.point(0.40, 0, -Dp(0.4) / 2 - 0.03)
    S.append(box((0.12, 0.15, 0.08), bevel=0.01, segs=1, loc=(1.03 * s, 0, 0.50), mat='metal_dark'))
    S.append(ram((1.03 * s, 0, 0.56), (q[0] + 0.03, 0, q[2]), r=0.042 + 0.003 * mk))
    # Mk II+: flux fins on the arm's back, beacon on the shoulder
    if c['fins']:
        for f in range(c['fins']):
            for sy in ((0,) if c['fins'] == 1 else (-1, 1)):
                if c['fins'] == 2 and f:
                    continue
                y = sy * W(0.5) * 0.36
                # swept dorsal blade hugging the spine
                ts = [0.40, 0.46, 0.53, 0.60, 0.67, 0.72]
                hs = [0.0, 0.055, 0.085, 0.095, 0.085, 0.0]
                rings = []
                for t, h in zip(ts, hs):
                    b0 = Dp(t) / 2 + 0.015
                    p, _, N = sp.at(t)
                    top = b0 + th + 0.012 + h * (1.0 if mk == 2 else 1.15)
                    rings.append([(p[0] + N[0] * v, y + u, p[2] + N[2] * v) for u, v in ((-0.02, b0), (0.02, b0), (0.02, top - 0.012), (0.01, top), (-0.01, top), (-0.02, top - 0.012))])
                S.append(loft(rings, mat='hull_accent'))
        for sy in (-1, 1):
            S.append(beacon(0.03, loc=(1.20 * s, sy * (c['w'] / 2 + 0.05), 0.545)))
    return S, off(end, aim, 0.27)


def build_tusk(mk, c):
    """Mk III secondary emitter between the arms: a short curved tusk behind the capacitor bay."""
    s = c['s']
    sp = Spine([(1.10 * s, 0.40), (1.20 * s, 0.72), (1.225 * s, 0.98), (1.16 * s, 1.21), (1.03 * s, 1.37)])
    S = [sp.loft(0, 1, lambda t: rect_sec(lerp(0.20, 0.075, t), lerp(0.17, 0.07, t), 0.02), n=10, bevel=0.005, mat='metal_dark')]
    for t0, t1 in ((0.16, 0.48), (0.53, 0.86)):
        S.append(sp.loft(t0, t1, lambda t: channel_sec(lerp(0.20, 0.075, t), lerp(0.17, 0.07, t), 0.022, lerp(0.12, 0.05, t), 0.03), n=6, bevel=0.005, mat='hull_primary'))
    S.append(sp.loft(0.22, 0.42, lambda t: strip_sec(lerp(0.20, 0.075, t) * 0.4, 0.014, lerp(0.17, 0.07, t) / 2 + 0.028), n=4, mat='hull_accent'))
    S.append(sp.loft(0.18, 0.84, lambda t: strip_sec(0.034, -0.014, -lerp(0.17, 0.07, t) / 2 - 0.004), n=8, mat='emissive_primary'))
    p, T, _ = sp.at(1.0)
    S.append(lathe([(0, -0.03), (0.05, -0.03), (0.055, -0.01, 0.005), (0.055, 0.03, 0.005), (0.035, 0.04), (0.035, 0.05), (0, 0.05)], 14, axis=T, loc=p, mat='copper'))
    S.append(lathe([(0.034, 0.048), (0.03, 0.09), (0.012, 0.14), (0, 0.15)], 12, axis=T, loc=p, smooth=60, mat='emissive_primary'))
    S.append(box((0.24, 0.32, 0.16), bevel=0.014, loc=(1.09 * s, 0, 0.47), mat='hull_secondary'))
    S.append(bolts([(1.09 * s + x, y, 0.549) for x in (-0.09, 0.09) for y in (-0.13, 0.13)], r=0.013))
    return S


# =============================================================================================
def build_core(mk, c):
    """Caged core at the origin: (shell parts, glow parts)."""
    R = c['core']
    S, G = [], []
    G.append(sphere(R * 0.80, 28, 14, mat='emissive_primary'))
    npet = 4 + mk
    # spherical armour petals, upper and lower, leaving glowing seams between them
    def petal_prof(e0, e1, r0, r1, n=5):
        ang = [lerp(e0, e1, i / n) for i in range(n + 1)]
        return [(r1 * math.cos(math.radians(a)), r1 * math.sin(math.radians(a))) for a in ang] + \
               [(r0 * math.cos(math.radians(a)), r0 * math.sin(math.radians(a))) for a in reversed(ang)]
    for up in (1, -1):
        for i in range(npet):
            a = 360 / npet * (i + (0.5 if up < 0 else 0))
            hw = 180 / npet - 6.5
            pr = petal_prof(13, 58, R * 0.90, R * 1.03)
            if up < 0:
                pr = [(r, -z) for r, z in reversed(pr)]
            p = lathe(pr, 6, closed=True, arc=(a - hw, a + hw), smooth=35, mat='hull_primary')
            bevel_edges(p, 0.007, 1, 50.0)
            S.append(p)
            m = polar(R * 1.03 * math.cos(math.radians(24)), a, up * R * 1.03 * math.sin(math.radians(24)))
            S.append(bolts([m], r=0.012, normal=m))
        cap = lathe([(R * 0.36, 0.0), (R * 0.40, R * 0.06, 0.006), (R * 0.33, R * 0.17, 0.008), (R * 0.22, R * 0.20, 0.006), (R * 0.16, R * 0.11), (0, R * 0.11)], 20, fillet_segs=1, mat='metal_dark')
        S.append(xform(cap, axis=(0, 0, up), loc=(0, 0, up * R * 0.86)))
        G.append(lathe([(R * 0.15, R * 0.11), (R * 0.12, R * 0.17), (0, R * 0.19)], 16, cap=False, axis=(0, 0, up), loc=(0, 0, up * R * 0.86), smooth=80, mat='emissive_primary'))
    # equatorial band: accent hoop with lugs
    S.append(tube(R * 1.10, R * 0.93, R * 0.15, segs=40, bevel=0.008, bevel_segs=1, mat='hull_accent'))
    for i in range(npet):
        a = 360 / npet * (i + 0.25)
        S.append(box((R * 0.17, R * 0.20, R * 0.27), bevel=0.008, segs=1, loc=(R * 1.09, 0, 0), mat='metal_bare'))
        xform(S[-1], rot=(0, 0, a))
    return S, G


def build_ring(mk, c, i, R, tilt):
    """Gimbal ring of radius R lying in XY, then tilted: (parts, glow)."""
    w, h = 0.062, 0.085                                 # radial depth, height
    S, G = [], []
    S.append(lathe([(R - w / 2, -h / 2 + 0.01, 0.006), (R + w / 2, -h / 2 + 0.01), (R + w / 2, h / 2 - 0.01), (R - w / 2, h / 2 - 0.01, 0.006)], 48, closed=True, fillet_segs=1,
                   mat='metal_dark'))
    n = (4, 5, 6)[i] if mk == 3 else (4 + 2 * i if mk == 2 else 6)
    for k in range(n):
        a = 360 / n * k
        half = 180 / n - 6.0
        # white armour saddle over the outer edge
        o = lathe([(R - 0.004, -h / 2 - 0.004), (R + w / 2 + 0.018, -h / 2 - 0.004, 0.012), (R + w / 2 + 0.018, h / 2 + 0.004, 0.012), (R - 0.004, h / 2 + 0.004)], max(4, int(half / 3.2)),
                  closed=True, arc=(a - half, a + half), fillet_segs=2, mat='hull_primary')
        bevel_edges(o, 0.005, 1, 55.0)
        S.append(o)
        # node clamp between the saddles
        nd = [box((w + 0.055, 0.085, h + 0.045), bevel=0.011, segs=1, loc=(R + 0.004, 0, 0), mat='hull_accent' if k % 2 == 0 else 'hull_secondary'),
              cylinder(0.021, 0.02, segs=8, axis=(1, 0, 0), loc=(R + w / 2 + 0.036, 0, 0), mat='metal_bare')]
        for sz in (-1, 1):
            nd.append(bolts([(R + 0.004, 0, sz * (h / 2 + 0.021))], r=0.015, normal=(0, 0, sz)))
        S.append(xform(join(nd), rot=(0, 0, a + 180 / n)))
    # light line on the inner face
    G.append(lathe([(R - w / 2 + 0.002, 0.016), (R - w / 2 - 0.007, 0.015), (R - w / 2 - 0.007, -0.015), (R - w / 2 + 0.002, -0.016)], 48, cap=False, mat='emissive_primary'))
    # thin light lines on both rims of the ring, visible from above
    for sz in (-1, 1):
        G.append(lathe([(R - 0.007, h / 2 - 0.016), (R - 0.007, h / 2 - 0.004), (R - w / 2 + 0.004, h / 2 - 0.007)], 48, cap=False,
                       axis=(0, 0, sz), mat='emissive_primary'))
    for o in S + G:
        xform(o, rot=(tilt, 0, 35 * i))
    return S, G


def build(mk):
    c = CFG[mk]
    C = (0, 0, c['cz'])
    r = root(f'tower_stasis_mk{mk}')
    S = build_dish(mk, c)
    arm, tip = build_arm(mk, c)
    S.append(arrayed(arm, ARMS))
    if mk == 3:
        S.append(arrayed(build_tusk(mk, c), GAPS))
    base = join(S)
    glow = extract_material(base, 'emissive_primary')
    warn = extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    lim = 0.96 * c['s']
    field = extract_faces(glow, lambda p, n, f: p.z < 0.68 and math.hypot(p.x, p.y) < lim)
    part('glow_field', field, parent=r, origin=(0, 0, 0.45))
    part('glow_arms', glow, parent=r, origin=C)
    if warn is not None:
        part('glow_warn', warn, parent=r, origin=(0, 0, 0.55))
    yaw = empty('yaw', (0, 0, 0.66), parent=r)
    CS, CG = build_core(mk, c)
    for o in CS + CG:
        xform(o, loc=C)
    # spin* nodes are empties with the meshes below: GLTFLoader splits a multi-material mesh into children that
    # inherit the "spin..." name, and a name-matching spinner would then turn body and glow at different rates
    core = empty('spin_core', C, parent=yaw, props={'axis': 'Z', 'speed': 0.9})
    part('core_shell', CS, parent=core, origin=C)
    part('glow_core', CG, parent=core, origin=C)
    for i, (R, tilt, speed) in enumerate(c['rings']):
        RS, RG = build_ring(mk, c, i, R, tilt)
        for o in RS + RG:
            xform(o, loc=C)
        ring = empty(f'spin_ring{i + 1}', C, parent=yaw, props={'axis': 'Z', 'speed': speed})
        part(f'ring{i + 1}_body', RS, parent=ring, origin=C)
        part(f'glow_ring{i + 1}', RG, parent=ring, origin=C)
    empty('fx_main', C, parent=yaw)
    empty('fx_charge', (0, 0, 0.68), parent=r)
    for i, a in enumerate(ARMS, start=1):
        empty(f'fx_tip{i}', polar(tip[0], a, tip[2]), parent=r)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_stasis_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0x5b50d8, 0x7a6cff)                   # Stasis blue-violet (preview tint only)
        finish(build(mk), name, kind='tower', focus=(0.1, -0.35, CFG[mk]['cz'] - 0.05), zoom=1.9)
