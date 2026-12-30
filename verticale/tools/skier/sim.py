"""Step 1: boots and gloves as colliders, then the trousers and the jacket draped over the skier in his stance."""
import sys, time
import numpy as np
import body, cloth, garments as G, gear as g
from topo import *

BUILD = G.BUILD
MID = .55
CUFF = {'jacket': lambda c: 1 if c[1] > 1.4 or abs(c[0]) > .3 else 0, 'trousers': lambda c: 1 if c[1] > .8 else .02, 'race': lambda c: 1}


def cached(name, make):
    import os; p = f'{BUILD}/{name}.npz'
    if os.path.exists(p): z = np.load(p); return [z[f'a{i}'] for i in range(len(z.files))]
    r = make(); np.savez(p, **{f'a{i}': a for i, a in enumerate(r)}); return r


def colliders(B, M, under):
    bf = B.base.f[B.base.faces('body')]; bs = B.pose_from_a(B.v, B.w, M); n = normals(bs, bf); V, T = [bs + n * under], [tris(bf)]; o = len(bs)
    parts = [(cached('boot_shell_lo', lambda: g.boot_shell(h=.004)), G.place_boot), (cached('boot_cuff_lo', lambda: g.boot_cuff(h=.004)), G.place_boot), (cached('glove_lo', lambda: g.glove(h=.004)), G.place_hand)]
    for (v, f), put in parts:
        v = v + normals(v, f) * (.005 if put is G.place_boot else .002)
        for s in 'LR': V.append(put(M, s, v)); T.append(tris(f if s == 'R' else f[:, ::-1]) + o); o += len(v)
    return np.concatenate(V), np.concatenate(T)


def drape(B, M, which, col, seconds=(1.6, .5), arm=1.08, leg=1.05, trunk=1.0, amp=.025, size=.05, grow=1.0, seed=5, bend=2., **o):
    """Coarse grid first (large folds), then once refined."""
    v, f, w = G.patterns(B)[which]; S = Subdiv(f, len(v)); v, w, f = S(v), S(w), S.f; C = G.Collider(*col); x = G.relax_over(B.pose_from_a(v, w, M), f, C, .004, 6, k=.3); first = x
    for l, sec in enumerate(seconds):
        if l: S = Subdiv(f, len(v)); v, w, x, first, f = S(v), S(w), S(x), S(first), S.f
        pins = np.zeros(len(v)); t = time.time()
        near = np.zeros(len(v))
        for b in boundary_loops(f): pins[b] = CUFF[which](v[b].mean(0)); near[b] = 1
        Sm, _ = smoother(f, len(v))
        for _ in range(3 * 2 ** l): near = np.maximum(near, .9 * (Sm @ near))
        start = np.where((pins >= 1)[:, None], first, x); k = 4 ** (1 - l); cord = np.ones(len(v))
        if which == 'jacket':   # elastic drawcord in the hem
            for b in boundary_loops(f):
                if v[b][:, 1].mean() < 1: cord[b] = .86
        x, s = cloth.simulate(start, G.longer(B, v, w, arm, leg) * grow * [1, trunk, 1], f, col, pins, seconds=sec, scale=G.pucker(v, amp, size, seed) * cord, bend=bend * k * (1 - (.93 if which == 'trousers' else .55) * np.clip(near * 1.3 - .2, 0, 1)), self_radius=.006 * 2 ** (1 - l), **{**dict(gravity=(0, -9.8, 4), damping=5, noise=3e-4), **o}); print(which, len(v), 'residual speed', round(s, 3), round(time.time() - t, 1), 's', flush=True)
    return x, f, w, v


def hood_pattern(n=20):
    """Hood as sewn: a helmet-sized shell open at the front. Quads and A-pose positions around the head; row 0 is the neck seam."""
    u, k = np.meshgrid(np.linspace(-1, 1, n + 1), np.linspace(-1, 1, n + 1), indexing='ij'); c = np.array([0, 1.715, -.030]); a = np.sqrt(np.clip(1 - k ** 2 / 2, 0, 1)); x, y = u * a, k * np.sqrt(np.clip(1 - u ** 2 / 2, 0, 1)); r = np.hypot(x, y); r = np.maximum(r, 1e-9); q = (np.abs(u) ** 6 + np.abs(k) ** 6) ** (1 / 6) / np.maximum(np.maximum(np.abs(u), np.abs(k)), 1e-9); ang = r / np.where(k > 0, q, 1) * 1.85; s = np.sin(ang) / r
    v = np.stack([x * s * .150, y * s * .150, np.cos(ang) * .150], 2) + c; seam = k < -.999; th = u[seam] * 1.75; v[seam] = np.stack([np.sin(th) * .098, 1.515 - .030 * np.cos(th) * -1 - .012, -.035 + np.cos(th) * .092], 1)
    low = np.clip((k + 1) / .45, 0, 1)[..., None]; base = v[:, :1]; v = v * low ** .8 + (base + (v - base) * low) * (1 - low ** .8); idx = np.arange((n + 1) ** 2).reshape(n + 1, n + 1); f = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], 2).reshape(-1, 4); return v.reshape(-1, 3), f, idx[:, 0]


