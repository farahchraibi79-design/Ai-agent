"""Sculpts alpine boulders and outcrops (jointed granite, layered limestone) from fracture planes, voxel remesh and layered
displacement; decimates to three LODs; bakes object-space normals, albedo and occlusion with Cycles into one 4 x 2 atlas.
Usage: python rocks.py [sculpt] [pack] [preview]"""
import sys, math, json
import numpy as np
from common import *
from trees import write_glb, norm
from scipy.ndimage import map_coordinates, distance_transform_edt as edt, gaussian_filter

CELL = 512
# name: seed, half extents (m, z up), sharpness, joints: how blocky, layers: bedding thickness (m) or 0, parts: list of (offset, scale, tilt deg)
ROCKS = {
    'boulder': dict(seed=5, round=.72, e=(.95, .75, .62), planes=26, joint=.25, layer=0, parts=[((0, 0, .12), 1, 0)], tone=(.215, .200, .182)),
    'block':  dict(seed=18, e=(1.35, 1.0, .95), planes=12, joint=.85, layer=0, parts=[((0, 0, .25), 1, 9), ((1.25, .5, -.25), .48, 24)], tone=(.225, .203, .178)),
    'slab':   dict(seed=27, e=(2.0, 1.45, .50), planes=14, joint=.75, layer=.22, parts=[((0, 0, .30), 1, 16), ((-1.1, .9, -.05), .55, -12)], tone=(.205, .192, .178)),
    'outcrop': dict(seed=33, e=(1.9, 1.5, 1.7), planes=13, joint=.9, layer=0, parts=[((-1.7, 0, .5), 1, 6), ((.7, .35, 1.1), 1.12, -5), ((2.6, -.1, .1), .85, 10), ((.2, -1.3, -.2), .8, 14)], tone=(.220, .196, .170)),
    'fin':    dict(seed=41, e=(2.3, .75, 2.5), planes=15, joint=.8, layer=0, parts=[((0, 0, 1.0), 1, 12), ((1.5, .65, .2), .72, 18), ((-1.7, -.4, .1), .66, -8)], tone=(.212, .194, .176)),
    'ledges': dict(seed=57, e=(3.0, 1.7, .95), planes=14, joint=.8, layer=.34, parts=[((0, .3, .25), 1, 5), ((.6, 1.1, 1.05), .82, 4), ((-1.6, -.5, -.25), .8, 7)], tone=(.262, .246, .218)),
    'stones': dict(seed=63, unit=.36, e=(.42, .34, .28), planes=16, joint=.5, layer=0, parts=[((0, 0, .08), 1.2, 5), ((.95, .4, .02), .8, 20), ((-.75, .55, .0), .9, -14), ((.3, -.85, 0), .65, 30), ((-.9, -.5, -.02), .6, 8)], tone=(.205, .190, .172)),
}


class Noise:
    """Tileable value-noise volume, sampled with splines; vectorised."""
    def __init__(self, seed, n=32): self.v = np.random.default_rng(seed).normal(0, .55, (n, n, n)); self.n = n
    def __call__(self, P, freq, octaves=4, gain=.5):
        s = 0; a = 1
        for k in range(octaves): s = s + a * map_coordinates(self.v, ((P * freq * 2 ** k + 7.3 * k) % self.n).T, order=2, mode='grid-wrap'); a *= gain
        return s


