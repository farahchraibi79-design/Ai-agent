"""Cuts the real cloud layer out of CC0 sky photographs (Poly Haven "pure sky" HDRIs, 2k .hdr) so that the game can lay it over its own
physically based clear sky, turned to its own sun.
  S = C (1 - a) + P    C clear sky behind (fitted), a opacity, P light coming from the cloud itself (premultiplied)
Sky and cloud are told apart by their red/blue ratio, which is known for both. Output: www/assets/sky/<name>.webp, 3072 x 1152:
upper half sqrt(P / peak), lower half a; x = azimuth from the sun (centre), y = (elevation / 90 deg) ^ 0.8 from the bottom.
The sun of the photograph stands somewhere else than ours, so nothing may be left of it, neither its glow nor a hole: see behind() and held().
Usage: bake_clouds.py <folder with *_puresky_2k.hdr> <out folder> [preview folder]
"""
import glob, hashlib, json, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, binary_fill_holes, gaussian_filter, map_coordinates
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hdr import read_hdr

# name: source, red/blue ratio of an opaque cloud (percentile of the picture), solid: how soon a cloud becomes opaque, peak percentile, near: radians from the photographed sun over which the
# cloud is faded in, low: the same above the horizon, in degrees; sun: what stands in that place instead of a hole (nothing in the morning and at sunset: it is clear sky there, behind the ridges)
SKIES = {
    'noon': dict(src='kloofendal_48d_partly_cloudy_puresky', cloud=0.80, solid=1.35, peak=99.0, near=(0.03, 0.15), low=(0.6, 2.0), chroma=0.12, floor=0.22, sun='behind'),
    'afternoon': dict(src='rocky_ridge_puresky', cloud=0.985, solid=1.0, peak=99.3, near=(0.2, 0.85), low=(1.5, 11), chroma=0.0, blur=1.3, sun='held'),
    'morning': dict(src='table_mountain_2_puresky', cloud=0.95, solid=1.15, peak=99.0, near=(0.12, 0.55), low=(2.5, 8), chroma=0.15, floor=0.05),
    'sunset': dict(src='kloppenheim_06_puresky', cloud=0.93, solid=1.2, peak=99.2, near=(0.04, 0.3), low=(1.5, 9), chroma=0.45, floor=0.06),
}
W, H, POW = 3072, 576, 0.8

ramp = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def rings(v, g, n, step, f):
    """f of the values v in each ring of step degrees around the sun; g: degrees from it."""
    i = (g / step).astype(int); return np.array([f(v[i == k]) for k in range(n)])


def behind(P, a, up, g, r0=8, r1=13):
    """Sun at the torn edge of a thick cloud: the darkest fifth of each ring is its glare in front of clear sky. Divided by it, the photograph shows the cloud as it is, with its true outline and its shade."""
    l = up.mean(-1); G = gaussian_filter(np.log(rings(l, g, 60, 0.5, lambda v: np.quantile(v, 0.2))), 1, mode='nearest'); x = up / np.exp(np.interp(g, np.arange(60) * 0.5 + 0.25, G))[..., None]; b = x.mean(-1)
    o = np.where(g < 0.9, 0, ramp(np.log(1.2), np.log(2.8), np.log(np.maximum(gaussian_filter(b, 0.5), 1e-6)))); m = ramp(r0, r1, g); solid = binary_fill_holes(np.where(g < r1, o * (1 - m) + a * m, a) > 0.5)
    o = np.maximum(o, a * np.clip(gaussian_filter(binary_erosion(solid, iterations=4).astype(float), 1.5) * 1.4 - 0.2, 0, 1)); ring = (g > r0) & (g < r1) & (a > 0.95) & (o > 0.95)      # its dark middle is as thick as its edge
    sky = np.median(x[(g < r0) & (g > 3) & (o < 0.05)], 0); Q = np.maximum(x - (1 - o[..., None]) * sky, 0) * (np.median(P.mean(-1)[ring]) / np.median(b[ring])) * ramp(0, 0.3, o)[..., None]
    return P * m[..., None] + Q * (1 - m[..., None]), a * m + o * (1 - m)


