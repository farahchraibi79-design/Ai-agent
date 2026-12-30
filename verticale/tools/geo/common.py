"""Shared helpers for the Verticale map pipeline: open geodata access and the binary formats the game reads.

World frame: x = East - E0, z = -(North - N0), y = real elevation (metres). Rows of every grid run
north -> south, columns west -> east, and sample (i, j) sits exactly at (x0 + i*res, z0 + j*res).
"""
import concurrent.futures as cf, gzip, io, json, math, os, struct, threading, time, urllib.request
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform, Resampling

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
WWW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "www")
CACHE = os.environ.get("VERTICALE_CACHE", os.path.expanduser("~/.cache/verticale-geo"))


def grid_transform(E0, N0, x0, z0, res):
    """Affine for a grid whose samples are pixel *centres* at x0 + i*res, z0 + j*res."""
    return from_origin(E0 + x0 - res / 2, N0 - z0 + res / 2, res, res)


def cached(name, fn):
    """Memoise an array on disk (delete the file, or the cache directory, to refresh)."""
    p = os.path.join(CACHE, name + ".npy")
    if os.path.exists(p):
        return np.load(p)
    a = fn()
    os.makedirs(CACHE, exist_ok=True)
    np.save(p + ".tmp.npy", a)
    os.replace(p + ".tmp.npy", p)
    return a


def fetch(url, start=None, size=None):
    head = {} if start is None else {"Range": f"bytes={start}-{start + size - 1}"}
    for k in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=60).read()
        except Exception as e:  # transient S3 / proxy errors
            err = e
            time.sleep(0.5 * 2 ** k)
    raise err


def _lonlat_box(epsg, E0, N0, x0, z0, res, w, h, pad):
    xs = np.linspace(E0 + x0 - pad, E0 + x0 + w * res + pad, 9)
    ys = np.linspace(N0 - z0 + pad, N0 - z0 - h * res - pad, 9)
    X, Y = np.meshgrid(xs, ys)
    lon, lat = transform(f"EPSG:{epsg}", "EPSG:4326", X.ravel(), Y.ravel())
    return min(lon), min(lat), max(lon), max(lat)


