"""Skis (one body per discipline), bindings and poles. Ski frame: origin on the base under the boot centre, tip towards -Z.

Vertex colours carry the shader masks: R occlusion, G second colour, B 0 paint / 0.5 plastic / 1 metal.
"""
import numpy as np
import gear as g
from gear import MAIN, SECOND, DARK, METAL, SOFT, Part, box, capsule, smax, ip
from body import norm
from topo import normals, tris

STAND = .046      # height of the boot sole above the ski base
SETS = {          # length, waist mm, sidecut radius, tip and tail rise (m), length of the raised tip, twin tip, thickness mm, boot position (share of the length in front)
    'allmountain': (1.77, 82, 17, .055, .012, .20, 0, 14.5, .550), 'slalom': (1.65, 67, 13, .046, .012, .13, 0, 16, .555), 'geant': (1.93, 65, 30, .044, .010, .14, 0, 17, .560),
    'descente': (2.18, 69, 50, .040, .008, .15, 0, 18, .565), 'freeride': (1.86, 108, 22, .070, .030, .30, 0, 14.5, .545), 'freestyle': (1.75, 88, 18, .062, .056, .21, 1, 14, .515)}


def ski(name, stations=46):
    """Returns v, f, n, uv, colour. UV u: 0..0.5 top, 0.5..0.75 side walls, 0.75..1 base with its steel edges; v along the ski (0 = tip)."""
    L, waist, R, rise, tail, tipl, twin, th, bf = SETS[name]; zt, ze = -L * bf, L * (1 - bf); W = waist / 2000; taper = .10 if not twin else .115
    s = np.r_[0, .0015, .005, .011, .02, .032, np.linspace(.05, .95, stations - 11), .968, .982, .992, .998, 1]; z = zt + s * L; d0, d1 = z - zt, ze - z; ct = L * taper; ce = L * (taper if twin else .055)
    side = lambda zz: W + np.clip(np.abs(zz - .02), 0, None) ** 2 / (2 * R); wide_t, wide_e = side(zt + ct), side(ze - ce) * (1 if twin else .985); hw = side(z)
    k = np.clip(d0 / ct, 0, 1); hw = np.where(d0 < ct, wide_t * (1 - (1 - k) ** 2.45) ** .62, hw); k = np.clip(d1 / ce, 0, 1); hw = np.where(d1 < ce, wide_e * (1 - (1 - k) ** (2.45 if twin else 4.5)) ** (.62 if twin else .5), hw); hw = np.maximum(hw, .0006)
    r0, r1 = L * tipl, L * (tipl if twin else .10); y = rise * np.clip(1 - d0 / r0, 0, 1) ** 2.1 + tail * np.clip(1 - d1 / r1, 0, 1) ** 2.1; t = ip(z, [zt, zt + .16 * L, -.25, .25, ze - .16 * L, ze], np.array([4.2, 5.4, th, th, 5.6, 4.6]) / 1000)
    ring = [(-1, 0, 0), (-1, .0022, 0), (-1, .55, 0), (-.93, 1, 0), (-.5, 1.03, 0), (0, 1.05, 0), (.5, 1.03, 0), (.93, 1, 0), (1, .55, 0), (1, .0022, 0), (1, 0, 0)]
    P, N, UV, C, F = [], [], [], [], []; n = len(z)
    def strip(cols, uvx, col, flip=False):
        o = len(P) and sum(len(p) for p in P); a = np.stack([np.stack([hw * cx, y + (t * cy if cy > .01 else np.full(n, cy)) if True else 0, z], 1) for cx, cy in cols], 1); m = len(cols); P.append(a.reshape(-1, 3)); UV.append(np.stack([np.broadcast_to(uvx, (n, m)), np.broadcast_to(s[:, None], (n, m))], 2).reshape(-1, 2)); C.append(np.broadcast_to(np.array(col, float).reshape(-1, 4) if np.ndim(col) == 2 else np.tile(col, (m, 1)), (n, m, 4)).reshape(-1, 4)); i = np.arange(n * m).reshape(n, m) + o; q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], 2).reshape(-1, 4); F.append(q)
    strip([(-.955, .97), (-.93, 1), (-.45, 1.04), (.45, 1.04), (.93, 1), (.955, .97)], np.array([.004, .012, .13, .37, .488, .496]), (1, 0, 0, 1))
    strip([(1, .002), (1, .60), (.955, .97)], np.array([.52, .58, .62]), (1, 0, .5, 1)); strip([(-.955, .97), (-1, .60), (-1, .002)], np.array([.62, .58, .52]), (1, 0, .5, 1))
    strip([(1, 0), (.94, 0), (0, 0), (-.94, 0), (-1, 0)], np.array([.99, .97, .875, .78, .76]), [(1, 0, 1, 1), (1, 0, .5, 1), (1, 0, .5, 1), (1, 0, .5, 1), (1, 0, 1, 1)])
    v = np.concatenate(P); f = np.concatenate(F); nn = normals(v, f); c = np.concatenate(C); return v, tris(f), nn, np.concatenate(UV), c


