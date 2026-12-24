"""Brood - skitter carrier of the Chorus  ->  public/models/enemy_brood.glb

Large, six legs, ~4.3 m.  A squat armoured mother: short heavy thorax and a crowned head dragging an enormous translucent egg sac, laced into
a corset of armour hoops.  Curled skitter embryos press against the membrane, back-lit by a glowing yolk; loose eggs hang below the rear.

    .tools/blender/blender -b --python assets/blender/enemies/brood.py

Node tree
    enemy_brood
    `- body                      thorax, tergites, crystals          pivot (0, -0.45, 1.18)
       |- head                   crown, eyes, palps                  pivot at the neck
       |  `- jaw_L, jaw_R        heavy toothed mandibles             {hinge, Z, +-24}
       |- abdomen                sac, embryos, yolk, armour hoops    pivot at the waist
       |- leg_<L|R><1..3>_a -> _b -> _tip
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

LEGS = [((0.36, -0.92, 1.08), (0.98, -1.36, 1.58), (1.34, -1.92, 0), 0.135),
        ((0.43, -0.48, 1.08), (1.24, -0.56, 1.72), (1.76, -0.62, 0), 0.140),
        ((0.38, -0.06, 1.10), (1.30, 0.40, 1.84), (1.80, 1.00, 0), 0.145)]
SPINE = [(-1.20, 1.14, 0.12, 0.12, 0.13), (-0.98, 1.17, 0.33, 0.25, 0.27), (-0.56, 1.19, 0.46, 0.33, 0.35), (-0.14, 1.20, 0.42, 0.31, 0.34),
         (0.14, 1.23, 0.27, 0.23, 0.26), (0.30, 1.26, 0.14, 0.14, 0.14)]
NECK = (0, -1.10, 1.14)
WAIST = (0, 0.16, 1.24)

# ---- the sac: a fat drop from Y0 to Y1
Y0, Y1 = 0.10, 2.22
HOOPS = (0.17, 0.39, 0.61, 0.82)                       # hoop positions 0..1 along the sac


def sac_dims(t):
    """(y, z, half width, up, down) of the undisturbed sac at 0..1."""
    f = max(math.sin(math.pi * t ** 1.16), 0.0) ** 0.58
    return (Y0 + (Y1 - Y0) * t, 1.24 + 0.16 * math.sin(math.pi * min(t * 1.1, 1)), 1.03 * f, 0.80 * f, 0.86 * f)


def sac_point(t, ang, k=1.0):
    """Point at ``ang`` degrees from straight up (positive = left side), ``k`` = fraction of the radius."""
    y, z, w, up, dn = sac_dims(t)
    a = math.radians(ang)
    return Vector((math.sin(a) * w * k, y, z + math.cos(a) * (up if math.cos(a) > 0 else dn) * k))


# embryos: (t, angle, radius) in the windows between the hoops
EGGS = [(0.285, 40, 0.185), (0.285, -52, 0.18), (0.27, 100, 0.19), (0.27, -100, 0.19),
        (0.50, 22, 0.215), (0.50, -34, 0.225), (0.50, 78, 0.225), (0.50, -92, 0.22), (0.49, 138, 0.21),
        (0.715, 38, 0.22), (0.715, -22, 0.21), (0.715, 98, 0.22), (0.715, -82, 0.225), 
        (0.905, 20, 0.165), (0.90, -95, 0.17)]


def sac():
    bumps = [(sac_point(t, a), r) for t, a, r in EGGS]
    rows, segs = 24, 26
    ts = [0.012 + 0.976 * i / (rows - 1) for i in range(rows)]
    rings = []
    for t in ts:
        y, z, *_ = sac_dims(t)
        pinch = sum(math.exp(-((t - h) / 0.035) ** 2) for h in HOOPS)
        ring = []
        for k in range(segs):
            p = sac_point(t, 360 * k / segs)
            c = Vector((0, y, z))
            d = p - c
            push = max([math.exp(-((p - q).length / (r * 0.95)) ** 2) * r * 0.36 for q, r in bumps])
            up = max(0.0, math.cos(2 * math.pi * k / segs) + 0.4) / 1.4
            ring.append(p + d.normalized() * (push - 0.045 * pinch * (0.35 + 0.65 * up)))
        rings.append(ring)
    return skin(rings, lambda i, k: 'membrane', 'sac', 180.0, tip=sac_dims(1.0)[:1] and Vector((0, Y1, sac_dims(1.0)[1])), tail=Vector((0, Y0, sac_dims(0)[1])))


def build():
    r = root('enemy_brood')
    # ---- thorax
    T = shell_run(SPINE, [-1.24, -0.74, -0.36, -0.02, 0.26], overlap=0.32, clearance=0.03, arc=[104, 96, 96, 104], t=0.042, lift=[0.06, 0.05, 0.045, 0.03],
                  keel=[0.05, 0.035, 0.035, 0.03], keel_w=0.13, square=2.15, ribs=0.018, point=[0.10, 0.06, 0.06, 0.08], lobes=[0.08, 0.10, 0.10, 0.06], bulge=0.025,
                  rim_w=0.042, steps=[2, 1, 1, 1], band='chitin_mid', nu=[18, 14, 14, 12], nv=3)
    B = [s.build() for s in T] + [hull(SPINE, 12, 3, folds=5, fold=0.022, mat='chitin_mid')]
    for y0, y1, w0, w1 in ((-1.0, -0.52, 0.25, 0.36), (-0.60, -0.10, 0.36, 0.33), (-0.18, 0.2, 0.32, 0.2)):
        B.append(Shell((0, y0, 1.18), (0, y1, 1.2), (w0, 0.32), (w1, 0.36), arc=62, t=0.028, lift=0.018, up=(0, 0, -1), rim=None, mat='chitin_mid', nu=8, nv=2).build())
    B += pores(T[1:3], us=(0.52,), v=0.55, r=0.024) + T[0].studs((-0.66, -0.4, 0.4, 0.66), 0.84, 0.12, 0.028)
    for s in T[1:3]:
        B += s.studs((-0.86, 0.86), 0.8, 0.13, 0.026)
    for hip, knee, _, rad in LEGS:
        B += hip_sockets(hip, knee, rad * 0.98, segs=8)
    # short organ pipes on both shoulders: the cradle for a stolen core
    row = [T[0].at(0.50, 0.62)[0], T[1].at(0.50, 0.42)[0], T[2].at(0.48, 0.30)[0], T[2].at(0.42, 0.85)[0]]
    B += both(pipe_row(row, [0.24, 0.36, 0.48, 0.40], [(0.75, -0.1, 1), (0.72, 0.05, 1), (0.66, 0.2, 1), (0.52, 0.35, 1)], r=[0.045, 0.056, 0.066, 0.054], seed=6))
    body = part('body', B, parent=r, origin=(0, -0.45, 1.18))

    # ---- head: broad, crowned
    skull = [(-1.92, 0.90, 0.09, 0.05, 0.05), (-1.76, 0.94, 0.19, 0.10, 0.10), (-1.50, 1.01, 0.26, 0.15, 0.15), (-1.24, 1.09, 0.25, 0.17, 0.17), (-1.04, 1.14, 0.15, 0.13, 0.14),
             (-0.94, 1.15, 0.07, 0.07, 0.07)]
    H = [hull(skull, 14, 2, mat='chitin_mid')]
    crown = Shell((0, -1.60, 1.02), (0, -1.12, 1.20), (0.23, 0.15), (0.44, 0.25), arc=96, t=0.04, lift=0.06, keel=0.03, keel_w=0.12, teeth=5, tooth=0.09, sweep=0.1,
                  rim_w=0.055, nu=14, nv=3, steps=1, ribs=0.035, band='chitin_mid')
    brow = Shell((0, -1.97, 0.905), (0, -1.48, 1.03), (0.085, 0.055), (0.285, 0.18), arc=88, t=0.032, lift=0.025, keel=0.03, keel_w=0.18, point=0.07, sweep=0.0, rim_w=0.032,
                 nu=12, nv=3)
    H += [crown.build(), brow.build()]
    H += eye_cluster([(*brow.at(0.60, 0.62), 0.046), (*brow.at(0.74, 0.36), 0.032), (*brow.at(0.40, 0.42), 0.028), (*brow.at(0.86, 0.68), 0.024), (*brow.at(0.34, 0.68), 0.020)], segs=9)
    for u, k in ((0.0, 0.8), (0.46, 1.1), (0.90, 0.95)):              # crown horns, one on every second tooth
        p, n = crown.at(u, 0.80)
        h = horn([p - n * 0.04, p + n * 0.10 * k + V((0, 0.03, 0.03)), p + n * 0.20 * k + V((0, 0.13, 0.12 * k)), p + n * 0.24 * k + V((0, 0.24, 0.24 * k))], 0.046 * k, rings=3, segs=7)
        H += both(h) if u else [h]
    for x, y in ((0.05, -1.88), (0.12, -1.80)):                       # palps
        H += both(tendril([(x, y, 0.86), (x + 0.05, y - 0.12, 0.74), (x + 0.02, y - 0.13, 0.60)], 0.026, 0.006, segs=5, samples=3))
    head = part('head', H, parent=body, origin=NECK)
    mandible_pair(head, (0.18, -1.66, 0.89), [(0.40, -1.82, 0.86), (0.42, -2.08, 0.82), (0.14, -2.30, 0.79)], 0.098, 0.048, teeth=1, angle=24)

    # ---- abdomen
    A = [sac()]
    for k, (t, a, rad) in enumerate(EGGS):
        A.append(embryo(sac_point(t, a, 0.79), rad, yaw=(37 * k) % 360, tilt=(53 * k) % 70 - 35, seed=k))
    yolk = [(Y0 + (Y1 - Y0) * t, sac_dims(t)[1] - 0.02, w, w * 0.8, w * 0.8) for t, w in ((0.10, 0.02), (0.22, 0.14), (0.45, 0.25), (0.65, 0.26), (0.84, 0.13), (0.93, 0.02))]
    A.append(hull(yolk, 10, 2, folds=5, fold=0.05, mat='crystal'))
    # waist: folded flesh collar
    A.append(hull([(0.04, 1.24, 0.17, 0.16, 0.16), (0.12, 1.24, 0.24, 0.21, 0.23), (0.22, 1.25, 0.30, 0.25, 0.30), (0.30, 1.27, 0.34, 0.28, 0.34)], 14, 4, folds=3, fold=0.03, mat='flesh'))
    # corset: armour hoops with bone claws gripping the sac
    hoops = []
    for j, t in enumerate(HOOPS):
        dt = 0.037 + 0.005 * (j in (1, 2))
        a, b = sac_dims(t - dt), sac_dims(t + dt)
        c = 0.012
        s = Shell((0, a[0], a[1]), (0, b[0], b[1]), (a[2] + c, a[3] + c, a[4] + c), (b[2] + c, b[3] + c, b[4] + c), arc=(78, 88, 86, 80)[j], t=0.046, lift=0.018, bulge=0.012,
                  keel=0.05, keel_w=0.10, point=0.13, lobes=-0.03, sweep=0.32, rim_w=0.032, nu=14, nv=2, square=2.0, ribs=0.012)
        hoops.append(s)
        A.append(s.build())
        ar = s.arc
        g = [sac_point(t, ar - 7, 1.02), sac_point(t + 0.004, ar + 10, 1.055), sac_point(t + 0.012, ar + 27, 1.05), sac_point(t + 0.03, ar + 42, 0.985)]
        A += both(blade(g, 0.058, 0.040, up=(0, 1, 0), root_mat='chitin_dark', root=0.25, samples=3))
        A += s.studs((-0.66, 0.66), 0.5, 0.12, 0.026)
    # dorsal ridge plates tie the hoops together
    for j in range(3):
        a, b = sac_dims(HOOPS[j] + 0.03), sac_dims(HOOPS[j + 1] - 0.01)
        A.append(Shell((0, a[0], a[1]), (0, b[0], b[1]), (a[2] * 1.0, a[3] + 0.0, a[4]), (b[2] * 1.0, b[3] + 0.0, b[4]), arc=11, t=0.034, lift=0.01, bulge=0.05, keel=0.03, keel_w=0.4,
                       rim=None, mat='chitin_mid', nu=4, nv=3, sweep=0.0).build())
    A += pores(hoops, us=(0.36,), v=0.5, r=0.022, long=1.5)
    P = [hoops[0].at(0, 0.45)[0], hoops[1].at(0, 0.45)[0], hoops[2].at(0, 0.45)[0], hoops[3].at(0, 0.45)[0]]
    A += pipe_row(P, [0.26, 0.40, 0.46, 0.34], [(0, 0.25, 1), (0, 0.45, 1), (0, 0.7, 1), (0, 1.3, 1)], r=[0.045, 0.060, 0.064, 0.050], seed=9, cores=False, collar=None)
    # loose eggs hanging in stalks below the rear
    for k, (x, y, z, q) in enumerate(((0.20, 1.98, 0.70, 0.150), (-0.16, 2.06, 0.80, 0.135), (0.02, 1.86, 0.50, 0.140), (-0.30, 1.80, 0.60, 0.125))):
        A.append(sphere(q, 9, 6, loc=(x, y, z), scale=(0.92, 0.92, 1.15), mat='membrane', smooth=180))
        A.append(sphere(q * 0.55, 7, 5, loc=(x, y, z - q * 0.15), mat='flesh', smooth=180))
        A += [sphere(q * 0.17, 6, 4, loc=(x + s * q * 0.27, y + q * 0.42, z - q * 0.05), mat='eye', smooth=180) for s in (1, -1)]
        top = V((x * 0.75, y - 0.12, 1.02 if z > 0.65 else 0.86))
        A.append(tendril([tuple(top), (x * 0.95, y - 0.04, z + q * 1.35), (x, y, z + q * 0.95)], 0.05, 0.05, segs=5, samples=2, mat='flesh'))
    part('abdomen', A, parent=body, origin=WAIST)

    # ---- legs
    for i, (hip, knee, tip, rad) in enumerate(LEGS, start=1):
        leg_pair(body, i, hip, knee, tip, r=rad, r_knee=rad * 0.76, r_foot=0.030, claw=0.22, spurs=2, spur_len=0.22, kneecap=1.1, toes=2, nu=6)

    empty('core_anchor', (0, -0.42, 1.92), parent=body)
    empty('hit_center', (0, 0.45, 1.25), parent=body)
    return r


if __name__ == '__main__':
    reset_scene(seed=31)
    finish_enemy(build(), 'large', focus=(0, 1.1, 1.3), zoom=1.9)
