"""Rigid equipment as signed distance fields: ski boot, helmet, goggles, bindings, pole hardware.

Zones (vertex attribute, baked into the masks): 0 main colour, 1 second colour, 2 dark plastic / rubber, 3 metal, 4 textile / foam.
"""
import numpy as np
from sdf import *
from body import DEG, rx, ry, rz, norm

MAIN, SECOND, DARK, METAL, SOFT = range(5)


class Points:
    """Stands in for a Field when a part is evaluated at scattered points (texture baking)."""
    def __init__(self, p): self.x, self.y, self.z = (p[:, i].astype(np.float32) for i in range(3)); self.n = (len(p),)
    local = Field.local


class Part:
    at = None   # set to an (n,3) array to evaluate a part there instead of on a grid
    def __init__(self, lo, hi, h=.0015): self.f = Points(Part.at) if Part.at is not None else Field(lo, hi, h); self.d = None; self.zone = None
    def add(self, d, zone, k=0.):
        d = np.broadcast_to(d, self.f.n).astype(np.float32)
        if self.d is None: self.d = d.copy(); self.zone = np.full(self.f.n, zone, np.uint8); return self
        self.zone[d < self.d] = zone; self.d = smin(self.d, d, k) if k else np.minimum(self.d, d); return self
    def cut(self, d, k=.0008, zone=None):
        if zone is not None: self.zone[(-d > self.d - .0004)] = zone
        self.d = cut(self.d, d, k); return self
    def paint(self, mask, zone): self.zone[np.broadcast_to(mask, self.f.n)] = zone; return self
    def done(self):
        if Part.at is not None: return self.d, self.zone
        self.f.d = ndimage.gaussian_filter(np.clip(self.d, -.02, .02), .7); return self.f.mesh()


def evaluate(part, p, **k):
    """Exact (distance, zone) of a part at points p."""
    Part.at = p
    try: return part(**k)
    finally: Part.at = None


def project(part, p, n, reach=.004, it=3, **k):
    """Pulls points onto the surface of a part along their normals; returns points, surface normals, zones."""
    o = p.copy(); t = np.zeros(len(p))
    for _ in range(it): d, _z = evaluate(part, p, **k); t = np.clip(t - d, -reach, reach); p = o + n * t[:, None]
    g = surface_normal(part, p, **k); d, z = evaluate(part, p - g * .0003, **k); return p, g, z


def surface_normal(part, p, e=.0004, **k):
    """Gradient of the field from a tetrahedron of samples."""
    g = np.zeros_like(p)
    for c in np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1.]]): g += c * evaluate(part, p + c * e, **k)[0][:, None]
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def ip(x, xs, ys):
    """Smooth 1D profile through control points."""
    from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(xs, ys, extrapolate=False)(np.clip(x, xs[0], xs[-1])).astype(np.float32)


# ---- boot ---------------------------------------------------------------------------------------------------------------
ANKLE = np.array([0, .12, .07]); FLEX = 22 * DEG    # stance: ankle joint in the boot frame, forward lean of the shin


def buckle(P, d, along, across, c0, c1, wid=.0095):
    """d: distance to the shell, along: position across the strap, across: signed coordinate from inside to outside."""
    band = np.maximum(np.maximum(d - .0034, np.abs(along) - wid), np.maximum(across - c1, -.062 - across)); P.add(smax(band, -(d + .003), .001), DARK, .0008)
    lever = np.maximum(np.maximum(d - .0088, np.abs(along) - wid * .82 + .0018 * np.clip((across - c0) / (c1 - c0), 0, 1)), np.maximum(across - c1, c0 - across)); P.add(smax(lever, -(d - .0040), .0015), METAL, .0004)
    if Part.at is not None:
        for t in np.linspace(c0 + .006, c1 - .008, 3): P.cut(np.maximum(np.maximum(np.abs(across - t) - .0016, np.abs(along) - wid * .5), -(d - .0066)), .0004)
        for t in np.linspace(-.030, c0 - .008, 6): P.cut(np.maximum(np.maximum(np.abs(across - t) - .0009, np.abs(along) - wid * .62), -(d - .0022)), .0003)


