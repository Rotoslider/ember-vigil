"""Cantor - boss and mouthpiece of the Chorus  ->  public/models/enemy_cantor.glb

A walking cathedral, ~9.5 m from jaws to train and ~8.5 m tall.  Six buttress legs carry a high plated nave; from its back rises
an organ facade: two ranks of resonant pipes fanned around a bone rose window, tied together by tracery arcs and flying
buttresses.  Below it hang tiers of pointed processional skirts, two crystal censers swing from the shoulders, and the head
wears a bone mask under a crown of horns and crystals with a five-part jaw around a glowing throat - it speaks.

    .tools/blender/blender -b --python assets/blender/enemies/cantor.py

Node tree
    enemy_cantor
    `- body                      nave, organ, rose window, skirts, reliquaries   pivot (0, 0, 3.3)
       |- head                   skull, mask, ruff, crown                        pivot at the neck
       |  |- jaw_L, jaw_R        great mandibles                                 {hinge, Z, +-24}
       |  |- jaw_in_L, jaw_in_R  inner palps                                     {hinge, Z, +-30}
       |  `- jaw_lower           lower jaw                                       {hinge, X, 24}
       |- anim_censer_L / _R     hanging crystal censers                         {hinge, X, 14}
       |- tail1 -> tail2 -> tail3   the train
       |- leg_<L|R><1..3>_a -> _b -> _tip
       `- core_anchor, core_anchor.001, core_anchor.002, hit_center, fx_main
"""
import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403
from enemies._chorus_common import *  # noqa: E402,F401,F403

# left legs: hip, knee, tip, hip radius
LEGS = [((1.00, -1.45, 3.05), (2.45, -2.30, 4.25), (3.10, -3.05, 0), 0.38),
        ((1.18, 0.15, 3.05), (2.95, 0.20, 4.45), (3.75, 0.30, 0), 0.40),
        ((1.00, 1.60, 3.00), (2.35, 2.60, 4.20), (3.05, 3.45, 0), 0.38)]
NECK = (0, -2.15, 3.42)
SPINE = [(-2.45, 3.40, 0.42, 0.42, 0.42), (-1.85, 3.42, 0.98, 0.74, 0.72), (-0.90, 3.42, 1.22, 0.86, 0.86), (0.20, 3.38, 1.26, 0.86, 0.90),
         (1.25, 3.30, 1.08, 0.74, 0.80), (2.05, 3.20, 0.74, 0.54, 0.58), (2.55, 3.14, 0.42, 0.36, 0.38)]
TAIL = [(0, 2.25, 3.14), (0, 3.10, 2.92), (0, 3.95, 2.52), (0, 4.70, 2.02)]

FAN = V((0, 0.95, 3.75))            # focus of the organ fan
BACK = 0.27                         # how far the facade leans back (tangent)


def fan_dir(a, back=BACK):
    a = math.radians(a)
    return V((math.sin(a), back, math.cos(a))).normalized()


def fan_h(a):
    """facade outline: pointed gothic arch"""
    return 1.55 + 3.05 * max(0.0, 1 - abs(a) / 92) ** 1.05


def hang(top, out, w, length, flare=0.25, depth=0.16, taper=0.8, point=0.45, mat='chitin_dark', rim='chitin_light', rim_w=0.07, steps=1, band='chitin_mid', nu=6):
    """Pointed processional panel hanging from ``top``, facing ``out``: a Shell whose axis runs down."""
    o = V(out).normalized()
    a = V(top) - o * depth
    b = a + V((0, 0, -length)) + o * flare
    return Shell(a, b, (w, depth), (w * taper, depth * 1.1), arc=76, t=0.05, lift=0.05, keel=0.05, keel_w=0.2, point=length * point, sweep=0.0, rim=rim, rim_w=rim_w,
                 mat=mat, up=tuple(o), nu=nu, nv=2, steps=steps, band=band, square=2.0)


