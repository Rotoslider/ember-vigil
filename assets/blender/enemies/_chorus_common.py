"""Shared creature kit for the Chorus - every ``enemies/<id>.py`` builds on this.

    import os, sys
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
    from lib import *
    from enemies._chorus_common import *

Exemplars: ``thrall.py`` (medium, 4 legs) and ``skitter.py`` (small, 6 legs).

    .tools/blender/blender -b --python assets/blender/enemies/_chorus_common.py -- --out /tmp/x   # parts sampler sheet

Chorus creature playbook
========================
**Conventions.** Metres, degrees, world space, faces -Y, its LEFT side is +X.  Build only the +X side and let the
``*_pair`` helpers mirror it.  Model at the final position; ``part()`` cuts it into rig nodes.

**Order of work.**
1. Joints first: write down hip / knee / tip, neck, jaw hinge and tail joints as numbers.  They *are* the silhouette
   from above.  Knees well above the hips and feet outside the knees read as "arthropod"; feet under the body read as "dog".
2. ``hull`` for the soft inner body (chitin_mid / flesh), 3-5 cm smaller than the armour.
3. ``Shell`` plates over it (chitin_dark, bone rim).  The rim is always the *rear* edge: order the plates head to tail so
   every rear edge rides over the front of the next plate.  Dark gap + pale rim = the segment reads from 60 m.
4. One hero feature per kind (frill, dome, sac, ram...) and the organ-pipe crystals.  Then eyes, mandibles, spurs.
5. ``finish_enemy``: rig check + validate + bake + export + contact sheet.

**Value recipe** (seen from above): ~65 % chitin_dark, 15 % chitin_mid / flesh in the gaps, 12 % chitin_light on rims,
claws and horns, 8 % crystal.  Bone goes on *edges and points*, never on big faces - except one deliberate face feature.
Black armour disappears on dark ground: rims, bone claws and crystals carry the shape, so keep them on the outline.

**Crystals** are the faction signature and the health / charge indicator: rows of upright hexagonal pipes with stepped
heights (``pipe_row``), growing out of a collar, tallest at the rear, leaning out and back.  Leave a cradle for the stolen
core (0.8 m sphere, scaled down by the engine for small carriers) at ``core_anchor``.  ``pores`` adds small glowing
spiracles along the flanks, which stay visible at any zoom.

**Triangle prices** (rough): Shell nu=12 nv=4 -> 260-330, leg (a+b) 1400 at detail=1 and 700 at
detail=0 with segs=6 nu=6, pipe 60 (150 bevelled), eye with socket 90-110, blade 60-120.  Small enemies: detail=0, nu 8-10, nv 2,
no bevels, mandible samples=3 - eyes, hip sockets and crystals add up faster than you expect.
Two-tone plates (``steps=1, band='chitin_mid'``) and low ``ribs`` cost almost nothing and give a plate its finished look.
Instancing draws every (part, material) pair once per kind: keep legs at 2-3 materials, jaws at 1-2, body at up to 6.

**Rig contract** (engine IK, checked by ``check_rig``): ``leg_<L|R><i>_a`` pivots at the hip, ``_b`` at the knee, ``_tip``
is an empty at z = 0.  Each segment runs straight along pivot -> child pivot.  The neutral pose must be neither stretched
nor folded: hip-to-tip distance 45-93 % of upper + lower length.  Joint balls belong to the *parent* side so rotation never
opens a gap.  Hinge signs: with facing -Y, a jaw on axis X opens downwards for a positive angle; on axis Z the left jaw opens for
positive, the right one for negative angles.  Wings: axis Y, a positive angle lowers the left wing, so the right
wing carries the negative angle.
"""
import math
import os
import re
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from mathutils import Vector  # noqa: E402

from lib import *  # noqa: E402,F401,F403
from lib import cli_args, log  # noqa: E402

__all__ = ['Shell', 'shell_run', 'hull', 'limb_loft', 'blade', 'spur', 'horn', 'leg_pair', 'hip_sockets', 'pipe_row',
           'organ_pipe', 'pores', 'eye_cluster', 'mandible_pair', 'lower_jaw', 'tail_chain', 'wing_pair', 'both', 'flip',
           'rescale', 'check_rig', 'finish_enemy']


# --------------------------------------------------------------------------------------------
# mesh plumbing
# --------------------------------------------------------------------------------------------

def _build(name, verts, faces, mats, smooth):
    """Mesh object from verts, faces and one palette material name per face."""
    o = mesh_object(name, verts, faces)
    order = []
    for m in mats:
        if m not in order:
            order.append(m)
    for m in order:
        o.data.materials.append(mat(m))
    for p, m in zip(o.data.polygons, mats):
        p.material_index = order.index(m)
    clean(o, 1e-5, recalc=True)
    return shade(o, smooth)


def _tube(rings, mats, name, smooth=180.0, tip=None, tail=None):
    """Skin closed rings of points; ``mats[i]`` colours the band between ring i and i+1.  ``tail`` / ``tip`` =
    optional apex points that close the first / last ring with a fan (otherwise an n-gon cap)."""
    n = len(rings[0])
    verts = [p for r in rings for p in r]
    faces, fm = [], []
    for i in range(len(rings) - 1):
        for k in range(n):
            a, b = i * n + k, i * n + (k + 1) % n
            faces.append((a, b, b + n, a + n))
            fm.append(mats[min(i, len(mats) - 1)])
    last = (len(rings) - 1) * n
    if tip is not None:
        verts.append(tip)
        for k in range(n):
            faces.append((last + k, last + (k + 1) % n, len(verts) - 1))
            fm.append(mats[-1])
    else:
        faces.append(tuple(range(last, last + n)))
        fm.append(mats[-1])
    if tail is not None:
        verts.append(tail)
        for k in range(n):
            faces.append(((k + 1) % n, k, len(verts) - 1))
            fm.append(mats[0])
    else:
        faces.append(tuple(range(n))[::-1])
        fm.append(mats[0])
    return _build(name, verts, faces, fm, smooth)


def _frame(d, up):
    """(side, up) unit vectors perpendicular to the direction ``d``; ``up`` is the preferred up."""
    d = V(d).normalized()
    u = V(up)
    u = u - d * u.dot(d)
    if u.length < 1e-5:
        u = Vector((0, -1, 0)) - d * -d.y
    u.normalize()
    return d.cross(u).normalized(), u


def _spow(x, e):
    return math.copysign(abs(x) ** e, x)


def _lerp(a, b, t):
    return a + (b - a) * t


def flip(x):
    """Mirror a point / vector (tuple) across the YZ plane, or return the mirrored copy of a mesh object."""
    if isinstance(x, (tuple, list, Vector)):
        return (-x[0], x[1], x[2])
    return mirrored(x, 'X')


def both(objs):
    """The +X parts plus their mirror images, as one flat list: ``B += both([socket, spur])``."""
    objs = [o for o in (objs if isinstance(objs, (list, tuple)) else [objs]) if o is not None]
    return list(objs) + [mirrored(o, 'X') for o in objs]


# --------------------------------------------------------------------------------------------
# armour
# --------------------------------------------------------------------------------------------

