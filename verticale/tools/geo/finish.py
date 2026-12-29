"""Second half of the bake: courses, trees, lifts, far terrain, colours, masks and the atomic publication of the files."""
import math, os, shutil, tempfile
import numpy as np
from PIL import Image
from numba import njit
from scipy.ndimage import distance_transform_edt, gaussian_filter, maximum_filter, uniform_filter, zoom
import albedo
from albedo import smooth
from common import CACHE, cached, copernicus_dem, transform, write_heights, write_json
from courses import build_courses, check_jumps, polyline
from light import normals, sky_view
from pistes import Grid, smooth01

FAR0, FAR_RES, FAR_N, PAD = -16384, 16, 2048, 64
ATTRIBUTION = [
    "Contient des données Copernicus Sentinel modifiées (2021-2023)",
    "Relief d’horizon : © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par l’Union européenne et l’ESA (Copernicus DEM GLO-30), tous droits réservés",
    "Forêt : cartes de hauteur de canopée © Meta et World Resources Institute (CC BY 4.0)",
]


def far_heights(name, s, near):
    """16 m far grid and the 8 m version it comes from, both with the groomed near terrain written in."""
    from bake import far8, fit_grid
    F = far8(name, s).astype(np.float64).copy()
    n, k = near, 4
    h, w = n["H"].shape
    c = n["H"][:h // k * k, :w // k * k].reshape(h // k, k, w // k, k).mean((1, 3))                  # centres at x0 + 3, +11...
    J, I = np.mgrid[0:F.shape[0], 0:F.shape[1]]
    x, z = FAR0 - 512 + np.arange(F.shape[1]) * 8, FAR0 - 512 + np.arange(F.shape[0]) * 8
    i = np.where((x > n["x0"] + 8) & (x < n["x0"] + w * 2 - 10))[0]
    j = np.where((z > n["z0"] + 8) & (z < n["z0"] + h * 2 - 10))[0]
    X, Z = np.meshgrid(x[i], z[j])
    F[np.ix_(j, i)] = Grid(gaussian_filter(n["H"], 1.4), n["x0"], n["z0"], 2)(X, Z)
    return fit_grid(F)[32:32 + FAR_N, 32:32 + FAR_N], F


@njit(cache=True)
def _darts(x, z, r, cell, w, h):
    """Greedy Poisson-disc selection with a radius per point (points come in random order)."""
    grid = np.full((h, w, 6), -1, np.int64)
    keep = np.zeros(len(x), np.bool_)
    for k in range(len(x)):
        i, j = int(x[k] / cell), int(z[k] / cell)
        ok = True
        for b in range(max(0, j - 1), min(h, j + 2)):
            for a in range(max(0, i - 1), min(w, i + 2)):
                for q in range(6):
                    m = grid[b, a, q]
                    if m >= 0 and (x[m] - x[k]) ** 2 + (z[m] - z[k]) ** 2 < ((r[m] + r[k]) / 2) ** 2:
                        ok = False
        if ok:
            for q in range(6):
                if grid[j, i, q] < 0:
                    grid[j, i, q] = k
                    keep[k] = True
                    break
    return keep


def place_trees(name, s, near, keepout):
    """Trees where the 1 m canopy height map has canopy, as tall as it says: clearings, gullies, clusters and the treeline are the
    real ones. Spacing follows tree size; the stand is thinned away from the runs to fit the budget."""
    n, rng = near, np.random.default_rng(7)
    c = gaussian_filter(n["chm"], .7)
    top = maximum_filter(c, 5)
    H, W = c.shape
    m = 900000
    i, j = rng.uniform(1, W - 2, m), rng.uniform(1, H - 2, m)
    i, j = i[(q := c[j.astype(int), i.astype(int)] > 2.4)], j[q]
    for _ in range(3):                                                    # drift towards the crown centres
        a, b = i.astype(int), j.astype(int)
        gx, gz = c[b, np.minimum(a + 1, W - 1)] - c[b, a - 1], c[np.minimum(b + 1, H - 1), a] - c[b - 1, a]
        i, j = np.clip(i + np.clip(gx, -.6, .6), 1, W - 2), np.clip(j + np.clip(gz, -.6, .6), 1, H - 2)
    a, b = i.astype(int), j.astype(int)
    ht = np.clip(top[b, a] * rng.normal(1.12, .16, len(a)) + 1.0, 2.2, 25.4)
    # Young trees between the big ones.
    young = rng.random(len(a)) < .16
    ht = np.where(young, np.maximum(ht * rng.uniform(.3, .65, len(a)), 2.2), ht)
    ok = _darts(i, j, np.clip(2.1 + ht * .105, 2.4, 4.6), 5.0, W // 5 + 1, H // 5 + 1)
    x, z, ht = n["x0"] + i[ok], n["z0"] + j[ok], ht[ok]
    G = lambda a: Grid(a, n["x0"], n["z0"], 2)(x, z)
    clear = distance_transform_edt(n["piste"] < .15) * 2                  # metres to the nearest groomed snow
    slope = np.degrees(np.arctan(np.hypot(*np.gradient(gaussian_filter(n["H"], 1), 2))))
    d = G(clear)
    b = np.minimum.reduce([x - n["x0"], z - n["z0"], n["x0"] + n["w"] * 2 - x, n["z0"] + n["h"] * 2 - z])
    y = G(n["H"])
    line = s["treeline"] + 40 * np.sin(x / 210) * np.cos(z / 170)                                   # the canopy model sees rocks as trees up there
    ht = ht * (1 - .55 * smooth(line - 220, line + 60, y))
    ok = (d > 4 + ht * .09) & (G(slope) < 47) & (b > 6) & (y < line + 60 * rng.exponential(1, len(y))) & (ht > 1.8)
    for (ax, az), (bx, bz), r in keepout:
        t = np.clip(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / max((bx - ax) ** 2 + (bz - az) ** 2, 1e-6), 0, 1)
        ok &= np.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)) > r
    x, z, ht, d = x[ok], z[ok], ht[ok], d[ok]
    budget = s.get("trees", 34000)
    lo, hi = 20.0, 4000.0
    keep = lambda q: np.clip(np.exp(-(np.maximum(d - 35, 0)) / q), .10, 1)
    for _ in range(40):
        mid = math.sqrt(lo * hi)
        lo, hi = (mid, hi) if keep(mid).sum() < budget else (lo, mid)
    pick = rng.random(len(x)) < keep(lo) * min(1, budget / keep(lo).sum())
    print(f"  trees: {len(x)} possible, {pick.sum()} kept (thinning length {lo:.0f} m, {(pick & (d < 45)).sum()} within 45 m of a run)")
    # What was thinned away still reads as forest because the rest grows a little.
    ht = np.where(d > 150, np.minimum(ht * 1.10, 25.4), ht)
    return x[pick], z[pick], ht[pick], rng.integers(0, 256, pick.sum())


