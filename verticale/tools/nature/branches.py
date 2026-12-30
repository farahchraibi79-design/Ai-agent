"""Models conifer branches (axis, laterals, twigs, every needle, snow lying on top), renders them with Cycles and packs the
foliage atlas: foliage_rgb (albedo with needle-scale occlusion), foliage_a (alpha), foliage_n (normal xy, snow in blue).
Usage: python branches.py [cell ...]   renders only the given cells, then `python branches.py pack` writes the atlas."""
import sys, math, json
import numpy as np
from common import *
from mathutils import noise as mnoise

# name: (x, y, w, h) in a 2048 px atlas; 1 m = 512 px except where noted. u runs from the base of the branch to its tip.
CELLS = {'light': (0, 0, 1024, 512), 'medium': (1024, 0, 1024, 512), 'heavy': (0, 512, 1024, 512), 'curtain': (1024, 512, 1024, 512), 'larch': (0, 1024, 1024, 512), 'pine': (1024, 1024, 1024, 512),
         'dead': (0, 1536, 512, 512), 'shrub': (512, 1536, 512, 512), 'top': (1024, 1536, 512, 512), 'bark': (1536, 1536, 256, 512), 'snow': (1792, 1536, 256, 512)}
SEED = {k: 11 + 7 * i for i, k in enumerate(CELLS)}
norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


