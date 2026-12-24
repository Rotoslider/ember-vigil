"""Hexer - the jammer of the Chorus  ->  public/models/enemy_hexer.glb

Medium hoverer, all angles.  A narrow, keeled thorax hangs under a fan of crystal-tipped antenna spines strung with dipole
cross-bars; a ring of hexagonal crystals turns around its waist (the jamming coil) and four long jointed tendrils dangle below.

    .tools/blender/blender -b --python assets/blender/enemies/hexer.py

Node tree
    enemy_hexer
    `- body                      thorax, keel plates, antenna mast, ring struts    (pivot = centre of mass)
       |- head -> jaw_L, jaw_R   tall triangular bone mask with a slit of eyes
       |- anim_vane_L, anim_vane_R    side antenna fans {hinge, Y, +-10}
       |- gimbal_ring -> spin_ring    crystal ring {Z, 1.4}
       |- glow_core              jamming crystal in the open chest
       |- tail1 -> tail2 -> tail3     armoured tail / ventral lance
       |- tail<k>1 -> ... tail<k>3    four tendrils, k = 1..4
       `- fx_main (crown of the mast), core_anchor, hit_center
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._enemies_b_kit import *  # noqa: E402,F401,F403

D, C, M = 'chitin_dark', 'chitin_light', 'chitin_mid'
RING, RR = (0, 0.18, 1.02), 0.84          # clears the jaws in front and the tendrils inside while it spins
SPINE = [(-0.62, 1.52, 0.10, 0.10, 0.12), (-0.40, 1.50, 0.24, 0.20, 0.26), (-0.05, 1.46, 0.31, 0.26, 0.36), (0.32, 1.42, 0.24, 0.20, 0.28), (0.66, 1.36, 0.10, 0.10, 0.12)]


def antenna_spine(base, tip, r=0.04, bars=3, bar=0.20, plane=(1, 0, 0), crystal_len=0.42, bow=(0, 0, 0)):
    """Faceted chitin mast ending in a crystal needle, with tapering dipole bars (bone, crystal beads) across it."""
    a, b = V(base), V(tip)
    mid = a.lerp(b, 0.5) + V(bow)
    pts = [a, mid, b]
    k = 1 - crystal_len
    st = [(-0.0, r * 1.7, r * 1.7, M), (0.05, r * 1.9, r * 1.9, C), (0.08, r * 1.9, r * 1.9, D), (0.09, r * 1.15, r * 1.15, D), (k - 0.05, r * 0.72, r * 0.72, D),
          (k - 0.04, r * 1.05, r * 1.05, C), (k + 0.01, r * 1.15, r * 1.15, C), (k + 0.012, r * 0.6, r * 0.6, C)]
    G = [curve_loft(pts, st, segs=6, smooth=30.0, up=(0, 0.3, 1)), crystal_beam(pts, r * 0.86, t0=k - 0.02, t1=1.0, rings=3, taper=0.8, tip=crystal_len * 0.55, up=(0, 0.3, 1), bevel=0.003)]
    path = smooth_path([tuple(p) for p in pts], 6)
    for i in range(bars):
        t = 0.22 + (k - 0.30) * i / max(bars - 1, 1)
        p, d = path_at(path, t)
        s = V(plane)
        s = (s - d * s.dot(d)).normalized()
        L = bar * (1 - 0.30 * i)
        for q in (s, -s):
            G.append(limb_loft(p - q * r * 0.5, p + q * L + d * L * 0.22, [(0, .021, .021, 0, C), (.8, .013, .013, 0, C), (1, .004, .004, 0, C)], segs=5))
            if i == 0:                                                      # only the longest dipole carries crystals
                G.append(bipyramid(p + q * L + d * L * 0.22, q + d * 0.22, 0.034, 0.12, 0.05, mat='crystal'))
    return G


def build():
    r = root('enemy_hexer')
    # ---- thorax: sharp keeled tergites (square < 2 gives a diamond section)
    T = shell_run(SPINE, [-0.66, -0.28, 0.06, 0.38, 0.72], overlap=0.3, clearance=0.035, arc=[104, 100, 100, 104], t=0.034, lift=[0.06, 0.05, 0.05, 0.04], keel=[0.08, 0.07, 0.07, 0.06],
                  keel_w=0.14, square=1.55, point=[0.14, 0.12, 0.12, 0.14], lobes=[0.08, 0.10, 0.10, 0.08], rim_w=0.034, steps=1, nu=12, nv=2, band=M)
    B = [s.build() for s in T]
    B.append(hull(SPINE, 10, 2, square=1.7, folds=5, fold=0.018, mat=M))
    for s in T:
        B += s.studs((-0.9, 0.9), 0.85, 0.15, 0.024)
    B += pores(T[1:], us=(0.55,), v=0.55, r=0.022, long=2.2)
    # ---- mast: one tall central spine and two rear ones; fan opens backwards and up
    B.append(lathe([(0, 1.60), (0.17, 1.62), (0.165, 1.74, .02), (0.12, 1.80, .02), (0, 1.80)], 6, mat=D, loc=(0, 0.02, 0)))
    B.append(torus(0.15, 0.022, 6, 5, loc=(0, 0.02, 1.76), mat=C))
    B += antenna_spine((0, 0.02, 1.74), (0, 0.30, 2.84), 0.058, bars=3, bar=0.36, crystal_len=0.34, bow=(0, -0.05, 0))
    B += both(antenna_spine((0.07, 0.16, 1.70), (0.30, 0.86, 2.40), 0.044, bars=2, bar=0.20, crystal_len=0.38, bow=(0.02, -0.04, 0.06)))
    # crystals at the foot of the mast
    B += both(pipe_row([(0.13, -0.10, 1.70), (0.17, 0.06, 1.68)], [0.26, 0.34], [(0.55, -0.45, 1), (0.75, 0.0, 1)], r=0.040, seed=4, collar=M))
    # ---- chest cage: bone ribs around the open crystal heart
    for y, w, dz in ((-0.30, 0.24, 0.30), (-0.10, 0.29, 0.40), (0.10, 0.29, 0.40), (0.30, 0.23, 0.32)):
        B += both(blade([(w * 0.80, y, 1.36), (w * 1.08, y - 0.02, 1.20), (w * 0.72, y - 0.04, 1.36 - dz), (0.03, y - 0.06, 1.30 - dz)], 0.034, 0.018, up=(1, 0, -0.3), samples=2))
    B.append(curve_loft([(0, -0.10, 1.22), (0, -0.06, 0.98), (0, 0, 0.78)], [(0, .15, .20, 'flesh'), (.3, .10, .14, 'flesh'), (.62, .10, .12, D), (.78, .17, .19, C), (.86, .17, .19, D), (1, .09, .09, D)], segs=8))
    # ring struts: three claws reaching out to the coil
    for a in (90, 270, 180):
        q = polar(1, a, 0)
        c = V(RING)
        B.append(curve_loft([V((0, 0, 0.90)) + q * 0.08, c.lerp(V((0, 0, 0.94)), 0.5) + q * RR * 0.40, c + q * (RR - 0.20)],
                            [(0, .055, .055, M), (.25, .036, .040, D), (.82, .030, .034, D), (.84, .052, .056, C), (.95, .056, .060, C), (1, .030, .034, D)], up=(0, 0, 1), segs=6, samples=3, smooth=40))
        B.append(bipyramid(c + q * (RR - 0.19), q, 0.026, 0.075, 0.04, mat='crystal'))        # pick-up brush, never touches the coil
        for z in (1, -1):
            B.append(blade([c + q * (RR - 0.25) + V((0, 0, z * 0.03)), c + q * (RR - 0.22) + V((0, 0, z * 0.13)), c + q * (RR - 0.17) + V((0, 0, z * 0.23))], 0.030, 0.018, up=tuple(q * -1), samples=2))
    body = part('body', B, parent=r, origin=(0, 0, 1.44))

    part('glow_core', [bipyramid((0, -0.20, 1.10), (0, 0.1, 1), 0.12, 0.19, 0.24, waist=0.2, mat='crystal_core')], parent=body, origin=(0, -0.20, 1.10))

    # ---- the jamming coil
    g = empty('gimbal_ring', RING, parent=body)
    n = 12
    R = [torus(RR, 0.036, n * 2, 6, mat=D, spin=7.5)]
    for k in range(n):
        a = 360 * k / n
        big = k % 3 == 0
        p, t = polar(RR, a, 0), polar(1, a + 90, 0)
        o = polar(1, a, 0)
        L = 0.27 if big else 0.16
        R.append(bipyramid(p + o * 0.01, V((0, 0, 1)) + o * 0.08, 0.076 if big else 0.054, L, L * 0.8, waist=0.35, mat='crystal', spin=30))
        for s in (-1, 1):                                                       # bone clamps either side of the crystal
            R.append(cylinder(0.054, 0.034, segs=6, axis=tuple(t), loc=tuple(p + t * s * (0.095 if big else 0.074)), mat=C))
        if big:
            R.append(blade([p + o * 0.04, p + o * 0.12 + t * 0.06, p + o * 0.17 + t * 0.20], 0.042, 0.022, up=tuple(t * -1), samples=2))
    ring = join(R)
    xform(ring, loc=RING)
    part('spin_ring', ring, parent=g, origin=RING, props={'axis': 'Z', 'speed': 1.4})

    # ---- side fans: hinged antenna vanes
    for sx, nm in ((1, 'L'), (-1, 'R')):
        h = V((0.22, 0.04, 1.62))
        A = [sphere(0.075, 8, 5, loc=tuple(h), mat=D, smooth=180)]
        A += antenna_spine(h, (0.96, 0.10, 2.26), 0.044, bars=2, bar=0.22, plane=(0, 1, 0), crystal_len=0.36, bow=(-0.03, 0, 0.09))
        A += antenna_spine(h + V((0.03, -0.04, 0)), (0.86, -0.52, 1.98), 0.036, bars=1, bar=0.13, plane=(0.6, 1, 0), crystal_len=0.42, bow=(-0.02, 0, 0.08))
        A = join(A)
        if sx < 0:
            m = mirrored(A, 'X')
            delete([A])
            A = m
        part(f'anim_vane_{nm}', A, parent=body, origin=(sx * h.x, h.y, h.z), props={'motion': 'hinge', 'axis': 'Y', 'angle': 10 * sx})

    # ---- head: tall triangular mask, chin down
    skull = [(-1.02, 1.22, 0.035, 0.03, 0.03), (-0.95, 1.34, 0.10, 0.11, 0.09), (-0.82, 1.47, 0.15, 0.15, 0.14), (-0.66, 1.53, 0.13, 0.12, 0.13), (-0.50, 1.53, 0.07, 0.07, 0.07)]
    H = [hull(skull, 10, 2, mat=M)]
    mask = Shell((0, -1.10, 1.10), (0, -0.76, 1.62), (0.035, 0.03), (0.25, 0.13), arc=96, t=0.028, lift=0.04, keel=0.045, keel_w=0.18, teeth=3, tooth=0.20, sweep=0.0, rim_w=0.034,
                 mat=C, rim=D, square=1.8, nu=12, nv=3, steps=1, band=D, up=(0, -1, 0.5))
    H.append(mask.build())
    H += eye_cluster([(*mask.at(0.44, 0.60), 0.034), (*mask.at(0.54, 0.44), 0.026), (*mask.at(0.62, 0.30), 0.019)], socket=D, segs=8)
    e, nn = mask.at(0, 0.62)
    H.append(bipyramid(e - nn * 0.01, mask.d, 0.030, 0.13, 0.08, mat='crystal'))          # third-eye crystal on the brow
    p, nn = mask.at(0.78, 0.92)
    H += both(horn([p - nn * 0.02, p + V((0.14, -0.02, 0.10)), p + V((0.20, 0.03, 0.36))], 0.030, rings=3, segs=6))
    head = part('head', H, parent=body, origin=(0, -0.58, 1.53))
    mandible_pair(head, (0.085, -0.90, 1.24), [(0.17, -0.98, 1.10), (0.16, -1.07, 0.92), (0.05, -1.13, 0.76)], 0.040, 0.022, teeth=1, angle=22, samples=3, back=(1, 0.3, 0))

    # ---- ventral lance (central tail) and four dangling tendrils
    J = [(0, 0.00, 0.80), (0, 0.05, 0.56), (0, 0.13, 0.34), (0, 0.24, 0.16)]
    e = V(J[3])
    chain(body, ['tail1', 'tail2', 'tail3'], J, [0.105, 0.078, 0.055, 0.030], segs=6, smooth=35.0, tip_geo=[bipyramid(e, (0, 0.5, -1), 0.036, 0.15, 0.08, mat='crystal')])
    for k, (x, y, sx, sy) in enumerate(((0.20, -0.26, 1, -0.7), (-0.20, -0.26, -1, -0.7), (0.19, 0.36, 1, 1.1), (-0.19, 0.36, -1, 1.1)), 1):
        p = V((x, y, 1.22))
        o = V((sx, sy, 0)).normalized()
        j = [p, p + o * 0.20 + V((0, 0, -0.34)), p + o * 0.24 + V((0, 0, -0.72)), p + o * 0.44 + V((0, 0, -1.02))]
        d = (j[3] - j[2]).normalized()
        tip = [blade([j[3] - d * 0.02, j[3] + d * 0.08 + o * 0.02, j[3] + d * 0.17 + o * 0.07], 0.030, 0.018, up=tuple(o), samples=2)]
        side = {i: [spur(V(j[i]).lerp(V(j[i + 1]), 0.48) + o * 0.03, o + V((0, 0, -0.5)), 0.13, 0.017) for _ in (0,)] for i in (0, 1)}
        chain(body, [f'tail{k}{i}' for i in (1, 2, 3)], j, [0.058, 0.047, 0.036, 0.020], segs=6, smooth=35.0, tip_geo=tip, extra=side, mats=(D, C, D))

    empty('fx_main', (0, 0.12, 2.05), parent=body)
    empty('core_anchor', (0, 0.0, 0.66), parent=body)
    empty('hit_center', (0, 0, 1.40), parent=body)
    return r


if __name__ == '__main__':
    reset_scene(seed=41)
    finish_enemy(build(), 'medium', ground=False, focus=(0, -0.6, 1.5), zoom=2.0)
