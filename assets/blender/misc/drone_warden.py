"""Warden drone (Drone Bay)  ->  public/models/drone_warden.glb

A 1.2 m quad-fan utility drone: armoured fuselage with a single sensor eye, four ducted fans on stub arms,
two light energy emitters under the nose and a belly winch with a three-finger grapple for towing cores.

    .tools/blender/blender -b --python assets/blender/misc/drone_warden.py

    drone_warden                 origin = centre of mass; the landing skids touch z = -0.30 (the engine docks it 0.30 above fx_pad*)
    |- body                      fuselage, arms, ducts, skids, winch
    |- glow_eye, glow_ducts      sensor iris + tail lights, light rings in the ducts
    |- spin_FL / FR / BL / BR    empties {axis: Z, speed}; the rotor_* mesh hangs below each
    |- tow_anchor                grapple centre, underneath
    `- muzzle1, muzzle2, fx_main emitter tips, belly centre
"""
import functools
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'towers'))
from _towers_e_kit import *  # noqa: E402,F401,F403
import lib.pipeline as _pipeline  # noqa: E402

FANS = {'FL': (0.365, -0.335), 'FR': (-0.365, -0.335), 'BL': (0.365, 0.335), 'BR': (-0.365, 0.335)}   # faces -Y, so its left is +X
R_OUT, R_IN = 0.232, 0.190
FAN_Z = 0.035
DROP = 0.045                     # everything is lowered by this at the end, which keeps the legs short


def fuselage():
    S = []
    side = [(-0.43, -0.035), (-0.40, 0.045), (-0.17, 0.135), (0.14, 0.150), (0.36, 0.095), (0.41, 0.0), (0.30, -0.095), (-0.22, -0.105), (-0.37, -0.085)]
    core = extrude_polygon(side, 0.5, plane='YZ')
    intersect(core, extrude_polygon([(-0.080, -0.45), (0.080, -0.45), (0.165, -0.20), (0.165, 0.16), (0.095, 0.43), (-0.095, 0.43), (-0.165, 0.16), (-0.165, -0.20)],
                                    0.6, center=True))
    intersect(core, extrude_polygon([(-0.13, -0.2), (0.13, -0.2), (0.17, -0.04), (0.17, 0.03), (0.085, 0.165), (-0.085, 0.165), (-0.17, 0.03), (-0.17, -0.04)],
                                    1.2, plane='XZ'))
    assign(core, 'hull_secondary')
    pl = face_plates(core, inset=0.009, thickness=0.013, chamfer=0.005, cut=0.014, min_area=0.004, segs=1,
                     select=lambda c, n, a: n.z > -0.3 and n.y > -0.75 and n.y < 0.8)
    # accent paint on the shoulder facets
    assign_faces(pl, 'hull_accent', lambda c, n, f: 0.35 < abs(n.x) < 0.95 and n.z > 0.2 and c.y > 0.17)
    S.append(pl)
    bevel_edges(core, 0.006, 1)
    S.append(core)
    # spine: accent inlay, heat sink, service bolts, stub antennas
    S.append(inlay(0.24, 0.066, k=0.02, axis=(0, -0.05, 1), spin=90, loc=(0, -0.045, 0.158)))
    S.append(heat_sink((0.115, 0.13, 0.030), fins=6, axis=(0, 0.24, 0.97), loc=(0, 0.235, 0.136)))
    S.append(bolts([(sx * 0.058, y, 0.153 + 0.05 * (y + 0.0)) for sx in (-1, 1) for y in (-0.15, 0.10)], r=0.0065))
    for sx in (-1, 1):
        S.append(antenna(0.16, r=0.003, base=0.010, loc=(sx * 0.05, 0.345, 0.10), rot=(-22, 0, 0)))
    # nose: gimballed sensor ball in a dark collar
    S.append(lathe([(0, -0.03), (0.088, -0.03), (0.092, 0.012, 0.006), (0.078, 0.03, 0.004), (0.070, 0.022), (0, 0.022)], 24, fillet_segs=1, axis=(0, -1, -0.12), loc=(0, -0.402, 0.0),
                   mat='metal_dark'))
    S.append(sphere(0.064, 20, 10, loc=(0, -0.418, -0.002), mat='glass_dark'))
    S.append(lathe([(0.030, 0.052), (0.040, 0.052), (0.040, 0.060, 0.002), (0.030, 0.064)], 24, closed=True, axis=(0, -1, -0.12), loc=(0, -0.418, -0.002), mat='emissive_primary'))
    S.append(extrude_polygon([(-0.082, 0), (0.082, 0), (0.055, 0.03), (-0.055, 0.03)], 0.07, bevel=0.004, segs=1, axis=(0, -1, 0.35), loc=(0, -0.375, 0.062), mat='hull_primary'))
    # tail: battery block with slots and a light bar
    S.append(tapered_box((0.15, 0.10, 0.085), top=(0.9, 0.8), bevel=0.008, segs=1, loc=(0, 0.395, 0.018), mat='metal_dark'))
    S.append(strip_light(0.11, 0.026, 0.010, axis=(0, 1, 0), loc=(0, 0.443, 0.022)))
    for sx in (-1, 1):                                      # flank intakes + formation light
        S.append(vent((0.13, 0.052), slats=3, depth=0.012, frame=0.007, axis=(sx, 0, 0), loc=(sx * 0.176, -0.02, -0.004)))
        # light energy emitters slung under the nose
        S.append(box((0.034, 0.11, 0.040), bevel=0.005, segs=1, loc=(sx * 0.098, -0.21, -0.118), mat='metal_dark'))
        S.append(lathe([(0, 0), (0.021, 0, 0.003), (0.021, 0.10, 0.003), (0.013, 0.105), (0.013, 0.19), (0.018, 0.195, 0.002), (0.018, 0.225, 0.002), (0.008, 0.225), (0.008, 0.20), (0, 0.20)],
                       12, fillet_segs=1, axis=(0, -1, 0), loc=(sx * 0.098, -0.18, -0.142), mat='metal_heat'))
        S.append(tube(0.0195, 0.012, 0.012, segs=12, axis=(0, -1, 0), loc=(sx * 0.098, -0.345, -0.142), mat='emissive_primary'))
    return S


