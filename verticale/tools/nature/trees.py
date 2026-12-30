"""Grows the trees as branch cards + snow cushions + bark trunk (three mesh LODs: _0 near, _1 mid, _2 within a few metres, where every bough is
built of sprays at their natural size), bakes ambient occlusion by ray casting, writes trees.glb, and renders the impostor atlas from the near meshes. Usage: python trees.py [glb] [preview name] [impostors]"""
import gzip
import sys, math, json, struct
import numpy as np
from common import *
from branches import CELLS
from mathutils.bvhtree import BVHTree
from mathutils import Vector

FOL, CUR, PIL, BARK = 0, 1, 2, 3   # card seen from above, hanging card, snow volume, trunk or limb (the snow around the foot is a decal, see world/nature/settle.js)
norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
UP = np.array([0, 1.0, 0])

# H height, R crown radius, base: first living bough, trunk radius, n boughs, snow 0..1, droop, cells used
TREES = {
    'young':  dict(seed=3, H=7.5, R=1.9, base=.22, tr=.085, n=74, snow=.55, e=(36, -6), droop=26, tip=22, cells=('medium', 'heavy', 'light'), curtain=.8, power=.80),
    'classic': dict(seed=8, H=15, R=3.35, base=.6, tr=.19, n=96, snow=.45, e=(34, -14), droop=34, tip=30, cells=('medium', 'light', 'medium', 'heavy'), curtain=1.1, power=.72),
    'tall':   dict(seed=21, H=22, R=2.9, base=2.8, tr=.25, n=108, snow=.35, e=(30, -20), droop=34, tip=30, cells=('light', 'medium', 'light'), curtain=1.25, power=.56, dead=7),
    'bare':   dict(seed=34, H=18, R=2.65, base=7.0, tr=.21, n=70, snow=.45, e=(32, -20), droop=34, tip=26, cells=('medium', 'light', 'heavy'), curtain=1.1, power=.62, dead=18),
    'laden':  dict(seed=55, H=14, R=2.45, base=.5, tr=.18, n=68, snow=1, e=(16, -30), droop=46, tip=6, cells=('heavy', 'heavy', 'medium'), curtain=.85, power=.66),
    'dense':  dict(seed=13, H=16, R=3.0, base=.5, tr=.2, n=92, snow=.72, e=(26, -22), droop=40, tip=18, cells=('medium', 'heavy', 'heavy', 'light'), curtain=1.05, power=.68),
    'pine':   dict(seed=89, H=12, R=2.9, base=1.5, tr=.24, n=60, snow=.6, e=(48, 2), droop=8, tip=40, cells=('pine',), curtain=0, power=.42),
    'larch':  dict(seed=144, H=17, R=3.2, base=1.8, tr=.155, n=96, snow=.25, e=(40, -4), droop=26, tip=30, cells=('larch',), curtain=.8, power=.70, dead=4),
}
ELEV = (6, 38)   # degrees above the horizon of the two impostor sets
SMALL = ('sapling', 'bush', 'stump', 'log')
REACH = 8.5      # metres above the snow up to which a bough can come close to a camera


class Mesh:
    def __init__(self): self.p = []; self.n = []; self.t = []; self.d = []; self.i = []; self.c = 0
    def grid(self, P, N, UV, flex, phase, kind):
        """P (a,b,3) grid of points -> quads."""
        a, b = P.shape[:2]; k = np.arange(a * b).reshape(a, b) + self.c; q = np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], -1).reshape(-1, 4)
        self.i.append(q[:, [0, 1, 2, 0, 2, 3]].reshape(-1, 3)); self.c += a * b; D = np.zeros((a, b, 4)); D[..., 0] = 1; D[..., 1] = phase; D[..., 2] = flex; D[..., 3] = kind
        for l, v in ((self.p, P), (self.n, N), (self.t, UV), (self.d, D)): l.append(np.asarray(v, float).reshape(a * b, -1))
    def take(self, m, j, c):
        """Copies the grids of mesh m from the j-th on; c = its vertex count before them."""
        for l, v in ((self.p, m.p), (self.n, m.n), (self.t, m.t), (self.d, m.d)): l += v[j:]
        self.i += [q - c + self.c for q in m.i[j:]]; self.c += m.c - c
    def arrays(self):
        """Position, normal, uv, data, index; triangles are wound so that their front agrees with the lighting normal."""
        P, N, T, D, I = [np.concatenate(x) for x in (self.p, self.n, self.t, self.d, self.i)]
        g = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); I = I[np.linalg.norm(g, axis=1) > 1e-7]; g = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); f = (g * N[I].sum(1)).sum(1) < 0; I[f] = I[f][:, ::-1]; return [P, N, T, D, I]


def cell_uv(cell, u, v):
    x, y, w, h = CELLS[cell]; return np.stack([(x + 1 + u * (w - 2)) / 2048, (y + 1 + v * (h - 2)) / 2048], -1)


_rim = {}
def rim(cell, u):
    """How far the picture of a cell reaches at u (0..1 along it), so that no card cuts through it: half width about the middle line; for the hanging twigs the depth of their tips."""
    if cell not in _rim:
        from PIL import Image
        x, y, w, h = CELLS[cell]; a = np.asarray(Image.open(f'{OUT}/foliage_a.webp').convert('L').resize((2048, 2048)), float)[y:y + h, x:x + w] > 110; n = 48; v = (np.arange(h) + .5) / h; d = v if cell == 'curtain' else np.abs(v - .5)
        e = np.array([np.where(a[:, int(i * w / n):int((i + 1) * w / n)].any(1), d, 0).max() for i in range(n)]); e = np.array([e[max(0, i - 2):i + 3].max() for i in range(n)]); _rim[cell] = np.minimum(np.convolve(np.pad(e, 1, 'edge'), [.25, .5, .25], 'valid') + .012, .97 if cell == 'curtain' else .485)
    return np.interp(np.asarray(u, float), (np.arange(48) + .5) / 48, _rim[cell])


def grid_normals(P):
    du = np.gradient(P, axis=0); dv = np.gradient(P, axis=1); n = norm(np.cross(du, dv)); return n


