"""Reads the CC0 MakeHuman data files (base mesh, morph targets, joints, weights) with plain numpy.

Output frame is the game's: metres, +Y up, the man faces -Z, +X is his right-hand side.
"""
import json, os
import numpy as np

DATA = os.environ.get('MH_DATA', '/home/user/makehumancommunity/makehuman/makehuman/data')


class Base:
    """base.obj: vertices, quads, uv, and the groups (body, helper-tights, joint-*)."""
    def __init__(self):
        v, vt, f, ft, g, groups, cur = [], [], [], [], [], [], -1
        for line in open(f'{DATA}/3dobjs/base.obj'):
            if line.startswith('v '): v.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('vt '): vt.append([float(x) for x in line.split()[1:3]])
            elif line.startswith('g '):
                n = line.split()[1]
                if n not in groups: groups.append(n)
                cur = groups.index(n)
            elif line.startswith('f '):
                c = [p.split('/') for p in line.split()[1:]]
                if len(c) == 3: c.append(c[2])
                f.append([int(p[0]) - 1 for p in c]); ft.append([int(p[1]) - 1 for p in c]); g.append(cur)
        self.v, self.vt = np.array(v), np.array(vt)
        self.f, self.ft, self.fg, self.groups = np.array(f), np.array(ft), np.array(g), groups

    def faces(self, name): return np.nonzero(self.fg == self.groups.index(name))[0]
    def verts(self, name): return np.unique(self.f[self.faces(name)])


def target(v, path, k):
    """Adds k * morph target (relative to data/targets, without extension)."""
    if not k: return
    for line in open(f'{DATA}/targets/{path}.target'):
        if line[0] == '#' or not line.strip(): continue
        i, x, y, z = line.split(); v[int(i)] += k * np.array([float(x), float(y), float(z)])


def weights():
    w = json.load(open(f'{DATA}/rigs/default_weights.mhw'))['weights']
    return {k: (np.array([p[0] for p in a], int), np.array([p[1] for p in a], float)) for k, a in w.items()}


def rig():
    d = json.load(open(f'{DATA}/rigs/default.mhskel'))
    return d['bones'], d['joints']
