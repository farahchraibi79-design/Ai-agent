"""Continuous sounds: wind, snow under the skis, cloth, avalanche, crowd, lift, forest. Physically motivated noise synthesis, all circular.
Usage: python tools/audio/bake_loops.py [name ...]"""
import json, sys
import numpy as np
from dsp import *


def wind_low(n, r, f):
    """Turbulence around the helmet: steep spectrum, buffets at a few hertz."""
    x = noise(n, r, band(f, 28, 260, 1) * tilt(f, -4.5, 100)) * lognoise(n, r, 5.0, 0.55) * slow(n, r, 1.2, 0.30, 0.2)
    y = noise(n, r, band(f, 160, 700, 2) * tilt(f, -5)) * lognoise(n, r, 9.0, 0.45)
    return x / rms(x) + 0.42 * y / rms(y)


def wind_high(n, r, f):
    """Hiss of the shear layer and the breathy, wandering whistles of vents and strap."""
    x = noise(n, r, band(f, 500, 5200, 1) * tilt(f, -4)) * lognoise(n, r, 4.0, 0.28)
    y = np.zeros(n)
    for f0, q, g in ((720, 5, 1.0), (1180, 7, 0.7), (1950, 8, 0.45), (3100, 7, 0.22)):
        for k in range(3): z = cfilt(r.standard_normal(n), reson(f, f0 * (0.93 + 0.07 * k), q)); y += g * z / rms(z) * lognoise(n, r, 1.6, 0.75) * 0.5
    return x / rms(x) + 0.55 * y / rms(y)


def glide_piste(n, r, f):
    """Bases on groomed snow: dense fine fractures, the soft body of the ski underneath."""
    hiss = granular(n, r, 14000, ((950, 0.7, 0.8), (1700, 0.8, 1.0), (2900, 0.9, 0.75), (4800, 1.0, 0.42)), 0.8, slow(n, r, 30, 0.35, 0.05)) * slow(n, r, 11, 0.16, 0.2)
    ribs = granular(n, r, 900, ((900, 1.6, 1.0), (1350, 1.8, 0.7)), 1.0, slow(n, r, 45, 0.6, 0.0))
    body = granular(n, r, 55, ((68, 3, 1.0), (118, 4, 0.8), (205, 5, 0.5), (340, 5, 0.3)), 0.8)
    return cfilt(hiss / rms(hiss) + 0.34 * ribs / rms(ribs), band(f, 350, 7500, 1)) + 0.50 * body / rms(body) * slow(n, r, 6, 0.3, 0.1)


def glide_powder(n, r, f):
    """Deep snow swallows everything above 2 kHz: a breathing, feathery rush."""
    x = noise(n, r, band(f, 90, 750, 1) * tilt(f, -3.4, 300)) * slow(n, r, 7, 0.33, 0.1) * lognoise(n, r, 2.2, 0.28)
    y = noise(n, r, band(f, 700, 3000, 1) * tilt(f, -4)) * slow(n, r, 16, 0.4, 0.05)
    flakes = granular(n, r, 260, ((420, 2, 1.0), (760, 2, 0.8), (1500, 2, 0.4)), 1.0)
    return x / rms(x) + 0.42 * y / rms(y) + 0.12 * flakes / rms(flakes)


def glide_ice(n, r, f):
    """Bullet-proof snow: sparse, loud, brittle contacts that make the ski rattle."""
    crack = granular(n, r, 1500, ((1900, 2.2, 0.9), (3000, 2.6, 1.0), (4600, 2.4, 0.7), (7000, 2.0, 0.35)), 1.25, slow(n, r, 55, 0.7, 0.0))
    rattle = granular(n, r, 140, ((190, 7, 0.8), (330, 8, 1.0), (560, 9, 0.8), (910, 9, 0.55), (1420, 8, 0.3)), 1.0, slow(n, r, 24, 0.8, 0.0))
    floor = noise(n, r, band(f, 700, 6500, 1)); return crack / rms(crack) + 0.75 * rattle / rms(rattle) + 0.35 * floor / rms(floor)


def glide_slush(n, r, f):
    """Spring snow: wet, mid-heavy, with drops flung off the base."""
    x = noise(n, r, band(f, 260, 2600, 1) * tilt(f, -3)) * slow(n, r, 14, 0.3, 0.1); drops = granular(n, r, 420, ((820, 3, 0.9), (1300, 4, 1.0), (2100, 4, 0.7), (3000, 4, 0.35)), 1.2, slow(n, r, 18, 0.8, 0.0))
    low = noise(n, r, band(f, 60, 220, 2)); return x / rms(x) + 0.5 * drops / rms(drops) + 0.35 * low / rms(low) * slow(n, r, 5, 0.4, 0.1)


