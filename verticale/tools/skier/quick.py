"""Fast software previews (sun with shadow map, sky light, screen-space occlusion). Game frame."""
import ctypes, os, subprocess
import numpy as np
from scipy import ndimage
from topo import normals, tris

HERE = os.path.dirname(os.path.abspath(__file__)); BUILD = os.environ.get('SKIER_BUILD', '/tmp/claude-0/s/987117857442/scratchpad/skier/build'); _l = None


def lib():
    global _l
    if _l is None:
        so, src = f'{BUILD}/raster.so', f'{HERE}/raster.c'
        if not os.path.exists(so) or os.path.getmtime(so) < os.path.getmtime(src): subprocess.run(['cc', '-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', src, '-o', so, '-lm'], check=True)
        _l = ctypes.CDLL(so); P = ctypes.c_void_p; _l.raster.argtypes = [P, P, P, P, ctypes.c_int, ctypes.c_int, ctypes.c_int, P, P, P]
    return _l


class Scene:
    def __init__(self, sun=(-.55, .62, .55), ground=True):
        self.m = []; self.sun = np.array(sun) / np.linalg.norm(sun)
        if ground: g = np.arange(-6, 6.1, .5); X, Z = np.meshgrid(g, g, indexing='ij'); k = np.arange(X.size).reshape(X.shape); self.add(np.stack([X.ravel(), 0 * X.ravel(), Z.ravel()], 1), np.stack([k[:-1, :-1], k[:-1, 1:], k[1:, 1:], k[1:, :-1]], 2).reshape(-1, 4), (.86, .89, .94))
    def add(self, v, f, color=(.5, .5, .5), n=None, gloss=.2):
        """color: one colour or one per vertex (linear)."""
        v = np.asarray(v, float); f = np.asarray(f); t = tris(f) if f.shape[1] == 4 else f; n = normals(v, t) if n is None else n; self.m.append((v, t.astype(np.int32), n, np.broadcast_to(np.asarray(color, float), v.shape).copy(), gloss)); return self

    def shot(self, eye, at, fov=30, w=480, h=640, ss=2, path=None):
        W, H = w * ss, h * ss; V = np.concatenate([m[0] for m in self.m]); N = np.concatenate([m[2] for m in self.m]); C = np.concatenate([m[3] for m in self.m]); o = np.cumsum([0] + [len(m[0]) for m in self.m]); T = np.concatenate([m[1] + k for m, k in zip(self.m, o)]).astype(np.int32)
        eye, at = np.array(eye, float), np.array(at, float); f = at - eye; f /= np.linalg.norm(f); r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r); u = np.cross(r, f); k = H / 2 / np.tan(np.radians(fov / 2)); d = V - eye; z = d @ f; P = np.stack([W / 2 + d @ r / np.maximum(z, 1e-3) * k, H / 2 - d @ u / np.maximum(z, 1e-3) * k, np.where(z > .05, 1 / np.maximum(z, 1e-3), 0)], 1)
        zb, nb, cb = np.zeros((H, W), np.float32), np.zeros((H, W, 3), np.float32), np.zeros((H, W, 3), np.float32); go = lambda p, w_, h_, a, b, c: lib().raster(p.ctypes.data, N.ctypes.data, C.ctypes.data, T.ctypes.data, len(T), w_, h_, a.ctypes.data, b.ctypes.data if b is not None else None, c.ctypes.data if c is not None else None)
        P = np.ascontiguousarray(P); N = np.ascontiguousarray(N); C = np.ascontiguousarray(C); go(P, W, H, zb, nb, cb)
        # sun shadow map
        s = self.sun; a = np.cross(s, [0, 0, 1.]); a /= np.linalg.norm(a); b = np.cross(s, a); S = 2048; sc = S / 3.4; c0 = at; Q = np.ascontiguousarray(np.stack([S / 2 + (V - c0) @ a * sc, S / 2 + (V - c0) @ b * sc, 20 + (V - c0) @ s], 1)); Q[:, 2] = np.maximum(Q[:, 2], .01); sm = np.zeros((S, S), np.float32); go(Q, S, S, sm, None, None)
        m = zb > 0; yy, xx = np.nonzero(m); zz = 1 / zb[m]; p = eye + zz[:, None] * (f + ((xx + .5 - W / 2) / k)[:, None] * r - ((yy + .5 - H / 2) / k)[:, None] * u); n = nb[m]; n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); q = p + n * .004; sx, sy, sd = S / 2 + (q - c0) @ a * sc, S / 2 + (q - c0) @ b * sc, 20 + (q - c0) @ s
        lit = np.zeros(len(p)); 
        for dx, dy in ((-.7, -.7), (.7, -.7), (-.7, .7), (.7, .7)): lit += ndimage.map_coordinates(sm, [sy + dy, sx + dx], order=0, mode='constant') < sd + .004
        lit /= 4; ndl = np.clip(n @ s, 0, 1); v = -(p - eye); v /= np.linalg.norm(v, axis=1, keepdims=True); hv = v + s; hv /= np.linalg.norm(hv, axis=1, keepdims=True)
        ao = np.ones((H, W)); zi = np.where(m, 1 / np.maximum(zb, 1e-6), 99)
        for rad in (.012, .03, .07):   # cheap occlusion: compare depth with its blurred neighbourhood
            sg = rad * k / np.median(zz); bl = ndimage.gaussian_filter(np.minimum(zi, 30), sg); ao -= .33 * np.clip((zi - bl) / rad * .8, 0, 1) * m
        up = n[:, 1] * .5 + .5; amb = (np.array([.42, .55, .80]) * up[:, None] + np.array([.55, .60, .70]) * (1 - up[:, None])) * ao[m][:, None] * .75; fres = .04 + .3 * (1 - np.clip((n * v).sum(1), 0, 1)) ** 4
        col = cb[m] * (amb + np.array([2.4, 2.2, 1.95]) * (ndl * lit)[:, None]) + (.12 * np.clip((n * hv).sum(1), 0, 1) ** 40 * lit * (ndl > 0) + fres * .10)[:, None]; img = np.zeros((H, W, 3)) + [.30, .45, .75]; img[m] = col; img = img * .75; img = np.clip((img * (2.51 * img + .03)) / (img * (2.43 * img + .59) + .14), 0, 1) ** (1 / 2.2)
        img = img.reshape(h, ss, w, ss, 3).mean((1, 3))
        if path:
            from PIL import Image
            Image.fromarray((img * 255).astype(np.uint8)).save(path)
        return img


def sheet(imgs, path, cols=None):
    from PIL import Image
    cols = cols or len(imgs); rows = [np.concatenate(imgs[i:i + cols] + [np.zeros_like(imgs[0])] * (cols - len(imgs[i:i + cols])), 1) for i in range(0, len(imgs), cols)]; Image.fromarray((np.concatenate(rows) * 255).astype(np.uint8)).save(path)
