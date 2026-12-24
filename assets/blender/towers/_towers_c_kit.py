"""Shared helpers of the towers-c set (quake, mortar): the towers-b loft / ring helpers plus a few of our own."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_b_kit import *  # noqa: E402,F401,F403
from _towers_b_kit import annular, arrayed, beacon, channel_sec, lerp, off, polar, ram, rect_sec, strip_sec, Spine, math  # noqa: E402,F401


def arc_strip(r, t, a0, a1, h, z=0.0, step=9.0, **kw):
    """Thin un-bevelled curved strip (paint bands, glow slots) - a tenth of the triangles of ``arc_plate``."""
    o = lathe([(r, z), (r + t, z), (r + t, z + h), (r, z + h)], max(2, int(round((a1 - a0) / step))), closed=True, arc=(a0, a1), mat=kw.pop('mat', 'hull_accent'))
    return xform(o, **kw) if kw else o


def arc_armor(r, th, a0, a1, h, z=0.0, step=8.5, bevel=0.009, **kw):
    """``arc_plate`` with a controlled segment count."""
    return arc_plate(r, th, a0, a1, h, z=z, bevel=bevel, segs=max(3, int(round((a1 - a0) / step))), **kw)


_box = box


def box(size, bevel=0.0, segs=1, **kw):  # noqa: F811
    """lib.box with a single bevel segment by default (44 instead of 108 triangles)."""
    return _box(size, bevel=bevel, segs=segs, **kw)
