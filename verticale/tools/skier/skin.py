"""The visible part of the head: geometry, painted skin (tone, wind-burnt cheeks, lips, stubble) and pore level normals."""
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
import body, cloth, gear as g, mh, sim
from body import INDEX, norm
from topo import *
from unwrap import Texels, clean_labels, unwrap
from assemble import BUILD, encode, log, noise, save_image, smoothstep


def head_mesh(B, target):
    """Everything a camera can see of the skin between the goggles and the jacket collar. A-pose."""
    import preview as P, sdf
    v = B.v.copy()
    for p, k in (('mouth/mouth-angles-up', .10), ('expression/units/caucasian/mouth-part', 0)): 
        d = np.zeros_like(v)
        if k: mh.target(d, p, k); v += d * [-1, 1, -1] * (1.81 / 16.6)
    f = B.base.f[B.base.faces('body')]; c = v[f].mean(1); f = f[(c[:, 1] > 1.485) & (np.abs(c[:, 0]) < .16)]
    lip = np.zeros(len(v))
    for t in ('mouth/mouth-upperlip-volume-incr', 'mouth/mouth-lowerlip-volume-incr'): d = np.zeros_like(v); mh.target(d, t, 1); k = np.linalg.norm(d, axis=1); lip = np.maximum(lip, np.clip(k / k.max() * 1.6, 0, 1))
    w = B.w; pv, pf, src = compact(v, f); w, lip = w[src], lip[src]; S = Subdiv(pf, len(pv)); hv, hf, hw, hl = S(pv), S.f, S(w), S(lip); S = Subdiv(hf, len(hv)); hv, hf, hw, hl = S(hv), S.f, S(hw), S(hl)
    n = normals(hv, hf); occ = [(q[0] + g.HEAD, tris(q[1])) for q in (sim.cached('helmet_lo', lambda: g.helmet(h=.003)), sim.cached('goggles_lo', lambda: g.goggles(h=.0025)), g.lens()[:2])]; o = np.cumsum([len(hv)] + [len(q[0]) for q in occ]); V, T = np.concatenate([hv] + [q[0] for q in occ]), np.concatenate([tris(hf)] + [q[1] + k for q, k in zip(occ, o)])
    a = cloth.occlusion(hv, n, V, T, far=.6, rays=64, eps=.0015); vis = a > .02; Sm, _ = smoother(hf, len(hv))
    for _ in range(3): vis |= (Sm @ vis.astype(float)) > .01
    keep = vis[hf].any(1); hf = hf[keep]; from scipy import sparse
    from scipy.sparse.csgraph import connected_components
    e = edges_of(hf); lab = connected_components(sparse.csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(hv), len(hv))), directed=False)[1]; big = np.bincount(lab[hf[:, 0]]).argmax(); hf = hf[lab[hf[:, 0]] == big]; hv, hf, _, hw, hl = compact(hv, hf, hw, hl); P.reset(); lv, lt = sdf.decimate(hv, hf, target); return hv, tris(hf), hw, hl, lv, lt, (V, T)


