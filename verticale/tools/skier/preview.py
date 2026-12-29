"""Small Cycles (CPU) previews used while modelling. All inputs in the game frame (Y up, facing -Z)."""
import math
import bpy, numpy as np


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def to_blender(v): v = np.asarray(v, float); return np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)
def from_blender(v): v = np.asarray(v, float); return np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)


def mesh(name, v, f, mat=None, smooth=True, uv=None):
    me = bpy.data.meshes.new(name); me.from_pydata(to_blender(v).tolist(), [], [list(map(int, q)) for q in f]); me.validate(); me.update()
    if smooth: me.shade_smooth()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if mat: me.materials.append(mat)
    return ob


def material(name, color, rough=.6, metal=0, sheen=0, coat=0, normal=None, image=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Coat Weight'].default_value = coat
    return m


def light(el=35, az=60, sun=3.2, sky=(.5, .65, 1), k=.9):
    s = bpy.context.scene; w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (*sky, 1); bg.inputs[1].default_value = k
    l = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); l.data.energy = sun; l.data.angle = .01; l.rotation_euler = (math.radians(90 - el), 0, math.radians(az)); s.collection.objects.link(l)
    g = mesh('ground', [[-6, 0, -6], [6, 0, -6], [6, 0, 6], [-6, 0, 6]], [[3, 2, 1, 0]], material('snow', (.85, .88, .92), .7)); return g


def shot(path, eye, at, fov=30, w=480, h=640, spp=24):
    """eye / at in the game frame."""
    from mathutils import Vector
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = spp; s.cycles.use_denoising = True; s.cycles.max_bounces = 4; s.render.threads_mode = 'FIXED'; s.render.threads = 3
    s.render.resolution_x, s.render.resolution_y = w, h; s.view_settings.view_transform = 'AgX'; s.render.filepath = path
    c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(c); s.camera = c; c.data.angle = math.radians(fov); c.data.clip_start = .02
    e, a = (Vector(to_blender([p])[0]) for p in (eye, at)); c.location = e; c.rotation_euler = (a - e).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.render.render(write_still=True)


def sheet(paths, out, cols=None):
    from PIL import Image
    im = [Image.open(p).convert('RGB') for p in paths]; cols = cols or len(im); w, h = im[0].size; r = -(-len(im) // cols); o = Image.new('RGB', (w * cols, h * r))
    for i, m in enumerate(im): o.paste(m, (w * (i % cols), h * (i // cols)))
    o.save(out)
