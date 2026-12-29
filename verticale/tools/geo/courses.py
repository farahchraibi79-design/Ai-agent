"""Race courses and snowpark lines laid on the groomed runs.

A gate's (x, z) is the middle of its opening; the racer turns around the inside pole, so for a right turn (turn = +1) the pole
stands left of the centre line and the opening extends further left. `apex` keeps the ideal line for the checks.
"""
import math
import numpy as np


def _round(p):
    return round(float(p[0]), 1), round(float(p[1]), 1)


def speed_profile(line, h, start, end, v0, vmax, turn_loss):
    """Point-mass speeds along the run: gravity, glide friction, air drag, energy lost in turns."""
    v, t, out = v0, 0.0, []
    ds = 1.0
    for s in np.arange(start, end, ds):
        g = (np.interp(s, line.s, h) - np.interp(s + ds, line.s, h)) / ds
        th = math.atan(g)
        a = 9.81 * (math.sin(th) - .035 * math.cos(th)) - .0023 * v * v - turn_loss * v
        v = max(3.0, min(vmax, math.sqrt(max(9.0, v * v + 2 * a * ds))))
        t += ds / v
        out.append((s, v, t))
    return np.array(out)


def _gate(line, s, off, turn, width, color, skew=0.0):
    """off: lateral position of the turning pole (+ right)."""
    hd = line.heading(s) + skew
    a = math.radians(hd)
    r = np.array([math.cos(a), math.sin(a)])
    pole = line.at(s, off)
    c = pole - r * (turn * width / 2)
    x, z = _round(c)
    return dict(x=x, z=z, heading=round(hd % 360, 1), width=width, color=color, turn=turn), pole - r * turn * .9


def _technical(p, spec, kind, rng):
    line, s = p.line, spec["start"]
    total = line.L
    lo, hi, off, width, most = dict(sl=(9.2, 12.4, 1.65, 5.0, 60), gs=(22.6, 26.6, 2.9, 6.5, 50))[kind]
    finish_gap = dict(sl=24, gs=42)[kind]
    s += dict(sl=14, gs=26)[kind]
    gates, apex, turn, i = [], [], 1 if line.k[int(s / 4)] >= 0 else -1, 0
    combos = {}
    if kind == "sl":                                                   # hairpins (2 vertical gates), one flush of 3, delays
        combos = {9: "hairpin", 17: "delay", 24: "flush", 33: "hairpin", 40: "delay", 47: "hairpin"}
    else:
        combos = {11: "delay", 27: "delay"}
    drift = 0.0
    while s < total - finish_gap - 8 and len(gates) < most:
        k = min(int(s / 4), len(p.h) - 2)
        grade = (p.h[max(k - 3, 0)] - p.h[min(k + 3, len(p.h) - 1)]) / (line.s[min(k + 3, len(p.h) - 1)] - line.s[max(k - 3, 0)])
        c = combos.get(i)
        amp = off * (1.12 - .5 * (grade - .3)) * rng.uniform(.9, 1.12)
        drift += (rng.uniform(-3, 3) - drift) * .22
        if c in ("hairpin", "flush"):
            for m in range(2 if c == "hairpin" else 3):
                g, a = _gate(line, s, drift - turn * 1.0, turn, 5.0, "rouge" if len(gates) % 2 == 0 else "bleu", skew=-turn * 24)
                gates.append(g); apex.append(a); turn = -turn; s += 6.6
            s += 4.6
        elif c == "delay":                                             # long gate: wider sweep, more room afterwards
            g, a = _gate(line, s, drift - turn * amp * 1.25, turn, width, "rouge" if len(gates) % 2 == 0 else "bleu")
            gates.append(g); apex.append(a); turn = -turn; s += hi * 1.12
        else:
            g, a = _gate(line, s, drift - turn * amp, turn, width, "rouge" if len(gates) % 2 == 0 else "bleu")
            gates.append(g); apex.append(a); turn = -turn
            s += lo + (hi - lo) * np.clip(.35 + 1.1 * (grade - .25) + rng.uniform(-.25, .25), 0, 1)
        i += 1
    return gates, apex, min(s + finish_gap - lo, total - 5)


