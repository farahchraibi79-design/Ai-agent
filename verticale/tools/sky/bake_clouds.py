"""Cuts the real cloud layer out of CC0 sky photographs (Poly Haven "pure sky" HDRIs, 2k .hdr) so that the game can lay it over its own
physically based clear sky, turned to its own sun.
  S = C (1 - a) + P    C clear sky behind (fitted), a opacity, P light coming from the cloud itself (premultiplied)
Sky and cloud are told apart by their red/blue ratio, which is known for both. Output: www/assets/sky/<name>.webp, 3072 x 1152:
upper half sqrt(P / peak), lower half a; x = azimuth from the sun (centre), y = (elevation / 90 deg) ^ 0.8 from the bottom.
Usage: bake_clouds.py <folder with *_puresky_2k.hdr> <out folder> [preview folder]
"""
import glob, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hdr import read_hdr

# name: source, red/blue ratio of an opaque cloud (percentile of the picture), solid: how soon a cloud becomes opaque, peak percentile
SKIES = {
    'noon': dict(src='kloofendal_48d_partly_cloudy_puresky', cloud=0.80, solid=1.35, peak=99.0, near=(0.03, 0.15), low=(0.6, 2.0), chroma=0.12, floor=0.22),
    'afternoon': dict(src='rocky_ridge_puresky', cloud=0.985, solid=1.0, peak=99.3, near=(0.2, 0.85), low=(1.5, 11), chroma=0.0, blur=1.3),
    'morning': dict(src='table_mountain_2_puresky', cloud=0.95, solid=1.15, peak=99.0, near=(0.12, 0.55), low=(2.5, 8), chroma=0.15, floor=0.05),
    'sunset': dict(src='kloppenheim_06_puresky', cloud=0.93, solid=1.2, peak=99.2, near=(0.04, 0.3), low=(1.5, 9), chroma=0.45, floor=0.06),
}
W, H, POW = 3072, 576, 0.8


