"""Jacket and trousers: patterns grown from the CC0 helper mesh, draped on the skier in his stance with the XPBD solver of cloth.c."""
import os, sys
import numpy as np
from scipy import sparse
import body as Bd
from body import NAMES, INDEX, DEG, norm, rx, ry, rz
from topo import *
from collide import Collider

BUILD = os.environ.get('SKIER_BUILD', '/tmp/claude-0/s/987117857442/scratchpad/skier/build'); os.makedirs(BUILD, exist_ok=True)


def find(v, idx, p): return idx[np.argmin(np.linalg.norm(v[idx] - p, axis=1))]


def relax_over(v, f, col, ease, it, fixed=None, k=.8, keep=0., level=None):
    """Tightens a sheet like a drum skin over the collider + ease: bridges hollows the way clothes do."""
    S, bnd = smoother(f, len(v), fixed); o = v.copy()
    for i in range(it):
        v = v + k * (S @ v - v) + keep * (o - v); c, n, d = col.nearest(v); e = ease(v) if callable(ease) else ease; push = np.maximum(e - d, 0); v = v + n * push[:, None]
        if level is not None: v[level, 1] = o[level, 1]
    return v


def even(v, f, col, it, k=.5):
    """Slides vertices tangentially to even out the quads."""
    S, _ = smoother(f, len(v))
    for i in range(it): n = normals(v, f); d = S @ v - v; v = v + k * (d - n * np.einsum('ij,ij->i', d, n)[:, None])
    return v


def smooth_weights(w, f, it, k=.6):
    S, _ = smoother(f, len(w))
    for i in range(it): w = w + k * (S @ w - w)
    return w / w.sum(1, keepdims=True)


def ring_y(v, loop, y, grow, body_v, squash=1.0):
    """New ring at height y: convex outline of the body slice (both legs) grown by `grow`, matched to the loop by polar angle."""
    from scipy.spatial import ConvexHull
    s = body_v[(np.abs(body_v[:, 1] - y) < .02) & (np.abs(body_v[:, 0]) < .3)][:, [0, 2]]; h = s[ConvexHull(s).vertices]; c = v[loop][:, [0, 2]].mean(0); c = (h.max(0) + h.min(0)) / 2
    p = v[loop]; a = np.arctan2(p[:, 2] - c[1], p[:, 0] - c[0]); out = []
    for t in a:
        d = np.array([np.cos(t), np.sin(t)]); n = np.array([-d[1], d[0]]); best = 0
        for i in range(len(h)):
            A, B = h[i] - c, h[(i + 1) % len(h)] - c; da, db = A @ n, B @ n
            if da * db <= 0 and abs(da - db) > 1e-9: q = A + (B - A) * (da / (da - db)); best = max(best, q @ d)
        out.append(c + d * (best + grow))
    return np.array([[q[0], y, q[1]] for q in out])


def jacket_pattern(B):
    """Quads, A-pose vertices and skin weights of the jacket (level 0)."""
    v, b = B.v, B.base; tf = b.f[b.faces('helper-tights')]; ti = np.unique(tf)
    mid = ti[np.abs(v[ti, 0]) < 1e-3]; a = find(v, mid[v[mid, 2] < 0], np.array([0, 1.0, -.12])); nb = np.unique(tf[(tf == a).any(1)]); c = nb[np.argmin(np.abs(v[nb, 1] - v[a, 1]) + 9 * (v[nb, 0] <= v[a, 0] + 1e-4))]
    loop = edge_loop(tf, a, c); seed = int(np.argmax(v[tf].mean(1)[:, 1])); keep = tf[split(tf, loop, seed)]
    pv, pf, src = compact(v, keep); w = B.w[src]; low = min(boundary_loops(pf), key=lambda l: pv[l][:, 1].mean() if np.abs(pv[l][:, 0]).max() < .3 and len(l) > 20 else 9)
    bv = v[b.verts('body')]; y0 = pv[low][:, 1].mean(); ys = np.linspace(y0, .865, 8)[1:]; rings = []
    for i, y in enumerate(ys):
        r = ring_y(pv, low, y, .012 + .002 * i / 7, bv); r[:, 1] = y + (pv[low][:, 1] - y0) * (1 - (i + 1) / 7) - .02 * np.clip(r[:, 2] * 8, -1, 1) * (i + 1) / 7; rings.append(r)   # slightly longer at the back
    pv, pf, hem = extrude(pv, pf, low, rings); n1 = len(pv)
    top = max(boundary_loops(pf), key=lambda l: pv[l][:, 1].mean()); c = pv[top].mean(0); d = pv[top] - c; r = []   # stand-up collar
    for i in range(1, 4): q = pv[top].copy(); q[:, 1] = np.interp(q[:, 2], [-.14, .02], [1.560, 1.600]) + .013 * (i - 1); q[:, [0, 2]] = c[[0, 2]] + d[:, [0, 2]] * (1.10 + .03 * i); q[:, 2] -= .006; r.append(q)
    pv, pf, _ = extrude(pv, pf, top, r); n2 = len(pv)
    # weights of the skirt: nearest tights weights, pelvis dominated
    from scipy.spatial import cKDTree
    t = cKDTree(v[ti]); _, i = t.query(pv[len(w):n1], 6); wn = B.w[ti[i]].mean(1); wn = wn * .30; wn[:, INDEX['pelvis']] += .70; wc = np.zeros((n2 - n1, w.shape[1])); wc[:, INDEX['neck']] = .55; wc[:, INDEX['chest']] = .45; w = np.concatenate([w, wn, wc])
    return pv, pf, w


