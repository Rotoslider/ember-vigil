"""Scene setup, repo paths and the low-level helpers every other module builds on.

Conventions used by the whole library
-------------------------------------
* 1 unit = 1 m, Z up, models face -Y (Blender) which becomes +Z in glTF / three.js.
* Every builder returns a mesh object whose *object transform is identity* and whose
  vertices are already in world space ("applied transforms").  Pivots are placed afterwards
  with ``set_origin`` / ``part``.
* Angles in the public API are in **degrees**.
* Placement keywords accepted by every primitive and kit part (see ``xform``):
  ``loc``, ``rot`` (Euler XYZ degrees), ``axis`` (+Z of the part is aimed along this vector,
  the part's +Y stays as close to world-up as possible), ``spin`` (degrees about that axis),
  ``scale``; plus ``name`` and ``mat`` (palette material name).
"""
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector, noise

__all__ = [
    'REPO', 'MODELS_DIR', 'PREVIEWS_DIR', 'reset_scene', 'collection', 'new_object', 'mesh_object',
    'V', 'orient', 'xform', 'cli_args', 'aslist', 'world_matrix', 'log',
]

LIB_DIR = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(LIB_DIR, '..', '..', '..'))
MODELS_DIR = os.path.join(REPO, 'public', 'models')
PREVIEWS_DIR = os.path.join(REPO, 'assets', 'previews')

MODEL_COLLECTION = 'model'


def log(*a):
    """Print with a prefix and flush (Blender buffers stdout when piped)."""
    print('[lib]', *a)
    sys.stdout.flush()


def reset_scene(seed=0):
    """Wipe Blender to an empty factory scene (metric, 1 unit = 1 m) and seed all RNGs.

    Call this at the top of every build (and between marks of the same script).
    Returns the scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    scene.unit_settings.length_unit = 'METERS'
    collection(MODEL_COLLECTION)
    random.seed(seed)
    np.random.seed(seed % (2 ** 32))
    noise.seed_set(seed + 1)  # 0 would mean "seed from time"
    return scene


def collection(name=MODEL_COLLECTION, parent=None):
    """Get or create a collection linked into the scene (or under ``parent``)."""
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(coll)
    return coll


def new_object(name, data=None, coll=None):
    """Create an object (mesh, curve or empty when ``data`` is None) and link it."""
    obj = bpy.data.objects.new(name, data)
    (coll or collection()).objects.link(obj)
    return obj


def mesh_object(name, verts, faces, edges=()):
    """Create a mesh object from raw vertex / face index lists (identity transform)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [tuple(e) for e in edges], [tuple(f) for f in faces])
    me.update()
    return new_object(name, me)


def V(x):
    """Coerce a tuple / list / Vector to a 3D ``mathutils.Vector``."""
    if isinstance(x, Vector):
        return x.to_3d() if len(x) != 3 else x.copy()
    x = tuple(x)
    if len(x) == 2:
        return Vector((x[0], x[1], 0.0))
    return Vector(x[:3])


def aslist(x):
    """Flatten nested lists / tuples of objects into a flat list, dropping ``None``."""
    out = []
    if x is None:
        return out
    if isinstance(x, (list, tuple, set)):
        for i in x:
            out.extend(aslist(i))
    else:
        out.append(x)
    return out


def orient(rot=None, axis=None, spin=0.0):
    """Build a 4x4 rotation matrix.

    ``rot``  : Euler XYZ in degrees, or a Quaternion / Matrix.
    ``axis`` : aim local +Z along this vector; local +Y stays as close to world up as
               possible (for a vertical axis local +X stays on world X).
    ``spin`` : extra rotation in degrees about the local +Z (applied first)."""
    m = Matrix.Identity(4)
    if axis is not None:
        z = V(axis)
        if z.length < 1e-9:
            raise ValueError('axis must be non-zero')
        z.normalize()
        up = Vector((0, 0, 1))
        if abs(z.dot(up)) > 0.9999:
            x = Vector((1, 0, 0))
            y = z.cross(x).normalized()
        else:
            x = up.cross(z).normalized()
            y = z.cross(x).normalized()
        m = Matrix((x, y, z)).transposed().to_4x4()
    elif rot is not None:
        if isinstance(rot, Quaternion):
            m = rot.to_matrix().to_4x4()
        elif isinstance(rot, Matrix):
            m = rot.to_4x4()
        else:
            m = Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
    if spin:
        m = m @ Matrix.Rotation(math.radians(spin), 4, 'Z')
    return m


def xform(obj, loc=None, rot=None, axis=None, spin=0.0, scale=None, pivot=None):
    """Bake a transform into the mesh data (object matrix stays identity).

    Order: scale, then rotate (``rot`` / ``axis`` / ``spin``, see ``orient``), both about
    ``pivot`` (default world origin), then translate by ``loc``.  Returns ``obj``.
    Works on a list of objects too."""
    if isinstance(obj, (list, tuple)):
        for o in aslist(obj):
            xform(o, loc, rot, axis, spin, scale, pivot)
        return obj
    m = orient(rot, axis, spin)
    if scale is not None:
        s = (scale, scale, scale) if isinstance(scale, (int, float)) else tuple(scale)
        m = m @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
    if pivot is not None:
        p = V(pivot)
        m = Matrix.Translation(p) @ m @ Matrix.Translation(-p)
    if loc is not None:
        m = Matrix.Translation(V(loc)) @ m
    me = obj.data
    me.transform(m)
    if m.to_3x3().determinant() < 0:
        me.flip_normals()
    me.update()
    return obj


def world_matrix(obj):
    """World matrix computed from the parent chain (does not need a depsgraph update)."""
    m = obj.matrix_basis.copy()
    if obj.parent is not None:
        m = world_matrix(obj.parent) @ obj.matrix_parent_inverse @ m
    return m


def cli_args():
    """Options passed after ``--`` on the Blender command line, as a dict.

    ``--only <substr>`` build only models whose name contains substr;
    ``--no-render`` skip the contact sheet; ``--no-bake`` skip vertex colours;
    ``--out <dir>`` write GLB + previews into <dir> instead of the repo (scratch iteration);
    ``--views a,b`` restrict contact-sheet views; ``--samples n``; ``--vcol`` also render the
    vertex-colour debug sheet."""
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = {'only': None, 'render': True, 'bake': True, 'out': None, 'views': None, 'samples': None, 'vcol': False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--only':
            i += 1
            out['only'] = argv[i]
        elif a == '--no-render':
            out['render'] = False
        elif a == '--no-bake':
            out['bake'] = False
        elif a == '--out':
            i += 1
            out['out'] = argv[i]
        elif a == '--views':
            i += 1
            out['views'] = argv[i].split(',')
        elif a == '--samples':
            i += 1
            out['samples'] = int(argv[i])
        elif a == '--vcol':
            out['vcol'] = True
        i += 1
    return out
