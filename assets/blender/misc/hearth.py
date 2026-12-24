"""The Hearth, core housing  ->  public/models/hearth.glb

A reactor-shrine: stepped dais, twelve claw cradles for the Ember cores, six armoured containment ribs that arch up to an
open crown, and a gyroscope of three rings around the captive hearth-fire on the central focus column.

    .tools/blender/blender -b --python assets/blender/misc/hearth.py

    hearth
    |- base               dais, column, cradles, console
    |- ribs               six containment ribs, hoop and crown
    |- glow_fire          the hearth-fire (material ember)
    |- glow_cradles       amber cradle rings, status lights
    |- spin_gyro_outer {Z} -> gimbal_mid -> spin_gyro_mid {X} -> gimbal_inner -> spin_gyro_inner {Y}   pivots at the fire's centre
    |                     (the gimbal_* empties keep every spin node separate: the engine only drives the top one of a spin->spin chain)
    |- core_slot_0..11    ring r = 2.25 m at z = 1.38; ordered so that the first N slots are spread evenly around the ring
    `- fx_main (fire), fx_crown, fx_vent0..1
"""
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hearth_util import *  # noqa: E402,F401,F403

D = 0.56                    # dais deck height
SLOT_R, SLOT_Z = 2.25, 1.38
FIRE = (0.0, 0.0, 3.78)
SLOT_ORDER = (8, 2, 5, 11, 9, 3, 6, 0, 7, 1, 4, 10)       # slot k sits at 15 + 30 * SLOT_ORDER[k] degrees


def pol(r, a, z=0.0):
    return r * math.cos(math.radians(a)), r * math.sin(math.radians(a)), z


def sector(r0, r1, z0, z1, a0, a1, ch=0.012, segs=5, mat='hull_primary'):
    """Flat ring-sector plate."""
    return lathe([(r0, z0), (r1, z0), (r1, z1, ch), (r0, z1, ch)], segs, fillet_segs=1, closed=True, arc=(a0, a1), mat=mat)


def dais():
    S = [lathe([(0, 0), (3.5, 0), (3.5, .15, .03), (3.41, .24, .02), (3.33, .24), (3.33, .215), (3.25, .215), (3.25, .24), (3.02, .24), (2.93, .24),
                (2.88, D - .03, .02), (2.84, D, .02), (2.45, D), (2.05, D), (1.80, D, .01), (1.80, D - .07), (1.62, D - .07), (1.62, D, .01), (1.2, D), (0, D)],
               60, fillet_segs=1, mat='hull_secondary')]
    assign_faces(S[0], 'plate_trim', lambda c, n, f: math.hypot(c.x, c.y) > 2.95)
    S.append(tube(3.315, 3.265, .02, segs=60, loc=(0, 0, .222), mat='light_strip'))
    S.append(tube(1.745, 1.675, .02, segs=48, loc=(0, 0, D - .06), mat='light_strip'))
    for k in range(6):
        a = 30 + 60 * k
        front = a in (90, 270)
        # skirt armour on the outer riser
        S.append(lathe([(3.46, .02), (3.525, .02, .01), (3.525, .135, .01), (3.46, .135)], 9, fillet_segs=1, closed=True, arc=(a - 19, a + 19), mat='hull_primary'))
        if front:                       # two broad steps with grating treads and hazard nosing
            S.append(sector(2.86, 3.20, .20, .40, a - 17, a + 17, .014, mat='metal_dark'))
            S.append(sector(2.93, 3.13, .39, .408, a - 15.5, a + 15.5, .004, mat='grating'))
            S.append(sector(3.145, 3.192, .39, .409, a - 16, a + 16, .004, mat='hazard'))
            for s in (-1, 1):
                S.append(tapered_box((.44, .11, .42), top=(.72, .8), shift=(-.05, 0), bevel=.016, segs=1, loc=(0, 0, 0), mat='hull_primary'))
                xform(S[-1], rot=(0, 0, a + s * 19.0), loc=pol(3.06, a + s * 19.0, .43))
        else:                           # louvred armour on the inner riser
            p = arc_plate(2.93, .04, a - 18, a + 18, .27, z=.255, r_top=2.875, bevel=.01, mat='hull_primary')
            nrm = Vector(pol(1, a, .19)).normalized()
            cut_slots(p, pol(2.945, a, .385), nrm, size=(.62, .03), count=3, pitch=.062, depth=.035, mat='metal_dark')
            S.append(p)
            for d in (-15.5, 15.5):
                S.append(bolts([pol(2.96, a + d, .31), pol(2.93, a + d, .46)], r=.014, normal=nrm))
        for d in (-11, 11):
            S.append(bolt(.026, loc=pol(3.13, a + d, .24)))
    # deck plates: outer apron per slot, radial seams left dark
    for i in range(12):
        a = 15 + 30 * i
        S.append(sector(1.86, 2.80, D - .01, D + .022, a - 13.6, a + 13.6, .008, mat='plate_floor' if i % 2 else 'hull_primary'))
    return S