class Bough:
    """Curved branch: start point, azimuth, length, elevation at the trunk, sag and upturned tip (degrees)."""
    def __init__(self, o, az, L, e0, droop, tip, rng, yaw=0):
        self.L = L; self.rng = rng; m = 24; s = np.linspace(0, 1, m + 1); w = rng.uniform(0, 6.28, 2); e = np.radians(e0 - droop * s * (1.5 - .5 * s) + 1.35 * tip * s ** 2.2 + 7 * np.sin(s * 7 + w[0]) * s); a = az + yaw * s + .13 * np.sin(s * 6 + w[1]) * s; d = np.stack([np.cos(a) * np.cos(e), np.sin(e), np.sin(a) * np.cos(e)], -1)
        self.P = np.concatenate([[o], o + np.cumsum((d[1:] + d[:-1]) / 2 * L / m, 0)]); self.D = d; self.phase = rng.uniform()
    def at(self, s):
        x = np.clip(np.asarray(s, float), 0, 1) * 24; i = np.minimum(x.astype(int), 23); f = (x - i)[..., None]; P = self.P[i] * (1 - f) + self.P[i + 1] * f; D = norm(self.D[i] * (1 - f) + self.D[i + 1] * f); S = norm(np.cross(D, UP)); return P, D, S


def card(M, b, cell, half, segs, arch, flex, out=.45, v0=.13, v1=.87, across=(-1, 0, 1), flip=1, s0=0):
    """Arched spray along a bough; `half` = half width at full cell height, arch = how far the edges hang (share of the half width)."""
    s = np.linspace(s0, 1, segs + 1); P, D, S = b.at(s); a = np.asarray(across, float); k = half * (v1 - v0); N0 = norm(np.cross(S, D)); hang = np.abs(a) ** 1.4 * arch * k
    wob = b.rng.normal(0, .035 * half, (segs + 1, len(a))); wob[0] = 0
    G = P[:, None] + S[:, None] * a[None, :, None] * k * math.sqrt(max(.2, 1 - (arch * .6) ** 2)) - UP * hang[None, :, None] + N0[:, None] * wob[..., None]
    rad = norm(P * [1, 0, 1] + 1e-6); N = norm(grid_normals(G) * 0 + N0[:, None] * 1.0 + S[:, None] * a[None, :, None] * arch * .9 + rad[:, None] * out)
    uv = cell_uv(cell, s[:, None] + 0 * a[None], (.5 + a[None] * flip * (v1 - v0) / 2) + 0 * s[:, None]); M.grid(G, N, uv, flex * s[:, None] * np.ones((1, len(a))), b.phase, FOL)


def curtain(M, b, cell, height, segs, side, flex, v0=.0, v1=.86, off=0., s0=.04, s1=1.0, u0=0):
    """Hanging twigs under a bough."""
    s = np.linspace(s0, s1, segs + 1); P, D, S = b.at(s); rad = norm(P * [1, 0, 1] + 1e-6); k = height * (1 - .45 * s) * b.rng.uniform(.85, 1.15, segs + 1); T = P + S * off * side + UP * (.10 * height + b.rng.normal(0, .025, segs + 1))[:, None]; B = T - UP * k[:, None] + S * side * k[:, None] * .22 + rad * k[:, None] * .05
    G = np.stack([T, B], 1); n = norm(rad * .75 + S * side * .55 + UP * .25); N = np.stack([n, norm(n - UP * .25)], 1); u = np.clip(u0 + s, 0, 1); uv = np.stack([cell_uv(cell, u, 0 * s + v0), cell_uv(cell, u, 0 * s + v1)], 1); M.grid(G, N, uv, np.stack([flex * s, flex * s + .25], 1), b.phase, CUR)


def lies(b, s):
    """How well snow holds on a bough at s: 1 up to 24 degrees of slope, nothing beyond 47."""
    P, D, S = b.at(np.asarray(s, float)); up = np.cross(S, D)[..., 1]; return np.clip((up - math.cos(math.radians(47))) / (math.cos(math.radians(24)) - math.cos(math.radians(47))), 0, 1)


def cushion(M, b, s0, s1, half, thick, r, rings=5, across=5, flex=.5, arch=0., k=1., off=0., whole=False):
    """Snow lying along a bough, only where the bough is flat enough to hold it: pads about twice as long as they are wide, one after the other, never one long tongue. whole: one piece, whatever its length (logs, stumps)."""
    d = r.uniform(size=2 * rings + 2); r = np.random.default_rng(int(d[0] * 1e9))        # its own numbers: the snow can be changed without another tree growing under it (the impostors would no longer match)
    if whole: return pad(M, b, s0, s1, half, thick, r, rings, across, flex, arch, k, off, plain=True)
    q = np.linspace(max(0, s0), min(1, s1), 25); ok = np.flatnonzero(lies(b, q) > .12)
    if not len(ok): return
    s0, s1 = q[ok[0]], q[ok[-1]]; L = b.L * (s1 - s0)
    if L < 1.1 * half: return
    n = max(1, int(round(L / (4.0 * half)))); e = np.linspace(s0, s1, n + 1)
    if n > 1: e[1:-1] += r.uniform(-.16, .16, n - 1) * (s1 - s0) / n
    for j in range(n):
        d = e[j + 1] - e[j]; a0, a1 = e[j] + d * r.uniform(-.04, .10), e[j + 1] - d * r.uniform(-.04, .14); h = float(lies(b, (a0 + a1) / 2)); 
        if n > 1 and r.uniform() < .18: continue                                     # this one has fallen off
        w = min(half * r.uniform(.80, 1.25), .62 * k) * (.50 + .50 * h); pad(M, b, max(0, a0), min(1, a1), w, thick * r.uniform(.8, 1.2) * (.45 + .55 * h), r, max(3, rings - min(2, n - 1)), across, flex, arch, k, off + r.uniform(-.18, .18) * w)


def pad(M, b, s0, s1, half, thick, r, rings=5, across=5, flex=.5, arch=0., k=1., off=0., plain=False):
    """One lump of snow: a low dome that follows the arch of the spray under it (see card(): arch, k = its half width), rim sunk into the needles, outline and needles that show through from the 'snow' cell, which runs from the trunk outwards. plain: snow only, from the middle of its first lump."""
    s = np.linspace(s0, s1, rings); P, D, S = b.at(s); t = np.linspace(-1, 1, rings); env = np.clip(1 - np.abs(t) ** 2.4, 0, 1) ** .5; w = half * (.70 + .30 * env) * r.uniform(.88, 1.14, rings); h = thick * env * r.uniform(.75, 1.25, rings)
    a = np.linspace(-1, 1, across); N0 = norm(norm(np.cross(S, D)) + UP * .5); x = a[None] * w[:, None] + off; prof = np.clip(1 - np.abs(a) ** 2.2, 0, 1) ** .7
    G = P[:, None] + S[:, None] * x[..., None] - UP * (np.minimum(np.abs(x) / k, 1.3) ** 1.4 * arch * k)[..., None] + N0[:, None] * (prof[None] * h[:, None] + .012 - .035 * (1 - prof[None]))[..., None]
    N = grid_normals(G); N = np.where((N * N0[:, None]).sum(-1, keepdims=True) < 0, -N, N); u, v = (a + 1) / 2, np.linspace(.01, .99, rings)
    if r.uniform() < .5: u = u[::-1]
    if plain: u, v = .30 + .36 * u, .10 + .15 * v
    M.grid(G, N, cell_uv('snow', *np.meshgrid(u, v)), flex * s[:, None] * np.ones((1, across)), b.phase, PIL)


