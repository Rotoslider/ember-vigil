"""Sentry tower, Mk I / II / III  ->  public/models/tower_sentry_mk{1,2,3}.glb

Cheap rapid-fire all-rounder: a compact armoured turret on a toothed swivel ring.  A central
sensor head with a cyan sight visor carries an autocannon pod on each side of a common
trunnion (Mk III: two barrels per pod = quad), an ammo drum on its back and stands on four
hydraulic stabiliser legs.

    .tools/blender/blender -b --python assets/blender/towers/sentry.py                # all marks
    .tools/blender/blender -b --python assets/blender/towers/sentry.py -- --only mk3  # one mark

This file is the reference for every other model script: one parametric ``build(mk)``, world
space modelling, then ``part()`` to cut the geometry into the node tree of ASSET_SPEC.

Node tree
    tower_sentry_mk<n>
    |- base                 static: foundation, plinth, legs, ring gear
    |- glow_ring            emissive status ring on the plinth
    |- glow_warn            amber leg beacons (Mk II+)
    `- yaw                  turntable, head, ammo drum            pivot (0, 0, 0.84)
       |- glow_sight        cyan visor bar + sensor irises
       |- spin_radar        Mk III search bar                     {axis: Z, speed: 2.4}
       |- fx_vent           heat vent on the head's back
       `- pitch             trunnion, gun pods, recoil sleeves    pivot (0, 0, tz)
          |- barrel1..N     recoiling barrels (slide along local Y)
          |- muzzle1..N     empties at the barrel tips
          |- glow_pods      pod status strips / muzzle collars (Mk II+)
          |- fx_main        between the muzzles
          `- fx_eject, fx_eject2   shell ejection ports
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403

# Everything that changes between marks lives here (metres).
CFG = {
    1: dict(tz=1.56, head_w=0.68, head_up=0.00, pod_x=0.64, pod_w=0.28, guns=(0.0,), tip=1.530, rb=0.040,
            drum_r=0.24, drum_l=0.72, leg_w=0.18, plate=0.024),
    2: dict(tz=1.62, head_w=0.72, head_up=0.03, pod_x=0.675, pod_w=0.34, guns=(0.0,), tip=1.515, rb=0.046,
            drum_r=0.29, drum_l=0.88, leg_w=0.21, plate=0.030),
    3: dict(tz=1.70, head_w=0.78, head_up=0.06, pod_x=0.775, pod_w=0.50, guns=(-0.12, 0.12), tip=1.560, rb=0.040,
            drum_r=0.32, drum_l=0.98, leg_w=0.24, plate=0.036),
}
YAW_Z = 0.84                       # top of the bearing race = turret pivot plane
CONE = (0.93, 0.12, 0.71, 0.62)    # plinth cone: r, z at the foot -> r, z at the shoulder
CONE_N = (0.915, 0.403)            # (radial, z) components of the cone's surface normal
POD_FRONT, POD_REAR = -0.47, 0.50  # pod extents along Y (the trunnion is at y = 0)


def cone_r(z):
    r0, z0, r1, z1 = CONE
    return r0 + (r1 - r0) * (z - z0) / (z1 - z0)


def slit(w, h, center=(0.0, 0.0), k=None):
    """Elongated hexagon outline - visor slits, ports."""
    k = h * 0.5 if k is None else k
    cx, cy = center
    return [(cx - w / 2, cy), (cx - w / 2 + k, cy - h / 2), (cx + w / 2 - k, cy - h / 2), (cx + w / 2, cy),
            (cx + w / 2 - k, cy + h / 2), (cx - w / 2 + k, cy + h / 2)]


def off(p, n, d):
    """Point ``p`` moved ``d`` along direction ``n``."""
    return (p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d)


# =============================================================================================
# base
# =============================================================================================

def build_leg(mk, c):
    """One stabiliser leg along +X (the caller rotates it to 45 degrees and arrays it)."""
    w = c['leg_w']
    P = []
    beam = extrude_polygon([(0.66, 0.50), (0.94, 0.50), (1.47, 0.215), (1.47, 0.105), (1.30, 0.105), (0.66, 0.24)], w,
                           plane='XZ', bevel=0.012, mat='metal_dark')
    for sy in (-1, 1):                                  # lightening pockets in the web
        inset_panel(beam, (1.03, sy * w / 2, 0.335), (0.34, 0.075), (0, sy, 0), depth=0.018, radius=0.02, spin=-sy * 28.0)
    P.append(beam)
    n = (0.4736, 0.0, 0.8807)                           # normal of the beam's sloping top
    P.append(armor_plate(cut_rect_points(w + 0.05, 0.50, (0.03, 0.03, 0.06, 0.06)), c['plate'] + 0.004, 0.012,
                         loc=(1.205, 0, 0.3575), axis=n, mat='hull_primary'))
    P.append(armor_plate(rect_points(w + 0.052, 0.07), c['plate'] + 0.007, 0.006, loc=(1.33, 0, 0.29), axis=n, mat='hull_accent'))
    P.append(box((0.34, w + 0.14, 0.36), bevel=0.018, loc=(0.75, 0, 0.36), mat='hull_secondary'))           # hip bracket
    P.append(cylinder(0.055, w + 0.20, segs=14, bevel=0.008, bevel_segs=1, axis=(0, 1, 0), loc=(0.83, 0, 0.42), mat='metal_bare'))
    for sy in (-1, 1):
        P.append(bolt_row((0.64, sy * (w / 2 + 0.07), 0.24), (0.64, sy * (w / 2 + 0.07), 0.48), 3, r=0.014, normal=(0, sy, 0)))
    # foot: pad with hazard collar, ankle pin, pad bolts
    fr = 0.185 + 0.012 * mk
    foot = lathe([(0, 0), (fr, 0, 0.012), (fr, 0.045, 0.012), (0.125, 0.09, 0.012), (0.08, 0.09), (0.08, 0.125), (0, 0.125)],
                 18, fillet_segs=2, loc=(1.445, 0, 0), mat='metal_dark')
    assign_faces(foot, 'hazard', lambda cc, nn, f: nn.z > 0.25 and 0.03 < cc.z < 0.1)
    P.append(foot)
    P.append(cylinder(0.05, w + 0.07, segs=12, bevel=0.008, bevel_segs=1, axis=(0, 1, 0), loc=(1.415, 0, 0.158), mat='metal_bare'))
    P.append(bolt_circle(fr - 0.035, 5, r=0.013, loc=(1.445, 0, 0.02), start=36))
    # hydraulic ram from the plinth shoulder down onto the beam
    P.append(box((0.10, 0.11, 0.09), bevel=0.012, loc=(0.735, 0, 0.757), mat='metal_dark'))
    P.append(box((0.09, 0.10, 0.06), bevel=0.01, loc=(1.17, 0, 0.42), rot=(0, 28, 0), mat='metal_dark'))
    P.append(piston((0.765, 0, 0.757), (1.165, 0, 0.455), r=0.033 + 0.003 * mk))
    if mk >= 2:                                         # amber beacon on the knee
        P.append(warning_light(0.034, 0.05, cage=(mk == 3), loc=(1.07, 0, 0.455), axis=n))
    if mk == 3:                                         # armoured knee shrouds
        for sy in (-1, 1):
            P.append(armor_plate([(-0.26, -0.10), (0.24, -0.10), (0.26, 0.02), (-0.10, 0.10), (-0.26, 0.10)], 0.03, 0.01,
                                 loc=(1.0, sy * (w / 2 + 0.002), 0.36), axis=(0, sy, 0), spin=sy * 28.0 + (180 if sy > 0 else 0),
                                 mat='hull_primary'))
    return P


def build_base(mk, c):
    S = []
    # ---- foundation: stepped octagon bolted to the build pad
    S.append(extrude_polygon(circle_points(1.14, 8, start=22.5), 0.07, bevel=0.012, mat='metal_dark'))
    S.append(extrude_polygon(circle_points(1.04, 8, start=22.5), 0.065, bevel=0.012, loc=(0, 0, 0.06), mat='hull_secondary'))
    for st in (-9, 9):
        S.append(bolt_circle(1.012, 4, r=0.02, start=st, loc=(0, 0, 0.07), washer=True))
    # ---- plinth: cone + band with the light-ring groove, bearing race, ring gear
    S.append(lathe([(0.60, 0.12), (0.93, 0.12, 0.015), (0.71, 0.62, 0.02), (0.71, 0.668), (0.688, 0.672), (0.688, 0.722),
                    (0.71, 0.726), (0.71, 0.775), (0.60, 0.775)], 48, cap=False, mat='hull_secondary'))
    S.append(tube(0.702, 0.66, 0.04, segs=48, loc=(0, 0, 0.697), mat='emissive_primary'))
    S.append(lathe([(0.60, 0.765), (0.815, 0.765, 0.008), (0.815, 0.80, 0.008), (0.775, 0.805), (0.775, YAW_Z), (0.60, YAW_Z)],
                   48, fillet_segs=2, cap=False, mat='metal_dark'))
    S.append(gear_ring(0.77, teeth=60, depth=0.03, height=0.04, width=0.03, loc=(0, 0, 0.822), mat='metal_bare'))
    # ---- armour arcs between the legs
    zt, h, th = 0.17, 0.40, c['plate'] + 0.004
    for k, a in enumerate((270, 0, 90, 180)):           # front, +X, rear, -X
        arc = arc_plate(cone_r(zt) - 0.004, th, a - 31, a + 31, h, z=zt, r_top=cone_r(zt + h) - 0.004, bevel=0.01)
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        nrm = (CONE_N[0] * ca, CONE_N[0] * sa, CONE_N[1])
        rm = cone_r(zt + h / 2) + th
        mid = (rm * ca, rm * sa, zt + h / 2)
        if k == 0:                                      # front: cooling slots
            cut_slots(arc, mid, nrm, size=(0.30, 0.024), count=4, pitch=0.058, depth=0.03, mat='metal_dark')
        elif k == 2:                                    # rear: service hatch
            inset_panel(arc, mid, (0.30, 0.24), nrm, depth=0.02, radius=0.03, mat='hull_secondary')
        S.append(arc)
        S.append(arc_plate(cone_r(0.50) + th - 0.003, 0.006, a - 27, a + 27, 0.045, z=0.50, r_top=cone_r(0.545) + th - 0.003,
                           bevel=0.002, mat='hull_accent'))
        b = bolts([((cone_r(0.215) + th), 0, 0.215)], r=0.012, normal=(CONE_N[0], 0, CONE_N[1]))
        radial_array(b, 6, angle=50, start=a - 25)
        S.append(b)
    rm = cone_r(0.37) + th - 0.014                      # hatch furniture (rear)
    S.append(hinge(0.2, r=0.012, loc=(-0.125, rm - 0.012, 0.37), axis=(0, CONE_N[0], CONE_N[1])))
    S.append(handle((0.08, rm - 0.045, 0.30), (0.08, rm + 0.025, 0.44), standoff=0.035, r=0.007, normal=(0, CONE_N[0], CONE_N[1])))
    # ---- legs
    leg = join(build_leg(mk, c))
    xform(leg, rot=(0, 0, 45))
    radial_array(leg, 4)
    S.append(leg)
    # ---- service gear on the foundation: junction box with status screen (-X), coolant accumulator (+X)
    S.append(tapered_box((0.24, 0.40, 0.24), top=(0.55, 0.9), shift=(0.05, 0), bevel=0.012, loc=(-1.0, 0, 0.245), mat='hull_secondary'))
    S.append(armor_plate(rect_points(0.26, 0.105), 0.006, 0.002, loc=(-1.088, 0, 0.262), axis=(-0.906, 0, 0.423), mat='screen'))
    S.append(bolt_row((-1.125, -0.17, 0.14), (-1.125, 0.17, 0.14), 4, r=0.011, normal=(-1, 0, 0)))
    for sy in (-1, 1):
        S.append(cable((-0.95, sy * 0.15, 0.36), (-0.77, sy * 0.22, 0.60), sag=0.05, r=0.014, n=6, segs=6))
    S.append(cylinder(0.085, 0.36, segs=16, bevel=0.02, axis=(0, 1, 0), loc=(1.0, 0, 0.215), mat='metal_bare'))
    for sy in (-1, 1):
        S.append(tube(0.092, 0.07, 0.03, segs=16, axis=(0, 1, 0), loc=(1.0, sy * 0.11, 0.215), mat='metal_dark'))
        S.append(box((0.05, 0.03, 0.10), bevel=0.006, segs=1, loc=(1.0, sy * 0.11, 0.165), mat='metal_dark'))
        S.append(pipe([(1.0, sy * 0.16, 0.25), (1.0, sy * 0.25, 0.25), (0.9, sy * 0.3, 0.42), (0.74, sy * 0.26, 0.6)],
                      0.016, segs=6, fillet=0.06, fillet_segs=3, mat='copper'))
    return join(S)


# =============================================================================================
# turret (yaw)
# =============================================================================================

def build_turret(mk, c):
    """Everything that turns with the turret but does not elevate.
    Returns (static parts, glow parts, spin parts, info dict)."""
    tz, hw, up, th = c['tz'], c['head_w'] / 2, c['head_up'], c['plate']
    S, G, SPIN = [], [], []
    info = {}
    # ---- turntable, deck bolts, neck, accent collar
    S.append(lathe([(0.30, YAW_Z), (0.745, YAW_Z), (0.745, 0.905, 0.012), (0.69, 0.94, 0.008), (0.58, 0.94), (0.44, 0.94), (0.30, 0.94)], 48, cap=False,
                   mat='metal_dark'))
    S.append(bolt_circle(0.655, 20, r=0.013, loc=(0, 0, 0.94)))
    S.append(tapered_box((0.60, 0.94, 0.23), top=(0.86, 0.90), bevel=0.016, loc=(0, 0.02, 1.05), mat='hull_secondary'))
    S.append(extrude_polygon(fillet_path(rect_points(0.64, 0.98), 0.04, 2, closed=True), 0.035, bevel=0.006, segs=1,
                             loc=(0, 0.02, 0.938), mat='hull_accent'))
    # slew drive: motor hanging over the ring gear, pinion in mesh with it
    ang = math.radians(152)
    mx, my = 0.845 * math.cos(ang), 0.845 * math.sin(ang)
    S.append(cylinder(0.062, 0.25, segs=14, bevel=0.012, loc=(mx, my, 0.975), mat='metal_dark'))
    S.append(cylinder(0.068, 0.03, segs=14, bevel=0.006, bevel_segs=1, loc=(mx, my, 1.085), mat='hull_accent'))
    S.append(cylinder(0.046, 0.036, segs=10, loc=(mx, my, 0.824), mat='metal_bare'))
    S.append(box((0.20, 0.14, 0.10), bevel=0.012, loc=(mx * 0.86, my * 0.86, 0.99), rot=(0, 0, 152), mat='metal_dark'))
    S.append(ring_fins(0.06, 0.078, 4, 0.03, segs=14, loc=(mx, my, 1.0), mat='metal_dark'))

    # ---- head: side silhouette extruded across X, then the roof corners sliced off with a front profile
    z0 = 1.15
    A, B, C, D = (-0.36, z0), (-0.60, tz - 0.26), (-0.65, tz - 0.07), (-0.22, tz + 0.34 + up)
    E, F, Gp, H = (0.30, tz + 0.38 + up), (0.58, tz + 0.18 + up), (0.58, tz - 0.30), (0.42, z0)
    core = extrude_polygon([A, B, C, D, E, F, Gp, H], 2 * hw, plane='YZ')
    front = extrude_polygon([(-hw - 0.1, z0 - 0.1), (hw + 0.1, z0 - 0.1), (hw + 0.1, tz + 0.10), (hw - 0.15, tz + 0.5 + up),
                             (-hw + 0.15, tz + 0.5 + up), (-hw - 0.1, tz + 0.10)], 2.4, plane='XZ')
    intersect(core, front)
    assign(core, 'hull_secondary')

    def strip(p0, p1):
        """Frame of the head face spanned across X between two (y, z) silhouette points:
        (centre, outward normal, up-slope direction)."""
        dy, dz = p1[0] - p0[0], p1[1] - p0[1]
        ln = math.hypot(dy, dz)
        return (0.0, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2), (0.0, -dz / ln, dy / ln), (0.0, dy / ln, dz / ln)
    gc, gn, gu = strip(C, D)            # upper glacis: the visor
    cc_, cn, cu = strip(B, C)           # nose
    lc, ln_, lu = strip(A, B)           # lower glacis: intakes
    rc, rn, ru = strip(E, F)            # rear slope: heat vent
    if lu[2] < 0:
        lu = (0.0, -lu[1], -lu[2])
    vis_w, vis_h, vis_v = 2 * hw - 0.17, 0.115 + 0.01 * mk, 0.02

    def same(n, m):
        return abs(n.x - m[0]) < 0.02 and abs(n.y - m[1]) < 0.02 and abs(n.z - m[2]) < 0.02

    def sel(cn_, n, area):
        if n.z < -0.2 and n.y > -0.5:
            return False                                # underside
        if abs(n.x) > 0.995 or n.y > 0.995:
            return False                                # walls behind the pods, rear wall
        return True

    def holes(cn_, n, to_local):
        if same(n, gn):
            u0, v0 = to_local(off(gc, gu, vis_v))
            return [slit(vis_w, vis_h, (u0, v0), k=0.07)]
        if same(n, rn):
            u0, v0 = to_local(rc)
            return [rect_points(0.40, 0.17, center=(u0, v0))]
        if same(n, ln_):
            u0, v0 = to_local(lc)
            return [fillet_path(rect_points(0.026, 0.15, center=(u0 + sx * (0.11 + 0.055 * k), v0)), 0.011, 2, closed=True)
                    for sx in (-1, 1) for k in range(3)]
        return None
    plates = face_plates(core, inset=0.028, thickness=th, chamfer=0.011, select=sel, holes=holes, cut=0.03, min_area=0.012)
    roof = (D[1] + E[1]) / 2 + th
    # panel breaks: roof hatch, brow line and chin line on the glacis
    brow = off(gc, gu, vis_v + vis_h / 2 + 0.05)
    chin = off(gc, gu, vis_v - vis_h / 2 - 0.06)
    panel_lines(plates, [[(-hw, -0.02, roof), (hw, -0.02, roof)], [(0.0, -0.02, roof), (0.0, E[0] + 0.02, roof + 0.02)]],
                normal=(0, 0, 1), width=0.012, depth=0.012)
    panel_lines(plates, [[off(off(chin, gn, th), (1, 0, 0), -hw), off(off(chin, gn, th), (1, 0, 0), hw)]],
                normal=gn, width=0.012, depth=0.012)
    S.append(plates)
    bevel_edges(core, 0.016, 2)
    S.append(core)
    # dark liner behind the intake slots
    liner = box((0.40, 0.17, 0.01), mat='carbon')
    xform(liner, axis=ln_, loc=off(lc, ln_, 0.004))
    S.append(liner)
    # visor: dark glass in the plate's window, cyan sight bar, armoured brow
    vc = off(gc, gu, vis_v)
    glass = armor_plate(slit(vis_w + 0.03, vis_h + 0.03, k=0.08), 0.010, 0.003, mat='glass_dark')
    xform(glass, axis=gn, loc=vc)
    S.append(glass)
    bar = armor_plate(slit(vis_w - 0.12, 0.04 + 0.006 * mk, k=0.02), 0.008, 0.002, segs=1, mat='emissive_primary')
    xform(bar, axis=gn, loc=off(vc, gn, 0.010))
    G.append(bar)
    hood = extrude_polygon([(-vis_w / 2 - 0.02, 0), (vis_w / 2 + 0.02, 0), (vis_w / 2 - 0.03, 0.05), (-vis_w / 2 + 0.03, 0.05)],
                           0.03 + 0.012 * mk, bevel=0.006, mat='hull_primary')
    xform(hood, axis=gn, loc=off(off(vc, gu, vis_h / 2 + 0.012), gn, th - 0.004))
    S.append(hood)
    for sx in (-1, 1):
        b = bolts([(sx * (hw - 0.075), -0.21, 0), (sx * (hw - 0.075), -0.13, 0)], r=0.011)
        xform(b, axis=gn, loc=off(gc, gn, th))
        S.append(b)
    # nose sensor, rear heat vent
    S.append(lens_stack(0.046, 0.07, rings=1, segs=14, axis=cn, loc=off(cc_, cn, th * 0.5)))
    v = vent((0.38, 0.15), slats=5, depth=0.03, frame=0.012)
    xform(v, axis=rn, loc=rc)
    S.append(v)
    info['fx_vent'] = off(rc, rn, 0.06)

    # ---- roof furniture: rangefinder optic (right), antenna (left rear), grab rail, extras per mark
    ox = hw - 0.24
    S.append(box((0.15, 0.24, 0.06), bevel=0.012, loc=(ox, -0.0, roof + 0.03), mat='metal_dark'))
    S.append(lens_stack(0.056, 0.26, rings=2, segs=16, axis=(0, -1, 0), loc=(ox, 0.12, roof + 0.103)))
    S.append(antenna(0.62 + 0.06 * mk, loc=(-hw + 0.2, 0.22, roof)))
    S.append(handle((-0.06, 0.10, roof), (-0.06, 0.28, roof + 0.012), standoff=0.04, r=0.008, segs=6))
    if mk >= 2:
        S.append(heat_sink((0.16, 0.2, 0.05), fins=6, loc=(-hw + 0.24, -0.04, roof - 0.004)))
        S.append(antenna(0.42, r=0.005, base=0.022, loc=(hw - 0.2, 0.3, roof)))
    if mk == 3:                                         # search radar: spinning bar on a short mast
        mast_z = roof + 0.02
        S.append(cylinder(0.05, 0.12, segs=14, bevel=0.01, loc=(-0.02, 0.16, mast_z + 0.05), mat='metal_dark'))
        bar_ = extrude_polygon([(-0.045, 0), (0.045, 0), (0.03, 0.085), (-0.03, 0.085)], 0.50, plane='YZ', bevel=0.008,
                               loc=(-0.02, 0.16, mast_z + 0.13), mat='hull_primary')
        SPIN.append(bar_)
        SPIN.append(box((0.44, 0.012, 0.05), loc=(-0.02, 0.16 - 0.04, mast_z + 0.172), rot=(-10, 0, 0), mat='glass_dark'))
        SPIN.append(cylinder(0.036, 0.03, segs=12, loc=(-0.02, 0.16, mast_z + 0.122), mat='metal_bare'))
        info['spin_origin'] = (-0.02, 0.16, mast_z + 0.11)
    # ---- trunnion collars + dust boots between the head and the pods
    xin = c['pod_x'] - c['pod_w'] / 2
    for sx in (-1, 1):
        S.append(cylinder(0.185, 0.07, segs=24, bevel=0.01, axis=(1, 0, 0), loc=(sx * (hw + 0.02), 0, tz), mat='metal_dark'))
        S.append(bolt_circle(0.155, 8, r=0.011, loc=(sx * (hw + 0.055), 0, tz), axis=(sx, 0, 0)))
        S.append(bellows((sx * (hw + 0.05), 0, tz), (sx * (xin + 0.005), 0, tz), r=0.125, folds=3, depth=0.2, segs=16))

    # ---- ammo drum on the back: ribbed drum, end hubs, cradle, feed neck, armour per mark
    r, L = c['drum_r'], c['drum_l']
    yd, zd = 0.58 + r + 0.07, tz - 0.07
    e = 0.016
    prof = [(0, -L / 2 - 0.025), (r * 0.5, -L / 2 - 0.025, 0.01), (r * 0.6, -L / 2, 0.006), (r + e, -L / 2, 0.01),
            (r + e, -L / 2 + 0.05, 0.008), (r, -L / 2 + 0.058)]
    for zr in (-L * 0.17, L * 0.17):
        prof += [(r, zr - 0.04), (r + 0.012, zr - 0.032, 0.004), (r + 0.012, zr + 0.032, 0.004), (r, zr + 0.04)]
    prof += [(r, L / 2 - 0.058), (r + e, L / 2 - 0.05, 0.008), (r + e, L / 2, 0.01), (r * 0.6, L / 2, 0.006),
             (r * 0.5, L / 2 + 0.025, 0.01), (0, L / 2 + 0.025)]
    drum = lathe(prof, 28, fillet_segs=1, mat='hull_secondary')
    assign_faces(drum, 'hull_accent', lambda p, n, f: math.hypot(p.x, p.y) > r + 0.008 and abs(p.z) < L * 0.3)
    assign_faces(drum, 'metal_bare', lambda p, n, f: math.hypot(p.x, p.y) > r + 0.008 and abs(p.z) > L * 0.3)
    assign_faces(drum, 'metal_dark', lambda p, n, f: math.hypot(p.x, p.y) < r * 0.8)
    xform(drum, axis=(1, 0, 0), loc=(0, yd, zd))
    S.append(drum)
    for sx in (-1, 1):
        S.append(bolt_circle(r * 0.78, 8, r=0.012, loc=(sx * (L / 2 + 0.001), yd, zd), axis=(sx, 0, 0)))
        S.append(cylinder(r * 0.26, 0.05, segs=14, bevel=0.008, bevel_segs=1, axis=(sx, 0, 0), loc=(sx * (L / 2 + 0.03), yd, zd),
                          mat='metal_bare'))
        S.append(extrude_polygon([(0.30, 0.93), (0.80, 0.93), (yd + 0.16, zd - r * 0.45), (yd - 0.22, zd - r * 0.45)], 0.045,
                                 plane='YZ', bevel=0.008, loc=(sx * (L / 2 - 0.13), 0, 0), mat='metal_dark'))
        S.append(handle((sx * (L * 0.38), yd - 0.08, zd + r * 0.97), (sx * (L * 0.38), yd + 0.08, zd + r * 0.97), standoff=0.045,
                        r=0.008, segs=6, normal=(0, 0, 1)))
    S.append(box((0.34, yd - r * 0.8 - 0.56, 0.22), bevel=0.014, loc=(0, (yd - r * 0.8 + 0.56) / 2, zd + 0.02), mat='metal_dark'))
    S.append(box((0.38, 0.035, 0.26), bevel=0.008, loc=(0, 0.60, zd + 0.02), mat='metal_bare'))
    if mk >= 2:                                         # armoured drum shroud (Mk III wraps further and gets a counter)
        a0, a1 = (20, 125) if mk == 2 else (-15, 150)
        sh = arc_plate(r + 0.02, th, a0, a1, L * 0.62, z=-L * 0.31, bevel=0.01)
        xform(sh, rot=(0, 90, 0))                       # lathe axis Z -> X, angle 90 deg = straight up
        xform(sh, loc=(0, yd, zd))
        S.append(sh)
    for sx in (-1, 1):                                  # coolant hoses up the neck
        S.append(hose([(sx * 0.22, -0.42, 0.94), (sx * 0.27, -0.52, 1.08), (sx * 0.2, -0.47, 1.22), (sx * 0.16, -0.38, 1.3)],
                      r=0.026, segs=6, pitch=0.035))
    info['roof'] = roof
    return S, G, SPIN, info


# =============================================================================================
# gun pods (pitch) and barrels
# =============================================================================================

def build_barrel(mk, c, x):
    """One recoiling barrel at ``x``: breech hidden in the pod at y = -0.36, muzzle at -tip."""
    tz, rb, tip = c['tz'], c['rb'], c['tip']
    y0 = -0.36
    L = tip + y0
    bk = 0.19                                           # muzzle brake length
    rk = rb + 0.022
    prof = [(0, 0), (rb + 0.01, 0), (rb + 0.01, 0.50), (rb, 0.54), (rb, L * 0.62), (rb + 0.012, L * 0.62 + 0.01, 0.004),
            (rb + 0.012, L * 0.62 + 0.05, 0.004), (rb - 0.004, L * 0.62 + 0.07), (rb - 0.004, L - bk - 0.02), (rb + 0.004, L - bk),
            (rk, L - bk + 0.014, 0.005), (rk, L - 0.012, 0.006), (rb * 0.66, L), (rb * 0.58, L - 0.10), (0, L - 0.10)]
    b = lathe(prof, 18, fillet_segs=2, mat='metal_heat')
    assign_faces(b, 'metal_dark', lambda p, n, f: p.z > L - bk - 0.002)
    assign_faces(b, 'carbon', lambda p, n, f: p.z > L - 0.11 and math.hypot(p.x, p.y) < rb * 0.62)
    ports = [rounded_box((rk * 3, 0.032, 0.022), 0.0105, segs=2, loc=(0, 0, L - bk + 0.046 + k * 0.044), rot=(90, 0, 0))
             for k in range(3)]
    cut(b, ports, mat='carbon')                         # brake ports through both sides
    xform(b, axis=(0, -1, 0), loc=(x, y0, tz))
    return b


def build_pod(mk, c):
    """Right-hand (+X) gun pod.  Returns (static parts, glow parts, barrels, muzzle points,
    eject point); the caller mirrors everything to the left."""
    tz, px, pw, th = c['tz'], c['pod_x'], c['pod_w'], c['plate']
    S, G, barrels, muzzles = [], [], [], []
    xo, xi = px + pw / 2, px - pw / 2
    ht, hb = (0.19, 0.20) if mk == 1 else ((0.20, 0.21) if mk == 2 else (0.215, 0.225))
    prof = [(POD_FRONT, -hb + 0.07), (POD_FRONT, ht - 0.085), (POD_FRONT + 0.17, ht), (0.30, ht), (POD_REAR, ht - 0.13),
            (POD_REAR, -hb + 0.08), (0.27, -hb), (POD_FRONT + 0.14, -hb)]
    core = extrude_polygon([(y, z + tz) for (y, z) in prof], pw, plane='YZ', loc=(px, 0, 0), mat='hull_secondary')
    port = (xo, 0.275, tz - 0.105)
    bn = (0.0, -0.4472, 0.8944)                         # normal of the pod's sloping brow

    def sel(cn, n, area):
        return not (n.z < -0.5 or n.x < -0.5 or n.y < -0.9)   # skip belly, inner wall, front face

    def holes(cn, n, to_local):
        if n.x > 0.9:                                   # outer wall: trunnion hub + ejection port
            u0, v0 = to_local((xo, 0, tz))
            u1, v1 = to_local(port)
            return [[(u0 + 0.135 * math.cos(2 * math.pi * i / 20), v0 + 0.135 * math.sin(2 * math.pi * i / 20)) for i in range(20)],
                    fillet_path(rect_points(0.17, 0.07, center=(u1, v1)), 0.015, 2, closed=True)]
        if n.z > 0.9:                                   # roof: three cooling slots at the back
            u0, v0 = to_local((px, 0.13, tz + ht))
            sl = min(0.22, pw - 0.13)
            return [fillet_path(rect_points(sl, 0.03, center=(u0, v0 + k * 0.06)), 0.012, 2, closed=True) for k in (-1, 0, 1)]
        return None
    plates = face_plates(core, inset=0.022, thickness=th - 0.002, chamfer=0.01, select=sel, holes=holes, cut=0.025, min_area=0.01)
    assign_faces(plates, 'hull_accent', lambda p, n, f: p.y < POD_FRONT + 0.16 and p.z > tz + 0.06)     # brow plate
    S.append(plates)
    bevel_edges(core, 0.014, 2)
    S.append(core)
    # dark liners behind the roof slots and the ejection port, deflector lip under the port
    S.append(box((min(0.26, pw - 0.09), 0.2, 0.01), loc=(px, 0.13, tz + ht + 0.004), mat='carbon'))
    S.append(box((0.01, 0.19, 0.09), loc=(xo + 0.004, port[1], port[2]), mat='carbon'))
    S.append(wedge((0.19, 0.045, 0.05), bevel=0.004, segs=1, rot=(180, 0, -90), loc=(xo + th + 0.018, port[1], port[2] - 0.035),
                   mat='metal_bare'))
    S.append(armor_plate(rect_points(0.20, 0.028), 0.004, 0.0, loc=(xo + th - 0.003, port[1], port[2] + 0.062), axis=(1, 0, 0),
                         mat='hazard'))
    # trunnion hub cap, bolts along the plate edges
    S.append(cylinder(0.125, 0.05, segs=20, bevel=0.01, axis=(1, 0, 0), loc=(xo + 0.02, 0, tz), mat='metal_dark'))
    S.append(cylinder(0.062, 0.03, segs=14, bevel=0.006, bevel_segs=1, axis=(1, 0, 0), loc=(xo + 0.05, 0, tz), mat='hull_accent'))
    S.append(bolt_circle(0.095, 8, r=0.011, loc=(xo + 0.045, 0, tz), axis=(1, 0, 0)))
    S.append(bolt_row((xo + th - 0.002, POD_FRONT + 0.07, tz - hb + 0.12), (xo + th - 0.002, POD_FRONT + 0.07, tz + ht - 0.13), 3,
                      r=0.01, normal=(1, 0, 0)))
    S.append(bolt_row((xo + th - 0.002, -0.24, tz - hb + 0.05), (xo + th - 0.002, 0.2, tz - hb + 0.05), 5, r=0.01, normal=(1, 0, 0)))
    # elevation sector gear on the inner wall (turns with the pod)
    S.append(tube(0.20, 0.15, 0.03, segs=12, arc=(200, 340), axis=(1, 0, 0), loc=(xi - 0.012, 0, tz), mat='metal_bare'))
    if mk >= 2:                                         # status strip on the brow, corner guard rail along the roof edge
        st = strip_light(min(pw - 0.13, 0.26), 0.03, 0.012)
        if mk == 2:
            xform(st, axis=bn, loc=(px, POD_FRONT + 0.085, tz + ht - 0.0425 + th))
        else:                                           # Mk III: the hood hides the brow, so the strip rides on the hood
            hn = (0.0, -0.4985, 0.8669)
            hp = (px, POD_FRONT - 0.115, tz + th + ht - 0.0896)
            S.append(armor_plate(cut_rect_points(pw - 0.05, 0.115, 0.025), 0.014, 0.006, loc=hp, axis=hn, mat='hull_accent'))
            xform(st, axis=hn, loc=off(hp, hn, 0.012))
            S.append(bolts([(sx * (pw / 2 - 0.035), sy * 0.082, 0) for sx in (-1, 1) for sy in (-1, 1)], r=0.011,
                           normal=(0, 0, 1), loc=off(hp, hn, 0.001), axis=hn))
        S.append(st)
        guard = extrude_polygon([(-0.11, 0.0), (-0.11, 0.03), (0.01, 0.03), (0.035, 0.005), (0.035, -0.11), (0.0, -0.11), (0.0, 0.0)],
                                0.50, plane='XZ', bevel=0.006, loc=(xo + th - 0.004, 0.02, tz + ht + th - 0.004), mat='hull_primary')
        S.append(guard)
        S.append(bolt_row((xo + th + 0.032, -0.16, tz + ht - 0.045), (xo + th + 0.032, 0.20, tz + ht - 0.045), 4, r=0.009,
                          normal=(1, 0, 0)))
    if mk == 3:                                         # mantlet hood over the sleeves, hazard lip
        hood = extrude_polygon([(POD_FRONT + 0.02, ht - 0.07), (POD_FRONT - 0.22, ht - 0.19), (POD_FRONT - 0.22, ht - 0.15),
                                (POD_FRONT - 0.02, ht - 0.035), (POD_FRONT + 0.14, ht + 0.045), (POD_FRONT + 0.16, ht + 0.01)],
                               pw + 0.05, plane='YZ', bevel=0.008, loc=(px, 0, tz + th), mat='hull_primary')
        assign_faces(hood, 'hazard', lambda p, n, f: p.y < POD_FRONT - 0.20 and n.y < -0.5)
        S.append(hood)
    for gx in c['guns']:
        x = px + gx
        rb = c['rb']
        # mantlet collar with bolts, slotted recoil sleeve, rear buffer
        S.append(lathe([(rb + 0.02, 0), (0.112, 0, 0.008), (0.112, 0.05, 0.008), (rb + 0.05, 0.085, 0.006), (rb + 0.02, 0.085)],
                       20, fillet_segs=2, cap=False, axis=(0, -1, 0), loc=(x, POD_FRONT + 0.005, tz), mat='metal_dark'))
        S.append(bolt_circle(0.09, 6, r=0.009, loc=(x, POD_FRONT - 0.047, tz), axis=(0, -1, 0)))
        sl = 0.34
        sleeve = tube(rb + 0.038, rb + 0.012, sl, segs=18, bevel=0.006, mat='metal_dark')
        slot = rounded_box((0.3, 0.02, sl * 0.6), 0.0095, segs=2, rot=(90, 0, 0))
        cut(sleeve, radial_array(slot, 3, angle=120, join=False), mat='carbon')
        xform(sleeve, axis=(0, -1, 0), loc=(x, POD_FRONT - 0.07 - sl / 2, tz))
        S.append(sleeve)
        if mk >= 2:                                     # cooling fins round the sleeve root
            S.append(ring_fins(rb + 0.036, rb + 0.062, 3, 0.03, segs=18, axis=(0, -1, 0), loc=(x, POD_FRONT - 0.125, tz),
                               mat='metal_dark'))
        if mk == 3:                                     # glowing collar at the sleeve mouth
            G.append(tube(rb + 0.046, rb + 0.02, 0.02, segs=18, axis=(0, -1, 0), loc=(x, POD_FRONT - 0.07 - sl - 0.006, tz),
                          mat='emissive_primary'))
        S.append(cylinder(0.07, 0.10, segs=14, bevel=0.012, axis=(0, 1, 0), loc=(x, POD_REAR + 0.04, tz), mat='metal_dark'))
        S.append(cylinder(0.045, 0.03, segs=12, bevel=0.006, bevel_segs=1, axis=(0, 1, 0), loc=(x, POD_REAR + 0.10, tz), mat='metal_bare'))
        barrels.append(build_barrel(mk, c, x))
        muzzles.append((x, -c['tip'], tz))
    return S, G, barrels, muzzles, (xo + 0.07, port[1], port[2])


# =============================================================================================
# assembly: geometry -> node tree
# =============================================================================================

def build(mk):
    c = CFG[mk]
    tz = c['tz']
    r = root(f'tower_sentry_mk{mk}')

    # ---- base (static) and its glows
    base = build_base(mk, c)
    glow_ring = extract_material(base, 'emissive_primary')
    glow_warn = extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_ring', glow_ring, parent=r, origin=(0, 0, 0.697))
    if glow_warn is not None:
        part('glow_warn', glow_warn, parent=r, origin=(0, 0, 0.45))

    # ---- yaw: turntable, head, drum
    S, G, SPIN, info = build_turret(mk, c)
    yaw_mesh = join(S)
    G.append(extract_material(yaw_mesh, 'emissive_primary'))        # sensor irises join the sight glow
    yaw = part('yaw', yaw_mesh, parent=r, origin=(0, 0, YAW_Z))
    part('glow_sight', G, parent=yaw, origin=(0, -0.44, tz + 0.15))
    empty('fx_vent', info['fx_vent'], parent=yaw)
    if SPIN:
        part('spin_radar', SPIN, parent=yaw, origin=info['spin_origin'], props={'axis': 'Z', 'speed': 2.4})

    # ---- pitch: right pod built, mirrored to the left, plus the trunnion shaft
    PS, PG, barrels, muzzles, eject = build_pod(mk, c)
    pod = mirror(join(PS), 'X')
    shaft = cylinder(0.075, 2 * c['pod_x'], segs=14, axis=(1, 0, 0), loc=(0, 0, tz), mat='metal_bare')
    pitch_mesh = join([pod, shaft])
    PG.append(extract_material(pitch_mesh, 'emissive_primary'))     # status strips (already mirrored)
    pitch = part('pitch', pitch_mesh, parent=yaw, origin=(0, 0, tz))
    extra = [mirrored(g, 'X') for g in PG[:-1]]
    glows = [g for g in PG + extra if g is not None]
    if glows:
        part('glow_pods', glows, parent=pitch, origin=(0, POD_FRONT, tz))
    # barrels + muzzles, numbered left to right
    pairs = []
    for b, m in zip(barrels, muzzles):
        pairs += [(b, m), (mirrored(b, 'X'), (-m[0], m[1], m[2]))]
    pairs.sort(key=lambda bm: bm[1][0])
    for i, (b, m) in enumerate(pairs, start=1):
        part(f'barrel{i}', b, parent=pitch, origin=(m[0], -0.36, tz))
        empty(f'muzzle{i}', m, parent=pitch)
    empty('fx_main', (0, -c['tip'], tz), parent=pitch)
    empty('fx_eject', eject, parent=pitch)
    empty('fx_eject2', (-eject[0], eject[1], eject[2]), parent=pitch)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_sentry_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0x2aa9c9, 0x33d6ff)                   # Sentry cyan (preview tint only)
        model = build(mk)
        finish(model, name, kind='tower', focus=(CFG[mk]['pod_x'] * 0.55, -0.8, CFG[mk]['tz'] - 0.02), zoom=2.3)
