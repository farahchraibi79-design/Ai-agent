"""Illumination geometry on height grids: sun visibility, sky view factor, normals (numba, all cores)."""
import math
import numpy as np
from numba import njit, prange


def normals(H, res):
    gz, gx = np.gradient(H.astype(np.float32), res)
    n = np.stack([-gx, np.ones_like(gx), -gz], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


@njit(parallel=True, fastmath=True, cache=True)
def _march(H, res, dx, dz, tan_sun, reach, growth):
    """Largest (terrain slope along the ray) - tan_sun, i.e. > 0 when the sun is hidden."""
    h, w = H.shape
    top = H.max()
    out = np.empty((h, w), np.float32)
    for j in prange(h):
        for i in range(w):
            e, best, t = H[j, i], -9.0, 1.5
            while t * res < reach:
                x, z = i + dx * t, j + dz * t
                if x < 0 or z < 0 or x > w - 2 or z > h - 2:
                    break
                a, b = int(x), int(z)
                u, v = x - a, z - b
                q = (H[b, a] * (1 - u) + H[b, a + 1] * u) * (1 - v) + (H[b + 1, a] * (1 - u) + H[b + 1, a + 1] * u) * v
                s = (q - e) / (t * res)
                if s > best:
                    best = s
                if tan_sun >= 0 and (e + tan_sun * t * res > top or best > tan_sun + 0.35):
                    break
                t = t * growth + 0.7
            out[j, i] = best - max(tan_sun, 0.0)
    return out


def sun_visibility(H, res, azimuth, elevation, soft=0.02, reach=16000):
    """1 where the sun is seen, 0 in cast shadow, with a penumbra of `soft` (tangent units). Angles in degrees."""
    a = math.radians(azimuth)
    d = _march(H.astype(np.float32), res, math.sin(a), -math.cos(a), math.tan(math.radians(elevation)), reach, 1.02)
    return np.clip(0.5 - d / (2 * soft), 0, 1)


def sky_view(H, res, reach=6000, dirs=16):
    """Fraction of the sky dome seen from each sample (cosine weighted, local slope included)."""
    n = normals(H, res)
    out = np.zeros(H.shape, np.float32)
    for k in range(dirs):
        a = 2 * math.pi * k / dirs
        dx, dz = math.cos(a), math.sin(a)
        t = np.maximum(_march(H.astype(np.float32), res, dx, dz, -1.0, reach, 1.25), -(-(n[..., 0] * dx + n[..., 2] * dz) / n[..., 1]) * 0 - 9)
        g = np.arctan(np.maximum(t, 0))                     # horizon elevation
        # Integral of max(n.w,0) over the azimuth slice between the horizon and the zenith (Dozier and Frew).
        out += np.maximum(0, n[..., 1] * np.cos(g) ** 2 + (n[..., 0] * dx + n[..., 2] * dz) * (math.pi / 2 - g - np.sin(g) * np.cos(g)))
    return np.clip(out / dirs, 0, 1)
