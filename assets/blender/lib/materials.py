"""Palette materials (docs/ASSET_SPEC.md).  Models may ONLY use these names - the engine
swaps each one for its real procedural PBR material by name.

In Blender every palette entry gets a Principled BSDF preview look.  The preview shader also
reads the baked vertex colours (AO / edge wear / cavity dirt) the same way the engine will, so
contact sheets show chipped edges and grime once ``bake_vertex_colors`` has run.  For GLB
export the node trees are temporarily reduced to plain factors (``plain_materials``)."""
import bpy

from .core import aslist

__all__ = ['PALETTE', 'mat', 'assign', 'assign_faces', 'signature', 'plain_materials', 'is_emissive',
           'used_materials']

VCOL_NAME = 'Col'


def _lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex(h):
    """0xRRGGBB (sRGB) -> linear RGBA tuple."""
    return (_lin((h >> 16) & 255), _lin((h >> 8) & 255), _lin(h & 255), 1.0)


def _p(color, metallic, roughness, kind, **kw):
    d = {'color': color, 'metallic': metallic, 'roughness': roughness, 'kind': kind}
    d.update(kw)
    return d


# kind drives the preview shader: paint / metal / plain / emissive / glass / hazard / chitin /
# organic / crystal / rock
PALETTE = {
    # --- player tech -------------------------------------------------------------------
    'hull_primary': _p(0xd9d4c7, 0.10, 0.42, 'paint', wear=0x8a8d92),
    'hull_secondary': _p(0x34404f, 0.25, 0.48, 'paint', wear=0x8a8d92),
    'hull_accent': _p(0x2aa9c9, 0.15, 0.40, 'paint', wear=0x9a9da2),
    'metal_dark': _p(0x2a2d33, 0.90, 0.42, 'metal', wear=0x7d828a),
    'metal_bare': _p(0xa9adb3, 1.00, 0.28, 'metal', wear=0xd0d3d8),
    'metal_heat': _p(0x4d4560, 1.00, 0.33, 'metal', wear=0x8f7a6a, heat=True),
    'copper': _p(0xb87333, 1.00, 0.30, 'metal', wear=0xe0a070),
    'rubber': _p(0x151515, 0.00, 0.85, 'plain'),
    'ceramic': _p(0xe8e4da, 0.00, 0.22, 'plain', coat=0.6),
    'carbon': _p(0x1c1e22, 0.20, 0.50, 'plain', coat=0.5),
    'glass': _p(0x9fd8ff, 0.00, 0.04, 'glass', alpha=0.35, transmission=0.9),
    'glass_dark': _p(0x08141c, 0.30, 0.06, 'plain', coat=1.0),
    'emissive_primary': _p(0x0c0c0c, 0.00, 0.40, 'emissive', emission=(0x33d6ff, 14.0)),
    'emissive_secondary': _p(0x0c0c0c, 0.00, 0.40, 'emissive', emission=(0xffa630, 10.0)),
    'screen': _p(0x061018, 0.00, 0.18, 'emissive', emission=(0x2a9cc0, 2.0)),
    'hazard': _p(0xe0b000, 0.15, 0.55, 'hazard', wear=0x8a8d92),
    # --- the Chorus --------------------------------------------------------------------
    'chitin_dark': _p(0x150d20, 0.55, 0.30, 'chitin', wear=0x6a4c8a, film=380.0),
    'chitin_light': _p(0xd8cfc0, 0.05, 0.45, 'organic', wear=0xf0ead8),
    'chitin_mid': _p(0x4a2b45, 0.25, 0.50, 'chitin', wear=0x8a6a80, film=0.0),
    'flesh': _p(0x6b2f4a, 0.00, 0.55, 'organic', sss=0.4),
    'membrane': _p(0x9a4fb0, 0.00, 0.30, 'glass', alpha=0.6, transmission=0.5),
    'crystal': _p(0x2a0a30, 0.10, 0.12, 'crystal', emission=(0xe040fb, 4.0)),
    'crystal_core': _p(0x200020, 0.00, 0.10, 'emissive', emission=(0xff9cf7, 12.0)),
    'eye': _p(0x000000, 0.00, 0.20, 'emissive', emission=(0xff3060, 10.0)),
    # --- environment -------------------------------------------------------------------
    'concrete': _p(0x7d7f80, 0.00, 0.88, 'rock'),
    'plate_floor': _p(0x4a4f57, 0.70, 0.52, 'metal', wear=0x9a9ea6),
    'plate_trim': _p(0x2f3338, 0.80, 0.45, 'metal', wear=0x8a8e96),
    'grating': _p(0x26292d, 0.80, 0.58, 'metal', wear=0x7a7e86),
    'pipe': _p(0x6c6f73, 0.90, 0.40, 'metal', wear=0xb0b4ba),
    'rock': _p(0x6b655c, 0.00, 0.92, 'rock'),
    'rock_dark': _p(0x34302c, 0.00, 0.92, 'rock'),
    'ice': _p(0xbfe6ff, 0.00, 0.10, 'glass', alpha=0.85, transmission=0.6),
    'sand_stone': _p(0xb98d5e, 0.00, 0.90, 'rock'),
    'basalt': _p(0x24211f, 0.10, 0.78, 'rock'),
    'lava_glow': _p(0x100000, 0.00, 0.60, 'emissive', emission=(0xff5a10, 9.0)),
    'foliage_a': _p(0x1f6b4a, 0.00, 0.65, 'organic', sss=0.2),
    'foliage_b': _p(0x2c8f7a, 0.00, 0.65, 'organic', sss=0.2),
    'fungus': _p(0x5a2c86, 0.00, 0.60, 'organic', sss=0.3),   # giant cap skin
    'moss': _p(0x35602a, 0.00, 0.95, 'organic', sss=0.1),     # matte cushions, never sways
    'bark': _p(0x3b2a22, 0.00, 0.90, 'rock'),
    'bio_glow': _p(0x04121a, 0.00, 0.40, 'emissive', emission=(0x30ffd0, 6.0)),
    'snow': _p(0xf2f6fa, 0.00, 0.75, 'organic', sss=0.3),
    'solar_cell': _p(0x0b1a3a, 0.60, 0.18, 'plain', coat=1.0),
    'light_strip': _p(0x101010, 0.00, 0.40, 'emissive', emission=(0x7fe9ff, 7.0)),
    'lamp_warm': _p(0x101010, 0.00, 0.40, 'emissive', emission=(0xffc58a, 9.0)),   # work-light lens, steady
    'ember': _p(0x2a1000, 0.00, 0.30, 'emissive', emission=(0xffb030, 22.0)),
}