def ski_lod(name='allmountain'):
    v, t, n, uv, c = ski(name, 16); return v, t, n, uv, c


def binding(h=.0014):
    """Toe piece, heel piece, plate and brake."""
    p = Part((-.075, .008, -.275), (.075, .135, .285), h); x, y, z = p.f.local(); T = .0150; a = np.abs(x)
    p.add(box((x, y - T - .0040, z + .185), (.0325, .0045, .060), .003), DARK); p.add(box((x, y - T - .0040, z - .165), (.0325, .0045, .088), .003), DARK, .001)                       # tracks
    p.add(box((x, y - .0325, z + .120), (.026, .0095, .026), .004), DARK, .002); p.add(box((x, y - .0432, z + .120), (.022, .0016, .020), .001), METAL, .0004)                               # anti-friction plate
    body = smax(box((x, y - .046, z + .212), (.029, .0265, .034), .010), (y - .066) * .9 + (-(z + .205)) * .42, .006); p.add(body, MAIN, .002)                                                   # toe housing
    p.add(box((x, y - .046, z + .243), (.012, .010, .012), .005), METAL, .001); p.cut(box((x, y - .073, z + .205), (.0065, .006, .011), .002), .001, zone=DARK)
    wing = smax(box((a - .0245, y - .060, z + .169 - .35 * a), (.0135, .0125, .0130), .005), -(np.sqrt((a - .0) ** 2 + (z + .137) ** 2) - .0325), .002); p.add(wing, SECOND, .002); p.add(capsule((a, y, z), (.031, .036, -.182), (.031, .072, -.182), .0052), METAL, .0008)
    heel = smax(box((x, y - .053, z - .190), (.0265, .0330, .040), .010), (y - .062) * .75 + (z - .195) * .62, .010); p.add(heel, MAIN, .002)                                                    # heel housing
    jaw = smax(box((x, y - .078, z - .160), (.0275, .0145, .0165), .006), -box((x, y - .058, z - .140), (.040, .0170, .0170), .004), .002); p.add(jaw, SECOND, .003)
    lever = box((x, (y - .083) * .82 + (z - .214) * .57, (z - .214) * .82 - (y - .083) * .57), (.0135, .0055, .038), .004); p.add(lever, SECOND, .002); p.cut(capsule((x, y, z), (-.02, .078, .238), (.02, .078, .238), .0035), .001)
    p.add(np.maximum(np.sqrt(x ** 2 + (y - .050) ** 2) - .0085, np.abs(z - .230) - .0035), METAL, .0006)
    for q0, q1 in (((.038, .030, .060), (.046, .034, .118)), ((.046, .034, .118), (.054, .040, .190))): p.add(capsule((a, y, z), q0, q1, .0030), METAL, .0008)   # brake, lifted
    p.add(box((a - .0545, y - .0410, z - .205), (.0045, .0085, .024), .004), DARK, .001); p.add(box((x, y - .0300, z - .062), (.036, .0050, .012), .003), DARK, .001)
    return p.done()


def tube(path, radius, seg=8, ridges=None):
    """Lathe along a path. Returns v, quads. radius per path point."""
    path = np.asarray(path, float); t = norm(np.gradient(path, axis=0)); u = norm(np.cross(t, np.where(np.abs(t[:, :1]) < .9, [[1., 0, 0]], [[0, 0, 1.]]))); w = np.cross(t, u); a = np.linspace(0, 2 * np.pi, seg + 1)[:-1]; r = np.broadcast_to(radius, len(path))[:, None, None]
    v = (path[:, None] + r * (np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * w[:, None])).reshape(-1, 3); i = np.arange(len(path) * seg).reshape(-1, seg); j = np.roll(i, -1, 1); return v, np.stack([i[:-1], i[1:], j[1:], j[:-1]], 2).reshape(-1, 4)


LENGTH = 1.2275; HEAD = .0995   # pole length, height of its top above the palm: the knob stands 3 cm out of the fist


