"""Manta - armoured heavy glider of the Chorus  ->  public/models/enemy_manta.glb

A 4.6 m span ray: crescent wings sheathed in overlapping scutes that run from the spine to the tips, a broad wedge head with two
curling cephalic fins, organ pipes raked back along the spine and a whip tail with a barbed crystal sting.  The belly is a bomb
bay: hanging crystals and four talons around the cradle for a stolen core.

    .tools/blender/blender -b --python assets/blender/enemies/manta.py

Node tree
    enemy_manta
    `- body                      hull, spine plates, crystals, belly cradle      pivot (0, 0, 1.15)
       |- head -> jaw_L, jaw_R   wedge skull, eyes, cephalic fins                {hinge, Z, +-16}
       |- wing_<L|R>1 -> wing_<L|R>2   inner and outer wing                      {flap, Y, +-20 / +-16}
       |- tail1 -> ... -> tail5
       `- core_anchor (under the belly, 0.8 m core clears the ground), hit_center
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_d_wings import *  # noqa: E402,F401,F403

SPINE = [(-1.02, 1.13, 0.20, 0.12, 0.12), (-0.72, 1.16, 0.40, 0.20, 0.18), (-0.25, 1.19, 0.48, 0.26, 0.24), (0.30, 1.18, 0.42, 0.24, 0.23),
         (0.80, 1.15, 0.27, 0.17, 0.17), (1.22, 1.13, 0.12, 0.11, 0.11)]
TAIL = [(0, 1.12, 1.13), (0, 1.50, 1.13), (0, 1.85, 1.15), (0, 2.17, 1.19), (0, 2.45, 1.25), (0, 2.68, 1.33)]
WING = Wing([(0.28, -0.82, 1.17), (0.75, -0.72, 1.22), (1.25, -0.40, 1.26), (1.72, 0.06, 1.25), (2.08, 0.55, 1.20), (2.28, 1.02, 1.13)],
            [(0.20, 0.98, 1.13), (0.62, 0.72, 1.17), (1.08, 0.58, 1.21), (1.52, 0.64, 1.22), (1.96, 0.86, 1.18), (2.27, 1.06, 1.13)],
            thick=(0.125, 0.018), camber=0.035, scallop=0.13, ribs=8, edge=0.010)
P1, P2 = (0.40, 0.0, 1.18), (1.27, 0.06, 1.26)
SPLIT = 0.5                                              # wing coordinate where the outer wing starts


def wing_parts(inner):
    """Left-side meshes of the inner or the outer half."""
    w = WING
    s0, s1 = (0.0, SPLIT + 0.03) if inner else (SPLIT - 0.01, 0.985)
    k = int(8 * (SPLIT if inner else 1 - SPLIT)) * 4
    W = [w.skin(s0, s1, k, [0.0, 0.05, 0.2, 0.42, 0.66, 0.84, 1.0], lambda s, c, top: 'membrane' if c > 0.84 else 'chitin_mid', smooth=60.0)]
    # scutes: root to tip, every bone rim rides over the next plate
    br = [0.05, 0.19, 0.335, 0.49] if inner else [0.475, 0.62, 0.755, 0.88]
    for i, (a, b) in enumerate(zip(br, br[1:])):
        n = i + (0 if inner else 3)
        t = 0.030 - 0.003 * n
        W.append(w.plate(a, b + 0.035, 0.02, (0.72 - 0.02 * n, 0.68 - 0.02 * n), t=t, lift=0.045 - 0.005 * n, point=0.22, nc=10, nv=3, rim_w=0.042 - 0.003 * n, ribs=0.010,
                         mat='chitin_mid', band='chitin_dark', step=0.5))
        # belly side: broad leathery scutes
        W.append(w.plate(a, b + 0.03, 0.04, 0.62, t=0.018, lift=0.018, point=0.15, nc=5, nv=2, rim='chitin_dark', step=0, side=-1, mat='chitin_dark'))
        # a glowing spiracle pair on each scute
        for c, q in ((0.30, 1.0), (0.47, 0.75)):
            p, m = w.at((a + b) / 2 + 0.025, c, t * 1.4 + 0.012), w.n((a + b) / 2, c)
            d = (w.mid(b, c) - w.mid(a, c)).normalized()
            r = (0.034 - 0.003 * n) * q
            W.append(lozenge(p, m, d, r * 1.55, 0.008, 'chitin_mid', 1.8))
            W.append(lozenge(p + m * 0.006, m, d, r, 0.010, 'crystal', 2.1))
    # finger ribs: they carry the trailing web and end in bone hooks beyond it
    for j in range(1, 8):
        s = j / 8
        if (s <= SPLIT) == inner:
            f = 1 - 0.45 * s
            W.append(w.rib(s, 0.030 * f, 0.016 * f, c0=0.60, over=0.10 * f, n=5, bone=0.42, s_root=s, h=0.004))
            W.append(w.rib(s, 0.024 * f, 0.014 * f, c0=0.45, over=0.0, n=4, bone=0.0, s_root=s, h=0.0, side=-1))
    # armoured leading edge with swept thorns
    W.append(w.spar(s0, SPLIT + 0.02 if inner else 1.0, 0.062 if inner else 0.046, 0.046 if inner else 0.012, n=9, bone=0.0 if inner else 0.24, over=0 if inner else 0.10))
    for s in ((0.17, 0.27, 0.37, 0.46) if inner else (0.56, 0.65, 0.74, 0.82)):
        p = w.mid(s, 0.0)
        d = (w.mid(s + 0.03, 0) - w.mid(s - 0.03, 0)).normalized()
        fwd = (p - w.mid(s, 0.2)).normalized()
        k = 1.15 - 0.75 * s
        W.append(blade([p - fwd * 0.03, p + fwd * 0.085 * k + d * 0.05 * k, p + fwd * 0.12 * k + d * 0.21 * k], 0.042 * k, 0.026 * k, up=(0, 0, 1), root_mat='chitin_dark', root=0.3, samples=2))
    if not inner:                                        # crystal shards crown the wrist
        for s, c, h, r in ((0.535, 0.12, 0.26, 0.034), (0.565, 0.20, 0.36, 0.040), (0.595, 0.29, 0.24, 0.031)):
            W += pipe_row([w.at(s, c, 0.022)], [h], [(0.55, 0.95, 0.75)], r=r, seed=int(s * 1000), collar='chitin_mid', fringe=False, bevel=0.003)
    return W


def lozenge(p, n, d, r, h, m, long):
    """Flat six-sided gem lying on a surface: normal ``n``, long axis ``d``."""
    s = V(d).cross(V(n)).normalized()
    ring = lambda k, z: [tuple(V(p) + V(n) * z + s * math.cos(math.pi * (i + 0.5) / 3) * r * k + V(d) * math.sin(math.pi * (i + 0.5) / 3) * r * long * k) for i in range(6)]  # noqa: E731
    return loft([ring(1.0, -0.02), ring(1.0, h * 0.4), ring(0.6, h)], mat=m, smooth=30)


def build():
    r = root('enemy_manta')
    # ---- hull and spine plates
    T = shell_run(SPINE, [-1.05, -0.62, -0.24, 0.12, 0.46, 0.80, 1.12], overlap=0.3, clearance=0.03, arc=[84, 78, 76, 76, 80, 90], t=0.034,
                  lift=[0.05, 0.045, 0.04, 0.035, 0.03, 0.025], keel=[0.05, 0.045, 0.045, 0.04, 0.035, 0.03], keel_w=0.13, square=2.1, ribs=0.014,
                  point=[0.12, 0.09, 0.08, 0.08, 0.07, 0.07], lobes=[0.07, 0.07, 0.06, 0.05, 0.04, 0.04], rim_w=0.036, steps=[2, 1, 1, 1, 1, 0], band='chitin_mid',
                  nu=[16, 14, 14, 12, 10, 10], nv=3)
    B = [s.build() for s in T] + [hull(SPINE, 14, 3, folds=6, fold=0.02)]
    for s in T[1:5]:
        B += s.studs((-0.72, 0.72), 0.84, 0.10, 0.021)
    B += T[0].studs((-0.6, -0.3, 0.3, 0.6), 0.88, 0.10, 0.022)
    for k in (0, 1, 2):                                   # keel thorns, growing to the rear
        p, n = T[k].at(0, 0.88)
        B.append(blade([p - n * 0.03, p + n * 0.09 + V((0, 0.05, 0)), p + n * (0.12 + 0.02 * k) + V((0, 0.19, 0))], 0.040, 0.018, up=(0, -1, 0.3), samples=2))

    def seat(k, u, v):
        q, m = T[k].at(u, v)
        return q - m * 0.045

    row = [seat(1, 0.44, 0.35), seat(2, 0.44, 0.15), seat(2, 0.42, 0.78), seat(3, 0.40, 0.55), seat(4, 0.36, 0.45)]
    B += both(pipe_row(row, [0.30, 0.42, 0.56, 0.62, 0.44], [(0.55, 0.75, 1), (0.50, 0.85, 1), (0.44, 1.0, 1), (0.36, 1.15, 0.95), (0.25, 1.4, 0.85)],
                       r=[0.045, 0.053, 0.062, 0.064, 0.050], bevel=0.005, seed=6))
    B.append(sphere(0.13, 10, 6, loc=(0, 1.12, 1.13), mat='flesh', smooth=180))
    # ---- belly: scutes, hanging crystals, talons round the cradle
    for y0, y1, w0, w1 in ((-0.98, -0.58, 0.24, 0.40), (-0.66, -0.36, 0.40, 0.46), (0.34, 0.68, 0.40, 0.32), (0.60, 1.00, 0.33, 0.20)):
        z0, z1 = 1.16, 1.15
        B.append(Shell((0, y0, z0), (0, y1, z1), (w0, 0.55 * w0), (w1, 0.55 * w1), arc=66, t=0.028, lift=0.02, up=(0, 0, -1), rim_w=0.03, point=0.05, mat='chitin_dark', nu=8, nv=2).build())
    B.append(torus(0.30, 0.05, 20, 8, loc=(0, -0.02, 0.945), scale=(1, 1.1, 0.8), mat='flesh', smooth=180))      # lips of the cradle
    ring = [(-0.0, -0.44, 0.40), (0.24, -0.36, 0.33), (0.20, 0.40, 0.42), (0.0, 0.50, 0.55), (0.10, 0.62, 0.36)]
    for j, (x, y, h) in enumerate(ring):
        ps = pipe_row([(x, y, 0.965 if y < 0 else 0.985)], [h], [(x * 0.9, (0.45 if y > 0 else -0.35), -1)], r=0.034 + 0.05 * h, seed=30 + j, fringe=False, bevel=0.004)
        B += both(ps) if x > 0.01 else ps
    for y, dy in ((-0.24, -0.10), (0.24, 0.10)):
        a, k, e = (0.34, y, 1.02), (0.60, y + dy, 0.80), (0.33, y + dy * 0.6, 0.30)
        B += both([limb_loft(a, k, [(-0.15, .055, .06, 0, 'flesh'), (0.1, .065, .075, 0, 'chitin_dark'), (0.7, .05, .06, 0, 'chitin_dark'), (0.74, .058, .068, 0, 'chitin_light'),
                                    (0.86, .055, .065, 0, 'chitin_dark'), (1.12, .03, .03, 0, 'chitin_dark')], segs=8),
                   blade([k, (0.62, y + dy, 0.56), e], 0.062, 0.036, up=(1, 0, 0.2), root_mat='chitin_dark', root=0.35, samples=4)])
    body = part('body', B, parent=r, origin=(0, 0, 1.15))

    # ---- head: broad wedge
    skull = [(-1.74, 0.995, 0.07, 0.02, 0.025), (-1.52, 1.04, 0.22, 0.06, 0.06), (-1.28, 1.09, 0.33, 0.11, 0.10), (-1.05, 1.13, 0.30, 0.13, 0.13), (-0.88, 1.15, 0.16, 0.10, 0.10)]
    H = [hull(skull, 14, 2, square=2.4)]
    crown = Shell((0, -1.52, 1.055), (0, -0.98, 1.16), (0.262, 0.075), (0.385, 0.155), arc=86, t=0.032, lift=0.035, keel=0.045, keel_w=0.12, teeth=7, tooth=0.09, sweep=0.0,
                  rim_w=0.045, nu=14, nv=4, steps=1, ribs=0.022, band='chitin_mid', square=2.3)
    beak = Shell((0, -1.86, 1.0), (0, -1.38, 1.082), (0.014, 0.012), (0.298, 0.098), arc=88, t=0.026, lift=0.02, keel=0.035, keel_w=0.14, point=0.13, lobes=0.05, ribs=0.012, sweep=0.0,
                 rim='chitin_dark', rim_w=0.024, mat='chitin_light', nu=12, nv=4)
    H += [crown.build(), beak.build()]
    H += eye_cluster([(*crown.at(0.62, 0.34, 0.012), 0.050), (*beak.at(0.66, 0.70, 0.004), 0.030), (*beak.at(0.68, 0.50, 0.004), 0.022)], socket='chitin_dark', segs=10)
    H += pores([crown], us=(0.33,), v=0.70, r=0.020, long=2.2)
    p, n = crown.at(0.62, 0.80)
    H += both(horn([p - n * 0.03, p + n * 0.08 + V((0.05, 0.05, 0)), p + n * 0.12 + V((0.12, 0.26, 0.03))], 0.034, rings=3, segs=7))
    for k in range(4):                                    # teeth under the wide mouth
        x = 0.05 + 0.055 * k
        H += both(spur((x, -1.60 + 0.035 * k * k * 0.5, 1.01), (0.1, -0.5, -1), 0.085 - 0.008 * k, 0.013))
    head = part('head', H, parent=body, origin=(0, -0.92, 1.15))
    # cephalic fins: broad paddles that curl in front of the mouth
    mandible_pair(head, (0.25, -1.36, 1.07), [(0.42, -1.58, 1.06), (0.45, -1.90, 1.01), (0.22, -2.12, 0.97)], 0.105, 0.034, teeth=0, angle=16, back=(0.5, 0, 1), root=0.42, samples=4,
                  extra=[spur((0.40 + 0.03 * k, -1.52 - 0.13 * k, 1.13 - 0.012 * k), (0.75, 0.5, 0.8), 0.13 - 0.02 * k, 0.022) for k in range(3)] +
                        [Shell((0.275, -1.38, 1.07), (0.408, -1.56, 1.06), (0.050, 0.112), (0.044, 0.116), arc=112, t=0.016, lift=0.004, up=(0.6, 0, 1), rim_w=0.026, point=0.05,
                               nu=8, nv=2, steps=1, band='chitin_mid').build()])

    # ---- wings
    L1, R1 = wing_nodes((body, body), 1, P1, wing_parts(True) + [sphere(0.13, 10, 6, loc=P1, mat='chitin_mid', smooth=180)], 20)
    wing_nodes((L1, R1), 2, P2, wing_parts(False), 16)

    # ---- tail
    e, d = V(TAIL[5]), (V(TAIL[5]) - V(TAIL[4])).normalized()
    sting = [organ_pipe(e - d * 0.04, d, 0.046, 0.50, tip=0.72, bevel=0.003, sink=0.05)]
    sting += both(blade([e - d * 0.05 + V((0.02, 0, 0)), e + d * 0.10 + V((0.13, 0, 0)), e + d * 0.36 + V((0.085, 0, 0))], 0.036, 0.018, up=(1, 0, 0)))
    fins = {k: both(blade([V(TAIL[k]).lerp(V(TAIL[k + 1]), 0.35) + V((0.04, 0, 0)), V(TAIL[k]).lerp(V(TAIL[k + 1]), 0.8) + V((0.17 - 0.02 * k, 0, 0)),
                           V(TAIL[k + 1]) + V((0.23 - 0.03 * k, 0.12, 0))], 0.040, 0.014, up=(0, -1, 0), samples=2)) for k in range(4)}
    fins[4] = sting
    tail_chain(body, TAIL, [(0.125, 0.115), (0.105, 0.095), (0.085, 0.08), (0.068, 0.064), (0.054, 0.052), (0.042, 0.042)], extra=fins, nu=8, nv=2, spines=0)

    empty('core_anchor', (0, 0, 0.47), parent=body)
    empty('hit_center', (0, -0.05, 1.18), parent=body)
    return r


if __name__ == '__main__':
    reset_scene(seed=33)
    finish_enemy(build(), 'large', focus=(0.1, -1.2, 1.1), zoom=2.0, ground=False)
