"""Powder on the edge of the lens (www/assets/ui/frost.webp), shown by the interface when the avalanche is close: .danger in www/css/ui.css.
Out of focus, as anything that sticks to a lens: a blue-grey breath, whiter where the snow has packed, a few grains. Computed here: no source picture.
usage: python tools/ui/frost.py [out.webp]"""
import sys, pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 512, 288
rng = np.random.default_rng(11)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def noise(cell):
    g = rng.random((H // cell + 4, W // cell + 4)).astype(np.float32)
    return np.asarray(Image.fromarray(g).resize((g.shape[1] * cell, g.shape[0] * cell), Image.BICUBIC))[cell:cell + H, cell:cell + W]


y, x = np.mgrid[0:H, 0:W].astype(np.float32); x = (x + 0.5) / W * 2 - 1; y = (y + 0.5) / H * 2 - 1
r = (np.abs(x) ** 3 + np.abs(y) ** 3) ** (1 / 3)                              # 1 at the middle of each side, 1.26 in the corners
cloud = 0.44 * noise(80) + 0.32 * noise(32) + 0.24 * noise(12); cloud = (cloud - cloud.mean()) / cloud.std()
grains = Image.new('L', (W * 2, H * 2), 0); pen = ImageDraw.Draw(grains)
for _ in range(700):
    px, py = rng.random(2) * (W, H)
    if rng.random() < step(0.80, 1.16, r[int(py), int(px)]): d = rng.uniform(1.2, 5.0) ** 1.15; pen.ellipse([px * 2 - d, py * 2 - d, px * 2 + d, py * 2 + d], fill=int(rng.uniform(40, 170)))
grains = np.asarray(grains.filter(ImageFilter.GaussianBlur(2.6)).resize((W, H), Image.LANCZOS), np.float32) / 255

haze = 0.80 * step(0.70, 1.24, r + 0.05 * cloud)
white = np.clip(0.75 * step(0.92, 1.26, r + 0.085 * cloud) + 0.6 * grains, 0, 0.9)
a = 1 - (1 - haze) * (1 - white); back, front = np.array([118, 136, 158.]), np.array([232, 239, 246.])
rgb = (front * white[..., None] + back * (haze * (1 - white))[..., None]) / np.maximum(a, 1e-3)[..., None]; rgb = np.where(a[..., None] < 0.004, back, rgb)
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[2] / 'www/assets/ui/frost.webp'
Image.fromarray(np.dstack([rgb, a * 255]).clip(0, 255).astype(np.uint8), 'RGBA').save(out, quality=40, alpha_quality=70, method=6)
print(out, out.stat().st_size)
