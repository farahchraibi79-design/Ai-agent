"""Piste design: least-effort routing on the real slope, longitudinal profile, and cut-and-fill grooming."""
import heapq, math
import numpy as np
from numba import njit
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates
from scipy.linalg import cho_solve_banded, cholesky_banded
from scipy.sparse import diags
from scipy.spatial import cKDTree

STEP = 4.0                                    # metres between centre-line samples


class Grid:
    """World-aligned sampling helper."""

    def __init__(self, a, x0, z0, res):
        self.a, self.x0, self.z0, self.res = np.asarray(a, np.float64), x0, z0, res

    def __call__(self, x, z, order=1):
        x, z = np.asarray(x, float), np.asarray(z, float)
        q = map_coordinates(self.a, [np.atleast_1d((z - self.z0) / self.res), np.atleast_1d((x - self.x0) / self.res)], order=order, mode="nearest")
        return q if x.ndim or z.ndim else float(q[0])


def smooth01(t):
    t = np.clip(t, 0, 1)
    return t * t * t * (t * (6 * t - 15) + 10)


_DIRS = np.array([(2, 0), (2, 1), (2, 2), (1, 2), (0, 2), (-1, 2), (-2, 2), (-2, 1), (-2, 0), (-2, -1), (-2, -2), (-1, -2), (0, -2), (1, -2), (2, -2), (2, -1)])


@njit(cache=True)
def _search(h, gx, gz, cell, res, i0, j0, d0, i1, j1, glo, ghi, gmax, wturn, dirs):
    H, W = h.shape
    n = H * W * 16
    dist = np.full(n, 1e18)
    prev = np.full(n, -1, np.int64)
    heap = [(0.0, np.int64(-1))]
    heap.pop()
    for d in range(16):
        t = abs((d - d0 + 8) % 16 - 8) if d0 >= 0 else 0
        if t <= 2:
            k = (j0 * W + i0) * 16 + d
            dist[k] = t * wturn
            heapq.heappush(heap, (dist[k], np.int64(k)))
    while len(heap):
        c, k = heapq.heappop(heap)
        if c > dist[k]:
            continue
        d = k % 16
        q = k // 16
        i, j = q % W, q // W
        if i == i1 and j == j1:
            return dist, prev, k
        for t in range(-1, 2):
            e = (d + t) % 16
            a, b = i + dirs[e, 0], j + dirs[e, 1]
            if a < 1 or b < 1 or a > W - 2 or b > H - 2:
                continue
            L = math.sqrt(dirs[e, 0] ** 2 + dirs[e, 1] ** 2) * res
            mi, mj = i + dirs[e, 0] // 2, j + dirs[e, 1] // 2
            g = (h[j, i] - h[b, a]) / L
            u, v = dirs[e, 0] * res / L, dirs[e, 1] * res / L
            cross = abs(-gx[mj, mi] * v + gz[mj, mi] * u)
            over, under = max(0.0, g - ghi), max(0.0, glo - g)
            w = 1.0 + cell[mj, mi] + cell[b, a] + 60 * over * over + 90 * under * under + 5.0 * max(0.0, cross - 0.12) ** 2
            if g > gmax:
                w += 40 * (g - gmax)
            if g < 0.02:
                w += 6 + 60 * (0.02 - g)
            m = c + L * w + abs(t) * wturn
            r = (b * W + a) * 16 + e
            if m < dist[r]:
                dist[r] = m
                prev[r] = k
                heapq.heappush(heap, (m, np.int64(r)))
    return dist, prev, np.int64(-1)


def resample(P, step=STEP):
    P = np.asarray(P, float)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
    n = max(2, int(round(s[-1] / step)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, P[:, k]) for k in range(P.shape[1])], 1)


def smooth_line(P, sigma, step=STEP):
    """Gaussian smoothing that keeps both ends (and their direction) in place."""
    P = resample(P, step)
    k = sigma / step
    n = int(4 * k) + 2
    pre, post = 2 * P[0] - P[1:n + 1][::-1], 2 * P[-1] - P[-n - 1:-1][::-1]
    return resample(gaussian_filter1d(np.concatenate([pre, P, post]), k, axis=0)[len(pre):len(pre) + len(P)], step)


