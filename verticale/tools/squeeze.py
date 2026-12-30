"""Recompresses the gzip files of www/assets with Zopfli: same content to the byte, 3 to 5 % smaller. Run it last, after any bake of models:
python tools/squeeze.py        (needs `pip install zopfli`; the budget of a first visit is checked by tests/boot.test.mjs)"""
import gzip, os
import zopfli.gzip

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "www", "assets")
for d, _, files in os.walk(ASSETS):
    for f in files:
        p = os.path.join(d, f)
        b = open(p, "rb").read()
        if b[:2] != b"\x1f\x8b":
            continue
        raw = gzip.decompress(b)
        c = zopfli.gzip.compress(raw, numiterations=8)
        if len(c) < len(b) and gzip.decompress(c) == raw:
            with open(p + ".new", "wb") as o:
                o.write(c)
            os.replace(p + ".new", p)
            print(os.path.relpath(p, ASSETS), len(b), "->", len(c))