class Shell:
    """A curved armour plate (tergite) wrapped around the axis ``p0`` (front) -> ``p1`` (rear).

    ``s0`` / ``s1``  half sizes (width, up) or (width, up, down) of the cross-section at the front / rear;
    ``arc``    half angle covered, degrees from straight up (90 = down to the waist line);
    ``t``      thickness;  ``lift`` raises the rear edge off the body (overlap over the next plate);
    ``bulge``  extra radius at mid length;  ``keel`` height of a dorsal ridge, ``keel_w`` its half width (0..1);
    ``point``  extends the rear edge backwards on the centre line, ``lobes`` at both lower sides (metres);
    ``sweep``  pulls the front edge back at the sides (rounds the lobes);
    ``teeth`` / ``tooth``  number and length of points along the rear edge (frills);
    ``rim``    material of the raised rear rim (None = same as ``mat``), ``rim_w`` its width in metres;
    ``square`` superellipse exponent (2 = ellipse, 3 = boxier);  ``up`` = the plate's crown direction.
    ``nu`` / ``nv`` = resolution around / along;  ``steps`` = growth lamellae (sharp little terraces across the plate);
    ``ribs``   height of ridges fanning out to the rear edge (one per tooth, else one per second column);
    ``band``   material of the last terrace in front of the rim (two-tone plate, needs ``steps`` >= 1).

    ``.build()`` returns the mesh (a closed solid).  ``.at(u, v, lift=0)`` returns (point, normal) on the outer
    surface for u in -1..1 (-1 = its right edge, +1 = its left edge), v in 0..1 - mount spikes, eyes, pores there."""

    def __init__(self, p0, p1, s0, s1, arc=100, t=0.03, lift=0.0, bulge=0.0, keel=0.0, keel_w=0.16, point=0.0, lobes=0.0,
                 sweep=0.25, teeth=0, tooth=0.0, rim='chitin_light', rim_w=0.03, mat='chitin_dark', square=2.3,
                 up=(0, 0, 1), nu=12, nv=4, steps=0, ribs=0.0, band=None,
                 name='tergite'):
        self.p0, self.p1 = V(p0), V(p1)
        self.L = (self.p1 - self.p0).length
        self.d = (self.p1 - self.p0).normalized()
        self.side, self.up = _frame(self.d, up)
        if self.side.x < 0 or (abs(self.side.x) < 1e-6 and self.side.y > 0):
            self.side = -self.side
        self.s0 = tuple(s0) if len(s0) > 2 else (s0[0], s0[1], s0[1])
        self.s1 = tuple(s1) if len(s1) > 2 else (s1[0], s1[1], s1[1])
        self.arc, self.t, self.lift, self.bulge = arc, t, lift, bulge
        self.keel, self.keel_w, self.point, self.lobes, self.sweep = keel, keel_w, point, lobes, sweep
        self.teeth, self.tooth, self.rim, self.rim_w = teeth, tooth, rim or mat, rim_w
        self.mat, self.e, self.nu, self.nv, self.name = mat, 2.0 / square, nu, nv, name
        self.steps, self.ribs, self.band = steps, ribs, band or mat

    def _ext(self, u):
        """rear edge extension (metres) at u"""
        a = abs(u)
        x = self.point * max(0.0, 1 - a / 0.55) ** 1.3 + self.lobes * a ** 2.5
        if self.teeth:
            x += self.tooth * (0.5 + 0.5 * math.cos(math.pi * (self.teeth - 1) * (u + 1)))
        return x

    def _pos(self, u, v, off=0.0):
        a = abs(u)
        v0 = self.sweep * a ** 3
        s = _lerp(v0 * self.L, self.L + self._ext(u), v)
        f = min(max(s / self.L, 0.0), 1.0)
        th = math.radians(self.arc) * u
        w, hu, hd = (_lerp(self.s0[i], self.s1[i], f) for i in range(3))
        extra = self.bulge * math.sin(math.pi * f) + self.lift * (max(s, 0) / self.L) ** 3 + off
        if self.keel:
            k = max(0.0, 1 - a / self.keel_w)
            extra += self.keel * k * k * (3 - 2 * k) * (0.25 + 0.75 * f)
        if self.ribs:
            m = (self.teeth - 1) if self.teeth else self.nu / 2
            extra += self.ribs * (0.5 + 0.5 * math.cos(math.pi * m * (u + 1))) * min(1.0, max(0.0, f) * 1.3) * (1 - 0.6 * a)
        sx, cz = _spow(math.sin(th), self.e), _spow(math.cos(th), self.e)
        rad = Vector((sx * w, cz * (hu if cz >= 0 else hd)))
        n = Vector((math.sin(th) / max(w, 1e-3), math.cos(th) / max(hu if cz >= 0 else hd, 1e-3))).normalized()
        rad += n * extra
        return self.p0 + self.d * s + self.side * rad.x + self.up * rad.y

    def at(self, u, v, lift=0.0):
        e = 0.02
        p = self._pos(u, v, self.t * 0.6 + lift)
        a, b = self._pos(u + e, v) - self._pos(u - e, v), self._pos(u, v + e) - self._pos(u, v - e)
        n = a.cross(b).normalized()
        axis = self.p0 + self.d * (p - self.p0).dot(self.d)
        return p, (n if n.dot(p - axis) >= 0 else -n)

    def build(self):
        us = [-1 + 2 * i / self.nu for i in range(self.nu + 1)]
        if self.keel:                                   # columns that pin the keel's foot
            us = [u for u in us if abs(abs(u) - self.keel_w) > 0.06 and (abs(u) < 1e-6 or abs(u) > self.keel_w * 0.8)]
            us = sorted(set(us) | {-self.keel_w, -self.keel_w / 2, 0.0, self.keel_w / 2, self.keel_w})
        if self.teeth:                                  # columns on every tooth tip and notch
            k = (self.teeth - 1) * 2
            us = sorted(set(round(u, 4) for u in us if min(abs(u - (-1 + 2 * i / k)) for i in range(k + 1)) > 0.05) |
                        {round(-1 + 2 * i / k, 4) for i in range(k + 1)})
        t, rw = self.t, min(0.4, self.rim_w / self.L)
        M, R = self.mat, self.rim
        prof = [(0.0, 0.0, M)]                          # (v, offset, material of the band that starts here)
        rows = [i / self.nv for i in range(1, self.nv)]
        lam = [(k + 1) / (self.steps + 1) for k in range(self.steps)]
        rows = sorted([f for f in rows if all(abs(f - q) > 0.12 for q in lam)] + lam)
        for f in rows:
            o = 0.6 * t * min(1.0, 2.2 * f)
            prof.append((f * (1 - rw), o + (0.45 * t if f in lam else 0), M))
            if f in lam:                                # growth step: a sharp little drop
                prof.append((f * (1 - rw) + min(0.02, 0.25 * t / self.L), o - 0.15 * t, self.band if f == lam[-1] else M))
            elif lam and f > lam[-1]:
                prof[-1] = (*prof[-1][:2], self.band)
        prof += [(1 - rw, 0.6 * t, R), (1 - rw * 0.8, 1.05 * t, R), (1 - rw * 0.25, 1.15 * t, R), (1.0, 0.75 * t, R),
                 (0.995, -0.1 * t, R), (1 - rw, -0.4 * t, M), (0.0, -0.5 * t, M)]
        rings = []
        for u in us:
            thin = 1 - 0.75 * max(0.0, (abs(u) - 0.8) / 0.2) ** 2      # plates get thin towards the lower edge
            fade = 1 - 0.55 * abs(u) ** 1.4                             # the bone rim swells on the crown and dies out sideways
            if self.teeth:
                fade *= 0.75 + 0.45 * (0.5 + 0.5 * math.cos(math.pi * (self.teeth - 1) * (u + 1)))
            ring = []
            for v, o, m in prof:
                if m == R and R != M and v < 0.99:
                    v = 1 - (1 - v) * fade
                ring.append(self._pos(u, v, o * thin))
            rings.append(ring)
        n, verts = len(prof), [p for r in rings for p in r]
        faces, fm = [], []
        for i in range(len(rings) - 1):
            for k in range(n):
                k2 = (k + 1) % n
                faces.append((i * n + k, i * n + k2, (i + 1) * n + k2, (i + 1) * n + k))
                fm.append(prof[k][2])
        for i in (0, len(rings) - 1):
            faces.append(tuple(range(i * n, i * n + n)))
            fm.append(M)
        return _build(self.name, verts, faces, fm, 38.0)

    def studs(self, us, v=0.8, length=0.05, r=0.014, back=0.7, mat='chitin_light', segs=4):
        """Row of small thorns / tubercles on the plate at every u of ``us`` (list of meshes, 20 triangles each)."""
        out = []
        for u in us:
            p, n = self.at(u, v)
            out.append(spur(p, n + self.d * back, length, r, mat=mat, segs=segs))
        return out


