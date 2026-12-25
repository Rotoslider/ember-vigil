# Blender asset library — how to make EMBER VIGIL models

Every model is a Python script: `assets/blender/{towers,enemies,kit,props,misc}/<name>.py` → `public/models/*.glb` +
`assets/previews/*.png` (pictures for you to look at; git ignores that folder). The contract (names, pivots, materials, budgets) is [docs/ASSET_SPEC.md](../../docs/ASSET_SPEC.md).
Reference script: [towers/sentry.py](towers/sentry.py).

```bash
B=.tools/blender/blender
$B -b --python assets/blender/towers/sentry.py                                   # all marks, into the repo
$B -b --python assets/blender/towers/sentry.py -- --only mk3 --out /tmp/scratch  # iterate: one mark, outside the repo
node tools/build-models.mjs --only sentry        # same, with pass/fail summary (no filter = every model, 4 in parallel)
node tools/shot.mjs "/dev/viewer.html?model=tower_sentry_mk3&yaw=35&pitch=40" out.png --size 1280x720   # in-engine (&rig=1 shows pivots)
```

Switches after `--` (handled by `wants` / `finish`): `--only <substr>`, `--out <dir>`, `--no-render`, `--no-bake`, `--views hero,back`
(any of hero side top detail front back rear low plan), `--samples n`, `--vcol` (also render the baked AO / wear / dirt channels).
A tower mark takes 10-35 s end to end.

## Script template (copy this)

```python
"""Example tower -> public/models/tower_example_mk{1,2,3}.glb"""
import os, sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *

CFG = {1: dict(r=0.34, fins=4), 2: dict(r=0.38, fins=6), 3: dict(r=0.42, fins=8)}   # all that differs between marks

def build(mk):
    c = CFG[mk]
    r = root(f'tower_example_mk{mk}')
    # 1. model everything in WORLD space, collecting loose parts in lists
    S = [lathe([(0, 0), (1.62, 0, .02), (1.62, .14, .02), (1.5, .14), (1.05, .5, .03), (0.8, .56), (0, .56)], 48, mat='hull_secondary')]
    for a in (45, 135, 225, 315):
        S.append(arc_plate(1.445, 0.04, a - 40, a + 40, 0.28, z=0.18, r_top=1.095, bevel=0.01, mat='hull_primary'))
    S.append(bolt_circle(1.555, 16, r=0.016, loc=(0, 0, 0.14)))
    # 2. part() joins a list into ONE named node, sets its pivot, parents it
    part('base', S, parent=r)
    core = tapered_box((0.9, 1.1, 0.9), top=(0.7, 0.75), loc=(0, 0, 1.05), mat='hull_secondary')
    plates = face_plates(core, inset=0.03, thickness=0.03, chamfer=0.01, cut=0.05, mat='hull_primary')   # before the bevel!
    bevel_edges(core, 0.016, 2)
    T = [core, plates, ring_fins(c['r'], c['r'] + 0.07, c['fins'], 0.045, loc=(0, 0, 1.85), mat='metal_dark')]
    T.append(cylinder(c['r'], 0.8, segs=32, bevel=0.02, loc=(0, 0, 1.85), mat='metal_heat'))
    yaw = part('yaw', T, parent=r, origin=(0, 0, 0.56))
    part('glow_core', sphere(c['r'] * 0.8, 24, 12, loc=(0, 0, 2.4), mat='emissive_primary'), parent=yaw, origin=(0, 0, 2.4))
    ring = torus(c['r'] + 0.12, 0.025, loc=(0, 0, 2.4), mat='metal_bare')
    ring = join([ring, box((0.12, 0.08, 0.1), bevel=0.01, loc=(c['r'] + 0.12, 0, 2.4), mat='hull_accent')])
    part('spin_ring', ring, parent=yaw, origin=(0, 0, 2.4), props={'axis': 'Z', 'speed': 1.5})
    empty('fx_main', (0, 0, 2.4), parent=yaw)
    return r

if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_example_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0xff7a30)                     # preview tint of hull_accent + emissive_primary (engine tints at runtime)
        finish(build(mk), name, kind='tower')   # validate -> bake -> export -> contact sheet; exit 1 on spec violations
```

### Enemy rig template (pivots at joints, two-segment legs)

