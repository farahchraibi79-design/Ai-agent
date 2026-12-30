"""Race infrastructure: start hut, wand, finish gantry, scoreboard, timing cells, camera tower, sign posts, flag poles."""
import math
import numpy as np
from mesh import Mat, Mesh, srgb
from buildings import PLANK, BOARD, BEAM, STEEL, CONC, SNOW, DARK, WHITE, GLASS, window, lantern, table, SHEET

NAVY = Mat('plain', srgb('#0f2036'), rough=.5); RED = Mat('plain', srgb('#c8142a'), rough=.5); ALU = Mat('steel', (1.05, 1.05, 1.05), rough=.7, metal=.6); GALV = Mat('steel', rough=1.0, metal=.55); BLACK = Mat('plain', srgb('#121418'), rough=.55)


def starthut(lod, roof=True):
    """Portal-like start house. The racer stands at the origin facing -z; the hut runs from z=-0.1 back to z=3.9.
    roof=False keeps only the low walls and the equipment, for cameras that look at the racer from behind."""
    m = Mesh('starthut', 12); L0 = lod == 0; b = .02 if L0 else 0; W, D, H = 4.0, 3.4, 3.55; zc = D / 2 - .1
    for s in (-1, 1):
        for z in (0, D / 2 - .1, D - .2): m.box(s * W / 2, -2.5, z, .22, (H if roof else .4) + 2.5, .22, BEAM, bevel=b)
        if not roof: continue
        if L0:
            for z in (D / 4 - .1, D * .75 - .1): m.box(s * W / 2, 1.2, z, .07, H - 1.2, .07, BEAM)
            for z, q in ((.42, -1), (D - .62, 1)): m.box(s * W / 2, H - .85, z, .1, 1.0, .1, BEAM, rx=45 * q)
        m.box(s * W / 2, H, zc, .22, .22, D + 1.2, BEAM, bevel=b)
    if roof:
        for z in (0, D - .2): m.box(0, H - .02, z, W + .9, .24, .2, BEAM, bevel=b)
        t = math.tan(math.radians(17)); hw = W / 2 + .65
        for s in (-1, 1):                                                                                                       # roof boards
            P = [(0, H + .22 + hw * t, -.75), (s * hw, H + .22, -.75), (s * hw, H + .22, D + .5), (0, H + .22 + hw * t, D + .5)]; F = [(0, 1, 2, 3)] if s > 0 else [(3, 2, 1, 0)]
            n = 4 if L0 else 1; P = [(s * hw * i / n, H + .22 + (hw - hw * i / n) * t, -.75 + (D + 1.25) * j / n) for j in range(n + 1) for i in range(n + 1)]; F = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
            m.poly(P, F if s > 0 else [f[::-1] for f in F], BOARD, angle=5, grain='z'); Q = [(x, y + .09, z) for x, y, z in P]; m.poly(Q, [f[::-1] for f in F] if s > 0 else F, SHEET, angle=5, grain='z')
            for z, o in ((-.75, 1), (D + .5, -1)): q = [(0, H + .31 + hw * t, z), (s * hw, H + .31, z), (s * hw, H + .13, z), (0, H + .13 + hw * t, z)]; m.poly(q, [(0, 1, 2, 3), ] if s * o > 0 else [(3, 2, 1, 0)], BEAM, grain='x')
        for z in (0, D - .2):                                                                                                    # gable infill
            for f in ((0, 1, 2), (2, 1, 0)): m.poly([(hw - .1, H + .2, z), (-hw + .1, H + .2, z), (0, H + .2 + (hw - .1) * t, z)], [f], PLANK, grain='x')
        nx, nz = (16, 10) if L0 else (6, 3); P = []; e1 = lambda n: (lambda q: np.sign(q) * (1 - (1 - abs(q)) ** 1.7))(np.linspace(-1, 1, n + 1))
        for v in e1(nz):
            for u in e1(nx):
                ex, ez = min(1, (1 - abs(u)) * hw / .3), min(1, (1 - abs(v)) * (D + 1.25) / 2 / .3); e = math.sqrt(1 - (1 - ex) ** 2) * math.sqrt(1 - (1 - ez) ** 2); T = .42 * (1 + .18 * math.sin(3 * u + 2.2 * v) + .1 * math.sin(7 * v + u))
                P.append((u * hw * (1 + .05 * (1 - ex)), H + .31 + (hw - math.sqrt((u * hw) ** 2 + .12) + .3) * t + T * e - (.10 if e == 0 else 0), D / 2 - .125 + v * (D + 1.25) / 2 * (1 + .03 * (1 - ez))))
        m.poly(P, [(j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1, j * (nx + 1) + i + 1) for j in range(nz) for i in range(nx)], SNOW, 80)
    # start posts, bench, drill rack, lanterns
    for s in (-1, 1): m.cyl((s * .43, -1.0, -.42), (s * .43, .62, -.42), .055, RED, 10 if L0 else 5); m.cyl((s * .43, .62, -.42), (s * .43, .66, -.42), .065, BLACK, 10 if L0 else 5)
    if L0:
        m.box(.43, .36, -.42, .14, .2, .16, BLACK, bevel=.02); m.tube([(.49, .4, -.4), (.8, .02, -.2), (1.6, .02, .3), (1.8, .5, .4)], .012, BLACK, 5)
        if roof:
            for s in (-1, 1): m.box(s * .9, H + .0, 1.8, .9, .05, .16, Mat('plain', srgb('#f4f6ff'), emit='lamp'))
        if roof: m.box(1.86, 1.28, .75, .05, .5, .62, BLACK, bevel=.01)                                                                  # radio panel
    m.box(1.66, 0, -.12, .07, 1.62, .07, ALU); m.box(1.66, 1.6, -.12, .72, .40, .12, BLACK, bevel=.02 if L0 else 0)               # start clock
    m.anchor('clock', 1.66, 1.8, -.185, .6, .26, 0); m.anchor('clock', 1.66, 1.8, -.055, .6, .26, 180)
    m.anchor('sign', 0, H + .34, -.78, 3.3, .62, 0); m.anchor('sign', 0, H + .34, D + .53, 3.3, .62, 180); m.anchor('starter', 1.22, 0, .15, ry=70); m.anchor('coach', -1.45, 0, 1.1, ry=-60)
    m.anchor('glow', 0, 3.2, 1.6, 1.2)
    return m


