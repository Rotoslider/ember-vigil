"""Mesh operations: bevels, booleans, arrays, mirror, solidify, subdivide/displace, decimate,
shading, join / separate.  Everything applies immediately (no live modifiers are left behind)
and returns the object so calls can be chained."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

from .core import V, aslist, collection, new_object, orient

__all__ = [
    'apply_modifiers', 'shade', 'weighted_normals', 'bevel_edges', 'clean', 'boolean', 'cut', 'union',
    'intersect', 'mirror', 'mirrored', 'copy', 'radial_array', 'linear_array', 'solidify', 'subdivide',
    'displace', 'smooth', 'decimate', 'densify', 'join', 'separate_loose', 'separate_by_material',
    'extract_material', 'extract_faces', 'tri_count', 'bounds', 'delete', 'triangulate',
]

DEFAULT_SMOOTH_ANGLE = 35.0


# --------------------------------------------------------------------------------------------
# basics
# --------------------------------------------------------------------------------------------

def apply_modifiers(obj):
    """Apply the whole modifier stack of ``obj`` (context-free, works headless)."""
    if not obj.modifiers:
        return obj
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    name = old.name
    obj.modifiers.clear()
    obj.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    me.name = name
    return obj


def delete(objs):
    """Remove objects (and their now-unused mesh data) from the file."""
    for o in aslist(objs):
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)


def copy(obj, name=None):
    """Duplicate an object together with its mesh data."""
    o = obj.copy()
    o.data = obj.data.copy()
    for c in obj.users_collection or [collection()]:
        c.objects.link(o)
    if name:
        o.name = name
        o.data.name = name
    return o


def shade(obj, angle=None):
    """Shade smooth with sharp edges wherever faces meet at more than ``angle`` degrees.

    ``angle=180`` → fully smooth (organics); ``angle=0`` → fully faceted (crystals).
    The angle is remembered on the object, so later topology ops re-shade consistently.
    Weighted normals are computed once at the end by ``finish`` / ``weighted_normals``."""
    for o in aslist(obj):
        a = angle
        if a is None:
            a = o.get('_smooth', DEFAULT_SMOOTH_ANGLE)
        o['_smooth'] = float(a)
        me = o.data
        me.shade_smooth()
        if a < 179.9:
            me.set_sharp_from_angle(angle=math.radians(max(a, 0.01)))
    return obj


def weighted_normals(objs, weight=50, keep_sharp=True):
    """Bake face-area weighted custom normals (keeps sharp edges).  Call after all modelling;
    ``finish`` does it for you.  Makes bevelled hard-surface shading read flat-and-crisp."""
    for o in aslist(objs):
        if o.type != 'MESH' or len(o.data.polygons) == 0:
            continue
        if o.get('_smooth', DEFAULT_SMOOTH_ANGLE) >= 179.9:
            continue  # organics: plain smooth normals look better
        m = o.modifiers.new('wn', 'WEIGHTED_NORMAL')
        m.mode = 'FACE_AREA'
        m.weight = weight
        m.keep_sharp = keep_sharp
        m.thresh = 0.01
        apply_modifiers(o)
    return objs


def clean(obj, dist=1e-5, recalc=False):
    """Merge doubles, dissolve degenerate geometry, optionally recalculate outward normals."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=dist)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return obj


def triangulate(obj):
    """Triangulate all faces (useful before decimation or for n-gon heavy booleans)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def tri_count(objs):
    """Triangle count of one or many mesh objects (n-gons counted as fans)."""
    n = 0
    for o in aslist(objs):
        if o.type == 'MESH':
            n += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return n


def bounds(objs):
    """World-space bounding box (min Vector, max Vector) over mesh objects' vertices."""
    from .core import world_matrix
    lo = np.array([np.inf] * 3)
    hi = -lo
    for o in aslist(objs):
        if o.type != 'MESH' or not len(o.data.vertices):
            continue
        co = np.empty(len(o.data.vertices) * 3, dtype=np.float64)
        o.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        m = np.array(world_matrix(o))
        co = co @ m[:3, :3].T + m[:3, 3]
        lo = np.minimum(lo, co.min(axis=0))
        hi = np.maximum(hi, co.max(axis=0))
    if not np.isfinite(lo).all():
        return Vector((0, 0, 0)), Vector((0, 0, 0))
    return Vector(lo), Vector(hi)


# --------------------------------------------------------------------------------------------
# bevel / boolean
# --------------------------------------------------------------------------------------------

