"""Burrower - tunnelling siege worm of the Chorus  ->  public/models/enemy_burrower.glb

Large, no legs, ~4.4 m, lying along -Y.  A living tunnel-boring machine: a spiral bone auger inside a counter-rotating ring of cutter teeth,
flanked by two shovel mandibles; behind it an armoured collar and six overlapping, barbed segments that shrink to a bladed tail.  Digging
paddles along both flanks push the spoil backwards; short organ pipes are raked flat so they survive the tunnel.

    .tools/blender/blender -b --python assets/blender/enemies/burrower.py

Node tree
    enemy_burrower
    `- body                      first (thickest) segment             pivot at its centre
       |- head                   collar, hood, eyes, glowing throat   pivot at the neck
       |  |- spin_cutter > cutter   ring of hooked cutter teeth       {axis Y, speed 5}
       |  |- spin_drill > drill     spiral auger                      {axis Y, speed -8}
       |  `- jaw_L, jaw_R        shovel mandibles                     {hinge, Z, +-22}
       |- tail1 -> tail2 -> ... -> tail5
       `- core_anchor, hit_center
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from mathutils import Vector  # noqa: E402

from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_c_kit import *  # noqa: E402,F401,F403

# joints head to tail: (y, z, half width, half height); segment 0 = body, 1..5 = tail1..5
J = [(-0.92, 0.58, 0.55, 0.51), (-0.34, 0.57, 0.57, 0.52), (0.18, 0.52, 0.52, 0.475), (0.66, 0.455, 0.45, 0.41), (1.09, 0.375, 0.365, 0.335),
     (1.46, 0.29, 0.275, 0.255), (1.77, 0.215, 0.17, 0.165)]
HUB = Vector((0, -1.46, 0.60))                    # centre of the cutter face
NECK = (0, -0.92, 0.58)


def segment(k):
    """All geometry of one body segment between joints k and k + 1; returns (parts, main shell)."""
    (y0, z0, w0, h0), (y1, z1, w1, h1) = J[k], J[k + 1]
    a, b = V((0, y0, z0)), V((0, y1, z1))
    L, m = y1 - y0, min(w0, h0)
    lite = k >= 3
    S = []
    # leathery bellows core, reaching into both neighbours
    st = [(y0 - 0.10 * L, z0, w0 * 0.70, h0 * 0.70, h0 * 0.70), (y0 + 0.05 * L, z0, w0 * 0.86, h0 * 0.86, h0 * 0.90), (y0 + 0.5 * L, (z0 + z1) / 2, (w0 + w1) * 0.45, (h0 + h1) * 0.45, (h0 + h1) * 0.465),
          (y1 - 0.02 * L, z1, w1 * 0.86, h1 * 0.86, h1 * 0.88), (y1 + 0.12 * L, z1, w1 * 0.66, h1 * 0.66, h1 * 0.66)]
    S.append(hull(st, 12 if not lite else 10, 3, folds=4, fold=0.05 * m, mat='flesh'))
    # main tergite: terraces, two-tone band, toothed rear rim
    main = Shell(a.lerp(b, -0.10), a.lerp(b, 0.80), (w0 * 0.93, h0 * 0.93), (w1 * 1.06, h1 * 1.07), arc=112, t=0.085 * m, lift=0.13 * m, bulge=0.05 * m, keel=0.10 * m, keel_w=0.12,
                 teeth=7 if not lite else 5, tooth=0.17 * m, lobes=0.10 * m, point=0.12 * m, sweep=0.22, rim_w=0.10 * m, steps=2 if not lite else 1, band='chitin_mid',
                 ribs=0.035 * m, nu=14 if not lite else 10, nv=3, square=2.1)
    S.append(main.build())
    # narrow under-lap ring showing in the gap behind the main plate
    S.append(Shell(a.lerp(b, 0.62), a.lerp(b, 1.00), (_mix(w0, w1, .62) * 0.93, _mix(h0, h1, .62) * 0.93), (w1 * 0.96, h1 * 0.96), arc=108, t=0.06 * m, lift=0.03 * m, rim_w=0.06 * m,
                   nu=12 if not lite else 8, nv=2, sweep=0.0).build())
    # belly scute
    S.append(Shell(a.lerp(b, 0.0), a.lerp(b, 0.92), (w0 * 0.84, h0 * 0.88), (w1 * 0.86, h1 * 0.90), arc=58, t=0.05 * m, lift=0.03 * m, up=(0, 0, -1), rim=None, mat='chitin_mid', nu=8, nv=2).build())
    # digging paddles: two barbed shovels per side, sweeping outwards and back just above the ground
    for f, q in ((0.22, 1.0), (0.60, 0.86)):
        w, z = _mix(w0, w1, f), _mix(z0, z1, f)
        h = _mix(h0, h1, f)
        root = V((w * 0.86, _mix(y0, y1, f), z - h * 0.42))
        R = 0.62 * m * q
        S += both(vane([root, root + V((R * 0.55, R * 0.25, -R * 0.02)), root + V((R * 0.92, R * 0.80, -h * 0.20)), root + V((R * 0.98, R * 1.45, -h * 0.34))], 0.25 * m * q, 0.052 * m,
                       (0.6, -0.55, 0.25), n=6, barbs=1 if not lite else 0, barb=0.30, belly=0.42, root_w=0.6))
        S += both(sphere(0.17 * m * q, 8, 5, loc=tuple(root), mat='chitin_mid', smooth=180))
    S += pores([main], us=(0.52, 0.72) if not lite else (0.6,), v=0.40, r=0.045 * m, long=1.9)
    S += main.studs((-0.34, 0.34), 0.36, 0.16 * m, 0.045 * m, back=1.0)
    return S, main


def _mix(a, b, t):
    return a + (b - a) * t


def pipes(main, k):
    """Raked, tunnel-proof organ pipes: a pair of short rows either side of the keel."""
    m = min(J[k][2:])

    def seat(u, v):
        p, n = main.at(u, v)
        return p - n * 0.05 * m
    lean = [(0.30, 1.25, 0.85), (0.42, 1.45, 0.75)]
    return both(pipe_row([seat(0.20, 0.42), seat(0.36, 0.66)], [0.74 * m, 0.60 * m], lean, r=[0.095 * m, 0.080 * m], seed=40 + k, cores=False, collar=None))


def cutter():
    """The cutter ring: a grooved drum carrying hooked bone picks outside and gouges inside, crystal studs between them."""
    ring = lathe([(0.335, -0.075), (0.445, -0.075), (0.468, -0.040), (0.468, 0.015), (0.430, 0.055), (0.375, 0.062), (0.335, 0.030)],
                 36, closed=True, mat='chitin_dark')
    C = [xform(ring, axis=(0, -1, 0), loc=tuple(HUB))]
    n = 11
    for i in range(n):
        a = 2 * math.pi * i / n
        rad, tan = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        p, f = HUB + rad * 0.425, Vector((0, -1, 0))
        # outer pick: rises off the drum, hooks forward and into the cut
        C.append(blade([p - f * 0.02, p + rad * 0.075 + f * 0.05, p + rad * 0.095 + f * 0.15 + tan * 0.05, p + rad * 0.045 + f * 0.255 + tan * 0.13], 0.062, 0.036, up=tuple(rad), root_mat='chitin_mid',
                       root=0.30, samples=2))
        b = a + math.pi / n
        rb, tb = Vector((math.cos(b), 0, math.sin(b))), Vector((-math.sin(b), 0, math.cos(b)))
        q = HUB + rb * 0.375
        C.append(blade([q + f * 0.02, q + f * 0.12 - rb * 0.01, q + f * 0.20 - rb * 0.075 + tb * 0.04], 0.040, 0.026, up=tuple(rb), samples=2))
        C.append(organ_pipe(HUB + rb * 0.448 + f * 0.015, f * 0.8 + rb * 0.6, 0.019, 0.075, mat='crystal', tip=0.4))
    return C


def build():
    r = root('enemy_burrower')
    parts0, main0 = segment(0)
    # the core cradle on the first segment: pipes stand wide of the middle
    p = [main0.at(0.40, 0.30)[0], main0.at(0.42, 0.55)[0], main0.at(0.40, 0.80)[0]]
    parts0 += both(pipe_row(p, [0.24, 0.32, 0.28], [(0.75, 0.6, 1), (0.70, 0.8, 1), (0.60, 1.1, 1)], r=[0.044, 0.052, 0.046], seed=12, bevel=0.004))
    body = part('body', parts0, parent=r, origin=(0, (J[0][0] + J[1][0]) / 2, 0.58))

    # ---- head: armoured cutter housing
    H = [hull([(-1.42, 0.60, 0.46, 0.46, 0.46), (-1.30, 0.595, 0.485, 0.475, 0.475), (-1.10, 0.585, 0.46, 0.44, 0.44), (-0.92, 0.58, 0.40, 0.38, 0.40), (-0.80, 0.58, 0.28, 0.27, 0.27)], 20, 2,
              square=2.0, mat='chitin_mid')]
    lip = lathe([(0.30, -0.05), (0.462, -0.05), (0.515, -0.02), (0.528, 0.030), (0.500, 0.070), (0.476, 0.060), (0.470, 0.012), (0.30, 0.012)], 40, closed=True,
                mat='chitin_light')
    H.append(xform(lip, axis=(0, -1, 0), loc=(0, -1.405, 0.60)))
    H.append(cylinder(0.455, 0.02, 36, loc=(0, -1.424, 0.60), axis=(0, -1, 0), mat='crystal'))          # furnace-bright throat behind the ring
    hood = Shell((0, -1.45, 0.60), (0, -0.86, 0.59), (0.500, 0.490), (0.585, 0.560), arc=118, t=0.050, lift=0.10, bulge=0.03, keel=0.07, keel_w=0.12, teeth=9, tooth=0.13, sweep=0.05, rim_w=0.07,
                 nu=20, nv=4, steps=2, ribs=0.030, band='chitin_mid', square=2.0)
    brow = Shell((0, -1.475, 0.60), (0, -1.16, 0.60), (0.545, 0.535), (0.610, 0.598), arc=54, t=0.050, lift=0.045, keel=0.06, keel_w=0.18, teeth=5, tooth=0.07, sweep=0.0, rim_w=0.045, nu=12, nv=2,
                 square=2.0)
    chin = Shell((0, -1.44, 0.60), (0, -0.92, 0.585), (0.485, 0.485), (0.45, 0.45), arc=58, t=0.035, up=(0, 0, -1), rim=None, mat='chitin_dark', nu=10, nv=2, square=2.0)
    H += [hood.build(), brow.build(), chin.build()]
    H += eye_cluster([(*hood.at(0.56, 0.30), 0.045), (*hood.at(0.66, 0.20), 0.030), (*hood.at(0.67, 0.38), 0.026), (*hood.at(0.485, 0.17), 0.022)], segs=9)
    H += pores([hood], us=(0.33,), v=0.70, r=0.026, long=2.2)
    for u, k in ((0.25, 1.0), (0.50, 0.9)):                               # barbs so it cannot be pulled back out of its hole
        q, n = hood.at(u, 0.82)
        H += both(horn([q - n * 0.04, q + n * 0.11 * k + V((0, 0.05, 0)), q + n * 0.17 * k + V((0, 0.19, 0)), q + n * 0.18 * k + V((0, 0.36, 0))], 0.046 * k, rings=3, segs=7))
    for s in (0.80, -0.80):                                               # jaw brackets
        H.append(sphere(0.125, 10, 7, loc=(math.copysign(0.555, s), -1.27, 0.53), mat='chitin_mid', smooth=180))
    head = part('head', H, parent=body, origin=NECK)
    # spin* are empties: three.js names per-material child meshes after their part, and the dev viewer would spin 'spin_cutter_1' a second time
    sc = empty('spin_cutter', tuple(HUB), parent=head, props={'axis': 'Y', 'speed': 5.0})
    part('cutter', cutter(), parent=sc, origin=tuple(HUB))
    D = [auger(HUB + V((0, 0.03, 0)), HUB + V((0, -0.94, 0)), 0.305, lobes=3, turns=0.95, n=24, depth=0.46),
         xform(lathe([(0, -0.02), (0.322, -0.02), (0.330, 0.02, 0.01), (0.300, 0.06, 0.01), (0, 0.06)], 30, mat='chitin_dark'), axis=(0, -1, 0), loc=tuple(HUB))]
    sd = empty('spin_drill', tuple(HUB), parent=head, props={'axis': 'Y', 'speed': -8.0})
    part('drill', D, parent=sd, origin=tuple(HUB))
    # shovel mandibles: a broad scoop with a serrated inner edge, reinforced by a dark dorsal strake
    x, y, z = 0.60, -1.27, 0.53
    pts = [(0.80, -1.52, 0.52), (0.80, -1.92, 0.50), (0.46, -2.36, 0.48)]
    strake = blade([(x + 0.03, y - 0.05, z + 0.055), (0.845, -1.54, z + 0.05), (0.835, -1.84, z + 0.02), (0.70, -2.10, z)], 0.075, 0.075, up=(1, -0.15, 0), mat='chitin_dark', samples=3)
    mandible_pair(head, (x, y, z), pts, 0.135, 0.070, teeth=1, angle=22, samples=6, root=0.48, extra=[strake])

    # ---- tail chain
    par = body
    for k in range(1, 6):
        S, main = segment(k)
        if k < 5:
            S += pipes(main, k)
        else:                                                              # bladed tail end
            e = V((0, J[6][0], J[6][1]))
            S.append(horn([e - V((0, 0.10, 0)), e + V((0, 0.10, 0.02)), e + V((0, 0.26, 0.07)), e + V((0, 0.44, 0.17))], 0.085, rings=4, segs=8))
            S += both(vane([e + V((0.05, -0.08, 0)), e + V((0.17, 0.04, 0.02)), e + V((0.25, 0.20, 0.03)), e + V((0.24, 0.40, 0.04))], 0.060, 0.018, (1, -0.3, 0), n=7))
            S.append(organ_pipe(e + V((0, -0.06, 0.10)), (0, 1.2, 0.9), 0.034, 0.28, bevel=0.003, tip=0.5))
        par = part(f'tail{k}', S, parent=par, origin=(0, J[k][0], J[k][1]))

    empty('core_anchor', (0, -0.60, 1.42), parent=body)
    empty('hit_center', (0, -0.35, 0.58), parent=body)
    body.location.z -= bounds(meshes_of(r))[0].z - 0.002          # rest the belly and paddles on the ground
    return rescale(r, 0.97)


if __name__ == '__main__':
    reset_scene(seed=41)
    finish_enemy(build(), 'large', focus=(0, -1.4, 0.6), zoom=2.0)
