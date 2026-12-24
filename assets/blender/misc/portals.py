"""Chorus rift gates  ->  public/models/portal_entrance.glb, portal_exit.glb      (6 m wide, 5 m tall, faces -Y)

    .tools/blender/blender -b --python assets/blender/misc/portals.py [-- --only entrance]

Entrance: two armoured horns close overhead in a crowned mask whose fangs hang into the rift - a mouth that lets things in.
Exit: an open lyre.  The horns flare apart and backwards, wings of crystal blades stream away from the rift, and strings of
sinew hold one resonator shard in the gap.

    portal_*
    |- arch             chitin, bone, flesh
    |- glow_crystals    material crystal
    |- glow_veins       material crystal_core
    `- fx_main          rift centre, fx_foot_L / fx_foot_R at the roots
The engine hangs its own rift membrane at fx_main, so the opening (about 4.4 x 4.3 m) stays clear.
"""
import math
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *  # noqa: E402,F401,F403

C = Vector((0.0, 0.0, 2.35))


class Horn:
    """Curved horn: smooth 3D path + radius function, with a frame (tangent, outward from the rift, side)."""

    def __init__(self, pts, radii):
        self.P = [Vector((p[0] * .91, p[1], p[2])) for p in smooth_path(pts, 14)]
        s = [0.0]
        for a, b in zip(self.P, self.P[1:]):
            s.append(s[-1] + (b - a).length)
        self.s, self.L, self.radii = s, s[-1], radii

    def pos(self, t):
        d = min(max(t, 0), 1) * self.L
        i = 0
        while i < len(self.s) - 2 and self.s[i + 1] < d:
            i += 1
        return self.P[i].lerp(self.P[i + 1], (d - self.s[i]) / (self.s[i + 1] - self.s[i]))

    def r(self, t):
        x = min(max(t, 0), 1) * (len(self.radii) - 1)
        i = min(int(x), len(self.radii) - 2)
        k = x - i
        k = k * k * (3 - 2 * k)
        return self.radii[i] * (1 - k) + self.radii[i + 1] * k

    def frame(self, t):
        T = (self.pos(t + .015) - self.pos(t - .015)).normalized()
        O = self.pos(t) - C
        O = (O - T * O.dot(T)).normalized()
        return T, O, T.cross(O).normalized()

    def at(self, t, ang=0.0, k=1.0):
        """Point at ``k`` radii from the axis, ``ang`` degrees from outward (180 = facing the rift); and its direction."""
        T, O, S = self.frame(t)
        a = math.radians(ang)
        d = O * math.cos(a) + S * math.sin(a)
        return self.pos(t) + d * self.r(t) * k, d

    def body(self, rib=.09, ribs=26, n=64, segs=16, **kw):
        rings = []
        for i in range(n + 1):
            t = i / n
            T, O, S = self.frame(t)
            r = self.r(t) * (1 + rib * (abs(math.sin(math.pi * ribs * t)) - .5)) * .92
            ring = []
            for k in range(segs):
                a = 2 * math.pi * k / segs
                pinch = 1 - .16 * max(0, -math.cos(a)) ** 3        # flattened face towards the rift
                ring.append(self.pos(t) + (O * math.cos(a) * pinch + S * math.sin(a) * .95) * r)
            rings.append(ring)
        kw.setdefault('smooth', 180)
        return loft(rings, **kw)

    def carapace(self, t0, t1, span=112, lift=.10, flare=.22, ridge=.22, thick=.035, tip=.18, nu=16, nv=6, rev=False, seed=0, **kw):
        """Overlapping armour collar wrapping the outside of the horn between t0 and t1.  Its free edge flares and runs to
        a point over the dorsal ridge (towards the horn's tip, or its root with ``rev``)."""
        rnd = random.Random(seed)
        jag = [rnd.uniform(-.018, .018) for _ in range(nu + 1)]
        V_, F = [], []
        for j in range(nv + 1):
            v = j / nv
            for i in range(nu + 1):
                u = -1 + 2 * i / nu
                reach = 1 + tip * (1 - abs(u)) ** 1.4 * 2.2 + .035 * math.cos(u * math.pi * 4) + jag[i]
                w = (v if j < nv else v + .02) * reach - (-.075 if j == nv - 1 else 0)
                t = t1 - (t1 - t0) * w if rev else t0 + (t1 - t0) * w
                T, O, S = self.frame(t)
                a = math.radians(span * u * (1 - .18 * v * v))
                rr = self.r(t0 + (t1 - t0) * (1 - v if rev else v)) * (1 + lift + flare * v ** 2.2 + ridge * max(0, 1 - abs(u) * 3.2) ** 1.3 * (.5 + .5 * v))
                V_.append(self.pos(t) + (O * math.cos(a) + S * math.sin(a)) * rr)
        m = nu + 1
        for j in range(nv):
            for i in range(nu):
                a = j * m + i
                F.append((a, a + 1, a + m + 1, a + m))
        o = mesh_object('collar', [tuple(p) for p in V_], F)
        o.data.calc_loop_triangles()
        for nm in (kw.get('mat', 'chitin_dark'), 'chitin_light'):
            o.data.materials.append(mat(nm))
        for i, p in enumerate(o.data.polygons):
            p.material_index = 1 if i // nu == nv - 1 else 0
        out = sum((p.normal.dot(p.center - self.pos((t0 + t1) / 2)) for p in o.data.polygons))
        if out < 0:
            o.data.flip_normals()
        solidify(o, thick, offset=-1.0)
        shade(o, 48)
        return o