def shell_run(stations, plates, overlap=0.22, x=0.0, clearance=0.02, **kw):
    """Overlapping dorsal plates along a spine.  ``stations`` = the ``hull`` table [(y, z, w, up, down), ...], ``plates`` =
    list of y break points (n + 1 values for n plates, head to tail).  Each plate is ``clearance`` bigger than the hull and
    reaches ``overlap`` (fraction of its length) under / over its neighbour.  ``kw`` -> ``Shell``; any value may
    be a list with one entry per plate.  Returns the ``Shell`` objects (not built yet: use ``.at`` first, then ``.build()``)."""
    def sample(y):
        for a, b in zip(stations, stations[1:]):
            if a[0] <= y <= b[0]:
                f = (y - a[0]) / (b[0] - a[0])
                return [_lerp(p, q, f) for p, q in zip(a, b)]
        return list(stations[0] if y < stations[0][0] else stations[-1])
    out = []
    n = len(plates) - 1
    for i in range(n):
        y0, y1 = plates[i], plates[i + 1]
        L = y1 - y0
        a, b = sample(y0 - (L * overlap * 0.5 if i else 0)), sample(y1 + L * overlap * 0.5)
        k = {key: (v[i] if isinstance(v, list) else v) for key, v in kw.items()}
        k.setdefault('lift', 0.025)
        c = clearance
        out.append(Shell((x, a[0], a[1]), (x, b[0], b[1]), (a[2] + c, a[3] + c, a[4] + c), (b[2] + c, b[3] + c, b[4] + c), **k))
    return out


def hull(stations, segs=14, samples=3, square=2.2, x=0.0, folds=0, fold=0.012, mat='chitin_mid', name='hull'):
    """Smooth organic body through cross-sections ``[(y, z, half_width, up, down), ...]`` ordered head to tail (sizes
    of 0 at the ends close it to a point).  ``samples`` rings are splined between stations.  ``folds`` > 0 adds that
    many leathery ring folds of depth ``fold`` over the length (bellows between armour plates)."""
    pts = [Vector(s) for s in stations]
    if len(pts[0]) != 5:
        raise ValueError('hull stations are (y, z, w, up, down)')
    st = []
    n = len(stations)
    for i in range(n - 1):
        p = [stations[max(i - 1, 0)], stations[i], stations[i + 1], stations[min(i + 2, n - 1)]]
        for k in range(samples):
            t = k / samples
            st.append([0.5 * (2 * p[1][j] + (p[2][j] - p[0][j]) * t + (2 * p[0][j] - 5 * p[1][j] + 4 * p[2][j] - p[3][j]) * t * t +
                              (3 * p[1][j] - p[0][j] - 3 * p[2][j] + p[3][j]) * t ** 3) for j in range(5)])
    st.append(list(stations[-1]))
    e = 2.0 / square
    rings = []
    for i, (y, z, w, hu, hd) in enumerate(st):
        g = -fold * (0.5 + 0.5 * math.cos(2 * math.pi * folds * i / (len(st) - 1))) if folds else 0.0
        ring = []
        for k in range(segs):
            a = 2 * math.pi * k / segs
            s, c = _spow(math.sin(a), e), _spow(math.cos(a), e)
            ring.append((x + s * max(w + g, 0.002), y, z + c * max((hu if c >= 0 else hd) + g, 0.002)))
        rings.append(ring)
    return _tube(rings, [mat], name)


# --------------------------------------------------------------------------------------------
# limbs, blades, spurs
# --------------------------------------------------------------------------------------------

def limb_loft(p0, p1, stations, up=(0, 0, 1), segs=8, smooth=50.0, square=2.0, name='limb'):
    """Sculpted rigid limb segment from joint ``p0`` to ``p1``.

    ``stations`` = [(t, side, up, offset, mat), ...]: position 0..1 along the segment, half thickness across the leg plane,
    half depth in it, shift along ``up`` and the palette material of the band that *starts* here.  Two stations at almost
    the same t make a crisp step (plate edge, collar)."""
    a, b = V(p0), V(p1)
    side, u = _frame(b - a, up)
    e = 2.0 / square
    rings = []
    for t, rs, ru, off, _ in stations:
        c = a.lerp(b, t) + u * off
        rings.append([tuple(c + side * _spow(math.cos(2 * math.pi * k / segs), e) * rs +
                            u * _spow(math.sin(2 * math.pi * k / segs), e) * ru) for k in range(segs)])
    return _tube(rings, [s[4] for s in stations], name, smooth)