def layer(a, p):
    h, w, _ = a.shape; up = a[:h // 2].astype(np.float64); lum = up.mean(-1)
    y0, x0 = np.unravel_index(gaussian_filter(lum, 2).argmax(), lum.shape); el = (90 - (np.arange(h // 2) + 0.5) / h * 180)[:, None] * np.pi / 180; az = ((np.arange(w) + 0.5) - x0)[None] / w * 2 * np.pi
    es = el[y0, 0]; cg = np.sin(el) * np.sin(es) + np.cos(el) * np.cos(es) * np.cos(az); g = np.arccos(np.clip(cg, -1, 1)); el = np.broadcast_to(el, g.shape)
    up = gaussian_filter(up, (p['blur'], p['blur'], 0), mode=('nearest', 'wrap', 'nearest')) if 'blur' in p else up  # sensor noise in thin cirrus
    R, G, B = (np.maximum(up[..., i], 1e-5) for i in range(3)); r = R / B
    # Clear sky: in every (angle to the sun, elevation) bin the bluest tenth of the pixels is the sky; then a smooth model through the bins.
    gb, eb = np.digitize(g, np.linspace(0, np.pi, 25)), np.digitize(np.sqrt(el), np.linspace(0, np.sqrt(np.pi / 2), 15)); F, Y, Wt = [], [], []
    basis = lambda g, e: np.stack([np.ones_like(g), np.cos(g), np.cos(g) ** 2, np.exp(-g * 1.8), np.exp(-g * 6), e, np.exp(-e * 2.5), np.exp(-e * 9), np.exp(-e * 2.5) * np.cos(g), np.exp(-e * 22), np.exp(-e * 9) * np.exp(-g * 1.8)], -1)
    for i in range(1, 26):
        for j in range(1, 16):
            m = (gb == i) & (eb == j)
            if m.sum() < 60: continue
            t = np.quantile(r[m], 0.1); q = m & (r <= t); F.append(basis(np.array(g[q].mean()), np.array(el[q].mean()))); Y.append(np.log([R[q].mean(), G[q].mean(), B[q].mean()])); Wt.append(np.sqrt(m.sum()))
    F, Y, Wt = np.array(F), np.array(Y), np.array(Wt)
    for _ in range(12):  # bins without any clear sky are too red: give them less and less weight
        c = np.linalg.solve(F.T @ (F * Wt[:, None]) + 1e-2 * np.eye(F.shape[1]), F.T @ (Y * Wt[:, None])); e = (Y[:, 0] - Y[:, 2]) - (F @ c)[:, 0] + (F @ c)[:, 2]; Wt = np.where((e > 0.02) & (F[:, 5] > 0.2), Wt * 0.6, Wt) + 1e-6
    C = np.exp(basis(g, el) @ c); rs = C[..., 0] / C[..., 2]; far = g > 0.5; rw = max(np.quantile(r[far], p['cloud']), rs[far].max() * 1.02)
    rwl = np.maximum(rw, rs * 1.25); q = np.clip((rwl - r) / (rwl - rs), 0, 1)  # share of the light that is sky
    q = np.clip(1 - np.maximum((1 - q) - p.get('floor', 0), 0) / (1 - p.get('floor', 0)) * p['solid'], 0, 1); sky = q * B; a_ = np.clip(1 - sky / C[..., 2], 0, 1); a_ = np.where(1 - q > 0.985, 1, np.maximum(a_, (1 - q) * 0.5)); t = np.clip((1 - q) / 0.10, 0, 1); a_ *= t * t * (3 - 2 * t)
    P = np.maximum(up - (sky / C[..., 2])[..., None] * C, 0) * (t * t * (3 - 2 * t))[..., None]
    t = np.clip((g - p['near'][0]) / (p['near'][1] - p['near'][0]), 0, 1); near = (t * t * (3 - 2 * t))[..., None]; cap = np.quantile(P[g > 0.35].mean(-1), 0.998) * 1.6; m = P.mean(-1, keepdims=True); P *= np.minimum(1, cap / np.maximum(m, 1e-6)); t = np.clip((np.degrees(el) - p['low'][0]) / (p['low'][1] - p['low'][0]), 0, 1)[..., None]; near = near * t * t * (3 - 2 * t); P *= near; a_ *= near[..., 0]
    return np.roll(P, w // 2 - x0, 1), np.roll(a_, w // 2 - x0, 1), float(np.degrees(es)), np.roll(C, w // 2 - x0, 1), np.roll(up, w // 2 - x0, 1)


def resample(img):
    """To the output mapping, with synthetic fibres finer than the photograph: the lookup is bent by noise of 2..12 source texels."""
    h, w = img.shape[:2]; y = ((np.arange(H) + 0.5) / H)[::-1]; e = y ** (1 / POW); yy = (1 - e) * h - 0.5; xx = (np.arange(W) + 0.5) / W * w - 0.5; Y, X = np.meshgrid(yy, xx, indexing='ij')
    n = [sum(gaussian_filter(np.random.default_rng(s + 7 * k).standard_normal((H, W)), (sg * 0.7, sg), mode=('nearest', 'wrap')) * sg * am for s, (sg, am) in enumerate([(1.0, 0.9), (2.2, 1.1), (5, 1.4)])) for k in (1, 2)]
    pad = 8; src = np.concatenate([img[:, -pad:], img, img[:, :pad]], 1)
    f = lambda c: map_coordinates(c, [np.clip(Y + n[0], 0, h - 1), X + n[1] + pad], order=3, mode='nearest')
    return np.stack([f(src[..., i]) for i in range(img.shape[2])], -1) if img.ndim == 3 else f(src)


def main(src, out, prev=None):
    os.makedirs(out, exist_ok=True); info = {}
    for name, p in SKIES.items():
        a = read_hdr(glob.glob(f'{src}/**/{p["src"]}_2k.hdr', recursive=True)[0]); P, al, es, C, up = layer(a, p); peak = np.quantile(P.max(-1)[al > 0.3], p['peak'] / 100)
        m = P.mean(-1, keepdims=True); o = np.maximum(al, 0.02)[..., None]; t = np.clip(m / o / np.quantile((m / o)[al > 0.3], 0.8), 0, 1)
        P = m * ((1 - p['chroma']) * (np.array([0.90, 0.97, 1.13]) * (1 - t) + t) + p['chroma'] * P / np.maximum(m, 1e-6))  # neutral white in the light, a little blue in the shade
        peak = np.quantile(P.max(-1)[al > 0.3], p['peak'] / 100); P, al = resample(np.sqrt(np.clip(P / peak, 0, 1))), resample(al); us = lambda z: np.clip(z + (z - gaussian_filter(z, (1.5, 1.5) + (0,) * (z.ndim - 2))) * 0.6, 0, 1); P, al = us(P), us(al)
        im = np.zeros((H * 2, W, 3)); im[:H] = P; im[H:] = al[..., None]; Image.fromarray((im * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}.webp', quality=86, method=6)
        L = P ** 2; white = [float(np.quantile(L[al > 0.5][:, i], 0.75)) if (al > 0.5).sum() > 500 else 1.0 for i in range(3)]; info[name] = dict(sunElevation=round(es, 1), bright=[round(v, 3) for v in white], cover=round(float(al.mean()), 3))
        print(name, info[name], os.path.getsize(f'{out}/{name}.webp') // 1024, 'KB', flush=True)
        if prev:
            g = lambda x: (np.clip(1 - np.exp(-x), 0, 1) ** (1 / 2.2) * 255).astype(np.uint8); s = 0.7 / np.median(up.mean(-1)); Image.fromarray(np.concatenate([g(up * s), g(C * s)], 0)).save(f'{prev}/fit_{name}.png')


if __name__ == '__main__': main(*sys.argv[1:])