def copernicus_dem(epsg, E0, N0, x0, z0, res, w, h):
    """Copernicus GLO-30 elevation resampled to a world grid (open data, attribution required)."""
    dst = grid_transform(E0, N0, x0, z0, res)
    W, S, E, N = _lonlat_box(epsg, E0, N0, x0, z0, res, w, h, 200)
    out = np.full((h, w), np.nan, np.float32)
    for la in range(math.floor(S), math.floor(N) + 1):
        for lo in range(math.floor(W), math.floor(E) + 1):
            n = f"Copernicus_DSM_COG_10_N{la:02d}_00_E{lo:03d}_00_DEM"
            with rasterio.open(f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif") as d:
                win = rasterio.windows.from_bounds(max(W, lo - .01), max(S, la - .01), min(E, lo + 1.01), min(N, la + 1.01),
                    d.transform).intersection(rasterio.windows.Window(0, 0, d.width, d.height))
                src = d.read(1, window=win).astype(np.float32)
                tmp = np.full_like(out, np.nan)
                reproject(src, tmp, src_transform=d.window_transform(win), src_crs=d.crs, dst_transform=dst,
                          dst_crs=f"EPSG:{epsg}", resampling=Resampling.cubic, dst_nodata=np.nan)
                out = np.where(np.isnan(out), tmp, out)
    return fill_nan(out)


def fill_nan(a):
    if np.isnan(a).any():
        from scipy.ndimage import distance_transform_edt
        i = distance_transform_edt(np.isnan(a), return_distances=False, return_indices=True)
        a = a[tuple(i)]
    return a


# ---- Mapterhorn: national LiDAR / photogrammetric terrain models (0.5-2 m in the Alps) as PMTiles on Source Cooperative ----

_MAPTERHORN = "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/mapterhorn/mapterhorn/"


class PMTiles:
    """Minimal PMTiles v3 range reader."""

    def __init__(self, url):
        self.url = url
        head = fetch(url, 0, 16384)
        assert head[:7] == b"PMTiles"
        root, n, _, _, self.leaf, _, self.data, _ = struct.unpack("<8Q", head[8:72])
        self.root = self._directory(head[root:root + n] if root + n <= len(head) else fetch(url, root, n))
        self.leaves, self.lock = {}, threading.Lock()

    @staticmethod
    def _directory(raw):
        v, x, s = [], 0, 0
        for c in gzip.decompress(raw):
            x |= (c & 127) << s
            s += 7
            if c < 128:
                v.append(x)
                x = s = 0
        n = v[0]
        ids, run, size, off = np.cumsum(v[1:1 + n]), v[1 + n:1 + 2 * n], v[1 + 2 * n:1 + 3 * n], []
        for i, o in enumerate(v[1 + 3 * n:1 + 4 * n]):
            off.append(off[i - 1] + size[i - 1] if o == 0 and i else o - 1)
        return ids, run, size, off

    def tile(self, z, x, y):
        """Raw bytes of tile z/x/y or None. Tiles are addressed by their Hilbert index."""
        t, s, X, Y = (4 ** z - 1) // 3, 2 ** z // 2, x, y
        while s:
            rx, ry = int(bool(X & s)), int(bool(Y & s))
            t += s * s * ((3 * rx) ^ ry)
            if not ry:
                if rx:
                    X, Y = 2 ** z - 1 - X, 2 ** z - 1 - Y
                X, Y = Y, X
            s //= 2
        d = self.root
        while True:
            ids, run, size, off = d
            i = int(np.searchsorted(ids, t, "right")) - 1
            if i < 0:
                return None
            if run[i]:
                return fetch(self.url, self.data + off[i], size[i]) if t < ids[i] + run[i] else None
            with self.lock:
                if off[i] not in self.leaves:
                    self.leaves[off[i]] = self._directory(fetch(self.url, self.leaf + off[i], size[i]))
                d = self.leaves[off[i]]


_archives, _archive_lock = {}, threading.Lock()


def terrain_model(epsg, E0, N0, x0, z0, res, w, h, zoom):
    """Bare-earth elevation (Mapterhorn mosaic of IGN, swisstopo, BEV... data) area-resampled to a world grid."""
    from PIL import Image
    W, S, E, N = _lonlat_box(epsg, E0, N0, x0, z0, res, w, h, 4 * res + 60)
    n = 2 ** zoom
    ty = lambda la: (1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n
    i0, i1, j0, j1 = int((W + 180) / 360 * n), int((E + 180) / 360 * n), int(ty(N)), int(ty(S))
    M = np.full(((j1 - j0 + 1) * 512, (i1 - i0 + 1) * 512), np.nan, np.float32)

    def job(t):
        x, y = t
        k = f"6-{x >> (zoom - 6)}-{y >> (zoom - 6)}.pmtiles"
        with _archive_lock:
            if k not in _archives:
                _archives[k] = PMTiles(_MAPTERHORN + k)
        b = _archives[k].tile(zoom, x, y)
        if b:
            q = np.asarray(Image.open(io.BytesIO(b)).convert("RGB")).astype(np.float32)
            M[(y - j0) * 512:(y - j0 + 1) * 512, (x - i0) * 512:(x - i0 + 1) * 512] = q[..., 0] * 256 + q[..., 1] + q[..., 2] / 256 - 32768
        return bool(b)

    with cf.ThreadPoolExecutor(12) as ex:
        got = list(ex.map(job, [(x, y) for x in range(i0, i1 + 1) for y in range(j0, j1 + 1)]))
    R = 20037508.342789244
    m = 2 * R / n / 512
    out = np.full((h, w), np.nan, np.float32)
    k = res / (m * math.cos(math.radians((S + N) / 2)))
    reproject(M, out, src_transform=from_origin(-R + i0 * 512 * m, R - j0 * 512 * m, m, m), src_crs="EPSG:3857", src_nodata=np.nan,
              dst_transform=grid_transform(E0, N0, x0, z0, res), dst_crs=f"EPSG:{epsg}", dst_nodata=np.nan,
              resampling=Resampling.average if k > 3 else Resampling.cubic)
    print(f"  terrain model z{zoom}: {sum(got)}/{len(got)} tiles, {np.isnan(out).mean():.2%} empty")
    return out


# ---- Canopy height, 1 m (Meta and World Resources Institute, CC BY 4.0) ----

def canopy_height(epsg, E0, N0, x0, z0, res, w, h):
    """Tree canopy height in metres on a world grid (nearest pixel keeps single crowns sharp)."""
    out = np.zeros((h, w), np.float32)
    W, S, E, N = _lonlat_box(epsg, E0, N0, x0, z0, res, w, h, 60)
    n = 2 ** 9
    ty = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n)
    for x in range(int((W + 180) / 360 * n), int((E + 180) / 360 * n) + 1):
        for y in range(ty(N), ty(S) + 1):
            key = "".join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(8, -1, -1))
            with rasterio.open(f"/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{key}.tif") as d:
                b = rasterio.warp.transform_bounds("EPSG:4326", d.crs, W, S, E, N)
                win = rasterio.windows.from_bounds(*b, d.transform).round_offsets().round_lengths().intersection(rasterio.windows.Window(0, 0, d.width, d.height))
                tmp = np.zeros_like(out)
                reproject(d.read(1, window=win).astype(np.float32), tmp, src_transform=d.window_transform(win), src_crs=d.crs,
                          dst_transform=grid_transform(E0, N0, x0, z0, res), dst_crs=f"EPSG:{epsg}", resampling=Resampling.bilinear)
                out = np.maximum(out, tmp)
    return out


