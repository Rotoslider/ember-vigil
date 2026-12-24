"""Shared helpers of the wild-b props (dunes, caldera): implicit-surface rock sculpting on a voxel grid
(numpy fields -> OpenVDB mesher -> decimate), vectorised noises, large-scale wear bake, exports."""
import math
import random

import bmesh
import bpy
import numpy as np

import lib.pipeline as _pipeline
from lib import *
from lib.vcolor import bake_vertex_colors as _bake
from lib.vcolor import VCOL_NAME

GROUND = -0.45          # rocks run a little below ground: the engine sets them on slopes


# ------------------------------------------------------------------ noise (vectorised, deterministic)

def _hash(i, j, k, seed):
    h = (i.astype(np.int64) * 374761393 + j.astype(np.int64) * 668265263 + k.astype(np.int64) * 1274126177 + seed * 144665) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 16)) * 2246822519) & 0xffffffff
    return h ^ (h >> 15)


def noise3(x, y, z, seed=0):
    """Gradient noise, about -1..1."""
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    fx, fy, fz = x - xi, y - yi, z - zi
    u, v, w = (t * t * t * (t * (t * 6 - 15) + 10) for t in (fx, fy, fz))
    out = 0.0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                h = _hash(xi + a, yi + b, zi + c, seed)
                gx = (h & 1023) / 511.5 - 1
                gy = ((h >> 10) & 1023) / 511.5 - 1
                gz = ((h >> 20) & 1023) / 511.5 - 1
                g = gx * (fx - a) + gy * (fy - b) + gz * (fz - c)
                out = out + g * (u if a else 1 - u) * (v if b else 1 - v) * (w if c else 1 - w)
    return out * 1.5


def fbm(x, y, z, seed=0, octaves=3, gain=0.5):
    s, a, f = 0.0, 1.0, 1.0
    for o in range(octaves):
        s = s + a * noise3(x * f, y * f, z * f, seed + o * 17)
        a *= gain
        f *= 2.03
    return s


def voronoi(x, y, z, seed=0, jitter=0.9):
    """(f1, f2, random 0..1 of the nearest cell); features are 1 unit apart."""
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    f1 = np.full(x.shape, 9.0)
    f2 = np.full(x.shape, 9.0)
    rid = np.zeros(x.shape)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for c in (-1, 0, 1):
                h = _hash(xi + a, yi + b, zi + c, seed)
                px = a + 0.5 + ((h & 1023) / 1023 - 0.5) * jitter - (x - xi)
                py = b + 0.5 + (((h >> 10) & 1023) / 1023 - 0.5) * jitter - (y - yi)
                pz = c + 0.5 + (((h >> 20) & 1023) / 1023 - 0.5) * jitter - (z - zi)
                d = np.sqrt(px * px + py * py + pz * pz)
                near = d < f1
                f2 = np.where(near, f1, np.minimum(f2, d))
                rid = np.where(near, ((h >> 7) & 4095) / 4095, rid)
                f1 = np.where(near, d, f1)
    return f1, f2, rid


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


# ------------------------------------------------------------------ implicit sculpting

def sculpt(lo, hi, vox, base, detail=None, band=0.7, tris=4000, mat='rock', angle=42.0, name='rock', open_bottom=True, relax=2, crumbs=1.0):
    """Mesh the zero level of ``detail(x, y, z, base(x, y, z))`` (metres, negative inside).  ``detail`` only runs
    within ``band`` of the base surface.  The cut at the bottom of the box is left open."""
    import openvdb
    n = [int(math.ceil((hi[i] - lo[i]) / vox)) + 1 for i in range(3)]
    ax = [lo[i] + np.arange(n[i]) * vox for i in range(3)]
    X, Y, Z = np.meshgrid(*ax, indexing='ij')
    d = base(X, Y, Z)
    if detail is not None:
        m = np.abs(d) < band
        d[m] = detail(X[m], Y[m], Z[m], d[m])
    d = np.clip(d, -3 * vox, 3 * vox).astype(np.float32)
    g = openvdb.FloatGrid(3 * vox)
    g.copyFromArray(d)
    pts, quads = g.convertToQuads(isovalue=0.0)
    pts = pts * vox + np.array(lo)
    o = mesh_object(name, [tuple(p) for p in pts.tolist()], [tuple(q) for q in quads.tolist()])
    bm = bmesh.new()
    bm.from_mesh(o.data)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.normal_update()
    if open_bottom:
        kill = [f for f in bm.faces if f.calc_center_median().z < lo[2] + vox * 1.2]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
    # drop crumbs: keep islands of at least `crumbs` x the biggest one (default: only the main body, nothing can float)
    seen, isl = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        stack, comp = [f], [f]
        seen.add(f)
        while stack:
            for e in stack.pop().edges:
                for q in e.link_faces:
                    if q not in seen:
                        seen.add(q)
                        comp.append(q)
                        stack.append(q)
        isl.append(comp)
    big = max(len(c) for c in isl)
    kill = [f for c in isl if len(c) < big * crumbs for f in c]
    if kill:
        bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    assign(o, mat)
    if relax:
        smooth(o, relax, 0.5)           # melts one-voxel flakes so the decimator does not turn them into splinters
    o['_smooth'] = angle
    decimate(o, tris=tris)
    shade(o, angle)
    return o