def over(xx, yy, y0): return xx + np.sign(xx) * np.clip(y0 - yy, 0, .1) * .9   # unrolled coordinate: over the top, then down the side


def boot_shell(h=.0016):
    """Lower shell of a four buckle alpine boot, right foot, in the boot frame (origin on the ground under the boot centre)."""
    s = Part((-.075, -.004, -.18), (.075, .235, .17), h); x, y, z = s.f.local()
    Z = [-.166, -.160, -.145, -.11, -.06, -.01, .04, .08, .115, .137, .147]
    w = ip(z, Z, [.001, .026, .042, .0505, .0500, .0445, .0415, .0415, .0385, .029, .001]); top = ip(z, Z, [.040, .058, .072, .086, .104, .130, .160, .168, .160, .138, .105]); bot = .022
    cx = ip(z, Z, [.004, .004, .004, .003, .001, -.001, -.001, 0, 0, 0, 0]); hh = (top - bot) / 2; cy = bot + hh; yy = y - cy; e = np.where(yy > 0, 2.35, 3.6); narrow = 1 - .16 * np.clip(yy / hh, 0, 1) ** 1.5
    r = ((np.abs(x - cx) / (w * narrow)) ** e + (np.abs(yy) / hh) ** e) ** (1 / e); shell = (r - 1) * np.minimum(w, hh) * .86
    ends = np.maximum(-.166 - z, z - .147); shell = smax(shell.astype(np.float32), ends, .012)
    s.add(shell, MAIN)
    # lateral stiffening ribs and the overlap line of the shell
    lap = np.abs(x - .006 - .10 * np.clip(z + .10, 0, .2) * .25) - .0011
    if Part.at is not None: s.cut(np.maximum(np.maximum(lap, .075 - y), -(shell + .0022)), .0006)
    rib = np.maximum(np.maximum(shell - .0022, np.abs(y - .046 - .10 * np.clip(z - .02, 0, .2)) - .0045), np.maximum(z - .125, -.125 - z)); s.add(rib, MAIN, .003)
    toe = np.maximum(np.maximum(shell - .0016, y - .055), z + .118); s.add(toe, DARK, .001)
    # sole: norm toe and heel lugs, arch, heel pad
    s.add(box((x - .003, y - .0125, z + .1370), (.0345, .0125, .0285), .006), DARK, .002); s.add(box((x, y - .0150, z - .1090), (.0345, .0150, .0400), .006), DARK, .002)
    s.add(box((x, y - .019, z + .015), (.031, .010, .10), .006), DARK, .004)
    for k in np.arange(-.158, .15, .0125):
        if -.105 < k < .072 or Part.at is None: continue
        s.cut(box((x, y + .001, z - k), (.029, .0035, .0022), .001), .0006)
    for zc, y0, tilt in ((-.098, .070, .20), (-.036, .092, .45)):
        al = (z - zc) * np.cos(tilt) + (y - y0) * np.sin(tilt); buckle(s, shell, al, over(x, y, y0 + .010), .016, .062)
    return s.done()