def _hug(line, start, end, marks, landing, most=6.0, closest=44.0):
    """Adds gates where the straight line from gate to gate would leave the piste axis by more than `most` metres."""
    marks = sorted(marks)
    while True:
        at = [start] + [m[0] for m in marks] + [end]
        new = []
        for a, b in zip(at[:-1], at[1:]):
            if b - a < 2 * closest:
                continue
            q = np.arange(a + closest, b - closest + 1, 4.0)
            p0, p1 = line.at(a), line.at(b)
            u = (p1 - p0) / max(np.hypot(*(p1 - p0)), 1e-6)
            d = [abs((line.at(s) - p0)[0] * u[1] - (line.at(s) - p0)[1] * u[0]) if not any(-24 < s - j < 70 for j in landing) else 0 for s in q]
            k = int(np.argmax(d))
            if d[k] > most:
                i = min(int(q[k] / 4), len(line.k) - 1)
                new.append((float(q[k]), float(np.sign(line.k[max(i - 5, 0):i + 6].mean())), 3.0))
        if not new:
            return marks
        marks = sorted(marks + new)


def _downhill(p, spec):
    """Gates where a course setter puts them: at the exit of every bend, before each jump, and to break long straights."""
    line, start, end = p.line, spec["start"], p.line.L - 22
    marks, k = [], np.abs(line.k)
    for i in range(6, len(k) - 6):
        s = line.s[i]
        if start + 45 < s < end - 70 and k[i] == k[i - 6:i + 7].max() and k[i] > 1 / 260:
            marks.append((s + 6, float(np.sign(line.k[i])), 3.0 + min(k[i] * 60, 1)))
    for q in p.kickers:
        if start + 60 < q["s"] < end - 100:
            marks.append((q["s"] - 24, 0.0, 9.0))
    landing = [q["s"] for q in p.kickers if start + 60 < q["s"] < end - 100]
    marks = [m for m in marks if m[2] == 9.0 or not any(-20 < m[0] - q < 105 for q in landing)]          # nothing to aim at while flying
    marks.sort(key=lambda m: -m[2])
    chosen = []
    for m in marks:
        if all(abs(m[0] - c[0]) >= 82 for c in chosen):
            chosen.append(m)
    chosen.sort()
    full, last = [], start
    for m in chosen + [(end + 60, 0, 0)]:                               # fill gaps longer than 190 m with offset speed gates
        while m[0] - last > 190:
            n = math.ceil((m[0] - last) / 165)
            last = last + (m[0] - last) / n
            for q in landing:
                if -10 < last - q < 105:
                    last = q + 105
            if last < min(end - 45, m[0] - 60):
                full.append((last, 0.0, 1.0))
        if m[0] < end:
            full.append(m)
            last = m[0]
    full = _hug(line, start, end, full, landing)
    gates, apex, side = [], [], 1
    for s, t, w in full:
        i = min(int(s / 4), len(line.k) - 1)
        bend = t != 0
        if not bend:
            ahead = line.k[i:i + 16].mean()
            t = float(np.sign(ahead)) if abs(ahead) > 1 / 500 else side
        side = -t
        half = min(np.interp(s, line.s, p.wl), np.interp(s, line.s, p.wr))
        width = round(float(np.clip(half * .8, 8, 11)), 1)
        room = max(half - width / 2 - 2.5, 0)
        # Middle of the opening: a little inside in a bend, on the axis before a jump, to the side to break a straight.
        mid = t * min(1.5, room) if bend else 0 if w == 9.0 else -t * min(4.5, room)
        g, a = _gate(line, s, mid + t * width / 2, int(t), width, "rouge")
        gates.append(g); apex.append(a)
    return gates, apex, end


