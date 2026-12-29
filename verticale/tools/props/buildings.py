"""Chalets, mountain restaurant, patrol hut, lift stations. Front faces -z, origin at ground level in the centre of the plan."""
import math
import numpy as np
from mesh import Mat, Mesh, srgb

PLANK, BOARD, BEAM, STONE = Mat('planks'), Mat('boards'), Mat('beam'), Mat('stone', rough=1)
SNOW, STEEL, GLASS = Mat('snow', rough=1), Mat('steel', rough=.9, metal=.75), Mat('glass', rough=1)
CONC, SHEET = Mat('concrete'), Mat('sheet', srgb('#6a7178'), metal=.35)
DARK = Mat('plain', srgb('#20242a'), rough=.7); WHITE = Mat('plain', srgb('#e8e9ea'), rough=.7)
WARM = Mat('plain', srgb('#ffe2ae'), emit='lamp')


def wall(m, w, y0, top, mat, z=0, nx=8, ny=4, grain='x'):
    """Wall in the plane z facing -z, between y0 and top(x)."""
    P = [(w * (.5 - i / nx), y0 + (top(w * (.5 - i / nx)) - y0) * j / ny, z) for j in range(ny + 1) for i in range(nx + 1)]
    m.poly(P, [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)], mat, angle=5, grain=grain)


def pane(m, x, y, w, h, cell, z=-.015, mat=None):
    i, j = cell % 4, cell // 4 % 2; u0, u1, v0, v1 = i / 4 + .006, (i + 1) / 4 - .006, 1 - (j + 1) / 2 + .01, 1 - j / 2 - .01
    m.quad([(x + w / 2, y, z), (x - w / 2, y, z), (x - w / 2, y + h, z), (x + w / 2, y + h, z)], mat or Mat('interior', emit='window'), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])


def window(m, x, y, w, h, lod, cell=None, shutters=None, frame=BEAM(color=srgb('#e9dfd0')), grid=(2, 2), sill=True):
    """y is the bottom of the opening. Everything stands slightly proud of the wall."""
    c = int(m.rng.integers(8)) if cell is None else cell; pane(m, x, y, w, h, c, -.02 if lod == 0 else -.03)
    if lod == 0:
        f = .07
        for sx in (-1, 1): m.box(x + sx * (w / 2 + f / 2 - .01), y - f, -.04, f, h + 2 * f, .08, frame, skip='+z')
        m.box(x, y + h - .01, -.045, w, f, .09, frame, skip='+z-x+x'); m.box(x, y - f + .01, -.045, w, f, .09, frame, skip='+z-x+x')
        for i in range(1, grid[0]): m.box(x - w / 2 + w * i / grid[0], y, -.03, .045, h, .04, frame, skip='+z-y+y')
        for i in range(1, grid[1]): m.box(x, y + h * i / grid[1] - .02, -.03, w, .04, .035, frame, skip='+z-x+x')
        if sill: m.box(x, y - .13, -.09, w + .24, .07, .2, BEAM, skip='+z'); m.box(x, y - .06, -.10, w + .2, .055, .17, SNOW, bevel=.02)
    if shutters:
        for s in (-1, 1):
            sw = w / 2 * .96; m.box(x + s * (w / 2 + .09 + sw / 2), y - .05, -.045, sw, h + .1, .045, shutters, grain='y', skip='+z')
            if lod == 0:
                for q in (.16, .78): m.box(x + s * (w / 2 + .09 + sw / 2), y + h * q, -.08, sw * .92, .09, .03, shutters(color=tuple(c * .8 for c in shutters.color)), skip='+z')


