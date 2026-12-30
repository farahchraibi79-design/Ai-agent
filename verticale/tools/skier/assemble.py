"""Step 2: low polygon meshes, UV atlases and baked textures. Each stage caches its result in the build folder.

  python assemble.py cloth | gear | skin | export
"""
import os, sys, time
import numpy as np
from scipy import ndimage
import body, cloth, equipment as E, garments as G, gear as g, sim
from body import INDEX, NAMES, norm
from topo import *
from unwrap import Texels, clean_labels, unwrap, face_graph
from PIL import Image

BUILD = G.BUILD; OUT = os.environ.get('SKIER_OUT') or os.path.abspath(f'{os.path.dirname(os.path.abspath(__file__))}/../../www/assets/skier'); os.makedirs(OUT, exist_ok=True)
t0 = time.time()
def log(*a): print(f'{time.time() - t0:6.1f}s', *a, flush=True)
def save_image(name, a, quality=90):
    """Masks are stored at half size: the shader sharpens their edges again."""
    if '_m.' in name: a = a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, -1).mean((1, 3))
    im = Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8)); im.save(f'{OUT}/{name}', quality=quality, subsampling=0, optimize=True) if name.endswith('jpg') else im.save(f'{OUT}/{name}', quality=quality, method=6); log(name, im.size, os.path.getsize(f'{OUT}/{name}') // 1024, 'KB')
def smoothstep(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def encode(T, B, N, n, gx=None, gy=None):
    """World normal -> tangent space of the (non orthogonal) shader frame, plus a height gradient."""
    d = lambda a, b: np.einsum('ij,ij->i', a, b); c1, c2, c3 = np.cross(B, N), np.cross(N, T), np.cross(T, B); det = d(T, c1); det = np.where(np.abs(det) < 1e-9, 1e-9, det); x, y, z = d(n, c1) / det, d(n, c2) / det, np.maximum(d(n, c3) / det, .08)
    if gx is not None: x, y = x - gx * z, y - gy * z
    m = np.stack([x, y, z], 1); return m / np.linalg.norm(m, axis=1, keepdims=True) * .5 + .5


def noise(p, size, seed, octaves=3):
    """Cheap smooth 3D noise (sum of rotated sines), about -1..1."""
    r = np.random.default_rng(seed); o = np.zeros(len(p)); a = 1.
    for i in range(octaves):
        k = norm(r.normal(0, 1, (9, 3))) * r.uniform(.7, 1.4, (9, 1)) * 2 * np.pi / size * 2 ** i; o += a * np.sin(p @ k.T + r.uniform(0, 6.28, 9)).sum(1) / 3; a *= .55
    return o / 1.6


def crumple(p, size, seed):
    """Memory creases of a shell fabric: sharp little ridges and valleys."""
    q = p + .22 * size * np.stack([noise(p, size * 1.4, seed + k, 1) for k in (1, 2, 3)], 1); return np.abs(noise(q, size, seed, 1)) - np.abs(noise(q, size * .8, seed + 9, 1))


# ---- garment details, functions of the A-pose position ----------------------------------------------------------------------
def seam(d, k=1.): return -.0007 * k * np.exp(-(d / .0011) ** 2) + .00035 * k * smoothstep(.0, .0015, d) * (1 - smoothstep(.0055, .0085, d))
def segment(p, a, b): a, b = np.array(a, float), np.array(b, float); t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(p - a - t[:, None] * (b - a), axis=1), t * np.linalg.norm(b - a)


def arm_coords(B, p):
    """Side (+1 right, -1 left), 0..1 from shoulder to wrist, metres, direction around the sleeve."""
    s = np.where(p[:, 0] >= 0, 1, -1); q = p * [1, 1, 1]; q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1); a, e, w = B.apos['upperarm_R'], B.apos['forearm_R'], B.apos['hand_R']; d1, d2 = e - a, w - e; L1, L2 = np.linalg.norm(d1), np.linalg.norm(d2); u1 = (q - a) @ d1 / L1; u2 = (q - e) @ d2 / L2
    low = u2 > 0; m = np.where(low, L1 + u2, np.minimum(u1, L1)); c = np.where(low[:, None], e + (u2 / L2)[:, None] * d2, a + (np.clip(u1, -.1, L1) / L1)[:, None] * d1); r = q - c; ax = np.where(low[:, None], d2 / L2, d1 / L1); f = norm(np.cross(ax, [0, 1., 0])); up = np.cross(f, ax); return s, m / (L1 + L2), m, np.arctan2((r * f).sum(1), (r * up).sum(1))   # 0 = top of the arm, + = front


def sleeve_folds(m, ang, size, seed, elbow=.273, wrist=.542):
    """Folds of a sleeve, about -1..1: they run across the arm, crowd in the crook of the elbow and where the cuff pushes the cloth up, and are pulled flat over the point of the elbow.
    m: metres from the shoulder, ang: round the arm, 0 on top, + in front."""
    crook = np.exp(-((m - elbow) / .065) ** 2) * (.62 + .38 * np.cos(ang - 1.5)); cuff = np.exp(-((m - wrist + .035) / .045) ** 2); q = np.stack([m + .006 * np.sin(2 * ang + 40 * m), .016 * np.cos(ang), .016 * np.sin(ang)], 1)
    return crumple(q, size, seed) * (.34 + .95 * crook + .55 * cuff) + .45 * crumple(q * [1, 2, 2], size * .45, seed + 20) * (.25 + .6 * crook + .4 * cuff)


def zip_line(d, h, trim, width=.0045):
    """Waterproof zip: a flat tape slightly sunk in, with the coil line in the middle."""
    tape = 1 - smoothstep(width * .75, width, d); return h * (1 - tape) - .0009 * tape - .0007 * np.exp(-(d / .0008) ** 2), np.maximum(trim, tape)


def jacket_details(B, p, front, sleeve):
    x, y, z = p.T; ax = np.abs(x); n = len(p); h = np.zeros(n); trim = np.zeros(n); s, t, m, ang = arm_coords(B, p); arm = sleeve; tor = ~sleeve
    hem_y = .865 - .02 * np.clip(z * 8, -1, 1)
    # panels: A = yoke, shoulders and hood side; B = side panels and lower sleeves
    yoke = np.where(front, 1.415 + .10 * (ax - .10), 1.375 + .16 * np.maximum(ax - .06, 0)); dy = y - yoke; da = np.where(arm, .245 + .06 * np.cos(ang) - t, dy); A = smoothstep(-.0009, .0009, np.where(arm, da * .54, dy)); h += seam(-np.where(arm, da * .54, dy))
    side = np.where(front, .118 + .10 * np.clip(1.25 - y, 0, .4), .128 + .06 * np.clip(1.2 - y, 0, .4)) + .9 * np.clip(y - 1.255, 0, .2) ** 1.0 * smoothstep(1.24, 1.33, y); ds = np.where(tor, ax - side, -1.); under = np.where(arm, np.cos(ang) * -1, -1)
    ds = np.where(tor & (dy < 0), ds, -.05); dl = np.where(arm, (t - .60 - .10 * np.cos(ang)) * .54, -1.); Bm = np.maximum(smoothstep(-.0009, .0009, ds), smoothstep(-.0009, .0009, dl)); h += seam(-np.where(arm, dl, ds)) * (np.where(arm, np.abs(dl), np.abs(ds)) < .04)
    # armhole, sleeve seam, elbow darts
    hole = np.where(arm, (t - .045) * .54, 9); h += seam(hole)
    for a0 in (2.6,): h += np.where(arm, seam(np.abs(ang - a0) * .05), 0)
    # centre front zip under a storm flap, chin guard
    cz = tor & front; d = np.where(cz, ax, 9); h, trim = zip_line(d, h, trim, .0065); flap = np.where(cz, x - .011, 9); h += .0011 * smoothstep(.002, -.0005, flap) * smoothstep(-.03, -.026, flap) * 0
    # pockets: chest (one side), hands (both), sleeve pass pocket, pit zips
    w = lambda a, b, on, tr: zip_line(np.where(on, segment(p * [1, 1, 0], [*a, 0], [*b, 0])[0], 9), h, tr)
    h, trim = w((-.070, 1.235), (-.098, 1.395), cz, trim)
    for k in (-1, 1): h, trim = w((k * .092, .965), (k * .122, 1.115), cz, trim)
    d = np.where(arm & (s < 0) & (np.abs(ang) < 1.0), np.hypot(np.clip(np.abs(t - .74) * .54 - .055, 0, 9), (ang - .35) * .05), 9); h, trim = zip_line(d, h, trim)
    d = np.where(arm & (t < .42), np.hypot(np.clip(np.abs(t - .16) * .54 - .11, 0, 9), (np.abs(ang) - 2.9) * .06), np.where(tor & (np.abs(z + .02) < .1), 9, 9)); h, trim = zip_line(d, h, trim)
    for k in (-1, 1): d, _ = segment(p * [1, 1, 0], [k * .135, 1.035, 0], [k * .135, 1.036, 0])
    # hem: stitched channel with drawcord; cuffs: velcro tab; collar binding
    e = np.where(tor, y - hem_y, 9); h += seam(np.abs(e - .026)) + .0012 * np.exp(-((e - .011) / .008) ** 2); trim = np.maximum(trim, 1 - smoothstep(.004, .0050, e)); c = np.where(arm, (1.0 - t) * .54, 9)
    tab = np.where(arm, smoothstep(.012, .013, c) * (1 - smoothstep(.043, .044, c)) * (1 - smoothstep(.95, 1.0, np.abs(ang - .5))), 0); h += .0022 * tab; trim = np.maximum(trim, 1 - smoothstep(.0045, .0055, c)); h += seam(np.abs(c - .052))
    top = np.interp(z, [-.14, .02], [1.560, 1.600]) + .026; e = np.where(tor, top - y, 9); h += seam(np.abs(e - .004), .7) * (e < .04); cb = np.where(tor, y - np.interp(z, [-.12, .02], [1.505, 1.555]), -9); h += seam(np.abs(cb)) * (np.abs(cb) < .02)
    # cloth surface: faint membrane mottling and the taped seams' puckering
    h += .00012 * noise(p, .011, 3, 2) + .00060 * crumple(p, .075, 40) + .00026 * crumple(p, .030, 60) + np.where(arm, .0038 * (1 - .7 * tab) * sleeve_folds(m, ang, .040, 70), 0)
    A = np.maximum(A * 1., tab * 0); return h, np.maximum(A, trim), np.maximum(Bm * (1 - A), trim)


def trousers_details(B, p, front, side):
    x, y, z = p.T; ax = np.abs(x); n = len(p); h = np.zeros(n); trim = np.zeros(n); hipz = -.01
    out = (ax - np.interp(y, [.05, .3, .55, .8, 1.0], [.19, .185, .155, .14, .10])); c = np.interp(y, [.05, .3, .55, .8, 1.0], [-.02, -.03, -.045, -.03, -.01]); dz = z - c
    ds = np.where(out > 0, dz, 9); h += seam(np.abs(ds)) ; di = np.where((out < 0) & (y < .86), dz, 9); h += seam(np.abs(di))
    # knee panel, articulated: two darts and a second colour
    knee = front & (np.abs(y - .56) < .30); e1, e2 = y - .665 - .25 * (ax - .15) ** 2 * 10, y - .455 + .25 * (ax - .15) ** 2 * 10; A = np.where(front, smoothstep(-.0009, .0009, -e1) * smoothstep(-.0009, .0009, e2), 0.); h += np.where(knee, seam(np.abs(e1)) + seam(np.abs(e2)), 0)
    # side vent zip, thigh cargo pocket with flap
    vent = np.where((out > 0) & (np.abs(y - .74) < .15), np.abs(dz - .012), 9); h, trim = zip_line(vent, h, trim)
    q = (x < 0) & (out > -.03); u, v = dz + .055, y - .78; f = np.maximum(np.abs(u) - .038, np.abs(v) - .075); f = np.where(q & front, f, 9); h += .0016 * (1 - smoothstep(-.0015, .0015, f)); fl = np.maximum(np.abs(u) - .041, np.abs(v - .058) - .022); fl = np.where(q & front, fl, 9); h += .0014 * (1 - smoothstep(-.0012, .0012, fl)) + seam(np.abs(fl + .003), .5) * (np.abs(fl + .003) < .01)
    # scuff guard on the inside of the ankles, hem
    sg = np.where((out < .03) & (y < .22 + .06 * np.cos(dz * 20)), 1., 0.); sd = y - .22 - .06 * np.cos(dz * 20); Bm = np.where(out < .02, smoothstep(.0009, -.0009, sd), 0); h += np.where(out < .02, seam(np.abs(sd)), 0); e = y - .03; h += seam(np.abs(e - .022)) + .0008 * np.exp(-((e - .010) / .008) ** 2); trim = np.maximum(trim, 1 - smoothstep(.0045, .0055, e))
    h += .00012 * noise(p, .011, 5, 2) + .00065 * crumple(p, .080, 41) + .00028 * crumple(p, .032, 61); return h, np.maximum(A, trim), np.maximum(Bm, trim)


def hood_details(B, p, front, side):
    """Three panel hood: two seams over the crown, bound rim with drawcord channel, stiff visor."""
    x, y, z = p.T; n = len(p); h = np.zeros(n); crown = np.abs(np.abs(x) - .055 - .10 * np.clip(1.70 - y, 0, .3)); h += seam(crown); rim = z + .065 + .0 * y; e = np.abs(rim); h += np.where(z < -.03, seam(np.abs(z + .045)), 0); h += .00012 * noise(p, .011, 7, 2) + .00055 * crumple(p, .065, 42) + .00024 * crumple(p, .028, 62); trim = np.zeros(n); return h, np.ones(n), trim


def bib_uv(p, back):
    """Rest position -> bib picture (0..1), readable from the front and from the back."""
    return np.stack([np.where(back, p[:, 0], -p[:, 0]) / .30 + .5, (1.435 - p[:, 1]) / .30], 1)


def race_details(B, p, front, side):
    """Panels of the speed suit; zone 1+2 together is the bib."""
    x, y, z = p.T; ax = np.abs(x); n = len(p); h = np.zeros(n); s, t, m, ang = arm_coords(B, p); arm = (ax > .235) & (y > 1.0) | (ax > .20) & (y > 1.33); tor = (y > .93) & ~arm; leg = y <= .93
    c = np.interp(y, [.05, .3, .55, .8, .93], [-.02, -.03, -.045, -.03, -.01]); dz = z - c; out = ax - np.interp(y, [.05, .3, .55, .8, 1.0], [.19, .185, .155, .13, .09])
    sweep = np.where(leg, dz + .055 * np.sin((y - .10) * 4.2) + .01, np.where(arm, (np.cos(ang + .5) * .05 + .012 - .05 * (t - .5)), .118 - ax + .10 * (y - 1.15))); A = smoothstep(-.0009, .0009, np.where(leg, np.where(out > 0, sweep, .05), -sweep if False else np.where(arm, -sweep, -sweep))); h += .6 * seam(np.where(leg & (out < 0), 9, np.abs(sweep)))
    band = np.where(leg, np.where(out > 0, sweep + .016, 9), np.where(arm, sweep - .013, sweep - .014)); Bm = 1 - smoothstep(.0045, .0055, np.abs(band)); Bm = np.where(A > .5, 0, Bm); cuff = np.where(arm, 1 - t, np.where(leg, (y - .075) * 2, 9)); A = np.maximum(A, 1 - smoothstep(.03, .032, cuff))
    # bib: sleeveless tabard, elastic at the sides
    neck = np.hypot(x, (y - 1.53) * np.where(front, .72, .95)) - np.where(front, .078, .074); d = np.maximum.reduce([y - 1.462 - .12 * ax, 1.075 - y, ax - (.150 - .035 * smoothstep(1.25, 1.42, y)), -neck, np.where(arm, 1., -1.)]); bib = 1 - smoothstep(-.0008, .0008, d); h += .0011 * (1 - smoothstep(-.0010, .0010, d)) + .5 * seam(np.abs(d + .006)) * (np.abs(d) < .02) + bib * .00030 * noise(p * [1, 1.8, 1], .05, 14, 2)
    h += np.where(arm, .0024 * sleeve_folds(m, ang, .032, 90), 0); h += .00010 * noise(p, .010, 12, 2) + .00022 * noise(p * [1, .6, 1], .035, 13, 2); return h, np.maximum(A * (1 - bib), bib), np.maximum(Bm * (1 - bib), bib)


def garment_low(name, target):
    """Decimated sim mesh with its rest position, weights; plus the smooth high resolution surface."""
    import preview as P, sdf
    z = np.load(f'{BUILD}/{name}_sim.npz'); v, f, w, r = z['v'], z['f'], z['w'], z['rest']; S = Subdiv(f, len(v)); hv, hw, hr, hf = S(v), S(w), S(r), tris(S.f); P.reset(); sv = S(v)[:len(v)]; lv, lt = sdf.decimate(sv, f, target)
    a = np.linalg.norm(np.cross(lv[lt[:, 1]] - lv[lt[:, 0]], lv[lt[:, 2]] - lv[lt[:, 0]]), axis=1); lt = lt[a > 1e-9]; k, b, q, n, d = cloth.locate(lv, hv, hf, .03); I = lambda x: np.einsum('nk,nk...->n...', b, x[hf[k]]); ln = normals(lv, lt); return dict(v=lv, t=lt, n=ln, w=I(hw), rest=I(hr), hv=hv, hf=hf, hr=hr, hw=hw)


def garment_charts(B, m, name):
    if name == 'hood': n = len(m['t']); return np.zeros(n, int), np.zeros(n, bool), np.zeros(n, bool)
    c = m['rest'][m['t']].mean(1); w = m['w'][m['t']].mean(1); x, y, z = c.T
    if name == 'jacket':
        arm = w[:, [INDEX[f'{k}_{s}'] for k in ('upperarm', 'forearm', 'forearm_twist', 'hand') for s in 'LR']].sum(1) > .5; s, t, d, ang = arm_coords(B, c); zc = np.interp(y, [.86, 1.1, 1.3, 1.5, 1.6], [-.01, -.015, -.02, -.02, -.055]); lab = np.where(arm, 2 + (s > 0) * 2 + (ang > 0), (z > zc).astype(int)); front, sleeve = ~arm & (z <= zc), arm
    elif name == 'race':
        arm = w[:, [INDEX[f'{k}_{s}'] for k in ('upperarm', 'forearm', 'forearm_twist', 'hand') for s in 'LR']].sum(1) > .5; leg = w[:, [INDEX[f'{k}_{s}'] for k in ('thigh', 'shin') for s in 'LR']].sum(1) > .55; s, t, d, ang = arm_coords(B, c); zc = np.interp(y, [.05, .3, .55, .8, 1.0, 1.3, 1.5, 1.6], [-.02, -.03, -.045, -.03, -.01, -.02, -.02, -.055]); lab = np.where(arm, 2 + (s > 0) * 2 + (ang > 0), np.where(leg, 6 + (x > 0) * 2 + (z > zc), (z > zc).astype(int))); front, sleeve = z <= zc, arm
    else:
        zc = np.interp(y, [.05, .3, .55, .8, 1.0], [-.02, -.03, -.045, -.03, -.01]); lab = (x > 0) * 2 + (z > zc); front, sleeve = z <= zc, x > 0
    ch = clean_labels(m['t'], lab); return ch, front, sleeve


def bake_cloth(res=2048, file='cloth', names=(('jacket', 8800), ('trousers', 5400), ('hood', 1300))):
    B = body.Body(); parts = []; M = B.bind()
    for name, target in names: m = garment_low(name, target); m['name'] = name; m['chart'], m['front'], m['sleeve'] = garment_charts(B, m, name); parts.append(m); log(name, len(m['t']), 'triangles', m['chart'].max() + 1, 'charts')
    ov = np.cumsum([0] + [len(m['v']) for m in parts]); oc = np.cumsum([0] + [m['chart'].max() + 1 for m in parts]); of = np.cumsum([0] + [len(m['t']) for m in parts]); T = np.concatenate([m['t'] + o for m, o in zip(parts, ov)]); uv, mpu = unwrap(np.concatenate([m['rest'] for m in parts]), T, np.concatenate([m['chart'] + o for m, o in zip(parts, oc)]), res, 6); log('unwrapped,', round(mpu / res * 1000, 2), 'mm per texel')
    bv = B.pose_from_a(B.v, B.w, M); bf = tris(B.base.f[B.base.faces('body')]); occ = (np.concatenate([bv] + [m['hv'] for m in parts]), np.concatenate([bf] + [m['hf'] + len(bv) + o for m, o in zip(parts, np.cumsum([0] + [len(m['hv']) for m in parts]))])); tx = Texels(uv, res); nrm = np.zeros((len(tx.t), 3)); msk = np.zeros((len(tx.t), 3)); H = np.zeros(len(tx.t)); hold = {}; log('texels', len(tx.t), round(len(tx.t) / res ** 2, 2))
    for i, m in enumerate(parts):
        s = np.nonzero((tx.t >= of[i]) & (tx.t < of[i + 1]))[0]; t = tx.t[s] - of[i]; b = tx.b[s]; L = lambda a: np.einsum('nk,nk...->n...', b, a[m['t'][t]]); p = L(m['v']); k, hb, q, n, d = cloth.locate(p, m['hv'], m['hf'], .03); bad = k < 0; n[bad] = L(m['n'])[bad]; r = np.where(bad[:, None], L(m['rest']), np.einsum('nk,nkj->nj', hb, m['hr'][m['hf'][k]])); log(m['name'], 'missed', bad.sum())
        nv = len(m['hv']); step = slice(0, nv); hn = normals(m['hv'], m['hf']); ao = cloth.occlusion(m['hv'], hn, *occ, far=.10, rays=48, eps=.002); 
        if m['name'] == 'jacket' and len(parts) > 2: cut_ = len(occ[1]) - len(parts[-1]['hf']); far_ = cloth.occlusion(m['hv'], hn, occ[0], occ[1][:cut_], far=.10, rays=48, eps=.002); ao = np.minimum(far_, .45 + .55 * ao)
        ao = np.einsum('nk,nk->n', hb, ao[m['hf'][k]]); log('occlusion')
        f = DETAILS[m['name']](B, r, m['front'][t], m['sleeve'][t]); H[s] = f[0]; msk[s] = np.stack([ao, f[1], f[2]], 1); nrm[s] = n
    V = np.concatenate([m['v'] for m in parts]); N = np.concatenate([m['n'] for m in parts]); Tn, Bn, Nn = tx.frame(T, V, N, uv); him = tx.image(H, None)[..., 0]; g_ = 1 / (2 * mpu / res); gx = (np.roll(him, -1, 1) - np.roll(him, 1, 1)) * g_; gy = (np.roll(him, -1, 0) - np.roll(him, 1, 0)) * g_
    lim = lambda a: np.clip(a[tx.y, tx.x], -.9, .9); low = him - ndimage.gaussian_filter(him, .007 / mpu * res); msk[:, 0] *= 1 - .45 * np.clip(-low[tx.y, tx.x] / .0016, 0, 1); enc = encode(Tn, Bn, Nn, nrm, lim(gx), lim(gy)); im_n, im_m = tx.image(enc, None), tx.image(msk, None)
    k = 20; free = ndimage.maximum_filter((tx.tri >= 0).astype(np.uint8), size=k, origin=-(k // 2), mode='constant', cval=1); y, x = np.argwhere(free == 0)[0]; im_n[y:y + k, x:x + k] = [.5, .5, 1]; im_m[y:y + k, x:x + k] = [.35, 1, 1 if file == 'cloth' else 0]; lining = np.array([x + k / 2, y + k / 2]) / res   # plain dark patch for the linings
    save_image(f'{file}_n.jpg', im_n, 88); save_image(f'{file}_m.jpg', im_m, 84)
    np.savez(f'{BUILD}/low_{file}.npz', **{f"{m['name']}_{k}": m[k] for m in parts for k in ('v', 't', 'n', 'w', 'rest')}, **{f"{m['name']}_uv": uv[of[i]:of[i + 1]] for i, m in enumerate(parts)}, mpu=mpu, lining=lining)


DETAILS = dict(race=race_details, jacket=jacket_details, trousers=trousers_details, hood=hood_details)

# ---- gear --------------------------------------------------------------------------------------------------------------------
def cull_hidden(v, f, occ, keep=.02, far=.4):
    """Drops faces nobody can see (inside of the helmet, of the boot...)."""
    n = normals(v, f); t = tris(f); a = cloth.occlusion(v, n, np.concatenate([v] + [o[0] for o in occ]), np.concatenate([t] + [o[1] + k for o, k in zip(occ, np.cumsum([len(v)] + [len(o[0]) for o in occ]))]), far=far, rays=32, eps=.0025); vis = a > keep; S, _ = smoother(f, len(v))
    for _ in range(3): vis = vis | ((S @ vis.astype(float)) > .01)
    f = f[vis[f].any(1)]; from scipy import sparse
    from scipy.sparse.csgraph import connected_components
    e = edges_of(f); lab = connected_components(sparse.csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(v), len(v))), directed=False)[1][f[:, 0]]; size = np.bincount(lab); f = f[size[lab] > max(300, .01 * len(f))]; return compact(v, f)[:2]


def smoother_t(t, n):
    from scipy import sparse
    e = np.stack([t, np.roll(t, -1, 1)], 2).reshape(-1, 2); A = sparse.csr_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)); return sparse.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A


