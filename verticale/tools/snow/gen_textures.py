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


def save(name, tile, h, extra, clip=99.6, quality=80, tone=None):
    """h in metres, tile in metres. tone: written in the place of the height."""
    px = tile / N
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px); gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)
    s = float(np.percentile(np.hypot(gx, gy), clip))
    lo, hi = np.percentile(h, [.3, 99.7])
    enc = lambda g: np.clip(127.5 + 127.5 * g / s, 0, 255)
    im = np.concatenate([enc(gx), enc(gy), np.clip((h - lo) / (hi - lo) if tone is None else tone, 0, 1) * 255, np.clip(extra, 0, 1) * 255]).round().astype(np.uint8)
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


def joints(r, cols, rows, amp, wx, wy, lean=.5, wide=.45, tall=.55):
    """Rock split by near vertical joints into `cols` pillars, each broken at its own heights into about `rows` blocks; periodic. Every block stands out by
    its own amount (amp metres) and leans a little; most lean out, so that their tops make ledges. Returns height, crack (0 at a joint), id."""
    def cuts(n, spread):
        c = np.cumsum(r.uniform(1 - spread, 1 + spread, n)); return c / c[-1]
    u = (X + wx) % 1; v = (Y + wy) % 1; e = cuts(cols, wide); i = np.minimum(np.searchsorted(e, u, side="right"), cols - 1); lo = np.concatenate([[0], e[:-1]])
    fu = (u - lo[i]) / (e[i] - lo[i]); du = np.minimum(fu, 1 - fu) * (e[i] - lo[i]) * cols
    H = np.zeros((N, N)); dv = np.zeros((N, N)); fv = np.zeros((N, N)); ID = np.zeros((N, N))
    for c in range(cols):
        n = max(1, int(round(rows * r.uniform(.6, 1.5)))); k = cuts(n, tall); k0 = np.concatenate([[0], k[:-1]]); m = i == c; w = (v[m] + r.random()) % 1
        j = np.minimum(np.searchsorted(k, w, side="right"), n - 1); f = (w - k0[j]) / (k[j] - k0[j]); val = r.random(n); tu = r.normal(0, .45, n); tv = r.normal(lean, .4, n)
        H[m] = (val[j] - .5 + tu[j] * (fu[m] - .5) + tv[j] * (f - .5)) * amp; dv[m] = np.minimum(f, 1 - f) * (k[j] - k0[j]) * rows; fv[m] = f; ID[m] = r.random(n)[j]
    return H, sst(0, .09, np.minimum(du, dv)), ID


def facets(r, n, size, tall=1.6, slope=1.0, wx=0, wy=0):
    """Broken faces: a net of random triangles, about n across the tile, tall times as high as wide, corners in and out by chance, so that planes meet in creases as in
    fractured rock. size = metres per tile, slope = typical slope of a plane. Periodic. Returns height in metres."""
    from scipy.interpolate import LinearNDInterpolator
    m = max(2, int(round(n / tall))); i, j = np.meshgrid(np.arange(n), np.arange(m)); c = np.stack([(i.ravel() + .5 * (j.ravel() % 2) * (m % 2 == 0) + r.uniform(.08, .92, n * m)) / n, (j.ravel() + r.uniform(.08, .92, n * m)) / m], 1) % 1
    z = r.uniform(-1, 1, n * m); C = np.concatenate([c + [a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)]); q = 1.6 / min(n, m); keep = np.all((C > -q) & (C < 1 + q), 1)
    f = LinearNDInterpolator(C[keep] * [1, 1 / tall], np.tile(z, 9)[keep]); return f(np.stack([(X + wx) % 1, (Y + wy) % 1 / tall], -1)) * slope * size / n * .62


def rock():
    """7 m of alpine rock seen close: slabs and corners at three sizes, a few open joints, grain. extra = tone."""
    r = np.random.default_rng(21); T = 7.0; w = lambda a, hi: a * field(r, 3, hi, -1.3)
    h = facets(r, 7, T, 1.5, 1.1, w(.006, 40), w(.006, 40)) + facets(r, 22, T, 1.3, .9, w(.002, 80), w(.002, 80)) + facets(r, 64, T, 1.2, .6)
    j, k, v = joints(r, 6, 4, .12, .02 * np.sin(2 * np.pi * (Y + .3)) + w(.004, 60), .02 * np.sin(2 * np.pi * (X + .7)) + w(.004, 60)); h = h + j - (1 - k) * .05
    h = h + .0045 * field(r, 30, 420, -1.0) + .03 * field(r, 2, 16, -1.5); h = gaussian_filter(h, 1.1, **wrap)
    save("rock", T, h, 0.54 + (v - .5) * .16 - (1 - k) * .30 * sst(-.3, .9, field(r, 2, 20, -1)) + .09 * field(r, 3, 160, -1.0) + .05 * field(r, 3, 60, -1.0, ax=1, ay=6) + .05 * field(r, 100, 480, -.2), 98.5, quality=68)


