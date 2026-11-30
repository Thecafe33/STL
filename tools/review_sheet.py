"""Bảng duyệt nhiều cột: gốc | các phiên bản. 
python3 tools/review_sheet.py out.jpg "36,24,33,27" nhan1=thu_muc1 nhan2=thu_muc2 ..."""
import sys, os, glob
import numpy as np
from PIL import Image, ImageDraw
from colorlib import load, to_p3_encoded, to_srgb_encoded

out, idxs, *vers = sys.argv[1:]
vers = [v.split('=', 1) for v in vers]
fs = [f for f in sorted(glob.glob('samples/poco/*')) if not f.endswith('.gitkeep')]
def srgb(a): return Image.fromarray((to_srgb_encoded(a) * 255 + .5).astype(np.uint8))
W = 400 if len(vers) >= 2 else 560
rows = []
for k in map(int, idxs.split(',')):
    rgb, prof = load(fs[k], 900)
    row = [srgb(to_p3_encoded(rgb, prof))]
    stem = os.path.splitext(os.path.basename(fs[k]))[0]
    for _, d in vers:
        row.append(srgb(np.asarray(Image.open(f'{d}/p3_{stem}.png'), float) / 255))
    for im in row: im.thumbnail((W, W))
    rows.append(row)
labels = ['GOC (Poco)'] + [v[0] for v in vers]
H = sum(r[0].size[1] + 28 for r in rows) + 10
c = Image.new('RGB', (len(labels) * (W + 10) + 10, H), (18, 18, 18)); d = ImageDraw.Draw(c); y = 10
for r in rows:
    for j, im in enumerate(r):
        d.text((10 + j * (W + 10), y), labels[j], fill=(255, 190, 110) if j == len(r) - 1 else (200, 200, 200))
        c.paste(im, (10 + j * (W + 10), y + 14))
    y += r[0].size[1] + 28
c.save(out, quality=90)
