"""Tileable PBR layers for the resort props, all synthesised here (no third-party source).
Writes www/assets/props/albedo.webp (sRGB strip, one 512 px tile per layer) and surface.webp (R,G = normal xy, B = roughness)."""
import sys, os
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from mesh import LAYERS, TILE

S = 512
OUT = os.path.join(os.path.dirname(__file__), '../../www/assets/props')
rg = np.random.default_rng(7)
Y, X = np.mgrid[0:S, 0:S] / S


def noise(beta=1.6, ax=1.0, ay=1.0, lo=1.0, seed=None):
    """Periodic filtered noise, zero mean, unit variance; ax/ay stretch the spectrum (ax small = long along x)."""
    r = np.random.default_rng(seed if seed is not None else rg.integers(1 << 30)); f = np.fft.fft2(r.normal(size=(S, S)))
    fy, fx = np.meshgrid(np.fft.fftfreq(S) * S, np.fft.fftfreq(S) * S, indexing='ij'); k = np.sqrt((fx / ax) ** 2 + (fy / ay) ** 2)
    f *= np.where(k > lo * .5, 1 / np.maximum(k, lo) ** beta, 0); n = np.real(np.fft.ifft2(f)); return (n - n.mean()) / n.std()


def worley(n, seed, sx=1.0, sy=1.0, jitter=.9):
    """Periodic F1, F2 distances and cell id on an n x m jittered grid."""
    r = np.random.default_rng(seed); nx, ny = int(n * sx), int(n * sy); pts = r.random((ny, nx, 2)) * jitter + (1 - jitter) / 2; ids = r.random((ny, nx))
    u, v = X * nx, Y * ny; i, j = np.floor(u).astype(int), np.floor(v).astype(int); d1 = np.full((S, S), 9.); d2 = d1.copy(); cid = np.zeros((S, S))
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            a, b = (i + di) % nx, (j + dj) % ny; px, py = i + di + pts[b, a, 0], j + dj + pts[b, a, 1]; d = np.hypot((u - px), (v - py)); near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d)); cid = np.where(near, ids[b, a], cid); d1 = np.minimum(d1, d)
    return d1, d2, cid


def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mixc(a, b, t): return np.asarray(a)[None, None] * (1 - t[..., None]) + np.asarray(b)[None, None] * t[..., None]
def hexc(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def normal(h, metres, strength=1.0):
    """Height in metres over a tile of `metres` -> tangent-space normal xy."""
    px = metres / S; dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px); dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)
    n = np.stack([-dx * strength, dy * strength, np.ones_like(h)], -1); return n / np.linalg.norm(n, axis=-1, keepdims=True)   # image y points down, uv v is flipped at upload


def wood(rows, metres, dark, light, gap=.004, weather=.35, joints=True, knots=9, seed=1):
    """Horizontal boards (grain along x)."""
    r = np.random.default_rng(seed); row = np.floor(Y * rows).astype(int) % rows; fy = Y * rows - np.floor(Y * rows); H = metres / rows
    g1 = noise(1.1, .06, 1.0, seed=seed + 1); g2 = noise(.7, .02, 1.6, seed=seed + 2); big = noise(1.8, .25, .8, seed=seed + 3)
    grain = np.zeros((S, S)); tone = np.zeros((S, S)); jo = np.ones((S, S))
    for k in range(rows):
        m = row == k; sh = r.integers(S); a = np.roll(g1, (r.integers(S), sh), (0, 1)); b = np.roll(g2, (r.integers(S), sh), (0, 1)); grain[m] = (a * .6 + b * .55)[m]
        cut = r.random(); left = ((X - cut) % 1.0); thr = .35 + .3 * r.random(); half = left < thr; t = np.where(half, r.normal(), r.normal()) if joints else np.full((S, S), r.normal())
        tone[m] = t[m]
        if joints:
            e = np.minimum(np.abs(((X - cut + .5) % 1) - .5), np.abs(left - thr)) * metres; jo[m] = smooth(.001, .0045, e)[m]
    kn = np.zeros((S, S))
    for _ in range(knots):                                         # knots bend the grain
        cx, cy = r.random(), (r.integers(rows) + .5 + r.uniform(-.2, .2)) / rows; dx = ((X - cx + .5) % 1 - .5) * metres; dy = ((Y - cy + .5) % 1 - .5) * metres; q = np.hypot(dx / 1.9, dy) / .013
        kn = np.maximum(kn, np.exp(-q * q)); grain += 1.5 * np.sin(q * 5) * np.exp(-q * .8)
    e = np.minimum(fy, 1 - fy) * H; edge = smooth(gap * .35, gap * 1.4, e) * jo; bev = smooth(0, .014, e)
    t = np.clip(.5 + .17 * grain + .17 * tone + .10 * big, 0, 1); c = mixc(dark, light, t); grey = c.mean(-1, keepdims=True) * np.array([1.02, 1.0, .97]); w = np.clip(weather + .12 * tone + .1 * big, 0, 1)[..., None]; c = c * (1 - w) + grey * w
    c *= (1 - .75 * kn)[..., None]; c *= (.12 + .88 * edge)[..., None]; c *= (.8 + .2 * bev)[..., None]
    h = .004 * edge * (.6 + .4 * bev) + .0006 * grain + .0016 * tone * .5; rough = np.clip(.78 - .05 * grain + .1 * (1 - edge), 0, 1); return c, h, rough