def shard(p, d, r, h, seed, mat='crystal', **kw):
    kw.setdefault('tip', .38)
    return crystal(r, h, seed=seed, axis=tuple(d), loc=tuple(Vector(p) - Vector(d).normalized() * r * .5), spin=seed * 37, mat=mat, bevel=min(.012, r * .1), **kw)


def armour(H, n, t0, t1, rnd, rev=False, spikes=(.20, .42), mats=('chitin_dark',), spike_bend=35):
    """Run of collars, each with a bone spike growing out of its ridge."""
    S = []
    step = (t1 - t0) / n
    for k in range(n):
        a = t0 + step * k
        S.append(H.carapace(a, a + step * 1.12, rev=rev, seed=rnd.randrange(999), mat=mats[k % len(mats)]))
        tm = a + step * (.35 if rev else .80)
        T, O, _ = H.frame(tm)
        d = (O + T * (-.55 if rev else .55)).normalized()
        L = spikes[0] + (spikes[1] - spikes[0]) * math.sin(math.pi * (k + .7) / n)
        S.append(spike(L * 1.25, H.r(tm) * .24, bend=0, flat=.7, power=.9, segs=8, rings=5, loc=tuple(H.at(tm, 0, 1.08)[0]), axis=tuple(d), mat='chitin_light'))
        for s in (-1, 1) if k % 2 and not rev else ():              # bone lappets on every other flank
            q, dd = H.at(a + step * .55, s * 66, 1.12)
            S.append(spike(H.r(a) * 1.35, H.r(a) * .19, flat=.5, power=.8, segs=6, rings=4, loc=tuple(q), axis=tuple((T * (-1 if rev else 1) + dd * .38).normalized()), mat='chitin_light'))
    return S


def veins(H, t0, t1, n, rnd, teeth=True):
    """The rift-facing side: bed of flesh, glowing nerve line, crystal teeth reaching for the rift."""
    S = []
    S.append(tendril([tuple(H.at(t0 + (t1 - t0) * i / 10, 180, .74)[0]) for i in range(11)], r=H.r(t0) * .34, tip=H.r(t1) * .2, segs=8, samples=4, mat='flesh'))
    for s in (-1, 1):
        S.append(tendril([tuple(H.at(t0 + (t1 - t0) * i / 10, 180 + s * (24 + 5 * math.sin(i * 1.9)), .86)[0]) for i in range(11)], r=.042, tip=.02, segs=6, samples=4, mat='crystal_core'))
        S.append(tendril([tuple(H.at(t0 + (t1 - t0) * i / 10, 180 + s * (48 + 7 * math.sin(i * 1.3 + 1)), .90)[0]) for i in range(11)], r=.075, tip=.03, segs=6, samples=4, mat='flesh'))
    if teeth:
        for k in range(n):
            t = t0 + (t1 - t0) * (k + .5) / n
            T, _, _ = H.frame(t)
            q, d = H.at(t, 180 + rnd.uniform(-14, 14), .78)
            L = .20 + .22 * math.sin(math.pi * (k + .5) / n) + rnd.uniform(-.03, .05)
            S.append(shard(q, (d + T * rnd.uniform(-.25, .25)).normalized(), .055 + L * .09, L, 40 + k, mat='crystal' if k % 3 else 'crystal_core', sides=5))
    return S


