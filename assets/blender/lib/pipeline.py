"""The one call that ends every model script: validate -> normals -> bake -> export -> sheet."""
import sys
import time

import bpy

from .core import cli_args, log
from .export import export_glb
from .hier import descendants, meshes_of
from .ops import shade, tri_count, weighted_normals
from .render import render_contact_sheet, render_vertex_colors
from .validate import validate
from .vcolor import bake_vertex_colors

__all__ = ['finish', 'wants', 'prepare']


def wants(name):
    """True unless the script was started with ``-- --only <substr>`` and ``name`` does not
    contain it.  Use it to skip marks / variants while iterating:
    ``for mk in (1, 2, 3): if wants(f'tower_sentry_mk{mk}'): ...``"""
    only = cli_args()['only']
    return only is None or only in name


def prepare(root):
    """Final mesh hygiene: drop unused material slots, make sure everything is shaded, bake
    weighted normals.  ``finish`` calls this; call it yourself before a WIP ``render_view``."""
    ms = meshes_of(root)
    for o in ms:
        me = o.data
        used = sorted({p.material_index for p in me.polygons})
        if len(used) < len(me.materials):
            remap = {old: new for new, old in enumerate(used)}
            mats = [me.materials[i] for i in used]
            idx = [remap[p.material_index] for p in me.polygons]
            me.materials.clear()
            for m in mats:
                me.materials.append(m)
            me.polygons.foreach_set('material_index', idx)
        if '_smooth' not in o:
            shade(o)
        me.name = o.name
    weighted_normals(ms)
    return root


def finish(root, name=None, kind='tower', size=None, budget=None, ground=True, focus=None, zoom=None, views=None,
           strict=True):
    """Finish a model: hygiene + weighted normals, ``validate`` against the spec, bake vertex
    colours, export ``public/models/<name>.glb`` and render ``assets/previews/<name>.png``.

    Exits Blender with status 1 on hard spec violations (``strict=False`` returns instead).
    ``kind`` / ``size`` / ``budget`` go to ``validate``; ``ground=False`` bakes AO without a
    ground plane (flyers); ``focus`` / ``zoom`` aim the detail tile; ``views`` overrides the
    four tiles.  Command-line switches after ``--``: ``--no-render``, ``--no-bake``,
    ``--out <dir>``, ``--only <substr>`` (see ``wants``), ``--vcol``, ``--samples n``.
    Returns a dict with the output paths and the problem list."""
    t0 = time.time()
    args = cli_args()
    name = name or root.name
    prepare(root)
    problems = validate(root, kind, size=size, budget=budget)
    errors = [p for p in problems if p.level == 'ERROR']
    if errors:
        log(f'{name}: {len(errors)} hard spec violation(s) - not exported')
        if strict:
            sys.stdout.flush()
            sys.exit(1)
        return {'name': name, 'problems': problems, 'glb': None, 'preview': None}
    ms = meshes_of(root)
    if args['bake']:
        bake_vertex_colors(ms, ground=ground)
    glb = export_glb(root, name, out_dir=args['out'])
    sheet = None
    if args['render']:
        kw = {}
        if views or args['views']:
            kw['views'] = tuple(args['views'] or views)
        if args['samples']:
            kw['samples'] = args['samples']
        sheet = render_contact_sheet(root, name, out_dir=args['out'], focus=focus, zoom=zoom, **kw)
        if args['vcol']:
            render_vertex_colors(root, name, out_dir=args['out'])
    log(f'finished {name}: {tri_count(ms):,} tris in {time.time() - t0:.1f} s')
    return {'name': name, 'problems': problems, 'glb': glb, 'preview': sheet, 'triangles': tri_count(ms)}
