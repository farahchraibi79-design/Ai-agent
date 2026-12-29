"""Shared helpers for the nature pipeline: fast mesh building in bpy, Cycles set-up, image packing.
Run every script with a Python that has bpy >= 4.2, numpy, scipy and pillow."""
import os, sys
import numpy as np
import bpy

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'www', 'assets', 'nature')
WORK = os.environ.get('NATURE_WORK', '/tmp/verticale-nature')
os.makedirs(WORK, exist_ok=True); os.makedirs(OUT, exist_ok=True)


def reset(samples=32, bounces=3):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples; s.cycles.use_denoising = False
    s.cycles.max_bounces = bounces; s.cycles.diffuse_bounces = bounces; s.cycles.transparent_max_bounces = 64
    s.cycles.use_adaptive_sampling = False; s.render.film_transparent = True; s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'; s.cycles.filter_width = 1.4
    s.render.threads_mode = 'FIXED'; s.render.threads = int(os.environ.get('NATURE_THREADS', '3'))
    s.view_settings.view_transform = 'Raw'; s.display_settings.display_device = 'sRGB'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1
    return s


def mesh(name, co, tris=None, quads=None, color=None, mat=None, smooth=True, uv=None):
    """co (n,3); tris (m,3) and/or quads (k,4); color (n,4) stored in point attribute 'Col'."""
    me = bpy.data.meshes.new(name); parts, sizes = [], []
    if tris is not None and len(tris): parts.append(np.asarray(tris).ravel()); sizes += [3] * len(tris)
    if quads is not None and len(quads): parts.append(np.asarray(quads).ravel()); sizes += [4] * len(quads)
    loops = np.concatenate(parts).astype(np.int32); sizes = np.array(sizes, np.int32); starts = np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32)
    me.vertices.add(len(co)); me.vertices.foreach_set('co', np.asarray(co, np.float32).ravel())
    me.loops.add(len(loops)); me.loops.foreach_set('vertex_index', loops)
    me.polygons.add(len(sizes)); me.polygons.foreach_set('loop_start', starts); me.polygons.foreach_set('loop_total', sizes)
    me.polygons.foreach_set('use_smooth', np.full(len(sizes), smooth))
    if uv is not None: l = me.uv_layers.new(name='uv'); l.data.foreach_set('uv', np.asarray(uv, np.float32)[loops].ravel())
    me.update(calc_edges=True)
    if color is not None:
        a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); c = np.ones((len(co), 4), np.float32); c[:, :color.shape[1]] = color; a.data.foreach_set('color', c.ravel())
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    if mat: me.materials.append(mat)
    return o


def diffuse(name, color=None, attr=None, rough=1.0):
    """Diffuse BSDF driven by a constant colour or by the point colour attribute."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); nt.links.new(d.outputs[0], out.inputs[0])
    if color is not None: d.inputs[0].default_value = (*color, 1)
    if attr: a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = attr; nt.links.new(a.outputs['Color'], d.inputs[0])
    return m


def ortho(loc, rot, width, w, h, near=0.01, far=100):
    s = bpy.context.scene; cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = width; cam.clip_start = near; cam.clip_end = far; cam.sensor_fit = 'HORIZONTAL'
    o = bpy.data.objects.new('cam', cam); s.collection.objects.link(o); o.location = loc; o.rotation_euler = rot; s.camera = o
    s.render.resolution_x = w; s.render.resolution_y = h; s.render.resolution_percentage = 100
    return o


def render_passes(name):
    """Renders the scene. Returns float arrays, top row first: lit (white world), albedo, normal (world space), alpha. Colours are un-premultiplied."""
    import OpenEXR
    s = bpy.context.scene; vl = s.view_layers[0]; vl.use_pass_diffuse_color = True; vl.use_pass_normal = True
    f = s.render.image_settings; f.media_type = 'MULTI_LAYER_IMAGE'; f.file_format = 'OPEN_EXR_MULTILAYER'; f.color_depth = '16'; f.exr_codec = 'ZIP'
    path = os.path.join(WORK, name + '.exr'); s.render.filepath = path; bpy.ops.render.render(write_still=True)
    ch = {}
    for part in OpenEXR.File(path, separate_channels=True).parts:
        for k, v in part.channels.items(): ch[k] = v.pixels.astype(np.float32)
    def get(p, names):
        key = next(k for k in ch if k.endswith(f'{p}.{names[0]}')); base = key[:-1]; return np.stack([ch[base + n] for n in names], -1)
    rgba = get('Combined', 'RGBA'); a = np.clip(rgba[..., 3], 0, 1); k = np.maximum(a, 1e-4)[..., None]
    alb = next((get(p, 'RGB') for p in ('Diffuse Color', 'DiffCol') if any(p in c for c in ch))); n = get('Normal', 'XYZ')
    return rgba[..., :3] / k, alb / k, n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-4), a


def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
def linear(x): return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def dilate(rgb, alpha, it=64, thresh=0.02):
    """Bleeds colour outwards from the covered pixels so that filtering never picks up black (push-pull)."""
    w = (alpha > thresh).astype(np.float32) * np.clip(alpha, 0, 1); c = rgb * w[..., None]; pyr = [(c, w)]
    while min(pyr[-1][1].shape) > 1 and len(pyr) < 12:
        c, w = pyr[-1]; h2, w2 = c.shape[0] // 2 * 2, c.shape[1] // 2 * 2; c = c[:h2, :w2]; w = w[:h2, :w2]
        pyr.append((sum(c[i::2, j::2] for i in (0, 1) for j in (0, 1)) / 4, sum(w[i::2, j::2] for i in (0, 1) for j in (0, 1)) / 4))
    c, w = pyr[-1]; full = c / np.maximum(w, 1e-6)[..., None]
    for c, w in pyr[-2::-1]:
        up = np.repeat(np.repeat(full, 2, 0), 2, 1); H, W = w.shape; up = np.pad(up, ((0, max(0, H - up.shape[0])), (0, max(0, W - up.shape[1])), (0, 0)), 'edge')[:H, :W]
        k = np.clip(w * 4, 0, 1)[..., None]; full = c / np.maximum(w, 1e-6)[..., None] * k + up * (1 - k)
    return full
