"""Ropeway hardware: pylon mast, footing, sheave head, detachable four-seat chair, gondola cabin."""
import math
import numpy as np
from mesh import Mat, Mesh, srgb
from buildings import STEEL, CONC, SNOW, DARK, GLASS, superellipse, skis, SKI_COLORS

GALV = Mat('steel', rough=1.1, metal=.55); RUB = Mat('rubber'); PAD = Mat('fabric', srgb('#23272e'), rough=.95); YEL = Mat('plain', srgb('#e0a91c'), rough=.6)


def mast(lod):
    """Tubular mast hanging from its top (y = 0) 26 m down; the surplus is buried."""
    m = Mesh('mast', 3); m.tube([(0, -26, 0), (0, -9, 0), (0, 0, 0)], [.52, .44, .31], GALV, 16 if lod == 0 else 8)
    if lod == 0:
        for s in (-1, 1): m.box(s * .2, -20, .56, .05, 19.6, .05, GALV)
        for y in np.arange(-19.8, -.6, .42): m.box(0, y, .56, .4, .035, .035, GALV, skip='-x+x')
        for y in (-13, -6.5): m.tube([(0, y, 0), (0, y + .16, 0)], .56, GALV, 14)
        for y in np.arange(-18, -1, 1.5): m.box(-.2, y, .46, .04, .05, .2, GALV, skip='+z-z'); m.box(.2, y, .46, .04, .05, .2, GALV, skip='+z-z')
    return m


def footing(lod):
    """Concrete base, crash mats and the snow collar at ground level."""
    m = Mesh('footing', 4); m.box(0, -2.5, 0, 1.9, 2.75, 1.9, CONC, bevel=.05 if lod == 0 else 0)
    mat = Mat('fabric', srgb('#d3202c'), rough=.8, tint=True); n = 8 if lod == 0 else 6
    for k in range(n):                                                     # upright foam mattresses strapped round the mast
        a = 2 * math.pi * k / n; w = 2 * .68 * math.tan(math.pi / n)
        m.box(.72 * math.sin(a), .22, .72 * math.cos(a), w * .97, 2.0, .24, mat, bevel=.05 if lod == 0 else 0, ry=math.degrees(a), grain='y')
    if lod == 0:
        for y in (.7, 1.7): m.tube([(.86 * math.sin(2 * math.pi * (k + .5) / n) * 1.03, y, .86 * math.cos(2 * math.pi * (k + .5) / n) * 1.03) for k in range(n)], .035, DARK, 4, closed=True)
    with m.at(0, -.65, 0): m.pillow(4.6, 4.6, 1.05, SNOW, 9 if lod == 0 else 4, 9 if lod == 0 else 4, r=1.0, noise=.1, lip=0, seed=5)
    return m