def pois(s, F8):
    """Peaks with their true position, snapped to the local summit of the terrain model."""
    out, g = [], Grid(F8, FAR0 - 512, FAR0 - 512, 8)
    for name, elev, lat, lon in s["pois"]:
        E, N = transform("EPSG:4326", f"EPSG:{s['epsg']}", [lon], [lat])
        x, z = E[0] - s["E0"], -(N[0] - s["N0"])
        if max(abs(x), abs(z)) > 16300:
            print(f"  poi {name}: outside the far grid, dropped")
            continue
        o = np.arange(-160, 161, 8)
        X, Z = np.meshgrid(x + o, z + o)
        Y = g(X, Z)
        k = np.argmax(Y - .02 * np.hypot(X - x, Z - z))
        x1, z1, y = X.ravel()[k], Z.ravel()[k], Y.ravel()[k]
        flag = "" if abs(y - elev) < 25 else "   <-- CHECK"
        if flag:
            print(f"  poi {name}: model {y:.0f} m, known {elev} m, moved {math.hypot(x1 - x, z1 - z):.0f} m{flag}")
        if abs(y - elev) < 60:
            out.append(dict(name=name, elev=elev, x=round(float(x1), 1), z=round(float(z1), 1)))
    return out


def village(s, spec, near, rng):
    """Chalets scattered on the flattest ground around a point, facing the slope, clear of runs and of each other."""
    kind, cx, cz, count, radius = spec
    n, got = near, []
    slope = Grid(gaussian_filter(np.hypot(*np.gradient(gaussian_filter(n["H"], 2), 2)), 2), n["x0"], n["z0"], 2)
    clear = Grid(uniform_filter(n["piste"], 21), n["x0"], n["z0"], 2)
    G = Grid(gaussian_filter(n["H"], 5), n["x0"], n["z0"], 2)
    for _ in range(9000):
        if len(got) >= count:
            break
        a, r = rng.uniform(0, 2 * math.pi), radius * math.sqrt(rng.random())
        x, z = cx + math.cos(a) * r, cz + math.sin(a) * r
        if min(x - n["x0"], z - n["z0"], n["x0"] + n["w"] * 2 - x, n["z0"] + n["h"] * 2 - z) < 60 or slope(x, z) > .24 or clear(x, z) > .02:
            continue
        if any(math.hypot(x - p["x"], z - p["z"]) < 24 for p in got):
            continue
        gx, gz = G(x + 6, z) - G(x - 6, z), G(x, z + 6) - G(x, z - 6)
        got.append(dict(type="chalet", x=round(x, 1), z=round(z, 1), heading=round((math.degrees(math.atan2(-gx, gz)) + rng.normal(0, 14)) % 360, 1)))
    return got


