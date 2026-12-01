"""Intro frames (render-intro.mjs) → mobile/assets/intro/crest-spin.webp (a 6-column sheet) and crest-spin.json, the
   numbers the app reads (components/Intro.tsx).
   python3 scripts/brand/compose-intro.py <frames-dir> <out-dir>      (CELL=480: the size of one frame in the sheet)
   Also writes <frames-dir>/strip.png, a few frames side by side to look at."""
import glob, json, os, sys
from PIL import Image

frames = [Image.open(f).convert('RGBA') for f in sorted(glob.glob(os.path.join(sys.argv[1], 'f*.png')))]
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
CELL, COLS = int(os.environ.get('CELL', 480)), 6
boxes = [f.getbbox() for f in frames]
u = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
side = max(u[2] - u[0], u[3] - u[1]) + 16
cx, cy = (u[0] + u[2]) / 2, (u[1] + u[3]) / 2
crop = (round(cx - side / 2), round(cy - side / 2), round(cx + side / 2), round(cy + side / 2))
rows = (len(frames) + COLS - 1) // COLS
sheet = Image.new('RGBA', (CELL * COLS, CELL * rows), (0, 0, 0, 0))
cells = [f.crop(crop).resize((CELL, CELL), Image.LANCZOS) for f in frames]
for i, c in enumerate(cells):
    sheet.alpha_composite(c, ((i % COLS) * CELL, (i // COLS) * CELL))
sheet.save(os.path.join(out, 'crest-spin.webp'), 'WEBP', quality=86, method=6)
rest = cells[0].getbbox()
meta = {
    'frames': len(frames), 'cols': COLS, 'rows': rows, 'cell': CELL,
    # The crest at rest inside a cell: its height and how far its centre is from the cell's centre (px).
    'restHeight': rest[3] - rest[1],
    'restDx': (rest[0] + rest[2]) / 2 - CELL / 2,
    'restDy': (rest[1] + rest[3]) / 2 - CELL / 2,
}
with open(os.path.join(out, 'crest-spin.json'), 'w') as f:
    # One line, as the repository's formatter (Biome) writes it.
    f.write('{ ' + ', '.join(f'{json.dumps(k)}: {json.dumps(v)}' for k, v in meta.items()) + ' }\n')
print(json.dumps(meta))
print('sheet bytes:', os.path.getsize(os.path.join(out, 'crest-spin.webp')))
strip = Image.new('RGB', (CELL * 6 // 2, CELL // 2), (6, 21, 46))
for i, k in enumerate(round(j * (len(cells) - 1) / 5) for j in range(6)):
    strip.paste(cells[k].resize((CELL // 2, CELL // 2), Image.LANCZOS), (i * CELL // 2, 0), cells[k].resize((CELL // 2, CELL // 2), Image.LANCZOS))
strip.save(os.path.join(sys.argv[1], 'strip.png'))
