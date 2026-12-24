"""Ember core  ->  public/models/ember_core.glb     (0.8 m; origin at the CENTRE of the sun, it floats)

A captive sun in a three-axis jeweller's gimbal: gilded outer ring with ember inlays, white middle ring, fine inner ring
carrying a geodesic filigree.

    .tools/blender/blender -b --python assets/blender/misc/ember_core.py

    ember_core
    |- core                     the sun (material ember): softly granulated sphere + prominences
    |- spin_cage_outer {Z}      -> gimbal_mid   -> spin_cage_mid {X}
    |                           -> gimbal_inner -> spin_cage_inner {Y}
    |- hit_center, fx_main      sun centre
"""
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hearth_util import *  # noqa: E402,F401,F403


def jewel_ring(R, w, th, segs, jewels, plates, body, trim, plate_mat, axis, spin=0.0, gem='ember'):
    """Ring around ``axis`` with raised rims, a waist that carries faceted gems in bezels, and pivots on local X."""
    h = w / 2
    P = [lathe([(R - th / 2, -h * .7), (R - th * .2, -h, .001), (R + th / 2, -h, .002), (R + th / 2, -h * .66), (R + th * .12, -h * .55), (R + th * .12, h * .55),
                (R + th / 2, h * .66), (R + th / 2, h, .002), (R - th * .2, h, .001), (R - th / 2, h * .7)], segs, fillet_segs=1, closed=True, mat=body)]
    for s in (-1, 1):                                       # beaded rims
        P.append(torus(R + th * .42, th * .15, segs, 4, loc=(0, 0, s * h * .84), mat=trim))
    step = 360.0 / (jewels or 1)
    for k in range(jewels):
        a = (k + .5) * step
        c, sn = math.cos(math.radians(a)), math.sin(math.radians(a))
        r0 = R + th * .10
        P.append(tube(h * .50, h * .30, th * .62, segs=10, axis=(c, sn, 0), loc=(c * (r0 + th * .3), sn * (r0 + th * .3), 0), mat=trim))
        P.append(lathe([(0, 0), (h * .34, 0), (h * .34, th * .35), (h * .18, th * .62), (0, th * .62)], 8, axis=(c, sn, 0), loc=(c * r0, sn * r0, 0), smooth=10, mat=gem))
        if plates:
            a0, a1 = a + step * .16, a + step * .84
            P.append(lathe([(R + th * .05, -h * .5), (R + th * .40, -h * .5, th * .1), (R + th * .40, h * .5, th * .1), (R + th * .05, h * .5)], 5, fillet_segs=1,
                           closed=True, arc=(a0, a1), mat=plate_mat))
    for sx in (-1, 1):                                      # trunnions: turned cap outside, pin reaching in to the next ring
        P.append(lathe([(0, 0), (h * .95, 0), (h * .95, th * .55, th * .12), (h * .62, th * .75), (h * .62, th * 1.1, th * .1), (h * .25, th * 1.35), (0, th * 1.35)], 14,
                       fillet_segs=1, axis=(sx, 0, 0), loc=(sx * (R + th * .1), 0, 0), mat=trim))
        P.append(lathe([(0, 0), (h * .6, 0), (h * .6, th * .4), (h * .25, th * .7), (0, th * .7)], 10, axis=(-sx, 0, 0), loc=(sx * (R - th * .3), 0, 0), mat=trim))
    o = join(P)
    xform(o, spin=spin)
    return xform(o, axis=axis)


def lattice(R, r):
    """Geodesic containment lattice: fine gilded struts that read as filigree against the sun."""
    m = ico(R, 2)
    co = [v.co.copy() for v in m.data.vertices]
    P = [cylinder(r, segs=4, between=(co[e.vertices[0]], co[e.vertices[1]])) for e in m.data.edges]
    P += [ico(r * 2.4, 1, loc=c, smooth=180) for c in co]
    delete(m)
    o = join(P)
    assign(o, 'copper')
    return o


def sun():
    s = ico(.168, 4, smooth=180, mat='ember')
    displace(s, strength=.005, scale=.05, seed=3, octaves=2)
    S = [s]
    rnd = random.Random(11)
    for k in range(7):
        z = 1 - 2 * (k + .5) / 7
        a = k * 2.399963
        d = Vector((math.sqrt(1 - z * z) * math.cos(a), math.sqrt(1 - z * z) * math.sin(a), z))
        t = d.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))).normalized()
        h, w = rnd.uniform(.196, .208), rnd.uniform(.03, .055)
        pts = [(d * .155 - t * w * 1.3), d * h * .93 - t * w, d * h, d * h * .93 + t * w, (d * .155 + t * w * 1.3)]
        S.append(pipe(pts, lambda u: .0085 - .0045 * math.sin(math.pi * u), segs=5, curve=True, samples=4, smooth=180, mat='ember'))
    return S


if __name__ == '__main__':
    reset_scene(seed=11)
    signature(0xffa53a)
    r = root('ember_core')
    part('core', sun(), parent=r)
    outer = part('spin_cage_outer', jewel_ring(.360, .078, .034, 52, 8, True, 'copper', 'metal_bare', 'ceramic', (0, 1, 0), 90), parent=r, props={'axis': 'Z', 'speed': 0.9})
    mid = part('spin_cage_mid', jewel_ring(.306, .054, .026, 44, 6, True, 'metal_bare', 'copper', 'ceramic', (0, 0, 1)), parent=empty('gimbal_mid', parent=outer),
               props={'axis': 'X', 'speed': -1.4})
    part('spin_cage_inner', [jewel_ring(.262, .036, .020, 40, 0, False, 'copper', 'metal_bare', 'copper', (1, 0, 0)), lattice(.222, .0034)], parent=empty('gimbal_inner', parent=mid),
         props={'axis': 'Y', 'speed': 2.0})
    empty('hit_center', parent=r, size=.05)
    empty('fx_main', parent=r, size=.05)
    finish(r, 'ember_core', kind='misc', ground=False, focus=(0, 0, 0), zoom=1.7, views=('hero', dict(VIEWS['side'], yaw=60), 'top', 'detail'))
