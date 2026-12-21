"""Chuẩn bị dữ liệu cho tools/clone-bench.mjs (chỉ chạy trên máy phát triển, không đưa ảnh vào Git).

python3 tools/clone_bench_prep.py <thư mục ra> [--p3]

- A = sample-thumb (assets/sample-thumb.jpg của repo), B = grace_hopper (ảnh mẫu đi kèm Matplotlib).
- Cặp bổ sung cho chế độ nhiều cặp: hai ảnh có trời xanh và hai ảnh gần như không có, lấy từ samples/poco.
- Resize Lanczos về cao 640 (học) và 360 (đo), RGBA 8 bit, alpha 255.
- Mặc định dùng thẳng mã sRGB làm dữ liệu LUT. Với --p3: giải mã sRGB → tuyến tính, đổi sang Display P3 bằng
  ma trận cố định, mã hoá lại theo đường truyền sRGB, làm tròn 8 bit (cách đo của các review).
- 7 LUT dải 1089×33 từ looks/. Ghi manifest.json gồm phiên bản, cách chuyển màu, kích thước và mã băm.
"""
import hashlib
import json
import os
import platform
import sys

import matplotlib
import numpy as np
import PIL
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
P3 = '--p3' in sys.argv
out = args[0] if args else 'clone-bench-data'
os.makedirs(out, exist_ok=True)

POCO = os.path.join(ROOT, 'samples', 'poco')
src = {
    'samp': os.path.join(ROOT, 'assets', 'sample-thumb.jpg'),
    'grace': os.path.join(matplotlib.get_data_path(), 'sample_data', 'grace_hopper.jpg'),
    'sky1': os.path.join(POCO, 'IMG_20260907_181841.jpg'),
    'sky2': os.path.join(POCO, 'IMG_20260912_160749.jpg'),
    'nosky1': os.path.join(POCO, 'IMG_20260912_171540.jpg'),
    'nosky2': os.path.join(POCO, 'IMG_20260912_171751.jpg'),
}
M = np.array([[0.82259287, 0.17753395, 0.0], [0.03319951, 0.9667835, 0.0], [0.01708535, 0.07239572, 0.91030148]])


def to_p3(rgb):
    x = rgb.astype(np.float64) / 255
    lin = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
    p = np.clip(lin @ M.T, 0, 1)
    enc = np.where(p <= 0.0031308, p * 12.92, 1.055 * p ** (1 / 2.4) - 0.055)
    return np.clip(np.round(enc * 255), 0, 255).astype(np.uint8)


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


meta, files = {}, {}
for k, p in src.items():
    if not os.path.exists(p):
        print('Bỏ qua (không có):', p)
        continue
    files[k] = {'nguon': os.path.relpath(p, ROOT) if p.startswith(ROOT) else 'matplotlib:' + os.path.basename(p), 'sha256': sha(p)}
    im = Image.open(p).convert('RGB')
    for H in (640, 360):
        w, h = im.size
        im2 = im.resize((round(w * H / h), H), Image.LANCZOS) if h > H else im
        a = np.asarray(im2)
        if P3:
            a = to_p3(a)
        rgba = np.dstack([a, np.full(a.shape[:2], 255, np.uint8)]).tobytes()
        with open(os.path.join(out, f'{k}_{H}.rgba'), 'wb') as f:
            f.write(rgba)
        meta[f'{k}_{H}'] = [im2.size[0], im2.size[1]]
        files[k][f'rgba_{H}_sha256'] = hashlib.sha256(rgba).hexdigest()
for L in ['S1', 'S2', 'S3', 'X1', 'Icam', 'Gx7', 'OTTD_Matcha']:
    p = os.path.join(ROOT, 'looks', f'{L}.png')
    im = Image.open(p).convert('RGBA')
    assert im.size == (1089, 33), (L, im.size)
    with open(os.path.join(out, f'lut_{L}.rgba'), 'wb') as f:
        f.write(im.tobytes())
    files['lut_' + L] = {'nguon': f'looks/{L}.png', 'sha256': sha(p)}
with open(os.path.join(out, 'meta.json'), 'w') as f:
    json.dump(meta, f)
manifest = {
    'chuyen_mau': 'sRGB → Display P3 (ma trận cố định, đường truyền sRGB)' if P3 else 'sRGB dùng thẳng',
    'resize': 'Lanczos, cao 640 (học) / 360 (đo)',
    'python': platform.python_version(), 'pillow': PIL.__version__, 'numpy': np.__version__, 'matplotlib': matplotlib.__version__,
    'kich_thuoc': meta, 'tep': files,
}
with open(os.path.join(out, 'manifest.json'), 'w') as f:
    json.dump(manifest, f, ensure_ascii=False, indent=1)
print('Đã chuẩn bị', out, '·', manifest['chuyen_mau'])
