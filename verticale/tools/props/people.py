"""Low-poly people for the crowd, the race staff and the lifts: smooth implicit bodies (capsules blended with a soft
minimum, cloth folds) polygonised, decimated by Blender, coloured by region and exported in two key poses that the
vertex shader blends. Region ids (>= 8 in the emission slot) receive a random palette colour per person."""
import math
import numpy as np
from mesh import Mat, Mesh, srgb, LAYERS

REG = dict(jacket=8, pants=9, hat=10, skin=11, glove=12, boots=13, goggle=14, accent=15)
BASE = dict(jacket=(1, 1, 1), pants=(1, 1, 1), hat=(1, 1, 1), skin=(1, 1, 1), glove=srgb('#1a1c20'), boots=srgb('#2a2d33'), goggle=srgb('#0e1013'), accent=(1, 1, 1))
LAY = dict(jacket='fabric', pants='fabric', hat='fabric', skin='plain', glove='fabric', boots='plain', goggle='glass', accent='fabric')
v3 = lambda *a: np.array(a, float)


def pose(**k):
    """Joint positions of a 1.76 m adult, faces -z; keyword overrides."""
    J = dict(pelvis=v3(0, .95, 0), chest=v3(0, 1.32, -.01), neck=v3(0, 1.49, -.01), head=v3(0, 1.625, -.03), look=v3(0, 0, -1),
             shL=v3(-.185, 1.42, 0), elL=v3(-.27, 1.16, .03), haL=v3(-.25, .93, -.06), shR=v3(.185, 1.42, 0), elR=v3(.27, 1.16, .03), haR=v3(.25, .93, -.06),
             hiL=v3(-.10, .91, 0), knL=v3(-.12, .50, -.04), anL=v3(-.13, .12, .02), toL=v3(-.15, .05, -.16), hiR=v3(.10, .91, 0), knR=v3(.12, .50, -.04), anR=v3(.13, .12, .02), toR=v3(.15, .05, -.16))
    for n, p in k.items(): J[n] = v3(*p)
    return J


def cap(P, a, b, r0, r1):
    d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1); return np.linalg.norm(P - a - t[..., None] * d, axis=-1) - (r0 + (r1 - r0) * t)
def ell(P, c, r): q = (P - c) / r; k = np.linalg.norm(q, axis=-1); return (k - 1) * min(r)
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)


