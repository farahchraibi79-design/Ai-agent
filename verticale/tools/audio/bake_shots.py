"""One-shot sounds, packed into a single sprite (shots.mp3). A click in front of the sprite lets the player measure the codec delay.
Usage: python tools/audio/bake_shots.py"""
import json
import numpy as np
from dsp import *
from bake_loops import shout, crowd

S = {}          # name -> (signal, linear peak)
PI2 = 2 * np.pi


def put(name, x, peak_db=-3.0, drive=1.0):
    x = np.asarray(x, float); x = x - np.linspace(x[:32].mean(), 0, len(x)); p = db(peak_db); x = x / np.abs(x).max() * drive; S[name] = fade(p * np.tanh(x) / np.tanh(drive), 0.0008, 0.03)


def tvec(dur): return np.arange(samples(dur)) / SR


def crunch(dur, r, rate, bands, a, d):
    n = samples(dur); x = granular(n, r, rate, bands, 1.0); return x / rms(x) * env(tvec(dur), a, d)


def pole(seed):
    r = rng(seed); y = np.zeros(samples(0.26)); k = r.uniform(0.9, 1.12)
    at(y, burst(0.10, r, 1300 * k, 6500, 0.0008, 0.011), 0, 1.0); at(y, crunch(0.2, r, 1900, ((1500, 1.5, 1), (2600, 1.6, 0.8), (4200, 1.6, 0.4)), 0.004, 0.034), 0.004, 0.55)
    at(y, modes(0.16, ((165 * k, 0.018, 1.0), (330 * k, 0.012, 0.5)), r), 0, 0.9); at(y, modes(0.25, ((1840 * k, 0.03, 0.10), (3260 * k, 0.045, 0.09), (5120 * k, 0.02, 0.05)), r), 0.001, 1.0); return y


def ski_slap(r, k=1.0): return modes(0.4, ((142 * k, 0.05, 1), (268 * k, 0.045, 0.8), (447 * k, 0.035, 0.6), (790 * k, 0.02, 0.4), (1330 * k, 0.012, 0.2)), r)


def land(seed, hard=1.0):
    r = rng(seed); y = np.zeros(samples(0.95)); k = r.uniform(0.92, 1.08); t = tvec(0.5); f0 = 62 * k * (1 + 0.9 * np.exp(-t / 0.022))
    at(y, np.sin(PI2 * np.cumsum(f0) / SR) * env(t, 0.002, 0.075), 0, 1.25); at(y, burst(0.4, r, 90, 700, 0.002, 0.05), 0, 0.6)
    for dt, g in ((0.0, 1.0), (0.017 * k, 0.75)): at(y, ski_slap(r, k), dt, 0.42 * g * hard); at(y, burst(0.2, r, 700, 4500, 0.001, 0.02), dt, 0.35 * g * hard)
    at(y, crunch(0.9, r, 5000, ((900, 0.9, 1), (1900, 1, 0.8), (3300, 1.1, 0.5)), 0.01, 0.17), 0.012, 0.36); return y


def land_powder(seed):
    r = rng(seed); y = np.zeros(samples(1.3)); t = tvec(0.7); f0 = 50 * (1 + 0.7 * np.exp(-t / 0.04)); at(y, np.sin(PI2 * np.cumsum(f0) / SR) * env(t, 0.01, 0.12), 0, 1.1)
    at(y, burst(1.1, r, 70, 520, 0.02, 0.16, 1), 0, 0.8); at(y, burst(1.25, r, 400, 2400, 0.05, 0.30, 1, -3), 0.02, 0.30); return y


def pop(seed):
    r = rng(seed); y = np.zeros(samples(0.5)); t = tvec(0.3); f0 = 95 + 160 * np.clip(t / 0.06, 0, 1); at(y, np.sin(PI2 * np.cumsum(f0) / SR) * env(t, 0.004, 0.04), 0.0, 0.7)
    at(y, crunch(0.3, r, 6000, ((1200, 0.9, 1), (2600, 1, 0.7)), 0.003, 0.04), 0, 0.5); at(y, ski_slap(r, 1.35), 0.012, 0.35); at(y, burst(0.4, r, 300, 1800, 0.05, 0.09, 1, -3), 0.03, 0.25); return y