def boot_cuff(h=.0016):
    """Cuff (moves with the shin). t runs up the leg from the ankle, b towards the back."""
    R = rx(-FLEX); c = Part((-.085, .075, -.13), (.085, .39, .20), h); x, t, b = c.f.local(R, ANKLE)
    T = [-.045, -.02, .02, .07, .12, .17, .22, .26]
    a = ip(t, T, [.044, .049, .0525, .0530, .0560, .0605, .0650, .0665]); fr = ip(t, T, [.050, .054, .056, .052, .052, .054, .056, .057]); bk = ip(t, T, [.040, .056, .060, .061, .066, .074, .082, .085]); k = np.where(b < 0, fr, bk); e = np.where(b < 0, 2.15, 2.5)
    r = ((np.abs(x) / a) ** e + (np.abs(b) / k) ** e) ** (1 / e); d = ((r - 1) * np.minimum(a, k) * .92).astype(np.float32)
    topc = .205 + .030 * np.clip(b / .08, -1, 1); low = -.030 - .02 * np.clip(b / .06, -1, .3) + .035 * np.clip(-b / .05, 0, 1); cuff = smax(smax(d, t - topc, .006), low - t, .004); cuff = smax(cuff, -(d + .0055), .001)
    c.add(cuff, MAIN)
    if Part.at is not None: c.cut(np.maximum(np.maximum(np.abs(x - .012 - .05 * np.clip(t, 0, .2)) - .0011, b), -(d + .002)), .0006)                     # overlap at the front
    c.add(smax(smax(d - .0032, np.abs(x) - .013 + .02 * np.clip(t - .05, 0, .2), .003), np.maximum(np.maximum(-t - .02, t - .19), .02 - b), .003), SECOND, .002)   # spine
    for tt in (.02, .055): c.add(np.maximum(np.sqrt(x ** 2 + (t - tt) ** 2) - .0052, np.abs(b - ip(np.array([tt]), T, [.040, .056, .060, .061, .066, .074, .082, .085])[0]) - .0055), METAL, .0004)
    piv = np.sqrt((t - .004) ** 2 + (b - .004) ** 2); c.add(np.maximum(piv - .0135, np.abs(np.abs(x) - .0535) - .0035), DARK, .001); c.add(np.maximum(piv - .0065, np.abs(np.abs(x) - .0545) - .0040), METAL, .0004)
    for tc, y0 in ((.075, 0), (.150, 0)):
        al = (t - tc) - b * .12; al = np.sign(al) * np.maximum(np.abs(al), b - .0105); buckle(c, d, al, over(x, -b, .034), .012, .066)
    strap = smax(np.maximum(d - .0052, np.abs(t - .194 - .15 * b) - .020), -(d - .0005), .001); c.add(np.maximum(strap, b - .045), SOFT, .0006)
    liner = smax(smax(d + .0030, t - topc - .022, .008), -(d + .0165), .004); c.add(np.maximum(liner, .05 - t), SOFT, .0005)
    return c.done()


# ---- helmet and goggles, in the head frame of the A-pose (origin at the head joint) ----------------------------------------
HEAD = np.array([0, 1.665, -.044]); EC = np.array([0, .045, -.012]); ER = np.array([.1085, .1290, .1400])


def shell_distance(x, y, z, grow=0.):
    e = 2.25; rx_, ry_, rz_ = ER + grow; zz = z - EC[2]; rzz = np.where(zz > 0, rz_ * .97, rz_ * .985); q = ((np.abs(x) / rx_) ** e + (np.abs(y - EC[1]) / ry_) ** e + (np.abs(zz) / rzz) ** e) ** (1 / e); return ((q - 1) * min(rx_, ry_) * 1.02).astype(np.float32)


def lens_z(x, y):
    """Front surface of the spherical lens (z in the head frame)."""
    X = np.minimum(np.abs(x), .094); Y = np.clip(y - .042, -.08, .08); return -.166 + (.100 - np.sqrt(.100 ** 2 - X ** 2)) + (.150 - np.sqrt(.150 ** 2 - Y ** 2))


def outline(x, y):
    """Approximate signed distance to the goggles outline seen from the front."""
    X = np.abs(x); yc = y - .0415; hh = np.where(yc > 0, .0435, .0465 - .0175 * np.exp(-(X / .0165) ** 2) - .004 * np.clip((X - .05) / .035, 0, 1)); q = ((X / .0855) ** 2.7 + (np.abs(yc) / hh) ** 2.7) ** (1 / 2.7); return ((q - 1) * .046).astype(np.float32)


