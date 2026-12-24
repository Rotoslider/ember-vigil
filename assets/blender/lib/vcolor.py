"""Vertex-colour bake: COLOR_0 = (AO, edge wear / convexity, cavity dirt, 1), linear.

* **R - ambient occlusion** (1 = open): Cycles AO bake straight into the colour attribute
  (GPU, works headless).  Corners that are buried inside other parts are repaired from the
  visible corners of the same face so half-sunk parts do not get a black smear.
* **G - edge wear** (1 = exposed convex edge): integrated mean curvature per face
  (sum of dihedral angle x edge length / area).  Bevel strips, small rims, bolts and thin
  tubes come out ~1, large flat panels and gentle curves ~0 - exactly where paint chips.
* **B - cavity dirt** (1 = dirty crevice): concave curvature plus the dark end of the AO.

The attribute is a FLOAT_COLOR on the CORNER domain called ``Col``; it is the active render
colour so the glTF exporter writes it as COLOR_0."""
import math
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from .core import aslist, log, world_matrix
from .materials import VCOL_NAME, is_emissive

__all__ = ['bake_vertex_colors', 'read_vertex_colors']


def _smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _ensure_attr(me):
    for a in list(me.color_attributes):
        if a.name != VCOL_NAME:
            me.color_attributes.remove(a)
    att = me.color_attributes.get(VCOL_NAME)
    if att is not None and (att.domain != 'CORNER' or att.data_type != 'FLOAT_COLOR'):
        me.color_attributes.remove(att)
        att = None
    if att is None:
        att = me.color_attributes.new(VCOL_NAME, 'FLOAT_COLOR', 'CORNER')
    me.color_attributes.active_color = att
    me.color_attributes.render_color_index = list(me.color_attributes).index(att)
    return att


def _mesh_arrays(o):
    me = o.data
    nv, nl, npoly, ne = len(me.vertices), len(me.loops), len(me.polygons), len(me.edges)
    co = np.empty(nv * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    m = np.array(world_matrix(o))
    co = co @ m[:3, :3].T + m[:3, 3]
    lv = np.empty(nl, dtype=np.int32)
    me.loops.foreach_get('vertex_index', lv)
    le = np.empty(nl, dtype=np.int32)
    me.loops.foreach_get('edge_index', le)
    ls = np.empty(npoly, dtype=np.int32)
    me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(npoly, dtype=np.int32)
    me.polygons.foreach_get('loop_total', lt)
    pn = np.empty(npoly * 3, dtype=np.float64)
    me.polygons.foreach_get('normal', pn)
    pn = pn.reshape(-1, 3) @ m[:3, :3].T
    pc = np.empty(npoly * 3, dtype=np.float64)
    me.polygons.foreach_get('center', pc)
    pc = pc.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
    pa = np.empty(npoly, dtype=np.float64)
    me.polygons.foreach_get('area', pa)
    pm = np.empty(npoly, dtype=np.int32)
    me.polygons.foreach_get('material_index', pm)
    ev = np.empty(ne * 2, dtype=np.int32)
    me.edges.foreach_get('vertices', ev)
    ev = ev.reshape(-1, 2)
    lp = np.repeat(np.arange(npoly, dtype=np.int32), lt)
    return dict(co=co, lv=lv, le=le, ls=ls, lt=lt, pn=pn, pc=pc, pa=pa, pm=pm, ev=ev, lp=lp)


def _face_curvature(A):
    """Signed integrated mean curvature per face in rad/m (+ convex, - concave)."""
    le, lp = A['le'], A['lp']
    order = np.argsort(le, kind='stable')
    se, sp = le[order], lp[order]
    same = np.nonzero(se[:-1] == se[1:])[0]
    f1, f2, e = sp[same], sp[same + 1], se[same]
    n1, n2 = A['pn'][f1], A['pn'][f2]
    ang = np.arccos(np.clip(np.einsum('ij,ij->i', n1, n2), -1.0, 1.0))
    dc = A['pc'][f2] - A['pc'][f1]
    sign = -np.sign(np.einsum('ij,ij->i', dc, n1 - n2))
    elen = np.linalg.norm(A['co'][A['ev'][e, 0]] - A['co'][A['ev'][e, 1]], axis=1)
    w = ang * sign * elen
    K = np.zeros(len(A['pa']))
    np.add.at(K, f1, w)
    np.add.at(K, f2, w)
    return K / (2.0 * np.maximum(A['pa'], 1e-10))


def _hemisphere(n=32):
    """Deterministic cosine-weighted directions around +Z."""
    k = np.arange(n) + 0.5
    r, a = np.sqrt(k / n), k * 2.399963
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1.0 - k / n)], axis=1)