def bevel_edges(obj, width=0.01, segments=2, angle_limit=30.0, select=None, profile=0.5, clamp=True):
    """Round hard edges.  By default every edge sharper than ``angle_limit`` degrees is
    bevelled (modifier, clamped so it never overlaps).  ``select(mid: Vector, dir: Vector,
    edge)`` → bool restricts the bevel to chosen edges (e.g. only vertical ones).
    Use 2 segments for anything visible up close, 1 for chamfers / tiny parts."""
    if width <= 0:
        return shade(obj)
    if select is None:
        m = obj.modifiers.new('bevel', 'BEVEL')
        m.width = width
        m.segments = segments
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(angle_limit)
        m.profile = profile
        m.use_clamp_overlap = clamp
        m.harden_normals = False
        apply_modifiers(obj)
    else:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.edges.ensure_lookup_table()
        lim = math.radians(angle_limit)
        edges = []
        for e in bm.edges:
            if len(e.link_faces) != 2:
                continue
            if e.calc_face_angle(0.0) < lim:
                continue
            mid = (e.verts[0].co + e.verts[1].co) * 0.5
            d = (e.verts[1].co - e.verts[0].co)
            if d.length > 0:
                d = d.normalized()
            if select(mid, d, e):
                edges.append(e)
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type='OFFSET', segments=segments,
                            profile=profile, affect='EDGES', clamp_overlap=clamp)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
    return shade(obj)


def boolean(obj, cutters, op='DIFFERENCE', keep=False, mat=None, solver='EXACT'):
    """Boolean ``obj`` with one or many cutter objects, then clean up and re-shade.

    ``op``: 'DIFFERENCE' | 'UNION' | 'INTERSECT'.  Cutters are deleted unless ``keep``.
    ``mat``: palette material given to the faces created by the cutters (e.g. a dark
    ``metal_dark`` recess in a painted panel)."""
    from .materials import assign
    cutters = aslist(cutters)
    if not cutters:
        return obj
    if mat is not None:
        for c in cutters:
            assign(c, mat)
    m = obj.modifiers.new('bool', 'BOOLEAN')
    m.operation = op
    m.solver = solver
    tmp = None
    if len(cutters) == 1:
        m.operand_type = 'OBJECT'
        m.object = cutters[0]
    else:  # one pass over a temporary collection handles overlapping cutters correctly
        tmp = bpy.data.collections.new('_cutters')
        bpy.context.scene.collection.children.link(tmp)
        for c in cutters:
            tmp.objects.link(c)
        m.operand_type = 'COLLECTION'
        m.collection = tmp
    if mat is not None:
        m.material_mode = 'TRANSFER'
    apply_modifiers(obj)
    if tmp is not None:
        bpy.data.collections.remove(tmp)
    if not keep:
        delete(cutters)
    clean(obj)
    return shade(obj)


def cut(obj, cutters, **kw):
    """Boolean difference: carve ``cutters`` out of ``obj``."""
    return boolean(obj, cutters, 'DIFFERENCE', **kw)


def union(obj, others, **kw):
    """Boolean union: weld ``others`` into ``obj`` (removes hidden interior faces)."""
    return boolean(obj, others, 'UNION', **kw)


def intersect(obj, others, **kw):
    """Boolean intersection: keep only what ``obj`` shares with ``others``."""
    return boolean(obj, others, 'INTERSECT', **kw)


# --------------------------------------------------------------------------------------------
# duplication
# --------------------------------------------------------------------------------------------

_AX = {'X': 0, 'Y': 1, 'Z': 2}


def mirror(obj, axis='X', plane=0.0, weld=True):
    """Add a mirrored copy of the geometry across the world plane ``axis = plane`` (same
    object).  Touching halves are welded."""
    i = _AX[axis.upper()]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    geom = bmesh.ops.duplicate(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:])['geom']
    verts = [g for g in geom if isinstance(g, bmesh.types.BMVert)]
    faces = [g for g in geom if isinstance(g, bmesh.types.BMFace)]
    for v in verts:
        v.co[i] = 2 * plane - v.co[i]
    bmesh.ops.reverse_faces(bm, faces=faces)
    if weld:
        near = [v for v in bm.verts if abs(v.co[i] - plane) < 1e-5]
        if near:
            bmesh.ops.remove_doubles(bm, verts=near, dist=1e-5)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return shade(obj)


def mirrored(obj, axis='X', plane=0.0, name=None):
    """Return a *new* object that is the mirror image of ``obj`` (for separate L/R parts)."""
    i = _AX[axis.upper()]
    o = copy(obj, name)
    s = [1.0, 1.0, 1.0]
    s[i] = -1.0
    off = [0.0, 0.0, 0.0]
    off[i] = 2 * plane
    o.data.transform(Matrix.Translation(off) @ Matrix.Diagonal((*s, 1.0)))
    o.data.flip_normals()
    o.data.update()
    return shade(o)