def blade(points, width, thick, up=(0, 0, 1), mat='chitin_light', root_mat=None, root=0.3, edge=0.0, samples=4, teeth=0, tooth=0.3,
          name='blade'):
    """Curved, lens-sectioned blade along world ``points`` (splined): mandibles, horns, scythes, spurs, fins.

    ``width`` = half depth (in the bend plane, i.e. along ``up``) at the root, tapering to a point; ``thick`` = half
    thickness.  ``up`` points towards the *back* of the blade, the cutting edge is on the other side.  ``root_mat``
    colours the first ``root`` fraction and gets a small collar step.  ``teeth`` serrates the cutting edge."""
    pts = [V(p) for p in points]
    path = [V(p) for p in smooth_path([tuple(p) for p in pts], samples)] if len(pts) > 2 else [pts[0].lerp(pts[1], i / 4) for i in range(5)]
    n = len(path) - 1
    rings, mats = [], []
    for i in range(n):
        t = i / n
        d = path[min(i + 1, n)] - path[max(i - 1, 0)]
        s, u = _frame(d, up)
        k = max(1 - t, 0.0) ** 0.65 * (1 + 0.35 * math.sin(math.pi * min(t * 1.6, 1.0)))
        if root_mat and t < root:
            k *= 1.12
        w, h = width * k, thick * max(1 - t, 0.0) ** 0.5
        cut = w * (1 + (tooth if teeth and i % 2 and t > root * 0.7 else 0.0))
        c = path[i]
        rings.append([tuple(c + u * w * 0.9), tuple(c + u * w * 0.35 + s * h), tuple(c - u * w * 0.35 + s * h * 0.75), tuple(c - u * cut),
                      tuple(c - u * w * 0.35 - s * h * 0.75), tuple(c + u * w * 0.35 - s * h)])
        mats.append(root_mat if root_mat and t < root else mat)
    return _tube(rings, mats, name, 48.0, tip=tuple(path[-1]))


def spur(p, direction, length=0.12, r=0.022, bend=(0, 0, 0), mat='chitin_light', segs=5):
    """Small thorn at ``p`` along ``direction``, tip displaced by ``bend`` (x, y, z).  30 triangles."""
    p, d = V(p), V(direction).normalized()
    s, u = _frame(d, (0, 0.2, 1))
    rings = []
    for t, k in ((-0.12, 1.0), (0.25, 0.85), (0.65, 0.48)):
        c = p + d * length * t + V(bend) * max(t, 0) ** 2
        rings.append([tuple(c + (s * math.cos(2 * math.pi * i / segs) + u * math.sin(2 * math.pi * i / segs)) * r * k) for i in range(segs)])
    return _tube(rings, [mat], 'spur', 70.0, tip=tuple(p + d * length + V(bend)))


def horn(points, r=0.05, rings=0, segs=7, mat='chitin_light', root_mat='chitin_dark', root=0.2, samples=4):
    """Round tapering horn along ``points`` with a dark root sleeve and ``rings`` growth ridges."""
    path = [V(p) for p in smooth_path([tuple(p) for p in points], samples)]
    n = len(path) - 1
    out, mats = [], []
    for i in range(n):
        t = i / n
        s, u = _frame(path[min(i + 1, n)] - path[max(i - 1, 0)], (0, 0, 1))
        k = r * (1 - t) ** 0.8 * (1.22 if t < root else 1.0) * (1.1 if rings and i % 2 and t < 0.15 + rings * 0.12 else 1.0)
        out.append([tuple(path[i] + (s * math.cos(2 * math.pi * j / segs) + u * math.sin(2 * math.pi * j / segs)) * k) for j in range(segs)])
        mats.append(root_mat if t < root else mat)
    return _tube(out, mats, 'horn', 60.0, tip=tuple(path[-1]))


# --------------------------------------------------------------------------------------------
# legs
# --------------------------------------------------------------------------------------------