```python
"""Example enemy -> public/models/enemy_example.glb"""
import os, sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from lib import *

reset_scene(seed=1)
r = root('enemy_example')
B = [blob([(0, 0, .55, .24), (0, .3, .56, .2), (0, -.25, .55, .17)], resolution=0.035, tris=1200, mat='chitin_mid')]
B += [crystal_cluster(5, .05, .35, seed=2, bevel=0.004, loc=(0, .2, .72), rot=(-15, 0, 0))]
for plate, joint in shell_segments(3, .34, .5, .2, mat='chitin_dark'):
    B.append(xform(plate, loc=(0, -.3, .62)))
body = part('body', B, parent=r, origin=(0, 0, .55))
part('head', [blob([(0, -.36, .54, .12), (0, -.5, .5, .13), (0, -.62, .46, .09)], resolution=0.025, tris=700, mat='chitin_dark'),
              sphere(.03, 10, 6, loc=(.05, -.63, .5), mat='eye'), sphere(.03, 10, 6, loc=(-.05, -.63, .5), mat='eye')],
     parent=body, origin=(0, -.4, .52))
for i, y in ((1, -.2), (2, .3)):
    for side, sx in (('L', 1), ('R', -1)):      # faces -Y, so its LEFT side is +X
        hip, knee, tip = (sx * .12, y, .54), (sx * .5, y, .62), (sx * .62, y, 0)
        a = part(f'leg_{side}{i}_a', limb(hip, knee, .06, .045, mat='chitin_dark'), parent=body, origin=hip)
        b = part(f'leg_{side}{i}_b', limb(knee, tip, .045, .015, mat='chitin_light'), parent=a, origin=knee)
        empty(f'leg_{side}{i}_tip', tip, parent=b)
empty('core_anchor', (0, .1, .95), parent=body)
empty('hit_center', (0, 0, .55), parent=body)
finish(r, kind='enemy', size='small')           # size class: small | medium | large | huge | boss
```

`kind` is `tower | enemy | kit | prop | landmark | misc`. `finish(..., focus=(x, y, z), zoom=2.3)` aims the DETAIL tile;
`ground=False` for flyers (no contact shadow in the AO); `budget=(lo, hi)` overrides the triangle budget.
What blocks an export: wrong root / node names, missing required nodes, unapplied scale or rotation, non-palette materials, over budget,
footprint / height, geometry not on z = 0 (towers) or below it (enemies), missing or wrong custom props. Warnings do not block — read them anyway.

## API cheat-sheet

`from lib import *` gives you everything. Metres and **degrees** everywhere; models face **−Y**, up is **+Z**.

**Placement keywords** (`**kw`) accepted by every primitive and kit part:
`loc=(x,y,z)`, `rot=(x,y,z)`, `axis=(x,y,z)` (aim the part's local +Z along this vector — use it instead of `rot` for anything mounted on a
surface), `spin=deg` (turn about local +Z first), `scale`, `mat='palette_name'`, `name`, `smooth=deg` (sharp-edge angle: 180 = fully smooth, 0 = faceted).
Parts are modelled sitting on local z = 0 or centred on it, as described; transforms are baked into the vertices, so the object stays at identity.

```python
bolt_circle(0.2, 8, r=0.012, loc=(0, -0.5, 1.2), axis=(0, -1, 0))        # flange bolts on a front-facing plate
lathe([(0, 0), (0.2, 0, 0.01), (0.2, 0.4, 0.02), (0.1, 0.5), (0, 0.5)])  # (radius, z, corner_radius) = free perfect bevels
cut(plate, [cylinder(0.05, 1, loc=(0, 0, 0.2))], mat='carbon')           # boolean hole with dark walls
xform(obj, loc=(0, 0, 1), rot=(0, 90, 0))                                # move finished geometry
```

### Scene and placement

| Function | What it does |
|---|---|
| `reset_scene(seed=0)` | Wipe Blender to an empty factory scene (metric, 1 unit = 1 m) and seed all RNGs. Call this at the top of every build (and between marks of the same script). Returns the scene. |
| `mesh_object(name, verts, faces, edges=())` | Create a mesh object from raw vertex / face index lists (identity transform). |
| `V(x)` | Coerce a tuple / list / Vector to a 3D `mathutils.Vector`. |
| `orient(rot=None, axis=None, spin=0.0)` | Build a 4x4 rotation matrix. `rot` : Euler XYZ in degrees, or a Quaternion / Matrix. `axis` : aim local +Z along this vector; local +Y stays as close to world up as possible (for a vertical axis local +X stays on world X). |
| `xform(obj, loc=None, rot=None, axis=None, spin=0.0, scale=None, pivot=None)` | Bake a transform into the mesh data (object matrix stays identity). Order: scale, then rotate (`rot` / `axis` / `spin`, see `orient`), both about `pivot` (default world origin), then translate by `loc`. Returns `obj`. Works on a list of objects too. |

### Primitives and paths