def tumble(seed, n_hits=9, dur=2.7):
    """Body, skis and snow: a chain of impacts that slows down, then a long slide."""
    r = rng(seed); y = np.zeros(samples(dur)); t0 = 0.0
    for i in range(n_hits):
        g = (1 - 0.72 * i / n_hits) * r.uniform(0.6, 1.0); t = tvec(0.4); f0 = r.uniform(48, 88) * (1 + 0.8 * np.exp(-t / 0.02)); at(y, np.sin(PI2 * np.cumsum(f0) / SR) * env(t, 0.003, 0.06), t0, 1.1 * g)
        at(y, burst(0.4, r, 120, 900, 0.003, 0.055), t0, 0.6 * g)
        if r.random() < 0.75: at(y, ski_slap(r, r.uniform(0.8, 1.5)), t0 + r.uniform(0, 0.05), 0.55 * g)
        if r.random() < 0.4: at(y, modes(0.3, ((1210 * r.uniform(0.9, 1.1), 0.03, 1), (2750, 0.03, 0.6), (4100, 0.02, 0.4)), r), t0 + 0.03, 0.10 * g)
        at(y, crunch(0.55, r, 6000, ((700, 0.8, 1), (1500, 0.9, 0.9), (2900, 1, 0.5)), 0.02, 0.13), t0, 0.5 * g); t0 += r.uniform(0.09, 0.2) * (1 + 0.12 * i)
    x = burst(dur, r, 350, 3800, 0.12, 0.75, 1, -2) * np.maximum(slow(samples(dur), r, 14, 0.4), 0.1); at(y, x, 0.05, 0.42); return y


def tree_hit(seed):
    r = rng(seed); y = np.zeros(samples(1.4)); at(y, modes(0.5, ((78, 0.07, 1.2), (156, 0.06, 1), (241, 0.05, 0.9), (388, 0.035, 0.6), (655, 0.02, 0.35)), r), 0, 1); at(y, burst(0.2, r, 500, 5000, 0.0008, 0.012), 0, 0.7)
    at(y, burst(1.3, r, 500, 4200, 0.25, 0.3, 1, -3) * np.maximum(slow(samples(1.3), r, 9, 0.5), 0), 0.08, 0.3); return y


def gate(seed):
    """Hinged slalom pole knocked down: smack on the shin guard, hollow plastic tube, spring hinge rattling."""
    r = rng(seed); k = r.uniform(0.9, 1.1); y = np.zeros(samples(0.9)); at(y, burst(0.12, r, 900, 7500, 0.0005, 0.007), 0, 1.0)
    tube = ((236, 0.05, 0.8), (405, 0.05, 1.0), (655, 0.04, 0.8), (1075, 0.03, 0.55), (1690, 0.018, 0.3)); at(y, modes(0.4, [(f * k, d, g) for f, d, g in tube], r), 0, 0.85)
    for i in range(5): at(y, modes(0.2, [(f * k * r.uniform(0.97, 1.03), d * 0.5, g) for f, d, g in tube], r), 0.075 + 0.082 * i + r.uniform(-0.008, 0.008), 0.30 * 0.62 ** i); at(y, burst(0.05, r, 1500, 6000, 0.0008, 0.006), 0.075 + 0.082 * i, 0.22 * 0.6 ** i)
    at(y, burst(0.5, r, 500, 2500, 0.03, 0.08, 1, -3), 0.0, 0.14); return y


def cowbell(seed, f0, dur=1.1):
    """Sheet-metal bell: inharmonic partials, clapper bouncing."""
    r = rng(seed); y = np.zeros(samples(dur)); P = [(1, 1.0, 0.24), (1.51, 0.85, 0.20), (2.13, 0.55, 0.13), (2.72, 0.5, 0.11), (3.58, 0.42, 0.08), (4.36, 0.3, 0.06), (5.9, 0.22, 0.04), (7.7, 0.12, 0.03)]
    for t0, g in ((0, 1.0), (r.uniform(0.10, 0.16), 0.55), (r.uniform(0.27, 0.36), 0.75)):
        at(y, modes(dur, [(f0 * p * r.uniform(0.996, 1.004), d * r.uniform(0.85, 1.2), a * r.uniform(0.7, 1.2)) for p, a, d in P], r, 0.0003), t0, g); at(y, burst(0.03, r, 2500, 9000, 0.0004, 0.004), t0, 0.35 * g)
    return y


ECHO = lambda r: reverb_ir(2.2, r, 1.7, 0.5, 0.03, stereo=False, early=((0.31, 0.22), (0.52, 0.16), (0.88, 0.10), (1.27, 0.06)))


