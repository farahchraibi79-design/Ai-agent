"""Original score, synthesised from scratch (no samples): a slow dawn theme for the menus, a layered pulse for the runs, two closing stings.
Everything loops on a circle: notes and reverberation that pass the end continue at the beginning.
Usage: python tools/audio/bake_music.py [menu|run|stings]"""
import json, sys
import numpy as np
from dsp import *

PI2 = 2 * np.pi
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)
BODY = ((285, 4, 0.5), (455, 4, 0.4), (1050, 2.5, 0.35), (2700, 1.8, 0.45))     # resonances of a wooden box, for all bowed strings


def saw(ph, dt):
    """Band-limited sawtooth (polyBLEP) from an unwrapped phase in cycles."""
    p = ph % 1.0; y = 2 * p - 1; a = p < dt; t = p / dt; y = np.where(a, y - (2 * t - t * t - 1), y); b = p > 1 - dt; t = (p - 1) / dt; return np.where(b, y - (t * t + 2 * t + 1), y)


class Tape:
    """Circular stereo recorder."""
    def __init__(self, seconds): self.n = samples(seconds); self.x = np.zeros((self.n, 2))
    def add(self, y, t, gain=1.0, pan=0.0):
        i = (int(round(t * SR)) + np.arange(len(y))) % self.n; a = (pan + 1) * np.pi / 4
        if len(y) <= self.n: self.x[i, 0] += gain * np.cos(a) * 1.414 * y; self.x[i, 1] += gain * np.sin(a) * 1.414 * y
        else:
            for k in range(0, len(y), self.n): self.add(y[k:k + self.n], t, gain, pan)
    def filt(self, H): self.x = np.stack([cfilt(self.x[:, c], H) for c in (0, 1)], 1); return self
    def hall(self, ir, wet): self.x = self.x + wet * convolve(self.x, ir, circular=True) * (rms(self.x) * 0 + 1); return self


def bowed(r, m, dur, players=5, attack=0.9, release=1.4, spread=7, vib=11, tremolo=0):
    """One section on one note: independent players, detuned, each with its own vibrato and bow pressure. Unfiltered."""
    n = samples(dur + release); t = np.arange(n) / SR; out = np.zeros((n, 2)); f0 = hz(m)
    for k in range(players):
        late = r.uniform(0, 0.05); v = vib * np.clip((t - 0.35) / 0.9, 0, 1) * np.sin(PI2 * r.uniform(4.7, 5.9) * t + r.uniform(0, 6.28)); wander = 3 * np.sin(PI2 * r.uniform(0.1, 0.35) * t + r.uniform(0, 6.28))
        f = f0 * 2 ** ((r.normal(0, spread) + v + wander) / 1200); y = saw(np.cumsum(f) / SR + r.uniform(), f / SR)
        e = np.clip((t - late) / (attack * r.uniform(0.85, 1.2)), 0, 1); e = e * e * (3 - 2 * e) * np.where(t > dur, np.exp(-(t - dur) / (release * 0.28)), 1.0) * (1 + 0.10 * np.sin(PI2 * r.uniform(0.3, 0.9) * t + r.uniform(0, 6.28)))
        e = e * np.clip((dur + release - t) / (0.35 * release), 0, 1)
        if tremolo: e = e * (0.45 + 0.55 * np.abs(np.sin(np.pi * tremolo * r.uniform(0.94, 1.06) * t + r.uniform(0, 3))) ** 0.6)
        a = (r.uniform(-0.75, 0.75) + 1) * np.pi / 4; out[:, 0] += y * e * np.cos(a); out[:, 1] += y * e * np.sin(a)
    return out / np.sqrt(players)


def strings_filter(f, cut, slope=1.5): return band(f, 60, cut, slope) * (0.55 + np.abs(sum(reson(f, f0, q, g) for f0, q, g in BODY)))