def limb(M, b, r0, s1=.8, sides=4, segs=4):
    """Bare wood of a bough."""
    s = np.linspace(0, s1, segs + 1); P, D, S = b.at(s); B = np.cross(S, D); a = np.arange(sides + 1) / sides * 2 * np.pi; n = np.cos(a)[None, :, None] * S[:, None] + np.sin(a)[None, :, None] * B[:, None]; r = r0 * (1 - .85 * s / s1)
    M.grid(P[:, None] + n * r[:, None, None], n, np.stack(np.broadcast_arrays(*[cell_uv('bark', .1 + .3 * np.abs(np.arange(sides + 1) / sides * 2 - 1)[None] + 0 * s[:, None], .05 + .9 * (s / s1)[:, None] + 0 * a[None])[..., i] for i in (0, 1)]), -1), 0, b.phase, BARK)


def spray(M, b, cell, s0, s1, segs, arch, flex, r, size=1.15, out=.45, across=(-1, 0, 1), flip=1, twist=0.):
    """Like card(), but the needles keep their natural size (times `size`): the picture, 2 m long, is laid from the tip backwards and the card is as wide as the spray. Returns its half width."""
    L = b.L * (s1 - s0); u0 = max(0., 1 - L / (2 * size)); s = np.linspace(s0, s1, segs + 1); P, D, S = b.at(s); a = np.asarray(across, float); U = u0 + (1 - u0) * (s - s0) / (s1 - s0); hw = rim(cell, U); hw[1:-1] = np.maximum(hw[1:-1], (hw[:-2] + hw[2:]) / 2); k = hw.max() * size; N0 = norm(np.cross(S, D)); S = norm(S * math.cos(twist) + N0 * math.sin(twist)); N0 = norm(np.cross(S, D))
    wob = r.normal(0, .03 * k, (segs + 1, len(a))); wob[0] = 0; w = a[None] * hw[:, None] * size; hang = (np.abs(w) / k) ** 1.4 * arch * k
    G = P[:, None] + S[:, None] * (w * math.sqrt(max(.2, 1 - (arch * .6) ** 2)))[..., None] - UP * hang[..., None] + N0[:, None] * wob[..., None]; rad = norm(P * [1, 0, 1] + 1e-6); N = norm(N0[:, None] + S[:, None] * a[None, :, None] * arch * .9 + rad[:, None] * out)
    M.grid(G, N, cell_uv(cell, U[:, None] + 0 * a[None], .5 + a[None] * flip * hw[:, None]), flex * s[:, None] * np.ones((1, len(a))), b.phase, FOL); return k


def fringe(M, b, s0, s1, height, segs, side, flex, r, size=.75, off=0., lean=.22):
    """Twigs hanging under a bough, natural size; wanders to and fro so that it never reads as one flat plane."""
    L = b.L * (s1 - s0); du = min(1., L / (2 * size)); u0 = (1 - du) * r.uniform(.8, 1.); s = np.linspace(s0, s1, segs + 1); P, D, S = b.at(s); rad = norm(P * [1, 0, 1] + 1e-6); u = u0 + du * (s - s0) / (s1 - s0); e = rim('curtain', u); k = np.minimum(height * (1 - .75 * ((s - s0) / (s1 - s0)) ** 1.6) * r.uniform(.8, 1.2, segs + 1), (e - .03) * size); T = P + S * (off * side + r.normal(0, .06, segs + 1) * height)[:, None] + UP * (.06 * height); B = T - UP * k[:, None] + S * side * (k * (lean + r.normal(0, .12, segs + 1)))[:, None] + rad * k[:, None] * .05
    n = norm(rad * .75 + S * side * .55 + UP * .25); N = np.stack([n, norm(n - UP * .25)], 1); M.grid(np.stack([T, B], 1), N, np.stack([cell_uv('curtain', u, e - k / size), cell_uv('curtain', u, e)], 1), np.stack([flex * s, flex * s + .25], 1), b.phase, CUR)


def lighter(cells, b, r):
    """Picture for a spray: a steep one has shed most of its snow."""
    c = cells[int(r.integers(len(cells)))]; h = lies(b, [.35, .7]).mean(); return 'light' if h < .22 else 'medium' if h < .5 and c == 'heavy' else c


def rich(M, b, cells, snow, k, r, fine=True):
    """A bough for eyes a metre or two away: wood, axis spray, side shoots, hanging twigs, cushions of snow (so the sprays themselves are less white than on the other levels)."""
    if snow < .9: cells = ('light', 'light', 'medium') if snow < .5 else ('light', 'medium', 'medium')
    L = b.L; flex = min(1, L / 2.6); arch = .42 + .22 * snow; limb(M, b, .008 + .0085 * L, .82 if L > 1 else .6, 4 if fine else 3, 3 if L > 1.6 and fine else 2)
    m0 = max(0., 1 - 2.3 / L) if L > 2.3 else .03; half = spray(M, b, lighter(cells, b, r), m0, 1, 4 if L > 1.4 else 3, arch, flex, r, across=(-1, -.55, 0, .55, 1) if fine else (-1, 0, 1), flip=1 if r.uniform() < .5 else -1)
    if L > 1.3: spray(M, b, 'light', max(.08, m0), .93, 3, .15, flex, r, size=.95, twist=r.choice([-1, 1]) * r.uniform(.5, .9))     # a second fan, tilted
    if k: 
        for sd in (-1, 1): fringe(M, b, .10, .97, min(.62, .16 + .26 * L) * k, max(2, int(L / .55)), sd, flex, r, off=.04 + .10 * half)
    if snow > .2: w = half * (.34 + .26 * snow); cut = r.uniform(.40, .58); cushion(M, b, r.uniform(.10, .2), cut, w, .030 + .060 * snow, r, 5, 5 if fine else 3, flex, arch, half); (cushion(M, b, cut + r.uniform(-.05, .05), r.uniform(.88, .98), w * .85, .025 + .055 * snow, r, 5, 5 if fine else 3, flex, arch, half) if r.uniform() < .35 + .8 * snow else None)
    n = int(np.clip((L - .55) / (.24 if fine else .32), 0, 11 if fine else 7)); side = 1 if r.uniform() < .5 else -1
    for q in range(n):
        s0 = .10 + .74 * (q + r.uniform(.2, .8)) / n; side = -side; l = L * (.46 * (1 - s0) + .13) * r.uniform(.8, 1.2); l = float(np.clip(l, .28, 1.35)); P, D, S = b.at(np.array([s0])); az = math.atan2(D[0][2], D[0][0]) + side * math.radians(r.uniform(44, 62)); e = math.degrees(math.asin(np.clip(D[0][1], -1, 1))) * .7 - r.uniform(2, 14)
        c = Bough(P[0], az, l, e, 24 + 16 * snow, 16, r); c.phase = b.phase; f = flex * (.4 + .6 * s0); h2 = spray(M, c, lighter(cells, c, r), 0, 1, 3 if l > .8 and fine else 2, arch, f, r, flip=side)
        if k and l > .45: fringe(M, c, .05, .95, min(.40, .12 + .24 * l) * k, 2 if l < .8 or not fine else 3, side, f, r, off=.03)
        if snow > .3 and l > .4 and r.uniform() < .30 + .7 * snow: cushion(M, c, .04, r.uniform(.72, .97), h2 * (.34 + .24 * snow), .02 + .045 * snow, r, 5 if l > .8 and fine else 4, 4 if l > .7 and fine else 3, f, arch, h2)


