"""Step 3: skier.glb (hero), skier_lod.glb (other skiers) and gear.glb (skis, bindings, poles)."""
import sys
import numpy as np
import body, cloth, equipment as E, garments as G, gear as g
from assemble import BUILD, OUT, bib_uv, garment_charts, log
from body import BONES, INDEX, NAMES, PARENT, norm
from glb import Glb, top4, weld
from topo import *


def rigid(n, bone): w = np.zeros((n, len(NAMES))); w[:, INDEX[bone]] = 1; return w


def boundary(t):
    e = np.stack([t, np.roll(t, -1, 1)], 2).reshape(-1, 2); fi = np.repeat(np.arange(len(t)), 3); k = np.sort(e, 1); _, i, c = np.unique(k, axis=0, return_index=True, return_counts=True); return e[i[c == 1]], fi[i[c == 1]]


def lining(m, patch, depth=.035, thick=.0045):
    """Folds every open edge (hem, cuffs, collar) inwards so that the cloth has a thickness and an inside."""
    v, t, n, w, uv = m['v'], m['t'], m['n'], m['w'], m['uv']; e, fi = boundary(t); out = np.zeros_like(v); acc = np.zeros(len(v)); d = v[e[:, 1]] - v[e[:, 0]]; fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])[fi]; o = norm(np.cross(d, norm(fn)))
    for k in (0, 1): np.add.at(out, e[:, k], o); np.add.at(acc, e[:, k], 1)
    b = np.nonzero(acc)[0]; o = norm(out[b]); idx = np.full(len(v), -1); idx[b] = np.arange(len(b)); A = {}
    S = np.zeros((len(b), 3)); cnt = np.zeros(len(b))     # smooth the inward direction along the edge
    for _ in range(3): S[:] = o; np.add.at(S, idx[e[:, 0]], o[idx[e[:, 1]]]); np.add.at(S, idx[e[:, 1]], o[idx[e[:, 0]]]); o = norm(S)
    corner = np.zeros((len(v), 2)); corner[t.ravel()] = uv.reshape(-1, 2); r0 = v[b]; r1 = r0 - n[b] * thick + o * .0008; r2 = r1 - o * depth - n[b] * .004; k = len(b); V = np.concatenate([r0, r1, r1, r2]); N = np.concatenate([norm(o + n[b] * .4), norm(o - n[b] * .6), norm(o * .3 - n[b]), -n[b]]); a, c = idx[e[:, 0]], idx[e[:, 1]]
    T = np.concatenate([np.stack([c, a, a + k], 1), np.stack([c, a + k, c + k], 1), np.stack([c + 2 * k, a + 2 * k, a + 3 * k], 1), np.stack([c + 2 * k, a + 3 * k, c + 3 * k], 1)]); u = np.tile(corner[b], (4, 1)); u[2 * k:] = patch; return V, T, N, np.tile(w[b], (4, 1)), u


class Mesh:
    """Accumulates indexed triangles for one material."""
    def __init__(self): self.v, self.t, self.n, self.w, self.uv, self.o, self.fold = [], [], [], [], [], 0, None
    def add(self, v, t, n, w, uv): self.v.append(v); self.t.append(np.asarray(t) + self.o); self.n.append(n); self.w.append(w); self.uv.append(uv); self.o += len(v)
    def corners(self, v, t, n, w, uv): i, s, u = weld(t, uv); self.add(v[s], i, n[s], w[s], u)
    def arrays(self): return [np.concatenate(a) for a in (self.v, self.t, self.n, self.w, self.uv)]


def load(name):
    z = dict(np.load(f'{BUILD}/low_{name}.npz'))
    if name == 'cloth': y = z['trousers_rest'][:, 1]; k = np.clip((y - .94) / .07, 0, 1); z['trousers_v'] = z['trousers_v'] - z['trousers_n'] * (.012 * k * k * (3 - 2 * k))[:, None]   # the waistband stays under the jacket in every pose
    if name == 'skin': S = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(np.clip((x - a) / (b - a), 0, 1)); x, y = np.abs(z['v'][:, 0]), z['v'][:, 1]; z['v'] = z['v'] - z['n'] * (.014 * np.maximum(S(.066, .095, x), S(1.572, 1.530, y)))[:, None]   # shoulders and root of the neck stay under the tight suit when he folds up
    return z


