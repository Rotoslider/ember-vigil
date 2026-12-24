"""Projectiles  ->  public/models/projectile_shell.glb, projectile_missile.glb     (nose along -Y, origin at the centre of mass)

    .tools/blender/blender -b --python assets/blender/misc/projectiles.py [-- --only shell]

    projectile_shell                          projectile_missile
    |- casing       cage, nose, tail          |- missile       airframe, strakes, fins
    |- glow_plasma  emissive_primary charge   |- glow_nozzle   exhaust disc, seeker ring, status slots
    |- spin_fuse    {Y} turbine collar        `- fx_main       nozzle exit
    `- fx_main      tail vent
Everything is modelled nose-up along +Z and laid down onto -Y at the end.
"""
import functools
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hearth_util import *  # noqa: E402,F401,F403
import lib.pipeline as _pipeline  # noqa: E402


# On parts this small every vertex sits on a sharp edge, so the default wear range bleaches the thin accent inlays completely.
_pipeline.bake_vertex_colors = functools.partial(bake_vertex_colors, wear=(70.0, 200.0))


def lay(o):
    """+Z (nose) -> -Y (forward)."""
    return xform(o, rot=(90, 0, 0))


def shell():
    """Mortar plasma shell, 0.5 m: a glowing charge gripped by four armoured staves between a fused nose and a finned tail."""
    S = [lathe([(0, .262), (.016, .258), (.022, .246), (.022, .232), (.034, .228, .003), (.062, .190, .01), (.088, .150, .006), (.094, .138, .003), (.094, .122, .003), (.070, .116), (0, .116)],
               28, fillet_segs=2, mat='metal_dark'),
         lathe([(0, -.112), (.074, -.112), (.098, -.118, .003), (.098, -.138, .003), (.088, -.146), (.066, -.186, .006), (.060, -.196), (.060, -.206), (.068, -.212, .003), (.068, -.236, .003), (.046, -.238), (.040, -.205), (0, -.205)],
               28, fillet_segs=2, mat='metal_dark'),
         tube(.0975, .088, .007, segs=28, loc=(0, 0, .130), mat='metal_bare'), tube(.101, .09, .007, segs=28, loc=(0, 0, -.128), mat='metal_bare'),
         bolt_circle(.0795, 8, r=.0055, loc=(0, 0, .163), start=22)]
    R = Rib([(.090, -.142), (.118, -.085), (.127, 0), (.118, .085), (.088, .150)], 8)
    st = [R.plate(0, 1, lambda t: .034 + .018 * math.sin(math.pi * t), -.012, .004, .004, 9, mat='metal_dark'),
          R.plate(.10, .47, lambda t: .046 + .020 * math.sin(math.pi * t), .002, .015, .004, 4, mat='hull_primary'),
          R.plate(.53, .90, lambda t: .046 + .020 * math.sin(math.pi * t), .002, .015, .004, 4, mat='hull_primary'),
          R.plate(.60, .82, .020, .010, .0178, .002, 2, mat='hull_accent'), R.plate(.18, .40, .012, .010, .0178, .002, 2, mat='metal_dark')]
    st += [bolt(.0055, loc=R.pt(t, .014, 0), axis=R.normal(t)) for t in (.135, .865)]
    st += [cylinder(.0085, .058, segs=8, axis=(0, 1, 0), loc=R.pt(.5, .003), mat='metal_bare')]
    st = join(st)
    radial_array(st, 4, start=45)
    S.append(st)
    fin = [extrude_polygon([(.055, -.150), (.092, -.150), (.132, -.205), (.132, -.252), (.108, -.252), (.060, -.222)], .010, plane='XZ', fillet=.004, fillet_segs=2, bevel=.003, segs=1, mat='hull_primary'),
           extrude_polygon([(.100, -.186), (.126, -.216), (.126, -.238), (.100, -.226)], .0125, plane='XZ', mat='hull_accent')]
    fin = join(fin)
    radial_array(fin, 4)
    S.append(fin)
    G = [lathe([(0, -.114), (.062, -.112), (.088, -.070), (.099, 0), (.088, .070), (.062, .114), (0, .118)], 28, fillet=.02, fillet_segs=3, smooth=180, mat='emissive_primary'),
         lathe([(0, -.206), (.040, -.206), (.034, -.226), (0, -.232)], 16, mat='emissive_primary'),
         tube(.0235, .018, .008, segs=16, loc=(0, 0, .239), mat='emissive_primary')]
    T = [lathe([(.060, .186), (.076, .186, .003), (.072, .200, .003), (.056, .200)], 24, fillet_segs=1, closed=True, mat='metal_bare')]
    b = box((.012, .005, .012), loc=(.077, 0, .191), rot=(0, 0, 24), mat='metal_bare')
    T.append(radial_array(b, 12) or b)
    return S, G, T