def winch():
    """Belly winch and folded grapple (the engine's tow beam starts at its centre)."""
    S = [box((0.17, 0.20, 0.035), bevel=0.006, segs=1, loc=(0, 0.02, -0.112), mat='metal_dark')]
    S.append(cylinder(0.045, 0.10, segs=16, axis=(1, 0, 0), loc=(0, 0.02, -0.150), mat='copper'))
    for sx in (-1, 1):
        S.append(cylinder(0.060, 0.014, segs=18, bevel=0.003, bevel_segs=1, axis=(1, 0, 0), loc=(sx * 0.056, 0.02, -0.150), mat='metal_bare'))
        S.append(box((0.012, 0.055, 0.075), bevel=0.003, segs=1, loc=(sx * 0.072, 0.02, -0.140), mat='metal_dark'))
    g = [cylinder(0.014, 0.04, segs=8, loc=(0, 0, -0.200), mat='rubber')]
    g.append(lathe([(0, -0.262), (0.022, -0.262), (0.040, -0.246, 0.004), (0.040, -0.222, 0.004), (0.020, -0.212), (0, -0.212)], 14, fillet_segs=1, mat='hull_accent'))
    g.append(lathe([(0.018, -0.2615), (0.012, -0.268), (0, -0.270)], 12, cap=False, smooth=80, mat='emissive_primary'))
    f = extrude_polygon([(0.030, -0.250), (0.070, -0.236), (0.094, -0.250), (0.086, -0.284), (0.070, -0.290), (0.073, -0.258), (0.064, -0.252), (0.034, -0.262)], 0.020, plane='XZ', bevel=0.003,
                        segs=1, mat='metal_bare')
    radial_array(f, 3, start=90)
    S.append(place(g + [f], loc=(0, 0.02, 0.040)))
    return S


