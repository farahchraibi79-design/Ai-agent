"""Shared helpers for the Verticale map pipeline: open geodata access and the binary formats the game reads.

World frame: x = East - E0, z = -(North - N0), y = real elevation (metres). Rows of every grid run
north -> south, columns west -> east, and sample (i, j) sits exactly at (x0 + i*res, z0 + j*res).
"""
import gzip, json, math, os
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform, Resampling

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
WWW = os.path.join(os.path.dirname(__file__), "..", "..", "www")
CACHE = os.environ.get("VERTICALE_CACHE", os.path.expanduser("~/.cache/verticale-geo"))


def grid_transform(E0, N0, x0, z0, res):
    """Affine for a grid whose samples are pixel *centres* at x0 + i*res, z0 + j*res."""
    return from_origin(E0 + x0 - res / 2, N0 - z0 + res / 2, res, res)


def copernicus_dem(epsg, E0, N0, x0, z0, res, w, h):
    """Copernicus GLO-30 elevation resampled to a world grid (open data, attribution required)."""
    dst = grid_transform(E0, N0, x0, z0, res)
    xs = [E0 + x0 - 200, E0 + x0 + w * res + 200] * 2
    ys = [N0 - z0 + 200] * 2 + [N0 - z0 - h * res - 200] * 2
    lon, lat = transform(f"EPSG:{epsg}", "EPSG:4326", xs, ys)
    out = np.full((h, w), np.nan, np.float32)
    for la in range(math.floor(min(lat)), math.floor(max(lat)) + 1):
        for lo in range(math.floor(min(lon)), math.floor(max(lon)) + 1):
            n = f"Copernicus_DSM_COG_10_N{la:02d}_00_E{lo:03d}_00_DEM"
            with rasterio.open(f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif") as d:
                b = rasterio.warp.transform_bounds(f"EPSG:{epsg}", d.crs, min(xs), min(ys), max(xs), max(ys))
                win = rasterio.windows.from_bounds(*b, d.transform).intersection(
                    rasterio.windows.Window(0, 0, d.width, d.height))
                src = d.read(1, window=win).astype(np.float32)
                tmp = np.full_like(out, np.nan)
                reproject(src, tmp, src_transform=d.window_transform(win), src_crs=d.crs, dst_transform=dst,
                          dst_crs=f"EPSG:{epsg}", resampling=Resampling.cubic, dst_nodata=np.nan)
                out = np.where(np.isnan(out), tmp, out)
    if np.isnan(out).any():
        from scipy.ndimage import distance_transform_edt
        i = distance_transform_edt(np.isnan(out), return_distances=False, return_indices=True)
        out = out[tuple(i)]
    return out


def write_heights(path, H, q=0.005):
    """Lossless-to-q height grid: quantise, plane-predict (a+b-c), zigzag varint, gzip."""
    H = np.asarray(H, np.float64)
    lo = float(np.floor(H.min()))
    Q = np.rint((H - lo) / q).astype(np.int64)
    P = np.zeros_like(Q)
    P[0, 1:] = Q[0, :-1]
    P[1:, 0] = Q[:-1, 0]
    P[1:, 1:] = Q[1:, :-1] + Q[:-1, 1:] - Q[:-1, :-1]
    d = (Q - P).ravel()
    z = np.where(d >= 0, 2 * d, -2 * d - 1).astype(np.uint64)
    parts, more = [], z.copy()
    bytes_ = np.zeros((z.size, 5), np.uint8)
    keep = np.zeros((z.size, 5), bool)
    for k in range(5):
        bytes_[:, k] = (more & 127).astype(np.uint8)
        keep[:, k] = True if k == 0 else more > 0
        more = more >> np.uint64(7)
    last = keep.sum(1) - 1
    idx = np.arange(5)[None, :]
    bytes_ |= ((idx < last[:, None]) * 128).astype(np.uint8)
    raw = bytes_[keep].tobytes()
    with open(path, "wb") as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    return {"file": os.path.basename(path), "min": lo, "q": q, "h": int(H.shape[0]), "w": int(H.shape[1])}


def write_json(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