def horn(r):
    t = tvec(1.0); y = np.zeros(samples(3.0))
    for f0, g in ((311, 1.0), (392, 0.9), (466, 0.55)):
        ph = PI2 * np.cumsum(f0 * (1 - 0.05 * np.exp(-t / 0.03)) * (1 + 0.002 * np.sin(PI2 * 27 * t))) / SR; at(y, sum(np.sin(k * ph + k) / k ** 0.75 * np.exp(-((k * f0 - 1300) / 2600) ** 2) for k in range(1, 15)) * np.clip(t / 0.025, 0, 1) * np.clip((1.0 - t) / 0.06, 0, 1), 0, g)
    y = np.tanh(1.3 * y / np.abs(y).max()); w = convolve(y, ECHO(r))[:len(y), 0]; return y / rms(y) + 0.55 * w / rms(w)


def beep(f0, dur, r):
    """Start clock heard through its small loudspeaker, with the valley answering."""
    t = tvec(dur); x = (np.sin(PI2 * f0 * t) + 0.28 * np.sin(PI2 * 3 * f0 * t) * np.exp(-t / 0.2) + 0.10 * np.sin(PI2 * 5 * f0 * t)) * np.clip(t / 0.003, 0, 1) * np.clip((dur - t) / 0.012, 0, 1); y = np.zeros(samples(dur + 1.0)); at(y, x, 0)
    w = convolve(y, ECHO(r))[:len(y), 0]; return y / np.abs(y).max() + 0.16 * w / np.abs(w).max()


def tone(f0, dur, a=0.004, d=0.18, h=((1, 1.0), (2, 0.28), (3, 0.10), (4.02, 0.05))):
    t = tvec(dur); return sum(g * np.sin(PI2 * f0 * k * t) * np.exp(-t * (k - 1) * 3) for k, g in h) * env(t, a, d) * np.clip((dur - t) / (0.2 * dur), 0, 1)


def glass(f0, dur, d=0.9): # soft struck bar, used for rewards
    r = rng(int(f0)); return modes(dur, ((f0, d, 1.0), (f0 * 2.0, d * 0.55, 0.30), (f0 * 3.93, d * 0.22, 0.20), (f0 * 6.8, d * 0.08, 0.08), (f0 * 1.003, d, 0.5)), r, 0.0015)


def room(y, r, amount, rt=1.6): w = convolve(y, reverb_ir(rt * 1.3, r, rt, rt * 0.45, 0.012, stereo=False))[:, 0]; w = w[:len(y) + samples(rt * 0.8)]; o = np.zeros(len(w)); o[:len(y)] = y / rms(y); return o + amount * w / rms(w)


def medal(r, notes, gap, tail):
    y = np.zeros(samples(gap * len(notes) + tail))
    for i, m in enumerate(notes): f0 = 440 * 2 ** ((m - 69) / 12); at(y, glass(f0, tail, 0.8), i * gap, 0.8 + 0.2 * i / len(notes)); at(y, tone(f0 / 2, tail, 0.03, 0.7), i * gap, 0.22)
    return room(y, r, 0.55)


def breath(seed, out=True):
    """Air through the mouth: noise shaped by the vowel tract, no pitch."""
    r = rng(seed); dur = r.uniform(0.55, 0.75) if out else r.uniform(0.42, 0.55); n = samples(dur); f = freqs(n); t = tvec(dur); u = t / dur; F = ((520, 5), (1350, 7), (2600, 8), (3700, 8)) if out else ((760, 4), (1800, 6), (3000, 7), (4600, 6))
    x = noise(n, r); y = sum(cfilt(x, reson(f, f0 * r.uniform(0.94, 1.06), q, g)) for (f0, q), g in zip(F, (1, 0.8, 0.5, 0.35))) + 0.10 * cfilt(x, band(f, 400, 6000, 1)); return y * np.sin(np.pi * np.clip(u, 0, 1) ** (0.55 if out else 1.5)) ** 1.4 * np.maximum(slow(n, r, 18, 0.12), 0)


def whoosh(seed, dur=0.55, f_mid=700):
    """Something passes close by: band sweeps down while the level peaks."""
    r = rng(seed); n = samples(dur); t = tvec(dur); u = (t - dur * 0.42) / (dur * 0.17); x = noise(n, r); y = np.zeros(n)
    for f0, a in ((f_mid * 2.2, -0.35), (f_mid, 0.05), (f_mid * 0.55, 0.45)): y += cfilt(x, reson(freqs(n), f0, 1.6)) / rms(cfilt(x, reson(freqs(n), f0, 1.6))) * np.exp(-0.5 * (u - a) ** 2 / (0.8 if a < 0.4 else 1.6))
    return y