def posed(m, B, M, T): return dict(m, v=body.skin(m['v'], m['w'], M, T), n=norm(body.skin(m['n'], m['w'], {k: (R, np.zeros(3)) for k, (R, _) in M.items()}, {k: (R, np.zeros(3)) for k, (R, _) in T.items()})))
def folded(c, B, M):
    """The three garments of low_cloth.npz as they lie in the tuck (sim.py tuck). Only the trunk of the jacket was draped again; the hood goes down with the back it lies on, the waistband keeps under the jacket."""
    T = B.tuck(); get = lambda k: {q: c[f'{k}_{q}'] for q in ('v', 't', 'n', 'w', 'uv', 'rest')}; j, h, p = get('jacket'), get('hood'), get('trousers'); z = np.load(f'{BUILD}/jacket_sim.npz'); S = Subdiv(z['f'], len(z['v'])); hv, hf = S(z['v']), tris(S.f)
    drape = np.load(f'{BUILD}/tuck_sim.npz')['v'] - body.skin(z['v'], z['w'], M, T); arm = z['w'][:, [INDEX[f'{b}_{s}'] for b in ('upperarm', 'forearm', 'forearm_twist', 'hand') for s in 'LR']].sum(1); k = np.clip((arm - .15) / .45, 0, 1); drape *= (1 - k * k * (3 - 2 * k))[:, None]      # sleeves: the arms are elsewhere every time
    k, b, *_ = cloth.locate(j['v'], hv, hf, .03); bent = posed(j, B, M, T); bent['v'] = bent['v'] + np.einsum('nk,nkj->nj', b, S(drape)[hf[k]]); bent['n'] = normals(bent['v'], j['t'])
    k, b, *_ = cloth.locate(h['v'], j['v'], j['t'], .15, j['n']); d = np.einsum('nk,nkj->nj', b, (bent['v'] - posed(j, B, M, T)['v'])[j['t'][k]]); e = np.concatenate([h['t'][:, [0, 1]], h['t'][:, [1, 2]], h['t'][:, [2, 0]]]); deg = np.bincount(e.ravel(), minlength=len(d))[:, None]
    for _ in range(30): s = np.zeros_like(d); np.add.at(s, e[:, 0], d[e[:, 1]]); np.add.at(s, e[:, 1], d[e[:, 0]]); d = .5 * d + .5 * s / deg
    hood = posed(h, B, M, T); hood['v'] = hood['v'] + d; pants = posed(p, B, M, T); y = p['rest'][:, 1]; pants['v'] = pants['v'] - pants['n'] * (.010 * np.clip((y - .90) / .08, 0, 1))[:, None]; return T, dict(jacket=bent, hood=hood, trousers=pants)


def pack_down(c, bent, M, T, v, n, w, rigid_):
    """The backpack in the tuck, vertices v (stance): the bag goes down with the back it lies on, in one piece; what lies on the jacket (straps, rigid_ False) follows the cloth, and the bag where it stands off."""
    j = {q: c[f'jacket_{q}'] for q in ('v', 't', 'n', 'w')}; x = posed(dict(v=v, n=n, w=w), None, M, T); k, b, _, _, d = cloth.locate(v, j['v'], j['t'], .16, j['n']); sink = np.einsum('nk,nkj->nj', b, (bent['jacket']['v'] - body.skin(j['v'], j['w'], M, T))[j['t'][np.maximum(k, 0)]]); on = rigid_ & (k >= 0) & (d < .075)
    p, q = x['v'][on], x['v'][on] + sink[on]; u, _, vt = np.linalg.svd((p - p.mean(0)).T @ (q - q.mean(0))); R = (vt.T * [1, 1, np.linalg.det(vt.T @ u.T)]) @ u.T; y = (x['v'] - p.mean(0)) @ R.T + q.mean(0); jt = bent['jacket']; out = norm(cloth.locate(y[on], jt['v'], jt['t'], .16, jt['n'])[3].mean(0))
    gap = cloth.locate(y[on], jt['v'], jt['t'], .16, jt['n'])[4]; y = y - out * (np.percentile(gap, 4) - .002); far = np.where(rigid_, 1., np.where(k < 0, 1., np.clip((np.abs(d) - .012) / .03, 0, 1)))[:, None]; log('backpack: down by', round(np.linalg.norm((y - x['v'])[on], axis=1).mean() * 1000), 'mm'); return y * far + (x['v'] + sink) * (1 - far), norm((x['n'] @ R.T) * far + x['n'] * (1 - far)), (R, p.mean(0), q.mean(0) - out * (np.percentile(gap, 4) - .002))