def helmet(h=.0016):
    p = Part((-.125, -.085, -.175), (.125, .19, .145), h); x, y, z = p.f.local(); d = shell_distance(x, y, z); az = np.degrees(np.arctan2(np.abs(x), -(z - EC[2])))
    edge = np.interp(az, [0, 25, 45, 60, 72, 84, 98, 112, 130, 150, 180], [.0875, .0865, .077, .056, .032, .010, -.005, -.010, -.014, -.019, -.022]).astype(np.float32); hard = smax(smax(d, (edge - y) * .9, .007), -(d + .020), .003); p.add(hard, MAIN)
    # raised second shell with a crisp step, sweeping back
    line = .092 + .020 * np.cos(np.radians(az)) - .030 * np.clip((az - 100) / 80, 0, 1); plate = smax(d - .0030, (line - y) * .9, .0025); p.add(smax(plate, -(d + .004), .001), SECOND)
    # vents: front intakes, crown slots, rear exhausts
    for sx in (-1, 1):
        for a, b, r in (((.021, .150, -.120), (.024, .172, -.060), .0062), ((.052, .135, -.108), (.056, .152, -.052), .0060), ((.022, .180, -.035), (.024, .178, .035), .0062), ((.057, .158, -.030), (.058, .152, .034), .0060), ((.024, .166, .062), (.028, .120, .112), .0062), ((.060, .138, .056), (.062, .100, .092), .0058), ((.020, .070, .131), (.050, .066, .117), .0055)):
            c = capsule((x * sx, y, z), a, b, r * 1.0); c = np.maximum(c, -(d + .013)); far = np.maximum(c, 0); p.cut(np.where(np.abs(d) < .03, far + np.minimum(c, 0), 9).astype(np.float32), .0016, zone=DARK)
    p.add(smax(smax(d + .010, y - .10, .01), np.maximum(-(d + .026), (edge + .003 - y)), .004), DARK)                                         # liner
    brim = smax(smax(np.abs(y - edge - .0045 + .10 * (z + .14)) - .0042, d - .0065, .003), np.maximum(-(d + .012), az - 62) , .003); p.add(np.where(az < 75, brim, 9).astype(np.float32), DARK, .002)
    rim = smax(np.abs(y - edge - .003) - .0030, np.abs(d + .001) - .0022, .001); p.add(np.where(az > 58, rim, 9).astype(np.float32), DARK, .001)
    p.paint(np.isin(p.zone, (MAIN, SECOND)) & (d > -.007), MAIN); p.paint((p.zone == MAIN) & (d > -.007) & (y > line + .0004), SECOND)          # crisp colour break along the step
    # rear fit dial and goggle strap clip
    p.add(smax(np.sqrt(x ** 2 + (y + .030) ** 2) - .0165, np.abs(z - .104) - .0075, .003), DARK, .002)
    if Part.at is not None:
        for k in range(18): a = k * 20 * DEG; p.cut(np.sqrt((x - .0172 * np.cos(a)) ** 2 + (y + .030 - .0172 * np.sin(a)) ** 2) - .0016, .0008)
    p.add(np.maximum(smax(smax(np.abs(x) - .034 + .25 * np.abs(y + .036), np.abs(y + .028) - .012, .004), np.abs(z - .100 + 1.1 * x ** 2 * 4) - .0055, .002), -.09 - z), DARK, .003)
    # ear pads and nape pad
    pad = smax(ellipsoid((np.abs(x) - .0830 + .10 * (y + .01) ** 2 * 8, y + .012, z + .006), (.0135, .047, .040)), -(np.abs(x) - .070), .006); p.add(pad.astype(np.float32), SOFT, .006)
    return p.done()


def goggles(h=.0014):
    """Frame, foam and strap (one part). The lens is a parametric mesh."""
    p = Part((-.125, -.03, -.178), (.125, .11, .145), h); x, y, z = p.f.local(); o = outline(x, y); s = z - lens_z(x, y); d = shell_distance(x, y, z)
    frame = smax(smax(np.abs(o + .0010) - .0052, -s - .0022, .003), s - .020, .003); p.add(frame.astype(np.float32), MAIN)
    if Part.at is not None: p.cut(np.maximum(np.abs(s - .0105) - .0011, -(o + .0022)).astype(np.float32), .0006)
    for sx in (-1, 1):
        for i in range(5): p.cut(capsule((x * sx, y, z), (.012 + i * .0125, .10, -.150 + i * .003), (.012 + i * .0125, .075, -.150 + i * .003), .0028), .0006, zone=DARK)
    p.add(smax(smax(np.abs(o + .0045) - .0062, .017 - s, .002), s - .046, .004).astype(np.float32), SOFT, .001)
    # outriggers and strap over the helmet
    yc = .047 + .012 * np.clip(z / .12, -1, 1); d2 = shell_distance(x, y, z, .0035); band = smax(np.abs(d2 - .0020) - .0013, np.abs(y - yc) - .0205, .001); p.add(np.where(z > -.118, band, 9).astype(np.float32), SECOND, .0005)
    out = box((np.abs(x) - .0925, y - .042, z + .126), (.0052, .0175, .020), .004); p.add(out.astype(np.float32), MAIN, .003)
    for sx in (-1, 1): p.add(box((x * sx - .036, y - .052, z - .1225 + .0), (.0075, .0235, .0052), .002), DARK, .0004)
    # silicone grip lines / woven edge
    if Part.at is not None:
        for k in (-.0165, .0165): p.cut(np.where(z > -.115, np.maximum(np.abs(y - yc - k) - .0008, -(d2 - .0025)), 9).astype(np.float32), .0005)
    return p.done()