def joints(P, nn, J, size, seed, N):
    """Blocks set in or out along the three joint directions, at one scale. Returns (offset -.5...5 constant per block, distance to the joint in cells, block tone 0..1)."""
    Q = P @ J.T; w = np.abs(nn @ J.T) ** 5; w /= w.sum(1, keepdims=True); W = np.stack([N(P + 9.7 * k + seed, .55 / size, 2) for k in range(3)], -1) * .30 + np.stack([N(P + 3.3 * k + seed, 3.0 / size, 3) for k in range(3)], -1) * .035; h = 0; edge = 0; tone = 0
    hsh = lambda *a: (np.sin(sum(x * c for x, c in zip(a, (12.9898, 78.233, 37.719, 9.17))) + seed) * 43758.5453) % 1
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3; u = Q[:, b] / size + W[:, b]; r = np.floor(u * 1.0 + .5); v = Q[:, c] / (size * 1.7) + W[:, c] + hsh(r, a) * .8; q = np.floor(v); fu = np.abs(u + .5 - np.floor(u + .5) - .5); fv = np.abs(v - q - .5)
        h = h + w[:, a] * (hsh(r, q, a) - .5); tone = tone + w[:, a] * hsh(q, r, a + 5); edge = edge + w[:, a] * (.5 - np.maximum(fu, fv))
    return h, edge, tone


