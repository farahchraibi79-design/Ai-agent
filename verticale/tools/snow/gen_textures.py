"""Generates the tileable detail textures of the snow and rock shader (www/assets/snow/). numpy/scipy/pillow only.

Each layer is one greyscale WebP: four square planes stacked vertically: slope x, slope y, height, extra. Greyscale keeps the
slopes free of chroma subsampling. layers.json holds, per layer, the tile size in metres and the slope that 1.0 stands for.
Usage: python tools/snow/gen_textures.py [layer ...]
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

N = 1024
SHIP = 768
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "www", "assets", "snow")
Y, X = np.mgrid[0:N, 0:N] / N
wrap = dict(mode="wrap")


def field(rng, lo, hi, slope=-1.0, ax=1.0, ay=1.0):
    """Gaussian random field, periodic, wavelengths N/hi..N/lo cycles per tile, unit variance. ax, ay stretch it."""
    f = np.fft.fftfreq(N) * N
    k = np.hypot(f[None, :] * ax, f[:, None] * ay)
    amp = np.where((k >= lo) & (k <= hi), np.maximum(k, 1e-6) ** slope, 0)
    z = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * amp).real
    return (z - z.mean()) / z.std()


def sst(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def splat(rng, n, r0, r1, power=2.0, shape="dome", squash=0.35, blend="max"):
    """n bumps of radius r0..r1 (pixels), height proportional to radius; wraps around the borders."""
    h = np.zeros((N, N), np.float32)
    r = r0 * (r1 / r0) ** (rng.random(n) ** power)
    for k in np.argsort(r):
        R = r[k]; m = int(np.ceil(R * 1.5)); cx, cy = rng.random(2) * N
        ii = np.arange(int(cx) - m, int(cx) + m + 1); jj = np.arange(int(cy) - m, int(cy) + m + 1)
        a = rng.random() * np.pi; s = 1 + squash * (rng.random() - .5) * 2
        dx = ii[None, :] - cx; dy = jj[:, None] - cy
        u = (dx * np.cos(a) + dy * np.sin(a)) * s; v = (-dx * np.sin(a) + dy * np.cos(a)) / s
        if shape == "chunk":   # angular lump: polygonal distance
            b = rng.random() * 6.28; d = np.max([np.abs(u * np.cos(b + q) + v * np.sin(b + q)) for q in (0, .9, 1.9)], 0) / R
            z = np.clip(1.25 - d * 1.15, 0, .8) * R * (.6 + .4 * rng.random()); z = z * (1 + .25 * (u * np.cos(b) / R))
        else:
            z = np.sqrt(np.clip(1 - (u * u + v * v) / (R * R), 0, 1)) * R
        g = np.ix_(jj % N, ii % N)
        h[g] = np.maximum(h[g], z) if blend == "max" else h[g] + z
    return h


def cells(rng, n, stretch=(1, 1), p=2):
    """Voronoi: (F1, F2, id value, tilt plane value) with n random points, periodic."""
    pts = rng.random((n, 2)); val = rng.random(n); tx, ty = rng.standard_normal((2, n)) * .5
    from scipy.spatial import cKDTree
    P = np.concatenate([pts + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)]) * stretch
    t = cKDTree(P); d, i = t.query(np.stack([X.ravel() * stretch[0], Y.ravel() * stretch[1]], 1), k=2, p=p)
    i0 = i[:, 0] % n; sc = np.sqrt(n)
    dx = (X.ravel() * stretch[0] - P[i[:, 0], 0]) * sc; dy = (Y.ravel() * stretch[1] - P[i[:, 0], 1]) * sc
    plane = tx[i0] * dx + ty[i0] * dy
    f = lambda a: a.reshape(N, N)
    return f(d[:, 0] * sc), f(d[:, 1] * sc), f(val[i0]), f(plane)


def warp(a, dx, dy):
    o = np.zeros((N, N))
    return map_coordinates(a, [(np.arange(N)[:, None] + dy + o) % N, (np.arange(N)[None, :] + dx + o) % N], order=1, mode="grid-wrap")


def ship(im):
    """Four periodic N x N planes one above the other -> SHIP x SHIP, the size the game uses (world/terrain/tiers.js)."""
    pad = N // 8; planes = [np.pad(im[k * N:(k + 1) * N], pad, mode="wrap") for k in range(4)]; big = SHIP * (N + 2 * pad) // N; m = SHIP * pad // N
    return Image.fromarray(np.vstack([np.asarray(Image.fromarray(p, "L").resize((big, big), Image.LANCZOS))[m:m + SHIP, m:m + SHIP] for p in planes]), "L")


def save(name, tile, h, extra, clip=99.6, quality=80):
    """h in metres, tile in metres."""
    px = tile / N
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px); gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)
    s = float(np.percentile(np.hypot(gx, gy), clip))
    lo, hi = np.percentile(h, [.3, 99.7])
    enc = lambda g: np.clip(127.5 + 127.5 * g / s, 0, 255)
    im = np.concatenate([enc(gx), enc(gy), np.clip((h - lo) / (hi - lo), 0, 1) * 255, np.clip(extra, 0, 1) * 255]).round().astype(np.uint8)
    path = os.path.join(OUT, name + ".webp")
    ship(im).save(path, quality=quality, method=6)
    meta = json.load(open(os.path.join(OUT, "layers.json"))) if os.path.exists(os.path.join(OUT, "layers.json")) else {}
    meta[name] = dict(tile=tile, slope=round(s, 4), height=round(float(hi - lo), 5))
    json.dump(meta, open(os.path.join(OUT, "layers.json"), "w"), indent=1, sort_keys=True)
    print(name, meta[name], os.path.getsize(path) // 1024, "kB  rms slope", round(float(np.sqrt((gx**2 + gy**2).mean())), 3))


def grain():
    """1.6 m: clumped crystals and small crumbs of settled snow."""
    r = np.random.default_rng(1); T = 1.6; m = N / T
    h = splat(r, 26000, .0035 * m, .0075 * m, squash=.3) / m * .55
    h = np.maximum(h, splat(r, 1500, .007 * m, .017 * m, 3) / m * .5)
    h = .42 * gaussian_filter(h, 1.3, **wrap) + .00022 * field(r, 80, 420, -.6) + .0032 * field(r, 4, 60, -1.3)
    e = .5 + .16 * field(r, 30, 300, -.6)
    save("grain", T, h, e, quality=58)


def wind():
    """9 m, wind along +x: eroded wind crust (stepped plates with sharp upwind edges) and patches of ripples."""
    r = np.random.default_rng(5); T = 9.0
    b = .7 * field(r, 2, 24, -1.5, ax=1.0, ay=2.6) + .28 * field(r, 6, 60, -1.4, ax=1, ay=2.2)
    t = b * 1.5; fr = t - np.floor(t); plates = np.floor(t) + sst(.62, .98, fr)
    h = .026 * (.75 * plates + .25 * t) + .012 * field(r, 2, 16, -1.4)
    ph = X * 46 + .9 * field(r, 2, 14, -1.5, ax=.6) ; s = ph - np.floor(ph); rip = np.where(s < .72, s / .72, (1 - s) / .28)
    where = sst(.25, 1.1, field(r, 2, 9, -1))
    h = h + .007 * where * gaussian_filter(rip, 1.6, **wrap) + .0010 * field(r, 40, 300, -1)
    h = gaussian_filter(h, 1.5, **wrap)
    save("wind", T, h, .5 + .18 * field(r, 3, 40, -1.1))


def chop():
    """6 m, fall line along y: a skied-out run: soft heaps of pushed snow, smooth swept floor between them, crumbs, a few cuts."""
    r = np.random.default_rng(9); T = 6.0; m = N / T
    heap = field(r, 2, 34, -1.35, ax=1.0, ay=1.9) + .22 * field(r, 10, 80, -1.0, ax=1, ay=1.4); where = sst(-.1, 1.7, heap)
    lump = 1 - np.abs(field(r, 6, 60, -1.2, ax=1, ay=1.3)) * .55
    h = .034 * where * (.55 + .45 * lump) + .0035 * field(r, 3, 30, -1.4) + .0013 * field(r, 10, 300, -.9, ax=.6, ay=4) * (1 - where)
    for k in range(13):
        a = r.normal(0, .45); c = r.normal(0, .5); w = r.uniform(.012, .035); d = r.uniform(.004, .013); side = r.choice([-1, 1]); n = np.round(a)      # integer winding keeps the cut periodic
        xc = r.random() + n * Y + (.10 * c) * np.sin(2 * np.pi * Y + r.random() * 6.28) + .03 * np.sin(4 * np.pi * Y + r.random() * 6.28)
        q = ((X - xc + .5) % 1 - .5) * T; vis = sst(.1, .9, np.sin(2 * np.pi * (Y + r.random())) + r.uniform(-.2, .5)) * (1 - .8 * where)
        h = h + vis * (-np.exp(-(q / w) ** 4) * d + np.exp(-((q * side - 1.7 * w) / (.9 * w)) ** 2) * d * .9)
    crumbs = splat(r, 6500, .005 * m, .030 * m, 3.0, "chunk") / m; dens = sst(.0, .8, where + .25 * field(r, 3, 14, -1))
    h = gaussian_filter(h, 1.2, **wrap) + gaussian_filter(crumbs, .9, **wrap) * dens * .6 + .0009 * field(r, 60, 400, -.6)
    save("chop", T, h, np.clip(.4 + .35 * where + crumbs * 8 * dens, 0, 1), quality=70)


def scrape():
    """4.5 m, direction of travel along y: hard snow planed by edges: polished plates, long scratches, a few chattered bands."""
    r = np.random.default_rng(13); T = 4.5
    p = field(r, 2, 26, -1.3, ax=1.5, ay=.7); plate = sst(-.25, .35, p)
    s1 = field(r, 10, 460, -.35, ax=.35, ay=9); s2 = field(r, 6, 200, -.7, ax=.4, ay=5)
    h = .0010 * s1 * (1 - .6 * plate) + .0022 * s2 + .009 * gaussian_filter(plate, 2, **wrap) + .004 * field(r, 2, 14, -1.2) + .0015 * field(r, 60, 380, -.5) * (1 - plate)
    save("scrape", T, h, np.clip(plate * .8 + .1 + .06 * s2, 0, 1), quality=58)


def rock():
    """7 m: fractured alpine rock: faceted blocks at three sizes, cracks, weathering. extra = tone."""
    r = np.random.default_rng(21); T = 7.0
    wx, wy = field(r, 3, 60, -1.2) * 9, field(r, 3, 60, -1.2) * 9; h = 0; tone = 0
    for n, amp, st in ((26, .30, (1, 1.7)), (150, .10, (1, 1.5)), (1100, .026, (1, 1.3))):
        a, b, v, pl = cells(r, n, st); crack = sst(0, .10, b - a)
        q = (v * .9 + pl * .75) * amp - (1 - crack) * amp * .30
        h = h + warp(q, wx, wy); tone = tone + warp(v, wx, wy) * (.22 if n < 500 else .12)
    h = h + .005 * field(r, 30, 400, -1.1) + .05 * field(r, 2, 20, -1.4)
    h = gaussian_filter(h, 1.6, **wrap)
    tone = .30 + tone + .10 * field(r, 3, 120, -1.1) + .05 * field(r, 100, 480, -.2)
    save("rock", T, h, tone, 98.5)


def cliff():
    """260 m of rock face, u = along the contour, v = up: buttresses, couloirs, dipping ledges, blocks. extra = where snow holds."""
    r = np.random.default_rng(33); T = 260.0
    wx, wy = field(r, 2, 40, -1.3) * 13, field(r, 2, 40, -1.3) * 13; h = 0
    for n, amp, st in ((22, 22, (1, .55)), (170, 7.5, (1, .8)), (1300, 2.4, (1, 1.1)), (9000, .8, (1, 1.3))):
        a, b, v, pl = cells(r, n, st); crack = sst(0, .14, b - a)
        h = h + warp((v * .8 + pl * .8) * amp - (1 - crack) * amp * .22, wx, wy)
    g = np.abs(warp(field(r, 2, 14, -1.0, ax=1, ay=4.0), wx, wy * 0)); gully = np.exp(-(g / .16) ** 2)      # narrow couloirs up the face
    lay = Y * 13 + X * 2 + field(r, 2, 14, -1.5) * .6; f = lay - np.floor(lay); st = np.where(f < .78, f / .78, (1 - f) / .22)
    amp = np.clip(.3 + .6 * field(r, 2, 10, -1), 0, 1.3)
    h = h - 9 * gaussian_filter(gully, 2.5, **wrap) + 3.2 * amp * gaussian_filter(st, 1.0, **wrap) + .25 * field(r, 60, 420, -.8)
    h = gaussian_filter(h, 1.3, **wrap)
    up = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * T / N)           # rows go up the face
    hollow = gaussian_filter(h, 9, **wrap) - h
    e = .42 + .13 * np.clip(gaussian_filter(up, 1.5, **wrap), -2, 2) + .05 * np.clip(hollow, -5, 7) + .35 * gaussian_filter(gully, 2, **wrap)
    save("cliff", T, h, e, 98.5)


def forest():
    """190 m of conifer forest from above: crowns as soft cones of all sizes, clearings. extra = crown (1) or ground (0)."""
    r = np.random.default_rng(41); T = 190.0; m = N / T; h = np.zeros((N, N), np.float32); mask = np.zeros_like(h); dens = field(r, 3, 24, -.8)
    for k in range(5200):
        cx, cy = r.random(2) * N
        if dens[int(cy), int(cx)] < -.9 + .9 * r.random(): continue
        H = 6 + 18 * r.random() ** 1.3; R = H * r.uniform(.12, .20) * m; q = int(R * 1.3) + 2
        ii = np.arange(int(cx) - q, int(cx) + q + 1); jj = np.arange(int(cy) - q, int(cy) + q + 1)
        dx, dy = ii[None, :] - cx, jj[:, None] - cy; d = np.hypot(dx, dy) / R; th = np.arctan2(dy, dx); d = d * (1 + .14 * np.sin(th * 5 + r.random() * 6)); z = np.clip(1 - d, 0, 1) ** .8 * H
        g = np.ix_(jj % N, ii % N); h[g] = np.maximum(h[g], z); mask[g] = np.maximum(mask[g], sst(1.0, .75, d))
    save("forest", T, gaussian_filter(h, .8, **wrap), mask, 97)


def macro():
    """Large patches: slope x = drift warp, slope y = second warp, height = broad fbm, extra = patchy fbm. Read at 40 to 600 m."""
    r = np.random.default_rng(55); a, b = field(r, 1, 40, -1.6), field(r, 1, 40, -1.6)
    c, d = field(r, 1, 300, -1.45), field(r, 3, 400, -1.05); q = lambda z, s: np.clip(127.5 + 127.5 * z / s, 0, 255)
    im = np.concatenate([q(a, 2.6), q(b, 2.6), q(c, 2.6), q(d, 2.6)]).round().astype(np.uint8)
    ship(im).save(os.path.join(OUT, "macro.webp"), quality=84, method=6); print("macro", os.path.getsize(os.path.join(OUT, "macro.webp")) // 1024, "kB")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in sys.argv[1:] or ["grain", "wind", "chop", "scrape", "rock", "cliff", "forest", "macro"]:
        globals()[n]()