def carve(n, r, f):
    """Edge slicing hard-packed snow: a tense tearing hiss with a low rip underneath."""
    tear = granular(n, r, 5200, ((1100, 1.1, 0.7), (1900, 1.3, 1.0), (3200, 1.4, 0.9), (5200, 1.4, 0.45)), 1.0, slow(n, r, 90, 0.55, 0.05)) * slow(n, r, 17, 0.2, 0.2)
    rip = granular(n, r, 420, ((280, 2.5, 0.9), (470, 3, 1.0), (760, 3, 0.7)), 0.9, slow(n, r, 38, 0.7, 0.0))
    low = noise(n, r, band(f, 45, 130, 2)) * slow(n, r, 9, 0.4, 0.1)
    tear = cfilt(tear, band(f, 0, 8500, 1)); return tear / rms(tear) + 0.55 * rip / rms(rip) + 0.32 * low / rms(low)


def scrape(n, r, f):
    """Skis thrown sideways: snow ploughed off in uneven slabs, 15 to 40 per second."""
    slabs = np.zeros(n); t = 0.0
    while t < n / SR: # every slab is a quick rise and a ragged fall
        i = int(t * SR); L = int(SR * r.uniform(0.018, 0.06)); w = np.sin(np.linspace(0, np.pi, L)) ** 0.7 * np.linspace(1, 0.35, L) * r.lognormal(0, 0.35); idx = (i + np.arange(L)) % n; slabs[idx] = np.maximum(slabs[idx], w); t += r.uniform(0.018, 0.055)
    slabs = 0.38 + 0.85 * slabs / slabs.max() * 1.6
    x = granular(n, r, 9000, ((620, 0.8, 0.9), (1300, 0.9, 1.0), (2500, 1.0, 0.75), (4400, 1.1, 0.4)), 0.9) * slabs
    x = cfilt(x, band(f, 0, 7500, 1)); low = noise(n, r, band(f, 70, 420, 1)) * slabs; return x / rms(x) + 0.62 * low / rms(low)


def chatter(n, r, f):
    """Edge losing and catching ice about 34 times a second: the ski's own modes ring at every catch."""
    p = np.zeros(n); t = 0.0
    while t < n / SR - 0.012: p[int(t * SR)] = r.lognormal(0, 0.3); t += (1 / 34) * r.uniform(0.82, 1.2)
    ring = sum(cfilt(p, reson(f, f0, q, g)) for f0, q, g in ((92, 5, 1.0), (178, 7, 0.9), (315, 9, 0.8), (522, 10, 0.6), (840, 11, 0.4), (2450, 16, 0.22), (3900, 18, 0.16)))
    L = int(SR * 0.02); h = np.zeros(n); h[:L] = np.exp(-np.arange(L) / (SR * 0.005)); gate = cfilt(p, np.fft.rfft(h)); bite = noise(n, r, band(f, 1800, 8000, 2)) * np.maximum(gate, 0)
    return (ring / rms(ring) + 0.8 * bite / rms(bite)) * slow(n, r, 5, 0.35, 0.15)


def ribs(n, r, f):
    """Crossing the 22 mm ridges of a groomer: 90 clicks a second at 2 m/s sideways. The game sets the speed of the loop."""
    p = np.zeros(n); t = 0.0
    while t < n / SR - 0.006: p[int(t * SR)] = r.lognormal(0, 0.35); t += (1 / 90) * r.uniform(0.92, 1.08)
    y = sum(cfilt(p, reson(f, f0, q, g)) for f0, q, g in ((240, 2.2, 0.8), (520, 2.5, 1.0), (980, 2.5, 0.8), (1700, 2.5, 0.45), (2900, 2.5, 0.2))); L = int(SR * 0.012); h = np.zeros(n); h[:L] = np.exp(-np.arange(L) / (SR * 0.0025))
    z = noise(n, r, band(f, 900, 4200, 1)) * np.maximum(cfilt(p, np.fft.rfft(h)), 0); return y / rms(y) + 0.8 * z / rms(z)


def flutter(n, r, f):
    """Loose cloth of a race bib and jacket in the wind: whip-like flaps, irregular, 14 to 24 per second."""
    p = np.zeros(n); t = 0.0
    while t < n / SR - 0.02:
        i = int(t * SR); L = int(SR * r.uniform(0.012, 0.034)); w = np.exp(-np.linspace(0, 5, L)) * np.linspace(0, 1, L) ** 0.25; idx = (i + np.arange(L)) % n; p[idx] += w * r.lognormal(0, 0.45); t += (1 / 18) * r.uniform(0.6, 1.5)
    x = noise(n, r, band(f, 160, 2600, 1) * tilt(f, -3.5, 500)) * p * slow(n, r, 1.8, 0.45, 0.1); low = cfilt(p - p.mean(), band(f, 40, 240, 2)); return x / rms(x) + 0.55 * low / rms(low) * slow(n, r, 1.8, 0.45, 0.1)