def gable_roof(m, w, d, eave, pitch, over_side, over_front, lod, snow=.5, seed=0, dz=0, cover=SHEET, back=None):
    """Ridge along z. Returns y(x) of the underside of the roof."""
    a = math.radians(pitch); t = math.tan(a); H = w / 2 + over_side; ridge = eave + w / 2 * t; over_back = over_front * .7 if back is None else back
    z0, z1 = -d / 2 - over_front + dz, d / 2 + over_back + dz; zc, L = (z0 + z1) / 2, z1 - z0; th = .16; under = lambda x: ridge - abs(x) * t
    for s in (-1, 1):
        xe = s * H; P = [(0, ridge, z0), (xe, ridge - H * t, z0), (xe, ridge - H * t, z1), (0, ridge, z1)]; n = 6 if lod == 0 else 1
        P = [(xe * i / n, ridge - H * t * i / n, z0 + L * j / n) for j in range(n + 1) for i in range(n + 1)]
        F = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
        m.poly(P, F if s > 0 else [f[::-1] for f in F], BOARD(color=(.55, .5, .46)), angle=5, grain='z')      # soffit boards
        up = th / math.cos(a); T = [(x, y + up, z) for x, y, z in P]; m.poly(T, [f[::-1] for f in F] if s > 0 else F, cover, angle=5, grain='z')
        for z, o in ((z0, 1), (z1, -1)):                                        # barge boards
            b = .26; q = [(0, ridge + up, z), (xe, ridge - H * t + up, z), (xe, ridge - H * t + up - b, z), (0, ridge + up - b, z)]; m.poly(q, [(0, 1, 2, 3) if s * o > 0 else (3, 2, 1, 0)], BEAM, grain='x')
            if lod == 0: q2 = [(x, y, z + o * .05) for x, y, z in q]; m.poly(q2, [(3, 2, 1, 0) if s * o > 0 else (0, 1, 2, 3)], BEAM, grain='x'); m.poly([q[2], q[3], q2[3], q2[2]], [(0, 1, 2, 3) if s * o < 0 else (3, 2, 1, 0)], BEAM)
        y = ridge - H * t; m.poly([(xe, y, z0), (xe, y, z1), (xe, y + up, z1), (xe, y + up, z0)], [(3, 2, 1, 0) if s > 0 else (0, 1, 2, 3)], BEAM, grain='z')
        if lod == 0: m.tube([(xe + s * .07, y + .10, z0), (xe + s * .07, y + .07, z1)], .06, SHEET(color=srgb('#5b4a3c')), 6)
    if lod == 0:                                                                # purlins and rafters under the overhang
        for x in np.linspace(-w / 2 + .1, w / 2 - .1, 5): m.box(x, under(x) - .30, zc, .2, .28, L - .25, BEAM, bevel=.02)
        for z in np.arange(z0 + .5, z1 - .3, 1.1):
            for s in (-1, 1): X = s * (w / 2 + over_side * .5); m.box(X, under(X) - .13, z, over_side, .12, .1, BEAM, rz=-s * pitch)
    # the snow load, one rounded blanket over the ridge
    nx, nz = (22, 14) if lod == 0 else (8, 5); S = H / math.cos(a); rg = np.random.default_rng(seed + 5); ph = rg.random((6, 3)) * 6.28; k = rg.uniform(.35, 1.7, (6, 2))
    e1 = lambda n: (lambda q: np.sign(q) * (1 - (1 - abs(q)) ** 1.8))(np.linspace(-1, 1, n + 1)) if lod == 0 else np.array([-1, -.965, *np.linspace(-.7, .7, n - 3), .965, 1]); P = []
    for v in e1(nz):
        for u in e1(nx):
            s, z = u * S, zc + v * L / 2; o = sum(math.sin(k[i, 0] * s + ph[i, 0]) * math.cos(k[i, 1] * z + ph[i, 1]) for i in range(6)) / 6
            es, ez = min(1, (S - abs(s)) / .38), min(1, (L / 2 - abs(v) * L / 2) / .38); e = math.sqrt(1 - (1 - es) ** 2) * math.sqrt(1 - (1 - ez) ** 2)
            T = snow * (1 + .35 * o) * (.85 + .3 * abs(u)); out = (.14 + .10 * o) * (1 - es) ** .5 if es < 1 else 0; oz = (.10 + .08 * o) * (1 - ez) ** .5 * np.sign(v) if ez < 1 else 0
            r = math.sqrt(s * s + .5) - .7 * math.exp(-abs(s)) * .9; nxn = math.sin(a) * math.tanh(s / .5); ss = np.sign(s) * (abs(s) + out)
            P.append((ss * math.cos(a) + nxn * T * e, ridge + th / math.cos(a) - max(0, r) * math.sin(a) + T * e * math.cos(a) - (.10 if e == 0 else .0) - (.05 * (1 - es) if es < 1 else 0), z + oz))
    m.poly(P, [(j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1, j * (nx + 1) + i + 1) for j in range(nz) for i in range(nx)], SNOW, angle=80)
    return under


def chimney(m, x, y, z, h, lod, w=.85):
    m.box(x, y, z, w, h, w, STONE, div=.6 if lod == 0 else 0, skip='-y'); m.box(x, y + h, z, w + .25, .12, w + .25, CONC, bevel=.02)
    if lod == 0:
        for sx in (-1, 1):
            for sz in (-1, 1): m.box(x + sx * w * .36, y + h + .12, z + sz * w * .36, .14, .28, .14, STONE)
        m.box(x, y + h + .4, z, w + .3, .07, w + .3, STONE)
    with m.at(x, y + h + (.47 if lod == 0 else .12), z): m.pillow(w + .3, w + .3, .26, SNOW, 6 if lod == 0 else 3, 6 if lod == 0 else 3, r=.3, noise=.03, lip=.03)
    m.anchor('smoke', x, y + h + .6, z)


def lantern(m, x, y, z, lod=0):
    m.box(x, y, z, .13, .2, .13, WARM); m.box(x, y + .2, z, .2, .05, .2, DARK); m.anchor('glow', x, y + .1, z, .5, 0)
    if lod == 0: m.box(x, y - .03, z, .17, .03, .17, DARK); m.tube([(x, y + .25, z), (x, y + .36, z + .05), (x, y + .36, z + .25)], .015, DARK, 5)