def parts(P, J, o):
    """dict region -> distance"""
    up = v3(0, 1, 0); n = o['hem']; lk = J['look'] / np.linalg.norm(J['look']); sd = np.cross(lk, up); sd /= np.linalg.norm(sd)
    fold = .006 * np.sin(38 * P[..., 1] + 9 * P[..., 0] + 4 * np.sin(11 * P[..., 2])) + .004 * np.sin(61 * P[..., 1] - 17 * P[..., 2] + 23 * P[..., 0])
    c = lambda P, s: (P - s) * v3(1, 1, 1)
    Q = P.copy(); m = (J['pelvis'] + J['chest']) / 2; Q[..., 0] = m[0] + (P[..., 0] - m[0]) * .74                      # wider than deep
    sh = lambda s: J['sh' + s] + (J['chest'] - J['sh' + s]) * v3(.13, 0, 0) - up * .022; nb = J['neck'] - up * .035
    t = smin(cap(Q, J['pelvis'] + up * (-.14 if n else -.02), J['chest'] - up * .01, .146 + .012 * n, .140), cap(P, sh('L') - up * .03, sh('R') - up * .03, .070, .070), .09)
    for s in 'LR': t = smin(t, cap(P, nb, sh(s) - up * .004, .062, .058), .05)                                                     # the shoulders slope down from the neck
    if n: t = np.maximum(t, (J['pelvis'][1] - .13) - P[..., 1] + .012 * np.sin(14 * P[..., 0] + 5 * P[..., 2]))                     # straight hem
    arm = lambda s: smin(cap(P, sh(s) - up * .006, J['el' + s], .068, .058), cap(P, J['el' + s], J['ha' + s] + (J['el' + s] - J['ha' + s]) * .12, .062, .052), .03)
    jk = smin(smin(t, arm('L'), .06), arm('R'), .06); jk = smin(jk, cap(P, J['chest'] + up * .12, J['neck'] + up * (-.03 if o.get('split') else .035), .080, .070), .04) + fold
    leg = lambda s: smin(cap(P, J['hi' + s], J['kn' + s], .098, .075), cap(P, J['kn' + s], J['an' + s] + up * .03, .075, .082), .03)
    H = J['head']; head = smin(ell(P, H, v3(.078, .108, .094)), ell(P, H + lk * .03 - up * .055, v3(.055, .06, .06)), .04); nose = ell(P, H + lk * .098 - up * .022, v3(.014, .02, .018))
    gait = cap(P, J['neck'] - up * .03, H - up * .055 + lk * .012, .074, .066) + .004 * np.sin(95 * P[..., 1])
    if o['buff']: gait = smin(gait, ell(P, H + lk * .028 - up * .058, v3(.068, .058, .078)), .03)                                      # drawn up over the nose
    out = dict(jacket=jk, accent=gait, pants=smin(leg('L'), leg('R'), .035) + fold * .9, skin=smin(head, nose, .015),
               glove=np.minimum(*(cap(P, J['ha' + s] - (J['el' + s] - J['ha' + s]) / np.linalg.norm(J['el' + s] - J['ha' + s]) * .01, J['ha' + s] - (J['el' + s] - J['ha' + s]) / np.linalg.norm(J['el' + s] - J['ha' + s]) * .085, .050, .044) for s in 'LR')),
               boots=np.minimum(*(smin(cap(P, J['an' + s] + up * .16, J['an' + s] - up * .03, .072, .070), cap(P, J['an' + s] - up * .045 + v3(0, 0, .03), J['to' + s], .055, .05), .05) for s in 'LR')))
    if o['hat'] == 'beanie': out['hat'] = np.minimum(np.maximum(ell(P, H + up * .035 + -lk * .01, v3(.094, .115, .108)), (H[1] + .03) - P[..., 1] - .35 * ((P - H) @ lk) * -1 * .5), ell(P, H + up * .165 - lk * .01, v3(.035, .035, .035)))
    elif o['hat'] == 'helmet': out['hat'] = np.maximum(ell(P, H + up * .03 - lk * .012, v3(.112, .125, .128)), np.minimum((P - H) @ lk - .045, (H[1] + .055) - P[..., 1]) * .8)
    elif o['hat'] == 'hood': out['jacket'] = smin(out['jacket'], np.maximum(ell(P, H + up * .02 - lk * .025, v3(.115, .14, .125)), (P - H) @ lk - .03), .04)
    if o['goggles']:
        c = H + up * (.022 if not o['up'] else .10) + lk * .018; r = v3(.090, .044, .100) if o['goggles'] != 'glasses' else v3(.084, .026, .090); out['goggle'] = np.maximum(ell(P, c, r), -((P - H) @ lk) + (.02 if o['goggles'] != 'glasses' else .055))
        if o['goggles'] != 'glasses': out['glove'] = np.minimum(out['glove'], np.maximum(ell(P, c - lk * .018, v3(.101, .125, .118)), np.abs((P - c) @ up) - .014))                       # strap
    if o['pack']: out['accent'] = np.minimum(gait if not o.get('split') else 9., ell(P, J['chest'] - up * .08 + v3(0, 0, .18), v3(.16, .24, .10)))
    return out


def shown(d, o): return {k: v for k, v in d.items() if not (o.get('split') and k in ('skin', 'hat', 'goggle') or o.get('split') and k == 'accent' and not o['pack'])}


def sdf(P, J, o):
    d = shown(parts(P, J, o), o); k = list(d); s = d[k[0]]
    for n in k[1:]: s = smin(s, d[n], .012)
    return s