def morph(v, n, w, vt, nt, M, T):
    """What to add to the vertices of the stance so that the bones carry them to vt, nt in the pose T. Same rounded weights as in the file; where the bones flatten the space the answer is kept short."""
    j, q = top4(w); q = q / 255; A = np.stack([T[k][0] @ M[k][0].T for k in NAMES]); o = np.stack([T[k][1] - T[k][0] @ M[k][0].T @ M[k][1] for k in NAMES]); R = np.einsum('nk,nkij->nij', q, A[j]); r = vt - np.einsum('nij,nj->ni', R, v) - np.einsum('nk,nkj->nj', q, o[j])
    N = np.einsum('nji,njk->nik', R, R) + np.eye(3) * .02; dv = np.linalg.solve(N, np.einsum('nji,nj->ni', R, r)[..., None])[..., 0]; l = np.linalg.norm(dv, axis=1, keepdims=True); dv = dv * np.minimum(1, .26 / np.maximum(l, 1e-9)); m = norm(np.linalg.solve(N, np.einsum('nji,nj->ni', R, nt)[..., None])[..., 0]); dn = m - n
    for s in (.8, .6, .45, .3): bad = np.abs(dn).max(1) > 1; dn[bad] = m[bad] * s - n[bad]
    return dv, dn


def over_boots(c, B, M):
    """The top of the boot stays inside the trouser leg however far the knee bends: the calf of the trousers gives way outwards by what would come through."""
    q = load('gear'); v, t, w = c['trousers_v'], c['trousers_t'], c['trousers_w']; e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); deg = np.maximum(np.bincount(e.ravel(), minlength=len(v)), 1)
    def spread(a): s = np.zeros(len(v)); np.add.at(s, e[:, 0], a[e[:, 1]]); np.add.at(s, e[:, 1], a[e[:, 0]]); return s / deg
    cuff = q['boot_cuff_v'][q['boot_cuff_v'][:, 1] > q['boot_cuff_v'][:, 1].max() - .055]
    calf = np.clip((w[:, [INDEX['shin_L'], INDEX['shin_R']]].sum(1) - .55) / .35, 0, 1)
    for _ in range(4):
        need = np.zeros(len(v)); n = normals(v, t)
        for knee in (-50, -66, -85, -100, -115):
            p = B.stance() | {f'shin_{s}': body.rx(knee * body.DEG) for s in 'LR'}; T = B.fk(p); x = body.skin(v, w, M, T); xn = normals(x, t)
            for s in 'LR': b = body.skin(G.place_boot(M, s, cuff), rigid(len(cuff), f'shin_{s}'), M, T); k, u, _, _, d = cloth.locate(b, x, t, .035, xn); on = (k >= 0) & (d > -.005); np.maximum.at(need, t[k[on]].ravel(), np.repeat(d[on] + .005, 3))
        for _ in range(4): need = np.maximum(need, .8 * spread(need))
        v = v + n * (np.minimum(need, .008) * calf)[:, None]
    log('trousers over the boots: up to', round(np.linalg.norm(v - c['trousers_v'], axis=1).max() * 1000), 'mm'); c['trousers_v'] = v; c['trousers_n'] = np.where((np.linalg.norm(v - load('cloth')['trousers_v'], axis=1) > 1e-4)[:, None], normals(v, t), c['trousers_n']); return c


def place(M, bone, B, v, n):
    """Part modelled in the A-pose axes of a bone -> stance."""
    R, t = M[bone]; return v @ R.T + t, n @ R.T