_HEMI = _hemisphere()


def _center_ao(bvh, center, normal, dist, far, ground_z):
    """Ray-cast AO at a face centre, or None when the centre is inside other geometry."""
    n = Vector(normal)
    p = Vector(center) + n * 1e-4
    hit = bvh.ray_cast(p, n, far)
    if hit[0] is not None and hit[1].dot(n) > 0.05:
        return None
    m = np.array(n.to_track_quat('Z', 'Y').to_matrix())
    blocked = 0
    for d in _HEMI @ m.T:
        if ground_z is not None and d[2] < 0 and (p.z - ground_z) < -d[2] * dist:
            blocked += 1
        elif bvh.ray_cast(p, Vector(d), dist)[0] is not None:
            blocked += 1
    return 1.0 - blocked / len(_HEMI)


def bake_vertex_colors(objs, ao_distance=None, samples=96, ground=True, ground_z=0.0, wear=(10.0, 70.0),
                       cavity=(6.0, 50.0), fix_buried=True):
    """Bake COLOR_0 = (AO, edge wear, cavity dirt, 1) on every mesh object in ``objs``.

    ``ao_distance`` : AO ray length in metres (default ~20 % of the model's largest size).
    ``ground``      : include a ground plane at ``ground_z`` so the base gets contact
                      shadow (turn off for flyers / parts that float).
    ``wear`` / ``cavity`` : curvature range (rad/m) mapped to 0..1; curvature of a cylinder
                      is 1/radius, so the defaults start wearing at r < 10 cm and saturate
                      on anything sharper than a ~1.5 cm radius.
    Robust in background mode; ~2-6 s for a 50k-triangle model on the GPU."""
    t0 = time.time()
    objs = [o for o in aslist(objs) if o.type == 'MESH' and len(o.data.polygons)]
    if not objs:
        return
    scene = bpy.context.scene
    arrays = {o.name: _mesh_arrays(o) for o in objs}
    allco = np.concatenate([a['co'] for a in arrays.values()])
    span = float((allco.max(axis=0) - allco.min(axis=0)).max())
    if ao_distance is None:
        ao_distance = float(np.clip(0.2 * span, 0.12, 2.0))
    for o in objs:
        _ensure_attr(o.data)

    # ---------------- R: Cycles ambient occlusion into the colour attribute
    from .render import _gpu
    prev_engine = scene.render.engine
    scene.render.engine = 'CYCLES'
    _gpu(scene)
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    world = scene.world
    tmp_world = None
    if world is None:
        world = tmp_world = bpy.data.worlds.new('_bake_world')
        scene.world = world
    world.light_settings.distance = ao_distance
    gobj = None
    if ground:
        gm = bpy.data.meshes.new('_bake_ground')
        s = span * 4 + 10
        gm.from_pydata([(-s, -s, ground_z), (s, -s, ground_z), (s, s, ground_z), (-s, s, ground_z)], [], [(0, 1, 2, 3)])
        gobj = bpy.data.objects.new('_bake_ground', gm)
        scene.collection.objects.link(gobj)
    vl = bpy.context.view_layer
    for o in scene.objects:
        o.select_set(False)
    for o in objs:
        o.hide_render = False
        o.select_set(True)
    vl.objects.active = objs[0]
    scene.render.bake.target = 'VERTEX_COLORS'
    ok = True
    try:
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    except Exception as e:  # pragma: no cover - fall back to "no occlusion"
        ok = False
        log('AO bake failed, writing AO = 1:', e)
    for o in objs:
        o.select_set(False)
    if gobj is not None:
        bpy.data.objects.remove(gobj, do_unlink=True)
        bpy.data.meshes.remove(gm)
    if tmp_world is not None:
        scene.world = None
        bpy.data.worlds.remove(tmp_world)
    scene.render.engine = prev_engine

    # ---------------- BVH of the whole model for the buried-corner repair
    bvh = None
    if fix_buried and ok:
        verts, polys, off = [], [], 0
        for o in objs:
            A = arrays[o.name]
            verts.append(A['co'])
            ls, lt, lv = A['ls'], A['lt'], A['lv']
            polys.extend([tuple(int(v) + off for v in lv[s:s + t]) for s, t in zip(ls, lt)])
            off += len(A['co'])
        allv = np.concatenate(verts)
        bvh = BVHTree.FromPolygons([tuple(v) for v in allv], polys, all_triangles=False, epsilon=0.0)

    # ---------------- G / B from curvature, combine, write
    n_fixed = 0
    for o in objs:
        me = o.data
        A = arrays[o.name]
        att = me.color_attributes[VCOL_NAME]
        nl = len(me.loops)
        col = np.empty(nl * 4, dtype=np.float32)
        att.data.foreach_get('color', col)
        col = col.reshape(-1, 4)
        ao = col[:, 0].astype(np.float64) if ok else np.ones(nl)
        lp = A['lp']
        if bvh is not None:
            low = np.nonzero(ao < 0.12)[0]
            buried = np.zeros(nl, dtype=bool)
            pos = A['co'][A['lv']]
            for li in low:
                f = lp[li]
                n = A['pn'][f]
                # nudge off the corner towards the face centre - by millimetres only: 15 % of a long
                # rod would already be outside the collar that buries its end
                d = A['pc'][f] - pos[li]
                p = pos[li] + d * min(0.15, 0.006 / max(np.linalg.norm(d), 1e-9)) + n * 1e-4
                hit = bvh.ray_cast(Vector(p), Vector(n), span * 4)
                if hit[0] is not None and hit[1].dot(Vector(n)) > 0.05:
                    buried[li] = True
            if buried.any():
                # per face: replace buried corners by the darkest visible corner of that face
                vis_min = np.full(len(A['pa']), np.inf)
                np.minimum.at(vis_min, lp[~buried], ao[~buried])
                fix = buried & np.isfinite(vis_min[lp])
                ao[fix] = vis_min[lp][fix]
                n_fixed += int(fix.sum())
            # faces that are dark at every corner but open in the middle (rods between two collars,
            # antennas in their mounts): the corners know nothing, so sample AO at the centre
            f_max = np.zeros(len(A['pa']))
            np.maximum.at(f_max, lp, ao)
            for f in np.nonzero(f_max < 0.12)[0]:
                v = _center_ao(bvh, A['pc'][f], A['pn'][f], ao_distance, span * 4, ground_z if ground else None)
                if v is not None and v > 0.25:
                    ao[A['ls'][f]:A['ls'][f] + A['lt'][f]] = v
                    n_fixed += int(A['lt'][f])
        K = _face_curvature(A)
        g_face = _smoothstep(wear[0], wear[1], K)
        b_face = _smoothstep(cavity[0], cavity[1], -K)
        g = g_face[lp] * _smoothstep(0.12, 0.5, ao)
        b = np.maximum(b_face[lp], 0.9 * _smoothstep(0.3, 0.85, 1.0 - ao))
        # emissive faces stay clean so the engine never dims a light
        names = [s.material.name if s.material else '' for s in o.material_slots]
        em_slots = [i for i, nme in enumerate(names) if is_emissive(nme)]
        if em_slots:
            em = np.isin(A['pm'], em_slots)[lp]
            ao[em], g[em], b[em] = 1.0, 0.0, 0.0
        out = np.stack([ao, g, b, np.ones(nl)], axis=1).astype(np.float32)
        att.data.foreach_set('color', out.ravel())
        me.update()
    log(f'vertex colours baked on {len(objs)} meshes  (AO dist {ao_distance:.2f} m, {n_fixed} buried corners repaired, '
        f'{time.time() - t0:.1f} s)')


def read_vertex_colors(obj):
    """Return the baked colours of a mesh object as an (n_corners, 4) numpy array (or None)."""
    att = obj.data.color_attributes.get(VCOL_NAME)
    if att is None:
        return None
    a = np.empty(len(obj.data.loops) * 4, dtype=np.float32)
    att.data.foreach_get('color', a)
    return a.reshape(-1, 4)