def roots(foot, side, rnd, n=10, r=.25, reach=1.15, sill=2.0):
    """Grip on the deck: swollen foot, clawed roots, glowing blisters."""
    fx, fy = foot
    S = [blob([(fx + side * .08, fy, .22, .78, (1.05, 1.15, .62)), (fx - side * .25, fy - .48, .15, .46), (fx - side * .1, fy + .52, .15, .48), (fx + side * .10, fy, .62, .66), (fx + side * .42, fy - .1, .2, .44)],
              resolution=.075, tris=1100, mat='chitin_mid')]
    for k in range(n):
        a = 2 * math.pi * k / n + rnd.uniform(-.2, .2)
        L = rnd.uniform(.75, 1.15) * reach
        c, s = math.cos(a), math.sin(a)
        xmax = 3.3
        ex = min(max(fx + c * L, -xmax), xmax)
        pts = [(fx + c * .34, fy + s * .34, .46), (fx + (ex - fx) * .5, fy + s * L * .5, .24), (fx + (ex - fx) * .8, fy + s * L * .82, .075), (ex, fy + s * L, .012)]
        S.append(tendril(pts, r=r * rnd.uniform(.75, 1.05), tip=.012, segs=8, samples=5, mat='chitin_dark' if k % 3 else 'chitin_mid'))
        q = Vector(pts[1]) + Vector((0, 0, .14))
        S.append(spike(.24, .05, flat=.7, segs=6, rings=3, loc=tuple(q), axis=(c * .8, s * .8, .8), mat='chitin_light'))
    for k in range(2):                                  # low sill roots that carry the glow under the rift
        y = fy + (-.22 if k == 0 else .24)
        pts = [(fx - side * .3, y, .16), (fx - side * (.45 * sill), y * 1.5, .055), (fx - side * (.9 * sill), y * .4, .035), (fx - side * (1.25 * sill), y * .9, .012)]
        S.append(tendril(pts, r=.17, tip=.03, segs=8, samples=5, mat='chitin_dark'))
        S.append(tendril([(p[0], p[1] - .015 * (1 if k else -1), p[2] + .115 - .085 * i / 3) for i, p in enumerate(pts)], r=.045, tip=.02, segs=6, samples=5, mat='crystal_core'))
    for k in range(5):
        a = rnd.uniform(0, 6.28)
        S.append(sphere(rnd.uniform(.045, .085), 10, 7, loc=(fx + math.cos(a) * .52, fy + math.sin(a) * .56, rnd.uniform(.3, .46)), mat='crystal_core' if k % 2 else 'flesh'))
    return S


def feet_crystals(foot, side, rnd, big=1.0, back=1.0, seed=0):
    fx, fy = foot
    S = []
    for (dx, dy, h, lx, ly, sd) in ((.22, -.62, 1.15, .30, -.35, 1), (-.28, -.66, .62, -.25, -.6, 2), (.05, .66, 1.45 * back, .28, .42, 3), (-.25, .72, .7, -.3, .5, 4), (.36, .1, .9, .75, .1, 5)):
        r = .10 + h * .085
        S.append(shard((min(max(fx + side * dx, -3.1), 3.1), fy + dy, .05), Vector((side * lx, ly, 1)).normalized(), r * big, h * big, seed + sd))
        S.append(shard((fx + side * dx * .8, fy + dy * .82, .1), Vector((side * lx * 1.7, ly * 1.7, 1)).normalized(), r * .45 * big, h * .5 * big, seed + sd + 20, mat='crystal_core', sides=5))
    return S


