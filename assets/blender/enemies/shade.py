"""Shade - cloaked stalker of the Chorus  ->  public/models/enemy_shade.glb

Medium, four legs, ~2.7 m.  A low, narrow predator: body slung between high knees, a long hooded wedge head with paired slit eyes and stabbing
sickle mandibles, and three pairs of swept-back blade plates that turn the whole back into an arrowhead.  Almost no crystals - only thin
glowing slits in the blades (the cloak emitters) and one raked row of slivers along the spine.

    .tools/blender/blender -b --python assets/blender/enemies/shade.py

Node tree
    enemy_shade
    `- body                      thorax, tergites, blade plates      pivot (0, 0, 0.62)
       |- head                   hood, cheek blades, eyes            pivot at the neck
       |  `- jaw_L, jaw_R        sickle mandibles                    {hinge, Z, +-30}
       |- tail1 -> tail2 -> tail3 (scythe tip)
       |- leg_<L|R><1|2>_a -> _b -> _tip
       `- core_anchor, hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_c_kit import *  # noqa: E402,F401,F403

HIP1, KNEE1, TIP1 = (0.20, -0.40, 0.62), (0.66, -0.66, 1.00), (0.92, -1.14, 0)
HIP2, KNEE2, TIP2 = (0.18, 0.36, 0.62), (0.68, 0.66, 1.04), (0.94, 1.10, 0)
NECK = (0, -0.66, 0.68)
TAIL = [(0, 0.60, 0.66), (0, 0.90, 0.71), (0, 1.17, 0.80), (0, 1.40, 0.94)]
SPINE = [(-0.76, 0.68, 0.08, 0.08, 0.09), (-0.60, 0.68, 0.17, 0.13, 0.14), (-0.34, 0.68, 0.225, 0.17, 0.18), (0.02, 0.66, 0.19, 0.15, 0.15),
         (0.36, 0.65, 0.165, 0.13, 0.13), (0.68, 0.66, 0.08, 0.075, 0.075)]


def build():
    r = root('enemy_shade')
    # ---- thorax: long plates with strongly pointed rear edges
    T = shell_run(SPINE, [-0.80, -0.42, -0.10, 0.22, 0.58], overlap=0.34, clearance=0.02, arc=[100, 96, 96, 100], t=0.024, lift=[0.04, 0.03, 0.03, 0.02],
                  keel=[0.05, 0.045, 0.04, 0.03], keel_w=0.14, square=2.0, ribs=0.010, point=[0.13, 0.12, 0.11, 0.10], lobes=[0.09, 0.08, 0.08, 0.05],
                  rim_w=0.024, steps=[2, 1, 1, 1], band='chitin_mid', nu=[16, 12, 12, 10], nv=3)
    B = [s.build() for s in T] + [hull(SPINE, 12, 3, folds=6, fold=0.014, mat='chitin_mid')]
    for y0, y1, w0, w1 in ((-0.60, -0.24, 0.13, 0.19), (-0.30, 0.10, 0.19, 0.17), (0.04, 0.50, 0.17, 0.11)):
        B.append(Shell((0, y0, 0.67), (0, y1, 0.66), (w0, 0.15), (w1, 0.15), arc=60, t=0.016, lift=0.012, up=(0, 0, -1), rim=None, mat='chitin_mid', nu=8, nv=2).build())
    B += pores(T[1:3], us=(0.72,), v=0.5, r=0.014, long=2.4)
    B += hip_sockets(HIP1, KNEE1, 0.078) + hip_sockets(HIP2, KNEE2, 0.074)

    # ---- blade plates: three overlapping pairs swept back, leading edges bone, glowing slits
    def seat(k, u, v, sink=0.03):
        p, n = T[k].at(u, v)
        return p - n * sink

    a = seat(0, 0.44, 0.52)
    B += both(vane([a, a + V((0.20, 0.20, 0.14)), a + V((0.42, 0.60, 0.22)), a + V((0.50, 1.16, 0.24))], 0.165, 0.026, (1, -0.25, 0.25),
                   slit=(0.18, 0.62), n=11, ridges=0.10))
    b = seat(1, 0.34, 0.45)
    B += both(vane([b, b + V((0.09, 0.22, 0.18)), b + V((0.19, 0.58, 0.33)), b + V((0.21, 1.04, 0.42))], 0.140, 0.022, (1, -0.2, 0.55),
                   slit=(0.18, 0.60), n=10, ridges=0.10))
    c = seat(2, 0.55, 0.40)
    B += both(vane([c, c + V((0.13, 0.20, 0.05)), c + V((0.22, 0.46, 0.09)), c + V((0.24, 0.78, 0.10))], 0.085, 0.020, (1, -0.2, 0.1),
                   slit=(0.18, 0.60), n=9, ridges=0.10))
    # shoulder lancets in front of the first pair
    q = seat(0, 0.62, 0.34)
    B += both(vane([q, q + V((0.12, 0.10, 0.06)), q + V((0.21, 0.32, 0.08)), q + V((0.23, 0.55, 0.07))], 0.060, 0.018, (1, -0.3, 0), n=7))
    # spine: one raked row of slivers
    row = [seat(0, 0, 0.80, 0.0), seat(1, 0, 0.62, 0.0), seat(2, 0, 0.42, 0.0), seat(3, 0, 0.20, 0.0)]
    B += pipe_row(row, [0.15, 0.21, 0.25, 0.20], [(0, 1.5, 1), (0, 1.6, 1), (0, 1.8, 1), (0, 2.1, 1)], r=[0.020, 0.025, 0.027, 0.022], seed=4, bevel=0.002,
                  fringe=False, cores=False, collar=None)
    body = part('body', B, parent=r, origin=(0, 0, 0.64))

    # ---- head: long hooded wedge
    skull = [(-1.50, 0.485, 0.02, 0.016, 0.016), (-1.36, 0.51, 0.062, 0.04, 0.036), (-1.12, 0.565, 0.105, 0.07, 0.062), (-0.86, 0.63, 0.115, 0.085, 0.085),
             (-0.68, 0.67, 0.085, 0.075, 0.08), (-0.58, 0.68, 0.05, 0.05, 0.05)]
    H = [hull(skull, 12, 2, mat='chitin_mid')]
    hood = Shell((0, -1.20, 0.575), (0, -0.74, 0.69), (0.10, 0.075), (0.19, 0.115), arc=96, t=0.022, lift=0.035, keel=0.035, keel_w=0.14, point=0.20, lobes=0.16,
                 sweep=0.05, rim_w=0.028, nu=14, nv=3, steps=1, ribs=0.012, band='chitin_mid')
    snout = Shell((0, -1.56, 0.485), (0, -1.12, 0.59), (0.020, 0.018), (0.122, 0.088), arc=94, t=0.018, lift=0.016, keel=0.022, keel_w=0.16, point=0.07, sweep=0.0,
                  rim_w=0.018, nu=12, nv=3)
    H += [hood.build(), snout.build()]
    ax = tuple(snout.d + V((0, 0, 0.18)))
    H += slit_eyes([(*snout.at(0.56, 0.74), 0.018, ax), (*snout.at(0.74, 0.48), 0.012, ax), (*hood.at(0.62, 0.36), 0.013, ax)], long=3.3)
    h = hood.at(0.70, 0.55)[0]                              # cheek blades: the head is an arrow too
    H += both(vane([h - V((0.03, 0, 0)), h + V((0.10, 0.10, 0.03)), h + V((0.18, 0.30, 0.07)), h + V((0.20, 0.52, 0.10))], 0.058, 0.016, (1, -0.35, 0.1), slit=(0.2, 0.55), n=8))
    p, n = hood.at(0.30, 0.42)                              # brow horns lying flat along the skull
    H += both(horn([p - n * 0.02, p + V((0.02, 0.06, 0.055)), p + V((0.05, 0.26, 0.10)), p + V((0.05, 0.46, 0.10))], 0.021, rings=3, segs=6))
    H += both(tendril([(0.022, -1.47, 0.47), (0.04, -1.56, 0.41), (0.03, -1.60, 0.35)], 0.010, 0.003, segs=5, samples=2))
    head = part('head', H, parent=body, origin=NECK)
    mandible_pair(head, (0.075, -1.24, 0.50), [(0.21, -1.40, 0.475), (0.235, -1.66, 0.455), (0.10, -1.95, 0.43)], 0.042, 0.018, teeth=1, angle=30, samples=5)

    # ---- legs: long, thin, knees above the back
    leg_pair(body, 1, HIP1, KNEE1, TIP1, r=0.076, r_knee=0.056, r_foot=0.014, claw=0.30, spurs=2, spur_len=0.15, kneecap=1.5, toes=1)
    leg_pair(body, 2, HIP2, KNEE2, TIP2, r=0.076, r_knee=0.056, r_foot=0.014, claw=0.30, spurs=2, spur_len=0.15, kneecap=1.5, toes=1)

    # ---- tail with a scythe
    e = V(TAIL[3])
    scythe = [vane([e - V((0, 0.05, 0.03)), e + V((0, 0.10, 0.14)), e + V((0, 0.12, 0.36)), e + V((0, -0.04, 0.60))], 0.062, 0.020, (0, 1, 0.2), slit=(0.15, 0.5), n=9)]
    scythe += both(blade([e + V((0.02, -0.02, 0)), e + V((0.09, 0.06, 0.05)), e + V((0.09, 0.16, 0.15))], 0.020, 0.012, up=(1, 0, 0), samples=2))
    tail_chain(body, TAIL, [(0.085, 0.08), (0.068, 0.062), (0.050, 0.046), (0.034, 0.032)], extra={2: scythe}, nu=8, nv=2)

    empty('core_anchor', (0, 0.06, 1.14), parent=body)
    empty('hit_center', (0, -0.05, 0.68), parent=body)
    crouch(r, 0.11)
    return rescale(r, 0.83)


if __name__ == '__main__':
    reset_scene(seed=21)
    finish_enemy(build(), 'medium', focus=(0, -0.95, 0.55), zoom=2.0)
