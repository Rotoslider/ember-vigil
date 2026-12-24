"""Thrall - standard line infantry of the Chorus  ->  public/models/enemy_thrall.glb

Medium, four legs, ~2.6 m.  A shield-bearing arthropod trooper: a bone-rimmed, toothed frill over a low wedge head with two
scything mandibles, a high armoured thorax, organ-pipe crystals in a horseshoe on the back (the cradle for a stolen core) and a
raised, plated tail with a crystal sting.  This is the baseline Chorus look the other kinds vary from.

    .tools/blender/blender -b --python assets/blender/enemies/thrall.py

Node tree
    enemy_thrall
    `- body                      thorax, tergites, hip sockets, crystals
       |- head                   skull, frill, horns, eyes          pivot at the neck
       |  `- jaw_L, jaw_R        mandibles                          {hinge, Z, +-28}
       |- tail1 -> tail2 -> tail3
       |- leg_<L|R><1|2>_a -> _b -> _tip
       `- core_anchor, hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403

# joints of the left side (metres)
HIP1, KNEE1, TIP1 = (0.33, -0.42, 0.98), (0.86, -0.86, 1.36), (1.10, -1.16, 0)
HIP2, KNEE2, TIP2 = (0.30, 0.30, 0.94), (0.84, 0.74, 1.30), (1.08, 1.06, 0)
NECK = (0, -0.66, 1.06)
TAIL = [(0, 0.56, 1.02), (0, 0.84, 1.07), (0, 1.09, 1.19), (0, 1.27, 1.36)]

# thorax cross-sections: y, z, half width, up, down
SPINE = [(-0.74, 1.05, 0.13, 0.13, 0.14), (-0.56, 1.07, 0.30, 0.22, 0.24), (-0.25, 1.08, 0.39, 0.28, 0.30),
         (0.10, 1.05, 0.36, 0.27, 0.27), (0.42, 1.02, 0.25, 0.20, 0.20), (0.66, 1.03, 0.12, 0.11, 0.11)]


def build():
    r = root('enemy_thrall')
    # ---- thorax
    T = shell_run(SPINE, [-0.80, -0.36, -0.06, 0.24, 0.56], overlap=0.3, clearance=0.03, arc=[102, 96, 96, 100], t=0.036, lift=[0.05, 0.04, 0.035, 0.03],
                  keel=[0.045, 0.03, 0.03, 0.03], keel_w=0.12, square=2.05, ribs=0.016, point=[0.10, 0.05, 0.05, 0.05], lobes=[0.06, 0.08, 0.08, 0.06], bulge=0.02, rim_w=0.035,
                  steps=[2, 1, 1, 1], nu=[18, 14, 14, 12], nv=3, band='chitin_mid')
    B = [s.build() for s in T]
    B.append(hull(SPINE, 12, 3, folds=5, fold=0.02, mat='chitin_mid'))
    # belly scutes: overlapping leathery plates seen from low angles
    for y0, y1, z0, z1, w0, w1 in ((-0.62, -0.26, 1.05, 1.07, 0.24, 0.31), (-0.32, 0.06, 1.07, 1.05, 0.30, 0.28), (0.0, 0.44, 1.05, 1.03, 0.27, 0.18)):
        B.append(Shell((0, y0, z0), (0, y1, z1), (w0, 0.26 * w0 / 0.24), (w1, 0.29 * w1 / 0.3), arc=62, t=0.025, lift=0.015, up=(0, 0, -1), rim=None,
                       mat='chitin_mid', nu=8, nv=2).build())
    B += pores(T[1:], us=(0.7,), v=0.52, r=0.022)
    B += T[0].studs((-0.62, -0.36, 0.36, 0.62), 0.86, 0.10, 0.024)
    for s in T[1:]:
        B += s.studs((-0.88, 0.88), 0.8, 0.11, 0.022)
    # dorsal thorns along the keel of the pronotum, tubercles on its shoulders
    for v, k in ((0.34, 0.7), (0.62, 0.85), (0.92, 1.1)):
        p, n = T[0].at(0, v)
        B.append(blade([p - n * 0.03, p + n * 0.07 * k + V((0, 0.03, 0)), p + n * 0.13 * k + V((0, 0.12, 0))], 0.034 * k, 0.016, up=(0, -1, 0.3), samples=2))
    B += T[0].studs((-0.47, -0.25, 0.25, 0.47), 0.56, 0.035, 0.018, back=0.3)
    B += hip_sockets(HIP1, KNEE1, 0.12) + hip_sockets(HIP2, KNEE2, 0.11)
    # organ pipes: a horseshoe, tallest at the rear, leaving a cradle for the core
    row = [T[1].at(0.44, 0.45)[0], T[2].at(0.44, 0.12)[0], T[2].at(0.44, 0.72)[0], T[3].at(0.42, 0.35)[0], T[3].at(0.26, 0.78)[0]]
    B += both(pipe_row(row, [0.24, 0.36, 0.50, 0.66, 0.56], [(0.62, -0.05, 1), (0.58, 0.1, 1), (0.52, 0.25, 1), (0.44, 0.45, 1), (0.16, 0.62, 1)],
                       r=[0.042, 0.052, 0.060, 0.066, 0.052], bevel=0.005, seed=3))
    body = part('body', B, parent=r, origin=(0, 0, 1.05))

    # ---- head
    skull = [(-1.42, 0.83, 0.05, 0.035, 0.03), (-1.30, 0.86, 0.12, 0.075, 0.07), (-1.10, 0.92, 0.18, 0.12, 0.11), (-0.88, 1.00, 0.19, 0.14, 0.14),
             (-0.68, 1.06, 0.14, 0.12, 0.13), (-0.58, 1.07, 0.07, 0.07, 0.07)]
    H = [hull(skull, 12, 2, mat='chitin_mid')]
    frill = Shell((0, -1.16, 0.95), (0, -0.74, 1.13), (0.17, 0.13), (0.42, 0.25), arc=98, t=0.036, lift=0.05, keel=0.05, keel_w=0.12, teeth=7, tooth=0.10,
                  sweep=0.1, rim_w=0.055, nu=12, nv=3, steps=1, ribs=0.045, band='chitin_mid')
    snout = Shell((0, -1.46, 0.835), (0, -1.06, 0.945), (0.055, 0.045), (0.205, 0.15), arc=88, t=0.028, lift=0.02, keel=0.035, keel_w=0.16, point=0.06,
                  sweep=0.0, rim_w=0.028, nu=10, nv=3)
    H += [frill.build(), snout.build()]
    H += pores([frill], us=(0.36,), v=0.62, r=0.026, long=2.2)
    eyes = [(*snout.at(0.58, 0.60), 0.040), (*snout.at(0.70, 0.36), 0.028), (*snout.at(0.36, 0.42), 0.023)]
    H += eye_cluster(eyes, segs=10)
    # brow horns sweeping forward over the eyes, cheek spines behind the jaws
    p, n = frill.at(0.42, 0.16)
    H += both(horn([p - n * 0.03, p + n * 0.10 + V((0.03, -0.08, 0)), p + n * 0.20 + V((0.06, -0.26, 0.02))], 0.036, rings=3, segs=7))
    H += both(blade([(0.15, -0.98, 0.90), (0.27, -0.96, 0.86), (0.36, -0.84, 0.86)], 0.035, 0.018, samples=2))
    H += both(tendril([(0.05, -1.36, 0.80), (0.07, -1.46, 0.72), (0.05, -1.50, 0.63)], 0.018, 0.004, segs=5, samples=2))
    head = part('head', H, parent=body, origin=NECK)
    mandible_pair(head, (0.115, -1.20, 0.82), [(0.30, -1.38, 0.79), (0.31, -1.62, 0.76), (0.10, -1.84, 0.73)], 0.062, 0.030, teeth=1, angle=28)

    # ---- legs
    leg_pair(body, 1, HIP1, KNEE1, TIP1, r=0.125, r_knee=0.092, r_foot=0.024, spurs=3, spur_len=0.19, kneecap=1.2, toes=2)
    leg_pair(body, 2, HIP2, KNEE2, TIP2, r=0.115, r_knee=0.085, r_foot=0.024, spurs=3, spur_len=0.17, kneecap=1.1, toes=2)

    # ---- tail with a crystal sting
    e, d = V(TAIL[3]), (V(TAIL[3]) - V(TAIL[2])).normalized()
    sting = [organ_pipe(e - d * 0.03, d + V((0, 0.1, 0.1)), 0.042, 0.34, bevel=0.004, tip=0.6)]
    sting += both(blade([e - d * 0.04 + V((0.03, 0, 0)), e + V((0.10, 0.04, 0.10)), e + V((0.05, 0.10, 0.26))], 0.028, 0.016, up=(1, 0, 0), samples=2))
    tail_chain(body, TAIL, [(0.15, 0.13), (0.12, 0.105), (0.09, 0.08), (0.055, 0.05)], extra={2: sting}, nu=8, nv=2)

    empty('core_anchor', (0, 0.10, 1.66), parent=body)
    empty('hit_center', (0, -0.10, 1.08), parent=body)
    return rescale(r, 0.9)               # 2.65 m from snout to sting


if __name__ == '__main__':
    reset_scene(seed=11)
    finish_enemy(build(), 'medium', focus=(0, -0.9, 0.9), zoom=2.0)