def cradle():
    """One cradle on +X; returns (solid, glow)."""
    x, z = SLOT_R, D + .02
    S = [lathe([(0, 0), (.43, 0), (.43, .035, .01), (.37, .06), (.30, .16), (.30, .225), (.27, .23), (.27, .265), (.30, .27), (.285, .31),
                (.22, .33), (.17, .285), (0, .285)], 20, fillet_segs=1, loc=(x, 0, z), mat='metal_dark')]
    for a in (60, 180, 300):
        S.append(cylinder(.02, .03, segs=6, loc=(x + .4 * math.cos(math.radians(a)), .4 * math.sin(math.radians(a)), z + .04), mat='metal_bare'))
    S.append(lathe([(0, .27), (.12, .27), (.12, .32, .02), (.07, .35), (0, .35)], 10, fillet_segs=1, loc=(x, 0, z), mat='copper'))
    G = [tube(.291, .262, .034, segs=20, loc=(x, 0, z + .2475), mat='emissive_secondary')]
    rib = Rib([(.24, .17), (.44, .25), (.535, .52), (.53, .80), (.425, 1.03)], 8)
    claw_ = [rib.plate(0, 1, lambda t: .105 - .055 * t, -.028, .018, .009, 5, mat='metal_bare'),
             rib.plate(.15, .74, lambda t: .175 - .095 * t, .004, .046, .011, 3, mat='hull_primary'),
             cylinder(.032, .13, segs=8, axis=(0, 1, 0), loc=rib.pt(.13), mat='metal_dark')]
    claw_ = join(claw_)
    radial_array(claw_, 3)
    S.append(xform(claw_, loc=(x, 0, z)))
    # feed: twin copper mains and a junction shoe into the light trench
    for y in (-.09, .09):
        S.append(pipe([(x - .33, y, z + .12), (x - .52, y, z + .12), (x - .60, y, z + .05), (1.30, y, z + .05)], .027, segs=6, mat='copper'))
    S.append(box((.09, .27, .09), bevel=.012, segs=1, loc=(1.90, 0, z + .045), mat='metal_dark'))
    G.append(box((.03, .10, .012), loc=(1.90, 0, z + .092), mat='emissive_secondary'))
    return join(S), join(G)


def column():
    S = [lathe([(0, D - .02), (1.42, D - .02), (1.42, D + .10, .02), (1.32, D + .16, .02), (1.24, D + .16), (.80, 1.42, .03), (.74, 1.48, .01), (.60, 1.50, .01),
                (.60, 1.60), (.50, 1.62), (.50, 2.0), (.60, 2.02), (.66, 2.08, .02), (.66, 2.16, .015), (.40, 2.24, .02), (.22, 2.26), (.16, 2.33, .01), (.12, 2.33), (0, 2.33)],
               34, fillet_segs=1, mat='metal_dark')]
    for k in range(6):                                      # conical armour petals with a glow seam between them
        a = 30 + 60 * k
        p = arc_plate(1.235, .045, a - 25, a + 25, .60, z=D + .19, r_top=.86, bevel=.012, segs=5, mat='hull_primary')
        nrm = Vector(pol(1, a, .6)).normalized()
        if k % 2 == 0:
            cut_slots(p, pol(1.08 + .035, a, 1.03), nrm, size=(.34, .034), count=3, pitch=.075, depth=.04, mat='metal_dark')
        else:
            inset_panel(p, pol(1.08 + .038, a, 1.03), (.40, .22), nrm, depth=.018, radius=0, mat='hull_accent')
        S.append(p)
        for d in (-20, 20):
            S.append(bolt(.017, axis=nrm, loc=pol(1.215 + .04, a + d, D + .245)))
        b = pol(1, a + 30)
        S.append(pipe([(b[0] * 1.215, b[1] * 1.215, D + .22), (b[0] * .885, b[1] * .885, 1.36)], .026, segs=5, mat='light_strip'))
    S.append(bolt_circle(1.365, 6, r=.02, loc=(0, 0, D + .125)))
    coil_ = [(.49, 1.63)]
    for i in range(5):
        z = 1.655 + .07 * i
        coil_ += [(.50, z), (.575, z + .008), (.595, z + .025), (.575, z + .042), (.50, z + .05)]
    S.append(lathe(coil_ + [(.49, 2.0)], 22, cap=False, mat='copper'))
    S.append(tube(.64, .55, .05, segs=28, bevel=.012, bevel_segs=1, loc=(0, 0, 1.55), mat='ceramic'))
    S.append(tube(.675, .645, .04, segs=36, loc=(0, 0, 2.115), mat='light_strip'))
    petal = Rib([(.56, 2.10), (.67, 2.24), (.61, 2.40)], 5)  # focus petals round the bearing
    p = join([petal.plate(0, 1, lambda t: .26 - .15 * t, -.016, .016, .008, 3, mat='metal_heat'),
              petal.plate(.12, .62, lambda t: .17 - .08 * t, .010, .030, .006, 1, mat='hull_primary')])
    radial_array(p, 6, start=30)
    S.append(p)
    S.append(cylinder(.085, .20, segs=18, bevel=.01, loc=(0, 0, 2.40), mat='metal_bare'))
    for k in range(6):                                      # coolant risers, petal seam -> coil stack
        a = 6 + 60 * k
        S.append(pipe([pol(.98, a, 1.20), pol(.86, a, 1.52), pol(.66, a, 1.70), pol(.47, a, 1.74)], .026, segs=6, fillet=.08, fillet_segs=2, mat='rubber'))
    return S


