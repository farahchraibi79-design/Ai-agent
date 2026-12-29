"""Snow groomer, snow guns, floodlight mast."""
import math
import numpy as np
from mesh import Mat, Mesh, srgb
from buildings import STEEL, CONC, SNOW, DARK, GLASS, WHITE

RED = Mat('plain', srgb('#c3161f'), rough=.4); BLACK = Mat('plain', srgb('#15171a'), rough=.6); RUB = Mat('rubber'); LAMP = Mat('plain', srgb('#fff6e0'), emit='lamp'); GALV = Mat('steel', rough=1.1, metal=.5); ALU = Mat('steel', (1.05, 1.05, 1.05), rough=.7, metal=.6)


def groomer(lod):
    m = Mesh('groomer', 8); L0 = lod == 0; b = .05 if L0 else 0
    for s in (-1, 1):                                                       # tracks: a loop with cleats
        x = s * 1.55; prof = [(-2.35, .62), (-2.1, .22), (-1.7, .03), (1.75, .03), (2.2, .25), (2.4, .68), (2.15, 1.02), (1.7, 1.1), (-1.75, 1.1), (-2.15, .98)]
        ins = [(z * .955, .57 + (y - .57) * .86) for z, y in prof]; n = len(prof); w = .62
        P = [(x + sx * w, y, z) for z, y in prof for sx in (-1, 1)] + [(x + sx * w, y, z) for z, y in ins for sx in (-1, 1)]
        F = []
        for i in range(n):
            j = (i + 1) % n; F += [(2 * i, 2 * j, 2 * j + 1, 2 * i + 1)]; o = 2 * n; F += [(o + 2 * i, o + 2 * i + 1, o + 2 * j + 1, o + 2 * j)]; F += [(2 * i + 1, 2 * j + 1, o + 2 * j + 1, o + 2 * i + 1), (2 * i, o + 2 * i, o + 2 * j, 2 * j)]
        m.poly(P, F, RUB, angle=30)
        if L0:
            per = [np.array(p) for p in prof]; seg = [np.linalg.norm(per[(i + 1) % n] - per[i]) for i in range(n)]; tot = sum(seg); N = 34
            for k in range(N):
                d = tot * k / N; i = 0
                while d > seg[i]: d -= seg[i]; i += 1
                a, c = per[i], per[(i + 1) % n]; t = (c - a) / seg[i]; p = a + t * d; m.box(x, p[1] - .045, p[0], 1.36, .09, .075, ALU(color=(.55, .56, .58)), rx=math.degrees(math.atan2(-t[1], t[0])), skip='')
            for z in (-1.75, -.9, 0, .9, 1.75): m.cyl((x - .35, .5, z), (x + .35, .5, z), .38, BLACK, 14); m.cyl((x + s * .30, .5, z), (x + s * .38, .5, z), .16, ALU, 8)
        else: m.box(x, .2, 0, 1.0, .75, 3.6, BLACK)
    m.box(0, .5, .1, 2.0, .75, 4.3, BLACK); m.box(0, 1.12, 1.1, 2.7, .28, 2.5, RED, bevel=b)                          # chassis, load deck
    m.box(0, 1.4, 1.35, 1.9, .52, 1.7, RED, bevel=.08 if L0 else 0); m.box(0, 1.92, 1.2, 1.3, .1, .9, BLACK)              # engine cover
    f = lambda x0, y0, z0, x1, y1, z1: [(-x0, y0, z0), (x0, y0, z0), (x1, y1, z1), (-x1, y1, z1)]
    # cab: tapered glasshouse
    lo, mid, hi = [(-1.18, 1.15, -1.75), (1.18, 1.15, -1.75), (1.18, 1.15, .1), (-1.18, 1.15, .1)], [(-1.2, 1.62, -1.98), (1.2, 1.62, -1.98), (1.2, 1.62, .18), (-1.2, 1.62, .18)], [(-1.02, 2.62, -1.42), (1.02, 2.62, -1.42), (1.02, 2.62, .05), (-1.02, 2.62, .05)]
    ring = lambda A, B, mat, k=0: [m.poly([A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]], [(3, 2, 1, 0) if False else (0, 1, 2, 3)][:1], mat, angle=5) for i in range(4)]
    fl = lambda A: [A[i] for i in (1, 0, 3, 2)]
    ring(fl(lo), fl(mid), RED); ring(fl(mid), fl(hi), GLASS); m.poly(hi, [(3, 2, 1, 0)], RED)
    if L0:
        for i in range(4):
            a, c = np.array(mid[i]), np.array(hi[i]); m.tube([a, c], .05, RED, 6)
        for A in (mid, hi): m.tube([np.array(p) for p in A], .045, RED, 6, closed=True)
        m.tube([(-.06, 1.62, -1.99), (-.05, 2.62, -1.43)], .02, BLACK, 5); m.box(0, 2.62, -.7, 2.16, .10, 1.65, RED, bevel=.04)
        for s in (-1, 1): m.tube([(s * 1.15, 1.7, -1.9), (s * 1.62, 1.85, -2.05)], .02, BLACK, 5); m.box(s * 1.66, 1.75, -2.05, .2, .42, .08, BLACK, bevel=.02); m.cyl((s * .7, 1.92, .9), (s * .7, 2.75, .95), .05, ALU, 8)
        m.box(.45, 1.62, -.75, .5, .8, .16, BLACK, bevel=.04); m.box(.45, 1.55, -.95, .5, .14, .5, BLACK, bevel=.04)      # seat
        with m.at(.45, 1.75, -.92): m.lathe([(.05, .0), (.19, .06), (.21, .4), (.12, .52), (.06, .54), (.12, .60), (.13, .74), (.05, .84), (0, .85)], Mat('fabric', srgb('#22314a')), 8)
    for x in (-.85, -.5, .5, .85): m.box(x, 2.72, -1.5, .2, .13, .12, LAMP)                                                 # light bar
    for x in (-.8, .8): m.box(x, 2.72, .12, .2, .13, .1, LAMP); m.box(x, 1.42, -2.02, .24, .14, .06, LAMP)
    m.lathe([(.09, 2.70), (.09, 2.86), (.05, 2.92), (0, 2.93)], Mat('plain', srgb('#ff8a12'), emit='amber'), 8)
    # blade with curved mouldboard and wings
    seg = [(-.10, .0), (.0, .12), (.06, .42), (.02, .75), (-.10, 1.02), (-.2, 1.1)]
    def blade(x0, x1, z0, z1):
        P = [(x, y, z + dz) for dz, y in seg for x, z in ((x0, z0), (x1, z1))]; F = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(seg) - 1)]
        m.poly(P, F, RED, 60); m.poly(P, [q[::-1] for q in F], RED, 60)
    blade(-1.5, 1.5, -3.3, -3.3); blade(1.5, 2.3, -3.3, -3.75); blade(-2.3, -1.5, -3.75, -3.3)
    m.box(0, .02, -3.44, 3.0, .05, .3, ALU)
    for s in (-1, 1): m.tube([(s * .7, .55, -2.0), (s * .8, .45, -3.25)], .08, BLACK, 6); m.tube([(s * .35, .95, -1.9), (s * .4, .85, -3.25)], .05, ALU, 6)
    with m.at(0, 0, -3.85): m.pillow(4.2, .9, .5, SNOW, 10 if L0 else 4, 4, r=.4, noise=.12, lip=0, seed=2)
    # tiller and finisher
    m.box(0, .22, 3.35, 4.7, .52, .7, BLACK, bevel=b); m.box(0, .12, 3.95, 4.8, .06, .85, RUB, rx=8); m.box(0, .74, 3.3, 4.3, .08, .5, RED)
    for s in (-1, 1): m.tube([(s * .6, .8, 2.2), (s * .7, .6, 3.2)], .07, BLACK, 6)
    m.anchor('glow', 0, 2.78, -1.6, 2.2); m.anchor('beacon', 0, 2.85, 0, .9); m.anchor('exhaust', .7, 2.8, .95)
    return m


