"""Composes the 28-MAKTAB icon set from the 3D render (crest.png, transparent, 2048²).
   python3 scripts/brand/compose-icons.py <crest.png> <out-dir>   (see scripts/brand/README.md)"""
import base64, io, math, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops

SRC = Image.open(sys.argv[1]).convert('RGBA')
crest = SRC.crop(SRC.getbbox())
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)

def gradient_bg(size):
    """Brand blue: light from the top left, deep navy at the bottom right, a soft glow behind the crest."""
    w = h = size
    base = Image.new('RGB', (w, h))
    px = base.load()
    c0, c1, c2 = (72, 132, 255), (28, 79, 216), (8, 26, 92)
    for y in range(h):
        for x in range(w):
            t = min(1.0, max(0.0, (x * 0.45 + y * 0.85) / (w * 1.3)))
            if t < 0.5:
                k = t / 0.5
                col = tuple(int(c0[i] + (c1[i] - c0[i]) * k) for i in range(3))
            else:
                k = (t - 0.5) / 0.5
                col = tuple(int(c1[i] + (c2[i] - c1[i]) * k) for i in range(3))
            px[x, y] = col
    img = base.convert('RGBA')
    glow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(glow)
    r = int(w * 0.36)
    cx, cy = w // 2, int(h * 0.47)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(120, 175, 255, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(w * 0.12))
    img.alpha_composite(glow)
    # Gentle vignette.
    vig = Image.new('L', (w, h), 0)
    dv = ImageDraw.Draw(vig)
    dv.ellipse((-w * 0.25, -h * 0.25, w * 1.25, h * 1.25), fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(w * 0.12))
    dark = Image.new('RGBA', (w, h), (2, 8, 40, 110))
    dark.putalpha(ImageChops.invert(vig).point(lambda v: v * 110 // 255))
    img.alpha_composite(dark)
    return img

def placed(size, max_radius_frac=None, height_frac=None, cy_frac=0.5, shadow=True):
    """The crest on a transparent canvas: by height, or so that no pixel is farther than max_radius from the centre."""
    w, h = crest.size
    if height_frac:
        k = size * height_frac / h
    else:
        a = crest.split()[3].resize((w // 8, h // 8))
        ap = a.load()
        cx, cy = w / 2, h / 2
        far = max(math.hypot((x * 8 + 4) - cx, (y * 8 + 4) - cy) for y in range(a.size[1]) for x in range(a.size[0]) if ap[x, y] > 40)
        k = size * max_radius_frac / far
    cw, ch = max(1, round(w * k)), max(1, round(h * k))
    c = crest.resize((cw, ch), Image.LANCZOS)
    layer = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ox, oy = (size - cw) // 2, int(size * cy_frac - ch / 2)
    if shadow:
        sh = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        alpha = c.split()[3].point(lambda v: v * 115 // 255)
        sh.paste(Image.new('RGBA', (cw, ch), (2, 10, 45, 255)), (ox, oy + int(size * 0.028)), alpha)
        sh = sh.filter(ImageFilter.GaussianBlur(size * 0.024))
        layer.alpha_composite(sh)
    layer.alpha_composite(c, (ox, oy))
    return layer

def rounded(img, radius_frac=0.2235):
    size = img.size[0]
    mask = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius=int(size * 4 * radius_frac), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = img.copy()
    out.putalpha(ImageChops.multiply(out.split()[3], mask))
    return out

def save(img, name, size=None, mode='RGBA'):
    im = img if size is None else img.resize((size, size), Image.LANCZOS)
    if mode == 'RGB':
        im = im.convert('RGB')
    im.save(f'{OUT}/{name}', optimize=True)
    return im

BIG = 1024
bg = gradient_bg(BIG)
# Full-bleed app icon (iOS, Expo, apple-touch): crest at ~80 % of the height.
full = bg.copy()
full.alpha_composite(placed(BIG, height_frac=0.8, cy_frac=0.5))
save(full, 'icon.png', mode='RGB')
save(full, 'apple-touch-icon.png', 180, mode='RGB')
# Rounded tile (browser tabs, PWA «any», the site header).
tile = rounded(full)
save(tile, 'icon-512.png', 512)
save(tile, 'icon-192.png', 192)
# Small sizes: a bigger crest so the shield and «28» stay readable.
small = bg.copy()
small.alpha_composite(placed(BIG, height_frac=0.93, cy_frac=0.5, shadow=False))
small_tile = rounded(small)
save(small_tile, 'favicon-32.png', 32)
save(small_tile, 'favicon-48.png', 48)
save(tile, 'app-icon-160.png', 160)
# Maskable (PWA): everything inside the 80 % safe circle.
mask_full = bg.copy()
mask_full.alpha_composite(placed(BIG, max_radius_frac=0.4, cy_frac=0.5))
save(mask_full, 'maskable-512.png', 512, mode='RGB')
# Android adaptive icon: foreground inside the 66/108 safe circle, background image, monochrome (themed icons).
fg = placed(BIG, max_radius_frac=0.3, cy_frac=0.5)
save(fg, 'adaptive-icon.png')
save(bg, 'adaptive-bg.png', mode='RGB')
mono = placed(BIG, max_radius_frac=0.3, cy_frac=0.5, shadow=False)
white = Image.new('RGBA', mono.size, (255, 255, 255, 0))
white.putalpha(mono.split()[3])
save(white, 'adaptive-monochrome.png')
# Splash: the crest alone (on the app's navy splash background).
save(placed(BIG, height_frac=0.92, cy_frac=0.5, shadow=False), 'splash-icon.png')
# SVG wrapper for /icon.svg (links that ask for the SVG get the same 3D tile).
buf = io.BytesIO()
tile.resize((160, 160), Image.LANCZOS).quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(buf, 'PNG', optimize=True)
b64 = base64.b64encode(buf.getvalue()).decode()
open(f'{OUT}/icon.svg', 'w').write(
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 160 160" width="512" height="512">'
    '<title>28-Global maktab</title>'
    f'<image width="160" height="160" xlink:href="data:image/png;base64,{b64}" href="data:image/png;base64,{b64}"/></svg>\n'
)
# The crest alone (transparent) for artwork made elsewhere (Telegram bot avatars and banners).
c3 = crest.resize((round(crest.size[0] * 820 / crest.size[1]), 820), Image.LANCZOS)
c3.save(f'{OUT}/crest-3d.png', optimize=True)
# Preview sheet.
sheet = Image.new('RGB', (1500, 560), (240, 243, 250))
sheet.paste(full.convert('RGB').resize((512, 512), Image.LANCZOS), (16, 24))
circ = Image.new('L', (360, 360), 0)
ImageDraw.Draw(circ).ellipse((0, 0, 359, 359), fill=255)
adaptive = bg.copy(); adaptive.alpha_composite(fg)
sheet.paste(adaptive.convert('RGB').resize((360, 360), Image.LANCZOS), (560, 24), circ)
sq = rounded(adaptive.resize((360, 360), Image.LANCZOS), 0.3)
sheet.paste(sq, (560, 190 + 10) if False else (940, 24), sq)
for i, s in enumerate((192, 96, 48, 32)):
    t = tile.resize((s, s), Image.LANCZOS)
    sheet.paste(t, (560 + sum((192, 96, 48, 32)[:i]) + i * 30, 410), t)
sheet.save(f'{OUT}/preview-sheet.png')
print('done')
