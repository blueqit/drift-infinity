# Generates PWA icons (run: python3 tools/make_icons.py)
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import math, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')
os.makedirs(OUT, exist_ok=True)

def render(size, maskable=False):
    S = size * 4
    img = Image.new('RGB', (S, S), (11, 13, 18))
    d = ImageDraw.Draw(img)
    # radial-ish background
    for r in range(S // 2, 0, -4):
        t = r / (S / 2)
        c = (int(11 + 30 * (1 - t) ** 2), int(13 + 18 * (1 - t) ** 2), int(18 + 10 * (1 - t) ** 2))
        d.ellipse([S / 2 - r * 1.2, S / 2 - r, S / 2 + r * 1.2, S / 2 + r], fill=c)
    scale = 0.235 if maskable else 0.29
    cx, cy = S / 2, S / 2 + (S * 0.02)
    pts = []
    for i in range(721):
        a = i / 720 * 2 * math.pi
        den = 1 + math.sin(a) ** 2
        x = math.cos(a) / den
        y = math.sin(a) * math.cos(a) / den
        pts.append((cx + x * S * scale * 1.35, cy + y * S * scale * 1.35))
    glow = Image.new('RGB', (S, S), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    w = int(S * 0.075)
    gd.line(pts, fill=(255, 110, 30), width=int(w * 1.8), joint='curve')
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.03))
    from PIL import ImageChops
    img = ImageChops.add(img, glow.point(lambda v: int(v * 0.6)))
    d = ImageDraw.Draw(img)
    # tyre-track infinity: dark core with orange-to-amber gradient rim
    d.line(pts, fill=(255, 107, 26), width=w, joint='curve')
    inner = [(p[0], p[1]) for p in pts]
    d.line(inner, fill=(255, 176, 32), width=int(w * 0.45), joint='curve')
    # tread marks
    for i in range(0, 720, 18):
        x0, y0 = pts[i]; x1, y1 = pts[i + 1]
        ang = math.atan2(y1 - y0, x1 - x0) + math.pi / 2
        l = w * 0.32
        d.line([(x0 - math.cos(ang) * l, y0 - math.sin(ang) * l), (x0 + math.cos(ang) * l, y0 + math.sin(ang) * l)], fill=(120, 40, 5), width=max(2, int(w * 0.09)))
    img = img.resize((size, size), Image.LANCZOS)
    return img

for s in (192, 512):
    render(s).save(os.path.join(OUT, f'icon-{s}.png'))
render(512, True).save(os.path.join(OUT, 'maskable-512.png'))
render(192, True).save(os.path.join(OUT, 'maskable-192.png'))
render(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
render(32).save(os.path.join(OUT, 'favicon-32.png'))
print('ok')