def leg_pair(body, i, hip, knee, tip, r=0.09, r_knee=None, r_foot=0.02, claw=0.24, armor=True, spurs=3, spur_len=None, toes=2, kneecap=1.0,
             greave=True, segs=8, rim='chitin_light', armor_mat='chitin_dark', core_mat='chitin_mid', shin_mat='chitin_dark', nu=8, detail=1,
             extra_a=None, extra_b=None):
    """Build legs ``leg_L<i>`` and ``leg_R<i>`` (upper ``_a``, lower ``_b``, ``_tip`` empty) - guaranteed rig contract.

    ``hip`` / ``knee`` / ``tip`` are the joints of the LEFT leg (+X), ``tip`` must have z = 0; the right leg is the mirror.
    ``r`` = femur half thickness at the hip, ``r_knee`` at the knee, ``r_foot`` just above the claw.
    ``claw``   fraction of the shin that is the bone claw;  ``toes`` 0-2 small side claws splayed on the ground;
    ``armor``  overlapping ``Shell`` greave on the femur;  ``spurs`` thorns down the back of the shin (length ``spur_len``);
    ``greave``  shin armour: a long pointed ``Shell`` below the knee (plus a second lamella at ``detail`` >= 1);
    ``kneecap`` size of the bone knee spike (0 = none);  ``segs`` / ``nu`` / ``detail`` (0-2) = resolution.
    ``extra_a`` / ``extra_b`` = more world-space meshes for the left segments (mirrored too).
    Returns {'L': (a, b, tip), 'R': (a, b, tip)}.  Pair it with ``hip_sockets`` on the body."""
    hip, knee, tip = V(hip), V(knee), V(tip)
    if hip.x <= 0 or knee.x <= 0:
        raise ValueError('leg_pair: give the joints of the LEFT leg (x > 0)')
    if abs(tip.z) > 1e-6:
        raise ValueError('leg_pair: the tip must rest on the ground (z = 0)')
    rk = r_knee or r * 0.72
    out = Vector((tip.x - hip.x, tip.y - hip.y, 0)).normalized()          # horizontal "away from the body"
    fem, shin = knee - hip, tip - knee
    Lf, Ls = fem.length, shin.length
    # --- femur: leathery core with a waist at each joint
    C, M = core_mat, armor_mat
    fs = [(-0.10 * r / Lf * 4, r * 0.45, r * 0.45, 0, C), (0.03, r * 0.95, r * 1.0, 0, C), (0.22, r * 0.98, r * 1.22, 0, C),
          (0.5, r * 0.82, r * 1.0, 0, C), (0.8, rk * 0.85, rk * 0.98, 0, C), (0.93, rk * 1.0, rk * 1.1, 0, M), (1.0, rk * 1.12, rk * 1.12, 0, M),
          (1.0 + 0.9 * rk / Lf, rk * 0.6, rk * 0.6, 0, M)]
    A = [limb_loft(hip, knee, fs, segs=segs, smooth=60.0)]
    _, fu = _frame(fem, (0, 0, 1))
    if armor:
        t = r * 0.26
        a0, a1, a2 = hip + fem * 0.10, hip + fem * 0.56, hip + fem * 0.92
        if detail:
            A.append(Shell(a0, a1 + fem * 0.04, (r * 1.02, r * 1.2), (r * 1.08, r * 1.3), arc=112, t=t, bulge=r * 0.12, lift=r * 0.12, keel=r * 0.22,
                           keel_w=0.2, point=r * 0.7, lobes=r * 0.3, rim=rim, rim_w=r * 0.32, mat=M, nu=nu, nv=2, steps=1).build())
            A.append(Shell(a1 - fem * 0.05, a2, (r * 0.92, r * 1.08), (rk * 1.12, rk * 1.35), arc=105, t=t * 0.9, bulge=r * 0.05, lift=r * 0.1,
                           keel=r * 0.18, keel_w=0.2, point=rk * 0.5, rim=rim, rim_w=r * 0.26, mat=M, nu=nu, nv=2).build())
        else:
            A.append(Shell(a0, a2, (r * 1.02, r * 1.2), (rk * 1.2, rk * 1.45), arc=108, t=t, bulge=r * 0.22, lift=r * 0.1, keel=r * 0.22, keel_w=0.22,
                           point=rk * 0.9, lobes=r * 0.3, rim=rim, rim_w=r * 0.36, mat=M, nu=nu, nv=3).build())
    # --- shin: armoured blade that ends in the claw
    _, su = _frame(shin, out)
    c0 = 1 - claw
    S, B = shin_mat, 'chitin_light'
    ss = [(-0.7 * rk / Ls, rk * 0.5, rk * 0.55, 0, S), (0.02, rk * 0.98, rk * 1.05, 0, S), (0.10, rk * 0.92, rk * 1.25, rk * 0.10, S),
          (0.24, rk * 0.88, rk * 1.38, rk * 0.12, C), (0.45, rk * 0.66, rk * 1.02, rk * 0.04, C), (c0 - 0.03, _lerp(rk, r_foot, 0.62), _lerp(rk, r_foot, 0.5), 0, S),
          (c0, _lerp(rk, r_foot, 0.55) * 1.15, _lerp(rk, r_foot, 0.45) * 1.15, 0, B), (c0 + 0.03, _lerp(rk, r_foot, 0.62), _lerp(rk, r_foot, 0.55), 0, B),
          (c0 + claw * 0.55, _lerp(rk, r_foot, 0.85), _lerp(rk, r_foot, 0.8), 0, B), (0.997, r_foot * 0.35, r_foot * 0.35, 0, B)]
    if not detail:
        ss = [ss[k] for k in (0, 1, 3, 5, 6, 8, 9)]
    P = [limb_loft(knee, tip, ss, up=out, segs=segs, smooth=52.0)]
    sl = spur_len or rk * 1.9
    if greave:
        q0, q1, q2 = knee + shin * 0.03, knee + shin * 0.40, knee + shin * 0.66
        P.append(Shell(q0, q1, (rk * 1.0, rk * 1.25), (rk * 0.98, rk * 1.32), arc=100, t=rk * 0.24, bulge=rk * 0.22, lift=rk * 0.14, keel=rk * 0.28, keel_w=0.22,
                       point=rk * 1.5, rim=rim, rim_w=rk * 0.34, mat=M, up=out, nu=nu, nv=2, steps=2 if detail else 0, sweep=0.12).build())
        if detail:
            P.append(Shell(knee + shin * 0.34, q2, (rk * 0.74, rk * 1.0), (rk * 0.66, rk * 0.86), arc=95, t=rk * 0.18, lift=rk * 0.12, keel=rk * 0.2, keel_w=0.22,
                           point=rk * 1.1, rim=rim, rim_w=rk * 0.26, mat=M, up=out, nu=nu, nv=2, sweep=0.12).build())
    if kneecap:                                                            # bone spike continuing the femur over the knee
        k0 = knee + su * rk * 0.55 - shin.normalized() * rk * 0.2
        d = (su * 1.0 - shin.normalized() * 0.9).normalized()
        P.append(blade([k0 - d * rk * 0.3, k0 + d * sl * 0.55 * kneecap, k0 + d * sl * 1.15 * kneecap + Vector((0, 0, rk * 0.5 * kneecap))], rk * 0.72, rk * 0.5,
                       up=(0, 0, 1), samples=2))
    for k in range(spurs):
        t = _lerp(0.2, c0 - 0.08, k / max(spurs - 1, 1)) if spurs > 1 else 0.35
        back = _lerp(rk * (1.75 if greave else 1.35), r_foot * 1.6, min(1, max(0.0, t - 0.2) / 0.7))
        P.append(spur(knee + shin * t + su * back * 0.8, su * 0.8 + shin.normalized() * 0.75, sl * (0.95 - 0.22 * k), rk * (0.3 - 0.04 * k)))
    for k in range(toes):
        ang = (1 if k else -1) * 58
        a = Vector((out.x * math.cos(math.radians(ang)) - out.y * math.sin(math.radians(ang)),
                    out.x * math.sin(math.radians(ang)) + out.y * math.cos(math.radians(ang)), 0))
        q = knee + shin * (c0 + claw * 0.22)
        end = Vector((tip.x, tip.y, 0.004)) + a * claw * Ls * 0.42
        P.append(blade([q, q.lerp(end, 0.45) + a * claw * Ls * 0.10 + Vector((0, 0, claw * Ls * 0.05)), end], rk * 0.42, rk * 0.32, up=(0, 0, 1), samples=2))
    A += list(extra_a or [])
    P += list(extra_b or [])
    Am, Pm = join(A), join(P)
    Ar, Pr = mirrored(Am, 'X'), mirrored(Pm, 'X')
    res = {}
    for s, a, b, m in (('L', Am, Pm, lambda q: tuple(q)), ('R', Ar, Pr, lambda q: (-q[0], q[1], q[2]))):
        na = f'leg_{s}{i}'
        pa = part(na + '_a', a, parent=body, origin=m(hip))
        pb = part(na + '_b', b, parent=pa, origin=m(knee))
        res[s] = (pa, pb, empty(na + '_tip', m(tip), parent=pb, size=0.08))
    return res


def hip_sockets(hip, knee, r=0.09, mat='chitin_mid', ball='flesh', rim='chitin_light', segs=10):
    """Coxa collar + soft ball around a hip, both sides (list for the body): hides the femur root in every pose."""
    h, d = V(hip), (V(knee) - V(hip)).normalized()
    st = [(-1.5, 1.25), (-0.5, 1.45), (0.05, 1.42), (0.12, 1.55), (0.38, 1.5), (0.42, 1.28), (0.0, 1.0)]
    ms = [mat, mat, rim, rim, rim, mat]
    if segs <= 8:                                        # light version for small creatures
        st, ms = [st[0], st[1], st[3], st[4], st[6]], [mat, rim, rim, mat]
    s, u = _frame(d, (0, 0, 1))
    rings = [[tuple(h + d * r * (t - 0.25) + (s * math.cos(2 * math.pi * k / segs) + u * math.sin(2 * math.pi * k / segs)) * r * q) for k in range(segs)] for t, q in st]
    collar = _tube(rings, ms, 'coxa', 45.0)
    return both([collar, sphere(r * 1.12, segs, 6 if segs > 8 else 4, loc=tuple(h), mat=ball, smooth=180)])


# --------------------------------------------------------------------------------------------
# crystals
# --------------------------------------------------------------------------------------------