def trunk(M, H, r0, rng, sides, rings, y0=-1.4, cell='bark', lean=.012, r1=.02, top=.97, flare=.55, taper=.85):
    y = np.concatenate([[y0, 0, .35], np.linspace(1.1, H * top, rings)]) if rings > 3 else np.linspace(y0, H * top, rings + 1); a = np.arange(sides + 1) / sides * 2 * np.pi; ph = rng.uniform(0, 6.28); t = np.clip(y / H, 0, 1)
    c = np.stack([np.sin(t * 3 + ph) * lean * H * t, y, np.cos(t * 2.3 + ph) * lean * H * t], -1); r = (r0 * (1 - t) ** taper + r1) * (1 + flare * np.exp(-np.maximum(y, 0) / .28)); n = np.stack([np.cos(a), 0 * a + .05, np.sin(a)], -1)
    lob = 1 + .10 * np.cos(a * 3 + ph)[None] * np.exp(-np.maximum(y, 0) / .4)[:, None]; G = c[:, None] + n[None] * [1, 0, 1] * (r[:, None] * lob)[..., None]; u = np.abs(np.arange(sides + 1) / sides * 2 - 1); w = np.arange(len(y)); v = np.cumsum(np.concatenate([[0], np.diff(y)])) / max(.9, 6 * r0); v = np.abs((v + 1) % 2 - 1) if rings <= 3 else np.abs((w % 2) * 1.0)
    M.grid(G, np.repeat(n[None], len(y), 0), np.stack(np.broadcast_arrays(*[cell_uv(cell, .06 + .88 * u[None] + 0 * v[:, None], .04 + .92 * v[:, None] + 0 * u[None])[..., k] for k in (0, 1)]), -1), 0, 0, BARK); return lambda h: np.array([np.interp(h, y, c[:, 0]), h, np.interp(h, y, c[:, 2])])


def rich_pine(M, b, snow, r, fine=True):
    """Bough of a stone pine: stout wood, brushes of needles standing all round the shoots, snow sitting in them."""
    L = b.L; flex = min(1, L / 2.6); limb(M, b, .012 + .012 * L, .85, 4, 3 if fine else 2); m0 = max(.12, 1 - 1.75 / L)
    for tw in (0., r.choice([-1, 1]) * r.uniform(1.0, 1.4)): spray(M, b, 'pine', m0, 1, 3 if fine else 2, .12, flex, r, size=1. if tw == 0 else .85, flip=1 if r.uniform() < .5 else -1, twist=tw)
    n = int(np.clip(L / (.20 if fine else .28), 3, 12 if fine else 8)); side = 1
    for q in range(n):
        s0 = .20 + .72 * (q + r.uniform(.2, .8)) / n; side = -side; l = float(np.clip(L * (.40 * (1 - s0) + .16) * r.uniform(.8, 1.2), .34, 1.1)); P, D, S = b.at(np.array([s0])); az = math.atan2(D[0][2], D[0][0]) + side * math.radians(r.uniform(35, 62)); e = math.degrees(math.asin(np.clip(D[0][1], -1, 1))) + r.uniform(-14, 30)
        c = Bough(P[0], az, l, e, 6, 24, r); c.phase = b.phase; f = flex * (.4 + .6 * s0); h2 = spray(M, c, 'pine', 0, 1, 2, .12, f, r, size=.85, flip=side, twist=r.uniform(-.5, .5))
        if fine or q % 2: spray(M, c, 'pine', .2, 1, 2, .1, f, r, size=.75, flip=-side, twist=r.choice([-1, 1]) * r.uniform(1.0, 1.5), across=(-1, 0, 1) if fine else (-1, 1))
        if r.uniform() < .55 * snow: cushion(M, c, .35, 1.0, .10 + .08 * l, .05, r, 4, 3, f, .12, h2)


def topshoot(M, c, y, H, rng, planes, cell='top'):
    """Leader: crossed vertical cards, base at y."""
    h = H - y; w = h * .88; off = .0225 if cell == 'top' else 0   # cropped: the neighbouring cells must not bleed in through the mips; off: the leader leans in the picture, the planes must meet on it
    for k in range(planes):
        a = math.pi * k / planes + .3; d = np.array([math.cos(a), 0, math.sin(a)]); o = c(y); T = np.stack([np.stack([o - d * w / 2 + UP * h * t, o + d * w / 2 + UP * h * t]) for t in (0, .5, 1)]); n = np.cross(d, UP); N = np.stack([np.stack([norm(-d * .6 + n * .3 + UP * .5), norm(d * .6 + n * .3 + UP * .5)])] * 3)
        uv = np.stack([np.stack([cell_uv(cell, np.array(.06 + off * t), np.array(1 - t * .985)), cell_uv(cell, np.array(.94 + off * t), np.array(1 - t * .985))]) for t in (0, .5, 1)]); M.grid(T, N, uv, np.array([[.1, .1], [.3, .3], [.5, .5]]), .3, CUR)