def sculpt(name):
    """High mesh -> three decimated LODs with baked maps."""
    k = ROCKS[name]; r = np.random.default_rng(k['seed']); s = reset(samples=1, bounces=1); N = Noise(k['seed']); e = np.array(k['e'])
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1); ico = bpy.context.object; D = norm(np.array([v.co for v in ico.data.vertices])); F = np.array([p.vertices for p in ico.data.polygons]); bpy.data.objects.remove(ico)
    J = np.linalg.qr(r.normal(0, 1, (3, 3)) * .25 + np.eye(3))[0]; objs = []
    for q, (off, sc, tilt) in enumerate(k['parts']):
        n = norm(r.normal(0, 1, (k['planes'], 3))); m = r.uniform(size=k['planes']) < k['joint']; ax = J[r.integers(0, 3, k['planes'])] * r.choice([-1, 1], k['planes'])[:, None]; n = np.where(m[:, None], norm(ax + r.normal(0, .13, ax.shape)), n); d = r.uniform(.70, 1.02, k['planes'])
        c = np.maximum(D @ n.T, 1e-3) / d; R = 1 / c.max(1); n2 = norm(r.normal(0, 1, (90, 3))); d2 = np.array([np.quantile((D @ v)[(D @ v) > .3] * R[(D @ v) > .3], .985) for v in n2]) * r.uniform(.93, 1.03, 90); R = np.minimum(R, (np.where(D @ n2.T > 1e-3, d2 / np.maximum(D @ n2.T, 1e-3), 9)).min(1)); R = np.minimum(R, 1.4); P = D * R[:, None] * e * sc; a, b, y = np.radians(tilt), np.radians(tilt * .6), r.uniform(-.5, .5)
        rx = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]]); ry = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]]); rz = np.array([[math.cos(y), -math.sin(y), 0], [math.sin(y), math.cos(y), 0], [0, 0, 1]]); objs.append((P @ (rz @ ry @ rx).T + off, F))
    V = np.concatenate([o[0] for o in objs]); T = np.concatenate([o[1] + i * len(D) for i, o in enumerate(objs)]); size = np.ptp(V, axis=0).max(); hi = mesh('hi', V, tris=T); vl = bpy.context.view_layer; vl.objects.active = hi
    mod = hi.modifiers.new('r', 'REMESH'); mod.mode = 'VOXEL'; mod.voxel_size = size / 210; mod.use_smooth_shade = True; bpy.ops.object.modifier_apply(modifier='r')
    me = hi.data; n = len(me.vertices); P = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3).astype(float); print(name, 'high verts', n)
    def normals(): me.vertices.foreach_set('co', P.astype(np.float32).ravel()); me.update(); q = np.empty(n * 3, np.float32); me.vertices.foreach_get('normal', q); return q.reshape(-1, 3).astype(float)
    nn = normals(); u = P / max(1.0, size / 3.2)
    # jointed blocks at three scales, chipped only in places; bedding; weathering
    rnd = k.get('round', 0); f = N(P / size, 4.5, 5); g = N(P + 11, 6, 4); full = size; size = size * k.get('unit', 1); amp = size / 5; j1, e1, id1 = joints(P, nn, J, size / 3.4, 1.7, N); j2, e2, id2 = joints(P + .3, nn, J, size / 9, 5.1, N); j3, e3, id3 = joints(P + .7, nn, J, size / 24, 8.9, N); chip = np.clip(N(P / size + 3, 5, 3) * 1.6 + .25, 0, 1); chip3 = np.clip(N(P / size + 8, 9, 3) * 1.6, 0, 1); c1, c2 = e1 * size / 3.4, e2 * size / 9
    dz = amp * (1 - rnd) * (.30 * j1 + .22 * j2 * chip + .085 * j3 * chip3) + amp * (.030 * f + .016 * (.5 - np.abs(g)) - .02 * np.abs(N(P / size + 21, 14, 3))) - amp * .05 * np.exp(-(c1 / (.012 * size)) ** 2)
    if k['layer']:
        z = (P @ norm(np.array([.10, .16, 1.]))) / k['layer'] + .55 * N(P, .8, 3); w = z - np.floor(z); hard = np.sin(np.floor(z) * 12.9898) * 43758.5453 % 1; dz += k['layer'] * (.42 * (hard - .5) - .20 * np.exp(-((np.minimum(w, 1 - w)) / .10) ** 2)) * np.clip(1.25 - np.abs(nn[:, 2]) * 1.15, 0, 1)
    P = P + nn * dz[:, None]; nn = normals(); P = P + nn * (.006 * amp * N(P, 26 / max(1, size / 4), 3))[:, None]; nn = normals()
    # colour: mineral tone per block, iron stains, pale fresh breaks, dark lichen where rain runs, cracks
    tone = np.array(k['tone']); f2, f3 = N(P + 31, .9, 4), N(P + 57, 3.1, 4); col = tone * (1 + .30 * (id1 - .5) + .26 * (id2 - .5) + .16 * (id3 - .5) + .14 * g + .16 * f2)[:, None]; iron = np.clip(f2 * .9 + f3 * .5 - .1, 0, 1)[:, None] * .6; col = col * (1 - iron) + np.array([.255, .165, .095]) * iron
    lich = np.clip(1.3 * f3 + .6 * g + .5 * nn[:, 2] - .45, 0, 1)[:, None] * .75; col = col * (1 - lich) + np.array([.085, .088, .070]) * lich; pale = np.clip(N(P + 91, 5, 3) * 1.4 - .75, 0, 1)[:, None] * .55; col = col * (1 - pale) + np.array([.38, .37, .31]) * pale
    if k['layer']: col *= (.86 + .28 * hard)[:, None]
    col *= (1 - .45 * np.exp(-(c1 / (.008 * size)) ** 2) - .22 * chip * np.exp(-(c2 / (.005 * size)) ** 2))[:, None]; at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.concatenate([np.clip(col, .01, .8), np.ones((n, 1))], 1).astype(np.float32).ravel()); me.materials.append(diffuse('rock', attr='Col'))
    size = full
    # low meshes
    lods = []
    for i, tris in enumerate((1500 if len(k['parts']) > 2 else 1100, 320, 84)):
        o = hi.copy() if i == 0 else lods[0].copy(); o.data = (hi if i == 0 else lods[0]).data.copy(); o.name = f'lo{i}'; s.collection.objects.link(o); vl.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        tri = sum(len(p.vertices) - 2 for p in o.data.polygons); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = tris / tri; m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
        if i == 0: bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.012, rotate_method='AXIS_ALIGNED'); bpy.ops.object.mode_set(mode='OBJECT')
        lods.append(o)
    lo = lods[0]; maps = {}; mat = bpy.data.materials.new('bake'); mat.use_nodes = True; lo.data.materials.clear(); lo.data.materials.append(mat); t = mat.node_tree.nodes.new('ShaderNodeTexImage'); mat.node_tree.nodes.active = t
    b = s.render.bake; b.use_selected_to_active = True; b.cage_extrusion = size * .035; b.max_ray_distance = size * .09; b.margin = 6; b.normal_space = 'OBJECT'; b.use_pass_direct = False; b.use_pass_indirect = False; b.use_pass_color = True; bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); vl.objects.active = lo
    for o in lods[1:]: o.hide_render = True
    for kind, spp in (('NORMAL', 4), ('DIFFUSE', 4), ('AO', 48)):
        im = bpy.data.images.new(kind, CELL, CELL, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; t.image = im; s.cycles.samples = spp; s.world.light_settings.distance = size * .6; bpy.ops.object.bake(type=kind); a = np.empty(CELL * CELL * 4, np.float32); im.pixels.foreach_get(a); maps[kind] = a.reshape(CELL, CELL, 4)[::-1, :, :3].copy()
    arr = []
    for o in lods:
        m = o.data; m.calc_loop_triangles(); L = len(m.loops); lv = np.empty(L, np.int32); m.loops.foreach_get('vertex_index', lv); uv = np.empty(L * 2, np.float32); m.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); vp = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', vp); vp = vp.reshape(-1, 3); vn = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('normal', vn); vn = vn.reshape(-1, 3)
        tl = np.empty(len(m.loop_triangles) * 3, np.int32); m.loop_triangles.foreach_get('loops', tl); key = np.round(np.c_[lv[tl], uv[tl] * 4096]).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); q = tl[first]; g = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], -1)
        arr.append([g(vp[lv[q]]), g(vn[lv[q]]), np.stack([uv[q, 0], 1 - uv[q, 1]], -1), np.ones((len(q), 4)), inv.reshape(-1, 3)])
    # footprint: circles covering what sticks out of the snow, for collisions
    p = g(P); res = size / 90; h = p[:, 1] > .18 * min(1.5, size / 2); ij = np.floor((p[h][:, [0, 2]] - p[:, [0, 2]].min(0)) / res).astype(int) + 2; G = np.zeros(ij.max(0) + 4); np.maximum.at(G, tuple(ij.T), p[h][:, 1]); occ = gaussian_filter((G > 0).astype(float), 1) > .35; circles = []; left = occ.copy(); dist = edt(occ) * res
    for _ in range(5):
        if left.sum() < .06 * occ.sum(): break
        i, j = np.unravel_index(np.argmax(np.where(left, dist, 0)), dist.shape); rr = dist[i, j] * 1.12; I, K_ = np.indices(occ.shape); m = np.hypot(I - i, K_ - j) * res < rr; circles += [round(float((i - 2) * res + p[:, 0].min()), 2), round(float((j - 2) * res + p[:, 2].min()), 2), round(float(rr * .92), 2), round(float(np.percentile(G[m & (G > 0)], 80)), 2)]; left &= ~m
    if os.environ.get('PREVIEW'): preview(name, hi, lods, size)
    np.savez(f'{WORK}/rock_{name}.npz', arr=np.array([tuple(a) for a in arr] + [None], dtype=object)[:-1], n=maps['NORMAL'], c=maps['DIFFUSE'], ao=maps['AO'], circles=circles, H=float(p[:, 1].max()), R=float(np.hypot(p[:, 0], p[:, 2]).max())); print(name, [len(a[4]) for a in arr], 'circles', circles)


