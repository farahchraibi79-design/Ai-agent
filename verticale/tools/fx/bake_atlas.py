"""Bakes the snow particle atlas (www/assets/fx/snow_a.webp, snow_b.webp).

Every tile is a small participating-media render: a 3D density field is ray marched for opacity and for the light that
reaches the eye when it comes from the right, left, top, bottom and back (a "six-way" light map, front is derived in the
shader). Snow barely absorbs, so in-scattering uses two attenuation lobes. Channels (RGB, no alpha so that no decoder ever
premultiplies them):  a = right, left, top   b = bottom, back, opacity.
Tiles 4x4, row-major from the top-left:
  0-3 dense powder billows   4-7 torn wisps   8-11 grain sheets (streaks along +v)   12-13 clods   14 vapour   15 drift streak
Usage: python tools/fx/bake_atlas.py [preview.png]
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

OUT = os.path.join(os.path.dirname(__file__), '../../www/assets/fx')
T = 256           # tile size in the atlas
N = 160           # voxels per side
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


def warp(v, seed, amt):
    d = [spectral(seed + i, 4.6, 1.5) * amt * N / 2 for i in range(3)]
    g = np.indices(v.shape, dtype=np.float32)
    return ndi.map_coordinates(v, [g[i] + d[i] for i in range(3)], order=1, mode='wrap')


def cumulative(rho, axis, reverse):
    a = np.flip(rho, axis) if reverse else rho
    c = np.cumsum(a, axis) - a * 0.5
    return np.flip(c, axis) if reverse else c


def render(rho, sigma):
    """rho 0..~1. Returns the 6 channels (N x N): right, left, top, bottom, back, opacity."""
    dz = 2 / N
    view = np.exp(-sigma * dz * cumulative(rho, 0, False))
    w = view * (1 - np.exp(-sigma * dz * rho))
    a = w.sum(0)
    out = []
    for axis, rev in ((2, True), (2, False), (1, False), (1, True), (0, True)):
        t = sigma * dz * cumulative(rho, axis, rev)
        lit = 0.55 * np.exp(-0.9 * t) + 0.45 * np.exp(-0.16 * t)      # single + multiple scattering
        s = (w * lit).sum(0) / np.maximum(a, 1e-4)
        k = ndi.gaussian_filter(a, 3) + 1e-3                           # fill the empty border with a smooth average
        s = np.where(a > 0.02, s, ndi.gaussian_filter(s * a, 3) / k)
        out.append(np.clip(s, 0, 1))
    out.append(1 - (1 - np.clip(a, 0, 1)))
    return out


def edge(r0=0.72, r1=0.98):
    r = np.sqrt(X * X + Y * Y + Z * Z)
    t = np.clip((r1 - r) / (r1 - r0), 0, 1)
    return t * t * (3 - 2 * t), r


def billow(seed):
    r = np.random.default_rng(seed)
    e, rad = edge(0.6, 0.97)
    blob = np.full_like(X, -1.0)
    for _ in range(9):                                                # overlapping lobes: cauliflower outline
        c = r.normal(0, 0.27, 3); s = r.uniform(0.28, 0.52)
        blob = np.maximum(blob, 1 - np.sqrt((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2) / s)
    turb = np.zeros_like(X)
    for o, (b, lo) in enumerate(((3.4, 3), (3.0, 7), (2.6, 14))):
        turb += (1 - 1.25 * np.abs(spectral(seed * 7 + o, b, lo))) * (0.34, 0.2, 0.13)[o]
    d = blob * 1.15 + warp(turb, seed + 90, 0.045)
    return np.clip(d * 1.7, 0, 1) ** 1.2 * e


def wisp(seed):
    """Torn veil: a few stretched lobes eroded by turbulence, so that no round outline survives."""
    r = np.random.default_rng(seed); e, _ = edge(0.55, 0.97)
    blob = np.zeros_like(X)
    for _ in range(10):
        c = r.normal(0, 0.34, 3) * (1.05, 1.2, 1); s = r.uniform(0.26, 0.50); th = r.uniform(-0.7, 0.7)
        u, v = (X - c[0]) * np.cos(th) + (Y - c[1]) * np.sin(th), (Y - c[1]) * np.cos(th) - (X - c[0]) * np.sin(th)
        blob += np.exp(-(u * u / (s * 0.55) ** 2 + v * v / (s * 1.35) ** 2 + (Z - c[2]) ** 2 / s ** 2))
    n = warp(spectral(seed, 3.2, 2.5, (1, 0.8, 1.5)), seed + 40, 0.12); fine = spectral(seed + 5, 2.3, 8)
    d = (1 - np.exp(-1.1 * blob)) * 0.80 - 0.17 - 0.27 * np.abs(n) + 0.15 * fine       # thickness levels off: a veil, never a lump
    return np.clip(d, 0, 1.0) ** 1.35 * e


def vapour(seed):
    e, rad = edge(0.0, 0.92)
    n = warp(spectral(seed, 3.8, 1.8), seed + 3, 0.12)
    return np.clip(0.55 + 0.35 * n, 0, 1.4) * e ** 2.2


def drift(seed):
    """Long low streaks for snow snaking over the ground: stretched along x, dense at the bottom."""
    n = warp(spectral(seed, 2.8, 2, (1.5, 1.2, 7.0)), seed + 9, 0.03)
    m = warp(spectral(seed + 1, 3.2, 1.5, (1, 1, 2.4)), seed + 19, 0.08)
    env = np.clip((0.96 - np.abs(X)) / 0.62, 0, 1) ** 1.3 * np.clip((0.94 - Y) / 0.08, 0, 1) * np.clip((Y + 0.9 + 0.22 * m) / 1.75, 0, 1) ** 3
    return np.clip(0.18 + 0.42 * n + 0.38 * m, 0, 1.5) * env * np.exp(-(Z / 0.5) ** 2)


def clod(seed):
    """One broken lump of packed snow with a few crumbs."""
    r = np.random.default_rng(seed); d = np.full_like(X, -1.0)
    for j in range(9):
        c, s = (r.normal(0, 0.16, 3), r.uniform(0.22, 0.36)) if j < 6 else (r.normal(0, 0.5, 3), r.uniform(0.04, 0.09))
        d = np.maximum(d, s - np.sqrt(((X - c[0]) * r.uniform(0.8, 1.3)) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2))
    e, _ = edge(0.85, 0.97)
    return np.clip((d + 0.035 * spectral(seed + 2, 3.0, 5)) * 14, 0, 1) * e


def grains(seed, streak):
    """Sheet of separate grains and small clumps: splatted, then lit as a thin veil plus individually bright grains."""
    r = np.random.default_rng(seed); S = 512
    img = np.zeros((S, S), np.float32)
    clump = sum(w * (lambda g: g / g.std())(ndi.gaussian_filter(r.standard_normal((S, S)), (S * q * streak, S * q), mode='wrap')) for q, w in ((0.05, 0.5), (0.018, 0.45), (0.007, 0.35)))
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * 2 - 1
    env = np.clip(1.02 - np.sqrt((xx * 1.12) ** 2 + (yy * 1.02) ** 2), 0, 1) ** 0.9
    prob = env ** 1.2 * np.exp(clump * 0.75); prob /= prob.sum()
    layers = []
    for count, sd, amp in ((9000, 0.7, 0.8), (1500, 1.1, 1.5), (110, 1.9, 2.4)):
        idx = r.choice(S * S, count, p=prob.ravel()); layer = np.zeros(S * S, np.float32)
        np.add.at(layer, idx, r.lognormal(0, 0.5, count).astype(np.float32))
        layers.append(ndi.gaussian_filter(layer.reshape(S, S), (sd * streak ** 0.5, sd)) * amp * 2 * np.pi * sd * sd * 0.55)
    img = sum(layers); veil = ndi.gaussian_filter(img, 9)
    a = 1 - np.exp(-(img * 0.85 + veil * 0.55)); a *= np.clip(env * 6, 0, 1)
    a = np.asarray(Image.fromarray(a).resize((T, T), Image.LANCZOS)).clip(0, 1)
    dens = ndi.gaussian_filter(a, 6)
    gx, gy = ndi.gaussian_filter(dens, 5, order=(0, 1)) * 26, ndi.gaussian_filter(dens, 5, order=(1, 0)) * 26
    base = 1 - 0.42 * dens
    return [np.clip(base + s, 0.15, 1) for s in (-gx, gx, gy, -gy)] + [np.clip(1 - 0.62 * dens, 0, 1), a]


def main():
    tiles = []
    for s in (11, 12, 13, 14): tiles.append(render(billow(s), 9.0))
    for s in (21, 22, 23, 24): tiles.append(render(wisp(s), 4.6))
    for s, k in ((31, 1.0), (32, 2.2), (33, 3.6), (34, 5.0)): tiles.append(grains(s, k))
    for s in (41, 42): tiles.append(render(clod(s), 38.0))
    tiles.append(render(vapour(51), 2.2)); tiles.append(render(drift(61), 5.0))
    A, B = np.zeros((4 * T, 4 * T, 3)), np.zeros((4 * T, 4 * T, 3))
    for i, ch in enumerate(tiles):
        ch = [np.asarray(Image.fromarray(c.astype(np.float32)).resize((T, T), Image.BICUBIC)).clip(0, 1) if c.shape[0] != T else c for c in ch]
        fade = np.minimum(1, np.minimum.outer(np.minimum(np.arange(T), np.arange(T)[::-1]), np.minimum(np.arange(T), np.arange(T)[::-1])) / 6)
        ch[5] = ch[5] * fade
        y, x = (i // 4) * T, (i % 4) * T
        A[y:y + T, x:x + T] = np.stack(ch[:3], -1); B[y:y + T, x:x + T] = np.stack(ch[3:], -1)
        print(i, 'opacity max %.2f mean %.3f' % (ch[5].max(), ch[5].mean()), 'light', [round(float((c * ch[5]).sum() / ch[5].sum()), 2) for c in ch[:5]])
    os.makedirs(OUT, exist_ok=True)
    for name, im in (('snow_a', A), ('snow_b', B)):
        Image.fromarray((im * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=88, method=6, exact=True)
        print(name, os.path.getsize(f'{OUT}/{name}.webp'))
    if len(sys.argv) > 1:
        a = B[..., 2:3]; rows = []
        for w in ((1, 0, 0, 0, 0), (0, 0, 1, 0, 0), (0, 0, 0, 0, 1)):      # lit from the right, the top, the back
            l = sum(k * c for k, c in zip(w, [A[..., 0], A[..., 1], A[..., 2], B[..., 0], B[..., 1]]))[..., None]
            col = l * np.array([1, .95, .88]) * 0.9 + np.array([.16, .24, .38]) * 0.9
            rows.append(col * a + np.array([.10, .17, .32]) * (1 - a))
        Image.fromarray((np.concatenate(rows, 1).clip(0, 1) ** (1 / 1.6) * 255).astype(np.uint8)).resize((1920, 640), Image.LANCZOS).save(sys.argv[1])


main()