def grow(name):
    """Returns (near mesh, mid mesh, close mesh or None, info)."""
    k = TREES[name]; r = np.random.default_rng(k['seed']); q0 = np.random.default_rng(k['seed'] + 1000); H, R = k['H'], k['R']; near, mid, close = Mesh(), Mesh(), Mesh(); conifer = name not in ('larch', 'pine'); has = name != 'larch'; c = trunk(near, H, k['tr'], np.random.default_rng(1), 9, max(5, int(H / 1.5)), top=.985 if name in ('larch', 'pine') else .95, taper=1.15 if name == 'larch' else .85, r1=.012 if name == 'larch' else .02); trunk(mid, H, k['tr'], np.random.default_rng(1), 5, 3, taper=1.15 if name == 'larch' else .85, r1=.012 if name == 'larch' else .02)
    if has: trunk(close, H, k['tr'], np.random.default_rng(1), 14, max(6, int(H / 1.0)), top=.95 if conifer else .985)
    yt = H - (.85 if H > 8 else .6) if conifer else H * .985; ys = []; n = k['n']
    # boughs from the bottom up, in loose whorls, denser towards the top
    w = 0
    while len(ys) < n:
        m = 5 if conifer else 4; t = min(1, len(ys) / n); y = k['base'] + (yt - k['base']) * (t ** .84); ph = w * 2.4 + r.uniform(-.3, .3)
        for j in range(m): ys.append((y + r.uniform(-.24, .24) * (1 + H / 14), ph + j / m * 6.283 + r.uniform(-.28, .28)))
        w += 1
    for q, (y, az) in enumerate(ys[:n]):
        t = np.clip((y - k['base']) / (H - k['base']), 0, 1); prof = (1 - t) ** k['power'] * min(1, .72 + 2.2 * t); 
        if name == 'pine': prof = math.sin(math.pi * min(1, .28 + .72 * t)) ** .5 * .95 + .1
        L = max(.82 if H > 10 else .62, R * prof * r.uniform(.66, 1.16)); 
        if r.uniform() < .07: L *= .6
        e0 = k['e'][0] * t ** 1.2 + k['e'][1] * (1 - t) ** .8 + r.normal(0, 5); b = Bough(c(min(y, H * .98)), az, L, e0, k['droop'] * (.55 + .6 * (1 - t)) * r.uniform(.8, 1.2), k['tip'] * r.uniform(.5, 1.2), r, yaw=r.normal(0, .12))
        j0, c0 = len(near.p), near.c; cell = k['cells'][int(r.integers(len(k['cells'])))]; sn = k['snow']; fl = 1 if r.uniform() < .5 else -1; flex = min(1, L / 2.6); big = L > 1.25
        if conifer:
            half = L * (.28 if big else .42); arch = .34 + .22 * sn; card(near, b, cell, half, 4 if big else 2, arch, flex, flip=fl)
            if k['curtain']:
                ch = min(1.1, .50 * L) * k['curtain'] * r.uniform(.8, 1.15)
                for sd in ((-1, 1) if L > .9 else (1,)): curtain(near, b, 'curtain', ch, 3 if L > 1.6 else 2 if big else 1, sd, flex, off=half * .30, u0=0 if sd > 0 else -.0)
            subs = [] if L < 1.05 else ([(.24, 1), (.36, -1), (.56, 1)] if L > 1.9 else [(.30, 1), (.46, -1)])
            for s0, sd in subs:
                P, D, S = b.at(np.array([s0])); sb = Bough(P[0], az + sd * math.radians(r.uniform(38, 58)), L * r.uniform(.42, .58) * (1.25 - s0 * .8), math.degrees(math.asin(np.clip(D[0][1], -1, 1))) * .6 - r.uniform(0, 9), k['droop'] * .5, k['tip'] * .7, r); sb.phase = b.phase
                card(near, sb, k['cells'][int(r.integers(len(k['cells'])))], sb.L * .27, 2, arch, flex, flip=-fl, across=(-1, 0, 1)); 
                if k['curtain'] and s0 < .5: curtain(near, sb, 'curtain', sb.L * .48 * k['curtain'], 2, sd, flex, off=0)
                if sn > .9 and s0 < .5: cushion(near, sb, .1, .9, sb.L * .13, .04 + .04 * sn, r, 4, 3, flex, arch, sb.L * .2)
            if sn > .3 and L > .7:
                if r.uniform() < .35 + .65 * sn: g = r.uniform(.42, .66); cushion(near, b, .10, g, half * (.32 + .24 * sn), .03 + .065 * sn, r, 5, 3, flex, arch, half * .74)
                if L > .9 and r.uniform() < 1.5 * sn - .5: g = r.uniform(.45, .60); cushion(near, b, g, r.uniform(.84, .97), half * (.27 + .23 * sn), .025 + .06 * sn, r, 5, 3, flex, arch, half * .74)
            if y > REACH: close.take(near, j0, c0)
            else: rich(close, b, k['cells'], sn, k['curtain'], q0, y < 4.5)
            if q % 2 == 0: card(mid, b, cell, half * 1.3, 2, arch, flex, flip=fl); curtain(mid, b, 'curtain', min(1.15, .55 * L) * max(.7, k['curtain']), 2, fl, flex)
            else: card(mid, b, cell, half * 1.2, 1, arch, flex, flip=fl); curtain(mid, b, 'curtain', min(1.15, .5 * L) * max(.7, k['curtain']), 1, fl, flex)
        else:
            half = L * (.26 if name == 'larch' else .31); card(near, b, cell, half, 4, .12, flex, flip=fl, v0=.03, v1=.97)
            for s0, sd in ((.22, 1), (.36, -1), (.5, 1), (.66, -1)):
                if L < .9: continue
                P, D, S = b.at(np.array([s0])); sb = Bough(P[0], az + sd * math.radians(r.uniform(35, 60)), L * r.uniform(.40, .58) * (1.25 - s0 * .8), math.degrees(math.asin(np.clip(D[0][1], -1, 1))) + r.uniform(-15, 25), 10, k['tip'], r); card(near, sb, cell, sb.L * .27, 2, .1, flex, flip=-fl, across=(-1, 0, 1), v0=.03, v1=.97)
                if name == 'pine' and s0 < .6: card(near, Bough(P[0], az + sd * .3, sb.L * .9, 60, -10, 10, r), cell, sb.L * .22, 2, 0, flex, across=(-1, 1), v0=.03, v1=.97)
            v = Bough(b.P[0], az, L, e0, k['droop'], k['tip'], r); v.phase = b.phase   # vertical twin card so the bough also reads from the side
            if name == 'larch':   # bare twigs are thin: two upright cards per bough keep the crown visible at mid range
                for dy in (-.5, .5):
                    t_ = Bough(b.P[0], az + dy, L * 1.08, e0, k['droop'], k['tip'], r); t_.phase = b.phase; P, D, S = t_.at(np.array([0, 1.])); hh = half * 1.15; mid.grid(np.stack([P + UP * hh, P - UP * hh], 1), np.stack([norm(P * [1, 0, 1] + UP * .8 + 1e-6)] * 2, 1), np.stack([cell_uv(cell, np.array([0, 1.]), np.array([.06] * 2)), cell_uv(cell, np.array([0, 1.]), np.array([.94] * 2))], 1), np.stack([[0, flex]] * 2, 1), b.phase, CUR)
            for M_, sg in ((near, 3), (mid, 1 if name == 'larch' else 2)):
                s = np.linspace(0, 1, sg + 1); P, D, S = v.at(s); hh = half * .85; G = np.stack([P + UP * hh - UP * .0, P - UP * hh], 1); N = np.stack([norm(P * [1, 0, 1] + UP * .8 + 1e-6)] * 2, 1)
                if M_ is near or q % 2 == 0: M_.grid(G, N, np.stack([cell_uv(cell, s, 0 * s + .06), cell_uv(cell, s, 0 * s + .94)], 1), np.stack([flex * s] * 2, 1), b.phase, CUR)
            if name == 'larch' and L > 1.2: cushion(near, b, .03, .5, .035, .03, r, 4, 3, flex, whole=True)
            if name == 'pine': (close.take(near, j0, c0) if y > REACH else rich_pine(close, b, sn, q0, y < 5))
            card(mid, b, cell, half * 1.3, 2, .1, flex, flip=fl, v0=.03, v1=.97, across=(-1, 0, 1) if name == 'pine' else (-1, 1))
    j0, c0 = len(near.p), near.c
    for q in range(k.get('dead', 0)):   # dry lower branches
        y = k['base'] * (.16 + .84 * (q + r.uniform()) / k['dead']); b = Bough(c(y), q * 2.4 + r.uniform(-.5, .5), r.uniform(.5, 1.35), r.uniform(-24, 4), 18, 6, r); card(near, b, 'dead', b.L * .5, 2, .1, .5, v0=.03, v1=.97, across=(-1, 1)); s = np.linspace(0, 1, 3); P, D, S = b.at(s); hh = b.L * .42
        near.grid(np.stack([P + UP * hh, P - UP * hh], 1), np.stack([norm(P * [1, 0, 1] + UP * .3)] * 2, 1), np.stack([cell_uv('dead', s, 0 * s + .03), cell_uv('dead', s, 0 * s + .97)], 1), np.stack([.5 * s] * 2, 1), b.phase, CUR)
        if q % 2 == 0: card(mid, b, 'dead', b.L * .5, 1, .1, .5, v0=.03, v1=.97, across=(-1, 1))
    if conifer: ts = 1.9 if H > 8 else 1.3; topshoot(near, c, H - ts, H, r, 4); topshoot(mid, c, H - ts, H, r, 2)
    if has: close.take(near, j0, c0)
    return near, mid, close if has else None, dict(H=H, R=R, trunk=k['tr'])


