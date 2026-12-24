"""Warder - shield-bearer of the Chorus  ->  public/models/enemy_warder.glb

Medium, four stout legs, broad and low like a tortoise beetle.  A crystal tuning fork, taller than the rest of the animal,
grows out of an armoured yoke between its shoulders; a resonator node hangs between the prongs and seeds the shield dome.
The stolen core rides behind the fork in a cradle of short organ pipes.

    .tools/blender/blender -b --python assets/blender/enemies/warder.py

Node tree
    enemy_warder
    `- body                      carapace, pauldrons, yoke, fork, pipes
       |- head -> jaw_L, jaw_R   shovel head with a bone brow plate, short mandibles {hinge, Z}
       |- spin_node              resonator between the prongs {Z, 1.6}
       |- tail1 -> tail2         short plated tail
       |- leg_<L|R><1|2>_a -> _b -> _tip
       `- fx_main (resonator), core_anchor, hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_b_kit import *  # noqa: E402,F401,F403

HIP1, KNEE1, TIP1 = (0.46, -0.40, 0.86), (1.00, -0.74, 1.20), (1.22, -0.98, 0)
HIP2, KNEE2, TIP2 = (0.44, 0.40, 0.84), (0.98, 0.76, 1.16), (1.20, 1.00, 0)
NECK = (0, -0.70, 0.94)
NODE = (0, 0.02, 2.66)

SPINE = [(-0.80, 0.94, 0.16, 0.12, 0.13), (-0.58, 0.96, 0.42, 0.24, 0.22), (-0.22, 0.98, 0.60, 0.34, 0.28),
         (0.18, 0.97, 0.60, 0.33, 0.27), (0.54, 0.93, 0.42, 0.23, 0.20), (0.84, 0.90, 0.18, 0.12, 0.12)]


def fork():
    """yoke + two crystal prongs + stalk with the finger cup (all part of the body)"""
    F = []
    # swollen root boss on the carapace with a bone lip
    F.append(lathe([(0, 1.12), (0.40, 1.14), (0.385, 1.27, .03), (0.30, 1.36, .03), (0.29, 1.40, .01), (0.245, 1.41, .01), (0.235, 1.36), (0, 1.36)], 16,
                   mat='chitin_mid', loc=(0, 0.02, 0), scale=(1.0, 0.86, 1.0)))
    F.append(torus(0.262, 0.026, 16, 5, loc=(0, 0.02, 1.395), scale=(1.0, 0.86, 1.0), mat='chitin_light'))
    path = [(0.03, 0.02, 1.24), (0.25, 0.02, 1.40), (0.475, 0.02, 1.68), (0.52, 0.02, 2.14), (0.43, 0.02, 2.66), (0.30, 0.02, 3.10)]
    D, C, M = 'chitin_dark', 'chitin_light', 'chitin_mid'
    # four overlapping lamellae climbing the prong; each flares, ends in a bone lip and steps back
    st, n, t_end = [(0.0, 0.15, 0.17, M)], 4, 0.56
    for i in range(n):
        a, b = 0.02 + (t_end - 0.02) * i / n, 0.02 + (t_end - 0.02) * (i + 1) / n
        k0, k1 = 0.150 - 0.015 * i, 0.150 - 0.015 * (i + 1)
        st += [(a, k0 * 0.86, k0 * 0.98, D), ((a + b) / 2, k0 * 0.98, k0 * 1.12, D), (b - 0.022, k1 * 1.12, k1 * 1.30, C), (b - 0.004, k1 * 1.14, k1 * 1.32, C), (b, k1 * 0.84, k1 * 0.96, M)]
    half = [curve_loft(path, st, segs=10, smooth=42.0)]
    half.append(crystal_beam(path, 0.098, t0=0.52, t1=1.0, rings=4, taper=0.92, tip=0.16, flat=1.25, bevel=0.007))
    # thorns up the outer edge, growing longer towards the top
    pth = smooth_path(path, 6)
    for t, L in ((0.26, 0.15), (0.40, 0.19), (0.54, 0.25)):
        p, d = path_at(pth, t)
        o = V((1, 0, 0)) - d * d.x
        o.normalize()
        half.append(blade([p + o * 0.07, p + o * (0.10 + L * 0.45) + d * L * 0.25, p + o * (0.08 + L * 0.62) + d * L * 1.15], 0.045, 0.026, up=o, samples=2))
    # crystal slivers bursting from the last lip, and glowing teeth down the inside of the fork
    p, d = path_at(pth, 0.545)
    for y, L in ((-0.085, 0.36), (0.085, 0.29)):
        half.append(organ_pipe(p + V((0.02, y, 0)), d + V((0.10, y * 1.6, 0)), 0.036, L, tip=0.4))
    for t in (0.30, 0.38, 0.46):
        p, d = path_at(pth, t)
        i = V((-1, 0, 0)) + d * d.x
        i.normalize()
        half.append(bipyramid(p + i * 0.105, i + d * 0.35, 0.026, 0.10, 0.05, mat='crystal_core'))
    F += both(half)
    # stalk: rises out of the yoke and ends in a four-fingered cup around the resonator
    x, y, z = NODE
    F.append(curve_loft([(0, y, 1.34), (0, y, 1.9), (0, y, z - 0.24)],
                         [(0, 0.11, 0.11, 'flesh'), (0.22, 0.066, 0.066, D), (0.36, 0.075, 0.075, C), (0.39, 0.077, 0.077, 'flesh'), (0.40, 0.046, 0.046, D), (0.58, 0.060, 0.060, C), (0.61, 0.062, 0.062, 'flesh'), (0.62, 0.036, 0.036, 'flesh'), (0.82, 0.034, 0.034, D), (0.90, 0.066, 0.066, C), (0.96, 0.070, 0.070, C), (1.0, 0.03, 0.03, D)], segs=6))
    for a in (45, 135, 225, 315):
        q = polar(1, a, 0)
        c = V((0, y, z - 0.27))
        F.append(blade([c + q * 0.03, c + q * 0.135 + V((0, 0, 0.08)), c + q * 0.150 + V((0, 0, 0.21)), c + q * 0.095 + V((0, 0, 0.33))], 0.022, 0.014, up=tuple(q), samples=2))
    return F


def build():
    r = root('enemy_warder')
    # ---- carapace: four broad tergites flaring over the hips
    T = shell_run(SPINE, [-0.84, -0.42, -0.02, 0.36, 0.78], overlap=0.3, clearance=0.035, arc=[92, 88, 88, 94], t=0.042, lift=[0.05, 0.05, 0.05, 0.04], keel=[0.05, 0.03, 0.04, 0.05],
                  keel_w=0.11, square=2.2, ribs=[0.014, 0.018, 0.018, 0.014], point=[0.08, 0.05, 0.07, 0.10], lobes=[0.10, 0.14, 0.14, 0.10], bulge=0.03, rim_w=0.042,
                  steps=[2, 1, 1, 1], nu=[14, 14, 14, 12], nv=2, band='chitin_mid')
    B = [s.build() for s in T]
    B.append(hull(SPINE, 10, 2, folds=5, fold=0.02, mat='chitin_mid'))
    for y0, y1, w0, w1 in ((-0.66, 0.06, 0.34, 0.46), (0.0, 0.68, 0.46, 0.28)):
        B.append(Shell((0, y0, 0.96), (0, y1, 0.95), (w0, 0.24), (w1, 0.28), arc=60, t=0.025, lift=0.015, up=(0, 0, -1), rim=None, mat='chitin_mid', nu=8, nv=1).build())
    B += pores(T, us=(0.62,), v=0.55, r=0.026, long=2.0)
    for s in T:
        B += s.studs((-0.88, 0.88), 0.82, 0.14, 0.027)
    B += T[1].studs((-0.45, 0.45), 0.55, 0.045, 0.02, back=0.3)
    # pauldrons: a pair of lamellar shoulder shields fanning over the front hips
    for k, (dz, s) in enumerate(((0.0, 1.0), (0.055, 0.78))):
        B += both(Shell((0.26 + 0.04 * k, -0.42, 1.10 + dz), (0.80 - 0.13 * k, -0.62, 1.22 + dz), (0.15 * s, 0.08), (0.27 * s, 0.15), arc=86, t=0.032, lift=0.02, bulge=0.03, keel=0.03,
                        keel_w=0.16, teeth=5 if not k else 0, tooth=0.06, point=0 if not k else 0.05, rim_w=0.042, nu=10, nv=2, steps=1, band='chitin_mid').build())
    B += hip_sockets(HIP1, KNEE1, 0.145) + hip_sockets(HIP2, KNEE2, 0.135)
    B += fork()
    # core cradle behind the fork: short stepped pipes in a U, opening upwards
    row = [T[2].at(0.50, 0.30)[0], T[2].at(0.50, 0.78)[0], T[3].at(0.50, 0.42)[0], T[3].at(0.28, 0.80)[0]]
    B += both(pipe_row(row, [0.30, 0.40, 0.48, 0.40], [(0.75, 0.0, 1), (0.70, 0.2, 1), (0.60, 0.55, 1), (0.22, 0.9, 1)], r=[0.046, 0.056, 0.062, 0.052], seed=5))
    # two small crystals in front of the yoke
    B += both(pipe_row([T[1].at(0.24, 0.18)[0]], [0.36], (0.42, -0.30, 1), r=0.040, fringe=False, seed=9))
    body = part('body', B, parent=r, origin=(0, 0, 0.96))
    spin = [bipyramid(NODE, (0, 0, 1), 0.085, 0.24, 0.17, waist=0.16, mat='crystal_core')]
    for a in (0, 120, 240):
        spin.append(bipyramid(V(NODE) + polar(0.105, a, 0.02), (0, 0, 1), 0.022, 0.12, 0.08, mat='crystal'))
    part('spin_node', spin, parent=body, origin=NODE, props={'axis': 'Z', 'speed': 1.6})

    # ---- head: shovel-shaped, bone brow plate like a tower shield
    skull = [(-1.34, 0.66, 0.08, 0.035, 0.03), (-1.22, 0.70, 0.18, 0.07, 0.06), (-1.02, 0.77, 0.25, 0.12, 0.10), (-0.82, 0.88, 0.22, 0.13, 0.12), (-0.64, 0.95, 0.10, 0.08, 0.08)]
    H = [hull(skull, 12, 2, mat='chitin_mid')]
    crest = Shell((0, -1.12, 0.79), (0, -0.72, 1.06), (0.25, 0.12), (0.50, 0.22), arc=88, t=0.04, lift=0.05, keel=0.06, keel_w=0.12, teeth=3, tooth=0.17, sweep=0.12, rim_w=0.065,
                  nu=12, nv=2, steps=1, ribs=0.035, band='chitin_mid')
    brow = Shell((0, -1.42, 0.665), (0, -0.98, 0.835), (0.12, 0.05), (0.30, 0.145), arc=86, t=0.034, lift=0.03, keel=0.05, keel_w=0.14, point=0.10, lobes=0.05, sweep=0.0, rim_w=0.035,
                 nu=12, nv=3, mat='chitin_light', rim='chitin_dark')
    H += [crest.build(), brow.build()]
    H += eye_cluster([(*brow.at(0.62, 0.62), 0.038), (*brow.at(0.76, 0.42), 0.026), (*brow.at(0.60, 0.36), 0.020), (*brow.at(0.40, 0.50), 0.018)], socket='chitin_dark', segs=8)
    H += pores([crest], us=(0.36,), v=0.60, r=0.028, long=2.2)
    H += both(blade([(0.22, -0.98, 0.76), (0.38, -1.02, 0.72), (0.46, -1.18, 0.70)], 0.045, 0.022, samples=2))
    H += both(tendril([(0.07, -1.30, 0.64), (0.10, -1.40, 0.55), (0.07, -1.44, 0.46)], 0.02, 0.005, segs=5, samples=2))
    head = part('head', H, parent=body, origin=NECK)
    mandible_pair(head, (0.17, -1.16, 0.65), [(0.30, -1.32, 0.62), (0.29, -1.50, 0.60), (0.10, -1.62, 0.58)], 0.062, 0.034, teeth=1, angle=24, samples=3)

    # ---- stout legs
    kw = dict(r_foot=0.032, spurs=2, spur_len=0.18, toes=2, claw=0.22, nu=8)
    leg_pair(body, 1, HIP1, KNEE1, TIP1, r=0.150, r_knee=0.118, kneecap=1.1, **kw)
    leg_pair(body, 2, HIP2, KNEE2, TIP2, r=0.140, r_knee=0.110, kneecap=1.0, **kw)

    tail_chain(body, [(0, 0.78, 0.90), (0, 1.04, 0.88), (0, 1.32, 0.95)], [(0.17, 0.11), (0.12, 0.085), (0.05, 0.045)], nu=8, nv=2,
               extra={1: both(blade([(0.03, 1.26, 0.94), (0.10, 1.38, 0.98), (0.07, 1.52, 1.08)], 0.034, 0.018, up=(1, 0, 0), samples=2))})

    empty('fx_main', NODE, parent=body)
    empty('core_anchor', (0, 0.58, 1.60), parent=body)
    empty('hit_center', (0, 0, 1.0), parent=body)
    return rescale(r, 0.88)


if __name__ == '__main__':
    reset_scene(seed=21)
    finish_enemy(build(), 'medium', focus=(0, -0.7, 1.0), zoom=2.0)
