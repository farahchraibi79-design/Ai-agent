"""Tiny polygon modelling kit for the resort props (numpy only, Blender's BVH for the ambient occlusion bake).

Models are authored in metres, +y up, facing -z, origin on the ground. Every vertex carries what the single "resort"
material needs: position, normal, uv (metres / tile), tint rgb + baked AO, and (layer, roughness, metalness, emission id).
"""
import math
from contextlib import contextmanager
from dataclasses import dataclass, replace
import numpy as np

LAYERS = ['plain', 'planks', 'boards', 'beam', 'stone', 'steel', 'sheet', 'concrete', 'interior', 'shingle', 'rubber', 'fabric', 'snow', 'glass']
#: metres covered by one repeat of each tile
TILE = dict(plain=2.0, planks=2.1, boards=1.8, beam=1.2, stone=2.6, steel=1.6, sheet=2.4, concrete=3.0, interior=1.0, shingle=1.6, rubber=0.8, fabric=0.6, snow=2.5, glass=3.0)
#: emission ids understood by the shader
EMIT = dict(none=0, window=1, lamp=2, red=3, amber=4, screen=5, led=6)


@dataclass(frozen=True)
class Mat:
    layer: str = 'plain'
    color: tuple = (1, 1, 1)
    rough: float = 0.7
    metal: float = 0.0
    emit: str = 'none'
    tint: bool = False      # receives the per-instance colour
    scale: float = 1.0      # uv density multiplier

    def __call__(self, **k):
        return replace(self, **k)