def entrance():
    rnd = random.Random(5)
    S = []
    for side in (1, -1):
        H = Horn([(side * 2.72, .05, 0.0), (side * 2.80, .02, 1.1), (side * 2.76, 0, 2.3), (side * 2.36, -.04, 3.45), (side * 1.52, -.12, 4.30), (side * .30, -.20, 4.72)], [.56, .43, .42, .39, .34, .30])
        S.append(H.body(mat='chitin_mid'))
        S += armour(H, 8, .10, .90, rnd, spikes=(.26, .55))
        S += veins(H, .10, .86, 11, rnd)
        S += roots((side * 2.44, .05), side, rnd)
        S += feet_crystals((side * 2.42, .05), side, rnd, seed=60 if side > 0 else 90)
        for k, t in enumerate((.46, .58, .69)):         # shoulder crystals breaking out between the plates
            for s in (-1, 1):
                q, d = H.at(t, s * 38, .95)
                T, O, _ = H.frame(t)
                S.append(shard(q, (O * .9 + d * .5 + T * .35).normalized(), .105 - .012 * k, .62 + .14 * k, 120 + k * 3 + s))
    # keystone mask: brow plates, eyes, fangs, crown
    z, y = 4.72, -.26
    S.append(blob([(0, y, z, .56, (1.25, .95, .85)), (0, y - .30, z - .16, .36), (.42, y + .02, z - .02, .38), (-.42, y + .02, z - .02, .38), (0, y + .30, z + .10, .42)], resolution=.065, tris=1300, mat='chitin_mid'))
    S.append(shell_plate(1.05, .80, .30, .04, taper=.55, ridge=.13, loc=(0, y - .10, z + .26), rot=(24, 0, 0), mat='chitin_dark'))
    S.append(shell_plate(.70, .62, .22, .04, taper=.6, ridge=.10, loc=(0, y - .42, z + .06), rot=(48, 0, 0), mat='chitin_dark'))
    for s in (-1, 1):
        S.append(shell_plate(.80, .50, .20, .035, taper=.5, ridge=.08, loc=(s * .52, y - .12, z + .18), rot=(24, s * 34, s * 10), mat='chitin_dark'))
        S.append(claw(1.05, .115, bend=48, flat=.65, loc=(s * .34, y - .36, z - .22), rot=(180 - 18, 0, s * -28), mat='chitin_light'))      # fangs
        S.append(claw(.62, .075, bend=52, flat=.65, loc=(s * .66, y - .18, z - .26), rot=(180 - 10, 0, s * -48), mat='chitin_light'))
        for k, (ex, ez) in enumerate(((.17, -.02), (.30, .05), (.40, .15))):
            S.append(sphere(.066 - .012 * k, 12, 8, loc=(s * ex, y - .685 + .10 * k, z + ez - .03), mat='crystal_core'))
        S.append(spike(.95, .10, bend=30, flat=.7, loc=(s * .62, y + .10, z + .24), rot=(-20, s * 48, 0), mat='chitin_light'))
    S.append(shard((0, y - .52, z - .28), Vector((0, -.12, -1)), .13, .62, 201, mat='crystal_core'))
    for k, (x, h, lean, yy) in enumerate(((0, 1.55, 0, .02), (.27, 1.15, 17, .06), (-.27, 1.22, -17, .06), (.52, .82, 34, .02), (-.52, .78, -34, .02), (.14, .8, 9, -.24), (-.15, .72, -9, -.24), (.12, .95, 6, .34), (-.14, .85, -8, .34))):
        a = math.radians(lean)
        S.append(shard((x, y + yy, z + .28), Vector((math.sin(a), -.16 if yy < .3 else .30, math.cos(a))).normalized(), .085 + .06 * h, h, 210 + k, mat='crystal_core' if k in (5, 6) else 'crystal'))
    return S


