"""Shared builders for the natural props of verdant.py and glacier.py: fused fractured rock / ice masses,
cover (moss, snow) that creeps over up-facing faces, glow caps, ribbed trunks, fronds."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

from lib import *
import lib.pipeline as _pipeline

TAU = 2 * math.pi
mat_of = mat          # the lib's material getter (several builders take a `mat=` name)


def paint(o, dirt=0.0, ao=1.0):
    """Remember a look-dev bias for the baked masks: ``dirt`` = minimum cavity-dirt (B), ``ao`` = AO (R) multiplier.
    Numbers or functions of the vertex position.  Applied right after the bake (see ``_bake``)."""
    for q in aslist(o):
        me = q.data
        for key, val in (('pw_dirt', dirt), ('pw_ao', ao)):
            at = me.attributes.get(key) or me.attributes.new(key, 'FLOAT', 'POINT')
            for v in me.vertices:
                x = val(v.co) if callable(val) else val
                at.data[v.index].value = x if key == 'pw_dirt' else 1.0 - x      # joined meshes default to 0 = no change
    return o


_lib_bake = _pipeline.bake_vertex_colors


def _bake(objs, **kw):
    """lib bake + ``paint`` biases; soil contact below z = 0 stays dark instead of being 'repaired' to white."""
    _lib_bake(objs, **kw)
    for o in objs:
        me = o.data
        col = me.color_attributes['Col']
        n = len(me.loops)
        c = np.empty(n * 4, dtype=np.float32)
        col.data.foreach_get('color', c)
        c = c.reshape(-1, 4)
        vi = np.empty(n, dtype=np.int32)
        me.loops.foreach_get('vertex_index', vi)
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get('co', co)
        z = co.reshape(-1, 3)[vi, 2]
        for key in ('pw_dirt', 'pw_ao'):
            at = me.attributes.get(key)
            if at is None:
                continue
            a = np.empty(len(me.vertices), dtype=np.float32)
            at.data.foreach_get('value', a)
            if key == 'pw_dirt':
                c[:, 2] = np.maximum(c[:, 2], a[vi])
            else:
                c[:, 0] *= 1.0 - a[vi]
            me.attributes.remove(at)
            col = me.color_attributes['Col']
        under = z < -0.02
        c[under, 0] = np.minimum(c[under, 0], 0.4)
        col.data.foreach_set('color', c.reshape(-1))
        me.update()


_pipeline.bake_vertex_colors = _bake


def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def fbm(p, scale=1.0, seed=0, octaves=3):
    """Signed fractal noise, roughly -1..1."""
    q = Vector(p) / scale + Vector((seed * 13.37, seed * 7.13, seed * 3.71))
    return noise.fractal(q, 1.0, 2.0, octaves, noise_basis='PERLIN_ORIGINAL')


def from_bm(bm, name, smooth, mat=None):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = mesh_object(name, [], [])
    old = o.data
    o.data = me
    bpy.data.meshes.remove(old)
    o['_smooth'] = float(smooth)
    shade(o, smooth)
    if mat:
        assign(o, mat)
    return o


# ------------------------------------------------------------------ fractured masses

def chunk(center, size, seed, points=16, rot=(0, 0, 0), boxy=0.5):
    """Convex, planar-faceted block: the hull of random points on a rounded box."""
    rnd = random.Random(seed * 7919 + 5)
    bm = bmesh.new()
    R = orient(rot).to_3x3()
    for i in range(points):
        d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
        m = max(abs(d.x), abs(d.y), abs(d.z))
        d = d.lerp(d / m, boxy) * rnd.uniform(0.86, 1.0)
        bm.verts.new(R @ Vector((d.x * size[0] / 2, d.y * size[1] / 2, d.z * size[2] / 2)) + Vector(center))
    res = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    junk = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=junk, context='VERTS')
    return from_bm(bm, 'chunk', 30)


def fuse(chunks, voxel=0.07):
    """Weld overlapping chunks into one watertight skin (voxel remesh)."""
    o = join(chunks)
    m = o.modifiers.new('remesh', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    m.adaptivity = 0.0
    apply_modifiers(o)
    return o


def erode(o, strength=0.06, scale=0.9, seed=0, strata=0.0, strata_h=0.22, dip=(0.12, 0.05)):
    """Fractal weathering plus optional horizontal strata ledges."""
    displace(o, strength, scale, seed, octaves=4)
    if strata:
        me = o.data
        me.update()
        for v in me.vertices:
            c = v.co
            z = c.z + c.x * dip[0] + c.y * dip[1] + 0.08 * fbm(c, 1.2, seed + 3, 2)
            f = (z / strata_h) % 1.0
            side = 1 - min(1, abs(v.normal.z) * 1.3)
            groove = math.exp(-((f - 0.5) / 0.13) ** 2)
            ledge = noise.cell(Vector((0.5, 0.5, math.floor(z / strata_h + 0.5) + seed)))
            v.co = c + Vector((v.normal.x, v.normal.y, 0)) * side * strata * (ledge * 0.6 - groove)
        me.update()
    return o


def floor_cut(o, z=-0.25):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, -1), clear_outer=True)
    bm.to_mesh(o.data)      # left open underneath: never seen, saves triangles
    bm.free()
    return o


def cover(host, mat, thick=0.09, start=0.45, full=0.8, patch=0.5, patch_scale=0.8, seed=0, tris=500, zmin=-9.0,
          drape=0.0, relax=8, lump=0.8, lump_scale=0.3, sink=0.05, extra=None):
    """Moss / snow blanket: a copy of the dense host skin puffed up where it faces the sky and pulled *under* the
    host where it does not, so its border is a clean organic intersection.  Call before decimating the host."""
    o = copy(host, 'cover')
    smooth(o, relax, 0.6)
    me = o.data
    me.update()
    n = [v.normal.copy() for v in me.vertices]
    keep = [0.0] * len(n)
    for i, v in enumerate(me.vertices):
        up = n[i].z
        k = sstep(start, full, up + patch * fbm(v.co, patch_scale, seed + 21, 3))
        k *= sstep(zmin, zmin + 0.25, v.co.z)
        if extra:
            k *= extra(v.co)
        keep[i] = k
        h = thick * (1 + lump * fbm(v.co, lump_scale, seed + 5, 2))
        v.co = v.co + (n[i] * 0.6 + Vector((0, 0, 0.4))) * (h * k ** 0.6) - n[i] * sink * (1 - k)
        v.co.z -= drape * k * (1 - k) * 4
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dead = [f for f in bm.faces if max(keep[v.index] for v in f.verts) < 0.03]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    # drop confetti
    seen = set()
    for f0 in list(bm.faces):
        if f0 in seen:
            continue
        isl, st = [], [f0]
        seen.add(f0)
        while st:
            f = st.pop()
            isl.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g not in seen:
                        seen.add(g)
                        st.append(g)
        if sum(f.calc_area() for f in isl) < 0.12:
            bmesh.ops.delete(bm, geom=isl, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    if not bm.faces:
        bm.free()
        delete(o)
        return None
    bm.to_mesh(me)
    bm.free()
    o['_smooth'] = 180.0        # before decimate(): lib shade(180) does not clear edges an earlier shade() marked sharp
    decimate(o, tris=tris)
    o.data.materials.clear()
    assign(o, mat)
    return o


def reduce(o, tris, smooth_angle, mat):
    o['_smooth'] = float(smooth_angle)
    decimate(o, tris=tris)
    shade(o, smooth_angle)
    o.data.materials.clear()
    assign(o, mat)
    return o


def bvh(o):
    return BVHTree.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])


def drop(tree, x, y, top=50.0):
    """(point, normal) of the surface under (x, y), or (None, None)."""
    p, n, _, _ = tree.ray_cast(Vector((x, y, top)), Vector((0, 0, -1)))
    return p, n


def pebbles(count, r0, r1, size, seed, mat, z=0.0, tris=24):
    rnd = random.Random(seed * 101 + 3)
    out = []
    for i in range(count):
        a, d, s = rnd.uniform(0, TAU), rnd.uniform(r0, r1), rnd.uniform(*size)
        out.append(chunk((math.cos(a) * d, math.sin(a) * d, z + s * 0.12), (s, s * rnd.uniform(0.6, 1), s * rnd.uniform(0.5, 0.8)),
                         seed * 31 + i, points=11, rot=(rnd.uniform(-20, 20), rnd.uniform(-20, 20), rnd.uniform(0, 360))))
    o = join(out)
    bevel_edges(o, size[0] * 0.09, 1, 25)
    assign(o, mat)
    return o


# ------------------------------------------------------------------ plants

def frame(d):
    d = Vector(d).normalized()
    s = d.cross(Vector((0, 0, 1)))
    if s.length < 1e-3:
        s = Vector((1, 0, 0))
    s.normalize()
    return d, s, d.cross(s).normalized()          # right-handed: s x t = d


def frond(points, width=0.3, pairs=12, fold=0.35, sweepf=0.55, droop=0.15, up=(0, 0, 1), tipw=0.12, mat='foliage_a', gap=0.12):
    """Pinnate leaf as ONE connected mesh: leaflets share the rib vertices (keeps the engine's LODs intact)."""
    P = [Vector(p) for p in resample_path(smooth_path(points, 6), 0.02)]
    P = [P[min(len(P) - 1, round(i * (len(P) - 1) / pairs))] for i in range(pairs + 1)]
    L = sum((P[i + 1] - P[i]).length for i in range(pairs))
    verts, faces = [], []
    for i, p in enumerate(P):
        verts.append(tuple(p))
    for i in range(pairs):
        a, b = P[i], P[i + 1]
        d = (b - a).normalized()
        s = d.cross(Vector(up)).normalized()
        n = s.cross(d).normalized()
        t = (i + 0.5) / pairs
        w = width * (math.sin(math.pi * min(1, 0.12 + t * 0.88)) ** 0.75 + tipw * (1 - t))
        seg = (b - a).length
        for sg in (1, -1):
            base = s * sg
            def pt(u, v):
                return a + d * (u * seg + sweepf * w * v) + base * (w * v) + n * (fold * w * v * (1 - v * 0.8) - droop * w * v * v)
            k = len(verts)
            verts += [tuple(pt(gap, 0.5)), tuple(pt(0.92 - gap, 0.42)), tuple(pt(0.42, 1.0))]
            q = [(i, i + 1, k + 1, k), (k, k + 1, k + 2)]
            faces += q if sg < 0 else [f[::-1] for f in q]
    verts.append(tuple(P[-1] + (P[-1] - P[-2]).normalized() * L * 0.09))
    o = mesh_object('frond', verts[:-1], faces)
    o['_smooth'] = 60.0
    shade(o, 60.0)
    assign(o, mat)
    return o


def trunk(points, radius, ribs=8, rib=0.14, twist=60, segs=32, rings=26, seed=0, flare=1.6, knots=0.12, mat='bark', zbase=-0.3):
    """Ribbed, twisted, root-flared trunk along a spline. ``radius`` = function t -> r."""
    path = [Vector(p) for p in smooth_path(points, 24)]
    n = len(path)
    rr = []
    prev = None
    for j in range(rings + 1):
        t = (j / rings) ** 1.25
        i = min(n - 1, int(t * (n - 1)))
        p, d = path[i], (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        sx = Vector((1, 0, 0)) if prev is None else prev
        sx = (sx - d * sx.dot(d)).normalized()
        prev = sx
        sy = d.cross(sx)
        r = radius(t)
        fl = math.exp(-t * 14)
        ring = []
        for k in range(segs):
            a = TAU * k / segs
            c = math.cos(ribs * a + math.radians(twist) * t * 6 + 1.1 * math.sin(a * 2 + seed))
            ridge = (1 - abs(c)) ** 1.0 * -1 + 0.45                    # rounded ribs with sharp creases
            butt = max(0.0, math.cos((ribs // 2) * a + seed)) ** 1.5
            q = r * (1 + rib * ridge * (1 + fl) + flare * fl * (0.35 + 0.9 * butt))
            v = p + (sx * math.cos(a) + sy * math.sin(a)) * q
            v += (sx * math.cos(a) + sy * math.sin(a)) * r * knots * fbm(v, 0.55, seed, 3)
            ring.append(tuple(v))
        rr.append(ring)
    o = loft(rr, cap=True, mat=mat, smooth=65)
    return o


def cap(center, axis, R, H, seed=0, segs=44, lobes=5, lobe=0.07, droop=0.25, pleats=22, pleat=0.018, spots=34, gills=30,
        top='foliage_b', crown='bark', margin=0.8, under='bio_glow', spot='bio_glow', thick=0.1, spot_r=(0.045, 0.12), bell=1.0, tendrils=8, tendril_len=(0.6, 1.6),
        stem_r=0.2, collar=True, kick=0.0, umbo=0.0, rim='bio_glow', lean=False):
    """Glow cap: pleated, lobed dome with a rolled lip; radial gill blades below; raised luminous spots;
    hanging glow strands.  Returns a list of parts in world space; ``center`` = point where the stem meets the cap."""
    rnd = random.Random(seed * 997 + 11)
    d, sx, sy = frame(axis)
    C = Vector(center)
    ph = rnd.uniform(0, TAU)

    def W(p):
        return C + sx * p[0] + sy * p[1] + d * p[2]

    def prof(u, a):
        """dome surface at u = 0 (apex) .. 1 (rim)"""
        lo = 1 + lobe * math.sin(lobes * a + ph) * u ** 2 + lobe * 0.35 * math.sin((lobes * 2 + 1) * a + ph * 2) * u ** 3
        r = R * math.sin(u * math.pi / 2) ** bell * lo
        r += R * kick * sstep(0.78, 1.0, u)
        z = H * math.cos(u * math.pi / 2) ** 1.15 + umbo * H * math.exp(-(u / 0.17) ** 2)
        z -= droop * H * u ** 5 * (1 + 0.6 * math.sin(lobes * a + ph + 1.2))
        ple = pleat * R * (1 - 2 * abs(math.cos(pleats * a / 2))) * sstep(0.3, 0.95, u)
        und = 0.05 * H * fbm((math.cos(a) * u * 2, math.sin(a) * u * 2, seed), 0.8, seed, 2) * u
        return Vector((r * math.cos(a), r * math.sin(a), z + ple + und))

    out_extra = []
    us = [0.0, .22, .45, .64, .8, .92, 1.0] if lean else [0.0, .16, .32, .47, .62, .75, .86, .94, 1.0]
    verts, faces = [tuple(W(prof(0.0, 0)))], []
    for u in us[1:]:
        for k in range(segs):
            verts.append(tuple(W(prof(u, TAU * k / segs))))
    # rolled lip + underside
    lip = [(0.985, -thick * 0.55), (0.93, -thick * 0.7)]
    for f, dz in lip:
        for k in range(segs):
            p = prof(1.0, TAU * k / segs)
            verts.append(tuple(W((p.x * f, p.y * f, p.z + dz))))
    m = len(us) - 1 + len(lip)
    for k in range(segs):
        faces.append((0, 1 + k, 1 + (k + 1) % segs))
    for j in range(m - 1):
        for k in range(segs):
            a, b = 1 + j * segs + k, 1 + j * segs + (k + 1) % segs
            faces.append((a, a + segs, b + segs, b))
    if crown:                       # everything well under the cuticle is hidden: start the dome at ring 3
        keep = 2 if lean else 4
        verts = verts[1 + (keep - 1) * segs:]
        off = 1 + (keep - 1) * segs
        faces = [tuple(i - off for i in f) for f in faces if min(f) >= off]
    dome = mesh_object('cap', verts, faces)
    dome['_smooth'] = 75.0
    shade(dome, 75)
    assign(dome, top)
    if crown:                       # dark leathery cuticle: its own skin, torn into scallops above the margin
        paint(dome, ao=0.42)

        def edge(a):
            return margin - 0.1 * abs(math.sin(pleats * a / 2)) - 0.07 * math.sin(a * 3 + ph) - 0.04 * math.sin(a * 7 + ph * 3)

        def skin(q, a, lift):
            p = prof(q, a)
            e = 0.03
            n = (prof(q + e, a) - prof(q - e, a)).cross(prof(q, a + e) - prof(q, a - e))
            n = n.normalized() if n.length > 1e-9 else Vector((0, 0, 1))
            return p + (n if n.z > 0 else -n) * lift
        fr = [0.0, 0.3, 0.7, 1.0] if lean else [0.0, 0.2, 0.42, 0.64, 0.84, 0.96, 1.0]
        lift = 0.035 * min(1.0, R / 1.5) + 0.01
        cv, cf = [tuple(W(prof(0.0, 0) + Vector((0, 0, lift))))], []
        for f in fr[1:]:
            for k in range(segs):
                a = TAU * k / segs
                cv.append(tuple(W(skin(f * edge(a), a, -0.02 if f == 1.0 else lift))))
        for k in range(segs):
            cf.append((0, 1 + k, 1 + (k + 1) % segs))
        for j in range(len(fr) - 2):
            for k in range(segs):
                a, b = 1 + j * segs + k, 1 + j * segs + (k + 1) % segs
                cf.append((a, a + segs, b + segs, b))
        cr = mesh_object('crown', cv, cf)
        cr['_smooth'] = 75.0
        shade(cr, 75)
        assign(cr, crown)
        paint(cr, dirt=1.0, ao=0.6)
        out_extra.append(cr)
        nv = lobes * 2 if not lean else lobes          # sap veins running down the crown
        vv, vf = [], []
        for i in range(nv):
            a0 = TAU * (i + rnd.uniform(-0.25, 0.25)) / nv
            wob = rnd.uniform(0, 6)
            row = [(0.2 + 0.72 * q / 8) * edge(a0) for q in range(9)]
            base = len(vv)
            for q, u in enumerate(row):
                a = a0 + 0.055 * math.sin(q * 0.8 + wob)
                hw = 0.016 * R ** 0.5 * math.sin(math.pi * (0.12 + 0.8 * q / 8)) / max(0.1, R * u)
                vv += [tuple(W(skin(u, a - hw, lift + 0.004))), tuple(W(skin(u, a, lift + 0.018))), tuple(W(skin(u, a + hw, lift + 0.004)))]
            for q in range(8):
                for w in (0, 1):
                    k = base + q * 3 + w
                    vf.append((k, k + 3, k + 4, k + 1))
        ve = mesh_object('veins', vv, vf)
        ve['_smooth'] = 180.0
        shade(ve, 180)
        assign(ve, 'bio_glow')
        out_extra.append(ve)
    if rim:
        slot = len(dome.data.materials)
        k0 = len(dome.data.polygons) - len(lip) * segs
        dome.data.materials.append(mat_of(rim))
        for f in dome.data.polygons:
            if f.index >= k0:
                f.material_index = slot
    out = [dome] + out_extra

    # underside: gill blades as one zig-zag skin (glowing), from lip to stem
    g = gills * 2
    uv, uf = [], []
    ring_f = [(0.94, 0.0), (0.7, 0.2), (0.4, 0.42), (max(0.12, stem_r * 0.9 / R), 0.5)]
    for j, (f, rise) in enumerate(ring_f):
        for k in range(g):
            a = TAU * k / g
            p = prof(1.0, a)
            depth = (0.13 * H if k % 2 else 0.0) * (1 if 0 < j < 3 else 0.15)
            uv.append(tuple(W((p.x * f, p.y * f, p.z * (1 - rise) + H * rise * 0.62 - thick * 0.7 - depth))))
    for j in range(len(ring_f) - 1):
        for k in range(g):
            a, b = j * g + k, j * g + (k + 1) % g
            uf.append((a, a + g, b + g, b))
    gl = mesh_object('gills', uv, uf)
    gl['_smooth'] = 35.0
    shade(gl, 35)
    assign(gl, under)
    out.append(gl)

    # raised spots hugging the dome
    sp = []
    for i in range(spots):
        u = math.sqrt(rnd.uniform(0.01, 0.8))
        a = i * 2.39996 + rnd.uniform(-0.5, 0.5)
        e = 0.02
        p = prof(u, a)
        tu, ta = prof(u + e, a) - p, prof(u, a + e) - p
        n = tu.cross(ta).normalized()
        if n.z < 0:
            n = -n
        r = rnd.uniform(*spot_r) * (1.35 - u * 0.75) * R / 2
        s1 = tu.normalized()
        s2 = n.cross(s1)
        p = p + n * (lift * 0.9 if crown and u < edge(a) else 0.0)
        k8 = 10 if r > 0.16 else 8 if r > 0.08 else 6
        vv = [W(p + n * r * 0.42)]
        for q in range(k8):
            c = TAU * q / k8
            vv.append(W(p + (s1 * math.cos(c) * 1.15 + s2 * math.sin(c)) * r * 0.72 + n * r * 0.26))
        for q in range(k8):
            c = TAU * q / k8
            vv.append(W(p + (s1 * math.cos(c) * 1.15 + s2 * math.sin(c)) * r - n * r * 0.22))
        ff = [(0, 1 + q, 1 + (q + 1) % k8) for q in range(k8)] + \
             [(1 + q, 1 + k8 + q, 1 + k8 + (q + 1) % k8, 1 + (q + 1) % k8) for q in range(k8)]
        o = mesh_object('spot', [tuple(v) for v in vv], ff)
        o['_smooth'] = 180.0
        shade(o, 180)
        sp.append(o)
    if sp:
        s = join(sp)
        assign(s, spot)
        out.append(s)

    # glow strands with a bead at the end
    for i in range(tendrils):
        a = TAU * (i + rnd.uniform(-0.35, 0.35)) / tendrils
        p = W(prof(1.0, a) * rnd.uniform(0.72, 0.95) - Vector((0, 0, thick)))
        L = rnd.uniform(*tendril_len)
        sway = Vector((rnd.uniform(-0.12, 0.12), rnd.uniform(-0.12, 0.12), 0))
        pts = [p + Vector((0, 0, 0.1)), p + Vector((0, 0, -L * 0.35)) + sway, p + Vector((0, 0, -L * 0.8)) - sway * 0.4,
               p + Vector((0, 0, -L * 0.92)), p + Vector((0, 0, -L))]
        out.append(pipe(pts, [0.028, 0.016, 0.014, 0.05, 0.012], segs=4, smooth=180, mat='bio_glow'))
    if collar:
        rr = []
        for f, z in ((1.0, -0.55 * H), (1.9, -0.28 * H), (3.1, -0.36 * H), (3.0, -0.4 * H), (1.7, -0.33 * H), (0.95, -0.7 * H)):
            rr.append([tuple(W((stem_r * f * (1 + 0.1 * math.sin(a * 7 + seed)) * math.cos(a), stem_r * f * (1 + 0.1 * math.sin(a * 7 + seed)) * math.sin(a),
                                z + 0.05 * H * math.sin(a * 5) * (f > 1.5)))) for a in [TAU * k / 18 for k in range(18)]])
        out.append(loft(rr, cap=False, mat=top, smooth=180))
    return out
