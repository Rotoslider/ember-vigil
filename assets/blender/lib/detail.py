"""Hard-surface detail kit - "greebles with purpose".

Every part is built in a canonical frame and then placed with the common keywords
(``loc, rot, axis, spin, scale, name, mat``):

* surface-mounted parts (bolts, vents, plates, hinges, lights...) lie on the XY plane with
  **+Z pointing out of the surface** and +Y "up" - so ``axis=<surface normal>`` glues them on;
* point-to-point parts (piston, cable, handle, hose, spring) take world points directly.

Parts come with sensible palette materials already assigned (often several); pass ``mat`` to
repaint the main body.  Use ``extract_material(part, 'emissive_secondary')`` to pull a lens
out as its own ``glow*`` node."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from .core import V, aslist, mesh_object, xform
from .materials import assign
from .ops import bevel_edges, boolean, clean, delete, join, shade
from .prims import (_done, box, circle_points, cut_rect_points, cylinder, extrude_polygon, fillet_path, lathe,
                    pipe, prism, rect_points, resample_path, rounded_box, sag_points, sweep, tube, helix_points)

__all__ = [
    'bolt', 'bolts', 'bolt_circle', 'bolt_row', 'panel_lines', 'groove_ring', 'inset_panel', 'cut_slots',
    'armor_plate', 'face_plates', 'arc_plate', 'vent', 'heat_sink', 'ring_fins', 'hinge', 'piston', 'cable', 'handle',
    'warning_light', 'hose', 'bellows', 'lens_stack', 'coil', 'spring', 'gear_ring', 'antenna', 'strip_light',
]


def _pop_place(kw):
    return {k: kw.pop(k) for k in ('loc', 'rot', 'axis', 'spin', 'scale', 'pivot') if k in kw}


# --------------------------------------------------------------------------------------------
# fasteners
# --------------------------------------------------------------------------------------------

def bolt(r=0.012, h=None, kind='hex', washer=False, **kw):
    """One bolt head sitting on z=0.  ``kind``: 'hex' (6-sided head) or 'round' (low rivet
    dome).  ``washer`` adds a flange ring.  ~20-60 triangles."""
    h = h if h is not None else r * 0.7
    kw.setdefault('mat', 'metal_bare')
    kw.setdefault('name', 'bolt')
    return bolts([(0, 0, 0)], r, h, kind, washer, **kw)


def _bolt_mesh(r, h, kind, washer):
    verts, faces = [], []

    def ring(rad, z, n, off=0.0):
        i0 = len(verts)
        for k in range(n):
            a = 2 * math.pi * (k + off) / n
            verts.append((rad * math.cos(a), rad * math.sin(a), z))
        return list(range(i0, i0 + n))

    def bridge(a, b):
        n = len(a)
        for k in range(n):
            faces.append((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    z0 = 0.0
    if washer:
        w0 = ring(r * 1.45, 0.0, 10)
        w1 = ring(r * 1.45, h * 0.22, 10)
        w2 = ring(r * 1.25, h * 0.3, 10)
        bridge(w0, w1)
        bridge(w1, w2)
        faces.append(tuple(w2))
        z0 = h * 0.3
    if kind == 'round':
        a = ring(r, z0, 8)
        b = ring(r * 0.9, z0 + h * 0.6, 8)
        c = ring(r * 0.5, z0 + h, 8)
        bridge(a, b)
        bridge(b, c)
        faces.append(tuple(c))
    else:
        a = ring(r, z0, 6)
        b = ring(r, z0 + h * 0.8, 6)
        c = ring(r * 0.8, z0 + h, 6)
        bridge(a, b)
        bridge(b, c)
        faces.append(tuple(c))
    return verts, faces


def bolts(points, r=0.012, h=None, kind='hex', washer=False, normal=(0, 0, 1), **kw):
    """Bolt heads at a list of local points (one joined object), heads pointing along
    ``normal``.  The general form behind ``bolt_circle`` / ``bolt_row``."""
    h = h if h is not None else r * 0.7
    bv, bf = _bolt_mesh(r, h, kind, washer)
    from .core import orient
    R = np.array(orient(axis=normal).to_3x3())
    bv = np.array(bv)
    verts, faces = [], []
    for j, p in enumerate(points):
        off = len(verts)
        ang = j * 0.9                      # turn each head a little differently
        ca, sa = math.cos(ang), math.sin(ang)
        Rz = np.array(((ca, -sa, 0.0), (sa, ca, 0.0), (0.0, 0.0, 1.0)))
        p = np.array(tuple(V(p)))
        for v in bv @ Rz.T @ R.T:
            verts.append(tuple(v + p))
        faces.extend(tuple(i + off for i in f) for f in bf)
    o = mesh_object('bolts', verts, faces)
    o['_smooth'] = 30.0 if kind == 'hex' else 60.0
    kw.setdefault('mat', 'metal_bare')
    kw.setdefault('name', 'bolts')
    return _done(o, kw)


def bolt_circle(radius, count, r=0.012, h=None, kind='hex', washer=False, start=0.0, **kw):
    """``count`` bolts on a circle of ``radius`` in the local XY plane (flanges, hubs, caps)."""
    pts = [(radius * math.cos(math.radians(start) + 2 * math.pi * i / count),
            radius * math.sin(math.radians(start) + 2 * math.pi * i / count), 0.0) for i in range(count)]
    return bolts(pts, r, h, kind, washer, **kw)


def bolt_row(p0, p1, count, r=0.012, h=None, kind='hex', washer=False, normal=(0, 0, 1), **kw):
    """``count`` bolts evenly spaced from world point ``p0`` to ``p1`` (both included), heads
    pointing along ``normal``."""
    a, b = V(p0), V(p1)
    pts = [a.lerp(b, i / (count - 1) if count > 1 else 0.5) for i in range(count)]
    return bolts(pts, r, h, kind, washer, normal=normal, **kw)


# --------------------------------------------------------------------------------------------
# cut-in detail (these modify and return the target object)
# --------------------------------------------------------------------------------------------

def panel_lines(obj, lines, width=0.008, depth=0.006, normal=None, mat=None):
    """Cut panel-line grooves into ``obj``.

    ``lines`` : list of polylines, each a list of world points lying on (or near) the
    surface.  ``normal`` : the surface normal along the lines; when omitted it is looked up
    on the mesh per polyline.  Grooves read best at 6-10 mm wide, 5-8 mm deep on a 3 m
    model.  ``mat`` paints the groove walls (e.g. 'metal_dark')."""
    cutters = []
    for line in lines:
        pts = [V(p) for p in line]
        n = V(normal).normalized() if normal is not None else None
        if n is None:
            mid = pts[len(pts) // 2]
            ok, _loc, nrm, _i = obj.closest_point_on_mesh(mid)
            n = nrm.normalized() if ok else Vector((0, 0, 1))
        # extend the ends slightly so grooves run cleanly off panel edges
        c = sweep(rect_points(width, depth * 2), [tuple(p) for p in pts], up=tuple(n))
        cutters.append(c)
    return boolean(obj, cutters, 'DIFFERENCE', mat=mat)


def groove_ring(obj, r, z, width=0.008, depth=0.006, axis=(0, 0, 1), center=(0, 0, 0), segs=48, mat=None):
    """Cut a ring groove around a turned part: at radius ``r`` (the surface radius), at
    height ``z`` along ``axis`` through ``center``."""
    c = tube(r + depth, r - depth, width, segs=segs)
    xform(c, loc=(0, 0, z))
    xform(c, axis=axis, loc=center)
    return boolean(obj, c, 'DIFFERENCE', mat=mat)


def inset_panel(obj, center, size, normal, depth=0.008, radius=0.015, spin=0.0, mat=None):
    """Sink a shallow rounded-rectangle recess (``size`` = (w, h)) into the surface of
    ``obj`` at world ``center`` facing ``normal``; ``mat`` paints the recess."""
    w, h = size
    c = rounded_box((w, h, depth * 2), radius, segs=3)
    xform(c, axis=normal, spin=spin, loc=center)
    return boolean(obj, c, 'DIFFERENCE', mat=mat)


def cut_slots(obj, center, normal, size=(0.12, 0.018), count=5, pitch=0.035, depth=0.02, spin=0.0, mat='metal_dark',
              rounded=True):
    """Cut a column of ``count`` cooling slots (each ``size`` = (length, width), ``pitch``
    apart along the local up direction) into ``obj`` at world ``center`` facing ``normal``."""
    L, W = size
    cutters = []
    for i in range(count):
        y = (i - (count - 1) / 2) * pitch
        c = rounded_box((L, W, depth * 2), W * 0.49, segs=3) if rounded else box((L, W, depth * 2))
        xform(c, loc=(0, y, 0))
        xform(c, axis=normal, spin=spin, loc=center)
        cutters.append(c)
    return boolean(obj, cutters, 'DIFFERENCE', mat=mat)


# --------------------------------------------------------------------------------------------
# plates
# --------------------------------------------------------------------------------------------

def armor_plate(outline, thickness=0.03, chamfer=0.012, segs=2, holes=None, **kw):
    """Applique armour plate: extrude a 2D ``outline`` (local XY, see ``rect_points`` /
    ``cut_rect_points``) by ``thickness`` along +Z and round over the top edge by
    ``chamfer`` (``segs=1`` gives a hard chamfer).  ``holes`` = outlines punched through.
    Sits on z=0; glue on with ``axis``."""
    o = extrude_polygon(outline, thickness, holes=holes)
    if chamfer > 0:
        top = thickness - 1e-5
        bevel_edges(o, min(chamfer, thickness * 0.8), segs, 30.0, select=lambda mid, d, e: mid.z > top)
        bevel_edges(o, min(chamfer * 0.35, 0.004), 1, 30.0, select=lambda mid, d, e: abs(d.z) > 0.9)
    if 'mat' in kw and kw['mat'] is None:
        kw.pop('mat')
    else:
        kw.setdefault('mat', 'hull_primary')
    kw.setdefault('name', 'plate')
    return _done(o, kw)


def face_plates(obj, inset=0.025, thickness=0.025, chamfer=0.008, select=None, min_area=0.02, cut=0.0, segs=2,
                planar=1.0, holes=None, **kw):
    """Skin the big flat faces of ``obj`` with applique armour plates - the fastest way to
    get layered, perfectly conforming hard-surface panelling.

    Every (coplanar-merged) face that passes ``select(center, normal, area)`` and is larger
    than ``min_area`` m2 gets a plate: the face outline shrunk by ``inset`` (so the darker
    substructure shows in the gaps), raised by ``thickness``, top edge rounded by
    ``chamfer``.  ``cut`` > 0 additionally clips the plate corners.  ``holes(center,
    normal, to_local)`` may return a list of 2D outlines to punch through that plate
    (windows, ports, hub cut-outs); ``to_local(world_point)`` converts a world point to the
    plate's 2D frame.  Call it on the *un-bevelled* core shape, then bevel the core.
    Returns one joined object (None if no face qualified)."""
    from .prims import inset_points
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if planar:
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(planar), verts=bm.verts, edges=bm.edges)
    bm.normal_update()
    plates = []
    for f in bm.faces:
        area = f.calc_area()
        if area < min_area:
            continue
        n = f.normal.copy()
        c = f.calc_center_median()
        if select is not None and not select(c, n, area):
            continue
        up = Vector((0, 0, 1))
        u = up.cross(n)
        if u.length < 1e-4:
            u = Vector((1, 0, 0))
        u.normalize()
        v = n.cross(u).normalized()
        pts = [((l.vert.co - c).dot(u), (l.vert.co - c).dot(v)) for l in f.loops]
        ins = inset_points(pts, inset)
        if ins is None:
            continue
        if cut > 0:
            cl = []
            m = len(ins)
            for i in range(m):
                a, b, d2 = np.array(ins[i - 1]), np.array(ins[i]), np.array(ins[(i + 1) % m])
                la, lb = np.linalg.norm(a - b), np.linalg.norm(d2 - b)
                k = min(cut, la * 0.3, lb * 0.3)
                cl.append(tuple(b + (a - b) / la * k))
                cl.append(tuple(b + (d2 - b) / lb * k))
            ins = cl
        hl = None
        if holes is not None:
            hl = holes(c, n, lambda w, c=c, u=u, v=v: ((V(w) - c).dot(u), (V(w) - c).dot(v)))
        p = armor_plate(ins, thickness, chamfer, segs, mat=None, holes=hl or None)
        M = Matrix((u, v, n)).transposed().to_4x4()
        M.translation = c
        p.data.transform(M)
        plates.append(p)
    bm.free()
    if not plates:
        return None
    o = join(plates)
    kw.setdefault('mat', 'hull_primary')
    kw.setdefault('name', 'plates')
    return _done(o, kw)


def arc_plate(r, thickness, a0, a1, height, bevel=0.008, segs=None, z=0.0, r_top=None, **kw):
    """Curved armour plate hugging a cylinder / cone around +Z: inner radius ``r``, spanning
    angles ``a0``..``a1`` degrees (CCW from +X), from ``z`` to ``z + height``.  ``r_top``
    makes it conical."""
    rt = r if r_top is None else r_top
    span = abs(a1 - a0)
    segs = segs or max(3, int(round(span / 7.5)))
    b = min(bevel, thickness * 0.4, height * 0.4)
    prof = [(r, z, b), (r + thickness, z, b), (rt + thickness, z + height, b), (rt, z + height, b)]
    o = lathe(prof, segs, closed=True, arc=(a0, a1))
    if b > 0:
        bevel_edges(o, b * 0.7, 2, 55.0)
    kw.setdefault('mat', 'hull_primary')
    kw.setdefault('name', 'arc_plate')
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# cooling
# --------------------------------------------------------------------------------------------

def vent(size=(0.3, 0.2), slats=5, depth=0.03, frame=0.014, angle=35.0, back_mat='carbon', **kw):
    """Louvred vent: a frame with angled slats over a dark back plate.  ``size`` = (w, h);
    sits on z=0 and stands ``depth`` proud - sink it into an ``inset_panel`` for a flush
    look.  ``angle=0`` gives flat grille bars."""
    w, h = size
    outer = extrude_polygon(rect_points(w, h), depth, holes=[rect_points(w - 2 * frame, h - 2 * frame)])
    bevel_edges(outer, min(frame * 0.25, 0.004), 1, 30.0)
    parts = [outer]
    ih = h - 2 * frame
    pitch = ih / slats
    sl_w = pitch * 0.95
    for i in range(slats):
        y = -ih / 2 + pitch * (i + 0.5)
        s = box((w - 2 * frame + 0.002, sl_w, max(depth * 0.14, 0.003)))
        xform(s, rot=(angle, 0, 0), loc=(0, y, depth * 0.55))
        parts.append(s)
    o = join(parts)
    mat = kw.pop('mat', 'metal_dark')
    assign(o, mat)
    back = box((w - frame, h - frame, depth * 0.1), loc=(0, 0, depth * 0.08), mat=back_mat)
    o = join([o, back])
    kw.setdefault('name', 'vent')
    return _done(o, kw)


def heat_sink(size=(0.3, 0.2, 0.08), fins=8, base=0.012, fin=None, **kw):
    """Finned heat sink: base plate on z=0 with ``fins`` parallel fins running along local Y.
    ``size`` = (width across the fins, length, total height)."""
    w, l, h = size
    pitch = w / fins
    fin = fin or pitch * 0.42
    parts = [box((w, l, base), loc=(0, 0, base / 2))]
    for i in range(fins):
        x = -w / 2 + pitch * (i + 0.5)
        parts.append(box((fin, l * 0.98, h - base + 0.001), loc=(x, 0, base + (h - base) / 2)))
    o = join(parts)
    bevel_edges(o, min(fin * 0.2, 0.003), 1, 30.0)
    kw.setdefault('mat', 'metal_dark')
    kw.setdefault('name', 'heat_sink')
    return _done(o, kw)


def ring_fins(r_inner, r_outer, count, pitch, thickness=None, segs=24, **kw):
    """Stack of ``count`` cooling discs around +Z (barrels, motors), centred on ``loc``."""
    t = thickness or pitch * 0.45
    total = pitch * (count - 1) + t
    prof = []
    z = -total / 2
    for i in range(count):
        prof += [(r_inner, z), (r_outer, z, t * 0.2), (r_outer, z + t, t * 0.2), (r_inner, z + t)]
        z += pitch
    o = lathe(prof, segs, fillet_segs=1, cap=False)
    kw.setdefault('mat', 'metal_dark')
    kw.setdefault('name', 'ring_fins')
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# mechanisms
# --------------------------------------------------------------------------------------------

def hinge(length=0.2, r=0.014, knuckles=3, leaf=0.035, **kw):
    """Barrel hinge lying on z=0 with its pin along local Y: alternating knuckles plus two
    leaf plates with a bolt each side."""
    parts = []
    seg = length / knuckles
    for i in range(knuckles):
        y = -length / 2 + seg * (i + 0.5)
        parts.append(cylinder(r, seg * 0.92, segs=10, bevel=r * 0.2, bevel_segs=1, axis=(0, 1, 0), loc=(0, y, r)))
    pin = cylinder(r * 0.45, length * 1.04, segs=8, axis=(0, 1, 0), loc=(0, 0, r))
    parts.append(pin)
    for sx in (-1, 1):
        parts.append(box((leaf, length * 0.96, r * 0.5), bevel=r * 0.12, segs=1, loc=(sx * (leaf / 2 + r * 0.3), 0, r * 0.25)))
    o = join(parts)
    assign(o, kw.pop('mat', 'metal_dark'))
    b = bolts([(sx * (leaf * 0.62 + r * 0.3), sy * length * 0.3, r * 0.5) for sx in (-1, 1) for sy in (-1, 1)], r * 0.32)
    o = join([o, b])
    kw.setdefault('name', 'hinge')
    return _done(o, kw)


def piston(p0, p1, r=0.04, body=0.56, rod=0.55, eye=True, body_mat='metal_dark', rod_mat='metal_bare', **kw):
    """Hydraulic ram from world ``p0`` (cylinder end) to ``p1`` (rod end): barrel, gland
    collar, polished rod and a clevis eye at each end.  ``body`` = fraction of the length
    taken by the barrel, ``rod`` = rod radius as a fraction of ``r``."""
    a, b = V(p0), V(p1)
    L = (b - a).length
    parts_body, parts_rod = [], []
    e = r * 0.9 if eye else 0.0
    z0, z1 = e, L - e
    zb = z0 + (z1 - z0) * body
    parts_body.append(cylinder(r, zb - z0, segs=16, bevel=r * 0.12, loc=(0, 0, (z0 + zb) / 2)))
    parts_body.append(cylinder(r * 1.18, r * 0.5, segs=16, bevel=r * 0.1, loc=(0, 0, zb - r * 0.1)))
    parts_body.append(cylinder(r * 1.12, r * 0.35, segs=16, bevel=r * 0.08, loc=(0, 0, z0 + r * 0.2)))
    parts_rod.append(cylinder(r * rod, z1 - zb + r * 0.2, segs=12, loc=(0, 0, (zb + z1) / 2 - r * 0.1)))
    if eye:
        for z, plist in ((z0 - e * 0.2, parts_body), (z1 + e * 0.2, parts_rod)):
            plist.append(cylinder(r * 0.95, r * 1.1, segs=12, bevel=r * 0.12, bevel_segs=1, axis=(1, 0, 0), loc=(0, 0, z)))
            parts_body.append(cylinder(r * 0.4, r * 1.5, segs=8, axis=(1, 0, 0), loc=(0, 0, z)))
    ob = join(parts_body)
    assign(ob, body_mat)
    orod = join(parts_rod)
    assign(orod, rod_mat)
    o = join([ob, orod])
    xform(o, axis=b - a, loc=a)
    kw.setdefault('name', 'piston')
    return _done(o, kw)


def cable(p0, p1, sag=0.1, r=0.012, segs=8, n=12, ferrules=True, **kw):
    """Hanging cable between two world points, drooping ``sag`` metres at mid-span, with a
    small metal ferrule at each end."""
    pts = sag_points(p0, p1, sag, n)
    o = pipe(pts, r, segs=segs)
    assign(o, kw.pop('mat', 'rubber'))
    if ferrules:
        fs = []
        for (a, b) in ((pts[0], pts[1]), (pts[-1], pts[-2])):
            d = V(b) - V(a)
            fs.append(cylinder(r * 1.5, r * 3.0, segs=segs, between=(V(a) - d.normalized() * r * 0.3,
                                                                    V(a) + d.normalized() * r * 2.7)))
        f = join(fs)
        assign(f, 'metal_bare')
        o = join([o, f])
    kw.setdefault('name', 'cable')
    return _done(o, kw)


def handle(p0, p1, standoff=0.05, r=0.008, normal=(0, 0, 1), segs=8, feet=True, **kw):
    """Grab handle / rail: a U of round bar from world ``p0`` to ``p1`` standing
    ``standoff`` off the surface along ``normal``, with mounting feet."""
    a, b, n = V(p0), V(p1), V(normal).normalized()
    path = [a, a + n * standoff, b + n * standoff, b]
    o = pipe(path, r, segs=segs, fillet=min(standoff * 0.6, (b - a).length * 0.3))
    parts = [o]
    if feet:
        for p in (a, b):
            parts.append(cylinder(r * 1.9, r * 1.2, segs=segs, between=(p - n * r * 0.2, p + n * r * 1.0)))
    o = join(parts)
    assign(o, kw.pop('mat', 'metal_bare'))
    kw.setdefault('name', 'handle')
    return _done(o, kw)


def warning_light(r=0.04, h=0.05, cage=False, lens_mat='emissive_secondary', **kw):
    """Beacon light on z=0: metal collar + glowing dome (``lens_mat``), optional guard cage.
    Split the lens off with ``extract_material(light, 'emissive_secondary', 'glow_warn')``."""
    base = lathe([(0, 0), (r * 1.25, 0), (r * 1.25, h * 0.3, r * 0.08), (r * 1.0, h * 0.36), (0, h * 0.36)], 16, fillet_segs=1)
    assign(base, kw.pop('mat', 'metal_dark'))
    k = 5
    prof = [(r, h * 0.34)] + [(r * math.cos(math.pi / 2 * i / k) * (1.0 if i < k else 0.0),
                                h * 0.34 + (h * 0.66) * math.sin(math.pi / 2 * i / k)) for i in range(1, k + 1)]
    prof[-1] = (0.0, h)
    lens = lathe(prof, 16, smooth=180.0)
    assign(lens, lens_mat)
    parts = [base, lens]
    if cage:
        bars = []
        for i in range(4):
            a = math.pi / 4 + math.pi / 2 * i
            x, y = math.cos(a) * r * 1.15, math.sin(a) * r * 1.15
            bars.append(pipe([(x, y, h * 0.3), (x, y, h * 1.05), (0, 0, h * 1.25)], r * 0.09, segs=5, fillet=r * 0.5))
        c = join(bars)
        assign(c, 'metal_bare')
        parts.append(c)
    o = join(parts)
    kw.setdefault('name', 'warning_light')
    return _done(o, kw)


def strip_light(length=0.3, width=0.03, depth=0.012, lens_mat='emissive_primary', **kw):
    """Recessed light bar on z=0, long axis along local X: dark bezel + glowing strip."""
    bezel = rounded_box((length, width, depth), width * 0.45, segs=3, bevel=depth * 0.2, bevel_segs=1, loc=(0, 0, depth / 2))
    assign(bezel, kw.pop('mat', 'metal_dark'))
    lens = rounded_box((length - width * 0.5, width * 0.5, depth * 0.5), width * 0.24, segs=3, loc=(0, 0, depth * 0.85))
    assign(lens, lens_mat)
    o = join([bezel, lens])
    kw.setdefault('name', 'strip_light')
    return _done(o, kw)


# --------------------------------------------------------------------------------------------
# hoses, springs, optics
# --------------------------------------------------------------------------------------------

def hose(points, r=0.03, rib=0.18, pitch=None, segs=10, curve=True, samples=8, **kw):
    """Ribbed flexible hose / conduit through world ``points`` (smooth spline when ``curve``).
    ``rib`` = rib height as a fraction of ``r``; ``pitch`` = rib spacing (default 0.9 r)."""
    from .prims import smooth_path
    pitch = pitch or r * 0.9
    path = smooth_path([tuple(V(p)) for p in points], samples) if curve else [tuple(V(p)) for p in points]
    path = resample_path(path, pitch / 2)
    n = len(path)
    rad = [r * (1 + rib) if (i % 2 == 0) else r * (1 - rib * 0.3) for i in range(n)]
    o = pipe(path, rad, segs=segs, smooth=180.0)
    kw.setdefault('mat', 'rubber')
    kw.setdefault('name', 'hose')
    return _done(o, kw)


def bellows(p0, p1, r=0.06, folds=6, depth=0.25, segs=16, **kw):
    """Round accordion bellows / dust boot between two world points (``depth`` = fold depth
    as a fraction of ``r``)."""
    a, b = V(p0), V(p1)
    L = (b - a).length
    prof = [(r * (1 - depth), 0.0)]
    for i in range(folds):
        z0 = L * i / folds
        prof.append((r, z0 + L / folds * 0.5))
        prof.append((r * (1 - depth), z0 + L / folds))
    o = lathe(prof, segs, smooth=20.0)
    xform(o, axis=b - a, loc=a)
    kw.setdefault('mat', 'rubber')
    kw.setdefault('name', 'bellows')
    return _done(o, kw)


def lens_stack(r=0.06, length=0.16, rings=2, glow=True, body_mat='metal_dark', glass_mat='glass_dark',
               glow_mat='emissive_primary', segs=20, **kw):
    """Optic / sensor barrel along +Z from z=0: stepped housing with grip rings, a hood, a
    recessed domed lens and (``glow``) a thin emissive iris ring around it."""
    L = length
    prof = [(0, 0), (r * 0.92, 0, r * 0.05)]
    step = L * 0.6 / max(rings, 1)
    z = 0.0
    for i in range(rings):
        prof += [(r * 0.92, z + step * 0.55), (r * 1.06, z + step * 0.62, r * 0.04), (r * 1.06, z + step * 0.93, r * 0.04),
                 (r * 0.92, z + step)]
        z += step
    prof += [(r * 0.92, L * 0.7), (r * 1.12, L * 0.76, r * 0.05), (r * 1.12, L, r * 0.05), (r * 0.94, L, r * 0.03),
             (r * 0.86, L * 0.8), (0, L * 0.8)]
    body = lathe(prof, segs, fillet_segs=1)
    assign(body, body_mat)
    k = 4
    lp = [(r * 0.84, L * 0.8)] + [(r * 0.84 * math.cos(math.pi / 2 * i / k), L * 0.8 + r * 0.22 * math.sin(math.pi / 2 * i / k))
                                  for i in range(1, k + 1)]
    lp[-1] = (0.0, L * 0.8 + r * 0.22)
    glass = lathe(lp, segs, smooth=180.0)
    assign(glass, glass_mat)
    parts = [body, glass]
    if glow:
        ring = tube(r * 0.93, r * 0.8, r * 0.05, segs=segs, loc=(0, 0, L * 0.86))
        assign(ring, glow_mat)
        parts.append(ring)
    o = join(parts)
    kw.setdefault('name', 'lens_stack')
    return _done(o, kw)


def coil(r=0.05, wire=0.008, turns=6, pitch=0.03, segs=6, per_turn=16, r_end=None, **kw):
    """Helical coil / spring around +Z starting at z=0 (``r_end`` tapers it)."""
    o = pipe(helix_points(r, pitch, turns, per_turn, r_end), wire, segs=segs, smooth=180.0)
    kw.setdefault('mat', 'copper')
    kw.setdefault('name', 'coil')
    return _done(o, kw)


def spring(p0, p1, r=0.04, wire=0.006, turns=8, segs=6, **kw):
    """Coil spring stretched between two world points."""
    a, b = V(p0), V(p1)
    L = (b - a).length
    o = coil(r, wire, turns, L / turns, segs, mat=kw.pop('mat', 'metal_bare'))
    xform(o, axis=b - a, loc=a)
    kw.setdefault('name', 'spring')
    return _done(o, kw)


def gear_ring(r, teeth=48, depth=0.03, height=0.05, width=0.06, inside=False, **kw):
    """Toothed ring gear around +Z centred on ``loc`` - a swivel ring's visible drive teeth.
    ``r`` = root radius of the teeth, ``depth`` = tooth height, ``width`` = radial
    thickness of the ring body; ``inside=True`` puts the teeth on the inner side."""
    sgn = -1.0 if inside else 1.0
    verts, faces = [], []
    n = teeth * 4
    rb = r - sgn * width

    def add_ring(z):
        tooth, body = [], []
        for i in range(n):
            a = 2 * math.pi * (i / n)
            k = i % 4
            rad = r + sgn * depth if k in (1, 2) else r
            # narrow the tooth tips a little
            da = (0.18 if k == 1 else (-0.18 if k == 2 else 0.0)) * (2 * math.pi / n)
            tooth.append(len(verts))
            verts.append((rad * math.cos(a + da), rad * math.sin(a + da), z))
        for i in range(n):
            a = 2 * math.pi * (i / n)
            body.append(len(verts))
            verts.append((rb * math.cos(a), rb * math.sin(a), z))
        return tooth, body
    t0, b0 = add_ring(-height / 2)
    t1, b1 = add_ring(height / 2)
    for i in range(n):
        j = (i + 1) % n
        faces.append((t0[i], t0[j], t1[j], t1[i]))      # toothed wall
        faces.append((b0[j], b0[i], b1[i], b1[j]))      # plain wall
        faces.append((t1[i], t1[j], b1[j], b1[i]))      # top
        faces.append((t0[j], t0[i], b0[i], b0[j]))      # bottom
    o = mesh_object('gear_ring', verts, faces)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o['_smooth'] = 25.0
    kw.setdefault('mat', 'metal_bare')
    kw.setdefault('name', 'gear_ring')
    return _done(o, kw)


def antenna(height=0.8, r=0.006, base=0.03, segs=6, tip=True, **kw):
    """Whip antenna along +Z from z=0: mount collar, spring base, tapered whip, tip bead."""
    mount = lathe([(0, 0), (base, 0, base * 0.1), (base, base * 0.6, base * 0.15), (base * 0.55, base * 1.0), (base * 0.55, base * 1.6),
                   (0, base * 1.6)], 10, fillet_segs=1)
    assign(mount, 'metal_dark')
    sp = coil(base * 0.42, r * 0.7, 5, base * 0.3, 5, 10, mat='metal_bare')
    xform(sp, loc=(0, 0, base * 1.5))
    whip = pipe([(0, 0, base * 1.5), (0, 0, height)], [r, r * 0.45], segs=segs)
    assign(whip, kw.pop('mat', 'metal_dark'))
    parts = [mount, sp, whip]
    if tip:
        from .prims import sphere
        parts.append(sphere(r * 1.6, 8, 4, loc=(0, 0, height), mat='emissive_secondary'))
    o = join(parts)
    kw.setdefault('name', 'antenna')
    return _done(o, kw)