def organ_pipe(p, axis, r=0.06, h=0.5, spin=0.0, slant=0.35, bevel=0.0, tip=0.22, mat='crystal', tip_mat=None, sink=0.12):
    """One hexagonal resonant crystal growing from ``p`` along ``axis``: slightly waisted prism with an off-centre
    chisel tip (``slant``).  Base is open-ended inside the host by ``sink`` * h.  ``bevel`` = edge highlight width."""
    p, d = V(p), V(axis).normalized()
    s, u = _frame(d, (0, 0.3, 1))
    rings = []
    for t, k, sl in ((-sink, 0.82, 0), (0.12, 0.92, 0), (1 - tip, 1.0, 1), (1 - tip * 0.42, 0.62, 1)):
        ring = []
        for i in range(6):
            a = math.radians(spin + 60 * i)
            z = h * t + (math.cos(a) * slant * r * 0.9 if sl else 0)
            ring.append(tuple(p + d * z + (s * math.cos(a) + u * math.sin(a)) * r * k))
        rings.append(ring)
    o = _tube(rings, [mat, mat, mat, tip_mat or mat], 'crystal_pipe', 14.0, tip=tuple(p + d * h + s * slant * r * 0.35))
    return bevel_edges(o, bevel, 1, 20.0) if bevel else o


def pipe_row(points, heights, lean, r=0.06, bevel=0.0, collar='chitin_mid', cores=True, seed=0, jitter=0.06, fringe=True, tip_mat=None):
    """Organ-pipe row: one crystal per point of ``points`` (world, on the shell surface) with stepped ``heights``.
    When the pipes are raked far off the surface normal, sink the points about one radius into the shell so the collars stay buried.

    ``lean``   growth direction (one vector, or one per pipe);  ``r`` radius (number or list);
    ``collar`` material of the swollen shell collar each pipe breaks through (None = none);
    ``cores``  bright ``crystal_core`` slivers wedged between the pipes;  ``fringe`` small crystals at their feet.
    Returns a list of meshes; mirror with ``both``."""
    import random
    rnd = random.Random(seed * 7907 + 5)
    n = len(points)
    P = [V(p) for p in points]
    rr = r if isinstance(r, (list, tuple)) else [r] * n
    ln = [V(x).normalized() for x in lean] if isinstance(lean[0], (list, tuple, Vector)) else [V(lean).normalized()] * n
    out = []
    for i, p in enumerate(P):
        d = (ln[i] + Vector([rnd.uniform(-jitter, jitter) for _ in range(3)])).normalized()
        out.append(organ_pipe(p, d, rr[i], heights[i], spin=rnd.uniform(0, 60), bevel=bevel, tip=rnd.uniform(0.16, 0.26), tip_mat=tip_mat,
                              sink=min(0.12, 1.1 * rr[i] / heights[i])))
        if collar:
            s, u = _frame(d, (0, 0.3, 1))
            q = rr[i]
            rings = [[tuple(p + d * q * z + (s * math.cos(math.pi * k / 4) + u * math.sin(math.pi * k / 4)) * q * w) for k in range(8)]
                     for z, w in ((-1.7, 0.9), (-0.35, 1.65), (0.55, 1.22), (0.45, 0.8))]
            out.append(_tube(rings, [collar], 'crystal_collar', 60.0))
        if fringe:
            a = rnd.uniform(0, 6.28)
            f = Vector((math.cos(a), math.sin(a), 0))
            out.append(organ_pipe(p + f * rr[i] * 1.0, d + f * 0.45, rr[i] * 0.42, heights[i] * rnd.uniform(0.3, 0.45), spin=rnd.uniform(0, 60)))
        if cores and i + 1 < n:
            m = p.lerp(P[i + 1], 0.5)
            out.append(organ_pipe(m, d, rr[i] * 0.34, (heights[i] + heights[i + 1]) * 0.26, mat='crystal_core', tip=0.3))
    return out


def pores(shells, us=(0.62,), v=0.55, r=0.018, mat='crystal', socket='chitin_mid', long=1.8, segs=6):
    """Glowing spiracles on both flanks of each ``Shell``: slim lozenges in a dark lip at (+-u, v)."""
    out = []
    for sh in shells:
        for u0 in us:
            for u in (u0, -u0):
                p, n = sh.at(u, v)
                s, w = _frame(n, tuple(sh.d))
                for k, q, m in ((1.7, 0.35, socket), (1.0, 0.62, mat)):
                    if not m:
                        continue
                    ring = [tuple(p - n * r * 0.4 + (s * math.cos(2 * math.pi * i / segs) + w * math.sin(2 * math.pi * i / segs) * (long if k == 1 else long * 0.82)) * r * k)
                            for i in range(segs)]
                    top = [tuple(p + n * r * q + (s * math.cos(2 * math.pi * i / segs) + w * math.sin(2 * math.pi * i / segs) * long) * r * k * 0.55)
                           for i in range(segs)]
                    out.append(_tube([ring, top], [m], 'pore', 40.0))
    return out


# --------------------------------------------------------------------------------------------
# head furniture
# --------------------------------------------------------------------------------------------

def eye_cluster(spots, socket='chitin_mid', segs=8, bulge=0.45):
    """Glowing eyes in raised sockets, mirrored to both sides.  ``spots`` = [(point, normal, radius), ...] for the left side,
    e.g. ``[(*head.at(0.45, 0.35), 0.035), ...]``.  Vary the radii (one big + two or three small)."""
    out = []
    for p, n, r in spots:
        p, n = V(p), V(n).normalized()
        s, u = _frame(n, (0, 0, 1))
        circ = [(math.cos(2 * math.pi * k / segs), math.sin(2 * math.pi * k / segs)) for k in range(segs)]
        ring = lambda z, q: [tuple(p + n * r * z + (s * a + u * b) * r * q) for a, b in circ]      # noqa: E731
        if socket:
            out.append(_tube([ring(-0.7, 1.75), ring(0.12, 1.55), ring(0.36, 1.25), ring(0.2, 0.95)], [socket], 'eye_socket', 60.0))
        out.append(_tube([ring(0.05, 1.0), ring(0.25 + bulge * 0.35, 0.86), ring(0.25 + bulge * 0.8, 0.5)], ['eye'], 'eye_ball', 180.0,
                         tip=tuple(p + n * r * (0.25 + bulge))))
    return both(out)


def mandible_pair(head, hinge, points, width=0.05, thick=0.025, teeth=1, angle=25, back=None, name='jaw', extra=None, root=0.28, samples=4):
    """Pair of side-swinging mandibles ``jaw_L`` / ``jaw_R`` under ``head`` (hinge axis Z, prop angle +/-; positive opens left).

    ``hinge`` and ``points`` (root -> tip curve) are for the LEFT mandible.  The back of the blade faces outwards (``back`` to override)."""
    h = V(hinge)
    o = blade([hinge] + list(points), width, thick, up=back or (1, -0.15, 0), root_mat='chitin_dark', root=root, teeth=teeth, tooth=0.45, samples=samples)
    ball = sphere(width * 1.05, 10 if samples > 3 else 8, 6 if samples > 3 else 4, loc=tuple(h), mat='chitin_dark', smooth=180)
    L = join([o, ball] + list(extra or []))
    R = mirrored(L, 'X')
    pr = {'motion': 'hinge', 'axis': 'Z'}
    return (part(f'{name}_L', L, parent=head, origin=tuple(h), props={**pr, 'angle': angle}),
            part(f'{name}_R', R, parent=head, origin=flip(h), props={**pr, 'angle': -angle}))


