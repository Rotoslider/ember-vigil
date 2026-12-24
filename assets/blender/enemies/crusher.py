"""Crusher - siege beast of the Chorus  ->  public/models/enemy_crusher.glb

Huge, four pillar legs, ~6.5 m.  A bison-shouldered titan: a battering ram of stacked bone lamellae for a face, forward-sweeping
tusk horns, a toothed neck frill, pauldrons over every leg, bare ribbed flanks and two cathedral ranks of organ pipes.  Between the
ranks two clawed cradles on the spine hold the two cores it can carry.

    .tools/blender/blender -b --python assets/blender/enemies/crusher.py

Node tree
    enemy_crusher
    `- body                      hump, tergites, ribs, pauldrons, cradles, crystals
       |- head -> jaw            ram, frill, tusks, eyes / lower jaw        {hinge, X, 20}
       |- tail1 -> tail2         stub tail with a spiked crystal club
       |- leg_<L|R><1|2>_a -> _b -> _tip
       `- core_anchor (front cradle), core_anchor.001 (rear cradle), hit_center
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_a_common import edge_spikes, grow  # noqa: E402

# left legs: hip, knee, tip, size factor
LEGS = [((0.92, -1.30, 2.60), (1.50, -1.62, 2.66), (1.56, -1.70, 0), 1.0),
        ((0.86, 1.12, 2.38), (1.40, 1.44, 2.42), (1.46, 1.54, 0), 0.92)]
NECK = (0, -1.95, 2.55)
TAIL = [(0, 1.98, 2.22), (0, 2.50, 2.10), (0, 2.96, 2.06)]
# y, z, half width, up, down
SPINE = [(-2.15, 2.52, 0.50, 0.50, 0.50), (-1.75, 2.72, 0.95, 0.88, 0.78), (-0.95, 2.84, 1.24, 1.16, 0.95), (0.00, 2.74, 1.22, 1.02, 0.95),
         (0.90, 2.54, 1.08, 0.82, 0.84), (1.60, 2.36, 0.76, 0.58, 0.62), (2.10, 2.22, 0.38, 0.32, 0.36)]
CRADLES = [(-0.72, 4.02), (0.62, 3.62)]            # y, crown height of the spine under each core


def section(y):
    for a, b in zip(SPINE, SPINE[1:]):
        if a[0] <= y <= b[0]:
            f = (y - a[0]) / (b[0] - a[0])
            return [p + (q - p) * f for p, q in zip(a, b)]
    raise ValueError(y)


def flank(y, deg, off=0.0):
    """Point on the soft body at ``deg`` from straight up (left side)."""
    _, z, w, u, d = section(y)
    s, c = math.sin(math.radians(deg)), math.cos(math.radians(deg))
    return V(((w * 0.95 + off) * s ** 0.9, y, z + ((u if c > 0 else d) + off) * math.copysign(abs(c) ** 0.9, c)))


def pillar_leg(body, i, hip, knee, tip, k):
    hip, knee, tip = V(hip), V(knee), V(tip)
    D, M, B = 'chitin_dark', 'chitin_mid', 'chitin_light'
    shin, out = tip - knee, V((0.88, math.copysign(0.48, tip.y), 0))
    # upper segment: shoulder drum + armoured elbow
    A = [limb_loft(hip, knee, [(-.35, .26 * k, .28 * k, 0, M), (-.05, .40 * k, .44 * k, 0, M), (.35, .43 * k, .46 * k, 0, M), (.75, .40 * k, .42 * k, 0, D), (1.0, .41 * k, .41 * k, 0, D),
                               (1.35, .30 * k, .30 * k, 0, D), (1.52, .12 * k, .12 * k, 0, D)], segs=14, smooth=80)]
    A.append(Shell(hip.lerp(knee, .30), hip.lerp(knee, 1.36), (.46 * k, .50 * k), (.50 * k, .50 * k), arc=100, t=.09 * k, bulge=.05, lift=.05, keel=.10, keel_w=.2, point=.16,
                   lobes=.08, rim_w=.10, nu=12, nv=3, steps=1).build())
    # pillar: waisted column that flares into the foot
    st = [(-.12, .26, .26, 0, D), (-.03, .40, .40, 0, D), (.07, .44, .46, 0, D), (.20, .40, .47, .02, M), (.34, .35, .40, .02, M), (.36, .33, .37, .02, M), (.50, .31, .34, 0, M),
          (.52, .29, .32, 0, M), (.66, .30, .32, 0, D), (.80, .34, .35, 0, D), (.90, .40, .41, 0, D), (.905, .44, .45, 0, M), (.965, .47, .48, 0, M), (.996, .44, .45, 0, M)]
    P = [limb_loft(knee, tip, [(t, a * k, b * k, o, m) for t, a, b, o, m in st], up=out, segs=16, smooth=50)]
    for a, b, r0, r1, pt in ((-.02, .30, .475, .49, .34), (.25, .52, .43, .40, .28), (.47, .72, .36, .37, .24), (.67, .89, .37, .49, .16)):      # greave lamellae
        P.append(Shell(knee.lerp(tip, a), knee.lerp(tip, b), (r0 * k, r0 * 1.04 * k), (r1 * k, r1 * 1.06 * k), arc=96, t=.075 * k, bulge=.02, lift=.05 * k, keel=.07 * k, keel_w=.2,
                       point=pt * k, rim_w=.085 * k, up=out, nu=12, nv=3, steps=1, sweep=.12).build())
    # rear lamellae (calf) and tendon spurs
    for a, b, r0 in ((.12, .40, .42), (.40, .66, .35)):
        P.append(Shell(knee.lerp(tip, a), knee.lerp(tip, b), (r0 * k, r0 * k), (r0 * .92 * k, r0 * .96 * k), arc=58, t=.06 * k, lift=.05 * k, keel=.04, keel_w=.25, point=.14 * k,
                       rim_w=.07 * k, up=-out, nu=8, nv=2).build())
    side = V((-out.y, out.x, 0))
    for f, L in ((.30, .40), (.54, .32), (.76, .26)):                                 # outer bone spikes under each lamella point
        p = knee.lerp(tip, f) + out * .47 * k
        d = (out + V((0, 0, .15))).normalized()
        P.append(blade([p - d * .06, p + d * L * .5 * k, p + d * L * k + V((0, 0, .14))], .10 * k, .062 * k, root_mat=D, root=.25, samples=3))
    # five hoof claws round the pad
    ank = tip + V((0, 0, .30 * k))
    for ang, L, w in ((0, .74, .17), (46, .70, .15), (-46, .70, .15), (96, .62, .12), (-96, .62, .12)):
        c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        d = out * c + side * s
        P.append(blade([ank + d * .30 * k, tip + d * (.56 * k) + V((0, 0, .27 * k)), tip + d * L * k + V((0, 0, .012))], w * k, w * .80 * k, root_mat=D, root=.22, samples=4))
    P += [sphere(.05 * k, 8, 5, loc=tuple(ank + (out * math.cos(math.radians(a)) + side * math.sin(math.radians(a))) * .45 * k + V((0, 0, .05))), mat=B, smooth=180)
          for a in (23, -23, 71, -71)]
    Am, Pm = join(A), join(P)
    for s, a, b, m in (('R', mirrored(Am, 'X'), mirrored(Pm, 'X'), lambda q: flip(tuple(q))), ('L', Am, Pm, tuple)):
        pa = part(f'leg_{s}{i}_a', a, parent=body, origin=m(hip))
        pb = part(f'leg_{s}{i}_b', b, parent=pa, origin=m(knee))
        empty(f'leg_{s}{i}_tip', m(tip), parent=pb, size=.2)


def pauldron(p0, p1, up, k):
    """Two stacked shoulder shells; the outer rim has three heavy teeth."""
    a = Shell(p0, p1, (.52 * k, .40 * k), (.74 * k, .56 * k), arc=100, t=.12 * k, lift=.08, bulge=.08, keel=.10, keel_w=.16, teeth=3, tooth=.18 * k, lobes=.10, rim_w=.13 * k, up=up,
              nu=14, nv=4, steps=2, band='chitin_mid', ribs=.02, sweep=.1)
    b = grow(a, .13 * k, .02, .60, arc=52, t=.09 * k, lift=.05, keel=.12, keel_w=.22, point=.18 * k, rim_w=.09 * k, up=up, nu=10, nv=3, steps=1, sweep=.1)
    out = [a.build(), b.build()]
    p, n = b.at(0, .62)
    d = V(p1) - V(p0)
    d.normalize()
    out.append(blade([p - n * .06, p + n * .24 * k + d * .06, p + n * .46 * k + d * .30], .13 * k, .075 * k, root_mat='chitin_dark', root=.2, samples=3))
    return out


def cradle(y, z, r=0.44):
    """Clawed socket on the spine that grips a carried core (0.8 m sphere centred 0.42 m above the crown)."""
    C = [torus(r * 0.86, .085, 16, 6, loc=(0, y, z + .02), mat='chitin_mid'), torus(r * 0.62, .035, 16, 5, loc=(0, y, z + .055), mat='crystal_core')]
    for a in (42, 138, 222, 318):
        d = V((math.cos(math.radians(a)), math.sin(math.radians(a)), 0))
        c = V((0, y, z))
        C.append(blade([c + d * r * .86 + V((0, 0, -.05)), c + d * r * 1.36 + V((0, 0, .20)), c + d * r * 1.34 + V((0, 0, .52)), c + d * r * 1.02 + V((0, 0, .76))], .085, .055,
                       up=tuple(d), root_mat='chitin_dark', root=.25, samples=3))
    return C


def build():
    r = root('enemy_crusher')
    T = shell_run(SPINE, [-1.92, -1.30, -0.66, 0.0, 0.64, 1.24, 1.90], overlap=.40, clearance=.06, arc=[84, 76, 72, 74, 80, 92], t=.12, lift=[.13, .12, .11, .10, .09, .07], keel=.07,
                  keel_w=.12, square=2.3, ribs=.012, bulge=.03, sweep=.22, point=[.12, .10, .10, .10, .10, .14], lobes=.14, rim_w=.11, steps=[2, 2, 2, 1, 1, 1], band='chitin_mid',
                  nu=[18, 18, 16, 16, 14, 12], nv=4)
    soft = [(y, z, w * .95, u * .92, d) for y, z, w, u, d in SPINE]
    B = [hull(soft, 16, 3, folds=11, fold=.05, mat='chitin_mid')] + [s.build() for s in T]
    for y0, y1 in ((-1.75, -1.05), (-1.15, -.40), (-.50, .25), (.15, .90), (.80, 1.50)):         # belly scutes
        a, b = section(y0), section(y1)
        B.append(Shell((0, y0, a[1]), (0, y1, b[1]), (a[2] * .86, a[4] + .03), (b[2] * .86, b[4] + .03), arc=52, t=.08, lift=.06, keel=.05, up=(0, 0, -1), rim=None, mat='chitin_dark',
                       nu=10, nv=2).build())
    # bare flanks: bone ribs over leathery skin, glowing spiracles between them
    ys = (-.62, -.28, .06, .40, .72)
    for y in ys:
        w = .075 if y < .5 else .06
        B += both(blade([flank(y - .06, 74, .06), flank(y - .02, 96, .10), flank(y + .04, 118, .09), flank(y + .12, 142, .03)], w, .055, up=(1, 0, 0), samples=4, root_mat='chitin_dark', root=.12))
    for y in ys[:-1]:
        for deg, q in ((86, .050), (103, .038)):
            p = flank(y + .17, deg, .0)
            n = V((math.sin(math.radians(deg)), 0, math.cos(math.radians(deg))))
            B += both([sphere(q * 1.5, 8, 5, loc=tuple(p - n * q * .5), mat='chitin_dark', smooth=180), sphere(q, 8, 6, loc=tuple(p + n * q * .62), scale=(1, 1, 1.5), mat='crystal', smooth=30)])
    for s, L in zip(T, (.40, .46, .46, .42, .38, .30)):
        B += edge_spikes(s, L, v=.84, us=(.90,), w=.10)
    B += T[0].studs((-.55, -.3, .3, .55), .55, .20, .07, back=.4, segs=6)
    for hip, knee, _, k in LEGS:
        B += hip_sockets(hip, knee, .40 * k, segs=14)
    # pauldrons above the legs (fixed to the body, the legs swing below them)
    B += both(pauldron((.66, -1.22, 3.02), (1.62, -1.62, 3.02), (.42, -.12, 1), 1.0))
    B += both(pauldron((.60, 1.02, 2.72), (1.48, 1.42, 2.72), (.42, .12, 1), .86))
    for y, z in CRADLES:
        B += cradle(y, z)

    # two ranks of organ pipes, tallest amidships, and a lower outer rank
    def seat(s, u, v, sink=.10):
        q, m = s.at(u, v)
        return q - m * sink
    row = [seat(T[1], .56, .55), seat(T[2], .60, .15), seat(T[2], .62, .62), seat(T[3], .62, .22), seat(T[3], .62, .72), seat(T[4], .58, .45)]
    B += both(pipe_row(row, [.72, 1.00, 1.28, 1.42, 1.12, .84], [(.50, -.02, 1), (.48, .06, 1), (.46, .14, 1), (.44, .24, 1), (.40, .36, 1), (.36, .52, 1)],
                       r=[.120, .140, .155, .160, .140, .115], bevel=.012, seed=21))
    row = [seat(T[2], .84, .10), seat(T[2], .86, .55), seat(T[3], .86, .15), seat(T[3], .86, .62)]
    B += both(pipe_row(row, [.48, .62, .66, .52], [(.95, .05, 1), (.95, .12, 1), (.92, .2, 1), (.88, .3, 1)], r=[.085, .098, .100, .085], bevel=.009, seed=8, cores=False, fringe=False))
    body = part('body', B, parent=r, origin=(0, -.1, 2.70))

    # ---- head: ram of stacked bone lamellae in front of a low armoured skull
    skull = [(-3.02, 1.90, .42, .34, .40), (-2.75, 2.02, .60, .44, .46), (-2.35, 2.26, .60, .46, .46), (-1.95, 2.50, .52, .46, .46), (-1.70, 2.60, .30, .30, .30)]
    H = [hull(skull, 16, 2, folds=3, fold=.03, mat='chitin_mid')]
    crown = Shell((0, -3.10, 2.02), (0, -2.12, 2.46), (.52, .36), (.80, .56), arc=94, t=.10, lift=.08, keel=.08, keel_w=.14, point=.14, lobes=.12, sweep=0.0, rim_w=.10, ribs=.015,
                  nu=14, nv=4, steps=2, band='chitin_mid', square=2.5)
    frill = Shell((0, -2.40, 2.36), (0, -1.72, 2.72), (.80, .56), (1.22, .92), arc=88, t=.11, lift=.12, keel=.10, keel_w=.12, teeth=7, tooth=.24, sweep=.1, rim_w=.15, ribs=.07, nu=14,
                  nv=3, steps=1, band='chitin_mid')
    H += [crown.build(), frill.build()] + pores([frill], us=(.33, .66), v=.60, r=.055, long=2.0)
    fup = (0, -1, .30)
    ram = [Shell((0, -2.86, 2.50), (0, -3.10, 1.98), (.66, .30), (1.02, .54), arc=88, t=.17, lift=.05, bulge=.04, keel=.10, keel_w=.18, point=.16, rim_w=.13, up=fup, nu=14, nv=4, steps=1,
                 mat='chitin_light', rim='chitin_light', square=2.7, sweep=.08),
           Shell((0, -3.04, 2.12), (0, -3.10, 1.62), (.92, .44), (.92, .50), arc=88, t=.17, lift=.05, bulge=.03, keel=.10, keel_w=.18, point=.16, rim_w=.13, up=fup, nu=14, nv=4, steps=1,
                 mat='chitin_light', rim='chitin_light', square=2.7, sweep=.08),
           Shell((0, -2.99, 1.74), (0, -2.95, 1.40), (.76, .36), (.58, .34), arc=86, t=.15, lift=.04, bulge=.03, keel=.08, keel_w=.2, point=.10, rim_w=.10, up=fup, nu=12, nv=3, steps=1,
                 mat='chitin_light', rim='chitin_light', square=2.5, sweep=.08)]
    H += [s.build() for s in ram]
    for sh, pt, f0 in ((ram[0], .16, .04), (ram[1], .14, .34)):                                           # dark anvil prow over the lamellae
        H.append(grow(sh, .23, f0, .80, arc=22, t=.12, lift=.0, keel=.09, keel_w=.45, point=pt, rim_w=.07, up=fup, nu=6, nv=2, steps=1, sweep=.05).build())
    # dark clamps that lock the ram to the skull, and impact studs on it
    for sh, u, v in ((ram[0], .72, .45), (ram[1], .74, .45)):
        p, n = sh.at(u, v)
        H += both([limb_loft(p + V((.10, .34, .04)), p + n * .03 + V((-.16, 0, 0)), [(0, .10, .09, 0, 'chitin_dark'), (.7, .10, .09, 0, 'chitin_dark'), (.8, .11, .10, 0, 'chitin_light'), (1, .05, .05, 0, 'chitin_light')],
                              segs=8, square=2.6)])
    for sh, us in ((ram[0], (.32, .52)), (ram[1], (.32, .50))):                       # blunt impact knuckles, worn round
        for u in us:
            p, n = sh.at(u, .36)
            for q in (p, V(flip(tuple(p)))):
                H.append(sphere(.105, 9, 5, loc=tuple(q - V((n.x if q is p else -n.x, n.y, n.z)) * .015), scale=(1.15, .8, .9), mat='chitin_light', smooth=180))
    H += eye_cluster([(*crown.at(.56, .60), .105), (*crown.at(.72, .44), .072), (*crown.at(.44, .42), .058), (*crown.at(.76, .66), .055), (*crown.at(.40, .60), .046)], socket='chitin_dark', segs=12)
    # tusk horns: from the cheeks, out and forward past the ram
    H += both(horn([(.66, -2.42, 2.22), (1.16, -2.52, 2.12), (1.46, -2.98, 1.92), (1.36, -3.52, 1.86), (1.05, -3.86, 2.02)], .21, rings=6, segs=12, samples=5))
    H += both(horn([(.62, -2.38, 2.02), (.96, -2.40, 1.72), (1.12, -2.74, 1.44), (1.00, -3.10, 1.36)], .13, rings=4, segs=9, samples=4))
    p, n = frill.at(.24, .30)
    H += both(horn([p - n * .06, p + n * .28 + V((.05, -.06, 0)), p + n * .52 + V((.12, -.34, .04))], .10, rings=3, segs=8))
    H += both(tendril([(.26, -3.0, 1.40), (.31, -3.10, 1.14), (.22, -3.06, .90)], .055, .012, segs=7, samples=3))
    head = part('head', H, parent=body, origin=NECK)
    lower_jaw(head, (0, -2.22, 1.52), 1.05, .98, depth=.24, teeth=6, angle=20)

    for i, (hip, knee, tip, k) in enumerate(LEGS, start=1):
        pillar_leg(body, i, hip, knee, tip, k)

    # ---- tail club
    e, d = V(TAIL[2]), (V(TAIL[2]) - V(TAIL[1])).normalized()
    club = both([blade([e + V((.05, -.10, 0)), e + V((.34, .06, .04)), e + V((.52, .34, .10))], .12, .07, up=(0, -1, .2), root_mat='chitin_dark', root=.2, samples=3),
                 blade([e + V((.05, -.32, .02)), e + V((.34, -.20, .05)), e + V((.50, .04, .12))], .10, .06, up=(0, -1, .2), root_mat='chitin_dark', root=.2, samples=3)])
    club += pipe_row([e + V((0, -.26, .16)), e + V((0, -.02, .12))], [.46, .56], [(0, .8, 1), (0, 1.5, .8)], r=[.085, .095], bevel=.008, seed=3, fringe=False)
    tail_chain(body, TAIL, [(.36, .31), (.29, .25), (.20, .17)], extra={1: club}, nu=12, nv=3, spines=1)

    for i, (y, z) in enumerate(CRADLES):
        empty('core_anchor' if i == 0 else 'core_anchor.001', (0, y, z + .44), parent=body)
    empty('hit_center', (0, -.25, 2.70), parent=body)
    return rescale(r, 0.94)


if __name__ == '__main__':
    reset_scene(seed=23)
    finish_enemy(build(), 'huge', focus=(0, -2.7, 2.1), zoom=1.9)