def spiccato(r, m, dur=0.13, bright=2600, players=4):
    n = samples(dur + 0.32); t = np.arange(n) / SR; f = freqs(n); y = np.zeros(n)
    for _ in range(players): f0 = hz(m) * 2 ** (r.normal(0, 7) / 1200); d = samples(r.uniform(0, 0.012)); z = saw(f0 * t + r.uniform(), np.full(n, f0 / SR)); y[d:] += z[:n - d]
    e = np.clip(t / 0.012, 0, 1) * np.where(t < dur * 0.45, 1.0, np.exp(-(t - dur * 0.45) / (dur * 0.42))); bow = noise(n, r, band(f, 1500, 7000, 1)) * np.exp(-t / 0.018) * 0.35
    return cfilt((y / np.sqrt(players) + bow) * e, strings_filter(f, bright, 1.2))


def felt(r, m, vel=0.5, dur=5.0):
    """Upright piano with the felt down: inharmonic strings, two per note, soft hammer, a little wood."""
    n = samples(dur); t = np.arange(n) / SR; f0 = hz(m); B = 0.00022 * 2 ** ((m - 60) / 14); y = np.zeros(n)
    for k in range(1, int(min(28, 7500 / f0)) + 1):
        fk = k * f0 * np.sqrt(1 + B * k * k); a = np.abs(np.sin(np.pi * k * 0.122)) / k ** 0.7 * np.exp(-fk / (560 + 2000 * vel)); tau = 4.2 * (220 / f0) ** 0.45 / (1 + 0.22 * k + (fk / 2600) ** 2)
        for det in (-0.35, 0.4): y += a * np.sin(PI2 * fk * 2 ** (det / 1200) * t + r.uniform(0, 0.4)) * (0.65 * np.exp(-t / tau) + 0.35 * np.exp(-t / (tau * 0.24)))
    y *= 1 - np.exp(-t / 0.0045); knock = noise(n, r, band(freqs(n), 90, 480, 2)) * np.exp(-t / 0.016); y = y / np.abs(y).max() + 0.05 * knock / (np.abs(knock).max() + 1e-9)
    y[-samples(0.6):] *= np.linspace(1, 0, samples(0.6)) ** 2; return y * (0.25 + 0.75 * vel)


def horn(r, m, dur, loud=0.6, attack=0.16, release=0.35, scoop=60):
    """Horn section leader, far away: brightness follows the breath, slight scoop into the note."""
    n = samples(dur + release); t = np.arange(n) / SR; f0 = hz(m); b = np.clip(t / attack, 0, 1) ** 0.8 * np.where(t > dur, np.exp(-(t - dur) / (release * 0.3)), 1) * (0.86 + 0.14 * np.sin(np.pi * np.clip(t / dur, 0, 1))); y = np.zeros(n)
    ph = PI2 * np.cumsum(f0 * 2 ** ((-scoop * np.exp(-t / 0.045) + 4 * np.sin(PI2 * 4.6 * t) * np.clip((t - 0.7) / 0.8, 0, 1)) / 1200)) / SR
    for k in range(1, int(min(20, 6000 / f0)) + 1): fk = k * f0; y += np.exp(-fk / (260 + 1250 * loud * b)) * (1 + 1.1 * np.exp(-((fk - 430) / 260) ** 2)) * np.sin(k * ph + 0.3 * k)
    air = noise(n, r, band(freqs(n), 300, 2200, 1)) * 0.012; return (y / np.abs(y).max() + air) * b


def pluck_bass(m, dur, vel, bright):
    n = samples(dur + 0.08); t = np.arange(n) / SR; f0 = hz(m); y = np.zeros(n)
    for k in range(1, 26): fc = 140 + (420 + 2300 * bright) * np.exp(-t / 0.055) * vel; y += np.sin(PI2 * k * f0 * t) / k * (1 / (1 + (k * f0 / fc) ** 4))
    y = np.tanh(1.8 * y + 0.5 * np.sin(PI2 * f0 * t)); return y * vel * np.clip(t / 0.004, 0, 1) * np.where(t < dur, np.exp(-t / 0.35), np.exp(-dur / 0.35) * np.exp(-(t - dur) / 0.02))


