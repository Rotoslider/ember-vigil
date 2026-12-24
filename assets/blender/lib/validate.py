"""Validation against docs/ASSET_SPEC.md.  ``validate`` prints a readable report and returns
the list of problems; ``finish`` refuses to export when any of them is an ERROR."""
import math
import re
from collections import namedtuple

import numpy as np

from .core import log, world_matrix
from .hier import descendants, meshes_of
from .materials import PALETTE, is_emissive, used_materials
from .ops import tri_count

__all__ = ['validate', 'Problem', 'BUDGETS']

Problem = namedtuple('Problem', 'level message')   # level: 'ERROR' (hard spec violation) | 'WARN'

#: triangle budgets (min, max) per kind / size class
BUDGETS = {
    'tower': (20000, 60000),
    'enemy': {'small': (4000, 10000), 'medium': (8000, 18000), 'large': (15000, 30000), 'huge': (20000, 45000),
              'boss': (40000, 80000)},
    'kit': (1000, 6000),
    'prop': (2000, 20000),
    'landmark': (2000, 80000),
    'misc': (200, 80000),
}
ENEMY_LENGTH = {'small': (1.2, 1.6), 'medium': (2.0, 2.8), 'large': (3.5, 4.5), 'huge': (5.0, 7.0), 'boss': (8.0, 10.0)}
NAME_RE = {
    'tower': r'^tower_[a-z0-9]+_mk[123]$',
    'enemy': r'^enemy_[a-z0-9]+$',
    'kit': r'^kit_[a-z0-9_]+$',
    'prop': r'^prop_[a-z0-9]+_[a-z0-9_]+$',
    'landmark': r'^prop_[a-z0-9]+_[a-z0-9_]+$',
}
DEFAULT_NAMES = re.compile(r'^(box|cube|cylinder|cone|tube|torus|sphere|ico|capsule|lathe|extrusion|prism|hex|loft|pipe|'
                           r'sweep|plane|wedge|tapered_box|rounded_box|bolts?|plate|arc_plate|vent|heat_sink|ring_fins|'
                           r'hinge|piston|cable|handle|warning_light|hose|bellows|lens_stack|coil|spring|gear_ring|'
                           r'antenna|strip_light|rock|crystal|spike|shell|blob|branch|mesh|object|empty)(\.\d+)?$', re.I)


def _is_identity_rs(obj, tol=1e-4):
    loc, rot, scale = obj.matrix_basis.decompose()
    ok_r = abs(rot.w) > 1 - tol
    ok_s = all(abs(s - 1) < tol for s in scale)
    return ok_r, ok_s