def fangun(lod):
    """Fan snow gun on a short tower, blowing towards -z."""
    m = Mesh('fangun', 9); n = 18 if lod == 0 else 8; blue = Mat('plain', srgb('#dfe3e6'), rough=.45); trim = Mat('plain', srgb('#1f57a4'), rough=.45)
    m.tube([(0, -2, 0), (0, 2.6, 0)], [.16, .13], GALV, 10 if lod == 0 else 6); m.box(0, .2, .3, .55, .95, .38, trim, bevel=.03 if lod == 0 else 0)
    with m.at(0, 3.15, 0, rx=14):
        prof = [(.95, .40), (.9, .47), (.55, .50), (0, .47), (-.55, .42), (-.62, .44), (-.75, .44), (-.75, .36)]
        ring = lambda z, r: [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for k in range(n)]
        m.loft([ring(z, r) for z, r in prof[:5]][::-1], blue, 40, (False, True)); m.loft([ring(z, r) for z, r in prof[4:]][::-1], trim, 40, (False, False)); m.poly(ring(-.7, .37), [tuple(range(n - 1, -1, -1))], BLACK)
        if lod == 0:
            for k in range(16): a = 2 * math.pi * k / 16; m.box(.40 * math.cos(a), .40 * math.sin(a) - .02, -.78, .035, .035, .05, ALU)
            m.tube([(-.55, -.1, .1), (-.55, -.55, .1), (.55, -.55, .1), (.55, -.1, .1)], .04, GALV, 6)
        m.anchor('jet', 0, 0, -.9)
    m.box(0, .15, 0, .5, 1.75, .5, Mat('fabric', srgb('#d3202c'), rough=.8), bevel=.06 if lod == 0 else 0, grain='y')
    return m


