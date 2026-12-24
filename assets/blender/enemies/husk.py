"""Husk - walking bunker of the Chorus  ->  public/models/enemy_husk.glb

Large, six legs, ~4 m.  A beetle-tank: a wide dome of thick overlapping tergites with a second layer of dorsal scutes, a hood that
overhangs the head like a glacis (its bone rim faces forward), marginal spikes along the outline, stubby pillar-thick legs and blunt
organ pipes bursting through the seam between scutes and dome.  The flat crown between the pipe rows seats a stolen core.

    .tools/blender/blender -b --python assets/blender/enemies/husk.py

Node tree
    enemy_husk
    `- body                      dome, hood, belly, hip sockets, crystals
       |- head -> jaw_L, jaw_R   low armoured skull, crusher mandibles      {hinge, Z, +-24}
       |- abdomen                last two tergites + rear crystals          pivot at the waist
       |- leg_<L|R><1..3>_a -> _b -> _tip
       `- core_anchor, hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_a_common import edge_spikes, grow  # noqa: E402

# left legs: hip, knee, tip
LEGS = [((0.74, -0.78, 1.02), (1.32, -1.16, 1.30), (1.56, -1.44, 0)),
        ((0.82, 0.02, 1.02), (1.50, 0.02, 1.34), (1.80, 0.02, 0)),
        ((0.74, 0.80, 1.02), (1.32, 1.18, 1.32), (1.56, 1.50, 0))]
NECK = (0, -1.10, 1.06)
WAIST = (0, 0.98, 1.20)
# y, z, half width, up, down
SPINE = [(-1.35, 1.10, 0.40, 0.34, 0.30), (-1.05, 1.20, 0.80, 0.60, 0.42), (-0.45, 1.26, 1.06, 0.80, 0.48), (0.25, 1.26, 1.10, 0.84, 0.50),
         (0.85, 1.22, 0.96, 0.72, 0.44), (1.35, 1.14, 0.66, 0.50, 0.34), (1.72, 1.03, 0.30, 0.24, 0.20)]
SOFT = [(y, z, w * 0.88, u * 0.9, d) for y, z, w, u, d in SPINE]


def build():
    r = root('enemy_husk')
    dome = dict(clearance=0.05, t=0.085, keel_w=0.10, square=2.35, ribs=0.006, bulge=0.03, sweep=0.18, rim_w=0.085, steps=1, band='chitin_mid', nu=18, nv=4)
    T = shell_run(SPINE, [-0.95, -0.36, 0.20, 0.80], overlap=0.42, arc=[93, 93, 93], lift=[0.11, 0.10, 0.09], point=[0.06, 0.06, 0.06], lobes=[0.10, 0.10, 0.10], **dome)
    G = shell_run(SPINE, [0.80, 1.28, 1.74], overlap=0.42, arc=[96, 104], lift=[0.08, 0.05], point=[0.06, 0.14], lobes=[0.08, 0.04], **{**dome, 'nu': 16, 't': 0.07})

    # ---- body: soft core, dome, second layer of dorsal scutes
    B = [hull(SOFT[:6], 14, 2, folds=6, fold=0.03, mat='chitin_mid')] + [s.build() for s in T]
    S2 = [grow(s, 0.085, f0, 0.80, arc=29, t=0.075, lift=0.05, rim='chitin_dark', keel=0.05, keel_w=0.28, point=0.12, sweep=0.10, rim_w=0.07, nu=8, nv=3, steps=1, ribs=0.0) for s, f0 in zip(T, (0.44, 0.32, 0.32))]
    B += [s.build() for s in S2]
    # side scutes, one per flank and segment (narrow plates riding on the dome shoulder)
    for s in T:
        for u in (0.80,):
            a, na = s.at(u, 0.28)
            b, nb = s.at(u, 0.80)
            B += both([Shell(a - na * 0.05, b - nb * 0.05, (0.13, 0.10), (0.16, 0.10), arc=80, t=0.035, lift=0.03, keel=0.03, keel_w=0.3, point=0.10, sweep=0.1, rim_w=0.04,
                             up=tuple(na), nu=6, nv=2).build()])
    # hood: reversed plate whose bone rim faces forward over the head
    hood = Shell((0, -0.56, 1.26), (0, -1.56, 1.13), (1.15, 0.92), (0.84, 0.56), arc=92, t=0.10, lift=0.03, bulge=0.05, keel=0.06, keel_w=0.14, square=2.35,
                 teeth=5, tooth=0.10, lobes=0.16, point=0.10, sweep=0.0, rim_w=0.12, ribs=0.02, steps=2, band='chitin_mid', nu=20, nv=4)
    B.append(hood.build())
    brow = grow(hood, 0.09, 0.22, 0.80, arc=30, t=0.06, lift=0.03, keel=0.06, keel_w=0.26, point=0.16, sweep=0.1, rim_w=0.07, nu=8, nv=3, steps=1)
    B.append(brow.build())
    B += hood.studs((-0.74, -0.52, 0.52, 0.74), 0.60, 0.13, 0.045, back=0.5, segs=5) + hood.studs((-0.64, 0.64), 0.32, 0.11, 0.04, back=0.3, segs=5)
    B += pores(T, us=(0.60,), v=0.60, r=0.042, segs=6)
    for s, L in zip(T, (0.42, 0.46, 0.44)):
        B += edge_spikes(s, L)
    # belly scutes
    for y0, y1, w0, w1 in ((-1.15, -0.55, 0.52, 0.74), (-0.62, 0.05, 0.72, 0.78), (-0.02, 0.62, 0.78, 0.72), (0.55, 1.10, 0.70, 0.50)):
        B.append(Shell((0, y0, 1.18), (0, y1, 1.18), (w0, 0.46), (w1, 0.47), arc=60, t=0.05, lift=0.04, keel=0.03, up=(0, 0, -1), rim=None, mat='chitin_mid', nu=8, nv=2).build())
    for hip, knee, _ in LEGS:
        B += hip_sockets(hip, knee, 0.205)

    # blunt organ pipes breaking through the seam beside the scutes
    def seat(s, u, v, sink=0.06):
        q, m = s.at(u, v)
        return q - m * sink
    row = [seat(T[0], 0.43, 0.62), seat(T[1], 0.42, 0.20), seat(T[1], 0.44, 0.66), seat(T[2], 0.42, 0.24), seat(T[2], 0.44, 0.70)]
    B += both(pipe_row(row, [0.36, 0.52, 0.66, 0.82, 0.70], [(0.62, 0.02, 1), (0.58, 0.12, 1), (0.54, 0.22, 1), (0.48, 0.34, 1), (0.42, 0.5, 1)],
                       r=[0.080, 0.092, 0.104, 0.114, 0.096], bevel=0.008, seed=6))
    body = part('body', B, parent=r, origin=(0, 0, 1.24))

    # ---- abdomen
    A = [s.build() for s in G] + [hull(SOFT[4:], 12, 3, folds=3, fold=0.025, mat='flesh')]
    A.append(grow(G[0], 0.07, 0.30, 0.80, arc=29, rim='chitin_dark', t=0.05, lift=0.04, keel=0.04, keel_w=0.28, point=0.10, sweep=0.1, rim_w=0.06, nu=8, nv=3, steps=1).build())
    A += pores(G[:1], us=(0.62,), v=0.6, r=0.038)
    A += edge_spikes(G[0], 0.28) + edge_spikes(G[1], 0.24, 0.62) + edge_spikes(G[1], 0.24, 0.88, us=(0.62,), back=1.6)
    A += both(pipe_row([seat(G[0], 0.44, 0.45), seat(G[1], 0.36, 0.26)], [0.56, 0.42], [(0.36, 0.7, 1), (0.26, 0.95, 1)], r=[0.086, 0.070], bevel=0.007, seed=9))
    part('abdomen', A, parent=body, origin=WAIST)

    # ---- head: a low wedge in the shadow of the hood
    skull = [(-2.02, 0.74, 0.14, 0.07, 0.07), (-1.86, 0.78, 0.30, 0.16, 0.13), (-1.60, 0.86, 0.38, 0.24, 0.20), (-1.32, 0.96, 0.36, 0.26, 0.24), (-1.08, 1.04, 0.24, 0.20, 0.20)]
    H = [hull(skull, 12, 2, mat='chitin_mid')]
    face = Shell((0, -2.09, 0.74), (0, -1.38, 0.94), (0.16, 0.09), (0.44, 0.30), arc=94, t=0.05, lift=0.04, keel=0.06, keel_w=0.16, point=0.10, lobes=0.10, sweep=0.0, rim_w=0.06,
                 ribs=0.02, nu=12, nv=4, steps=1, band='chitin_mid', square=2.5)
    H.append(face.build())
    H.append(grow(face, 0.045, 0.02, 0.62, arc=36, t=0.035, lift=0.02, keel=0.05, keel_w=0.3, point=0.12, sweep=0.0, mat='chitin_light', rim='chitin_light', rim_w=0.03,
                  nu=8, nv=3, steps=2, ribs=0.014).build())
    H += eye_cluster([(*face.at(0.60, 0.48), 0.066), (*face.at(0.74, 0.30), 0.046), (*face.at(0.56, 0.26), 0.036), (*face.at(0.78, 0.55), 0.036)], socket='chitin_dark', segs=10)
    H += both(horn([(0.33, -1.46, 1.05), (0.62, -1.60, 1.13), (0.74, -1.90, 1.22), (0.64, -2.18, 1.40)], 0.095, rings=5, segs=8, samples=3))
    H += both(tendril([(0.09, -1.96, 0.70), (0.12, -2.06, 0.58), (0.08, -2.08, 0.46)], 0.032, 0.008, segs=6, samples=3))
    H += both(blade([(0.32, -1.50, 0.80), (0.50, -1.50, 0.72), (0.62, -1.36, 0.70)], 0.075, 0.04, samples=2))
    head = part('head', H, parent=body, origin=NECK)
    mandible_pair(head, (0.25, -1.82, 0.70), [(0.46, -2.02, 0.67), (0.44, -2.26, 0.64), (0.14, -2.42, 0.62)], 0.12, 0.062, teeth=2, angle=24)

    # ---- legs: pillars with a bone-rimmed spaulder over the knee
    for i, (hip, knee, tip) in enumerate(LEGS, start=1):
        h, k, t = V(hip), V(knee), V(tip)
        sp = Shell(h.lerp(k, 0.60), h.lerp(k, 1.16), (0.185, 0.215), (0.205, 0.225), arc=98, t=0.05, lift=0.03, bulge=0.03, keel=0.05, keel_w=0.22, point=0.13, lobes=0.05, rim_w=0.055,
                   nu=10, nv=2)
        leg_pair(body, i, hip, knee, tip, r=0.195, r_knee=0.155, r_foot=0.058, claw=0.22, spurs=2, spur_len=0.24, kneecap=0.0, toes=2, extra_a=[sp.build()])

    empty('core_anchor', (0, 0.12, 2.68), parent=body)
    empty('hit_center', (0, 0, 1.35), parent=body)
    return rescale(r, 0.95)


if __name__ == '__main__':
    reset_scene(seed=17)
    finish_enemy(build(), 'large', focus=(0, -1.5, 1.05), zoom=2.0)