def relax(P, rmin, step=STEP):
    """Opens bends tighter than rmin by diffusing the line only where it is too curved."""
    P = resample(P, step)
    for _ in range(400):
        d = np.zeros_like(P)
        d[1:-1] = P[2:] + P[:-2] - 2 * P[1:-1]                                                   # about curvature * step^2
        c = np.hypot(*d.T) / step ** 2
        over = np.clip(c * rmin * 1.06 - 1, 0, 1)
        if over.max() < .06:
            break
        w = np.clip(gaussian_filter1d(over, 5) * 3, 0, 1)
        w[:3] = w[-3:] = 0
        for _ in range(6):
            d[1:-1] = P[2:] + P[:-2] - 2 * P[1:-1]
            P = P + .4 * w[:, None] * d
        P = resample(P, step)
    return P


def route(ground, extra, way, grades, turn=9.0, sigma=26, res=10.0, rmin=0):
    """Least-effort line through the waypoints. ground: Grid of heights; extra: Grid of added cost per metre."""
    way = np.asarray(way, float)
    lo, hi = way.min(0) - 420, way.max(0) + 420
    w, h = np.ceil((hi - lo) / res).astype(int)
    X, Z = np.meshgrid(lo[0] + np.arange(w) * res, lo[1] + np.arange(h) * res)
    A = gaussian_filter(ground(X, Z), 1.1)
    gz, gx = np.gradient(A, res)
    rough = np.clip(np.hypot(gx, gz) - 0.85, 0, None) * 9
    cell = (rough + extra(X, Z)).astype(np.float64)
    ij = np.rint((way - lo) / res).astype(int)
    line, d0 = [], -1
    for a, b in zip(ij[:-1], ij[1:]):
        dist, prev, k = _search(A, gx, gz, cell, res, a[0], a[1], d0, b[0], b[1], *grades, turn, _DIRS)
        if k < 0:
            raise RuntimeError(f"no route between {a * res + lo} and {b * res + lo}")
        d0, seg = int(k % 16), []
        while k >= 0:
            q = k // 16
            seg.append((lo[0] + (q % w) * res, lo[1] + (q // w) * res))
            k = prev[k]
        line += seg[::-1][(1 if line else 0):]
    P = smooth_line(np.array(line), sigma)
    return relax(P, rmin) if rmin else P


class Line:
    """Centre line with arc length, unit tangent, right-hand normal and signed curvature (+ = turning right)."""

    def __init__(self, P):
        self.P = P = np.asarray(P, float)
        self.s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
        T = np.gradient(P, self.s, axis=0)
        self.T = T / np.linalg.norm(T, axis=1)[:, None]
        self.R = np.stack([-self.T[:, 1], self.T[:, 0]], 1)
        a = np.unwrap(np.arctan2(self.T[:, 1], self.T[:, 0]))
        self.k = gaussian_filter1d(np.gradient(a, self.s), 2)
        self.L = self.s[-1]

    def at(self, s, v=0.0):
        """World position at arc length s and lateral offset v (+ right)."""
        p = np.array([np.interp(s, self.s, self.P[:, 0]), np.interp(s, self.s, self.P[:, 1])])
        r = np.array([np.interp(s, self.s, self.R[:, 0]), np.interp(s, self.s, self.R[:, 1])])
        return p + r * v

    def heading(self, s):
        return math.degrees(math.atan2(np.interp(s, self.s, self.T[:, 0]), -np.interp(s, self.s, self.T[:, 1])))


def profile(G, ds, gmin, gmax, stiff=900.0, targets=(), pins=(), iterations=600):
    """Heights along the line: close to the ground G, gentle changes of grade, always descending between gmin and gmax.

    targets: (i0, i1, grade, weight) asks for a grade over a stretch (jumps, run-outs);
    pins: (i, height, weight) asks for a height. Solved by ADMM on the banded normal equations.
    """
    n = len(G)
    D1 = diags([-np.ones(n - 1), np.ones(n - 1)], [0, 1], shape=(n - 1, n), format="csr") / -ds          # grade = D1 h
    D2 = diags([-np.ones(n - 2), np.ones(n - 2)], [0, 1], shape=(n - 2, n - 1), format="csr") @ D1
    W, rhs = np.ones(n), G.astype(float).copy()
    for i, y, w in pins:
        W[i] += w * w
        rhs[i] += w * w * y
    tw, tg, gmax = np.zeros(n - 1), np.zeros(n - 1), np.full(n - 1, float(gmax))
    for a, b, g, w in targets:
        a, b = max(a, 0), min(b, n - 1)
        gmax[a:b] = np.maximum(gmax[a:b], g + .02)
        tw[a:b], tg[a:b] = (w * ds) ** 2, g
    A = diags(W) + stiff * D2.T @ D2 + D1.T @ diags(tw) @ D1
    rhs = rhs + D1.T @ (tw * tg)
    rho = 40.0 * ds * ds
    M = (A + rho * D1.T @ D1).todia()
    ab = np.zeros((3, n))
    for k in range(3):
        ab[2 - k, k:] = M.diagonal(k)
    c = cholesky_banded(ab)
    z, u = np.clip(D1 @ G, gmin, gmax), np.zeros(n - 1)
    for _ in range(iterations):
        h = cho_solve_banded((c, False), rhs + D1.T @ (rho * (z - u)))
        q = D1 @ h
        z = np.clip(q + u, gmin, gmax)
        u += q - z
    return h[0] - np.r_[0, np.cumsum(np.clip(D1 @ h, gmin, gmax)) * ds] + (h - (h[0] - np.r_[0, np.cumsum(z) * ds])).mean()


# ---- grooming -------------------------------------------------------------------------------------------------------

def wander(s, scale, seed):
    """Smooth pseudo-random signal in about -1..1 along arc length."""
    r = np.random.default_rng(seed)
    n = int(s[-1] / scale) + 6
    return np.interp(s, (np.arange(n) - 2) * scale, gaussian_filter1d(r.uniform(-1.7, 1.7, n), .7))


class Piste:
    """One groomed run: centre line, longitudinal profile, cross fall, widths."""

    def __init__(self, spec, P):
        self.spec, self.line = spec, Line(P)
        self.id, s, w = spec["id"], self.line.s, spec["width"]
        seed = sum(map(ord, self.id))
        ends = 1 + .28 * np.exp(-((s[-1] - s) / 45) ** 2) + .15 * np.exp(-(s / 30) ** 2)       # finish area and start platform
        self.wl = w / 2 * (1 + .22 * wander(s, 85, seed)) * ends
        self.wr = w / 2 * (1 + .22 * wander(s, 85, seed + 1)) * ends

    def design(self, H, x0, z0, res, frozen=None):
        """Longitudinal profile and cross fall from the present ground. `frozen` marks runs that are already groomed: where this one
        starts on, crosses or ends in them it takes their surface."""
        sp, L = self.spec, self.line
        soft = Grid(gaussian_filter(H, 7 / res), x0, z0, res)
        n = len(L.s)
        off = np.linspace(-.42, .42, 9) * sp["width"]
        S = np.stack([soft(*(L.P + L.R * o).T) for o in off], 1)
        ground = gaussian_filter1d(S.mean(1), 2)
        self.ground = ground
        # Wide where the hill lets the groomers work, narrow on traverses and in ravines.
        wide = np.stack([soft(*(L.P + L.R * o).T) for o in (-34, -17, 0, 17, 34)], 1)
        cross, hump = np.abs(wide[:, 4] - wide[:, 0]) / 68, np.abs(wide[:, [0, 4]].mean(1) - wide[:, 2]) / 34
        room = np.clip(1.36 - 1.0 * np.maximum(cross - .06, 0) - 1.6 * hump, .74, 1.36) if not sp.get("park") else np.ones(n)
        room = gaussian_filter1d(room, 9) * (1 + .32 * gaussian_filter1d(np.clip(np.abs(L.k) * 80 - .3, 0, 1), 6))      # bends are cut wider
        self.wl, self.wr = np.maximum(self.wl * room, 12.8), np.maximum(self.wr * room, 12.8)
        g = -np.gradient(ground, L.s)
        steep = sp["gmax"]
        targets, self.kickers = list(sp.get("targets", ())), []
        m = int(sp.get("runout", 0) / STEP)
        if m:
            targets.append((n - 1 - m, n - 1, float(max(.07, sp.get("gmin", 0) + .005, .34 * g[-m - 6:].mean())), 9.0))
        held = np.zeros(n)
        if frozen is not None:
            F = Grid(gaussian_filter(frozen, 3), x0, z0, res)
            held = gaussian_filter1d(np.max([F(*(L.P + L.R * o).T) for o in (-10, 0, 10)], 0), 3)
            held = np.clip(held * 1.6 - .2, 0, 1)
        if held[0] < .2:
            targets.append((0, 5, max(.10, min(.2, g[:6].mean())), 6.0))                         # start platform
        if sp.get("park"):
            targets += self._park(ground)
        if sp.get("jumps"):
            targets += self._rolls(g, sp["jumps"])
        pins = [(n - 1, ground[-1], .5)] + [(i, ground[i], 5 * held[i]) for i in range(n) if held[i] > .05]
        self.h = profile(ground, STEP, sp.get("gmin", .05), steep, 350 if sp.get("park") else sp["stiff"], targets, pins)
        tilt = ((S - S.mean(1, keepdims=True)) * off).sum(1) / (off ** 2).sum()                 # natural cross slope, + rising to the right
        tm = .10 if sp["level"] == "bleue" else .15
        bank = np.clip(-L.k * 5.5, -.11, .11)                                                   # turning right (k > 0) needs the left side high
        self.tilt = gaussian_filter1d((tm * np.tanh(.75 * tilt / tm) + bank) * (1 - held) + tilt * held, 3)
        if sp.get("park"):
            self.tilt *= .4
        self.cut = self.h - ground

    def _rolls(self, g, count):
        """Downhill jumps at the best natural breakovers on straight ground, sharpened so that the landing falls away."""
        k, n, first = np.abs(self.line.k), len(g), int(self.spec.get("first_jump", 330) / STEP)
        def score(i):
            bend, pre, post = k[i - 14:i + 28].max(), g[i - 12:i].mean(), g[i + 2:i + 20].mean()
            return -9 if bend > 1 / 125 else min(post, .55) - .7 * pre - 2 * max(0, post - .58) - 1.2 * max(0, .12 - pre) - 22 * bend
        ranked, out, targets = sorted(range(max(first, 20), n - 62), key=score, reverse=True), [], []
        for i in ranked:
            if len(out) < count and score(i) > -5 and all(abs(i - q) > 380 / STEP for q in out):
                out.append(i)
        for m, i in enumerate(sorted(out)):
            height, length = ((.9, 15), (1.0, 15), (1.1, 16), (.8, 14))[m % 4]
            self.kickers.append(dict(s=i * STEP, height=height, length=length, width=2 * min(self.wl[i], self.wr[i]) - 4, kind="roll"))
            lo = float(np.clip(g[i - 12:i].mean(), .12, .28))
            hi = float(np.clip(g[i + 2:i + 20].mean(), .38, lo + .29))
            targets += [(i - 13, i - 1, lo, 5.0), (i, i + 2, (lo + hi) / 2, 3.0), (i + 2, i + 21, hi, 6.0)]
        return targets

    def _park(self, ground):
        """Jump line: flat run-in, kicker, short deck, long steep landing. Each cycle keeps the mean grade of the hill."""
        L, sizes = self.line, self.spec.get("sizes", [(.75, 7), (.95, 8), (1.2, 9.5), (1.45, 11), (1.75, 12.5), (2.0, 13.5), (2.3, 15), (2.6, 16.5)])
        n, out, s = len(L.s), [], 84.0
        for i, (h, length) in enumerate(sizes):
            deck, landing = 6 + 1.0 * i, 30 + 1.4 * i
            run = 68 + 2.0 * i
            if s + deck + landing + 40 > L.L - 50:
                break
            while s + deck + landing + 90 < L.L and np.abs(L.k[int(s / STEP) - 3:int((s + deck + 24) / STEP)]).max() > 1 / 105:
                s += STEP                                                                       # no take-off into a bend
            k = int(round(s / STEP))
            self.kickers.append(dict(s=k * STEP, height=h, length=length, width=9 + .5 * i, kind="table"))
            a, b, c = k + 1, k + 1 + int(round(deck / STEP)), k + 1 + int(round((deck + landing) / STEP))
            nxt = min(n - 1, int(round((s + deck + landing + run) / STEP)))
            total = ground[k] - ground[nxt]
            steep = .54
            while total - deck * .17 - landing * steep < .155 * (nxt - c) * STEP and run < 170 and nxt < n - 1:      # gentle hill: longer run-in, so speed comes back
                run += STEP
                nxt = min(n - 1, int(round((s + deck + landing + run) / STEP)))
                total = ground[k] - ground[nxt]
            flat = np.clip((total - deck * .17 - landing * steep) / max((nxt - c) * STEP, 1), .10, .28)
            out += [(a, b, .17, 14.0), (b, c, steep, 14.0), (c + 1, c + 4, .30, 4.0), (c + 4, nxt, float(flat), 9.0)]
            s += deck + landing + run
        out.append((3, int(78 / STEP), .27, 6.0))
        return out

    def carve(self, H, x0, z0, res, frozen=None):
        """Returns (new heights, piste mask, arc length, lateral offset, index window)."""
        L, sp = self.line, self.spec
        reach = 100
        lo, hi = L.P.min(0) - reach, L.P.max(0) + reach
        i0, j0 = np.maximum(((lo - [x0, z0]) / res).astype(int), 0)
        i1, j1 = min(int((hi[0] - x0) / res) + 1, H.shape[1]), min(int((hi[1] - z0) / res) + 1, H.shape[0])
        win = np.s_[j0:j1, i0:i1]
        X, Z = np.meshgrid(x0 + np.arange(i0, i1) * res, z0 + np.arange(j0, j1) * res)
        d, k = cKDTree(L.P).query(np.stack([X.ravel(), Z.ravel()], 1), distance_upper_bound=reach)
        ok = np.isfinite(d)
        k = np.minimum(k, len(L.P) - 1)
        rel = np.stack([X.ravel(), Z.ravel()], 1) - L.P[k]
        along = (rel * L.T[k]).sum(1)
        across = (rel * L.R[k]).sum(1)
        f = np.clip(k + along / STEP / np.clip(1 - across * L.k[k], .4, 2.5), 0, len(L.P) - 1)               # fractional sample index
        beyond = np.abs(along) * (((k == 0) & (along < 0)) | ((k == len(L.P) - 1) & (along > 0)))
        interp = lambda a: np.interp(f, np.arange(len(a)), a)
        v = np.sign(across) * np.hypot(across, beyond)
        half = np.where(across > 0, interp(self.wr), interp(self.wl))
        soft = gaussian_filter(H[win], 7 / res).ravel()
        base = H[win].ravel()
        lateral = np.clip(across, -half - 4, half + 4)
        flat = interp(self.h) + interp(self.tilt) * lateral
        # Part of the natural shape survives inside the run: shoulders, dips and rolls that are not a plain cross slope.
        nat = soft - (interp(self.ground) + interp(self._slope(H, x0, z0, res)) * lateral)
        flat = flat + (.9 if not sp.get("park") else .3) * np.tanh(.5 * nat) * (np.abs(v) < half + 8)
        # Offset between groomed and natural surface at each edge, smoothed along the run, fades out over a bank.
        dl, dr = self._edge(H, x0, z0, res, -1), self._edge(H, x0, z0, res, 1)
        D = interp(dl) + (interp(dr) - interp(dl)) * smooth01((across + half) / (2 * half))
        e = np.abs(v) - half
        rough = interp(wander(L.s, 23, 7))
        B = np.clip(np.abs(D) * (3.0 + .9 * rough) + 8, 10, 60)
        bank = base + D * (1 - smooth01(e / B))
        t = smooth01((e + 3.5) / 7)
        new = np.where(ok, np.where(e < -3.5, flat, flat * (1 - t) + bank * t), base).reshape(X.shape)
        fuzz = 1.2 * np.sin(f * .9 + 2 * np.sin(f * .37)) * .6
        mask = np.where(ok, 1 - np.clip((e + fuzz + 1.2) / 2.4, 0, 1), 0).reshape(X.shape)
        end = np.where(beyond > 14, 0, 1).reshape(X.shape)
        # Soften the joint between bank and run without touching the piste itself.
        blur = gaussian_filter(new, 1.3)
        z = (np.exp(-((e - 1) / 5) ** 2) * ok).reshape(X.shape)
        new = new * (1 - z) + blur * z
        if frozen is not None:                                                                   # junctions keep the first run intact
            q = gaussian_filter(frozen[win], 3)
            q = np.clip(q * 1.4, 0, 1)
            new = new * (1 - q) + H[win] * q
        out = H.copy()
        out[win] = new
        return out, mask * end, f.reshape(X.shape) * STEP, v.reshape(X.shape), win

    def _slope(self, H, x0, z0, res):
        if not hasattr(self, "_nat"):
            soft, L, w = Grid(gaussian_filter(H, 7 / res), x0, z0, res), self.line, self.spec["width"] * .42
            self._nat = gaussian_filter1d((soft(*(L.P + L.R * w).T) - soft(*(L.P - L.R * w).T)) / (2 * w), 2)
        return self._nat

    def _edge(self, H, x0, z0, res, side):
        L, w = self.line, self.wr if side > 0 else self.wl
        q = L.P + L.R * (side * (w + 1.0))[:, None]
        return gaussian_filter1d(self.h + self.tilt * side * w - Grid(H, x0, z0, res)(*q.T), 2.2)