def nacelle(x, y):
    """One ducted fan with arm and skid leg (built for +X, front or back by the sign of y)."""
    sy = 1 if y > 0 else -1
    C = (x, y, FAN_Z)
    S = []
    # shroud: aerofoil ring, dark liner, armour arcs with accent on the outside
    S.append(lathe([(R_IN, 0.058, 0.010), (R_OUT - 0.012, 0.058, 0.014), (R_OUT, 0.030, 0.008), (R_OUT - 0.008, -0.052, 0.006), (R_IN + 0.006, -0.062, 0.006), (R_IN, -0.030)],
                   32, closed=True, fillet_segs=2, loc=C, mat='metal_dark'))
    out = math.degrees(math.atan2(y, x))                    # outward direction
    for a0, a1, m in ((out - 96, out - 34, 'hull_primary'), (out - 28, out + 28, 'hull_accent'), (out + 34, out + 96, 'hull_primary')):
        o = lathe([(R_IN + 0.012, 0.056), (R_OUT - 0.012, 0.067, 0.006), (R_OUT + 0.007, 0.036, 0.006), (R_OUT + 0.001, -0.036, 0.003), (R_OUT - 0.012, -0.036), (R_OUT - 0.010, 0.030), (R_IN + 0.02, 0.048)],
                  10, closed=True, arc=(a0, a1), fillet_segs=1, mat=m)
        bevel_edges(o, 0.003, 1, 60.0)
        S.append(xform(o, loc=C))
    S.append(tube(R_IN + 0.002, R_IN - 0.0055, 0.013, segs=32, loc=(x, y, FAN_Z + 0.036), mat='emissive_primary'))     # light ring, seen from above
    S.append(tube(R_IN + 0.002, R_IN - 0.005, 0.010, segs=32, loc=(x, y, FAN_Z - 0.022), mat='emissive_primary'))
    # stator: motor pod on three vanes below the rotor
    S.append(lathe([(0, -0.082), (0.020, -0.078, 0.004), (0.040, -0.050, 0.006), (0.040, -0.012, 0.004), (0, -0.012)], 16, fillet_segs=1, loc=C, mat='metal_dark'))
    for k in range(3):
        v = box((R_IN - 0.030, 0.010, 0.034), bevel=0.003, segs=1, loc=((R_IN + 0.034) / 2, 0, -0.036), mat='metal_bare')
        S.append(xform(xform(v, rot=(0, 0, out + 60 + 120 * k)), loc=C))
    # arm
    ax, ay = 0.150, sy * 0.165
    d = math.hypot(x - ax, y - ay)
    hx, hy = (x - ax) / d, (y - ay) / d
    L = d - R_IN - 0.012
    arm = tapered_box((0.115, 0.070, L + 0.06), top=(0.74, 0.70), bevel=0.008, segs=1, loc=(0, 0, (L + 0.06) / 2), mat='hull_secondary')
    arm = join([arm, armor_plate(cut_rect_points(0.066, L * 0.72, 0.012), 0.010, 0.004, segs=1, axis=(0, 1, 0.12), spin=0, loc=(0, 0.031, L * 0.56), mat='hull_primary')])
    M_ang = math.degrees(math.atan2(hy, hx))
    xform(arm, rot=(90, 0, 90))                             # +Z -> +X, +Y -> +Z
    xform(arm, rot=(0, 0, M_ang), loc=(ax - hx * 0.05, ay - hy * 0.05, FAN_Z - 0.012))
    S.append(arm)
    S.append(pipe([(ax, ay, FAN_Z - 0.055), (ax + hx * L * 0.6, ay + hy * L * 0.6, FAN_Z - 0.066), (x - hx * R_IN, y - hy * R_IN, FAN_Z - 0.050)], 0.009, segs=6, curve=True, samples=3, mat='rubber'))
    # skid leg: faired oleo strut raked outwards from the arm root, shock sleeve, rubber shoe (stance fits the bay's pad)
    G = -0.30 + DROP                                        # the pad, before the final shift
    r0, r1 = 0.275, 0.365                                   # hip / foot distance from the drone's axis
    zt, zb = FAN_Z - 0.030, G + 0.030
    rk = lambda z: r0 + (r1 - r0) * (zt - z) / (zt - zb)     # noqa: E731
    ln = math.hypot(r1 - r0, zt - zb)
    ax_ = (-(r1 - r0) / ln, 0, (zt - zb) / ln)
    leg = [tapered_box((0.036, 0.074, 0.115), top=(1.25, 1.45), bevel=0.007, segs=1, axis=ax_, loc=(rk(zt - 0.055), 0, zt - 0.055), mat='hull_secondary'),
           armor_plate(cut_rect_points(0.056, 0.080, 0.012), 0.009, 0.004, segs=1, axis=(ax_[2], 0, -ax_[0]), loc=(rk(zt - 0.062) + 0.019, 0, zt - 0.062), mat='hull_primary'),
           cylinder(0.0145, between=((rk(zt - 0.09), 0, zt - 0.09), (r1, 0, zb - 0.010)), segs=10, mat='metal_bare'),
           lathe([(0.0145, 0.030), (0.021, 0.028), (0.021, 0.0), (0.0145, -0.004)], 10, cap=False, axis=ax_, loc=(rk(zb), 0, zb), mat='metal_dark'),
           rounded_box((0.046, 0.135, 0.022), 0.020, segs=3, bevel=0.005, bevel_segs=1, loc=(r1, 0, G + 0.011), mat='rubber'),
           box((0.020, 0.10, 0.012), bevel=0.003, segs=1, loc=(r1, 0, G + 0.026), mat='hull_accent')]
    S.append(place(leg, rot=(0, 0, out)))
    return S