def drape_hood(B, M, col, jacket, **o):
    """Lets the empty hood fall on the back of the jacket."""
    v, f, seam = hood_pattern(); w = np.zeros((len(v), len(body.NAMES))); w[:, body.INDEX['chest']] = .8; w[:, body.INDEX['neck']] = .2
    R, t = M['chest']; Rn, tn = M['neck']; put = lambda p: (p - B.apos['chest']) @ R.T + t; x = put(v); jv, jf = jacket; jn = normals(jv, jf); _, _, q, n, d = cloth.locate(x[seam], jv, tris(jf), .08, None); x[seam] = q + n * .004; pat = v; first = x
    for l, sec, pull in ((0, 1.0, 16), (0, 1.0, 5), (1, .6, 4)):   # thrown back by the wind, then settling
        if l: S = Subdiv(f, len(v)); v, w, x, first, f, pat = S(v), S(w), S(x), S(first), S.f, S(pat); seam = np.nonzero(np.abs(S(np.isin(np.arange(S.nv), seam).astype(float)) - 1) < 1e-6)[0]
        pins = np.zeros(len(v)); pins[seam] = 1; start = np.where((pins >= 1)[:, None], first, x); near = np.zeros(len(v)); near[boundary_loops(f)[0]] = 1
        x, s = cloth.simulate(start, pat, f, col, pins, seconds=sec, bend=1.1 * 4 ** (1 - l) * (1 - .3 * near), self_radius=.007 * 2 ** (1 - l), scale=G.pucker(v, .05, .05, 9) * (1 - .07 * near), **{**dict(gravity=(0, -9.8, pull), damping=4, noise=1e-3, offset=.004), **o}); print('hood', len(v), round(s, 3), flush=True)
    return x, f, w, v


def cloth_collider(V, F): return G.Collider(np.concatenate(V), np.concatenate(F))


def tuck_jacket(B, M, T, seconds=1.4, trunk=1.0, cord=.90, low=.74, seed=5, front_z=-.045, sides=60, hide=.36, **o):
    """The draped jacket (jacket_sim.npz) carried into the tuck T by its bones, then let fall there: gravity and the wind of the speed lay it on the back, the drawcord closes it over the hips.
    Same vertices as jacket_sim.npz; sleeves and collar stay where the bones put them, since the arms are somewhere else in every tuck and every grab."""
    z = np.load(f'{BUILD}/jacket_sim.npz'); f, w, v = z['f'], z['w'], z['rest']; x = body.skin(z['v'], w, M, T); arm = w[:, [i for i, n in enumerate(body.NAMES) if n.startswith(('upperarm', 'forearm', 'hand'))]].sum(1)
    bf = B.base.f[B.base.faces('body')]; bs = B.pose_from_a(B.v, B.w, T); V, F = [bs + normals(bs, bf) * .006], [tris(bf)]; o_ = len(bs)
    jv, jf, jw = G.jacket_pattern(B); jv = G.relax_over(jv, jf, G.Collider(B.v, bf), lambda p: G.ease_jacket(p) * .40, 40); S = Subdiv(jf, len(jv)); mid = B.pose_from_a(S(jv), S(G.smooth_weights(jw, jf, 6)), T); c = S(jv)[S.f].mean(1); mf = tris(S.f[(np.abs(c[:, 0]) < .43) & (c[:, 1] > .93)]); V.append(mid); F.append(mf + o_); o_ += len(mid)      # the fleece
    t = np.load(f'{BUILD}/trousers_sim.npz'); tv = body.skin(t['v'], t['w'], M, T); V.append(tv + normals(tv, t['f']) * .004); F.append(tris(t['f']) + o_)
    pins = np.clip((arm - .25) / .5, 0, 1) * .98; pins[v[:, 1] > 1.52] = 1; cordk = np.ones(len(v)); near = np.zeros(len(v))
    for b in boundary_loops(f):
        near[b] = 1
        if v[b][:, 1].mean() < 1: cordk[b] = cord
    front = np.clip((front_z - v[:, 2]) / .05, 0, 1) * np.clip((1.24 - v[:, 1]) / .10, 0, 1); pins = np.maximum(pins, front * .98); pins[(arm > .97) | (front >= 1)] = 1; Sm, _ = smoother(f, len(v))      # the front stays caught between belly and thighs
    for _ in range(6): near = np.maximum(near, .9 * (Sm @ near))
    x, s = cloth.simulate(x, G.longer(B, v, w, 1.14, 1.05) * [1, trunk, 1], f, (np.concatenate(V), np.concatenate(F)), pins, seconds=seconds, scale=G.pucker(v, .045, .04, seed) * cordk * np.interp(v[:, 1], [1.02, 1.24], [low, 1]), bend=.5 * (1 - .55 * np.clip(near * 1.3 - .2, 0, 1)), self_radius=.003, **{**dict(gravity=(0, -9.8, 0), damping=5, noise=2e-4), **o}); print('tuck', len(v), 'residual speed', round(s, 3), flush=True)
    k = lambda a, b, t: (lambda u: u * u * (3 - 2 * u))(np.clip((t - a) / (b - a), 0, 1)); side = (k(.09, .15, np.abs(v[:, 0])) * k(1.36, 1.24, v[:, 1]) * k(.6, .2, arm))[:, None]; C = cloth_collider(V, F)      # what the front keeps back stacks up in fins beside the waist: pressed flat
    x[:, 0] *= 1 - hide * k(-.02, -.07, v[:, 2]) * k(1.17, 1.07, v[:, 1])      # and its hem, crumpled in the fold of the hip, stays out of sight
    for _ in range(sides): x = x + side * .7 * (Sm @ x - x); _, n, d = C.nearest(x, .03); x = x + side * n * np.where(np.abs(d) < .03, np.maximum(.005 - d, 0), 0)[:, None]
    return x


