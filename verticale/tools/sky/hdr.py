"""Radiance .hdr (RGBE, new-style RLE) reader -> float32 linear RGB."""
import numpy as np

def read_hdr(path):
    b = open(path, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); t = b[i:j].split(); h, w = int(t[1]), int(t[3]); p = j + 1
    out = np.zeros((h, 4, w), np.uint8)
    for y in range(h):
        assert b[p] == 2 and b[p + 1] == 2; p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[p]; p += 1
                if n > 128: n -= 128; out[y, c, x:x + n] = b[p]; p += 1
                else: out[y, c, x:x + n] = np.frombuffer(b, np.uint8, n, p); p += n
                x += n
    e = out[:, 3].astype(np.int32); f = np.where(e > 0, np.ldexp(1.0, e - 136), 0).astype(np.float32)
    return np.stack([out[:, c] * f for c in range(3)], -1)
