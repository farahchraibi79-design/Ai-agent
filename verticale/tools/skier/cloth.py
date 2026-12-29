"""Python side of cloth.c (compiled on first use into the build folder)."""
import ctypes, os, subprocess
import numpy as np
from topo import edges_of, normals, tris

HERE = os.path.dirname(os.path.abspath(__file__)); BUILD = os.environ.get('SKIER_BUILD', '/tmp/claude-0/s/987117857442/scratchpad/skier/build'); _lib = None
D = np.ctypeslib.ndpointer(np.float64, flags='C'); I = np.ctypeslib.ndpointer(np.int32, flags='C'); i32 = ctypes.c_int


def lib():
    global _lib
    if _lib: return _lib
    os.makedirs(BUILD, exist_ok=True); so, src = f'{BUILD}/cloth.so', f'{HERE}/cloth.c'
    if not os.path.exists(so) or os.path.getmtime(so) < os.path.getmtime(src): subprocess.run(['cc', '-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', src, '-o', so, '-lm'], check=True)
    _lib = ctypes.CDLL(so); _lib.cloth.argtypes = [D, D, D, D, i32, I, D, D, i32, I, i32, D, I, i32, D, D, i32, I, i32, D, D, i32, D]; _lib.cloth.restype = None
    _lib.locate.argtypes = [D, i32, D, D, i32, I, i32, ctypes.c_double, I, D, D, D, D]; _lib.locate.restype = None; return _lib


def f64(a): return np.ascontiguousarray(a, np.float64)
def i32a(a): return np.ascontiguousarray(a, np.int32)


def locate(p, v, t, reach=.05, vn=None):
    """Closest triangle, barycentrics, point, interpolated normal, signed distance."""
    vn = normals(v, t) if vn is None else vn; n = len(p); r = np.empty(n, np.int32), np.zeros((n, 3)), np.empty((n, 3)), np.empty((n, 3)), np.empty(n); lib().locate(f64(p), n, f64(v), f64(vn), len(v), i32a(t), len(t), reach, *r); return r
def nearest(p, v, t, reach=.05, vn=None): return locate(p, v, t, reach, vn)[2:]


def constraints(f, pat, stretch, shear):
    e = np.unique(np.sort(edges_of(f), 1), axis=0); diag = np.concatenate([f[:, [0, 2]], f[:, [1, 3]]]); L = lambda p: np.linalg.norm(pat[p[:, 0]] - pat[p[:, 1]], axis=1)
    E = np.concatenate([e, diag]); C = np.concatenate([np.full(len(e), stretch), np.full(len(diag), shear)]); o = np.random.default_rng(1).permutation(len(E)); return E[o], L(E)[o], C[o]


def bends(f, n):
    """Triples (a, centre, b) along the grid lines through every regular vertex."""
    nb = [set() for _ in range(n)]; op = {}
    for q in f:
        for k in range(4): a, c, b = q[k - 1], q[k], q[(k + 1) % 4]; nb[c].update((a, b)); op.setdefault(c, []).append((a, b))
    out = []
    for c, l in op.items():
        for a in nb[c]:
            near = {x for p in l if a in p for x in p}; o = [x for x in nb[c] if x not in near]
            if len(o) == 1 and a < o[0]: out.append((a, c, o[0]))
    out = np.array(out); return out[np.random.default_rng(3).permutation(len(out))]


def simulate(start, pat, f, collider, pin, seconds=1.2, fps=30, substeps=30, gravity=(0, -9.8, 0), wind=(0, 0, 0), wind_k=0., density=.25, damping=1.5, stretch=1e-6, shear=2e-4, bend=1.0, offset=.003, friction=.4, self_radius=.006, pin_compliance=1e-3, noise=.0015, scale=None):
    """collider: (vertices, triangles). pin: 0 free, 1 fixed, between: spring towards the start position. Compliances in m/N."""
    lib(); n = len(start); E, R, C = constraints(f, pat, stretch, shear); R = R if scale is None else R * scale[E].mean(1); T = bends(f, n); a = np.linalg.norm(np.cross(pat[f[:, 2]] - pat[f[:, 0]], pat[f[:, 3]] - pat[f[:, 1]]), axis=1) / 2; m = np.zeros(n)
    for k in range(4): np.add.at(m, f[:, k], a / 4 * density)
    im = np.where(pin >= 1, 0, 1 / np.maximum(m, 1e-7)); bv, bt = collider; bn = normals(bv, bt); x = f64(start + np.random.default_rng(2).normal(0, noise, start.shape) * (pin < 1)[:, None]); vel = np.zeros((n, 3))
    p = f64([1 / fps, substeps, *gravity, damping, offset, friction, self_radius, pin_compliance, *wind, wind_k]); _lib.cloth(x, f64(start), f64(im), f64(np.where(pin >= 1, 0, pin)), n, i32a(E), f64(R), f64(C), len(E), i32a(T), len(T), f64(np.broadcast_to(bend, n)[T[:, 1]]), i32a(f), len(f), f64(bv), f64(bn), len(bv), i32a(bt), len(bt), f64(pat), p, int(seconds * fps), vel)
    return x, np.linalg.norm(vel, axis=1).mean()


def occlusion(p, n, v, t, far=.12, rays=96, eps=.0012):
    r = np.random.default_rng(7); u = (np.arange(rays) + .5) / rays; a = np.pi * (1 + 5 ** .5) * np.arange(rays); s = np.sqrt(u); d = np.stack([s * np.cos(a), s * np.sin(a), np.sqrt(1 - u)], 1); d = d[r.permutation(rays)]; o = np.empty(len(p)); L = lib(); L.occlusion.argtypes = [D, D, i32, D, D, i32, I, i32, D, i32, ctypes.c_double, ctypes.c_double, D]; L.occlusion.restype = None
    L.occlusion(f64(p), f64(n), len(p), f64(v), f64(normals(v, t)), len(v), i32a(t), len(t), f64(d), rays, far, eps, o); return o