def pole(bent=False, lod=False):
    """Origin in the middle of the fist, shaft along -Y; +X outside, -Z in front (right hand). Returns v, t, n, colour."""
    out = []; y1 = HEAD - LENGTH; ys = np.r_[-.055, np.linspace(-.12, y1 + .03, 26 if bent else 4)] if not lod else np.array([-.05, y1])
    def line(y):
        x, z = np.zeros_like(y), np.zeros_like(y)
        if bent: s = np.clip((-.10 - y) / 1.0, 0, 1); x = -.055 * np.sin(np.pi * s) ** 2 * np.sign(1) + .0 * s; z = .10 * (s - np.sin(np.pi * 2 * s) / (2 * np.pi)) ** 1.0 - .075 * np.sin(np.pi * s) ** 2
        return np.stack([x, y, z], 1)
    def add(v, f, c): n = normals(v, f); out.append((v, tris(f) if f.shape[1] == 4 else f, n, np.tile(c, (len(v), 1)) if np.ndim(c) == 1 else c))
    rad = np.interp(ys, [y1, y1 + .25, -.05], [.0045, .0062, .0084]); v, f = tube(line(ys), rad, 4 if lod else 10); c = np.tile([1, 0, 0, 1.], (len(v), 1)); c[(v[:, 1] < -.80) & (v[:, 1] > -.98), 1] = 1; add(v, f, c)
    if lod: return merge(out)
    y = np.array([.074, .064, .052, .040, .030, .021, .012, .003, -.006, -.015, -.024, -.033, -.042, -.051, -.060, -.062]); r = np.array([.0148, .0140, .0140, .0142, .0158, .0142, .0158, .0142, .0157, .0141, .0154, .0140, .0150, .0142, .0118, .0085]); lean = lambda y: np.stack([0 * y, y, -.0035 * np.sin((.07 - np.minimum(y, .07)) * 24)], 1); v, f = tube(lean(y), r, 12); add(v, f, np.array([1, 0, .5, 1.]))
    oval = lambda v: v * [1, 1, 0] + v[:, 2:] * [0, 0, 1] * (1 + .22 * np.clip((v[:, 1:2] - .072) / .014, 0, 1))      # the head: longer fore and aft, black below, a flat cap in the second colour of the pole on top; it stands 3 cm out of the fist
    for y, r, c in (([.0738, .0775, .0820, .0860, .0874], [.0148, .0152, .0168, .0181, .0181], 0), ([.0874, .0888, .0920, .0950, .0973, .0988, .0995], [.0181, .0187, .0189, .0180, .0154, .0105, .0002], 1)): v, f = tube(lean(np.array(y)), np.array(r), 16); add(oval(v), f, np.array([1, c, .5 - .5 * c, 1.]))
    tip = line(np.array([y1 + .035, y1 + .034, y1 + .012, y1])); v, f = tube(tip, [.0045, .0062, .0052, .0018], 8); add(v, f, np.array([1, 0, 1, 1.]))
    # basket: cone hub, ring, spokes
    c0 = line(np.array([y1 + .075]))[0]; R = .024 if bent else .046; seg = 20; a = np.linspace(0, 2 * np.pi, seg + 1)[:-1]; cs = np.stack([np.cos(a), 0 * a, np.sin(a)], 1); prof = [(.0055, .016), (.0088, .012), (.0100, .001), (R * .55, -.0015), (R * .86, -.003), (R, -.001), (R, .0015), (R * .84, .0005), (R * .5, .0020), (.0088, .005), (.0055, .006)]
    v = np.concatenate([c0 + cs * r_ + [0, h, 0] for r_, h in prof]); i = np.arange(len(v)).reshape(-1, seg); j = np.roll(i, -1, 1); f = np.stack([i[:-1], j[:-1], j[1:], i[1:]], 2).reshape(-1, 4); add(v, f, np.array([1, 1, 0, 1.]))
    # strap: from the head of the grip into the hollow between thumb and index; the glove carries the rest of it
    v, f = g.ribbon([[0, .066, .010], [.005, .0735, .025], [.012, .068, .0365], [.017, .053, .0385], [.018, .034, .0290]], [[0, 1, .3], [.1, .9, .6], [.3, .4, 1], [.4, -.1, 1], [.4, -.5, 1]], .0176, .0020, 9); add(v, f, np.array([.9, .5, .5, 1.]))
    return merge(out)


def merge(parts):
    o = np.cumsum([0] + [len(p[0]) for p in parts]); return np.concatenate([p[0] for p in parts]), np.concatenate([p[1] + k for p, k in zip(parts, o)]), np.concatenate([p[2] for p in parts]), np.concatenate([p[3] for p in parts])