def gear_parts(B):
    bf = tris(B.base.f[B.base.faces('body')]); head = (B.v - g.HEAD, bf[B.v[bf].mean(1)[:, 1] > 1.55]); lens = g.lens(); lens = (lens[0], tris(lens[1]))
    return [('boot_shell', g.boot_shell, .0012, 1900, 1.0, []), ('boot_cuff', g.boot_cuff, .0014, 1000, .75, []), ('helmet', g.helmet, .0013, 3000, 1.05, [head]), ('goggles', g.goggles, .0012, 2100, 1.15, [head, lens]), ('glove', g.glove, .0011, 2800, 1.0, []), ('binding', E.binding, .0012, 1300, .8, []), ('backpack', g.backpack, .0022, 2300, .62, [])]


def bake_gear(res=2048):
    import preview as P, sdf
    B = body.Body(); parts = []
    for name, fn, h, target, dens, occ in gear_parts(B):
        def make():
            v, f = fn(h=h); v, f = cull_hidden(v, f, occ); P.reset(); lv, lt = sdf.decimate(v, f, target * 4)
            for _ in range(3):
                if len(lt) > target * 1.05: lv, lt = sdf.decimate(lv, lt, target)
            return lv, lt.astype(np.int32)
        lv, lt = sim.cached(f'gearlow_{name}', make); ao_v, ao_f = sim.cached(f'gearao_{name}', lambda: fn(h=h * 1.8)); a = np.linalg.norm(np.cross(lv[lt[:, 1]] - lv[lt[:, 0]], lv[lt[:, 2]] - lv[lt[:, 0]]), axis=1); lt = lt[a > 1e-9]; n = normals(lv, lt); fn_ = norm(np.cross(lv[lt[:, 1]] - lv[lt[:, 0]], lv[lt[:, 2]] - lv[lt[:, 0]])); ax = np.abs(fn_).argmax(1); lab = ax * 2 + (np.take_along_axis(fn_, ax[:, None], 1)[:, 0] > 0); ch = clean_labels(lt, lab, 5, 14); parts.append(dict(name=name, fn=fn, v=lv, t=lt, n=n, chart=ch, dens=dens, occ=occ, ao=(ao_v, tris(ao_f)))); log(name, len(lt), 'triangles', ch.max() + 1, 'charts')
    ov = np.cumsum([0] + [len(m['v']) for m in parts]); oc = np.cumsum([0] + [m['chart'].max() + 1 for m in parts]); of = np.cumsum([0] + [len(m['t']) for m in parts]); T = np.concatenate([m['t'] + o for m, o in zip(parts, ov)]); V = np.concatenate([m['v'] for m in parts]); N = np.concatenate([m['n'] for m in parts])
    uv, mpu = unwrap(V, T, np.concatenate([m['chart'] + o for m, o in zip(parts, oc)]), res, 5, np.concatenate([np.full(len(m['t']), m['dens']) for m in parts])); log('unwrapped,', round(mpu / res * 1000, 2), 'mm per texel'); tx = Texels(uv, res); nrm = np.zeros((len(tx.t), 3)); msk = np.zeros((len(tx.t), 3)); log('texels', len(tx.t), round(len(tx.t) / res ** 2, 2))
    CODE = np.array([[0, 0], [1, 0], [0, .5], [0, 1], [.5, .5]])   # zone -> (G, B)
    for i, m in enumerate(parts):
        s = np.nonzero((tx.t >= of[i]) & (tx.t < of[i + 1]))[0]; t = tx.t[s] - of[i]; L = lambda a: np.einsum('nk,nk...->n...', tx.b[s], a[m['t'][t]]); p, n0 = L(m['v']), norm(L(m['n'])); q, n, z = [], [], []
        for a in range(0, len(p), 400000): r = g.project(m['fn'], p[a:a + 400000], n0[a:a + 400000]); q.append(r[0]); n.append(r[1]); z.append(r[2])
        q, n, z = np.concatenate(q), np.concatenate(n), np.concatenate(z); flip = (n * n0).sum(1) < -.2; n[flip] = n0[flip]; hv, ht = m['ao']; hn = normals(hv, ht); occ = [m['ao'], *m['occ']]; o = np.cumsum([0] + [len(x[0]) for x in occ]); ao = cloth.occlusion(hv, hn, np.concatenate([x[0] for x in occ]), np.concatenate([x[1] + k for x, k in zip(occ, o)]), far=.05, rays=48, eps=.0045 if m['name'] == 'goggles' else .002); Sm = smoother_t(ht, len(hv))
        for _ in range(4): ao = .4 * ao + .6 * (Sm @ ao)
        k, hb, *_ = cloth.locate(q, hv, ht, .02); ao = np.where(k < 0, 1, np.einsum('nk,nk->n', hb, ao[ht[k]])); nrm[s] = n; msk[s] = np.concatenate([ao[:, None], CODE[z]], 1); log(m['name'], 'baked', np.bincount(z, minlength=5))
    Tn, Bn, Nn = tx.frame(T, V, N, uv); im_n, im_m = tx.image(encode(Tn, Bn, Nn, nrm), None), tx.image(msk, None)
    # five flat swatches (one per zone) in an empty corner for webbing and other plain bits
    k = 24; free = ndimage.maximum_filter((tx.tri >= 0).astype(np.uint8), size=(k, k * 5), origin=(-(k // 2), -(k * 5 // 2)), mode='constant', cval=1); y, x = np.argwhere(free == 0)[0]; sw = []
    for z in range(5): im_n[y:y + k, x + z * k:x + z * k + k] = [.5, .5, 1]; im_m[y:y + k, x + z * k:x + z * k + k] = [1, *CODE[z]]; sw.append([(x + z * k + k / 2) / res, (y + k / 2) / res])
    save_image('gear_n.jpg', im_n, 88); save_image('gear_m.jpg', im_m, 86)
    np.savez(f'{BUILD}/low_gear.npz', names=[m['name'] for m in parts], swatch=np.array(sw), **{f"{m['name']}_{k}": m[k] for m in parts for k in ('v', 't', 'n')}, **{f"{m['name']}_uv": uv[of[i]:of[i + 1]] for i, m in enumerate(parts)})


if __name__ == '__main__':
    for k in sys.argv[1:]: dict(cloth=bake_cloth, gear=bake_gear, race=lambda: bake_cloth(1536, 'race', (('race', 8200),)))[k]()
