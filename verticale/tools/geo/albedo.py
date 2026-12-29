"""De-lit ground albedo and snow / rock / forest masks from winter Sentinel-2 scenes and the terrain model.

L2A reflectance over steep snow is neither Lambertian nor fully corrected, so the light is calibrated on the image itself:
the median reflectance of snow as a function of (direct sun, sky view) is tabulated per band, and every pixel is expressed
relative to snow under the same light. Scenes are fused with weights that favour direct light, which empties the shadows.
"""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, shift, zoom, binary_opening, median_filter, uniform_filter
from common import cached, sentinel_band, sentinel_scene
from light import normals, sun_visibility, sky_view

BANDS = ("B02", "B03", "B04", "B08", "B11")
PAD = 64                       # samples of margin around the far square, so that shadows cast from outside are seen
SNOW = np.array([0.86, 0.885, 0.925], np.float32)      # linear RGB of clean settled snow


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def register(img, light):
    """Sub-pixel offset (z, x) of an image relative to the predicted illumination, by phase correlation."""
    g = lambda x: gaussian_filter(x, 1) - gaussian_filter(x, 4)
    n = img.shape[0]
    win = np.hanning(n)[:, None] * np.hanning(n)[None]
    F = np.fft.rfft2(g(img) * win) * np.conj(np.fft.rfft2(g(light) * win))
    X = np.fft.fftshift(np.fft.irfft2(F / (np.sqrt(np.abs(F)) + 1e-9)))
    c = n // 2
    k = X[c - 5:c + 6, c - 5:c + 6]
    j, i = np.unravel_index(np.argmax(k[1:-1, 1:-1]), (9, 9))
    j, i = j + 1, i + 1
    f = lambda a, b, d: (a - d) / (2 * (a - 2 * b + d))
    return j - 5 + f(k[j - 1, i], k[j, i], k[j + 1, i]), i - 5 + f(k[j, i - 1], k[j, i], k[j, i + 1])


def snow_table(rho, I, svf, ok, nb=22, ns=8):
    """Median snow reflectance on a (direct light, sky view) lattice, holes filled and smoothed."""
    bi, bs = np.clip((I[ok] / 1.0 * (nb - 1)).round().astype(int), 0, nb - 1), np.clip(((svf[ok] - .3) / .7 * (ns - 1)).round().astype(int), 0, ns - 1)
    v, key = rho[ok], bi * ns + bs
    o = np.argsort(key, kind="stable")
    key, v = key[o], v[o]
    T, W = np.zeros(nb * ns), np.zeros(nb * ns)
    edges = np.searchsorted(key, np.arange(nb * ns + 1))
    for k in range(nb * ns):
        a, b = edges[k], edges[k + 1]
        if b - a > 60:
            T[k], W[k] = np.median(v[a:b]), min(b - a, 20000) ** .5
    T, W = T.reshape(nb, ns), W.reshape(nb, ns)
    for s in (.8, 1.6, 4, 9):
        num, den = gaussian_filter(T * W, s, mode="nearest"), gaussian_filter(W, s, mode="nearest")
        T = np.where(W > 1, T, np.where(den > .5, num / np.maximum(den, 1e-6), T))
        W = np.where((W <= 1) & (den > .5), 1.01, W)
    return gaussian_filter(T, (.8, .6), mode="nearest")


def scene_relative(name, site, tag, H, svf, N):
    """(5 bands relative to snow under the same light, direct light I) for one date."""
    ep, E0, N0 = site["epsg"], site["E0"], site["N0"]
    scenes = [tag.format(t) for t in site["tiles"]]
    day = tag.split("_")[2]
    p = sentinel_scene(scenes[0])[1]
    az, el = p["view:sun_azimuth"], p["view:sun_elevation"]
    n = N.shape[0]
    crop = np.s_[PAD:PAD + n, PAD:PAD + n]
    V = cached(f"{name}_{day}_sunvis", lambda: sun_visibility(H, 8, az, el, .03)[crop])
    a, e = np.radians(az), np.radians(el)
    ci = np.maximum(N @ np.array([np.sin(a) * np.cos(e), np.sin(e), -np.cos(a) * np.cos(e)], np.float32), 0)
    I = gaussian_filter(ci * V, .7)
    raw = {b: np.nan_to_num(cached(f"{name}_{day}_{b}", lambda: sentinel_band(scenes, b, ep, E0, N0, -16384 + 4, -16384 + 4, 8, n, n))) for b in BANDS}
    dz, dx = register(np.clip(raw["B04"], 0, 1.2), I)
    print(f"  {day}: sun {az:.0f}/{el:.0f} deg, offset {dz * 8:.1f} m S, {dx * 8:.1f} m E")
    raw = {b: np.clip(shift(v, (-dz, -dx), order=1, mode="nearest"), 1e-3, 1.6) for b, v in raw.items()}
    nd = (raw["B03"] - raw["B11"]) / (raw["B03"] + raw["B11"])
    lap = np.abs(raw["B03"] - gaussian_filter(raw["B03"], 2)) / (gaussian_filter(raw["B03"], 2) + .02)
    slope_ok = N[..., 1] > .72
    ok = (nd > .8) & slope_ok & (lap < .12) & (raw["B02"] > .12) & (H[crop] > site["snowline"])
    ok[1::2] = False
    ok[:, 1::2] = False
    u, v = np.clip(I, 0, 1) * 21, np.clip((svf - .3) / .7, 0, 1) * 7
    rel = np.stack([raw[b] / np.maximum(map_coordinates(snow_table(raw[b], I, svf, ok), [u, v], order=1, mode="nearest"), .02) for b in BANDS], -1)
    return rel.astype(np.float32), I, nd


