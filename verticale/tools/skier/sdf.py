"""Signed distance modelling for the rigid gear: numpy fields -> surface nets -> decimated low poly."""
import numpy as np
from scipy import ndimage


class Field:
    def __init__(self, lo, hi, h=.0015):
        self.lo, self.h = np.array(lo, np.float32), h; self.n = np.ceil((np.array(hi) - lo) / h).astype(int) + 1
        self.x, self.y, self.z = (a.astype(np.float32) for a in np.meshgrid(*[self.lo[i] + np.arange(self.n[i], dtype=np.float32) * h for i in range(3)], indexing='ij', sparse=True))
        self.d = np.full(self.n, 1., np.float32)

    def local(self, R=None, t=(0, 0, 0)):
        """Coordinates of the grid in a frame with columns R at t."""
        x, y, z = self.x - t[0], self.y - t[1], self.z - t[2]
        if R is None: return x, y, z
        return tuple(R[0][i] * x + R[1][i] * y + R[2][i] * z for i in range(3))

    def sample(self, p, a=None): return ndimage.map_coordinates(self.d if a is None else a, ((p - self.lo) / self.h).T, order=1, mode='nearest')

    def mesh(self, iso=0.):
        """Naive surface nets, quads with outward winding, vertices then pulled onto the surface."""
        d = self.d - iso; s = d < 0; nx, ny, nz = d.shape; c = [s[i:nx - 1 + i, j:ny - 1 + j, k:nz - 1 + k] for i in (0, 1) for j in (0, 1) for k in (0, 1)]; cnt = sum(a.astype(np.int8) for a in c); act = (cnt > 0) & (cnt < 8); idx = np.full(act.shape, -1, np.int64); ii = np.argwhere(act); idx[act] = np.arange(len(ii)); P = np.zeros((len(ii), 3)); W = np.zeros(len(ii))
        for ax in range(3):
            o = [a for a in range(3) if a != ax]
            for u in (0, 1):
                for w in (0, 1):
                    a = ii.copy(); a[:, o[0]] += u; a[:, o[1]] += w; b = a.copy(); b[:, ax] += 1; da, db = d[tuple(a.T)], d[tuple(b.T)]; m = (da < 0) != (db < 0); t = da[m] / (da[m] - db[m]); q = a[m].astype(float); q[:, ax] += t; P[m] += q; W[m] += 1
        P = P / W[:, None]; F = []
        for ax in range(3):
            sl = [slice(1, -1)] * 3; sl[ax] = slice(0, -1); sh = list(sl); sh[ax] = slice(1, None); a, b = s[tuple(sl)], s[tuple(sh)]; m = np.argwhere(a != b); off = np.array([1, 1, 1]); off[ax] = 0; m = m + off; inside = s[tuple(m.T)]; u, w = (ax + 1) % 3, (ax + 2) % 3
            du, dw = np.eye(3, dtype=int)[u], np.eye(3, dtype=int)[w]; q = np.stack([idx[tuple(x.T)] for x in (m - du - dw, m - dw, m, m - du)], 1); F.append(np.where(inside[:, None], q, q[:, ::-1]))
        F = np.concatenate(F); F = F[(F >= 0).all(1)]; g = np.gradient(ndimage.gaussian_filter(d, .6)); v = P
        for _ in range(3):
            e = ndimage.map_coordinates(d, v.T, order=1); n = np.stack([ndimage.map_coordinates(a, v.T, order=1) for a in g], 1); n /= np.maximum((n ** 2).sum(1, keepdims=True), 1e-12); v = v - np.clip(n * e[:, None], -.7, .7)
        return v * self.h + self.lo, F


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def smax(a, b, k): return -smin(-a, -b, k)
def cut(a, b, k=.001): return smax(a, -b, k)
def box(p, s, r=0.):
    q = [np.abs(c) - (k - r) for c, k in zip(p, s)]; return np.sqrt(sum(np.maximum(c, 0) ** 2 for c in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
def ellipsoid(p, r):
    k0 = np.sqrt(sum((c / k) ** 2 for c, k in zip(p, r))); k1 = np.sqrt(sum((c / k ** 2) ** 2 for c, k in zip(p, r))); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
def capsule(p, a, b, r, r2=None):
    ab = np.array(b, float) - a; ap = [c - k for c, k in zip(p, a)]; t = np.clip((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab @ ab), 0, 1); rr = r if r2 is None else r + (r2 - r) * t
    return np.sqrt(sum((c - t * k) ** 2 for c, k in zip(ap, ab))) - rr
def superellipse(u, v, a, b, e=2.5): return ((np.abs(u) / a) ** e + (np.abs(v) / b) ** e) ** (1 / e)


def decimate(v, f, target, planar=False):
    """Quadric collapse through Blender; returns triangles."""
    import bpy, preview as P
    ob = P.mesh('d', v, f, smooth=True); n = sum(len(q) - 2 for q in f) if not isinstance(f, np.ndarray) else len(f) * (f.shape[1] - 2); m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, target / n); m.use_collapse_triangulate = True
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); a = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', a); me.calc_loop_triangles(); t = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', t); bpy.data.objects.remove(ob); return P.from_blender(a.reshape(-1, 3)), t.reshape(-1, 3)