def lens(nu=28, nv=14):
    """Smooth grid of the lens with exact normals. Returns v, f, n, uv."""
    U, V = np.meshgrid(np.linspace(-1, 1, nu + 1), np.linspace(-1, 1, nv + 1), indexing='ij'); u, v = U.ravel(), V.ravel(); k = np.where(np.maximum(abs(u), abs(v)) > 0, np.maximum(abs(u), abs(v)) / np.maximum(np.hypot(u, v), 1e-9), 1); du, dv = u * k, v * k
    lo, hi = np.zeros(len(u)), np.full(len(u), .12); D = np.stack([du, dv * .55], 1); D = D / np.maximum(np.linalg.norm(D, axis=1, keepdims=True), 1e-9)
    for _ in range(40): m = (lo + hi) / 2; o = outline(D[:, 0] * m, .0415 + D[:, 1] * m) + .0035; lo, hi = np.where(o < 0, m, lo), np.where(o < 0, hi, m)
    r = lo * np.maximum(abs(u), abs(v)); x, y = D[:, 0] * r, .0415 + D[:, 1] * r; P = np.stack([x, y, lens_z(x, y)], 1); e = 1e-4; nx = (lens_z(x + e, y) - lens_z(x - e, y)) / (2 * e); ny = (lens_z(x, y + e) - lens_z(x, y - e)) / (2 * e); n = norm(np.stack([nx, ny, -np.ones_like(nx)], 1)); idx = np.arange(len(u)).reshape(nu + 1, nv + 1)
    f = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], 2).reshape(-1, 4); return P, f, n, np.stack([.5 + x / .18, .5 + (y - .0415) / .18], 1)