def balcony(m, w, y, z, depth, lod, plank=BOARD(color=(.8, .72, .62)), posts=(), sides=True, h=1.0):
    """Deck whose inner edge is at z, extending towards -z."""
    m.box(0, y - .16, z - depth / 2, w, .16, depth, BEAM, div=1.5 if lod == 0 else 0, grain='x')
    if lod == 0:
        for x in np.linspace(-w / 2 + .3, w / 2 - .3, max(3, int(w / 2))): m.box(x, y - .38, z - depth / 2 + .1, .16, .22, depth + .1, BEAM, bevel=.015)
    runs = [((-w / 2, z - depth), (w / 2, z - depth))] + ([((-w / 2, z), (-w / 2, z - depth)), ((w / 2, z - depth), (w / 2, z))] if sides else [])
    for (ax, az), (bx, bz) in runs:
        L = math.hypot(bx - ax, bz - az); ry = math.degrees(math.atan2(-(bz - az), bx - ax))
        with m.at((ax + bx) / 2, y, (az + bz) / 2, ry=ry):
            m.box(0, h - .08, 0, L + .1, .08, .14, BEAM, bevel=.015 if lod == 0 else 0)
            if lod == 0:
                m.box(0, .08, 0, L, .07, .06, BEAM); m.box(0, h - .22, 0, L, .07, .06, BEAM); n = max(2, round(L / .24))
                for i in range(n):
                    x = -L / 2 + L * (i + .5) / n; ww = L / n * .8; pts = [(-ww / 2, .02), (ww / 2, .02), (ww / 2, .3), (ww * .27, .42), (ww / 2, .54), (ww / 2, h - .1), (-ww / 2, h - .1), (-ww / 2, .54), (-ww * .27, .42), (-ww / 2, .3)]
                    m.poly([(x + p, q, -.035) for p, q in pts], [tuple(range(9, -1, -1))], plank, grain='y'); m.poly([(x + p, q, .0) for p, q in pts], [tuple(range(10))], plank, grain='y')
                m.pillow(L, .16, .07, SNOW, 8, 3, r=.06, noise=.015, lip=.01) if False else m.box(0, h, 0, L, .055, .12, SNOW, bevel=.025)
            else: m.box(0, .05, 0, L, h - .15, .04, plank, grain='y')
    for x, top in posts: m.box(x, y, z - depth + .08, .16, top - y, .16, BEAM, bevel=.02 if lod == 0 else 0)


def logs(m, x, y, z, w, h, d, lod):
    if lod: return m.box(x, y, z, w, h, d, BEAM)
    r = .085; rows = int(h / (r * 1.8)); cols = int(w / (r * 2)); m.box(x, y, z + .08, w - .05, h - .08, d - .16, BEAM(color=(.35, .3, .25)))
    for s in (-1, 1): m.box(x + s * (w / 2 + .03), y - .05, z, .08, h + .18, d + .04, BEAM)
    m.box(x, y + h + .02, z, w + .2, .05, d + .12, BOARD(color=(.6, .55, .5))); m.box(x, y + h + .07, z, w + .22, .12, d + .14, SNOW, bevel=.05)
    for j in range(rows):
        for i in range(cols - j % 2):
            cx = x - w / 2 + r + (i + .5 * (j % 2)) * 2 * r; cy = y + r + j * r * 1.8; e = m.rng.uniform(-.05, .05); q = r * m.rng.uniform(.8, 1.02); n = 6; ph = m.rng.random() * 6
            ring = [(cx + q * math.cos(ph + 6.2832 * k / n), cy + q * math.sin(ph + 6.2832 * k / n)) for k in range(n)]
            m.poly([(a, b, z - d / 2 + e) for a, b in ring], [tuple(range(n - 1, -1, -1))], BOARD(color=tuple(np.array([.85, .75, .6]) * m.rng.uniform(.7, 1.1))))
            m.poly([(a, b, z - d / 2 + e) for a, b in ring] + [(a, b, z) for a, b in ring], [(k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n)], BEAM(color=(.5, .42, .36)))


def door(m, x, y, w, h, lod, mat=BOARD(color=srgb('#8a5a3a'))):
    m.box(x, y, -.03, w, h, .06, mat, grain='y', skip='+z')
    if lod == 0:
        for s in (-1, 1): m.box(x + s * (w / 2 + .07), y, -.05, .14, h + .14, .1, BEAM, skip='+z')
        m.box(x, y + h, -.05, w, .14, .1, BEAM, skip='+z'); pane(m, x, y + h * .55, w * .5, h * .3, 0, -.065); m.box(x + w * .36, y + h * .45, -.09, .03, .2, .06, STEEL)