def preview(name, hi, lods, size):
    """Sun-lit render of the high mesh on snow."""
    from PIL import Image
    s = bpy.context.scene; [setattr(o, 'hide_render', True) for o in lods]; mesh('ground', np.array([[-30, -30, 0], [30, -30, 0], [30, 30, 0], [-30, 30, 0]], float), quads=[[0, 1, 2, 3]], mat=diffuse('sn', (.88, .89, .92))); bg = s.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (.32, .50, .85, 1); bg.inputs[1].default_value = .8
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 4.2; l.angle = .01; l.color = (1, .94, .85); o = bpy.data.objects.new('sun', l); s.collection.objects.link(o); o.rotation_euler = (math.radians(55), 0, math.radians(-50)); c = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', c); s.collection.objects.link(co); s.camera = co; co.location = (0, -size * 1.5, size * .55)
    from mathutils import Vector
    co.rotation_euler = (Vector((0, 0, size * .16)) - co.location).to_track_quat('-Z', 'Y').to_euler(); c.angle = math.radians(42); s.render.resolution_x, s.render.resolution_y = 640, 420; s.cycles.samples = 12; s.cycles.max_bounces = s.cycles.diffuse_bounces = 3; s.render.film_transparent = False; lit, *_ = render_passes(f'pr_{name}'); x = lit * .62; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14); Image.fromarray((srgb(x) * 255).astype('u1')).save(f'{WORK}/pr_{name}.png')