def missile():
    """Javelin missile, 1.0 m: glass seeker, banded white airframe, long strakes, canards and folding tail fins."""
    r = .058
    S = [lathe([(.030, .462), (.040, .448), (.0505, .405, .01), (.0555, .372), (.0555, .366), (r, .364, .001), (r, .20)], 28, cap=False, mat='hull_primary'),
         lathe([(0, .500), (.012, .497), (.023, .486), (.030, .470), (.031, .458), (0, .458)], 24, smooth=60, mat='glass_dark'),
         lathe([(.028, .468), (.0355, .464, .002), (.040, .449, .002), (.034, .444)], 24, fillet_segs=1, cap=False, mat='metal_bare'),
         lathe([(r - .004, .205), (r - .004, .190), (r + .003, .188, .001), (r + .003, .160, .001), (r - .004, .158), (r - .004, .146)], 28, cap=False, mat='metal_dark'),
         lathe([(r, .150), (r, -.10), (r - .004, -.102), (r - .004, -.112), (r, -.114), (r, -.26)], 28, cap=False, mat='hull_primary'),
         lathe([(r + .0015, .130), (r + .0015, .092)], 28, cap=False, mat='hull_accent'), lathe([(r + .0015, .083), (r + .0015, .074)], 28, cap=False, mat='hull_accent'),
         lathe([(r - .002, -.255), (r + .006, -.260, .002), (r + .006, -.292, .002), (r, -.300), (r - .002, -.400, .004), (r - .012, -.418), (.040, -.418), (.040, -.390)], 28, fillet_segs=2, cap=False, mat='metal_dark'),
         lathe([(.034, -.395), (.030, -.420), (.040, -.462, .004), (.047, -.498, .002), (.043, -.500), (.034, -.460), (.022, -.428), (0, -.420)], 24, fillet_segs=1, mat='metal_heat'),
         ring_fins(.028, .046, 3, .010, segs=20, loc=(0, 0, -.432), mat='metal_dark')]
    for z in (.340, .030, -.235):
        b = bolt(.0042, axis=(1, 0, 0), loc=(r - .0008, 0, z), mat='metal_bare')
        radial_array(b, 8, start=22.5)
        S.append(b)
    q = [extrude_polygon([(r - .006, .035), (r + .006, .020), (r + .030, -.03), (r + .030, -.205), (r + .012, -.235), (r - .006, -.235)], .007, plane='XZ', fillet=.003, fillet_segs=1, bevel=.002, segs=1, mat='hull_secondary'),
         extrude_polygon([(r + .018, -.045), (r + .0262, -.055), (r + .0262, -.195), (r + .018, -.195)], .0095, plane='XZ', mat='hull_accent'),
         # canard on its hinge drum
         cylinder(.0095, .016, segs=12, bevel=.002, bevel_segs=1, axis=(1, 0, 0), loc=(r + .006, 0, .174), mat='metal_bare'),
         extrude_polygon([(r + .008, .194), (r + .050, .160), (r + .050, .148), (r + .008, .150)], .0065, plane='XZ', bevel=.002, segs=1, mat='hull_primary'),
         # tail fin: root shoe, hinge pin, swept blade, coloured tip
         box((.014, .022, .115), bevel=.003, segs=1, loc=(r + .008, 0, -.345), mat='metal_dark'),
         cylinder(.0055, .108, segs=10, loc=(r + .017, 0, -.345), mat='metal_bare'),
         extrude_polygon([(r + .014, -.292), (r + .100, -.375), (r + .100, -.435), (r + .082, -.440), (r + .014, -.398)], .009, plane='XZ', fillet=.004, fillet_segs=2, bevel=.003, segs=1, mat='hull_primary'),
         extrude_polygon([(r + .080, -.3585), (r + .0985, -.3765), (r + .0985, -.4335), (r + .080, -.4375)], .0112, plane='XZ', mat='hull_accent'),
         extrude_polygon([(r + .026, -.325), (r + .062, -.362), (r + .062, -.385), (r + .026, -.372)], .0108, plane='XZ', mat='metal_dark')]
    q = join(q)
    radial_array(q, 4, start=45)
    S.append(q)
    for a in (0, 180):                                      # cable raceways with clips
        t = [box((.012, .017, .40), bevel=.003, segs=1, loc=(r + .003, 0, -.05), mat='metal_dark')]
        t += [box((.015, .021, .010), loc=(r + .003, 0, z), mat='metal_bare') for z in (.11, .01, -.09, -.19)]
        S.append(xform(join(t), rot=(0, 0, a)))
    G = [lathe([(0, -.424), (.024, -.432), (.033, -.462), (.026, -.480), (0, -.488)], 20, smooth=120, mat='emissive_primary'),
         tube(r - .0015, r - .006, .010, segs=28, loc=(0, 0, .151), mat='emissive_primary'),
         tube(.0345, .030, .0035, segs=24, loc=(0, 0, .4685), mat='emissive_primary')]
    g = box((.004, .009, .040), loc=(r, 0, -.180), mat='emissive_primary')
    g = join([g, box((.004, .009, .040), loc=(r, 0, .285), mat='emissive_primary')])
    xform(g, rot=(0, 0, 90))
    radial_array(g, 2)
    return S, G + [g]


if __name__ == '__main__':
    if wants('projectile_shell'):
        reset_scene(seed=1)
        signature(0x2effb8)
        r = root('projectile_shell')
        S, G, T = shell()
        part('casing', lay(join(S)), parent=r)
        part('glow_plasma', lay(join(G)), parent=r)
        part('spin_fuse', lay(join(T)), parent=r, origin=(0, -.19, 0), props={'axis': 'Y', 'speed': 14.0})
        empty('fx_main', (0, .24, 0), parent=r, size=.05)
        finish(r, 'projectile_shell', kind='misc', ground=False, focus=(0, 0, 0), zoom=1.5)
    if wants('projectile_missile'):
        reset_scene(seed=2)
        signature(0xffd23a)
        r = root('projectile_missile')
        S, G = missile()
        S = join(S)
        clean(S, 1e-5)
        part('missile', lay(S), parent=r)
        part('glow_nozzle', lay(join(G)), parent=r)
        empty('fx_main', (0, .495, 0), parent=r, size=.05)
        rear = dict(VIEWS['rear'], label='REAR 3/4')
        finish(r, 'projectile_missile', kind='misc', ground=False, focus=(0, .33, 0), zoom=2.6, views=('hero', 'side', 'top', dict(VIEWS['detail'], yaw=140, pitch=20, focus=(0, .33, 0), zoom=2.6)))