class Plant:
    """Collects polyline twigs, needles and snow blobs, then turns them into three meshes."""
    def __init__(self, seed): self.r = np.random.default_rng(seed); self.tw = []; self.nd = []; self.blob = []

    def twig(self, p0, d, length, r0, r1, n=6, bend=(0, 0, 0), wobble=0.03, color=(0.10, 0.06, 0.035)):
        """Curved polyline from p0 along d; `bend` is added to the direction progressively. Returns points (n+1,3)."""
        pts = [np.asarray(p0, float)]; d = norm(np.asarray(d, float)); st = length / n
        for i in range(n): d = norm(d + np.asarray(bend) / n + self.r.normal(0, wobble, 3)); pts.append(pts[-1] + d * st)
        P = np.array(pts); self.tw.append((P, np.linspace(r0, r1, n + 1), np.asarray(color) * self.r.uniform(0.75, 1.25))); return P

    def needles(self, P, per_m, length, width, col, col2, spread=0.85, up=0.35, start=0.0, bundle=1):
        """Needles all around a polyline, leaning towards its tip; `up` thins them out on the underside."""
        seg = np.linalg.norm(np.diff(P, axis=0), axis=1); cum = np.concatenate([[0], np.cumsum(seg)]); L = cum[-1]; n = int(per_m * L * (1 - start)); r = self.r
        if n < 1: return
        s = np.sort(r.uniform(start * L, L, n)); i = np.clip(np.searchsorted(cum, s, 'right') - 1, 0, len(seg) - 1); t = ((s - cum[i]) / seg[i])[:, None]
        base = P[i] * (1 - t) + P[i + 1] * t; ax = norm(P[i + 1] - P[i])
        base = np.repeat(base, bundle, 0); ax = np.repeat(ax, bundle, 0); n *= bundle
        rad = r.normal(0, 1, (n, 3)); rad[:, 2] += up; rad -= (rad * ax).sum(1, keepdims=True) * ax; rad = norm(rad)
        d = norm(ax * r.uniform(0.35, 0.95, (n, 1)) + rad * spread); ln = length * r.uniform(0.7, 1.15, n)[:, None]
        side = norm(np.cross(d, norm(r.normal(0, 1, (n, 3)))));  tip = base + d * ln; mid = base + d * ln * 0.5 + rad * ln * 0.05
        c = np.asarray(col) * (1 - (k := r.beta(1.2, 2.2, (n, 1)))) + np.asarray(col2) * k; c = c * r.uniform(0.7, 1.3, (n, 1))
        self.nd.append((base, mid, tip, side * width / 2, c))

    def snow(self, P, w, h, every, prob=1.0, lift=0.5, patch=None, taper=0.35):
        """Ellipsoid clumps along a polyline, sitting on its upper side."""
        seg = np.linalg.norm(np.diff(P, axis=0), axis=1); cum = np.concatenate([[0], np.cumsum(seg)]); r = self.r
        for s in np.arange(every * r.uniform(0, 1), cum[-1], every):
            i = min(np.searchsorted(cum, s, 'right') - 1, len(seg) - 1); p = P[i] + (P[i + 1] - P[i]) * (s - cum[i]) / seg[i]
            if r.uniform() > prob * (patch(p) if patch else 1): continue
            k = r.uniform(0.65, 1.3) * (1 - taper * s / cum[-1]); self.blob.append((p + np.array([r.normal(0, w * .25), r.normal(0, w * .25), h * lift * k]), w * k * r.uniform(.8, 1.25), w * k * r.uniform(.8, 1.25), h * k))

    def line(self, P, w, h, seed, share=.5, scale=.09):
        """Continuous runs of snow along a thin twig, thinner where the twig is steep."""
        L = np.linalg.norm(np.diff(P, axis=0), axis=1).sum(); n = max(2, int(L / (w * .55))); t = np.linspace(0, len(P) - 1.001, n); i = t.astype(int); q = P[i] + (P[i + 1] - P[i]) * (t - i)[:, None]
        for p in q:
            v = .5 + .9 * mnoise.noise((p[0] / scale + seed, p[1] / scale, p[2] / scale)); k = np.clip((v - (1 - share)) * 4, 0, 1)
            if k > .15: k = .45 + .55 * k; k *= self.r.uniform(.8, 1.15); self.blob.append((p + np.array([0, 0, h * .8 * k]), w * k, w * k, h * k))

    def build(self, voxel=0.005, needle=True, rough=0.006):
        V, Q, C = [], [], []; o = 0
        for P, R, c in self.tw:
            n = len(P); T = norm(np.gradient(P, axis=0)); a = norm(np.cross(T, [0.3, 0.2, 1.0])); b = np.cross(T, a); k = 5; ang = np.arange(k) * 2 * np.pi / k
            ring = P[:, None] + (a[:, None] * np.cos(ang)[None, :, None] + b[:, None] * np.sin(ang)[None, :, None]) * R[:, None, None]; V.append(ring.reshape(-1, 3)); C.append(np.repeat(c[None], n * k, 0))
            i = np.arange(n - 1)[:, None] * k + np.arange(k)[None]; j = np.arange(n - 1)[:, None] * k + (np.arange(k)[None] + 1) % k; Q.append(np.stack([i, j, j + k, i + k], -1).reshape(-1, 4) + o); o += n * k
        mesh('twigs', np.concatenate(V), quads=np.concatenate(Q), color=np.concatenate(C), mat=diffuse('twig', attr='Col'))
        if self.nd:
            b, m, t, s, c = [np.concatenate(x) for x in zip(*self.nd)]; n = len(b); print('needles', n)
            co = np.stack([b - s * .7, b + s * .7, m + s, m - s, t], 1).reshape(-1, 3); i = np.arange(n)[:, None] * 5
            mesh('needles', co, tris=i + [[3, 2, 4]], quads=i + [[0, 1, 2, 3]], color=np.repeat(c, 5, 0), mat=diffuse('needle', attr='Col'), smooth=False)
        if self.blob: self.snowmesh(voxel, rough)

    def snowmesh(self, voxel, rough):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1); ico = bpy.context.object; sv = np.array([v.co for v in ico.data.vertices]); sf = np.array([p.vertices for p in ico.data.polygons]); bpy.data.objects.remove(ico)
        c = np.array([b[0] for b in self.blob]); r = np.array([b[1:] for b in self.blob]); n = len(c); co = (sv[None] * r[:, None] + c[:, None]).reshape(-1, 3); f = (sf[None] + (np.arange(n) * len(sv))[:, None, None]).reshape(-1, 3)
        o = mesh('snow', co, tris=f); bpy.context.view_layer.objects.active = o
        def add(t, **kw):
            m = o.modifiers.new(t, t); [setattr(m, k, v) for k, v in kw.items()]; return m
        add('REMESH', mode='VOXEL', voxel_size=voxel, use_smooth_shade=True); add('SMOOTH', factor=0.5, iterations=4)
        for size, amp in ((0.05, rough), (0.016, rough * .8), (0.006, rough * 0.3)):
            tx = bpy.data.textures.new('n', 'CLOUDS'); tx.noise_scale = size; tx.noise_depth = 2; add('DISPLACE', texture=tx, strength=amp * 2, mid_level=0.5, texture_coords='GLOBAL')
        o.data.materials.append(diffuse('snowm', (0.90, 0.905, 0.92))); print('snow blobs', n)


