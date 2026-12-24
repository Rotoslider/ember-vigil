"""GLB export with the exact settings of docs/ASSET_SPEC.md, followed by a self-check of the
written file (nodes, extras, COLOR_0, axis conversion)."""
import json
import os
import struct

import bpy

from .core import MODELS_DIR, log, world_matrix
from .hier import descendants
from .materials import VCOL_NAME, plain_materials

__all__ = ['export_glb', 'inspect_glb']


def inspect_glb(path):
    """Parse a GLB and return a summary dict: node names, extras, triangle count, whether
    every primitive has COLOR_0, materials, file size."""
    with open(path, 'rb') as f:
        data = f.read()
    magic, _ver, _length = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF':
        raise ValueError('not a GLB file')
    clen, ctype = struct.unpack_from('<I4s', data, 12)
    js = json.loads(data[20:20 + clen].decode('utf-8'))
    nodes = js.get('nodes', [])
    acc = js.get('accessors', [])
    tris = 0
    prims = 0
    with_color = 0
    color_type = None
    for m in js.get('meshes', []):
        for p in m.get('primitives', []):
            prims += 1
            if 'indices' in p:
                tris += acc[p['indices']]['count'] // 3
            else:
                tris += acc[p['attributes']['POSITION']]['count'] // 3
            if 'COLOR_0' in p.get('attributes', {}):
                with_color += 1
                a = acc[p['attributes']['COLOR_0']]
                color_type = (a.get('componentType'), a.get('type'), a.get('normalized', False))
    roots = [nodes[i]['name'] for i in js['scenes'][js.get('scene', 0)]['nodes']]
    # world translations (translation-only chains are all we export)
    world = {}

    def walk(i, off):
        n = nodes[i]
        t = n.get('translation', [0, 0, 0])
        w = [off[0] + t[0], off[1] + t[1], off[2] + t[2]]
        world[n['name']] = w
        for c in n.get('children', []):
            walk(c, w)
    for i in js['scenes'][js.get('scene', 0)]['nodes']:
        walk(i, [0, 0, 0])
    return {
        'path': path, 'bytes': len(data), 'roots': roots, 'nodes': [n.get('name') for n in nodes],
        'extras': {n['name']: n['extras'] for n in nodes if 'extras' in n},
        'triangles': tris, 'primitives': prims, 'primitives_with_color': with_color, 'color_accessor': color_type,
        'materials': [m.get('name') for m in js.get('materials', [])], 'world': world,
        'has_rotation': [n['name'] for n in nodes if 'rotation' in n], 'has_scale': [n['name'] for n in nodes if 'scale' in n],
    }


def export_glb(root, name=None, out_dir=None, check=True):
    """Export the tree under ``root`` to ``public/models/<name>.glb``.

    Settings per ASSET_SPEC: GLB, +Y up (Blender -Y forward becomes three.js +Z), modifiers
    applied, vertex colours on (COLOR_0), custom properties as glTF ``extras``, no
    animation / cameras / lights.  Custom props starting with ``_`` are library-internal and
    stripped.  With ``check`` the written file is parsed and verified; raises ``RuntimeError``
    if nodes, extras, colours or the axis conversion are wrong.  Returns the file path."""
    name = name or root.name
    out_dir = out_dir or MODELS_DIR
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f'{name}.glb')
    objs = descendants(root)
    expect_extras = {}
    has_color = True
    for o in objs:
        for k in [k for k in o.keys() if k.startswith('_')]:
            del o[k]
        keys = [k for k in o.keys()]
        if keys:
            expect_extras[o.name] = {k: o[k] for k in keys}
        if o.type == 'MESH':
            me = o.data
            me.name = o.name
            for k in [k for k in me.keys() if k.startswith('_')]:
                del me[k]
            att = me.color_attributes.get(VCOL_NAME)
            if att is None:
                has_color = False
            else:
                me.color_attributes.active_color = att
                me.color_attributes.render_color_index = list(me.color_attributes).index(att)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    plain_materials(True)
    try:
        bpy.ops.export_scene.gltf(
            filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
            export_extras=True, export_animations=False, export_cameras=False, export_lights=False,
            export_skins=False, export_morph=False, export_normals=True, export_tangents=False,
            export_materials='EXPORT', export_vertex_color='ACTIVE', export_all_vertex_colors=False,
            export_active_vertex_color_when_no_material=True, export_texcoords=True,
        )
    finally:
        plain_materials(False)
        for o in objs:
            o.select_set(False)
    info = inspect_glb(path)
    if check:
        problems = []
        if info['roots'] != [name] and info['roots'] != [root.name]:
            problems.append(f'scene roots are {info["roots"]}, expected ["{root.name}"]')
        missing = [o.name for o in objs if o.name not in info['nodes']]
        if missing:
            problems.append(f'nodes missing from the GLB: {missing}')
        for n, ex in expect_extras.items():
            got = info['extras'].get(n)
            if got is None or any(k not in got for k in ex):
                problems.append(f'extras missing on node {n}: expected {ex}, got {got}')
        if has_color and info['primitives_with_color'] != info['primitives']:
            problems.append(f'only {info["primitives_with_color"]}/{info["primitives"]} primitives carry COLOR_0')
        if info['has_scale']:
            problems.append(f'nodes with scale in the GLB: {info["has_scale"]}')
        # axis conversion: Blender (x, y, z) must arrive as glTF (x, z, -y)
        for o in objs:
            w = world_matrix(o).translation
            g = info['world'].get(o.name)
            if g is None:
                continue
            if abs(g[0] - w.x) > 1e-4 or abs(g[1] - w.z) > 1e-4 or abs(g[2] + w.y) > 1e-4:
                problems.append(f'axis conversion mismatch on {o.name}: blender {tuple(round(c, 4) for c in w)} -> gltf {g}')
                break
        if problems:
            raise RuntimeError('GLB self-check failed for ' + path + ':\n  ' + '\n  '.join(problems))
    log(f'exported {path}  ({info["bytes"] / 1024:.0f} kB, {info["triangles"]:,} tris, {len(info["nodes"])} nodes, '
        f'{info["primitives"]} primitives, COLOR_0 {"yes" if info["primitives_with_color"] else "NO"} {info["color_accessor"]})')
    return path