def head(lod):
    """Cross-arm with two sheave trains. The cable runs along z at (+-2.9, 0.62)."""
    m = Mesh('head', 5); b = .02 if lod == 0 else 0
    m.poly([(-3.0, .02, -.16), (3.0, .02, -.16), (3.0, .34, -.16), (.6, .5, -.16), (-.6, .5, -.16), (-3.0, .34, -.16)] + [(-3.0, .02, .16), (3.0, .02, .16), (3.0, .34, .16), (.6, .5, .16), (-.6, .5, .16), (-3.0, .34, .16)],
           [(5, 4, 3, 2, 1, 0), (6, 7, 8, 9, 10, 11), (0, 1, 7, 6), (1, 2, 8, 7), (2, 3, 9, 8), (3, 4, 10, 9), (4, 5, 11, 10), (5, 0, 6, 11)], GALV, angle=5)
    m.box(0, -.35, 0, .8, .5, .8, GALV, bevel=b)
    for s in (-1, 1):
        x = s * 2.9
        if lod == 0:
            for q in (-.13, .13): m.box(x + q, .16, 0, .035, .2, 3.3, GALV, bevel=.01)
            for i in range(8):
                z = -1.5 + i * 3.0 / 7; m.cyl((x - .06, .36, z), (x + .06, .36, z), .19, RUB, 12); m.cyl((x - .15, .36, z), (x + .15, .36, z), .05, YEL, 6)
            m.box(x + s * .62, -.05, 0, .55, .05, 3.7, Mat('steel', (.6, .62, .64), metal=.5)); m.box(x + s * .36, .0, 0, .05, .1, 3.7, GALV)
            for z in (-1.8, 0, 1.8): m.box(x + s * .88, 0, z, .045, 1.05, .045, GALV)
            for y in (.5, 1.02): m.box(x + s * .88, y, 0, .04, .04, 3.65, GALV)
            m.box(x, 1.3, -.05, .1, .1, 1.5, GALV); m.box(x - s * .5, .3, 0, .1, 1.1, .1, GALV); m.box(x - s * .25, 1.3, 0, .6, .1, .1, GALV)
            m.box(x + s * .62, 0, 0, .5, .05, 3.5, SNOW, bevel=.02)
        else: m.box(x, .2, 0, .3, .34, 3.3, RUB); m.box(x + s * .62, -.05, 0, .55, .08, 3.7, GALV); m.box(x + s * .88, .95, 0, .05, .06, 3.6, GALV)
    if lod == 0:
        m.box(0, .5, 0, .12, .75, .12, GALV); m.box(-1.6, .36, 0, 2.4, .1, .26, SNOW, bevel=.04); m.box(1.5, .37, 0, 2.2, .08, .26, SNOW, bevel=.03)
    m.anchor('plate', 0, -1.35, -.45, .62, .62)
    return m


def chair(lod):
    """Detachable four-seater. Origin at the rope grip, travelling towards -z."""
    m = Mesh('chair', 6); arm = Mat('plain', srgb('#c9ced2'), rough=.45, metal=.2); n = 10 if lod == 0 else 5
    if lod == 0:
        m.box(0, -.16, 0, .2, .26, .62, Mat('steel', (.55, .57, .6), metal=.7), bevel=.03)
        for z in (-.2, .2): m.cyl((-.16, .02, z), (.16, .02, z), .07, RUB, 8)
    m.tube([(0, -.1, 0), (.24, -.35, 0), (.30, -.9, 0), (.30, -1.75, .06), (.16, -2.1, .1), (0, -2.2, .1)] if lod == 0 else [(0, -.1, 0), (.3, -.7, 0), (0, -2.2, .1)], .055, arm, n)
    W = 2.16; T = -2.2; S = -3.42                                          # width, top frame, seat height
    m.tube([(-W / 2 - .1, S - .02, .34), (-W / 2 - .12, S + .6, .36), (-W / 2 - .02, T - .06, .14), (-W / 2 + .25, T, .1), (W / 2 - .25, T, .1), (W / 2 + .02, T - .06, .14), (W / 2 + .12, S + .6, .36), (W / 2 + .1, S - .02, .34)], .04, arm, 8 if lod == 0 else 4)
    if lod == 0: m.tube([(-W / 2 - .1, S, .34), (-W / 2 - .1, S - .06, -.05), (W / 2 + .1, S - .06, -.05), (W / 2 + .1, S, .34)], .03, arm, 6)
    for i in range(4 if lod == 0 else 1):
        w = W / 4 if lod == 0 else W; x = (-W / 2 + w * (i + .5)) if lod == 0 else 0; b = .035 if lod == 0 else 0
        m.box(x, S - .05, .06, w - .03, .1, .5, PAD, bevel=b, rx=4); m.box(x, S + .06, .34, w - .03, .56, .08, PAD, bevel=b, rx=8)
    if lod == 0:                                                             # restraint bar (up when empty would need another mesh: always down) with foot rests
        for s in (-1, 1): m.tube([(s * (W / 2 + .08), S + .62, .34), (s * (W / 2 + .04), S + .42, -.1), (s * (W / 2 - .02), S + .28, -.42)], .022, YEL, 6)
        m.tube([(-W / 2 + .02, S + .28, -.42), (W / 2 - .02, S + .28, -.42)], .03, PAD, 8)
        for x in (-W / 4, W / 4): m.tube([(x, S + .28, -.42), (x, S - .15, -.55), (x, S - .52, -.52)], .02, arm, 6); m.tube([(x - .42, S - .52, -.52), (x + .42, S - .52, -.52)], .022, RUB, 6)
        m.anchor('plate', 0, S + .30, .43, .3, .22, 180)
    for i in range(4): m.anchor('seat', -W / 2 + W / 4 * (i + .5), S + .05, .05)
    return m