def fractal(shape, base, octaves, rng, gain=.55):
    """Fractal noise, about -1..1; `base` = feature size in samples."""
    from scipy.ndimage import map_coordinates
    s = 0
    for k in range(octaves):
        f = base / 2 ** k; g = rng.normal(0, .6, (int(shape[0] / f) + 5, int(shape[1] / f) + 5)); s = s + gain ** k * map_coordinates(g, np.meshgrid(1 + np.arange(shape[0]) / f, 1 + np.arange(shape[1]) / f, indexing='ij'), order=3)
    return s


def lying_snow(plant, amount, thick, cell=0.003):
    """Snow settled on a horizontal spray: it holds where the twigs under it are dense, thins out at the rim and lets the needle tips through."""
    from scipy.ndimage import gaussian_filter as gf, distance_transform_edt as edt
    b, m, t, s, c = [np.concatenate(x) for x in zip(*plant.nd)]; P = np.concatenate([b, m, t]); r = plant.r
    for tw, _, _ in plant.tw: P = np.concatenate([P, tw])
    x0, y0 = P[:, 0].min() - .05, P[:, 1].min() - .05; W, H = int((P[:, 0].max() + .05 - x0) / cell), int((P[:, 1].max() + .05 - y0) / cell); i, j = ((P[:, 0] - x0) / cell).astype(int), ((P[:, 1] - y0) / cell).astype(int)
    cnt = np.zeros((H, W)); np.add.at(cnt, (j, i), 1); zs = np.zeros((H, W)); np.add.at(zs, (j, i), P[:, 2]); w = gf(cnt, 6); z = gf(zs, 6) / np.maximum(w, 1e-5); dens = gf(np.minimum(cnt, 1.0), 5)
    big, mid, fine = fractal((H, W), 60, 3, r), fractal((H, W), 14, 3, r), fractal((H, W), 5, 2, r)
    f = dens / np.percentile(dens[dens > .05], 70) - (1.18 - .95 * amount) + .42 * big + .30 * mid + .10 * fine; mask = (f > 0) & (dens > .10 + .05 * fine); d = edt(mask) * cell
    h = thick * (1 - np.exp(-d / (.35 * thick + .008))) * np.clip(.75 + .45 * mid + .25 * big, .25, 1.6) + .0035 * fine; zz = gf(z, 3) - .004 + h * 1.0
    k = np.arange(H * W).reshape(H, W); fm = mask[:-1, :-1] & mask[1:, :-1] & mask[1:, 1:] & mask[:-1, 1:]; q = np.stack([k[:-1, :-1], k[:-1, 1:], k[1:, 1:], k[1:, :-1]], -1)[fm]; u, inv = np.unique(q, return_inverse=True)
    X, Y = np.meshgrid(x0 + np.arange(W) * cell, y0 + np.arange(H) * cell); co = np.stack([X, Y, zz], -1).reshape(-1, 3)[u]; mesh('lying', co, quads=inv.reshape(-1, 4), mat=diffuse('snowl', (0.90, 0.905, 0.92))); print('snow cover', mask.sum() / (dens > .15).sum())


def patchy(seed, scale, lo, hi):
    """Smooth random coverage so that snow lies in patches, not evenly."""
    def f(p):
        v = 0.5 + 0.5 * mnoise.noise((p[0] / scale + seed * 3.1, p[1] / scale, p[2] / scale)); return np.clip((v - lo) / (hi - lo), 0, 1)
    return f


NEEDLE = (0.024, 0.038, 0.020), (0.055, 0.078, 0.036)
TWIG = (0.075, 0.047, 0.030)