def head(m, o, seg):
    """Head built ring by ring (origin at its centre, looking at -z), so that scarf, face, goggles and hat meet in clean lines."""
    def ring(y, w, front, back, lift=0.):
        out = []
        for k in range(seg):
            t = 2 * math.pi * k / seg; x, z = math.sin(t), -math.cos(t); d = front if z < 0 else back; out.append((x * w, y + lift * max(0., -z) ** 2, z * d))
        return out
    def part(reg, rings, caps=(False, False), rough=None):
        c = Mat(LAY[reg], (1, 1, 1), rough={'boots': .5, 'skin': .6, 'goggle': .30}.get(reg, .95) if rough is None else rough); k = m.n; rings = rings if seg > 10 or len(rings) < 4 else [rings[0], *rings[1:-1:2], rings[-1]]; m.loft([r[::-1] for r in rings], c(color=BASE[reg]), 70, caps)
        for i in range(k, m.n): m.mat[i] = (*m.mat[i][:3], REG[reg])
    hat = o['hat']; buff = o['buff']; y1 = -.014 if buff else -.105
    part('jacket', [ring(-.215, .098, .098, .098), ring(-.160, .090, .094, .092), ring(-.112, .092, .104, .092, .010), ring(-.106, .087, .099, .087, .010), ring(-.150, .076, .080, .078)])                 # stand-up collar
    if buff: part('accent', [ring(-.160, .068, .066, .070), ring(-.118, .070, .080, .074), ring(-.092, .073, .096, .080), ring(-.064, .078, .101, .088), ring(-.040, .082, .104, .096, .004), ring(y1, .082, .109, .098, .012), ring(y1 + .001, .075, .100, .09, .012)])
    else: part('accent', [ring(-.160, .068, .066, .070), ring(-.128, .068, .062, .074)]); part('skin', [ring(-.128, .034, .058, .040), ring(-.112, .050, .082, .055), ring(-.085, .063, .091, .072), ring(-.050, .072, .090, .088), ring(-.020, .075, .093, .094)])
    part('skin', [ring(-.022, .075, .093, .094), ring(.018, .076, .087, .097), ring(.050, .077, .090, .098), ring(.090, .070, .080, .092)])
    n = 8 if seg > 10 else 3; a0 = math.radians(74)                                                     # goggles: a curved lens standing off the face, dark frame around it
    if not buff and seg > 10: part('skin', [[(.016, -.036, -.086), (0, .012, -.082), (-.016, -.036, -.086), (0, -.044, -.088)], [(.010, -.032, -.107), (0, -.010, -.103), (-.010, -.032, -.107), (0, -.038, -.102)], [(.004, -.029, -.114), (0, -.020, -.114), (-.004, -.029, -.114), (0, -.034, -.110)]], (False, True))      # nose
   
    if o['goggles']:
        thin = o['goggles'] == 'glasses'; lo, hi, r = (-.004, .034, 1.08) if thin else (-.026, .062, 1.24); lift = .085 if o['up'] else 0; w = .068 if thin else .076
        def lens(y, k, q): t = a0 * (2 * k / n - 1) * (.92 if thin else 1); s_ = q * r; sag = .012 * (abs(t) / a0) ** 2; return (math.sin(t) * w * s_ * 1.06, y + lift + (-sag if y > .02 else sag * .7), -math.cos(t) * .088 * s_ - .010)
        F = [(j * (n + 1) + i, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1, j * (n + 1) + i + 1) for j in range(1) for i in range(n)]; G = lambda ys, qs: [lens(y, k, q) for y, q in zip(ys, qs) for k in range(n + 1)]
        def put(P, F, mat): m.poly(P, F, mat, 75); (m.poly(P, [f[::-1] for f in F], mat, 75) if seg > 10 else None)
        frame_ = Mat('plain', srgb('#15171b'), rough=.5); put(G((lo + .010, hi - .010), (1.02, 1.02)), F, Mat('plain', srgb('#0e1a2c' if not thin else '#0b0c0f'), rough=.13, metal=.55))
        if not thin:
            if seg > 10:
              for ys, qs in (((lo, lo + .012), (.90, 1.03)), ((hi - .012, hi), (1.03, .90))): put(G(ys, qs), F, frame_)
            q = 1.30 if hat == 'helmet' else 1.16; part('glove', [ring(y + lift + .004, .086 * q, .06, .096 * q) for y in (.004, .034)])   # strap
    if hat == 'hood': part('hat', [ring(.040, .080, .092, .098, .020), ring(.070, .080, .090, .098, .014), ring(.105, .066, .072, .084), ring(.128, .034, .038, .046)], (False, True))      # a cap under the hood
    elif hat == 'beanie': part('hat', [ring(.012, .088, .097, .106, .034), ring(.016, .096, .105, .114, .034), ring(.066, .096, .104, .113, .014), ring(.077, .089, .097, .107, .012), ring(.112, .074, .080, .092), ring(.138, .046, .050, .062), ring(.150, .012, .014, .020)], (False, True)); part('hat', [ring(.142 + .034 * (1 - math.cos(a)), .030 * math.sin(a) + .002, .030 * math.sin(a) + .002, .030 * math.sin(a) + .002) for a in np.linspace(.35, 2.9, 4 if seg > 10 else 3)], (False, True))
    elif hat == 'helmet':
        def shell(y, w, f, b, ear): return [(x, yy - ear * max(0., 1 - abs(z / .115 - .10) * 1.9), z) for x, yy, z in ring(y, w, f, b, .0)]
        part('hat', [shell(.052, .104, .112, .116, .100), shell(.054, .112, .124, .128, .102), shell(.080, .116, .128, .134, .05), shell(.112, .108, .118, .126, .012), shell(.142, .082, .090, .098, 0), shell(.160, .040, .044, .050, 0), shell(.163, .008, .010, .010, 0)], (False, True), rough=.35)