def srgb(h):
    """'#rrggbb' -> linear tuple."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def rot(rx=0, ry=0, rz=0):
    rx, ry, rz = (math.radians(a) for a in (rx, ry, rz))
    X = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Y = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Z = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    return Y @ X @ Z


def frame(d, up=(0, 1, 0)):
    """Orthonormal frame whose third column is d."""
    d = np.asarray(d, float); d = d / (np.linalg.norm(d) + 1e-12); up = np.asarray(up, float)
    if abs(d @ up) > 0.98: up = np.array([1.0, 0, 0]) if abs(d[0]) < 0.9 else np.array([0, 0, 1.0])
    x = np.cross(up, d); x /= np.linalg.norm(x)
    return np.stack([x, np.cross(d, x), d], 1)


class Mesh:
    def __init__(self, name, seed=1):
        self.name, self.rng = name, np.random.default_rng(seed)
        self.pos, self.nor, self.uv, self.tint, self.mat, self.idx, self.n = [], [], [], [], [], [], 0
        self.M = np.eye(4); self.anchors = {}; self.noao = []; self.aogain = 1.0

    # ---- transforms ---------------------------------------------------------------------------------------------
    @contextmanager
    def at(self, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
        old = self.M; T = np.eye(4); T[:3, :3] = rot(rx, ry, rz) @ np.diag(np.broadcast_to(np.asarray(s, float), 3)); T[:3, 3] = x, y, z
        self.M = old @ T
        try: yield self
        finally: self.M = old

    def anchor(self, name, x, y, z, w=0, h=0, ry=0):
        p = self.M @ np.array([x, y, z, 1.0]); f = self.M[:3, :3] @ rot(0, ry, 0) @ np.array([0, 0, -1.0])
        self.anchors.setdefault(name, []).append([round(float(v), 3) for v in (*p[:3], w, h, math.degrees(math.atan2(-f[0], -f[2])))])

    # ---- the one entry point every primitive goes through ---------------------------------------------------------
    def poly(self, P, F, mat, angle=35, uv=None, grain='auto', jitter=True):
        """P (n,3), F list of tri/quad index tuples (ccw), uv None (box projection in metres) or per-corner list per face."""
        P = np.asarray(P, float); fl = [tuple(f) for f in F]; nf = len(fl)
        if not nf: return self
        fn = np.zeros((nf, 3)); area = np.zeros(nf)
        for k, f in enumerate(fl):
            a = P[f[0]]; c = np.zeros(3)
            for i in range(1, len(f) - 1): c += np.cross(P[f[i]] - a, P[f[i + 1]] - a)
            l = np.linalg.norm(c); area[k] = l / 2; fn[k] = c / l if l > 1e-12 else (0, 1, 0)
        adj = {}
        for k, f in enumerate(fl):
            for v in f: adj.setdefault(tuple(np.round(P[v], 5)), []).append(k)
        cos = math.cos(math.radians(angle)); ext = P.max(0) - P.min(0)
        scale = mat.scale / TILE[mat.layer]; off = self.rng.random(2) * 7 if (jitter and uv is None) else np.zeros(2)
        R = self.M[:3, :3]; Ni = np.linalg.inv(R).T; flip = np.linalg.det(R) < 0
        seen = {}
        for k, f in enumerate(fl):
            n0 = fn[k]; corner = []
            ax = int(np.argmax(np.abs(n0))); b, c = [i for i in range(3) if i != ax]
            if uv is None:
                if grain == 'auto': g = b if ext[b] >= ext[c] else c
                else: g = 'xyz'.index(grain)
                if g == ax: g = b if ext[b] >= ext[c] else c
                o = c if g == b else b
            for j, v in enumerate(f):
                nb = adj[tuple(np.round(P[v], 5))]; n = np.zeros(3)
                for q in nb:
                    if fn[q] @ n0 >= cos: n += fn[q] * (area[q] + 1e-9)
                n /= np.linalg.norm(n) + 1e-12
                t = np.array([P[v][g], P[v][o]]) * scale + off if uv is None else np.asarray(uv[k][j], float)
                key = (tuple(np.round(P[v], 5)), tuple(np.round(n, 3)), tuple(np.round(t, 5)))
                i = seen.get(key)
                if i is None:
                    i = seen[key] = self.n; self.n += 1
                    self.pos.append(self.M[:3, :3] @ P[v] + self.M[:3, 3]); m = Ni @ n; self.nor.append(m / np.linalg.norm(m)); self.uv.append(t)
                    self.tint.append(mat.color); self.mat.append((LAYERS.index(mat.layer) + (64 if mat.tint else 0), mat.rough, mat.metal, EMIT[mat.emit])); self.noao.append(mat.emit in ('lamp', 'red', 'amber', 'led'))
                corner.append(i)
            for i in range(1, len(corner) - 1):
                self.idx.append((corner[0], corner[i + 1], corner[i]) if flip else (corner[0], corner[i], corner[i + 1]))
        return self

    # ---- primitives -------------------------------------------------------------------------------------------------
    def box(self, x, y, z, w, h, d, mat, bevel=0.0, grain='auto', skip='', rx=0, ry=0, rz=0, div=0):
        """Centre x,z and BOTTOM y. skip: faces to leave out, among '+x-x+y-y+z-z'."""
        with self.at(x, y + h / 2, z, rx, ry, rz):
            X, Y, Z = w / 2, h / 2, d / 2; b = min(bevel, X * .9, Y * .9, Z * .9)
            P, F = [], []
            for ax in range(3):
                for s in (1, -1):
                    name = ('+' if s > 0 else '-') + 'xyz'[ax]
                    if name in skip: continue
                    u, v = (ax + 1) % 3, (ax + 2) % 3; H = [X, Y, Z]
                    nu = max(1, round(2 * H[u] / div)) if div else 1; nv = max(1, round(2 * H[v] / div)) if div else 1
                    base = len(P)
                    for j in range(nv + 1):
                        for i in range(nu + 1):
                            p = [0, 0, 0]; p[ax] = s * H[ax]; p[u] = (-1 + 2 * i / nu) * (H[u] - b); p[v] = (-1 + 2 * j / nv) * (H[v] - b); P.append(p)
                    for j in range(nv):
                        for i in range(nu):
                            q = [base + j * (nu + 1) + i, base + j * (nu + 1) + i + 1, base + (j + 1) * (nu + 1) + i + 1, base + (j + 1) * (nu + 1) + i]
                            F.append(q if s > 0 else q[::-1])
            if b > 0 and not skip and not div:
                P = np.array(P); idx = {}
                for i, p in enumerate(P):
                    ax = int(np.argmax([abs(abs(p[0]) - X) < 1e-9, abs(abs(p[1]) - Y) < 1e-9, abs(abs(p[2]) - Z) < 1e-9])); idx[(ax, *(p > 0))] = i
                for a in range(3):                                      # 12 edges
                    u, v = (a + 1) % 3, (a + 2) % 3
                    for su in (0, 1):
                        for sv in (0, 1):
                            def k(ax, e): s = [0, 0, 0]; s[a] = e; s[u] = su; s[v] = sv; return idx[(ax, *map(bool, s))]
                            q = [k(u, 0), k(u, 1), k(v, 1), k(v, 0)]; c = np.cross(P[q[1]] - P[q[0]], P[q[2]] - P[q[0]]); out = P[q].mean(0); F.append(q if c @ out > 0 else q[::-1])
                for s in np.ndindex(2, 2, 2):                              # 8 corners
                    q = [idx[(ax, *map(bool, s))] for ax in range(3)]; c = np.cross(P[q[1]] - P[q[0]], P[q[2]] - P[q[0]]); F.append(q if c @ P[q].mean(0) > 0 else q[::-1])
                self.poly(P, F, mat, angle=60, grain=grain)
            else: self.poly(P, F, mat, angle=5, grain=grain)
        return self

    def tube(self, path, r, mat, seg=8, caps=True, closed=False, up=(0, 1, 0), sx=1.0, angle=60):
        """Sweep of a circle (radius scalar or per point) along a polyline; sx flattens one axis."""
        path = [np.asarray(p, float) for p in path]; n = len(path); rr = np.broadcast_to(np.asarray(r, float), n)
        P, F, UV = [], [], []; L = 0; scale = mat.scale / TILE[mat.layer]; prev = None
        for i, p in enumerate(path):
            a = path[(i - 1) % n] if (i or closed) else p; b = path[(i + 1) % n] if (i < n - 1 or closed) else p
            fr = frame(b - a, up); L += np.linalg.norm(p - path[i - 1]) if i else 0
            for k in range(seg):
                t = 2 * math.pi * k / seg; P.append(p + fr[:, 0] * math.cos(t) * rr[i] * sx + fr[:, 1] * math.sin(t) * rr[i])
            UV.append(L * scale)
        peri = 2 * math.pi * float(rr.max()) * scale; uv = []
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            for k in range(seg):
                q = (k + 1) % seg; F.append((i * seg + k, i * seg + q, j * seg + q, j * seg + k)); a, b = peri * k / seg, peri * (k + 1) / seg; uv.append([(UV[i], a), (UV[i], b), (UV[j], b), (UV[j], a)])
        self.poly(P, F, mat, angle=angle, uv=uv)
        if caps and not closed:
            self.poly(P[:seg], [tuple(range(seg - 1, -1, -1))], mat); self.poly(P[-seg:], [tuple(range(seg))], mat)
        return self

    def cyl(self, a, b, r, mat, seg=12, r2=None, caps=True):
        return self.tube([a, b], [r, r if r2 is None else r2], mat, seg, caps)

    def loft(self, rings, mat, angle=40, caps=(True, True), closed=True, uv=None):
        """Skin a list of equally sized rings of points (ccw seen from the end)."""
        n = len(rings[0]); P = np.concatenate([np.asarray(r, float) for r in rings]); F = []
        for i in range(len(rings) - 1):
            for k in range(n if closed else n - 1): q = (k + 1) % n; F.append((i * n + k, i * n + q, (i + 1) * n + q, (i + 1) * n + k))
        self.poly(P, F, mat, angle=angle)
        if caps[0]: self.poly(rings[0], [tuple(range(n - 1, -1, -1))], mat)
        if caps[1]: self.poly(rings[-1], [tuple(range(n))], mat)
        return self

    def lathe(self, prof, mat, seg=16, angle=40):
        """Profile [(r, y)...] bottom to top, around y."""
        rings = [[(r * math.sin(2 * math.pi * k / seg), y, r * math.cos(2 * math.pi * k / seg)) for k in range(seg)] for r, y in prof]
        return self.loft(rings, mat, angle, (prof[0][0] > 1e-4, prof[-1][0] > 1e-4))

    def extrude(self, pts, d, mat, z=0, grain='auto', angle=25):
        """Prism: polygon [(x,y)...] ccw seen from +z, extruded from z-d/2 to z+d/2."""
        n = len(pts); P = [(x, y, z - d / 2) for x, y in pts] + [(x, y, z + d / 2) for x, y in pts]
        F = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
        return self.poly(P, F, mat, angle=angle, grain=grain)

    def quad(self, pts, mat, uv=None, two=False, grain='auto'):
        F = [(0, 1, 2, 3)]; U = [uv] if uv else None
        self.poly(pts, F, mat, uv=U, grain=grain)
        if two: self.poly(pts, [(3, 2, 1, 0)], mat, uv=[uv[::-1]] if uv else None, grain=grain)
        return self

    def grid(self, fn, nu, nv, mat, angle=80, uv=True):
        """Parametric surface fn(u, v) -> xyz, u,v in 0..1; uv in metres from the parameter lengths."""
        P = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
        F = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
        return self.poly(P, F, mat, angle=angle)

    def pillow(self, w, d, T, mat, nx=10, nz=8, r=0.35, noise=0.06, lip=0.08, seed=0, sag=0.0):
        """Snow load lying on the rectangle w x d (local y up): rounded, uneven, slightly overhanging edges."""
        rg = np.random.default_rng(seed + 11); ph = rg.random((6, 3)) * 6.28; k = rg.uniform(.5, 2.4, (6, 2))
        def edge(n, L):                                       # denser samples near the borders
            t = np.linspace(-1, 1, n + 1); return np.sign(t) * (1 - (1 - abs(t)) ** 1.7) * L / 2
        xs, zs = edge(nx, w), edge(nz, d); P = []
        nz_ = lambda x, z: sum(math.sin(k[i, 0] * x + ph[i, 0]) * math.cos(k[i, 1] * z + ph[i, 1]) for i in range(6)) / 6
        for z in zs:
            for x in xs:
                ex, ez = w / 2 - abs(x), d / 2 - abs(z); q = min(1, ex / r), min(1, ez / r)
                e = math.sqrt(max(0, 1 - (1 - q[0]) ** 2)) * math.sqrt(max(0, 1 - (1 - q[1]) ** 2)); o = nz_(x, z)
                bx = 1 + (lip + .05 * o) * 2 / w * (1 - q[0]) ** .5 if q[0] < 1 else 1; bz = 1 + (lip + .05 * o) * 2 / d * (1 - q[1]) ** .5 if q[1] < 1 else 1
                P.append((x * bx, T * e * (1 + noise / T * 2 * o) - (0.04 if e == 0 else 0) - sag * (1 - e) * .1, z * bz))
        F = [(j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1, j * (nx + 1) + i + 1) for j in range(nz) for i in range(nx)]
        return self.poly(P, F, mat, angle=80)

    # ---- output -----------------------------------------------------------------------------------------------------
    @property
    def tris(self): return len(self.idx)

    def bake(self, rays=40, dist=4.0, ground=0.0, two_sided=()):
        """Cosine-weighted ambient occlusion per vertex. The snowy ground bounces light, so it occludes only a little."""
        from mathutils.bvhtree import BVHTree
        from mathutils import Vector
        P = np.array(self.pos); N = np.array(self.nor); I = [tuple(int(i) for i in t) for t in self.idx]
        t = BVHTree.FromPolygons([tuple(p) for p in P], I); rg = np.random.default_rng(3); u, v = rg.random(rays), rg.random(rays)
        loc = np.stack([np.sqrt(u) * np.cos(6.2832 * v), np.sqrt(u) * np.sin(6.2832 * v), np.sqrt(1 - u)], 1); ao = np.ones(len(P))
        for i in range(len(P)):
            if self.noao[i]: continue
            n = N[i]; D = loc @ frame(n).T; o = P[i] + n * 0.012; h = 0.0; vo = Vector(o)
            for d in D:
                g = (o[1] - ground) / -d[1] if (ground is not None and d[1] < -1e-3 and o[1] > ground) else 1e9
                hit = t.ray_cast(vo, Vector(d), min(dist, g))
                if hit[0] is not None: h += 1 - (hit[3] / dist) ** .7 * .9 if hit[3] < dist else 0
                elif g < dist: h += 0.25 * (1 - g / dist)
            ao[i] = max(0.05, 1 - h / rays * self.aogain)
        self.ao = ao; return self

    def arrays(self):
        ao = getattr(self, 'ao', np.ones(self.n))
        return dict(pos=np.array(self.pos, 'f4'), nor=np.array(self.nor, 'f4'), uv=np.array(self.uv, 'f4'), tint=np.c_[np.array(self.tint, 'f4'), ao.astype('f4')], mat=np.array(self.mat, 'f4'), idx=np.array(self.idx, 'u4'), **({'pose': np.array(self.B, 'f4')} if getattr(self, 'B', None) else {}))
