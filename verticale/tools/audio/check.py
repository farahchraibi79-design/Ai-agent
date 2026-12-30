"""Objective checks of the baked sounds: python tools/audio/check.py out.png [names...]
Decodes the shipped mp3 files, prints loudness, true peak, DC, spectral centroid and seam error, draws log-frequency spectrograms."""
import json, re, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw
from dsp import ROOT, SR


def decode(path, ch=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, '<f4').astype(np.float64); return x if ch == 1 else x.reshape(-1, ch)


def ebur(path):
    e = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    g = lambda k: float(re.findall(k + r':\s+(-?[\d.]+|-inf)', e)[-1]); return g('I'), g('LRA'), g('Peak')


def spectrogram(x, w=460, h=210, lo=30, hi=16000, floor=-78):
    N = 4096; hop = max(1, (len(x) - N) // w); f = np.fft.rfftfreq(N, 1 / SR); win = np.hanning(N); edges = np.geomspace(lo, hi, h + 1); im = np.zeros((h, w))
    for i in range(w):
        s = x[i * hop:i * hop + N]
        if len(s) < N: s = np.pad(s, (0, N - len(s)))
        p = np.abs(np.fft.rfft(s * win)) ** 2; c = np.concatenate([[0], np.cumsum(p)]); a = np.interp(edges, f, c[:-1]); im[:, i] = np.maximum(np.diff(a), np.interp((edges[1:] + edges[:-1]) / 2, f, p) * np.diff(edges) / f[1] * 0.5)
    d = 10 * np.log10(im / im.max() + 1e-12); v = np.clip((d - floor) / -floor, 0, 1)[::-1]; k = np.array([[4, 6, 20], [60, 20, 100], [170, 50, 100], [245, 130, 50], [252, 240, 180]], float); q = v * 4; i = np.clip(q.astype(int), 0, 3); u = (q - i)[..., None]
    return Image.fromarray((k[i] * (1 - u) + k[i + 1] * u).astype(np.uint8))


def main():
    info = json.load(open(ROOT + '/audio.json')); names = sys.argv[2:] or list(info['loops']); tiles = []
    for n in names:
        p = f'{ROOT}/{n}.mp3'; x = decode(p); I, lra, tp = ebur(p); f = np.fft.rfftfreq(len(x), 1 / SR); P = np.abs(np.fft.rfft(x)) ** 2; cen = (f * P).sum() / P.sum(); c = np.cumsum(P) / P.sum(); q = [f[np.searchsorted(c, k)] for k in (0.1, 0.5, 0.9)]; seam = ''
        L = info['loops'].get(n, {}).get('length')
        if L:
            a = int(round(info['loopStart'] * SR)); m = int(round(L * SR)); A, B = x[a:a + 2048], x[a + m:a + m + 2048]; seam = f' seam err {10 * np.log10(np.mean((A - B) ** 2) / np.mean(A * A) + 1e-12):6.1f} dB  jump/σ {abs(x[a + m - 1] - x[a]) / np.std(np.diff(x[a:a + m])):4.2f}'
        print(f'{n:13s} {len(x) / SR:6.2f} s  I {I:6.1f}  LRA {lra:4.1f}  TP {tp:5.1f}  DC {x.mean():+.5f}  f10/50/90 {q[0]:5.0f} {q[1]:5.0f} {q[2]:5.0f}{seam}')
        im = spectrogram(x); d = ImageDraw.Draw(im); d.text((4, 2), n, fill=(255, 255, 255))
        for hz in (100, 1000, 10000): y = int(210 * (1 - np.log(hz / 30) / np.log(16000 / 30))); d.line((0, y, 6, y), fill=(255, 255, 255)); d.text((8, y - 6), f'{hz}', fill=(200, 200, 200))
        tiles.append(im)
    cols = min(4, len(tiles)); rows = -(-len(tiles) // cols); S = Image.new('RGB', (cols * 464, rows * 214))
    for i, t in enumerate(tiles): S.paste(t, ((i % cols) * 464, (i // cols) * 214))
    S.save(sys.argv[1])


if __name__ == '__main__': main()
