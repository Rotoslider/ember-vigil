"""Hierarchy: roots, empties, parenting, pivots and glTF extras.

The engine animates *nodes*, so the node tree and the pivot (object origin) of every animated
part are a contract (docs/ASSET_SPEC.md).  Build geometry in world space first, then call
``part`` to join it, name it, put its pivot where the spec says and hang it in the tree."""
import bpy
from mathutils import Matrix, Vector

from .core import V, aslist, new_object, orient, world_matrix
from .ops import join

__all__ = ['root', 'empty', 'parent', 'set_origin', 'set_props', 'part', 'descendants', 'meshes_of', 'find']


def root(name):
    """Create the root empty of a model at the world origin (name = GLB file name)."""
    o = new_object(name, None)
    o.empty_display_type = 'PLAIN_AXES'
    o.empty_display_size = 0.5
    return o


def empty(name, loc=(0, 0, 0), parent=None, rot=None, axis=None, props=None, size=0.15):
    """Create an empty (exported as a glTF node) at world position ``loc``.

    Leave the rotation at identity unless the spec says otherwise: a ``muzzle`` empty with
    identity rotation under a model that faces -Y already points along the fire direction."""
    o = new_object(name, None)
    o.empty_display_type = 'ARROWS'
    o.empty_display_size = size
    m = Matrix.Translation(V(loc)) @ orient(rot, axis)
    o.matrix_basis = m
    if parent is not None:
        _parent_one(o, parent)
    if props:
        set_props(o, props)
    return o


def _parent_one(child, par):
    w = world_matrix(child)
    child.parent = par
    child.matrix_parent_inverse = Matrix.Identity(4)
    child.matrix_basis = world_matrix(par).inverted() @ w


def parent(child, par):
    """Parent ``child`` (object or list) to ``par`` keeping its world transform.  The local
    transform ends up as a plain offset (no hidden parent-inverse matrix)."""
    for c in aslist(child):
        _parent_one(c, par)
    return child


def set_origin(obj, point):
    """Move the object's origin (its pivot in the engine) to world ``point`` without moving
    the geometry or its children."""
    w = world_matrix(obj)
    local = w.inverted() @ V(point)
    if local.length < 1e-12:
        return obj
    t = Matrix.Translation(local)
    if obj.type == 'MESH':
        obj.data.transform(t.inverted())
        obj.data.update()
    kids = [(c, world_matrix(c)) for c in obj.children]
    obj.matrix_basis = obj.matrix_basis @ t
    for c, cw in kids:
        c.matrix_basis = (world_matrix(obj) @ c.matrix_parent_inverse).inverted() @ cw
    return obj


def set_props(obj, props):
    """Set custom properties; they are exported as glTF ``extras`` on the node, e.g.
    ``set_props(fan, {'axis': 'Z', 'speed': 6.0})``."""
    for k, v in props.items():
        obj[k] = v
    return obj


def part(name, objs, parent=None, origin=None, props=None):
    """Join ``objs`` into one mesh object called ``name``, set its pivot to world ``origin``
    (default: keep at world origin... i.e. the parent's pivot if you leave it None), parent it
    and attach custom props.  This is the one call that turns loose geometry into a node of
    the contract tree.  Returns the object."""
    o = join(objs, name)
    if origin is not None:
        set_origin(o, origin)
    elif parent is not None:
        set_origin(o, world_matrix(parent).translation)
    if parent is not None:
        _parent_one(o, parent)
    if props:
        set_props(o, props)
    return o


def descendants(obj, include_self=True):
    """All objects below ``obj`` in the parent tree (depth-first)."""
    out = [obj] if include_self else []
    for c in sorted(obj.children, key=lambda o: o.name):
        out.extend(descendants(c, True))
    return out


def meshes_of(obj):
    """All mesh objects in the tree under (and including) ``obj``."""
    return [o for o in descendants(obj) if o.type == 'MESH']


def find(root_obj, name):
    """Find a descendant by exact name (or None)."""
    for o in descendants(root_obj):
        if o.name == name:
            return o
    return None
