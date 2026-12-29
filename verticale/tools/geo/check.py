"""Checks published maps with the same decoding as the game: python check.py [ids]. Exits 1 when a rule is broken."""
import gzip, json, math, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, map_coordinates

MAPS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "www", "assets", "maps")


def heights(d, g):
    raw = np.frombuffer(gzip.decompress(open(f"{d}/{g['file']}", "rb").read()), np.uint8)
    last = raw < 128
    start = np.r_[0, np.nonzero(last)[0][:-1] + 1]
    pos = np.arange(len(raw)) - np.repeat(start, np.diff(np.r_[start, len(raw)]))
    z = np.add.reduceat((raw & 127).astype(np.int64) << (7 * pos), start)
    e = ((z >> 1) ^ -(z & 1)).reshape(g["h"], g["w"])
    # Residuals of the plane predictor are second differences: two cumulative sums restore the grid.
    return g["min"] + g["q"] * np.cumsum(np.cumsum(e, 0), 1)


def sampler(a, g):
    return lambda x, z: map_coordinates(a, [(np.atleast_1d(z) - g["z0"]) / g["res"], (np.atleast_1d(x) - g["x0"]) / g["res"]], order=1, mode="nearest")


def main(ids):
    bad = 0
    for name in ids:
        d = os.path.join(MAPS, name)
        m = json.load(open(f"{d}/map.json"))
        near, far = heights(d, m["near"]), heights(d, m["far"])
        N, F, g = sampler(near, m["near"]), sampler(far, m["far"]), m["near"]
        mask = np.asarray(Image.open(f"{d}/near_masks.png")).astype(float) / 255
        side = g["res"] * g["w"] / mask.shape[1]
        at = lambda x, z, c=0: mask[np.clip(((np.atleast_1d(z) - g["z0"]) / side).astype(int), 0, mask.shape[0] - 1), np.clip(((np.atleast_1d(x) - g["x0"]) / side).astype(int), 0, mask.shape[1] - 1), c]
        errors = []
        size = sum(os.path.getsize(f"{d}/{f}") for f in os.listdir(d)) / 1048576
        print(f"{name}: near {g['w']}x{g['h']} at {g['res']} m, {near.min():.0f}-{near.max():.0f} m; far {far.min():.0f}-{far.max():.0f} m; {size:.2f} MB")
        if size > 9:
            errors.append(f"{size:.2f} MB is over budget")
        # Border: near and far must agree where they are blended.
        t = np.linspace(0, 1, 400)
        X0, Z0, X1, Z1 = g["x0"], g["z0"], g["x0"] + (g["w"] - 1) * g["res"], g["z0"] + (g["h"] - 1) * g["res"]
        bx = np.r_[X0 + t * (X1 - X0), X0 + t * (X1 - X0), 0 * t + X0 + 24, 0 * t + X1 - 24]
        bz = np.r_[0 * t + Z0 + 24, 0 * t + Z1 - 24, Z0 + t * (Z1 - Z0), Z0 + t * (Z1 - Z0)]
        gap = np.abs(N(bx, bz) - F(bx, bz))
        print(f"  near/far gap at the border: median {np.median(gap):.2f} m, p95 {np.percentile(gap, 95):.2f} m, max {gap.max():.1f} m")
        # Trees.
        raw = np.fromfile(f"{d}/trees.bin", np.uint8).reshape(-1, 6)
        xy = raw[:, :4].copy().view("<i2").astype(float) / 10
        h = raw[:, 4] / 10
        free = distance_transform_edt(mask[..., 0] < .5) * side
        cell = free[((xy[:, 1] - g["z0"]) / side).astype(int), ((xy[:, 0] - g["x0"]) / side).astype(int)]
        print(f"  trees {len(xy)} (json {m['trees']['count']}), height p10/50/90 {'/'.join('%.0f' % v for v in np.percentile(h, [10, 50, 90]))} m, elevation max {N(xy[:, 0], xy[:, 1]).max():.0f} m, nearest to a run {cell.min():.1f} m")
        if len(xy) != m["trees"]["count"] or cell.min() < 3.5:
            errors.append("trees")
        for p in m["pistes"]:
            P = np.array(p["points"])
            y = N(P[:, 0], P[:, 1])
            s = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, :2], axis=0).T))]
            gr = -np.diff(y) / np.diff(s)
            # Cross slope over the width, in degrees.
            T = np.gradient(P[:, :2], axis=0)
            T /= np.linalg.norm(T, axis=1)[:, None]
            R = np.stack([-T[:, 1], T[:, 0]], 1)
            w = P[:, 2:] * .4
            a, b = P[:, :2] + R * w, P[:, :2] - R * w
            cross = np.degrees(np.arctan(np.abs(N(*a.T) - N(*b.T)) / (2 * w[:, 0])))
            print(f"  piste {p['id']:<10} {p['level']:<6} {s[-1]:5.0f} m, {y[0]:.0f} -> {y[-1]:.0f} ({y[0] - y[-1]:.0f} m), mean {(y[0] - y[-1]) / s[-1]:.0%}, steepest 12 m {gr.max():.0%}, uphill {np.maximum(np.diff(y), 0).sum():.1f} m, width {P[:, 2].min():.0f}-{P[:, 2].max():.0f} m, cross slope p50/p95 {np.percentile(cross, 50):.0f}/{np.percentile(cross, 95):.0f} deg, on mask {at(P[:, 0], P[:, 1]).min():.2f}")
            if at(P[2:-2, 0], P[2:-2, 1]).min() < .5:
                errors.append(f"{p['id']} leaves its own mask")
        for c in m["courses"]:
            G = c["gates"]
            off = []
            for i, q in enumerate(G):
                a = math.radians(q["heading"])
                for e in (-.5, .5):
                    x, z = q["x"] + math.cos(a) * q["width"] * e, q["z"] + math.sin(a) * q["width"] * e
                    if at(x, z)[0] < .5:
                        off.append(i)
            y0, y1 = N(c["start"][0], c["start"][1])[0], N(c["finish"][0], c["finish"][1])[0]
            gap = np.hypot(*np.diff([[q["x"] - math.cos(math.radians(q["heading"])) * 0 + math.cos(math.radians(q["heading"])) * q["turn"] * q["width"] / 2, q["z"] + math.sin(math.radians(q["heading"])) * q["turn"] * q["width"] / 2] for q in G], axis=0).T) if len(G) > 1 else np.array([0])
            print(f"  course {c['id']:<6} {c['discipline']:<4} {len(G):3d} gates, turning poles {gap.min():.1f}-{gap.max():.1f} m apart, {y0:.0f} -> {y1:.0f} m, medals {c['medals']['gold']}/{c['medals']['silver']}/{c['medals']['bronze']}, poles off piste: {sorted(set(off)) or 'none'}")
            if off:
                errors.append(f"{c['id']} gates off piste")
        K = m["features"]
        print(f"  kickers {len(K)}, on piste {min([at(k['x'], k['z'])[0] for k in K] or [1]):.2f}; lifts {len(m['lifts'])}; buildings {len(m['buildings'])}; pois {len(m['pois'])}; mogul field {(mask[..., 1] > .5).sum() * side * side:.0f} m2")
        for q in m["pois"]:
            i, j = int((q["x"] - m["far"]["x0"]) / 16), int((q["z"] - m["far"]["z0"]) / 16)
            y = far[max(j - 3, 0):j + 4, max(i - 3, 0):i + 4].max()
            if abs(y - q["elev"]) > 45:
                print(f"    poi {q['name']}: far grid {y:.0f} m, label {q['elev']} m")
        for lab in errors:
            print("  ERROR", lab)
        bad += len(errors)
    return bad


if __name__ == "__main__":
    sys.exit(1 if main(sys.argv[1:] or sorted(d for d in os.listdir(MAPS) if d[0] != ".")) else 0)