def ribs():
    """One containment rib on +X -> solid."""
    R = Rib([(3.10, .30), (3.25, 1.5), (3.14, 2.95), (2.62, 4.25), (1.56, 5.46)], 14)
    taper = lambda a, b: (lambda t: a + (b - a) * t)
    S = [R.plate(0, 1, taper(.36, .20), taper(-.20, -.11), .02, .02, 9, mat='metal_dark'),
         R.plate(.02, .99, taper(.56, .32), -.06, .035, .014, 9, mat='hull_secondary')]
    cuts = [(.10, .285), (.315, .50), (.53, .715), (.745, .965)]
    for k, (a, b) in enumerate(cuts):                       # overlapping outer armour
        S.append(R.plate(a, b, taper(.70, .40), .028, taper(.135, .10), .022, 3, mat='hull_primary'))
        m, h = (a + b) / 2, (b - a) / 2
        if k in (1, 3):
            S.append(R.plate(m - h * .62, m + h * .62, taper(.24, .14), .09, taper(.151, .115), .006, 3, mat='hull_accent'))
        else:
            S.append(R.plate(m - h * .66, m + h * .66, .05, .09, taper(.150, .115), .005, 3, mat='metal_dark'))
            for s in (-1, 1):
                S.append(bolts([R.pt(t, .131 - .035 * t, s * (.28 - .13 * t)) for t in (a + .022, b - .022)], r=.022, normal=R.normal(m)))
        for s in (-1, 1):                                   # side cheeks
            S.append(R.plate(a + .012, b - .012, taper(.036, .028), -.15, .015, .009, 2, y=s * (.285 - .12 * m), mat='hull_primary' if k % 2 else 'metal_dark'))
    for t in (.30, .515, .73):                              # knuckles in the armour gaps
        w = .62 - .24 * t
        S.append(cylinder(.092 - .02 * t, w + .1, segs=14, bevel=.014, bevel_segs=1, axis=(0, 1, 0), loc=R.pt(t, .0), mat='metal_bare'))
        for s in (-1, 1):
            S.append(cylinder(.05, .03, segs=6, axis=(0, s, 0), loc=R.pt(t, 0, s * (w / 2 + .058)), mat='metal_dark'))
    S.append(R.plate(.15, .90, taper(.09, .07), taper(-.207, -.122), taper(-.16, -.09), .006, 7, mat='light_strip'))
    for s in (-1, 1):                                       # conduits down both flanks
        S.append(pipe([R.pt(.05 + .058 * i, -.185 + .004 * i, s * (.225 - .0075 * i)) for i in range(12)], .028, segs=6, mat='copper' if s > 0 else 'rubber'))
        for t in (.2, .42, .62):
            S.append(box((.085, .07, .07), axis=R.normal(t), loc=R.pt(t, -.165, s * (.215 - .11 * t)), mat='metal_bare'))
    # foot: armoured shoe, hydraulic strut to the deck, anchor bolts
    foot = tapered_box((.64, .80, .52), top=(.72, .84), shift=(0, 0), loc=(3.10, 0, .47), mat='hull_secondary')
    pl = face_plates(foot, inset=.03, thickness=.032, chamfer=.01, cut=.05, segs=1, min_area=.03, select=lambda c, n, a: abs(n.z) < .6, mat='hull_primary')
    bevel_edges(foot, .018, 1)
    S += [foot, pl]
    S.append(rounded_box((.74, .94, .06), .08, segs=2, bevel=.014, bevel_segs=1, loc=(3.09, 0, .262), mat='metal_dark'))
    for s in (-1, 1):
        S.append(bolts([(2.80, s * .40, .29), (3.10, s * .41, .29), (3.36, s * .40, .29)], r=.032))
        S.append(armor_plate(rect_points(.30, .07), .006, .002, loc=(3.10, s * .423, .36), axis=(0, s, .246), mat='hazard'))
    S.append(box((.16, .30, .11), bevel=.014, segs=1, loc=(2.62, 0, D + .06), mat='metal_dark'))
    a, b = Vector((2.62, 0, D + .10)), Vector(R.pt(.285, -.16))
    S += [cylinder(.07, segs=12, bevel=.012, bevel_segs=1, between=(a, a.lerp(b, .58)), mat='metal_dark'), cylinder(.082, segs=12, bevel=.01, bevel_segs=1, between=(a.lerp(b, .54), a.lerp(b, .61)), mat='hull_accent'),
          cylinder(.04, segs=10, between=(a.lerp(b, .5), b), mat='metal_bare'), cylinder(.075, .16, segs=10, axis=(0, 1, 0), loc=b, mat='metal_dark')]
    S.append(cylinder(.06, .06, segs=12, axis=R.normal(.07), loc=R.pt(.07, .06), mat='metal_dark'))
    S.append(lathe([(0, 0), (.046, 0), (.040, .035), (0, .055)], 10, axis=R.normal(.07), loc=R.pt(.07, .088), mat='emissive_secondary'))
    # finial: swept blade that carries the line of the rib up past the crown
    f = extrude_polygon([(1.30, 5.52), (1.98, 5.16), (2.02, 5.30), (1.78, 5.66), (1.62, 6.30), (1.53, 6.36), (1.46, 5.98)], .13, plane='XZ', fillet=.02, fillet_segs=1, bevel=.022, segs=1, mat='hull_primary')
    S.append(f)
    S.append(extrude_polygon([(1.52, 5.72), (1.70, 5.60), (1.575, 6.14), (1.545, 6.14)], .148, plane='XZ', mat='hull_accent'))
    # containment emitter aimed at the fire
    d = (Vector(FIRE) - Vector((1.36, 0, 5.38))).normalized()
    p0 = Vector((1.40, 0, 5.43))
    S.append(lathe([(0, 0), (.10, 0, .01), (.10, .12, .015), (.075, .14), (.075, .20), (.09, .21, .008), (.09, .25, .008), (.05, .36, .01), (.026, .48, .008), (0, .48)],
                   12, fillet_segs=1, axis=d, loc=p0, mat='metal_heat'))
    S.append(tube(.09, .07, .05, segs=12, axis=d, loc=p0 + d * .17, mat='emissive_secondary'))
    return join(S), R