def chalet(lod, v=0):
    """v 0: classic two-storey chalet; 1: larger, deeper, new timber; 2: small old mazot."""
    m = Mesh(f'chalet{v}', 10 + v); w, d, base, eave, pitch = [(9.4, 9.0, 2.5, 4.9, 24), (12.6, 11.4, 2.7, 7.4, 22), (5.6, 6.0, .9, 3.0, 28)][v]
    side, front = [(1.35, 1.7), (1.5, 2.0), (.9, 1.1)][v]; t = math.tan(math.radians(pitch)); top = lambda x: eave + (w / 2 - abs(x)) * t
    ny, nx = (3, 8) if lod == 0 else (1, 2); up = [PLANK, BOARD, PLANK(color=(.8, .78, .76))][v]; b = .12
    sh = [Mat('boards', srgb('#9c3a2c'), tint=True), Mat('boards', srgb('#5d7a5e'), tint=True), Mat('boards', srgb('#7a4a34'))][v]
    m.box(0, -3.2, 0, w, base + 3.2, d, STONE, div=1.3 if lod == 0 else 0, skip='-y')                       # stone base, buried deep enough for any slope
    m.box(0, base - .02, 0, w + 2 * b, .22, d + 2 * b, BEAM, div=2.5 if lod == 0 else 0)
    for ry, W, D, tp in ((0, w, d, top), (180, w, d, top), (90, d, w, lambda x: eave), (-90, d, w, lambda x: eave)):
        with m.at(ry=ry): wall(m, W + 2 * b, base, tp, up, -D / 2 - b, nx, ny)
    under = gable_roof(m, w + 2 * b, d + 2 * b, eave, pitch, side, front, lod, [.5, .55, .42][v], v)
    if lod == 0:                                                                                              # corner posts with crossed log ends
        for sx in (-1, 1):
            for sz in (-1, 1):
                X, Z = sx * (w / 2 + b), sz * (d / 2 + b); m.box(X, base + .2, Z, .24, eave - base - .25, .24, BEAM, bevel=.02)
    f = -d / 2 - b
    if v < 2:
        yb = base + .12; m_posts = [(x, under(x) - .3) for x in (-w / 2 + .1, w / 2 - .1)]
        with m.at(0, 0, 0): balcony(m, w + .3, yb, f, 1.35, lod, posts=m_posts)
        for x in ((-.31 * w, 0, .31 * w) if v == 0 else (-.36 * w, -.13 * w, .13 * w, .36 * w)):
            with m.at(x, 0, f): window(m, 0, yb + (.12 if abs(x) < .2 * w else .75), 1.25, 1.95 if abs(x) < .2 * w else 1.25, lod, shutters=sh, sill=abs(x) > .2 * w)
        if v == 1:
            with m.at(0, 0, 0): balcony(m, w * .62, yb + 2.65, f, 1.1, lod)
            for x in (-.2 * w, 0, .2 * w):
                with m.at(x, 0, f): window(m, 0, yb + 2.8, 1.2, 1.8, lod, shutters=sh, sill=False)
            with m.at(0, 0, f): window(m, 0, yb + 5.05, 1.1, .8, lod, sill=False)
        else:
            with m.at(0, 0, f): window(m, 0, yb + 2.75, .9, .8, lod, shutters=sh)
        g = -d / 2                                                                                          # ground floor in the stone base
        with m.at(-w * .28, 0, g): door(m, 0, 0, 1.05, 2.05, lod); lantern(m, .95, 1.75, -.18, lod); lantern(m, -.95, 1.75, -.18, lod)
        with m.at(w * .22, 0, g): m.box(0, 0, -.04, 2.7, 2.15, .08, BOARD(color=srgb('#7b5a42')), grain='y', skip='+z'); m.box(0, 2.15, -.07, 3.1, .24, .16, BEAM, skip='+z')
        if lod == 0: m.box(-w * .28, -.3, g - .6, 1.7, .32, 1.2, CONC, bevel=.02); logs(m, w / 2 + .32, 0, -.8, .01, .01, .01, 1)
        with m.at(w / 2 + b, 0, 0, ry=-90): logs(m, -1.2, .0, -.36, 2.6, 1.35, .6, lod)
        for ry, W, D in ((90, d, w), (-90, d, w)):
            for x in (-.27 * W, .27 * W):
                with m.at(ry=ry):
                    with m.at(x, 0, -D / 2 - b): window(m, 0, base + .95, 1.0, 1.15, lod, shutters=sh)
                    if v == 1:
                        with m.at(x, 0, -D / 2 - b): window(m, 0, base + 3.4, 1.0, 1.0, lod, shutters=sh)
                    with m.at(x, 0, -D / 2): window(m, 0, 1.15, .8, .6, lod, grid=(2, 1))
        with m.at(ry=180):
            for x in (-.25 * w, .25 * w):
                with m.at(x, 0, -d / 2 - b): window(m, 0, base + .95, 1.0, 1.15, lod, shutters=sh)
        chimney(m, w * .2, under(w * .2) - .2, d * .14, 1.75, lod)
    else:
        with m.at(0, 0, f): door(m, -.9, base + .2, .95, 1.85, lod); window(m, 1.2, base + .85, .8, .8, lod, shutters=sh); window(m, 0, base + 2.75, .5, .5, lod, grid=(1, 1), sill=False)
        with m.at(-.9, 0, f): m.box(0, base - .1, -.5, 1.5, .1, 1.0, BEAM); m.box(0, base * .45, -1.15, 1.4, .1, .35, BEAM); lantern(m, .85, base + 1.6, -.16, lod)
        for ry in (90, -90):
            with m.at(ry=ry):
                with m.at(.8, 0, -w / 2 - b): window(m, 0, base + .8, .8, .8, lod, shutters=sh)
        with m.at(-w / 2 - b, 0, 0, ry=90): logs(m, -.6, .9, -.32, 2.2, 1.1, .5, lod)
        chimney(m, w * .2, under(w * .2) - .2, d * .18, 1.1, lod, .55)
    if lod == 0:                                                                                              # wind-blown snow banked against the walls
        for ry, W, D in ((180, w, d), (90, d, w), (-90, d, w)):
            with m.at(ry=ry):
                with m.at(0, -.55, -D / 2 - .5): m.pillow(W - .2, 2.6, .95, SNOW, 12, 6, r=.8, noise=.12, lip=.0, seed=ry + 400)
    return m


# ---- terrace furniture ----------------------------------------------------------------------------------------------
def table(m, lod):
    if lod: m.box(0, .72, 0, 2, .06, .8, BOARD); m.box(0, .42, -.62, 2, .05, .28, BOARD); m.box(0, .42, .62, 2, .05, .28, BOARD); return
    for i in range(4): m.box(0, .70, -.3 + .2 * i, 2.1, .045, .185, BOARD)
    for s in (-1, 1):
        for i in range(2): m.box(0, .42, s * (.55 + .16 * i), 2.1, .04, .145, BOARD)
        m.box(s * .75, .36, 0, .07, .07, 1.5, BEAM); m.box(s * .75, 0, .34, .07, .82, .07, BEAM, rx=-22); m.box(s * .75, 0, -.34, .07, .82, .07, BEAM, rx=22)
    for i in range(3): m.lathe([(.035, 0), (.04, .16), (.015, .2), (.015, .24)], Mat('glass', srgb('#7a5a20'), rough=2), 6) if False else None