def rumble(n, r, f):
    """Avalanche far away: the ground more than the air."""
    x = noise(n, r, band(f, 22, 95, 2)) * lognoise(n, r, 3.0, 0.5); y = noise(n, r, band(f, 80, 260, 2) * tilt(f, -5, 100)) * lognoise(n, r, 6.0, 0.6)
    boulders = granular(n, r, 5, ((48, 3, 1.0), (74, 3, 0.8), (120, 4, 0.5)), 0.8); return x / rms(x) + 0.5 * y / rms(y) + 0.4 * boulders / rms(boulders)


def roar(n, r, f):
    """Avalanche on your heels: a boiling wall, blocks breaking inside, a hiss of powder on top."""
    x = noise(n, r, band(f, 45, 1100, 1) * tilt(f, -3.2, 200)) * lognoise(n, r, 7.0, 0.42) * slow(n, r, 1.0, 0.2, 0.3); hiss = noise(n, r, band(f, 1200, 6500, 1) * tilt(f, -3)) * lognoise(n, r, 12.0, 0.4)
    blocks = granular(n, r, 26, ((85, 4, 1.0), (150, 4, 0.9), (260, 5, 0.7), (430, 5, 0.4)), 1.0); return x / rms(x) + 0.30 * hiss / rms(hiss) + 0.55 * blocks / rms(blocks)


def trees(n, r, f):
    """Wind combed by conifers: broad soft sough that swells and dies."""
    x = np.zeros(n)
    for f0, q in ((340, 0.8), (620, 0.9), (1100, 1.0), (1900, 1.0)):
        z = cfilt(r.standard_normal(n), reson(f, f0, q)); x += z / rms(z) * lognoise(n, r, 0.7, 0.6) * (340 / f0) ** 0.45
    return x


VOWELS = {'a': ((760, 90, 1.0), (1250, 110, 0.95), (2600, 170, 0.62), (3500, 220, 0.3)), 'e': ((480, 70, 1.0), (1850, 120, 0.8), (2550, 170, 0.6), (3500, 220, 0.28)),
          'o': ((430, 70, 1.0), (830, 90, 0.85), (2500, 170, 0.3), (3300, 220, 0.15)), 'u': ((320, 60, 1.0), (760, 90, 0.55), (2300, 170, 0.16), (3200, 220, 0.08))}


def shout(r, dur, f0, kind, glide, rough=0.02):
    """One distant voice: glottal pulses with jitter, formants, breath."""
    n = samples(dur); t = np.arange(n) / SR; f = freqs(n); u = t / dur
    pitch = f0 * (1 + glide * np.sin(np.pi * np.clip(u * 1.15, 0, 1)) - 0.12 * u) * (1 + 0.012 * np.sin(2 * np.pi * r.uniform(4.5, 6.5) * t + r.uniform(0, 6)) + rough * (slow(n, r, 40, 1, -9) - 1))
    ph = np.cumsum(pitch) / SR; closure = np.maximum(np.diff(np.floor(ph), prepend=0), 0); g = cfilt(closure, band(f, 60, 700, 1))       # one closure per cycle, -6 dB/octave after radiation
    src = g / rms(g) + 0.16 * r.standard_normal(n) * band(np.abs(ph % 1 - 0.5) * 8, 0, 1.5, 1); shift = r.uniform(0.94, 1.14)
    out = sum(cfilt(src, reson(f, F * shift, F / B, G)) for F, B, G in VOWELS[kind]); e = np.clip(t / 0.05, 0, 1) * np.clip((dur - t) / (0.35 * dur), 0, 1) ** 1.3
    out *= e; return out / rms(out)


