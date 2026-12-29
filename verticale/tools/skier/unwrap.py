"""UV charts, unwrapping (Blender's solver), packing, and texture-space rasterisation."""
import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components


def face_graph(t):
    e = np.sort(np.stack([t, np.roll(t, -1, 1)], 2).reshape(-1, 2), 1); fi = np.repeat(np.arange(len(t)), 3); o = np.lexsort((e[:, 1], e[:, 0])); e, fi = e[o], fi[o]; m = np.nonzero((e[1:] == e[:-1]).all(1))[0]; return fi[m], fi[m + 1], e[m]


def clean_labels(t, lab, smooth=4, small=40):
    """Majority filter, then dissolves small islands into their largest neighbour."""
    a, b, _ = face_graph(t); n = len(t); lab = lab.copy(); K = lab.max() + 1; A = sparse.csr_matrix((np.ones(2 * len(a)), (np.r_[a, b], np.r_[b, a])), (n, n))
    for _ in range(smooth): H = np.eye(K)[lab] * 1.1 + A @ np.eye(K)[lab]; lab = H.argmax(1)
    for _ in range(12):
        same = lab[a] == lab[b]; nc, c = connected_components(sparse.csr_matrix((np.ones(same.sum()), (a[same], b[same])), (n, n)), directed=False); size = np.bincount(c); big = np.array([size[c[lab == k]].max() if (lab == k).any() else 0 for k in range(K)]); bad = (size[c] < np.maximum(small, 1)) | (size[c] < big[lab]) & (size[c] < .3 * big[lab])
        if not bad.any(): break
        good = np.where(bad, 0, 1)[:, None] * np.eye(K)[lab]; H = A @ good; m = bad & (H.sum(1) > 0); lab[m] = H[m].argmax(1)
    same = lab[a] == lab[b]; return connected_components(sparse.csr_matrix((np.ones(same.sum()), (a[same], b[same])), (n, n)), directed=False)[1]


def density(v, t, uv):
    """Linear texel density of every triangle (uv units per metre) and its area in 3D; negative density = mirrored in its chart."""
    A = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1); d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; B = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; return np.sign(B) * np.sqrt(np.abs(B) / np.maximum(A, 1e-12)), A


def flatten(v, t, chart):
    """Blender's stretch minimising solver, one call for all charts. Returns uv per corner."""
    import bpy, preview as P
    P.reset(); ob = P.mesh('u', v, t); me = ob.data; assert len(me.polygons) == len(t), 'degenerate faces'; me.uv_layers.new(name='uv'); a, b, e = face_graph(t); cut = {tuple(x) for x in e[chart[a] != chart[b]].tolist()}; ev = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ev)
    me.edges.foreach_set('use_seam', np.array([tuple(sorted(q)) in cut for q in ev.reshape(-1, 2).tolist()])); bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', iterations=60, no_flip=True, margin=0); bpy.ops.object.mode_set(mode='OBJECT'); uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get('uv', uv); return uv.reshape(-1, 3, 2)


def unwrap(v, t, chart, res=2048, margin=5, weight=None, rounds=5):
    """v: positions used for flattening (rest shape), chart: face labels. Charts that do not flatten well are cut in two and tried again.
    Returns uv per corner (glTF convention, v down) and metres per uv unit."""
    chart = chart.copy(); cen = v[t].mean(1)
    for k in range(rounds + 1):
        uv = flatten(v, t, chart); r, A = density(v, t, uv); again = False
        for c in np.unique(chart):
            m = np.nonzero(chart == c)[0]; q = r[m]; q = q * np.sign(np.sum(q * A[m]) or 1); med = np.median(q[q > 0]) if (q > 0).any() else 1; bad = A[m][(q < med * .55) | (q > med * 1.9)].sum() / A[m].sum()
            if bad < .04 or len(m) < 12 or k == rounds: continue
            again = True; d = cen[m] - cen[m].mean(0); ax = np.linalg.svd(d - 0, full_matrices=False)[2][0]; s = d @ ax; chart[m[s > np.median(s)]] = chart.max() + 1
        if not again: break
        a, b, _ = face_graph(t); same = chart[a] == chart[b]; chart = connected_components(sparse.csr_matrix((np.ones(same.sum()), (a[same], b[same])), (len(t), len(t))), directed=False)[1]
    # equal texel density: scale every chart by its area ratio, optionally weighted
    A3 = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1); d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; A2 = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]); isl = []
    for c in np.unique(chart):
        m = chart == c; k = np.sqrt(A3[m].sum() / max(A2[m].sum(), 1e-12)) * (weight[m].mean() if weight is not None else 1); q = uv[m] * k; best = None
        for ang in np.linspace(0, np.pi / 2, 31):
            R = np.array([[np.cos(ang), -np.sin(ang)], [np.sin(ang), np.cos(ang)]]); r = q @ R.T; s = np.ptp(r.reshape(-1, 2), axis=0)
            if best is None or s.prod() < best[0]: best = (s.prod(), r)
        r = best[1]; r = r - r.reshape(-1, 2).min(0); isl.append((m, r if np.ptp(r[..., 0]) <= np.ptp(r[..., 1]) else r[..., ::-1] * [-1, 1] + [np.ptp(r[..., 1]), 0]))
    return pack(isl, len(t), res, margin)