def hero_meshes(B, M):
    out = {k: Mesh() for k in ('jacket', 'hood', 'pants', 'skin', 'helmet', 'goggles_frame', 'goggles_lens', 'gloves', 'boots', 'backpack')}; c = over_boots(load('cloth'), B, M)
    T, bent = folded(c, B, M)
    def garment(o, m, name): o.corners(m['v'], m['t'], m['n'], m['w'], m['uv']); o.add(*lining(m, c['lining'], .045 if name == 'trousers' else .014)) if name != 'hood' else o.corners(m['v'] - m['n'] * .004, m['t'][:, ::-1], -m['n'], m['w'], m['uv'][:, ::-1])
    for name, mat in (('jacket', 'jacket'), ('trousers', 'pants'), ('hood', 'hood')):
        garment(out[mat], {k: c[f'{name}_{k}'] for k in ('v', 't', 'n', 'w', 'uv')}, name); t = Mesh(); garment(t, bent[name], name); (v, _, n, w, _), (vt, _, nt, *_) = out[mat].arrays(), t.arrays(); out[mat].fold = morph(v, n, w, vt, nt, M, T)
    s = load('skin'); out['skin'].corners(B.pose_from_a(s['v'], s['w'], M), s['t'], skin_normals(B, M, s), s['w'], s['uv'])
    q = load('gear'); sw = q['swatch']
    def part(name, mat, bone, frame='bone', mirror=False, weights=None):
        v, t, n, uv = (q[f'{name}_{k}'] for k in ('v', 't', 'n', 'uv')); S = bone[-1]
        if name == 'glove': k = np.clip((v[:, 1] + .001) / .016, 0, 1)[:, None]; v = v - (v - [0, 0, -.002]) * [1, 0, 1] * .13 * k * k * (3 - 2 * k)      # the cuff narrows into the sleeve, which turns less than the hand
        if frame == 'boot': vv = G.place_boot(M, S, v); nn = n * [1 if S == 'R' else -1, 1, 1]
        elif frame == 'hand': vv = G.place_hand(M, S, v); nn = (n * [1 if S == 'R' else -1, 1, 1]) @ M[bone][0].T
        elif bone == 'chest': R, t0 = M[bone]; vv, nn = (v - B.apos[bone]) @ R.T + t0, n @ R.T
        else: vv, nn = place(M, bone, B, v, n)
        if frame != 'bone' and S == 'L': t, uv = t[:, ::-1], uv[:, ::-1]
        w = rigid(len(v), bone)
        if name == 'glove': k = np.clip((v[:, 1] + .016) / .036, 0, 1); k = k * k * (3 - 2 * k) * .97; w[:, INDEX[bone]] = 1 - k; w[:, INDEX[f'forearm_twist_{S}']] = k
        out[mat].corners(vv, t, nn, w, uv)
    part('helmet', 'helmet', 'head'); part('goggles', 'goggles_frame', 'head')
    for S in 'LR': part('boot_shell', 'boots', f'foot_{S}', 'boot'); part('boot_cuff', 'boots', f'shin_{S}', 'boot'); part('glove', 'gloves', f'hand_{S}', 'hand')
    part('backpack', 'backpack', 'chest'); bp = out['backpack']; bp.w[0][:, INDEX['chest']] = .62; bp.w[0][:, INDEX['spine2']] = .38; bag = bp.o
    jm = {k: c[f'jacket_{k}'] for k in ('v', 't', 'n', 'w')}; R, t = M['chest']; put = lambda p: (p - B.apos['chest']) @ R.T + t
    for v, f in g.pack_straps(put, jm['v'], jm['t'], jm['n'], cloth.locate): k, b, *_ = cloth.locate(v, jm['v'], jm['t'], .15, jm['n']); bp.add(v, tris(f), normals(v, f), np.einsum('nk,nkj->nj', b, jm['w'][jm['t'][k]]), np.tile(sw[4], (len(v), 1)))
    v, _, n, w, _ = bp.arrays(); vt, nt, _ = pack_down(c, bent, M, T, v, n, w, np.arange(len(v)) < bag); bp.fold = morph(v, n, w, vt, nt, M, T)
    v, f, n, uv = g.lens(); vv, nn = place(M, 'head', B, v, n); out['goggles_lens'].add(vv, tris(f), nn, rigid(len(v), 'head'), uv)
    # chin strap: from the ear pads under the chin
    for sx in (-1, 1):
        p = np.array([[.0835, -.018, -.018], [.0825, -.040, -.036], [.069, -.0660, -.066], [.042, -.0815, -.092], [0, -.0855, -.104]]) * [sx, 1, 1]; nn = np.array([[1, 0, -.1], [1, -.15, -.1], [.8, -.7, -.1], [.3, -1, -.2], [0, -1, -.25]]) * [sx, 1, 1]; v, f = g.ribbon(p, nn, .0165, .0016, 9); vv, n = place(M, 'head', B, v, normals(v, f)); out['helmet'].add(vv, tris(f), n, rigid(len(v), 'head'), np.tile(sw[4], (len(v), 1)))
    r = load('race'); m = {k: r[f'race_{k}'] for k in ('v', 't', 'n', 'w', 'uv')}; out['racesuit'] = Mesh(); out['racesuit'].corners(m['v'], m['t'], m['n'], m['w'], m['uv']); out['racesuit'].add(*lining(m, r['lining'], .03, .002)); return out


