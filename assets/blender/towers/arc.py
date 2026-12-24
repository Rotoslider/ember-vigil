"""Arc tower, Mk I / II / III  ->  public/models/tower_arc_mk{1,2,3}.glb

Tesla coil: a cone-wound copper primary round a ribbed ceramic insulator, a tall secondary winding,
a stack of spun-steel toroids and a horned discharge terminal.  Capacitor spheres orbit the winding on
slip-ring arms and sweep past ball-tipped charging posts on the deck.

    .tools/blender/blender -b --python assets/blender/towers/arc.py -- --only mk3

Node tree
    tower_arc_mk<n>
    |- base                   plinth, primary coil, buttresses, posts, column, toroids
    |- glow_ring, glow_warn   plinth ring, beacons
    |- glow_coil              charge helix on the secondary, collars, post collars
    |- glow_toroids           equator lines and disc rings of the toroid stack
    |- glow_terminal          the discharge ball
    |- fx_main (terminal), fx_charge (primary), fx_tip1..N (charging posts)
    `- yaw                    empty (the tower does not aim)
       |- spin_orbit          hub, arms, capacitor spheres     {axis: Z, speed: 0.8}
       |  `- glow_orbit
       `- spin_orbit2         Mk III counter-rotating pair     {axis: Z, speed: -1.25}
          `- glow_orbit2
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
from lib import *  # noqa: E402,F401,F403
from _towers_b_kit import Spine, arrayed, beacon, channel_sec, polar, rect_sec, strip_sec  # noqa: E402
from _towers_d_kit import lathe, spinner  # noqa: E402

CFG = {
    1: dict(n=3, rb=1.58, w0=1.02, w1=1.92, rw=.225, tor=[(2.12, .37, .100), (2.44, .66, .155)], term=2.86, horns=4, turns=4,
            orbits=[(1.50, 1.14, 3, .165, .8)], post=.92, bw=.20, helix=2),
    2: dict(n=3, rb=1.62, w0=1.04, w1=2.24, rw=.245, tor=[(2.45, .42, .110), (2.81, .78, .175), (3.18, .47, .115)], term=3.56, horns=5, turns=5,
            orbits=[(1.62, 1.22, 4, .185, .8)], post=1.02, bw=.25, helix=3),
    3: dict(n=4, rb=1.75, w0=1.06, w1=2.66, rw=.265, tor=[(2.87, .46, .115), (3.21, .73, .150), (3.62, 1.00, .195), (4.03, .58, .125)], term=4.45, horns=6, turns=5,
            orbits=[(1.62, 1.44, 4, .205, .8), (2.20, .86, 3, .135, -1.25)], post=1.04, bw=.27, helix=4),
}


def sheds(r, z0, z1, n, rs, step=0.0):
    """Lathe profile of a ribbed insulator: ``n`` drip sheds of radius ``rs`` on a core of radius ``r``."""
    p = (z1 - z0) / n
    P = [(r, z0)]
    for i in range(n):
        z = z0 + i * p
        q = rs - step * (i % 2)
        P += [(r, z + p * .18), (q - .006, z + p * .34), (q, z + p * .42), (q - .008, z + p * .52), (r + (q - r) * .25, z + p * .80), (r, z + p * .95)]
    return P + [(r, z1)]


# ============================================================================================= base
def build_plinth(mk, c):
    S = []
    rb, n = c['rb'], c['n']
    S.append(extrude_polygon(circle_points(rb, 12, start=15), .085, bevel=.014, mat='metal_dark'))
    S.append(lathe([(.20, .08), (rb - .10, .08), (rb - .10, .12, .01), (rb - .20, .36, .016), (rb - .24, .385), (rb - .245, .372), (rb - .285, .372), (rb - .29, .385),
                    (rb - .31, .40, .01), (.52, .40), (.46, .33), (.20, .33)], 48, fillet_segs=1, cap=False, mat='hull_secondary'))
    S.append(tube(rb - .247, rb - .283, .02, segs=60, loc=(0, 0, .380), mat='emissive_primary'))
    # sloping armour arcs; the front one carries the console, others slots / accent inserts
    k = 2 * n
    span = 360 / k
    for i in range(k):
        a = -90 + i * span
        half = span / 2 - 2.2
        r0, r1 = rb - .114, rb - .194                   # cone radius at z = .13 / .325
        arc = arc_plate(r0, .030 + .003 * mk, a - half, a + half, .195, z=.130, r_top=r1, bevel=.009, segs=5)
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        nn = (.925 * ca, .925 * sa, .38)
        rm = (r0 + r1) / 2 + .033 + .003 * mk
        if i % 2 == 1:
            cut_slots(arc, (rm * ca, rm * sa, .2275), nn, size=(.24, .028), count=3, pitch=.05, depth=.03, mat='carbon')
        S.append(arc)
        for s in (-1, 1):
            b = math.radians(a + s * (half - 3.2))
            S.append(bolts([((rm) * math.cos(b), (rm) * math.sin(b), .2275)], r=.015, normal=(.925 * math.cos(b), .925 * math.sin(b), .38)))
            S.append(arc_plate(rm - .003, .007, a + s * half * .62 - 5, a + s * half * .62 + 5, .10, z=.178, r_top=rm - .044, bevel=.002, segs=3, mat='hull_accent'))
        # hazard blocks on the slab rim
        S.append(xform(armor_plate(rect_points(.075, .40), .006, 0, segs=1, loc=(rb * .966 - .042, 0, .084), mat='hazard'), rot=(0, 0, a + span / 2 if k == 6 else a + 22.5)))
    # ---- deck: insulating mat rings under the primary coil
    S.append(lathe([(.50, .395), (rb - .34, .395), (rb - .34, .415, .006), (.50, .415)], 48, cap=False, closed=True, mat='carbon'))
    return S


def build_primary(mk, c):
    """Inverted-cone primary winding on radial combs + tap cable."""
    S = []
    r0, r1, t = .50, c['rb'] - .42, c['turns']
    z0, z1 = .475, .475 + .10 + .035 * t
    pts = helix_points(r0, (z1 - z0) / t, t, n_per_turn=28, r_end=r1, start=-60)
    pts = [(x, y, z + z0) for x, y, z in pts]
    S.append(pipe(pts, .0265, segs=6, smooth=180, mat='copper'))
    sl = math.degrees(math.atan2(z1 - z0, r1 - r0))
    ln = math.hypot(r1 - r0, z1 - z0) + .14
    comb = box((ln, .055, .05), rot=(0, -sl, 0), loc=((r0 + r1) / 2, 0, (z0 + z1) / 2 - .052), mat='ceramic')
    ends = [cylinder(.022, .42 if r > .8 else .12, segs=8, loc=(r, 0, (z0 if r < .8 else z1) - (.24 if r > .8 else .09)), mat='metal_bare') for r in (r0 - .01, r1 + .035)]
    S.append(arrayed([comb] + ends, [360 / (2 * c['n']) * (i + .5) - 90 for i in range(2 * c['n'])]))
    # high-voltage tap clamped on the outer turn
    e = pts[-1]
    S.append(box((.09, .09, .09), bevel=.012, loc=e, mat='metal_bare'))
    ea = math.degrees(math.atan2(e[1], e[0]))
    p = polar(r1 + .20, ea + 6, .39)
    S.append(hose([(e[0], e[1], e[2] + .02), polar(r1 + .10, ea + 2, e[2] + .10), polar(r1 + .20, ea + 5, e[2] - .02), p], r=.026, segs=6, pitch=.07))
    return S


def build_buttress(mk, c):
    """Arched strut along +X: from the plinth rim over the primary coil to the column collar."""
    w, rb = c['bw'], c['rb']
    s = Spine([(rb - .37, .36), (rb - .36, .66), (rb - .52, 1.0), (.62, 1.17), (.33, 1.17)])
    P = [s.loft(0, 1, lambda t: rect_sec(w * .62, .13, .02), n=9, bevel=0, mat='metal_dark')]
    th = .026 + .003 * mk
    for t0, t1, m in ((.03, .36, 'hull_primary'), (.39, .70, 'hull_primary'), (.73, .93, 'hull_primary')):
        P.append(s.loft(t0, t1, lambda t: channel_sec(w * .74, .13, th, .10, .035), n=4, bevel=.005, mat=m))
    P.append(s.loft(.09, .30, lambda t: strip_sec(w * .40, .016, .13 / 2 + th + .008), n=4, mat='hull_accent'))
    P.append(s.loft(.44, .66, lambda t: strip_sec(w * .22, .016, .13 / 2 + th + .008), n=5, mat='emissive_primary'))
    for t in (.06, .67):
        q, T, N = s.at(t)
        o = .13 / 2 + th + .002
        P.append(bolts([(q[0] + N[0] * o, sy * w * .28, q[2] + N[2] * o) for sy in (-1, 1)], r=.013, normal=N))
    # foot: clevis shoe with pin and gusset
    x = rb - .37
    P.append(box((.26, w + .06, .10), bevel=.014, loc=(x, 0, .43), mat='hull_secondary'))
    for sy in (-1, 1):
        P.append(extrude_polygon([(x - .12, .40), (x + .12, .40), (x + .08, .58), (x, .62), (x - .08, .58)], .035, plane='XZ', bevel=.007, segs=1, loc=(0, sy * (w * .5 + .012), 0), mat='metal_dark'))
        P.append(cylinder(.036, .03, segs=12, bevel=.006, bevel_segs=1, axis=(0, 1, 0), loc=(x, sy * (w * .5 + .036), .54), mat='metal_bare'))
        P.append(pipe([s.point(t, sy * w * .36, -.075) for t in (.05, .2, .35, .5, .65, .8, .95)], .012, segs=5, mat='copper'))
    return P


def build_post(mk, c):
    """Ball-tipped charging post along +X; returns (geometry, tip)."""
    x, zt = c['rb'] - .24, c['post']
    x = c['rb'] - .36
    P = [cylinder(.115, .07, segs=18, bevel=.010, loc=(x, 0, .43), mat='metal_dark'), bolt_circle(.092, 4, r=.013, loc=(x, 0, .464))]
    P.append(lathe(sheds(.045, .46, zt - .16, 4, .096, .016), 12, cap=False, smooth=50, loc=(x, 0, 0), mat='ceramic'))
    P.append(lathe([(.030, zt - .17), (.056, zt - .17, .005), (.056, zt - .12, .005), (.026, zt - .10), (.026, zt - .03)], 14, fillet_segs=1, cap=False, loc=(x, 0, 0), mat='copper'))
    P.append(tube(.064, .050, .018, segs=16, loc=(x, 0, zt - .145), mat='emissive_primary'))
    P.append(sphere(.062 + .006 * mk, 14, 8, loc=(x, 0, zt), mat='metal_bare'))
    P.append(pipe([(x, .05, zt - .15), (x + .03, .13, zt - .17), (x + .05, .15, .60), (x + .04, .16, .41)], .012, segs=5, curve=True, samples=3, mat='rubber'))
    return P, (x, 0, zt)


def build_service(mk, c):
    """Console at the front, transformer at the back, capacitor cans beside the posts."""
    S = []
    y = -c['rb'] + .16
    S.append(extrude_polygon([(y - .10, .08), (y - .10, .30), (y + .02, .50), (y + .16, .50), (y + .16, .08)], .46, plane='YZ', bevel=.016, mat='hull_secondary'))
    n = V((0, -.857, .515)).normalized()
    S.append(armor_plate(cut_rect_points(.38, .20, .03), .020, .006, axis=n, loc=(0, y - .04, .40), mat='hull_primary'))
    S.append(armor_plate(rect_points(.24, .11), .006, .002, segs=1, axis=n, loc=(-.04, y - .04 + n.y * .019, .40 + n.z * .019), mat='screen'))
    S.append(bolts([(.13, dy, 0) for dy in (-.045, 0, .045)], r=.014, kind='round', axis=n, loc=(0, y - .04 + n.y * .019, .40 + n.z * .019), mat='hull_accent'))
    S.append(vent((.30, .12), slats=3, depth=.024, axis=(0, -1, 0), loc=(0, y - .092, .19)))
    # transformer: finned tank with two bushings
    y = c['rb'] - .24
    S.append(box((.56, .30, .34), bevel=.020, loc=(0, y, .43), mat='hull_secondary'))
    S.append(armor_plate(cut_rect_points(.46, .22, .03), .022, .008, loc=(0, y, .598), mat='hull_primary'))
    for sx in (-1, 1):
        S.append(heat_sink((.24, .24, .07), fins=6, loc=(sx * .278, y, .43), axis=(sx, 0, 0)))
        S.append(lathe(sheds(.032, .61, .80, 3, .062), 10, cap=False, smooth=50, loc=(sx * .12, y, 0), mat='ceramic'))
        S.append(lathe([(0, .85), (.030, .845, .006), (.036, .80), (0, .79)], 12, fillet_segs=1, loc=(sx * .12, y, 0), mat='copper'))
        S.append(hose([(sx * .12, y, .83), (sx * .13, y - .10, .96), (sx * .16, y - .42, 1.0), (sx * .20, .46, .92), (sx * .18, .30, .84)], r=.022, segs=6, pitch=.11))
    S.append(armor_plate(cut_rect_points(.34, .16, .03), .012, .004, axis=(0, 1, 0), loc=(0, y + .148, .44), mat='hull_accent'))
    if mk >= 2:                                         # smoothing capacitors either side of the charging posts
        can = join([lathe([(0, .40), (.082, .40), (.082, .43), (.070, .44), (.070, .70), (.082, .71), (.082, .74, .01), (0, .75)], 12, fillet_segs=1, mat='hull_primary'),
                    tube(.074, .06, .07, segs=12, loc=(0, 0, .57), mat='hull_accent'), cylinder(.026, .05, segs=8, loc=(0, 0, .765), mat='copper')])
        assign_faces(can, 'metal_dark', lambda p, nn, f: math.hypot(p.x, p.y) < .084 and (p.z < .438 or .71 < p.z < .752) and abs(p.z - .57) > .1)
        r = c['rb'] - .36
        A = []
        for i in range(c['n']):
            a = post_angles(c)[i]
            if abs(((a - 90 + 180) % 360) - 180) < 5:   # the transformer sits here
                continue
            for d in ((-15, 15) if mk == 2 else (-15, 15)):
                q = copy(can)
                xform(q, loc=polar(r, a + d, 0))
                A.append(q)
                A.append(pipe([polar(r, a + d, .78), polar(r, a + d * .6, .84), polar(r - .01, a, .80)], .010, segs=5, curve=True, samples=3, mat='copper'))
        delete(can)
        S += A
    return S


def post_angles(c):
    return [-90 + 360 / c['n'] * i for i in range(c['n'])]


# ============================================================================================= column
def build_column(mk, c):
    S, GC, GT = [], [], []
    w0, w1, rw = c['w0'], c['w1'], c['rw']
    # ---- foot flange + big ribbed insulator
    S.append(lathe([(.20, .32), (.46, .32), (.46, .40, .01), (.40, .45, .01), (.36, .45), (.36, .50, .008), (.20, .50)], 32, fillet_segs=1, cap=False, mat='metal_dark'))
    S.append(bolt_circle(.425, 12, r=.014, loc=(0, 0, .425)))
    S.append(lathe(sheds(rw + .035, .49, w0 - .10, 4, rw + .145, .035), 28, cap=False, smooth=50, mat='ceramic'))
    # ---- collar that takes the buttress heads
    S.append(lathe([(rw, w0 - .12), (rw + .10, w0 - .12, .01), (rw + .10, w0 - .02), (rw + .13, w0, .008), (rw + .13, w0 + .20, .012), (rw + .04, w0 + .23, .008), (rw, w0 + .23)], 36, fillet_segs=1,
                   cap=False, mat='metal_dark'))
    z0 = w0 + .22
    # ---- secondary winding: ridged copper cylinder, end rings, charge helix
    n = int(round((w1 - z0) / .078))
    p = (w1 - z0) / n
    P = []
    for i in range(n):
        z = z0 + i * p
        P += [(rw - .010, z), (rw + .006, z + p * .28), (rw + .006, z + p * .72)]
    S.append(lathe(P + [(rw - .010, w1)], 22, cap=False, smooth=70, mat='copper'))
    hub = [z for z, *_ in c['orbits']]
    # helix is interrupted by the slip rings of the orbits
    segs = []
    lo = z0 + .05
    for h in hub + [None]:
        hi = (h - .13) if h else w1 - .05
        segs.append((lo, hi))
        lo = (h or 0) + .13
    for lo, hi in segs:
        if hi - lo > .10:
            t = (hi - lo) / .30
            GC.append(pipe([(x, y, z + lo) for x, y, z in helix_points(rw + .022, .30, t, n_per_turn=24, start=mk * 40)], .0135, segs=6, mat='emissive_primary'))
    for h in hub:                                       # stationary slip-ring track
        S.append(lathe([(rw, h - .10), (rw + .035, h - .10, .006), (rw + .035, h + .10, .006), (rw, h + .10)], 30, fillet_segs=1, cap=False, mat='metal_bare'))
    S.append(lathe([(rw - .02, w1 - .02), (rw + .05, w1 - .02, .008), (rw + .05, w1 + .03, .008), (rw - .02, w1 + .05)], 30, fillet_segs=1, cap=False, mat='metal_bare'))
    # ---- toroid stack with ceramic spacers
    T = c['tor']
    zprev, rs = w1 + .04, rw - .02
    for i, (z, R, r) in enumerate(T):
        nr = rs * (.86 if i else 1.0)
        S.append(lathe(sheds(nr * .72, zprev, z - .03, 2 if i else 1, nr * 1.08), 22, cap=False, smooth=50, mat='ceramic'))
        big = R == max(q[1] for q in T)
        t = torus(R, r, segs=52 if big else 36, ring_segs=14 if big else 10, loc=(0, 0, z), mat='metal_bare')
        S.append(t)
        # inner disc: dished web with ribs, accent ring and glow ring on top
        ri = R - r + .03
        S.append(lathe([(0, z - .035), (ri, z - .035), (ri, z + .03), (nr * 1.3, z + .055), (nr * 1.1, z + .075), (0, z + .075)], 32 if i >= len(T) - 2 else 20, fillet_segs=1, mat='hull_secondary'))
        gr = nr * 1.3 + (ri - nr * 1.3) * .52
        if ri - nr * 1.3 > .07:
            GT.append(tube(gr + .016, gr - .016, .02, segs=32, loc=(0, 0, z + .046), mat='emissive_primary'))
            rib = box((ri - nr * 1.2,   .032, .036), loc=((ri + nr * 1.2) / 2, 0, z + .050), mat='metal_bare')
            if i >= len(T) - 2:                         # lower discs hide under the main toroid
                S.append(radial_array(rib, 8 if big else 6))
            else:
                delete(rib)
        # equator light line + clamp bands
        GT.append(tube(R + r + .005, R + r - .02, .034 if big else .020, segs=52 if big else 36, loc=(0, 0, z), mat='emissive_primary'))
        nb = 8 if big else (6 if i == len(T) - 1 else 4)
        band = [tube(r + .011, r - .01, .075 if big else .045, segs=12, axis=(0, 1, 0), loc=(R, 0, z), mat='hull_accent' if big else 'copper'),
                box((.03, .10 if big else .055, .06 if big else .04), loc=(R + r + .008, 0, z), mat='metal_dark')]
        S.append(arrayed(band, [360 / nb * (j + .5) - 90 for j in range(nb)]))
        zprev, rs = z + .07, nr
    # ---- discharge terminal: ceramic neck, steel ball, horn crown, white-hot core
    zt = c['term']
    k = .86 + .10 * mk
    S.append(lathe(sheds(.050 * k, zprev, zt - .15 * k, 2, .095 * k), 20, cap=False, smooth=50, mat='ceramic'))
    S.append(lathe([(0, zt - .17 * k), (.10 * k, zt - .17 * k, .01), (.145 * k, zt - .12 * k, .02), (.150 * k, zt - .05 * k, .01), (.115 * k, zt - .02 * k, .008), (0, zt - .02 * k)], 28, fillet_segs=2, mat='metal_bare'))
    S.append(torus(.138 * k, .020 * k, segs=28, ring_segs=8, loc=(0, 0, zt - .055 * k), mat='copper'))
    h = spike(.34 * k, .036 * k, bend=-62, segs=7, rings=5, smooth=80, rot=(0, 0, 90), mat='copper')    # curls outwards then in
    xform(h, rot=(0, 34, 0), loc=(.115 * k, 0, zt - .05 * k))
    S.append(radial_array(h, c['horns'], start=-90))
    ball = sphere(.100 * k, 18, 10, loc=(0, 0, zt + .055 * k), mat='emissive_primary')
    S.append(torus(.104 * k, .010 * k, segs=22, ring_segs=6, loc=(0, 0, zt + .055 * k), mat='metal_dark'))
    return S, GC, GT, ball


def build_orbit(o, rw, mk):
    """Slip-ring hub, arms and capacitor spheres of one orbit (centred on the axis)."""
    z, R, n, rs, _ = o
    S = [lathe([(rw + .040, -.075), (rw + .080, -.075), (rw + .087, -.068), (rw + .105, -.03), (rw + .105, .03), (rw + .087, .068), (rw + .080, .075), (rw + .040, .075)], 28, cap=False, closed=True,
               loc=(0, 0, z), mat='metal_dark')]
    # arm: tapering twin-rail bracket with a ceramic stand-off
    a0, a1 = rw + .09, R - rs
    A = [extrude_polygon([(a0, -.055), (a0, .055), (a1 - .10, .034), (a1 - .10, -.034)], .050, plane='XZ', bevel=.008, segs=1, loc=(0, 0, z), mat='hull_primary'),
         box(((a1 - a0) * .46, .056, .026), loc=(a0 + (a1 - a0) * .38, 0, z), mat='hull_accent'),
         lathe(sheds(.022, 0, .10, 2, .046), 10, cap=False, smooth=50, axis=(1, 0, 0), loc=(a1 - .115, 0, z), mat='ceramic'),
         box((.09, .11, .15), bevel=.012, loc=(a0 + .01, 0, z), mat='metal_dark')]
    # sphere: two steel shells, copper equator collar, glowing gap, pole caps
    A += [lathe([(rs * math.cos(math.radians(t)), s * rs * math.sin(math.radians(t))) for t in (14, 32, 50, 70)] + [(rs * .30, s * rs * .965), (rs * .30, s * rs * 1.04), (0, s * rs * 1.06)], 18 if rs > .15 else 14, cap=False,
                smooth=40, loc=(R, 0, z), mat='hull_primary' if s > 0 else 'metal_bare') for s in (-1, 1)]
    for q in A[-2:]:
        assign_faces(q, 'hull_accent', lambda p, nn, f: math.hypot(p.x - R, p.y) < rs * .31)
    A.append(tube(rs * 1.05, rs * .90, rs * .17, segs=20 if rs > .15 else 16, loc=(R, 0, z), mat='copper'))
    fin = box((rs * .13, rs * .10, rs * 1.5), loc=(R + rs * .93, 0, z), mat='metal_dark')
    meridian = []
    for j in range(4 if rs > .15 else 0):
        q = copy(fin)
        meridian.append(xform(q, rot=(0, 0, 45 + 90 * j), pivot=(R, 0, z)))
    delete(fin)
    A += meridian
    G = [lathe([(rs * .955, s * rs * .10), (rs * .975, s * rs * .16), (rs * .955, s * rs * .245)], 20, cap=False, loc=(R, 0, z), mat='emissive_primary') for s in (-1, 1)]
    ang = [360 / n * i - 60 for i in range(n)]
    S.append(arrayed(A, ang))
    # race ring joining the arms
    rr = a0 + (a1 - a0) * .66
    S.append(torus(rr, .015, segs=32, ring_segs=5, loc=(0, 0, z), mat='copper'))
    return S, [arrayed(G, ang)]


# ============================================================================================= assembly
def build(mk):
    c = CFG[mk]
    r = root(f'tower_arc_mk{mk}')
    n = c['n']
    pa = post_angles(c)
    S = build_plinth(mk, c) + build_primary(mk, c)
    S.append(arrayed(build_buttress(mk, c), [a + 180 / n for a in pa]))
    post, tip = build_post(mk, c)
    pj = join(post)
    keep = [a for a in pa if abs(((a - 90 + 180) % 360) - 180) > 5]
    S.append(arrayed([pj], keep))
    S += build_service(mk, c)
    if mk >= 2:
        for a in pa:
            for s in ((-1, 1) if mk == 2 else (1,)):
                S.append(beacon(.032, loc=polar(c['rb'] - .22, a + s * (180 / n - 13), .375)))
    CS, GC, GT, ball = build_column(mk, c)
    base = join(S)
    ring = extract_faces(base, lambda p, nn, f: base.data.materials[f.material_index].name.startswith('emissive_primary') and p.z < .40 and math.hypot(p.x, p.y) > c['rb'] - .30)
    GC.append(extract_material(base, 'emissive_primary'))
    warn = extract_material(base, 'emissive_secondary')
    part('base', [base] + CS, parent=r)
    part('glow_ring', ring, parent=r, origin=(0, 0, .38))
    if warn is not None:
        part('glow_warn', warn, parent=r, origin=(0, 0, .42))
    zt = c['term']
    part('glow_coil', [g for g in GC if g is not None], parent=r, origin=(0, 0, (c['w0'] + c['w1']) / 2))
    part('glow_toroids', GT, parent=r, origin=(0, 0, c['tor'][0][0]))
    part('glow_terminal', ball, parent=r, origin=(0, 0, zt))
    empty('fx_main', (0, 0, zt + .12), parent=r)
    empty('fx_charge', (0, 0, .62), parent=r)
    for i, a in enumerate(keep, start=1):
        empty(f'fx_tip{i}', polar(tip[0], a, tip[2]), parent=r)
    yaw = empty('yaw', (0, 0, .40), parent=r)
    for i, o in enumerate(c['orbits']):
        OS, OG = build_orbit(o, c['rw'], mk)
        sfx = '' if i == 0 else str(i + 1)
        sp = spinner(f'spin_orbit{sfx}', f'orbit{sfx}_body', OS, yaw, (0, 0, o[0]), {'axis': 'Z', 'speed': o[4]})
        part(f'glow_orbit{sfx}', OG, parent=sp, origin=(0, 0, o[0]))
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_arc_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0x9fdcec, 0xbff4ff)                   # Arc white-cyan (preview tint only)
        finish(build(mk), name, kind='tower', focus=(0, -.6, CFG[mk]['orbits'][-1][0]), zoom=1.7)
