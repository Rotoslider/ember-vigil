"""Mortar tower, Mk I / II / III  ->  public/models/tower_mortar_mk{1,2,3}.glb

Siege mortar: one stubby wide-bore tube in an octagonal recoil cradle, hung between two armoured cheeks
on a turntable that rides on a low barbette.  A lift on the carriage hoists glowing plasma shells up to
the breech.  Mk II adds recuperator cylinders and a second accelerator coil, Mk III twin hoists, a rotary
magazine, a third coil, a clawed muzzle and four recuperators.  (The sim fires a single muzzle, so the marks grow
the bore instead of adding tubes.)

    .tools/blender/blender -b --python assets/blender/towers/mortar.py -- --only mk3

The tube is modelled HORIZONTAL as the contract asks (muzzle1 = -Y); the engine elevates it by 35-60 deg.  Only the
AO bake and the contact sheet are done with the tube raised to POSE degrees.

Node tree
    tower_mortar_mk<n>
    |- base, glow_ring, glow_warn
    `- yaw                       turntable, cheeks, glacis, hoist masts, racks   pivot (0, 0, YAW_Z)
       |- glow_carriage          stored shells, sight slit, status strips
       |- anim_hoist(1|2)        shell carrier {slide, Z}  -> glow_shell(1|2)
       |- spin_magazine          Mk III {axis Z}  -> glow_magazine
       |- fx_vent
       `- pitch                  cradle, breech, trunnion gears               pivot (0, TY, tz)
          |- glow_coils          accelerator rings
          |- barrel1             recoiling tube, muzzle, recoil rods (0.5 m of free travel)  -> glow_bore
          |- muzzle1, fx_main    at the mouth;  fx_eject at the breech
"""
import functools
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_c_kit import *  # noqa: E402,F401,F403
from _towers_c_kit import arc_armor, arc_strip, box  # noqa: E402
import lib.pipeline as _pipeline  # noqa: E402

CFG = {     # Rb tube radius, Ri bore, Rc cradle apothem, tip muzzle distance, back breech length
    1: dict(s=0.97, tz=1.50, Rb=0.260, Ri=0.185, Rc=0.365, tip=1.27, back=0.50, th=0.028, coils=1, rec=1, rack=2, hoists=1),
    2: dict(s=1.00, tz=1.57, Rb=0.300, Ri=0.215, Rc=0.415, tip=1.33, back=0.53, th=0.032, coils=2, rec=2, rack=3, hoists=1),
    3: dict(s=1.05, tz=1.66, Rb=0.350, Ri=0.255, Rc=0.475, tip=1.42, back=0.56, th=0.036, coils=3, rec=4, rack=0, hoists=2),
}
YAW_Z, DECK = 0.62, 0.72
TY = 0.35                                               # the trunnion sits behind the yaw axis
POSE = 50.0
SH_R, SH_H = 0.105, 0.46                                # stored shell