def rose(c, r, back):
    """Bone rose window (ring, eight lancet petals, glowing heart), facing -Y and leaning back with the facade."""
    ax = V((0, -1, back)).normalized()
    P = [torus(r, r * 0.10, segs=32, ring_segs=6, loc=tuple(c), axis=ax, mat='chitin_light'), torus(r * 0.36, r * 0.07, segs=16, ring_segs=6, loc=tuple(c), axis=ax, mat='chitin_light'),
         cylinder(r * 0.97, r * 0.10, segs=24, loc=tuple(c - ax * r * 0.10), axis=ax, mat='chitin_dark')]
    u = V((0, back, 1)).normalized()
    s = V((1, 0, 0))
    for k in range(8):
        d = lambda t: s * math.sin(math.radians(t)) + u * math.cos(math.radians(t))      # noqa: E731
        a = 45 * k
        P.append(blade([c + d(a) * r * 0.36, c + d(a) * r * 0.7, c + d(a) * r * 1.42], r * 0.085, r * 0.08, up=tuple(ax), samples=2))
        P.append(organ_pipe(c + d(a + 22.5) * r * 0.46 - ax * r * 0.02, d(a + 22.5), r * 0.105, r * 0.44, spin=30, tip=0.4, mat='crystal'))
    P.append(sphere(r * 0.31, 12, 6, loc=tuple(c), mat='crystal_core', scale=(1, 0.55, 1)))
    return P


def organ():
    O = []
    # rank A: the facade.  Rank B: shorter, stepped forward, between the pipes of A
    nA = 13
    for i in range(nA):
        a = -84 + 168 * i / (nA - 1)
        d = fan_dir(a)
        h = fan_h(a) * (1.0 if i % 2 == 0 else 0.86)
        r = 0.215 - 0.070 * abs(a) / 84
        p = FAN + d * 0.95
        O.append(organ_pipe(p, d, r, h, spin=30, bevel=0.018, tip=0.15, sink=0.10))
        # bone mouth ring and foot collar of every pipe
        foot = h * 0.30                                                    # armoured pipe foot with a lancet mouth and bone lip
        O.append(Shell(p - d * 0.25, p + d * foot, (r * 0.95, r * 0.95), (r * 1.12, r * 1.12), arc=150, t=0.045, lift=0.03, point=foot * 0.45, sweep=0.0, rim_w=0.07, keel=0.04,
                       keel_w=0.12, up=(0, -1, 0.2), nu=10, nv=2, steps=1, band='chitin_dark').build())
        for t in (0.60, 0.66):
            O.append(cone(r * 1.10, r * 1.04, 0.07, segs=6, loc=tuple(p + d * h * t), axis=d, spin=30, mat='chitin_dark', smooth=40))
    for i in range(nA - 1):
        a = -77 + 154 * i / (nA - 2)
        d = fan_dir(a, 0.12)
        h = fan_h(a) * 0.46
        p = FAN + V((0, -0.42, 0)) + d * 0.86
        O.append(organ_pipe(p, d, 0.15 - 0.03 * abs(a) / 77, h, spin=0, bevel=0.012, tip=0.2, sink=0.15))
        O.append(cone(0.21, 0.17, 0.34, segs=8, loc=tuple(p), axis=d, mat='chitin_mid', smooth=60))
        # dark mullions keep the pipes apart; hot slivers glow low between them
        e = fan_dir(a)
        q = FAN + e * 0.9
        L = fan_h(a) * 0.80
        O.append(blade([q, q + e * L * 0.5, q + e * L], 0.20, 0.036, up=(0, 1, 0), mat='chitin_dark', samples=2))
        O.append(spur(FAN + e * (0.9 + fan_h(a) * 0.66) + V((0, -0.17, 0)), V((e.x, -0.55, e.z)), 0.30, 0.055))
        O.append(organ_pipe(FAN + e * 1.0 + V((0, -0.13, 0)), e, 0.05, fan_h(a) * 0.40, mat='crystal_core', tip=0.12))
    # tracery: two bone arcs across the facade, front and rear, with a thorn over every second pipe
    for q, r, dy in ((0.40, 0.075, -0.25), (0.40, 0.065, 0.25), (0.70, 0.060, -0.21), (0.70, 0.050, 0.22)):
        pts = []
        for k in range(25):
            a = -84 + 168 * k / 24
            pts.append(tuple(FAN + fan_dir(a) * (0.95 + fan_h(a) * q * 0.92 + 0.07 * abs(math.sin(math.radians(a * 180 / 28)))) + V((0, dy, 0))))
        O.append(pipe(pts, r, segs=6, mat='chitin_light'))
    # organ case: toothed ruffs like gothic gables that the ranks rise from
    front = Shell((0, -0.10, 3.62), (0, 0.42, 4.02), (1.12, 0.80), (1.52, 1.02), arc=94, t=0.07, lift=0.08, teeth=9, tooth=0.30, sweep=0.05, rim_w=0.11, keel=0.0, ribs=0.09,
                  steps=1, band='chitin_mid', nu=18, nv=3)
    rear = Shell((0, 1.95, 3.40), (0, 1.32, 4.05), (0.95, 0.62), (1.50, 1.05), arc=94, t=0.07, lift=0.08, teeth=9, tooth=0.30, sweep=0.05, rim_w=0.11, ribs=0.09, steps=1,
                 band='chitin_mid', nu=18, nv=3)
    O += [front.build(), rear.build()]
    # wind chest closing the case between both ruffs
    O.append(hull([(-0.1, 3.7, 0.9, 0.6, 0.4), (0.35, 3.8, 1.25, 0.92, 0.5), (0.95, 3.85, 1.32, 1.0, 0.5), (1.45, 3.75, 1.2, 0.86, 0.5), (1.9, 3.5, 0.8, 0.5, 0.4)], 16, 2, mat='chitin_mid'))
    # flying buttresses: flank -> outer tracery, with a pinnacle on each springer
    for y0, a, z in ((-0.55, 34, 4.05), (1.75, 40, 3.75)):
        e = FAN + fan_dir(a) * (0.95 + fan_h(a) * 0.36)
        s = V((1.02, y0, z))
        m = s.lerp(e, 0.5) + V((0.22, -0.35 if y0 < 0 else 0.45, 0.62))
        path = smooth_path([tuple(s), tuple(m), tuple(e)], 6)
        O += both([sweep([(-0.05, -0.10), (0.05, -0.10), (0.07, 0.03), (0, 0.10), (-0.07, 0.03)], path, mat='chitin_light', smooth=40),
                   spur(s + V((0, 0, -0.05)), (0.25, -0.1 if y0 < 0 else 0.2, 1), 0.95, 0.12, segs=6)])
        for t in (6, 9):
            q = V(path[min(t, len(path) - 1)])
            O += both(spur(q, (0.3, -0.25 if y0 < 0 else 0.35, 1), 0.34, 0.05))
    O += rose(FAN + V((0, -0.62, 0)) + fan_dir(0, 0.10) * 1.72, 0.56, 0.12)
    return O