def lower_jaw(head, hinge, length, width, depth=0.06, teeth=4, angle=25, name='jaw', mat='chitin_dark'):
    """Hinged lower jaw (axis X, opens downwards) running from ``hinge`` along -Y, with a row of bone teeth each side."""
    x, y, z = hinge
    st = [(y - length, z + depth * 0.1, width * 0.12, 0.006, depth * 0.25), (y - length * 0.8, z, width * 0.32, depth * 0.3, depth * 0.55),
          (y - length * 0.35, z, width * 0.46, depth * 0.4, depth * 0.9), (y + depth * 0.4, z, width * 0.42, depth * 0.45, depth * 0.6)]
    J = [hull(st, 10, 2, mat=mat)]
    for k in range(teeth):
        f = (k + 0.6) / teeth
        q = (x + width * _lerp(0.42, 0.16, f), y - length * _lerp(0.3, 0.92, f), z + depth * 0.25)
        J += both(spur(q, (0.25, -0.2, 1), depth * 0.9, depth * 0.16))
    return part(name, J, parent=head, origin=hinge, props={'motion': 'hinge', 'axis': 'X', 'angle': angle})


# --------------------------------------------------------------------------------------------
# tails and wings
# --------------------------------------------------------------------------------------------

def tail_chain(body, joints, radii, arc=115, keel=0.25, rim='chitin_light', spines=1, prefix='tail', extra=None, nu=8, nv=3, names=None, square=2.1):
    """Armoured tail: nodes ``tail1 -> tail2 -> ...`` each pivoting at its joint, first one parented to ``body``.

    ``joints`` = n + 1 points for n segments, ``radii`` = n + 1 radii (or (half width, half height)).  Each segment is a soft core
    with a ball at the joint, one ``Shell`` tergite and ``spines`` pairs of side thorns.  ``extra`` = {index: [meshes]} adds geometry (stinger,
    crystals) to segment ``index`` (0-based).  ``names`` overrides node names (e.g. ['abdomen', 'tail1']).  Returns the nodes."""
    J = [V(j) for j in joints]
    R = [(q, q) if isinstance(q, (int, float)) else q for q in radii]
    nodes, par = [], body
    for k in range(len(J) - 1):
        a, b, (w0, h0), (w1, h1) = J[k], J[k + 1], R[k], R[k + 1]
        L = (b - a).length
        m = min(w0, h0)
        core = limb_loft(a, b, [(-0.55 * m / L, w0 * 0.45, h0 * 0.45, 0, 'flesh'), (0.0, w0 * 0.8, h0 * 0.8, 0, 'flesh'), (0.15, w0 * 0.86, h0 * 0.86, 0, 'chitin_mid'),
                                (0.6, _lerp(w0, w1, .6) * 0.9, _lerp(h0, h1, .6) * 0.9, 0, 'chitin_mid'), (1.0, w1 * 0.78, h1 * 0.78, 0, 'flesh'),
                                (1 + 0.4 * m / L, w1 * 0.4, h1 * 0.4, 0, 'flesh')], segs=8, smooth=180.0)
        sh = Shell(a.lerp(b, -0.06), a.lerp(b, 0.98), (w0 * 0.98, h0 * 0.98), (w1 * 1.12, h1 * 1.12), arc=arc, t=m * 0.16, lift=m * 0.14, bulge=m * 0.08,
                   keel=m * keel, keel_w=0.18, point=m * 0.5, lobes=m * 0.35, rim=rim, rim_w=m * 0.24, nu=nu, nv=nv, square=square)
        S = [sh.build(), core]
        for j in range(spines):
            p, n = sh.at(0.72, _lerp(0.75, 0.35, j / max(spines, 1)))
            S += both(spur(p, n * 0.7 + (b - a).normalized() * 0.9, m * 0.95, m * 0.17))
        S += list((extra or {}).get(k, []))
        par = part(names[k] if names else f'{prefix}{k + 1}', S, parent=par, origin=tuple(a))
        nodes.append(par)
    return nodes


def wing_pair(body, i, root, tips, thick=0.008, vein=0.018, angle=40, mat='membrane', vein_mat='chitin_dark', scallop=0.18, extra=None, sub=4):
    """Pair of membrane wings ``wing_L<i>`` / ``wing_R<i>``: a fan from ``root`` over the ordered ``tips`` (left side; leading edge first).

    Every tip gets a tapering vein; the trailing edge between veins is scalloped inwards by ``scallop``.  Use ``mat='crystal'`` for
    crystal wings.  Flap props: axis Y, +angle left, -angle right.  Returns (left, right)."""
    r = V(root)
    T = [V(t) for t in tips]
    n = (T[0] - r).cross(T[-1] - r).normalized()
    if n.z < 0:
        n = -n
    cols = []
    for k in range(len(T) - 1):
        for j in range(sub):
            f = j / sub
            q = T[k].lerp(T[k + 1], f)
            cols.append(q.lerp(r, scallop * math.sin(math.pi * f)))
    cols.append(T[-1])
    fr = (0.04, 0.4, 0.75, 1.0)
    verts, faces = [], []
    for z in (thick / 2, -thick / 2):
        for c in cols:
            verts += [tuple(r.lerp(c, q) + n * z * (1.0 if q < 1 else 0.3)) for q in fr]
    m, off = len(fr), len(cols) * len(fr)
    for c in range(len(cols) - 1):
        for q in range(m - 1):
            a = c * m + q
            faces += [(a, a + 1, a + m + 1, a + m), (off + a + m, off + a + m + 1, off + a + 1, off + a)]
        a = c * m
        faces += [(a + m - 1, off + a + m - 1, off + a + 2 * m - 1, a + 2 * m - 1), (a, a + m, off + a + m, off + a)]
    for a in (0, (len(cols) - 1) * m):
        faces += [(a + q, a + q + 1, off + a + q + 1, off + a + q) for q in range(m - 1)]
    W = [_build('wing_skin', verts, faces, [mat] * len(faces), 40.0)]
    for k, t in enumerate(T):
        v = vein * (1.35 if k == 0 else 0.8)
        W.append(limb_loft(r, t, [(-0.02, v * 1.2, v * 1.2, 0, vein_mat), (0.3, v, v, 0, vein_mat), (0.85, v * 0.55, v * 0.55, 0, 'chitin_light'), (1.03, v * 0.1, v * 0.1, 0, 'chitin_light')],
                           up=n, segs=6))
    W.append(sphere(vein * 2.2, 10, 6, loc=tuple(r), mat=vein_mat, smooth=180))
    L = join(W + list(extra or []))
    R = mirrored(L, 'X')
    p = {'motion': 'flap', 'axis': 'Y'}
    return (part(f'wing_L{i}', L, parent=body, origin=tuple(r), props={**p, 'angle': angle}),
            part(f'wing_R{i}', R, parent=body, origin=flip(r), props={**p, 'angle': -angle}))


# --------------------------------------------------------------------------------------------
# rig validation
# --------------------------------------------------------------------------------------------