def bib(B, M, mesh):
    """Bib picture coordinates of the race suit vertices. Front and back follow the UV charts, so no triangle runs from one side to the other."""
    r = load('race'); m = {k: r[f'race_{k}'] for k in ('v', 't', 'n', 'w', 'rest')}; ch, *_ = garment_charts(B, m, 'race'); z = m['rest'][m['t']].mean(1)[:, 2]; back = np.array([z[ch == c].mean() > -.015 for c in range(ch.max() + 1)])[ch]
    v, t = mesh.arrays()[:2]; k, b, *_ = cloth.locate(v, m['v'], m['t'], .08, m['n']); p = np.einsum('nk,nkj->nj', b, m['rest'][m['t'][k]]); kt = cloth.locate(v[t].mean(1), m['v'], m['t'], .08, m['n'])[0]; side = np.zeros(len(v), bool)
    for c in range(3): side[t[:, c]] = back[kt]
    return bib_uv(p, side)


def decimate_uv(v, t, uv, target):
    """Quadric collapse that keeps UV charts."""
    import bpy, preview as P
    P.reset(); ob = P.mesh('d', v, t); me = ob.data; me.uv_layers.new(name='uv'); me.uv_layers[0].data.foreach_set('uv', uv.reshape(-1)); k = ob.modifiers.new('d', 'DECIMATE'); k.ratio = min(1, target / len(t)); k.use_collapse_triangulate = True; e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); a = np.empty(len(e.vertices) * 3); e.vertices.foreach_get('co', a); e.calc_loop_triangles(); T = np.empty(len(e.loop_triangles) * 3, np.int32); e.loop_triangles.foreach_get('vertices', T); L = np.empty(len(e.loop_triangles) * 3, np.int32); e.loop_triangles.foreach_get('loops', L); q = np.empty(len(e.loops) * 2); e.uv_layers[0].data.foreach_get('uv', q); return P.from_blender(a.reshape(-1, 3)), T.reshape(-1, 3), q.reshape(-1, 2)[L].reshape(-1, 3, 2)


PARTS = dict(helmet=0, goggles_frame=1, gloves=2, boots=3, backpack=4, goggles_lens=5, skin=6)   # palette index of the LOD gear mesh (vertex colour red * 16)
LOD = dict(jacket=1900, pants=1100, hood=260, helmet=900, goggles_frame=420, gloves=340, boots=760, backpack=360, skin=420, racesuit=1800)