def parasol(m, lod, color):
    c = Mat('fabric', color); m.cyl((0, 0, 0), (0, 2.55, 0), .03, WHITE, 6); n = 8; m.box(0, 0, 0, .55, .1, .55, CONC, bevel=.02)
    ring = lambda r, y, q=0: [(r * math.sin(6.2832 * k / n), y - (q if k % 1 else 0), r * math.cos(6.2832 * k / n)) for k in range(n)]
    m.loft([ring(1.55, 2.0), ring(1.52, 2.2), ring(.75, 2.45), ring(.05, 2.62)], c, 20, (False, False)); m.poly(ring(1.52, 2.17) + [(0, 2.5, 0)], [((k + 1) % n, k, n) for k in range(n)], c)
    if lod == 0: m.loft([ring(1.35, 2.27), ring(.8, 2.52), ring(.05, 2.70)], SNOW, 80, (False, False))


def deckchair(m, color):
    for s in (-1, 1): m.box(s * .3, .05, 0, .04, .04, 1.25, BOARD, rx=-24); m.box(s * .3, .0, -.1, .04, .04, .95, BOARD, rx=30)
    c = Mat('fabric', color); f = lambda u, v: ((u - .5) * .56, .24 + .55 * v ** 1.6 - .16 * math.sin(math.pi * v), -.5 + 1.15 * v)
    P = [f(i, j / 6) for j in range(7) for i in range(2)]; F = [(2 * j, 2 * j + 2, 2 * j + 3, 2 * j + 1) for j in range(6)]; m.poly(P, F, c, 80); m.poly(P, [q[::-1] for q in F], c, 80)


def skis(m, x, y, z, color, tilt=0, lod=0, length=1.72):
    """A pair standing upright, tips up."""
    with m.at(x, y, z, rx=tilt):
        for s in (-1, 1):
            c = Mat('plain', color, rough=.35); P = [(0, 0, 0), (0, length * .92, 0), (0, length, -.07)]
            for a, b in zip(P, P[1:]):
                w1, w2 = (.05, .05) if b is not P[-1] else (.05, .025); z0 = s * .025
                q = [(-w1, a[1], a[2] * s + z0), (w1, a[1], a[2] * s + z0), (w2, b[1], b[2] * s + z0), (-w2, b[1], b[2] * s + z0)]; m.poly(q, [(0, 1, 2, 3), (3, 2, 1, 0)], c)
            if lod == 0: m.box(0, length * .42, s * .055, .07, .30, .05, DARK)


SKI_COLORS = ["#b8142c", "#1f4377", "#c99a1c", "#17191d", "#c9cbce", "#2a6f5a", "#a9481f", "#23262c"]


def skirack(m, n, lod):
    """Wooden rack of n places along x."""
    L = n * .16 + .3
    for s in (-1, 1): m.box(s * L / 2, 0, 0, .1, 1.0, .1, BEAM); m.box(s * L / 2, 0, .35, .08, 1.05, .08, BEAM, rx=-18)
    m.box(0, .86, -.02, L, .09, .06, BEAM); m.box(0, .2, .1, L, .08, .06, BEAM)
    for i in range(n):
        if m.rng.random() < .85: skis(m, -L / 2 + .25 + i * .16, -.03, -.06 + m.rng.uniform(-.02, .02), srgb(SKI_COLORS[m.rng.integers(8)]), 10 + m.rng.uniform(-2, 2), lod, m.rng.uniform(1.55, 1.85))