def ribbon(pts, nrm, width, thick, n=None):
    """Webbing swept along a smoothed polyline. nrm: outward directions at the points. Returns v, f."""
    from scipy.interpolate import CubicSpline
    pts, nrm = np.asarray(pts, float), np.asarray(nrm, float); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; n = n or max(4, int(s[-1] / .018)); u = np.linspace(0, s[-1], n + 1); p = CubicSpline(s, pts)(u); t = norm(CubicSpline(s, pts)(u, 1)); o = CubicSpline(s, nrm)(u); o = norm(o - t * (o * t).sum(1, keepdims=True)); b = np.cross(t, o); w, h = width / 2, thick / 2
    v = np.stack([p - b * w - o * h, p + b * w - o * h, p + b * w + o * h, p - b * w + o * h], 1).reshape(-1, 3); f = [[4 * i + k, 4 * i + (k + 1) % 4, 4 * i + 4 + (k + 1) % 4, 4 * i + 4 + k] for i in range(n) for k in range(4)]; f += [[3, 2, 1, 0], [4 * n, 4 * n + 1, 4 * n + 2, 4 * n + 3]]; f = np.array(f)
    c = v[f].mean(1); g = np.cross(v[f[:, 2]] - v[f[:, 0]], v[f[:, 3]] - v[f[:, 1]]); m = p[np.minimum(f.min(1) // 4, n)] * .5 + p[np.minimum(f.max(1) // 4, n)] * .5; return v, (f if ((c - m) * g).sum() > 0 else f[:, ::-1])


# ---- glove, right hand, in the hand bone frame (origin at the wrist, fingers along -Y, back of the hand +X, thumb -Z) -------
GRIP = np.array([-.030, -.078, -.004]); TILT = 24 * DEG   # where the pole crosses the palm; the shaft leans back towards the wrist
POLE_AXIS = np.array([0, np.sin(TILT), np.cos(TILT)])      # direction of the shaft (downwards) in the hand frame
REACH = np.array([0, -np.cos(TILT), np.sin(TILT)])         # where stretched fingers would point, square to the pole
FINGERS = [(-.0375, .0114, .96), (-.0122, .0118, 1.04), (.0128, .0114, 1.), (.0355, .0104, .92)]   # index to little finger: place along the pole, half thickness, length


def around(phi, r, t):
    """Point of the hand at r from the axis of the pole, t along it, phi degrees round it: 0 = back of the hand, 90 = fingertips of an open hand, 180 = in front of the palm."""
    a = phi * DEG; return GRIP + [r * np.cos(a), 0, 0] + r * np.sin(a) * REACH + t * POLE_AXIS


def fist(part=None):
    """Bones of a closed fist: per finger the four joints wrapped round the grip; the thumb closes round the grip on top of the index finger."""
    out = []
    for t, r, l in FINGERS:
        phi = 12.; j = [around(phi, .0310, t)]
        for span, rad in ((86, .0300), (57, .0290), (47, .0275)): phi += span * l ** .8; j.append(around(phi, rad, t * (1 - .03 * len(j))))
        out.append((j, r))
    return out, [np.array([-.012, -.024, -.030]), around(264, .0335, -.0525), around(207, .0315, -.0600), around(150, .0375, -.0520)]


def glove(h=.0015):
    """Racing glove closed on the grip: padded back, knuckle guard, leather fingers with their seams, velcro cuff, strap of the pole round the wrist."""
    p = Part((-.105, -.150, -.090), (.055, .060, .075), h); x, y, z = np.broadcast_arrays(*p.f.local()); q = (x, y, z); fine = Part.at is not None; hand, thumb = fist()
    u, v, t = x - GRIP[0], (y - GRIP[1]) * REACH[1] + (z - GRIP[2]) * REACH[2], (y - GRIP[1]) * POLE_AXIS[1] + (z - GRIP[2]) * POLE_AXIS[2]; grip = np.sqrt(u * u + v * v)
    crease = folds(x, y, z, .016, 21) * .00020 + folds(x, y, z, .007, 22) * .00014 if fine else 0.
    # the back and the ball of the hand
    d = capsule(q, (.001, -.012, -.014), (.000, -.045, -.018), .0170, .0165); d = smin(d, capsule(q, (.001, -.012, .014), (.000, -.040, .016), .0165, .0160), .012)
    for (j, r), a in zip(hand, (-.016, -.005, .006, .016)): d = smin(d, capsule(q, (.004, -.018, a), j[0] + [-.0005, 0, 0], .0125, .0142), .009)
    d = smin(d, capsule(q, (-.010, -.018, .020), (-.014, -.046, .030), .0150, .0145), .010); ball = capsule(q, thumb[0], thumb[1], .0185, .0150); d = smin(d, ball, .012); d = smin(d, capsule(q, around(324, .0290, -.030), around(318, .0290, .034), .0125, .0130), .012)
    d = smax(d, .0154 - grip, .002); palm = d
    # cuff that slides into the sleeve
    e = np.sqrt((x / .036) ** 2 + ((z + .002) / .041) ** 2); c = (e - 1) * .036 + .11 * np.maximum(y - .014, 0); d = smin(d, smax(c, np.maximum(y - .050, -.020 - y), .006), .016); palm = d; p.add(d + crease, MAIN)
    # fingers: three bones each, bent leather over the joints
    for i, (j, r) in enumerate(hand):
        f = capsule(q, j[0], j[1], r + .0012, r); f = smin(f, capsule(q, j[1], j[2], r, r * .97), .003); f = smin(f, capsule(q, j[2], j[3], r * .97, r * .90), .003); f = smax(f, .0154 - grip, .001)
        if fine:
            f = f + crease; phi = np.degrees(np.arctan2(v, u)); out = grip > .027
            for a, w in ((98, 5.), (104, 5.), (92, 5.), (158, 5.), (153, 5.)): f = np.where(out, f + .0007 * np.exp(-((phi - a) * DEG * .040 / .0010) ** 2), f)     # folds over the joints
            for k in (-1, 1): f = f + .0008 * np.exp(-((t - FINGERS[i][0] - k * r * .74) / .0007) ** 2) * out                      # seams along the sides
        p.add(f, MAIN, .0022 if i else .003)
    pad = np.maximum(np.maximum(np.abs(np.degrees(np.arctan2(v, u)) - 56) - 24, 0) * DEG * .034, 0)
    for i, (j, r) in enumerate(hand): g = np.maximum(smax(capsule(q, j[0], j[1], r + .0026), np.abs(t - FINGERS[i][0]) - r * .62, .003), pad - .0002); p.add(np.maximum(g, .030 - grip), MAIN, .0012)
    f = capsule(q, thumb[1], thumb[2], .0138, .0125); f = smin(f, capsule(q, thumb[2], thumb[3], .0125, .0112), .003); f = smin(f, smax(ball, x + .012, .010), .008)
    if fine:
        m = np.array(thumb[2]); a = norm(thumb[3] - thumb[1]); s = (x - m[0]) * a[0] + (y - m[1]) * a[1] + (z - m[2]) * a[2]; f = f + crease
        for k in (-.004, .0, .004): f = f + .0006 * np.exp(-((s - k) / .0009) ** 2)
    p.add(smax(f, .0154 - grip, .001), MAIN, .0016)
    # knuckle guard with a groove between two fingers, padded panel behind it
    k = np.maximum(smax(palm - .0040, box((u - .03, v - .014, t + .001), (.05, .0135, .0445), .007), .003), .024 - u); p.add(k, SECOND, .0015)
    if fine:
        for a in (-.0250, .0003, .0245): p.cut(np.maximum(np.abs(t - a) - .0011, -(palm - .0008)) + np.where(u > .012, 0, 1), .0008)
    b = np.maximum(smax(palm - .0026, box((u - .03, v + .015, t - .002), (.05, .0095, .030), .006), .002), .024 - u); p.add(b, SECOND, .002)
    # velcro strap of the cuff
    p.add(smax(smax(c - .0032, np.abs(y - .012) - .0125, .002), -(c - .0005), .001), SOFT, .001); p.add(smax(smax(c - .0054, np.abs(y - .012) - .0105, .002), np.maximum(np.abs(z) - .022, -x), .002), DARK, .0006)
    # strap of the pole: from between thumb and index over the back of the hand, round the wrist, under the ball of the hand
    n = norm(np.array([0, -.861, .508])); s = (y + .067) * n[1] + (z + .055) * n[2] - .10 * x * (x > 0); w = smax(palm - .0026, np.abs(s) - .0088, .0008); w = np.maximum(w, -(palm + .003)); p.add(np.maximum(w, .020 - grip), SOFT, .0004)
    if fine: p.cut(np.maximum(np.abs(np.abs(s) - .0068) - .0004, -(palm - .0020)) + np.where(np.abs(s) < .0088, 0, 1), .0004)
    p.paint((x < -.014) & (y < -.012) & (p.zone == MAIN) & (grip < .030) & (np.abs(t) < .055), DARK)
    return p.done()


# ---- backpack, in the chest frame of the A-pose axes (absolute A-pose coordinates) ------------------------------------------
PACK_O = np.array([0, 1.185, .166]); PACK_TILT = .105   # origin on the back panel, leaning with the back


def folds(x, y, z, size, seed, n=7):
    r = np.random.default_rng(seed); o = 0
    for _ in range(n): k = norm(r.normal(0, 1, 3) * [1, 1.6, .6]) * r.uniform(.7, 1.5) * 2 * np.pi / size; o = o + np.sin(k[0] * x + k[1] * y + k[2] * z + r.uniform(0, 6.28))
    return (o / n ** .5).astype(np.float32)


def backpack(h=.0022):
    """22 litre freeride pack: body, front pocket, lid seam, compression straps, haul loop, axe loops."""
    p = Part((-.175, .90, .10), (.175, 1.44, .36), h); R = rx(PACK_TILT); x, y, b = p.f.local(R, PACK_O); a = np.abs(x); t = np.clip((y + .22) / .43, 0, 1); x_, y_, b_ = np.broadcast_arrays(x, y, b); w = .138 - .018 * t ** 2; dep = .064 - .020 * t; f = folds(x_, y_, b_, .16, 3) * .0030 + folds(x_, y_, b_, .06, 4) * .0011
    if Part.at is not None: f = f + folds(x_, y_, b_, .021, 5) * .00028
    d = box((x / (w / .138), y, (b - dep + .004) / (dep / .064)), (.138, .212, .064), .046) * .92 + f; p.add(d, MAIN)
    pocket = box((x, y + .055, b - 2 * dep - .006), (.104, .118, .024), .022) + f * .8; p.add(pocket, SECOND, .016)
    body_ = p.d.copy(); arc = np.abs(np.sqrt((x / 1.25) ** 2 + (y - .02) ** 2) - .150); z = np.where((y > .02), arc, np.maximum(arc, .02 - y)); p.cut(np.maximum(z - .0014, -(body_ + .0016)), .0010); p.add(np.maximum(np.maximum(z - .0048, .0025 - z), body_ - .0012), DARK, .0006)       # lid zip
    zp = np.maximum(np.abs(y - .030) - .0035, a - .078); p.add(np.maximum(np.maximum(zp, pocket - .0010), .06 - b), DARK, .0006)
    for y0, s in ((.095, .02), (-.115, -.02)):
        yy = y - y0 - s * (b - .06) * 2; strap = np.maximum(smax(np.abs(yy) - .0095, body_ - .0026, .0008), .055 - a); p.add(strap, SOFT, .0005); p.add(np.maximum(np.maximum(np.abs(yy) - .0135, np.abs(a - .098) - .016), np.maximum(body_ - .0065, .05 - b)), DARK, .0012)
    for sx in (-1, 1): p.add(np.maximum(np.maximum(np.abs(x - sx * .052) - .0055, np.abs(y + .172) - .018), body_ - .0035), SOFT, .0005)
    loop = np.sqrt((np.sqrt((x / 1.3) ** 2 + (y - .205) ** 2) - .024) ** 2 + (b - .030) ** 2) - .0052; p.add(loop, SOFT, .002)
    return p.done()


def pack_straps(put, jv, jt, jn, locate):
    """Shoulder straps, sternum strap and hip belt laid on the jacket. put: A-pose chest coordinates -> stance."""
    out = []
    def lay(pts, width, thick, lift, n, ends=0):
        pts = np.asarray(pts, float); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; from scipy.interpolate import CubicSpline
        q = CubicSpline(s, pts)(np.linspace(0, s[-1], n + 1)); w = put(q); m = np.zeros_like(w)
        for _ in range(4): _, _, c, nn, d = locate(w, jv, jt, .12, jn); m = nn; w = c + nn * lift; w[1:-1] = w[1:-1] * .5 + (w[:-2] + w[2:]) * .25
        _, _, c, nn, d = locate(w, jv, jt, .12, jn); dd = np.maximum(lift - d, 0); w = w + nn * dd[:, None]; m = nn.copy(); m[1:-1] = m[1:-1] * .5 + (m[:-2] + m[2:]) * .25; out.append(ribbon(w, m, width, thick, n))
    for k in (-1, 1):
        lay([[k * .062, 1.395, .165], [k * .075, 1.47, .115], [k * .092, 1.515, .04], [k * .105, 1.50, -.04], [k * .112, 1.44, -.115], [k * .118, 1.36, -.155]], .058, .011, .008, 11); lay([[k * .118, 1.37, -.155], [k * .130, 1.28, -.15], [k * .160, 1.18, -.10], [k * .185, 1.10, .0], [k * .150, 1.03, .12]], .022, .0025, .004, 9)
        lay([[k * .112, 1.015, .185], [k * .165, 1.03, .09], [k * .17, 1.02, -.05], [k * .10, 1.01, -.125], [k * .02, 1.00, -.15]], .034, .0045, .005, 10)
    lay([[-.115, 1.33, -.155], [0, 1.325, -.165], [.115, 1.33, -.155]], .018, .0025, .006, 6); return out
