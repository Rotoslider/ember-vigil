"""Studio preview renders: single views and the 4-view contact sheet every model ships with.

Cycles on the GPU (OptiX/CUDA when available) at low samples + OpenImageDenoise, AgX tone
mapping, compositor bloom for emissives.  The rig is camera-relative (key from camera-left,
rim from behind), so every tile is lit the same flattering way; everything scales with the
model's bounding radius, so a 1 m skitter and a 10 m boss are framed and exposed alike."""
import math
import os
import shutil
import tempfile
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

from .core import PREVIEWS_DIR, V, log, new_object, world_matrix
from .hier import descendants, find, meshes_of
from .ops import tri_count

__all__ = ['VIEWS', 'render_contact_sheet', 'render_view', 'render_vertex_colors']

#: Named camera set-ups.  yaw 0 = looking at the model's front (it faces -Y), positive yaw
#: walks the camera towards +X; pitch = degrees above the horizon; zoom > 1 moves in.
VIEWS = {
    'hero': dict(yaw=35, pitch=18, lens=70, zoom=1.0, label='FRONT 3/4'),
    'side': dict(yaw=90, pitch=5, lens=90, zoom=1.0, label='SIDE'),
    'top': dict(yaw=35, pitch=55, lens=70, zoom=1.0, label='GAMEPLAY 55\u00b0', inset=True),
    'detail': dict(yaw=-30, pitch=22, lens=85, zoom=2.2, focus='auto', label='DETAIL'),
    'front': dict(yaw=0, pitch=8, lens=90, zoom=1.0, label='FRONT'),
    'back': dict(yaw=180, pitch=12, lens=90, zoom=1.0, label='BACK'),
    'rear': dict(yaw=145, pitch=22, lens=70, zoom=1.0, label='REAR 3/4'),
    'low': dict(yaw=-25, pitch=4, lens=50, zoom=1.0, label='LOW'),
    'plan': dict(yaw=0, pitch=89, lens=90, zoom=1.0, label='PLAN'),
}

BACKDROP_HORIZON = (0.012, 0.014, 0.018)
BACKDROP_ZENITH = (0.030, 0.036, 0.048)
INGAME_PX_PER_M = 30.0   # ~45-50 m camera distance on a 1080p screen


def _gpu(scene):
    """Enable the best Cycles GPU backend available; fall back to CPU."""
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
    except KeyError:
        return 'NONE'
    for t in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
        try:
            prefs.compute_device_type = t
            prefs.get_devices()
        except Exception:
            continue
        devs = [d for d in prefs.devices if d.type == t]
        if devs:
            for d in prefs.devices:
                d.use = (d.type == t)
            scene.cycles.device = 'GPU'
            return t
    scene.cycles.device = 'CPU'
    return 'CPU'