def held(P, a, g, el, near):
    """Low sun behind thin cloud: every ring keeps the mean brightness and opacity of the one where the faded cloud was brightest, and with it the streaks of the photograph. The disc itself: what is beside it."""
    out = []; r = np.arange(60)
    for v, x in ((P.mean(-1), P), (a, a[..., None])):
        S = rings(np.where(el > 3, v, np.nan), g, 60, 1.0, np.nanmean); O = S * ramp(*near, r + 0.5); i = int(gaussian_filter(O, 2).argmax()); k = np.interp(g, r + 0.5, gaussian_filter(np.log(np.where(r < i, O[i - 1:i + 2].mean(), O) / S), 1, mode='nearest'))
        x = x * np.exp(np.where(g > i + 3, np.log(np.maximum(ramp(*near, g), 1e-9)), k))[..., None]; c = ramp(3, 8, g)[..., None]; out.append(x * c + np.roll(x, -a.shape[1] * 26 // 360, 1) * (1 - c))
    return out[0], out[1][..., 0]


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
    cap = np.quantile(P[g > 0.35].mean(-1), 0.998) * 1.6; m = P.mean(-1, keepdims=True); P *= np.minimum(1, cap / np.maximum(m, 1e-6)); low = ramp(*p['low'], np.degrees(el)); near = ramp(*p['near'], g) * low; faded = P * near[..., None], a_ * near; gd = np.degrees(g)
    if p.get('sun') == 'behind': P, a_ = behind(P, a_, up, gd)
    elif p.get('sun') == 'held': P, a_ = held(P, a_, gd, np.degrees(el), np.degrees(p['near']))
    P, a_ = (P * low[..., None], a_ * low) if 'sun' in p else faded; turn = lambda z: np.roll(z, w // 2 - x0, 1)
    return turn(P), turn(a_), float(np.degrees(es)), turn(C), turn(up), tuple(map(turn, faded))


def resample(img):
    """To the output mapping, with synthetic fibres finer than the photograph: the lookup is bent by noise of 2..12 source texels."""
    h, w = img.shape[:2]; y = ((np.arange(H) + 0.5) / H)[::-1]; e = y ** (1 / POW); yy = (1 - e) * h - 0.5; xx = (np.arange(W) + 0.5) / W * w - 0.5; Y, X = np.meshgrid(yy, xx, indexing='ij')
    n = [sum(gaussian_filter(np.random.default_rng(s + 7 * k).standard_normal((H, W)), (sg * 0.7, sg), mode=('nearest', 'wrap')) * sg * am for s, (sg, am) in enumerate([(1.0, 0.9), (2.2, 1.1), (5, 1.4)])) for k in (1, 2)]
    pad = 8; src = np.concatenate([img[:, -pad:], img, img[:, :pad]], 1)
    f = lambda c: map_coordinates(c, [np.clip(Y + n[0], 0, h - 1), X + n[1] + pad], order=3, mode='nearest')
    return np.stack([f(src[..., i]) for i in range(img.shape[2])], -1) if img.ndim == 3 else f(src)


def around(path, es):
    """Mean brightness of the finished picture in rings of two degrees around the photographed sun, three degrees and more above the horizon: tests/light.test.mjs looks for a hole in it."""
    z = np.asarray(Image.open(path).convert('RGB')).astype(np.float64) / 255; P = z[:H].mean(-1) ** 2; el = ((np.arange(H) + 0.5) / H)[::-1, None] ** (1 / POW) * np.pi / 2; az = ((np.arange(W) + 0.5) / W - 0.5)[None] * 2 * np.pi; e = np.radians(es)
    g = np.degrees(np.arccos(np.clip(np.sin(el) * np.sin(e) + np.cos(el) * np.cos(e) * np.cos(az), -1, 1))); w = np.broadcast_to(np.cos(el) * el ** (1 - POW) * (el > np.radians(3)), g.shape); return [round(float((P * w)[m].sum() / w[m].sum()), 3) for m in ((g >= k) & (g < k + 2) for k in range(0, 40, 2))]


def main(src, out, prev=None):
    os.makedirs(out, exist_ok=True); info = {}
    for name, p in SKIES.items():
        a = read_hdr(glob.glob(f'{src}/**/{p["src"]}_2k.hdr', recursive=True)[0]); P, al, es, C, up, (P0, al0) = layer(a, p)
        light = lambda P, al: P.mean(-1, keepdims=True) / np.maximum(al, 0.02)[..., None]; bright = np.quantile(light(P0, al0)[al0 > 0.3], 0.8)
        def tint(P, al):  # neutral white in the light, a little blue in the shade
            m = P.mean(-1, keepdims=True); t = np.clip(light(P, al) / bright, 0, 1); return m * ((1 - p['chroma']) * (np.array([0.90, 0.97, 1.13]) * (1 - t) + t) + p['chroma'] * P / np.maximum(m, 1e-6))
        peak = np.quantile(tint(P0, al0).max(-1)[al0 > 0.3], p['peak'] / 100); P = tint(P, al); P, al = resample(np.sqrt(np.clip(P / peak, 0, 1))), resample(al); us = lambda z: np.clip(z + (z - gaussian_filter(z, (1.5, 1.5) + (0,) * (z.ndim - 2))) * 0.6, 0, 1); P, al = us(P), us(al)
        im = np.zeros((H * 2, W, 3)); im[:H] = P; im[H:] = al[..., None]; Image.fromarray((im * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}.webp', quality=86, method=6)
        L = P ** 2; white = [float(np.quantile(L[al > 0.5][:, i], 0.75)) if (al > 0.5).sum() > 500 else 1.0 for i in range(3)]; info[name] = dict(sunElevation=round(es, 1), bright=[round(v, 3) for v in white], cover=round(float(al.mean()), 3))
        print(name, info[name], os.path.getsize(f'{out}/{name}.webp') // 1024, 'KB', flush=True)
        info[name] |= dict(sha256=hashlib.sha256(open(f'{out}/{name}.webp', 'rb').read()).hexdigest(), around=around(f'{out}/{name}.webp', es))
        if prev:
            g = lambda x: (np.clip(1 - np.exp(-x), 0, 1) ** (1 / 2.2) * 255).astype(np.uint8); s = 0.7 / np.median(up.mean(-1)); Image.fromarray(np.concatenate([g(up * s), g(C * s)], 0)).save(f'{prev}/fit_{name}.png')

    json.dump(info, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'clouds.json'), 'w'), indent=1); print('tools/sky/clouds.json: what the test reads')


if __name__ == '__main__': main(*sys.argv[1:])