def restaurant(lod):
    m = Mesh('restaurant', 21); w, d, base, eave, pitch = 15.0, 13.0, 3.0, 5.9, 20; t = math.tan(math.radians(pitch)); top = lambda x: eave + (w / 2 - abs(x)) * t; b = .12
    ny, nx = (3, 10) if lod == 0 else (1, 2)
    m.box(0, -3.5, 0, w, base + 3.5, d, STONE, div=1.5 if lod == 0 else 0, skip='-y'); m.box(0, base - .02, 0, w + .3, .26, d + .3, BEAM, div=3 if lod == 0 else 0)
    for ry, W, D, tp in ((0, w, d, top), (180, w, d, top), (90, d, w, lambda x: eave), (-90, d, w, lambda x: eave)):
        with m.at(ry=ry): wall(m, W + 2 * b, base, tp, PLANK, -D / 2 - b, nx, ny)
    under = gable_roof(m, w + 2 * b, d + 2 * b, eave, pitch, 1.6, 2.6, lod, .6, 7)
    f = -d / 2 - b; sh = Mat('boards', srgb('#a5362a'))
    for i in range(5):                                                                                       # glazed gable: tall bays between posts
        x = (i - 2) * 2.0; h = 2.35 + (2 - abs(i - 2)) * .62
        with m.at(x, 0, f): window(m, 0, base + .3, 1.72, h, lod, cell=[0, 1, 5, 4, 2][i], grid=(2, 3), sill=False, frame=BEAM)
        if lod == 0 and i: m.box(x - 1.0, base + .25, f - .09, .2, h + .4, .18, BEAM, bevel=.02)
    for x in (-.41 * w, .41 * w):
        with m.at(x, 0, f): window(m, 0, base + .95, 1.1, 1.3, lod, shutters=sh)
    balcony(m, w + .3, base + .12, f, 1.5, lod, posts=[(x, under(x) - .3) for x in (-w / 2 + .1, w / 2 - .1)])
    g = -d / 2
    for x in (-5.4, -3.2, 3.2, 5.4):
        with m.at(x, 0, g): window(m, 0, .75, 1.5, 1.5, lod, grid=(2, 2), frame=BEAM)
    with m.at(0, 0, g): door(m, -.6, .3, 1.1, 2.2, lod); door(m, .6, .3, 1.1, 2.2, lod); [lantern(m, s * 1.6, 2.0, -.2, lod) for s in (-1, 1)]
    for ry, W, D in ((90, d, w), (-90, d, w), (180, w, d)):
        for x in (-.32 * W, 0, .32 * W):
            with m.at(ry=ry):
                with m.at(x, 0, -D / 2 - b): window(m, 0, base + .95, 1.15, 1.3, lod, shutters=sh)
                with m.at(x, 0, -D / 2): window(m, 0, 1.2, .9, .8, lod, grid=(2, 1))
    chimney(m, w * .22, under(w * .22) - .2, 1.5, 1.9, lod, 1.1); chimney(m, -w * .3, under(w * .3) - .2, 3.5, 1.6, lod, .8)
    m.anchor('sign', 0, base - .95 + .12, f - 1.62, 7.2, .8)
    # terrace
    D, W, z = 8.5, 17.0, g - 1.2 - 4.25; m.box(0, .02, z + .6, W, .3, D + 1.2, BOARD(color=(.8, .74, .68)), div=2.2 if lod == 0 else 0, grain='x'); m.box(0, -2.5, z + .6, W - .3, 2.55, D + .9, DARK, skip='+y-y')
    y = .32
    for (ax, az), (bx, bz) in (((-W / 2, z + D / 2), (-W / 2, z - D / 2)), ((-W / 2, z - D / 2), (-2, z - D / 2)), ((2, z - D / 2), (W / 2, z - D / 2)), ((W / 2, z - D / 2), (W / 2, z + D / 2))):
        L = math.hypot(bx - ax, bz - az)
        with m.at((ax + bx) / 2, y, (az + bz) / 2, ry=math.degrees(math.atan2(-(bz - az), bx - ax))):
            m.box(0, .95, 0, L, .07, .12, BEAM, bevel=.012 if lod == 0 else 0)
            if lod == 0:
                for x in np.linspace(-L / 2, L / 2, max(2, round(L / 1.7)) + 1): m.box(x, 0, 0, .1, .98, .1, BEAM)
                for q in (.25, .5, .72): m.box(0, q, 0, L, .04, .05, BOARD, skip='-x+x')
                m.box(0, 1.02, 0, L, .06, .11, SNOW, bevel=.025)
            else: m.box(0, .25, 0, L, .5, .04, BOARD)
    k = 0; col = [srgb('#c22b2b'), srgb('#ece4d2')]
    for i, x in enumerate((-6.6, -3.4, 3.4, 6.6)):
        for j, zz in enumerate((z - 2.4, z + 1.6)):
            with m.at(x, y, zz, ry=m.rng.uniform(-6, 6)):
                table(m, lod)
                if (i + j) % 2 == 0:
                    with m.at(0, 0, 0): parasol(m, lod, col[k % 2]); k += 1
            m.anchor('seat', x - .5, y + .42, zz - .62, ry=180); m.anchor('seat', x + .5, y + .42, zz + .62, ry=0); m.anchor('seat', x + .5, y + .42, zz - .62, ry=180)
    if lod == 0:
        for i, x in enumerate((-1.6, -.5, .6, 1.7)):
            with m.at(x, y, z + .3, ry=m.rng.uniform(-12, 12)): deckchair(m, [srgb('#1c3f6e'), srgb('#c22b2b')][i % 2])
    for s in (-1, 1):
        with m.at(s * 5.2, 0, z - D / 2 - 1.6): skirack(m, 16 if lod == 0 else 8, lod)
    m.box(0, -.1, z - D / 2 - .35, 3.8, .28, .6, BOARD)
    m.anchor('stand', -1.2, y, z - 2.2, ry=30); m.anchor('stand', .2, y, z - 2.6, ry=200); m.anchor('stand', 1.4, y, z + 2.6, ry=150); m.anchor('menu', 2.6, .1, z - D / 2 - .7, .7, 1.1)
    if lod == 0:
        for ry, WW, DD in ((180, w, d), (90, d, w), (-90, d, w)):
            with m.at(ry=ry):
                with m.at(0, -.6, -DD / 2 - .5): m.pillow(WW - .2, 2.8, 1.1, SNOW, 12, 6, r=.9, noise=.12, lip=0, seed=ry + 500)
    return m