def crown(R):
    S = [lathe([(1.27, 5.36), (1.56, 5.36, .02), (1.66, 5.48, .02), (1.58, 5.60, .02), (1.33, 5.60, .02), (1.27, 5.54, .015)], 48, fillet_segs=1, closed=True, mat='hull_secondary')]
    S.append(tube(1.274, 1.25, .06, segs=48, loc=(0, 0, 5.46), mat='light_strip'))
    for k in range(6):
        a = 30 + 60 * k
        S.append(sector(1.35, 1.58, 5.59, 5.632, a - 21, a + 21, .012, mat='hull_primary'))
        S.append(sector(1.44, 1.49, 5.62, 5.638, a - 12, a + 12, .004, mat='hull_accent'))
        S.append(bolts([pol(1.465, a - 17.5, 5.63), pol(1.465, a + 17.5, 5.63)], r=.018))
        S.append(arc_plate(1.655, .035, a - 20, a + 20, .13, z=5.36, bevel=.01, segs=4, mat='hull_primary'))
        S.append(box((.18, .34, .15), bevel=.018, segs=1, loc=(1.64, 0, 5.49), mat='metal_dark'))
        xform(S[-1], rot=(0, 0, a))
    # hoop tying the ribs together
    x, _, z = R.pt(.62, -.02)
    S.append(torus(x, .042, 48, 6, loc=(0, 0, z), mat='metal_bare'))
    for k in range(12):
        S.append(cylinder(.066, .16, segs=8, axis=(0, 1, 0), loc=(x, 0, z), mat='metal_dark'))
        xform(S[-1], rot=(0, 0, 15 + 30 * k - 0))
    return S


