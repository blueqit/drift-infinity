# Packs MapSynth (https://github.com/xirtus/Matsynth, MPL-2.0) texture sets into the
# game's shipped format. Per set and size: <name>_a.webp (albedo, gamma-2 encoded,
# mean colour calibrated to the game's palette), <name>_d.webp (R,G = OpenGL
# tangent normal xy, B = height), <name>_r.jpg (roughness, grey).
# Usage: python3 tools/make_textures.py /tmp/ms  (writes tex/512 and tex/256)
import sys, json, os
import numpy as np
from PIL import Image
SRC = sys.argv[1] if len(sys.argv) > 1 else '/tmp/ms'
ROOT = os.path.join(os.path.dirname(__file__), '..', 'tex')
# game slot <- MapSynth set, linear mean target (from tests/texcal.mjs: procedural means)
SETS = {
  'grass':  ('grass_ground',   [0.1945, 0.2674, 0.0746]),
  'forest': ('forest_leaves_03', [0.2919, 0.1854, 0.0795]),
  'dirt':   ('red_dirt_mud_01', [0.5005, 0.3829, 0.2674]),
  'gravel': ('gravel_stones',  [0.3279, 0.3047, 0.2743]),
  'rock':   ('rock_wall_08',   [0.4094, 0.3967, 0.3661]),
  'sand':   ('coast_sand_01',  [0.7057, 0.5861, 0.4222]),
  'bark':   ('pine_bark',      [0.2521, 0.1854, 0.1289]),
}
CONTRAST = {'grass': 0.8, 'forest': 0.9, 'sand': 0.9}
def load(p, mode='RGB'):
    return np.asarray(Image.open(p).convert(mode)).astype(np.float32) / 255.0
total = 0
for size, q in ((512, 82), (256, 80)):
    out = os.path.join(ROOT, str(size)); os.makedirs(out, exist_ok=True)
    for slot, (ms, target) in SETS.items():
        b = os.path.join(SRC, ms + '_')
        a = load(b + 'diff_512.png')
        lin = a * a
        mean = lin.reshape(-1, 3).mean(0)
        lum = lin.mean(-1, keepdims=True); lm = lum.mean()
        k = CONTRAST.get(slot, 1.0)
        lin = lm + (lin - lm) * k if False else lin
        lin = lin * (np.array(target) / mean)
        # contrast around the mean (keeps calibrated mean)
        lin = np.array(target) + (lin - np.array(target)) * k
        enc = np.sqrt(np.clip(lin, 0, 1))
        n = load(b + 'nor_gl_512.png')
        h = load(b + 'disp_512.png', 'L')
        r = load(b + 'rough_512.png', 'L')
        h = (h - h.min()) / max(1e-6, h.max() - h.min())
        d = np.dstack([n[..., 0], n[..., 1], h])
        def save(arr, name, fmt, mode='RGB', qq=q):
            im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), mode)
            if size != 512: im = im.resize((size, size), Image.LANCZOS)
            p = os.path.join(out, name)
            if fmt == 'webp': im.save(p, 'WEBP', quality=qq, method=6)
            else: im.save(p, 'JPEG', quality=qq, optimize=True)
            return os.path.getsize(p)
        s = save(enc, slot + '_a.webp', 'webp') + save(d, slot + '_d.webp', 'webp', qq=q + 6)
        rs = r if size == 256 else r
        im = Image.fromarray((r * 255 + 0.5).astype(np.uint8), 'L').resize((size // 2, size // 2), Image.LANCZOS)
        rp = os.path.join(out, slot + '_r.jpg'); im.save(rp, 'JPEG', quality=80, optimize=True); s += os.path.getsize(rp)
        total += s
        print(size, slot, s)
print('total', total)
