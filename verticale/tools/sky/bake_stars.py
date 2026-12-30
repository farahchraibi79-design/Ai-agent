"""Night sky: naked-eye stars and the Milky Way from the d3-celestial data files (npm d3-celestial, BSD-3-Clause, Olaf Frohn; stars from XHIP).
stars.bin: per star Int16 ra (deg * 180), Int16 dec (deg * 360), Uint8 (mag + 2) * 30, Uint8 (bv + 0.5) * 100, brightest first.
milkyway.webp: 512 x 256, x = right ascension 0..360, y = declination +90 (top)..-90.  Usage: bake_stars.py <d3-celestial/data> <out folder>"""
import json, struct, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
src, out = sys.argv[1:3]
S = sorted(((f['properties']['mag'], float(f['properties']['bv'] or 0.6), *f['geometry']['coordinates']) for f in json.load(open(f'{src}/stars.6.json'))['features']))
S = [s for s in S if s[3] > -46]  # never rises above an Alpine horizon below that
with open(f'{out}/stars.bin', 'wb') as f:
    for m, bv, ra, dec in S: f.write(struct.pack('<hhBB', round((ra if ra < 180 else ra - 360) * 180), round(dec * 360), max(0, min(255, round((m + 2) * 30))), max(0, min(255, round((bv + 0.5) * 100)))))
W, H = 2048, 1024; acc = np.zeros((H, W), np.float32)
for i, f in enumerate(json.load(open(f'{src}/mw.json'))['features']):
    im = Image.new('L', (W, H)); d = ImageDraw.Draw(im); g = f['geometry']
    for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
        for k, ring in enumerate(poly):
            p = [(((x + 360) % 360) / 360 * W, (90 - y) / 180 * H) for x, y in ring]
            if max(q[0] for q in p) - min(q[0] for q in p) > W / 2:  # crosses ra = 0: draw twice
                for s in (0, W): d.polygon([(q[0] + (W if q[0] < W / 2 else 0) - s, q[1]) for q in p], fill=0 if k else 1)
            else: d.polygon(p, fill=0 if k else 1)
    acc += gaussian_filter(np.asarray(im, np.float32), 5, mode=('nearest', 'wrap'))
acc /= acc.max(); im = Image.fromarray((np.clip(acc, 0, 1) ** 1.2 * 255).astype(np.uint8)).resize((512, 256), Image.LANCZOS); im.save(f'{out}/milkyway.webp', quality=80); print(len(S), 'stars', acc.mean())