def skeleton_field(segs, lo, hi, vox, k=0.06):
    """Smooth union of tapered capsules [(a, b, ra, rb)] on the sculpt grid (each only touches its own neighbourhood)."""
    n = [int(math.ceil((hi[i] - lo[i]) / vox)) + 1 for i in range(3)]
    D = np.full(n, 0.6)
    for a, b, ra, rb in segs:
        a, b = np.array(a, float), np.array(b, float)
        m = max(ra, rb) + k + 3 * vox + 0.08
        i0 = [max(0, int((min(a[i], b[i]) - m - lo[i]) / vox)) for i in range(3)]
        i1 = [min(n[i], int((max(a[i], b[i]) + m - lo[i]) / vox) + 2) for i in range(3)]
        if any(i1[i] <= i0[i] for i in range(3)):
            continue
        X, Y, Z = np.meshgrid(*[lo[i] + np.arange(i0[i], i1[i]) * vox for i in range(3)], indexing='ij')
        ab = b - a
        t = np.clip(((X - a[0]) * ab[0] + (Y - a[1]) * ab[1] + (Z - a[2]) * ab[2]) / max(ab @ ab, 1e-9), 0, 1)
        d = np.sqrt((X - a[0] - t * ab[0]) ** 2 + (Y - a[1] - t * ab[1]) ** 2 + (Z - a[2] - t * ab[2]) ** 2) - (ra + (rb - ra) * t)
        s = tuple(slice(i0[i], i1[i]) for i in range(3))
        D[s] = smin(D[s], d, k + 0.35 * min(ra, rb))
    return D


def boulders(n, ring, size, seed, mat, tris=90, z=-0.08, spread=(0, 360)):
    """Loose blocks lying around the foot of a formation (`ring`, `size` = (min, max))."""
    rnd = random.Random(seed * 977 + 5)
    out = []
    for i in range(n):
        s = size[0] + (size[1] - size[0]) * rnd.random() ** 2
        a = math.radians(rnd.uniform(*spread))
        r = rnd.uniform(*ring)
        out.append(rock((s, s * rnd.uniform(0.65, 0.95), s * rnd.uniform(0.45, 0.75)), seed=seed * 50 + i, detail=2, cuts=6,
                        roughness=0.25, tris=int(tris * (0.6 + 0.8 * s / size[1])), smooth_angle=30, mat=mat,
                        rot=(rnd.uniform(-10, 10), rnd.uniform(-10, 10), rnd.uniform(0, 360)),
                        loc=(r * math.cos(a), r * math.sin(a), z)))
    return out


# ------------------------------------------------------------------ finish

def ship(root, name, wear=(0.8, 6.0), cavity=(0.8, 6.0), relax=True, budget=(500, 12000), ao=None, soot=0.0, worn=1.0, dirt_max=1.0, ao_min=0.0, **kw):
    """lib.finish with wear / cavity thresholds for metre-sized rocks (the lib defaults are tuned for hard-surface
    bevels) and masks averaged over each vertex so they do not break up into single triangles.  `soot` = minimum cavity dirt
    (patchy) on everything but the lava - volcanic rock is burnt black; `worn` scales the edge wear;
    `dirt_max` / `ao_min` clamp the masks (big faces whose corners are buried would otherwise go black)."""
    def bake(objs, ground=True, **_):
        _bake(objs, ground=ground, wear=wear, cavity=cavity, ao_distance=ao)
        for o in objs:
            me = o.data
            col = np.empty(len(me.loops) * 4, dtype=np.float32)
            att = me.color_attributes[VCOL_NAME]
            att.data.foreach_get('color', col)
            col = col.reshape(-1, 4)
            lv = np.empty(len(me.loops), dtype=np.int32)
            me.loops.foreach_get('vertex_index', lv)
            cnt = np.maximum(np.bincount(lv, minlength=len(me.vertices)), 1)
            if soot and o.name not in ('glow_lava', 'shards'):
                co = np.empty(len(me.vertices) * 3)
                me.vertices.foreach_get('co', co)
                x, y, z = co.reshape(-1, 3).T
                burnt = np.clip(soot * (1 + 0.45 * noise3(x * 0.9, y * 0.9, z * 0.9, 77)) + 0.5 * soot * sstep(0.9, 0.1, z), 0, 1)
                col[:, 2] = np.maximum(col[:, 2], burnt[lv])
            col[:, 0] = np.maximum(col[:, 0], ao_min)
            col[:, 1] *= worn
            col[:, 2] = np.minimum(col[:, 2], dirt_max)
            for c in (1, 2) if relax else ():
                col[:, c] = (np.bincount(lv, col[:, c], len(me.vertices)) / cnt)[lv]
            att.data.foreach_set('color', col.ravel())
            me.update()
    for o in [c for c in root.children_recursive if c.type == 'MESH']:
        bm = bmesh.new()                    # booleans and decimation leave a few slivers
        bm.from_mesh(o.data)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges[:])
        bm.to_mesh(o.data)
        bm.free()
        o.data.validate()
    _pipeline.bake_vertex_colors = bake
    return finish(root, name, kind='prop', budget=budget, **kw)