def spruce(seed, snow, thick):
    """Norway spruce bough seen from above, 2 m long. snow: share of the spray that holds snow."""
    p = Plant(seed); r = p.r; L = 1.93; ax = p.twig((0, 0, 0), (1, 0, 0), L, 0.008, 0.002, n=24, wobble=0.012, color=TWIG); p.needles(ax, 2600, 0.020, 0.0018, *NEEDLE, start=0.06, up=.8)
    for k, s in enumerate(np.arange(0.07, L - 0.03, 0.052)):
        t = s / L; i = min(int(t * 24), 23); q = ax[i] + (ax[i + 1] - ax[i]) * (t * 24 - i)
        for side in (-1, 1):
            if r.uniform() < 0.07: continue
            prof = min(1, 0.32 + t * 3.0) * (1 - t) ** 0.70; ln = max(0.07, 0.54 * prof * (r.uniform(0.40, 0.75) if r.uniform() < .38 else r.uniform(0.80, 1.12))); a = math.radians(r.uniform(46, 64) - 14 * t)
            la = p.twig(q + r.normal(0, .004, 3), (math.cos(a), side * math.sin(a), r.uniform(-0.15, 0.05)), ln, 0.0045, 0.0014, n=8, bend=(0.45, 0, -0.20), wobble=0.03, color=TWIG); p.needles(la, 1700, 0.0175, 0.0018, *NEEDLE); m = max(1, int(ln / 0.022))
            for j in range(1, m):
                u = j / m * 8; jj = min(int(u), 7); c = la[jj] + (la[jj + 1] - la[jj]) * (u - jj); dd = norm(la[jj + 1] - la[jj]); sd = 1 if j % 2 else -1
                if r.uniform() < 0.10: continue
                nrm = np.array([-dd[1], dd[0], 0]) * sd; tl = (0.028 + 0.085 * (1 - j / m) * min(1, ln / 0.3)) * r.uniform(0.5, 1.3)
                te = p.twig(c, dd * 0.75 + nrm * 0.75 + [0, 0, r.uniform(-.25, .1)], tl, 0.0018, 0.001, n=4, bend=(0.2, 0, -0.1), wobble=0.05, color=TWIG); p.needles(te, 1700, 0.0165, 0.0018, *NEEDLE)
    p.build(); lying_snow(p, snow, thick); return 'top'


def curtain(seed):
    """Side view of a bough: branchlets hanging from the axis (comb spruce), snow lying on the axis and caught here and there."""
    p = Plant(seed); r = p.r; L = 1.95; ax = p.twig((0, 0, -0.10), (1, 0, 0), L, 0.009, 0.003, n=24, wobble=0.012, color=TWIG); p.needles(ax, 1800, 0.018, 0.0018, *NEEDLE); cov = patchy(seed, 0.2, 0.35, 0.7)
    p.snow(ax, 0.030, 0.020, 0.018, patch=patchy(seed + 5, .25, .20, .50), prob=1, lift=.7)
    for s in np.arange(0.01, L, 0.0135):
        t = s / L; i = min(int(t * 24), 23); q = ax[i] + (ax[i + 1] - ax[i]) * (t * 24 - i); ln = (0.18 + 0.62 * r.beta(1.6, 2.0)) * (1 - 0.55 * t) * (0.78 + 0.22 * math.sin(s * 9 + seed))
        d = np.array([r.uniform(-0.1, 0.45), r.uniform(-.5, .5), -1]); la = p.twig(q, d, ln, 0.003, 0.0012, n=8, bend=(r.uniform(-.1, .25), 0, -0.35), wobble=0.05, color=TWIG); p.needles(la, 1700, 0.0175, 0.0018, *NEEDLE, up=0)
        p.line(la, .0075, .010, seed, .30, .07); m = max(2, int(ln / 0.030))
        for j in range(1, m):
            u = j / m * 8; jj = min(int(u), 7); c = la[jj] + (la[jj + 1] - la[jj]) * (u - jj)
            te = p.twig(c, (r.uniform(-1, 1), r.uniform(-.6, .6), -r.uniform(.3, 1.2)), r.uniform(.03, .11), 0.0016, 0.001, n=4, bend=(0, 0, -.4), color=TWIG); p.needles(te, 1700, 0.0165, 0.0018, *NEEDLE, up=0)
            if j % 3 == 0: p.line(te, .0065, .008, seed, .34, .07)
    p.build(voxel=.004, rough=.007); return 'side'


def pine(seed):
    """Swiss stone pine: thick shoots ending in brushes of long needles (bundles of five), snow sitting in the brushes."""
    p = Plant(seed); r = p.r; L = 1.75; col = (0.026, 0.044, 0.026), (0.062, 0.085, 0.045); ax = p.twig((0, 0, 0), (1, 0, 0), L, 0.02, 0.006, n=20, wobble=0.03, color=(0.12, 0.10, 0.08))
    def brush(P, start): p.needles(P, 620, 0.078, 0.0022, *col, spread=0.75, up=0.3, start=start, bundle=5)
    brush(ax, 0.82)
    for s in np.arange(0.18, L - 0.05, 0.085):
        t = s / L; i = min(int(t * 20), 19); q = ax[i]; side = 1 if r.uniform() < .5 else -1
        for sd in ((side,) if r.uniform() < .3 else (side, -side)):
            ln = (0.16 + 0.34 * math.sin(math.pi * min(1, 0.25 + t * 0.75))) * r.uniform(.7, 1.15); a = math.radians(r.uniform(35, 62)); la = p.twig(q, (math.cos(a), sd * math.sin(a), r.uniform(-.1, .3)), ln, 0.009, 0.005, n=8, bend=(.5, 0, .2), wobble=.05, color=(0.12, 0.10, 0.08)); brush(la, max(0, 1 - 0.17 / ln))
            for j in (2, 4, 5):
                if ln > .2 and r.uniform() < .8: d = norm(la[j + 1] - la[j]); n = np.array([-d[1], d[0], 0]) * (1 if j % 2 else -1); brush(p.twig(la[j], d + n * r.uniform(.5, 1), r.uniform(.08, .16), 0.006, 0.004, n=5, bend=(.3, 0, .1), color=(0.12, 0.10, 0.08)), .15)
    p.build(); lying_snow(p, .74, .055); return 'top'