def _world_points(objs):
    pts = []
    for o in objs:
        n = len(o.data.vertices)
        if not n:
            continue
        co = np.empty(n * 3, dtype=np.float64)
        o.data.vertices.foreach_get('co', co)
        m = np.array(world_matrix(o))
        pts.append(co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
    return np.concatenate(pts) if pts else np.zeros((1, 3))


def _signed_volume(o):
    me = o.data
    n = len(me.loop_triangles) if me.loop_triangles else 0
    if n == 0:
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
    if n == 0:
        return 0.0
    tri = np.empty(n * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('vertices', tri)
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    co = co - co.mean(axis=0)
    t = co[tri.reshape(-1, 3)]
    return float(np.einsum('ij,ij->i', t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6.0)


def _ancestors(o):
    out = []
    while o.parent is not None:
        o = o.parent
        out.append(o)
    return out


def validate(root, kind='tower', size=None, budget=None, quiet=False):
    """Check the model under ``root`` against the asset spec.

    ``kind``   : 'tower' | 'enemy' | 'kit' | 'prop' | 'landmark' | 'misc'
    ``size``   : enemy size class ('small' | 'medium' | 'large' | 'huge' | 'boss')
    ``budget`` : (min_tris, max_tris) override.
    Returns a list of ``Problem(level, message)``; level 'ERROR' is a hard violation."""
    P = []

    def err(m):
        P.append(Problem('ERROR', m))

    def warn(m):
        P.append(Problem('WARN', m))

    objs = descendants(root)
    meshes = [o for o in objs if o.type == 'MESH']
    empties = [o for o in objs if o.type == 'EMPTY']
    by_name = {o.name: o for o in objs}
    name = root.name

    # ---------------- root & naming
    if root.type != 'EMPTY':
        err(f'root "{name}" must be an empty')
    if root.matrix_basis.to_translation().length > 1e-6 or not all(_is_identity_rs(root)):
        err('root must sit at the world origin with identity rotation / scale')
    if kind in NAME_RE and not re.match(NAME_RE[kind], name):
        err(f'root name "{name}" does not match the {kind} pattern {NAME_RE[kind]}')
    for o in objs:
        if o.type not in ('MESH', 'EMPTY'):
            err(f'{o.name}: object type {o.type} is not exportable (only meshes and empties)')
        if o is not root and DEFAULT_NAMES.match(o.name):
            warn(f'{o.name}: default-looking name - name every object meaningfully')
        if re.search(r'\.\d{3}$', o.name) and not re.match(r'^(base|yaw|pitch)', o.name):
            warn(f'{o.name}: Blender auto-suffix in the name (duplicate name?)')

    # ---------------- transforms, modifiers, materials
    for o in objs:
        ok_r, ok_s = _is_identity_rs(o)
        if not ok_s:
            err(f'{o.name}: unapplied scale {tuple(round(s, 4) for s in o.matrix_basis.to_scale())}')
        if not ok_r:
            if o.type == 'MESH':
                err(f'{o.name}: unapplied rotation on a mesh')
            else:
                warn(f'{o.name}: empty has a rotation (fine only if the spec asks for it)')
        if (o.matrix_parent_inverse - o.matrix_parent_inverse.Identity(4)).to_3x3().median_scale > 1e-5 or \
                o.matrix_parent_inverse.to_translation().length > 1e-6:
            err(f'{o.name}: has a parent-inverse matrix; use lib.parent() / part()')
    for o in meshes:
        if o.modifiers:
            err(f'{o.name}: {len(o.modifiers)} unapplied modifier(s)')
        if len(o.data.polygons) == 0:
            err(f'{o.name}: mesh has no faces')
            continue
        used = used_materials(o)
        if None in used:
            err(f'{o.name}: faces without a material')
        for m in sorted(x for x in used if x):
            if m not in PALETTE:
                err(f'{o.name}: material "{m}" is not in the palette')
        zero = sum(1 for p in o.data.polygons if p.area < 1e-10)
        if zero:
            warn(f'{o.name}: {zero} zero-area faces')
        if _signed_volume(o) < -1e-7:
            warn(f'{o.name}: negative volume - normals may be inverted')
    all_mats = set()
    for o in meshes:
        all_mats |= {m for m in used_materials(o) if m}

    # ---------------- budgets and bounds
    tris = tri_count(meshes)
    b = budget
    if b is None:
        b = BUDGETS.get(kind, BUDGETS['misc'])
        if isinstance(b, dict):
            b = b.get(size or 'medium')
    if tris > b[1]:
        err(f'{tris:,} triangles is over the {kind} budget of {b[1]:,}')
    elif tris < b[0]:
        warn(f'{tris:,} triangles is under the {kind} budget minimum of {b[0]:,} - is the model detailed enough?')
    pts = _world_points(meshes)
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    rad = float(np.hypot(pts[:, 0], pts[:, 1]).max())
    height = float(hi[2])

    # ---------------- generic node rules (towers, enemies, misc share them)
    for o in objs:
        n = o.name
        if n.startswith('fx_') and o.type != 'EMPTY':
            err(f'{n}: fx_* anchors must be empties')
        if re.match(r'^muzzle', n) and o.type != 'EMPTY':
            err(f'{n}: muzzle* must be an empty at the barrel tip')
        if re.match(r'^spin', n):
            if str(o.get('axis', '')) not in ('X', 'Y', 'Z'):
                err(f'{n}: spin* needs custom prop axis = "X" | "Y" | "Z"')
            if not isinstance(o.get('speed', None), (int, float)):
                err(f'{n}: spin* needs a numeric custom prop speed (rad/s)')
        if re.match(r'^(anim_|jaw|wing_)', n):
            mo = o.get('motion', None)
            if mo not in ('slide', 'hinge', 'flap'):
                err(f'{n}: needs custom prop motion = "slide" | "hinge" | "flap"')
            elif str(o.get('axis', '')) not in ('X', 'Y', 'Z'):
                err(f'{n}: needs custom prop axis = "X" | "Y" | "Z"')
            elif mo == 'slide' and not isinstance(o.get('dist', None), (int, float)):
                err(f'{n}: slide motion needs a numeric "dist"')
            elif mo in ('hinge', 'flap') and not isinstance(o.get('angle', None), (int, float)):
                err(f'{n}: {mo} motion needs a numeric "angle" (degrees)')
        if re.match(r'^glow', n):
            if o.type != 'MESH':
                err(f'{n}: glow* must be a mesh')
            else:
                non = [m for m in used_materials(o) if m and not is_emissive(m)]
                if non:
                    warn(f'{n}: glow* uses non-emissive material(s) {non}; the engine animates emissive intensity')

    if kind == 'tower':
        mk3 = name.endswith('mk3')
        max_r = 1.85 if mk3 else 1.70
        if rad > max_r + 0.005:
            err(f'footprint radius {rad:.3f} m exceeds {max_r:.2f} m (\u2300 {2 * max_r:.1f} m incl. rotating parts)')
        if rad < 1.2:
            warn(f'footprint radius {rad:.2f} m is small for a 4 m cell (target \u2300 ~3.4 m)')
        if height > 7.0 + 1e-3 or height < 2.5 - 1e-3:
            err(f'height {height:.2f} m outside 2.5-7 m')
        if abs(lo[2]) > 0.02:
            err(f'ground contact: lowest point is z = {lo[2]:.3f}, must be 0')
        base = [o for o in root.children if o.name == 'base' or re.match(r'^base\.\d+$', o.name)]
        if not base or any(o.type != 'MESH' for o in base):
            err('tower needs a mesh child "base" directly under the root')
        if 'fx_main' not in by_name:
            err('tower needs an fx_main empty at its visual action point')
        yaw = by_name.get('yaw')
        if yaw is not None:
            if yaw.parent is not root:
                err('yaw must be a direct child of the root')
            w = world_matrix(yaw).translation
            if math.hypot(w.x, w.y) > 1e-4:
                err(f'yaw pivot must be on the vertical axis through the origin (is at x={w.x:.3f}, y={w.y:.3f})')
        pitch = by_name.get('pitch')
        if pitch is not None:
            if yaw is None or pitch.parent is not yaw:
                err('pitch must be a direct child of yaw')
        barrels = [o for o in objs if re.match(r'^barrel', o.name)]
        muzzles = [o for o in objs if re.match(r'^muzzle', o.name)]
        for o in barrels + muzzles:
            if pitch is not None and pitch not in _ancestors(o):
                err(f'{o.name}: must be under pitch')
            if o.type == 'MESH' and re.match(r'^barrel', o.name) is None:
                pass
        if barrels and not muzzles:
            err('barrel* present but no muzzle* empties')
        if len(meshes) > 48:
            warn(f'{len(meshes)} mesh objects - join static geometry per part to keep draw calls down')
        if len(all_mats) < 4:
            warn(f'only {len(all_mats)} materials used - break the surfaces up (target 4-6+)')

    elif kind == 'enemy':
        body = by_name.get('body')
        if body is None or body.parent is not root or body.type != 'MESH':
            err('enemy needs a mesh "body" directly under the root')
        for req in ('core_anchor', 'hit_center'):
            o = by_name.get(req)
            if o is None or o.type != 'EMPTY':
                err(f'enemy needs an empty "{req}"')
        for o in objs:
            m = re.match(r'^leg_([LR])(\d+)_a$', o.name)
            if not m:
                continue
            bname, tname = f'leg_{m.group(1)}{m.group(2)}_b', f'leg_{m.group(1)}{m.group(2)}_tip'
            bseg, tip = by_name.get(bname), by_name.get(tname)
            if bseg is None or bseg.parent is not o:
                err(f'{o.name}: missing child {bname}')
                continue
            if tip is None or tip.parent is not bseg or tip.type != 'EMPTY':
                err(f'{bname}: missing child empty {tname}')
                continue
            tz = world_matrix(tip).translation.z
            if abs(tz) > 0.03:
                warn(f'{tname}: foot tip is at z = {tz:.3f}, should rest on the ground (z = 0)')
            if body is not None and o.parent is not body:
                warn(f'{o.name}: upper leg should be parented to body')
        if lo[2] < -0.05:
            err(f'geometry goes below the ground (z = {lo[2]:.3f})')
        if size in ENEMY_LENGTH:
            a, bb = ENEMY_LENGTH[size]
            length = float(hi[1] - lo[1])
            if length < a * 0.8 or length > bb * 1.5:
                warn(f'overall length {length:.2f} m is unusual for a {size} enemy (body {a}-{bb} m)')
        if len(all_mats) < 3:
            warn(f'only {len(all_mats)} materials used')

    elif kind == 'kit':
        if max(abs(lo[0]), abs(hi[0]), abs(lo[1]), abs(hi[1])) > 2.6:
            warn(f'kit piece extends to {max(abs(lo[0]), abs(hi[0]), abs(lo[1]), abs(hi[1])):.2f} m from the cell centre (cell is +-2 m)')

    elif kind in ('prop', 'landmark'):
        if abs(lo[2]) > 0.25:
            warn(f'lowest point is z = {lo[2]:.2f}; props should sit on (or slightly sink into) z = 0')

    if not quiet:
        errs = [p for p in P if p.level == 'ERROR']
        log(f'validate {name} [{kind}{"/" + size if size else ""}]: {tris:,} tris, {len(meshes)} meshes, {len(empties)} empties, '
            f'{len(all_mats)} materials, size {hi[0] - lo[0]:.2f} x {hi[1] - lo[1]:.2f} x {hi[2] - lo[2]:.2f} m, '
            f'footprint \u2300 {2 * rad:.2f} m  ->  {len(errs)} error(s), {len(P) - len(errs)} warning(s)')
        for p in P:
            print(f'    {p.level:5s} {p.message}')
    return P
