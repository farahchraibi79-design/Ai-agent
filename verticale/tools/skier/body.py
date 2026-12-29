"""The man under the clothes: MakeHuman shape, the game skeleton, and the athletic stance everything is modelled in.

Convention shared with the game (docs/SKIER.md): with every bone rotation at identity the man stands upright, arms and
legs hanging along -Y, facing -Z. Rotation.x > 0 lifts a thigh / arm / forearm forward; a shin bends with rotation.x < 0.
Meshes are authored in the STANCE pose (bind pose), so joints deform from the middle of their range.
"""
import numpy as np
import mh

DEG = np.pi / 180
BONES = [  # name, parent
    ('root', None), ('pelvis', 'root'), ('spine1', 'pelvis'), ('spine2', 'spine1'), ('chest', 'spine2'), ('neck', 'chest'), ('head', 'neck')]
for s in 'LR':
    BONES += [(f'clavicle_{s}', 'chest'), (f'upperarm_{s}', f'clavicle_{s}'), (f'forearm_{s}', f'upperarm_{s}'), (f'forearm_twist_{s}', f'forearm_{s}'), (f'hand_{s}', f'forearm_{s}'),
              (f'thigh_{s}', 'pelvis'), (f'shin_{s}', f'thigh_{s}'), (f'foot_{s}', f'shin_{s}')]
NAMES = [b[0] for b in BONES]; PARENT = {b: p for b, p in BONES}; INDEX = {n: i for i, n in enumerate(NAMES)}

MH_MAP = {'root': 'pelvis', 'spine05': 'pelvis', 'spine04': 'spine1', 'spine03': 'spine2', 'spine02': 'chest', 'spine01': 'chest', 'neck01': 'neck', 'neck02': 'neck', 'neck03': 'neck'}
for s in 'LR':
    MH_MAP |= {f'breast.{s}': 'chest', f'pelvis.{s}': 'pelvis', f'clavicle.{s}': f'clavicle_{s}', f'shoulder01.{s}': f'clavicle_{s}', f'upperarm01.{s}': f'upperarm_{s}', f'upperarm02.{s}': f'upperarm_{s}',
               f'lowerarm01.{s}': f'forearm_{s}', f'lowerarm02.{s}': f'forearm_twist_{s}', f'upperleg01.{s}': f'thigh_{s}', f'upperleg02.{s}': f'thigh_{s}', f'lowerleg01.{s}': f'shin_{s}', f'lowerleg02.{s}': f'shin_{s}', f'foot.{s}': f'foot_{s}'}