BONES = [('pelvis', 'chest', .17), ('neck', 'head', .12), ('shL', 'elL', .07), ('elL', 'haL', .06), ('shR', 'elR', .07), ('elR', 'haR', .06), ('hiL', 'knL', .09), ('knL', 'anL', .08), ('hiR', 'knR', .09), ('knR', 'anR', .08), ('anL', 'toL', .06), ('anR', 'toR', .06)]


def warp(P, N, A, B):
    """Linear blend skinning from pose A to pose B."""
    W, X, Y = [], [], []
    for a, b, r in BONES:
        d0, d1 = A[b] - A[a], B[b] - B[a]; w = np.exp(-np.maximum(cap(P, A[a], A[b], r, r) + .02, 0) / .018) * (1.0 if a != 'pelvis' else 1.0)
        if a == 'neck': w *= 2
        u, v = d0 / np.linalg.norm(d0), d1 / np.linalg.norm(d1); c = u @ v; x = np.cross(u, v); K = np.array([[0, -x[2], x[1]], [x[2], 0, -x[0]], [-x[1], x[0], 0]]); R = np.eye(3) + K + K @ K / max(1 + c, 1e-3)
        W.append(w + 1e-9); X.append((P - A[a]) @ R.T + B[a]); Y.append(N @ R.T)
    W = np.array(W); W /= W.sum(0); return (W[..., None] * np.array(X)).sum(0), (W[..., None] * np.array(Y)).sum(0)


def decimate(V, F, target):
    import bpy
    me = bpy.data.meshes.new('p'); me.from_pydata(V.tolist(), [], F.tolist()); me.update(); ob = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(ob)
    md = ob.modifiers.new('d', 'DECIMATE'); md.ratio = target / len(F); md.use_collapse_triangulate = True; dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg).to_mesh()
    v = np.array([x.co[:] for x in ev.vertices]); f = np.array([p.vertices[:] for p in ev.polygons]); bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); return v, f


def straighten(v, f, A, o, grad, on):
    """Pulls the vertices that lie near a border between two colours onto it, along the skin: hems, goggles and collars get a clean edge instead of saw teeth."""
    if not on: return v
    near = lambda P: (lambda D: np.sort(D, 0)[:2])(np.stack(list(shown(parts(P, A, o), o).values())))
    e = 1e-3; ed = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); L = np.linalg.norm(v[ed[:, 0]] - v[ed[:, 1]], axis=1); room = np.full(len(v), 1.0); np.minimum.at(room, ed[:, 0], L); np.minimum.at(room, ed[:, 1], L); start = v.copy()
    for _ in range(6):
        D = near(v); gap = D[1] - D[0]; G = np.stack([(lambda a, b: (a[1] - a[0]) - (b[1] - b[0]))(near(v + v3(*d)), near(v - v3(*d))) for d in ((e, 0, 0), (0, e, 0), (0, 0, e))], -1) / (2 * e); n = grad(v); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9; G -= (G * n).sum(1, keepdims=True) * n; l2 = (G ** 2).sum(1)
        move = -G * (gap / np.maximum(l2, .15))[:, None]; ok = (np.linalg.norm(move, axis=1) < room * .45) & (l2 > .05); w = v + move * ok[:, None] * .8; w -= n * np.clip(sdf(w, A, o), -.01, .01)[:, None]; far = np.linalg.norm(w - start, axis=1) > room * .5; w[far] = v[far]; v = w
    return v