def detail(size=512):
    """Tileable rock grain: normal xy, tone in blue."""
    from PIL import Image
    r = np.random.default_rng(3); fx = np.fft.fftfreq(size)[:, None]; fy = np.fft.fftfreq(size)[None]; f = np.hypot(fx, fy) + 1e-6; band = lambda lo, hi, p: (lambda x: x / x.std())(np.fft.ifft2(np.fft.fft2(r.normal(0, 1, (size, size))) * f ** -p * np.exp(-(lo / f) ** 4) * np.exp(-(f / hi) ** 4)).real)
    pits = np.clip(band(.02, .12, .6) - .9, 0, 3); h = .55 * band(.008, .5, 1.45) - .55 * pits + .18 * band(.1, .5, .2); gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)); gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)); k = 1.1; n = norm(np.stack([-gx * k, -gy * k, np.ones_like(h)], -1)); tone = np.clip(.5 + .13 * band(.05, .5, .4) + .10 * band(.01, .1, 1) - .10 * pits, 0, 1)
    Image.fromarray((np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, tone], -1) * 255 + .5).astype('u1')).save(f'{OUT}/rock_detail.webp', quality=82, method=6)


def pack():
    from PIL import Image
    C = np.zeros((CELL * 2, CELL * 4, 3), np.float32); N = np.zeros_like(C); items = []
    for i, name in enumerate(ROCKS):
        d = np.load(f'{WORK}/rock_{name}.npz', allow_pickle=True); y, x = i // 4 * CELL, i % 4 * CELL; b = d['n'] * 2 - 1; hit = (np.linalg.norm(d['n'], axis=-1) > .1).astype(np.float32); ao = d['ao'][..., :1]
        C[y:y + CELL, x:x + CELL] = dilate(d['c'] * (.35 + .65 * ao), hit); n = np.stack([b[..., 0], b[..., 2], -b[..., 1]], -1) * .5 + .5; N[y:y + CELL, x:x + CELL] = dilate(n, hit)
        info = dict(H=float(d['H']), R=float(d['R'])); cs = d['circles'].tolist()
        for l, a in enumerate(d['arr']): a = list(a); a[2] = np.stack([(x + 1 + a[2][:, 0] * (CELL - 2)) / (CELL * 4), (y + 1 + a[2][:, 1] * (CELL - 2)) / (CELL * 2)], -1); items.append((f'{name}_{l}', a, {**info, **({f'c{q}': v for q, v in enumerate(cs)} if l == 0 else {})}))
    Image.fromarray((srgb(C) * 255 + .5).astype('u1')).save(f'{OUT}/rock_rgb.webp', quality=84, method=6); N = N.reshape(CELL, 2, CELL * 2, 2, 3).mean((1, 3)); Image.fromarray((np.clip(N, 0, 1) * 255 + .5).astype('u1')).save(f'{OUT}/rock_n.webp', quality=90, method=6); Image.fromarray((srgb(C) * 255 + .5).astype('u1')).save(f'{WORK}/rock_rgb.png'); detail(); write_glb(f'{OUT}/rocks.glb', items)
    for f in ('rock_rgb.webp', 'rock_n.webp', 'rock_detail.webp'): print(f, os.path.getsize(f'{OUT}/{f}') // 1024, 'KB')


if __name__ == '__main__':
    for a in sys.argv[1:] or [*ROCKS, 'pack']: pack() if a == 'pack' else sculpt(a)