def cabin(lod):
    """Ten-seat gondola cabin. Origin at the rope grip."""
    m = Mesh('cabin', 7); arm = Mat('steel', rough=.9, metal=.6); n = 20 if lod == 0 else 10; body = Mat('plain', srgb('#d9dcdf'), rough=.35, tint=True); T = -2.15
    m.tube([(0, -.05, 0), (.18, -.3, 0), (.18, -1.6, 0), (0, T + .1, 0)], .06, arm, 8 if lod == 0 else 4)
    prof = [(0, .80, .9), (.12, .95, 1.03), (.75, 1.0, 1.1), (.82, 1.0, 1.1), (1.72, .93, 1.02), (1.78, .93, 1.02), (2.05, .80, .88), (2.15, .55, .62)]
    if lod: prof = [prof[i] for i in (0, 3, 5, 7)]
    y0 = T - 2.15; rings = [np.array([(x, y0 + h, z) for x, z in superellipse(a, b, n, 3.6)])[::-1] for h, a, b in prof]
    A = np.concatenate(rings); wall, glass, roof = [], [], []
    for i in range(len(rings) - 1):
        for q in range(n):
            r = (q + 1) % n; f = (i * n + q, i * n + r, (i + 1) * n + r, (i + 1) * n + q); lo, hi = prof[i][0], prof[i + 1][0]; (glass if .8 < (lo + hi) / 2 < 1.75 and hi - lo > .3 else wall).append(f)
    m.poly(A, wall, body, 40); m.poly(A, glass, GLASS(color=(1.6, 1.7, 1.9)), 40); m.poly(rings[0], [tuple(range(n - 1, -1, -1))], DARK); m.poly(rings[-1], [tuple(range(n))], body)
    if lod == 0:
        for k in range(0, n, 5): q = A[3 * n + k], A[4 * n + k]; m.tube([q[0] * 1.004, q[1] * 1.004], .022, DARK, 5)
        for s in (-1, 1): m.box(s * 1.01, y0 + .16, 0, .02, 1.9, .03, DARK); m.box(s * 1.02, y0 + .28, -.62, .12, .45, .5, DARK, bevel=.03); m.box(s * 1.02, y0 + .28, .62, .12, .45, .5, DARK, bevel=.03)
        for s in (-1, 1):
            for z in (-.75, -.6, -.45, .5, .65):
                if m.rng.random() < .7: skis(m, s * 1.09, y0 + .3, z, np.array(srgb(SKI_COLORS[m.rng.integers(8)])), 0, 1, 1.7)
        m.box(0, T - .02, 0, .5, .14, .5, DARK, bevel=.03)
        with m.at(0, T + .0, 0): m.pillow(1.1, 1.25, .1, SNOW, 6, 6, r=.25, noise=.03, lip=0)
        m.box(0, y0 + .55, -.72, 1.4, .1, .35, DARK); m.box(0, y0 + .55, .72, 1.4, .1, .35, DARK)
    return m


MODELS = {'mast': mast, 'footing': footing, 'head': head, 'chair': chair, 'cabin': cabin}