def body(m, A, B, opt, tris, split=False):
    from skimage.measure import marching_cubes
    o = dict(split=split, hem=1, hat='beanie', goggles=True, up=False, pack=False, buff=False); o.update(opt); pts = np.array(list(v for k, v in A.items() if k != 'look')); lo, hi = pts.min(0) - .28, pts.max(0) + .28; s = .016
    ax = [np.arange(lo[i], hi[i], s) for i in range(3)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1); D = sdf(G, A, o); V, F, _, _ = marching_cubes(D, 0, spacing=(s,) * 3); V += lo
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    while True:                                                                          # strong decimation can tear a limb off: retry with more triangles
        v, f = decimate(V, F, tris); q = [abs(getattr(v, k)(0) - getattr(V, k)(0)).max() for k in ('min', 'max')]
        if max(q) < .075 or tris > 1000: break
        tris = int(tris * 1.25)
    e = 1e-3; grad = lambda P: np.stack([sdf(P + v3(*d), A, o) - sdf(P - v3(*d), A, o) for d in ((e, 0, 0), (0, e, 0), (0, 0, e))], -1)
    for _ in range(2): g = grad(v); g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-9; v = v - g * np.clip(sdf(v, A, o), -.02, .02)[:, None]
    v = straighten(v, f, A, o, grad, max(q) < .075 and tris > 900); g = grad(v); n = g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-9); p1, _ = warp(v, n, A, B)
    fc = v[f].mean(1); fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); flip = (fn * n[f].mean(1)).sum(1) < 0; f[flip] = f[flip][:, ::-1]
    d = shown(parts(fc, A, o), o); names = list(d); reg = np.array(names)[np.argmin(np.stack([d[k] for k in names]), 0)]; seen = {}
    for t, r in zip(f, reg):
        ids = []
        for i in t:
            k = (i, r)
            if k not in seen:
                seen[k] = m.n; m.n += 1; m.pos.append(v[i]); m.nor.append(n[i]); m.uv.append((v[i][0] * 1.5 + v[i][2], v[i][1] * 1.5)); m.tint.append(BASE[r]); m.mat.append((LAYERS.index(LAY[r]), {'boots': .5, 'skin': .6, 'goggle': 1.0}.get(r, .95), 0, REG[r])); m.noao.append(False); m.B.append(p1[i])
            ids.append(seen[k])
        m.idx.append(tuple(ids))


def attach(m, fn, a, b):
    """Rigid accessory: fn(mesh) builds it in the space of frame a (R, origin); pose B uses frame b."""
    k = m.n; fn(m); P = np.array(m.pos[k:]); N = np.array(m.nor[k:]); (Ra, oa), (Rb, ob) = a, b
    for i in range(len(P)): m.pos[k + i] = Ra @ P[i] + oa; m.nor[k + i] = Ra @ N[i]; m.B.append(Rb @ P[i] + ob)


def fr(z, o, up=(0, 1, 0)):
    from mesh import frame
    return frame(z, up), np.asarray(o, float)


def person(name, A, B, opt=None, extra=None, tris=(2300, 540, 200)):
    def make(lod):
        m = Mesh(name, 50); m.B = []; opt_ = dict(hem=1, hat='beanie', goggles=True, up=False, pack=False, buff=False); opt_.update(opt or {}); body(m, A, B, opt_, int(tris[lod] * (.80 if lod == 0 else .72)) if lod < 2 else tris[lod], lod < 2)
        if lod < 2: attach(m, lambda q: head(q, opt_, 16 if lod == 0 else 7), *(fr(-J['look'], J['head']) for J in (A, B)))
        if extra: extra(m, lod, A, B)
        m.aogain = .75; return m
    return make


ALU, WOOD = Mat('steel', (1, 1, 1), rough=.8, metal=.5), Mat('beam', (1.1, 1, .9))
CLOTH = [Mat('fabric', (1, 1, 1), rough=.9), Mat('fabric', (1, 1, 1), rough=.9), Mat('fabric', (1, 1, 1), rough=.9)]