def cliff():
    """260 m of rock face, u = along the contour, v = up: buttresses and corners, slabs, benches that step back, a few couloirs. In the place of the height: tone, dark in the cracks. extra = where snow holds."""
    r = np.random.default_rng(33); T = 260.0; w = lambda a, hi: a * field(r, 2, hi, -1.4)
    h = facets(r, 5, T, 1.9, 1.25, w(.010, 30), w(.010, 30)) + facets(r, 14, T, 1.8, 1.1, w(.004, 50), w(.004, 50)) + facets(r, 42, T, 1.5, .85, w(.0015, 90), w(.0015, 90)) + facets(r, 130, T, 1.2, .5)
    dip = .040 * np.sin(2 * np.pi * (X + .2)) + .018 * np.sin(2 * np.pi * (2 * X + .6)) + w(.006, 40)
    tone = .56
    for c, q, amp, shade in ((9, 7, 3.4, .20), (31, 26, 1.2, .16), (84, 70, .45, .12)):
        a, k, v = joints(r, c, q, amp, .02 * np.sin(2 * np.pi * (Y + r.random())) + w(.004, 40), dip, lean=.6); open1 = (1 - k) * sst(-.3, .9, field(r, 2, 30, -1)); h = h + a - open1 * amp * .25; tone = tone + (v - .5) * shade - open1 * .42
    g = np.abs(field(r, 2, 9, -1.0, ax=1, ay=5.0)); gully = np.exp(-(g / .10) ** 2) * sst(-.4, .8, field(r, 1, 5, -1))      # narrow couloirs up the face
    h = h - 5 * gaussian_filter(gully, 3, **wrap) + .10 * field(r, 60, 420, -.8); h = gaussian_filter(h, 1.0, **wrap)
    up = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * T / N)           # rows go up the face
    hollow = gaussian_filter(h, 9, **wrap) - h
    e = .40 + .17 * np.clip(gaussian_filter(up, 1.6, **wrap), -1.5, 2.2) + .04 * np.clip(hollow, -5, 7) + .35 * gaussian_filter(gully, 2, **wrap)
    save("cliff", T, h, e, 98.5, quality=64, tone=tone - .030 * np.clip(hollow, -5, 6) + .05 * field(r, 4, 200, -.9))


def forest():
    """256 m of mountain forest seen from across the valley, u = along the contour, v = up, made of the pictures of the trees of the game (assets/nature/impostor_*.webp):
    slope x = sideways normal, slope y = how white with snow, height = light that reaches the bough, extra = how open the wood must be for this place to lose its trees."""
    r = np.random.default_rng(41); T = 256.0; m = N / T; A = os.path.join(OUT, "..", "nature"); read = lambda n, s: np.asarray(Image.open(os.path.join(A, f"impostor_{n}.webp")).convert("RGB").resize((2048, 2048), Image.BILINEAR), np.float32) / 255
    rgb, al, nr = read("rgb", 2048), read("a", 2048)[..., 0], read("n", 1024); cards = {}
    out = np.zeros((N, N, 3), np.float32); out[..., 0] = .5; out[..., 1] = .8; out[..., 2] = .35; rank = np.ones((N, N), np.float32); kinds = [0, 1, 1, 2, 2, 2, 3, 5, 5, 7]; tall = [9, 17, 25, 21, 15, 17, 13, 19]
    P = [(r.random(), r.random()) for _ in range(5200)]; P.sort(key=lambda q: -q[1])                                        # the highest on the slope are the farthest
    over = []                                                # tops that cross the upper border of the tile stand in front of the feet they land on
    for cx, cy in P:
        k = kinds[r.integers(len(kinds))]; az = int(r.integers(8)); H = tall[k] * r.uniform(.55, 1.15); hp = max(6, int(round(H * m))); wp = max(3, hp // 2); hue = r.uniform(.75, 1.2)
        key = (k, az, hp)
        if key not in cards:
            box = np.s_[k * 256:(k + 1) * 256, az * 128:(az + 1) * 128]; f = lambda a: np.asarray(Image.fromarray(a[box]).resize((wp, hp), Image.BOX))
            cards[key] = (np.clip(f(al) * 1.5, 0, 1), f(al * nr[..., 0]), f(al * rgb.mean(-1)), np.maximum(f(al), 1e-3))
        a, n, w, d = cards[key]; n, w = n / d, w / d; t = np.linspace(1, 0, hp)[:, None]; side = np.abs(np.linspace(-1, 1, wp))[None, :]
        lit = np.clip(.30 + .75 * t ** .8, 0, 1) * (1 - .25 * (1 - side))
        ii = (int(cx * N) + np.arange(wp) - wp // 2) % N; up = int(cy * N) + hp - 1 - np.arange(hp); jj = up % N; g = np.ix_(jj, ii)          # row 0 of a card is its top, rows of the layer go up
        q = np.stack([n * np.ones_like(a), np.clip(w * hue, 0, 1), lit * np.ones_like(a)], -1); out[g] = out[g] * (1 - a[..., None]) + q * a[..., None]; z = r.random(); rank[g] = np.where(a > .4, np.minimum(rank[g], z), rank[g])
        if up[0] >= N: c = int(up[0] - N + 1); over.append((np.ix_(jj[:c], ii), a[:c], q[:c]))
    for g, a, q in over: out[g] = out[g] * (1 - a[..., None]) + q * a[..., None]
    soft = lambda k, b: gaussian_filter(out[..., k], b, **wrap)      # nobody sees this wood from nearer than 500 m: needles would only cost bytes
    im = np.concatenate([soft(0, 1.1), soft(1, .9), soft(2, .5), np.clip(rank, 0, 1)]) * 255; path = os.path.join(OUT, "forest.webp"); ship(im.round().astype(np.uint8)).save(path, quality=58, method=6)
    meta = json.load(open(os.path.join(OUT, "layers.json"))); meta["forest"] = dict(tile=T, slope=1, height=1); json.dump(meta, open(os.path.join(OUT, "layers.json"), "w"), indent=1, sort_keys=True); print("forest", os.path.getsize(path) // 1024, "kB")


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