def small(name):
    """Things poking through the snow: sapling, bush, stump, fallen log. One mesh, used at every distance."""
    r = np.random.default_rng(77); M = Mesh()
    if name == 'sapling':
        c = lambda y: np.array([0, y, 0]); topshoot(M, c, .1, 1.7, r, 4)
        for q in range(14): y = .12 + .55 * (q / 14); b = Bough(c(y), q * 2.4, .72 * (1 - y * .6) * r.uniform(.8, 1.15), 12 - 20 * (1 - y), 30, 20, r); card(M, b, ('heavy', 'medium')[q % 2], b.L * .30, 2, .4, .5); (cushion(M, b, .2, .9, b.L * .13, .045, r, 4, 4, .5, .4, b.L * .22) if q % 2 else None)
        info = dict(H=1.7, R=.7, trunk=.04)
    if name == 'bush':
        for q in range(6): a = q / 6 * 3.1416 + r.uniform(-.2, .2); o = np.array([r.normal(0, .12), -.06, r.normal(0, .12)]); topshoot(M, lambda y: o + UP * 0, -.06, r.uniform(1.0, 1.45), r, 1, 'shrub'); G = M.p[-1] - o; G = np.stack([G[:, 0] * math.cos(a) - G[:, 2] * math.sin(a), G[:, 1], G[:, 0] * math.sin(a) + G[:, 2] * math.cos(a)], -1); M.p[-1] = G + o
        info = dict(H=1.35, R=.6, trunk=.05)
    if name in ('stump', 'log'):
        if name == 'stump': trunk(M, .75, .17, r, 11, 3, y0=-.6, top=.95, r1=.04, lean=0, flare=.5, taper=.10); y1 = .69
        else:
            trunk(M, 5.2, .17, r, 9, 5, y0=.0, top=1, r1=.07, lean=.006, flare=.25)
            for q in range(7): b = Bough(np.array([0, 1 + q * .6, 0]), q * 2.4, r.uniform(.3, .8), r.uniform(-10, 40), 0, 0, r); card(M, b, 'dead', b.L * .5, 1, 0, .3, across=(-1, 1))
            for A in (M.p, M.n):   # lay it down along +x, a third buried
                for i, v in enumerate(A): A[i] = np.stack([v[:, 1] - (2.6 if A is M.p else 0), v[:, 0] + (.11 if A is M.p else 0), -v[:, 2]], -1)
            y1 = .27
        if name == 'stump':
            b = Bough(np.array([-.235, y1, 0]), 0, .47, 0, 0, 0, r); cushion(M, b, 0, 1, .235, .15, r, 7, 7, 0, .45, .235, whole=True)
        else:
            for x0, x1 in ((-2.55, -.9), (-.8, .9), (1.0, 2.3)): b = Bough(np.array([x0, y1, 0]), 0, x1 - x0, 0, 0, 0, r); cushion(M, b, 0, 1, .17, .13, r, 7, 5, 0, whole=True)
        info = dict(H=1.0 if name == 'stump' else .7, R=.35 if name == 'stump' else 2.6, trunk=.27)
    for d in M.d:
        if name in ('stump', 'log'): d[:, 2] = 0
    return M, info