def _model_points(root, limit=40000):
    pts = []
    for o in meshes_of(root):
        n = len(o.data.vertices)
        if not n:
            continue
        co = np.empty(n * 3, dtype=np.float64)
        o.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        m = np.array(world_matrix(o))
        pts.append(co @ m[:3, :3].T + m[:3, 3])
    if not pts:
        return np.zeros((1, 3))
    P = np.concatenate(pts)
    if len(P) > limit:
        P = P[:: len(P) // limit + 1]
    return P


class _Studio:
    """Temporary studio (floor, lights, world, camera, compositor) around a model."""

    def __init__(self, root, samples=64, bloom=True):
        self.root = root
        self.scene = scene = bpy.context.scene
        self.P = _model_points(root)
        lo, hi = self.P.min(axis=0), self.P.max(axis=0)
        self.lo, self.hi = lo, hi
        self.center = (lo + hi) / 2
        self.radius = max(float(np.linalg.norm(hi - lo)) / 2, 0.05)
        self.objs = []
        self.datas = []
        R = self.radius
        self.coll = bpy.data.collections.new('_studio')
        scene.collection.children.link(self.coll)

        # ---- render settings
        scene.render.engine = 'CYCLES'
        self.device = _gpu(scene)
        c = scene.cycles
        c.samples = samples
        c.use_adaptive_sampling = True
        c.adaptive_threshold = 0.015
        c.use_denoising = True
        try:
            c.denoiser = 'OPENIMAGEDENOISE'
            c.denoising_use_gpu = self.device != 'CPU'
        except Exception:
            pass
        c.max_bounces = 6
        c.diffuse_bounces = 3
        c.glossy_bounces = 4
        c.transmission_bounces = 6
        c.transparent_max_bounces = 8
        c.caustics_reflective = False
        c.caustics_refractive = False
        c.sample_clamp_indirect = 8.0
        c.filter_width = 1.4
        scene.render.use_persistent_data = True
        scene.render.film_transparent = False
        scene.render.image_settings.file_format = 'PNG'
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.image_settings.compression = 20
        scene.render.resolution_percentage = 100
        scene.display_settings.display_device = 'sRGB'
        try:
            scene.view_settings.view_transform = 'AgX'
            scene.view_settings.look = 'AgX - Medium High Contrast'
        except Exception:
            scene.view_settings.view_transform = 'Filmic'
        scene.view_settings.exposure = 0.0
        scene.view_settings.gamma = 1.0

        # ---- world: dark vertical gradient
        w = bpy.data.worlds.new('_studio_world')
        w.use_nodes = True
        nt = w.node_tree
        nt.nodes.clear()
        tc = nt.nodes.new('ShaderNodeTexCoord')
        sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        mr = nt.nodes.new('ShaderNodeMapRange')
        mr.inputs['From Min'].default_value = -0.02
        mr.inputs['From Max'].default_value = 0.75
        mix = nt.nodes.new('ShaderNodeMixRGB')
        mix.inputs['Color1'].default_value = (*BACKDROP_HORIZON, 1)
        mix.inputs['Color2'].default_value = (*BACKDROP_ZENITH, 1)
        bg = nt.nodes.new('ShaderNodeBackground')
        bg.inputs['Strength'].default_value = 1.0
        out = nt.nodes.new('ShaderNodeOutputWorld')
        nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
        nt.links.new(sep.outputs['Z'], mr.inputs['Value'])
        nt.links.new(mr.outputs['Result'], mix.inputs['Fac'])
        nt.links.new(mix.outputs['Color'], bg.inputs['Color'])
        nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
        self.prev_world = scene.world
        scene.world = w
        self.world = w

        # ---- floor: dark satin disc that fades into the backdrop colour
        ground_z = float(min(lo[2], 0.0)) if lo[2] > -0.05 * R else float(lo[2])
        self.ground_z = ground_z
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=True, radius=80 * R, segments=96)
        me = bpy.data.meshes.new('_studio_floor')
        bm.to_mesh(me)
        bm.free()
        floor = bpy.data.objects.new('_studio_floor', me)
        floor.location = (self.center[0], self.center[1], ground_z - 0.0005)
        self.coll.objects.link(floor)
        self.objs.append(floor)
        fm = bpy.data.materials.new('_studio_floor')
        fm.use_nodes = True
        nt = fm.node_tree
        nt.nodes.clear()
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        dist = nt.nodes.new('ShaderNodeVectorMath')
        dist.operation = 'DISTANCE'
        dist.inputs[1].default_value = (self.center[0], self.center[1], ground_z)
        fade = nt.nodes.new('ShaderNodeMapRange')
        fade.interpolation_type = 'SMOOTHSTEP'
        fade.inputs['From Min'].default_value = 2.0 * R
        fade.inputs['From Max'].default_value = 9.0 * R
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 1.2 / R
        noise.inputs['Detail'].default_value = 6.0
        rr = nt.nodes.new('ShaderNodeMapRange')
        rr.inputs['To Min'].default_value = 0.42
        rr.inputs['To Max'].default_value = 0.7
        pb = nt.nodes.new('ShaderNodeBsdfPrincipled')
        pb.inputs['Base Color'].default_value = (0.02, 0.022, 0.026, 1)
        pb.inputs['Metallic'].default_value = 0.0
        pb.inputs['Specular IOR Level'].default_value = 0.22
        em = nt.nodes.new('ShaderNodeEmission')
        em.inputs['Color'].default_value = (*BACKDROP_HORIZON, 1)
        ms = nt.nodes.new('ShaderNodeMixShader')
        fo = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(geo.outputs['Position'], dist.inputs[0])
        nt.links.new(dist.outputs['Value'], fade.inputs['Value'])
        nt.links.new(geo.outputs['Position'], noise.inputs['Vector'])
        nt.links.new(noise.outputs['Fac'], rr.inputs['Value'])
        nt.links.new(rr.outputs['Result'], pb.inputs['Roughness'])
        nt.links.new(fade.outputs['Result'], ms.inputs['Fac'])
        nt.links.new(pb.outputs['BSDF'], ms.inputs[1])
        nt.links.new(em.outputs['Emission'], ms.inputs[2])
        nt.links.new(ms.outputs['Shader'], fo.inputs['Surface'])
        me.materials.append(fm)
        self.datas += [me, fm]

        # ---- camera-relative light rig (rig -Y = towards the camera)
        rig = bpy.data.objects.new('_studio_rig', None)
        rig.location = (self.center[0], self.center[1], self.center[2])
        self.coll.objects.link(rig)
        self.objs.append(rig)
        self.rig = rig
        k = 7.5 * R * R  # watts per unit of "energy" below, scales exposure with model size

        def area(name, yaw, elev, dist, size, energy, color, shape='DISK', size_y=None, spread=180.0):
            ld = bpy.data.lights.new(name, 'AREA')
            ld.shape = shape
            ld.size = size * R
            if size_y is not None:
                ld.size_y = size_y * R
            ld.energy = energy * k
            ld.color = color
            ld.spread = math.radians(spread)
            o = bpy.data.objects.new(name, ld)
            y, e = math.radians(yaw), math.radians(elev)
            p = Vector((math.sin(y) * math.cos(e), -math.cos(y) * math.cos(e), math.sin(e))) * dist * R
            o.location = p
            o.rotation_euler = (-p).to_track_quat('-Z', 'Y').to_euler()
            o.parent = rig
            self.coll.objects.link(o)
            self.objs.append(o)
            self.datas.append(ld)
            return o
        area('_key', -42, 50, 4.6, 3.2, 26.0, (1.0, 0.95, 0.88))
        area('_fill', 62, 14, 5.0, 5.0, 5.0, (0.72, 0.84, 1.0))
        area('_rim', 152, 34, 4.8, 2.2, 34.0, (0.78, 0.9, 1.0))
        area('_kick', -128, 16, 4.8, 1.8, 14.0, (1.0, 0.86, 0.72))
        area('_top', 0, 88, 4.2, 6.0, 5.0, (0.9, 0.95, 1.0), 'RECTANGLE', 1.2)

        # ---- camera
        cd = bpy.data.cameras.new('_studio_cam')
        cd.sensor_width = 36.0
        cd.clip_start = 0.02 * R
        cd.clip_end = 400 * R
        cam = bpy.data.objects.new('_studio_cam', cd)
        self.coll.objects.link(cam)
        self.objs.append(cam)
        self.datas.append(cd)
        self.cam = cam
        scene.camera = cam

        # ---- compositor: bloom
        scene.use_nodes = True
        nt = scene.node_tree
        nt.nodes.clear()
        rl = nt.nodes.new('CompositorNodeRLayers')
        comp = nt.nodes.new('CompositorNodeComposite')
        src = rl.outputs['Image']
        if bloom:
            gl = nt.nodes.new('CompositorNodeGlare')
            try:
                gl.glare_type = 'BLOOM'
                gl.quality = 'HIGH'
                gl.inputs['Threshold'].default_value = 1.6
                gl.inputs['Smoothness'].default_value = 0.4
                gl.inputs['Strength'].default_value = 0.35
                gl.inputs['Saturation'].default_value = 1.0
                gl.inputs['Size'].default_value = 0.55
            except Exception as e:  # older node layout
                log('glare setup fallback:', e)
            nt.links.new(src, gl.inputs['Image'])
            src = gl.outputs['Image']
        nt.links.new(src, comp.inputs['Image'])

    # -------------------------------------------------------------------------------------
    def focus_point(self):
        fx = find(self.root, 'fx_main')
        if fx is not None:
            return np.array(world_matrix(fx).translation)
        c = self.center.copy()
        c[2] = self.lo[2] + (self.hi[2] - self.lo[2]) * 0.62
        c[1] = self.center[1] - (self.hi[1] - self.lo[1]) * 0.2
        return c

    def aim(self, view, res):
        """Place the camera for a view dict; returns pixels-per-metre at the target."""
        yaw, pitch = math.radians(view.get('yaw', 35)), math.radians(view.get('pitch', 18))
        lens = view.get('lens', 70)
        zoom = view.get('zoom', 1.0)
        margin = view.get('margin', 1.07)
        d = np.array([math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)])
        f = -d
        r = np.cross(f, [0, 0, 1.0])
        if np.linalg.norm(r) < 1e-6:
            r = np.array([1.0, 0, 0])
        r /= np.linalg.norm(r)
        u = np.cross(r, f)
        aspect = res[0] / res[1]
        tx = 18.0 / lens
        ty = tx / aspect
        focus = view.get('focus')
        if focus is not None:
            target = self.focus_point() if isinstance(focus, str) else np.array(V(focus))
            rel = self.P - self.center
            dist = max(float(np.max(np.abs(rel @ r) / tx - rel @ f)), float(np.max(np.abs(rel @ u) / ty - rel @ f)))
            dist = dist * margin / zoom
        else:
            target = self.center.copy()
            for _ in range(3):
                rel = self.P - target
                x, y, z = rel @ r, rel @ u, rel @ f
                dist = max(float(np.max(np.abs(x) / tx - z)), float(np.max(np.abs(y) / ty - z)))
                depth = np.maximum(dist + z, 1e-6)
                sx, sy = x / depth, y / depth          # perspective-projected extents
                cx, cy = (sx.min() + sx.max()) / 2, (sy.min() + sy.max()) / 2
                target = target + (r * cx + u * cy) * dist
            rel = self.P - target
            dist = max(float(np.max(np.abs(rel @ r) / tx - rel @ f)), float(np.max(np.abs(rel @ u) / ty - rel @ f)))
            dist = dist * margin / zoom
        pos = target + d * dist
        self.cam.location = pos
        self.cam.rotation_euler = Vector(f).to_track_quat('-Z', 'Y').to_euler()
        self.cam.data.lens = lens
        self.rig.rotation_euler = (0, 0, yaw)
        return (res[0] / 2) / (dist * tx)

    def shoot(self, view, path, res):
        sc = self.scene
        sc.render.resolution_x, sc.render.resolution_y = res
        ppm = self.aim(view, res)
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        return ppm

    def close(self):
        sc = self.scene
        sc.world = self.prev_world
        sc.camera = None
        sc.use_nodes = False
        sc.view_layers[0].material_override = None
        for o in self.objs:
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(self.coll)
        for d in self.datas:
            try:
                bpy.data.batch_remove([d])
            except Exception:
                pass
        bpy.data.worlds.remove(self.world)