def exit_():
    rnd = random.Random(8)
    S = []
    for side, k_ in ((1, 1.0), (-1, .86)):
        H = Horn([(side * 2.35, -.05, 0.0), (side * 2.78, -.05, .95), (side * 2.80, .02, 2.15), (side * 2.42, .16, 3.15 * (k_ * .5 + .5)), (side * 2.30, .42, 4.05 * k_), (side * 2.72, .85, 4.95 * k_)], [.54, .46, .40, .31, .20, .05])
        S.append(H.body(mat='chitin_mid', ribs=28))
        S += armour(H, 7, .08, .74, rnd, rev=True, spikes=(.14, .26))
        S += veins(H, .08, .80, 9, rnd)
        S += roots((side * 2.22, -.02), side, rnd)
        S += feet_crystals((side * 2.26, 0), side, rnd, back=1.25, seed=300 if side > 0 else 340)
        # wing: long blades streaming out, up and away (+Y) from the back of the horn
        n = 8
        for k in range(n):
            t = .16 + .66 * k / (n - 1)
            u = k / (n - 1)
            q, _ = H.at(t, 0, .55)
            q = q + Vector((0, .16 + .05 * k, 0))
            el = math.radians(12 + 66 * u)
            d = Vector((side * math.cos(el) * .48, .66 + .12 * (1 - u), math.sin(el) * 1.05)).normalized()
            h = (.95 + 1.35 * math.sin(math.pi * (.18 + .66 * u))) * (1 if side > 0 else .85)
            S.append(crystal(.075 + .055 * h, h, sides=6, tip=.55, taper=.92, seed=400 + k + 20 * (side < 0), axis=tuple(d), loc=tuple(q), mat='crystal', bevel=.01))
            S.append(crystal(.04 + .02 * h, h * .55, sides=5, tip=.5, seed=440 + k, axis=tuple((d + Vector((side * .22, -.18, .05))).normalized()), loc=tuple(q + Vector((0, -.12, .03))), mat='crystal_core' if k % 2 else 'crystal'))
            if k % 2 == 0:                              # chitin sheath round the blade roots
                S.append(spike(.55, .13, flat=.8, power=.7, segs=8, rings=5, loc=tuple(q - d * .06 + Vector((side * .05, 0, -.10))), axis=tuple(d), mat='chitin_dark'))
        self_tip = H.pos(1)
        S.append(shard(self_tip - Vector((0, 0, .12)), Vector((side * .45, .45, 1)).normalized(), .085, .75, 470 + side))
        S.append(claw(.8, .085, bend=55, flat=.6, loc=tuple(H.at(.80, 180, .5)[0]), axis=(-side * .8, -.1, .62), mat='chitin_light'))
        if side > 0:
            R_ = H
        else:
            L_ = H
    # strings of the lyre and the resonator they carry
    m = Vector((.02, .34, 4.02))
    for t, dz, r in ((.72, .24, .05), (.80, .12, .038), (.63, -.22, .045)):
        for H, side in ((R_, 1), (L_, -1)):
            p0 = H.at(t, 180, .6)[0]
            p1 = m + Vector((side * .13, 0, dz))
            mid = p0.lerp(p1, .5) - Vector((0, 0, .16))
            S.append(tendril([tuple(p0), tuple(p0.lerp(mid, .5) - Vector((0, 0, .04))), tuple(mid), tuple(mid.lerp(p1, .55) - Vector((0, 0, .03))), tuple(p1)], r=r * 1.5, tip=r * .7, segs=7, samples=5, mat='flesh' if dz > .2 or dz < 0 else 'crystal_core'))
    S.append(crystal(.21, .98, sides=6, tip=.6, taper=1.0, seed=501, loc=(m.x, m.y, m.z + .06), mat='crystal', bevel=.012))
    S.append(crystal(.21, .72, sides=6, tip=.7, taper=1.0, seed=501, loc=(m.x, m.y, m.z + .10), rot=(180, 0, 0), mat='crystal', bevel=.012))
    S.append(torus(.225, .05, 18, 7, loc=(m.x, m.y, m.z + .08), mat='chitin_dark'))
    for k in range(5):
        a = 72 * k + 20
        S.append(claw(.42, .05, bend=60, flat=.6, loc=(m.x + .22 * math.cos(math.radians(a)), m.y + .22 * math.sin(math.radians(a)), m.z + .06), rot=(0, 0, a + 90), mat='chitin_light'))
    return S


if __name__ == '__main__':
    for name, build in (('portal_entrance', entrance), ('portal_exit', exit_)):
        if not wants(name):
            continue
        reset_scene(seed=3)
        r = root(name)
        o = join(build())
        flat = [v for v in o.data.vertices if v.co.z < 0]      # roots and crystals are cut off at the deck
        for v in flat:
            v.co.z = 0.0
        clean(o, 1e-5)
        c = extract_material(o, 'crystal')
        g = extract_material(o, 'crystal_core')
        part('arch', o, parent=r)
        part('glow_crystals', c, parent=r)
        part('glow_veins', g, parent=r)
        empty('fx_main', tuple(C), parent=r)
        empty('fx_foot_L', (2.5, 0, .3), parent=r)
        empty('fx_foot_R', (-2.5, 0, .3), parent=r)
        det = dict(focus=(0, -.4, 4.5), zoom=2.4) if 'ent' in name else dict(focus=(2.4, .2, 2.9), zoom=2.2)
        finish(r, name, kind='misc', views=('hero', 'front', 'top', 'detail'), **det)