| Function | What it does |
|---|---|
| `circle_points(r, n=32, z=None, start=0.0)` | `n` points on a circle of radius `r` in XY (3D points when `z` is given). |
| `arc_points(r, a0, a1, n=12, center=(0.0, 0.0))` | Points on a 2D arc from angle `a0` to `a1` (degrees, CCW from +X), ends included. |
| `rect_points(w, h, center=(0.0, 0.0))` | Corner points of a `w` x `h` rectangle (CCW). |
| `cut_rect_points(w, h, cut=0.05, center=(0.0, 0.0))` | Rectangle outline with chamfered corners - the classic sci-fi armour-panel shape. `cut` is one size or four (bottom-left, bottom-right, top-right, top-left); 0 keeps a corner square. |
| `inset_points(points, d)` | Offset a closed 2D outline inwards by `d` metres (negative grows it). Returns the new outline, or None when the shape is too small to survive the inset. |
| `resample_path(points, spacing)` | Re-sample a 3D polyline at (approximately) even `spacing`; returns points. |
| `sag_points(p0, p1, sag=0.1, n=12)` | Points of a hanging cable from `p0` to `p1` that droops `sag` metres (world -Z) at mid-span. |
| `helix_points(r, pitch, turns, n_per_turn=24, r_end=None, start=0.0)` | 3D points along a helix around +Z starting at z=0 (`r_end` tapers the radius). |
| `fillet_path(points, radius=0.0, segs=4, closed=False)` | Round the corners of a 2D or 3D polyline. `radius` is one number for every corner or a list with one radius per point (0 keeps a corner sharp). Radii are clamped to half the adjacent edges. Returns a list of tuples of the same dimension. |
| `smooth_path(points, samples=8, closed=False)` | Catmull-Rom spline through 3D (or 2D) points; `samples` per span. Returns points. |
| `box(size, bevel=0.0, segs=2, **kw)` | Box centred on `loc`. `size` = (x, y, z); `bevel` rounds all 12 edges. |
| `tapered_box(size, top=(1.0, 1.0), shift=(0.0, 0.0), bevel=0.0, segs=2, **kw)` | Box whose top face is scaled by `top` = (sx, sy) and slid by `shift` = (dx, dy) metres - the workhorse for sloped armour, housings and pedestals. |
| `wedge(size, bevel=0.0, segs=2, **kw)` | Right-angle ramp: full height at +Y, zero at -Y. `size` = (x, y, z), centred in X/Y, base at z=0. |
| `rounded_box(size, radius, segs=4, bevel=0.0, bevel_segs=2, **kw)` | Box with its four vertical edges rounded by `radius` (plan-view rounded rectangle), centred on `loc`; `bevel` additionally softens the top / bottom rims. |
| `plane(size, **kw)` | Flat quad in XY centred on `loc` (normal +Z). `size` = (x, y). |
| `lathe(profile, segs=32, fillet=0.0, fillet_segs=3, closed=False, arc=None, cap=True, **kw)` | Spin a profile of (radius, z) points around the Z axis. * Points may be (r, z) or (r, z, corner_radius): corners are rounded in the profile itself, which is the cheapest way to get perfect bevels on turned parts. |
| `cylinder(r, h=None, segs=32, bevel=0.0, bevel_segs=2, r2=None, between=None, **kw)` | Cylinder along +Z centred on `loc`; `r2` gives a different top radius (taper). `bevel` rounds the two rims. `between=(p0, p1)` places it from point to point (overrides `h` / `loc` / `axis`). |
| `cone(r1, r2, h, segs=32, bevel=0.0, bevel_segs=2, **kw)` | Truncated cone along +Z (`r1` bottom, `r2` top; r2 = 0 makes a point). |
| `tube(r_outer, r_inner, h=None, segs=32, bevel=0.0, bevel_segs=2, between=None, arc=None, **kw)` | Hollow cylinder / ring along +Z centred on `loc` (`arc=(a0, a1)` for a sector). |
| `torus(R, r, segs=48, ring_segs=12, **kw)` | Torus around +Z: major radius `R`, tube radius `r`. |
| `sphere(r, segs=32, rings=16, **kw)` | UV sphere (use `scale=(x, y, z)` for ellipsoids). |
| `ico(r, subdiv=2, **kw)` | Icosphere - even triangles, the right base for rocks and blobby organics. |
| `capsule(r, h, segs=24, rings=6, between=None, **kw)` | Capsule along +Z, total length `h` including the two hemispherical ends. |
| `extrude_polygon(points, height, bevel=0.0, segs=2, fillet=0.0, fillet_segs=4, plane='XY', center=False, holes=None, **kw)` | Extrude a 2D outline into a solid. |
| `prism(sides, r, h, bevel=0.0, segs=2, **kw)` | Regular `sides`-gon prism along +Z centred on `loc` (`r` = circumradius; a flat faces +X... use `spin` to turn it). |
| `hex_prism(r, h, bevel=0.0, segs=2, **kw)` | Hexagonal prism (bolt heads, sockets, hex tiles). |
| `loft(rings, cap=True, closed=False, **kw)` | Skin a surface through a list of rings (each a list of 3D points, same count, same winding). `cap` closes the first / last ring with n-gons, `closed` connects the last ring back to the first. The general tool for tapered housings, hulls and limbs. |
| `pipe(points, r=0.02, segs=12, fillet=0.0, fillet_segs=5, curve=False, samples=8, closed=False, caps=True, **kw)` | Round tube along a 3D polyline. `fillet` rounds the corners with that bend radius (plumbing); `curve=True` runs a smooth spline through the points instead (cables, tentacles). |
| `sweep(profile, points, fillet=0.0, fillet_segs=5, curve=False, samples=8, closed=False, caps=True, up=(0, 0, 1), scale_fn=None, **kw)` | Sweep a closed 2D `profile` ((side, up) points) along a 3D path - rails, trims, frames, conduits, ribs. With `up` set (default world Z) the profile never rolls; pass `up=None` for a twist-free free-space sweep. |

### Operations

