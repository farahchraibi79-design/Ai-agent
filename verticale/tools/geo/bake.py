"""Bakes the playable mountains from open geodata: python bake.py [chamonix zermatt kitzbuhel]

LiDAR terrain (Mapterhorn mosaic of national models), Copernicus DEM for the horizon, Sentinel-2 winter scenes for the ground
colour, Meta/WRI canopy heights for the trees. Resort layout: sites.py. File formats: docs/ARCHITECTURE.md.
Needs numpy scipy numba rasterio pillow; downloads are cached in $VERTICALE_CACHE (default ~/.cache/verticale-geo).
"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import convolve1d, gaussian_filter, maximum_filter, uniform_filter
from albedo import smooth
from common import WWW, cached, canopy_height, terrain_model
from pistes import Grid, Piste, route
from sites import SITES

FAR0 = -16384


def far8(name, s):
    """8 m terrain, +-16.9 km: samples at -16896 + 8k."""
    return cached(f"{name}_far8", lambda: terrain_model(s["epsg"], s["E0"], s["N0"], FAR0 - 512, FAR0 - 512, 8, 4224, 4224, 13))


def fit_grid(fine):
    """Every second sample of `fine`, corrected so that its bilinear interpolation reproduces `fine`: ridges stay sharp."""
    g = np.array([.25, .5, .25])
    down = lambda a: convolve1d(convolve1d(a, g, 0, mode="nearest"), g, 1, mode="nearest")[::2, ::2]

    def up(a):
        o = np.empty((a.shape[0] * 2, a.shape[1] * 2), a.dtype)
        e = np.pad(a, ((0, 1), (0, 1)), mode="edge")
        o[::2, ::2], o[1::2, ::2] = a, (e[:-1, :-1] + e[1:, :-1]) / 2
        o[::2, 1::2], o[1::2, 1::2] = (e[:-1, :-1] + e[:-1, 1:]) / 2, (e[:-1, :-1] + e[1:, :-1] + e[:-1, 1:] + e[1:, 1:]) / 4
        return o

    c = down(fine)
    for _ in range(5):
        c = c + 1.3 * down(fine - up(c))
    # Summits and crests: move towards the highest ground of the cell, only where it is convex.
    top = maximum_filter(fine, 3)[::2, ::2]
    crest = np.clip((c - gaussian_filter(c, 2)) / 12, 0, 1)
    return c + (top - c) * .45 * crest


def snowpack(H, res):
    """A deep winter snow cover over the summer ground: hollows, streams and boulders fill in, crests and cliffs stay."""
    slope = np.degrees(np.arctan(np.hypot(*np.gradient(gaussian_filter(H, 1.0), res))))
    hold = 1 - smooth(36, 50, gaussian_filter(slope, 1.5))
    a, b = gaussian_filter(H, 3.0 / res), gaussian_filter(H, 7.0 / res)
    rounded = .45 * a + .55 * b
    bump = H - rounded
    rounded = rounded + np.where(bump > 0, np.minimum(bump, 1.6 + .5 * bump) * .45, bump * .12)
    return np.where(hold > 0, H * (1 - .85 * hold) + (rounded + 1.0) * .85 * hold, H), slope


def texel_centres(a):
    """Values on height samples -> values at the centres of the mask texels, which cover [i, i + 1) samples."""
    e = np.pad(a, ((0, 1), (0, 1)) + ((0, 0),) * (a.ndim - 2), mode="edge")
    return (e[:-1, :-1] + e[1:, :-1] + e[:-1, 1:] + e[1:, 1:]) / 4


def save_png(path, layers, levels=256):
    q = 255 / (levels - 1)
    a = np.stack([np.rint(np.rint(np.clip(l, 0, 1) * (levels - 1)) * q) for l in layers], -1).astype(np.uint8)
    Image.fromarray(a).save(path, optimize=True)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x < .0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - .055)


def bake_near(name, s):
    """Snow-covered 2 m terrain with every run routed, designed and groomed into it."""
    x0, z0, x1, z1 = s["near"]
    res = 2
    w, h = (x1 - x0) // res, (z1 - z0) // res
    raw = cached(f"{name}_near2_{x0}_{z0}_{w}_{h}", lambda: terrain_model(s["epsg"], s["E0"], s["N0"], x0, z0, res, w, h, 15)).astype(np.float64)
    chm = cached(f"{name}_chm_{x0}_{z0}_{w}_{h}", lambda: canopy_height(s["epsg"], s["E0"], s["N0"], x0, z0, 1, 2 * w, 2 * h))
    H, slope0 = snowpack(raw, res)
    wood = uniform_filter((chm > 4).astype(np.float32), 8)[::2, ::2]
    pistes, piste, moguls, px, pz = [], np.zeros_like(H), np.zeros_like(H), np.zeros_like(H), np.zeros_like(H)
    for sp in s["pistes"]:
        ground = Grid(H, x0, z0, res)
        P = route(ground, Grid(wood * sp["tree"], x0, z0, res), sp["way"], sp["gr"], sigma=sp["sigma"], rmin=sp.get("rmin", 60))
        p = Piste(sp, P)
        p.design(H, x0, z0, res, piste if pistes else None)
        H, m, arc, v, win = p.carve(H, x0, z0, res, piste if pistes else None)
        f = arc / 4
        t = np.stack([np.interp(f, np.arange(len(p.line.T)), p.line.T[:, k]) for k in (0, 1)], -1)
        near = np.exp(-np.maximum(np.abs(v) - sp["width"] / 2, 0) / 12) * (np.abs(v) < 90)
        take = m * 2 + near > piste[win] * 2 + np.hypot(px[win], pz[win]) + 1e-6
        px[win], pz[win] = np.where(take, t[..., 0] * near, px[win]), np.where(take, t[..., 1] * near, pz[win])
        piste[win] = np.maximum(piste[win], m)
        if "mogul" in sp:
            a, b = sp["mogul"]
            half = sp["width"] / 2
            c = sp.get("swap", a)       # up to there the bumps are on the left of the run and the groomed lane on the right, below it the other way round
            field = smooth(c, c + 25, arc) * (1 - smooth(b - 25, b, arc)) * smooth(-half + 9, -half + 15, v)
            if c > a:
                field = np.maximum(field, smooth(a, a + 25, arc) * (1 - smooth(c - 50, c - 25, arc)) * (1 - smooth(-7, -1, v)))
            moguls[win] = np.maximum(moguls[win], m * field)
        pistes.append(p)
        L = p.line
        g = -np.diff(p.h) / 4
        print("  " + f"{sp['id']:<10} {L.L:5.0f} m, drop {p.h[0] - p.h[-1]:4.0f} m ({p.h[0]:.0f} -> {p.h[-1]:.0f}), grade mean {(p.h[0] - p.h[-1]) / L.L:.0%} p10/50/90/max " + "/".join(f"{q:.0%}" for q in np.percentile(g, [10, 50, 90, 100])) + \
            f", min radius {1 / np.abs(L.k).max():.0f} m, cut/fill p5..p95 {np.percentile(p.cut, 5):+.1f}..{np.percentile(p.cut, 95):+.1f} m (extremes {p.cut.min():+.1f}/{p.cut.max():+.1f})")
    return dict(x0=x0, z0=z0, res=res, w=w, h=h, raw=raw, H=H, chm=chm, piste=piste, moguls=moguls, dir=(px, pz), pistes=pistes)


if __name__ == "__main__":
    from finish import finish
    from pack import pack
    ids = [a for a in sys.argv[1:] if a in SITES] or list(SITES)
    for name in ids:
        s = SITES[name]
        out = os.path.abspath(os.path.join(WWW, "assets/maps", name))
        os.makedirs(out, exist_ok=True)
        print(name)
        near = bake_near(name, s)
        finish(name, s, near, out)
        pack(name)                                      # shipping formats