EMISSIVE = {k for k, v in PALETTE.items() if 'emission' in v}

_signature = {}   # palette name -> overriding hex colour for the preview
_plain = False    # True while exporting


def is_emissive(name):
    """True if the palette material glows (kinds 'emissive' / 'crystal')."""
    return name.split('.')[0] in EMISSIVE


def signature(color, glow=None):
    """Preview-only: tint ``hull_accent`` and ``emissive_primary`` with the tower's
    signature colour (0xRRGGBB).  The engine applies the real tint per tower at runtime, so
    this only makes the contact sheet honest (orange Scorch, yellow Javelin...)."""
    _signature['hull_accent'] = color
    _signature['emissive_primary'] = glow if glow is not None else color
    for n in ('hull_accent', 'emissive_primary'):
        if n in bpy.data.materials:
            _build(bpy.data.materials[n], n)


def _set(nt, inp, v):
    if isinstance(v, bpy.types.NodeSocket):
        nt.links.new(v, inp)
    else:
        inp.default_value = v


class _G:
    """Tiny shader-graph builder."""

    def __init__(self, nt):
        self.nt = nt

    def node(self, t, **props):
        n = self.nt.nodes.new(t)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def math(self, op, a, b=None, clamp=False):
        n = self.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        _set(self.nt, n.inputs[0], a)
        if b is not None:
            _set(self.nt, n.inputs[1], b)
        return n.outputs[0]

    def mix(self, fac, a, b, blend='MIX'):
        n = self.node('ShaderNodeMixRGB', blend_type=blend)
        _set(self.nt, n.inputs['Fac'], fac)
        _set(self.nt, n.inputs['Color1'], a)
        _set(self.nt, n.inputs['Color2'], b)
        return n.outputs['Color']

    def ramp(self, x, lo, hi):
        n = self.node('ShaderNodeMapRange', clamp=True)
        _set(self.nt, n.inputs['Value'], x)
        n.inputs['From Min'].default_value = lo
        n.inputs['From Max'].default_value = hi
        return n.outputs['Result']

    def noise(self, vec, scale, detail=3.0, rough=0.55):
        n = self.node('ShaderNodeTexNoise')
        self.nt.links.new(vec, n.inputs['Vector'])
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        return n.outputs['Fac']