def chirp(segments, r, breathy=0.03, trem=0): # segments: [(t0, dur, f_start, f_end, gain)]
    y = np.zeros(samples(max(s[0] + s[1] for s in segments) + 0.05))
    for t0, d, a, b, g in segments:
        t = tvec(d); f = a * (b / a) ** (t / d); ph = PI2 * np.cumsum(f) / SR; x = (np.sin(ph) + 0.12 * np.sin(2 * ph)) * np.sin(np.pi * t / d) ** 0.6
        if trem: x *= 1 + 0.7 * np.sin(PI2 * trem * t)
        at(y, x + breathy * burst(d, r, a * 0.7, b * 1.4 + 500, d * 0.3, d) * np.sin(np.pi * t / d), t0, g)
    return y


def far(y, r, amount=0.8, cut=6000): x = cfilt(y, band(freqs(len(y)), 0, cut, 1)); return room(x, r, amount, 1.3)


def main():
    r = rng(5)
    for i in range(4): put(f'pole{i}', pole(100 + i), -4, 1.4)
    for i in range(3): put(f'land{i}', land(120 + i), -2, 1.8)
    for i in range(2): put(f'landp{i}', land_powder(130 + i), -3, 1.4)
    for i in range(2): put(f'pop{i}', pop(140 + i), -4, 1.3)
    put('crash0', tumble(151), -1.5, 2.0); put('crash1', tumble(152, 7, 2.3), -1.5, 2.0); put('thud', tree_hit(155), -2, 1.8)
    for i in range(4): put(f'gate{i}', gate(160 + i), -3, 1.7)
    for i, f0 in enumerate((392, 455, 540, 618, 735)): put(f'bell{i}', cowbell(170 + i, f0), -6, 1.2)
    put('horn', horn(r), -3, 1.2); put('beep', beep(880, 0.16, r), -5); put('go', beep(1318, 0.62, r), -4)
    y = np.zeros(samples(0.5)); at(y, tone(988, 0.4, 0.003, 0.10), 0, 0.8); at(y, tone(1318, 0.4, 0.003, 0.14), 0.085); put('split_good', y, -7)
    y = np.zeros(samples(0.6)); at(y, tone(523, 0.4, 0.003, 0.12), 0, 0.9); at(y, tone(392, 0.5, 0.003, 0.16), 0.11); put('split_bad', y, -7)
    y = np.zeros(samples(0.6)); at(y, tone(196, 0.5, 0.004, 0.14, ((1, 1), (2, 0.6), (3, 0.4), (5, 0.15))), 0); at(y, tone(185, 0.5, 0.004, 0.14, ((1, 1), (2, 0.6), (3, 0.4), (5, 0.15))), 0.13); put('miss', y, -6)
    put('tap', modes(0.07, ((1450, 0.007, 1), (2900, 0.004, 0.4), (620, 0.010, 0.5)), r, 0.0004), -11); put('select', room(modes(0.25, ((740, 0.05, 1), (1480, 0.03, 0.35), (2960, 0.012, 0.15)), r, 0.0008), r, 0.12, 0.4), -9); put('back', modes(0.2, ((490, 0.045, 1), (980, 0.025, 0.3)), r, 0.001), -10)
    put('open', whoosh(200, 0.42, 1100), -14); put('close', whoosh(201, 0.34, 700), -15); y = np.zeros(samples(0.22)); at(y, burst(0.03, r, 1500, 8000, 0.0005, 0.004), 0); at(y, burst(0.05, r, 900, 5000, 0.0005, 0.007), 0.055, 0.8); at(y, modes(0.12, ((410, 0.01, 1), (1900, 0.006, 0.5)), r), 0.055, 0.7); put('shutter', y, -8)
    put('bronze', medal(r, (62, 69, 74), 0.13, 1.5), -5); put('silver', medal(r, (62, 69, 74, 78), 0.12, 1.7), -5); put('gold', medal(r, (62, 69, 74, 78, 81, 86), 0.11, 2.1), -4); put('unlock', medal(r, (74, 81, 86), 0.075, 1.2), -7); put('trick', medal(r, (81, 86), 0.055, 0.6), -9); put('combo', room(glass(880, 0.5, 0.25), r, 0.3, 0.6), -11)
    for i in range(3): put(f'out{i}', breath(210 + i, True), -6); put(f'in{i}', breath(220 + i, False), -8)
    for i, f0 in enumerate((650, 520, 900)): put(f'whoosh{i}', whoosh(230 + i, (0.5, 0.65, 0.4)[i], f0), -5)
    put('crack', (lambda y: (at(y, modes(1.6, ((38, 0.5, 1.2), (57, 0.35, 1), (91, 0.18, 0.7)), r, 0.004), 0.02), at(y, burst(0.25, r, 300, 5000, 0.001, 0.02), 0, 1.0), at(y, burst(2.4, r, 40, 500, 0.12, 0.6, 1, -3), 0.03, 0.9), at(y, crunch(1.4, r, 500, ((500, 2, 1), (1100, 2, 0.7), (2300, 2, 0.4)), 0.05, 0.3), 0.05, 0.5), y)[-1])(np.zeros(samples(2.6))), -2, 1.8)
    # Alpine birds, far and rare: crested tit, chough, nutcracker, and a tawny owl for the night.
    put('bird0', far(chirp([(0, 0.05, 7200, 6600, 0.8), (0.07, 0.05, 7300, 6700, 0.9), (0.16, 0.34, 4300, 3900, 0.8)], r, 0.05, 26), r), -8); put('bird1', far(chirp([(0, 0.16, 2500, 3500, 0.6), (0.17, 0.2, 3500, 2700, 1.0)], r, 0.12, 60), r, 1.0, 5000), -8)
    put('bird2', far(chirp([(0.0, 0.11, 5200, 4400, 1), (0.16, 0.11, 5250, 4400, 1), (0.32, 0.11, 5200, 4350, 0.9), (0.48, 0.11, 5150, 4300, 0.8), (0.64, 0.12, 5100, 4300, 0.6)], r, 0.02), r), -9)
    put('bird3', far(chirp([(i * 0.13, 0.10, 1700, 1500, 1) for i in range(5)], r, 0.9, 95), r, 1.0, 3800), -9); put('owl', far(chirp([(0, 0.75, 780, 700, 1.0), (1.55, 0.10, 660, 640, 0.45), (1.85, 1.15, 760, 690, 0.95)], r, 0.03, 9), r, 1.4, 1800), -8)
    # People at the finish
    def cheer(seed, voices, dur):
        q = rng(seed); y = np.zeros(samples(dur))
        for _ in range(voices): f0 = q.choice([q.uniform(200, 300), q.uniform(310, 470)]); at(y, shout(q, q.uniform(0.6, dur * 0.62), f0, q.choice(['a', 'e', 'o', 'u'], p=[.35, .3, .2, .15]), q.uniform(0.15, 0.5)), abs(q.normal(0.05, 0.28)), 0.5 * q.lognormal(0, 0.5))
        clap = grains(len(y), q, 120, 0.6); f = freqs(len(y)); clap = cfilt(clap, reson(f, 1150, 1.4) + 0.6 * reson(f, 2300, 1.6)) * env(tvec(dur), 0.25, dur * 0.45)[:len(y)]; y = y / rms(y) + 0.45 * clap / rms(clap); w = convolve(y, reverb_ir(1.2, q, 1.0, 0.4, 0.012, stereo=False))[:len(y), 0]; return cfilt(0.6 * y / rms(y) + w / rms(w), band(f, 180, 4600, 1) * tilt(f, 2.0, 500))
    put('cheer0', cheer(301, 90, 3.6), -3, 1.3); put('cheer1', cheer(302, 40, 2.4), -4, 1.2); put('ooh', (lambda q: far(sum(at(np.zeros(samples(1.9)), shout(q, q.uniform(0.8, 1.3), q.uniform(170, 330), 'u', -0.18), abs(q.normal(0, 0.1))) for _ in range(30)), q, 0.7, 4000))(rng(303)), -5)

    gap = samples(0.10); lead = samples(0.25); out = [np.zeros(lead)]; c = np.sin(PI2 * 2000 * np.arange(66) / SR) * np.hanning(66); out[0][samples(0.05):samples(0.05) + 66] = 0.95 * c; pos = lead; table = {}
    for k, x in S.items(): x = np.concatenate([x, np.zeros(gap)]); table[k] = [round(pos / SR, 5), round((len(x) - gap) / SR, 5)]; out.append(x); pos += len(x)
    y = np.concatenate(out); size = write_mp3('shots', y, 72); path = os.path.join(ROOT, 'audio.json'); info = json.load(open(path)); info['shots'] = table; info['click'] = round(0.05 + float(np.argmax(c)) / SR, 6); json.dump(info, open(path, 'w'), indent=1); print(len(S), 'shots', round(len(y) / SR, 1), 's', size // 1024, 'KB')


if __name__ == '__main__': main()