if __name__ == '__main__':
    B = body.Body(); M = B.bind(); t = time.time(); col = colliders(B, M, .006); only = sys.argv[1] if len(sys.argv) > 1 else ''; extra = eval('dict(' + (sys.argv[2] if len(sys.argv) > 2 else '') + ')'); tag = extra.pop('tag', '')
    if only in ('', 'trousers'): x, f, w, r = drape(B, M, 'trousers', col, **extra); np.savez(f'{BUILD}/trousers{tag}_sim.npz', v=x, f=f, w=w, rest=r)
    if only in ('', 'race'): x, f, w, r = drape(B, M, 'race', colliders(B, M, .0015), **{**dict(seconds=(.8, .5), arm=1.0, leg=1.0, grow=.985, amp=.012, size=.05, stretch=3e-4, shear=2e-3, bend=.35, gravity=(0, -6, 2)), **extra}); np.savez(f'{BUILD}/race{tag}_sim.npz', v=x, f=f, w=w, rest=r)
    if only in ('', 'jacket'):
        # a fleece under the shell fills the hollows of the body
        v, f, w = G.jacket_pattern(B); bf = B.base.f[B.base.faces('body')]; v = G.relax_over(v, f, G.Collider(B.v, bf), lambda p: G.ease_jacket(p) * MID, 40); S = Subdiv(f, len(v)); mid = B.pose_from_a(S(v), S(G.smooth_weights(w, f, 6)), M); keep = np.abs(S(v)[S.f].mean(1)[:, 0]) < .43; keep &= S(v)[S.f].mean(1)[:, 1] > .93; mf = tris(S.f[keep]); col = (np.concatenate([col[0], mid]), np.concatenate([col[1], mf + len(col[0])]))
        z = np.load(f'{BUILD}/trousers_sim.npz'); col = (np.concatenate([col[0], z['v'] + normals(z['v'], z['f']) * .002]), np.concatenate([col[1], tris(z['f']) + len(col[0])]))
        x, f, w, r = drape(B, M, 'jacket', col, **{**dict(wind=(0, 0, 1), wind_k=15, arm=1.14, trunk=1.08, bend=.4, amp=.055, size=.04), **extra}); np.savez(f'{BUILD}/jacket{tag}_sim.npz', v=x, f=f, w=w, rest=r)
    if only in ('', 'hood'):
        z = np.load(f'{BUILD}/jacket_sim.npz'); jv, jf = z['v'], z['f']; hv, hf = cached('helmet_lo', lambda: g.helmet(h=.003)); R, tt = M['head']; bf = tris(B.base.f[B.base.faces('body')]); bv = B.pose_from_a(B.v, B.w, M); V = [jv + normals(jv, jf) * .002, hv @ R.T + tt, bv]; T = [tris(jf), tris(hf) + len(jv), bf + len(jv) + len(hv)]
        x, f, w, r = drape_hood(B, M, (np.concatenate(V), np.concatenate(T)), (jv, jf), **extra); np.savez(f'{BUILD}/hood{tag}_sim.npz', v=x, f=f, w=w, rest=r)
    if only in ('', 'tuck'): np.savez(f'{BUILD}/tuck{tag}_sim.npz', v=tuck_jacket(B, M, B.tuck(), **extra))
    print(round(time.time() - t, 1), 's')