def wand(lod):
    """Start wand, pivoting around y at the origin, closed pointing towards -x."""
    m = Mesh('wand', 13); m.cyl((0, .4, 0), (0, .52, 0), .035, BLACK, 8); m.cyl((0, .46, 0), (-.84, .46, 0), .011, Mat('plain', srgb('#f2b21a'), rough=.4), 6); return m if lod == 0 else None


def truss(m, a, b, w, mat, lod, step=.55):
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; L = np.linalg.norm(d); from mesh import frame; f = frame(d); c = [f[:, 0] * sx * w / 2 + f[:, 1] * sy * w / 2 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for o in c: m.cyl(a + o, b + o, .028, mat, 6 if lod == 0 else 4, caps=False)
    n = max(1, round(L / (step if lod == 0 else step * 2.4)))
    for i in range(n):
        p, q = a + d * i / n, a + d * (i + 1) / n
        for k in range(4): s, t = c[k], c[(k + 1) % 4]; m.tube([p + (s if i % 2 else t), q + (t if i % 2 else s)], .013, mat, 3, caps=False); (m.tube([p + s, p + t], .013, mat, 3, caps=False) if lod == 0 else None)


def finish(lod):
    """Finish gantry, 15 m clear, banner anchors on both faces."""
    m = Mesh('finish', 14); X, H = 8.0, 5.0; w = .42
    for s in (-1, 1):
        truss(m, (s * X, -2, 0), (s * X, H + 1.2, 0), w, ALU, lod); truss(m, (s * X, -.6, 0), (s * X, H * .55, 2.6), .22, ALU, 1) if False else None
        m.box(s * X, -.3, 0, 1.0, 2.5, 1.0, Mat('fabric', srgb('#16335a'), rough=.8), bevel=.10 if lod == 0 else 0, grain='y', div=0)
        if lod == 0: m.tube([(s * X * 1.0 - .52, .75, -.52), (s * X + .52, .75, -.52), (s * X + .52, .75, .52), (s * X - .52, .75, .52)], .03, WHITE, 4, closed=True)
        m.anchor('pad', s * X, .1, -.515, .8, 1.9, 0); m.anchor('pad', s * X, .1, .515, .8, 1.9, 180)
    truss(m, (-X, H + 1.0, 0), (X, H + 1.0, 0), w, ALU, lod); truss(m, (-X, H - .25, 0), (X, H - .25, 0), .2, ALU, lod)
    if lod == 0:
        for x in np.linspace(-6, 6, 5): m.box(x, H + 1.28, -.1, .34, .22, .3, BLACK, bevel=.02)
        for s in (-1, 1): m.box(s * (X - .7), H + 1.3, 0, .5, .7, .45, BLACK, bevel=.03)                                               # loudspeakers
    m.anchor('banner', 0, H + .38, -.26, 15.2, 1.12, 0); m.anchor('banner', 0, H + .38, .26, 15.2, 1.12, 180); m.anchor('camera', 0, H + 1.4, 0)
    return m


def board(lod):
    """Timing board on a truss stand; the lit digits are drawn at run time on the 'screen' anchor."""
    m = Mesh('board', 15)
    for s in (-1, 1):
        truss(m, (s * 2.0, -1.5, .4), (s * 2.0, 4.6, .4), .3, ALU, lod); m.tube([(s * 2.0, 3.4, .5), (s * 2.0, -.2, 2.2)], .04, ALU, 5); m.box(s * 2.0, -.1, 1.9, .9, .45, .9, CONC, bevel=.03 if lod == 0 else 0)
    m.box(0, 2.0, 0, 5.0, 2.7, .34, BLACK, bevel=.05 if lod == 0 else 0); m.box(0, 4.75, 0, 5.0, .62, .2, NAVY, bevel=.03 if lod == 0 else 0)
    m.anchor('screen', 0, 3.35, -.175, 4.7, 2.4, 0); m.anchor('title', 0, 5.06, -.105, 4.8, .56, 0); return m


def cell(lod):
    """Photocell on its post."""
    m = Mesh('cell', 16); m.cyl((0, -1, 0), (0, .95, 0), .045, BEAM, 8 if lod == 0 else 5); m.box(0, .55, 0, .13, .22, .22, Mat('plain', srgb('#e8641b'), rough=.5), bevel=.02 if lod == 0 else 0); m.cyl((0, .66, -.11), (0, .66, -.15), .04, BLACK, 8)
    m.box(0, -.4, 0, .26, 1.0, .3, Mat('fabric', srgb('#16335a')), bevel=.04 if lod == 0 else 0); return m


def tower(lod):
    """Scaffold for the TV camera."""
    m = Mesh('tower', 17); H = 3.2; a = 1.05
    for x in (-a, a):
        for z in (-a, a): m.cyl((x, -2.5, z), (x, H + 1.15, z), .03, GALV, 6 if lod == 0 else 4)
    for y in (.35, 1.8, H - .1, H + .55, H + 1.1):
        for s in (-1, 1): m.cyl((-a, y, s * a), (a, y, s * a), .022, GALV, 5 if lod == 0 else 3); m.cyl((s * a, y, -a), (s * a, y, a), .022, GALV, 5 if lod == 0 else 3)
    if lod == 0:
        for s in (-1, 1): m.cyl((-a, .35, s * a), (a, 1.8, s * a), .018, GALV, 4); m.cyl((s * a, 1.8, -a), (s * a, H - .1, a), .018, GALV, 4)
        for i in range(8): m.cyl((-a - .0, .3 + i * .38, -.3), (-a - .0, .3 + i * .38, .3), .016, GALV, 4)
    m.box(0, H - .06, 0, 2 * a + .1, .06, 2 * a + .1, BOARD)
    m.tube([(0, H, -.25), (0, H + 1.15, -.35)], .035, BLACK, 6)
    if lod == 0:
        for k in range(3): t = 2.094 * k; m.tube([(.5 * math.sin(t), H, -.35 + .5 * math.cos(t)), (0, H + .95, -.35)], .025, BLACK, 5)
    m.box(0, H + 1.15, -.42, .26, .32, .62, BLACK, bevel=.03 if lod == 0 else 0); m.cyl((0, H + 1.31, -.72), (0, H + 1.31, -1.12), .11, BLACK, 10 if lod == 0 else 6, .13); m.box(0, H + 1.47, -.3, .1, .1, .22, BLACK)
    m.anchor('stand', 0, H, .32, ry=0); m.anchor('side', 0, H + .16, -a - .035, 2.0, .85, 0); m.anchor('side', a + .035, H + .16, 0, 2.0, .85, -90); m.anchor('side', -a - .035, H + .16, 0, 2.0, .85, 90)
    return m


def signpost(lod):
    """Rustic frame for direction boards: up to four boards between the two posts, readable from -z."""
    m = Mesh('signpost', 18); L0 = lod == 0
    for s in (-1, 1): m.cyl((s * .92, -1.8, 0), (s * .92, 3.05, 0), .085, BEAM, 10 if L0 else 5, .075)
    m.box(0, 3.0, 0, 2.5, .1, .3, BEAM, bevel=.015 if L0 else 0)
    for s in (-1, 1): m.box(0, 3.12, s * .2, 2.7, .05, .5, BOARD(color=(.6, .55, .5)), rx=s * 28)
    with m.at(0, 3.2, 0): m.pillow(2.75, .85, .3, SNOW, 10 if L0 else 4, 6 if L0 else 3, r=.3, noise=.05, lip=.03)
    for i in range(4): m.anchor('slot', 0, 2.62 - i * .56, -.1, 1.72, .5)
    return m


def flagpole(lod):
    m = Mesh('flagpole', 19); m.tube([(0, -1.5, 0), (0, 7.6, 0)], [.055, .03], WHITE, 8 if lod == 0 else 4); m.lathe([(0, 7.58), (.06, 7.64), (0, 7.7)], Mat('plain', srgb('#d9a520'), rough=.3, metal=.6), 8 if lod == 0 else 4)
    m.anchor('flag', .03, 6.0, 0, 2.1, 1.4); return m


def tent(lod):
    """Pagoda tent for the finish village."""
    m = Mesh('tent', 20); c = Mat('fabric', srgb('#e9edf2'), tint=True); L = lod == 0; a = 2.5
    for x in (-a, a):
        for z in (-a, a): m.box(x, -1.5, z, .09, 3.85, .09, ALU)
    ring = lambda r, y: [(r, y, -r), (r, y, r), (-r, y, r), (-r, y, -r)][::-1]
    m.loft([ring(a + .1, 2.15), ring(a + .1, 2.45), ring(a * .55, 3.05), ring(a * .2, 3.9), ring(.05, 4.5)], c, 20, (False, True)); m.loft([ring(a + .08, 2.15), ring(a + .08, 2.44), ring(a * .53, 3.03), ring(.05, 4.4)][::-1], c, 20, (False, False))
    m.box(0, -1.2, a, 2 * a, 3.4, .03, c, div=1.2 if L else 0); m.box(-a, -1.2, 0, .03, 3.4, 2 * a, c, div=1.2 if L else 0)
    if L:
        with m.at(0, 0, 0): table(m, 0)
        m.box(1.4, 0, 1.6, .9, .6, .6, BLACK, bevel=.03); m.box(1.4, .6, 1.6, .7, .45, .5, Mat('plain', srgb('#c8142a')), bevel=.03)
    m.anchor('stand', 1.2, 0, -.9, ry=200); m.anchor('stand', -.8, 0, .9, ry=30); m.anchor('sign', 0, 2.17, -a - .12, 4.4, .3); return m


MODELS = {'starthut': starthut, 'startopen': lambda l: starthut(l, False), 'wand': wand, 'finish': finish, 'board': board, 'cell': cell, 'tower': tower, 'signpost': signpost, 'flagpole': flagpole, 'tent': tent}