def drum(r, f0, dur, tone=1.0, skin=0.3, drop=0.7):
    t = np.arange(samples(dur)) / SR; f = f0 * (1 + drop * np.exp(-t / 0.028)); y = np.sin(PI2 * np.cumsum(f) / SR) * np.exp(-t / (dur * 0.24)) * tone
    for k, g, d in ((1.59, 0.4, 0.12), (2.14, 0.3, 0.09), (2.65, 0.18, 0.06), (3.5, 0.1, 0.04)): y += g * np.sin(PI2 * f0 * k * t + r.uniform(0, 6)) * np.exp(-t / (dur * d))
    return (y + skin * burst(dur, r, 250, 3200, 0.0008, 0.02, 1)) * np.clip(t / 0.0015, 0, 1)


def tick(r, lo, hi, d): return burst(0.14, r, lo, hi, 0.0008, d, 2)


def level(x, lufs_like, peak=-1.5):
    x = x - x.mean(0); x = x / rms(x) * db(lufs_like); p = db(peak); return p * np.tanh(x / p)


# ------------------------------------------------------------------------------------------------ menu: "Première trace"
def menu():
    r = rng(1); BPM = 60; beat = 60 / BPM; P = 64 * beat; f = freqs(samples(P)); hall = reverb_ir(5.0, r, 4.2, 1.6, 0.035)
    chords = [(38, 45, 50, 54, 57, 64), (37, 45, 52, 57, 61, 64), (35, 42, 50, 54, 57, 62), (31, 43, 50, 54, 59, 62), (40, 47, 55, 59, 62, 66), (42, 49, 54, 57, 61, 64), (31, 43, 50, 54, 59, 66), (33, 45, 52, 57, 62, 64)]
    pad, low = Tape(P), Tape(P)
    for i, c in enumerate(chords):
        T = i * 8 * beat; swell = (0.75, 0.8, 0.9, 1.0, 0.85, 0.95, 1.1, 0.9)[i]
        for v, m in enumerate(c):
            if v == 0: y = bowed(r, m, 8 * beat - 0.3, 4, 1.4, 2.2, 5, 5); low.x[(int(T * SR) + np.arange(len(y))) % low.n] += 0.9 * swell * y; continue
            y = bowed(r, m, 8 * beat - 0.2, 6, 1.6 + 0.2 * v, 2.6, 7, 10); pad.x[(int(T * SR) + np.arange(len(y))) % pad.n] += swell * (0.75 if v == 1 else 0.6) * y
        if i == 7: # suspended fourth resolves
            y = bowed(r, 61, 3.4, 6, 0.9, 1.6, 7, 10); pad.x[(int((T + 4) * SR) + np.arange(len(y))) % pad.n] += 0.6 * y
    pad.filt(strings_filter(f, 1350, 1.0)); low.filt(band(f, 30, 330, 1.2)); air = Tape(P)
    for i, m in enumerate((86, 81, 78, 83, 86, 85, 83, 81)): y = bowed(r, m, 7.6, 4, 2.8, 3.0, 4, 6); air.x[(int(i * 8 * SR) + np.arange(len(y))) % air.n] += y
    air.filt(band(f, 700, 3600, 1.0) * tilt(f, -3)); keys = Tape(P)
    tune = [(0, 69, .55), (1.5, 71, .4), (2, 69, .5), (3, 66, .45), (5, 64, .4), (6, 62, .42), (7, 64, .4), (8, 64, .5), (9.5, 69, .45), (10, 73, .55), (12, 71, .48), (14, 69, .4), (16, 66, .5), (17.5, 69, .45), (18, 74, .6), (19, 73, .5), (21, 69, .42), (22, 71, .45),
            (24, 71, .5), (26, 69, .45), (27, 66, .42), (29, 64, .4), (30, 62, .42), (36.5, 78, .32), (37, 76, .3), (38, 74, .3), (45, 76, .32), (46, 73, .3), (52, 78, .35), (53, 76, .33), (54, 74, .33), (60, 73, .32), (61.5, 76, .3), (62, 69, .32)]
    for b, m, v in tune: keys.add(felt(r, m, v), b * beat + r.uniform(-0.012, 0.018), 0.95, (m - 69) / 40)
    for i, c in enumerate(chords): # broken chords, barely there
        for k, v in enumerate((0, 1, 2, 3, 4, 3, 2, 3, 0, 2, 3, 4, 5, 4, 3, 2)): m = c[v] + (12 if v == 0 and c[0] < 36 else 0); keys.add(felt(r, m, 0.16 + 0.07 * (k % 4 == 0) + r.uniform(0, 0.04), 3.6), (i * 8 + k * 0.5) * beat + r.uniform(-0.01, 0.016), 0.62, (m - 60) / 40)
    brass = Tape(P)
    for b, m, d, v in ((32, 64, 1.9, .5), (34, 67, 1.4, .55), (35.5, 71, 3.4, .65), (40, 69, 2.4, .6), (42.5, 71, 0.45, .55), (43, 73, 3.0, .68), (48, 74, 2.8, .72), (51, 71, 0.9, .6), (52, 69, 3.4, .55), (56, 64, 1.9, .5), (58, 69, 3.9, .5)):
        brass.add(horn(r, m, d * beat, v), b * beat, 0.9 * v, 0.25); brass.add(horn(r, m - 12, d * beat, v * 0.8), b * beat + 0.02, 0.38 * v, -0.3)
    parts = [(pad, 0.085, 0.55), (low, 0.075, 0.25), (air, 0.022, 0.9), (keys, 0.090, 0.42), (brass, 0.058, 0.85)]; mix = np.zeros((samples(P), 2))
    for tape, g, wet in parts: x = tape.x / rms(tape.x) * g; w = convolve(x, hall, circular=True); mix += x + wet * w / rms(w) * g
    for c in (0, 1): mix[:, c] = cfilt(mix[:, c], band(f, 28, 15000, 1.5))
    return level(mix, -19), P