def reliquary(c, r=0.56, n=4, a0=0.0):
    """Cradle of bone fingers around a stolen core of 0.8 m at ``c``."""
    c = V(c)
    P = [lathe([(0, 0), (r * 0.72, 0, 0.02), (r * 0.80, 0.10, 0.03), (r * 0.52, 0.17, 0.02), (r * 0.40, 0.10), (0, 0.08)], 14, loc=(c.x, c.y, c.z - r - 0.10), mat='chitin_mid', smooth=60),
         sphere(r * 0.34, 12, 6, loc=(c.x, c.y, c.z - r * 0.98), scale=(1, 1, 0.45), mat='crystal')]
    for k in range(n):
        a = math.radians(a0 + 360 * k / n)
        d = V((math.cos(a), math.sin(a), 0))
        P.append(blade([c + d * r * 0.62 + V((0, 0, -r * 1.05)), c + d * r * 1.22 + V((0, 0, -r * 0.35)), c + d * r * 0.98 + V((0, 0, r * 0.42))], 0.13, 0.075, up=tuple(d), samples=3,
                       root_mat='chitin_dark', root=0.55))
    return P


def censer(top):
    """Hanging censer, left side: chain, spired cage, crystal."""
    t = V(top)
    P = []
    for k in range(7):
        P.append(torus(0.062, 0.018, segs=8, ring_segs=4, loc=tuple(t + V((0, 0, -0.06 - 0.10 * k))), axis=(1, 0, 0) if k % 2 else (0, 1, 0), mat='chitin_light', scale=(1, 1, 1)))
    c = t + V((0, 0, -1.12))
    P.append(lathe([(0, 0.40), (0.05, 0.36), (0.10, 0.25, 0.02), (0.27, 0.16, 0.03), (0.29, 0.10, 0.02), (0.18, 0.08), (0, 0.08)], 12, loc=tuple(c), mat='chitin_dark', smooth=50))
    P.append(lathe([(0, -0.62), (0.04, -0.50), (0.13, -0.32, 0.03), (0.25, -0.22, 0.03), (0.27, -0.16, 0.02), (0.15, -0.14), (0, -0.14)], 12, loc=tuple(c), mat='chitin_dark', smooth=50))
    for k in range(6):
        a = math.radians(60 * k)
        d = V((math.cos(a), math.sin(a), 0))
        P.append(blade([c + d * 0.23 + V((0, 0, -0.20)), c + d * 0.33 + V((0, 0, -0.03)), c + d * 0.25 + V((0, 0, 0.14)), c + d * 0.36 + V((0, 0, 0.32))], 0.035, 0.022, up=tuple(d), samples=2))
    P.append(organ_pipe(c + V((0, 0, -0.16)), (0, 0, 1), 0.13, 0.32, tip=0.3, bevel=0.008, sink=0.05))
    return P