def hut(lod):
    """Ski patrol / first-aid hut."""
    m = Mesh('hut', 31); w, d, eave, pitch = 4.2, 3.4, 2.45, 16; t = math.tan(math.radians(pitch)); top = lambda x: eave + (w / 2 - abs(x)) * t; red = Mat('boards', srgb('#d8443a'))
    m.box(0, -2, 0, w + .2, 2.15, d + .2, CONC, skip='-y')
    for ry, W, D, tp in ((0, w, d, top), (180, w, d, top), (90, d, w, lambda x: eave), (-90, d, w, lambda x: eave)):
        with m.at(ry=ry): wall(m, W, .12, tp, red, -D / 2, 5 if lod == 0 else 1, 3 if lod == 0 else 1, 'y')
    if lod == 0:
        for sx in (-1, 1):
            for sz in (-1, 1): m.box(sx * w / 2, .12, sz * d / 2, .14, eave - .1, .14, BEAM(color=srgb('#f1ede4')))
    gable_roof(m, w, d, eave, pitch, .45, .75, lod, .38, 3)
    with m.at(0, 0, -d / 2): door(m, -1.0, .15, .9, 1.95, lod, Mat('boards', srgb('#f1ede4'))); window(m, .85, 1.05, 1.5, .85, lod, cell=0, frame=BEAM(color=srgb('#f1ede4'))); lantern(m, -.25, 1.85, -.16, lod)
    with m.at(ry=90):
        with m.at(0, 0, -w / 2): window(m, 0, 1.05, 1.0, .8, lod, cell=5, frame=BEAM(color=srgb('#f1ede4')))
    m.anchor('sign', 0, eave + .05, -d / 2 - .72, 1.9, .34); m.anchor('cross', -w / 2 - .02, 1.1, 0, .9, .9, 90)
    m.box(-1.0, -.1, -d / 2 - .55, 1.2, .26, 1.0, BEAM)
    if lod == 0:
        with m.at(w / 2 + .25, 0, .4, ry=0): skis(m, 0, 0, 0, srgb('#e4002b'), 0); skis(m, 0, 0, .3, srgb('#1d1f24'), 0)
        for ry, W, D in ((180, w, d), (-90, d, w)):
            with m.at(ry=ry):
                with m.at(0, -.45, -D / 2 - .35): m.pillow(W - .1, 2.0, .8, SNOW, 9, 5, r=.6, noise=.1, lip=0, seed=ry + 600)
    return m


def superellipse(rx, ry, n, e=3.0, cy=0.0):
    out = []
    for k in range(n):
        a = 2 * math.pi * (k + .5) / n; c, s = math.cos(a), math.sin(a); out.append((rx * np.sign(c) * abs(c) ** (2 / e), cy + ry * np.sign(s) * abs(s) ** (2 / e)))
    return out


def station(lod):
    """Detachable-lift terminal. The line leaves towards -z; the cable enters the shell at (+-2.9, 4.75, -9.5)."""
    m = Mesh('station', 41); n = 20 if lod == 0 else 10; shell = Mat('plain', srgb('#d9dde0'), rough=.45); band = GLASS; H = 4.75
    prof = [(-10.6, .55, .5), (-10.2, .82, .72), (-9.2, .97, .92), (-7, 1, 1), (0, 1, 1), (6.5, 1, 1), (8.8, .96, .93), (10.0, .82, .76), (10.6, .55, .52)]
    if lod: prof = [prof[i] for i in (0, 2, 5, 6, 8)]
    rings = [[(x, y, z) for x, y in superellipse(4.15 * a, 1.35 * b, n, 3.4, H + .75)] for z, a, b in prof]; k = n * 2
    P = [np.asarray(r, float) for r in rings]; F1, F2 = [], []; A = np.concatenate(P)
    for i in range(len(P) - 1):
        for q in range(n):
            r = (q + 1) % n; f = (i * n + q, i * n + r, (i + 1) * n + r, (i + 1) * n + q); c = A[list(f)].mean(0); (F2 if (abs(c[1] - H - .75) < .42 and abs(c[0]) > 3 and abs(c[2]) < 8) else F1).append(f[::-1] if False else f)
    m.poly(A, F1, shell, 40); m.poly(A, F2, band(emit='window') if False else band, 40)
    m.poly(P[0], [tuple(range(n - 1, -1, -1))], DARK); m.poly(P[-1], [tuple(range(n))], shell)
    m.box(0, H - 1.15, 0, 6.6, .75, 17, DARK, div=2.5 if lod == 0 else 0)                                      # mechanics under the shell
    for s in (-1, 1): m.box(s * 2.9, H - .28, -.5, .18, .16, 19.5, STEEL); m.box(s * 4.18, H - .55, 0, .10, .22, 16, Mat('plain', srgb('#c8102e'), rough=.5), bevel=.02 if lod == 0 else 0)
    for z in (-5.4, 5.6):
        m.box(0, -3, z, 1.5, H + 2.1, 1.1, CONC, bevel=.06 if lod == 0 else 0, div=0); m.box(0, H - 1.6, z, 4.6, .55, .9, STEEL, bevel=.03 if lod == 0 else 0)
    if lod == 0:
        ring = 28; R = 2.9                                                                                    # bullwheel, visible from below at the back
        m.tube([(R * math.sin(6.2832 * i / ring), H - .1, 6.2 + R * math.cos(6.2832 * i / ring)) for i in range(ring)], .13, Mat('plain', srgb('#e3b21c'), rough=.5), 6, closed=True)
        for i in range(8): a = 6.2832 * i / 8; m.box(math.sin(a) * R / 2, H - .2, 6.2 + math.cos(a) * R / 2, .16, .2, R, Mat('plain', srgb('#e3b21c'), rough=.5), ry=math.degrees(a))
        for s in (-1, 1):
            for z in np.arange(-8, 8, .8): m.cyl((s * 2.9 - .09, H - .02, z), (s * 2.9 + .09, H - .02, z), .13, Mat('rubber'), 8)
    with m.at(0, H + 1.86, 0): m.pillow(6.4, 18.8, .5, SNOW, 10 if lod == 0 else 4, 16 if lod == 0 else 5, r=.9, noise=.1, lip=.1, seed=4)
    # operator's cabin and platform furniture
    with m.at(6.6, 0, -2.5):
        m.box(0, -2, 0, 2.6, 2.15, 3.4, CONC, skip='-y'); m.box(0, .15, 0, 2.4, 2.35, 3.2, SHEET(color=srgb('#8b2a2a')), div=1.2 if lod == 0 else 0, grain='y'); m.box(0, 2.5, 0, 2.9, .14, 3.7, SHEET)
        with m.at(0, 2.64, 0): m.pillow(2.9, 3.7, .36, SNOW, 7 if lod == 0 else 3, 7 if lod == 0 else 3, r=.4, noise=.06, lip=.08, seed=6)
        for ry, D, W in ((90, 1.2, 2.4), (0, 1.6, 1.6)):
            with m.at(ry=ry):
                with m.at(0, 0, -D): window(m, 0, 1.0, W, 1.1, lod, cell=0 if ry else 4, frame=DARK, grid=(3 if ry else 2, 1), sill=False)
    if lod == 0:
        for x in (-2.4, -1.45, -.5, .45, 1.4, 2.35):                                                            # boarding gates
            m.cyl((x, 0, -9.2), (x, 1.05, -9.2), .035, STEEL, 6); m.box(x, .75, -9.2, .22, .3, .12, Mat('plain', srgb('#1c3f6e'), rough=.5), bevel=.02); m.cyl((x, .82, -9.2), (x + .7, .82, -9.2), .02, Mat('plain', srgb('#e4002b')), 5)
        for s in (-1, 1):
            for z in np.arange(-17, -9.5, 1.8): m.cyl((s * 3.6, 0, z), (s * 3.6, 1.05, z), .035, STEEL, 6)
            m.cyl((s * 3.6, 1.0, -16.9), (s * 3.6, 1.0, -9.7), .025, STEEL, 5); m.cyl((s * 3.6, .55, -16.9), (s * 3.6, .55, -9.7), .02, STEEL, 5)
    for s in (-1, 1): m.anchor('name', s * 4.24, H + .42, 0, 7.5, .68, -90 * s)
    m.anchor('front', 0, H + 1.2, -10.65, 3.0, .7, 0); m.anchor('cable', 2.9, H, -10.4); m.anchor('stand', 5.2, 0, -4.6, ry=80)
    for i in range(7): m.anchor('queue', -2.6 + (i * 1.37) % 5.4, 0, -11 - i * .85, ry=180 + (i * 53) % 40 - 20)
    return m