def layers():
    L = {}
    n0, n1, n2 = noise(1.4), noise(.5), noise(2.0)
    scr = np.clip(noise(.6, .015, 1.5) - 2.2, 0, 1) + np.clip(noise(.6, 1.5, .02) - 2.4, 0, 1)
    L['plain'] = (np.repeat((.965 + .012 * n0 - .10 * scr)[..., None], 3, 2), .00025 * n1, .5 + .05 * n0 + .1 * scr)
    L['planks'] = wood(14, 2.1, hexc('#2b1a10'), hexc('#7c5232'), weather=.22, seed=11)
    L['boards'] = wood(11, 1.8, hexc('#7d5b3a'), hexc('#c99f6b'), weather=.25, seed=23)
    L['beam'] = wood(3, 1.2, hexc('#4b3221'), hexc('#8d6440'), gap=.0005, weather=.3, joints=False, knots=6, seed=31)
    # granite rubble masonry
    wx, wy = noise(1.8, seed=5) * .012, noise(1.8, seed=6) * .012; r = np.random.default_rng(5); d1, d2, cid = worley(7, 51, 1.0, 1.55, .8)
    f = d2 - d1; j = np.clip(np.stack([np.roll(f, int(s), 0) for s in (0, 1)]).mean(0) + .03 * noise(1.1, seed=8), 0, 1); st = smooth(.05, .14, j); dome = smooth(.05, .5, j)
    sp = noise(.35, seed=9); body = mixc(hexc('#6d675f'), hexc('#a59d92'), np.clip(cid + .10 * n0, 0, 1)); warm = mixc(hexc('#ffffff'), hexc('#e8cba6'), np.clip((cid * 7.3) % 1, 0, 1) * .8); body = body * warm * (1 + .07 * sp + .05 * n0)[..., None]
    mortar = hexc('#8b857b')[None, None] * (.9 + .06 * n1)[..., None]; L['stone'] = (mortar * (1 - st)[..., None] + body * st[..., None], .035 * dome + .004 * n0 * st + .0012 * sp, .86 + .04 * sp)
    d1, d2, cid = worley(26, 61); st2 = noise(1.0, 1.4, .05, seed=12)
    L['steel'] = (mixc(hexc('#8d9296'), hexc('#b9bdc0'), np.clip(.5 + .35 * (cid - .5) + .08 * st2 + .08 * n0, 0, 1)), .00008 * n1, .42 + .12 * (cid - .5) + .05 * n0)
    # standing seam roof / cladding, seams along y
    q = X * 5; e = np.minimum(q % 1, 1 - q % 1) * TILE['sheet'] / 5; seam = 1 - smooth(.008, .02, e); dirt = np.clip(.5 + .2 * noise(1.3, 1.2, .08, seed=14) + .12 * n0, 0, 1)
    L['sheet'] = (mixc(hexc('#c9cbcb'), hexc('#efefee'), dirt) * (1 - .3 * smooth(.02, .008, np.abs(e - .02)))[..., None], .022 * seam + .0006 * n2, .5 + .08 * n0)
    por = np.clip(noise(.2, seed=15) - 2.3, 0, 1); bd = np.abs(((Y * 4) % 1) - .5) > .492
    L['concrete'] = (mixc(hexc('#86857f'), hexc('#b9b7b0'), np.clip(.5 + .2 * n0 + .12 * noise(1.1, .9, .1, seed=16), 0, 1)) * (1 - .4 * por - .25 * bd)[..., None], .0008 * n1 - .004 * por - .003 * bd, .88 + .03 * n1)
    L['interior'] = interior()
    # weathered larch shingles
    rows = 8; row = np.floor(Y * rows); fy = Y * rows - row; r = np.random.default_rng(9); c = np.zeros((S, S, 3)); h = np.zeros((S, S)); g = noise(.8, 1.4, .07, seed=17)
    for k in range(rows):
        w = r.uniform(.5, 1.5, 13); w = np.cumsum(w) / w.sum(); w = np.r_[0, w]; sh = r.random(); x = (X + sh) % 1; i = np.searchsorted(w, x, 'right') - 1; i = np.clip(i, 0, 12); t = r.random(13)[i]; ln = r.uniform(-.10, .10, 13)[i]
        e = np.minimum(x - w[i], w[i + 1] - x) * TILE['shingle']; ed = smooth(.001, .005, e); m = row == k; low = smooth(.93 + ln * .3, .99 + ln * .3, fy)
        cc = mixc(hexc('#5b5048'), hexc('#a3968a'), np.clip(.2 + .6 * t + .14 * g, 0, 1)) * (ed * .75 + .25)[..., None] * (1 - .7 * low)[..., None] * (.75 + .25 * smooth(0, .25, fy))[..., None]
        c[m] = cc[m]; h[m] = ((fy * .016) * ed * (1 - low) + .001 * g + .003 * t)[m]
    L['shingle'] = (c, h, .85 + .04 * g)
    lug = smooth(.30, .36, np.abs(((Y * 8) % 1) - .5)) ; L['rubber'] = (np.repeat((.055 + .02 * n0 * .3 + .02 * lug)[..., None], 3, 2), .012 * lug + .0004 * n1, .8 + .05 * n0)
    wv = np.sin(X * 2 * np.pi * 128) * np.sin(Y * 2 * np.pi * 128); wr = noise(2.1, seed=18)
    L['fabric'] = (np.repeat((.93 + .03 * wv + .025 * wr)[..., None], 3, 2), .0004 * wv + .0035 * wr, .72 + .04 * wr)
    sn = noise(1.9, seed=19); L['snow'] = (mixc(hexc('#e3ebf5'), hexc('#fbfcff'), np.clip(.6 + .16 * sn, 0, 1)), .012 * sn + .0012 * n1, .62 + .06 * noise(.3, seed=20))
    L['glass'] = (mixc(hexc('#141b22'), hexc('#1f2932'), np.clip(.5 + .2 * n2, 0, 1)), .0004 * n2, .06 + .02 * np.clip(n0, 0, 2))
    return L


