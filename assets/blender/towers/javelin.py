"""Javelin tower, Mk I / II / III  ->  public/models/tower_javelin_mk{1,2,3}.glb

Anti-air missile battery: a boxy launcher pod (2 x 3 cells, Mk III 3 x 4) rides between two yoke
arms on a slewing deck; a search radar turns on a mast behind it.  The chassis stands on four
outrigger jacks and carries reload canisters on both flanks.

    .tools/blender/blender -b --python assets/blender/towers/javelin.py -- --only mk3

Node tree
    tower_javelin_mk<n>
    |- base, glow_ring, glow_warn
    `- yaw                    deck, yoke, electronics bustle, mast     pivot (0, 0, YAW_Z)
       |- glow_yaw            status strips on yoke and bustle
       |- spin_dish           search radar                             {axis: Z}
       |  `- glow_feed        feed horn
       |- fx_vent             bustle exhaust
       `- pitch               pod shroud, trunnion, nozzles            pivot (0, PY, pz)
          |- anim_rack        the cell block slides out when locking   {slide, Y, -0.14}
          |  |- glow_cells    launch-tube collars
          |  `- muzzle1..N    one per cell, row by row from the top left
          |- anim_flap1..2    roof cooling flaps (Mk II+)              {hinge, X, 38}
          |- glow_pod         roof strips, flap bays
          |- glow_heat        exhaust throats
          `- fx_main, fx_exhaust
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
from lib import *  # noqa: E402,F401,F403
from _towers_b_kit import off, ram, beacon  # noqa: E402

CFG = {
    1: dict(cols=3, rows=2, cell=0.385, wall=0.115, pz=1.90, front=0.74, rear=0.56, dish=0.33, mast=0.74, jx=1.20, jy=0.90,
            pad=0.165, cans=[(0.99, 0.30), (0.99, 0.57)], plate=0.026),
    2: dict(cols=3, rows=2, cell=0.425, wall=0.13, pz=2.00, front=0.82, rear=0.60, dish=0.41, mast=0.84, jx=1.20, jy=0.90,
            pad=0.175, cans=[(0.99, 0.30), (0.99, 0.57), (1.23, 0.30)], plate=0.030),
    3: dict(cols=4, rows=3, cell=0.375, wall=0.13, pz=2.16, front=0.88, rear=0.62, dish=0.48, mast=1.02, jx=1.31, jy=0.96,
            pad=0.20, cans=[(0.99, 0.30), (0.99, 0.57), (1.25, 0.30), (1.25, 0.57)], plate=0.034),
}
YAW_Z = 0.86
PY = -0.06                      # trunnion y
DECK = 1.00                     # top of the slewing deck


def dims(c):
    return c['cols'] * c['cell'] / 2 + c['wall'], c['rows'] * c['cell'] / 2 + c['wall']


# ============================================================================================= base
def canister(length, r):
    """Sealed reload canister along Y, centred on the origin."""
    h = length / 2
    o = lathe([(0, -h - .03), (r * .45, -h - .03), (r * .55, -h), (r + .014, -h), (r + .014, -h + .07), (r, -h + .08), (r, -h + .20),
               (r + .004, -h + .202), (r + .004, -h + .30), (r, -h + .302), (r, h - .08), (r + .014, h - .07), (r + .014, h), (r * .55, h),
               (r * .45, h + .03), (0, h + .03)], 16, mat='hull_primary')
    bevel_edges(o, .007, 1, 60, select=lambda m, d, e: math.hypot(m.x, m.y) > r + .010)
    assign_faces(o, 'metal_dark', lambda p, n, f: abs(p.z) > h - .078)
    assign_faces(o, 'hull_accent', lambda p, n, f: -h + .2 < p.z < -h + .301)
    P = [o, bolt_circle(r * .78, 4, r=.012, loc=(0, 0, h)), bolt_circle(r * .78, 4, r=.012, loc=(0, 0, -h), axis=(0, 0, -1))]
    return xform(join(P), axis=(0, 1, 0))


def build_base(mk, c):
    S = []
    # ---- skid slab + chassis hull with plates
    S.append(extrude_polygon(cut_rect_points(1.86, 2.44, .34), .085, bevel=.014, mat='metal_dark'))
    hull = extrude_polygon(cut_rect_points(1.60, 2.22, .30), .37, loc=(0, 0, .075), mat='hull_secondary')

    def sel(p, n, a):
        return n.z > .9 or (abs(n.x) < .95 and n.z > -.5)

    def holes(p, n, to_local):
        if n.z > .9:
            return [[(.70 * math.cos(math.radians(a)), .70 * math.sin(math.radians(a))) for a in range(0, 360, 10)]]
    pl = face_plates(hull, inset=.028, thickness=c['plate'], chamfer=.010, select=sel, holes=holes, cut=.03)
    top = .445 + c['plate']
    panel_lines(pl, [[(-.8, s * .82, top), (.8, s * .82, top)] for s in (-1, 1)], normal=(0, 0, 1), width=.012, depth=.012)
    S.append(pl)
    bevel_edges(hull, .016, 2)
    S.append(hull)
    yf = -1.11 - c['plate']
    # front: status lamps bar, slots; rear: heat sink, power socket and hoses
    S.append(armor_plate(cut_rect_points(.62, .13, .03), .014, .005, loc=(0, yf + .003, .30), axis=(0, -1, 0), mat='hull_accent'))
    S.append(strip_light(.44, .045, .014, loc=(0, yf - .009, .30), axis=(0, -1, 0)))
    for k in range(4):
        S.append(box((.09, .02, .026), bevel=.004, segs=1, loc=(-.27 + k * .18, yf + .002, .16), mat='carbon'))
    S.append(heat_sink((.56, .22, .09), fins=9, loc=(0, -yf - .004, .28), axis=(0, 1, 0)))
    for sx in (-1, 1):
        S.append(hose([(sx * .36, -yf - .03, .24), (sx * .40, 1.20, .30), (sx * .42, 1.10, .50), (sx * .42, .92, .56), (sx * .40, .72, .60)], r=.028, segs=6, pitch=.05))
        S.append(bolts([(sx * .72, s * .78 + d, top - .001) for s in (-1, 1) for d in (-.03, .10)], r=.013))
        S.append(armor_plate(rect_points(.30, .06), .006, .002, segs=1, loc=(sx * .36, -1.0, top - .001), mat='hazard'))
    # ---- pedestal with light ring, bearing race and ring gear
    S.append(lathe([(.60, .40), (.80, .40, .012), (.80, .50, .012), (.735, .56, .01), (.735, .615), (.712, .62), (.712, .675), (.735, .68),
                    (.735, .74, .008), (.60, .74)], 48, fillet_segs=2, cap=False, mat='hull_secondary'))
    S.append(tube(.727, .69, .044, segs=48, loc=(0, 0, .6475), mat='emissive_primary'))
    S.append(bolt_circle(.768, 12, r=.013, loc=(0, 0, .53), start=11))
    S.append(lathe([(.60, .73), (.80, .73, .008), (.80, .765, .008), (.765, .77), (.765, YAW_Z), (.60, YAW_Z)], 48, fillet_segs=1, cap=False, mat='metal_dark'))
    S.append(gear_ring(.765, teeth=40, depth=.032, height=.05, width=.03, loc=(0, 0, .80), mat='metal_bare'))
    # ---- outriggers: box beam, sleeve, vertical jack, pad (built at +x, -y, mirrored)
    jx, jy, pr = c['jx'], c['jy'], c['pad']
    L = []
    L.append(box((jx - .60, .20, .17), bevel=.014, loc=((jx + .60) / 2, -jy, .335), mat='metal_dark'))
    L.append(box((.26, .27, .24), bevel=.018, loc=(.80, -jy, .335), mat='hull_secondary'))
    L.append(armor_plate(cut_rect_points(.25, .25, .035), c['plate'] + .004, .010, loc=(.80, -jy, .453), mat='hull_primary'))
    L.append(armor_plate(cut_rect_points(jx - 1.02, .17, .02), .018, .006, loc=((jx + .87) / 2, -jy, .419), mat='hull_accent'))
    L.append(lathe([(.05, .17), (.098, .17, .01), (.098, .60, .012), (.075, .625), (.075, .66, .008), (0, .66)], 16, fillet_segs=1, loc=(jx, -jy, 0), mat='hull_primary'))
    L.append(tube(.108, .09, .05, segs=16, bevel=.006, bevel_segs=1, loc=(jx, -jy, .245), mat='metal_dark'))
    L.append(tube(.108, .09, .05, segs=16, bevel=.006, bevel_segs=1, loc=(jx, -jy, .53), mat='metal_dark'))
    L.append(cylinder(.052, .16, segs=14, loc=(jx, -jy, .14), mat='metal_bare'))
    pad = lathe([(0, 0), (pr, 0, .01), (pr, .04, .01), (.10, .085, .01), (.07, .085), (.07, .11), (0, .11)], 20, fillet_segs=2, loc=(jx, -jy, 0), mat='metal_dark')
    assign_faces(pad, 'hazard', lambda p, n, f: n.z > .25 and .03 < p.z < .083)
    L.append(pad)
    L.append(ram((.78, -jy + .17, .40), (jx - .02, -jy + .13, .50), r=.028, segs=8, axis=(0, 1, 0)))
    if mk >= 2:
        L.append(beacon(.034, loc=(jx, -jy, .655)))
    leg = mirror(mirror(join(L), 'X'), 'Y')
    S.append(leg)
    # ---- reload canisters in cradles on both flanks
    R = []
    for x, z in c['cans']:
        R.append(xform(canister(1.12, .112), loc=(x, 0, z)))
    xo = max(x for x, z in c['cans']) + .135
    zt = .57 if any(z > .5 and x > 1.1 for x, z in c['cans']) else .30
    for y in (-.36, .36):
        R.append(extrude_polygon([(.76, .12), (xo - .03, .12), (xo, .15), (xo, zt + .02), (xo - .05, zt + .02), (xo - .05, .17), (.76, .17)], .06, plane='XZ', bevel=.006,
                                 segs=1, loc=(0, y, 0), mat='metal_dark'))
        for x, z in c['cans']:
            R.append(tube(.125, .108, .05, segs=14, axis=(0, 1, 0), loc=(x, y, z), mat='metal_bare'))
            R.append(box((.05, .055, .05), bevel=.006, segs=1, loc=(x - .10, y, z + .10), mat='metal_dark'))
    R.append(box((.06, .5, .16), bevel=.01, segs=1, loc=(.80, 0, .57), mat='metal_dark'))
    S.append(mirror(join(R), 'X'))
    return join(S)


# ============================================================================================= yaw
def build_yaw(mk, c):
    S, G = [], []
    hw, hh = dims(c)
    pz, th = c['pz'], c['plate']
    xi = hw + .055                                      # inner face of the yoke arms
    tw = .15 + .01 * mk
    xo = xi + tw
    # ---- turntable + deck
    S.append(lathe([(.30, YAW_Z), (.77, YAW_Z), (.77, .90, .01), (.66, .93), (.30, .93)], 48, fillet_segs=1, cap=False, mat='metal_dark'))
    deck = extrude_polygon(cut_rect_points(2 * xo + .04, 1.26, .20), DECK - .915, loc=(0, .03, .915), mat='hull_secondary')
    S.append(armor_plate(cut_rect_points(2 * xi - .06, .30, .05), .022, .008, loc=(0, -.42, DECK - .002), mat='hull_primary'))
    S.append(armor_plate(rect_points(2 * xi - .16, .05), .006, .002, segs=1, loc=(0, -.50, DECK + .019), mat='hazard'))
    bevel_edges(deck, .018, 2)
    S.append(deck)
    for sx in (-1, 1):
        S.append(bolts([(sx * (xi - .10), -.33, DECK + .019), (sx * (xi - .28), -.33, DECK + .019)], r=.012))
    # front lip light under the pod
    S.append(armor_plate(cut_rect_points(.74, .075, .02), .012, .004, loc=(0, -.60 + .002, .957), axis=(0, -1, 0), mat='metal_dark'))
    G.append(box((.60, .012, .03), bevel=.004, segs=1, loc=(0, -.614, .957), mat='emissive_primary'))
    # ---- yoke arm (built at +X, mirrored)
    A = []
    R = .235
    prof = [(-.50, DECK - .01), (.56, DECK - .01), (.56, DECK + .16)] + arc_points(R, -12, 192, 12, (PY, pz)) + [(-.50, DECK + .22)]
    arm = extrude_polygon(prof, tw, plane='YZ', loc=((xi + xo) / 2, 0, 0), mat='hull_secondary')
    mid = (DECK + pz) / 2

    def sel(p, n, a):
        return n.x > .9 or (abs(n.x) < .1 and n.z < .5 and a > .05 and n.z > -.6)

    def holes(p, n, to_local):
        if n.x > .9:
            u, v = to_local((xo, PY, pz))
            return [[(u + .150 * math.cos(math.radians(a)), v + .150 * math.sin(math.radians(a))) for a in range(0, 360, 15)]]
    pl = face_plates(arm, inset=.026, thickness=th, chamfer=.010, select=sel, holes=holes)
    zc = pz - .33
    panel_lines(pl, [[(xo + th, -.6, zc), (xo + th, .6, zc)]], normal=(1, 0, 0), width=.012, depth=.012)
    cut_slots(pl, (xo + th, .15, DECK + .20), (1, 0, 0), size=(.30, .034), count=3, pitch=.066, depth=.03, mat='carbon')
    assign_faces(pl, 'hull_accent', lambda p, n, f: p.x > xo + th * .3 and n.x > .9 and p.z > zc + .008)
    A.append(pl)
    bevel_edges(arm, .014, 2)
    A.append(arm)
    A.append(cylinder(.142, .07, segs=24, bevel=.012, axis=(1, 0, 0), loc=(xo + .02, PY, pz), mat='metal_dark'))
    A.append(cylinder(.070, .05, segs=16, bevel=.010, axis=(1, 0, 0), loc=(xo + .06, PY, pz), mat='metal_bare'))
    A.append(bolt_circle(.108, 8, r=.012, loc=(xo + .054, PY, pz), axis=(1, 0, 0)))
    A.append(tube(.19, .10, .05, segs=24, bevel=.006, bevel_segs=1, axis=(1, 0, 0), loc=(xi - .012, PY, pz), mat='metal_dark'))
    A.append(bolts([(xo + th - .001, y, DECK + .07) for y in (-.42, -.20, .02, .24, .46)], r=.012, normal=(1, 0, 0)))
    # elevation drive: motor + pinion under the trunnion on the inside, gusset, status strip on the leading edge
    A.append(cylinder(.075, .26, segs=16, bevel=.01, axis=(1, 0, 0), loc=(xi - .11, .02, DECK + .15), mat='metal_dark'))
    A.append(ring_fins(.07, .092, 3, .045, segs=14, axis=(1, 0, 0), loc=(xi - .11, .02, DECK + .15), mat='metal_dark'))
    A.append(box((.22, .18, .10), bevel=.012, loc=(xi - .11, .02, DECK + .04), mat='hull_secondary'))
    d = ((PY - R) - (-.50), pz - (DECK + .22))
    ln = math.hypot(*d)
    n = (0, -d[1] / ln, d[0] / ln)
    m = ((xi + xo) / 2, (-.50 + PY - R * .97) / 2, (DECK + .22 + pz) / 2)
    st = armor_plate(rect_points(.035, ln * .46), .010, .003, segs=1, mat='emissive_primary')
    G += [mirror(xform(st, axis=n, loc=off(m, n, th - .002)), 'X')]
    A.append(hose([(xo + .02, .62, DECK - .02), (xo + .10, .55, DECK + .14), (xo + .10, .40, DECK + .45), (xo + .075, .20, pz - .24), (xo + .03, PY + .12, pz - .08)], r=.026,
                  segs=6, pitch=.05))
    if mk >= 2:                                         # knee armour over the arm's foot
        A.append(extrude_polygon([(-.56, DECK + .02), (-.30, DECK + .02), (-.36, DECK + .30), (-.56, DECK + .22)], tw + .11, plane='YZ', bevel=.012,
                                 loc=((xi + xo) / 2, 0, 0), mat='hull_primary'))
        A.append(armor_plate(cut_rect_points(tw + .01, .10, .02), .010, .004, loc=((xi + xo) / 2, -.558, DECK + .12), axis=(0, -1, 0), mat='hull_accent'))
    if mk == 3:                                         # phased-array panels on top of the arms, facing forward / up
        ax = (.35, -.80, .50)
        pc = (xo - .02, PY - .04, pz + .44)
        A.append(cylinder(.045, between=((xo - .06, PY + .06, pz + .18), (xo - .05, PY + .06, pz + .42)), segs=12, mat='metal_dark'))
        A.append(box((.12, .10, .12), bevel=.012, loc=(xo - .05, PY + .06, pz + .40), mat='metal_dark'))
        A.append(armor_plate(cut_rect_points(.34, .40, .06), .055, .012, axis=ax, loc=pc, mat='hull_primary'))
        nn = V(ax).normalized()
        A.append(armor_plate(cut_rect_points(.28, .34, .05), .006, .002, segs=1, axis=ax, loc=off(pc, nn, .054), mat='carbon'))
        g = join([rounded_box((.036, .036, .008), .006, segs=1, loc=(-.09 + i * .06, -.12 + j * .06, 0), mat='emissive_primary') for i in range(4) for j in range(5)
                  if (i + j) % 2 == 0])
        G.append(mirror(xform(g, axis=ax, loc=off(pc, nn, .061)), 'X'))
    S.append(mirror(join(A), 'X'))
    # ---- blast deflector behind the exhaust: concave ribbed plate
    w = 2 * xi - .10
    bl = extrude_polygon([(.18, DECK - .01), (.60, DECK - .01), (.60, DECK + .22), (.55, DECK + .22), (.48, DECK + .10), (.36, DECK + .035), (.18, DECK + .02)], w, plane='YZ',
                         bevel=.006, segs=1, mat='metal_heat')
    S.append(bl)
    # ---- electronics bustle + radar mast at the back
    by = 1.10
    bw = .84 + .10 * mk
    bus = extrude_polygon([(.58, .90), (1.28, .90), (1.40, 1.00), (1.40, 1.26), (1.30, 1.36), (.66, 1.36), (.58, 1.28)], bw, plane='YZ', mat='hull_secondary')
    S.append(face_plates(bus, inset=.024, thickness=th, chamfer=.010, cut=.03, min_area=.03, select=lambda p, n, a: n.z > -.3 and n.y > -.5))
    bevel_edges(bus, .014, 2)
    S.append(bus)
    for sx in (-1, 1):
        S.append(vent((.34, .16), slats=4, depth=.03, loc=(sx * (bw / 2 + th - .012), .98, 1.13), axis=(sx, 0, 0)))
        G.append(box((.20, .012, .034), bevel=.004, segs=1, loc=(sx * (bw / 2 - .22), 1.40 + th + .002, 1.13), mat='emissive_primary'))
        S.append(bolts([(sx * (bw / 2 - .07), y, 1.36 + th - .001) for y in (.74, 1.0)], r=.012))
    S.append(armor_plate(cut_rect_points(.26, .15, .02), .012, .004, loc=(0, 1.40 + th - .002, 1.13), axis=(0, 1, 0), mat='screen'))
    S.append(antenna(.50 + .10 * mk, loc=(-bw / 2 + .10, 1.22, 1.36 + th)))
    zt = pz + c['mast']
    S.append(lathe([(.15, 1.36), (.15, 1.42, .008), (.10, 1.44), (.085, 1.52), (.075, zt - .16), (.10, zt - .15, .006), (.10, zt - .04, .008), (0, zt - .04)], 20, fillet_segs=1,
                   loc=(0, by, 0), mat='metal_dark'))
    S.append(tube(.105, .07, .07, segs=20, bevel=.008, bevel_segs=1, loc=(0, by, (pz + zt) / 2 - .1), mat='hull_accent'))
    S.append(bolt_circle(.125, 8, r=.011, loc=(0, by, 1.42)))
    for sx in (-1, 1):                                  # mast struts, wave guide
        S.append(cylinder(.022, between=((sx * .30, by + .02, 1.36), (sx * .06, by, (pz + zt) / 2 - .1)), segs=8, mat='metal_bare'))
    S.append(pipe([(.09, by + .11, 1.36), (.09, by + .11, 1.7), (.03, by + .095, 1.8), (.03, by + .095, zt - .1)], .014, segs=6, fillet=.05, fillet_segs=2, mat='copper'))
    return S, G, (0, by, zt)


def build_dish(mk, c, o):
    """Search radar around the mast head ``o`` (parabolic dish looking along -Y, tilted up)."""
    r = c['dish']
    S, G = [], []
    k = .30 * r                                         # depth
    prof = [(0, 0)] + [(r * t, k * t * t) for t in (.2, .4, .6, .8, .97)] + [(r, k * 1.02), (r + .006, k * .98), (r * .8, k * .64 - .028), (r * .5, k * .25 - .03), (.05, -.03), (0, -.03)]
    d = lathe(prof, 40, mat='hull_primary')
    assign_faces(d, 'hull_accent', lambda p, n, f: math.hypot(p.x, p.y) > r * .80 and n.z > 0)
    assign_faces(d, 'metal_dark', lambda p, n, f: math.hypot(p.x, p.y) < r * .22 or n.z < 0)
    D = [d, torus(r, .012, segs=40, ring_segs=6, loc=(0, 0, k), mat='metal_bare')]
    rib = extrude_polygon([(.05, -.075), (r * .55, k * .3 - .055), (r * .92, k * .85 - .03), (r * .92, k * .85), (.05, -.01)], .014, plane='XZ', mat='metal_dark')
    D.append(radial_array(rib, 8))
    f = r * .92                                         # feed horn on a tripod
    for a in (90, 210, 330):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        D.append(cylinder(.0085, between=((r * .74 * ca, r * .74 * sa, k * .5), (.025 * ca, .025 * sa, f)), segs=6, mat='metal_bare'))
    D.append(lathe([(0, f + .05), (.034, f + .045, .006), (.040, f - .02), (.022, f - .06), (0, f - .06)], 14, fillet_segs=1, mat='metal_dark'))
    G.append(tube(.046, .030, .018, segs=16, loc=(0, 0, f + .012), mat='emissive_primary'))
    D.append(cylinder(.055, .08, segs=14, bevel=.008, bevel_segs=1, loc=(0, 0, -.055), mat='metal_dark'))
    ax = (0, -math.cos(math.radians(14)), math.sin(math.radians(14)))
    c0 = (o[0], o[1] - .10, o[2] + .20)
    for q in D + G:
        xform(q, axis=ax, loc=c0)
    S += D
    # turning head: hub, fork, transceiver box as counterweight
    S.append(cylinder(.085, .06, segs=20, bevel=.008, bevel_segs=1, loc=(o[0], o[1], o[2] - .005), mat='metal_bare'))
    S.append(box((.12, .14, .18), bevel=.014, loc=(o[0], o[1] + .02, o[2] + .11), mat='metal_dark'))
    S.append(box((.26, .15, .20), bevel=.018, loc=(o[0], o[1] + .13, o[2] + .20), mat='hull_primary'))
    S.append(heat_sink((.20, .15, .045), fins=6, loc=(o[0], o[1] + .203, o[2] + .20), axis=(0, 1, 0)))
    if mk >= 2:                                         # IFF bar over the dish
        zb = o[2] + .20 + r + .10
        S.append(pipe([(o[0], o[1] + .13, o[2] + .28), (o[0], o[1] + .13, zb), (o[0], o[1] + .01, zb)], .018, segs=8, fillet=.05, mat='metal_dark'))
        S.append(box((r * 1.7, .07, .075), bevel=.012, loc=(o[0], o[1] - .01, zb), mat='hull_primary'))
        G.append(box((r * 1.45, .012, .026), bevel=.003, segs=1, loc=(o[0], o[1] - .048, zb), mat='emissive_primary'))
        for sx in (-1, 1):
            S.append(box((.05, .08, .085), bevel=.008, segs=1, loc=(o[0] + sx * r * .85, o[1] - .01, zb), mat='hull_accent'))
    return S, G


# ============================================================================================= pod
def missile_nose(r, y, x, z, L=.30):
    """Seeker end of a loaded missile: tip at ``y``."""
    o = lathe([(r * .97, 0), (r, L * .22), (r, L * .42), (r * .93, L * .56), (r * .74, L * .73), (r * .47, L * .885), (r * .16, L * .985), (0, L)], 16, cap=False, smooth=60, mat='hull_primary')
    assign_faces(o, 'hull_accent', lambda p, q, f: L * .42 < p.z < L * .73)
    assign_faces(o, 'metal_dark', lambda p, q, f: p.z > L * .885)
    return xform(o, axis=(0, -1, 0), loc=(x, y + L, z))


def build_pod(mk, c):
    """Returns dict of geometry lists: shroud S, rack K, cell glow GC, roof glow GP, throat glow GH, flaps [(objs, hinge)]."""
    hw, hh = dims(c)
    pz, th, cell = c['pz'], c['plate'], c['cell']
    yf, yr = PY - c['front'], PY + c['rear']
    cols, rows = c['cols'], c['rows']
    S, K, GC, GP, GH, FL, MZ = [], [], [], [], [], [], []
    k = .12
    ow, oh = hw - th, hh - th                           # core outline (plates add th)
    rw, rh = cols * cell / 2 + .012, rows * cell / 2 + .012
    core = extrude_polygon([(x, z + pz) for x, z in cut_rect_points(2 * ow, 2 * oh, k)], yr - yf - .10, plane='XZ', loc=(0, (yf + .10 + yr) / 2, 0), mat='hull_secondary')
    ytop = PY + .02
    flap = (min(.40, hw * .5), .34) if mk >= 2 else None
    fx = hw * .44

    def sel(p, n, a):
        return abs(n.y) < .5

    def holes(p, n, to_local):
        if n.z > .9 and flap:
            out = []
            for sx in (-1, 1):
                u, v = to_local((sx * fx, ytop + .10, p.z))
                out.append(cut_rect_points(flap[0], flap[1], .03, center=(u, v)))
            return out
        if abs(n.x) > .9:                               # clearance round the trunnion
            u, v = to_local((p.x, PY, pz))
            return [[(u + .20 * math.cos(math.radians(a)), v + .20 * math.sin(math.radians(a))) for a in range(0, 360, 15)]]
    pl = face_plates(core, inset=.022, thickness=th, chamfer=.010, select=sel, holes=holes)
    zt = pz + hh
    ys = yf + .34                                       # joint ring between collar and body
    panel_lines(pl, [[(-hw, ys, zt), (hw, ys, zt)]], normal=(0, 0, 1), width=.014, depth=.014)
    panel_lines(pl, [[(-hw, ys, pz - hh), (hw, ys, pz - hh)]], normal=(0, 0, -1), width=.014, depth=.014)
    yb = ytop + .33                                     # cell seams and a cross joint give the roof scale
    panel_lines(pl, [[(-hw, yb, zt), (hw, yb, zt)]] + [[((i - cols / 2) * cell, yb, zt), ((i - cols / 2) * cell, yr, zt)] for i in range(1, cols)]
                + [[((i - cols / 2) * cell, yf, zt), ((i - cols / 2) * cell, ys, zt)] for i in range(1, cols)], normal=(0, 0, 1), width=.012, depth=.012)
    for sx in (-1, 1):
        panel_lines(pl, [[(sx * hw, ys, pz - hh), (sx * hw, ys, zt)]], normal=(sx, 0, 0), width=.014, depth=.014)
    assign_faces(pl, 'hull_accent', lambda p, n, f: p.y < ys - .19)
    S.append(pl)
    bevel_edges(core, .014, 2)
    S.append(core)
    # ---- heavy front frame around the cell block
    fr = extrude_polygon([(x, z + pz) for x, z in cut_rect_points(2 * hw + .05, 2 * hh + .05, k + .02)], .15, plane='XZ', bevel=.014, loc=(0, yf + .075, 0), mat='hull_primary',
                         holes=[[(x, z + pz) for x, z in cut_rect_points(2 * rw + .02, 2 * rh + .02, .03)]])
    assign_faces(fr, 'hull_accent', lambda p, n, f: abs(n.y) < .5 and (abs(p.x) > rw + .03 or abs(p.z - pz) > rh + .03))
    S.append(fr)
    for sx in (-1, 1):
        for sz in (-1, 1):                              # corner bumpers with bolts
            S.append(armor_plate([(-.10, -.055), (.10, -.055), (.075, .02), (-.075, .02)], .022, .007,
                                 axis=(sx, 0, sz), loc=(sx * (hw - .035), yf + .075, pz + sz * (hh - .035)), spin=0, mat='metal_dark'))
        S.append(bolt_row((sx * (hw - .035), yf + .001, pz - hh * .55), (sx * (hw - .035), yf + .001, pz + hh * .55), 3 + (mk == 3), r=.013, normal=(0, -1, 0)))
    S.append(bolt_row((-hw * .6, yf + .001, pz + hh - .032), (hw * .6, yf + .001, pz + hh - .032), cols + 1, r=.013, normal=(0, -1, 0)))
    # ---- the cell block: face plate with bores, dark tubes, glowing collars, missile noses
    y0 = yf - .045
    br = cell * .5 - .040
    pts = [((i - (cols - 1) / 2) * cell, pz + ((rows - 1) / 2 - j) * cell) for j in range(rows) for i in range(cols)]
    ring = [(math.cos(2 * math.pi * i / 24), math.sin(2 * math.pi * i / 24)) for i in range(24)]
    face = extrude_polygon([(x, z + pz) for x, z in cut_rect_points(2 * rw, 2 * rh, .025)], .07, plane='XZ', bevel=0, loc=(0, y0 + .035, 0), mat='metal_dark',
                           holes=[[(x + br * a, z + br * b) for a, b in ring] for x, z in pts])
    K.append(face)
    K.append(extrude_polygon([(x, z + pz) for x, z in cut_rect_points(2 * rw - .01, 2 * rh - .01, .025)], .22, plane='XZ', loc=(0, y0 + .17, 0), mat='hull_secondary',
                             holes=[[(x + (br + .008) * a, z + (br + .008) * b) for a, b in ring[::2]] for x, z in pts]))
    for i, (x, z) in enumerate(pts):
        bore = lathe([(br, 0), (br, .25), (0, .25)], 24, cap=False, mat='carbon')
        flip = [f for f in bore.data.polygons if f.normal.dot(V((f.center.x, f.center.y, 0))) > 1e-4]
        if flip:                                        # an open bore must face inwards
            bore.data.flip_normals()
        K.append(xform(bore, axis=(0, 1, 0), loc=(x, y0 + .06, z)))
        GC.append(lathe([(br - .001, .004), (br - .001, -.008), (br + .012, -.008), (br + .012, .004)], 24, cap=False, axis=(0, 1, 0), loc=(x, y0, z), mat='emissive_primary'))
        K.append(missile_nose(br * .68, y0 - .06, x, z))
        for a in (0, 90, 180, 270):                     # guide rails centring the round
            ca, sa = math.cos(math.radians(a + 45)), math.sin(math.radians(a + 45))
            K.append(box((.020, .17, br * .32), rot=(0, -a - 45 + 90, 0), loc=(x + br * .84 * ca, y0 + .125, z + br * .84 * sa), mat='metal_bare'))
        MZ.append((x, y0 - .02, z))
    for i in range(cols + 1):                           # bolts at the web crossings
        for j in range(rows + 1):
            if 0 < i < cols and 0 < j < rows:
                K.append(bolt(.020, .012, loc=((i - cols / 2) * cell, y0 + .001, pz + (rows / 2 - j) * cell), axis=(0, -1, 0), mat='metal_bare'))
    # ---- rear: thrust plate with nozzles
    S.append(extrude_polygon([(x, z + pz) for x, z in cut_rect_points(2 * hw - .10, 2 * hh - .10, k)], .06, plane='XZ', bevel=.012, loc=(0, yr + .02, 0), mat='metal_dark'))
    nr = cell * .30
    for x, z in pts:
        S.append(lathe([(nr + .025, 0), (nr + .025, .02), (nr * .72, .03), (nr * .80, .06), (nr, .105), (nr * .93, .105), (nr * .66, .05), (nr * .5, .03)], 14, cap=False,
                       axis=(0, 1, 0), loc=(x, yr + .045, z), mat='metal_heat'))
        GH.append(cylinder(nr * .56, .012, segs=12, axis=(0, 1, 0), loc=(x, yr + .078, z), mat='emissive_primary'))
    # ---- roof: strips, flaps / hatch, lifting eyes; spine rails
    for sx in (-1, 1):
        n = (sx * .7071, 0, .7071)
        e = (sx * (hw - k * .5 - .004), PY + .06, pz + hh - k * .5 - .004)
        S.append(xform(armor_plate(rect_points(.62, .074), .008, .003, segs=1, mat='metal_dark'), axis=n, loc=off(e, n, 0)))
        GP.append(xform(armor_plate(rect_points(.54, .036), .008, .002, segs=1, mat='emissive_primary'), axis=n, loc=off(e, n, .007)))
        S.append(torus(.036, .010, segs=16, ring_segs=6, loc=(sx * (hw - .20), yr - .09, zt + .024), rot=(90, 0, 0), mat='metal_bare'))
        S.append(torus(.036, .010, segs=16, ring_segs=6, loc=(sx * (hw - .20), ys + .06, zt + .024), rot=(90, 0, 0), mat='metal_bare'))
    if flap:
        for sx in (-1, 1):
            cx, cy = sx * fx, ytop + .10
            GP.append(box((flap[0] - .10, flap[1] - .10, .008), loc=(cx, cy, zt - th + .006), mat='emissive_primary'))
            for q in range(4):
                S.append(box((flap[0] - .02, .016, .024), loc=(cx, cy - flap[1] / 2 + .05 + q * (flap[1] - .10) / 3, zt - th + .014), mat='metal_dark'))
            hy = cy - flap[1] / 2 + .02
            lid = [armor_plate(cut_rect_points(flap[0] - .016, flap[1] - .016, .03), .016, .006, loc=(cx, cy, zt - .004), mat='hull_primary'),
                   armor_plate(cut_rect_points(flap[0] - .14, .10, .02), .008, .003, segs=1, loc=(cx, cy + .02, zt + .011), mat='hull_accent'),
                   cylinder(.013, flap[0] * .8, segs=10, axis=(1, 0, 0), loc=(cx, hy, zt + .012), mat='metal_bare'),
                   bolts([(cx + s * (flap[0] / 2 - .045), cy + flap[1] / 2 - .05, zt + .011) for s in (-1, 1)], r=.012)]
            FL.append((lid, (cx, hy, zt + .008)))
    else:
        S.append(armor_plate(cut_rect_points(hw * 1.0, .30, .04), .016, .006, loc=(0, ytop + .10, zt - .003), mat='hull_accent'))
        S.append(vent((hw * .74, .18), slats=5, depth=.026, frame=.012, loc=(0, ytop + .10, zt + .010)))
    # roof spine: cable duct between the flaps, chevron marks on the collar
    if flap:
        S.append(box((.11, .62, .034), bevel=.010, loc=(0, ytop + .08, zt + .012), mat='metal_dark'))
        for q in range(4):
            S.append(box((.13, .030, .044), bevel=.004, segs=1, loc=(0, ytop - .16 + q * .16, zt + .012), mat='metal_bare'))
    for q in range(3 if mk > 1 else 2):
        cy = ys + .10 + q * .055
        S.append(armor_plate([(-.13, cy + .05), (0, cy), (.13, cy + .05), (.13, cy + .078), (0, cy + .028), (-.13, cy + .078)], .005, 0, segs=1, loc=(-hw * .45, 0, zt - .001),
                             mat='metal_dark' if q % 2 else 'hull_accent'))
    S.append(bolt_row((-hw * .72, ys + .05, zt - .001), (hw * .72, ys + .05, zt - .001), cols + 1, r=.012))
    # sensor: IR seeker head on the collar
    sx0 = hw * .52
    S.append(box((.13, .20, .06), bevel=.012, loc=(sx0, yf + .17, zt + .045), mat='metal_dark'))
    S.append(lens_stack(.058, .22, rings=2, segs=16, axis=(0, -1, 0), loc=(sx0, yf + .27, zt + .115)))
    # ---- trunnion shaft + sector gear under the pod's flank
    S.append(cylinder(.085, 2 * hw + .20, segs=16, axis=(1, 0, 0), loc=(0, PY, pz), mat='metal_bare'))
    for sx in (-1, 1):
        S.append(cylinder(.155, .05, segs=24, bevel=.008, bevel_segs=1, axis=(1, 0, 0), loc=(sx * (hw - .012), PY, pz), mat='metal_dark'))
    # belly: longitudinal stiffeners seen when the pod is raised
    for sx in (-1, 1):
        S.append(box((.09, yr - yf - .34, .05), bevel=.010, loc=(sx * hw * .45, (yf + yr) / 2 + .04, pz - hh - .015), mat='metal_dark'))
    if mk >= 2:                                         # chin guard + side bash rails on the frame
        S.append(extrude_polygon([(yf - .10, -hh - .02), (yf + .12, -hh - .06), (yf + .12, -hh - .015), (yf - .02, -hh + .015), (yf - .10, -hh + .01)], 2 * hw - .22, plane='YZ', bevel=.008,
                                 loc=(0, 0, pz), mat='hull_accent'))
    if mk == 3:                                         # brow + cheek shields: the frame becomes a hood
        S.append(extrude_polygon([(yf - .12, hh + .035), (yf + .02, hh + .015), (yf + .27, hh - .01), (yf + .17, hh + .075), (yf - .12, hh + .085)], 2 * hw - .24, plane='YZ', bevel=.008,
                                 loc=(0, 0, pz), mat='hull_primary'))
        for sx in (-1, 1):
            S.append(extrude_polygon([(yf - .11, -.34), (yf - .11, .30), (yf + .04, .42), (yf + .28, .42), (yf + .28, -.42), (yf + .04, -.46)], .035, plane='YZ', bevel=.008,
                                     loc=(sx * (hw + .040), 0, pz), mat='hull_primary'))
            S.append(armor_plate(cut_rect_points(.10, .42, .025), .008, .003, segs=1, loc=(sx * (hw + .056), yf + .06, pz - .02), axis=(sx, 0, 0), mat='hazard'))
    return dict(S=S, K=K, GC=GC, GP=GP, GH=GH, FL=FL, MZ=MZ, y0=y0, yr=yr)


# ============================================================================================= assembly
def build(mk):
    c = CFG[mk]
    r = root(f'tower_javelin_mk{mk}')
    pz = c['pz']
    base = build_base(mk, c)
    ring = extract_material(base, 'emissive_primary')
    warn = extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_ring', ring, parent=r, origin=(0, 0, .6475))
    if warn is not None:
        part('glow_warn', warn, parent=r, origin=(0, 0, .7))

    YS, YG, head = build_yaw(mk, c)
    yaw = part('yaw', YS, parent=r, origin=(0, 0, YAW_Z))
    part('glow_yaw', YG, parent=yaw, origin=(0, 0, 1.0))
    empty('fx_vent', (0, 1.42, 1.2), parent=yaw)
    DS, DG = build_dish(mk, c, head)
    dish = part('spin_dish', DS, parent=yaw, origin=head, props={'axis': 'Z', 'speed': 1.3 + .2 * mk})
    part('glow_feed', DG, parent=dish, origin=head)

    P = build_pod(mk, c)
    o = (0, PY, pz)
    pm = join(P['S'])
    P['GP'].append(extract_material(pm, 'emissive_primary'))
    pitch = part('pitch', pm, parent=yaw, origin=o)
    part('glow_pod', [g for g in P['GP'] if g is not None], parent=pitch, origin=o)
    part('glow_heat', P['GH'], parent=pitch, origin=(0, P['yr'], pz))
    rack = part('anim_rack', P['K'], parent=pitch, origin=(0, P['y0'], pz), props={'motion': 'slide', 'axis': 'Y', 'dist': -.14})
    part('glow_cells', P['GC'], parent=rack, origin=(0, P['y0'], pz))
    for i, m in enumerate(P['MZ'], start=1):
        empty(f'muzzle{i}', m, parent=rack)
    for i, (lid, h) in enumerate(P['FL'], start=1):
        part(f'anim_flap{i}', lid, parent=pitch, origin=h, props={'motion': 'hinge', 'axis': 'X', 'angle': 38})
    empty('fx_main', (0, P['y0'] - .02, pz), parent=pitch)
    empty('fx_exhaust', (0, P['yr'] + .2, pz), parent=pitch)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_javelin_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0xe0b21c, 0xffe14d)                   # Javelin yellow (preview tint only)
        finish(build(mk), name, kind='tower', focus=(.25, -.75, CFG[mk]['pz'] - .02), zoom=1.9)