def trousers_pattern(B):
    v, b = B.v, B.base; tf = b.f[b.faces('helper-tights')]; ti = np.unique(tf); mid = ti[np.abs(v[ti, 0]) < 1e-3]
    a = find(v, mid[v[mid, 2] < 0], np.array([0, 1.10, -.12])); nb = np.unique(tf[(tf == a).any(1)]); c = nb[np.argmin(np.abs(v[nb, 1] - v[a, 1]) + 9 * (v[nb, 0] <= v[a, 0] + 1e-4))]
    loop = edge_loop(tf, a, c); cent = v[tf].mean(1); seed = int(np.argmin(np.linalg.norm(cent - [.15, .55, -.09], axis=1))); keep = split(tf, loop, seed)
    keep = tf[keep]; cent = v[keep].mean(1)
    for s in (-1, 1):   # cut the legs above the ankle
        g = np.nonzero(cent[:, 0] * s > 0)[0]; k = ti[(v[ti, 0] * s > 0)]; p = find(v, k, np.array([s * .19, .26, -.08])); nb = np.unique(keep[(keep == p).any(1)]); q = nb[np.argmin(np.abs(v[nb, 1] - v[p, 1]) + 9 * (nb == p))]
        l = edge_loop(keep, p, q); keep = keep[split(keep, l, int(np.argmax(v[keep].mean(1)[:, 1])))]
    pv, pf, src = compact(v, keep); w = B.w[src]; loops = [l for l in boundary_loops(pf) if pv[l][:, 1].mean() < .5]
    for l in loops:
        c = pv[l].mean(0); s = np.sign(c[0]); y0 = c[1]; r = []
        for i, y in enumerate(np.linspace(y0, .03, 8)[1:]):
            d = pv[l] - c; d[:, 1] = 0; a = np.arctan2(d[:, 2], d[:, 0]); R = .081 + .010 * i / 6; q = np.stack([c[0] + s * .004 * i + np.cos(a) * R, np.full(len(l), y), c[2] + .004 * (i + 1) - .012 + np.sin(a) * R * 1.14], 1); r.append(q)
        n = len(pv); pv, pf, _ = extrude(pv, pf, l, r); wn = np.zeros((len(pv) - n, w.shape[1])); wn[:, INDEX['shin_R' if s > 0 else 'shin_L']] = 1; w = np.concatenate([w, wn])
    return pv, pf, w


def race_pattern(B):
    """Downhill suit: the whole body from the collar to the boot buckles, close to the skin, with a back protector underneath."""
    v, b = B.v, B.base; keep = b.f[b.faces('helper-tights')]; ti = np.unique(keep)
    for s in (-1, 1):
        cent = v[keep].mean(1); k = ti[(v[ti, 0] * s > 0)]; p = find(v, k, np.array([s * .19, .26, -.08])); nb = np.unique(keep[(keep == p).any(1)]); q = nb[np.argmin(np.abs(v[nb, 1] - v[p, 1]) + 9 * (nb == p))]; keep = keep[split(keep, edge_loop(keep, p, q), int(np.argmax(cent[:, 1])))]
    pv, pf, src = compact(v, keep); w = B.w[src]
    for l in [l for l in boundary_loops(pf) if pv[l][:, 1].mean() < .5]:
        c = pv[l].mean(0); s = np.sign(c[0]); d = pv[l] - c; a = np.arctan2(d[:, 2], d[:, 0]); r = []
        for i, y in enumerate(np.linspace(c[1], .075, 7)[1:]): R = np.interp(y, [.05, .12, .20, .28], [.064, .061, .060, .062]); r.append(np.stack([c[0] + s * .003 * i + np.cos(a) * R, np.full(len(l), y), c[2] + .003 * (i + 1) - .006 + np.sin(a) * R * 1.18], 1))
        n = len(pv); pv, pf, _ = extrude(pv, pf, l, r); wn = np.zeros((len(pv) - n, w.shape[1])); wn[:, INDEX['shin_R' if s > 0 else 'shin_L']] = 1; w = np.concatenate([w, wn])
    return pv, pf, w