# ------------------------------------------------------------------------------------------------ run: "Ligne de pente", four layers
def run():
    r = rng(2); beat = 0.5; bar = 2.0; P = 32.0; n = samples(P); f = freqs(n); hall = reverb_ir(2.6, r, 1.9, 0.8, 0.018); short = reverb_ir(1.4, r, 1.0, 0.5, 0.008)
    prog = [(38, (62, 65, 69)), (34, (62, 65, 70)), (41, (60, 65, 69)), (36, (60, 64, 67)), (38, (62, 65, 69)), (43, (62, 67, 70)), (34, (62, 65, 70)), (33, (61, 64, 69))]     # Dm Bb F C | Dm Gm Bb A
    A, B, C, D = (Tape(P) for _ in range(4)); accent = (1, .45, .62, .42, .82, .45, .72, .5, .95, .45, .62, .42, .85, .6, .9, .62)
    for i, (root, tri) in enumerate(prog):
        for b2 in range(2):
            T = (2 * i + b2) * bar; rise = (2 * i + b2) / 16
            for s in range(16): # pulse: synth bass in sixteenths, cellos in eighths
                m = root - 12 if root > 36 else root; m = m + (12 if s in (6, 13) else 7 if s == 15 and b2 else 0); A.add(pluck_bass(m, 0.105, accent[s], 0.35 + 0.35 * rise + 0.12 * np.sin(s * 0.7)), T + s * beat / 4, 0.55)
                if s % 2 == 0: k = s // 2; q = root + (0, 0, 12, 0, 7, 0, 12, 7)[k] + (12 if root < 36 else 0); A.add(spiccato(r, q, 0.12, 2300, 4), T + s * beat / 4 + r.uniform(-0.004, 0.006), 0.62 * (1.0 if k in (0, 3, 6) else 0.7))
            for s in range(16): # violins
                q = (tri[0], tri[1], tri[2], tri[1] + 12, tri[2], tri[1], tri[0] + 12, tri[2]); m = q[s % 8] + (12 if b2 and s > 7 else 0); C.add(spiccato(r, m, 0.10, 3400, 5), T + s * beat / 4 + r.uniform(-0.004, 0.006), (0.9 if s in (0, 3, 6, 8, 11, 14) else 0.52) * (0.8 + 0.3 * rise), 0.35 * np.sin(s * 1.9 + i))
        for v, m in enumerate(tri): y = bowed(r, m + (12 if v < 2 else 0), 2 * bar - 0.05, 5, 0.5, 0.5, 8, 9, tremolo=8.0); C.x[(int(2 * i * bar * SR) + np.arange(len(y))) % n] += 0.30 * y
    def hit(tape, t, y, g, pan=0.0): tape.add(y, t + r.uniform(-0.003, 0.004), g, pan)
    for k in range(16):
        T = k * bar; fill = k in (7, 15)
        for q, g in ((0, 1.0), (1.5, 0.62), (2, 0.85), (3.5, 0.55)): hit(B, T + q * beat, drum(r, 58, 0.45, 0.8, 0.35, 1.6), 0.80 * g)
        for q, g in ((0.75, 0.42), (1.25, 0.32), (2.75, 0.45), (3.25, 0.5)): hit(B, T + q * beat, drum(r, 118, 0.35, 0.9, 0.5), 0.80 * g)
        for q in (1, 3): hit(B, T + q * beat, burst(0.3, r, 700, 5200, 0.001, 0.05, 1), 0.26); hit(B, T + q * beat, drum(r, 196, 0.2, 0.6, 0.5), 0.55)
        for s in range(16): hit(B, T + s * beat / 4, tick(r, 5200, 11500, 0.014 if s % 4 != 2 else 0.035), 0.095 * (1.0 if s % 4 == 0 else 0.55 if s % 2 else 0.8))
        if k % 4 == 0: hit(B, T, drum(r, 52, 1.4, 1.0, 0.6, 0.6), 0.95); hit(B, T, burst(1.8, r, 1800, 9000, 0.004, 0.45, 1, -3), 0.10)
        if fill:
            for s in range(8): hit(B, T + (2 + s / 4) * beat, drum(r, (120, 110, 98, 90, 82, 74, 66, 58)[s], 0.4, 1.0, 0.4), 0.42 + 0.07 * s)
    line = [(0, 62, 2.4), (2.5, 65, 1.3), (4, 65, 2.4), (6.5, 62, 1.3), (8, 60, 1.9), (10, 69, 1.9), (12, 67, 2.4), (14.5, 64, 1.3), (16, 69, 3.8), (20, 70, 2.4), (22.5, 67, 1.3), (24, 65, 1.9), (26, 74, 1.9), (28, 73, 2.4), (30.5, 69, 1.3)]
    for t, m, d in line: D.add(horn(r, m, d, 0.95, 0.09, 0.3, 40), t, 0.62, 0.2); D.add(horn(r, m - 12, d, 1.15, 0.07, 0.25, 30), t + 0.012, 0.62, -0.25); D.add(horn(r, m + 0.05, d, 0.9, 0.10, 0.3, 50), t + 0.02, 0.34, 0.55)
    for i, (root, tri) in enumerate(prog): # choir-like high strings that open the sky
        for m in tri: y = bowed(r, m + 12, 2 * bar - 0.1, 6, 0.9, 0.9, 8, 14); D.x[(int(2 * i * bar * SR) + np.arange(len(y))) % n] += 0.16 * y
    t = np.arange(n) / SR; duck = 1 - 0.5 * np.exp(-((t % beat) / 0.09) ** 2) * (t % beat > 0); H = band(f, 30, 14000, 1.5); A.x *= duck[:, None]; C.filt(strings_filter(f, 5200, 1.0)); D.filt(band(f, 90, 6500, 1.0)); out = {}
    for name, tape, wet, ir, lv, mono in (('run_pulse', A, 0.22, short, -21, True), ('run_drums', B, 0.30, short, -20.5, True), ('run_strings', C, 0.45, hall, -24, False), ('run_brass', D, 0.60, hall, -23, False)):
        x = tape.x / rms(tape.x); w = convolve(x, ir, circular=True); x = x + wet * w / rms(w); G = H * (1 - 0.6 / (1 + (f / 85) ** 4)) if mono else H; x = np.stack([cfilt(x[:, c], G) for c in (0, 1)], 1); x = level(x.mean(1) if mono else x, lv, -3); out[name] = x
    return out, P


