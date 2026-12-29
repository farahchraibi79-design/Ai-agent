"""Closest point / signed distance queries against a mesh (cloth.c)."""
import numpy as np
import cloth


class Collider:
    def __init__(self, v, f, reach=.12):
        self.v = np.asarray(v, float); self.t = np.array([[q[0], q[i], q[i + 1]] for q in f for i in range(1, len(q) - 1)], np.int32); self.n = cloth.normals(self.v, self.t); self.reach = reach
    def nearest(self, p, reach=None): return cloth.nearest(p, self.v, self.t, reach or self.reach, self.n)