def bake(res=1024, target=3600):
    B = body.Body(); hv, hf, hw, hl, lv, lt, occ = head_mesh(B, target); a = np.linalg.norm(np.cross(lv[lt[:, 1]] - lv[lt[:, 0]], lv[lt[:, 2]] - lv[lt[:, 0]]), axis=1); lt = lt[a > 1e-10]; log('head', len(lt), 'triangles', lv.min(0).round(3), lv.max(0).round(3)); n = normals(lv, lt); c = lv[lt].mean(1); lab = np.where(c[:, 2] > -.045, 1 + (c[:, 0] > 0), 0); ch = clean_labels(lt, lab, 4, 30)
    uv, mpu = unwrap(lv, lt, ch, res, 5, np.where(c[:, 2] > -.045, .55, 1.) * np.where(c[:, 1] < 1.575, .7, 1)); tx = Texels(uv, res); log('unwrapped', round(mpu / res * 1000, 3), 'mm per texel', len(tx.t) / res ** 2)
    p = tx.lerp(lt, lv); k, hb, q, nn, d = cloth.locate(p, hv, hf, .01); I = lambda x: np.einsum('nk,nk...->n...', hb, x[hf[k]]); lips = np.clip(I(hl), 0, 1); ao = I(cloth.occlusion(hv, normals(hv, hf), *occ, far=.03, rays=64, eps=.0007)); x, y, z = q.T; ax = np.abs(x); r = np.random.default_rng(11)
    G = lambda cx, cy, cz, s: np.exp(-((ax - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / s ** 2)
    # tone (linear): tanned skin, blood near the surface, thin cold skin on nose and cheeks
    base = np.array([.485, .268, .178]); n1, n2, n3 = noise(q, .035, 1), noise(q, .009, 2), noise(q, .0022, 3, 2); col = base * (1 + .07 * n1 + .05 * n2 + .035 * n3)[:, None]
    red = np.clip(.85 * G(.046, 1.655, -.125, .030) + .75 * G(0, 1.660, -.172, .017) + .35 * G(0, 1.612, -.150, .020) + .45 * G(.017, 1.655, -.155, .010) + .12 * n1 + .10 * n2, 0, 1); col = col * (1 - red[:, None] * np.array([.02, .30, .26]))
    # lips
    lm = smoothstep(.22, .62, lips + .05 * n2); lc = np.array([.36, .135, .110]) * (1 + .10 * n3 + .08 * np.sin(x * 2600 + 3 * n2))[:, None]; col = col * (1 - lm[:, None]) + lc * lm[:, None]
    # three day beard: moustache, chin, jaw and upper neck; darker field plus individual hairs
    jaw = smoothstep(1.660, 1.638, y + .22 * np.clip(.055 - ax, 0, .05) * 0 - .35 * np.clip(ax - .045, 0, .05)) * smoothstep(1.545, 1.580, y); mou = G(.013, 1.6450, -.160, .0125) + G(0, 1.6440, -.163, .010); cheek = smoothstep(.030, .044, ax) ; up_ = smoothstep(1.622, 1.650, y - .10 * np.clip(ax - .02, 0, .04) + .003 * n1); bd = np.clip(up_ * (mou * 1.2 + jaw * cheek * smoothstep(.040, .062, ax)) + (1 - up_) * jaw * (1 - .25 * G(0, 1.622, -.152, .010)), 0, 1) * (1 - lm) * np.clip(.86 + .25 * n2, 0, 1); bd *= smoothstep(-.02, -.05, z)
    col *= (1 - bd[:, None] * np.array([.36, .30, .24]) * .95); im = tx.image(np.concatenate([col, bd[:, None]], 1), None); beard = im[..., 3]; dirs = q + np.stack([.35 * x, np.full_like(x, -.012), .1 * z * 0], 1)
    cand = r.choice(len(tx.t), 90000); cand = cand[r.random(len(cand)) < bd[cand] ** 1.3 * .55]; T, Bn, Nn = tx.frame(lt, lv, n, uv); dn = np.array([0, -1., 0]) + .5 * np.stack([np.sign(x) * .3, 0 * x, 0 * x], 1); du, dv = (dn * T).sum(1), (dn * Bn).sum(1); hair = np.zeros((res * 2, res * 2), np.float32); from PIL import Image, ImageDraw
    pic = Image.new('L', (res * 4, res * 4)); dr = ImageDraw.Draw(pic); mm = 4 * res / mpu / 1000
    for i in cand: a0 = np.arctan2(dv[i], du[i]) + r.normal(0, .35); L = r.uniform(.7, 1.7) * mm; X, Y = tx.x[i] * 4 + r.uniform(0, 4), tx.y[i] * 4 + r.uniform(0, 4); dr.line((X, Y, X + np.cos(a0) * L, Y + np.sin(a0) * L), fill=int(r.uniform(120, 235)), width=1)
    hair = np.asarray(pic, np.float32).reshape(res, 4, res, 4).mean((1, 3)) / 255; hh = hair[tx.y, tx.x]; col = im[tx.y, tx.x, :3]; col = col * (1 - np.clip(hh * 1.9, 0, .85)[:, None]) + np.array([.055, .035, .026]) * np.clip(hh * 1.9, 0, .85)[:, None]
    for _ in range(16): i = r.integers(len(tx.t)); col *= (1 - r.uniform(.15, .5) * np.exp(-((q - q[i]) ** 2).sum(1) / r.uniform(.0005, .0011) ** 2))[:, None] ** np.array([.6, 1, 1.1])      # freckles, a mole
    # short hair on the nape and behind the ears, faded towards the neck
    hm = smoothstep(1.588, 1.628, y + .006 * n2 + .003 * n3) * smoothstep(-.040, -.012, z); st = .5 + .5 * np.sin(x * 2100 + 5 * n2 + 40 * z) * n3; col = col * (1 - .93 * hm)[:, None] + np.array([.040, .025, .017]) * (hm * (.55 + .7 * st))[:, None]
    # height: pores, lip wrinkles, stubble, fine creases
    H = .000035 * noise(q, .0016, 21, 2) * (1 - lm) + .00004 * np.sin(x * 2600 + 3 * n2) * lm + .00006 * noise(q * [1, 2.2, 1], .006, 22, 2); him = tx.image(H, None)[..., 0] + ndimage.gaussian_filter(hair, .6) * .00006; gk = 1 / (2 * mpu / res); gx, gy = (np.roll(him, -1, 1) - np.roll(him, 1, 1)) * gk, (np.roll(him, -1, 0) - np.roll(him, 1, 0)) * gk
    save_image('skin_n.jpg', tx.image(encode(T, Bn, Nn, nn, np.clip(gx, -.5, .5)[tx.y, tx.x], np.clip(gy, -.5, .5)[tx.y, tx.x]), None), 86)
    ao = np.clip(ao * 1.02, 0, 1); col = np.clip(col, 0, 1) * (.35 + .65 * ao)[:, None] ** np.array([.75, 1.05, 1.1]); srgb = np.where(col < .0031308, col * 12.92, 1.055 * np.maximum(col, 1e-6) ** (1 / 2.4) - .055); save_image('skin_c.jpg', tx.image(srgb, None), 88)
    k, hb, *_ = cloth.locate(lv, hv, hf, .01); np.savez(f'{BUILD}/low_skin.npz', v=lv, t=lt, n=n, uv=uv, w=np.einsum('nk,nkj->nj', hb, hw[hf[k]]), ao=np.ones(len(lv)))


if __name__ == '__main__': bake()
