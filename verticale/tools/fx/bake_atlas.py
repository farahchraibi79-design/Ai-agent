"""Bakes the snow particle atlas (www/assets/fx/snow_a.webp, snow_b.webp).

Every tile is a small participating-media render: a 3D density field is ray marched for the light that reaches the eye when
it comes from the right, left, top, bottom and back (a "six-way" light map, front is derived in the shader) and for a
DISSOLVE map: how much snow lies along the ray, spread over the whole range 0..1 by rank. The shader draws what is above a
threshold that rises with age, so a puff tears into shreds and never fades as a disc: no tile has a round or even outline.
Snow barely absorbs, so in-scattering uses two attenuation lobes. Channels (RGB, no alpha so that no decoder ever
premultiplies them):  a = right, left, top   b = bottom, back, dissolve.
Tiles 4x4, row-major from the top-left:
  0-3 powder bursts   4-7 torn veils (fibres along +v)   8-11 grain sprays (streaks along +v)   12-13 clods   14 vapour   15 drift streak
Usage: python tools/fx/bake_atlas.py [preview.png]          (numpy, scipy, Pillow)
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

OUT = os.environ.get('OUT') or os.path.join(os.path.dirname(__file__), '../../www/assets/fx')
T = 256           # tile size in the atlas
N = 176           # voxels per side
AX = np.linspace(-1, 1, N, dtype=np.float32)
Z, Y, X = np.meshgrid(AX, AX, AX, indexing='ij')   # Y grows downwards in the image


def spectral(seed, beta, lo=1.0, aniso=(1, 1, 1), n=N):
    """Gaussian random field with a power-law spectrum, unit variance, periodic."""
    r = np.random.default_rng(seed)
    f = np.fft.rfftn(r.standard_normal((n, n, n)).astype(np.float32))
    kz, ky, kx = np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, np.fft.rfftfreq(n) * n
    k = np.sqrt((kz[:, None, None] * aniso[0]) ** 2 + (ky[None, :, None] * aniso[1]) ** 2 + (kx[None, None, :] * aniso[2]) ** 2)
    f *= np.maximum(k, lo) ** (-beta / 2) * (k > 0)
    g = np.fft.irfftn(f, s=(n, n, n), axes=(0, 1, 2)).astype(np.float32)
    return g / g.std()


def warp(v, seed, amt, lo=1.5):
    d = [spectral(seed + i, 4.6, lo) * amt * N / 2 for i in range(3)]
    g = np.indices(v.shape, dtype=np.float32)
    return ndi.map_coordinates(v, [g[i] + d[i] for i in range(3)], order=1, mode='nearest')


def cumulative(rho, axis, reverse):
    a = np.flip(rho, axis) if reverse else rho
    c = np.cumsum(a, axis) - a * 0.5
    return np.flip(c, axis) if reverse else c


def dissolve(tau, floor, gamma=1.0):
    """Optical depth -> its rank among the visible pixels (0..1), so that a threshold rising evenly removes the area evenly."""
    m = tau > floor; v = np.sort(tau[m]); r = np.interp(tau, v, np.linspace(0.02, 1, v.size)); d = np.where(m, r, 0.02 * np.clip(tau / floor, 0, 1))
    body = 1 - np.exp(-tau / (np.percentile(tau[m], 70) + 1e-6) * 1.2)         # keep some of the true thickness: the core goes last
    return np.clip(0.6 * d ** gamma + 0.4 * body * np.clip(tau / floor, 0, 1), 0, 1)


def render(rho, sigma, floor=0.06, gamma=1.0):
    """rho 0..~1. Returns the 6 channels (N x N): right, left, top, bottom, back, dissolve."""
    dz = 2 / N
    view = np.exp(-sigma * dz * cumulative(rho, 0, False))
    w = view * (1 - np.exp(-sigma * dz * rho))
    a = w.sum(0)
    out = []
    for axis, rev in ((2, True), (2, False), (1, False), (1, True), (0, True)):
        t = sigma * dz * cumulative(rho, axis, rev)
        lit = 0.62 * np.exp(-0.9 * t) + 0.38 * np.exp(-0.16 * t)      # single + multiple scattering
        s = (w * lit).sum(0) / np.maximum(a, 1e-4)
        k = ndi.gaussian_filter(a, 3) + 1e-3                           # fill the empty border with a smooth average
        s = np.where(a > 0.02, s, ndi.gaussian_filter(s * a, 3) / k)
        out.append(np.clip(s, 0, 1))
    out.append(dissolve(sigma * dz * rho.sum(0), floor, gamma))
    return out


def box(r0=0.80, r1=0.97):
    """Only keeps the snow away from the border of the tile; the shapes themselves end well before."""
    r = np.maximum(np.maximum(np.abs(X), np.abs(Y)), np.abs(Z)); t = np.clip((r1 - r) / (r1 - r0), 0, 1)
    return t * t * (3 - 2 * t)


def balls(centres, radii, soft=0.35):
    """Union of balls, one inside to zero at their skin."""
    f = np.zeros_like(X)
    for c, s in zip(centres, radii):
        lo = [int(max(0, (c[k] - s + 1) / 2 * (N - 1))) for k in range(3)]; hi = [int(min(N, (c[k] + s + 1) / 2 * (N - 1) + 2)) for k in range(3)]
        if any(h <= l for l, h in zip(lo, hi)): continue
        q = tuple(slice(l, h) for l, h in zip(lo[::-1], hi[::-1]))        # arrays are z, y, x
        d = 1 - np.sqrt((X[q] - c[0]) ** 2 + (Y[q] - c[1]) ** 2 + (Z[q] - c[2]) ** 2) / s
        f[q] = np.maximum(f[q], np.clip(d / soft, 0, 1))
    return f


def burst(seed, lean):
    """Powder thrown into the air: lobes on lobes on lobes along a crooked spine, denser at the root (+y), frayed and torn at the top."""
    r = np.random.default_rng(seed); n0 = 7; t = np.linspace(-1, 1, n0)
    spine = np.stack([0.30 * lean * t + r.normal(0, 0.15, n0), 0.42 * t + r.normal(0, 0.07, n0), r.normal(0, 0.12, n0)], 1); r0 = r.uniform(0.17, 0.30, n0) * (1 + 0.25 * t)
    c, s = [spine], [r0]
    for count, lo, hi in ((90, 0.30, 0.55), (900, 0.28, 0.5)):
        pc, ps = c[-1], s[-1]; i = r.integers(0, len(ps), count); d = r.normal(0, 1, (count, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
        c.append(pc[i] + d * ps[i, None] * r.uniform(0.75, 1.12, (count, 1))); s.append(ps[i] * r.uniform(lo, hi, count))
    f = 0.75 * balls(c[0], s[0], 0.5) + 0.75 * balls(c[1], s[1], 0.6) + 0.55 * balls(c[2], s[2], 0.8)
    f = warp(f, seed * 13, 0.050, 2.0); cut = spectral(seed + 700, 3.0, 3); fine = np.abs(spectral(seed + 701, 2.4, 9))
    d = f * 1.15 - 0.30 * np.clip(cut + 0.25 - 0.9 * Y, 0, 3) - 0.20 * fine
    return np.clip(d, 0, 1.2) ** 1.25 * box()


def veil(seed, lean):
    """Fine snow drawn out into fibres and rags along the motion (+v)."""
    r = np.random.default_rng(seed); blob = np.zeros_like(X)
    for _ in range(12):
        c = r.normal(0, 1, 3) * (0.26, 0.36, 0.25); s = r.uniform(0.12, 0.30); th = lean + r.normal(0, 0.35)
        u, v = (X - c[0]) * np.cos(th) + (Y - c[1]) * np.sin(th), (Y - c[1]) * np.cos(th) - (X - c[0]) * np.sin(th)
        blob += np.exp(-(u * u / (s * 0.62) ** 2 + v * v / (s * 1.7) ** 2 + (Z - c[2]) ** 2 / s ** 2))
    rag = warp(spectral(seed + 1, 2.9, 2.2, (1, 0.55, 1.3)), seed + 40, 0.16); fibre = 1 - np.abs(warp(spectral(seed + 2, 2.3, 5, (1, 0.33, 1.6)), seed + 50, 0.09)) * 1.25
    d = (1 - np.exp(-1.0 * blob)) * (0.55 + 0.75 * np.clip(fibre, -0.6, 1)) - 0.24 - 0.30 * np.clip(rag, -0.4, 3)
    return np.clip(d, 0, 1.0) ** 1.3 * box(0.7, 0.96)


def vapour(seed):
    r = np.random.default_rng(seed); blob = np.zeros_like(X)
    for _ in range(6):
        c = r.normal(0, 0.19, 3); s = r.uniform(0.18, 0.32); blob += np.exp(-((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2) / s ** 2)
    n = warp(spectral(seed, 3.4, 1.8), seed + 3, 0.14)
    return np.clip((1 - np.exp(-0.8 * blob)) * 0.9 - 0.20 - 0.24 * n, 0, 1.4) * box(0.55, 0.95)


def drift(seed):
    """Long low streaks for snow snaking over the ground: stretched along x, dense at the bottom."""
    n = warp(spectral(seed, 2.8, 2, (1.5, 1.2, 7.0)), seed + 9, 0.03)
    m = warp(spectral(seed + 1, 3.2, 1.5, (1, 1, 2.4)), seed + 19, 0.08)
    env = np.clip((0.96 - np.abs(X)) / 0.62, 0, 1) ** 1.3 * np.clip((0.94 - Y) / 0.08, 0, 1) * np.clip((Y + 0.9 + 0.22 * m) / 1.75, 0, 1) ** 3
    return np.clip(0.18 + 0.42 * n + 0.38 * m, 0, 1.5) * env * np.exp(-(Z / 0.5) ** 2)


def clod(seed, crumbs):
    """Broken snow: a chunk cut by a few planes, rough where it broke, and the crumbs that came off with it."""
    r = np.random.default_rng(seed); d = np.full_like(X, -1.0); parts = [((0, 0.05, 0), 0.42)] if crumbs < 6 else []
    parts += [(tuple(r.uniform(-0.6, 0.6, 2)) + (r.normal(0, 0.2),), r.uniform(0.06, 0.20)) for _ in range(crumbs)]
    for c, s in parts:
        cut = np.full_like(X, 1.0)
        for _ in range(9): n = r.normal(0, 1, 3); n /= np.linalg.norm(n); cut = np.minimum(cut, s * r.uniform(0.62, 1.0) - ((X - c[0]) * n[0] + (Y - c[1]) * n[1] + (Z - c[2]) * n[2]))
        d = np.maximum(d, cut)
    return np.clip((d + 0.030 * spectral(seed + 2, 2.6, 5) + 0.012 * spectral(seed + 3, 2.0, 16)) * 16, 0, 1) * box(0.85, 0.97)


def grains(seed, streak, lean=0.0):
    """Spray of separate grains, crumbs and clots, fanning out from the root (+y). Each has its own size, brightness and shade."""
    r = np.random.default_rng(seed); S = 768; yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * 2 - 1; img = np.zeros((S, S), np.float32); tone = np.zeros((S, S), np.float32)
    field = lambda q, e=1.0: (lambda g: g / g.std())(ndi.gaussian_filter(r.standard_normal((S, S)), (S * q * streak, S * q), mode='wrap'))
    up = (1 - yy) / 2; x0 = xx - lean * (up - 0.5); wide = 0.36 + 0.40 * up                     # fan: narrow at the root, wide and thin at the top
    env = np.exp(-(np.abs(x0) / wide) ** 2.6) * np.clip((0.95 - yy) / 0.25, 0, 1) * np.clip((yy + 0.96) / 0.9, 0, 1) ** 0.7 * np.clip((0.97 - np.abs(xx)) / 0.1, 0, 1)
    env *= np.clip(0.75 + 0.42 * field(0.09) + 0.38 * field(0.03), 0.02, 2.0)                    # jets and gaps
    p = (env * np.exp(0.6 * field(0.012))).ravel(); p /= p.sum()
    for count, sd, amp in ((7500, 1.0, 0.75), (2100, 1.6, 1.0), (330, 2.6, 1.25), (45, 4.2, 1.5)):
        i = r.choice(S * S, count, p=p); y, x = np.divmod(i, S)
        for j in range(count):
            s = sd * r.lognormal(0, 0.28); sy = s * streak ** 0.45; h = int(sy * 3) + 2; w = int(s * 3) + 2; a, b, c, e = max(0, y[j] - h), min(S, y[j] + h), max(0, x[j] - w), min(S, x[j] + w)
            if b - a < 2 or e - c < 2: continue
            g = np.exp(-0.5 * (((np.arange(a, b) - y[j]) / sy)[:, None] ** 2 + ((np.arange(c, e) - x[j]) / s)[None, :] ** 2)) * amp * r.uniform(0.35, 1.0)
            tone[a:b, c:e] = np.where(g > img[a:b, c:e], r.uniform(0.45, 1.0), tone[a:b, c:e]); img[a:b, c:e] = np.maximum(img[a:b, c:e], g)
    small = lambda q: np.asarray(Image.fromarray(q.astype(np.float32)).resize((T, T), Image.LANCZOS))
    fog = ndi.gaussian_filter(img, 16); a = small(np.clip(0.92 * img + 0.24 * fog, 0, 1)).clip(0, 1); tone = small(ndi.gaussian_filter(tone * img, 1.2) / (ndi.gaussian_filter(img, 1.2) + 1e-3)); tone = np.where(a > 0.03, tone, 0.75); dens = ndi.gaussian_filter(a, 5)
    gx, gy = ndi.gaussian_filter(dens, 5, order=(0, 1)) * 24, ndi.gaussian_filter(dens, 5, order=(1, 0)) * 24; base = tone * (1 - 0.25 * dens)
    return [np.clip(base + s, 0.1, 1) for s in (-gx, gx, gy, -gy)] + [np.clip(1 - 0.5 * dens, 0, 1) * (0.7 + 0.3 * tone), a]


def main():
    tiles = []
    for s, l in ((11, 0.6), (12, -0.5), (13, 1.1), (16, -1.0)): tiles.append(render(burst(s, l), 8.5))
    for s, l in ((21, 0.2), (22, -0.3), (23, 0.45), (24, 0.0)): tiles.append(render(veil(s, l), 5.0))
    for s, k, l in ((31, 1.3, 0.2), (32, 2.2, -0.25), (33, 3.4, 0.1), (34, 4.6, -0.1)): tiles.append(grains(s, k, l))
    for s, k in ((41, 4), (42, 9)): tiles.append(render(clod(s, k), 38.0)[:5] + [1 - np.exp(-38.0 * 2 / N * clod(s, k).sum(0) * 0.6)])
    tiles.append(render(vapour(51), 2.6)); d = drift(61); t = render(d, 5.0); t[5] = 1 - np.exp(-5.0 * 2 / N * d.sum(0)); tiles.append(t)
    A, B = np.zeros((4 * T, 4 * T, 3)), np.zeros((4 * T, 4 * T, 3))
    for i, ch in enumerate(tiles):
        ch = [np.asarray(Image.fromarray(c.astype(np.float32)).resize((T, T), Image.BICUBIC)).clip(0, 1) if c.shape[0] != T else c for c in ch]
        k = np.minimum(np.arange(T), np.arange(T)[::-1]); ch[5] = ch[5] * np.minimum(1, np.minimum.outer(k, k) / 6)
        y, x = (i // 4) * T, (i % 4) * T
        A[y:y + T, x:x + T] = np.stack(ch[:3], -1); B[y:y + T, x:x + T] = np.stack(ch[3:], -1)
        print(i, 'dissolve max %.2f mean %.3f' % (ch[5].max(), ch[5].mean()), 'light', [round(float((c * ch[5]).sum() / ch[5].sum()), 2) for c in ch[:5]], flush=True)
    os.makedirs(OUT, exist_ok=True)
    for name, im in (('snow_a', A), ('snow_b', B)):
        Image.fromarray((im * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=88, method=6, exact=True)
        print(name, os.path.getsize(f'{OUT}/{name}.webp'))
    if len(sys.argv) > 1:                                                   # as drawn when young, half way and old, lit from the top left, then the dissolve map
        rows = []; l = (0.5 * A[..., 1:2] + 0.5 * A[..., 2:3])
        for th in (0.0, 0.35, 0.65):
            a = np.clip((B[..., 2:3] - th) / 0.35, 0, 1); a = a * a * (3 - 2 * a); col = (0.15 + 0.95 * l) * np.array([1, .96, .9]) * 0.75 + np.array([.16, .22, .32]) * 0.7
            rows.append((col * a + np.array([.10, .17, .32]) * (1 - a)).clip(0, 1) ** (1 / 1.8))
        rows.append(np.repeat(B[..., 2:3], 3, 2)); Image.fromarray((np.concatenate([np.concatenate(rows[:2], 1), np.concatenate(rows[2:], 1)], 0) * 255).astype(np.uint8)).save(sys.argv[1], quality=92)


main()