def lod_meshes(B, M):
    c, q, s, r = over_boots(load('cloth'), B, M), load('gear'), load('skin'), load('race'); sw = q['swatch']; out = {k: Mesh() for k in ('lod_cloth', 'lod_gear', 'lod_pack', 'lod_race')}; col = {k: [] for k in out}
    def low(dst, part, v, t, n, w, uv, target):
        lv, lt, lu = decimate_uv(v, t, uv, target); k, b, _, ln, _ = cloth.locate(lv, v, t, .08, n); lw = np.einsum('nk,nkj->nj', b, w[t[np.maximum(k, 0)]]); o = out[dst].o; out[dst].corners(lv, lt, ln, lw, lu); col[dst].append(np.full(out[dst].o - o, part))
    for i, (name, mat) in enumerate((('jacket', 'jacket'), ('trousers', 'pants'), ('hood', 'hood'))): m = {k: c[f'{name}_{k}'] for k in ('v', 't', 'n', 'w', 'uv')}; low('lod_cloth', 1 if mat == 'pants' else 0, m['v'], m['t'], m['n'], m['w'], m['uv'], LOD[mat])
    T, bent = folded(c, B, M); at, to = [], []      # the same fold as the hero's, looked up on his garments
    for i, name in enumerate(('jacket', 'trousers', 'hood')): v = out['lod_cloth'].v[i]; k, b, _, _, d = cloth.locate(v, c[f'{name}_v'], c[f'{name}_t'], .08, c[f'{name}_n']); I = lambda x: np.einsum('nk,nkj->nj', b, x[c[f'{name}_t'][np.maximum(k, 0)]]); n = norm(I(bent[name]['n'])); at.append(I(bent[name]['v']) + n * d[:, None]); to.append(n)
    v, _, n, w, _ = out['lod_cloth'].arrays(); out['lod_cloth'].fold = morph(v, n, w, np.concatenate(at), np.concatenate(to), M, T)
    m = {k: r[f'race_{k}'] for k in ('v', 't', 'n', 'w', 'uv')}; low('lod_race', 0, m['v'], m['t'], m['n'], m['w'], m['uv'], LOD['racesuit'])
    def part(name, mat, bone, target, frame='bone'):
        v, t, n, uv = (q[f'{name}_{k}'] for k in ('v', 't', 'n', 'uv')); S = bone[-1]; k = 1 if S == 'R' else -1
        if name == 'helmet':   # vents become painted patches: their walls are lifted to the shell
            v = v.astype(float)
            for _ in range(4): x, y, z = v.T; d = g.shell_distance(x, y, z).astype(float); top = (y > .098) | ((z > .05) & (y > .040)); c = v - g.EC; v = v + np.where(top & (d < -.0012), np.minimum(-.0010 - d, .03), 0)[:, None] * norm(c)
            n = normals(v, t)
        if frame == 'boot': vv, nn = G.place_boot(M, S, v), n * [k, 1, 1]
        elif frame == 'hand': vv, nn = G.place_hand(M, S, v), (n * [k, 1, 1]) @ M[bone][0].T
        elif bone == 'chest': R, t0 = M[bone]; vv, nn = (v - B.apos[bone]) @ R.T + t0, n @ R.T
        else: vv, nn = place(M, bone, B, v, n)
        if frame != 'bone' and S == 'L': t, uv = t[:, ::-1], uv[:, ::-1]
        w = rigid(len(v), bone); low('lod_pack' if mat == 'backpack' else 'lod_gear', PARTS[mat], vv, t, nn, w, uv, target)
    part('helmet', 'helmet', 'head', LOD['helmet']); part('goggles', 'goggles_frame', 'head', LOD['goggles_frame']); part('backpack', 'backpack', 'chest', LOD['backpack'])
    for S in 'LR': part('boot_shell', 'boots', f'foot_{S}', 270, 'boot'); part('boot_cuff', 'boots', f'shin_{S}', 110, 'boot'); part('glove', 'gloves', f'hand_{S}', 170, 'hand')
    flat = lambda n: np.tile(sw[0], (n, 1)); v, f, n, _ = g.lens(10, 5); vv, nn = place(M, 'head', B, v, n); out['lod_gear'].add(vv, tris(f), nn, rigid(len(v), 'head'), flat(len(v))); col['lod_gear'].append(np.full(len(v), PARTS['goggles_lens']))
    sv = B.pose_from_a(s['v'], s['w'], M); sn = skin_normals(B, M, s); lv, lt, _ = decimate_uv(sv, s['t'], s['uv'], LOD['skin']); k, b, _, ln, _ = cloth.locate(lv, sv, s['t'], .05, sn); lv = lv - ln * .004; out['lod_gear'].add(lv, lt, ln, np.einsum('nk,nkj->nj', b, s['w'][s['t'][k]]), flat(len(lv))); col['lod_gear'].append(np.full(len(lv), PARTS['skin']))
    v, _, n, w, _ = out['lod_pack'].arrays(); w = w * 0; w[:, INDEX['chest']] = .62; w[:, INDEX['spine2']] = .38; out['lod_pack'].w = [w]; vt, nt, _ = pack_down(c, bent, M, T, v, n, w, np.ones(len(v), bool)); out['lod_pack'].fold = morph(v, n, w, vt, nt, M, T); z = np.zeros((out['lod_gear'].o, 3)); out['lod_gear'].fold = (z, z); return out, col      # the gear shares its material, so it has the target too: nothing moves


def skin_normals(B, M, s):
    n = np.zeros_like(s['n'])
    for k in NAMES: w = s['w'][:, INDEX[k]]; n += w[:, None] * (s['n'] @ (M[k][0] @ B.arot[k].T).T)
    return norm(n)


