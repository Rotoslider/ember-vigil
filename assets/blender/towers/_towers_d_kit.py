"""Shared helpers of the towers-d set (javelin, arc).

``lathe`` wraps lib's: open shells (``cap=False``) have no inside for recalc_face_normals to go by, so
some come out inverted and vanish in the engine (back-face culling; Cycles does not show it).  Here an
open lathe always faces away from its axis."""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
import lib  # noqa: E402
from lib import V, empty, part, xform  # noqa: E402
import _towers_b_kit as _b  # noqa: E402


def lathe(profile, segs=32, **kw):
    place = {k: kw.pop(k) for k in ('loc', 'rot', 'axis', 'spin', 'scale') if k in kw}
    o = lib.lathe(profile, segs, **kw)
    if not kw.get('cap', True) and not kw.get('closed'):
        s = sum(f.area * f.normal.dot(V((f.center.x, f.center.y, 0)).normalized()) for f in o.data.polygons)
        if s < 0:
            o.data.flip_normals()
    return xform(o, **place) if place else o


_b.lathe = lathe                    # beacon() is built from open lathes too


def spinner(name, body, objs, parent, origin, props):
    """``spin*`` as an empty with the mesh below it: a multi-material mesh node is split into children
    called spin*_1, spin*_2 ... by the glTF loader, and the dev viewer would spin those a second time."""
    e = empty(name, origin, parent=parent, props=props)
    part(body, objs, parent=e, origin=origin)
    return e