def rotor(cw):
    """Five swept, twisted blades + spinner around the origin."""
    P = [lathe([(0, -0.014), (0.036, -0.014), (0.038, 0.004, 0.004), (0.026, 0.024, 0.006), (0, 0.030)], 16, fillet_segs=2, mat='hull_accent')]
    s = 1 if cw else -1
    rings = []
    for i in range(5):
        t = i / 4
        r = lerp(0.028, R_IN - 0.010, t)
        ch = lerp(0.034, 0.056, math.sin(math.pi * min(1, t * 0.9 + 0.1)) ** 0.8)
        an = math.radians(lerp(38, 16, t)) * s
        sw = s * 0.030 * t * t
        ring = []
        for u, v in ((-0.5, 0.0), (0.0, 0.0028), (0.5, 0.0), (0.0, -0.0028)):
            ring.append((r, sw + u * ch * math.cos(an) - v * math.sin(an), u * ch * math.sin(an) + v * math.cos(an)))
        rings.append(ring)
    b = loft(rings, mat='metal_bare', smooth=50)
    radial_array(b, 5)
    P.append(b)
    return join(P)


def build():
    r = root('drone_warden')
    S = fuselage() + winch()
    for x, y in FANS.values():
        S += nacelle(x, y)
    body = join(S)
    xform(body, loc=(0, 0, -DROP))
    glow = extract_material(body, 'emissive_primary')
    ducts = extract_faces(glow, lambda p, n, f: abs(p.x) > 0.16 and abs(p.y) > 0.12)
    part('body', body, parent=r, origin=(0, 0, 0))
    part('glow_eye', glow, parent=r, origin=(0, 0, 0))
    part('glow_ducts', ducts, parent=r, origin=(0, 0, 0))
    for k, (x, y) in FANS.items():
        cw = k in ('FL', 'BR')
        e = empty(f'spin_{k}', (x, y, FAN_Z - DROP + 0.004), parent=r, props={'axis': 'Z', 'speed': 38.0 if cw else -38.0}, size=.08)
        part(f'rotor_{k}', xform(rotor(cw), loc=(x, y, FAN_Z - DROP + 0.004)), parent=e, origin=(x, y, FAN_Z - DROP + 0.004))
    empty('tow_anchor', (0, 0.02, -0.29), parent=r, size=.06)
    empty('fx_main', (0, 0, -0.12), parent=r, size=.06)
    empty('muzzle1', (0.098, -0.41, -0.187), parent=r, size=.05)
    empty('muzzle2', (-0.098, -0.41, -0.187), parent=r, size=.05)
    return r


if __name__ == '__main__':
    # small parts: the default wear range would bleach the accents
    _pipeline.bake_vertex_colors = functools.partial(bake_vertex_colors, wear=(45.0, 150.0))
    reset_scene(seed=1)
    signature(0x35c266, 0x6dfc9a)
    finish(build(), 'drone_warden', kind='misc', ground=False,
           views=('hero', 'rear', 'top', dict(VIEWS['detail'], yaw=-22, pitch=16, focus=(0, -0.25, 0.0), zoom=1.8)))