LOOK = dict(racesuit=((.1, .25, .6), .4), lod_cloth=((.6, .05, .04), .6), lod_gear=((.6, .6, .6), .4), lod_pack=((.1, .2, .2), .7), lod_race=((.1, .25, .6), .4), hood=((.6, .05, .04), .6), jacket=((.6, .05, .04), .6), pants=((.03, .04, .07), .65), skin=((.6, .4, .3), .5), helmet=((.8, .8, .8), .25), goggles_frame=((.05, .05, .05), .5), goggles_lens=((.9, .4, .1), .05), gloves=((.04, .04, .04), .7), boots=((.7, .7, .7), .3), backpack=((.1, .15, .2), .7), jacket_accent=((.1, .1, .1), .6))


def skeleton(G_, B, M):
    ids = {}
    for n, p in BONES: ids[n] = G_.node(n, ids.get(p), translation=[round(float(x), 5) for x in B.offset[n]])
    I = np.zeros((len(NAMES), 4, 4))
    for i, n in enumerate(NAMES): R, t = M[n]; I[i, :3, :3] = R.T; I[i, :3, 3] = -R.T @ t; I[i, 3, 3] = 1
    return G_.skin([ids[n] for n in NAMES], I)


def write_skinned(path, meshes, B, M, col=None):
    G_ = Glb(); sk = skeleton(G_, B, M); total = 0
    for name, m in meshes.items():
        if not m.v: continue
        v, t, n, w, uv = m.arrays(); j, q = top4(w); uv2 = bib(B, M, m) if name in ('racesuit', 'lod_race') else None; cc = np.repeat(np.concatenate(col[name])[:, None] * 16 / 255, 4, 1) if col else None; a = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1); t = t[a > 1e-10]; c, r = LOOK[name]; G_.node(name, mesh=G_.mesh(name, [G_.primitive(v, t, n, uv, G_.material(name, c, r, 1 if 'lens' in name else 0), j, q, uv2, cc, m.fold)]), skin=sk); total += len(t); log(f'{name:14s} {len(t):6d} triangles {len(v):6d} vertices')
    G_.save(path); import os; log(path, total, 'triangles', os.path.getsize(path) // 1024, 'KB')


def write_gear(path):
    G_ = Glb(); q = load('gear'); top, base, polem, bind = G_.material('ski'), G_.material('ski_base'), G_.material('pole'), G_.material('binding'); total = 0
    def body_mesh(name, lod=False): v, t, n, uv, c = E.ski(name, 16 if lod else 46); return G_.mesh(f'skibody_{name}' + ('_lod' if lod else ''), [G_.primitive(v, t, n, uv, top, color=c)])
    bm = {n: body_mesh(n) for n in E.SETS}; i, s, u = weld(q['binding_t'], q['binding_uv']); bmesh = G_.mesh('binding', [G_.primitive(q['binding_v'][s], i, q['binding_n'][s], u, bind)])
    for S in 'LR': n = G_.node(f'ski_{S}'); G_.node(f'skibody_{S}', n, mesh=bm['allmountain']); G_.node(f'binding_{S}', n, mesh=bmesh)
    lib = G_.node('library')
    for n in E.SETS: G_.node(f'set_{n}', lib, mesh=bm[n])
    G_.node('set_lod', lib, mesh=body_mesh('allmountain', True))
    def pole(name, mirror, **k): v, t, n, c = E.pole(**k); v, n, t = (v * [-1, 1, 1], n * [-1, 1, 1], t[:, ::-1]) if mirror else (v, n, t); return G_.mesh(name, [G_.primitive(v, t, n, np.zeros((len(v), 2)), polem, color=c)])
    for S in 'LR': G_.node(f'pole_{S}', mesh=pole(f'pole_{S}', S == 'L')); G_.node(f'polebent_{S}', lib, mesh=pole(f'polebent_{S}', S == 'L', bent=True))
    G_.node('pole_lod', lib, mesh=pole('pole_lod', False, lod=True)); G_.save(path); import os; log(path, os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__':
    B = body.Body(); M = B.bind(); write_skinned(f'{OUT}/skier.glb', hero_meshes(B, M), B, M); lod, col = lod_meshes(B, M); write_skinned(f'{OUT}/skier_lod.glb', lod, B, M, col); write_gear(f'{OUT}/gear.glb')