def flag(m, lod):
    """Hand flag: three vertical bands, regions 16..18 take the colours of the country; stick along +z."""
    m.cyl((0, 0, -.12), (0, 0, .95), .009, WOOD, 5 if lod == 0 else 3); n = 9 if lod == 0 else (6 if lod == 1 else 3)
    for side in (0, 1):
        for b in range(3):
            k0 = m.n; c = n // 3; P = [(0, .02 + .62 * (b * c + i) / (3 * c), .50 + .42 * j) for j in (0, 1) for i in range(c + 1)]; F = [(i, i + 1, c + 2 + i, c + 1 + i) for i in range(c)]
            m.poly(P, F if side else [f[::-1] for f in F], CLOTH[b], uv=[[(P[q][1] / .62, j) for q, j in zip(f, (0, 0, 1, 1))] for f in (F if side else [f[::-1] for f in F])])
            for i in range(k0, m.n): m.mat[i] = (LAYERS.index('fabric'), .9, 0, 16 + b)


def bell(m, lod):
    s = 8 if lod == 0 else 5; prof = [(.065, -.155), (.062, -.15), (.045, -.06), (.02, -.035)]; m.lathe(prof, Mat('plain', srgb('#b98a2f'), rough=.35, metal=.9), s); m.tube([(-.03, -.04, 0), (0, .02, 0), (.03, -.04, 0)], .008, Mat('fabric', srgb('#8e1420')), 4)


def rake(m, lod):
    """Course worker's rake: handle along +z from the hands down to the wide head."""
    m.cyl((0, 0, -.55), (0, 0, 1.25), .014, ALU, 6 if lod == 0 else 3); m.box(0, -.02, 1.27, .85, .05, .035, ALU)
    if lod == 0:
        for i in range(14): m.box(-.40 + .0615 * i, -.10, 1.27, .012, .09, .02, ALU)
    else: m.box(0, -.09, 1.27, .8, .08, .015, ALU)


def ski_pair(length=1.7):
    def f(m, lod):
        for s in (-1, 1):
            c = Mat('plain', (1, 1, 1), rough=.35); k = m.n; pts = [(-.045, 0, .72), (.045, 0, .72), (.036, 0, 0), (.05, 0, -.78), (.02, .07, -.98), (-.02, .07, -.98), (-.05, 0, -.78), (-.036, 0, 0)]
            P = [(x + s * .14, y - .012, z) for x, y, z in pts] + [(x + s * .14, y + .012, z) for x, y, z in pts]; F = [(0, 1, 2, 7), (7, 2, 3, 6), (6, 3, 4, 5)]
            m.poly(P, [q for q in F] + [tuple(8 + i for i in q[::-1]) for q in F] + [(i, i + 8, (i + 1) % 8 + 8, (i + 1) % 8) for i in range(8)], c)
            for i in range(k, m.n): m.mat[i] = (0, .35, 0, REG['accent'])
            if lod < 2: m.box(s * .14, .012, .02, .07, .05, .34, Mat('plain', srgb('#22252a')))
    return f


def radio(m, lod):
    m.box(0, 0, 0, .05, .13, .03, Mat('plain', srgb('#121418')))
    if lod == 0: m.cyl((.015, .06, 0), (.015, .17, 0), .005, Mat('plain', srgb('#121418')), 4)


def poles(m, lod): m.cyl((0, 0, .06), (0, 0, -1.08), .009, ALU, 5 if lod == 0 else 3); (m.lathe([(.04, 0), (.0, .02)], Mat('plain', srgb('#1b1d21')), 6) if False else None)


REST = pose()
def shift(J, d): return {k: (v + v3(*d) if k != 'look' else v) for k, v in J.items()}