def bake_ao(arr, rays=40, opacity=.62, reach=6.0):
    """Occlusion by ray casting; cards let part of the light through (their alpha is not looked up)."""
    P, N, T, D, I = arr; tree = BVHTree.FromPolygons(P.tolist(), I.tolist()); g = np.random.default_rng(0); d = norm(g.normal(0, 1, (rays, 3))); ao = np.zeros(len(P))
    for v in range(len(P)):
        n = N[v]; q = d * np.where(d @ n < 0, -1, 1)[:, None]; vis = 0
        for e in q:
            o = Vector(P[v] + n * .015 + e * .03); t = 1.0; left = reach
            for _ in range(5):
                h = tree.ray_cast(o, Vector(e), left)
                if h[0] is None: break
                t *= 1 - opacity; left -= h[3] + .01; o = h[0] + Vector(e) * .01
                if left <= 0: break
            vis += t
        ao[v] = vis / rays
    D[:, 0] = ao; return ao


def planes(a):
    """Rows of small integers, easier to compress: every column as zigzag differences from the row above, then byte by byte (all low bytes first). Undone by www/src/world/nature/planes.js."""
    a = a.reshape(len(a), -1); w = a.itemsize * 8; d = np.diff(a.astype(np.int64), axis=0, prepend=0); d = (d + (1 << w - 1)) % (1 << w) - (1 << w - 1); z = ((d << 1) ^ (d >> 63)).astype(f'<u{a.itemsize}'); return z.view('u1').reshape(len(a), -1).T.tobytes()


def write_glb(path, items):
    """items: [(name, arrays, info)]. Quantised attributes (KHR_mesh_quantization): position int16, normal int8, uv uint16, colour uint8 = AO, phase, flex, kind/8."""
    buf = bytearray(); views, acc, meshes, nodes = [], [], [], []
    def push(a, target, n, comp, typ, normalized=True, extra=None):
        while len(buf) % 4: buf.append(0)
        st = {2: 8, 4: 4}.get(None); o = len(buf); buf.extend(planes(a)); v = dict(buffer=0, byteOffset=o, byteLength=a.nbytes, target=target)
        if target == 34962: v['byteStride'] = a.strides[0]
        views.append(v); acc.append(dict(bufferView=len(views) - 1, componentType=comp, count=n, type=typ, normalized=normalized, **(extra or {}))); 
        if not normalized: acc[-1].pop('normalized')
        return len(acc) - 1
    for name, (P, N, T, D, I), info in items:
        S = float(np.abs(P).max()); n = len(P); p = np.zeros((n, 4), '<i2'); p[:, :3] = np.round(P / S * 32767); nn = np.zeros((n, 4), 'i1'); nn[:, :3] = np.round(norm(N) * 127); t = np.round(T * 65535).astype('<u2'); d = np.round(np.clip(D * [1, 1, 1, 1 / 8], 0, 1) * 255).astype('u1')
        a = dict(POSITION=push(p, 34962, n, 5122, 'VEC3', True, dict(min=(p[:, :3].min(0) / 32767).tolist(), max=(p[:, :3].max(0) / 32767).tolist())), NORMAL=push(nn, 34962, n, 5120, 'VEC3'), TEXCOORD_0=push(t, 34962, n, 5123, 'VEC2'), COLOR_0=push(d, 34962, n, 5121, 'VEC4')); idx = push(I.astype('<u2').ravel(), 34963, I.size, 5123, 'SCALAR', False)
        meshes.append(dict(name=name, primitives=[dict(attributes=a, indices=idx, mode=4)])); nodes.append(dict(name=name, mesh=len(meshes) - 1, scale=[S] * 3, extras={k: round(float(v), 4) for k, v in info.items()}))
    js = dict(asset=dict(version='2.0', generator='verticale nature pipeline'), extras=dict(planes=1), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(buf))])
    j = json.dumps(js, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); b = bytes(buf) + b'\0' * (-len(buf) % 4)
    # packed: the game unpacks it (www/src/core/bytes.js)
    open(path, 'wb').write(gzip.compress(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(b)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(b), 0x004E4942) + b, 9, mtime=0)); print(path, os.path.getsize(path) // 1024, 'KB')


def material(ao=True):
    """Atlas material for Cycles previews and impostors."""
    m = bpy.data.materials.new('atlas'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    def tex(f, cs): i = bpy.data.images.load(f'{WORK}/{f}.png', check_existing=True); i.colorspace_settings.name = cs; t = N('ShaderNodeTexImage'); t.image = i; return t
    c = tex('foliage_rgb', 'sRGB'); a = tex('foliage_a', 'Non-Color'); d = N('ShaderNodeBsdfDiffuse'); tr = N('ShaderNodeBsdfTranslucent'); mx = N('ShaderNodeMixShader'); mx.inputs[0].default_value = .18 if ao else 0; t = N('ShaderNodeBsdfTransparent'); mix = N('ShaderNodeMixShader'); o = N('ShaderNodeOutputMaterial')
    L(c.outputs[0], d.inputs[0]); L(c.outputs[0], tr.inputs[0]); L(d.outputs[0], mx.inputs[1]); L(tr.outputs[0], mx.inputs[2]); L(a.outputs[0], mix.inputs[0]); L(t.outputs[0], mix.inputs[1]); L(mx.outputs[0], mix.inputs[2]); L(mix.outputs[0], o.inputs[0]); return m


def to_bpy(arr, name='tree', mat=None):
    """Game frame (y up) -> Blender (z up), custom lighting normals kept."""
    P, N, T, D, I = arr; f = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], -1); uv = np.stack([T[:, 0], 1 - T[:, 1]], -1); o = mesh(name, f(P), tris=I, mat=mat, uv=uv); o.data.normals_split_custom_set_from_vertices(f(norm(N)).tolist()); return o


def preview(name, lod=0, w=700, h=1100, spp=24, cam=None):
    """Sun-lit Cycles render of a mesh, to judge the model on its own."""
    items = {n: a for n, a, _ in load_items()}; s = reset(samples=spp, bounces=4); s.render.film_transparent = False; bg = s.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (.32, .50, .85, 1); bg.inputs[1].default_value = .9
    arr = items[f'{name}_{lod}'] if f'{name}_{lod}' in items else items[name]; to_bpy(arr, mat=material()); H = arr[0][:, 1].max(); g = 60; mesh('ground', np.array([[-g, -g, 0], [g, -g, 0], [g, g, 0], [-g, g, 0]], float), quads=[[0, 1, 2, 3]], mat=diffuse('s', (.88, .89, .92)))
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.2; sun.angle = .01; sun.color = (1, .94, .85); so = bpy.data.objects.new('sun', sun); s.collection.objects.link(so); so.rotation_euler = (math.radians(58), 0, math.radians(35))
    c = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', c); s.collection.objects.link(co); s.camera = co
    d, eh, ty, fov = cam or (H * 1.75, H * .22, H * .5, 38); co.location = (0, -d, eh); v = Vector((0, 0, ty)) - co.location; co.rotation_euler = v.to_track_quat('-Z', 'Y').to_euler(); c.angle = math.radians(fov); s.render.resolution_x = w; s.render.resolution_y = h
    lit, *_ = render_passes(f'pv_{name}_{lod}'); from PIL import Image; x = lit * .62; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14); Image.fromarray((srgb(x) * 255).astype('u1')).save(f'{WORK}/pv_{name}_{lod}.png')


