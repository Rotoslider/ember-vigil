"""Quake tower, Mk I / II / III  ->  public/models/tower_quake_mk{1,2,3}.glb

Seismic pile-driver: a heavy hammer hangs between three vertical guide rails inside an armoured tripod.
A long hydraulic cylinder on the crown lifts it by its polished rod and slams it onto the anvil in the
ground plate, whose resonance ring and radial channels carry the pulse outwards.  Mk II adds three lift
rams, leg shrouds and shock springs; Mk III a second glowing coil deck, exhaust stacks and three
satellite thumpers between the feet.

    .tools/blender/blender -b --python assets/blender/towers/quake.py -- --only mk3

Node tree (the tower does not turn, so there is no yaw)
    tower_quake_mk<n>
    |- base                 ground plate, anvil, tripod, guide rails, crown, cylinder
    |- glow_ring            resonance ring + radial channels in the ground plate
    |- glow_charge          charge windows / coils on the crown and the legs
    |- glow_warn            amber beacons
    |- anim_hammer          {slide, Z, -D}: MODELLED RAISED; displaced by dist it rests exactly on the anvil
    |  `- glow_hammer       ring and slots of the hammer head
    |- anim_ram1..3         Mk III satellite thumpers, same convention
    |- fx_main              centre of the anvil's strike face;  fx_vent1..3 = crown exhausts
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_c_kit import *  # noqa: E402,F401,F403
from _towers_c_kit import arc_armor, arc_strip, box  # noqa: E402

CFG = {     # D stroke, Rh hammer radius, Hh hammer height, w/d leg section, plate thickness, decks of weights
    1: dict(s=0.96, D=1.00, Rh=0.50, Hh=0.80, w=0.30, d=0.24, th=0.028, weights=2, lifts=0, cyl=0.200, crown=0.62),
    2: dict(s=1.00, D=1.08, Rh=0.55, Hh=0.92, w=0.35, d=0.27, th=0.032, weights=3, lifts=1, cyl=0.220, crown=0.68),
    3: dict(s=1.06, D=1.16, Rh=0.61, Hh=1.06, w=0.40, d=0.30, th=0.036, weights=3, lifts=1, cyl=0.250, crown=0.76),
}
LEGS = (90, 210, 330)
GAPS = (270, 30, 150)
ZA = 0.36                              # strike face of the anvil


def dims(c):
    zb = ZA + c['D']                   # raised hammer: striker face
    zt = zb + c['Hh']                  # hammer top
    zc = zt + 0.14                     # crown underside
    return zb, zt, zc


# =============================================================================================
def build_ground(mk, c):
    s, th = c['s'], c['th']
    S = []
    S.append(extrude_polygon(circle_points(1.44 * s, 12, start=15), 0.07, bevel=0.014, mat='metal_dark'))
    S.append(extrude_polygon(circle_points(1.36 * s, 12, start=15), 0.06, bevel=0.012, loc=(0, 0, 0.062), mat='hull_secondary'))
    # ---- resonance dish and anvil
    ra = c['Rh'] + 0.10
    r1 = 1.10 * s
    S.append(lathe([(r1 + 0.05, 0.11), (r1 + 0.04, 0.20, 0.01), (r1, 0.23, 0.008), (r1 - 0.035, 0.23, 0.005), (r1 - 0.04, 0.20), (r1 - 0.105, 0.20), (r1 - 0.11, 0.225, 0.005),
                    (r1 - 0.15, 0.225, 0.006), (ra + 0.09, 0.18), (ra + 0.06, 0.18)], 48, cap=False, fillet_segs=1, mat='hull_secondary'))
    S.append(lathe([(r1 - 0.038, 0.202), (r1 - 0.038, 0.217), (r1 - 0.107, 0.217), (r1 - 0.107, 0.202)], 60, cap=False, mat='emissive_primary'))
    S.append(lathe([(ra + 0.085, 0.16), (ra + 0.085, 0.235, 0.012), (ra + 0.03, 0.265, 0.012), (ra + 0.02, 0.24), (ra - 0.005, 0.24), (ra - 0.01, 0.30, 0.012), (ra - 0.05, 0.325, 0.01),
                    (ra - 0.09, 0.325), (ra - 0.10, 0.31), (ra - 0.115, 0.31), (ra - 0.125, ZA, 0.012), (ra * 0.55, ZA), (ra * 0.52, ZA - 0.018), (ra * 0.44, ZA - 0.018),
                    (ra * 0.41, ZA), (0, ZA)], 40, fillet_segs=1, mat='metal_dark'))
    assign_faces(S[-1], 'metal_bare', lambda p, n, f: p.z > 0.315 and math.hypot(p.x, p.y) < ra - 0.112)
    S.append(bolt_circle(ra - 0.07, 12, r=0.014, loc=(0, 0, 0.324)))
    # ---- rubber shock mounts round the anvil
    m = lathe([(0.055, 0.20), (0.055, 0.232), (0.042, 0.242), (0.055, 0.252), (0.055, 0.274), (0.03, 0.28), (0.03, 0.31), (0, 0.31)], 10, cap=False, loc=(ra + 0.062, 0, 0), mat='rubber')
    assign_faces(m, 'metal_bare', lambda p, n, f: p.z > 0.276)
    S.append(arrayed([m], [k * 30 + 15 for k in range(12) if (k * 30 + 15) % 120 not in (75, 105)]))
    # ---- radial channels between armour sectors, two per gap
    for g in GAPS:
        for a0, a1 in ((g - 34, g - 13.5), (g - 9.5, g + 9.5), (g + 13.5, g + 34)):
            S.append(annular(r1 + 0.075, 1.345 * s, 0.115, 0.115 + th + 0.012, a0, a1, bevel=0.010, mat='hull_primary'))
            mid = (a0 + a1) / 2
            S.append(bolts([polar(r1 + 0.105, a0 + 3, 0.125 + th), polar(r1 + 0.105, a1 - 3, 0.125 + th)], r=0.012))
            if abs(mid - g) < 1:
                S.append(annular(r1 + 0.13, r1 + 0.18, 0.115 + th, 0.115 + th + 0.018, a0 + 3, a1 - 3, bevel=0.003, mat='hull_accent'))
        for a in (g - 11.5, g + 11.5):
            S.append(xform(box((0.30 * s, 0.032, 0.02), loc=(1.215 * s + 0.02, 0, 0.128), mat='emissive_primary'), rot=(0, 0, a)))
        # hazard lip in front of the anvil
        S.append(annular(ra + 0.115, r1 - 0.16, 0.19, 0.232, g - 24, g + 24, bevel=0.006, mat='hazard'))
        # ground anchor (Mk III: replaced by thumpers)
        if mk < 3:
            for q in (-23.5, 23.5):
                S.append(lathe([(0, 0.13), (0.085, 0.13), (0.085, 0.16, 0.01), (0.06, 0.18, 0.006), (0.06, 0.205), (0.045, 0.215), (0.045, 0.25, 0.008), (0, 0.25)], 12, fillet_segs=1,
                               loc=polar(1.265 * s, g + q), mat='metal_bare' if mk == 2 else 'metal_dark'))
    return S, ra, r1


# =============================================================================================
def leg_spine(c):
    s = c['s']
    _, _, zc = dims(c)
    return Spine([(1.42 * s, 0.20), (1.37 * s, 0.62), (1.22 * s, lerp(0.2, zc, 0.50)), (0.99 * s, lerp(0.2, zc, 0.80)), (c['crown'] + 0.03, zc + 0.17)])


def build_leg(mk, c, ra):
    """One tripod leg in the XZ plane (foot at +X), its guide rail and braces."""
    s, th, w, d = c['s'], c['th'], c['w'], c['d']
    zb, zt, zc = dims(c)
    sp = leg_spine(c)
    S = []

    def W(t):
        return w * lerp(1.0, 0.70, t)

    def Dp(t):
        return d * lerp(1.08, 0.78, t)
    S.append(sp.loft(0.0, 1.0, lambda t: rect_sec(W(t), Dp(t), 0.03), n=12, mat='metal_dark'))
    # armour: heavy shin, thigh, shoulder shells with dark gaps
    for i, (t0, t1) in enumerate(((0.10, 0.37), (0.43, 0.68), (0.72, 0.93))):
        def sec(t, t0=t0, t1=t1):
            k = (t - t0) / (t1 - t0)
            return channel_sec(W(t), Dp(t), th, Dp(t) * (0.86 - 0.30 * abs(2 * k - 1) ** 3), 0.05)
        S.append(sp.loft(t0, t1, sec, n=4, bevel=0.010, segs=1, mat='hull_primary'))
        for t in (t0 + 0.02, t1 - 0.02):
            _, _, N = sp.at(t)
            S.append(bolts([sp.point(t, sy * (W(t) / 2 - 0.045), Dp(t) / 2 + th + 0.002) for sy in (-1, 1)], r=0.013, normal=N))
        # signature inlay
        f = (0.50, 0.44, 0.5)[i]
        a, b = t0 + 0.045, t1 - 0.045
        S.append(sp.loft(a, b, lambda t: strip_sec(W(t) * f + 0.03, 0.012, Dp(t) / 2 + th + 0.004), n=4, mat='hull_secondary'))
        S.append(sp.loft(a + 0.008, b - 0.008, lambda t: strip_sec(W(t) * f, 0.014, Dp(t) / 2 + th + 0.009), n=4, mat='hull_accent'))
    # knuckle between shin and thigh, with cross pin and charge light
    S.append(sp.loft(0.378, 0.422, lambda t: rect_sec(W(t) + 0.05, Dp(t) + 0.04, 0.03), n=1, bevel=0.006, mat='metal_dark'))
    S.append(sp.loft(0.390, 0.410, lambda t: rect_sec(W(t) + 0.066, Dp(t) + 0.056, 0.03), n=1, mat='emissive_primary' if mk >= 2 else 'metal_bare'))
    # flank ribs + hydraulic line
    for sy in (-1, 1):
        pts = [sp.point(t, sy * (W(t) / 2 + (0.018 if not 0.36 < t < 0.44 else 0.05)), -Dp(t) * 0.36) for t in (0.10, 0.23, 0.36, 0.40, 0.44, 0.60, 0.78, 0.96)]
        S.append(pipe(pts, 0.017, segs=6, curve=True, samples=2, mat='copper' if sy > 0 else 'rubber'))
    # ---- boot: clamp housing over the foot of the leg, hinge pin, anchor bolts, hazard toe
    x0 = 1.42 * s
    S.append(box((0.50 * s, w + 0.26, 0.10), bevel=0.016, loc=(x0 - 0.05 * s, 0, 0.05), mat='metal_dark'))
    S.append(bolts([(x0 + dx * s, sy * (w / 2 + 0.085), 0.098) for dx in (-0.24, 0.13) for sy in (-1, 1)], r=0.028, h=0.03))
    for sy in (-1, 1):
        y = sy * (w / 2 + 0.03)
        pr = [(x0 - 0.27 * s, 0.09), (x0 + 0.17 * s, 0.09), (x0 + 0.17 * s, 0.20), (x0 + 0.09 * s, 0.40), (x0 - 0.10 * s, 0.46), (x0 - 0.20 * s, 0.40)]
        S.append(extrude_polygon(pr, 0.05, plane='XZ', bevel=0.010, segs=1, center=True, loc=(0, y, 0), mat='hull_secondary'))
        S.append(extrude_polygon(inset_points(pr, 0.030), 0.03, plane='XZ', bevel=0.008, segs=1, center=True, loc=(0, y + sy * 0.034, 0), mat='hull_primary'))
        S.append(cylinder(0.085, 0.05, segs=18, bevel=0.01, bevel_segs=1, axis=(0, sy, 0), loc=(x0 - 0.035 * s, y + sy * 0.05, 0.285), mat='metal_dark'))
        S.append(cylinder(0.045, 0.03, segs=6, bevel=0.005, bevel_segs=1, axis=(0, sy, 0), loc=(x0 - 0.035 * s, y + sy * 0.08, 0.285), mat='metal_bare'))
    S.append(wedge((w * 0.98, 0.13 * s, 0.15), bevel=0.010, rot=(0, 0, 90), loc=(x0 + 0.115 * s, 0, 0.09), mat='hazard'))
    # ---- vertical guide rail (T-section) and its braces to the leg
    rg = c['Rh'] + 0.145
    z0, z1 = 0.17, zc + 0.02
    S.append(extrude_polygon([(rg - 0.035, -0.032), (rg, -0.032), (rg, -0.075), (rg + 0.085, -0.075), (rg + 0.085, 0.075), (rg, 0.075), (rg, 0.032), (rg - 0.035, 0.032)], z1 - z0,
                             bevel=0.005, segs=1, loc=(0, 0, z0), mat='metal_dark'))
    S.append(box((0.018, 0.05, z1 - z0 - 0.1), bevel=0.004, segs=1, loc=(rg - 0.037, 0, (z0 + z1) / 2), mat='metal_bare'))
    S.append(box((0.22, 0.24, 0.12), bevel=0.014, loc=(rg + 0.06, 0, 0.22), mat='metal_dark'))
    S.append(bolts([(rg + 0.13, sy * 0.085, 0.279) for sy in (-1, 1)], r=0.016))
    zs = [lerp(z0, z1, k) for k in ((0.30, 0.62) if mk == 1 else (0.27, 0.50, 0.73))]
    for z in zs:                                        # horizontal webs from the rail to the leg
        t = (z - 0.2) / (zc - 0.03)
        lo, hi = 0.0, 1.0
        for _ in range(24):
            t = (lo + hi) / 2
            lo, hi = (t, hi) if sp.pos(t)[2] < z else (lo, t)
        xl = sp.pos(t)[0] - Dp(t) / 2 + 0.03
        if xl - rg > 0.12:
            S.append(extrude_polygon([(rg + 0.06, z - 0.055), (xl, z - 0.075), (xl, z + 0.075), (rg + 0.06, z + 0.055)], 0.07, plane='XZ', center=True, bevel=0.008, segs=1, mat='hull_secondary'))
            S.append(cylinder(0.034, 0.10, segs=12, bevel=0.006, bevel_segs=1, axis=(0, 1, 0), loc=(rg + 0.13, 0, z), mat='metal_bare'))
    # lower brace: shock absorber with a visible spring, rail foot -> leg
    q = sp.point(0.30, 0, -Dp(0.3) / 2 - 0.02)
    p0 = (rg + 0.13, 0, 0.32)
    if mk == 1:
        S.append(ram(p0, q, r=0.040))
    else:
        S.append(ram(p0, q, r=0.040, body=0.42))
        S.append(spring(tuple(lerp(u, v, 0.40) for u, v in zip(p0, q)), tuple(lerp(u, v, 0.94) for u, v in zip(p0, q)), r=0.062, wire=0.015, turns=4, segs=5, mat='hull_accent'))
    # Mk II+: side shrouds on the shin; Mk III: dorsal blade with glow
    if mk >= 2:
        for sy in (-1, 1):
            def blade(t, sy=sy):
                y0 = sy * (W(t) / 2 + th + 0.008)
                y1 = y0 + sy * 0.030
                a, b = Dp(t) * 0.05, Dp(t) / 2 + th + 0.045 * math.sin(math.pi * min(1, max(0, (t - 0.12) / 0.23))) + 0.004
                r = [(min(y0, y1), a), (max(y0, y1), a), (max(y0, y1), b), (min(y0, y1), b)]
                return r
            S.append(sp.loft(0.13, 0.345, blade, n=5, bevel=0.007, mat='hull_secondary' if mk == 2 else 'hull_accent'))
    # flank inserts: dark service slots on every shell the glow channels do not use
    for t0, t1, k in ((0.755, 0.895, 1),) + (((0.46, 0.65, 2),) if mk < 3 else ()) + (((0.14, 0.33, 2),) if mk == 1 else ()):
        for sy in (-1, 1):
            for i in range(k):
                a, b = lerp(t0, t1, i / k) + 0.006, lerp(t0, t1, (i + 1) / k) - 0.006
                S.append(sp.loft(a, b, lambda t: [(u + sy * (W(t) / 2 + th + 0.006), v) for u, v in rect_sec(0.010, 0.060, 0.003, Dp(t) * 0.14)], n=1, mat='carbon' if k == 2 else 'hull_accent'))
    if mk == 3:
        for t0, t1 in ((0.45, 0.66),):
            for sy in (-1, 1):
                S.append(sp.loft(t0, t1, lambda t: [(u + sy * (W(t) / 2 + th + 0.012), v) for u, v in rect_sec(0.026, 0.075, 0.004, Dp(t) * 0.12)], n=4, mat='carbon'))
                S.append(sp.loft(t0 + 0.012, t1 - 0.012, lambda t: [(u + sy * (W(t) / 2 + th + 0.020), v) for u, v in rect_sec(0.026, 0.036, 0.004, Dp(t) * 0.12)], n=4,
                                 mat='emissive_primary'))
    return S


# =============================================================================================
def build_crown(mk, c):
    """Crown casting on the leg heads with the main cylinder, rams, bottles and beacons."""
    s, th, R = c['s'], c['th'], c['crown']
    zb, zt, zc = dims(c)
    S = []
    h = 0.30 + 0.02 * mk
    # casting
    S.append(lathe([(0.17, zc + 0.02), (0.20, zc - 0.02, 0.01), (R - 0.14, zc - 0.02, 0.02), (R, zc + 0.07, 0.015), (R, zc + 0.115), (R - 0.022, zc + 0.12), (R - 0.022, zc + 0.175),
                    (R, zc + 0.18), (R, zc + h - 0.05, 0.015), (R - 0.08, zc + h, 0.012), (0.17, zc + h)], 40, cap=False, fillet_segs=1, mat='hull_secondary'))
    S.append(tube(R - 0.008, R - 0.05, 0.036, segs=48, loc=(0, 0, zc + 0.1475), mat='emissive_primary'))
    zt2 = zc + h
    for g in GAPS:                                      # roof and rim plates
        S.append(annular(c['cyl'] + 0.13, R - 0.075, zt2 - 0.004, zt2 + th, g - 40, g + 40, bevel=0.010, segs=8))
        S.append(arc_armor(R - 0.004, th, g - 38, g + 38, h - 0.235, z=zc + 0.186, bevel=0.007, mat='hull_primary'))
        S.append(arc_strip(R - 0.155, 0.045, g - 30, g + 30, 0.010, z=zt2 + th - 0.002))
        S.append(bolts([polar(c['cyl'] + 0.165, g + q, zt2 + th) for q in (-30, 0, 30)] if mk == 1 else [polar(R - 0.105, g + q, zt2 + th) for q in (-36, 36)], r=0.014))
        S.append(join([bolts([polar(R + th - 0.003, g + q, zc + 0.186 + (h - 0.235) / 2)], r=0.012, normal=polar(1, g + q)) for q in (-33, 33)]))
    # ---- leg heads: clevis blocks with pins and beacons
    L = [box((0.26, c['w'] * 0.70 + 0.13, h + 0.02), bevel=0.018, loc=(R + 0.02, 0, zc + h / 2 + 0.03), mat='metal_dark')]
    L.append(armor_plate(cut_rect_points(c['w'] * 0.70 + 0.09, 0.22, 0.03), th, 0.010, loc=(R + 0.02, 0, zc + h + 0.036), spin=90, mat='hull_primary'))
    for sy in (-1, 1):
        y = sy * (c['w'] * 0.35 + 0.062)
        L.append(cylinder(0.075, 0.035, segs=16, bevel=0.008, bevel_segs=1, axis=(0, sy, 0), loc=(R + 0.03, y, zc + h * 0.55), mat='metal_bare'))
        L.append(cylinder(0.034, 0.03, segs=6, axis=(0, sy, 0), loc=(R + 0.03, y + sy * 0.022, zc + h * 0.55), mat='metal_dark'))
    L.append(beacon(0.052 + 0.004 * mk, loc=(R + 0.03, 0, zc + h + 0.036 + th - 0.002)))
    if mk == 3:                                         # guard cage over the beacon
        for a in (0, 90):
            L.append(xform(pipe([(-0.10, 0, 0), (-0.10, 0, 0.09), (-0.05, 0, 0.145), (0.05, 0, 0.145), (0.10, 0, 0.09), (0.10, 0, 0)], 0.008, segs=5, fillet=0.03, fillet_segs=2, mat='metal_bare'),
                           rot=(0, 0, a), loc=(R + 0.03, 0, zc + h + 0.036 + th - 0.004)))
    S.append(arrayed(L, LEGS))
    # ---- main hydraulic cylinder
    r, zt3 = c['cyl'], zt + c['D'] + 0.24               # the rod must stay inside at the top of its stroke
    z = zt2
    H = zt3 - z
    S.append(lathe([(r + 0.11, z - 0.01), (r + 0.11, z + 0.045, 0.01), (r + 0.05, z + 0.075, 0.01), (r + 0.03, z + 0.075), (r + 0.03, z + 0.13, 0.01), (r, z + 0.15),
                    (r, zt3 - 0.17), (r + 0.045, zt3 - 0.15, 0.010), (r + 0.045, zt3 - 0.03, 0.012), (r + 0.01, zt3, 0.012), (r * 0.60, zt3), (r * 0.58, zt3 + 0.012), (r * 0.44, zt3 + 0.012),
                    (r * 0.42, zt3), (r * 0.40, zt3 + 0.07, 0.012), (0, zt3 + 0.07)], 32, fillet_segs=1, mat='metal_dark'))
    # cap seen from above: white segments, a glowing pressure ring, signature hub
    S.append(lathe([(r * 0.58, zt3 + 0.004), (r * 0.58, zt3 + 0.022), (r * 0.44, zt3 + 0.022), (r * 0.44, zt3 + 0.004)], 32, cap=False, mat='emissive_primary'))
    S.append(lathe([(r * 0.33, zt3 + 0.068), (r * 0.33, zt3 + 0.088, 0.008), (r * 0.12, zt3 + 0.088), (r * 0.10, zt3 + 0.078), (0, zt3 + 0.078)], 20, fillet_segs=1, mat='hull_accent'))
    for g in GAPS:
        S.append(annular(r * 0.66, r + 0.030, zt3 - 0.006, zt3 + 0.020, g - 48, g + 48, bevel=0.007, segs=8))
        S.append(arc_armor(r + 0.042, 0.020, g - 46, g + 46, 0.085, z=zt3 - 0.132, bevel=0.006, mat='hull_primary'))
    S.append(bolt_circle(r + 0.08, 9, r=0.017, loc=(0, 0, z + 0.044), start=20))
    S.append(bolt_circle(r * 0.86, 6, r=0.013, start=0, loc=(0, 0, zt3 + 0.019)))
    z0, z1 = z + 0.17, zt3 - 0.19
    for k, g in enumerate(GAPS):                        # armoured jacket: three staves, glowing charge windows in the slits between them
        S.append(arc_armor(r + 0.002, th, g - 47, g + 47, z1 - z0, z=z0, bevel=0.009, step=10, mat='hull_primary'))
        S.append(arc_strip(r + th, 0.008, g - 46, g + 46, 0.055, z=z1 - 0.10, step=10))
        S.append(arc_strip(r + th, 0.008, g - 46, g + 46, 0.055, z=z0 + 0.045, step=10))
        S.append(join([bolts([polar(r + th - 0.002, g + q, zz)], r=0.011, normal=polar(1, g + q)) for q in (-36, 36) for zz in (z0 + 0.145, z1 - 0.15)]))
    for a in LEGS:
        n = 5 if mk == 1 else 6
        p = (z1 - z0 - 0.06) / n
        S.append(join([box((0.03, 0.050 + 0.008 * mk, p - 0.028), loc=(r + 0.004, 0, z0 + 0.03 + p * (i + 0.5)), mat='emissive_primary') for i in range(n)]))
        xform(S[-1], rot=(0, 0, a))
    # valve block and hoses from the cap to the crown
    S.append(box((0.20, 0.15, 0.11), bevel=0.012, loc=(0, r + 0.075, zt3 - 0.09), mat='metal_dark'))
    S.append(cylinder(0.05, 0.07, segs=12, bevel=0.008, bevel_segs=1, axis=(0, 1, 0), loc=(0, r + 0.17, zt3 - 0.09), mat='hull_accent'))
    for sx in (-1, 1):
        S.append(hose([(sx * 0.10, r + 0.075, zt3 - 0.10), (sx * 0.20, r + 0.13, zt3 - 0.16), (sx * 0.25, r + 0.16, lerp(zt3, zt2, 0.55)), (sx * 0.24, r + 0.12, zt2 + 0.16), (sx * 0.22, r + 0.09, zt2 + 0.01)],
                      r=0.026 + 0.002 * mk, segs=6, pitch=0.065, samples=5))
    # ---- accumulator bottles: Mk I one pair in front; Mk II+ in every gap, between the lift rams
    br, bh = 0.070 + 0.006 * mk, 0.40 + 0.05 * mk
    rb = (c['cyl'] + 0.13 + R - 0.02) / 2 - 0.02
    spots = [(270 - 26, 0), (270 + 26, 0)] if mk == 1 else [(g + q, 0) for g in GAPS for q in (-29, 29)] if mk == 2 else []
    for a, _ in spots:
        x, y, _z = polar(rb, a)
        z = zt2 + th - 0.002
        b = lathe([(0, 0), (br + 0.014, 0), (br + 0.014, 0.05, 0.006), (br, 0.06), (br, bh * 0.50), (br + 0.006, bh * 0.51, 0.003), (br + 0.006, bh * 0.66, 0.003), (br, bh * 0.67), (br, bh * 0.82, 0.02),
                   (br * 0.72, bh * 0.95), (br * 0.34, bh, 0.008), (br * 0.34, bh + 0.05, 0.006), (0, bh + 0.05)], 14, fillet_segs=1, mat='ceramic')
        assign_faces(b, 'metal_dark', lambda p, n, f: p.z < 0.056)
        assign_faces(b, 'hull_accent', lambda p, n, f: bh * 0.505 < p.z < bh * 0.665)
        assign_faces(b, 'metal_bare', lambda p, n, f: p.z > bh * 0.99)
        S.append(xform(b, loc=(x, y, z)))
        S.append(pipe([(x, y, z + bh + 0.02), (x, y, z + bh + 0.11), polar(c['cyl'] + 0.01, a, z + bh + 0.11)], 0.016, segs=6, fillet=0.05, fillet_segs=3, mat='copper'))
    # ---- lift rams: outer tubes standing on the crown, their rods hang on the hammer
    if c['lifts']:
        for g in GAPS:
            x, y, _z = polar(rl(c), g)
            top = zt + c['D'] + 0.10
            S.append(lathe([(0.085, zt2), (0.085, zt2 + 0.07, 0.008), (0.062, zt2 + 0.09), (0.062, top - 0.09), (0.078, top - 0.08, 0.006), (0.078, top - 0.01, 0.008), (0.03, top + 0.012, 0.006),
                            (0, top + 0.012)], 12, fillet_segs=1, loc=(x, y, 0), mat='metal_dark'))
            S.append(tube(0.070, 0.058, 0.05, segs=16, loc=(x, y, lerp(zt2, top, 0.5)), mat='hull_accent'))
            S.append(tube(0.050, 0.030, 0.05, segs=14, loc=(x, y, zc - 0.035), mat='metal_dark'))
            q = polar(c['cyl'] + 0.0, g, top - 0.05)
            S.append(box((0.14, 0.06, 0.035), bevel=0.006, segs=1, loc=polar(rl(c) - 0.10, g, top - 0.045), rot=(0, 0, g), mat='metal_bare'))
    # ---- Mk III: exhaust stacks behind the leg heads, second coil deck round the cylinder foot
    if mk == 3:
        for g in GAPS:
            for q in (-27, 27):                         # twin stacks per gap, raked outwards, glowing throats
                a = g + q
                x, y, _z = polar(R - 0.19, a)
                e = lathe([(0.092, -0.05), (0.092, 0.05, 0.008), (0.066, 0.065), (0.066, 0.12), (0.082, 0.125), (0.088, 0.132), (0.088, 0.398), (0.082, 0.405), (0.066, 0.41), (0.064, 0.50), (0.084, 0.52), (0.092, 0.60, 0.005),
                           (0.072, 0.60), (0.056, 0.50), (0, 0.50)], 12, fillet_segs=1, mat='metal_heat')
                assign_faces(e, 'metal_dark', lambda p, n, f: p.z < 0.062)
                assign_faces(e, 'hull_primary', lambda p, n, f: 0.125 < p.z < 0.405 and math.hypot(p.x, p.y) > 0.070)
                assign_faces(e, 'hull_accent', lambda p, n, f: p.z > 0.505 and math.hypot(p.x, p.y) > 0.074 and n.z < 0.6)
                assign_faces(e, 'emissive_primary', lambda p, n, f: p.z < 0.51 and n.z > 0.9 and math.hypot(p.x, p.y) < 0.05)
                e = join([e] + [box((0.012, 0.030, 0.20), loc=polar(0.086, k * 90, 0.265), rot=(0, 0, k * 90), mat='carbon') for k in range(4)])
                xform(e, axis=polar(0.24, a, 1.0), loc=(x, y, zt2 + th - 0.01))
                S.append(e)
        S.append(lathe([(r + 0.03, zt3 - 0.24), (r + 0.075, zt3 - 0.235, 0.006), (r + 0.075, zt3 - 0.205, 0.006), (r + 0.04, zt3 - 0.20)], 32, cap=False, fillet_segs=1, mat='copper'))
        for i in range(2):
            S.append(torus(r + 0.075, 0.017, segs=32, ring_segs=5, loc=(0, 0, zt2 + 0.105 + i * 0.045), mat='emissive_primary' if i == 0 else 'copper'))
    return S, zt3, zt2


def rl(c):
    """Radius on which the lift rams stand."""
    return c['cyl'] + 0.165


# =============================================================================================
def build_hammer(mk, c):
    s, th, R, H = c['s'], c['th'], c['Rh'], c['Hh']
    zb, zt, zc = dims(c)
    S, G = [], []
    e = H - 0.30                                        # stack of weight decks between the striker and the yoke
    n = c['weights']
    prof = [(0, 0), (R * 0.42, 0), (R * 0.44, 0.012), (R * 0.62, 0.012), (R * 0.64, 0), (R - 0.06, 0, 0.012), (R - 0.03, 0.05, 0.010), (R - 0.03, 0.12, 0.01), (R - 0.09, 0.135)]
    G.append(tube(R - 0.055, R - 0.10, 0.052, segs=44, loc=(0, 0, zb + 0.163), mat='emissive_primary'))
    prof += [(R - 0.09, 0.19)]
    z = 0.19
    dh = (e - 0.04) / n
    for i in range(n):
        prof += [(R, z + 0.006, 0.012), (R, z + dh - 0.022, 0.012), (R - 0.05, z + dh - 0.016), (R - 0.05, z + dh)]
        z += dh
    prof += [(R - 0.04, z, 0.012), (R - 0.04, z + 0.05, 0.02), (R * 0.55, z + 0.105, 0.015), (0.22, z + 0.105, 0.01), (0.20, H, 0.012), (0, H)]
    body = lathe(prof, 36, fillet_segs=1, loc=(0, 0, zb), mat='hull_secondary')
    assign_faces(body, 'metal_bare', lambda p, nn, f: p.z < zb + 0.128)
    assign_faces(body, 'metal_dark', lambda p, nn, f: p.z > zb + 0.19 + dh * n + 0.004 or zb + 0.128 < p.z < zb + 0.193)
    assign_faces(body, 'hull_primary', lambda p, nn, f: p.z > zb + 0.19 + dh * n + 0.055 and 0.27 < math.hypot(p.x, p.y) and 0.2 < nn.z < 0.98)
    S.append(body)
    # armour arcs on every deck, one per gap; the middle deck carries the signature colour, its front a glowing slot
    for i in range(n):
        za = zb + 0.19 + dh * i + 0.026
        hh = dh - 0.068
        for g in GAPS:
            acc = i == n - 1
            pl = arc_armor(R - 0.004, th, g - 38, g + 38, hh, z=za, bevel=0.009, mat='hull_accent' if acc else 'hull_primary')
            S.append(pl)
            S.append(join([bolts([polar(R + th - 0.003, g + q, za + hh / 2)], r=0.014, normal=polar(1, g + q)) for q in (-33, 33)]))
            if not acc:
                S.append(arc_strip(R + th - 0.004, 0.012, g - 21, g + 21, min(hh * 0.52, 0.10), z=za + hh / 2 - min(hh * 0.26, 0.05), mat='carbon'))
                G.append(join([arc_strip(R + th + 0.004, 0.009, g + q - 5.2, g + q + 5.2, min(hh * 0.52, 0.10) - 0.034, z=za + hh / 2 - min(hh * 0.26, 0.05) + 0.017, step=5, mat='emissive_primary') for q in (-13, 0, 13)]))
    # guide shoes gripping the rails: two per rail
    rg = R + 0.145
    shoes = []
    for zz in (zb + 0.19 + dh * 0.5, zb + 0.19 + dh * (n - 0.5)):
        shoes.append(box((0.13, 0.17, dh * 0.62), bevel=0.012, loc=(R + 0.015, 0, zz), mat='metal_dark'))
        for sy in (-1, 1):
            shoes.append(box((0.085, 0.040, dh * 0.62), bevel=0.008, segs=1, loc=(rg - 0.055, sy * 0.062, zz), mat='metal_bare'))
            shoes.append(cylinder(0.022, 0.018, segs=6, axis=(0, sy, 0), loc=(rg - 0.060, sy * 0.088, zz), mat='metal_dark'))
    S.append(arrayed(shoes, LEGS))
    # yoke: gussets under the rod, rod collar, polished rod
    zy = zb + 0.19 + dh * n + 0.10
    gus = [extrude_polygon([(0.17, zy - 0.03), (R * 0.80, zy - 0.03), (R * 0.72, zy + 0.018), (0.24, zt + 0.0), (0.17, zt + 0.0)], 0.05, plane='XZ', center=True, bevel=0.007, segs=1, mat='hull_primary')]
    S.append(arrayed(gus, LEGS))
    rr = c['cyl'] * 0.62
    S.append(lathe([(0, zt - 0.05), (rr + 0.05, zt - 0.05), (rr + 0.05, zt + 0.045, 0.01), (rr, zt + 0.055), (rr, zt + c['D'] + 0.18, 0.01), (0, zt + c['D'] + 0.18)], 24, fillet_segs=2, mat='metal_bare'))
    if c['lifts']:
        for g in GAPS:
            x, y, _z = polar(rl(c), g)
            S.append(cylinder(0.055, 0.07, segs=14, bevel=0.008, bevel_segs=1, loc=(x, y, zy + 0.025), mat='metal_dark'))
            S.append(cylinder(0.031, zt + c['D'] - zy, segs=12, loc=(x, y, (zt + c['D'] + zy) / 2), mat='metal_bare'))
    return S, G


def build_thumper(mk, c):
    """Mk III satellite thumper at +X between two feet: (static housing, moving ram, ram glow)."""
    s = c['s']
    x = 1.455 * s
    S = [box((0.46, 0.50, 0.12), bevel=0.016, loc=(x, 0, 0.06), mat='metal_dark')]
    S.append(bolts([(x + dx, sy * 0.20, 0.118) for dx in (-0.17, 0.17) for sy in (-1, 1)], r=0.018))
    S.append(lathe([(0, 0.11), (0.17, 0.11), (0.17, 0.155, 0.012), (0.13, 0.17), (0, 0.17)], 20, fillet_segs=2, loc=(x, 0, 0), mat='metal_bare'))
    for sy in (-1, 1):
        y = sy * 0.205
        pr = [(x - 0.17, 0.11), (x + 0.17, 0.11), (x + 0.15, 0.42), (x + 0.04, 0.86), (x - 0.15, 0.86), (x - 0.17, 0.5)]
        S.append(extrude_polygon(pr, 0.05, plane='XZ', center=True, bevel=0.010, segs=1, loc=(0, y, 0), mat='hull_secondary'))
        S.append(extrude_polygon(inset_points(pr, 0.032), 0.028, plane='XZ', center=True, bevel=0.008, segs=1, loc=(0, y + sy * 0.034, 0), mat='hull_primary'))
        S.append(box((0.10, 0.012, 0.32), bevel=0.003, segs=1, loc=(x - 0.03, y + sy * 0.048, 0.46), mat='hull_accent'))
    S.append(box((0.22, 0.46, 0.14), bevel=0.018, loc=(x - 0.045, 0, 0.84), mat='metal_dark'))
    S.append(armor_plate(cut_rect_points(0.40, 0.18, 0.03), 0.028, 0.009, loc=(x - 0.045, 0, 0.907), spin=90, mat='hull_primary'))
    S.append(lathe([(0.09, 0.90), (0.09, 0.98, 0.01), (0.066, 1.0), (0.066, 1.17, 0.01), (0.03, 1.19), (0, 1.19)], 18, fillet_segs=2, loc=(x - 0.03, 0, 0), mat='metal_dark'))
    S.append(tube(0.076, 0.06, 0.05, segs=18, loc=(x - 0.03, 0, 1.09), mat='hull_accent'))
    S.append(hose([(x - 0.06, 0, 1.16), (x - 0.16, 0, 1.18), (x - 0.25, 0, 0.95), (x - 0.27, 0, 0.5), (x - 0.30, 0, 0.2)], r=0.024, segs=6, pitch=0.07, samples=3))
    P = [lathe([(0, 0.47), (0.12, 0.47), (0.145, 0.50, 0.008), (0.145, 0.57, 0.008), (0.11, 0.58), (0.11, 0.62), (0.14, 0.63, 0.008), (0.14, 0.70, 0.010), (0.06, 0.72), (0.036, 0.72), (0.036, 1.08), (0, 1.08)], 22,
               fillet_segs=2, loc=(x - 0.0, 0, 0), mat='metal_bare')]
    assign_faces(P[0], 'hull_accent', lambda p, n, f: 0.62 < p.z < 0.712 and math.hypot(p.x - x, p.y) > 0.07)
    G = [tube(0.128, 0.10, 0.034, segs=22, loc=(x, 0, 0.600), mat='emissive_primary')]
    xform(S[-3:], loc=(0.03, 0, 0))
    return S, P, G, x, 0.30


# =============================================================================================
def build(mk):
    c = CFG[mk]
    r = root(f'tower_quake_mk{mk}')
    zb, zt, zc = dims(c)
    ground, ra, r1 = build_ground(mk, c)
    ground = join(ground)
    glow_ring = extract_material(ground, 'emissive_primary')
    B = [ground, arrayed(build_leg(mk, c, ra), LEGS)]
    crown, ztop, zt2 = build_crown(mk, c)
    B += crown
    # ---- control console on the left gap, power pack on the right one (both low, clear of the anvil)
    if mk < 3:
        cons = [tapered_box((0.20, 0.34, 0.34), top=(0.55, 0.92), shift=(-0.03, 0), bevel=0.014, loc=(1.24 * c['s'], 0, 0.30), mat='hull_secondary'),
                armor_plate(rect_points(0.24, 0.13), 0.008, 0.002, segs=1, loc=(1.24 * c['s'] + 0.068, 0, 0.36), axis=(0.98, 0, 0.21), mat='screen'),
                box((0.05, 0.30, 0.035), bevel=0.006, segs=1, loc=(1.24 * c['s'] + 0.09, 0, 0.215), mat='hazard')]
        B.append(arrayed(cons, (150,)))
        pk = [box((0.22, 0.36, 0.26), bevel=0.016, loc=(1.24 * c['s'], 0, 0.27), mat='hull_secondary'),
              heat_sink((0.30, 0.18, 0.06), fins=7, loc=(1.24 * c['s'], 0, 0.396), spin=90, mat='metal_dark')]
        B.append(arrayed(pk, (30,)))
    anims = []
    if mk == 3:
        TS, TP, TG, tx, td = build_thumper(mk, c)
        B.append(arrayed(TS, GAPS))
        TP, TG = join(TP), join(TG)
        for i, g in enumerate(GAPS, 1):
            anims.append((i, xform(copy(TP), rot=(0, 0, g)), xform(copy(TG), rot=(0, 0, g)), polar(tx, g, 0.47)))
        delete([TP, TG])
    base = join(B)
    glow_charge = extract_material(base, 'emissive_primary')
    glow_warn = extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_ring', glow_ring, parent=r, origin=(0, 0, 0.2))
    part('glow_charge', glow_charge, parent=r, origin=(0, 0, zc))
    part('glow_warn', glow_warn, parent=r, origin=(0, 0, zc))
    HS, HG = build_hammer(mk, c)
    ham = part('anim_hammer', HS, parent=r, origin=(0, 0, zb), props={'motion': 'slide', 'axis': 'Z', 'dist': -c['D']})
    part('glow_hammer', HG, parent=ham, origin=(0, 0, zb + 0.16))
    for i, p, g, o in anims:
        a = part(f'anim_ram{i}', p, parent=r, origin=o, props={'motion': 'slide', 'axis': 'Z', 'dist': -0.30})
        part(f'glow_ram{i}', g, parent=a, origin=o)
    empty('fx_main', (0, 0, ZA), parent=r)
    for i, a in enumerate(LEGS, 1):
        empty(f'fx_vent{i}', polar(c['crown'], a + 20, zt2 + 0.35), parent=r)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_quake_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0xffb300)
        model = build(mk)
        zb, zt, zc = dims(CFG[mk])
        finish(model, name, kind='tower', focus=(0, 0, zb + 0.25), zoom=1.9)