def rescale(root, k):
    """Scale a finished rig uniformly about the ground origin (vertices and pivots; transforms stay clean).  Call it at the
    end of ``build`` when the proportions are right but the creature is too long for its size class."""
    from mathutils import Matrix
    for o in descendants(root, include_self=False):
        o.location = o.location * k
        if o.type == 'MESH':
            o.data.transform(Matrix.Scale(k, 4))
            o.data.update()
    return root


def check_rig(root, quiet=False):
    """Enemy rig checks that go beyond ``lib.validate``.  Returns a list of (level, message); 'ERROR' = the engine's IK or
    instancing would visibly break."""
    objs = {o.name: o for o in descendants(root)}
    pos = {n: world_matrix(o).translation for n, o in objs.items()}
    P = []
    legs = sorted({m.group(1) for n in objs for m in [re.match(r'^leg_([LR]\d+)_', n)] if m})
    for k in legs:
        names = [f'leg_{k}_{s}' for s in ('a', 'b', 'tip')]
        if any(n not in objs for n in names):
            P.append(('ERROR', f'leg {k}: incomplete chain, needs {names}'))
            continue
        a, b, t = (pos[n] for n in names)
        L1, L2, D = (b - a).length, (t - b).length, (t - a).length
        reach = D / (L1 + L2)
        if not 0.45 <= reach <= 0.93 or D < abs(L1 - L2) * 1.03:
            P.append(('ERROR' if reach > 0.985 or D < abs(L1 - L2) else 'WARN',
                      f'leg {k}: neutral pose at {reach:.0%} of full reach (want 45-93 %), segments {L1:.2f} + {L2:.2f} m'))
        if abs(t.z) > 0.01:
            P.append(('ERROR', f'leg {k}: tip empty at z = {t.z:.3f}, must be 0'))
        if (k[0] == 'L') != (a.x > 0):
            P.append(('ERROR', f'leg {k}: side letter does not match x = {a.x:.2f} (LEFT is +X)'))
        for n, p0, p1 in ((names[0], a, b), (names[1], b, t)):              # geometry follows pivot -> child pivot
            o, d = objs[n], (p1 - p0)
            w = world_matrix(o)
            s = [((w @ v.co) - p0).dot(d) / d.length_squared for v in o.data.vertices]
            if min(s) < -0.4 or not 0.93 <= max(s) <= 1.4:
                P.append(('WARN', f'{n}: geometry spans {min(s):.2f}..{max(s):.2f} of the joint line (want about 0..1)'))
        mate = f"leg_{'R' if k[0] == 'L' else 'L'}{k[1:]}_tip"
        if mate not in objs or (pos[mate] - Vector((-t.x, t.y, t.z))).length > 1e-3:
            P.append(('WARN', f'leg {k}: no mirrored partner'))
    nums = sorted({int(k[1:]) for k in legs})
    if nums != list(range(1, len(nums) + 1)):
        P.append(('ERROR', f'legs must be numbered 1..n front to rear, found {nums}'))
    ys = [pos[f'leg_L{i}_a'].y for i in nums if f'leg_L{i}_a' in objs]
    if ys != sorted(ys):
        P.append(('ERROR', 'legs must be numbered front (-Y) to rear'))
    if 'head' in objs and objs['head'].parent is not objs.get('body'):
        P.append(('ERROR', 'head must be a child of body'))
    for n, o in objs.items():
        if n.startswith('jaw') and (o.parent is None or o.parent.name != 'head'):
            P.append(('WARN', f'{n}: should be a child of head'))
        if re.match(r'^tail[2-9]$', n) and o.parent.name != f'tail{int(n[4:]) - 1}':
            P.append(('WARN', f'{n}: should be a child of tail{int(n[4:]) - 1}'))
        if o.type == 'MESH':
            c = len([m for m in used_materials(o) if m])
            if c > (6 if n == 'body' else 5 if n in ('head', 'abdomen') or n.startswith('tail') else 3):
                P.append(('WARN', f'{n}: {c} materials = {c} instanced draw calls'))
    calls = sum(len(used_materials(o)) for o in objs.values() if o.type == 'MESH')
    if not quiet:
        log(f'rig {root.name}: {len(legs)} legs, {calls} draw calls per kind, {sum(1 for p in P if p[0] == "ERROR")} error(s)')
        for lv, m in P:
            print(f'    {lv:5s} {m}')
        for o in sorted((o for o in objs.values() if o.type == 'MESH' and '_R' not in o.name), key=lambda o: o.name):
            print(f'      {o.name:14s} {tri_count(o):6,d} tris  {", ".join(sorted(m for m in used_materials(o) if m))}')
    return P


def finish_enemy(root, size, focus=None, zoom=2.2, ground=True, **kw):
    """``check_rig`` + ``lib.finish(kind='enemy')``.  Stops with exit code 1 on rig errors."""
    if any(p[0] == 'ERROR' for p in check_rig(root)):
        sys.stdout.flush()
        sys.exit(1)
    for o in meshes_of(root):
        o['_smooth'] = 180.0            # sharp edges are already marked; plain normals shade curved chitin better than area-weighted ones
    return finish(root, kind='enemy', size=size, focus=focus, zoom=zoom, ground=ground, **kw)


# --------------------------------------------------------------------------------------------
# self test: one of everything on a small creature that is not part of the game
# --------------------------------------------------------------------------------------------

def _sampler():
    r = root('enemy_sampler')
    st = [(-0.5, .7, .12, .1, .1), (-0.2, .72, .25, .2, .18), (0.2, .7, .24, .19, .17), (0.5, .66, .1, .1, .1)]
    sh = shell_run(st, [-0.5, -0.15, 0.15, 0.5], keel=0.02)
    B = [s.build() for s in sh] + [hull(st)] + pores(sh)
    B += both(pipe_row([sh[1].at(0.3, .3)[0], sh[1].at(.3, .8)[0], sh[2].at(.3, .6)[0]], [.25, .35, .45], (.4, .3, 1), r=.035))
    B += hip_sockets((.2, 0, .68), (.55, 0, .9), .06)
    body = part('body', B, parent=r, origin=(0, 0, .7))
    head = part('head', [hull([(-0.85, .6, .05, .04, .04), (-0.7, .64, .12, .1, .09), (-0.45, .7, .12, .1, .1)], mat='chitin_dark')], parent=body, origin=(0, -.5, .7))
    lower_jaw(head, (0, -.6, .56), .25, .2)
    leg_pair(body, 1, (.2, 0, .68), (.55, 0, .9), (.7, 0, 0), r=.06)
    tail_chain(body, [(0, .45, .66), (0, .75, .7), (0, 1.0, .8)], [.12, .08, .04])
    wing_pair(body, 1, (.15, -.1, .9), [(.9, -.5, 1.2), (1.1, 0, 1.2), (.8, .4, 1.1)])
    empty('core_anchor', (0, .1, 1.2), parent=body)
    empty('hit_center', (0, 0, .7), parent=body)
    return r


if __name__ == '__main__':
    if not cli_args()['out']:
        sys.exit('the sampler is a test: give it a scratch directory with  -- --out <dir>')
    reset_scene(seed=1)
    finish_enemy(_sampler(), 'small', budget=(1000, 20000))