def lance(lod):
    """Nine metre snow lance leaning over the piste (towards -z)."""
    m = Mesh('lance', 10); m.tube([(0, -2, 0), (0, 1.5, 0)], .09, GALV, 8 if lod == 0 else 5); m.tube([(0, 1.3, .35), (0, 9.2, -2.6)], [.055, .035], ALU, 7 if lod == 0 else 4)
    m.box(0, 1.05, .1, .26, .5, .34, Mat('plain', srgb('#1f57a4'), rough=.5), bevel=.03 if lod == 0 else 0)
    if lod == 0: m.tube([(0, 1.4, .1), (.18, .6, .3), (.25, -.1, .4)], .035, BLACK, 6); m.cyl((0, 9.1, -2.56), (0, 9.42, -2.68), .07, ALU, 8); m.tube([(0, .4, -.1), (0, 4.2, -.62)], .03, GALV, 6)
    m.box(0, .1, 0, .42, 1.6, .42, Mat('fabric', srgb('#d3202c'), rough=.8), bevel=.05 if lod == 0 else 0, grain='y'); m.anchor('jet', 0, 9.4, -2.7)
    return m


def flood(lod):
    """Floodlight mast, lamps aimed towards -z and down."""
    m = Mesh('flood', 11); m.tube([(0, -2.5, 0), (0, 11.4, 0)], [.15, .075], GALV, 10 if lod == 0 else 5); m.box(0, 11.0, -.05, 2.6, .1, .1, GALV)
    for x in (-1.0, 0, 1.0):
        with m.at(x, 11.05, -.2, rx=-38):
            m.box(0, 0, 0, .62, .5, .12, Mat('plain', srgb('#2a2e33'), rough=.5), bevel=.02 if lod == 0 else 0)
            m.quad([(.27, .04, -.066), (-.27, .04, -.066), (-.27, .46, -.066), (.27, .46, -.066)], Mat('plain', srgb('#f4f8ff'), emit='lamp'))
            if lod == 0:
                for i in range(5): m.box(-.22 + .11 * i, .03, .09, .015, .44, .07, BLACK)
    m.box(0, .8, .15, .3, .6, .2, Mat('plain', srgb('#8b9096')), bevel=.02 if lod == 0 else 0); m.anchor('glow', 0, 11.25, -.35, 3.4)
    m.box(0, .1, 0, .46, 1.7, .46, Mat('fabric', srgb('#d3202c'), rough=.8), bevel=.06 if lod == 0 else 0, grain='y')
    return m


MODELS = {'groomer': groomer, 'fangun': fangun, 'lance': lance, 'flood': flood}
