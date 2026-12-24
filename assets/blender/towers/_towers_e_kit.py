"""Shared helpers of the towers-e set (beacon, dronebay, drone_warden).  World metres, degrees."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_b_kit import *  # noqa: E402,F401,F403


def slit(w, h, center=(0.0, 0.0), k=None):
    """Elongated hexagon outline - slits, inlays, ports."""
    k = h * 0.5 if k is None else k
    cx, cy = center
    return [(cx - w / 2, cy), (cx - w / 2 + k, cy - h / 2), (cx + w / 2 - k, cy - h / 2), (cx + w / 2, cy),
            (cx + w / 2 - k, cy + h / 2), (cx - w / 2 + k, cy + h / 2)]


def ngon(r, n, start=0.0):
    """Regular outline whose first corner sits at ``start`` degrees."""
    return [(r * math.cos(math.radians(start + 360 / n * i)), r * math.sin(math.radians(start + 360 / n * i))) for i in range(n)]


def inlay(w, h, k=0.02, glow=False, bed='metal_dark', mat='hull_accent', **kw):
    """Signature inlay on z = 0 (long side along local X): dark bed with a raised colour (or light) bar."""
    P = [armor_plate(slit(w, h, k=k), 0.008, 0.003, segs=1, mat=bed),
         armor_plate(slit(w - 0.022, h - 0.02, k=max(0.002, k - 0.008)), 0.013, 0.003, segs=1, mat='emissive_primary' if glow else mat)]
    return xform(join(P), **kw)


def place(objs, **kw):
    """xform a list of loose parts as one object."""
    return xform(join(objs), **kw)


def strut(p0, p1, r=0.03, segs=8, mat='metal_dark', **kw):
    return cylinder(r, between=(p0, p1), segs=segs, mat=mat, **kw)


def tame_bake(rules):
    """Make ``finish`` clamp the baked vertex colours of selected faces: thin inlays and sliver-shaped parts have nothing but
    edge / crevice vertices, so the raw bake bleaches or soots them completely.
    ``rules``: [(node-name prefix, material or None, ao_min, wear_max, dirt_max), ...]"""
    import numpy as np
    import lib.pipeline as pl

    def bake(objs, **kw):
        r = bake_vertex_colors(objs, **kw)
        for o in objs:
            hit = [x for x in rules if o.name.startswith(x[0])]
            if not hit:
                continue
            me = o.data
            att = me.color_attributes['Col']
            col = np.empty(len(me.loops) * 4, dtype=np.float32)
            att.data.foreach_get('color', col)
            col = col.reshape(-1, 4)
            tot = np.empty(len(me.polygons), dtype=np.int32)
            idx = np.empty(len(me.polygons), dtype=np.int32)
            me.polygons.foreach_get('loop_total', tot)
            me.polygons.foreach_get('material_index', idx)
            lm = np.repeat(idx, tot)
            for _, m, ao, wear, dirt in hit:
                sel = np.ones(len(lm), bool) if m is None else np.isin(lm, [i for i, x in enumerate(me.materials) if x and x.name == m])
                col[sel, 0] = np.maximum(col[sel, 0], ao)
                col[sel, 1] = np.minimum(col[sel, 1], wear)
                col[sel, 2] = np.minimum(col[sel, 2], dirt)
            att.data.foreach_set('color', col.ravel())
            me.update()
        return r
    pl.bake_vertex_colors = bake
