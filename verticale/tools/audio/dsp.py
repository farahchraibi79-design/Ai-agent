"""Shared signal tools for the Verticale sound bake. Everything that loops is synthesised on a circle (FFT filtering), so seams do not exist."""
import os, subprocess, tempfile, wave
import numpy as np

SR = 44100
PRE, POST = 5000, 5000                       # samples of wrapped context around a loop: the player starts inside, whatever the codec delay
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../www/assets/audio')


def db(x): return 10 ** (x / 20)
def rng(seed): return np.random.default_rng(seed)
def samples(seconds): return int(round(seconds * SR))
def freqs(n): return np.fft.rfftfreq(n, 1 / SR)


def cfilt(x, H):
    """Circular filtering; H = complex or real response sampled at freqs(len(x))."""
    return np.fft.irfft(np.fft.rfft(x) * H, len(x))


def band(f, lo, hi, order=2):
    """Smooth band-pass magnitude (Butterworth-like skirts)."""
    H = np.ones_like(f)
    if lo: H = H * (1 / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** (2 * order)))
    if hi: H = H * (1 / np.sqrt(1 + (f / hi) ** (2 * order)))
    return H


def reson(f, f0, q, gain=1.0):
    """Two-pole resonance normalised to `gain` at f0."""
    r = 1j * f / f0
    return gain * (r / q) / (1 + r / q + r * r)


def tilt(f, slope_db_oct, ref=1000.0):
    return (np.maximum(f, 20) / ref) ** (slope_db_oct / 6.0206)


def noise(n, r, H=None):
    x = r.standard_normal(n)
    return x if H is None else cfilt(x, H)


def slow(n, r, f_hi, depth=1.0, floor=0.0, f_lo=0.0):
    """Slow random modulator around 1, periodic over n samples."""
    f = freqs(n); m = np.fft.irfft(np.fft.rfft(r.standard_normal(n)) * ((f <= f_hi) & (f > f_lo)) * np.exp(-(f / f_hi) ** 2), n)
    m /= m.std() + 1e-12
    return np.maximum(1 + depth * m, floor)


def lognoise(n, r, f_hi, sigma):
    """Log-normal intermittency: calm most of the time, sudden bursts."""
    m = 2.0 * np.tanh((slow(n, r, f_hi, 1.0, -99) - 1) / 2.0)          # no freak burst: it would give the loop away
    return np.exp(sigma * m - sigma * sigma / 2)


def grains(n, r, rate, sigma=0.9, mod=None):
    """Poisson impulses with log-normal strengths; rate per second; mod multiplies the local probability."""
    lam = rate / SR * (np.ones(n) if mod is None else mod)
    k = r.poisson(lam)
    x = np.zeros(n); i = np.nonzero(k)[0]
    x[i] = r.lognormal(0, sigma, len(i)) * np.sqrt(k[i]) * r.choice([-1.0, 1.0], len(i))
    return x / np.sqrt(rate / SR * np.exp(2 * sigma ** 2) + 1e-12)


def granular(n, r, rate, bands, sigma=0.9, mod=None):
    """Micro-fractures: every band = (f0, q, gain) resonance excited by its own grains."""
    f = freqs(n); out = np.zeros(n)
    for f0, q, g in bands: out += cfilt(grains(n, r, rate, sigma, mod), reson(f, f0, q, g))
    return out


def rms(x): return float(np.sqrt(np.mean(np.square(x))) + 1e-15)


def norm(x, target_db=-20.0, peak_db=-2.0):
    """RMS target, then a gentle soft clip so that rare grains never exceed peak_db."""
    x = x - x.mean(); x = x / rms(x) * db(target_db); p = db(peak_db)
    return p * np.tanh(x / p)