def _append_copies(obj, mats):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    src = bm.verts[:] + bm.edges[:] + bm.faces[:]
    for m in mats:
        geom = bmesh.ops.duplicate(bm, geom=src)['geom']
        verts = [g for g in geom if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.transform(bm, matrix=m, verts=verts)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return obj


def radial_array(obj, count, axis='Z', center=(0, 0, 0), angle=360.0, start=0.0, join=True):
    """Repeat ``obj`` ``count`` times around ``axis`` through ``center``.

    A full circle (``angle=360``) is divided evenly; a partial ``angle`` includes both ends.
    ``start`` rotates the whole set.  ``join=True`` merges the copies into ``obj``;
    ``join=False`` returns a list of separate objects (the original first)."""
    c = V(center)
    ax = axis.upper() if isinstance(axis, str) else V(axis).normalized()
    step = angle / count if abs(angle) >= 359.999 else (angle / (count - 1) if count > 1 else 0.0)

    def mat(k):
        r = Matrix.Rotation(math.radians(start + step * k), 4, ax)
        return Matrix.Translation(c) @ r @ Matrix.Translation(-c)
    if join:
        if start:
            obj.data.transform(mat(0))
            start_m = mat(0).inverted()
            _append_copies(obj, [mat(k) @ start_m for k in range(1, count)])
        else:
            _append_copies(obj, [mat(k) for k in range(1, count)])
        return obj
    out = []
    for k in range(count):
        o = obj if k == 0 else copy(obj)
        out.append(o)
    base = out[0].data.copy()
    for k, o in enumerate(out):
        if k > 0:
            o.data = base.copy()
        o.data.transform(mat(k))
    bpy.data.meshes.remove(base)
    return out


def linear_array(obj, count, offset, join=True):
    """Repeat ``obj`` ``count`` times, each shifted by ``offset`` (x, y, z) from the last."""
    d = V(offset)
    if join:
        return _append_copies(obj, [Matrix.Translation(d * k) for k in range(1, count)])
    out = [obj]
    for k in range(1, count):
        o = copy(obj)
        o.data.transform(Matrix.Translation(d * k))
        out.append(o)
    return out


# --------------------------------------------------------------------------------------------
# deformation / density
# --------------------------------------------------------------------------------------------

def solidify(obj, thickness, offset=-1.0, rim=True):
    """Give a surface thickness.  ``offset`` -1 grows inward, +1 outward, 0 centred."""
    m = obj.modifiers.new('solid', 'SOLIDIFY')
    m.thickness = thickness
    m.offset = offset
    m.use_rim = rim
    m.use_even_offset = True
    apply_modifiers(obj)
    return shade(obj)


def subdivide(obj, levels=1, simple=False):
    """Subdivision surface (Catmull-Clark, or ``simple`` to just add density)."""
    m = obj.modifiers.new('subd', 'SUBSURF')
    m.subdivision_type = 'SIMPLE' if simple else 'CATMULL_CLARK'
    m.levels = levels
    m.render_levels = levels
    apply_modifiers(obj)
    return shade(obj)


def densify(obj, max_edge=0.3):
    """Split long edges until none is longer than ``max_edge`` (keeps the shape).  Use on
    large flat faces when you want vertex-colour AO / displacement to have something to
    sample."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for _ in range(8):
        long = [e for e in bm.edges if e.calc_length() > max_edge]
        if not long:
            break
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        long = [e for e in bm.edges if e.calc_length() > max_edge]
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return shade(obj)


def displace(obj, strength=0.1, scale=1.0, seed=0, octaves=4, roughness=0.5, along=None, mask=None):
    """Push vertices by fractal noise (deterministic).  ``scale`` is the feature size in
    metres, ``strength`` the max offset.  Moves along vertex normals, or along the fixed
    vector ``along``.  ``mask(co: Vector) -> 0..1`` scales the effect per vertex (e.g. keep a
    flat bottom)."""
    me = obj.data
    off = Vector((seed * 13.37, seed * 7.13, seed * 3.71))
    d = V(along).normalized() if along is not None else None
    me.update()
    for v in me.vertices:
        p = v.co / max(scale, 1e-6) + off
        n = noise.fractal(p, 1.0 - roughness if roughness < 1 else 0.0, 2.0, octaves, noise_basis='PERLIN_ORIGINAL')
        k = strength * n
        if mask is not None:
            k *= mask(v.co)
        v.co = v.co + (d if d is not None else v.normal) * k
    me.update()
    return obj


def smooth(obj, iterations=2, factor=0.5):
    """Laplacian-style vertex smoothing (relaxes noise / boolean scars on organics)."""
    m = obj.modifiers.new('smooth', 'SMOOTH')
    m.iterations = iterations
    m.factor = factor
    apply_modifiers(obj)
    return obj


def decimate(obj, tris=None, ratio=None, planar=None):
    """Reduce triangle count: to a budget (``tris``), by ``ratio`` (0..1), or dissolve
    coplanar faces within ``planar`` degrees."""
    m = obj.modifiers.new('dec', 'DECIMATE')
    if planar is not None:
        m.decimate_type = 'DISSOLVE'
        m.angle_limit = math.radians(planar)
    else:
        if ratio is None:
            cur = tri_count(obj)
            if tris is None or cur <= tris:
                obj.modifiers.remove(m)
                return obj
            ratio = tris / cur
        m.decimate_type = 'COLLAPSE'
        m.ratio = ratio
    apply_modifiers(obj)
    return shade(obj)


# --------------------------------------------------------------------------------------------
# join / separate
# --------------------------------------------------------------------------------------------

def join(objs, name=None):
    """Join mesh objects into the first one (materials merge by name, sharp edges are kept).
    Accepts nested lists and ignores ``None``.  Returns the joined object."""
    objs = [o for o in aslist(objs) if o is not None]
    if not objs:
        raise ValueError('join: nothing to join')
    first = objs[0]
    if len(objs) > 1:
        datas = [o.data for o in objs[1:]]
        with bpy.context.temp_override(active_object=first, object=first, selected_objects=objs,
                                       selected_editable_objects=objs):
            bpy.ops.object.join()
        for d in datas:
            if d.users == 0:
                bpy.data.meshes.remove(d)
    if name:
        first.name = name
        first.data.name = name
    return first


def _split(obj, keys, key_of_face):
    """Split ``obj`` into one object per key; returns {key: object}."""
    out = {}
    for k in keys:
        o = copy(obj)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        kill = [f for f in bm.faces if key_of_face(f) != k]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.to_mesh(o.data)
        bm.free()
        out[k] = o
    return out


def separate_loose(obj):
    """Split an object into its disconnected islands; returns a list of new objects
    (the original is removed)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    island = {}
    n = 0
    for f in bm.faces:
        if f.index in island:
            continue
        stack = [f]
        island[f.index] = n
        while stack:
            g = stack.pop()
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in island:
                        island[h.index] = n
                        stack.append(h)
        n += 1
    bm.free()
    parts = _split(obj, range(n), lambda f: island[f.index])
    delete(obj)
    return [parts[k] for k in range(n)]


def separate_by_material(obj):
    """Split an object into one object per material; returns {material_name: object}
    (the original is removed).  Each result keeps only its own material slot."""
    names = [s.material.name if s.material else None for s in obj.material_slots]
    used = sorted({p.material_index for p in obj.data.polygons})
    parts = _split(obj, used, lambda f: f.material_index)
    out = {}
    for idx, o in parts.items():
        mname = names[idx] if idx < len(names) else None
        mat = bpy.data.materials.get(mname) if mname else None
        o.data.materials.clear()
        if mat:
            o.data.materials.append(mat)
        for p in o.data.polygons:
            p.material_index = 0
        o.name = f'{obj.name}_{mname}'
        out[mname] = o
    delete(obj)
    return out


def extract_faces(obj, predicate, name=None):
    """Move the faces for which ``predicate(center: Vector, normal: Vector, face)`` is true
    into a new object (returned); they are removed from ``obj``.  Returns None if nothing
    matched."""
    o = copy(obj, name)
    hit = 0
    for target, keep_match in ((o, True), (obj, False)):
        bm = bmesh.new()
        bm.from_mesh(target.data)
        kill = []
        for f in bm.faces:
            m = bool(predicate(f.calc_center_median(), f.normal, f))
            if m != keep_match:
                kill.append(f)
            elif keep_match:
                hit += 1
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.to_mesh(target.data)
        bm.free()
        target.data.update()
    if hit == 0:
        delete(o)
        return None
    return o


def extract_material(obj, mat_name, name=None):
    """Pull all faces using palette material ``mat_name`` out of ``obj`` into a new
    single-material object (e.g. to turn the lens of a warning light into a ``glow*`` node).
    Returns the new object or None."""
    idx = [i for i, s in enumerate(obj.material_slots) if s.material and s.material.name == mat_name]
    if not idx:
        return None
    o = extract_faces(obj, lambda c, n, f: f.material_index in idx, name)
    if o is None:
        return None
    mat = bpy.data.materials.get(mat_name)
    o.data.materials.clear()
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.material_index = 0
    return o
