"""Drone Bay, Mk I / II / III  ->  public/models/tower_dronebay_mk{1,2,3}.glb

An elevated micro-hangar: an armoured drum holds the launch shaft, closed by a true eight-blade iris hatch; 2 / 3 / 4
cantilevered landing pads ring it, each with touchdown markings, edge lights and a charging umbilical, and a control
tower with slanted windows overlooks the deck from behind.

    .tools/blender/blender -b --python assets/blender/towers/dronebay.py -- --only mk3

The contact sheets show Warden drones parked on the pads (render only - the engine draws them as separate actors at
fx_pad<i> + 0.30 m).  BAY_OPEN=1 in the environment renders the hatch open.

Node tree
    tower_dronebay_mk<n>
    |- base                      foundation, drum, shaft, deck, pads, control tower
    |- glow_pads / glow_shaft / glow_tower / glow_warn
    |- anim_iris1..8             {hinge Z, 60}: the blades swing about their rim pins and vanish under the deck
    |- anim_lift                 {slide Z}: launch platform in the shaft
    |- spin_radar                empty {Z} on the tower roof (Mk II+): radar_bar / radar_dish
    |- fx_pad0..N-1              touchdown points (pad surface)
    `- fx_main                   hatch centre;   fx_vent = drum vent
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(1, os.path.join(HERE, '..', 'misc'))
from _towers_e_kit import *  # noqa: E402,F401,F403
import bpy  # noqa: E402
import lib.pipeline as _pipeline  # noqa: E402

CFG = {
    1: dict(pads=(210, 330), rp=1.12, ap=0.50, zd=0.92, th=0.026, zc=1.72, cab=0.60, masts=(270,), xm=1.12, cells=(30, 150)),
    2: dict(pads=(180, 270, 0), rp=1.12, ap=0.50, zd=0.98, th=0.030, zc=1.98, cab=0.66, masts=(225, 315), xm=1.22, cells=(45, 135)),
    3: dict(pads=(162, 234, 306, 18), rp=1.30, ap=0.50, zd=1.06, th=0.036, zc=2.28, cab=0.74, masts=(198, 270, 342), xm=1.36, cells=(54, 126)),
}
R_OPEN = 0.50                      # clear hatch radius
R_IRIS = 0.514                     # pivot circle of the blades
N_BLADES = 8
R_HUB = 0.89


def bar_light(length, width, depth=0.014, **kw):
    """Edge light on z = 0, long axis along local X: a lean ``strip_light`` with pointed ends."""
    return xform(join([extrude_polygon(slit(length, width), depth, bevel=0.003, segs=1, mat='metal_dark'),
                       extrude_polygon(slit(length - 0.024, width * 0.54), depth + 0.003, mat='emissive_primary')]), **kw)


def whip(h, **kw):
    return xform(join([lathe([(0.022, 0), (0.022, 0.03), (0.012, 0.045), (0.012, 0.10), (0.0070, 0.11), (0.005, h)], 8, cap=False, mat='metal_dark'),
                       lathe([(0, h - 0.012), (0.012, h), (0, h + 0.014)], 8, smooth=120, mat='emissive_secondary')]), **kw)


# =============================================================================================
# iris
# =============================================================================================

def iris_blade(plate='hull_primary'):
    """Blade 1: pivot at (R, 0, 0), closed.  One edge is an arc of radius R from the pin to the centre, so a 60 degree
    turn about the pin lays that edge exactly on the pivot circle: the hatch opens to a clean round hole."""
    R = R_IRIS
    hh = R * math.sqrt(3) / 2
    step = 2 * math.pi / N_BLADES

    def pt(t, w, up):
        """t: 0 at the pin .. 1 at the centre;  w: radians swept clockwise from the leading edge."""
        f = math.radians(-60 - 60 * t)
        x, y = R / 2 + R * math.cos(f), hh + R * math.sin(f)
        c, s = math.cos(-w), math.sin(-w)
        return (x * c - y * s, x * s + y * c, up - 0.024 * w / step)

    def rho(t):
        return 2 * R * math.sin(math.radians(30 * (1 - t)))

    def slab(t0, t1, w0, w1, z0, z1, nt, nw, mat):
        rings = []
        for i in range(nt + 1):
            t = lerp(t0, t1, i / nt)
            a, b = w0(t), w1(t)
            rings.append([pt(t, lerp(a, b, j / nw), z1) for j in range(nw + 1)] + [pt(t, lerp(b, a, j / nw), z0) for j in range(nw + 1)])
        return loft(rings, mat=mat, smooth=35)
    full = step * 1.10
    S = [slab(0.0, 0.93, lambda t: 0.0, lambda t: full, -0.010, 0.0, 10, 5, 'metal_dark')]
    S.append(slab(0.05, 0.86, lambda t: 0.036 / rho(t), lambda t: max(step - 0.040 / rho(t), 0.06 / rho(t)), -0.002, 0.007, 8, 3, plate))
    S.append(slab(0.03, 0.90, lambda t: 0.009 / rho(t), lambda t: 0.024 / rho(t), -0.002, 0.004, 8, 1, 'emissive_primary'))
    return join(S)


def build_hatch(mk, c):
    """Static part of the hatch: shaft, housing ring with the blade pins, drive motors."""
    zd = c['zd']
    S = []
    # shaft: lined tube with light rings, guide rails, floor
    S.append(lathe([(0.545, zd + 0.02), (0.545, 0.24), (0.0, 0.24)], 40, cap=False, mat='metal_dark'))
    S[-1].data.flip_normals()
    for i in range(3):
        z = lerp(0.40, zd - 0.14, i / 2)
        S.append(lathe([(0.546, z + 0.045), (0.520, z + 0.035), (0.520, z + 0.018), (0.546, z + 0.018)], 40, cap=False, mat='hull_secondary'))
        S.append(lathe([(0.546, z + 0.016), (0.527, z + 0.016), (0.527, z - 0.012), (0.546, z - 0.012)], 40, cap=False, mat='emissive_primary'))
        S[-1].data.flip_normals()
        S[-2].data.flip_normals()
    for a in (45, 135, 225, 315):
        S.append(xform(box((0.030, 0.07, zd - 0.36), loc=(0.530, 0, (zd - 0.36) / 2 + 0.25), mat='metal_bare'), rot=(0, 0, a)))
    # housing ring: raised coaming, hazard lip, pins, drive heads
    S.append(lathe([(R_OPEN, zd + 0.012), (R_OPEN, zd + 0.060, 0.008), (R_OPEN + 0.018, zd + 0.072, 0.006), (0.594, zd + 0.072, 0.008), (0.606, zd + 0.020)], 52, cap=False, fillet_segs=1, mat='metal_dark'))
    for i in range(N_BLADES):
        a = 360 / N_BLADES * i
        S.append(annular(R_OPEN + 0.022, 0.590, zd + 0.068, zd + 0.080, a + 8.5, a + 36.5, bevel=0.004, segs=4, mat='hull_accent' if i % 2 else 'hull_primary'))
        S.append(cylinder(0.024, 0.022, segs=12, bevel=0.004, bevel_segs=1, loc=(*polar(0.553, a)[:2], zd + 0.080), mat='metal_bare'))
        S.append(bolts([polar(0.553, a + sg * 5.2, zd + 0.071) for sg in (-1, 1)], r=0.008))
    return S


def build_lift(c):
    z = 0.335
    S = [lathe([(0, z - 0.05), (0.40, z - 0.05), (0.455, z - 0.015, 0.008), (0.455, z + 0.012, 0.006), (0.415, z + 0.015), (0, z + 0.015)], 36, fillet_segs=1, mat='hull_secondary'),
         lathe([(0.375, z + 0.010), (0.375, z + 0.021), (0.355, z + 0.021), (0.355, z + 0.010)], 36, cap=False, mat='emissive_primary')]
    for i in range(4):
        S.append(annular(0.20, 0.325, z + 0.012, z + 0.024, 90 * i + 12, 90 * i + 78, bevel=0.003, segs=6, mat='hull_primary'))
    S.append(lathe([(0.11, z + 0.01), (0.11, z + 0.035, 0.008), (0.06, z + 0.035), (0.05, z + 0.02), (0, z + 0.02)], 20, cap=False, mat='metal_bare'))
    return S


# =============================================================================================
# base
# =============================================================================================

def drum_r(z, zd):
    return lerp(0.80, 0.70, (z - 0.13) / (zd - 0.42))


def build_drum(mk, c):
    zd, th = c['zd'], c['th']
    S = [extrude_polygon(ngon(1.17, 8, 22.5), 0.07, bevel=0.012, mat='metal_dark'),
         extrude_polygon(ngon(1.06, 8, 22.5), 0.065, bevel=0.012, loc=(0, 0, 0.06), mat='hull_secondary'),
         bolt_circle(1.09, 8, r=0.020, loc=(0, 0, 0.069), start=22.5)]
    zs = zd - 0.29                                          # shoulder where the drum flares into the deck
    S.append(lathe([(0.60, 0.12), (drum_r(0.13, zd), 0.12, 0.012), (drum_r(zs, zd), zs, 0.02), (0.735, zs + 0.03), (0.735, zs + 0.055), (0.80, zd - 0.13, 0.03), (R_HUB, zd - 0.105, 0.010), (R_HUB, zd - 0.02, 0.012),
                    (0.86, zd + 0.004, 0.004), (0.60, zd + 0.004)], 52, cap=False, fillet_segs=1, mat='hull_secondary'))
    S.append(tube(0.742, 0.71, 0.026, segs=48, loc=(0, 0, zs + 0.0425), mat='emissive_primary'))            # status ring under the flare
    S.append(tube(R_HUB + 0.006, R_HUB - 0.01, 0.034, segs=52, loc=(0, 0, zd - 0.062), mat='hull_accent'))
    # hub deck: tread plates between the coaming and the rim
    for i in range(8):
        S.append(annular(0.622, 0.852, zd, zd + 0.020, 45 * i + 1.5, 45 * i + 43.5, bevel=0.005, segs=6, mat='hull_primary' if i % 2 else 'hull_secondary'))
        S.append(bolts([polar(r, 45 * i + d, zd + 0.019) for r in (0.655, 0.82) for d in (6, 39)], r=0.009))
    # drum armour
    z0, h = 0.165, zs - 0.215
    zones = [a for a in range(0, 360, 45)]
    for a in zones:
        if a == 270:
            continue
        arc = arc_plate(drum_r(z0, zd) - 0.004, th, a - 20.5, a + 20.5, h, z=z0, r_top=drum_r(z0 + h, zd) - 0.004, bevel=0.010)
        zm = z0 + h * 0.52
        if a in (45, 135, 225, 315):
            cut_slots(arc, polar(drum_r(zm, zd) + th, a, zm), polar(1, a, 0.17), size=(0.26, 0.026), count=4, pitch=0.058, depth=0.03, mat='carbon')
        S.append(arc)
        S.append(arc_plate(drum_r(z0 + h * 0.86, zd) + th - 0.003, 0.007, a - 16, a + 16, 0.038, z=z0 + h * 0.86, r_top=drum_r(z0 + h * 0.86 + 0.038, zd) + th - 0.003, bevel=0.002, mat='hull_accent'))
        S.append(bolts([polar(drum_r(z, zd) + th - 0.001, a + d, z) for z in (z0 + 0.03,) for d in (-17, -6, 6, 17)], r=0.011, normal=polar(1, a, 0.17)))
    # ---- front service door: hazard frame, two leaves, light bar, step
    yr = lambda z: -(drum_r(z, zd) * 0.985)                 # noqa: E731
    tilt = (0, -1, 0.17)
    zm = z0 + h / 2
    S.append(armor_plate(cut_rect_points(0.52, h + 0.02, (0.02, 0.02, 0.07, 0.07)), 0.055, 0.012, axis=tilt, loc=(0, yr(zm) + 0.010, zm), mat='metal_dark'))
    S.append(armor_plate(cut_rect_points(0.45, h - 0.05, (0.01, 0.01, 0.05, 0.05)), 0.008, 0.0, axis=tilt, loc=(0, yr(zm) - 0.044, zm - 0.006), mat='hazard'))
    for sx in (-1, 1):
        S.append(armor_plate(cut_rect_points(0.185, h - 0.10, 0.02), 0.018, 0.006, segs=1, axis=tilt, loc=(sx * 0.0965, yr(zm) - 0.050, zm - 0.004), mat='hull_primary'))
        S.append(armor_plate(rect_points(0.12, 0.05), 0.006, 0.002, segs=1, axis=tilt, loc=(sx * 0.0965, yr(zm) - 0.068, zm + h * 0.16), mat='glass_dark'))
        S.append(handle((sx * 0.030, yr(zm) - 0.066, zm - 0.09), (sx * 0.030, yr(zm) - 0.052, zm + 0.01), standoff=0.022, r=0.006, normal=tilt, segs=6))
    S.append(strip_light(0.36, 0.034, 0.014, axis=tilt, loc=(0, yr(z0 + h) - 0.062, z0 + h - 0.012)))
    S.append(wedge((0.50, 0.24, 0.10), bevel=0.008, segs=1, loc=(0, -0.99, 0.069), mat='metal_dark'))
    S.append(place([armor_plate(rect_points(0.44, 0.030), 0.006, 0.0, loc=(0, y, 0), mat='metal_bare') for y in (-0.08, -0.025, 0.03)], axis=(0, -0.38, 0.92), loc=(0, -0.99, 0.122)))
    return S


def build_pad(mk, c):
    """Landing pad centred on the origin with its surface at z = 0; +X points away from the hatch."""
    ap = c['ap']
    rc = ap / math.cos(math.radians(22.5))
    S = [extrude_polygon(ngon(rc, 8, 22.5), 0.085, bevel=0.014, segs=1, loc=(0, 0, -0.100), mat='metal_dark'),
         extrude_polygon(ngon(rc - 0.035, 8, 22.5), 0.020, bevel=0.006, segs=1, loc=(0, 0, -0.018), mat='hull_secondary')]
    # touchdown circle, inner cross, charging socket
    for i in range(4):
        S.append(annular(0.285, 0.375, -0.002, 0.007, 90 * i + 8, 90 * i + 82, bevel=0.003, segs=6, mat='hull_primary'))
        S.append(xform(extrude_polygon([(0.125, -0.020), (0.245, -0.032), (0.262, 0.0), (0.245, 0.032), (0.125, 0.020)], 0.009, loc=(0, 0, -0.002), mat='hull_accent'), rot=(0, 0, 90 * i + 45)))
        S.append(xform(box((0.09, 0.022, 0.010), loc=(0.33, 0, 0.001), mat='metal_bare'), rot=(0, 0, 90 * i)))
    S.append(lathe([(0.270, -0.003), (0.270, 0.0055), (0.254, 0.0055), (0.254, -0.003)], 32, cap=False, mat='emissive_primary'))
    S.append(lathe([(0.112, -0.002), (0.108, 0.013, 0.004), (0.070, 0.016, 0.003), (0.060, 0.004), (0.0, 0.004)], 24, cap=False, fillet_segs=1, mat='metal_dark'))
    S.append(lathe([(0.050, 0.004), (0.045, 0.011), (0.0, 0.012)], 16, cap=False, mat='emissive_primary'))
    # edge lights, corner studs, armoured skirt on the free sides
    for i in range(8):
        a = 45 * i
        if i != 4:
            S.append(xform(bar_light(0.25, 0.038, spin=90, loc=(ap - 0.062, 0, 0.000)), rot=(0, 0, a)))
        S.append(xform(join([cylinder(0.026, 0.022, segs=10, bevel=0.004, bevel_segs=1, loc=(rc - 0.075, 0, 0.008), mat='metal_bare')]), rot=(0, 0, a + 22.5)))
        if i in (0, 1, 2, 6, 7):
            sk = [armor_plate(cut_rect_points(0.345, 0.100, 0.022), 0.022, 0.007, segs=1, axis=(1, 0, 0), loc=(ap - 0.004, 0, -0.060), mat='hull_primary' if i else 'hazard')]
            if i:
                sk.append(armor_plate(slit(0.20, 0.034, k=0.014), 0.006, 0.0, axis=(1, 0, 0), loc=(ap + 0.017, 0, -0.060), mat='hull_accent'))
            else:
                sk += [bar_light(0.21, 0.034, 0.010, axis=(1, 0, 0), loc=(ap + 0.016, 0, -0.060))]
            sk.append(bolts([(ap + 0.017, sy * 0.145, -0.060) for sy in (-1, 1)], r=0.010, normal=(1, 0, 0)))
            S.append(xform(join(sk), rot=(0, 0, a)))
    # charging umbilical beside the inner edge: pedestal, cranked arm, glowing plug, hose
    P = [tapered_box((0.115, 0.095, 0.105), top=(0.72, 0.72), bevel=0.009, segs=1, loc=(0, 0, 0.050), mat='hull_primary'),
         cylinder(0.028, 0.03, segs=12, bevel=0.005, bevel_segs=1, loc=(0, 0, 0.115), mat='metal_bare'),
         sweep(rect_points(0.026, 0.022), [(0, 0, 0.128), (0.05, 0, 0.150), (0.150, 0, 0.150), (0.185, 0, 0.125)], mat='metal_dark'),
         lathe([(0, 0.0), (0.020, 0.0), (0.020, 0.030, 0.004), (0.012, 0.045), (0, 0.045)], 10, axis=(0.7, 0, -0.75), loc=(0.180, 0, 0.130), mat='hull_accent'),
         lathe([(0.0125, 0.042), (0.009, 0.056), (0, 0.058)], 8, cap=False, axis=(0.7, 0, -0.75), loc=(0.180, 0, 0.130), mat='emissive_primary'),
         pipe([(-0.03, 0.03, 0.09), (-0.01, 0.055, 0.17), (0.09, 0.040, 0.185), (0.170, 0.010, 0.145)], 0.009, segs=6, curve=True, samples=4, mat='rubber')]
    S.append(place(P, rot=(0, 0, -38), loc=(-ap * 0.70, ap * 0.46, 0.0)))
    return S


def build_support(mk, c):
    """Cantilever below one pad (pad along +X): twin brackets, box beam, ram on a ground shoe, cable loop."""
    zd, rp, ap, th = c['zd'], c['rp'], c['ap'], c['th']
    zt = zd - 0.045
    S = []
    xo = rp + ap * 0.55
    for sy in (-1, 1):
        o = [(0.66, zd - 0.56), (0.66, zt), (xo, zt), (xo, zt - 0.055), (rp - 0.05, zt - 0.17), (0.86, zd - 0.50), (0.78, zd - 0.56)]
        w = extrude_polygon(o, 0.045, plane='XZ', center=True, bevel=0.009, segs=1, loc=(0, sy * 0.15, 0), mat='hull_secondary')
        S.append(w)
        o2 = [(0.80, zd - 0.46), (0.80, zt - 0.05), (rp + 0.08, zt - 0.05), (rp - 0.06, zt - 0.125), (0.89, zd - 0.42)]
        S.append(armor_plate([(x, z) for x, z in o2] if sy < 0 else [(-x, z) for x, z in reversed(o2)], 0.020, 0.007, segs=1, rot=(90, 0, 0 if sy < 0 else 180), loc=(0, sy * 0.170, 0), mat='hull_primary'))
        S.append(bolts([(0.835, sy * 0.190, zt - 0.09), (rp - 0.04, sy * 0.190, zt - 0.085), (0.835, sy * 0.190, zd - 0.40)], r=0.011, normal=(0, sy, 0)))
    S.append(box((xo - 0.70, 0.27, 0.06), bevel=0.008, segs=1, loc=((xo + 0.70) / 2, 0, zt - 0.045), mat='metal_dark'))
    # ground shoe + main ram
    xf = rp + 0.16
    S.append(lathe([(0, 0), (0.205, 0, 0.012), (0.205, 0.045, 0.012), (0.135, 0.095, 0.012), (0.09, 0.095), (0.09, 0.13), (0, 0.13)], 18, fillet_segs=1, loc=(xf, 0, 0), mat='metal_dark'))
    assign_faces(S[-1], 'hazard', lambda p, n, f: n.z > 0.25 and 0.03 < p.z < 0.1)
    S.append(bolt_circle(0.17, 6, r=0.013, loc=(xf, 0, 0.040), start=30))
    S.append(ram((xf, 0, 0.17), (rp + 0.02, 0, zt - 0.08), r=0.056 + 0.004 * mk, body=0.52, segs=14))
    for sy in (-1, 1):
        S.append(box((0.10, 0.026, 0.13), bevel=0.006, segs=1, loc=(xf, sy * 0.075, 0.155), mat='metal_dark'))
        S.append(box((0.10, 0.026, 0.12), bevel=0.006, segs=1, loc=(rp + 0.02, sy * 0.075, zt - 0.09), mat='metal_dark'))
    S.append(cable((0.80, 0.09, zd - 0.40), (rp - 0.02, 0.07, zt - 0.08), sag=0.10, r=0.013, n=7, segs=6))
    S.append(cable((0.80, -0.07, zd - 0.36), (rp + 0.05, -0.09, zt - 0.08), sag=0.13, r=0.010, n=7, segs=6, mat='copper'))
    if mk == 3:                                             # armoured shroud over the ram
        S.append(place([armor_plate(cut_rect_points(0.20, 0.30, 0.04), 0.026, 0.009, segs=1, mat='hull_primary'), inlay(0.18, 0.05, k=0.018, spin=90, loc=(0, 0, 0.024))],
                       axis=(1, 0, 0.17), loc=(xf + 0.015, 0, 0.36)))
        S.append(box((0.06, 0.09, 0.08), bevel=0.006, segs=1, loc=(xf - 0.012, 0, 0.36), mat='metal_dark'))
    return S


def build_mast(mk, c):
    """Approach-light mast between two pads (along +X)."""
    zd = c['zd']
    xm = c['xm']                                            # lamp radius: clear of the ducts of parked drones
    b, t = (0.86, 0, zd - 0.06), (xm, 0, zd + 0.40)
    S = [box((0.14, 0.17, 0.13), bevel=0.012, segs=1, loc=(0.90, 0, zd - 0.065), mat='metal_dark'),
         sweep(cut_rect_points(0.060, 0.050, 0.012), [b, (xm - 0.13, 0, zd + 0.02), t], fillet=0.10, fillet_segs=4, mat='hull_secondary'),
         cylinder(0.030, 0.20, segs=12, bevel=0.004, bevel_segs=1, axis=(0, 1, 0), loc=(0.90, 0, zd - 0.03), mat='metal_bare')]
    d = (0.95, 0, 0.32)
    H = [rounded_box((0.30, 0.105, 0.075), 0.03, segs=3, bevel=0.010, bevel_segs=1, mat='hull_primary'),
         rounded_box((0.255, 0.066, 0.02), 0.02, segs=2, loc=(0, 0, 0.034), mat='carbon'),
         cylinder(0.022, 0.012, segs=10, loc=(-0.08, 0, 0.046), mat='emissive_primary'), cylinder(0.022, 0.012, segs=10, loc=(0, 0, 0.046), mat='emissive_primary'),
         cylinder(0.022, 0.012, segs=10, loc=(0.08, 0, 0.046), mat='emissive_primary')]
    S.append(place(H, axis=(-0.55, 0, 0.83), spin=90, loc=(xm + 0.005, 0, zd + 0.43)))           # lamps look back over the deck
    S.append(beacon(0.026, loc=(xm + 0.020, 0, zd + 0.475)))
    return S


def build_cells(mk, c):
    """Battery swap rack on the foundation (along +X)."""
    n = 2 if mk == 1 else 3
    w = 0.17 * n + 0.05
    S = [box((0.30, w, 0.05), bevel=0.008, segs=1, loc=(1.06, 0, 0.150), mat='metal_dark')]
    for i in range(n):
        y = (i - (n - 1) / 2) * 0.17
        P = [tapered_box((0.21, 0.135, 0.30), top=(0.82, 0.94), bevel=0.012, segs=1, loc=(1.06, y, 0.315), mat='hull_primary'),
             box((0.14, 0.095, 0.035), bevel=0.006, segs=1, loc=(1.06, y, 0.475), mat='metal_dark'),
             armor_plate(rect_points(0.075, 0.155), 0.007, 0.0, axis=(1, 0, 0.063), loc=(1.153, y, 0.315), mat='carbon'),
             pipe([(1.03, y - 0.032, 0.485), (1.03, y - 0.032, 0.522), (1.03, y + 0.032, 0.522), (1.03, y + 0.032, 0.485)], 0.007, segs=5, mat='metal_bare')]
        for k in range(3):
            P.append(box((0.008, 0.050, 0.026), loc=(1.160 - 0.0028 * k, y, 0.272 + 0.043 * k), mat='emissive_primary'))
        S += P
    for sy in (-1, 1):
        S.append(box((0.27, 0.022, 0.13), bevel=0.005, segs=1, loc=(1.06, sy * w / 2, 0.21), mat='metal_dark'))
    S.append(pipe([(0.97, 0.05, 0.47), (0.90, 0.05, 0.53), (0.80, 0.04, 0.50), (0.72, 0.02, 0.42)], 0.018, segs=8, curve=True, samples=4, mat='rubber'))
    return S


def build_tower(mk, c):
    """Control tower at the back of the deck."""
    zc, wc, th, zd = c['zc'], c['cab'], c['th'], c['zd']
    yc = 1.20
    S = []
    # ---- foot and column
    S.append(box((0.66, 0.62, 0.13), bevel=0.014, loc=(0, yc, 0.065), mat='metal_dark'))
    S.append(box((0.565, 0.525, 0.055), bevel=0.006, segs=1, loc=(0, yc, 0.150), mat='hazard'))
    S.append(bolts([(sx * 0.285, yc + sy * 0.26, 0.129) for sx in (-1, 1) for sy in (-1, 1)], r=0.018))
    H = zc - 0.10
    core = tapered_box((0.50, 0.46, H), top=(0.70, 0.72), loc=(0, yc, 0.11 + H / 2), mat='hull_secondary')
    pl = face_plates(core, inset=0.026, thickness=th, chamfer=0.010, cut=0.04, select=lambda cn, n, a: abs(n.z) < 0.5)
    zs = [lerp(0.20, zc, f) for f in ((0.40, 0.74) if mk == 1 else (0.34, 0.60, 0.82))]
    for z in zs:                                            # horizontal panel breaks on all four sides
        hw = 0.30
        for n in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)):
            t = (-n[1], n[0], 0)
            k = lerp(1.0, 0.71, (z - 0.11) / H)
            d = (0.25 if n[0] else 0.23) * k + th
            a = (n[0] * d - t[0] * hw, yc + n[1] * d - t[1] * hw, z)
            b = (n[0] * d + t[0] * hw, yc + n[1] * d + t[1] * hw, z)
            panel_lines(pl, [[a, b]], normal=n, width=0.012, depth=0.012)
    S.append(pl)
    bevel_edges(core, 0.014, 2)
    S.append(core)
    fy = lambda z: yc - 0.23 * lerp(1.0, 0.72, (z - 0.11) / H) - th                 # noqa: E731  front face
    sl = (0, -1, 0.045)
    zq = (zd + zc) / 2 + 0.05
    S.append(place([armor_plate(slit(zc - zd - 0.26, 0.085, k=0.03), 0.010, 0.003, segs=1, mat='metal_dark'),
                    armor_plate(slit(zc - zd - 0.30, 0.045, k=0.02), 0.014, 0.003, segs=1, mat='emissive_primary')], spin=90, axis=sl, loc=(0, fy(zq) + 0.004, zq)))
    for sx in (-1, 1):                                      # side conduits + rear ladder
        x = lambda z: sx * (0.25 * lerp(1.0, 0.70, (z - 0.11) / H) + th + 0.014)    # noqa: E731
        S.append(pipe([(x(0.2), yc + 0.05, 0.2), (x(zc - 0.12), yc + 0.05, zc - 0.12), (sx * 0.16, yc + 0.05, zc + 0.0)], 0.018, segs=8, fillet=0.05, fillet_segs=3, mat='copper'))
        S.append(pipe([(x(0.2), yc - 0.01, 0.2), (x(zc - 0.12), yc - 0.01, zc - 0.12), (sx * 0.16, yc - 0.01, zc + 0.0)], 0.013, segs=6, fillet=0.05, fillet_segs=3, mat='rubber'))
        for z in zs:
            S.append(box((0.050, 0.13, 0.030), bevel=0.005, segs=1, loc=(x(z) - sx * 0.010, yc + 0.02, z), mat='metal_dark'))
        zi = lerp(0.20, zc, 0.20)                           # louvre low on the flank, signature inlay high up
        S.append(vent((0.20, 0.17), slats=4, depth=0.022, frame=0.012, axis=(sx, 0, 0.07), loc=(x(zi) - sx * 0.018, yc + 0.135 if mk == 1 else yc + 0.115, zi)))
        zi = (zs[-1] + zc) / 2 - 0.03
        S.append(inlay(0.20, 0.060, k=0.02, axis=(sx, 0, 0.07), spin=90, loc=(x(zi) - sx * 0.016, yc - 0.095, zi)))
    ry = lambda z: yc + 0.23 * lerp(1.0, 0.72, (z - 0.11) / H) + th + 0.045         # noqa: E731
    L = [strut((sx * 0.085, ry(0.2), 0.2), (sx * 0.085, ry(zc), zc + 0.02), 0.009, 6, 'metal_bare') for sx in (-1, 1)]
    nr = int((zc - 0.3) / 0.13)
    L += [strut((-0.085, ry(0.3 + 0.13 * i), 0.3 + 0.13 * i), (0.085, ry(0.3 + 0.13 * i), 0.3 + 0.13 * i), 0.007, 5, 'metal_bare') for i in range(nr)]
    S += L
    # ---- cab: skirt, light line, slanted windows with mullions, roof
    ys = yc - 0.05
    dc = wc * 0.86

    def ring(k, z, cut_=0.24):
        return [(x, y + ys, z) for x, y in cut_rect_points(wc * k, dc * k, wc * k * cut_)]
    hw_ = 0.20 + 0.02 * mk
    z1, z2 = zc + 0.17, zc + 0.17 + hw_
    sk = loft([ring(0.62, zc - 0.05), ring(0.84, zc + 0.045), ring(0.88, z1)], mat='hull_secondary', smooth=30)
    S.append(face_plates(sk, inset=0.016, thickness=0.020, chamfer=0.007, cut=0.0, min_area=0.004, segs=1, select=lambda cn, n, a: abs(n.z) < 0.35))
    bevel_edges(sk, 0.010, 1)
    S.append(sk)
    S.append(loft([ring(0.915, z1 - 0.012), ring(0.945, z1 - 0.004), ring(0.945, z1 + 0.020), ring(0.90, z1 + 0.024)], mat='hull_accent', smooth=30))
    S.append(loft([ring(0.85, z1), ring(0.985, z2)], mat='glass_dark', smooth=30))
    a, b = ring(0.862, z1), ring(0.998, z2)
    m = len(a)
    for i in range(m):
        S.append(strut(a[i], b[i], 0.014, 6))
        j = (i + 1) % m
        if math.dist(a[i], a[j]) > wc * 0.4:                # mullion in the long panes
            S.append(strut([(p + q) / 2 for p, q in zip(a[i], a[j])], [(p + q) / 2 for p, q in zip(b[i], b[j])], 0.010, 6))
    # console glow seen through / on the lower window edge
    ci, co = ring(0.875, z1 + 0.026), ring(0.915, z1 + 0.026 + 0.034 * 1.6)
    glow = loft([ci, [(lerp(p[0], q[0], 0.62) * 1.004, ys + (lerp(p[1], q[1], 0.62) - ys) * 1.004, lerp(p[2], q[2], 0.62)) for p, q in zip(ci, co)]], cap=False, mat='emissive_primary')
    S.append(glow)
    rf = loft([ring(1.03, z2 - 0.006), ring(1.09, z2 + 0.016), ring(1.09, z2 + 0.050), ring(0.86, z2 + 0.105)], mat='hull_primary', smooth=30)
    bevel_edges(rf, 0.008, 1)
    S.append(rf)
    zr = z2 + 0.105
    S.append(loft([ring(0.72, zr - 0.004), ring(0.70, zr + 0.022)], mat='hull_secondary', smooth=30))
    S.append(inlay(wc * 0.50, 0.075, k=0.03, loc=(0, ys - dc * 0.20, zr + 0.020)))
    S.append(heat_sink((0.17, 0.13, 0.045), fins=6, loc=(-wc * 0.20, ys + dc * 0.12, zr + 0.018)))
    # ---- roof gear
    S.append(whip(0.44 + 0.08 * mk, loc=(wc * 0.24, ys + dc * 0.22, zr + 0.02)))
    if mk >= 2:
        S.append(whip(0.30 + 0.05 * mk, loc=(wc * 0.30, ys + dc * 0.02, zr + 0.02)))
    S.append(beacon(0.030, loc=(-wc * 0.30, ys + dc * 0.28, zr + 0.020)))
    for sx in ((-1, 1) if mk >= 2 else (1,)):               # floodlights under the eaves, aimed at the deck
        p = (sx * wc * 0.27, ys - dc * 0.56, z2 + 0.030)
        S.append(box((0.03, 0.08, 0.03), bevel=0.004, segs=1, loc=p, mat='metal_dark'))
        q = (p[0], p[1] - 0.055, p[2] - 0.005)
        S.append(lathe([(0, -0.055), (0.030, -0.050, 0.006), (0.046, -0.005, 0.004), (0.050, 0.030, 0.004), (0.042, 0.030), (0.038, 0.012), (0, 0.012)], 14, fillet_segs=1, axis=(0, -0.72, -0.70), loc=q, mat='metal_dark'))
        S.append(cylinder(0.037, 0.006, segs=14, axis=(0, -0.72, -0.70), loc=off(q, (0, -0.72, -0.70), 0.017), mat='emissive_primary'))
    info = dict(radar=(0, ys + dc * 0.12, zr + 0.02))
    if mk >= 2:
        S.append(lathe([(0.062, zr), (0.062, zr + 0.035, 0.006), (0.034, zr + 0.055), (0.034, zr + 0.095)], 16, fillet_segs=1, loc=(0, ys + dc * 0.12, 0), mat='metal_dark'))
        info['radar'] = (0, ys + dc * 0.12, zr + 0.095)
        # gallery round the cab
    if mk == 3:
        for sx in (-1, 1):                                  # sensor pods on stub wings
            z = zc + 0.05
            S.append(box((0.16, 0.10, 0.05), bevel=0.008, segs=1, loc=(sx * (wc * 0.42 + 0.05), ys + 0.02, z), mat='metal_dark'))
            S.append(rounded_box((0.13, 0.34, 0.15), 0.035, segs=3, bevel=0.012, bevel_segs=1, loc=(sx * (wc * 0.42 + 0.16), ys + 0.0, z), mat='hull_primary'))
            S.append(inlay(0.20, 0.05, k=0.018, spin=90, loc=(sx * (wc * 0.42 + 0.16), ys + 0.02, z + 0.073)))
            S.append(lens_stack(0.045, 0.07, rings=1, segs=14, axis=(0, -1, -0.25), loc=(sx * (wc * 0.42 + 0.16), ys - 0.165, z)))
        for sx in (-1, 1):                                  # raking braces
            S.append(ram((sx * 0.43, yc + 0.06, 0.16), (sx * 0.205, yc + 0.06, 1.12), r=0.034, segs=10))
            S.append(box((0.12, 0.14, 0.10), bevel=0.010, segs=1, loc=(sx * 0.43, yc + 0.06, 0.10), mat='metal_dark'))
    # bridge from the column to the hub deck
    S.append(box((0.38, 0.32, 0.07), bevel=0.010, segs=1, loc=(0, 0.93, zd - 0.045), mat='metal_dark'))
    S.append(armor_plate(rect_points(0.32, 0.22), 0.012, 0.004, segs=1, loc=(0, 0.955, zd - 0.012), mat='hull_primary'))
    for sx in (-1, 1):
        S.append(handle((sx * 0.175, 0.83, zd - 0.01), (sx * 0.175, 1.02, zd - 0.01), standoff=0.17, r=0.009, segs=6))
        S.append(extrude_polygon([(0.70, zd - 0.32), (0.74, zd - 0.32), (1.03, zd - 0.12), (1.03, zd - 0.07), (0.70, zd - 0.07)], 0.03, plane='YZ', center=True, bevel=0.006, segs=1, loc=(sx * 0.13, 0, 0), mat='hull_secondary'))
    return S, info


def build_radar(mk):
    """Search radar: a bar (Mk II) or a curved reflector (Mk III); origin = spin pivot, faces -Y."""
    S = [cylinder(0.030, 0.05, segs=12, loc=(0, 0, 0.02), mat='metal_bare')]
    if mk == 2:
        S += [extrude_polygon([(-0.04, 0), (0.04, 0), (0.028, 0.085), (-0.028, 0.085)], 0.46, plane='YZ', bevel=0.008, segs=1, center=True, loc=(0, 0, 0.045), mat='hull_primary'),
              box((0.40, 0.012, 0.045), loc=(0, -0.036, 0.087), rot=(-8, 0, 0), mat='glass_dark'),
              box((0.10, 0.09, 0.02), bevel=0.004, segs=1, loc=(0, 0, 0.133), mat='hull_accent')]
    else:
        R = 0.42
        o = lathe([(R, -0.11), (R + 0.018, -0.115, 0.004), (R + 0.018, 0.115, 0.004), (R, 0.11), (R - 0.022, 0.0)], 12, closed=True, arc=(90 - 42, 90 + 42), smooth=40, mat='hull_primary')
        S.append(xform(o, loc=(0, -0.30, 0.185)))
        for a in (56, 90, 124):
            S.append(xform(box((0.012, 0.022, 0.21), loc=(R + 0.026, 0, 0.0), rot=(0, 0, 90), mat='metal_dark'), rot=(0, 0, a), loc=(0, -0.30, 0.185)))
        S.append(tube(R + 0.024, R + 0.010, 0.030, segs=12, arc=(90 - 42, 90 + 42), loc=(0, -0.30, 0.185), mat='hull_accent'))
        S.append(extrude_polygon([(0.14, 0.03), (0.14, 0.24), (0.10, 0.24), (0.02, 0.07), (-0.24, 0.10), (-0.26, 0.08), (-0.02, 0.03)], 0.035, plane='YZ', center=True, bevel=0.005, segs=1, mat='metal_dark'))
        S.append(box((0.10, 0.06, 0.06), bevel=0.008, segs=1, loc=(0, -0.25, 0.135), mat='metal_dark'))
        S.append(box((0.07, 0.008, 0.035), loc=(0, -0.218, 0.140), mat='glass_dark'))
    return S


def build(mk):
    c = CFG[mk]
    zd, rp = c['zd'], c['rp']
    zp = zd + 0.055                                         # pad surface
    r = root(f'tower_dronebay_mk{mk}')
    S = build_drum(mk, c) + build_hatch(mk, c)
    pads = place(build_pad(mk, c), loc=(rp, 0, zp))
    S.append(arrayed([pads] + build_support(mk, c), c['pads']))
    S.append(arrayed(build_mast(mk, c), c['masts']))
    S.append(arrayed(build_cells(mk, c), c['cells']))
    T, info = build_tower(mk, c)
    tower = join(T)
    tg = extract_material(tower, 'emissive_primary')
    base = join(S + [tower])
    glow = extract_material(base, 'emissive_primary')
    warn = extract_material(base, 'emissive_secondary')
    shaft = extract_faces(glow, lambda p, n, f: math.hypot(p.x, p.y) < 0.56 and p.z < zd - 0.02)
    part('base', base, parent=r)
    part('glow_pads', glow, parent=r, origin=(0, 0, zp))
    part('glow_shaft', shaft, parent=r, origin=(0, 0, 0.5))
    part('glow_tower', tg, parent=r, origin=(0, 1.15, c['zc']))
    part('glow_warn', warn, parent=r, origin=(0, 0, zp))
    for i in range(N_BLADES):
        a = 360 / N_BLADES * i
        o = xform(iris_blade('hull_secondary' if i % 2 else 'hull_primary'), rot=(0, 0, a), loc=(0, 0, zd - 0.006))
        part(f'anim_iris{i + 1}', o, parent=r, origin=polar(R_IRIS, a, zd - 0.006), props={'motion': 'hinge', 'axis': 'Z', 'angle': 60.0})
    part('anim_lift', build_lift(c), parent=r, origin=(0, 0, 0.335), props={'motion': 'slide', 'axis': 'Z', 'dist': round(zd - 0.10 - 0.335, 3)})
    if mk >= 2:
        q = info['radar']
        e = empty('spin_radar', q, parent=r, props={'axis': 'Z', 'speed': 1.6})
        part('radar_body', [xform(o, loc=q) for o in build_radar(mk)], parent=e, origin=q)
    for i, a in enumerate(c['pads']):
        empty(f'fx_pad{i}', polar(rp, a, zp), parent=r)
    empty('fx_main', (0, 0, zd + 0.10), parent=r)
    empty('fx_vent', polar(0.90, 45, 0.40), parent=r)
    return r


# =============================================================================================
# preview dressing
# =============================================================================================

def park_drones(model, mk):
    """Render-only: Warden drones on the pads (not parented to the model, so neither exported nor counted)."""
    import drone_warden
    c = CFG[mk]
    src = drone_warden.build()
    parts = [(o, world_matrix(o)) for o in meshes_of(src)]
    from mathutils import Matrix
    for a in c['pads']:
        x, y, z = polar(c['rp'], a, c['zd'] + 0.055 + 0.30)
        M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(a + 90), 4, 'Z')
        for o, w in parts:
            i = bpy.data.objects.new(f'_park_{o.name}', o.data)
            bpy.context.scene.collection.objects.link(i)
            i.matrix_world = M @ w
    for o in descendants(src):
        bpy.data.objects.remove(o)


_sheet = _pipeline.render_contact_sheet


def dressed_sheet(model, name=None, **kw):
    park_drones(model, int(model.name[-1]))
    if os.environ.get('BAY_OPEN'):
        for o in descendants(model):
            if o.name.startswith('anim_iris'):
                o.rotation_euler = (0, 0, math.radians(60))
            elif o.name == 'anim_lift':
                o.location.z += o['dist']
    return _sheet(model, name, **kw)


if __name__ == '__main__':
    _pipeline.render_contact_sheet = dressed_sheet
    tame_bake([('base', 'hull_accent', 0.0, 0.35, 1.0), ('anim_iris', None, 0.78, 0.35, 0.2)])
    for mk in (1, 2, 3):
        name = f'tower_dronebay_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0x35c266, 0x6dfc9a)                       # Drone Bay green (preview tint only)
        finish(build(mk), name, kind='tower', views=('hero', 'side', 'top', dict(VIEWS['detail'], yaw=0, pitch=50, focus=(0, -0.05, CFG[mk]['zd']), zoom=2.0)))
