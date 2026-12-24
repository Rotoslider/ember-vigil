"""Mender - the floating nurse of the Chorus  ->  public/models/enemy_mender.glb

Medium hoverer, a pale jelly round a crystal.  An eight-lobed translucent bell carries a bone-pale crown of petal plates with a
sprig of resonant crystals; the heart crystal burns inside the bell and shines through it.  A small bone mask at the front rim shows
where it is looking; frilled mouth arms and six jointed tendrils tipped with crystal needles do the stitching.

    .tools/blender/blender -b --python assets/blender/enemies/mender.py

Node tree
    enemy_mender
    `- body                      bell, ribs, crown, crystals, collar      (pivot = centre of the bell)
       |- glow_heart             inner crystal cluster
       |- spin_halo              ring of floating-stitch needles round the heart stalk {Z, 0.8}
       |- head                   bone mask, eyes, feelers
       |- tail1 -> tail2 -> tail3            central mouth arm
       |- tail<k>1 -> tail<k>2 -> tail<k>3   six rim tendrils, k = 1..6
       `- fx_main (heart), core_anchor, hit_center
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._chorus_common import _build  # noqa: E402
from enemies._enemies_b_kit import *  # noqa: E402,F401,F403

LOBES, SQ = 8, 1.10                      # lobes of the bell; stretch along Y (it swims forwards)
HEART = (0, 0.0, 1.62)
D, C, M = 'chitin_dark', 'chitin_light', 'chitin_mid'
TENDRILS = {42: 1.02, -42: 1.02, 96: 1.12, -96: 1.12, 150: 1.20, -150: 1.20}      # angle: length

# outer bell profile: r, z, lobe depth (0..1)
BELL = [(0.10, 2.17, 0), (0.36, 2.13, 0), (0.62, 2.01, .2), (0.82, 1.84, .5), (0.94, 1.66, .8), (0.97, 1.50, 1.1), (1.01, 1.38, 1.4), (1.10, 1.30, 1.6)]


def bell_point(a, i, grow=0.0):
    """a in degrees (0 = front), i = float index into BELL"""
    k = min(int(i), len(BELL) - 2)
    f = i - k
    r, z, lo = (BELL[k][j] + (BELL[k + 1][j] - BELL[k][j]) * f for j in range(3))
    w = 0.5 + 0.5 * math.cos(math.radians(a) * LOBES)          # 1 on a lobe crest, 0 in the groove with the rib
    r = r * (1 - 0.07 * lo * (1 - w)) + grow
    z = z - 0.075 * lo * w + (0.03 * lo if i > 6 else 0)
    p = polar(r, a, z)
    p.y *= SQ
    return p


def bell():
    """single translucent wall (so the heart shines through) with a scalloped, rolled-in skirt"""
    n = LOBES * 6
    rows = [(i, 0.0) for i in range(len(BELL))] + [(7, -0.05), (6, -0.09)]
    verts = [tuple(bell_point(360 * k / n, i, g if i else g * 0.6) + V((0, 0, -0.3 * g))) for i, g in rows for k in range(n)]
    faces = []
    for j in range(len(rows) - 1):
        for k in range(n):
            a, b = j * n + k, j * n + (k + 1) % n
            faces.append((a, b, b + n, a + n))
    return _build('bell', verts, faces, ['membrane'] * len(faces), 80.0)


def build():
    r = root('enemy_mender')
    B = [bell()]
    # ---- ribs in the grooves, bone knuckles where they meet the skirt
    for k in range(LOBES):
        a = 360 * (k + 0.5) / LOBES
        pts = [bell_point(a, i, 0.004) for i in (1.0, 2, 3, 4, 5, 6, 7)]
        st = [(0, .040, .034, M), (0.3, .036, .034, M), (0.62, .030, .032, M), (0.80, .032, .036, C), (0.84, .040, .044, C), (0.92, .030, .034, C), (0.985, .016, .018, C)]
        B.append(curve_loft(pts, st, up=tuple(polar(1, a, 0.4)), segs=6, samples=3, smooth=60))
        p = bell_point(a, 7, 0.0)
        o = polar(1, a, 0)
        B.append(blade([p - o * 0.03 + V((0, 0, 0.05)), p + o * 0.07, p + o * 0.16 + V((0, 0, 0.05))], 0.038, 0.022, up=(0, 0, 1), samples=2))
        # glowing nodules strung along the rib
        for i in (3.0, 4.0, 5.0):
            q, q2 = bell_point(a, i, 0.03), bell_point(a, i + 0.1, 0.03)
            B.append(bipyramid(q, (q2 - q), 0.021, 0.062, 0.045, mat='crystal', sides=5))
    # ---- crown: two rings of petal plates, bone over dark chitin
    for k in range(4):
        a = 45 + 90 * k
        B.append(polar_shell(a, 0.16, 2.14, 0.50, 2.06, 0.13, 0.20, 0.06, 0.08, arc=74, t=0.028, lift=0.03, keel=0.03, keel_w=0.2, point=0.12, sweep=0.1, rim_w=0.030, rim=C, mat=D, band=M, steps=1,
                             nu=10, nv=2).build())
    for k in range(4):
        a = 90 * k
        s = polar_shell(a, 0.10, 2.19, 0.40, 2.14, 0.09, 0.15, 0.06, 0.08, arc=76, t=0.028, lift=0.03, keel=0.035, keel_w=0.2, point=0.15, sweep=0.1, rim_w=0.025, rim=D, mat=C, nu=10, nv=2)
        B.append(s.build())
        B += pores([s], us=(0.42,), v=0.66, r=0.018, socket=D)
    B.append(lathe([(0, 2.10), (0.20, 2.12), (0.19, 2.22, .02), (0.15, 2.27, .02), (0.12, 2.25), (0, 2.25)], 14, mat=M))
    # crystal sprig on the crown: one tall pipe and a stepped ring, leaning outwards
    B.append(organ_pipe((0, 0.02, 2.22), (0, 0.12, 1), 0.070, 0.62, bevel=0.005, tip=0.24))
    for k in range(5):
        a = 180 + (k - 2) * 62
        L = (0.30, 0.42, 0.50, 0.42, 0.30)[k]
        B += pipe_row([polar(0.115, a, 2.20)], [L], tuple(polar(0.55, a, 1)), r=0.046, bevel=0.004, collar=None, seed=30 + k)
    # ---- under the crown: gullet stalk that carries the heart, and the oral collar below it
    B.append(curve_loft([(0, 0, 2.14), (0, 0, 1.95), (0, 0, 1.78)], [(0, .20, .20, 'flesh'), (.4, .10, .10, 'flesh'), (.75, .07, .07, M), (.85, .11, .11, C), (1.0, .10, .10, D)], segs=10))
    for a in (45, 135, 225, 315):
        q = polar(1, a, 0)
        B.append(blade([V((0, 0, 1.80)) + q * 0.08, V((0, 0, 1.66)) + q * 0.25, V((0, 0, 1.42)) + q * 0.15], 0.030, 0.018, up=tuple(q), samples=2))
    B.append(curve_loft([(0, 0, 1.44), (0, 0, 1.25), (0, 0, 1.02)], [(0, .06, .06, D), (.12, .13, .13, C), (.2, .15, .15, 'flesh'), (.55, .20, .20, 'flesh'), (.8, .23, .23, M), (.9, .27, .27, C), (.96, .27, .27, D), (1, .17, .17, D)], segs=12))
    # muscle ring under the skirt (roots of the tendrils), spokes to the oral collar, neck of the head
    B.append(torus(0.76, 0.045, 32, 6, loc=(0, 0, 1.36), scale=(1, SQ, 1), mat='flesh'))
    for a in TENDRILS:
        p = polar(0.76, a, 1.36)
        p.y *= SQ
        q = polar(1, a, 0)
        B.append(curve_loft([q * 0.12 + V((0, 0, 1.14)), q * 0.45 + V((0, 0, 1.22)), p], [(0, .055, .055, 'flesh'), (.5, .034, .034, 'flesh'), (.85, .05, .05, 'flesh'), (1, .05, .05, 'flesh')], up=(0, 0, 1), segs=6, samples=3))
        B.append(sphere(0.075, 8, 5, loc=tuple(p), mat=M, smooth=180))
    B.append(curve_loft([(0, -0.10, 1.16), (0, -0.55, 1.20), (0, -0.98, 1.18)], [(0, .13, .11, 'flesh'), (.3, .09, .08, M), (.6, .085, .08, M), (.9, .10, .09, 'flesh'), (1, .06, .06, 'flesh')], up=(0, 0, 1), segs=8, samples=4))
    body = part('body', B, parent=r, origin=(0, 0, 1.55))

    part('glow_heart', [bipyramid(HEART, (0, 0, 1), 0.15, 0.25, 0.24, waist=0.25, mat='crystal_core')] +
         [bipyramid(V(HEART) + polar(0.13, a, z), polar(0.6, a, s), 0.055, 0.20, 0.10, mat='crystal_core') for a, z, s in ((20, .04, 1), (140, -.04, -1), (265, .02, 1))],
         parent=body, origin=HEART)
    halo = [torus(0.40, 0.013, 24, 5, loc=(0, 0, 1.50), mat=C)]
    for k in range(8):
        halo.append(bipyramid(polar(0.40, 45 * k, 1.50), polar(0.25, 45 * k, 1), 0.026, 0.12, 0.08, mat='crystal', sides=5))
    part('spin_halo', halo, parent=body, origin=(0, 0, 1.50), props={'axis': 'Z', 'speed': 0.8})

    # ---- head: a bone mask on a short neck at the front of the skirt
    N = (0, -0.92, 1.18)
    skull = [(-1.42, 0.95, 0.04, 0.03, 0.03), (-1.33, 0.99, 0.10, 0.07, 0.06), (-1.18, 1.08, 0.15, 0.11, 0.10), (-1.02, 1.15, 0.13, 0.11, 0.10), (-0.84, 1.18, 0.08, 0.07, 0.07)]
    H = [hull(skull, 10, 2, mat=M)]
    mask = Shell((0, -1.47, 0.945), (0, -1.06, 1.15), (0.04, 0.04), (0.20, 0.155), arc=92, t=0.026, lift=0.03, keel=0.03, keel_w=0.16, teeth=5, tooth=0.09, sweep=0.0, rim_w=0.03,
                 mat=C, rim=D, nu=10, nv=3, ribs=0.012)
    H.append(mask.build())
    H += eye_cluster([(*mask.at(0.60, 0.62), 0.036), (*mask.at(0.74, 0.42), 0.024), (*mask.at(0.42, 0.40), 0.018)], socket=D, segs=8)
    H += both(tendril([(0.05, -1.30, 1.10), (0.16, -1.50, 1.30), (0.30, -1.74, 1.28), (0.36, -1.92, 1.12)], 0.016, 0.004, segs=5, samples=3, mat=C))
    H += both(tendril([(0.05, -1.36, 0.94), (0.09, -1.42, 0.80), (0.05, -1.45, 0.66)], 0.020, 0.004, segs=5, samples=2))
    head = part('head', H, parent=body, origin=N)
    del head

    # ---- mouth arm: three frilled links under the bell
    J = [(0, 0.02, 1.04), (0, 0.05, 0.74), (0, 0.10, 0.44), (0, 0.17, 0.16)]
    frill = {}
    for k in range(2):
        a0, b0 = V(J[k]), V(J[k + 1])
        fr = []
        for a in (0, 90, 180, 270):
            q = polar(1, a + 45, 0)
            pts = [a0 + q * 0.07, a0.lerp(b0, .35) + q * (0.20 - .05 * k), a0.lerp(b0, .75) + q * (0.13 - .03 * k), b0.lerp(a0, -.15) + q * 0.05]
            fr.append(blade(pts, 0.07, 0.009, up=tuple(q), mat='membrane', samples=2))
        frill[k] = fr
    e = V(J[3])
    chain(body, ['tail1', 'tail2', 'tail3'], J, [0.115, 0.082, 0.058, 0.034], segs=8, extra=frill, tip_geo=[bipyramid(e + V((0, 0.01, -0.02)), (0, 0.15, -1), 0.034, 0.12, 0.10, mat='crystal')])

    # ---- six rim tendrils, long at the rear, short in front
    for k, (a, L) in enumerate(TENDRILS.items(), 1):
        p = polar(0.76, a, 1.36)
        p.y *= SQ
        o = polar(1, a, 0)
        j = [p, p + o * 0.20 + V((0, 0.02, -L * 0.34)), p + o * 0.34 + V((0, 0.06, -L * 0.68)), p + o * 0.62 + V((0, 0.12, -L * 0.94))]
        end, dr = j[3], (j[3] - j[2]).normalized()
        hook = [bipyramid(end + dr * 0.02, dr, 0.036, 0.19, 0.08, mat='crystal')]
        chain(body, [f'tail{k}{i}' for i in (1, 2, 3)], j, [0.074, 0.060, 0.045, 0.026], segs=7, tip_geo=hook, mats=(M, C, 'flesh'))

    empty('fx_main', HEART, parent=body)
    empty('core_anchor', (0, 0, 0.66), parent=body)
    empty('hit_center', (0, 0, 1.55), parent=body)
    return rescale(r, 0.90)


if __name__ == '__main__':
    reset_scene(seed=31)
    finish_enemy(build(), 'medium', ground=False, focus=(0, -0.75, 1.3), zoom=1.9)
