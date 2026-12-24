"""Seraph - flying boss of the Chorus  ->  public/models/enemy_seraph.glb

A six-winged insect angel, ~10 m across and ~9.5 m long.  Three staggered pairs of feathered wings (armoured arm, bone-tipped
coverts, long translucent vanes with crystal quills), a counter-rotating halo of crystal rays floating over the back (a stolen core
hangs in its middle), a masked, crested head, and under the thorax the bombard: an inverted flower of armour petals around a
downward-pointing crystal.  A long segmented tail ends in a fan.

    .tools/blender/blender -b --python assets/blender/enemies/seraph.py

Node tree
    enemy_seraph
    `- body                      thorax, halo prongs, bombard           pivot (0, 0, 3.0)
       |- head -> jaw_L, jaw_R, jaw_lower                               {hinge, Z, +-26} / {hinge, X, 22}
       |- wing_<L|R><1..3>                                              {flap, Y, +-angle}
       |- spin_halo, spin_halo_in                                       {axis Z, speed 0.5 / -0.9}
       |- anim_arm_<L|R><1|2>    folded raptorial arms                  {hinge, X, 9}
       |- tail1 -> ... -> tail6
       `- core_anchor (halo centre), hit_center, fx_main (bombard mouth)
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403
from enemies._chorus_common import _tube  # noqa: E402

SPINE = [(-1.75, 3.10, 0.26, 0.26, 0.26), (-1.30, 3.12, 0.58, 0.46, 0.48), (-0.60, 3.10, 0.82, 0.60, 0.66), (0.15, 3.05, 0.80, 0.56, 0.64),
         (0.85, 2.96, 0.60, 0.44, 0.48), (1.50, 2.86, 0.36, 0.30, 0.32)]
TAIL = [(0, 1.35, 2.88), (0, 2.10, 2.74), (0, 2.88, 2.50), (0, 3.64, 2.22), (0, 4.36, 2.02), (0, 5.02, 1.98), (0, 5.60, 2.12)]
HALO = V((0, 0.10, 5.05))
BOMB = V((0, -0.15, 2.45))

# left wings: arm path, feather directions root -> tip, length root / tip, count, vane width, flap angle, plane tilt
WINGS = [dict(arm=[(0.55, -0.85, 3.40), (1.60, -1.60, 4.10), (2.75, -2.15, 4.45), (3.75, -2.75, 4.50)], d0=(0.10, 1.0, -0.10), d1=(1.0, -0.62, 0.06), L=(1.60, 2.15), n=14, w=0.29, angle=22),
         dict(arm=[(0.68, -0.10, 3.38), (1.75, -0.20, 3.85), (2.95, 0.05, 3.98), (3.95, 0.35, 3.85)], d0=(0.12, 1.0, -0.08), d1=(1.0, 0.18, -0.08), L=(1.65, 2.00), n=12, w=0.28, angle=26),
         dict(arm=[(0.55, 0.62, 3.20), (1.25, 1.15, 3.42), (2.00, 1.80, 3.38), (2.60, 2.50, 3.20)], d0=(-0.02, 1.0, -0.06), d1=(0.62, 0.80, -0.08), L=(1.30, 1.95), n=10, w=0.24, angle=20)]


def feather(p, d, n, length, w, mats, thick=0.022, bend=0.0, quill=None):
    """Lens-sectioned vane from ``p`` along ``d`` in the plane with normal ``n``; ``mats`` = (base, vane, tip)."""
    p, d, n = V(p), V(d).normalized(), V(n)
    n = (n - d * n.dot(d)).normalized()
    s = d.cross(n)
    rings, fm = [], []
    for t, k, m in ((-0.04, 0.35, 0), (0.10, 0.60, 0), (0.26, 0.85, 1), (0.50, 1.0, 1), (0.72, 0.92, 1), (0.84, 0.74, 2), (0.93, 0.42, 2)):
        c = p + d * length * t + s * bend * length * t * t - n * 0.05 * length * t * t
        h = thick * (1 - 0.6 * max(t, 0))
        rings.append([tuple(c + s * w * k), tuple(c + s * w * k * 0.15 + n * h), tuple(c - s * w * k * 0.8 + n * h * 0.3), tuple(c - s * w * k * 0.8 - n * h * 0.3), tuple(c + s * w * k * 0.15 - n * h)])
        fm.append(mats[m])
    tip = tuple(p + d * length + s * bend * length - n * 0.05 * length)
    out = [_tube(rings, fm, 'feather', 40.0, tip=tip)]
    if quill:
        a = [p + d * length * t + s * bend * length * t * t + s * w * 0.12 + n * (thick * (1 - 0.6 * t) - 0.05 * length * t * t + 0.004) for t in (0.05, 0.4, 0.8)]
        out.append(pipe([tuple(q) for q in a], w * 0.085, segs=4, mat=quill))
    return out


def wing(body, i, c):
    path = [V(q) for q in smooth_path(c['arm'], 8)]
    m = len(path) - 1

    def at(t):
        x = min(max(t, 0), 0.9999) * m
        k = int(x)
        return path[k].lerp(path[k + 1], x - k)
    root_p = path[0]
    d0, d1 = V(c['d0']).normalized(), V(c['d1']).normalized()
    chord = at(1) - at(0)
    n = chord.cross(d0).normalized()
    if n.z < 0:
        n = -n
    W = []
    N = c['n']
    for k in range(N):                                                     # primaries and secondaries
        f = k / (N - 1)
        t = 0.10 + 0.90 * f ** 0.92
        d = (d0 * (1 - f ** 1.6) + d1 * f ** 1.6).normalized()
        L = c['L'][0] + (c['L'][1] - c['L'][0]) * f
        L *= 1 + 0.10 * math.sin(math.pi * f) - 0.05 * (k % 2)
        W += feather(at(t) - n * (0.03 + 0.012 * (k % 2) + 0.004 * k), d, n, L, c['w'] * (1.0 - 0.15 * f), ('chitin_dark', 'membrane', 'crystal'), bend=0.10, quill='chitin_light')
    for row, (k0, L0, w0, off) in enumerate(((0.62, 0.52, 0.155, 0.035), (0.36, 0.30, 0.12, 0.075))):       # two rows of armoured coverts
        M = N - row
        for k in range(M):
            f = (k + 0.5 * row) / (N - 1)
            t = 0.07 + 0.90 * f
            d = (d0 * (1 - f ** 1.6) + d1 * f ** 1.6).normalized()
            L = (c['L'][0] * (1 - f) + c['L'][1] * f) * (0.50 if row == 0 else 0.29)
            W += feather(at(t) + n * (off + 0.008 * (k % 2)), d, n, L, w0 * c['w'] / 0.18, ('chitin_dark', 'chitin_dark', 'chitin_light'), thick=0.032, bend=0.06)
    # the arm: armoured segments with bone rims and a thorn at each joint
    cuts = [0, 0.36, 0.70, 1.0]
    for k in range(3):
        a, b = at(cuts[k]), at(cuts[k + 1])
        ra, rb = 0.175 - 0.042 * k, 0.145 - 0.042 * k
        W.append(limb_loft(a, b, [(-0.06, ra * .5, ra * .5, 0, 'chitin_dark'), (0.02, ra * .9, ra * .9, 0, 'chitin_dark'), (0.6, rb * .85, rb * .85, 0, 'chitin_dark'), (1.0, rb * .85, rb * .85, 0, 'chitin_dark'),
                                  (1.08, rb * .45, rb * .45, 0, 'chitin_dark')], up=n, segs=8, smooth=70))
        q = b - a
        for j in range(2):
            u, v = a + q * (0.02 + 0.46 * j), a + q * (0.56 + 0.44 * j)
            W.append(Shell(u, v, (ra * 1.05, ra * 1.05), (rb * 1.25, rb * 1.25), arc=118, t=0.032, lift=0.04, keel=0.05, keel_w=0.2, point=0.10, rim_w=0.05, up=tuple(n), nu=10, nv=2, steps=1 - j,
                           band='chitin_dark').build())
        fwd = -(d0 - q.normalized() * d0.dot(q.normalized())).normalized()
        W.append(blade([b - fwd * 0.05, b + fwd * (0.30 - 0.04 * k) + n * 0.06, b + fwd * (0.52 - 0.08 * k) + n * 0.05 + q.normalized() * 0.22], 0.085 - 0.012 * k, 0.05, up=tuple(q.normalized()), samples=3))
        for t in (0.35, 0.68):
            e = a + q * t + fwd * ra * 0.8
            W.append(spur(e, fwd + q.normalized() * 0.7, 0.20, 0.035))
    # resonant crystals along the leading arm
    for k, t in enumerate((0.20, 0.27, 0.50, 0.57)):
        W.append(organ_pipe(at(t) + n * 0.13, n + chord.normalized() * 0.5, 0.055 - 0.004 * k, 0.42 - 0.05 * k, spin=30, bevel=0.005))
    W.append(sphere(0.25, 14, 8, loc=tuple(root_p), mat='chitin_dark', smooth=180))
    L = join(W)
    R = mirrored(L, 'X')
    p = {'motion': 'flap', 'axis': 'Y'}
    part(f'wing_L{i}', L, parent=body, origin=tuple(root_p), props={**p, 'angle': c['angle']})
    part(f'wing_R{i}', R, parent=body, origin=flip(root_p), props={**p, 'angle': -c['angle']})


def halo(body):
    P = [torus(1.20, 0.060, segs=64, ring_segs=8, loc=tuple(HALO), mat='chitin_light')]
    for k in range(24):                                                    # rays: long, short, short ...
        a = math.radians(15 * k)
        d = V((math.cos(a), math.sin(a), 0.0))
        big = k % 3 == 0
        P.append(organ_pipe(HALO + d * 1.22, d, 0.105 if big else 0.065, 0.72 if big else 0.30 + 0.08 * (k % 2), spin=30, tip=0.45, bevel=0.007, sink=0.06))
        if big:
            t = V((-d.y, d.x, 0))
            P += [blade([HALO + d * 1.14 + t * 0.18 * s, HALO + d * 1.44 + t * 0.20 * s, HALO + d * 1.80 + t * 0.09 * s], 0.06, 0.045, up=tuple(t * s), samples=2) for s in (1, -1)]
    for k in range(8):                                                     # hot arcs in a dark inner band
        arc = [(HALO.x + 1.10 * math.cos(math.radians(45 * k + t)), HALO.y + 1.10 * math.sin(math.radians(45 * k + t)), HALO.z) for t in (8, 15, 22.5, 30, 37)]
        P.append(pipe(arc, 0.026, segs=6, mat='crystal_core'))
    P.append(torus(1.13, 0.045, segs=48, ring_segs=6, loc=tuple(HALO - V((0, 0, 0.03))), mat='chitin_dark'))
    part('spin_halo', P, parent=body, origin=tuple(HALO), props={'axis': 'Z', 'speed': 0.5})
    Q = []
    for k in range(9):                                                     # inner ring: overlapping crystal crescents
        a = 40 * k
        pts = [(HALO.x + (0.70 + 0.16 * t) * math.cos(math.radians(a + 44 * t)), HALO.y + (0.70 + 0.16 * t) * math.sin(math.radians(a + 44 * t)), HALO.z + 0.03) for t in (0, .33, .66, 1)]
        Q.append(blade(pts, 0.075, 0.05, up=(0, 0, 1), mat='crystal', root_mat='chitin_light', root=0.22, samples=3))
    part('spin_halo_in', Q, parent=body, origin=tuple(HALO), props={'axis': 'Z', 'speed': -0.9})


def bombard():
    P = []
    # throat drum with bellows, seated in the belly
    P.append(lathe([(0, 0.35), (0.62, 0.30, 0.04), (0.66, 0.12, 0.03), (0.56, 0.05, 0.02), (0.62, -0.02, 0.03), (0.52, -0.09, 0.02), (0.57, -0.16, 0.03), (0.44, -0.26, 0.03), (0, -0.26)], 24, loc=tuple(BOMB),
                   mat='chitin_mid', smooth=50))
    for k in range(6):                                                     # outer petals: armour, inner petals: bone claws
        a = math.radians(60 * k + 30)
        o = V((math.cos(a), math.sin(a), 0))
        p = BOMB + o * 0.42
        P.append(Shell(p + V((0, 0, 0.12)), p + o * 0.56 + V((0, 0, -0.62)), (0.32, 0.20), (0.31, 0.16), arc=80, t=0.045, lift=0.05, keel=0.06, keel_w=0.2, point=0.32, bulge=0.06, rim_w=0.07,
                       up=tuple(o), nu=10, nv=3, steps=2, band='chitin_mid', sweep=0.0).build())
        a += math.radians(30)
        o = V((math.cos(a), math.sin(a), 0))
        P.append(blade([BOMB + o * 0.40 + V((0, 0, -0.10)), BOMB + o * 0.74 + V((0, 0, -0.55)), BOMB + o * 0.66 + V((0, 0, -1.02)), BOMB + o * 0.34 + V((0, 0, -1.36))], 0.10, 0.06, up=tuple(o), samples=4,
                       root_mat='chitin_dark', root=0.2))
        P.append(organ_pipe(BOMB + o * 0.32 + V((0, 0, -0.2)), o * 0.42 + V((0, 0, -1)), 0.115, 0.80, spin=30, tip=0.35, bevel=0.007))
    P.append(organ_pipe(BOMB + V((0, 0, -0.15)), (0, 0.001, -1), 0.21, 1.22, spin=30, tip=0.4, mat='crystal_core', sink=0.1))
    return P


def build():
    r = root('enemy_seraph')
    # ================================================================ thorax
    T = shell_run(SPINE, [-1.85, -1.00, -0.35, 0.35, 0.95, 1.55], overlap=0.32, clearance=0.05, arc=[106, 98, 94, 96, 104], t=0.065, lift=[0.12, 0.09, 0.08, 0.07, 0.06], keel=[0.12, 0.10, 0.08, 0.07, 0.07],
                  keel_w=0.11, square=2.05, ribs=0.035, point=[0.30, 0.20, 0.16, 0.18, 0.20], lobes=[0.16, 0.18, 0.18, 0.16, 0.12], bulge=0.04, rim_w=0.075, steps=[3, 2, 2, 2, 1],
                  nu=[22, 18, 18, 16, 14], nv=4, band='chitin_mid')
    B = [s.build() for s in T] + [hull(SPINE, 16, 3, folds=8, fold=0.04)]
    B += pores(T[:4], us=(0.40, 0.62), v=0.60, r=0.042, long=2.1)
    B += T[0].studs((-0.82, -0.60, 0.60, 0.82), 0.90, 0.30, 0.055, segs=6)
    for s in T[1:]:
        B += s.studs((-0.88, 0.88), 0.84, 0.22, 0.045)
    for y0, y1, z, w0, w1 in ((-1.5, -0.55, 3.08, 0.42, 0.62), (0.25, 1.4, 2.98, 0.62, 0.36)):
        B.append(Shell((0, y0, z), (0, y1, z - 0.06), (w0, 0.56), (w1, 0.60 if y1 < 0 else 0.34), arc=66, t=0.045, lift=0.04, up=(0, 0, -1), rim='chitin_light', rim_w=0.05, nu=10, nv=2).build())
    for c in WINGS:                                                        # wing sockets
        p, q = V(c['arm'][0]), V(c['arm'][1])
        d = (q - p).normalized()
        B += both([lathe([(0.20, -0.20), (0.36, -0.16, 0.03), (0.40, 0.0, 0.03), (0.37, 0.07, 0.02), (0.27, 0.05, 0.02), (0.20, -0.04)], 16, loc=tuple(p - d * 0.04), axis=d, mat='chitin_light', smooth=50),
                   sphere(0.28, 14, 8, loc=tuple(p - d * 0.06), mat='flesh', smooth=180)])
    # organ pipes: two rising ranks that sing to the halo
    seats = [T[1].at(0.24, 0.55)[0], T[2].at(0.25, 0.25)[0], T[2].at(0.25, 0.80)[0], T[3].at(0.26, 0.45)[0], T[3].at(0.24, 0.95)[0]]
    B += both(pipe_row(seats, [0.55, 0.80, 1.05, 1.30, 1.00], [(0.20, 0.0, 1), (0.20, 0.10, 1), (0.22, 0.22, 1), (0.26, 0.42, 1), (0.22, 0.75, 1)], r=[0.080, 0.095, 0.110, 0.120, 0.095], bevel=0.009, seed=4,
                       jitter=0.03))
    # bone prongs reaching for the halo
    for y0, x1, y1 in ((-0.95, 0.80, -0.98), (0.95, 0.80, 1.20)):
        B += both(horn([(0.42, y0, 3.52), (0.95, y0 * 1.25, 4.05), (x1 * 1.12, y1 * 1.08, 4.55), (x1, y1, 4.90)], 0.095, rings=4, segs=8, root=0.18, samples=5))
    B += bombard()
    body = part('body', B, parent=r, origin=(0, 0, 3.0))
    halo(body)
    for i, c in enumerate(WINGS, start=1):
        wing(body, i, c)

    # ================================================================ head
    skull = [(-3.55, 2.52, 0.08, 0.07, 0.06), (-3.30, 2.60, 0.20, 0.15, 0.12), (-2.85, 2.76, 0.33, 0.26, 0.21), (-2.30, 2.98, 0.37, 0.31, 0.29), (-1.85, 3.10, 0.28, 0.27, 0.27), (-1.50, 3.12, 0.18, 0.18, 0.18)]
    H = [hull(skull, 14, 3, mat='chitin_mid')]
    mask = Shell((0, -3.74, 2.47), (0, -2.45, 2.94), (0.07, 0.06), (0.42, 0.34), arc=94, t=0.055, lift=0.08, keel=0.10, keel_w=0.12, teeth=5, tooth=0.26, sweep=0.0, rim='chitin_dark', rim_w=0.055,
                 mat='chitin_light', band='chitin_light', ribs=0.035, steps=2, nu=16, nv=5, square=2.0)
    hood = Shell((0, -2.70, 2.86), (0, -1.75, 3.26), (0.40, 0.34), (0.80, 0.74), arc=108, t=0.055, lift=0.12, keel=0.10, keel_w=0.10, teeth=9, tooth=0.30, sweep=0.08, rim_w=0.09, ribs=0.08, steps=2,
                 band='chitin_mid', nu=18, nv=4)
    H += [mask.build(), hood.build()]
    H += pores([hood], us=(0.25, 0.50), v=0.62, r=0.040, long=2.3)
    H += eye_cluster([(*mask.at(0.50, 0.60), 0.075), (*mask.at(0.62, 0.44), 0.055), (*mask.at(0.42, 0.40), 0.045), (*mask.at(0.62, 0.28), 0.036), (*mask.at(0.38, 0.24), 0.030)], socket='chitin_dark', segs=10)
    # crest: swept-back crystal and bone rays
    for k in range(4):
        a = math.radians(23 * k)
        p, _ = hood.at(0.20 * k, 0.45)
        L = 1.25 - 0.18 * k
        d = V((math.sin(a), 0.85, math.cos(a))).normalized()
        if k % 2 == 0:
            o = organ_pipe(p, d, 0.085, L * 0.9, spin=30, bevel=0.007, tip=0.35)
        else:
            o = horn([p - d * 0.08, p + d * L * 0.5 + V((0, -0.05, 0.10)), p + d * L + V((0, 0.08, 0.02))], 0.075, rings=3, segs=8, root=0.18)
        H += both(o) if k else [o]
    H += both(blade([(0.28, -2.75, 2.72), (0.70, -2.80, 2.62), (1.05, -2.45, 2.66)], 0.08, 0.04, samples=3))
    H += both(tendril([(0.10, -3.45, 2.44), (0.20, -3.66, 2.15), (0.14, -3.70, 1.80), (0.24, -3.55, 1.50)], 0.032, 0.006, segs=6, samples=4))
    head = part('head', H, parent=body, origin=(0, -1.70, 3.10))
    mandible_pair(head, (0.24, -2.98, 2.54), [(0.55, -3.25, 2.46), (0.60, -3.80, 2.40), (0.16, -4.22, 2.36)], 0.115, 0.055, teeth=1, angle=26, samples=5)
    lower_jaw(head, (0, -2.70, 2.60), 0.86, 0.38, 0.14, teeth=5, angle=22, name='jaw_lower')

    # ================================================================ raptorial arms, folded in prayer
    for i, (s, e, w, t, k) in enumerate((((0.46, -1.15, 2.78), (0.98, -1.52, 2.10), (0.46, -2.10, 1.92), (0.26, -1.86, 1.22), 1.0),
                                         ((0.46, 0.62, 2.62), (1.02, 0.92, 2.00), (0.72, 1.35, 1.52), (0.46, 1.18, 0.86), 0.9)), start=1):
        A = [sphere(0.17 * k, 12, 8, loc=s, mat='chitin_dark', smooth=180)]
        for a, b, r0, r1 in ((s, e, 0.13 * k, 0.10 * k), (e, w, 0.115 * k, 0.075 * k)):
            up = (V(e) - (V(s) + V(w)) * 0.5).normalized()
            A.append(limb_loft(a, b, [(-0.08, r0 * .6, r0 * .6, 0, 'chitin_dark'), (0.03, r0, r0, 0, 'chitin_dark'), (0.6, r0 * .9, r0, 0, 'chitin_dark'), (1, r1, r1, 0, 'chitin_dark'), (1.1, r1 * .5, r1 * .5, 0, 'chitin_dark')],
                               up=tuple(up), segs=8, smooth=70))
            A.append(Shell(V(a).lerp(V(b), 0.06), V(a).lerp(V(b), 0.92), (r0 * 1.1, r0 * 1.2), (r1 * 1.3, r1 * 1.5), arc=105, t=0.028, lift=0.04, keel=0.04, keel_w=0.2, point=0.12, rim_w=0.045, up=tuple(up),
                           nu=10, nv=2, steps=1, band='chitin_dark').build())
        q = V(w).lerp(V(t), 0.45) + (V(w) - V(e)).normalized() * 0.16
        A.append(blade([w, tuple(q), t], 0.095 * k, 0.045, up=tuple((V(w) - V(e)).normalized()), teeth=1, samples=5))
        A.append(spur(e, V(e) - (V(s) + V(w)) * 0.5, 0.26, 0.045))
        L = join(A)
        for side, o, m in (('L', L, 1), ('R', mirrored(L, 'X'), -1)):
            part(f'anim_arm_{side}{i}', o, parent=body, origin=(m * s[0], s[1], s[2]), props={'motion': 'hinge', 'axis': 'X', 'angle': 9})

    # ================================================================ tail
    X = {}
    for k in range(6):
        a, b = V(TAIL[k]), V(TAIL[k + 1])
        d = (b - a).normalized()
        w = 0.42 - 0.055 * k
        p = a.lerp(b, 0.5) + V((0, 0, w * 0.85))
        P = [organ_pipe(p, V((0, 0.9, 1)), 0.085 - 0.009 * k, 0.62 - 0.065 * k, spin=30, bevel=0.006), cone(0.19 - 0.02 * k, 0.12 - 0.012 * k, 0.16, segs=8, loc=tuple(p), axis=(0, 0.7, 1), mat='chitin_mid', smooth=60)]
        P += both(blade([a.lerp(b, 0.35) + V((w * 0.8, 0, 0)), a.lerp(b, 0.75) + V((w * 1.55, 0, -0.02)), b + V((w * 1.75, 0.22, 0.02))], 0.085 - 0.006 * k, 0.04, up=(0.5, -1, 0), samples=3))
        X[k] = P
    e, d = V(TAIL[6]), (V(TAIL[6]) - V(TAIL[5])).normalized()
    fan = []
    for k, (x, y, L) in enumerate(((0.0, 1, 1.25), (0.42, 1, 1.15), (0.95, 1, 0.95), (1.9, 1, 0.72))):
        q = V((x, y, 0.16)).normalized()
        f = feather(e - d * 0.10 + V((0.03 * k, -0.06 * k, -0.012 * k)), q, (0, -0.16, 1), L, 0.15, ('chitin_dark', 'membrane', 'crystal'), quill='chitin_light', bend=-0.04 if k else 0)
        fan += both(f) if k else f
    X[5] += fan
    tail_chain(body, TAIL, [(0.46, 0.36), (0.40, 0.32), (0.34, 0.27), (0.28, 0.22), (0.22, 0.18), (0.16, 0.13), (0.09, 0.08)], extra=X, nu=12, nv=3, spines=1, keel=0.25)

    empty('core_anchor', tuple(HALO), parent=body)
    empty('hit_center', (0, -0.1, 3.0), parent=body)
    empty('fx_main', tuple(BOMB + V((0, 0, -1.35))), parent=body)
    return rescale(r, 0.88)              # 11 m wing tip to wing tip


if __name__ == '__main__':
    reset_scene(seed=33)
    finish_enemy(build(), 'boss', ground=False, focus=(0, -2.2, 2.7), zoom=2.4)
