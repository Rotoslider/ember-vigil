"""Dart - core snatcher of the Chorus  ->  public/models/enemy_dart.glb

Small, two legs, ~1.5 m of body plus tail.  A raptor sprinter built like a thrown weapon: an arrowhead skull with barbed cheeks, a lean
chest pitched forward over digitigrade legs with sickle claws, folded snatching arms, crystals raked back like exhausts and a
stiff counterbalance tail that ends in bone fletching round a crystal.

    .tools/blender/blender -b --python assets/blender/enemies/dart.py

Node tree
    enemy_dart
    `- body                      chest, tergites, hip sockets, crystals     pivot between the hips
       |- head -> jaw            arrowhead skull / lower jaw                {hinge, X, 24}
       |- anim_arm_L, anim_arm_R folded snatching scythes                   {hinge, X, 18}
       |- tail1 -> tail2 -> tail3 -> tail4
       |- leg_<L|R>1_a -> _b -> _tip      the shin node carries the hock and foot
       `- core_anchor, hit_center
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403

HIP, KNEE, TIP = (0.165, 0.06, 0.76), (0.265, -0.23, 0.54), (0.255, -0.06, 0)
HOCK = (0.265, 0.135, 0.285)             # visual ankle: the shin mesh bows back over the straight knee -> tip line
NECK = (0, -0.36, 0.765)
TAIL = [(0, 0.30, 0.83), (0, 0.53, 0.865), (0, 0.75, 0.92), (0, 0.94, 0.985), (0, 1.09, 1.05)]
# y, z, half width, up, down
SPINE = [(-0.46, 0.745, 0.055, 0.055, 0.06), (-0.33, 0.75, 0.10, 0.085, 0.10), (-0.14, 0.775, 0.145, 0.11, 0.15),
         (0.06, 0.80, 0.135, 0.105, 0.12), (0.24, 0.82, 0.095, 0.08, 0.085), (0.36, 0.835, 0.05, 0.05, 0.05)]


def raptor_leg(body):
    hip, knee, tip, hock = V(HIP), V(KNEE), V(TIP), V(HOCK)
    D, M, B = 'chitin_dark', 'chitin_mid', 'chitin_light'
    fwd = (0, -1, 0.25)
    # thigh: a heavy sprinter's haunch, deep in the leg plane
    A = [limb_loft(hip, knee, [(-0.16, .045, .06, 0, M), (0.04, .068, .105, -.01, M), (0.28, .070, .112, -.014, M), (0.62, .052, .078, -.006, M),
                               (0.9, .044, .052, 0, D), (1.0, .048, .052, 0, D), (1.1, .026, .028, 0, D)], up=(0, -0.6, 1), segs=8, smooth=70)]
    A.append(Shell(hip.lerp(knee, -0.10), hip.lerp(knee, 0.60), (.074, .108), (.072, .098), arc=112, t=.016, bulge=.012, lift=.014, keel=.018, keel_w=.2, point=.05,
                   lobes=.02, rim_w=.02, up=(0.75, -0.35, 1), nu=8, nv=2, steps=1).build())
    A.append(Shell(hip.lerp(knee, 0.50), hip.lerp(knee, 0.97), (.062, .078), (.054, .062), arc=108, t=.013, lift=.010, keel=.012, keel_w=.2, point=.035, rim_w=.016,
                   up=(0.75, -0.35, 1), nu=8, nv=2).build())
    # shank: knee -> hock, tendon behind
    P = [limb_loft(knee, hock, [(-0.12, .026, .03, 0, D), (0.03, .046, .052, 0, D), (0.25, .042, .060, .004, M), (0.6, .028, .036, 0, M), (0.92, .030, .034, 0, D),
                                (1.0, .032, .036, 0, D), (1.08, .018, .02, 0, D)], up=fwd, segs=8, smooth=60)]
    P.append(Shell(knee.lerp(hock, 0.0), knee.lerp(hock, 0.72), (.050, .056), (.036, .044), arc=104, t=.012, bulge=.010, lift=.008, keel=.014, keel_w=.22, point=.055,
                   rim_w=.017, up=(0.35, -1, -0.6), nu=8, nv=2, steps=1, sweep=.12).build())
    kd = V((0.25, -1, 0.75)).normalized()
    P.append(blade([knee - kd * .01, knee + kd * .07, knee + kd * .13 + V((0, .015, .04))], .032, .02, samples=2))      # knee spike
    hd = V((0.1, 0.85, 0.62)).normalized()
    P.append(blade([hock - hd * .012, hock + hd * .055, hock + hd * .12 + V((0, 0, .035))], .026, .015, samples=2))       # hock spur
    # metatarsus: hock -> ball of the foot
    ball = tip + V((0, 0, .05))
    P.append(limb_loft(hock, ball, [(0.0, .026, .03, 0, D), (0.15, .028, .033, 0, D), (0.55, .021, .025, 0, D), (0.86, .026, .028, 0, M), (1.0, .032, .032, 0, M),
                                    (1.14, .02, .022, 0, M)], up=(0, -1, -.6), segs=8, smooth=60))
    P.append(Shell(hock.lerp(ball, 0.10), hock.lerp(ball, 0.86), (.031, .034), (.030, .032), arc=100, t=.009, lift=.008, keel=.010, keel_w=.25, point=.03, rim_w=.014,
                   up=(0, -1, -.6), nu=6, nv=2, sweep=.1).build())
    # three running toes, a dew claw and the raised sickle claw (inner side)
    for ang, L in ((-26, .150), (4, .185), (32, .150)):
        d = V((math.sin(math.radians(ang)), -math.cos(math.radians(ang)), 0))
        P.append(blade([ball + d * .005, ball + d * L * .45 + V((0, 0, .008)), tip + d * L + V((0, 0, .003))], .021, .016, root_mat=M, root=.35, samples=2))
    P.append(blade([ball + V((0, .01, 0)), tip + V((.004, .06, .03)), tip + V((.006, .10, .003))], .017, .012, samples=2))
    P.append(blade([ball + V((-.026, -.005, .012)), ball + V((-.038, -.055, .065)), ball + V((-.040, -.125, .070)), ball + V((-.038, -.165, .015))], .024, .011,
                   root_mat=D, root=.25, samples=3))
    P.append(spur(knee.lerp(hock, .55) + V((0, .03, .02)), (0.2, .8, .5), .05, .009))
    Am, Pm = join(A), join(P)
    for s, a, b, m in (('R', mirrored(Am, 'X'), mirrored(Pm, 'X'), flip), ('L', Am, Pm, tuple)):
        pa = part(f'leg_{s}1_a', a, parent=body, origin=m(hip))
        pb = part(f'leg_{s}1_b', b, parent=pa, origin=m(knee))
        empty(f'leg_{s}1_tip', m(tip), parent=pb, size=.08)


def build():
    r = root('enemy_dart')
    # ---- chest
    T = shell_run(SPINE, [-0.45, -0.21, -0.03, 0.14, 0.32], overlap=.34, clearance=.014, arc=[104, 100, 92, 100], t=.016, lift=[.028, .022, .018, .014], keel=[.03, .022, .02, .016],
                  keel_w=.15, square=2.05, ribs=.007, point=[.07, .045, .04, .035], lobes=[.05, .06, .03, .03], rim_w=.019, steps=[1, 1, 1, 1], band='chitin_mid',
                  nu=[10, 10, 8, 8], nv=2)
    B = [s.build() for s in T] + [hull(SPINE, 8, 2, folds=5, fold=.009)]
    for y0, y1, z0, z1, w0, w1 in ((-.40, -.16, .75, .775, .09, .125), (-.20, .06, .775, .795, .125, .11)):      # breast scutes
        B.append(Shell((0, y0, z0), (0, y1, z1), (w0, w0 * 1.12), (w1, w1 * 1.18), arc=62, t=.012, lift=.010, keel=.016, keel_w=.25, up=(0, 0, -1), mat='chitin_mid',
                       rim=None, nu=6, nv=2).build())
    B += pores([T[1]], us=(.66,), v=.5, r=.013, segs=5)
    B += hip_sockets(HIP, KNEE, .062, segs=8)
    # shoulder barbs: swept-back fins that finish the arrow from above
    for k, u, v, L in ((0, .60, .72, .20), (1, .62, .74, .16)):
        p, n = T[k].at(u, v)
        B += both(blade([p - n * .02, p + n * .05 + V((.02, .05, 0)), p + n * .085 + V((.035, L, .035))], .030, .011, root_mat='chitin_dark', root=.2, samples=2))
    # exhaust pipes raked back on both sides of the spine; the free saddle between them seats the core
    def seat(k, u, v, sink=.02):
        q, m = T[k].at(u, v)
        return q - m * sink
    B += both(pipe_row([seat(1, .36, .55), seat(2, .38, .45), seat(3, .34, .30)], [.20, .29, .24], [(.42, .85, 1), (.36, 1.15, .95), (.24, 1.5, .85)],
                       r=[.023, .030, .024], seed=4, fringe=False))
    body = part('body', B, parent=r, origin=(0, 0.04, .79))

    # ---- head: arrowhead
    skull = [(-0.90, .600, .012, .010, .012), (-0.80, .625, .040, .030, .026), (-0.66, .66, .068, .050, .040), (-0.52, .70, .074, .062, .052), (-0.40, .74, .05, .05, .05),
             (-0.33, .76, .025, .03, .03)]
    H = [hull(skull, 10, 2, mat='chitin_mid')]
    mask = Shell((0, -0.945, .598), (0, -0.45, .745), (.014, .012), (.150, .078), arc=94, t=.014, lift=.030, keel=.024, keel_w=.18, point=.07, lobes=.21, sweep=0.0, rim_w=.030,
                 nu=12, nv=2, steps=2, ribs=.008, square=2.05, band='chitin_mid')
    H.append(mask.build())
    beak = Shell((0, -1.0, .575), (0, -0.74, .652), (.006, .010), (.052, .044), arc=92, t=.012, keel=.014, keel_w=.2, point=.07, sweep=0.0, mat='chitin_light', rim='chitin_light',
                 rim_w=.02, nu=8, nv=3)
    H.append(beak.build())
    H += eye_cluster([(*mask.at(.56, .52), .024), (*mask.at(.60, .36), .015), (*mask.at(.40, .60), .012)], socket='chitin_dark', segs=7)
    p, n = mask.at(.30, .80)                              # crest: three long blades swept over the neck
    H += both(blade([p - n * .02, p + n * .05 + V((.01, .08, .02)), p + n * .085 + V((.03, .28, .05))], .028, .010, root_mat='chitin_dark', root=.18, samples=2))
    head = part('head', H, parent=body, origin=NECK)
    # slender lower jaw following the slope of the beak
    J = [hull([(-.875, .562, .008, .004, .008), (-.78, .574, .026, .010, .018), (-.64, .602, .044, .014, .030), (-.52, .630, .040, .018, .026)], 8, 2, mat='chitin_dark')]
    for y, z, x in ((-.84, .570, .012), (-.79, .577, .021), (-.73, .588, .030)):
        J += both(spur((x, y, z), (.35, -.3, 1), .030, .006, segs=4))
    part('jaw', J, parent=head, origin=(0, -.54, .632), props={'motion': 'hinge', 'axis': 'X', 'angle': 24})

    # ---- snatching arms: folded mantis scythes under the chest
    s, e, w = V((.095, -.30, .70)), V((.185, -.33, .565)), V((.145, -.56, .555))
    arm = [limb_loft(s, e, [(-.15, .026, .026, 0, 'chitin_mid'), (.2, .038, .044, 0, 'chitin_mid'), (.8, .024, .027, 0, 'chitin_dark'), (1.1, .018, .018, 0, 'chitin_dark')],
                     segs=6, smooth=70),
           limb_loft(e, w, [(-.08, .015, .016, 0, 'chitin_dark'), (.18, .024, .034, 0, 'chitin_dark'), (.85, .015, .019, 0, 'chitin_dark'), (1.06, .010, .012, 0, 'chitin_dark')],
                     segs=6, smooth=70),
           blade([w, w + V((-.02, -.10, -.03)), w + V((-.06, -.14, -.13)), w + V((-.07, -.09, -.20))], .030, .012, up=(0, -1, .2), teeth=2, samples=3)]
    arm += [spur(e.lerp(w, f), (-.1, -.2, -1), .045, .008) for f in (.45, .75)]
    L = join(arm)
    R = mirrored(L, 'X')
    for nm, o, q in (('anim_arm_L', L, tuple(s)), ('anim_arm_R', R, flip(tuple(s)))):
        part(nm, o, parent=body, origin=q, props={'motion': 'hinge', 'axis': 'X', 'angle': 18})

    raptor_leg(body)

    # ---- tail with fletching
    e, d = V(TAIL[-1]), (V(TAIL[-1]) - V(TAIL[-2])).normalized()
    q = V(TAIL[-2]).lerp(e, .55)
    vane = [organ_pipe(e - d * .02, d, .021, .20, tip=.6)]
    vane += both([blade([q + V((.012, 0, 0)), q + V((.10, .06, .02)), q + V((.175, .23, .05))], .034, .009, up=(0, -1, .2), root_mat='chitin_dark', root=.2, samples=2),
                  blade([e + V((.008, 0, 0)), e + V((.06, .06, .02)), e + V((.095, .17, .045))], .024, .008, up=(0, -1, .2), samples=2)])
    vane.append(blade([q + V((0, 0, .02)), q + V((0, .06, .09)), q + V((0, .20, .17))], .032, .009, up=(0, -1, .3), root_mat='chitin_dark', root=.2, samples=2))
    tail_chain(body, TAIL, [(.075, .070), (.060, .055), (.046, .042), (.034, .032), (.022, .022)], extra={3: vane}, nu=6, nv=2)

    empty('core_anchor', (0, 0.05, 1.16), parent=body)
    empty('hit_center', (0, -0.05, .76), parent=body)
    return rescale(r, 0.95)


if __name__ == '__main__':
    reset_scene(seed=13)
    finish_enemy(build(), 'small', focus=(0, -0.62, 0.66), zoom=2.2)