def pack(isl, n, res, margin):
    """Raster bin packing on a coarse grid; bisects for the largest common scale."""
    G = 256; mg = margin * G / res; order = sorted(range(len(isl)), key=lambda i: -np.ptp(isl[i][1].reshape(-1, 2), axis=0).max()); area = sum(np.abs(np.cross(np.c_[r[:, 1] - r[:, 0], np.zeros(len(r))], np.c_[r[:, 2] - r[:, 0], np.zeros(len(r))])[:, 2]).sum() / 2 for _, r in isl); lo, hi, best = .3 / np.sqrt(area), 1 / np.sqrt(area), None
    def attempt(k):
        occ = np.zeros((G, G), bool); out = {}
        for i in order:
            r0 = isl[i][1] * k * G; ok = None
            for r in (r0, r0[..., ::-1] * [-1, 1] + [np.ptp(r0[..., 1]), 0]):
                m = coverage(r + mg, mg); h, w = m.shape
                if h > G or w > G: continue
                S = np.fft.irfft2(np.fft.rfft2(occ, (2 * G, 2 * G)) * np.conj(np.fft.rfft2(m, (2 * G, 2 * G))), (2 * G, 2 * G))[:G - h + 1, :G - w + 1]; free = np.argwhere(S < .5)
                if len(free): c = free[np.argmin(free[:, 0] + h + .35 * (free[:, 1] + w))]; s = c[0] + h + .35 * (c[1] + w); ok = min(ok, (s, tuple(c), r, m), key=lambda q: q[0]) if ok else (s, tuple(c), r, m)
            if ok is None: return None
            _, (y, x), r, m = ok; occ[y:y + m.shape[0], x:x + m.shape[1]] |= m; out[i] = (r + mg + [x, y]) / G
        return out
    for _ in range(9):
        k = (lo + hi) / 2; o = attempt(k)
        if o: lo, best = k, o
        else: hi = k
    uv = np.zeros((n, 3, 2))
    for i, r in best.items(): uv[isl[i][0]] = r
    return uv, 1 / lo


def coverage(r, mg):
    from PIL import Image, ImageDraw
    from scipy import ndimage
    w, h = np.ceil(r.reshape(-1, 2).max(0) + mg + .5).astype(int) + 1; im = Image.new('1', (w * 4, h * 4)); d = ImageDraw.Draw(im)
    for q in (r * 4 - .5).reshape(-1, 6).tolist(): d.polygon(q, fill=1, outline=1)
    m = np.asarray(im); k = max(1, int(np.ceil(mg * 4))); m = ndimage.uniform_filter(m.astype(np.float32), 2 * k + 1, mode='constant') > 1e-5; return m.reshape(h, 4, w, 4).any((1, 3))


def rast(q, shape, put, pad=0.):
    x0, y0 = np.maximum(np.floor(q.min(0) - pad), 0).astype(int); x1, y1 = np.minimum(np.ceil(q.max(0) + pad), [shape[1] - 1, shape[0] - 1]).astype(int); d = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[1, 1] - q[0, 1]) * (q[2, 0] - q[0, 0])
    if abs(d) < 1e-12 or x1 < x0 or y1 < y0: return
    Y, X = np.mgrid[y0:y1 + 1, x0:x1 + 1]; px, py = X + .5, Y + .5; u = ((q[1, 0] - px) * (q[2, 1] - py) - (q[1, 1] - py) * (q[2, 0] - px)) / d; v = ((q[2, 0] - px) * (q[0, 1] - py) - (q[2, 1] - py) * (q[0, 0] - px)) / d; w = 1 - u - v
    e = pad * max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[1]), np.linalg.norm(q[0] - q[2])) / abs(d); m = (u >= -e) & (v >= -e) & (w >= -e)
    if m.any(): put(Y[m], X[m], np.stack([u[m], v[m], w[m]], 1))


class Texels:
    """Which triangle covers each texel. tri (h,w) = -1 outside; bary (h,w,3)."""
    def __init__(self, uv, res):
        self.res = res; self.tri = np.full((res, res), -1, np.int32); self.bary = np.zeros((res, res, 3), np.float32)
        for pad in (1.2, 0.):
            for i, q in enumerate(uv * res):
                def put(y, x, b, i=i): self.tri[y, x] = i; self.bary[y, x] = b
                rast(q, self.tri.shape, put, pad)
        self.y, self.x = np.nonzero(self.tri >= 0); self.t = self.tri[self.y, self.x]; self.b = self.bary[self.y, self.x].astype(float)

    def lerp(self, t, a): return np.einsum('nk,nk...->n...', self.b, a[t[self.t]])

    def frame(self, t, v, vn, uv):
        """Tangent frame exactly as three.js derives it from screen derivatives: columns T, B, N per texel."""
        P, U = v[t], uv; e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]; a, b = U[:, 1] - U[:, 0], U[:, 2] - U[:, 0]; det = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]; det = np.where(np.abs(det) < 1e-14, 1e-14, det); Pu = (e1 * b[:, 1:2] - e2 * a[:, 1:2]) / det[:, None]; Pv = (e2 * a[:, 0:1] - e1 * b[:, 0:1]) / det[:, None]
        N = self.lerp(t, vn); N /= np.linalg.norm(N, axis=1, keepdims=True); T, B = np.cross(Pv[self.t], N), np.cross(N, Pu[self.t]); s = np.sign(np.einsum('ij,ij->i', np.cross(Pu, Pv)[self.t], N)); s[s == 0] = 1; k = s / np.sqrt(np.maximum(np.maximum((T * T).sum(1), (B * B).sum(1)), 1e-20)); return T * k[:, None], B * k[:, None], N

    def image(self, val, fill):
        """Scatters per-texel values and floods the gutters (for mip maps)."""
        val = np.asarray(val, np.float32).reshape(len(self.t), -1); im = np.zeros((self.res, self.res, val.shape[1]), np.float32); im[self.y, self.x] = val; from scipy import ndimage
        i = ndimage.distance_transform_edt(self.tri < 0, return_distances=False, return_indices=True); return im[i[0], i[1]] if fill is None else np.where((self.tri < 0)[..., None], fill, im)