def larch(seed):
    """Bare winter larch branch: straw-coloured shoots with short spurs, a few cones, a line of snow."""
    p = Plant(seed); r = p.r; L = 1.95; col = (0.20, 0.135, 0.075); ax = p.twig((0, 0, -0.0), (1, 0, 0), L, 0.014, 0.002, n=24, wobble=0.03, color=(0.13, 0.095, 0.065)); cov = patchy(seed, .3, .3, .7)
    p.line(ax, 0.012, 0.014, seed, .75)
    def spurs(P):
        for _ in range(int(np.linalg.norm(P[-1] - P[0]) / 0.016)):
            k = r.integers(0, len(P) - 1); c = P[k] + (P[k + 1] - P[k]) * r.uniform(); p.blob_b = None; d = norm(r.normal(0, 1, 3)); p.tw.append((np.array([c, c + d * .005, c + d * .009]), np.array([.0030, .0042, .0028]), np.array((0.10, 0.065, 0.04))))
    for s in np.arange(0.08, L, 0.028):
        t = s / L; i = min(int(t * 24), 23); q = ax[i] + (ax[i + 1] - ax[i]) * (t * 24 - i); sd = 1 if r.uniform() < .5 else -1; ln = 0.50 * (1 - t) ** .6 * r.uniform(.35, 1.1) + .04; a = math.radians(r.uniform(40, 75))
        la = p.twig(q, (math.cos(a), sd * math.sin(a), r.uniform(-.3, .2)), ln, 0.0058, 0.0024, n=9, bend=(.35, 0, -.2), wobble=.07, color=col); spurs(la); p.line(la, .0058, .008, seed, .50)
        for j in range(1, 8):
            if r.uniform() < .72 and ln > .1: te = p.twig(la[j], norm(la[j + 1] - la[j]) + r.normal(0, .55, 3), ln * r.uniform(.22, .58), 0.0034, 0.0020, n=6, wobble=.09, color=col); spurs(te); p.line(te, .0045, .006, seed, .38)
    p.build(voxel=.003, rough=.0025); return 'top'


def dead(seed):
    """Dry lower branches of a spruce, grey, with a little lichen and snow. 1 m cell."""
    p = Plant(seed); r = p.r; g = (0.11, 0.095, 0.08); ax = p.twig((0, 0, 0), (1, .02, 0), .95, 0.009, 0.0015, n=16, wobble=.05, color=g); p.line(ax, .011, .012, seed, .7)
    for i in range(1, 16):
        for sd in (-1, 1):
            if r.uniform() < .3: continue
            la = p.twig(ax[i], (r.uniform(.5, 1), sd * r.uniform(.5, 1.1), r.uniform(-.3, .2)), (.12 + .30 * (1 - i / 16)) * r.uniform(.4, 1.1), .0036, .0011, n=8, wobble=.10, bend=(.2, 0, -.2), color=g); p.line(la, .006, .007, seed, .45)
            for j in range(1, 8):
                if r.uniform() < .7: te = p.twig(la[j], norm(la[j + 1] - la[j]) + r.normal(0, .7, 3), r.uniform(.03, .13), .0016, .0009, n=4, wobble=.12, color=g)
                if r.uniform() < .3: p.needles(la[j:j + 2], 1200, .012, .0012, (0.12, 0.14, 0.09), (0.18, 0.20, 0.13), spread=1.2)
    p.build(voxel=.003, rough=.0025); return 'top'