def build(name, site, H):
    """H: 8 m elevation with PAD margin (samples offset by half a cell so they sit on image pixel centres)."""
    n = H.shape[0] - 2 * PAD
    crop = np.s_[PAD:PAD + n, PAD:PAD + n]
    N = normals(gaussian_filter(H, .6), 8)[crop].astype(np.float32)
    svf = cached(f"{name}_svf8", lambda: np.clip(zoom(sky_view(H[1::4, 1::4], 32), 4, order=1), 0, 1)[crop].astype(np.float32))
    acc, wsum, best_nd = 0, 0, 0
    for k, tag in enumerate(site["scenes"]):
        rel, I, nd = scene_relative(name, site, tag, H, svf, N)
        w = (smooth(.05, .45, I) + .02) * site["weights"][k]
        if k and site.get("spring"):                    # late scene: only above the melting snow line
            w = w * (.015 + smooth(site["valley"] + 50, site["valley"] + 650, H[crop]))
        acc = acc + np.clip(rel, 0, 1.35) * w[..., None]
        best_nd = best_nd + nd * w
        wsum = wsum + w
    return acc / wsum[..., None], best_nd / wsum, wsum, N, svf


def compose(rel, nd, wsum, N, H, site):
    """Relative reflectance -> linear RGB albedo and snow / rock / forest fractions (8 m grid)."""
    r, g, b, nir = rel[..., 2], rel[..., 1], rel[..., 0], rel[..., 3]
    v = .3 * r + .5 * g + .2 * b
    slope = np.degrees(np.arccos(np.clip(N[..., 1], 0, 1)))
    tree = site["treeline"]
    veg = smooth(1.12, 1.55, gaussian_filter(nir, .7) / np.maximum(gaussian_filter(r, .7), .02))
    dark = 1 - smooth(.30, .52, gaussian_filter(v, .8))
    forest = dark * np.clip(.35 + veg, 0, 1) * (1 - smooth(tree - 60, tree + 140, H)) * (1 - smooth(48, 58, slope)) * smooth(3, 9, gaussian_filter(slope, 6) + 14 * veg * dark)
    valley = 1 - smooth(site["valley"] - 60, site["valley"] + 260, H)
    # Open slopes are snow or not snow; walls carry snow on ledges only, so their brightness is read as a true mixture.
    wall = smooth(30, 46, gaussian_filter(slope, .7))
    snow = smooth(.30, .74, v) * (1 - wall) + wall * np.clip((v - .22 - .06 * smooth(48, 62, slope)) / .66, 0, 1)
    # Fields and sunny grass slopes that had melted out on the scene date are put back under snow; cliffs, streets and roofs stay.
    lowland = (1 - smooth(6, 14, gaussian_filter(slope, 2))) * (1 - smooth(site["valley"] - 250, site["valley"], H)) * smooth(1.25, 1.6, nir / np.maximum(r, .02)) * smooth(.10, .16, v)
    forest = forest * (1 - .85 * lowland)
    winter = (1 - forest) * (1 - smooth(32, 45, slope)) * np.clip(1 - snow, 0, 1)
    est = np.clip(rel[..., [2, 1, 0]], 0, 1.2) * SNOW
    base = SNOW * np.clip(.90 + .10 * v, .86, 1.03)[..., None]
    grey = est.mean(-1, keepdims=True)
    # Exposed rock: true brightness and hue, slightly desaturated, inside the range of real alpine rock.
    rock = np.clip(grey + (est - grey) * .75, .085, .42)
    rock = rock * np.clip(.26 / np.maximum(gaussian_filter(grey[..., 0], 6), .1), .6, 1.15)[..., None] ** .5
    # Conifers: brightness from the image, hue fixed because shaded pixels keep the blue of the sky.
    lum = gaussian_filter(np.clip(est @ np.array([.3, .5, .2], np.float32), .015, .22), .5)[..., None]
    wood = lum * .78 * (np.array([.86, 1.04, .80]) * .8 + .2 * np.clip(est / np.maximum(est @ np.array([.3, .5, .2], np.float32), .02)[..., None], .7, 1.3)) + np.array([.008, .012, .008])
    ground = .55 * est + .45 * np.array([.42, .42, .44])
    a = snow[..., None] * base + (1 - snow[..., None]) * rock
    town = (valley * (1 - forest) * (slope < 14))[..., None]
    a = a * (1 - town) + town * (snow[..., None] * base + (1 - snow[..., None]) * ground)
    put = winter * np.clip(.72 + .2 * lowland, 0, .9)
    a = a * (1 - put[..., None]) + SNOW * .92 * put[..., None]
    a = a * (1 - forest[..., None]) + wood * forest[..., None]
    snow = np.maximum(snow, put) * (1 - forest)
    rockm = np.clip(1 - snow - forest, 0, 1) * smooth(18, 34, gaussian_filter(slope, 1))
    return a.astype(np.float32), snow.astype(np.float32), rockm.astype(np.float32), forest.astype(np.float32)
