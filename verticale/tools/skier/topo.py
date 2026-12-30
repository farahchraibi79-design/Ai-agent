"""Quad mesh helpers: edge loops, ring extrusion, Catmull-Clark with a traceable parametrisation, smoothing."""
import numpy as np
from scipy import sparse


def edges_of(f):
    e = np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2); return e


def compact(v, f, *attrs):
    u, inv = np.unique(f, return_inverse=True); return (v[u], inv.reshape(f.shape), u, *[a[u] for a in attrs])


def boundary_loops(f):
    e = edges_of(f); key = np.sort(e, 1); u, idx, cnt = np.unique(key, axis=0, return_index=True, return_counts=True); b = e[idx[cnt == 1]]
    nxt = {a: c for a, c in b}; loops = []
    while nxt:
        a = next(iter(nxt)); loop = [a]; c = nxt.pop(a)
        while c != a: loop.append(c); c = nxt.pop(c)
        loops.append(loop)
    return loops


def edge_loop(f, a, b):
    """Walks the edge loop through edge a-b across valence-4 vertices. Returns the ordered vertices."""
    nb = {}; fs = {}
    for i, q in enumerate(f):
        for k in range(4): nb.setdefault(q[k], set()).update((q[k - 1], q[(k + 1) % 4])); fs.setdefault(q[k], set()).add(i)
    loop = [a, b]
    while True:
        p, c = loop[-2:]
        if len(nb[c]) != 4: return loop
        near = {x for i in fs[c] if p in f[i] for x in f[i]}; o = [x for x in nb[c] if x not in near]
        if len(o) != 1: return loop
        if o[0] == loop[0]: return loop
        loop.append(o[0])
        if len(loop) > 500: return loop


def split(f, loop, seed):
    """Faces connected to face index `seed` without crossing the closed vertex loop."""
    cut = {tuple(sorted((loop[i], loop[(i + 1) % len(loop)]))) for i in range(len(loop))}; adj = {}
    for i, q in enumerate(f):
        for k in range(4): adj.setdefault(tuple(sorted((q[k], q[(k + 1) % 4]))), []).append(i)
    seen = {seed}; st = [seed]
    while st:
        q = f[st.pop()]
        for k in range(4):
            e = tuple(sorted((q[k], q[(k + 1) % 4])))
            if e in cut: continue
            for j in adj[e]:
                if j not in seen: seen.add(j); st.append(j)
    return np.array(sorted(seen))


def extrude(v, f, loop, rings):
    """Adds rings (list of (n,3) arrays matching loop order) below a boundary loop. The loop runs in face winding order."""
    f = list(map(list, f)); cur = list(loop); n = len(loop); v = [v]; base = len(v[0])
    for r in rings:
        new = list(range(base, base + n)); base += n; v.append(r)
        for i in range(n): j = (i + 1) % n; f.append([cur[j], cur[i], new[i], new[j]])
        cur = new
    return np.concatenate(v), np.array(f), cur


class Subdiv:
    """One Catmull-Clark step. Child k of quad q is quad 4q+k with corners (corner k, edge k, centre, edge k-1)."""
    def __init__(self, f, nv):
        self.f0, self.nv = f, nv; nf = len(f); e = np.sort(edges_of(f), 1); u, inv, cnt = np.unique(e, axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(nf, 4); ne = len(u); self.e, self.n = u, nv + ne + nf
        E = nv + inv; C = nv + ne + np.arange(nf); self.f = np.stack([np.stack([f[:, k], E[:, k], C, E[:, k - 1]], 1) for k in range(4)], 1).reshape(-1, 4)
        S = lambda r, c, d, m, n: sparse.csr_matrix((d, (r, c)), (m, n))
        F = S(np.repeat(np.arange(nf), 4), f.ravel(), np.full(nf * 4, .25), nf, nv)
        Em = S(np.repeat(np.arange(ne), 2), u.ravel(), np.full(ne * 2, .5), ne, nv)
        EF = S(inv.ravel(), np.repeat(np.arange(nf), 4), np.ones(nf * 4), ne, nf); bnd = cnt == 1
        self.linear = sparse.vstack([sparse.identity(nv), Em, F]).tocsr()
        Es = sparse.diags(np.where(bnd, 1, .5)) @ Em + sparse.diags(np.where(bnd, 0, .25)) @ (EF @ F)
        val = np.bincount(u.ravel(), minlength=nv).astype(float); bv = np.zeros(nv, bool); bv[u[bnd].ravel()] = True
        VE = S(u.ravel(), np.repeat(np.arange(ne), 2), np.ones(ne * 2), nv, ne); VF = S(f.ravel(), np.repeat(np.arange(nf), 4), np.ones(nf * 4), nv, nf); m = np.maximum(val, 1)
        inner = sparse.diags(1 / m ** 2) @ (VF @ F) + sparse.diags(2 / m ** 2) @ (VE @ Em) + sparse.diags((m - 3) / m)
        be = sparse.diags(bnd.astype(float)); outer = sparse.diags(np.full(nv, .5)) + .25 * (VE @ be @ Em)
        Vs = sparse.diags((~bv).astype(float)) @ inner + sparse.diags(bv.astype(float)) @ outer
        self.smooth = sparse.vstack([Vs, Es, F]).tocsr()

    def __call__(self, a, smooth=True): return (self.smooth if smooth else self.linear) @ a


def adjacency(f, n):
    e = np.unique(np.sort(edges_of(f), 1), axis=0); A = sparse.csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)); return A + A.T


def smoother(f, n, fixed=None):
    """Uniform Laplacian averaging matrix; boundary vertices average along the boundary only."""
    A = adjacency(f, n).tolil(); B = np.zeros(n, bool)
    for l in boundary_loops(f):
        B[l] = True
        for i, a in enumerate(l): A.rows[a] = sorted([l[i - 1], l[(i + 1) % len(l)]]); A.data[a] = [1., 1.]
    A = A.tocsr(); d = np.asarray(A.sum(1)).ravel(); S = sparse.diags(1 / np.maximum(d, 1)) @ A
    if fixed is not None: S = sparse.diags((~fixed).astype(float)) @ S + sparse.diags(fixed.astype(float))
    return S.tocsr(), B


def normals(v, f):
    if f.shape[1] == 4: n = np.cross(v[f[:, 2]] - v[f[:, 0]], v[f[:, 3]] - v[f[:, 1]])
    else: n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    o = np.zeros_like(v)
    for k in range(f.shape[1]): np.add.at(o, f[:, k], n)
    return o / np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-12)


def tris(f): return np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]], 1).reshape(-1, 3)