def shrub(seed):
    """Alder / rowan suckers poking through the snow: upright fan, base at the middle of the bottom edge. 1 m cell shown 1.4 m tall in game."""
    p = Plant(seed); r = p.r
    for _ in range(13):
        a = r.normal(0, .42); c = np.array((0.10, 0.06, 0.045)) * r.uniform(.7, 1.5); st = p.twig((.5 + r.normal(0, .05), -.5, 0), (math.sin(a), math.cos(a), r.uniform(-.3, .3)), r.uniform(.5, .95), .006, .0018, n=14, wobble=.05, bend=(a * .3, .1, 0), color=c)
        for j in range(3, 14):
            if r.uniform() < .75:
                d = norm(st[j] - st[j - 1]); la = p.twig(st[j], d + r.normal(0, .55, 3), r.uniform(.08, .28) * (1.2 - j / 16), .003, .0013, n=7, wobble=.07, bend=(0, .3, 0), color=c); p.line(la, .006, .008, seed, .40)
                for k in (2, 4):
                    if r.uniform() < .6: p.twig(la[k], norm(la[k] - la[k - 1]) + r.normal(0, .5, 3), r.uniform(.04, .1), .0018, .0012, n=4, wobble=.08, color=c)
        p.line(st, .007, .009, seed, .35)
    p.build(voxel=.003, rough=.0025); return 'top'


def topshoot(seed):
    """Leader of a spruce with its last whorls, side view, base at the middle of the bottom edge. 1 m cell."""
    p = Plant(seed); r = p.r; ax = p.twig((.5, 0, -1), (0.01, 0, 1), .97, .008, .003, n=20, wobble=.012, color=TWIG); p.needles(ax, 1700, .019, .0019, *NEEDLE); cov = patchy(seed, .12, .35, .6); p.snow(ax, .012, .02, .012, patch=cov, prob=.8)
    for w, z in enumerate((.05, .16, .29, .43, .57, .70)):
        for k in range(7):
            a = k / 7 * 6.283 + w; ln = (.44 - .47 * z) * r.uniform(.75, 1.12); q = ax[int(z / .97 * 20)]; la = p.twig(q + [0, 0, r.uniform(-.03, .03)], (math.cos(a), math.sin(a), .55 + .5 * z), ln, .0042, .0015, n=8, bend=(0, 0, .25 - .6 * (1 - z)), color=TWIG); p.needles(la, 1700, .0175, .0018, *NEEDLE); p.snow(la, .017, .013, .010, patch=cov, prob=.95)
            for j in range(1, 8):
                for sd in (-1, 1):
                    d = norm(la[j] - la[j - 1]); nr = norm(np.cross(d, [0, 0, 1])) * sd; te = p.twig(la[j], d + nr * .9, ln * .32 * (1.1 - j / 9) * r.uniform(.6, 1.2), .0018, .001, n=4, color=TWIG); p.needles(te, 1700, .016, .0018, *NEEDLE); p.snow(te, .010, .009, .010, patch=cov, prob=.6)
    p.build(rough=.005); return 'side'