def finish(name, s, near, out):
    from bake import save_png, srgb, texel_centres
    n, rng = near, np.random.default_rng(3)
    x0, z0, res, w, h, H = n["x0"], n["z0"], n["res"], n["w"], n["h"], n["H"]
    tmp = tempfile.mkdtemp(prefix=f"{name}-", dir=CACHE)

    courses, checks = build_courses(s, n["pistes"], H, x0, z0, res)
    for c in checks:
        print("  " + c)
    G = Grid(gaussian_filter(H, 5), x0, z0, res)
    fall = lambda x, z: math.degrees(math.atan2(-(G(x + 8, z) - G(x - 8, z)), (G(x, z + 8) - G(x, z - 8)))) % 360
    buildings, keepout, lifts = [], [], []
    for kind, a, b, title in s["lifts"]:                                  # terminals: gentle ground near the wanted ends
        a, b = (settle(H, n["piste"], x0, z0, res, *q, 15, 44) for q in (a, b))
        lifts.append((kind, [round(v, 1) for v in a], [round(v, 1) for v in b], title))
        hd = math.degrees(math.atan2(b[0] - a[0], -(b[1] - a[1]))) % 360
        buildings += [dict(type="station", x=round(q[0], 1), z=round(q[1], 1), heading=round(hd, 1)) for q in (a, b)]
    for b in s["buildings"]:
        if b[0] == "chalets":
            buildings += village(s, b, n, rng)
        else:
            x, z = settle(H, n["piste"], x0, z0, res, b[1], b[2], dict(restaurant=15, hut=6)[b[0]], 36)
            buildings.append(dict(type=b[0], x=round(x, 1), z=round(z, 1), heading=round(float(fall(x, z)), 1)))
    # Station floors, terraces and chalets need level ground under them.
    for b in buildings:
        r = dict(station=14, restaurant=14, hut=5, chalet=7)[b["type"]]
        H[:] = level(H, x0, z0, res, b["x"], b["z"], r, n["piste"])
        keepout.append(((b["x"], b["z"]), (b["x"], b["z"]), r + 5))
    for kind, a, b, _ in lifts:
        keepout.append((a, b, 9 if kind == "gondola" else 7.5))

    features = []
    for p in n["pistes"]:
        for k in p.kickers:
            x, z = p.line.at(k["s"])
            features.append(dict(type="kicker", x=round(float(x), 1), z=round(float(z), 1), heading=round(p.line.heading(k["s"]) % 360, 1), length=k["length"], height=k["height"], width=round(float(k["width"]), 1)))

    F16, F8 = far_heights(name, s, n)
    tx, tz, th, ts = place_trees(name, s, n, keepout)
    np.concatenate([np.stack([np.rint(tx * 10), np.rint(tz * 10)], 1).astype("<i2").view(np.uint8).reshape(-1, 4), np.stack([np.rint(th * 10), ts], 1).astype(np.uint8)], 1).tofile(f"{tmp}/trees.bin")

    meta_near = dict(x0=x0, z0=z0, res=res, **write_heights(f"{tmp}/near_h.bin", H, .01), masks="near_masks.png", aux="near_aux.png")
    meta_far = dict(x0=FAR0, z0=FAR0, res=FAR_RES, **write_heights(f"{tmp}/far_h.bin", F16, .25), color="far_color.jpg", masks="far_masks.png")
    O = cached(f"{name}_outer", lambda: copernicus_dem(s["epsg"], s["E0"], s["N0"], -61440, -61440, 240, 512, 512))
    meta_outer = dict(x0=-61440, z0=-61440, res=240, **write_heights(f"{tmp}/outer_h.bin", O, 1.0))

    # Colours and masks.
    A = far8_centres(F8)
    rel, nd, ws, N, _ = cached_albedo(name, s)
    color, snow, rock, forest = albedo.compose(rel, nd, ws, N, A[PAD:PAD + 4096, PAD:PAD + 4096], s)
    j0, i0 = (z0 - FAR0) // 8, (x0 - FAR0) // 8
    win = np.s_[j0:j0 + h // 4, i0:i0 + w // 4]
    q = 4
    runs = n["piste"][:h // q * q, :w // q * q].reshape(h // q, q, w // q, q).mean((1, 3))[..., None]
    color[win] = color[win] * (1 - runs) + albedo.SNOW * runs
    forest[win] *= 1 - runs[..., 0]
    snow[win] = snow[win] * (1 - runs[..., 0]) + runs[..., 0]
    half = lambda a: (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
    c16 = half(color)
    c16 = np.clip(c16 + .35 * (c16 - gaussian_filter(c16, (1, 1, 0))), .012, .95)
    Image.fromarray((srgb(c16) * 255 + .5).astype(np.uint8)).save(f"{tmp}/far_color.jpg", quality=s.get("jpeg", 84), optimize=True, progressive=True)
    m = [half(half(a)) for a in (snow, rock, forest)]
    save_png(f"{tmp}/far_masks.png", m, 24)

    # Near masks: the satellite says where rock shows through, the 2 m slope says exactly where the cliff is.
    slope, slope0 = (np.degrees(np.arctan(np.hypot(*np.gradient(gaussian_filter(a, .6), res)))) for a in (H, n["raw"]))
    slope = np.minimum(slope, slope0 + 3)                                 # banks cut by the groomers are snow, not cliffs
    X, Z = np.meshgrid(x0 + np.arange(w) * res, z0 + np.arange(h) * res)
    bare = np.clip(1 - Grid(snow + forest, FAR0 + 4, FAR0 + 4, 8)(X, Z), 0, 1)
    curv = H - gaussian_filter(H, 4)
    cliff = smooth(44, 56, slope + 7 * bare + np.clip(curv, -2, 2) * 2.5) * (.35 + .65 * smooth(.02, .3, uniform_filter(bare, 9)))
    cliff = np.maximum(cliff, smooth(58, 66, slope)) * (1 - n["piste"])
    save_png(f"{tmp}/near_masks.png", [texel_centres(a) for a in (n["piste"], n["moguls"], cliff)], 32)
    sv = np.clip(zoom(cached_sky(name, F8, x0, z0, w, h), 4, order=1)[:h, :w], 0, 1)
    local = np.clip(zoom(sky_view(gaussian_filter(H, 1)[::2, ::2], 4, reach=130, dirs=16), 2, order=1)[:h, :w], 0, 1)
    sky = np.minimum(local, np.pad(sv, ((0, h - sv.shape[0]), (0, w - sv.shape[1])), mode="edge"))
    # Under a closed canopy the snow sees little sky, whether or not every tree of the stand made it into the budget.
    canopy = gaussian_filter((n["chm"][::2, ::2] > 4).astype(np.float32), 2.5) * (1 - gaussian_filter(n["piste"], 2)) * (H < s["treeline"] + 60)
    sky = sky * (1 - .5 * canopy)
    save_png(f"{tmp}/near_aux.png", [texel_centres(n["dir"][0]) * .5 + .5, texel_centres(n["dir"][1]) * .5 + .5, texel_centres(sky)], 64)

    doc = dict(id=name, **{k: s[k] for k in ("name", "peak", "region", "country", "lat", "lon")}, near=meta_near, far=meta_far, outer=meta_outer, trees=dict(file="trees.bin", count=len(tx)),
               pistes=[dict(id=p.id, name=p.spec["name"], level=p.spec["level"], length=round(float(p.line.L)), drop=round(float(p.h[0] - p.h[-1])), points=polyline(p)) for p in n["pistes"]],
               courses=courses, features=features, lifts=[dict(type=k, name=t, **{"from": list(a), "to": list(b)}) for k, a, b, t in lifts], buildings=buildings, pois=pois(s, F8), attribution=s["dem_credit"] + ATTRIBUTION)
    write_json(f"{tmp}/map.json", doc)
    total = 0
    for f in sorted(os.listdir(tmp), key=lambda f: f == "map.json"):
        size = os.path.getsize(f"{tmp}/{f}")
        total += size
        print(f"  {f:<16} {size / 1024:7.0f} KB")
        shutil.copyfile(f"{tmp}/{f}", f"{out}/{f}.new")
        os.replace(f"{out}/{f}.new", f"{out}/{f}")                                                  # map.json goes last
    shutil.rmtree(tmp)
    print(f"  total {total / 1048576:.2f} MB")


def settle(H, piste, x0, z0, res, x, z, r, reach):
    """The gentlest spot within `reach` metres whose pad of radius r stays clear of the groomed snow."""
    S = gaussian_filter(H, 3)
    best = (1e9, x, z)
    o = np.arange(-reach, reach + 1, 4)
    a = np.linspace(0, 2 * math.pi, 12, endpoint=False)
    ring = np.concatenate([[(0, 0)], np.stack([np.cos(a), np.sin(a)], 1) * r])
    G, M = Grid(S, x0, z0, res), Grid(gaussian_filter(piste, 1.5), x0, z0, res)
    for u in o:
        for v in o:
            q = ring + [x + u, z + v]
            if math.hypot(u, v) > reach or M(q[:, 0], q[:, 1]).max() > .05:
                continue
            c = np.ptp(G(q[:, 0], q[:, 1])) + .05 * math.hypot(u, v)
            best = min(best, (c, x + u, z + v))
    return float(best[1]), float(best[2])


def level(H, x0, z0, res, x, z, r, piste):
    """Terraces the ground under a building. Banks run out at about 25 degrees and groomed snow is never touched."""
    R = r + 70
    i0, i1, j0, j1 = (int((x - R - x0) / res), int((x + R - x0) / res) + 2, int((z - R - z0) / res), int((z + R - z0) / res) + 2)
    i0, j0 = max(i0, 0), max(j0, 0)
    X, Z = np.meshgrid(x0 + np.arange(i0, min(i1, H.shape[1])) * res, z0 + np.arange(j0, min(j1, H.shape[0])) * res)
    d = np.hypot(X - x, Z - z)
    A = H[j0:j1, i0:i1]
    y = A[d < r].mean()
    a = np.arctan2(Z - z, X - x)
    # Bank length by direction: as long as the cut or fill at the edge of the pad asks for.
    t = np.linspace(-math.pi, math.pi, 49)
    edge = Grid(gaussian_filter(H, 2), x0, z0, res)(x + np.cos(t) * r * 1.25, z + np.sin(t) * r * 1.25) - y
    B = np.interp(a, t, np.clip(7 + 3.4 * np.abs(edge), 9, 62))
    w = (1 - smooth01((d - r) / B)) * (1 - np.clip(gaussian_filter(piste, 2)[j0:j1, i0:i1] * 1.5, 0, 1))
    out = H.copy()
    out[j0:j1, i0:i1] = A * (1 - w) + y * w
    return out


def far8_centres(F):
    return np.pad((F[:-1, :-1] + F[1:, :-1] + F[:-1, 1:] + F[1:, 1:]) / 4, ((0, 1), (0, 1)), mode="edge").astype(np.float32)


def cached_albedo(name, s):
    from bake import far8
    p = os.path.join(CACHE, f"{name}_albedo.npz")
    if not os.path.exists(p):
        r = albedo.build(name, s, far8_centres(far8(name, s)))
        np.savez(p, rel=r[0].astype(np.float16), nd=r[1].astype(np.float16), w=r[2].astype(np.float16), N=r[3].astype(np.float16), svf=r[4].astype(np.float16))
    z = np.load(p)
    return [z[k].astype(np.float32) for k in ("rel", "nd", "w", "N", "svf")]


def cached_sky(name, F8, x0, z0, w, h):
    """Sky visibility from the surrounding mountains on the 8 m grid, cropped to the near region."""
    m = 400
    i, j = (x0 - FAR0 + 512) // 8, (z0 - FAR0 + 512) // 8
    a = F8[j - m:j + h // 4 + m + 1, i - m:i + w // 4 + m + 1]
    return sky_view(gaussian_filter(a, 1.5), 8, reach=3000, dirs=16)[m:m + h // 4 + 1, m:m + w // 4 + 1]
