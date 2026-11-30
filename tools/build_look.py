"""Nướng LUT từ công thức + xuất bảng so sánh và số đo.

python3 tools/build_look.py looks/S1.recipe.json <thư_mục_ra> [cfg.json để đo]
"""
import json, sys, os, glob
import numpy as np
from PIL import Image, ImageDraw
from colorlib import load, to_p3_encoded, to_srgb_encoded
from lookengine import bake_lut, apply_lut, write_cube

recipe_path, outdir = sys.argv[1], sys.argv[2]
os.makedirs(outdir, exist_ok=True)
r = json.load(open(recipe_path))
lut = bake_lut(r)
write_cube(lut, os.path.join(os.path.dirname(recipe_path), f"{r['id']}.cube"), r['ten'])

# PNG cho app: 33 lát xếp ngang (33*33 x 33), lát = B, x = R, y = G
n = lut.shape[0]
strip = np.concatenate([lut[b] for b in range(n)], axis=1)
Image.fromarray((strip * 255 + 0.5).astype(np.uint8)).save(
    os.path.join(os.path.dirname(recipe_path), f"{r['id']}.png"))

fs = [f for f in sorted(glob.glob('samples/poco/*')) if not f.endswith('.gitkeep')]
pairs = []
for f in fs:
    rgb, prof = load(f, 900)
    p3 = to_p3_encoded(rgb, prof)
    out = apply_lut(p3, lut)
    pairs.append((os.path.basename(f), to_srgb_encoded(p3), to_srgb_encoded(out), out))
    # lưu bản kết quả P3 để đo lại
    Image.fromarray((out * 255 + .5).astype(np.uint8)).save(os.path.join(outdir, 'p3_' + os.path.splitext(os.path.basename(f))[0] + '.png'))

# Bảng so sánh: mỗi hàng = trước | sau
W = 600
def tile(a):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)); im.thumbnail((W, W)); return im
for k in range(0, len(pairs), 6):
    chunk = pairs[k:k + 6]
    tiles = [(tile(b), tile(a), name) for name, b, a, _ in chunk]
    H = max(t[0].size[1] for t in tiles)
    sheet = Image.new('RGB', (2 * W + 30, len(tiles) * (H + 24)), (24, 24, 24))
    d = ImageDraw.Draw(sheet)
    for i, (b, a, name) in enumerate(tiles):
        y = i * (H + 24)
        sheet.paste(b, (10, y + 18)); sheet.paste(a, (20 + W, y + 18))
        d.text((10, y + 4), f'GOC  {name}', fill=(220, 220, 220)); d.text((20 + W, y + 4), f"{r['ten']}", fill=(255, 200, 120))
    sheet.save(os.path.join(outdir, f'so_sanh_{k // 6 + 1}.jpg'), quality=88)
print('LUT', lut.shape, 'xong ->', outdir)