def circ(r, c=(0, 0), n=20):
    return [(c[0] + r * math.cos(2 * math.pi * i / n), c[1] + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def shell(loc=(0, 0, 0), r=SH_R, h=SH_H, segs=14):
    """Plasma round standing on z = 0: fused nose, glowing charge behind four staves, finned tail."""
    k = r / SH_R
    b = lathe([(0, 0), (r * 0.62, 0), (r * 0.62, h * 0.07), (r * 0.92, h * 0.12), (r * 0.92, h * 0.20), (r * 0.80, h * 0.215), (r * 0.86, h * 0.40), (r * 0.80, h * 0.62), (r * 0.92, h * 0.635),
               (r * 0.92, h * 0.70), (r * 0.60, h * 0.86), (r * 0.30, h * 0.93), (r * 0.30, h * 0.98), (0, h)], segs, mat='metal_dark')
    assign_faces(b, 'emissive_primary', lambda p, n, f: h * 0.212 < p.z < h * 0.622)
    assign_faces(b, 'hull_accent', lambda p, n, f: h * 0.70 < p.z < h * 0.86)
    st = [arc_strip(r * 0.86, r * 0.16, a - 17, a + 17, h * 0.44, z=h * 0.195, step=17, mat='hull_primary') for a in (45, 135, 225, 315)]
    return xform(join([b] + st), loc=loc)


# =============================================================================================
def build_base(mk, c):
    s, th = c['s'], c['th']
    S = [extrude_polygon(circle_points(1.52 * s, 16, start=11.25), 0.07, bevel=0.014, mat='metal_dark')]
    r0, r1, zt = 1.42 * s, 1.20 * s, 0.50               # barbette cone: foot radius, shoulder radius, shoulder height

    def rr(z):
        return lerp(r0, r1, (z - 0.07) / (zt - 0.07))
    S.append(lathe([(r0, 0.06), (r1, zt, 0.015), (1.10 * s, zt + 0.01), (1.095 * s, zt + 0.015), (1.095 * s, zt + 0.075), (1.10 * s, zt + 0.08), (1.13 * s, zt + 0.085), (1.13 * s, 0.61),
                    (0.90 * s, 0.61)], 56, cap=False, fillet_segs=2, mat='hull_secondary'))
    S.append(tube(1.105 * s, 1.06 * s, 0.045, segs=56, loc=(0, 0, zt + 0.045), mat='emissive_primary'))
    # eight sloped armour segments, with a different fitting on each axis
    z0, h = 0.105, 0.335
    n = (r1 - r0) / (zt - 0.07)
    nl = math.hypot(1, n)
    nr, nz = 1 / nl, -n / nl                            # surface normal (radial, z)
    for k in range(8):
        a = 45 * k + 22.5
        pl = arc_plate(rr(z0) - 0.004, th, a - 19.0, a + 19.0, h, z=z0, r_top=rr(z0 + h) - 0.004, bevel=0.010, segs=5, mat='hull_primary')
        zm = z0 + h * 0.46
        rm = (rr(zm) + th / nr) * math.cos(math.radians(3.8))
        nrm = (nr * math.cos(math.radians(a)), nr * math.sin(math.radians(a)), nz)
        if k in (1, 2, 5, 6):                           # cooling slots
            cut_slots(pl, polar(rm, a, zm), nrm, size=(0.028, 0.15), count=1, depth=0.03, mat='carbon', rounded=False)
            for q in (-3.4, 3.4):
                cut_slots(pl, polar(rm, a + q, zm), nrm, size=(0.028, 0.15), count=1, depth=0.03, mat='carbon', rounded=False)
        else:                                           # recessed signature panel
            S.append(armor_plate(cut_rect_points(0.42, 0.13, 0.03), 0.012, 0.004, segs=1, axis=nrm, loc=polar(rm - 0.002, a, zm), mat='hull_secondary'))
            S.append(armor_plate(cut_rect_points(0.38, 0.09, 0.022), 0.018, 0.004, segs=1, axis=nrm, loc=polar(rm - 0.002, a, zm), mat='hull_accent'))
        S.append(pl)
        S.append(join([bolts([polar(rr(z) + th / nr - 0.004, a + q, z)], r=0.014, normal=(nr * math.cos(math.radians(a + q)), nr * math.sin(math.radians(a + q)), nz)) for q in (-16, 16) for z in (0.15, 0.39)]))
    # ribs in the seams, amber markers on every other one
    for k in range(8):
        a = 45 * k
        rib = [extrude_polygon([(r0 - 0.03, 0.07), (r0 + 0.075, 0.07), (r0 + 0.075, 0.13), (r1 + 0.05, zt - 0.015), (r1 - 0.03, zt + 0.02)], 0.075, plane='XZ', bevel=0.010, segs=1, mat='metal_dark')]
        S.append(xform(join(rib), rot=(0, 0, a)))
    # four screw jacks on the diagonals: arm, screw, pad
    J = [extrude_polygon([(r0 - 0.10, 0.16), (r0 + 0.19 * s, 0.16), (r0 + 0.19 * s, 0.27), (r0 + 0.10 * s, 0.30), (r0 - 0.12, 0.44), (r0 - 0.16, 0.40)], 0.19, plane='XZ', bevel=0.012, segs=1, mat='hull_secondary'),
         armor_plate(rect_points(0.15, 0.13), 0.022, 0.007, segs=1, loc=(r0 + 0.02, 0, 0.352), axis=(0.55, 0, 0.84), mat='hull_accent'),
         lathe([(0, 0), (0.135, 0, 0.01), (0.135, 0.045, 0.01), (0.07, 0.085), (0.042, 0.085), (0.042, 0.33), (0.065, 0.335), (0.065, 0.37, 0.008), (0, 0.375)], 16, fillet_segs=1,
               loc=(r0 + 0.13 * s, 0, 0), mat='metal_bare')]
    assign_faces(J[-1], 'hazard', lambda p, nn, f: 0.04 < p.z < 0.084 and nn.z > 0.3)
    if mk >= 2:
        J.append(beacon(0.034, loc=(r0 - 0.045, 0, 0.405)))
    S.append(arrayed(J, (45, 135, 225, 315)))
    # supply hoses from the pad to the turntable (rear)
    for q in (-6, 6):
        S.append(hose([polar(r0 + 0.10, 90 + q, 0.05), polar(r0 + 0.10, 90 + q, 0.20), polar(r1 + 0.09, 90 + q, zt - 0.04), polar(r1 - 0.06, 90 + q * 0.8, zt + 0.03)], r=0.030, segs=6, pitch=0.06, samples=4))
    return S


# =============================================================================================
def build_hoist(mk, c, sx):
    """Shell lift beside the cheek: (static mast parts, carrier parts, carrier origin, travel)."""
    s, th, tz = c['s'], c['th'], c['tz']
    x, y = sx * (c['Rc'] + 0.43), 0.40
    top = tz + 0.40
    S = []
    S.append(box((0.36, 0.50, 0.05), bevel=0.010, loc=(x, y, DECK + 0.02), mat='metal_dark'))
    for sy in (-1, 1):                                  # channel rails with rack teeth
        yy = y + sy * 0.185
        S.append(extrude_polygon([(x - 0.055, yy - 0.028), (x + 0.055, yy - 0.028), (x + 0.055, yy + 0.028), (x - 0.055, yy + 0.028)], top - DECK, bevel=0.006, segs=1, loc=(0, 0, DECK), mat='hull_secondary'))
        S.append(box((0.024, 0.018, top - DECK - 0.12), loc=(x, yy - sy * 0.034, (top + DECK) / 2), mat='metal_bare'))
        S.append(armor_plate(rect_points(0.075, top - DECK - 0.22), 0.018, 0.006, segs=1, axis=(0, sy, 0), loc=(x, yy + sy * 0.026, (top + DECK) / 2 + 0.02), mat='hull_primary'))
        S.append(armor_plate(rect_points(0.077, 0.10), 0.022, 0.004, segs=1, axis=(0, sy, 0), loc=(x, yy + sy * 0.026, top - 0.20), mat='hazard'))
        S.append(bolts([(x + dx, y + sy * 0.225, DECK + 0.044) for dx in (-0.12, 0.12)], r=0.015))
    # head: beam, sheave, motor, tie back to the cheek
    S.append(box((0.17, 0.48, 0.10), bevel=0.014, loc=(x, y, top + 0.02), mat='metal_dark'))
    S.append(armor_plate(cut_rect_points(0.42, 0.13, 0.025), 0.022, 0.008, loc=(x, y, top + 0.066), spin=90, mat='hull_primary'))
    S.append(armor_plate(rect_points(0.16, 0.06), 0.026, 0.003, segs=1, loc=(x, y, top + 0.068), spin=90, mat='hull_accent'))
    S.append(cylinder(0.062, 0.11, segs=14, bevel=0.008, bevel_segs=1, axis=(1, 0, 0), loc=(x + sx * 0.10, y - 0.11, top + 0.01), mat='metal_bare'))
    S.append(cylinder(0.055, 0.16, segs=14, bevel=0.010, bevel_segs=1, axis=(0, 1, 0), loc=(x, y + 0.30, top + 0.015), mat='metal_dark'))
    S.append(box((0.16, 0.10, 0.06), bevel=0.008, loc=(x - sx * 0.14, y, tz + 0.12), mat='metal_dark'))
    for sy in (-1, 1):
        S.append(box((0.24, 0.045, 0.045), bevel=0.006, loc=(x - sx * 0.14, y + sy * 0.15, tz - 0.12), mat='metal_dark'))
    S.append(cylinder(0.008, top - DECK, segs=5, loc=(x + sx * 0.03, y + 0.14, (top + DECK) / 2), mat='metal_bare'))
    # carrier: tray, collar claws, side rollers
    z0 = DECK + 0.07
    P = [lathe([(0, z0), (0.12, z0), (0.135, z0 + 0.012, 0.004), (0.135, z0 + 0.055, 0.005), (0.10, z0 + 0.055), (0, z0 + 0.035)], 18, fillet_segs=1, loc=(x, y, 0), mat='metal_dark'),
         box((0.05, 0.34, 0.07), bevel=0.008, loc=(x - sx * 0.115, y, z0 + 0.25), mat='hull_accent')]
    for sy in (-1, 1):
        P.append(box((0.10, 0.035, 0.36), bevel=0.007, loc=(x - sx * 0.02, y + sy * 0.127, z0 + 0.19), mat='hull_accent'))
        for zz in (z0 + 0.07, z0 + 0.31):
            P.append(cylinder(0.026, 0.024, segs=10, axis=(1, 0, 0), loc=(x + sx * 0.032, y + sy * 0.150, zz), mat='metal_bare'))
    P.append(shell((x, y, z0 + 0.045)))
    return S, P, (x, y, z0), (tz - 0.08) - (z0 + SH_H * 0.5)


def build_carriage(mk, c):
    """Everything on the turntable that does not elevate."""
    s, th, tz, Rc = c['s'], c['th'], c['tz'], c['Rc']
    S = []
    R = 1.19 * s
    # ---- turntable
    S.append(lathe([(0.60, YAW_Z), (1.06 * s, YAW_Z), (R, YAW_Z + 0.012, 0.01), (R, DECK - 0.02, 0.014), (R - 0.05, DECK, 0.006), (0, DECK)], 56, fillet_segs=2, cap=False, mat='metal_dark'))
    rs = Rc + 0.27
    for a0, a1, m in ((222, 248, 'hull_primary'), (252, 288, 'hull_secondary'), (292, 318, 'hull_primary'), (-26, 26, 'hull_secondary'), (154, 206, 'hull_secondary')):
        ri = 0.93 if a0 > 200 else rs + 0.02
        S.append(annular(ri, R - 0.065, DECK - 0.004, DECK + 0.018, a0, a1, bevel=0.006, mat=m))
        if a0 > 200:
            am = (a0 + a1) / 2
            S.append(bolts([polar(R - 0.095, q, DECK + 0.017) for q in (a0 + 3, a1 - 3)], r=0.013))
            if m == 'hull_secondary':                   # no-step chevrons in front of the glacis
                S.append(annular(0.98, R - 0.10, DECK + 0.015, DECK + 0.021, a0 + 6, a1 - 6, bevel=0.001, mat='hazard'))
    S.append(arc_strip(R - 0.004, 0.012, 214, 326, 0.030, z=YAW_Z + 0.036, step=7, mat='hazard'))
    S.append(bolt_circle(R - 0.034, 24, r=0.013, loc=(0, 0, DECK - 0.004)))
    # ---- cheeks
    xi = Rc + 0.045                                     # inner face
    tk = 0.13
    top = tz + 0.23
    prof = [(-0.62, DECK - 0.01), (0.92, DECK - 0.01), (0.95, DECK + 0.16), (0.68, tz - 0.02), (0.52, top), (0.18, top), (0.02, tz + 0.06), (-0.36, DECK + 0.50), (-0.66, DECK + 0.26)]
    for sx in (-1, 1):
        x = sx * (xi + tk / 2)
        ck = extrude_polygon(prof, tk, plane='YZ', loc=(x, 0, 0), mat='hull_secondary')
        bevel_edges(ck, 0.014, 2)
        S.append(ck)
        xo = sx * (xi + tk)
        pr = inset_points(prof, 0.032)
        # main plate: hub cut-out, three slanted lightening slots
        slots = []
        for i in range(3):
            y0 = -0.30 + i * 0.17
            slots.append([(y0, DECK + 0.13), (y0 + 0.075, DECK + 0.13), (y0 + 0.155, DECK + 0.31), (y0 + 0.08, DECK + 0.31)])
        pl = extrude_polygon(pr, th, plane='YZ', holes=[circ(0.215, (TY, tz))] + slots, loc=(xo + sx * (th / 2 - 0.003), 0, 0), mat='hull_primary')
        bevel_edges(pl, 0.009, 1, 40.0, select=lambda m, d, e, xf=xo + sx * (th - 0.003): abs(m.x - xf) < 1e-4)
        S.append(pl)
        S.append(box((0.012, 0.56, 0.21), loc=(xo + sx * 0.002, -0.05, DECK + 0.22), mat='carbon'))
        # accent stripe parallel to the rising front edge, bolts
        S.append(extrude_polygon([(0.36, DECK + 0.10), (0.80, DECK + 0.10), (0.80, DECK + 0.17), (0.66, DECK + 0.36), (0.36, DECK + 0.36)], 0.012, plane='YZ', bevel=0.003, segs=1,
                                 loc=(xo + sx * (th + 0.001), 0, 0), mat='hull_accent'))
        S.append(bolts([(xo + sx * (th - 0.003), a, b) for a, b in ((-0.56, DECK + 0.08), (-0.58, DECK + 0.22), (-0.10, tz - 0.24), (0.86, DECK + 0.07), (0.26, top - 0.075), (0.46, top - 0.075), (0.62, tz - 0.12))],
                       r=0.016, normal=(sx, 0, 0)))
        e0, e1 = (-0.36, DECK + 0.50), (0.02, tz + 0.06)     # signature band along the rising front edge
        el = math.hypot(e1[0] - e0[0], e1[1] - e0[1])
        ed = ((e1[0] - e0[0]) / el, (e1[1] - e0[1]) / el)
        en = (ed[1], -ed[0])

        def ep(u, v):
            return (e0[0] + ed[0] * u + en[0] * v, e0[1] + ed[1] * u + en[1] * v)
        for u0, u1 in ((0.02, el * 0.40), (el * 0.40 + 0.03, el * 0.62), (el * 0.62 + 0.03, el * 0.76)):
            S.append(extrude_polygon([ep(u0, 0.060), ep(u0 + 0.045, 0.125), ep(u1 + 0.045, 0.125), ep(u1, 0.060)], 0.012, plane='YZ', bevel=0.003, segs=1, loc=(xo + sx * (th + 0.001), 0, 0), mat='hull_accent'))
        # trunnion bearing cap
        S.append(lathe([(0.20, 0), (0.20, 0.035, 0.008), (0.165, 0.055, 0.006), (0.11, 0.055), (0.11, 0)], 28, cap=False, fillet_segs=1, axis=(sx, 0, 0), loc=(xo - sx * 0.002, TY, tz), mat='metal_dark'))
        S.append(bolt_circle(0.182, 8, r=0.014, loc=(xo + sx * 0.038, TY, tz), axis=(sx, 0, 0), start=22))
        # top rail pad with status light
        S.append(box((tk + 0.05, 0.28, 0.035), bevel=0.009, loc=(x, 0.35, top + 0.006), mat='hull_primary'))
        S.append(box((0.035, 0.18, 0.014), loc=(x, 0.35, top + 0.026), mat='emissive_primary'))
        # inner gusset feet + elevation drive (motor + pinion meshing with the trunnion gear)
        S.append(box((0.10, 1.30, 0.09), bevel=0.012, loc=(x + sx * 0.09, 0.14, DECK + 0.035), mat='metal_dark'))
        S.append(bolts([(x + sx * 0.112, q, DECK + 0.079) for q in (-0.42, -0.14, 0.14, 0.42, 0.70)], r=0.017))
    # ---- glacis between the cheeks: sloped plate, sight slit, tow eyes
    w = 2 * xi - 0.01
    gp = [(-0.88, DECK - 0.005), (-0.40, DECK - 0.005), (-0.40, tz - Rc - 0.06), (-0.62, tz - Rc - 0.06), (-0.90, DECK + 0.10)]
    core = extrude_polygon(gp, w, plane='YZ', mat='hull_secondary')
    dy, dz = gp[4][0] - gp[3][0], gp[4][1] - gp[3][1]
    ln = math.hypot(dy, dz)
    gn = (0, dz / ln, -dy / ln)
    gc = (0, (gp[3][0] + gp[4][0]) / 2, (gp[3][1] + gp[4][1]) / 2)
    bevel_edges(core, 0.014, 2)
    S.append(core)
    sh = min(0.09, ln * 0.33)
    slit = [(-w * 0.27, 0), (-w * 0.27 + 0.04, -sh / 2), (w * 0.27 - 0.04, -sh / 2), (w * 0.27, 0), (w * 0.27 - 0.04, sh / 2), (-w * 0.27 + 0.04, sh / 2)]
    S.append(armor_plate(cut_rect_points(w - 0.05, ln - 0.04, 0.04), th, 0.010, holes=[slit], axis=gn, loc=gc, mat='hull_primary'))
    S.append(armor_plate(rect_points(w * 0.56, sh + 0.02), 0.006, 0.0, axis=gn, loc=gc, mat='glass_dark'))
    S.append(armor_plate(rect_points(w * 0.42, sh * 0.42), 0.012, 0.0, axis=gn, loc=gc, mat='emissive_primary'))
    zt = tz - Rc - 0.06
    S.append(armor_plate(cut_rect_points(w - 0.06, 0.175, 0.03), 0.018, 0.007, segs=1, loc=(0, -0.51, zt - 0.003), mat='hull_primary'))
    for sx in (-1, 1):
        S.append(vent((w * 0.30, 0.11), slats=4, depth=0.016, frame=0.010, loc=(sx * w * 0.24, -0.51, zt + 0.012)))
    S.append(armor_plate(rect_points(w * 0.10, 0.11), 0.008, 0.002, segs=1, loc=(0, -0.51, zt + 0.013), mat='hull_accent'))
    S.append(bolts([off(off(gc, (1, 0, 0), sx * (w / 2 - 0.045)), (0, gn[2], -gn[1]), q * (ln / 2 - 0.04))[:2] + (off(gc, (0, gn[2], -gn[1]), q * (ln / 2 - 0.04))[2],) for sx in (-1, 1) for q in (-1, 1)],
                   r=0.013, normal=gn, loc=tuple(v * (th - 0.002) for v in gn)))
    for sx in (-1, 1):
        S.append(armor_plate(rect_points(0.10, ln * 0.55), th + 0.007, 0.003, segs=1, axis=gn, loc=off(gc, (1, 0, 0), sx * (w / 2 - 0.115)), mat='hull_accent'))
        S.append(lens_stack(0.042, 0.07, rings=1, segs=12, axis=(0, -1, 0), loc=(sx * (w / 2 - 0.09), -0.88, DECK + 0.055), glow_mat='emissive_primary'))
    # ---- Mk II+: curved blast shields on the turntable's front quarters
    if mk >= 2:
        hs = 0.24 if mk == 2 else 0.36
        r0, r1 = R - 0.045, R - 0.045 - hs * 0.35
        for a0, a1 in ((202, 238), (302, 338)):
            S.append(arc_plate(r0 - 0.045, 0.045, a0, a1, hs, z=DECK - 0.004, r_top=r1 - 0.045, bevel=0.008, segs=5, mat='hull_secondary'))
            am, half = (a0 + a1) / 2, (a1 - a0) / 2
            sl = 0.35
            for b0, b1 in ((a0 + 1.5, am - 0.8), (am + 0.8, a1 - 1.5)):
                S.append(arc_plate(r0 - sl * 0.025, th * 0.8, b0, b1, hs - 0.05, z=DECK + 0.022, r_top=r0 - sl * (hs - 0.025), bevel=0.009, segs=3, mat='hull_primary'))
                S.append(join([bolts([polar(r0 - sl * 0.07 + th * 0.8 / 0.944 - 0.003, b0 + 2.2, DECK + 0.07), polar(r0 - sl * 0.07 + th * 0.8 / 0.944 - 0.003, b1 - 2.2, DECK + 0.07)], r=0.012,
                                     normal=polar(0.944, (b0 + b1) / 2, 0.33))]))
                za = DECK + hs * 0.62
                rq = r0 - sl * (za - DECK) + th * 0.8 / 0.944
                S.append(lathe([(rq - 0.004, za), (rq + 0.008, za), (rq + 0.008 - sl * 0.05, za + 0.05), (rq - 0.004 - sl * 0.05, za + 0.05)], 3, closed=True, arc=(b0 + 2.5, b1 - 2.5),
                               mat='emissive_primary' if mk == 3 else 'hull_accent'))
            for q in (a0 + 7, a1 - 7):                  # struts behind the shield
                S.append(xform(extrude_polygon([(r0 - 0.05, DECK), (r0 - 0.24, DECK), (r1 - 0.05, DECK + hs - 0.04)], 0.035, plane='XZ', bevel=0.006, segs=1, mat='metal_dark'), rot=(0, 0, q)))
    # ---- hoists
    H = []
    for i, sx in enumerate((1, -1)[:c['hoists']]):
        hs, hp, o, d = build_hoist(mk, c, sx)
        S += hs
        H.append((hp, o, d))
    # ---- ready rack on the left (Mk I, II)
    if c['rack']:
        x = -(Rc + 0.40)
        ys = [0.40 + (i - (c['rack'] - 1) / 2) * 0.285 for i in range(c['rack'])]
        L = 0.285 * c['rack'] + 0.06
        S.append(box((0.30, L, 0.06), bevel=0.010, loc=(x, 0.40, DECK + 0.025), mat='metal_dark'))
        S.append(box((0.028, L, 0.10), bevel=0.006, loc=(x - 0.125, 0.40, DECK + 0.17), mat='hull_accent'))
        for y in (0.40 - L / 2 + 0.015, 0.40 + L / 2 - 0.015):
            S.append(extrude_polygon([(x + 0.15, DECK), (x - 0.14, DECK), (x - 0.14, DECK + 0.25), (x + 0.0, DECK + 0.40), (x + 0.15, DECK + 0.40)], 0.03, plane='XZ', bevel=0.007, segs=1, loc=(0, y, 0), mat='hull_secondary'))
        for y in ys:
            S.append(shell((x, y, DECK + 0.05)))
            S.append(tube(0.112, 0.098, 0.025, segs=14, loc=(x, y, DECK + 0.05 + SH_H * 0.67), mat='metal_bare'))
    # ---- rear: power pack (Mk I, II) or rotary magazine (Mk III)
    M = None
    if mk < 3:
        y0 = TY + math.hypot(c['back'], Rc) + 0.06
        wd = 0.86 + 0.16 * mk
        dp = 0.36
        yc = y0 + dp / 2
        S.append(extrude_polygon([(0.55, DECK - 0.09), (y0 + dp - 0.05, DECK + 0.02), (y0 + dp - 0.05, DECK + 0.08), (0.55, DECK + 0.08)], wd * 0.62, plane='YZ', bevel=0.010, segs=1, mat='metal_dark'))
        hh = 0.40 + 0.06 * mk
        core = tapered_box((wd, dp, hh), top=(0.88, 0.80), shift=(0, -0.02), loc=(0, yc, DECK + 0.05 + hh / 2), mat='hull_secondary')
        S.append(face_plates(core, inset=0.026, thickness=th - 0.004, chamfer=0.009, cut=0.035, segs=1, select=lambda cn, n, a: n.z > -0.5 and n.y > -0.5, mat='hull_primary'))
        bevel_edges(core, 0.014, 2)
        S.append(core)
        zt = DECK + 0.05 + hh + th - 0.004
        S.append(heat_sink((0.30, 0.20, 0.06), fins=7, loc=(0, yc - 0.02, zt - 0.004), mat='metal_dark'))
        for sx in (-1, 1):
            e = lathe([(0.055, -0.02), (0.055, 0.03), (0.042, 0.04), (0.042, 0.20), (0.056, 0.21), (0.060, 0.28, 0.005), (0.046, 0.28), (0.036, 0.20), (0, 0.20)], 14, fillet_segs=1, mat='metal_heat')
            assign_faces(e, 'carbon', lambda p, n, f: math.hypot(p.x, p.y) < 0.045 and p.z > 0.19 and n.z > -0.2)
            S.append(xform(e, axis=(sx * 0.25, 0.25, 1), loc=(sx * (wd * 0.32), yc - 0.02, zt)))
        ny = (0, 0.985, 0.17)
        yb = y0 + dp - 0.012
        S.append(vent((wd * 0.44, 0.17), slats=5, depth=0.024, frame=0.013, axis=ny, loc=(0, yb + th - 0.028, DECK + 0.05 + hh * 0.52)))
        for sx in (-1, 1):
            S.append(armor_plate(rect_points(0.05, hh * 0.52), 0.010, 0.003, segs=1, axis=ny, loc=(sx * wd * 0.34, yb + th - 0.028, DECK + 0.05 + hh * 0.52), mat='hull_accent'))
        vent_at = (0, yc, zt + 0.25)
    else:
        yc, rm = 1.36, 0.255
        S.append(extrude_polygon([(0.55, DECK - 0.09), (yc + 0.30, DECK - 0.015), (yc + 0.30, DECK + 0.03), (0.55, DECK + 0.03)], 0.66, plane='YZ', bevel=0.010, segs=1, mat='metal_dark'))
        S.append(lathe([(0.40, DECK - 0.03), (0.40, DECK + 0.05, 0.010), (0.36, DECK + 0.06), (0, DECK + 0.06)], 32, fillet_segs=1, cap=False, loc=(0, yc, 0), mat='hull_secondary'))
        for a0, a1 in ((20, 80), (100, 160)):            # armoured wind-shield round the back half
            p = arc_armor(rm + 0.135, 0.028, a0, a1, 0.30, z=DECK + 0.055, bevel=0.009, step=12, mat='hull_primary')
            q = arc_strip(rm + 0.162, 0.007, a0 + 6, a1 - 6, 0.06, z=DECK + 0.23, step=12)
            S.append(xform(join([p, q]), loc=(0, yc, 0)))
        S.append(xform(box((0.05, 0.05, 0.42), bevel=0.008, loc=(rm + 0.14, 0, DECK + 0.25), mat='metal_dark'), rot=(0, 0, 90), loc=(0, yc, 0)))
        z = DECK + 0.062
        M = [lathe([(0.0, z), (0.352, z), (0.352, z + 0.035, 0.006), (0.10, z + 0.040), (0.075, z + 0.06), (0.060, z + 0.30), (0.085, z + 0.31), (0.085, z + 0.35, 0.008), (0, z + 0.36)], 28, fillet_segs=1,
                   loc=(0, yc, 0), mat='metal_dark')]
        for i in range(6):
            M.append(shell(polar(rm, 60 * i, z + 0.034), r=0.088, h=0.385, segs=12))
            M.append(xform(box((0.16, 0.035, 0.03), bevel=0.005, loc=(0.14, 0, z + 0.27), mat='hull_accent'), rot=(0, 0, 60 * i)))
        xform(M[1:], loc=(0, yc, 0))
        M = (M, (0, yc, z))
        # side exhausts on the deck
        for sx in (-1, 1):
            S.append(box((0.22, 0.28, 0.24), bevel=0.014, loc=(sx * 0.60, 1.10, DECK + 0.11), mat='hull_secondary'))
            S.append(vent((0.20, 0.16), slats=4, depth=0.022, frame=0.012, axis=(0, 1, 0), loc=(sx * 0.60, 1.236, DECK + 0.12)))
            S.append(heat_sink((0.20, 0.22, 0.05), fins=5, loc=(sx * 0.60, 1.10, DECK + 0.226), mat='metal_dark'))
        vent_at = (0, 1.36, DECK + 0.7)
    # antenna / rangefinder on the left cheek
    S.append(antenna(0.80 + 0.04 * mk, loc=(-(xi + tk / 2), 0.54, top - 0.02)))
    return S, H, M, vent_at


# =============================================================================================
def build_cradle(mk, c):
    """Elevating mass without the tube: octagonal cradle, breech, coils, recuperators.  Built horizontal."""
    tz, Rb, Rc, th = c['tz'], c['Rb'], c['Rc'], c['th']
    S, G = [], []
    yf, yr = -0.40, TY + c['back'] - 0.14               # front face and breech face of the cradle
    k = Rc * math.tan(math.radians(22.5))

    def octo(a, q=None):
        q = a * math.tan(math.radians(22.5)) if q is None else q
        return [(a, -q), (a, q), (q, a), (-q, a), (-a, q), (-a, -q), (-q, -a), (q, -a)]
    core = extrude_polygon([(x, z + tz) for x, z in octo(Rc - 0.012)], yr - yf, plane='XZ', loc=(0, (yf + yr) / 2, 0), mat='hull_secondary')
    pl = face_plates(core, inset=0.024, thickness=th, chamfer=0.010, cut=0.035, select=lambda cn, n, a: abs(n.y) < 0.5 and abs(n.x) < 0.9)
    assign_faces(pl, 'hull_accent', lambda p, n, f: abs(p.x) > k * 1.02 and p.z > tz)
    panel_lines(pl, [[(-k, 0.10, tz + Rc + th - 0.012), (k, 0.10, tz + Rc + th - 0.012)]], normal=(0, 0, 1), width=0.012, depth=0.014)
    S.append(pl)
    bevel_edges(core, 0.012, 1)
    S.append(core)
    zr = tz + Rc - 0.012 + th
    S.append(bolts([(sx * (k - 0.055), y, zr - 0.002) for sx in (-1, 1) for y in (yf + 0.07, 0.04, 0.16, yr - 0.07)], r=0.015))
    S.append(vent((0.20, 0.15), slats=4, depth=0.022, frame=0.012, axis=(0, 0, 1), loc=(0, yr - 0.16, zr - 0.004)))
    # signature flank plates: louvres at the breech end, white index bar towards the muzzle, corner bolts
    rd = Rc - 0.012 + th
    for sx in (-1, 1):
        nd = (sx * 0.70711, 0, 0.70711)

        def on(u, y, d=0.0):                            # u: across the plate, y: along the tube
            return (nd[0] * (rd + d) + 0.70711 * u * sx, y, tz + nd[2] * (rd + d) - 0.70711 * u)
        for i in range(4):
            S.append(armor_plate(rect_points(k * 1.05, 0.028), 0.004, 0.0, axis=nd, loc=on(0, yr - 0.15 - i * 0.058, -0.001), spin=0, mat='carbon'))
        S.append(armor_plate(cut_rect_points(k * 1.05, 0.10, 0.02), 0.012, 0.004, segs=1, axis=nd, loc=on(0, yf + 0.16, -0.002), mat='hull_primary'))
        S.append(bolts([on(u * (k - 0.05), y, -0.002) for u in (-1, 1) for y in (yf + 0.06, yr - 0.06)], r=0.015, normal=nd))
    # front collar and rear breech flange
    S.append(lathe([(Rb + 0.015, 0), (Rc + 0.012, 0), (Rc + 0.012, 0.045, 0.010), (Rb + 0.085, 0.065, 0.010), (Rb + 0.015, 0.065)], 32, cap=False, fillet_segs=2, axis=(0, -1, 0), loc=(0, yf + 0.004, tz), mat='metal_dark'))
    S.append(bolt_circle((Rc + Rb) / 2 + 0.045, 12, r=0.016, loc=(0, yf - 0.038, tz), axis=(0, -1, 0)))
    br = lathe([(Rc + 0.02, 0), (Rc + 0.02, 0.05, 0.012), (Rc - 0.05, 0.062), (Rc - 0.05, 0.085, 0.008), (Rc * 0.62, 0.10, 0.010), (Rc * 0.62, 0.075), (Rc * 0.50, 0.075), (Rc * 0.50, 0.12, 0.010),
                (Rc * 0.20, 0.135, 0.008), (Rc * 0.20, 0.155, 0.006), (0, 0.155)], 32, cap=False, fillet_segs=1, axis=(0, 1, 0), loc=(0, yr - 0.006, tz), mat='metal_dark')
    assign_faces(br, 'hull_accent', lambda p, n, f: math.hypot(p.x, p.z - tz) < Rc * 0.49 and p.y > yr + 0.108 and math.hypot(p.x, p.z - tz) > Rc * 0.21)
    S.append(br)
    G.append(tube(Rc * 0.605, Rc * 0.515, 0.02, segs=32, axis=(0, 1, 0), loc=(0, yr + 0.074, tz), mat='emissive_primary'))
    S.append(bolt_circle(Rc - 0.015, 10, r=0.018, loc=(0, yr + 0.044, tz), axis=(0, 1, 0)))
    for a in (0, 120, 240):                             # breech lock lugs
        S.append(xform(box((Rc * 0.30, 0.05, 0.075), bevel=0.008, loc=(Rc * 0.62, yr + 0.105, 0), mat='metal_bare'), rot=(0, a + 30, 0), loc=(0, 0, tz)))
    # ---- accelerator coils in front of the cradle (the tube slides through them)
    n = c['coils']
    y = yf - 0.062
    for i in range(n):
        pr = [(Rb + 0.018, 0), (Rb + 0.085, 0, 0.008), (Rb + 0.085, 0.030, 0.006), (Rb + 0.018, 0.030)]
        G.append(tube(Rb + 0.072, Rb + 0.022, 0.030, segs=36, axis=(0, 1, 0), loc=(0, y - 0.014, tz), mat='emissive_primary'))
        S.append(lathe(pr, 36, closed=True, fillet_segs=1, axis=(0, -1, 0), loc=(0, y - 0.026, tz), mat='copper' if i < n - 1 or n == 1 else 'metal_dark'))
        y -= 0.056
    yc = y
    for a in (45, 135, 225, 315):                       # clamps tying the coil stack to the collar
        S.append(xform(box((0.05, abs(yc - yf) + 0.02, 0.085), bevel=0.008, loc=(Rb + 0.092, (yf + yc) / 2, 0), mat='hull_primary'), rot=(0, -a, 0), loc=(0, 0, tz)))
    # ---- recuperators: cylinders on the cradle, rods belong to the tube
    rods = []
    ra = Rc + 0.055
    for a in {1: (90,), 2: (62, 118), 4: (62, 118, 242, 298)}[c['rec']]:
        x, z = ra * math.cos(math.radians(a)), tz + ra * math.sin(math.radians(a))
        rc = 0.062
        S.append(lathe([(0, -0.22), (rc * 0.7, -0.22, 0.008), (rc, -0.19, 0.006), (rc, 0.36), (rc + 0.014, 0.37, 0.004), (rc + 0.014, 0.42, 0.005), (0.030, 0.43), (0, 0.43)], 16, fillet_segs=1,
                       axis=(0, -1, 0), loc=(x, 0.02, z), mat='metal_dark'))
        S.append(tube(rc + 0.008, rc - 0.01, 0.06, segs=16, axis=(0, 1, 0), loc=(x, -0.16, z), mat='hull_accent'))
        for yy in (0.13, -0.27):
            S.append(xform(box((0.11, 0.045, 0.17), bevel=0.010, loc=(ra - 0.05, yy, 0), mat='metal_bare' if yy > 0 else 'metal_dark'), rot=(0, -a, 0), loc=(0, 0, tz)))
        rods.append((x, z, a))
    # ---- trunnions with elevation gears outside the cheeks
    xo = Rc + 0.045 + 0.13
    S.append(cylinder(0.105, 2 * (xo + 0.055), segs=20, axis=(1, 0, 0), loc=(0, TY, tz), mat='metal_bare'))
    for sx in (-1, 1):
        S.append(cylinder(0.155, 0.030, segs=24, bevel=0.006, bevel_segs=1, axis=(sx, 0, 0), loc=(sx * (xo + 0.072), TY, tz), mat='metal_bare'))
        S.append(cylinder(0.075, 0.030, segs=16, bevel=0.007, bevel_segs=1, axis=(sx, 0, 0), loc=(sx * (xo + 0.095), TY, tz), mat='hull_accent'))
        S.append(bolt_circle(0.115, 6, r=0.016, loc=(sx * (xo + 0.086), TY, tz), axis=(sx, 0, 0)))
    return S, G, rods, yc


def build_barrel(mk, c, rods):
    """Recoiling tube: horizontal, rear end hidden in the cradle at y = -0.05, mouth at -tip."""
    tz, Rb, Ri, tip, th = c['tz'], c['Rb'], c['Ri'], c['tip'], c['th']
    y0 = -0.05
    L = tip + y0
    Rm = Rb + 0.075 + 0.006 * mk                        # muzzle swell; starts 0.27 m behind the mouth so 0.5 m of recoil stays clear
    mz = L - 0.27
    prof = [(0, 0), (Rb, 0), (Rb, L * 0.52), (Rb - 0.010, L * 0.52 + 0.01), (Rb - 0.010, L * 0.52 + 0.035), (Rb, L * 0.52 + 0.045), (Rb, mz - 0.03), (Rm, mz, 0.012), (Rm, mz + 0.055, 0.008), (Rb + 0.015, mz + 0.065),
            (Rb + 0.015, L - 0.095), (Rm + 0.012, L - 0.085, 0.008), (Rm + 0.012, L - 0.012, 0.012), (Ri + 0.035, L, 0.012), (Ri, L - 0.03), (Ri, L - 0.16), (Ri - 0.015, L - 0.165), (Ri - 0.015, L - 0.19), (Ri, L - 0.195),
            (Ri, L - 0.40), (0, L - 0.40)]
    b = lathe(prof, 40, fillet_segs=2, mat='metal_heat')
    assign_faces(b, 'metal_dark', lambda p, n, f: p.z > mz - 0.032)
    assign_faces(b, 'carbon', lambda p, n, f: p.z > L - 0.41 and math.hypot(p.x, p.y) < Ri + 0.004 and n.z > -0.9)
    assign_faces(b, 'hull_accent', lambda p, n, f: L * 0.52 + 0.008 < p.z < L * 0.52 + 0.037)
    P, G = [b], []
    nf = 8
    for i in range(nf):                                 # blast ports: ribs between the two muzzle rings, white shields over them
        a = 360 / nf * i
        P.append(xform(box((Rm - Rb + 0.01, 0.045, 0.13), loc=((Rm + Rb) / 2, 0, L - 0.150), mat='metal_bare'), rot=(0, 0, a)))
    ns = 4
    for i in range(ns):
        a = 45 + 90 * i
        P.append(arc_armor(Rm + 0.008, th * 0.8, a - 33, a + 33, 0.062, z=L - 0.080, bevel=0.008, step=11, mat='hull_primary'))
        P.append(arc_armor(Rm - 0.003, th * 0.8, a - 33, a + 33, 0.046, z=mz + 0.005, bevel=0.006, step=11, mat='hull_accent'))
    for i in range(ns):                                 # segmented white face plate, bolts in the seams, accent inner ring
        a = 45 + 90 * i
        P.append(annular(Ri + 0.062, Rm - 0.004, L - 0.006, L + 0.016, a - (34 if mk == 3 else 39), a + (34 if mk == 3 else 39), bevel=0.007, segs=8, mat='hull_primary'))
        P.append(bolts([polar((Ri + Rm) / 2 + 0.030, a + q, L + 0.015) for q in (-26, 26)], r=0.013))
    P.append(lathe([(Ri + 0.052, L - 0.006), (Ri + 0.052, L + 0.010, 0.004), (Ri + 0.022, L + 0.010, 0.004), (Ri + 0.012, L - 0.02)], 36, cap=False, fillet_segs=1, mat='hull_accent'))
    if mk >= 2:
        G.append(lathe([(Rb + 0.012, L - 0.17), (Rb + 0.030, L - 0.168), (Rb + 0.030, L - 0.132), (Rb + 0.012, L - 0.13)], 40, cap=False, mat='emissive_primary'))
    if mk == 3:                                         # claws gripping the mouth
        cl = extrude_polygon([(Rm + 0.010, mz - 0.01), (Rm + 0.075, mz + 0.06), (Rm + 0.085, L - 0.06), (Rm + 0.030, L + 0.045), (Rm - 0.050, L + 0.055), (Rm - 0.045, L - 0.005), (Rm + 0.010, L - 0.02)], 0.085, plane='XZ',
                             bevel=0.010, segs=1, mat='hull_primary')
        gl = box((0.012, 0.030, 0.13), loc=(Rm + 0.083, 0, L - 0.125), mat='emissive_primary')
        for i in range(4):
            P.append(xform(copy(cl), rot=(0, 0, 90 * i)))
            G.append(xform(copy(gl), rot=(0, 0, 90 * i)))
        delete([cl, gl])
    # plasma round waiting in the bore + a thin lip light
    G.append(lathe([(Ri * 0.80, L - 0.395), (Ri * 0.78, L - 0.36), (Ri * 0.55, L - 0.30), (Ri * 0.22, L - 0.265), (0, L - 0.26)], 24, cap=False, smooth=80, mat='emissive_primary'))
    P.append(lathe([(Ri * 0.30, L - 0.30), (Ri * 0.30, L - 0.25, 0.006), (0, L - 0.24)], 14, cap=False, fillet_segs=1, mat='metal_dark'))
    for i in range(4):
        P.append(xform(box((Ri * 0.62, 0.03, 0.05), loc=(Ri * 0.60, 0, L - 0.325), rot=(0, 28, 0), mat='metal_dark'), rot=(0, 0, 45 + 90 * i)))
    G.append(tube(Ri + 0.004, Ri - 0.013, 0.022, segs=32, loc=(0, 0, L - 0.075), mat='emissive_primary'))
    P, G = join(P), join(G)
    for o in (P, G):
        xform(o, axis=(0, -1, 0), loc=(0, y0, tz))
    R = [P]
    ym = y0 - mz
    for x, z, a in rods:                                # recoil rods hang on a lug of the muzzle ring
        R.append(cylinder(0.028, between=((x, ym - 0.02, z), (x, -0.10, z)), segs=12, mat='metal_bare'))
        rr = math.hypot(x, z - tz)
        R.append(xform(box((rr - Rb + 0.045, 0.055, 0.10), bevel=0.010, loc=((rr + Rb + 0.045) / 2, ym - 0.028, 0), mat='metal_dark'), rot=(0, -a, 0), loc=(0, 0, tz)))
        R.append(cylinder(0.034, 0.025, segs=6, axis=(0, -1, 0), loc=(x, ym - 0.066, z), mat='metal_bare'))
    return R, G


# =============================================================================================
def build(mk):
    c = CFG[mk]
    tz = c['tz']
    r = root(f'tower_mortar_mk{mk}')
    base = join(build_base(mk, c))
    ring = extract_material(base, 'emissive_primary')
    warn = extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_ring', ring, parent=r, origin=(0, 0, 0.545))
    if warn is not None:
        part('glow_warn', warn, parent=r, origin=(0, 0, 0.42))
    S, H, M, vent_at = build_carriage(mk, c)
    car = join(S)
    glow = extract_material(car, 'emissive_primary')
    tip_ = extract_material(car, 'emissive_secondary')
    yaw = part('yaw', car, parent=r, origin=(0, 0, YAW_Z))
    part('glow_carriage', glow, parent=yaw, origin=(0, 0, DECK))
    if tip_ is not None:
        part('glow_warn2', tip_, parent=yaw, origin=(0, 0, DECK))
    for i, (hp, o, d) in enumerate(H, 1):
        hp = join(hp)
        g = extract_material(hp, 'emissive_primary')
        a = part(f'anim_hoist{i}', hp, parent=yaw, origin=o, props={'motion': 'slide', 'axis': 'Z', 'dist': round(d, 3)})
        part(f'glow_shell{i}', g, parent=a, origin=o)
    if M:
        mp, o = join(M[0]), M[1]
        g = extract_material(mp, 'emissive_primary')
        m = part('spin_magazine', mp, parent=yaw, origin=o, props={'axis': 'Z', 'speed': 0.35})
        part('glow_magazine', g, parent=m, origin=o)
    empty('fx_vent', vent_at, parent=yaw)
    CS, CG, rods, yc = build_cradle(mk, c)
    pitch = part('pitch', CS, parent=yaw, origin=(0, TY, tz))
    part('glow_coils', CG, parent=pitch, origin=(0, yc, tz))
    BP, BG = build_barrel(mk, c, rods)
    bar = part('barrel1', BP, parent=pitch, origin=(0, -0.05, tz))
    part('glow_bore', BG, parent=bar, origin=(0, -c['tip'], tz))
    empty('muzzle1', (0, -c['tip'], tz), parent=pitch)
    empty('fx_main', (0, -c['tip'], tz), parent=pitch)
    empty('fx_eject', (0, TY + c['back'], tz), parent=pitch)
    return r


# The export must hold the horizontal rest pose, but the AO and the sheet should show the working pose.
def _posed(fn):
    @functools.wraps(fn)
    def g(first, *a, **k):
        objs = first if isinstance(first, (list, tuple)) else descendants(first)
        p = next(o for o in objs if o.name == 'pitch')
        p.rotation_mode = 'XYZ'
        p.rotation_euler = (math.radians(-POSE), 0, 0)
        bpy_update()
        try:
            return fn(first, *a, **k)
        finally:
            p.rotation_euler = (0, 0, 0)
            bpy_update()
    return g


def bpy_update():
    import bpy
    bpy.context.view_layer.update()


_pipeline.bake_vertex_colors = _posed(bake_vertex_colors)
_pipeline.render_contact_sheet = _posed(render_contact_sheet)

if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_mortar_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0x2fe6a8)
        model = build(mk)
        finish(model, name, kind='tower', focus=(0.1, -0.35, CFG[mk]['tz'] + 0.25), zoom=1.7)