def crowd(n, r, f):
    """A few dozen people behind the nets: talk far off, 'allez', 'hop hop', whistles, all blurred by snow and distance."""
    y = np.zeros(n)
    def put(x, t, g): i = (int(t * SR) + np.arange(len(x))) % n; np.add.at(y, i, g * x)
    for _ in range(210): put(shout(r, r.uniform(0.12, 0.3), r.choice([r.uniform(105, 175), r.uniform(190, 280)]), r.choice(list('aeou')), 0.08), r.uniform(0, n / SR), 0.16 * r.lognormal(0, 0.4))
    for _ in range(46): # allez !
        t, f0, g = r.uniform(0, n / SR), r.choice([r.uniform(170, 260), r.uniform(280, 420)]), 0.42 * r.lognormal(0, 0.5); put(shout(r, 0.16, f0, 'a', 0.1), t, g); put(shout(r, r.uniform(0.3, 0.75), f0 * 1.18, 'e', 0.18), t + 0.17, g)
    for _ in range(9): # hop hop hop
        t, f0, g, gap = r.uniform(0, n / SR), r.uniform(180, 330), 0.34 * r.lognormal(0, 0.4), r.uniform(0.26, 0.34)
        for k in range(r.integers(3, 6)): put(shout(r, 0.13, f0, 'o', 0.15), t + k * gap, g)
    for _ in range(12): put(shout(r, r.uniform(0.8, 1.6), r.uniform(250, 430), r.choice(['u', 'o', 'e']), 0.35), r.uniform(0, n / SR), 0.24 * r.lognormal(0, 0.4))
    ir = reverb_ir(1.1, r, 0.9, 0.35, 0.012, stereo=False); wet = convolve(y, ir, circular=True)[:, 0]; y = 0.35 * y / rms(y) + wet / rms(wet)
    air = noise(n, r, band(f, 250, 1600, 1) * tilt(f, -4)); y = cfilt(y, tilt(f, 2.0, 500) * band(f, 170, 3600, 1)); return y / rms(y) + 0.14 * air / rms(air)


def lift(n, r, f):
    """Drive station: motor hum on mains harmonics, gear whine, sheaves ticking under the cable."""
    t = np.arange(n) / SR; P = n / SR; q = lambda x: round(x * P) / P       # whole cycles in the loop
    y = sum(g * np.sin(2 * np.pi * q(h) * t + r.uniform(0, 6.28)) for h, g in ((49, 1), (98, 0.8), (147, 0.35), (196, 0.3), (294, 0.14), (392, 0.07)))
    whine = sum(np.sin(2 * np.pi * q(h) * t + 0.6 * np.sin(2 * np.pi * q(0.7) * t)) * g for h, g in ((612, 0.12), (1224, 0.05), (918, 0.04))); p = np.zeros(n)
    for k in range(int(P * 3)): p[int((k + r.uniform(-0.1, 0.1)) / 3 * SR) % n] = r.uniform(0.6, 1)
    tick = sum(cfilt(p, reson(f, f0, qq, g)) for f0, qq, g in ((210, 6, 1), (480, 9, 0.7), (1350, 14, 0.3))); air = noise(n, r, band(f, 120, 900, 1) * tilt(f, -4))
    return (y / rms(y) + whine * 1.2) * slow(n, r, 0.8, 0.06) + 0.5 * tick / rms(tick) + 0.35 * air / rms(air)


LOOPS = {   # name: (function, seconds, seed, kbps, rms dBFS)
    'wind_low': (wind_low, 9.7, 11, 56, -19), 'wind_high': (wind_high, 8.3, 12, 72, -20), 'glide_piste': (glide_piste, 6.1, 21, 96, -20), 'glide_powder': (glide_powder, 7.3, 22, 56, -20),
    'glide_ice': (glide_ice, 5.9, 23, 96, -21), 'glide_slush': (glide_slush, 6.7, 24, 64, -20), 'carve': (carve, 6.3, 31, 96, -20), 'scrape': (scrape, 5.3, 32, 96, -20), 'chatter': (chatter, 4.7, 33, 80, -21),
    'ribs': (ribs, 3.7, 35, 56, -21), 'flutter': (flutter, 7.1, 34, 56, -21), 'rumble': (rumble, 10.3, 41, 48, -18), 'roar': (roar, 8.9, 42, 72, -18), 'trees': (trees, 11.9, 51, 56, -21), 'crowd': (crowd, 9.1, 61, 72, -20), 'lift': (lift, 5.0, 71, 56, -21),
}


def main():
    path = os.path.join(ROOT, 'audio.json'); info = json.load(open(path)) if os.path.exists(path) else {}; loops = info.setdefault('loops', {}); total = 0
    for name, (fn, sec, seed, kbps, level) in LOOPS.items():
        if len(sys.argv) > 1 and name not in sys.argv[1:]: continue
        n = samples(sec); x = norm(fn(n, rng(seed), freqs(n)), level, -1.5); size = write_mp3(name, wrap(x), kbps); total += size
        loops[name] = {'length': round(n / SR, 6)}; print(f'{name:13s} {sec:5.1f} s  rms {20 * np.log10(rms(x)):6.1f} dB  peak {20 * np.log10(np.abs(x).max()):5.1f} dB  {size / 1024:6.1f} KB')
    info['loopStart'] = round(3500 / SR, 6); json.dump(info, open(path, 'w'), indent=1); print('total KB', total / 1024)


if __name__ == '__main__': main()