def ease_race(v):
    x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]; plate = np.exp(-(x / .085) ** 4) * np.interp(y, [1.0, 1.06, 1.42, 1.47], [0, 1, 1, 0]) * (z > .0); return .0045 + .011 * plate + .004 * np.exp(-((y - 1.545) / .03) ** 2)


def tri(f): return np.array([[q[0], q[i], q[i + 1]] for q in f for i in range(1, len(q) - 1)])


def place_boot(M, s, v, cuff=False):
    """Boot frame -> stance (the left boot is the mirrored right one)."""
    k = 1 if s == 'R' else -1; return v * [k, 1, 1] + [M[f'foot_{s}'][1][0], 0, 0]


def place_hand(M, s, v): k = 1 if s == 'R' else -1; R, t = M[f'hand_{s}']; return (v * [k, 1, 1]) @ R.T + t


def boot_proxy(M, B, grow=0.):
    """Rough volume of the boot cuffs around the shins, so that the trousers fall over them."""
    vs, fs = [], []; n = 24
    for s in 'LR':
        R, t = M[f'shin_{s}']; L = -B.offset[f'foot_{s}'][1]; o = len(vs); rows = [(-.06, .062, .080, -.01), (0, .060, .074, 0), (.08, .058, .066, .004), (.16, .062, .070, .006), (.215, .066, .076, .008)]
        for h, a, c, z in rows:
            for k in range(n): p = 2 * np.pi * k / n; vs.append(R @ np.array([np.cos(p) * (a + grow), -L + h, z + np.sin(p) * (c + grow)]) + t)
        for i in range(len(rows) - 1):
            for k in range(n): fs.append([o + i * n + k, o + i * n + (k + 1) % n, o + (i + 1) * n + (k + 1) % n, o + (i + 1) * n + k][::-1])
        fs.append([o + k for k in range(n)]); fs.append([o + (len(rows) - 1) * n + k for k in range(n)][::-1])
    return np.array(vs), fs


def a_frames(B): return {n: (B.arot[n], B.apos[n]) for n in NAMES}


def patterns(B):
    """Relaxed A-pose garments: {'jacket': (v, f, w), 'trousers': ...}."""
    b = B.base; bf = b.f[b.faces('body')]; pv, pf = boot_proxy(a_frames(B), B); col = Collider(np.concatenate([B.v, pv]), [*bf.tolist(), *[[i + len(B.v) for i in q] for q in pf]]); out = {}
    for name, make, ease, it in (('jacket', jacket_pattern, ease_jacket, 60), ('trousers', trousers_pattern, ease_trousers, 40), ('race', race_pattern, ease_race, 10)):
        v, f, w = make(B); hem = np.array([i for l in boundary_loops(f) if v[l][:, 1].mean() < (.95 if name == 'jacket' else .3) and np.abs(v[l][:, 0]).max() < .4 for i in l])
        v = even(relax_over(v, f, col, ease, it, level=hem), f, col, 6); out[name] = (v, f, smooth_weights(w, f, 6))
    return out


def pucker(v, amp, size, seed):
    """Smooth random stretch factor per vertex: seams, padding and use make real fabric uneven."""
    r = np.random.default_rng(seed); k = r.normal(0, 1, (24, 3)) / size; return 1 + amp * np.sin(v @ k.T + r.uniform(0, 6.28, 24)).sum(1) / np.sqrt(12)


def longer(B, v, w, arm=1.0, leg=1.0):
    """Pattern with extra length along the limbs: the surplus stacks into folds at the elbows, knees and cuffs."""
    o = v.copy()
    for s in 'LR':
        for a, c, k in ((f'upperarm_{s}', f'forearm_{s}', arm), (f'forearm_{s}', f'hand_{s}', arm), (f'thigh_{s}', f'shin_{s}', leg), (f'shin_{s}', f'foot_{s}', leg)):
            p, q = B.apos[a], B.apos[c]; d = q - p; L = np.linalg.norm(d); d = d / L; side = np.sign(v[:, 0]) == np.sign(p[0]); m = side & ((np.abs(v[:, 0]) > .22) if 'arm' in a else (v[:, 1] < p[1])); t = (v - p) @ d; o += (np.clip(t, 0, L) * (k - 1) * m)[:, None] * d
    return o


def ease_jacket(v):
    y, x = v[:, 1], np.abs(v[:, 0]); arm = np.clip((x - .20) / .08, 0, 1); e = np.interp(y, [.86, .95, 1.1, 1.3, 1.42, 1.5, 1.56, 1.65], [.020, .034, .047, .040, .028, .019, .021, .024])
    return e * (1 - arm) + arm * np.interp(x, [.26, .38, .46, .50, .53], [.028, .031, .027, .023, .024])


def ease_trousers(v): return np.interp(v[:, 1], [.05, .3, .5, .7, .9, 1.0, 1.1], [.008, .022, .032, .029, .025, .016, .010])