| Function | What it does |
|---|---|
| `delete(objs)` | Remove objects (and their now-unused mesh data) from the file. |
| `copy(obj, name=None)` | Duplicate an object together with its mesh data. |
| `shade(obj, angle=None)` | Shade smooth with sharp edges wherever faces meet at more than `angle` degrees. `angle=180` → fully smooth (organics); `angle=0` → fully faceted (crystals). The angle is remembered on the object, so later topology ops re-shade consistently. |
| `weighted_normals(objs, weight=50, keep_sharp=True)` | Bake face-area weighted custom normals (keeps sharp edges). Call after all modelling; `finish` does it for you. Makes bevelled hard-surface shading read flat-and-crisp. |
| `clean(obj, dist=1e-05, recalc=False)` | Merge doubles, dissolve degenerate geometry, optionally recalculate outward normals. |
| `triangulate(obj)` | Triangulate all faces (useful before decimation or for n-gon heavy booleans). |
| `tri_count(objs)` | Triangle count of one or many mesh objects (n-gons counted as fans). |
| `bounds(objs)` | World-space bounding box (min Vector, max Vector) over mesh objects' vertices. |
| `bevel_edges(obj, width=0.01, segments=2, angle_limit=30.0, select=None, profile=0.5, clamp=True)` | Round hard edges. By default every edge sharper than `angle_limit` degrees is bevelled (modifier, clamped so it never overlaps). `select(mid: Vector, dir: Vector, edge)` → bool restricts the bevel to chosen edges (e.g. only vertical ones). |
| `boolean(obj, cutters, op='DIFFERENCE', keep=False, mat=None, solver='EXACT')` | Boolean `obj` with one or many cutter objects, then clean up and re-shade. `op`: 'DIFFERENCE' \| 'UNION' \| 'INTERSECT'. Cutters are deleted unless `keep`. |
| `cut(obj, cutters, **kw)` | Boolean difference: carve `cutters` out of `obj`. |
| `union(obj, others, **kw)` | Boolean union: weld `others` into `obj` (removes hidden interior faces). |
| `intersect(obj, others, **kw)` | Boolean intersection: keep only what `obj` shares with `others`. |
| `mirror(obj, axis='X', plane=0.0, weld=True)` | Add a mirrored copy of the geometry across the world plane `axis = plane` (same object). Touching halves are welded. |
| `mirrored(obj, axis='X', plane=0.0, name=None)` | Return a *new* object that is the mirror image of `obj` (for separate L/R parts). |
| `radial_array(obj, count, axis='Z', center=(0, 0, 0), angle=360.0, start=0.0, join=True)` | Repeat `obj` `count` times around `axis` through `center`. A full circle (`angle=360`) is divided evenly; a partial `angle` includes both ends. `start` rotates the whole set. |
| `linear_array(obj, count, offset, join=True)` | Repeat `obj` `count` times, each shifted by `offset` (x, y, z) from the last. |
| `solidify(obj, thickness, offset=-1.0, rim=True)` | Give a surface thickness. `offset` -1 grows inward, +1 outward, 0 centred. |
| `subdivide(obj, levels=1, simple=False)` | Subdivision surface (Catmull-Clark, or `simple` to just add density). |
| `densify(obj, max_edge=0.3)` | Split long edges until none is longer than `max_edge` (keeps the shape). Use on large flat faces when you want vertex-colour AO / displacement to have something to sample. |
| `displace(obj, strength=0.1, scale=1.0, seed=0, octaves=4, roughness=0.5, along=None, mask=None)` | Push vertices by fractal noise (deterministic). `scale` is the feature size in metres, `strength` the max offset. Moves along vertex normals, or along the fixed vector `along`. `mask(co: |
| `smooth(obj, iterations=2, factor=0.5)` | Laplacian-style vertex smoothing (relaxes noise / boolean scars on organics). |
| `decimate(obj, tris=None, ratio=None, planar=None)` | Reduce triangle count: to a budget (`tris`), by `ratio` (0..1), or dissolve coplanar faces within `planar` degrees. |
| `join(objs, name=None)` | Join mesh objects into the first one (materials merge by name, sharp edges are kept). Accepts nested lists and ignores `None`. Returns the joined object. |
| `separate_loose(obj)` | Split an object into its disconnected islands; returns a list of new objects (the original is removed). |
| `separate_by_material(obj)` | Split an object into one object per material; returns {material_name: object} (the original is removed). Each result keeps only its own material slot. |
| `extract_faces(obj, predicate, name=None)` | Move the faces for which `predicate(center: Vector, normal: Vector, face)` is true into a new object (returned); they are removed from `obj`. Returns None if nothing matched. |
| `extract_material(obj, mat_name, name=None)` | Pull all faces using palette material `mat_name` out of `obj` into a new single-material object (e.g. to turn the lens of a warning light into a `glow*` node). Returns the new object or None. |

### Hard-surface detail kit

| Function | What it does |
|---|---|
| `bolt(r=0.012, h=None, kind='hex', washer=False, **kw)` | One bolt head sitting on z=0. `kind`: 'hex' (6-sided head) or 'round' (low rivet dome). `washer` adds a flange ring. ~20-60 triangles. |
| `bolts(points, r=0.012, h=None, kind='hex', washer=False, normal=(0, 0, 1), **kw)` | Bolt heads at a list of local points (one joined object), heads pointing along `normal`. The general form behind `bolt_circle` / `bolt_row`. |
| `bolt_circle(radius, count, r=0.012, h=None, kind='hex', washer=False, start=0.0, **kw)` | `count` bolts on a circle of `radius` in the local XY plane (flanges, hubs, caps). |
| `bolt_row(p0, p1, count, r=0.012, h=None, kind='hex', washer=False, normal=(0, 0, 1), **kw)` | `count` bolts evenly spaced from world point `p0` to `p1` (both included), heads pointing along `normal`. |
| `panel_lines(obj, lines, width=0.008, depth=0.006, normal=None, mat=None)` | Cut panel-line grooves into `obj`. `lines` : list of polylines, each a list of world points lying on (or near) the surface. `normal` : the surface normal along the lines; when omitted it is looked up on the mesh per polyline. |
| `groove_ring(obj, r, z, width=0.008, depth=0.006, axis=(0, 0, 1), center=(0, 0, 0), segs=48, mat=None)` | Cut a ring groove around a turned part: at radius `r` (the surface radius), at height `z` along `axis` through `center`. |
| `inset_panel(obj, center, size, normal, depth=0.008, radius=0.015, spin=0.0, mat=None)` | Sink a shallow rounded-rectangle recess (`size` = (w, h)) into the surface of `obj` at world `center` facing `normal`; `mat` paints the recess. |
| `cut_slots(obj, center, normal, size=(0.12, 0.018), count=5, pitch=0.035, depth=0.02, spin=0.0, mat='metal_dark', rounded=True)` | Cut a column of `count` cooling slots (each `size` = (length, width), `pitch` apart along the local up direction) into `obj` at world `center` facing `normal`. |
| `armor_plate(outline, thickness=0.03, chamfer=0.012, segs=2, holes=None, **kw)` | Applique armour plate: extrude a 2D `outline` (local XY, see `rect_points` / `cut_rect_points`) by `thickness` along +Z and round over the top edge by `chamfer` (`segs=1` gives a hard chamfer). `holes` = outlines punched through. |
| `face_plates(obj, inset=0.025, thickness=0.025, chamfer=0.008, select=None, min_area=0.02, cut=0.0, segs=2, planar=1.0, holes=None, **kw)` | Skin the big flat faces of `obj` with applique armour plates - the fastest way to get layered, perfectly conforming hard-surface panelling. |
| `arc_plate(r, thickness, a0, a1, height, bevel=0.008, segs=None, z=0.0, r_top=None, **kw)` | Curved armour plate hugging a cylinder / cone around +Z: inner radius `r`, spanning angles `a0`..`a1` degrees (CCW from +X), from `z` to `z + height`. `r_top` makes it conical. |
| `vent(size=(0.3, 0.2), slats=5, depth=0.03, frame=0.014, angle=35.0, back_mat='carbon', **kw)` | Louvred vent: a frame with angled slats over a dark back plate. `size` = (w, h); sits on z=0 and stands `depth` proud - sink it into an `inset_panel` for a flush look. `angle=0` gives flat grille bars. |
| `heat_sink(size=(0.3, 0.2, 0.08), fins=8, base=0.012, fin=None, **kw)` | Finned heat sink: base plate on z=0 with `fins` parallel fins running along local Y. `size` = (width across the fins, length, total height). |
| `ring_fins(r_inner, r_outer, count, pitch, thickness=None, segs=24, **kw)` | Stack of `count` cooling discs around +Z (barrels, motors), centred on `loc`. |
| `hinge(length=0.2, r=0.014, knuckles=3, leaf=0.035, **kw)` | Barrel hinge lying on z=0 with its pin along local Y: alternating knuckles plus two leaf plates with a bolt each side. |
| `piston(p0, p1, r=0.04, body=0.56, rod=0.55, eye=True, body_mat='metal_dark', rod_mat='metal_bare', **kw)` | Hydraulic ram from world `p0` (cylinder end) to `p1` (rod end): barrel, gland collar, polished rod and a clevis eye at each end. `body` = fraction of the length taken by the barrel, `rod` = rod radius as a fraction of `r`. |
| `cable(p0, p1, sag=0.1, r=0.012, segs=8, n=12, ferrules=True, **kw)` | Hanging cable between two world points, drooping `sag` metres at mid-span, with a small metal ferrule at each end. |
| `handle(p0, p1, standoff=0.05, r=0.008, normal=(0, 0, 1), segs=8, feet=True, **kw)` | Grab handle / rail: a U of round bar from world `p0` to `p1` standing `standoff` off the surface along `normal`, with mounting feet. |
| `warning_light(r=0.04, h=0.05, cage=False, lens_mat='emissive_secondary', **kw)` | Beacon light on z=0: metal collar + glowing dome (`lens_mat`), optional guard cage. Split the lens off with `extract_material(light, 'emissive_secondary', 'glow_warn')`. |
| `strip_light(length=0.3, width=0.03, depth=0.012, lens_mat='emissive_primary', **kw)` | Recessed light bar on z=0, long axis along local X: dark bezel + glowing strip. |
| `hose(points, r=0.03, rib=0.18, pitch=None, segs=10, curve=True, samples=8, **kw)` | Ribbed flexible hose / conduit through world `points` (smooth spline when `curve`). `rib` = rib height as a fraction of `r`; `pitch` = rib spacing (default 0.9 r). |
| `bellows(p0, p1, r=0.06, folds=6, depth=0.25, segs=16, **kw)` | Round accordion bellows / dust boot between two world points (`depth` = fold depth as a fraction of `r`). |
| `lens_stack(r=0.06, length=0.16, rings=2, glow=True, body_mat='metal_dark', glass_mat='glass_dark', glow_mat='emissive_primary', segs=20, **kw)` | Optic / sensor barrel along +Z from z=0: stepped housing with grip rings, a hood, a recessed domed lens and (`glow`) a thin emissive iris ring around it. |
| `coil(r=0.05, wire=0.008, turns=6, pitch=0.03, segs=6, per_turn=16, r_end=None, **kw)` | Helical coil / spring around +Z starting at z=0 (`r_end` tapers it). |
| `spring(p0, p1, r=0.04, wire=0.006, turns=8, segs=6, **kw)` | Coil spring stretched between two world points. |
| `gear_ring(r, teeth=48, depth=0.03, height=0.05, width=0.06, inside=False, **kw)` | Toothed ring gear around +Z centred on `loc` - a swivel ring's visible drive teeth. `r` = root radius of the teeth, `depth` = tooth height, `width` = radial thickness of the ring body; `inside=True` puts the teeth on the inner side. |
| `antenna(height=0.8, r=0.006, base=0.03, segs=6, tip=True, **kw)` | Whip antenna along +Z from z=0: mount collar, spring base, tapered whip, tip bead. |

### Organic kit

| Function | What it does |
|---|---|
| `shell_plate(length=1.0, width=0.8, height=0.3, thickness=0.04, taper=0.6, ridge=0.0, flare=0.08, sharp=1.6, segs=(12, 10), **kw)` | Domed carapace plate: runs along local +Y (front at -length/2), arches up +Z over z=0, `width` across X at the front, narrowing to `width * taper` at the back. |
| `shell_segments(count=4, length=0.6, width=0.7, height=0.25, overlap=0.35, shrink=0.85, droop=8.0, **plate_kw)` | A run of overlapping shell plates along +Y, each `shrink` times the previous and pitched `droop` degrees further down - abdomens, tails, armoured backs. |
| `spike(length=0.4, r=0.05, bend=0.0, flat=1.0, power=1.2, segs=8, rings=7, **kw)` | Tapered spike along +Z from z=0, curving towards +Y by `bend` degrees over its length. `flat` < 1 squashes it in X into a blade; `power` shapes the taper (1 = cone, > 1 = needle-like tip, < 1 = thorn). |
| `claw(length=0.5, r=0.07, bend=70.0, flat=0.6, **kw)` | Hooked, blade-flattened claw / mandible / talon (a bent `spike`). |
| `limb(p0, p1, r0=0.08, r1=0.05, bulge=0.25, flat=0.8, knuckle=0.3, segs=10, rings=8, **kw)` | Rigid leg / arm segment running from world joint `p0` to joint `p1` (exactly what the enemy spec wants: geometry along the line pivot -> child pivot). |
| `tendril(points, r=0.04, tip=0.0, segs=8, samples=6, **kw)` | Smooth tapering tentacle / root / vine through world `points` (radius `r` at the start to `tip` at the end). |
| `crystal(r=0.12, h=0.6, sides=6, tip=0.3, taper=0.8, irregular=0.15, bevel=0.0, seed=0, **kw)` | Faceted crystal prism along +Z from z=0 with a pointed, slightly off-centre tip. `tip` = fraction of the height taken by the point, `taper` = shoulder radius / base radius, `irregular` = random variation of the facets. |
| `crystal_cluster(count=7, r=0.1, h=0.6, spread=0.22, lean=32.0, seed=0, core=True, bevel=0.0, **kw)` | Cluster of crystals growing out of the origin along +Z: one dominant shard with smaller ones leaning outwards up to `lean` degrees. `core=True` adds a few thin bright `crystal_core` shards in the middle. Deterministic per `seed`. |
| `rock(size=(1.0, 0.8, 0.6), seed=0, detail=3, roughness=0.3, cuts=5, flat_bottom=True, tris=700, smooth_angle=38.0, **kw)` | Noise-displaced, chisel-cut rock centred on `loc` in XY and sitting on z=0. |
| `blob(balls, resolution=0.06, tris=None, relax=1, **kw)` | Fuse spheres into one smooth organic skin (metaballs -> mesh): thoraxes, egg sacs, swollen joints, fungal caps. `balls` = list of (x, y, z, radius) or (x, y, z, radius, (sx, sy, sz)) for ellipsoids. |
| `branch(start=(0, 0, 0), direction=(0, 0, 1), length=1.5, r=0.1, depth=3, splits=2, spread=38.0, shrink=0.68, wobble=0.25, gravity=0.0, seed=0, segs=7, **kw)` | Recursive branching structure (trees, coral, antlers, vein networks, roots). Grows from `start` along `direction`; every level splits into `splits` children `spread` degrees off-axis, each `shrink` times shorter / thinner. |

### Hierarchy, pivots, extras

| Function | What it does |
|---|---|
| `root(name)` | Create the root empty of a model at the world origin (name = GLB file name). |
| `empty(name, loc=(0, 0, 0), parent=None, rot=None, axis=None, props=None, size=0.15)` | Create an empty (exported as a glTF node) at world position `loc`. Leave the rotation at identity unless the spec says otherwise: a `muzzle` empty with identity rotation under a model that faces -Y already points along the fire direction. |
| `parent(child, par)` | Parent `child` (object or list) to `par` keeping its world transform. The local transform ends up as a plain offset (no hidden parent-inverse matrix). |
| `set_origin(obj, point)` | Move the object's origin (its pivot in the engine) to world `point` without moving the geometry or its children. |
| `set_props(obj, props)` | Set custom properties; they are exported as glTF `extras` on the node, e.g. `set_props(fan, {'axis': 'Z', 'speed': 6.0})`. |
| `part(name, objs, parent=None, origin=None, props=None)` | Join `objs` into one mesh object called `name`, set its pivot to world `origin` (default: keep at world origin... i.e. the parent's pivot if you leave it None), parent it and attach custom props. |
| `descendants(obj, include_self=True)` | All objects below `obj` in the parent tree (depth-first). |
| `meshes_of(obj)` | All mesh objects in the tree under (and including) `obj`. |

### Materials

| Function | What it does |
|---|---|
| `is_emissive(name)` | True if the palette material glows (kinds 'emissive' / 'crystal'). |
| `signature(color, glow=None)` | Preview-only: tint `hull_accent` and `emissive_primary` with the tower's signature colour (0xRRGGBB). The engine applies the real tint per tower at runtime, so this only makes the contact sheet honest (orange Scorch, yellow Javelin...). |
| `mat(name)` | Return (creating on first use) the palette material `name`. Raises `KeyError` for names that are not in docs/ASSET_SPEC.md. |
| `assign(obj, name)` | Give every face of `obj` (or of each object in a list) the palette material. |
| `assign_faces(obj, name, predicate)` | Assign palette material `name` to the faces where `predicate(center: Vector, normal: Vector, face: MeshPolygon)` is true, e.g. `assign_faces(o, 'hull_accent', lambda c, n, f: n.z > 0.9 and c.z > 1.2)`. Returns the number of faces changed. |
| `used_materials(obj)` | Set of material names actually used by faces of a mesh object (None for empty slots). |

### Vertex colours

| Function | What it does |
|---|---|
| `bake_vertex_colors(objs, ao_distance=None, samples=96, ground=True, ground_z=0.0, wear=(10.0, 70.0), cavity=(6.0, 50.0), fix_buried=True)` | Bake COLOR_0 = (AO, edge wear, cavity dirt, 1) on every mesh object in `objs`. `ao_distance` : AO ray length in metres (default ~20 % of the model's largest size). |
| `read_vertex_colors(obj)` | Return the baked colours of a mesh object as an (n_corners, 4) numpy array (or None). |

### Validation

| Function | What it does |
|---|---|
| `validate(root, kind='tower', size=None, budget=None, quiet=False)` | Check the model under `root` against the asset spec. `kind` : 'tower' \| 'enemy' \| 'kit' \| 'prop' \| 'landmark' \| 'misc' `size` : enemy size class ('small' \| 'medium' \| 'large' \| 'huge' \| 'boss') `budget` : (min_tris, max_tris) override. |

### Export

| Function | What it does |
|---|---|
| `inspect_glb(path)` | Parse a GLB and return a summary dict: node names, extras, triangle count, whether every primitive has COLOR_0, materials, file size. |
| `export_glb(root, name=None, out_dir=None, check=True)` | Export the tree under `root` to `public/models/<name>.glb`. Settings per ASSET_SPEC: |

### Rendering

| Function | What it does |
|---|---|
| `render_view(root, path, view='hero', res=(1600, 900), samples=64, **overrides)` | Render one studio view of the model under `root` to `path` (PNG). `view` is a name from `VIEWS` or a dict; keyword overrides tweak it, e.g. `render_view(root, '/tmp/x.png', 'detail', focus=(0, -1, 1.6), zoom=4)`. |
| `render_contact_sheet(root, name=None, views=('hero', 'side', 'top', 'detail'), out_dir=None, tile=(1200, 675), samples=64, label=True, focus=None, zoom=None)` | Render the model's contact sheet -> `assets/previews/<name>.png` (one image, the views tiled 2 x 2: front-3/4 hero, side, gameplay angle with an in-game-scale inset, and a detail close-up aimed at `fx_main` or `focus`). Returns the file path. |
| `render_vertex_colors(root, name=None, out_dir=None, tile=(960, 540), view='hero')` | QA sheet of the baked vertex colours -> `<out_dir>/<name>_vcol.png`: AO (R), edge wear (G), cavity dirt (B) and the combined RGB, as flat emission. |

### Pipeline

| Function | What it does |
|---|---|
| `wants(name)` | True unless the script was started with `-- --only <substr>` and `name` does not contain it. Use it to skip marks / variants while iterating: `for mk in (1, 2, 3): if wants(f'tower_sentry_mk{mk}'): ...` |
| `prepare(root)` | Final mesh hygiene: drop unused material slots, make sure everything is shaded, bake weighted normals. `finish` calls this; call it yourself before a WIP `render_view`. |
| `finish(root, name=None, kind='tower', size=None, budget=None, ground=True, focus=None, zoom=None, views=None, strict=True)` | Finish a model: hygiene + weighted normals, `validate` against the spec, bake vertex colours, export `public/models/<name>.glb` and render `assets/previews/<name>.png`. |

Also exported, rarely needed: `log collection new_object aslist world_matrix cli_args apply_modifiers plain_materials find`, and the
constants `PALETTE BUDGETS VIEWS REPO MODELS_DIR PREVIEWS_DIR`. Full docstrings are in `lib/*.py`.

## Modelling playbook (learned on the Sentry)

**Order of work.** Silhouette blocks → `face_plates` / `armor_plate` layer → joints and mechanisms → small detail → glows. Render
`--no-bake --views hero,top` for the first two steps and do not start on bolts until the GAMEPLAY tile and the *in-game scale* inset
read as the right thing. At 40-80 m only silhouette, big value contrast and glow survive.

**Three value layers.** Dark substructure (`hull_secondary`, `metal_dark`) → light plates standing 2.5-3.5 cm proud (`hull_primary`) with a
2-2.5 cm gap between them → accents (`hull_accent`, `emissive_primary`) on 5-10 % of the surface. The dark gap between the plates does more for
the "designed" look than any greeble. A big plate with nothing on it reads as unfinished: give it a slit, an accent insert, one panel
line or corner bolts, not all four.

**Sizes that read** (3.4 m tower; scale with the model):

| Feature | Size | Feature | Size |
|---|---|---|---|
| Bevel, big body | 14-20 mm, 2 segs | Bolt head `r` | 9-16 mm; 5-8 per plate, not 30 |
| Bevel, plate edge (`chamfer`) | 8-12 mm | Vent slot | 30 mm wide, 60 mm pitch, 3-5 slots |
| Bevel, small part | 4-8 mm, 1 seg | Hose / cable `r` | 20-30 mm / 10-15 mm |
| Panel line | 6-10 mm wide, 5-8 mm deep | Glow strip | 30-40 mm; under 20 mm vanishes in game |
| Plate thickness / gap | 24-36 / 20-25 mm | Barrel `r` | at least 40 mm, with a fatter muzzle device |

**Segments.** 12-16 pipes and hubs, 18-24 barrels, 28-32 drums, 48 rings over 0.6 m radius. Six-sided is plenty for bolts and grab rails.

**Mechanisms sell it.** Show how it moves: ring gear + pinion for yaw, trunnion hub for pitch, ram between leg and body, recoil sleeve
the barrel slides into. Start barrels *inside* the housing (Sentry: 0.36 m behind the front face) so recoil never opens a gap.

**Marks.** One `CFG` dict, one `build(mk)`. Escalate on the outline (barrel count, pod width, hood, drum armour, radar), not only in colour. Mk I
should already look finished; leave roughly 15k triangles of headroom for Mk III (the Sentry runs 45k / 50k / 60k).

**Pivots.** Model in world space at the final position, then `part(name, objs, parent, origin=pivot)`. Never rotate an object: use `xform`, or
`rot=` / `axis=` when creating it. Glowing bits built into a part: `extract_material(mesh, 'emissive_primary')`, then make that a `glow_*` part.

**Pitfalls**
- `face_plates` runs on the **un-bevelled** core; bevel the core afterwards. The other way round you get plates on the bevel strips.
- Buried parts are silent: nothing warns you when a plate or bolt sits *inside* its host. If you cannot see it on the sheet, check the radius.
- Coplanar faces z-fight. Sink every attached part 2-5 mm into its host, or stand it off by at least 2 mm.
- `lathe` with per-point radii beats `cylinder` + `bevel` + `union`: cleaner and far fewer triangles.
- `cut` before you `join`, on the smallest piece you can. Booleans on a joined mesh are slow and leave slivers.
- Vertex colours live on vertices. A large flat face lit unevenly shows streaks or a pinwheel in the AO: add rings to the lathe
  profile, or `densify(obj, 0.2)`. Check with `--vcol`.
- `cylinder(between=...)`, `piston`, `cable` take world points. Overlap joints: a gap at a hip or neck is obvious from every angle.
- `blob` surfaces come out a little *inside* the radii you give (metaballs); overlap neighbours by 20-30 %.
- `assign_faces` predicates see world-space face centres; do it before `xform` when that makes the test easier.
- Emissives bloom. Large `emissive_*` areas blow out to white; thin strips and rings inside a dark bezel look better.
- Every material per part is one draw call. Keep moving parts to 1-3 materials and do not add a material for one bolt.
- Bevels are the main triangle cost: 1 segment on anything under 5 cm, none on the bottom of parts sunk into others.
- `signature()` changes the preview only. Never fake a tower colour with another palette material.
- Randomness: pass `seed=` or use Python's `random` after `reset_scene(seed)`; a rebuild must give the same model.

**Review checklist.** Contact sheet: recognisable in the inset? a clear front? nothing floating? any blank slab or noisy patch? Then the engine
viewer with `&rig=1`: pivots on the hinges, faces the camera at `yaw=0`, feet on the ground. Do at least three look-and-fix rounds.