# --------------------------------------------------------------------------------------------
# image helpers (numpy <-> Blender images; rows are bottom-up like Blender's)
# --------------------------------------------------------------------------------------------

def _load(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)


def _save(arr, path):
    h, w = arr.shape[:2]
    img = bpy.data.images.new('_sheet', w, h, alpha=False)
    img.pixels.foreach_set(np.ascontiguousarray(arr, dtype=np.float32).ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def _downscale(a, k):
    h, w = a.shape[:2]
    h2, w2 = h // k, w // k
    return a[:h2 * k, :w2 * k].reshape(h2, k, w2, k, a.shape[2]).mean(axis=(1, 3))


def _draw_labels(path, labels):
    """labels: list of (text, x, y_from_top, size, rgba).  Uses blf -> imbuf (headless ok)."""
    try:
        import blf
        import imbuf
        ib = imbuf.load(path)
        w, h = ib.size
        with blf.bind_imbuf(0, ib, display_name='sRGB'):
            for (text, x, y, size, col) in labels:
                blf.size(0, size)
                blf.color(0, *col)
                blf.position(0, x, h - y - size, 0)
                blf.draw_buffer(0, text)
        imbuf.write(ib, filepath=path)
        return True
    except Exception as e:
        log('labels skipped:', e)
        return False


def _dims(root):
    P = _model_points(root, 10 ** 9)
    lo, hi = P.min(axis=0), P.max(axis=0)
    rad = float(np.max(np.hypot(P[:, 0], P[:, 1])))
    return hi - lo, rad


# --------------------------------------------------------------------------------------------
# public API
# --------------------------------------------------------------------------------------------

def render_view(root, path, view='hero', res=(1600, 900), samples=64, **overrides):
    """Render one studio view of the model under ``root`` to ``path`` (PNG).

    ``view`` is a name from ``VIEWS`` or a dict; keyword overrides tweak it, e.g.
    ``render_view(root, '/tmp/x.png', 'detail', focus=(0, -1, 1.6), zoom=4)``."""
    v = dict(VIEWS[view]) if isinstance(view, str) else dict(view)
    v.update(overrides)
    st = _Studio(root, samples)
    try:
        st.shoot(v, path, res)
    finally:
        st.close()
    return path


def render_contact_sheet(root, name=None, views=('hero', 'side', 'top', 'detail'), out_dir=None, tile=(1200, 675),
                         samples=64, label=True, focus=None, zoom=None):
    """Render the model's contact sheet -> ``assets/previews/<name>.png`` (one image, the
    views tiled 2 x 2: front-3/4 hero, side, gameplay angle with an in-game-scale inset, and
    a detail close-up aimed at ``fx_main`` or ``focus``).  Returns the file path.

    ``views``  names from ``VIEWS`` or dicts;  ``focus`` / ``zoom`` override the detail view;
    ``out_dir`` redirects the output (scratch iterations)."""
    t0 = time.time()
    name = name or root.name
    out_dir = out_dir or PREVIEWS_DIR
    os.makedirs(out_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='ev_sheet_')
    vlist = []
    for v in views:
        d = dict(VIEWS[v]) if isinstance(v, str) else dict(v)
        if d.get('focus') is not None:
            if focus is not None:
                d['focus'] = focus
            if zoom is not None:
                d['zoom'] = zoom
        vlist.append(d)
    n = len(vlist)
    cols = 2 if n > 1 else 1
    rows = (n + cols - 1) // cols
    tw, th = tile
    sheet = np.zeros((rows * th, cols * tw, 4), dtype=np.float32)
    sheet[..., 3] = 1.0
    labels = []
    st = _Studio(root, samples)
    try:
        for i, v in enumerate(vlist):
            p = os.path.join(tmp, f'v{i}.png')
            ppm = st.shoot(v, p, (tw, th))
            a = _load(p)
            if v.get('inset'):
                k = max(1, int(round(ppm / INGAME_PX_PER_M)))
                if k > 1:
                    small = _downscale(a, k)
                    sh, sw = small.shape[:2]
                    bw, bh = min(sw, 260), min(sh, 190)
                    x0, y0 = (sw - bw) // 2, (sh - bh) // 2
                    crop = small[y0:y0 + bh, x0:x0 + bw]
                    px, py = 18, 18
                    a[py - 2:py + bh + 2, px - 2:px + bw + 2, :3] = 0.22
                    a[py:py + bh, px:px + bw] = crop
                    v['_inset_box'] = (px, py, bw, bh)
            col, row = i % cols, i // cols
            y0 = (rows - 1 - row) * th
            sheet[y0:y0 + th, col * tw:(col + 1) * tw] = a
            x_l, y_t = col * tw + 16, row * th + 12
            labels.append((v.get('label', ''), x_l, y_t, 17, (0.62, 0.68, 0.74, 1.0)))
            if '_inset_box' in v:
                px, py, bw, bh = v['_inset_box']
                labels.append(('in-game scale', col * tw + px + 2, row * th + th - py - bh - 24, 14, (0.75, 0.8, 0.86, 1.0)))
    finally:
        st.close()
    # separators
    for c in range(1, cols):
        sheet[:, c * tw - 1:c * tw + 1, :3] = 0.0
    for r in range(1, rows):
        sheet[r * th - 1:r * th + 1, :, :3] = 0.0
    path = os.path.join(out_dir, f'{name}.png')
    foot = 60 if label else 0                   # caption strip below the tiles
    if foot:
        strip = np.zeros((foot, cols * tw, 4), dtype=np.float32)
        strip[..., :3] = 0.035
        strip[..., 3] = 1.0
        sheet = np.concatenate([strip, sheet])  # row 0 is the bottom of the image
    _save(sheet, path)
    if label:
        size, rad = _dims(root)
        ms = meshes_of(root)
        mats = sorted({s.material.name for o in ms for s in o.material_slots if s.material})
        head = f'{name}    {tri_count(ms):,} tris    {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f} m  (footprint \u2300 {2 * rad:.2f} m)'
        sub = f'{len(ms)} meshes, {len(descendants(root))} nodes    materials: ' + ', '.join(mats)
        H = rows * th + foot
        labels.append((head, 16, H - 53, 20, (0.92, 0.95, 0.98, 1.0)))
        labels.append((sub, 16, H - 25, 14, (0.55, 0.6, 0.66, 1.0)))
        _draw_labels(path, labels)
    shutil.rmtree(tmp, ignore_errors=True)
    log(f'contact sheet {path}  ({time.time() - t0:.1f} s, {st.device})')
    return path


def render_vertex_colors(root, name=None, out_dir=None, tile=(960, 540), view='hero'):
    """QA sheet of the baked vertex colours -> ``<out_dir>/<name>_vcol.png``:
    AO (R), edge wear (G), cavity dirt (B) and the combined RGB, as flat emission."""
    from .materials import VCOL_NAME
    name = name or root.name
    out_dir = out_dir or tempfile.gettempdir()
    os.makedirs(out_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='ev_vcol_')
    tw, th = tile
    sheet = np.zeros((2 * th, 2 * tw, 4), dtype=np.float32)
    sheet[..., 3] = 1.0
    st = _Studio(root, samples=12, bloom=False)
    st.scene.view_settings.view_transform = 'Standard'
    st.scene.view_settings.look = 'None'
    mats = []
    try:
        for i, ch in enumerate(('R', 'G', 'B', 'RGB')):
            m = bpy.data.materials.new(f'_vcol_{ch}')
            m.use_nodes = True
            nt = m.node_tree
            nt.nodes.clear()
            att = nt.nodes.new('ShaderNodeAttribute')
            att.attribute_name = VCOL_NAME
            em = nt.nodes.new('ShaderNodeEmission')
            out = nt.nodes.new('ShaderNodeOutputMaterial')
            if ch == 'RGB':
                nt.links.new(att.outputs['Color'], em.inputs['Color'])
            else:
                sep = nt.nodes.new('ShaderNodeSeparateColor')
                nt.links.new(att.outputs['Color'], sep.inputs['Color'])
                nt.links.new(sep.outputs['RGB'.index(ch)], em.inputs['Color'])
            nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
            mats.append(m)
            st.scene.view_layers[0].material_override = m
            p = os.path.join(tmp, f'{ch}.png')
            st.shoot(dict(VIEWS[view]) if isinstance(view, str) else dict(view), p, (tw, th))
            col, row = i % 2, i // 2
            sheet[(1 - row) * th:(2 - row) * th, col * tw:(col + 1) * tw] = _load(p)
    finally:
        st.close()
        for m in mats:
            bpy.data.materials.remove(m)
    path = os.path.join(out_dir, f'{name}_vcol.png')
    _save(sheet, path)
    _draw_labels(path, [('R  ambient occlusion', 14, 10, 16, (1, 0.5, 0.5, 1)), ('G  edge wear', tw + 14, 10, 16, (0.5, 1, 0.5, 1)),
                        ('B  cavity dirt', 14, th + 10, 16, (0.5, 0.6, 1, 1)), ('RGB', tw + 14, th + 10, 16, (1, 1, 1, 1))])
    shutil.rmtree(tmp, ignore_errors=True)
    log('vertex-colour sheet', path)
    return path