def interior():
    """8 rooms seen through a window (4 x 2 cells): curtains, lamp, furniture. The bright ones also glow at night."""
    c = np.zeros((S, S, 3)); r = np.random.default_rng(4); W, H = S // 4, S // 2; y, x = np.mgrid[0:H, 0:W]; u, v = x / W, y / H
    for k in range(8):
        i, j = k % 4, k // 4; lit = k not in (3, 6); lx, ly = r.uniform(.3, .7), r.uniform(.25, .5); d = np.hypot((u - lx) * .7, v - ly)
        room = mixc(hexc('#5b3a20'), hexc('#ffd9a0'), np.clip(np.exp(-d * 2.6), 0, 1)) if lit else mixc(hexc('#1a1c20'), hexc('#343a42'), np.clip(1 - v, 0, 1))
        beams = (np.abs((v * 9) % 1 - .5) > .46) * (v < .22); room *= (1 - .4 * beams)[..., None]
        if lit:
            lamp = np.exp(-(((u - lx) / .10) ** 4 + ((v - ly) / .05) ** 4)); room = room * (1 - lamp[..., None]) + hexc('#fff3cf') * lamp[..., None]
            rail = (v > .72); room[rail] *= .55
            if k % 2:                                                    # someone standing there
                hx = r.uniform(.3, .7); b = np.minimum(((u - hx) / .055) ** 2 + ((v - .5) / .05) ** 2, np.where(v > .57, ((u - hx) / .12) ** 4 + ((v - .85) / .28) ** 6, 9)); room[b < 1] *= .25
        cur = r.uniform(.14, .30); side = np.minimum(u, 1 - u) + .05 * (v - .5) * np.sin(v * 3); m = smooth(cur + .015, cur - .015, side); fold = .78 + .22 * np.sin(u * 90 + np.sin(v * 4)); col = [hexc('#e9e2d2'), hexc('#c8442f'), hexc('#dcd6c8'), hexc('#8a8f98')][r.integers(4)]
        cc = col[None, None] * (fold * (.95 if lit else .55))[..., None]; room = room * (1 - m[..., None]) + cc * m[..., None]; ed = np.minimum(np.minimum(u, 1 - u) * W, np.minimum(v, 1 - v) * H); room *= (.55 + .45 * smooth(0, 10, ed))[..., None]
        c[j * H:(j + 1) * H, i * W:(i + 1) * W] = np.clip(room, 0, 1)
    return c, np.zeros((S, S)), np.full((S, S), .10)


if __name__ == '__main__':
    L = layers(); A, B = [], []
    for n in LAYERS:
        c, h, r = L[n]; A.append(np.clip(c, 0, 1)); N = normal(h, TILE[n]); B.append(np.dstack([N[..., 0] * .5 + .5, N[..., 1] * .5 + .5, np.clip(r, .03, 1)]))
    os.makedirs(OUT, exist_ok=True); im = lambda a: Image.fromarray((np.concatenate(a) * 255 + .5).astype('u1'))
    im(A).save(f'{OUT}/albedo.webp', quality=84, method=6); im(B).save(f'{OUT}/surface.webp', quality=82, method=6)
    if len(sys.argv) > 1:                                          # contact sheet to look at
        prev = np.concatenate([np.concatenate([np.concatenate([A[i], A[i]], 1) for i in range(k, min(k + 7, len(A)))], 0) for k in range(0, len(A), 7)], 1); Image.fromarray((prev * 255).astype('u1')).resize((prev.shape[1] // 2, prev.shape[0] // 2)).save(sys.argv[1])
    for f in ('albedo', 'surface'): print(f, os.path.getsize(f'{OUT}/{f}.webp') // 1024, 'KB')
