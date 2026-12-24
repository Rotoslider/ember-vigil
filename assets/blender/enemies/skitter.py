"""Skitter - fast swarm unit of the Chorus  ->  public/models/enemy_skitter.glb

Small, six legs, ~1.4 m.  A low, flat dart of a creature: a bone skull mask with a cluster of eyes, needle mandibles and swept-back
feelers, a short plated thorax between six long splayed legs, and a teardrop abdomen whose crystals are raked hard backwards like
an exhaust.  The free thorax top is the seat of a stolen core.

    .tools/blender/blender -b --python assets/blender/enemies/skitter.py

Node tree
    enemy_skitter
    `- body                      thorax, tergites, hip sockets       pivot (0, 0, 0.42)
       |- head                   mask, eyes, feelers                 pivot at the neck
       |  `- jaw_L, jaw_R        needle mandibles                    {hinge, Z, +-32}
       |- abdomen                teardrop shell with raked crystals  pivot at the waist
       |- leg_<L|R><1..3>_a -> _b -> _tip
       `- core_anchor, hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403

# left legs: hip, knee, tip, hip radius
LEGS = [((0.125, -0.20, 0.41), (0.34, -0.49, 0.62), (0.47, -0.80, 0), 0.036),
        ((0.150, -0.02, 0.41), (0.49, -0.05, 0.65), (0.76, -0.08, 0), 0.036),
        ((0.120, 0.15, 0.41), (0.37, 0.43, 0.68), (0.56, 0.80, 0), 0.040)]
SPINE = [(-0.33, 0.41, 0.06, 0.055, 0.06), (-0.22, 0.42, 0.135, 0.085, 0.09), (-0.02, 0.425, 0.155, 0.10, 0.10),
         (0.16, 0.42, 0.115, 0.08, 0.08), (0.27, 0.42, 0.055, 0.05, 0.05)]
GASTER = [(0.21, 0.42, 0.04, 0.04, 0.04), (0.30, 0.44, 0.12, 0.08, 0.085), (0.44, 0.47, 0.185, 0.115, 0.12), (0.60, 0.51, 0.135, 0.085, 0.085),
          (0.74, 0.56, 0.02, 0.02, 0.02)]


def build():
    r = root('enemy_skitter')
    # ---- thorax: three tergites, wide lobes shielding the hips
    T = shell_run(SPINE, [-0.34, -0.12, 0.06, 0.24], overlap=0.35, clearance=0.014, arc=[96, 92, 96], t=0.016, lift=[0.026, 0.02, 0.016], keel=0.016,
                  keel_w=0.14, square=2.05, ribs=0.008, point=[0.05, 0.035, 0.03], lobes=[0.05, 0.05, 0.03], rim_w=0.020, steps=[1, 1, 1],
                  band='chitin_mid', nu=[12, 8, 8], nv=2)
    B = [s.build() for s in T] + [hull(SPINE, 10, 2, folds=3, fold=0.01)]
    B.append(Shell((0, -0.26, 0.42), (0, 0.10, 0.42), (0.10, 0.09), (0.12, 0.105), arc=60, t=0.012, up=(0, 0, -1), rim=None, mat='chitin_mid', nu=6, nv=2).build())
    B += T[0].studs((-0.72, -0.4, 0.4, 0.72), 0.85, 0.055, 0.012) + T[1].studs((-0.85, 0.85), 0.8, 0.06, 0.012)
    B += pores([T[1]], us=(0.55,), v=0.5, r=0.013)
    for hip, knee, _, rad in LEGS:
        B += hip_sockets(hip, knee, rad * 1.05, segs=8)
    body = part('body', B, parent=r, origin=(0, 0, 0.42))

    # ---- head: bone mask over a dark skull
    skull = [(-0.62, 0.345, 0.03, 0.02, 0.02), (-0.54, 0.36, 0.075, 0.045, 0.045), (-0.42, 0.39, 0.095, 0.065, 0.06), (-0.30, 0.41, 0.06, 0.055, 0.055),
             (-0.24, 0.41, 0.03, 0.03, 0.03)]
    H = [hull(skull, 10, 2, mat='chitin_mid')]
    mask = Shell((0, -0.665, 0.345), (0, -0.37, 0.425), (0.028, 0.02), (0.135, 0.078), arc=92, t=0.016, lift=0.022, keel=0.02, keel_w=0.15, teeth=5,
                 tooth=0.065, sweep=0.0, rim='chitin_dark', rim_w=0.02, mat='chitin_light', square=2.05, ribs=0.014, nu=12, nv=3, steps=1)
    H.append(mask.build())
    H += eye_cluster([(*mask.at(0.50, 0.42), 0.023), (*mask.at(0.62, 0.23), 0.015), (*mask.at(0.30, 0.30), 0.012)],
                     socket='chitin_dark', segs=7)
    p, _ = mask.at(0.32, 0.72)                            # feelers swept back over the thorax
    H += both(horn([p, p + V((0.05, -0.05, 0.10)), p + V((0.13, 0.07, 0.19)), p + V((0.20, 0.28, 0.19))], 0.013, rings=4, segs=5, root=0.15, samples=3))
    head = part('head', H, parent=body, origin=(0, -0.29, 0.41))
    mandible_pair(head, (0.05, -0.55, 0.335), [(0.125, -0.66, 0.325), (0.12, -0.78, 0.31), (0.03, -0.87, 0.295)], 0.026, 0.013, teeth=1, angle=32, samples=3)

    # ---- abdomen with raked crystals
    G = shell_run(GASTER, [0.23, 0.40, 0.55, 0.72], overlap=0.35, clearance=0.014, arc=[105, 105, 110], t=0.016, lift=[0.018, 0.018, 0.012], keel=0.014,
                  keel_w=0.16, square=2.05, ribs=0.007, point=[0.03, 0.035, 0.05], lobes=[0.03, 0.03, 0.02], rim_w=0.018, steps=[0, 0, 0], band='chitin_mid',
                  nu=[10, 10, 8], nv=2)
    A = [s.build() for s in G] + [hull(GASTER, 8, 2, folds=3, fold=0.008, mat='flesh')]
    A += pores(G[:2], us=(0.66,), v=0.5, r=0.014)
    def seat(k, u, v):                                    # raked pipes: sink the seat so the collars stay buried
        q, m = G[k].at(u, v)
        return q - m * 0.022

    A += pipe_row([seat(0, 0, 0.40), seat(1, 0, 0.30), seat(2, 0, 0.10)], [0.20, 0.32, 0.26], [(0, 0.75, 1), (0, 1.0, 0.95), (0, 1.35, 0.8)],
                  r=[0.024, 0.032, 0.026], seed=5, collar='chitin_mid')
    A += both(pipe_row([seat(0, 0.34, 0.75), seat(1, 0.36, 0.75)], [0.21, 0.20], [(0.42, 1.0, 0.85), (0.38, 1.35, 0.75)], r=[0.024, 0.021], seed=8,
                       cores=False, fringe=False))
    for u in (0.8,):
        A += G[1].studs((-u, u), 0.8, 0.05, 0.011) + G[2].studs((-u, u), 0.6, 0.045, 0.010)
    part('abdomen', A, parent=body, origin=(0, 0.25, 0.42))

    # ---- legs
    for i, (hip, knee, tip, rad) in enumerate(LEGS, start=1):
        leg_pair(body, i, hip, knee, tip, r=rad, r_knee=rad * 0.74, r_foot=0.009, claw=0.26, spurs=2, spur_len=0.075, kneecap=1.1, toes=0,
                 segs=6, nu=6, detail=0)

    empty('core_anchor', (0, -0.04, 0.80), parent=body)
    empty('hit_center', (0, 0.05, 0.44), parent=body)
    return r


if __name__ == '__main__':
    reset_scene(seed=7)
    finish_enemy(build(), 'small', focus=(0, -0.45, 0.42), zoom=2.0)