# ------------------------------------------------------------------------------------------------ stings
def sting(win):
    r = rng(3 + win); P = 8.0 if win else 7.0; n = samples(P); f = freqs(n); hall = reverb_ir(4.0, r, 3.4, 1.4, 0.03); T = Tape(P + 4); tail = samples(P)
    y = lambda m, d, a, g, t: np.add.at(T.x, (int(t * SR) + np.arange(samples(d + 2.0))) % T.n, g * bowed(r, m, d, 6, a, 2.0, 7, 12)[:samples(d + 2.0)])
    if win:
        for t, c in ((0, (43, 50, 55, 59, 62, 67)), (0.75, (45, 52, 57, 61, 64, 69)), (1.5, (38, 50, 57, 62, 66, 69, 74))):
            for m in c: y(m, 0.7 if t < 1.5 else 3.8, 0.12 if t < 1.5 else 0.25, 0.5, t)
        for t, m, d in ((0, 67, .32), (0.375, 69, .32), (0.75, 69, .32), (1.125, 73, .32), (1.5, 74, 3.4)): T.add(horn(r, m, d, 1.0, 0.05, 0.4, 30), t, 1.3, 0.2); T.add(horn(r, m - 12, d, 1.1, 0.05, 0.4, 30), t, 1.0, -0.3); T.add(horn(r, m - 5 if m > 72 else m - 7, d, 0.9, 0.06, 0.4, 30), t, 0.7, 0.5)
        for t, g in ((0, .6), (0.75, .7), (1.375, .4), (1.4375, .5), (1.5, 1.3)): T.add(drum(r, 73, 1.4, 1, 0.3, 0.25), t, 1.5 * g)
        T.add(burst(3.0, r, 2500, 11000, 0.005, 0.8, 1, -3), 1.5, 0.28)
        for i, m in enumerate((74, 78, 81, 86, 90)): T.add(felt(r, m, 0.55, 4), 1.6 + i * 0.11, 0.7, 0.3 * (-1) ** i)
    else:
        for m in (38, 50, 57, 61, 64, 66): y(m, 3.6, 0.9, 0.42, 0)
        for i, (t, m, v) in enumerate(((0.0, 66, .5), (0.45, 69, .45), (0.9, 73, .5), (1.8, 71, .42), (2.7, 69, .4))): T.add(felt(r, m, v), t, 1.6, 0.2 * (-1) ** i)
        T.add(felt(r, 38, 0.4), 0, 1.4); T.add(horn(r, 69, 2.2, 0.45), 1.8, 0.45, 0.2)
    H = strings_filter(f if len(f) == T.n // 2 + 1 else freqs(T.n), 4200, 0.8); T.filt(H * band(freqs(T.n), 30, 12000, 1.5)); x = T.x / rms(T.x); w = convolve(x, hall)[:T.n]; x = x + 0.5 * w / rms(w); x = level(x[:tail], -18, -1.5); return fade(x, 0.001, 1.6)


def main():
    path = os.path.join(ROOT, 'audio.json'); info = json.load(open(path)); m = info.setdefault('music', {}); what = sys.argv[1:] or ['menu', 'run', 'stings']
    if 'menu' in what: x, P = menu(); m['menu'] = {'length': round(len(x) / SR, 6)}; print('menu', write_mp3('music_menu', wrap(x), 96) // 1024, 'KB')
    if 'run' in what:
        S, P = run()
        for k, x in S.items(): m[k] = {'length': round(len(x) / SR, 6)}; print(k, write_mp3('music_' + k, wrap(x), 72 if x.ndim == 1 else 96) // 1024, 'KB', 'peak', round(20 * np.log10(np.abs(x).max()), 1))
        mix = sum(x if x.ndim == 2 else x[:, None] for x in S.values()); print('full mix peak', round(20 * np.log10(np.abs(mix).max()), 1), 'rms', round(20 * np.log10(rms(mix)), 1))
    if 'stings' in what:
        for k, w in (('win', 1), ('end', 0)): x = sting(w); m[k] = {'once': round(len(x) / SR, 4)}; print(k, write_mp3('music_' + k, x, 96) // 1024, 'KB')
    json.dump(info, open(path, 'w'), indent=1)


if __name__ == '__main__': main()