# ---- Sentinel-2 L2A cloud-optimised GeoTIFFs ----

def sentinel_scene(scene):
    """'S2B_32TLR_20230213_0_L2A' -> (url prefix, properties)."""
    _, t, d, *_ = scene.split("_")
    u = f"https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{t[:2]}/{t[2]}/{t[3:]}/{d[:4]}/{int(d[4:6])}/{scene}/"
    return u, json.loads(fetch(u + scene + ".json"))["properties"]


def sentinel_band(scenes, band, epsg, E0, N0, x0, z0, res, w, h, scl=False):
    """Mosaic of one band of same-day scenes on a world grid: reflectance 0..1 (NaN where missing) or class codes."""
    out = np.full((h, w), np.nan, np.float32)
    x = [E0 + x0 - 300, E0 + x0 + w * res + 300]
    y = [N0 - z0 - h * res - 300, N0 - z0 + 300]
    for s in scenes:
        if not np.isnan(out).any():
            break
        u, _ = sentinel_scene(s)
        with rasterio.open(f"/vsicurl/{u}{band}.tif") as d:
            b = rasterio.warp.transform_bounds(f"EPSG:{epsg}", d.crs, x[0], y[0], x[1], y[1], densify_pts=21)
            try:
                win = rasterio.windows.from_bounds(*b, d.transform).round_offsets().round_lengths().intersection(rasterio.windows.Window(0, 0, d.width, d.height))
            except rasterio.errors.WindowError:
                continue
            src = d.read(1, window=win).astype(np.float32)
            src[src == 0] = np.nan
            tmp = np.full_like(out, np.nan)
            reproject(src, tmp, src_transform=d.window_transform(win), src_crs=d.crs, src_nodata=np.nan, dst_transform=grid_transform(E0, N0, x0, z0, res),
                      dst_crs=f"EPSG:{epsg}", dst_nodata=np.nan, resampling=Resampling.nearest if scl else Resampling.cubic)
            out = np.where(np.isnan(out), tmp, out)
    return out if scl else out / 10000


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
    more = z.copy()
    bytes_ = np.zeros((z.size, 5), np.uint8)
    keep = np.zeros((z.size, 5), bool)
    for k in range(5):
        bytes_[:, k] = (more & 127).astype(np.uint8)
        keep[:, k] = True if k == 0 else more > 0
        more = more >> np.uint64(7)
    last = keep.sum(1) - 1
    idx = np.arange(5)[None, :]
    bytes_ |= ((idx < last[:, None]) * 128).astype(np.uint8)
    with open(path, "wb") as f:
        f.write(gzip.compress(bytes_[keep].tobytes(), 9, mtime=0))
    return {"file": os.path.basename(path), "min": lo, "q": q, "h": int(H.shape[0]), "w": int(H.shape[1])}


def write_json(path, obj):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".tmp", path)