def clump(seed):
    """Clumps of snow caught on a shoot, seen from above, 0.5 m x 1 m, the shoot runs down the middle: two or three lumps grown together, needles through the thin places and past the rim."""
    from scipy.ndimage import gaussian_filter as gf, distance_transform_edt as edt
    p = Plant(seed); r = p.r; ax = p.twig((.25, -.03, 0), (0, -1, 0), .88, .006, .002, n=20, wobble=.015, color=TWIG); p.needles(ax, 2400, .020, .0018, *NEEDLE, up=.8)
    for s in np.arange(.03, .85, .040):
        i = min(int(s / .88 * 20), 19); q = ax[i] + (ax[i + 1] - ax[i]) * (s / .88 * 20 - i)
        for sd in (-1, 1):
            if r.uniform() < .10: continue
            a = math.radians(r.uniform(40, 62)); ln = (.10 + .17 * math.sin(math.pi * min(1, .15 + s)) ** .8) * r.uniform(.75, 1.1); la = p.twig(q, (sd * math.sin(a), -math.cos(a), r.uniform(-.12, .06)), ln, .0034, .0012, n=7, bend=(0, -.4, -.15), wobble=.03, color=TWIG); p.needles(la, 1700, .0175, .0018, *NEEDLE)
            for j in range(1, 7):
                if r.uniform() < .85: d = norm(la[j] - la[j - 1]); nr = np.array([-d[1], d[0], 0]) * (1 if j % 2 else -1); p.needles(p.twig(la[j], d * .8 + nr * .7, r.uniform(.025, .07), .0016, .001, n=3, color=TWIG), 1700, .0165, .0018, *NEEDLE)
    c = 1 / 1024; W, H = 512, 1024; x, y = np.meshgrid((np.arange(W) + .5) * c, (np.arange(H) + .5) * c); big, mid, fine = fractal((H, W), 170, 3, r), fractal((H, W), 48, 3, r), fractal((H, W), 14, 3, r); f = np.full((H, W), -1.)
    for v, w, l, o in ((.19, .135, .125, -.020), (.45, .165, .135, .026), (.72, .115, .120, -.024), (.90, .060, .060, .010)): d = np.hypot((x - .25 - o) / w, (y - v) / l); f = np.logaddexp(f * 7, (1 - d) * 7) / 7
    f = f + .20 * big + .20 * mid + .10 * fine; mask = (f > 0) & (x > .02) & (x < .48) & (y > .015) & (y < .985); d = edt(mask) * c; h = .046 * (1 - np.exp(-(d / .024) ** 1.1)) * np.clip(.80 + .30 * big + .30 * mid, .35, 1.5) + .0035 * mid + .0022 * fine; h = gf(h, 1.2)
    i = np.arange(H * W).reshape(H, W); q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4); q = q[mask.ravel()[q].all(1)]; k, q = np.unique(q, return_inverse=True); q = q.reshape(-1, 4); co = np.stack([x, -y, h - .006], -1).reshape(-1, 3)[k]; print('clump cover', mask.mean())
    p.build(); mesh('clump', co, quads=q, mat=diffuse('snowc', (.90, .905, .92))); return 'relief'


def relief(kind):
    """Bark: a displaced height field, one half turn of a trunk (mirrored in the mesh)."""
    rng = np.random.default_rng(5); W, H = 256, 512; n = 2; x, y = np.meshgrid(np.arange(W * n) / (W * n) * .5, np.arange(H * n) / (H * n))
    from scipy.ndimage import gaussian_filter as gf, map_coordinates, zoom
    def fb(sx, sy, o=4):
        s = 0
        for k in range(o): g = rng.normal(0, 1, (max(2, int(sy * 2 ** k)) + 3, max(2, int(sx * 2 ** k)) + 3)); yy = np.linspace(1, g.shape[0] - 2.01, H * n); xx = np.linspace(1, g.shape[1] - 2.01, W * n); s = s + map_coordinates(g, np.meshgrid(yy, xx, indexing='ij'), order=3) * .55 ** k
        return s
    if kind == 'bark':
        from scipy.spatial import cKDTree
        def plates(k, warp, edge_w, sy):
            pt = np.c_[rng.uniform(-.03, .53, k), rng.uniform(-.03, 1.03, k)]; wx, wy = fb(9, 12, 4) * warp, fb(9, 12, 4) * warp; q = np.c_[(x + wx).ravel(), (y + wy).ravel() * sy]; d, i = cKDTree(pt * [1, sy]).query(q, k=2)
            return np.clip((d[:, 1] - d[:, 0]).reshape(x.shape) / edge_w, 0, 1), rng.uniform(0, 1, k)[i[:, 0].reshape(x.shape)]
        e1, l1 = plates(230, .013, .010, .55); e2, l2 = plates(1500, .010, .004, .7); f = fb(24, 34, 5); g = fb(3, 4, 3); h = e1 * (.45 + .35 * l1) + .22 * e2 * l2 + f * .06; tone = .72 + .36 * l1 + .22 * l2
        base = np.array([.105, .086, .071]) * tone[..., None]; warm = np.array([.15, .095, .065]); lich = np.clip(f * .35 + g * .5 - .5, 0, 1)[..., None]
        col = base * .8 + warm * .25 * (l2 * e2)[..., None]; col = col * (.42 + .58 * np.sqrt(e1))[..., None] * (.75 + .25 * e2)[..., None] * (1 + .20 * f[..., None]); col = np.clip(col * (1 - lich * .7) + np.array([.19, .20, .165]) * lich * .7, .01, 1); amp = .012
    co = np.stack([x, -y, h * amp], -1).reshape(-1, 3); a, b = x.shape; i = np.arange(a * b).reshape(a, b); q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4); col = col.reshape(-1, 3)
    mesh('r', co, quads=q, color=col, mat=diffuse('r', attr='Col')); return 'relief'