def _build(m, name):
    spec = PALETTE[name]
    color = _hex(_signature.get(name, spec['color'])) if 'emission' not in spec else _hex(spec['color'])
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    I = b.inputs
    I['Base Color'].default_value = color
    I['Metallic'].default_value = spec['metallic']
    I['Roughness'].default_value = spec['roughness']
    m.diffuse_color = color
    m.metallic = spec['metallic']
    m.roughness = spec['roughness']
    if 'emission' in spec:
        ehex, strength = spec['emission']
        ecol = _hex(_signature.get(name, ehex))
        I['Emission Color'].default_value = ecol
        I['Emission Strength'].default_value = strength
        m.diffuse_color = ecol
    alpha = spec.get('alpha', 1.0)
    if alpha < 1.0:
        I['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    if _plain:
        return m
    # ---------------- preview-only richness below (never exported) ----------------
    kind = spec['kind']
    if spec.get('coat'):
        I['Coat Weight'].default_value = spec['coat']
        I['Coat Roughness'].default_value = 0.08
    if spec.get('transmission'):
        I['Transmission Weight'].default_value = spec['transmission']
        I['Alpha'].default_value = 1.0
        I['IOR'].default_value = 1.45
    if spec.get('sss'):
        I['Subsurface Weight'].default_value = spec['sss']
        I['Subsurface Radius'].default_value = (0.08, 0.04, 0.03)
    if kind in ('emissive', 'glass'):
        return m
    g = _G(nt)
    tc = g.node('ShaderNodeTexCoord').outputs['Object']
    att = g.node('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name=VCOL_NAME)
    sep = g.node('ShaderNodeSeparateColor')
    nt.links.new(att.outputs['Color'], sep.inputs['Color'])
    has = att.outputs['Alpha']                       # 0 when the model has no baked colours yet
    ao, wear, dirt = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    n_big = g.noise(tc, 2.2, 4.0)
    n_fine = g.noise(tc, 38.0, 2.0, 0.7)
    base = color
    rough = spec['roughness']
    metal = spec['metallic']

    if kind == 'hazard':
        wave = g.node('ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL')
        nt.links.new(tc, wave.inputs['Vector'])
        wave.inputs['Scale'].default_value = 5.2
        wave.inputs['Distortion'].default_value = 0.0
        stripe = g.ramp(wave.outputs['Fac'], 0.48, 0.52)
        base = g.mix(stripe, _hex(0x0d0d0f), color)
    if spec.get('heat'):
        # heat-blued steel: straw -> purple -> blue patches
        base = g.mix(g.ramp(n_big, 0.35, 0.7), _hex(0x3c4a78), _hex(0x6a4a52))
        base = g.mix(g.ramp(n_fine, 0.55, 0.8), base, _hex(0x7a6850))
    if kind in ('chitin',):
        base = g.mix(g.ramp(n_big, 0.3, 0.75), color, _hex(0x2a1840) if name == 'chitin_dark' else _hex(0x5a3050))
        I['Coat Weight'].default_value = 0.8
        I['Coat Roughness'].default_value = 0.12
        if spec.get('film'):
            I['Thin Film Thickness'].default_value = spec['film']
            I['Thin Film IOR'].default_value = 1.6
            I['Coat Tint'].default_value = _hex(0x9a70ff)
    if kind == 'crystal':
        lw = g.node('ShaderNodeLayerWeight')
        lw.inputs['Blend'].default_value = 0.35
        _set(nt, I['Emission Strength'], g.math('MULTIPLY', g.math('SUBTRACT', 1.25, lw.outputs['Facing']), spec['emission'][1]))
        I['Coat Weight'].default_value = 1.0
        return m
    if kind in ('rock', 'organic'):
        dark = g.mix(0.35, base, _hex(0x000000))
        light = g.mix(0.18, base, _hex(0xffffff))
        base = g.mix(g.ramp(n_big, 0.3, 0.7), dark, light)

    # edge wear (vertex colour G) and cavity dirt (B), broken up with noise
    if 'wear' in spec:
        wmask = g.ramp(g.math('MULTIPLY', wear, g.math('ADD', 0.45, n_fine)), 0.42, 0.72)
        wmask = g.math('MULTIPLY', wmask, has)
        amount = 0.85 if kind in ('paint', 'hazard') else 0.6
        wfac = g.math('MULTIPLY', wmask, amount)
        base = g.mix(wfac, base, _hex(spec['wear']))
        if kind in ('paint', 'hazard'):
            metal = g.mix(wfac, (metal,) * 3 + (1,), (1.0, 1.0, 1.0, 1.0))
            rough = g.mix(wfac, (rough,) * 3 + (1,), (0.34,) * 3 + (1,))
        else:
            rough = g.math('SUBTRACT', rough, g.math('MULTIPLY', wfac, 0.12))
    dmask = g.math('MULTIPLY', g.math('MULTIPLY', dirt, g.math('ADD', 0.35, n_big)), has, clamp=True)
    base = g.mix(g.math('MULTIPLY', dmask, 0.65), base, _hex(0x0b0a09))
    rough = g.math('ADD', rough, g.math('MULTIPLY', dmask, 0.3))
    # baked AO, lightly multiplied (Cycles already shades real occlusion)
    aofac = g.math('MULTIPLY', g.math('SUBTRACT', 1.0, ao), g.math('MULTIPLY', has, 0.45))
    base = g.mix(aofac, base, _hex(0x000000))
    # subtle roughness breakup so large panels are not CG-flat
    rough = g.math('ADD', rough, g.math('MULTIPLY', g.math('SUBTRACT', n_big, 0.5), 0.16), clamp=True)
    _set(nt, I['Base Color'], base)
    _set(nt, I['Roughness'], rough)
    _set(nt, I['Metallic'], metal)
    return m


def mat(name):
    """Return (creating on first use) the palette material ``name``.  Raises ``KeyError``
    for names that are not in docs/ASSET_SPEC.md."""
    if name not in PALETTE:
        raise KeyError(f"'{name}' is not a palette material. Valid names: {', '.join(sorted(PALETTE))}")
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        _build(m, name)
    return m


def plain_materials(on):
    """Switch all palette materials between the rich preview node trees (``on=False``) and
    plain Principled factors (``on=True``) - used around GLB export so the file carries
    clean base colour / metallic / roughness / emission values."""
    global _plain
    _plain = bool(on)
    for m in bpy.data.materials:
        if m.name in PALETTE:
            _build(m, m.name)


def _slot(obj, name):
    m = mat(name)
    for i, s in enumerate(obj.material_slots):
        if s.material == m:
            return i
    obj.data.materials.append(m)
    return len(obj.material_slots) - 1


def assign(obj, name):
    """Give every face of ``obj`` (or of each object in a list) the palette material."""
    for o in aslist(obj):
        m = mat(name)
        o.data.materials.clear()
        o.data.materials.append(m)
        for p in o.data.polygons:
            p.material_index = 0
    return obj


def assign_faces(obj, name, predicate):
    """Assign palette material ``name`` to the faces where
    ``predicate(center: Vector, normal: Vector, face: MeshPolygon)`` is true, e.g.
    ``assign_faces(o, 'hull_accent', lambda c, n, f: n.z > 0.9 and c.z > 1.2)``.
    Returns the number of faces changed."""
    if not obj.material_slots:
        raise ValueError(f'{obj.name}: assign a base material first')
    idx = _slot(obj, name)
    n = 0
    for p in obj.data.polygons:
        if predicate(p.center, p.normal, p):
            p.material_index = idx
            n += 1
    return n


def used_materials(obj):
    """Set of material names actually used by faces of a mesh object (None for empty slots)."""
    names = [s.material.name if s.material else None for s in obj.material_slots]
    used = set()
    for p in obj.data.polygons:
        used.add(names[p.material_index] if p.material_index < len(names) else None)
    return used
