"""Last step of a bake: the files of assets/maps in the formats the game ships. Safe to run again on maps that are already packed.
    python tools/geo/pack.py [ids]        needs numpy, pillow and node
  *_h.bin          gzip residuals -> www/src/core/heightcodec.js (tools/geo/heights.mjs)
  near_masks.png   -> near_masks.bin, same codec: the three 32-level planes one above the other
  near_aux.png     -> near_sky.webp, its blue channel (sky visibility); the direction of the runs is not used by the game
  far_masks.png    -> far_masks.webp, lossless      far_color.jpg -> far_color.webp
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
MAPS = os.path.join(HERE, "..", "..", "www", "assets", "maps")
LEVELS = 32


def node(*args):
    return subprocess.run(["node", os.path.join(HERE, "heights.mjs"), *map(str, args)], check=True, capture_output=True).stdout


def read_ints(file, w, h):
    """Integers of a height or mask file in either format."""
    return np.frombuffer(node("--raw", file, w, h), np.int32).reshape(h, w).astype(np.int64)


def read_masks(d, m):
    """near_masks as floats 0..1, h x w x 3."""
    n = m["near"]
    if n["masks"].endswith(".png"):
        return np.asarray(Image.open(f"{d}/{n['masks']}").convert("RGB")).astype(float) / 255
    w, h = n["maskSize"]
    return np.moveaxis(read_ints(f"{d}/{n['masks']}", w, h * 3).reshape(3, h, w), 0, 2) / (LEVELS - 1)


def pack(name):
    d = os.path.join(MAPS, name)
    before = sum(os.path.getsize(f"{d}/{f}") for f in os.listdir(d))
    print(node(name).decode(), end="")
    m = json.load(open(f"{d}/map.json", encoding="utf-8"))
    near, far = m["near"], m["far"]
    old = []
    if near["masks"].endswith(".png"):
        a = np.asarray(Image.open(f"{d}/{near['masks']}").convert("RGB"))
        q = np.rint(a / 255 * (LEVELS - 1)).astype(np.int32)
        with tempfile.NamedTemporaryFile() as t:
            np.concatenate([q[:, :, k] for k in range(3)]).tofile(t.name)
            node("--encode", t.name, a.shape[1], a.shape[0] * 3, f"{d}/near_masks.bin")
        old.append(near["masks"]); near.update(masks="near_masks.bin", maskSize=[a.shape[1], a.shape[0]])
    if "aux" in near:
        Image.open(f"{d}/{near['aux']}").convert("RGB").getchannel("B").convert("RGB").save(f"{d}/near_sky.webp", quality=90, method=6)
        old.append(near.pop("aux")); near["sky"] = "near_sky.webp"
    if far["masks"].endswith(".png"):
        Image.open(f"{d}/{far['masks']}").convert("RGB").save(f"{d}/far_masks.webp", lossless=True, quality=100, method=6)
        old.append(far["masks"]); far["masks"] = "far_masks.webp"
    if far["color"].endswith(".jpg"):
        Image.open(f"{d}/{far['color']}").convert("RGB").save(f"{d}/far_color.webp", quality=82, method=6)
        old.append(far["color"]); far["color"] = "far_color.webp"
    with open(f"{d}/map.json.new", "w", encoding="utf-8") as f:
        json.dump(m, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(f"{d}/map.json.new", f"{d}/map.json")
    for f in old:
        os.remove(f"{d}/{f}")
    print(f"{name}: {before / 1e6:.2f} -> {sum(os.path.getsize(f'{d}/{f}') for f in os.listdir(d)) / 1e6:.2f} MB")


if __name__ == "__main__":
    for n in sys.argv[1:] or sorted(os.listdir(MAPS)):
        pack(n)