def build():
    r = root('enemy_cantor')
    # ================================================================ nave
    T = shell_run(SPINE, [-2.55, -1.45, -0.55, 0.45, 1.35, 2.35], overlap=0.32, clearance=0.06, arc=[104, 94, 90, 92, 100], t=0.085, lift=[0.14, 0.11, 0.10, 0.10, 0.08],
                  keel=[0.14, 0.10, 0.06, 0.08, 0.10], keel_w=0.10, square=2.1, ribs=0.045, point=[0.35, 0.18, 0.12, 0.18, 0.26], lobes=[0.20, 0.22, 0.22, 0.22, 0.18], bulge=0.05,
                  rim_w=0.095, steps=[3, 2, 2, 2, 2], nu=[24, 20, 20, 20, 18], nv=4, band='chitin_mid')
    B = [s.build() for s in T] + [hull(SPINE, 18, 3, folds=9, fold=0.05)]
    for y0, y1, z, w0, w1 in ((-2.2, -1.2, 3.40, 0.70, 1.02), (-1.35, -0.2, 3.40, 0.98, 1.10), (-0.35, 0.9, 3.36, 1.08, 1.02), (0.75, 2.1, 3.26, 1.0, 0.62)):
        B.append(Shell((0, y0, z), (0, y1, z - 0.04), (w0, 0.80), (w1, 0.90 * (0.8 if y1 > 2 else 1)), arc=64, t=0.06, lift=0.05, up=(0, 0, -1), rim='chitin_mid', mat='chitin_dark',
                       nu=10, nv=2).build())
    B += pores(T[1:4], us=(0.52, 0.70), v=0.55, r=0.055, long=2.0)
    B += T[0].studs((-0.80, -0.62, 0.62, 0.80), 0.90, 0.34, 0.07, segs=6)
    for s in T[1:]:
        B += s.studs((-0.88, 0.88), 0.86, 0.26, 0.055, segs=5)
    for v, k in ((0.92, 1.0),):                  # thorns down the keel of the pronotum
        p, n = T[0].at(0, v)
        B.append(blade([p - n * 0.06, p + n * 0.20 * k + V((0, 0.08, 0)), p + n * 0.40 * k + V((0, 0.36 * k, 0))], 0.10 * k, 0.045, up=(0, -1, 0.3), samples=3))
    for hip, knee, _, rad in LEGS:
        B += hip_sockets(hip, knee, rad * 0.98, segs=14)
    B += organ()

    # ================================================================ processional skirts
    S = []
    # mantle: short panels high on the flanks, in the gaps between the legs
    for y, x, z in ((-0.86, 1.30, 3.62), (-0.42, 1.34, 3.62), (0.70, 1.33, 3.58), (1.10, 1.26, 3.52), (2.10, 0.86, 3.30), (-2.02, 1.02, 3.55)):
        S.append(hang((x, y, z), (1, 0.12 * y, 0.35), 0.27, 0.62, flare=0.42, point=0.5, rim_w=0.075).build())
    # middle tier, larger, showing under the mantle and behind the hips
    for k in range(7):
        y = -1.95 + 0.64 * k
        x = 1.12 - 0.045 * abs(y) ** 1.9
        S.append(hang((x, y, 2.98), (1, 0.16 * y, 0.1), 0.38, 0.85, flare=0.46, point=0.42, rim_w=0.085, steps=1, nu=8).build())
    # long lower tier
    for k in range(6):
        y = -1.62 + 0.64 * k
        x = 0.98 - 0.045 * abs(y) ** 1.9
        S.append(hang((x, y, 2.62), (1, 0.18 * y, 0.05), 0.37, 1.18, flare=0.34, point=0.48, mat='chitin_mid', rim_w=0.08, steps=2, band='chitin_dark', nu=8).build())
    B += both(S)
    # tabard under the throat and its two side panels
    for x, L, y in ((0, 1.35, -1.98), (0.50, 1.0, -1.88)):
        q = hang((x, y, 2.92), (0.35 * (x > 0), -1, 0.12), 0.34, L, flare=0.25, point=0.4, rim_w=0.09, steps=2, nu=8).build()
        B += both(q) if x else [q]
    B.append(organ_pipe((0, -2.22, 2.62), (0, -1, -0.15), 0.12, 0.18, tip=0.5, sink=0.6))      # pectoral crystal
    B.append(torus(0.17, 0.035, segs=12, ring_segs=6, loc=(0, -2.24, 2.62), axis=(0, -1, -0.15), mat='chitin_light'))

    # ================================================================ reliquaries (three stolen cores) and censer yokes
    ANCH = [(0, -0.92, 4.98), (0.98, -1.28, 4.72), (-0.98, -1.28, 4.72)]
    B += reliquary(ANCH[0], a0=45)
    B += both(reliquary(ANCH[1], a0=20))
    yoke = [(0.72, -1.92, 3.95), (1.20, -2.42, 4.52), (1.72, -2.98, 4.50), (1.86, -3.22, 4.18)]
    B += both([horn(yoke, 0.12, rings=4, segs=8, root=0.18, samples=5)])
    body = part('body', B, parent=r, origin=(0, 0, 3.3))

    hook = V(smooth_path(yoke, 5)[-3])
    for s, m in (('L', 1), ('R', -1)):
        C = join(censer(hook))
        if m < 0:
            C = xform(C, loc=(-2 * hook.x, 0, 0))
        part(f'anim_censer_{s}', C, parent=body, origin=(m * hook.x, hook.y, hook.z), props={'motion': 'hinge', 'axis': 'X', 'angle': 14})

    # ================================================================ head
    skull = [(-4.55, 2.62, 0.14, 0.10, 0.08), (-4.25, 2.70, 0.30, 0.20, 0.16), (-3.75, 2.86, 0.46, 0.33, 0.26), (-3.10, 3.08, 0.55, 0.42, 0.38), (-2.55, 3.30, 0.48, 0.42, 0.42),
             (-2.05, 3.42, 0.30, 0.32, 0.32)]
    H = [hull(skull, 16, 3, mat='chitin_mid')]
    mask = Shell((0, -4.78, 2.60), (0, -3.30, 3.06), (0.13, 0.09), (0.60, 0.46), arc=96, t=0.075, lift=0.10, keel=0.10, keel_w=0.13, teeth=7, tooth=0.26, sweep=0.0, rim='chitin_dark', rim_w=0.075,
                 mat='chitin_light', ribs=0.05, steps=2, nu=18, nv=5, square=2.05, band='chitin_light')
    ruff = Shell((0, -3.55, 3.00), (0, -2.45, 3.58), (0.56, 0.46), (1.18, 0.98), arc=108, t=0.075, lift=0.14, keel=0.10, keel_w=0.10, teeth=11, tooth=0.30, sweep=0.08, rim_w=0.12, ribs=0.10,
                 steps=2, band='chitin_mid', nu=22, nv=4)
    ruff2 = Shell((0, -3.05, 3.12), (0, -2.10, 3.62), (0.60, 0.50), (1.42, 1.02), arc=116, t=0.07, lift=0.10, teeth=8, tooth=0.40, sweep=0.08, rim_w=0.12, ribs=0.10, steps=1, band='chitin_dark',
                  mat='chitin_mid', nu=20, nv=3)
    H += [mask.build(), ruff.build(), ruff2.build()]
    H += pores([ruff], us=(0.22, 0.44, 0.66), v=0.66, r=0.05, long=2.2)
    H += eye_cluster([(*mask.at(0.46, 0.56), 0.095), (*mask.at(0.60, 0.40), 0.070), (*mask.at(0.40, 0.34), 0.055), (*mask.at(0.62, 0.24), 0.045), (*mask.at(0.36, 0.18), 0.036)],
                     socket='chitin_dark', segs=12)
    # crown: seven tall horns on the brow with crystals between them
    for k in range(4):
        a = 24.0 * k
        d = V((math.sin(math.radians(a)), -0.05, math.cos(math.radians(a))))
        p, _ = ruff.at(0.225 * k, 0.26)
        L = 2.35 - 0.36 * k
        h = horn([p - d * 0.10, p + d * L * 0.45 + V((0.10 * k, -0.16, 0)), p + d * L + V((0.03 * k, 0.12, 0.10 * k))], 0.155 - 0.018 * k, rings=4, segs=8, root=0.16, samples=4)
        H += both(h) if k else [h]
        if k < 3:
            p, _ = ruff.at(0.225 * k + 0.112, 0.34)
            e = V((math.sin(math.radians(a + 12)), 0.02, math.cos(math.radians(a + 12))))
            H += both(organ_pipe(p, e, 0.105, 1.35 - 0.20 * k, spin=30, bevel=0.008, tip=0.25))
    # cheek blades and barbels
    for z, L in ((2.72, 0.72), (2.92, 0.95)):
        H += both(blade([(0.42, -3.62, z), (0.42 + L * 0.55, -3.55, z - 0.10), (0.42 + L, -3.12, z - 0.02)], 0.10, 0.05, samples=3))
    H += both([tendril([(0.16, -4.45, 2.52), (0.26, -4.72, 2.20), (0.20, -4.82, 1.78), (0.30, -4.74, 1.45)], 0.045, 0.008, segs=6, samples=4),
               tendril([(0.30, -4.10, 2.50), (0.46, -4.25, 2.12), (0.42, -4.22, 1.72)], 0.04, 0.008, segs=6, samples=4)])
    # throat: the voice
    H.append(organ_pipe((0, -3.55, 2.62), (0, -1, -0.22), 0.17, 0.62, mat='crystal_core', tip=0.5))
    head = part('head', H, parent=body, origin=NECK)
    mandible_pair(head, (0.40, -3.78, 2.58), [(0.92, -4.15, 2.50), (1.04, -4.85, 2.42), (0.34, -5.48, 2.34)], 0.19, 0.085, teeth=1, angle=24, samples=6)
    mandible_pair(head, (0.22, -4.08, 2.44), [(0.48, -4.40, 2.34), (0.44, -4.78, 2.26), (0.12, -5.02, 2.22)], 0.095, 0.05, teeth=1, angle=30, name='jaw_in', samples=4)
    lower_jaw(head, (0, -3.30, 2.58), 1.30, 0.62, 0.22, teeth=6, angle=24, name='jaw_lower')

    # ================================================================ legs: flying buttresses
    for i, (hip, knee, tip, rad) in enumerate(LEGS, start=1):
        h, k = V(hip), V(knee)
        f = k - h
        out = V((f.x, f.y, 0)).normalized()
        A = []
        for t, L in ((0.34, 0.62), (0.62, 0.78)):                          # pinnacles on the femur
            q = h + f * t + V((0, 0, rad * 1.15))
            A.append(blade([q - V((0, 0, 0.12)), q + V((0, 0, L * 0.5)) + out * 0.02, q + V((0, 0, L)) + out * 0.20], 0.095, 0.05, up=tuple(-out), samples=3))
        # a crystal pair on the shin
        s = V(tip) - k
        q = k + s * 0.17 + out * rad * 1.0
        E = [organ_pipe(q + V((0, 0, -0.2 * j)), out + V((0, 0, 1.3 - 0.2 * j)), 0.075 - 0.012 * j, 0.62 - 0.14 * j, spin=30, bevel=0.007) for j in range(2)]
        leg_pair(body, i, hip, knee, tip, r=rad, r_knee=rad * 0.76, r_foot=0.09, claw=0.22, spurs=4, spur_len=0.50, kneecap=1.35, toes=2, segs=12, nu=12, detail=2, extra_a=A, extra_b=E)

    # ================================================================ the train
    X = {}
    for k in range(3):
        a, b = V(TAIL[k]), V(TAIL[k + 1])
        w = (0.62, 0.50, 0.36)[k]
        d = (b - a).normalized()
        P = []
        for j, (t, z) in enumerate(((0.15, -0.05), (0.6, -0.08))):         # side skirts continue on the train
            c = a.lerp(b, t)
            P += both(hang((w * 0.95, c.y, c.z + z), (1, 0.45, 0.25), 0.26 - 0.04 * k, 0.60 - 0.08 * k, flare=0.40, point=0.55, rim_w=0.065).build())
        h = (0.46, 0.37, 0.25)[k]                                          # toothed cope over the front half of each segment
        P.append(Shell(a.lerp(b, -0.10), a.lerp(b, 0.42), (w * 1.12, h * 1.12), (w * 1.22, h * 1.26), arc=112, t=0.05, lift=0.05, teeth=5, tooth=0.17, sweep=0.05, rim_w=0.075, ribs=0.03,
                       keel=0.05, keel_w=0.12, steps=2, band='chitin_mid', nu=14, nv=3).build())
        p = a.lerp(b, 0.45) + V((0, 0, w * 0.72))
        P.append(organ_pipe(p, V((0, 0.75, 1)), 0.11 - 0.02 * k, 0.95 - 0.2 * k, spin=30, bevel=0.009))
        P += both(organ_pipe(p + V((0.17 - 0.03 * k, -0.05, -0.05)), V((0.35, 0.8, 1)), 0.08 - 0.015 * k, 0.65 - 0.14 * k, spin=30, bevel=0.007))
        P.append(cone(0.34 - 0.06 * k, 0.22 - 0.04 * k, 0.22, segs=10, loc=tuple(p), axis=(0, 0.6, 1), mat='chitin_mid', smooth=60))
        X[k] = P
    e, d = V(TAIL[3]), (V(TAIL[3]) - V(TAIL[2])).normalized()
    X[2] += both(blade([e - d * 0.2 + V((0.08, 0, 0)), e + d * 0.35 + V((0.34, 0, 0)), e + d * 0.95 + V((0.28, 0, 0.02))], 0.10, 0.05, up=(1, 0, 0), samples=3))
    X[2].append(blade([e - d * 0.2, e + d * 0.5 + V((0, 0, 0.12)), e + d * 1.05 + V((0, 0, 0.40))], 0.12, 0.06, samples=3))
    tail_chain(body, TAIL, [(0.66, 0.50), (0.56, 0.42), (0.42, 0.32), (0.22, 0.18)], extra=X, nu=14, nv=3, spines=2, keel=0.2)

    for k, a in enumerate(ANCH):
        empty('core_anchor' + ('' if not k else f'.{k:03d}'), a, parent=body)
    empty('hit_center', (0, -0.1, 3.5), parent=body)
    empty('fx_main', tuple(FAN + V((0, -0.85, 0)) + fan_dir(0, 0.10) * 1.72), parent=body)
    return rescale(r, 0.92)              # 10 m from jaws to train, 8.3 m to the top of the facade


if __name__ == '__main__':
    reset_scene(seed=21)
    finish_enemy(build(), 'boss', focus=(0, -3.6, 3.2), zoom=2.6)