def mk():
    P = {}; e = lambda J, s: J['ha' + s] - J['el' + s]
    # hands in the pockets, turning the head
    a = pose(elL=(-.31, 1.17, .07), haL=(-.19, .98, -.10), elR=(.31, 1.17, .07), haR=(.19, .98, -.10), look=(.25, 0, -1)); b = dict(a, head=a['head'] + v3(-.02, -.004, -.01), chest=a['chest'] + v3(-.02, 0, 0), shL=a['shL'] + v3(-.02, -.008, -.02), shR=a['shR'] + v3(-.02, .008, .02))
    P['p_stand'] = person('p_stand', a, b, dict(hat='beanie', up=False, buff=True), tris=(2800, 560, 200))
    # clapping
    a = pose(elL=(-.28, 1.20, -.12), haL=(-.12, 1.30, -.34), elR=(.28, 1.20, -.12), haR=(.12, 1.30, -.34)); b = dict(a, haL=v3(-.035, 1.33, -.35), haR=v3(.035, 1.33, -.35), elL=v3(-.25, 1.18, -.14), elR=v3(.25, 1.18, -.14))
    P['p_clap'] = person('p_clap', a, b, dict(hat='hood', goggles=True, buff=True))
    # both arms up
    a = pose(elL=(-.36, 1.60, -.03), haL=(-.30, 1.86, -.10), elR=(.36, 1.60, -.03), haR=(.30, 1.86, -.10), look=(0, .1, -1)); b = shift(dict(a, elL=v3(-.32, 1.68, -.02), haL=v3(-.38, 1.96, -.05), elR=v3(.32, 1.68, -.02), haR=v3(.38, 1.96, -.05)), (0, .05, 0)); b.update({k: a[k] + v3(0, .035, 0) for k in ('anL', 'toL', 'anR', 'toR')})
    P['p_cheer'] = person('p_cheer', a, b, dict(hat='beanie'))
    # flag waving
    a = pose(elR=(.33, 1.55, -.12), haR=(.42, 1.82, -.20), elL=(-.30, 1.17, .05), haL=(-.21, 1.0, -.10)); b = dict(a, elR=v3(.26, 1.62, -.14), haR=v3(.10, 1.90, -.24))
    P['p_flag'] = person('p_flag', a, b, dict(hat='beanie'), lambda m, l, A, B: attach(m, lambda q: flag(q, l), fr((.35, 1, -.05), A['haR'], (1, 0, 0)), fr((-.55, 1, -.05), B['haR'], (1, 0, 0))))
    # cowbell
    a = pose(elR=(.30, 1.20, -.16), haR=(.22, 1.38, -.38), elL=(-.31, 1.17, .07), haL=(-.19, .98, -.10)); b = dict(a, haR=v3(.24, 1.22, -.42), elR=v3(.31, 1.17, -.14))
    P['p_bell'] = person('p_bell', a, b, dict(hat='helmet', up=False), lambda m, l, A, B: attach(m, lambda q: bell(q, l), fr((0, .25, -1), A['haR'] + v3(0, -.03, -.07)), fr((.2, -.5, -1), B['haR'] + v3(0, -.03, -.07))))
    # photographer
    a = pose(elL=(-.22, 1.30, -.20), haL=(-.075, 1.55, -.24), elR=(.24, 1.28, -.16), haR=(.09, 1.56, -.20), head=(0, 1.615, -.04)); b = dict(a, chest=a['chest'] + v3(.03, 0, 0), haL=a['haL'] + v3(.03, .01, 0), haR=a['haR'] + v3(.03, .01, 0))
    def cam(m, l): m.box(0, -.05, 0, .15, .10, .08, Mat('plain', srgb('#121418'))); m.cyl((0, 0, -.04), (0, 0, -.26), .042, Mat('plain', srgb('#e2e3e4')), 8 if l == 0 else 5, .055)
    P['p_photo'] = person('p_photo', a, b, dict(hat='beanie', goggles=False, pack=True), lambda m, l, A, B: attach(m, lambda q: cam(q, l), (np.eye(3), A['head'] + v3(0, .0, -.18)), (np.eye(3), B['head'] + v3(.03, .01, -.18))))
    # course worker raking
    a = pose(pelvis=(0, .92, .04), chest=(0, 1.27, -.10), neck=(0, 1.43, -.17), head=(0, 1.555, -.23), look=(0, -.35, -1), shL=(-.185, 1.37, -.08), shR=(.185, 1.37, -.08), elL=(-.24, 1.13, -.26), haL=(-.03, 1.02, -.48), elR=(.27, 1.12, -.02), haR=(.10, 1.12, -.20), knL=(-.14, .50, -.16), anL=(-.15, .12, -.12), toL=(-.17, .05, -.30), anR=(.15, .12, .14), toR=(.19, .05, -.03), hiL=(-.10, .88, .02), hiR=(.10, .88, .04))
    b = dict(a, chest=v3(0, 1.29, -.02), neck=v3(0, 1.45, -.07), head=v3(0, 1.575, -.12), shL=v3(-.185, 1.39, 0), shR=v3(.185, 1.39, 0), elL=v3(-.26, 1.14, -.12), haL=v3(-.03, 1.02, -.32), elR=v3(.29, 1.13, .10), haR=v3(.10, 1.13, -.05))
    rk = lambda J, z: fr(v3(-.02, .10, -z) - J['haL'], J['haL'])
    P['p_rake'] = person('p_rake', a, b, dict(hat='helmet'), lambda m, l, A, B: attach(m, lambda q: rake(q, l), rk(A, 1.38), rk(B, 1.18)))
    # starter: one hand ahead on the racer's shoulder level, then down
    a = pose(elL=(-.30, 1.20, -.12), haL=(-.33, 1.12, -.38), elR=(.24, 1.22, -.12), haR=(.12, 1.47, -.16), look=(-.1, 0, -1)); b = dict(a, elL=v3(-.31, 1.30, -.18), haL=v3(-.30, 1.36, -.46))
    P['p_starter'] = person('p_starter', a, b, dict(hat='beanie', buff=True), lambda m, l, A, B: attach(m, lambda q: radio(q, l), (np.eye(3), A['haR'] + v3(-.02, .0, -.06)), (np.eye(3), B['haR'] + v3(-.02, .0, -.06))), tris=(2800, 640, 170))
    # skier waiting, skis on
    a = pose(elL=(-.31, 1.16, -.06), haL=(-.33, 1.02, -.30), elR=(.31, 1.16, -.06), haR=(.33, 1.02, -.30), knL=(-.13, .53, -.09), anL=(-.14, .15, .03), toL=(-.14, .08, -.16), knR=(.13, .53, -.09), anR=(.14, .15, .03), toR=(.14, .08, -.16)); b = dict(a, head=a['head'] + v3(.03, 0, 0), chest=a['chest'] + v3(.02, -.01, 0))
    def gear(m, l, A, B):
        attach(m, lambda q: ski_pair()(q, l), (np.eye(3), v3(0, .02, .02)), (np.eye(3), v3(0, .02, .02)))
        for s in 'LR': d = v3((-.12 if s == 'L' else .12), -1, -.12); attach(m, lambda q: poles(q, l), fr(-d, A['ha' + s]), fr(-d, B['ha' + s]))
    P['p_skier'] = person('p_skier', a, b, dict(hat='helmet', buff=True), gear, tris=(2700, 580, 200))
    # chairlift passenger, origin = middle of the seat edge under the pelvis
    J = pose(pelvis=(0, .12, .10), chest=(0, .50, .14), neck=(0, .67, .11), head=(0, .80, .08), shL=(-.185, .60, .13), shR=(.185, .60, .13), elL=(-.27, .36, .0), haL=(-.18, .27, -.30), elR=(.27, .36, .0), haR=(.18, .27, -.30), hiL=(-.10, .10, .06), knL=(-.12, .10, -.40), anL=(-.13, -.30, -.42), toL=(-.13, -.37, -.60), hiR=(.10, .10, .06), knR=(.12, .10, -.40), anR=(.13, -.30, -.42), toR=(.13, -.37, -.60)); K = dict(J, head=J['head'] + v3(.02, 0, 0))
    P['p_sit'] = person('p_sit', J, K, dict(hat='helmet', hem=0), lambda m, l, A, B: attach(m, lambda q: ski_pair()(q, l), (np.eye(3), v3(0, -.43, -.42)), (np.eye(3), v3(0, -.43, -.42))), tris=(1300, 380, 150))
    # sitting on a bench
    J = pose(pelvis=(0, .13, .08), chest=(0, .50, .06), neck=(0, .67, .02), head=(0, .80, -.01), shL=(-.185, .60, .04), shR=(.185, .60, .04), elL=(-.27, .36, -.08), haL=(-.12, .36, -.32), elR=(.27, .36, -.08), haR=(.12, .36, -.32), hiL=(-.10, .10, .04), knL=(-.13, .10, -.42), anL=(-.14, -.32, -.38), toL=(-.15, -.39, -.56), hiR=(.10, .10, .04), knR=(.13, .10, -.42), anR=(.14, -.32, -.38), toR=(.15, -.39, -.56)); K = dict(J, elR=v3(.26, .42, -.12), haR=v3(.08, .66, -.22), chest=J['chest'] + v3(0, 0, .03))
    P['p_bench'] = person('p_bench', J, K, dict(hat='beanie', goggles='glasses', hem=0), tris=(1300, 380, 150))
    return P


MODELS = mk()