def impostors(cw=128, ch=256, spp=40):
    """Eight azimuths x two elevations per tree, orthographic. Albedo carries the occlusion of the whole crown; normals are in camera space."""
    from PIL import Image
    items = {n: (a, i) for n, a, i in load_items()}; names = list(TREES); W, Hh = cw * 16, ch * 8; C = np.zeros((Hh, W, 3), np.float32); A = np.zeros((Hh, W), np.float32); N = np.zeros((Hh, W, 3), np.float32); meta = {}
    for row, name in enumerate(names):
        arr, info = items[name + '_0']; P, NN, T, D, I = arr; keep = np.zeros(len(P), bool); keep[I] = True; H = info['H']; R = np.hypot(P[keep, 0], P[keep, 2]).max(); Hc = max(1.05 * H, 4.06 * R); meta[name] = round(float(Hc), 3)
        for e, el in enumerate(ELEV):
            s = reset(samples=spp, bounces=2); m = material(False); se, ce = math.sin(math.radians(el)), math.cos(math.radians(el)); w = Hc / 2   # camera looks along (0,-se,-ce) in the game frame, right = +x
            for q in range(8):
                a = q * math.pi / 4; ca, sa = math.cos(a), math.sin(a); B = P * 1; B[:, 1] = np.maximum(B[:, 1], -.3); rot = lambda v: np.stack([v[:, 0] * ca + v[:, 2] * sa, v[:, 1], -v[:, 0] * sa + v[:, 2] * ca], -1); off = np.array([(q - 3.5) * w, -H / 2 + 0, 0]) + np.array([0, -se, -ce]) * 45 * q
                to_bpy([rot(B) + off, rot(NN), T, D, I], f't{q}', m)
            cam = ortho((0, 0, 0), (0, 0, 0), 8 * w, cw * 8, ch, far=900); cam.location = (0, -100 * ce, 100 * se); cam.rotation_euler = (math.pi / 2 - math.radians(el), 0, 0); lit, alb, n, a = render_passes(f'imp_{name}_{e}')
            g = np.stack([n[..., 0], n[..., 2], -n[..., 1]], -1); n = np.stack([g[..., 0], g[..., 1] * ce - g[..., 2] * se, np.abs(g[..., 1] * se + g[..., 2] * ce)], -1)
            ao = np.clip(lit.mean(-1) / np.maximum(alb.mean(-1), 1e-3), 0, 1.1)[..., None]; snow = np.clip((alb.min(-1) - .25) / .45, 0, 1); col = alb * (.22 + .78 * ao); y, x = row * ch, e * 8 * cw
            for q in range(8):
                sl = np.s_[:, q * cw:(q + 1) * cw]; al = a[sl] ** (1.5 if name == 'larch' else 1); al[:, :1] = al[:, -1:] = al[:1] = 0; t = np.s_[y:y + ch, x + q * cw:x + (q + 1) * cw]; C[t] = dilate(col[sl], al); A[t] = al; N[t] = dilate(np.concatenate([n[sl][..., :2], snow[sl][..., None]], -1), al)
    json.dump(meta, open(f'{WORK}/impostors.json', 'w')); rgb = Image.fromarray((srgb(C) * 255 + .5).astype('u1')); al = Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype('u1')); nm = np.clip(np.stack([N[..., 0] * .5 + .5, N[..., 1] * .5 + .5, N[..., 2]], -1), 0, 1).reshape(Hh // 2, 2, W // 2, 2, 3).mean((1, 3)); nm = Image.fromarray((nm * 255 + .5).astype('u1'))
    rgb.save(f'{OUT}/impostor_rgb.webp', quality=82, method=6); al.save(f'{OUT}/impostor_a.webp', quality=75, method=6); nm.save(f'{OUT}/impostor_n.webp', quality=84, method=6); rgb.save(f'{WORK}/impostor_rgb.png'); al.save(f'{WORK}/impostor_a.png')
    for f in ('rgb', 'a', 'n'): print('impostor', f, os.path.getsize(f'{OUT}/impostor_{f}.webp') // 1024, 'KB')


def load_items(): z = np.load(f'{WORK}/trees.npz', allow_pickle=True); return list(z['items'])


def build(ao=True):
    items = []
    for n in TREES:
        a, b, c, info = grow(n); A, B = a.arrays(), b.arrays(); C = c and c.arrays(); print(n, 'near', len(A[4]), 'tris', len(A[0]), 'verts  mid', len(B[4]), *(('close', len(C[4]), 'tris', len(C[0]), 'verts') if c else ()), flush=True)
        if ao: bake_ao(A); bake_ao(B, opacity=.5); (bake_ao(C, 32, .5) if c else None)
        info['cell'] = max(1.05 * info['H'], 4.06 * np.hypot(*A[0][:, [0, 2]].T).max()); items += [(n + '_0', A, info), (n + '_1', B, info)] + ([(n + '_2', C, info)] if c else [])
    for n in SMALL:
        M, info = small(n); A = M.arrays(); print(n, len(A[4]), 'tris'); 
        if ao: bake_ao(A)
        items.append((n, A, info))
    o = np.empty(len(items), object); o[:] = items; np.savez(f'{WORK}/trees.npz', items=o); write_glb(f'{OUT}/trees.glb', items)


if __name__ == '__main__':
    args = sys.argv[1:] or ['glb', 'impostors']
    while args:
        a = args.pop(0)
        if a == 'glb': build()
        elif a == 'fast': build(False)
        elif a == 'write': write_glb(f'{OUT}/trees.glb', load_items())
        elif a == 'impostors': impostors(spp=int(os.environ.get('SPP', '40')))
        elif a == 'preview': n = args.pop(0); n, _, l = n.partition(':'); preview(n, int(l or 0))
        elif a == 'close': n, _, l = args.pop(0).partition(':'); preview(n, int(l or 2), 1100, 800, cam=(4.2, 1.7, 2.2, 62))