def build_courses(site, pistes, H, x0, z0, res):
    out, checks = [], []
    for c in site["courses"]:
        p = next(q for q in pistes if q.id == c["piste"])
        if "at" in c:                                                  # start given as a place rather than a distance
            c = dict(c, start=float(p.line.s[np.argmin(((p.line.P - c["at"]) ** 2).sum(1))]))
        kind, line, rng = c["discipline"], p.line, np.random.default_rng(sum(map(ord, c["id"] + c["piste"])))
        if kind in ("sl", "gs"):
            gates, apex, end = _technical(p, c, kind, rng)
        elif kind == "dh":
            gates, apex, end = _downhill(p, c)
        else:
            gates, apex, end = [], [], line.L - 24
        v0, vmax, loss = dict(sl=(4, 13.5, .10), gs=(5, 21, .055), dh=(5, 37, .012), park=(4, 18, .06))[kind]
        sp = speed_profile(line, p.h, c["start"], end, v0, vmax, loss)
        T = sp[-1, 2] * dict(sl=1.10, gs=1.06, dh=1.03, park=1.25)[kind]
        x, z = _round(line.at(c["start"]))
        fx, fz = _round(line.at(end))
        out.append(dict(id=c["id"], name=c["name"], discipline=kind, piste=p.id, start=[x, z, round(line.heading(c["start"]) % 360, 1)], finish=[fx, fz, round(line.heading(end) % 360, 1)],
                        gates=gates, medals=dict(gold=round(T, 1), silver=round(T * 1.09, 1), bronze=round(T * 1.22, 1))))
        # Checks: gates inside the groomed run, spacing, and the radius a racer needs at the apex versus the speed there.
        if gates:
            A = np.array(apex)
            pts = np.concatenate([[line.at(c["start"])], A, [line.at(end)]])
            gap = np.hypot(*np.diff(A, axis=0).T)
            rad = []
            for i in range(1, len(pts) - 1):
                a, b, d = pts[i - 1], pts[i], pts[i + 1]
                ang = abs(math.remainder(math.atan2(*(d - b)[::-1]) - math.atan2(*(b - a)[::-1]), 2 * math.pi))
                rad.append(min(np.hypot(*(b - a)), np.hypot(*(d - b))) / 2 / max(math.tan(ang / 2), 1e-3))
            s = np.array([line.s[np.argmin(((line.P - q) ** 2).sum(1))] for q in A])
            v = np.interp(s, sp[:, 0], sp[:, 1])
            lat = v ** 2 / np.array(rad) / 9.81
            half = np.array([[g["x"], g["z"]] for g in gates])
            edge = [min(np.interp(q, line.s, p.wl), np.interp(q, line.s, p.wr)) - abs(np.dot(np.array([g["x"], g["z"]]) - line.at(q), line.at(q, 1) - line.at(q))) - g["width"] / 2 for g, q in zip(gates, s)]
            drop = np.interp(c["start"], line.s, p.h) - np.interp(end, line.s, p.h)
            checks.append(f"{c['id']:<6} {len(gates)} gates, spacing {gap.min():.1f}-{gap.max():.1f} m, drop {drop:.0f} m over {end - c['start']:.0f} m, est. speed mean {(end - c['start']) / sp[-1, 2] * 3.6:.0f} max {sp[:, 1].max() * 3.6:.0f} km/h, "
                          f"side load p50/p95/max {np.percentile(lat, 50):.1f}/{np.percentile(lat, 95):.1f}/{lat.max():.1f} g, outer pole to piste edge min {min(edge):.1f} m, gold {out[-1]['medals']['gold']} s")
    return out, checks


def flight(h_of_s, s0, v, lip, height):
    """Ballistic flight above a longitudinal profile: (distance, air time, equivalent fall height)."""
    th = math.atan(lip)
    x, y, vx, vy, t = s0, h_of_s(s0) + height, v * math.cos(th), v * math.sin(th), 0.0
    while t < 6:
        t += .01
        x += vx * .01
        vy -= 9.81 * .01
        y += vy * .01
        if y <= h_of_s(x) and t > .06:
            g = (h_of_s(x + 1) - h_of_s(x - 1)) / 2
            vn = -(vy - vx * g) / math.hypot(1, g)
            return x - s0, t, vn * vn / 19.62
    return x - s0, t, 99.0


def check_jumps(p):
    """Air for a range of take-off speeds at every kicker of a run."""
    rows, f = [], lambda s: float(np.interp(s, p.line.s, p.h))
    for k in p.kickers:
        lip = (f(k["s"]) - f(k["s"] - 6)) / 6 + 2 * k["height"] / k["length"]
        sp = (12, 14, 16, 18, 20) if k["kind"] == "table" else (22, 26, 30, 34)
        rows.append(f"    {p.id} kicker {k['s']:.0f} m h {k['height']} lip {math.degrees(math.atan(lip)):+.0f} deg: " + ", ".join("%d m/s: %.0f m %.1f s efh %.1f" % (v, *flight(f, k["s"], v, lip, k["height"])) for v in sp))
    return rows


def polyline(p, every=3):
    """[[x, z, width]] of the groomed surface (its middle, not the design axis)."""
    idx = sorted(set(range(0, len(p.line.P), every)) | {len(p.line.P) - 1})
    c = p.line.P + p.line.R * ((p.wr - p.wl) / 2)[:, None]
    return [[round(float(c[i, 0]), 1), round(float(c[i, 1]), 1), round(float(p.wl[i] + p.wr[i]), 1)] for i in idx]