def modes(dur, partials, r=None, strike=0.0006):
    """Struck body: partials = [(freq, decay s, gain)]."""
    t = np.arange(samples(dur)) / SR; y = np.zeros_like(t)
    for f0, tau, g in partials:
        y += g * np.exp(-t / tau) * np.sin(2 * np.pi * f0 * t + (r.uniform(0, 6.28) if r is not None else 0))
    k = max(1, len(t) // 5); y[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2       # never stop dead
    return y * (1 - np.exp(-t / strike))


def env(t, a, d, curve=1.0):
    """Attack a, exponential decay d (s)."""
    return np.where(t < a, (np.maximum(t, 0) / max(a, 1e-6)) ** curve, np.exp(-(t - a) / d))


def burst(dur, r, lo, hi, a, d, order=2, slope=0.0):
    n = samples(dur); f = freqs(n); t = np.arange(n) / SR
    x = noise(n, r, band(f, lo, hi, order) * tilt(f, slope)); return x / rms(x) * env(t, a, d)


def at(y, x, t, g=1.0):
    """Mix x into y at time t (s)."""
    i = samples(t); m = min(len(x), len(y) - i)
    if m > 0: y[i:i + m] += g * x[:m]
    return y


def fade(x, a=0.002, b=0.02):
    x = np.array(x); na, nb = samples(a), samples(b); w = np.ones(x.shape[0]); w[:na] = np.linspace(0, 1, na); w[-nb:] *= np.cos(np.linspace(0, np.pi / 2, nb)) ** 2
    return x * (w if x.ndim == 1 else w[:, None])


def reverb_ir(seconds, r, rt_low, rt_high, predelay=0.02, stereo=True, density=1.0, early=()):
    """Exponential noise tail whose highs die sooner; early = [(time, gain)] discrete echoes."""
    n = samples(seconds); t = np.arange(n) / SR; ch = []
    for _ in range(2 if stereo else 1):
        x = r.standard_normal(n); f = freqs(n); X = np.fft.rfft(x); y = np.zeros(n)
        edges = [0, 250, 700, 1800, 4500, 9000, SR / 2]
        for k in range(6):
            H = ((f >= edges[k]) & (f < edges[k + 1])).astype(float); rt = rt_low + (rt_high - rt_low) * (k / 5) ** 0.8
            y += np.fft.irfft(X * H, n) * np.exp(-6.91 * t / rt) * (1.0, 1.0, 0.85, 0.6, 0.35, 0.16)[k]
        y *= np.clip(t / 0.05, 0, 1) ** 0.5; y = np.concatenate([np.zeros(samples(predelay)), y])[:n]
        y /= np.sqrt(np.sum(y * y))
        for te, g in early: y[samples(te * r.uniform(0.97, 1.03))] += g
        ch.append(y)
    return np.stack(ch, 1) if stereo else ch[0]


def convolve(x, ir, circular=False):
    """x mono or stereo with a mono or stereo impulse response. circular: the tail wraps (loops)."""
    x2 = x if x.ndim == 2 else x[:, None]; h2 = ir if ir.ndim == 2 else ir[:, None]; c = max(x2.shape[1], h2.shape[1])
    n = x2.shape[0] if circular else x2.shape[0] + h2.shape[0]; h = np.zeros((n, h2.shape[1]))
    if circular:
        for i in range(0, h2.shape[0], n): s = h2[i:i + n]; h[:s.shape[0]] += s
    else: h[:h2.shape[0]] = h2
    out = np.stack([np.fft.irfft(np.fft.rfft(x2[:, min(k, x2.shape[1] - 1)], n) * np.fft.rfft(h[:, min(k, h.shape[1] - 1)]), n) for k in range(c)], 1)
    return out


def wrap(x):
    i = (np.arange(-PRE, len(x) + POST)) % len(x); return x[i]


def write_wav(path, x):
    y = np.clip(x, -1, 1); y = (y * 32767 + rng(1).uniform(-0.5, 0.5, y.shape)).round().astype('<i2')
    with wave.open(path, 'wb') as w: w.setnchannels(1 if y.ndim == 1 else y.shape[1]); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())


def write_mp3(name, x, kbps, cutoff=None):
    os.makedirs(ROOT, exist_ok=True); out = os.path.join(ROOT, name + '.mp3')
    with tempfile.NamedTemporaryFile(suffix='.wav') as t:
        write_wav(t.name, x)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', t.name, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', *(['-cutoff', str(cutoff)] if cutoff else []), '-write_xing', '0', '-id3v2_version', '0', out], check=True)
    return os.path.getsize(out)
