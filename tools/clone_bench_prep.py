"""Chuẩn bị dữ liệu cho tools/clone-bench.mjs (chỉ chạy trên máy phát triển, không đưa ảnh vào Git).

python3 tools/clone_bench_prep.py <thư mục ra>

- sample-thumb: assets/sample-thumb.jpg của repo.
- grace_hopper: ảnh mẫu đi kèm Matplotlib (matplotlib/mpl-data/sample_data/grace_hopper.jpg).
- Resize Lanczos về cao 640 (học) và 360 (đo), RGBA 8 bit, không đổi hồ sơ màu (ảnh sRGB dùng thẳng như dữ liệu LUT).
- 7 LUT dải 1089×33 từ looks/.
"""
import json
import os
import sys

import matplotlib
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[1] if len(sys.argv) > 1 else 'clone-bench-data'
os.makedirs(out, exist_ok=True)
src = {
    'samp': os.path.join(ROOT, 'assets', 'sample-thumb.jpg'),
    'grace': os.path.join(matplotlib.get_data_path(), 'sample_data', 'grace_hopper.jpg'),
}
meta = {}
for k, p in src.items():
    im = Image.open(p).convert('RGB')
    for H in (640, 360):
        w, h = im.size
        im2 = im.resize((round(w * H / h), H), Image.LANCZOS) if h > H else im
        with open(os.path.join(out, f'{k}_{H}.rgba'), 'wb') as f:
            f.write(im2.convert('RGBA').tobytes())
        meta[f'{k}_{H}'] = im2.size
for L in ['S1', 'S2', 'S3', 'X1', 'Icam', 'Gx7', 'OTTD_Matcha']:
    im = Image.open(os.path.join(ROOT, 'looks', f'{L}.png')).convert('RGBA')
    assert im.size == (1089, 33), (L, im.size)
    with open(os.path.join(out, f'lut_{L}.rgba'), 'wb') as f:
        f.write(im.tobytes())
with open(os.path.join(out, 'meta.json'), 'w') as f:
    json.dump(meta, f)
print('Đã chuẩn bị', out, meta)