def gstation(lod):
    """Gondola station: glazed hall on a concrete base, opening towards -z."""
    m = Mesh('gstation', 43); w, d, h = 13.0, 20.0, 7.4; clad = SHEET(color=srgb('#5a6066')); k = 0 if lod else 2.2
    m.box(0, -4, 0, w + .4, 4.9, d + .4, CONC, div=k, skip='-y')
    m.box(-w / 2, .9, 0, .25, h - .9, d, clad, div=k, grain='y'); m.box(w / 2, .9, 0, .25, h - .9, d, clad, div=k, grain='y'); m.box(0, .9, d / 2, w, h - .9, .25, PLANK, div=k)
    m.box(0, h - 1.5, -d / 2, w, 1.5, .3, PLANK, div=k); m.box(0, h - 1.6, 0, w - .3, .1, d - .3, DARK)
    for s in (-1, 1): m.box(s * (w / 2 - .4), .9, -d / 2, .8, h - 2.4, .35, PLANK, grain='y'); m.box(s * (w / 2 - .5), .9, -d / 2 - 1.6, .32, h - .9, .32, BEAM, bevel=.03 if lod == 0 else 0)
    m.box(0, .9, 0, w - .5, .02, d - .5, CONC(color=(.6, .6, .6)))
    for s in (-1, 1):                                                                                         # strip windows
        with m.at(ry=-90 * s):
            for i in range(6):
                with m.at((i - 2.5) * 3.1, 0, -w / 2 - .13): window(m, 0, 3.4, 2.8, 1.7, lod, frame=DARK, grid=(3, 1), sill=False, cell=[0, 2, 4, 1, 7, 5][i])
    m.box(0, h, -1.2, w + 2.2, .4, d + 3.6, BEAM, div=k * 1.6); 
    with m.at(0, h + .4, -1.2): m.pillow(w + 2.2, d + 3.6, .6, SNOW, 12 if lod == 0 else 4, 16 if lod == 0 else 5, r=.7, noise=.12, lip=.16, seed=8)
    for s in (-1, 1): m.box(s * 2.9, 5.2, -1.5, .2, .2, d, STEEL)
    if lod == 0:
        R = 2.9; m.tube([(R * math.sin(6.2832 * i / 28), 5.1, 5 + R * math.cos(6.2832 * i / 28)) for i in range(28)], .13, Mat('plain', srgb('#e3b21c'), rough=.5), 6, closed=True)
        for i in range(5): m.box(0, .9 - i * .18, -d / 2 - .5 - i * .32, 5.0, .18, .4, CONC)
        for x in np.linspace(-5, 5, 3): m.box(x, 5.75, -2, .7, .06, .7, Mat('plain', srgb('#fff2d8'), emit='lamp'))
    m.anchor('sign', 0, h - 1.15, -d / 2 - .18, 8.5, .8); m.anchor('cable', 2.9, 5.35, -d / 2); m.anchor('glow', 0, 5.2, -d / 2 + 2, 2.5)
    for i in range(6): m.anchor('queue', -3 + (i * 1.7) % 6, 0, -d / 2 - 4 - i * .9, ry=180 + (i * 47) % 40 - 20)
    return m


MODELS = {'chalet0': lambda l: chalet(l, 0), 'chalet1': lambda l: chalet(l, 1), 'chalet2': lambda l: chalet(l, 2), 'restaurant': restaurant, 'hut': hut, 'station': station, 'gstation': gstation}