def rx(a): c, s = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(a): c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rz(a): c, s = np.cos(a), np.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def norm(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def shape(base):
    """Athletic adult male, 1.81 m barefoot, in the MakeHuman A-pose, metres, game frame."""
    v = base.v.copy(); T = lambda p, k: mh.target(v, p, k)
    mus, wei = 0.72, 0.46                                    # 0.5 = average, 1 = maximum
    T('macrodetails/caucasian-male-young', 1)
    for m, a in (('averagemuscle', 1 - (mus - .5) * 2), ('maxmuscle', (mus - .5) * 2)):
        for w, b in (('minweight', max(0, 1 - wei * 2)), ('averageweight', 1 - abs(wei * 2 - 1))):
            T(f'macrodetails/universal-male-young-{m}-{w}', a * b)
            T(f'macrodetails/height/male-young-{m}-{w}-maxheight', 0.35 * a * b)
            T(f'macrodetails/proportions/male-young-{m}-{w}-idealproportions', 0.6 * a * b)
    for p, k in FACE.items(): T(p, k)
    v = v * 0.1; v[:, 0] *= -1; v[:, 2] *= -1                # decimetres -> metres, turn to face -Z
    b = v[base.verts('body')]; k = 1.81 / (b[:, 1].max() - b[:, 1].min()); v *= k; v[:, 1] -= b[:, 1].min() * k
    return v


FACE = {  # an ordinary, weathered thirty-something; nobody in particular
    'head/head-rectangular': .35, 'head/head-fat-decr': .35, 'head/head-age-incr': .22, 'chin/chin-prominent-incr': .25, 'chin/chin-width-incr': .3, 'chin/chin-bones-incr': .45, 'chin/chin-height-incr': .15,
    'nose/nose-hump-incr': .35, 'nose/nose-scale-depth-incr': .25, 'nose/nose-width2-incr': .15, 'nose/nose-point-width-incr': .12, 'cheek/l-cheek-bones-incr': .45, 'cheek/r-cheek-bones-incr': .4, 'cheek/l-cheek-volume-decr': .3, 'cheek/r-cheek-volume-decr': .3,
    'mouth/mouth-scale-horiz-incr': .22, 'mouth/mouth-upperlip-volume-decr': .3, 'mouth/mouth-lowerlip-volume-decr': .1, 'mouth/mouth-laugh-lines-in': .4, 'neck/neck-scale-horiz-incr': .3}


class Body:
    def __init__(self):
        self.base = b = mh.Base(); self.v = v = shape(b); bones, joints = mh.rig()
        J = lambda j: v[joints[j]].mean(0)
        head = {k: J(o['head']) for k, o in bones.items()}; self.mh_head = head; self.mh_tail = {k: J(o['tail']) for k, o in bones.items()}; self.mh_parent = {k: o['parent'] for k, o in bones.items()}
        # joint positions in the A-pose
        P = {'root': np.zeros(3), 'pelvis': (head['upperleg01.L'] + head['upperleg01.R']) / 2, 'spine1': head['spine04'] * [0, 1, 1], 'spine2': head['spine03'] * [0, 1, 1], 'chest': head['spine02'] * [0, 1, 1], 'neck': head['neck01'] * [0, 1, 1], 'head': head['head'] * [0, 1, 1]}
        for s in 'LR':
            P |= {f'clavicle_{s}': head[f'clavicle.{s}'], f'upperarm_{s}': head[f'upperarm01.{s}'], f'forearm_{s}': head[f'lowerarm01.{s}'], f'forearm_twist_{s}': (head[f'lowerarm01.{s}'] + head[f'wrist.{s}']) / 2, f'hand_{s}': head[f'wrist.{s}'],
                  f'thigh_{s}': head[f'upperleg01.{s}'], f'shin_{s}': head[f'lowerleg01.{s}'], f'foot_{s}': head[f'foot.{s}']}
        self.apos = P
        # A-pose orientation of every bone: limbs have -Y along the bone and X along the hinge axis
        R = {n: np.eye(3) for n in NAMES}
        def limb(a, c, x):
            y = norm(a - c); x = norm(x - y * (x @ y)); return np.stack([x, y, np.cross(x, y)], 1)
        for s in 'LR':
            hinge = norm(np.cross(P[f'forearm_{s}'] - P[f'upperarm_{s}'], P[f'hand_{s}'] - P[f'forearm_{s}']))  # the A-pose elbows are bent: this is the real hinge
            R[f'upperarm_{s}'] = limb(P[f'upperarm_{s}'], P[f'forearm_{s}'], hinge); R[f'forearm_{s}'] = limb(P[f'forearm_{s}'], P[f'hand_{s}'], hinge); R[f'forearm_twist_{s}'] = limb(P[f'forearm_{s}'], P[f'hand_{s}'], self.palm(s))
            k = head[f'finger3-1.{s}'] ; R[f'hand_{s}'] = limb(P[f'hand_{s}'], k, self.palm(s))
            R[f'thigh_{s}'] = limb(P[f'thigh_{s}'], P[f'shin_{s}'], np.array([1., 0, 0])); R[f'shin_{s}'] = limb(P[f'shin_{s}'], P[f'foot_{s}'], np.array([1., 0, 0]))
        self.arot = R
        # constant offsets of the skeleton (identity rest pose)
        L = lambda a, c: np.linalg.norm(P[a] - P[c]); O = {}
        for n, p in BONES:
            O[n] = P[n] - P[p] if p else np.zeros(3)
        for s in 'LR':
            O[f'forearm_{s}'] = np.array([0, -L(f'upperarm_{s}', f'forearm_{s}'), 0]); O[f'forearm_twist_{s}'] = np.array([0, -L(f'forearm_{s}', f'hand_{s}') / 2, 0]); O[f'hand_{s}'] = np.array([0, -L(f'forearm_{s}', f'hand_{s}'), 0])
            O[f'shin_{s}'] = np.array([0, -L(f'thigh_{s}', f'shin_{s}'), 0]); O[f'foot_{s}'] = np.array([0, -L(f'shin_{s}', f'foot_{s}'), 0])
        for n in NAMES:
            if n.endswith('_L'):
                r = n[:-2] + '_R'; m = (O[r] + O[n] * [-1, 1, 1]) / 2; O[r] = m; O[n] = m * [-1, 1, 1]
        self.ankle = P['foot_L'][1]; self.offset = O
        # weights
        W = np.zeros((len(v), len(NAMES))); mw = mh.weights(); self.mh_w = mw
        for k, (i, w) in mw.items():
            t = MH_MAP.get(k)
            if not t:
                q = k
                while q and q not in MH_MAP and q != 'head' and not q.startswith('wrist') and not q.startswith('foot'): q = self.mh_parent[q]
                t = MH_MAP.get(q) or ('head' if q == 'head' else f'hand_{q[-1]}' if q.startswith('wrist') else f'foot_{q[-1]}')
            W[i, INDEX[t]] += w
        self.w = W / np.maximum(W.sum(1, keepdims=True), 1e-9)

    def palm(self, s):
        """X axis of the hand frame in the A-pose: from the palm out through the back of the hand on the right, mirrored left."""
        h = self.mh_head; o = h[f'wrist.{s}']; a, b = h[f'finger2-1.{s}'] - o, h[f'finger5-1.{s}'] - o; n = norm(np.cross(a, b)); return n if n[1] * (1 if s == 'R' else -1) > 0 else -n

    # ---- forward kinematics -------------------------------------------------------------------------------------------
    def fk(self, pose, root=None):
        """pose: name -> 3x3 local rotation (identity when missing). Returns name -> (R, t) global."""
        M = {}
        for n, p in BONES:
            r = pose.get(n, np.eye(3)); o = self.offset[n]
            if p is None: M[n] = (r, np.array(root if root is not None else [0., 0, 0])); continue
            R, t = M[p]; M[n] = (R @ r, t + R @ o)
        return M

    def grip(self, s='R', axis=None, centre=None, radius=.0195):
        """Hand mesh (vertices, faces) in the hand bone frame with the fingers closed around the pole."""
        import gear; axis = gear.POLE_AXIS if axis is None else axis; centre = gear.GRIP if centre is None else centre; b = self.base; R, o = self.arot[f'hand_{s}'], self.apos[f'hand_{s}']; L = lambda p: (p - o) @ R; v = L(self.v)
        f = b.f[b.faces('body')]; f = f[(self.w[f, INDEX[f'hand_{s}']] + self.w[f, INDEX[f'forearm_twist_{s}']]).mean(1) > .6]; f = f[v[f].mean(1)[:, 1] < .06]; H = {k: L(p) for k, p in self.mh_head.items()}; T = {k: L(p) for k, p in self.mh_tail.items()}; M = {}
        def rot(ax, a): ax = norm(ax); K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]]); return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
        far = lambda p: np.linalg.norm(np.cross(p - centre, axis))
        for i in range(1, 6):
            ch = [f'finger{i}-{j}.{s}' for j in (1, 2, 3)]; A = (np.eye(3), np.zeros(3)); ax0 = -axis if i > 1 else axis
            if i == 1:   # thumb: swing towards the palm side, then wrap the other way over the index finger
                M_ = rot(np.array([0, 1., 0]), 34 * DEG); p = H[ch[0]]; A = (M_, p - M_ @ p)
            else: q = rot(np.array([1., 0, 0]), [0, 0, 7, 2, -3, -9][i] * DEG); p = H[ch[0]]; A = (q, p - q @ p)       # close the fan of the fingers
            for j, c in enumerate(ch):
                p, e = A[0] @ H[c] + A[1], A[0] @ T[c] + A[1]; lim = ([48, 100, 75] if i > 1 else [18, 42, 50])[j]; best = 0; want = radius + [.0085, .0080, .0072][j] + (.013 if i == 1 else 0)
                for a in np.arange(0, lim, 1.5):
                    r = rot(ax0, a * DEG); m = p + r @ (e - p)
                    if min(far(m), far(p + r @ (e - p) * .5)) < want and a > (18 if i > 1 else 0): break
                    best = a
                r = rot(ax0, best * DEG); A = (r @ A[0], r @ (A[1] - p) + p); M[c] = A
        out = np.zeros_like(v); acc = np.zeros(len(v))
        for k, (i, w) in self.mh_w.items():
            if not k.endswith(s) or k not in M: continue
            Q, t = M[k]; out[i] += w[:, None] * (v[i] @ Q.T + t); acc[i] += w
        out += (1 - np.minimum(acc, 1))[:, None] * v; from topo import compact; pv, pf, _ = compact(out, f); return pv, pf

    def stance(self):
        """Athletic stance used as the bind pose; the soles rest on y = 0."""
        p = {'pelvis': rx(-22 * DEG), 'spine1': rx(-6 * DEG), 'spine2': rx(-6 * DEG), 'chest': rx(-6 * DEG), 'neck': rx(6 * DEG), 'head': rx(24 * DEG)}
        for s, k in (('L', -1), ('R', 1)):
            p |= {f'thigh_{s}': rx(66 * DEG) @ rz(k * 4 * DEG), f'shin_{s}': rx(-66 * DEG), f'foot_{s}': rx(22 * DEG) @ rz(-k * 4 * DEG),
                  f'clavicle_{s}': ry(k * 6 * DEG), f'upperarm_{s}': rx(62 * DEG) @ rz(k * 30 * DEG) , f'forearm_{s}': rx(78 * DEG) @ rz(-k * 8 * DEG), f'hand_{s}': rx(-4 * DEG)}
        return p

    def bind(self):
        """name -> (R, t) of the stance, standing on the ground."""
        M = self.fk(self.stance()); y = (M['foot_L'][1][1] + M['foot_R'][1][1]) / 2; z = M['foot_L'][1][2]
        return {n: (R, t + [0, SOLE + self.ankle - y, -z + ANKLE_Z]) if n != 'root' else (R, t) for n, (R, t) in M.items()}

    def pose_from_a(self, v, w, M):
        """Skins A-pose vertices to the global bone transforms M."""
        out = np.zeros_like(v)
        for n in NAMES:
            k = w[:, INDEX[n]]
            if not k.any(): continue
            R = M[n][0] @ self.arot[n].T; out += k[:, None] * ((v - self.apos[n]) @ R.T + M[n][1])
        return out


SOLE = 0.045     # thickness of the ski boot under the bare foot
ANKLE_Z = 0.07    # the ankle joint sits behind the boot centre mark


def skin(v, w, M0, M1):
    """Linear blend skinning from pose M0 to pose M1."""
    out = np.zeros_like(v)
    for n in NAMES:
        k = w[:, INDEX[n]]
        if not k.any(): continue
        R = M1[n][0] @ M0[n][0].T; out += k[:, None] * ((v - M0[n][1]) @ R.T + M1[n][1])
    return out
