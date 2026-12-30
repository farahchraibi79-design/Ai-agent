"""Builds every resort model, bakes ambient occlusion and writes www/assets/props/models.bin.
usage: python build.py [only,comma,separated]   (others are taken from the cache in $PROPS_CACHE)
needs: numpy, scipy, pillow, scikit-image and Blender as a module (pip install bpy)"""
import gzip, json, os, pickle, sys, tempfile, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: F401  (makes mathutils importable)
import buildings

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.environ.get('PROPS_OUT', os.path.join(HERE, '../../www/assets/props')); CACHE = os.environ.get('PROPS_CACHE', os.path.join(tempfile.gettempdir(), 'verticale-props'))
MODELS = dict(buildings.MODELS)
for name in ('lifts', 'machines', 'race', 'people'):
    try: MODELS.update(__import__(name).MODELS)
    except ModuleNotFoundError as e:
        if e.name != name: raise


def planes(a, cols):
    """Rows of small integers, easier to compress: every column as zigzag differences from the row above, then byte by byte (all low bytes first). Undone by www/src/world/nature/planes.js."""
    a = a.reshape(-1, cols); a = a.view(f'<u{a.itemsize}'); w = a.itemsize * 8; d = np.diff(a.astype(np.int64), axis=0, prepend=0); d = (d + (1 << w - 1)) % (1 << w) - (1 << w - 1); z = ((d << 1) ^ (d >> 63)).astype(f'<u{a.itemsize}'); return np.frombuffer(z.view('u1').reshape(len(a), -1).T.tobytes(), 'u1')


def pack(models):
    """Little-endian blob, every array stored as planes(): pos i16x3 (scaled per model) + pad, normal i8x4, uv f32x2 -> f16x2, tint u8x4 (sqrt rgb, AO), mat u8x4, index u16."""
    head, blobs, off = {}, [], 0
    def put(a):
        nonlocal off
        b = a.tobytes(); b += b'\0' * (-len(b) % 4); o = off; blobs.append(b); off += len(b); return o
    for name, (A, anchors) in sorted(models.items()):
        p, n = A['pos'], len(A['pos']); s = float(max(np.abs(p).max(), np.abs(A['pose']).max() if 'pose' in A else 0)) / 32767; e = {'n': n, 'i': int(A['idx'].size), 's': s, 'a': anchors}
        o = dict(p=put(planes(np.round(p / s).astype('<i2'), 3)), q=put(planes(np.c_[np.round(A['nor'] * 127), np.zeros(n)].astype('i1'), 4)), u=put(planes(A['uv'].astype('<f2'), 2)),
                 t=put(planes(np.round(np.clip(np.c_[np.sqrt(A['tint'][:, :3]), A['tint'][:, 3]], 0, 1) * 255).astype('u1'), 4)), m=put(planes(np.round(np.c_[A['mat'][:, 0], np.clip(A['mat'][:, 1] * 127, 0, 255), A['mat'][:, 2] * 255, A['mat'][:, 3] * 8]).astype('u1'), 4)))
        assert n < 65536, name; o['x'] = put(planes(A['idx'].astype('<u2').ravel(), 1)); e['o'] = [o[k] for k in 'pqutmx'] + ([put(planes(np.round(A['pose'] / s).clip(-32767, 32767).astype('<i2'), 3))] if 'pose' in A else []); head[name] = e
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
    return np.array([len(h)], '<u4').tobytes() + h + b''.join(blobs)


if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True); only = set(sys.argv[1].split(',')) if len(sys.argv) > 1 else None; done = {}
    for name, fn in MODELS.items():
        for lod in ((0, 1, 2) if name.startswith('p_') else (0, 1)):
            key = f'{name}@{lod}'; f = f'{CACHE}/{key}.pkl'
            if (only is None or name in only) or not os.path.exists(f):
                t = time.time(); m = fn(lod)
                if m is None: continue
                m.bake(rays=36 if lod == 0 else 24); pickle.dump((m.arrays(), m.anchors), open(f, 'wb')); print(f'{key:18s} {m.n:6d} v {m.tris:6d} t  {time.time() - t:5.1f}s', flush=True)
            done[key] = pickle.load(open(f, 'rb'))
    raw = pack(done); z = gzip.compress(raw, 9, mtime=0); open(f'{OUT}/models.bin', 'wb').write(z); print(len(done), 'meshes', sum(len(a['idx']) for a, _ in done.values()), 'tris', len(raw) // 1024, 'KB raw', len(z) // 1024, 'KB gz')
