"""Sprite atlas of the avalanche powder: three cauliflower billows and one wisp, 2x2 tiles.
R, G = surface normal x, y (0.5 = 0); B = height towards the viewer (0 at the outline), from which the shader gets both opacity and crevice shading.
usage: python tools/modes/bake_billows.py www/assets/modes/billows.webp"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

T, S = 512, 2          # tile size, supersampling
N = T * S
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
X, Y = (xx + 0.5) / N * 2 - 1, 1 - (yy + 0.5) / N * 2

def stamp(H, c, r):
    x0, x1 = int((c[0] - r + 1) / 2 * N), int((c[0] + r + 1) / 2 * N) + 2
    y0, y1 = int((1 - c[1] - r) / 2 * N), int((1 - c[1] + r) / 2 * N) + 2
    x0, y0 = max(0, x0), max(0, y0)
    sx, sy = X[y0:y1, x0:x1], Y[y0:y1, x0:x1]
    d = r * r - (sx - c[0]) ** 2 - (sy - c[1]) ** 2
    H[y0:y1, x0:x1] = np.maximum(H[y0:y1, x0:x1], np.where(d > 0, c[2] + np.sqrt(np.maximum(d, 0)), -1))

def fibonacci(n, rng):
    i = np.arange(n) + rng.random(); z = 1 - 2 * i / n; a = i * 2.39996 + rng.random() * 6.28; r = np.sqrt(np.maximum(0, 1 - z * z))
    return np.stack([r * np.cos(a), r * np.sin(a), z], 1) + rng.normal(size=(n, 3)) * 0.12

def billow(rng, stretch):
    levels, H = [[(np.zeros(3), 0.55)]], np.full((N, N), -1, np.float32)
    # each generation buds on the surface of the previous one, like convection cells; the seed sphere itself is never drawn
    for n, lo, hi, out in ((26, 0.38, 0.60, 0.74), (16, 0.34, 0.55, 0.84), (11, 0.32, 0.52, 0.92), (7, 0.32, 0.5, 0.95)):
        nxt = []
        for c, r in levels[-1]:
            for v in fibonacci(n, rng):
                v = v / np.linalg.norm(v)
                if v[2] < -0.3: continue
                rr = r * rng.uniform(lo, hi); p = c + v * r * out * (np.array([*stretch, 1]) if len(levels) == 1 else 1)
                if np.hypot(p[0], p[1]) + rr < 0.95: nxt.append((p, rr))
        levels.append(nxt)
    fields = []
    for lv in levels[1:]:
        G = fields[-1].copy() if fields else H.copy()
        for c, r in lv: stamp(G, c, r)
        fields.append(G)
    # melt the smallest cells into the larger ones: crisp folds, no beads
    f = [np.maximum(g, 0) for g in fields]
    return 0.22 * gaussian_filter(f[0], 6) + 0.24 * gaussian_filter(f[1], 4) + 0.30 * gaussian_filter(f[2], 2.4) + 0.24 * gaussian_filter(f[3], 1.8)

def fbm(rng, n=N, octaves=7, base=3):
    out, amp = np.zeros((n, n), np.float32), 1.0
    for o in range(octaves):
        k = base * 2 ** o
        if k > n // 2: break
        g = rng.random((k + 3, k + 3)).astype(np.float32)
        out += amp * zoom(g, n / k, order=3, grid_mode=False)[:n, :n]; amp *= 0.55
    return (out - out.min()) / (out.max() - out.min())

def wisp(rng):
    a, b = fbm(rng, octaves=5, base=3), fbm(rng, octaves=4, base=6)
    ang = np.arctan2(Y, X); r = np.hypot(X, Y) * (1 + 0.16 * np.sin(ang * 3 + 1) + 0.10 * np.sin(ang * 5 + 4))
    body = np.clip(1 - r, 0, 1); body = body * body * (3 - 2 * body)
    return gaussian_filter(np.clip(body * (0.30 + 1.0 * a) - 0.20 * b * (1 - body), 0, 1) * 0.8, 3)

def pack(h, strength):
    hs = gaussian_filter(h, 1.2); gy, gx = np.gradient(hs * N / 2)
    broad = gaussian_filter(h, 14); by, bx = np.gradient(broad * N / 2)
    nx, ny = -(gx * 0.55 + bx * 0.6) * strength, (gy * 0.55 + by * 0.6) * strength
    l = np.sqrt(nx * nx + ny * ny + 1); nx, ny = nx / l, ny / l
    a = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, np.clip(h / 1.05, 0, 1)], -1)
    return a.reshape(T, S, T, S, 3).mean((1, 3))

rng = np.random.default_rng(11)
tiles = [pack(billow(rng, k), 0.9) for k in ((1.05, 0.95), (0.9, 1.06), (1.1, 0.8))] + [pack(wisp(rng), 1.1)]
atlas = np.concatenate([np.concatenate(tiles[:2], 1), np.concatenate(tiles[2:], 1)], 0)
Image.fromarray((atlas * 255 + 0.5).astype(np.uint8)).save(sys.argv[1], quality=86, method=6)
print(sys.argv[1], atlas.shape)