def render(cell):
    reset(samples=int(__import__('os').environ.get('SPP', '48'))); s = SEED[cell]; w, h = CELLS[cell][2:]
    view = {'light': lambda: spruce(s, .20, .014), 'medium': lambda: spruce(s, .52, .026), 'heavy': lambda: spruce(s, .86, .045), 'curtain': lambda: curtain(s), 'larch': lambda: larch(s), 'pine': lambda: pine(s), 'dead': lambda: dead(s), 'shrub': lambda: shrub(s), 'top': lambda: topshoot(s),
            'bark': lambda: relief('bark'), 'snow': lambda: clump(s)}[cell]()
    W = w / 512; Hh = h / 512
    if view == 'top': ortho((W / 2, 0, 5), (0, 0, 0), W, w, h)
    elif view == 'relief': ortho((.25, -.5, 5), (0, 0, 0), .5 if w < h else 1, w, h)
    else: ortho((W / 2, -5, -.5), (math.pi / 2, 0, 0), W, w, h)
    if view == 'relief': bpy.context.scene.camera.data.sensor_fit = 'HORIZONTAL'
    lit, alb, n, a = render_passes(cell)
    if view == 'side': n = np.stack([n[..., 0], n[..., 2], -n[..., 1]], -1)
    n[n[..., 2] < 0] *= -1; np.savez_compressed(os.path.join(WORK, cell + '.npz'), lit=lit, alb=alb, n=n, a=a); preview(cell)


def finish(cell):
    d = np.load(os.path.join(WORK, cell + '.npz')); lit, alb, n, a = d['lit'], d['alb'], d['n'], d['a']
    snow = np.clip((alb.min(-1) - .25) / .45, 0, 1); ao = np.clip(lit.mean(-1) / np.maximum(alb.mean(-1), 1e-3), 0, 1.15)[..., None]
    k = np.where(snow[..., None] > .5, .75, .8); col = alb * (1 - k + k * ao); return col, a, n, snow


def preview(cell):
    from PIL import Image
    col, a, n, _ = finish(cell); bg = np.array([.35, .45, .6]); Image.fromarray((srgb((col * a[..., None] + bg * (1 - a[..., None])) * 1.0) * 255).astype('u1')).save(os.path.join(WORK, cell + '.png'))


def pack(size=2048):
    from PIL import Image
    A = np.zeros((2048, 2048, 3), np.float32); AL = np.zeros((2048, 2048), np.float32); N = np.zeros((2048, 2048, 3), np.float32)
    for c, (x, y, w, h) in CELLS.items():
        col, a, n, snow = finish(c); full = c == 'bark'
        if full: a = np.ones_like(a)
        else: m = np.minimum.outer(np.minimum(np.arange(h), np.arange(h)[::-1]), np.full(w, 9999)); a = a * np.clip(np.minimum(np.minimum(np.arange(h), np.arange(h)[::-1])[:, None], np.arange(w)[None, ::-1]) / 3, 0, 1)
        A[y:y + h, x:x + w] = dilate(col, a); AL[y:y + h, x:x + w] = a
        nn = np.concatenate([n[..., :2], snow[..., None]], -1); N[y:y + h, x:x + w] = dilate(nn, a)
    rgb = Image.fromarray((srgb(A) * 255 + .5).astype('u1')); al = Image.fromarray((np.clip(AL, 0, 1) * 255 + .5).astype('u1'))
    nm = np.clip(np.stack([N[..., 0] * .5 + .5, N[..., 1] * .5 + .5, N[..., 2]], -1), 0, 1); nm = nm.reshape(1024, 2, 1024, 2, 3).mean((1, 3)); nm = Image.fromarray((nm * 255 + .5).astype('u1'))
    rgb.save(f'{OUT}/foliage_rgb.webp', quality=82, method=6); al.save(f'{OUT}/foliage_a.webp', quality=70, method=6); nm.save(f'{OUT}/foliage_n.webp', quality=86, method=6); rgb.save(f'{WORK}/foliage_rgb.png'); al.save(f'{WORK}/foliage_a.png'); nm.save(f'{WORK}/foliage_n.png')
    json.dump({k: [v / 2048 for v in c] for k, c in CELLS.items()}, open(f'{WORK}/cells.json', 'w'))
    for f in ('rgb', 'a', 'n'): print(f, os.path.getsize(f'{OUT}/foliage_{f}.webp') // 1024, 'KB')


if __name__ == '__main__':
    args = sys.argv[1:] or list(CELLS) + ['pack']
    for a in args: pack() if a == 'pack' else render(a)