def console():
    """Warden's lectern on the front edge of the deck, between slots 7 and 8 (faces outwards to -Y)."""
    y = -2.66
    S = [tapered_box((.36, .22, .52), top=(.72, .7), bevel=.014, loc=(0, y, D + .26), mat='hull_secondary'),
         armor_plate(cut_rect_points(.22, .34, .03), .02, .006, loc=(0, y - .092, D + .24), axis=(0, -1, .13), mat='hull_primary'),
         tapered_box((.58, .34, .07), top=(.94, .9), bevel=.014, axis=(0, -.5, 1), loc=(0, y - .02, D + .56), mat='hull_primary'),
         armor_plate(cut_rect_points(.46, .23, .03), .008, .002, axis=(0, -.5, 1), loc=(0, y - .037, D + .590), mat='screen'),
         handle((-.24, y - .19, D + .52), (.24, y - .19, D + .52), standoff=.05, r=.012, normal=(0, -1, .1))]
    return S


def fire():
    """The hearth-fire: a small star drawn out along the polar axis, with arcing prominences."""
    S = [lathe([(0, -.98), (.03, -.80), (.075, -.62), (.19, -.46), (.38, -.28), (.465, -.10), (.48, 0), (.465, .10), (.38, .28), (.18, .50), (.07, .70), (.03, .92), (0, 1.15)],
               18, smooth=180, loc=FIRE, mat='ember')]
    rnd = random.Random(4)
    for k in range(6):
        a0, el = 360 * k / 6 + rnd.uniform(-12, 12), rnd.uniform(-35, 35)
        d = Vector((math.cos(math.radians(a0)) * math.cos(math.radians(el)), math.sin(math.radians(a0)) * math.cos(math.radians(el)), math.sin(math.radians(el))))
        t = d.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 1))).normalized()
        h, w = rnd.uniform(.58, .68), rnd.uniform(.12, .2)
        pts = [Vector(FIRE) + v for v in ((d - t * w * 1.6) * .42, d * h * .88 - t * w, d * h, d * h * .88 + t * w, (d + t * w * 1.6) * .42)]
        S.append(pipe(pts, lambda u: .016 - .008 * math.sin(math.pi * u), segs=5, curve=True, samples=3, smooth=180, mat='ember'))
    return S


if __name__ == '__main__':
    reset_scene(seed=7)
    signature(0xffa53a)
    r = root('hearth')
    S = dais() + column() + console()
    c, g = cradle()
    radial_array(c, 12, start=15)
    radial_array(g, 12, start=15)
    base = part('base', S + [c], parent=r)
    rib, R = ribs()
    radial_array(rib, 6)
    rb = join([rib] + crown(R))
    clean(rb, 1e-5)
    G = [g, extract_material(rb, 'emissive_secondary')]
    part('ribs', rb, parent=r)
    part('glow_cradles', G, parent=r)
    part('glow_fire', fire(), parent=r, origin=FIRE)
    # gyroscope: each ring hangs on the pivots of the previous one
    outer = part('spin_gyro_outer', gyro_ring(1.27, .24, .095, 4, loc=FIRE, axis=(0, 1, 0), spin=90, segs=52), parent=r, origin=FIRE, props={'axis': 'Z', 'speed': 0.45})
    mid = part('spin_gyro_mid', gyro_ring(1.03, .18, .08, 3, loc=FIRE, axis=(0, 0, 1), spin=0, segs=48, gap=20), parent=empty('gimbal_mid', FIRE, parent=outer), origin=FIRE, props={'axis': 'X', 'speed': -0.7})
    part('spin_gyro_inner', gyro_ring(.82, .13, .06, 4, loc=FIRE, axis=(1, 0, .6), spin=0, segs=40, gap=14, plate_mat='copper', accent=None), parent=empty('gimbal_inner', FIRE, parent=mid), origin=FIRE,
         props={'axis': 'Y', 'speed': 1.1})
    for i, k in enumerate(SLOT_ORDER):
        empty(f'core_slot_{i}', pol(SLOT_R, 15 + 30 * k, SLOT_Z), parent=r)
    empty('fx_main', FIRE, parent=r)
    empty('fx_crown', (0, 0, 5.6), parent=r)
    empty('fx_vent0', pol(2.95, 30, .42), parent=r)
    empty('fx_vent1', pol(2.95, 210, .42), parent=r)
    finish(r, 'hearth', kind='misc', focus=(.75, -2.2, 1.2), zoom=2.6,
           views=(dict(VIEWS['hero'], yaw=14), 'side', dict(VIEWS['top'], yaw=20), 'detail'))
