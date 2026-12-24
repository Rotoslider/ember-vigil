"""Wisp - small fast flyer of the Chorus  ->  public/models/enemy_wisp.glb

A living dart, ~1.6 m from lance to stinger: a bone rostrum between two bulging eyes, a tight plated thorax, four cut-crystal wings
in an X (fore pair swept forward, hind pair swept back) and a whip-thin tail that ends in a crystal stinger.

    .tools/blender/blender -b --python assets/blender/enemies/wisp.py

Node tree
    enemy_wisp
    `- body                      thorax, raked crystals, folded grasping hooks   pivot (0, -0.06, 0.52)
       |- head -> jaw_L, jaw_R   lance mask, eyes, needle mandibles              {hinge, Z, +-30}
       |- wing_<L|R><1|2>        crystal-membrane wings                          {flap, Y, +-38 / +-32}
       |- tail1 -> tail2 -> tail3   last one carries the stinger
       `- core_anchor (under the belly), hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_d_wings import *  # noqa: E402,F401,F403

SPINE = [(-0.36, 0.53, 0.05, 0.05, 0.05), (-0.26, 0.54, 0.105, 0.085, 0.085), (-0.09, 0.54, 0.135, 0.105, 0.11), (0.06, 0.53, 0.10, 0.08, 0.085),
         (0.17, 0.52, 0.05, 0.05, 0.05)]
TAIL = [(0, 0.13, 0.52), (0, 0.32, 0.525), (0, 0.49, 0.545), (0, 0.63, 0.58)]


def crystal_wing(body, i, pivot, le, te, ribs, angle, seed, shards):
    """Membrane cut into flat facets, crystal veins and trim, chitin leading spar with a bone tip and a comb of shards on it."""
    w = Wing(le, te, thick=(0.010, 0.004), camber=0.07, scallop=0.24, ribs=ribs, edge=0.0022)
    ss = [0.0] + [(k + f) / ribs for k in range(ribs) for f in (0.25, 0.5, 0.75, 1.0)]
    ss[-1] = 0.985
    W = [w.skin(0, 1, ss, [0.0, 0.3, 0.62, 0.9, 1.0], lambda s, c, top: 'crystal' if c > 0.9 else 'membrane', jitter=0.009, seed=seed, smooth=3.0)]
    W.append(w.spar(0.0, 1.0, 0.021, 0.007, n=9, bone=0.22, over=0.05, segs=6))
    for k in range(1, ribs):
        W.append(w.rib(k / ribs, 0.0095, 0.004, c0=0.0, s_root=k / ribs * 0.35, over=0.035, n=5, bone=0.0, mat='crystal', h=None))
    for s, h in shards:                                   # shards standing on the spar, raked to the tip
        p = w.mid(s, 0.0)
        d = (w.mid(min(s + 0.05, 1), 0) - w.mid(s - 0.05, 0)).normalized()
        ahead = (d.cross(w.n(s, 0.1)))
        ahead = ahead if (w.mid(s, 0.5) - p).dot(ahead) < 0 else -ahead
        W.append(organ_pipe(p, ahead * 1.0 + d * 0.75 + V((0, 0, 0.35)), 0.0165, h, tip=0.55, sink=0.06))
    # root: scute sleeve over the joint ball
    a, b = V(pivot), w.mid(0.24, 0.12)
    W.append(Shell(a.lerp(b, 0.0), b, (0.036, 0.030), (0.022, 0.020), arc=120, t=0.009, lift=0.010, keel=0.008, point=0.03, rim_w=0.014, nu=6, nv=2).build())
    W.append(sphere(0.034, 8, 6, loc=pivot, mat='chitin_dark', smooth=180))
    return wing_nodes((body, body), i, pivot, W, angle)


def build():
    r = root('enemy_wisp')
    # ---- thorax
    T = shell_run(SPINE, [-0.36, -0.15, 0.03, 0.16], overlap=0.35, clearance=0.012, arc=[100, 88, 100], t=0.015, lift=[0.024, 0.018, 0.014], keel=[0.024, 0.016, 0.012],
                  keel_w=0.15, square=2.05, ribs=0.007, point=[0.06, 0.04, 0.04], lobes=[0.04, 0.03, 0.02], rim_w=0.018, steps=[1, 1, 0], band='chitin_mid',
                  nu=[12, 10, 8], nv=2)
    B = [s.build() for s in T] + [hull(SPINE, 10, 2, folds=3, fold=0.008)]
    B.append(Shell((0, -0.30, 0.53), (0, 0.09, 0.525), (0.085, 0.08), (0.09, 0.09), arc=62, t=0.012, up=(0, 0, -1), rim='chitin_light', rim_w=0.014, point=0.04,
                   mat='chitin_mid', nu=6, nv=2).build())
    B += T[0].studs((-0.7, -0.35, 0.35, 0.7), 0.86, 0.05, 0.010) + T[1].studs((-0.8, 0.8), 0.8, 0.05, 0.010)
    B += pores([T[0]], us=(0.62,), v=0.5, r=0.012)

    def seat(k, u, v):
        q, m = T[k].at(u, v)
        return q - m * 0.018

    B += pipe_row([seat(0, 0, 0.80) - V((0, 0, 0.012)), seat(1, 0, 0.45), seat(2, 0, 0.25)], [0.17, 0.27, 0.21], [(0, 1.1, 1), (0, 1.35, 0.9), (0, 1.8, 0.8)],
                  r=[0.021, 0.028, 0.022], seed=4, collar='chitin_mid', fringe=False)
    B += both(pipe_row([seat(1, 0.42, 0.5)], [0.17], [(0.5, 1.35, 0.8)], r=[0.019], seed=9, fringe=False))
    # grasping hooks folded under the belly: they close round a stolen core
    for y, out, z1 in ((-0.20, 0.15, 0.40), (0.0, 0.16, 0.38)):
        k, e = (out, y - 0.05, z1), (0.105, y + 0.03, 0.235)
        B += both([limb_loft((0.06, y, 0.47), k, [(-0.1, .018, .018, 0, 'flesh'), (0.15, .02, .022, 0, 'chitin_dark'), (0.8, .015, .017, 0, 'chitin_dark'), (1.1, .008, .008, 0, 'chitin_dark')], segs=6),
                   blade([k, (out * 1.02, y + 0.0, (z1 + 0.235) / 2), e], 0.017, 0.011, up=(1, 0, 0.2), root_mat='chitin_dark', root=0.35, samples=2)])
    # wing sockets
    for p in (FORE, HIND):
        B += both(sphere(0.046, 8, 5, loc=(p[0] - 0.018, p[1], p[2] - 0.012), mat='flesh', smooth=180))
    body = part('body', B, parent=r, origin=(0, -0.06, 0.52))

    # ---- head: a lance
    skull = [(-0.66, 0.475, 0.018, 0.015, 0.015), (-0.55, 0.495, 0.05, 0.035, 0.035), (-0.42, 0.52, 0.075, 0.055, 0.055), (-0.33, 0.53, 0.055, 0.05, 0.05),
             (-0.28, 0.53, 0.025, 0.025, 0.025)]
    H = [hull(skull, 10, 2, mat='chitin_mid')]
    mask = Shell((0, -0.80, 0.462), (0, -0.37, 0.535), (0.010, 0.009), (0.098, 0.068), arc=88, t=0.013, lift=0.02, keel=0.022, keel_w=0.17, teeth=5, tooth=0.055,
                 sweep=0.0, rim='chitin_dark', rim_w=0.016, mat='chitin_light', square=2.05, ribs=0.010, nu=12, nv=4, steps=1)
    H.append(mask.build())
    H += eye_cluster([(*mask.at(0.66, 0.70), 0.030), (*mask.at(0.60, 0.50), 0.015), (*mask.at(0.55, 0.37), 0.010)], socket='chitin_dark', segs=8)
    p, _ = mask.at(0.30, 0.86)
    H += both(horn([p, p + V((0.035, 0.0, 0.055)), p + V((0.075, 0.10, 0.10)), p + V((0.09, 0.25, 0.10))], 0.011, rings=3, segs=5, root=0.2, samples=3))
    head = part('head', H, parent=body, origin=(0, -0.33, 0.53))
    mandible_pair(head, (0.035, -0.52, 0.47), [(0.075, -0.60, 0.455), (0.07, -0.70, 0.44), (0.028, -0.775, 0.425)], 0.017, 0.009, teeth=1, angle=30, samples=3)

    # ---- wings
    crystal_wing(body, 1, FORE, [FORE, (0.42, -0.34, 0.72), (0.74, -0.50, 0.77), (0.98, -0.52, 0.775)],
                 [(0.10, -0.03, 0.585), (0.44, 0.02, 0.665), (0.76, -0.17, 0.735), (0.985, -0.505, 0.775)], 5, 38, 3, [(0.42, 0.10), (0.58, 0.13), (0.74, 0.10)])
    crystal_wing(body, 2, HIND, [HIND, (0.36, 0.10, 0.635), (0.62, 0.30, 0.665), (0.74, 0.56, 0.665)],
                 [(0.07, 0.12, 0.555), (0.27, 0.30, 0.60), (0.48, 0.47, 0.635), (0.735, 0.575, 0.665)], 4, 32, 8, [(0.5, 0.09), (0.68, 0.10)])

    # ---- tail and stinger
    e, d = V(TAIL[3]), (V(TAIL[3]) - V(TAIL[2])).normalized()
    sting = [organ_pipe(e - d * 0.03, d, 0.026, 0.33, tip=0.72, sink=0.05)]
    sting += both(blade([e - d * 0.03 + V((0.012, 0, 0)), e + d * 0.06 + V((0.055, 0, 0.0)), e + d * 0.19 + V((0.028, 0, 0))], 0.018, 0.010, up=(1, 0, 0), samples=3))
    sting += [blade([e - d * 0.03 + V((0, 0, 0.012)), e + d * 0.05 + V((0, 0, 0.05)), e + d * 0.17 + V((0, 0, 0.045))], 0.018, 0.010, samples=2)]
    tail_chain(body, TAIL, [(0.062, 0.056), (0.048, 0.044), (0.036, 0.034), (0.026, 0.025)], extra={2: sting}, nu=8, nv=2)

    empty('core_anchor', (0, -0.08, 0.24), parent=body)
    empty('hit_center', (0, -0.05, 0.53), parent=body)
    return rescale(r, 0.93)


FORE, HIND = (0.085, -0.19, 0.60), (0.080, 0.015, 0.575)

if __name__ == '__main__':
    reset_scene(seed=21)
    finish_enemy(build(), 'small', focus=(0.05, -0.40, 0.55), zoom=2.0, ground=False)
