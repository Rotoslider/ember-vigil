"""Rail tower, Mk I / II / III  ->  public/models/tower_rail_mk{1,2,3}.glb

Long-range line piercer: an open twin-rail accelerator runs the whole length of the tower, held in
armoured yokes, with a capacitor-fed breech and a slab counterweight behind the trunnion.  The
carriage turns on a ring gear; its trail arm carries a recoil spade that grips a circular anchor
track, so every shot is braced against the ground whatever the bearing.  Marks add yokes, energised
coils, capacitors, front braces and (Mk III) a split trail, focusing vanes and a heavy muzzle jaw.

    .tools/blender/blender -b --python assets/blender/towers/rail.py -- --only mk3

Node tree
    tower_rail_mk<n>
    |- base                 anchor track, girders, feet, hub, ring gear
    |- glow_ring            status ring of the hub           (glow_warn: foot beacons, Mk II+)
    `- yaw                  turntable, deck, cheeks, trail   pivot (0, 0, YAW_Z)
       |- glow_deck         carriage lights
       `- pitch             cradle, breech, capacitors, counterweight   pivot (0, 0, tz)
          |- barrel1        both rails + yokes; recoils along local Y (0.20 m free travel)
          |  `- glow_rails  plasma channel between the rails, coil light
          |- glow_caps      capacitor charge bands, breech slits
          |- muzzle1        between the rail tips
          `- fx_main, fx_vent, fx_charge
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_b_kit import *  # noqa: E402,F401,F403

CFG = {
    1: dict(tz=1.84, tip=1.675, yokes=(-0.82, -1.08, -1.34), coils=(), caps=2, cw=(3, 0.62), th=0.026, bw=0.50, trail=(90,), track=1.16,
            jaw=0.0, cap_h=0.40),
    2: dict(tz=1.92, tip=1.675, yokes=(-0.79, -1.00, -1.21, -1.42), coils=(-0.895, -1.105), caps=3, cw=(4, 0.72), th=0.030, bw=0.54, trail=(90,),
            track=1.19, jaw=0.5, cap_h=0.46),
    3: dict(tz=2.04, tip=1.830, yokes=(-0.79, -0.99, -1.19, -1.39, -1.59), coils=(-0.89, -1.09, -1.29), caps=4, cw=(5, 0.84), th=0.034, bw=0.60,
            trail=(66, 114), track=1.29, jaw=1.0, cap_h=0.52),
}
YAW_Z = 0.70
RX, RW, RH = 0.115, 0.085, 0.20                         # rail centre offset, width, height


# =============================================================================================
def build_base(mk, c):
    S, th, R = [], c['th'], c['track']
    # ---- anchor track: flanged ring with a polished running surface and spade notches
    S.append(lathe([(R - 0.13, 0.0), (R + 0.13, 0.0), (R + 0.13, 0.05, 0.012), (R + 0.06, 0.065), (R + 0.045, 0.15), (R + 0.075, 0.165, 0.006), (R + 0.075, 0.195, 0.008),
                    (R - 0.075, 0.195, 0.008), (R - 0.075, 0.165, 0.006), (R - 0.045, 0.15), (R - 0.06, 0.065), (R - 0.13, 0.05, 0.012)], 64, closed=True, fillet_segs=1,
                   mat='metal_dark'))
    S.append(lathe([(R + 0.045, 0.192), (R + 0.045, 0.202), (R - 0.045, 0.202), (R - 0.045, 0.192)], 64, cap=False, mat='metal_bare'))
    S.append(gear_ring(R + 0.045, teeth=72, depth=0.022, height=0.05, width=0.02, loc=(0, 0, 0.115), mat='metal_bare'))
    S.append(lathe([(0.50, 0.0), (R - 0.10, 0.0), (R - 0.10, 0.035), (0.50, 0.05)], 48, cap=False, mat='hull_secondary'))          # floor pan
    # ---- six girders from the hub to the track, feet outside
    P = []
    P.append(extrude_polygon([(0.52, 0.04), (R - 0.03, 0.04), (R - 0.03, 0.175), (R - 0.16, 0.215), (0.66, 0.44), (0.52, 0.44)], 0.15, plane='XZ', bevel=0.012, segs=1, mat='metal_dark'))
    sl = (0.44 - 0.215) / (R - 0.16 - 0.66)
    nn = (sl / math.hypot(1, sl), 0, 1 / math.hypot(1, sl))
    L = math.hypot(R - 0.82, 0.225)
    P.append(armor_plate(cut_rect_points(0.20, L - 0.03, 0.03), th, 0.01, axis=nn, loc=((0.66 + R - 0.16) / 2, 0, 0.3275), mat='hull_primary'))
    P.append(armor_plate(rect_points(0.202, 0.05), th + 0.004, 0.004, segs=1, axis=nn, loc=off(((0.66 + R - 0.16) / 2, 0, 0.3275), (nn[2], 0, -nn[0]), L * 0.30), mat='hull_accent'))
    for sy in (-1, 1):
        P.append(bolts([off(((0.66 + R - 0.16) / 2, sy * 0.072, 0.3275), (nn[2], 0, -nn[0]), k * (L / 2 - 0.05)) for k in (-1, 1)], r=0.012, normal=nn, loc=(nn[0] * th, 0, nn[2] * th)))
        P.append(box((0.30, 0.012, 0.06), bevel=0.004, segs=1, rot=(0, math.degrees(math.atan(sl)), 0), loc=(0.80, sy * 0.077, 0.245), mat='hull_secondary'))
    # foot: clamp over the outer flange, ground anchor screw
    P.append(tapered_box((0.24, 0.30, 0.085), top=(0.8, 0.86), shift=(-0.015, 0), bevel=0.012, segs=1, loc=(R + 0.115, 0, 0.0425), mat='hull_secondary'))
    P.append(armor_plate(cut_rect_points(0.23, 0.15, 0.02), 0.014, 0.005, segs=1, loc=(R + 0.112, 0, 0.083), spin=90, mat='hazard'))
    P.append(cylinder(0.042, 0.09, segs=12, bevel=0.008, bevel_segs=1, loc=(R + 0.112, 0, 0.125), mat='metal_bare'))
    P.append(bolts([(R + 0.112, 0, 0.168)], r=0.028, h=0.022, mat='metal_dark'))
    if mk >= 2:
        P.append(beacon(0.026, loc=(R + 0.16, 0.105, 0.083)))
    S.append(arrayed(P, [30 + 60 * i for i in range(6)]))
    # ---- hub: cone, armour sectors between the girders, light groove, bearing, ring gear
    S.append(lathe([(0.50, 0.04), (0.71, 0.04, 0.015), (0.60, 0.52, 0.015), (0.60, 0.545), (0.577, 0.55), (0.577, 0.592), (0.60, 0.597), (0.60, 0.625), (0.66, 0.63, 0.008),
                    (0.66, 0.665, 0.008), (0.615, 0.67), (0.615, YAW_Z), (0.50, YAW_Z)], 48, cap=False, fillet_segs=2, mat='hull_secondary'))
    S.append(tube(0.592, 0.562, 0.036, segs=48, loc=(0, 0, 0.571), mat='emissive_primary'))
    S.append(gear_ring(0.615, teeth=48, depth=0.028, height=0.034, width=0.03, loc=(0, 0, 0.685), mat='metal_bare'))

    def hr(z):
        return lerp(0.71, 0.60, (z - 0.04) / 0.48)
    for i in range(6):
        a = 60 * i
        pl = arc_plate(hr(0.12) - 0.004, th, a - 19, a + 19, 0.36, z=0.12, r_top=hr(0.48) - 0.004, bevel=0.01)
        if i in (2, 4):
            cut_slots(pl, polar(hr(0.28) + th, a, 0.28), polar(1, a, 0.25), size=(0.22, 0.026), count=3, pitch=0.055, depth=0.03, mat='carbon', rounded=False)
        else:
            S.append(annular(hr(0.40) + th - 0.004, hr(0.40) + th + 0.004, 0.375, 0.42, a - 16, a + 16, bevel=0.002, mat='hull_accent'))
        S.append(pl)
        S.append(bolts([polar(hr(z) + th - 0.001, a + q, z) for q in (-16, 16) for z in (0.16, 0.44)], r=0.012))
    # ---- power conduits across the floor pan to the hub
    for a in (0, 180):
        for d in (-0.07, 0.07):
            S.append(xform(hose([(R - 0.10, d, 0.09), (R - 0.20, d * 1.1, 0.085), (0.86, d * 1.2, 0.12), (0.76, d, 0.21), (0.665, d * 0.9, 0.30)], r=0.026, segs=6, pitch=0.045, samples=5), rot=(0, 0, a)))
        S.append(xform(box((0.12, 0.26, 0.12), bevel=0.012, segs=1, loc=(R - 0.15, 0, 0.09), mat='hull_secondary'), rot=(0, 0, a)))
    return S


# =============================================================================================
def build_trail(mk, c):
    """Trail arm along +X from the deck down to the anchor track, with the recoil spade."""
    R, th = c['track'], c['th']
    k = 1.0 if len(c['trail']) == 1 else 0.80
    sp = Spine([(R - 0.02, 0.36), (R - 0.05, 0.52), (R - 0.22, 0.72), (R - 0.50, 0.855), (0.38, 0.87)])
    S = []

    def W(t):
        return k * lerp(0.24, 0.36, t)

    def D(t):
        return k * lerp(0.17, 0.20, t)
    S.append(sp.loft(0, 1, lambda t: rect_sec(W(t), D(t), 0.03), n=12, mat='metal_dark'))
    for t0, t1 in ((0.10, 0.40), (0.435, 0.80)):
        S.append(sp.loft(t0, t1, lambda t: channel_sec(W(t), D(t), th, D(t) * 0.72, 0.045), n=6, bevel=0.009, mat='hull_primary'))
        S.append(sp.loft(t0 + 0.05, t1 - 0.05, lambda t: strip_sec(W(t) * 0.40, 0.014, D(t) / 2 + th + 0.007), n=5, mat='hull_accent'))
        for t in (t0 + 0.025, t1 - 0.025):
            _, _, N = sp.at(t)
            S.append(bolts([sp.point(t, sy * (W(t) / 2 - 0.045), D(t) / 2 + th + 0.002) for sy in (-1, 1)], r=0.012, normal=N))
    # bogie: saddle over the track with rollers, spade blade biting outside of it
    S.append(box((0.26, 0.34 * k, 0.12), bevel=0.014, loc=(R - 0.005, 0, 0.305), mat='hull_secondary'))
    for sx in (-1, 1):
        S.append(box((0.045, 0.30 * k, 0.17), bevel=0.01, segs=1, loc=(R + sx * 0.112, 0, 0.215), mat='metal_dark'))
    for sy in (-1, 1):
        S.append(cylinder(0.052, 0.13, segs=14, bevel=0.008, bevel_segs=1, axis=(1, 0, 0), loc=(R, sy * 0.10 * k, 0.255), mat='metal_bare'))
        S.append(bolts([(R - 0.07, sy * 0.13 * k, 0.364), (R + 0.075, sy * 0.13 * k, 0.364)], r=0.014))
    S.append(armor_plate(cut_rect_points(0.38 * k, 0.22, (0.05, 0.05, 0.02, 0.02)), 0.03, 0.009, axis=(1, 0, 0.12), loc=(R + 0.13, 0, 0.235), mat='hull_primary'))
    S.append(armor_plate(rect_points(0.30 * k, 0.045), 0.006, 0.0, axis=(1, 0, 0.12), loc=(R + 0.155, 0, 0.275), mat='hazard'))
    for j in range(3):                                  # spade teeth
        S.append(tapered_box((0.03, 0.06, 0.09), top=(0.35, 0.6), rot=(180, 0, 0), loc=(R + 0.150, (j - 1) * 0.11 * k, 0.115), bevel=0.004, segs=1, mat='metal_bare'))
    # recoil ram, deck -> bogie
    for sy in (-1, 1):
        S.append(ram((0.62, sy * W(0.5) * 0.36, 0.74), (R - 0.10, sy * W(0.2) * 0.30, 0.42), r=0.034))
    return S


def cheek_outline(tz, g=0.0):
    """(y, z) outline of a trunnion cheek; ``g`` shrinks it."""
    r = 0.20 - g
    top = [(r * math.cos(math.radians(a)), tz + r * math.sin(math.radians(a))) for a in range(-10, 191, 20)]
    return [(-0.44 + g, 0.90 + g), (0.40 - g, 0.90 + g), (0.38 - g, 1.12)] + top + [(-0.42 + g, 1.12)]


def build_carriage(mk, c):
    S, tz, th = [], c['tz'], c['th']
    cx = c['bw'] / 2 + 0.115                            # cheek centre plane
    # ---- turntable and deck
    S.append(lathe([(0.0, YAW_Z), (0.61, YAW_Z), (0.61, 0.755, 0.012), (0.57, 0.79, 0.008), (0, 0.79)], 48, fillet_segs=2, mat='metal_dark'))
    S.append(bolt_circle(0.545, 16, r=0.014, loc=(0, 0, 0.788)))
    w = cx + 0.13
    deck = extrude_polygon([(-w + 0.20, -0.56), (w - 0.20, -0.56), (w, -0.30), (w, 0.44), (w - 0.14, 0.58), (-w + 0.14, 0.58), (-w, 0.44), (-w, -0.30)], 0.13, loc=(0, 0, 0.785),
                           mat='hull_secondary')
    plates = face_plates(deck, inset=0.018, thickness=0.02, chamfer=0.007, segs=1, select=lambda cn, n, a: abs(n.z) < 0.5, min_area=0.004)
    bevel_edges(deck, 0.012, 1)
    S += [deck, plates]
    S.append(strip_light(0.30, 0.034, 0.012, axis=(0, -1, 0), loc=(0, -0.578, 0.85)))
    # slew motor in front of the deck, pinion into the hub ring gear
    a = math.radians(-128)
    mx, my = 0.695 * math.cos(a), 0.695 * math.sin(a)
    S.append(cylinder(0.065, 0.24, segs=14, bevel=0.012, bevel_segs=1, loc=(mx, my, 0.84), mat='metal_dark'))
    S.append(ring_fins(0.06, 0.08, 4, 0.03, segs=14, loc=(mx, my, 0.86), mat='metal_dark'))
    S.append(cylinder(0.05, 0.03, segs=12, bevel=0.006, bevel_segs=1, loc=(mx, my, 0.97), mat='hull_accent'))
    S.append(cylinder(0.048, 0.034, segs=10, loc=(mx, my, 0.685), mat='metal_bare'))
    # ---- trunnion cheeks
    for sx in (-1, 1):
        core = extrude_polygon(cheek_outline(tz), 0.10, plane='YZ', bevel=0.012, segs=1, loc=(sx * cx, 0, 0), mat='hull_secondary')
        S.append(core)
        zc = (1.12 + tz - 0.18) / 2
        hole = [(-0.15, 1.10), (0.13, 1.10), (0.09, zc + 0.06), (-0.10, zc + 0.06)]
        o2 = [(y * sx, z) for y, z in cheek_outline(tz, 0.035)]
        h2 = [(y * sx, z) for y, z in hole]
        hub = [(0.125 * math.cos(2 * math.pi * i / 20), tz + 0.125 * math.sin(2 * math.pi * i / 20)) for i in range(20)]
        if sx < 0:
            o2, h2 = o2[::-1], h2[::-1]
        # local frame of axis=(+-X): local x -> +-Y, local y -> Z
        pl = armor_plate(o2, th, 0.01, holes=[hub, h2], axis=(sx, 0, 0), loc=(sx * (cx + 0.047), 0, 0))
        S.append(pl)
        S.append(vent((0.29, zc - 1.02), slats=6, depth=0.022, frame=0.012, axis=(sx, 0, 0), loc=(sx * (cx + 0.047), -0.01, (1.08 + zc + 0.08) / 2)) if mk < 3 else
                 heat_sink((0.25, zc - 1.05, 0.05), fins=7, axis=(sx, 0, 0), loc=(sx * (cx + 0.044), -0.01, (1.08 + zc + 0.08) / 2)))
        xo = cx + 0.047
        S.append(cylinder(0.118, 0.07, segs=24, bevel=0.012, axis=(sx, 0, 0), loc=(sx * (xo + 0.025), 0, tz), mat='metal_dark'))
        S.append(cylinder(0.062, 0.03, segs=16, bevel=0.006, bevel_segs=1, axis=(sx, 0, 0), loc=(sx * (xo + 0.068), 0, tz), mat='hull_accent'))
        S.append(bolt_circle(0.090, 8, r=0.012, axis=(sx, 0, 0), loc=(sx * (xo + 0.059), 0, tz)))
        S.append(bolts([(sx * (xo + th), y, z) for y, z in ((-0.36, 0.97), (0.31, 0.97), (-0.20, tz - 0.23), (0.19, tz - 0.23))], r=0.013, normal=(sx, 0, 0)))
        zf = zc + 0.10                                  # signature band between the vent and the hub
        band = [(-0.215, zf), (0.165, zf), (0.155, zf + 0.055), (-0.205, zf + 0.055)]
        band = [(y * sx, z) for y, z in band]
        S.append(armor_plate(band if sx > 0 else band[::-1], 0.006, 0.0, axis=(sx, 0, 0), loc=(sx * (xo + th - 0.002), 0, 0), mat='hull_accent'))
        # accent flash along the front edge of the cheek, foot flange with bolts
        S.append(box((0.14, 0.84, 0.045), bevel=0.01, segs=1, loc=(sx * (cx + 0.005), 0.0, 0.925), mat='metal_dark'))
        # power line: deck gland -> trunnion rotary joint
        S.append(hose([(sx * (xo + 0.055), 0.30, 0.93), (sx * (xo + 0.085), 0.31, 1.10), (sx * (xo + 0.09), 0.29, tz - 0.38), (sx * (xo + 0.085), 0.14, tz - 0.16), (sx * (xo + 0.05), 0.05, tz - 0.08)],
                      r=0.027, segs=6, pitch=0.042, samples=6))
        # front brace strut
        S.append(ram((sx * (cx - 0.03), -0.47, 0.92), (sx * (cx - 0.03), -0.20, tz - 0.30), r=0.036, axis=(1, 0, 0)))
    # elevation drive: motor + pinion between the cheeks, under the cradle arc
    S.append(cylinder(0.075, c['bw'] - 0.04, segs=16, bevel=0.01, bevel_segs=1, axis=(1, 0, 0), loc=(0, -0.02, 1.13), mat='metal_dark'))
    S.append(box((0.24, 0.30, 0.22), bevel=0.014, segs=1, loc=(0, -0.02, 1.01), mat='hull_secondary'))
    S.append(gear_ring(0.055, teeth=12, depth=0.018, height=0.07, width=0.03, axis=(1, 0, 0), loc=(0, 0.02, tz - 0.47), mat='metal_bare'))
    S.append(box((0.12, 0.10, tz - 1.60), bevel=0.01, segs=1, loc=(0.09, 0.02, (tz - 0.42 + 1.10) / 2), mat='metal_dark'))
    # deck box: fire-control cabinet with a screen on the left side, battery on the right
    for sx in (-1, 1):
        S.append(tapered_box((0.12, 0.30, 0.17), top=(0.7, 0.86), shift=(-sx * 0.012, 0), bevel=0.012, segs=1, loc=(sx * (w - 0.03), -0.22 if sx < 0 else -0.18, 1.0), mat='hull_secondary'))
    S.append(armor_plate(rect_points(0.2, 0.09), 0.006, 0.0, axis=(-1, 0, 0.06), loc=(-(w + 0.022), -0.22, 1.005), mat='screen'))
    S.append(armor_plate(cut_rect_points(0.22, 0.10, 0.02), 0.012, 0.004, segs=1, axis=(1, 0, 0.06), loc=(w + 0.020, -0.18, 1.0), mat='hull_accent'))
    # ---- trail(s); Mk II+ front braces that roll on the track
    S.append(arrayed(build_trail(mk, c), c['trail']))
    if mk >= 2:
        R = c['track']
        F = [extrude_polygon([(0.40, 0.80), (0.40, 0.90), (0.68, 0.88), (R + 0.02, 0.42), (R + 0.02, 0.27), (R - 0.09, 0.27), (0.64, 0.74)], 0.12, plane='XZ', bevel=0.012, segs=1, mat='metal_dark')]
        ln = math.hypot(R - 0.66, 0.46)
        n = (0.46 / ln, 0, (R - 0.66) / ln)
        F.append(armor_plate(cut_rect_points(0.16, ln * 0.80, 0.03), th, 0.01, axis=n, loc=((0.68 + R + 0.02) / 2, 0, 0.65), mat='hull_primary'))
        F.append(armor_plate(rect_points(0.162, 0.05), th + 0.004, 0.003, segs=1, axis=n, loc=off(((0.68 + R + 0.02) / 2, 0, 0.65), (n[2], 0, -n[0]), 0.16), mat='hull_accent'))
        F.append(box((0.17, 0.20, 0.08), bevel=0.01, segs=1, loc=(R, 0, 0.30), mat='hull_secondary'))
        F.append(cylinder(0.052, 0.12, segs=14, bevel=0.008, bevel_segs=1, axis=(1, 0, 0), loc=(R, 0, 0.254), mat='metal_bare'))
        S.append(arrayed(F, (-52, -128)))
    return S


# =============================================================================================
def build_gun(mk, c):
    """Elevating mass without the moving rails.  Returns (parts, glow parts)."""
    S, G, tz, th, bw = [], [], c['tz'], c['th'], c['bw']
    hb = bw / 2
    # ---- cradle: trough under and beside the rails, front yoke
    S.append(extrude_polygon([(-0.50, tz - 0.17), (0.25, tz - 0.17), (0.25, tz - 0.30), (-0.16, tz - 0.32), (-0.50, tz - 0.24)], bw - 0.10, plane='YZ', bevel=0.012, segs=1, mat='metal_dark'))
    for sx in (-1, 1):
        x = sx * (hb - 0.045)
        wall = extrude_polygon([(-0.48, tz - 0.24), (0.25, tz - 0.26), (0.25, tz + 0.12), (-0.06, tz + 0.12), (-0.48, tz + 0.02)], 0.055, plane='YZ', bevel=0.01, segs=1, loc=(x, 0, 0), mat='hull_secondary')
        S.append(wall)
        S.append(extrude_polygon([(-0.455, tz - 0.215), (-0.215, tz - 0.23), (-0.215, tz + 0.055), (-0.455, tz + 0.0)], th, plane='YZ', bevel=0.007, segs=1, loc=(x + sx * (0.026 + th / 2), 0, 0), mat='hull_primary'))
        S.append(bolts([(x + sx * (0.026 + th), y, z) for y, z in ((-0.42, tz - 0.18), (-0.25, tz - 0.19), (-0.42, tz - 0.025), (-0.25, tz + 0.01))], r=0.011, normal=(sx, 0, 0)))
        # recoil buffer along the trough; its rod belongs to the barrel
        S.append(cylinder(0.042, 0.42, segs=14, bevel=0.008, bevel_segs=1, axis=(0, 1, 0), loc=(sx * (hb - 0.10), -0.31, tz - 0.225), mat='metal_dark'))
        S.append(cylinder(0.052, 0.05, segs=14, bevel=0.008, bevel_segs=1, axis=(0, 1, 0), loc=(sx * (hb - 0.10), -0.500, tz - 0.225), mat='hull_accent'))
    fy = [(-hb + 0.02, tz - 0.27), (hb - 0.02, tz - 0.27), (hb + 0.012, tz - 0.23), (hb + 0.012, tz + 0.04), (hb - 0.04, tz + 0.10), (RX + RW / 2 + 0.03, tz + 0.10), (RX + RW / 2 + 0.03, tz - 0.14),
          (-RX - RW / 2 - 0.03, tz - 0.14), (-RX - RW / 2 - 0.03, tz + 0.10), (-hb + 0.04, tz + 0.10), (-hb - 0.012, tz + 0.04), (-hb - 0.012, tz - 0.23)]
    S.append(extrude_polygon(fy, 0.06, plane='XZ', bevel=0.009, segs=1, loc=(0, -0.475, 0), mat='hull_secondary'))
    # trunnion shaft + elevation arc
    S.append(join([cylinder(0.085, 0.10, segs=18, axis=(1, 0, 0), loc=(sx * (hb + 0.03), 0, tz), mat='metal_bare') for sx in (-1, 1)]))
    S.append(tube(0.40, 0.33, 0.05, segs=16, arc=(205, 335), axis=(1, 0, 0), loc=(0, 0, tz), mat='metal_bare'))
    # ---- breech block
    y0, y1 = 0.20, 1.02
    zt, zb = 0.27, -0.27
    prof = [(y0, tz + zb + 0.03), (y0, tz + 0.14), (y0 + 0.16, tz + zt), (y1 - 0.10, tz + zt), (y1, tz + zt - 0.08), (y1, tz + zb + 0.06), (y1 - 0.10, tz + zb), (y0 + 0.08, tz + zb)]
    core = extrude_polygon(prof, bw, plane='YZ', mat='hull_secondary')
    cutx = extrude_polygon([(-hb - 0.1, tz - 0.5), (hb + 0.1, tz - 0.5), (hb + 0.1, tz + 0.13), (hb - 0.12, tz + 0.40), (-hb + 0.12, tz + 0.40), (-hb - 0.1, tz + 0.13)], 4.0, plane='XZ')
    intersect(core, cutx)
    assign(core, 'hull_secondary')

    def holes(cn, n, loc2):
        if n.z > 0.95:                                  # roof: long charge window over the breech chamber
            u, v = loc2((0, 0.56, tz + zt))
            return [fillet_path(rect_points(0.10, 0.34, center=(u, v)), 0.03, 2, closed=True)]
        return None
    pl = face_plates(core, inset=0.022, thickness=th, chamfer=0.01, cut=0.022, min_area=0.01, holes=holes, select=lambda cn, n, a: n.z > -0.5 and n.y < 0.9 and abs(n.x) < 0.98)
    S.append(pl)
    bevel_edges(core, 0.014, 2)
    S.append(core)
    S.append(box((0.125, 0.365, 0.012), loc=(0, 0.56, tz + zt + 0.003), mat='carbon'))
    G.append(box((0.045, 0.29, 0.016), bevel=0.004, segs=1, loc=(0, 0.56, tz + zt + 0.012), mat='emissive_primary'))
    for i in range(4):
        S.append(box((0.10, 0.022, 0.022), bevel=0.004, segs=1, loc=(0, 0.44 + 0.08 * i, tz + zt + 0.018), mat='metal_dark'))
    S.append(bolts([(sx * (hb - 0.155), y, tz + zt + th) for sx in (-1, 1) for y in (0.42, 0.86)], r=0.013))
    gn = (0, -0.631, 0.776)                             # brow plate: signature inlay, Mk II+ charge strip
    gp = off((0, y0 + 0.08, tz + (0.14 + zt) / 2), gn, th - 0.002)
    S.append(armor_plate(cut_rect_points(bw * 0.52, 0.088, 0.02), 0.008, 0.003, segs=1, axis=gn, loc=gp, mat='hull_accent'))
    S.append(bolts([(sx * (bw * 0.33), v, 0) for sx in (-1, 1) for v in (-0.042, 0.042)], r=0.011, axis=gn, loc=gp))
    if mk >= 2:
        S.append(strip_light(bw * 0.36, 0.034, 0.012, axis=gn, loc=off(gp, gn, 0.006)))
    # breech face collar the rails slide out of
    S.append(extrude_polygon(cut_rect_points(0.40, 0.33, 0.06), 0.07, plane='XZ', bevel=0.01, segs=1, loc=(0, y0 - 0.02, tz), mat='metal_dark'))
    # ---- capacitor banks on both flanks
    n, r, h = c['caps'], 0.071, c['cap_h']
    y00, pitch = 0.40, 0.162
    for sx in (-1, 1):
        x = sx * (hb + 0.085)
        ya, yb = y00 - 0.085, y00 + pitch * (n - 1) + 0.085
        S.append(box((0.19, yb - ya, 0.05), bevel=0.01, segs=1, loc=(x - sx * 0.01, (ya + yb) / 2, tz - h / 2 - 0.02), mat='metal_dark'))
        S.append(box((0.06, yb - ya - 0.02, 0.07), bevel=0.01, segs=1, loc=(sx * (hb + 0.004), (ya + yb) / 2, tz + 0.02), mat='metal_dark'))
        for i in range(n):
            y = y00 + pitch * i
            z = tz - h / 2
            o = lathe([(0, 0), (r + 0.006, 0), (r + 0.006, 0.05), (r, 0.056), (r, h * 0.43), (r - 0.010, h * 0.44), (r - 0.010, h * 0.56), (r, h * 0.57), (r, h * 0.84), (r + 0.006, h * 0.85),
                       (r + 0.006, h * 0.93, 0.008), (r * 0.62, h * 0.95), (r * 0.62, h * 1.02), (r * 0.42, h * 1.03), (r * 0.42, h * 1.10, 0.006), (0, h * 1.10)], 16, fillet_segs=1, loc=(x, y, z), mat='hull_primary')
            assign_faces(o, 'metal_dark', lambda p, nn, f: p.z < z + 0.054 or p.z > z + h * 0.845)
            assign_faces(o, 'ceramic', lambda p, nn, f: z + h * 0.93 < p.z < z + h * 1.03 and math.hypot(p.x - x, p.y - y) < r)
            assign_faces(o, 'copper', lambda p, nn, f: p.z > z + h * 1.025)
            assign_faces(o, 'emissive_primary', lambda p, nn, f: z + h * 0.435 < p.z < z + h * 0.565 and math.hypot(p.x - x, p.y - y) < r - 0.004)
            S.append(o)
        yf0, yf1 = yb + 0.03, y1 - 0.03
        if yf1 - yf0 > 0.12:
            S.append(armor_plate(cut_rect_points(yf1 - yf0, 0.30, 0.03), th, 0.009, axis=(sx, 0, 0), loc=(sx * (hb - 0.002), (yf0 + yf1) / 2, tz - 0.05), mat='hull_primary'))
            S.append(vent((yf1 - yf0 - 0.09, 0.15), slats=4, depth=0.02, frame=0.012, axis=(sx, 0, 0), loc=(sx * (hb + th - 0.004), (yf0 + yf1) / 2, tz - 0.04)))
        # copper bus bar over the terminals, feeding the breech
        zt2 = tz + h / 2 + h * 0.105
        S.append(box((0.035, pitch * (n - 1) + 0.09, 0.018), bevel=0.004, segs=1, loc=(x, y00 + pitch * (n - 1) / 2, zt2), mat='copper'))
        for i in range(n):
            S.append(bolts([(x, y00 + pitch * i, zt2 + 0.008)], r=0.014))
        S.append(pipe([(x, y00 + 0.04, zt2), (sx * (hb - 0.02), y00 + 0.04, zt2 + 0.005), (sx * (hb - 0.10), y00 + 0.04, tz + zt + 0.01)], 0.016, segs=6, fillet=0.04, fillet_segs=2, mat='copper'))
        # guard rail outside the bank
        gx = x + sx * 0.10
        S.append(pipe([(gx - sx * 0.03, ya - 0.005, tz - h / 2 - 0.02), (gx, ya - 0.005, tz - h * 0.12), (gx, yb + 0.005, tz - h * 0.12), (gx - sx * 0.03, yb + 0.005, tz - h / 2 - 0.02)], 0.013, segs=6, fillet=0.05, fillet_segs=2,
                      mat='hull_accent'))
    # ---- counterweight: slab stack on two tie bars
    ns, cw = c['cw']
    ys = 1.05
    for sx in (-1, 1):
        S.append(cylinder(0.035, 0.12 + ns * 0.105, segs=12, axis=(0, 1, 0), loc=(sx * cw * 0.30, ys + ns * 0.052, tz + 0.02), mat='metal_bare'))
        S.append(bolts([(sx * cw * 0.30, ys + ns * 0.105 + 0.05, tz + 0.02)], r=0.05, h=0.03, normal=(0, 1, 0), mat='metal_dark'))
    for i in range(ns):
        k = 1.0 - 0.05 * i
        hh = 0.52 + 0.04 * (mk - 1)
        out = cut_rect_points(cw * k, hh * k, (0.12, 0.12, 0.07, 0.07), center=(0, tz - 0.02))
        o = extrude_polygon(out, 0.085, plane='XZ', bevel=0.012, segs=2 if i == ns - 1 else 1, loc=(0, ys + 0.045 + i * 0.105, 0), mat='hull_primary' if i % 2 == 0 else 'hull_secondary')
        S.append(o)
    ye = ys + 0.045 + (ns - 1) * 0.105 + 0.042
    kk = 1.0 - 0.05 * (ns - 1)
    S.append(armor_plate(cut_rect_points(cw * kk * 0.42, 0.20, 0.03), 0.016, 0.006, axis=(0, 1, 0), loc=(0, ye - 0.002, tz - 0.02), mat='hull_accent'))
    S.append(armor_plate(rect_points(cw * kk * 0.66, 0.05), 0.006, 0.0, axis=(0, 1, 0), loc=(0, ye - 0.002, tz - 0.20), mat='hazard'))
    S.append(box((bw - 0.16, 0.08, 0.36), bevel=0.01, segs=1, loc=(0, 1.035, tz), mat='metal_dark'))
    # ---- roof furniture: sight on the left, vent, antenna
    ox = -(hb - 0.17)
    zr = tz + zt + th
    S.append(box((0.10, 0.20, 0.05), bevel=0.01, segs=1, loc=(ox, 0.80, zr + 0.022), mat='metal_dark'))
    S.append(lens_stack(0.052 + 0.004 * mk, 0.30, rings=2, segs=16, axis=(0, -1, 0), loc=(ox, 0.92, zr + 0.095)))
    S.append(antenna(0.40 + 0.08 * mk, loc=(hb - 0.16, 0.93, zr)))
    S.append(vent((0.15, 0.12), slats=3, depth=0.022, frame=0.012, loc=(hb - 0.17, 0.80, zr - 0.004), axis=(0, 0, 1)))
    if mk == 3:                                         # roof radiators beside the charge window
        for sx in (-1, 1):
            S.append(heat_sink((0.09, 0.26, 0.05), fins=4, loc=(sx * 0.125, 0.55, zr - 0.003)))
    return S, G


# =============================================================================================
def build_barrel(mk, c):
    """The recoiling assembly: rails, conductor liners, yokes, coils, muzzle.  (parts, glow parts)"""
    S, G, tz, tip, th = [], [], c['tz'], c['tip'], c['th']
    y0 = 0.30                                           # breech end, inside the housing
    for sx in (-1, 1):
        x = sx * RX
        rail = extrude_polygon([(y0, tz - RH / 2), (-tip + 0.10, tz - RH / 2), (-tip, tz - RH / 2 + 0.07), (-tip, tz + RH / 2 - 0.05), (-tip + 0.06, tz + RH / 2), (y0, tz + RH / 2)], RW, plane='YZ', bevel=0.009, segs=1,
                               loc=(x, 0, 0), mat='metal_dark')
        S.append(rail)
        # copper conductor liner on the inner face, heat-blued muzzle shoe
        S.append(box((0.016, tip + y0 - 0.06, RH * 0.55), bevel=0.004, segs=1, loc=(sx * (RX - RW / 2 - 0.004), (y0 - tip + 0.02) / 2, tz + 0.01), mat='copper'))
        S.append(extrude_polygon([(-tip + 0.25, tz - RH / 2 - 0.012), (-tip + 0.10, tz - RH / 2 - 0.012), (-tip - 0.010, tz - RH / 2 + 0.07), (-tip - 0.010, tz + RH / 2 - 0.05), (-tip + 0.055, tz + RH / 2 + 0.012),
                                  (-tip + 0.25, tz + RH / 2 + 0.012)], RW + 0.022, plane='YZ', bevel=0.008, segs=1, loc=(x + sx * 0.004, 0, 0), mat='metal_heat'))
        # recoil rod: first yoke -> buffer
        S.append(cylinder(0.022, between=((sx * (c['bw'] / 2 - 0.10), c['yokes'][0], tz - 0.225), (sx * (c['bw'] / 2 - 0.10), -0.40, tz - 0.225)), segs=10, mat='metal_bare'))
    # glow: floor strip between the rails + thin line on top of each liner
    G.append(box((0.055, tip + 0.02, 0.014), loc=(0, (-tip + 0.10 + 0.12) / 2, tz - RH * 0.36), mat='emissive_primary'))
    S.append(box((2 * RX - RW + 0.01, tip + 0.0, 0.02), loc=(0, (-tip + 0.16 + 0.16) / 2, tz - RH * 0.36 - 0.016), mat='ceramic'))
    for sx in (-1, 1):
        G.append(box((0.010, tip + 0.06, 0.026), loc=(sx * (RX - RW / 2 - 0.014), (-tip + 0.06 + 0.12) / 2, tz + 0.01), mat='emissive_primary'))
    # ---- yokes: octagonal frames open at the top, heavier at the breech
    ys = c['yokes']
    for i, y in enumerate(ys):
        k = 1.0 - 0.045 * i
        w, zb, zt = (0.212 + 0.012 * mk) * k, (0.200 + 0.008 * mk) * k, 0.15 + 0.006 * mk
        gap = RX - RW / 2 + 0.004
        for sx in (-1, 1):
            out = [(gap, -zb), (w - 0.05, -zb), (w, -zb + 0.06), (w, zt - 0.055), (w - 0.055, zt), (gap, zt), (gap, RH / 2 - 0.006), (RX + RW / 2 - 0.006, RH / 2 - 0.006), (RX + RW / 2 - 0.006, -RH / 2 + 0.006), (gap, -RH / 2 + 0.006)]
            pts = [(sx * a, tz + b) for a, b in out]
            S.append(extrude_polygon(pts if sx > 0 else pts[::-1], 0.085, plane='XZ', bevel=0.009, segs=1, loc=(0, y, 0), mat='hull_secondary'))
            # white shoulder shell + accent cap
            sh = [(gap + 0.012, zt - 0.004), (gap + 0.012, zt + 0.024), (w - 0.045, zt + 0.024), (w + 0.024, zt - 0.045), (w + 0.024, -0.05), (w - 0.004, -0.05), (w - 0.004, zt - 0.06), (w - 0.058, zt - 0.004)]
            pts = [(sx * a, tz + b) for a, b in sh]
            S.append(extrude_polygon(pts if sx > 0 else pts[::-1], 0.115, plane='XZ', bevel=0.008, segs=1, loc=(0, y, 0), mat='hull_primary' if i % 2 == 0 or mk == 1 else 'hull_accent'))
            S.append(bolts([(sx * (w + 0.024), y + q, tz + 0.03) for q in (-0.03, 0.03)], r=0.011, normal=(sx, 0, 0)))
            S.append(bolts([(sx * (gap + w) / 2 * 0.98, y, tz + zt + 0.023)], r=0.015))
        S.append(box((2 * gap + 0.05, 0.085, 0.07), bevel=0.008, segs=1, loc=(0, y, tz - zb + 0.036), mat='hull_secondary'))
    # ---- side cladding between the yokes, or energised coils
    bays = [(ys[i] - 0.055, ys[i + 1] + 0.055) for i in range(len(ys) - 1)]
    for ya, yb in bays:
        ym, ln = (ya + yb) / 2, ya - yb
        if any(abs(ym - q) < 0.02 for q in c['coils']):
            for sx in (-1, 1):                          # race-track winding round each rail
                nt = 5
                for j in range(nt):
                    yy = yb + ln * (j + 0.5) / nt
                    glow = j % 2 == 1
                    o = extrude_polygon(cut_rect_points(RW + 0.052, RH + 0.052, 0.03, center=(sx * (RX + 0.006), tz)), ln / nt * 0.74, plane='XZ', bevel=0.005, segs=1, loc=(0, yy, 0),
                                        mat='emissive_primary' if glow else 'copper')
                    (G if glow else S).append(o)
        else:
            for sx in (-1, 1):
                S.append(armor_plate(cut_rect_points(ln - 0.02, RH - 0.03, 0.03), 0.026, 0.008, axis=(sx, 0, 0), loc=(sx * (RX + RW / 2 - 0.003), ym, tz), mat='hull_primary'))
                S.append(armor_plate(rect_points(ln * 0.5, 0.035), 0.006, 0.0, axis=(sx, 0, 0), loc=(sx * (RX + RW / 2 + 0.021), ym, tz), mat='hull_accent'))
                S.append(bolts([(sx * RX, ym + q, tz + RH / 2) for q in (-ln * 0.28, ln * 0.28)], r=0.012))
    # ---- rails between breech and first yoke: insulator saddles visible in the open trough
    for y in (-0.08, -0.22, -0.36):
        for sx in (-1, 1):
            S.append(box((RW + 0.03, 0.05, RH + 0.03), bevel=0.008, segs=1, loc=(sx * RX, y, tz), mat='ceramic'))
    # ---- muzzle jaw
    j = c['jaw']
    if j:
        L = 0.24 + 0.12 * j
        for sx in (-1, 1):
            xo = RX + RW / 2 + 0.012
            o = extrude_polygon([(-tip + 0.015, tz - 0.05), (-tip + 0.015, tz + 0.05), (-tip + 0.10, tz + 0.105 + 0.02 * j), (-tip + L, tz + 0.085), (-tip + L, tz - 0.085), (-tip + 0.10, tz - 0.105 - 0.02 * j)],
                                0.04 + 0.012 * j, plane='YZ', bevel=0.010, segs=2, loc=(sx * (xo + 0.018), 0, 0), mat='hull_primary')
            S.append(o)
            S.append(extrude_polygon([(-tip + 0.05, tz - 0.022), (-tip + 0.05, tz + 0.022), (-tip + L - 0.05, tz + 0.022), (-tip + L - 0.05, tz - 0.022)], 0.012, plane='YZ', bevel=0.003, segs=1,
                                     loc=(sx * (xo + 0.040 + 0.006 * j), 0, 0), mat='hull_accent'))
    if mk == 3:                                         # focusing vanes above and below the muzzle
        for sx in (-1, 1):
            for sz in (-1, 1):
                pts = [(-tip + 0.02, tz + sz * 0.11), (-tip + 0.10, tz + sz * 0.215), (-tip + 0.34, tz + sz * 0.20), (-tip + 0.40, tz + sz * 0.10)]
                S.append(extrude_polygon(pts if sz < 0 else pts[::-1], 0.03, plane='YZ', bevel=0.007, segs=1, loc=(sx * (RX + 0.012), 0, 0), mat='hull_primary'))
                G.append(box((0.012, 0.16, 0.014), loc=(sx * (RX + 0.012), -tip + 0.21, tz + sz * 0.209), rot=(-sz * 3.6, 0, 0), mat='emissive_primary'))
    return S, G


def build(mk):
    c = CFG[mk]
    tz = c['tz']
    r = root(f'tower_rail_mk{mk}')
    base = join(build_base(mk, c))
    ring = extract_material(base, 'emissive_primary')
    warn = extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_ring', ring, parent=r, origin=(0, 0, 0.571))
    if warn is not None:
        part('glow_warn', warn, parent=r, origin=(0, 0, 0.1))
    car = join(build_carriage(mk, c))
    dg = extract_material(car, 'emissive_primary')
    yaw = part('yaw', car, parent=r, origin=(0, 0, YAW_Z))
    part('glow_deck', dg, parent=yaw, origin=(0, -0.58, 0.85))
    S, G = build_gun(mk, c)
    gun = join(S)
    G.append(extract_material(gun, 'emissive_primary'))
    pitch = part('pitch', gun, parent=yaw, origin=(0, 0, tz))
    part('glow_caps', G, parent=pitch, origin=(0, 0.56, tz))
    BS, BG = build_barrel(mk, c)
    b = part('barrel1', BS, parent=pitch, origin=(0, 0.30, tz))
    part('glow_rails', BG, parent=b, origin=(0, 0, tz))
    tip = (0, -c['tip'] - 0.01, tz)
    empty('muzzle1', tip, parent=pitch)
    empty('fx_main', tip, parent=pitch)
    empty('fx_vent', (c['bw'] / 2 - 0.17, 0.80, tz + 0.34), parent=pitch)
    empty('fx_charge', (0, 0.56, tz + 0.34), parent=pitch)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_rail_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0x2f78e0, 0x3f9bff)                   # Rail electric blue (preview tint only)
        finish(build(mk), name, kind='tower', focus=(0.0, -0.25, CFG[mk]['tz'] - 0.05), zoom=2.0)
