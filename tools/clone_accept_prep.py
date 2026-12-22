"""Chuẩn bị tập nghiệm thu Clone LUT: python3 tools/clone_accept_prep.py <thư mục ra> [thư mục LUT ngoài .cube/.3dl]

Tải 120 cảnh trong tools/clone-accept-canh.json (kiểm SHA-256), đổi về Display P3 như clone_bench_prep.py --p3, cao 640 / 360.
Ảnh chỉ nằm trên máy phát triển. Nếu có ai-edge-litert thì tạo mặt nạ da bằng ai/selfie_multiclass.tflite (mask_<id>.bin, cao 360).
LUT ngoài (không thuộc looks/) đưa về 33³ và chỉ dùng để đo.
"""
import glob
import hashlib
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out, ext = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
os.makedirs(out + '/jpg', exist_ok=True)
M = np.array([[0.82259287, 0.17753395, 0.0], [0.03319951, 0.9667835, 0.0], [0.01708535, 0.07239572, 0.91030148]])
scenes = json.load(open(os.path.join(ROOT, 'tools', 'clone-accept-canh.json'), encoding='utf-8'))['canh']


def to_p3(a):
    x = a / 255.0
    lin = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
    p = np.clip(lin @ M.T, 0, 1)
    return np.clip(np.round(np.where(p <= 0.0031308, p * 12.92, 1.055 * p ** (1 / 2.4) - 0.055) * 255), 0, 255).astype(np.uint8)


def fetch(s):
    p = f"{out}/jpg/{s['id']}.jpg"
    if not os.path.exists(p):
        with urllib.request.urlopen(f"https://open-images-dataset.s3.amazonaws.com/test/{s['id']}.jpg", timeout=60) as r, open(p, 'wb') as f:
            f.write(r.read())
    assert hashlib.sha256(open(p, 'rb').read()).hexdigest() == s['sha256'], s['id']
    return p


with ThreadPoolExecutor(8) as ex:
    paths = list(ex.map(fetch, scenes))
seg = None
try:
    from ai_edge_litert.interpreter import Interpreter
    seg = Interpreter(os.path.join(ROOT, 'ai', 'selfie_multiclass.tflite'))
    seg.allocate_tensors()
except ImportError:
    print('Không có ai-edge-litert: bỏ qua mặt nạ da')
meta = {}
for s, p in zip(scenes, paths):
    im = Image.open(p).convert('RGB')
    for H in (640, 360):
        w, h = im.size
        m = im.resize((round(w * H / h), H), Image.LANCZOS) if h > H else im
        a = to_p3(np.asarray(m))
        np.dstack([a, np.full(a.shape[:2], 255, np.uint8)]).tofile(f"{out}/{s['id']}_{H}.rgba")
        meta[f"{s['id']}_{H}"] = m.size
    if seg and s['nhom'] == 'face':
        seg.set_tensor(seg.get_input_details()[0]['index'], (np.asarray(im.resize((256, 256), Image.BILINEAR), np.float32) / 255)[None])
        seg.invoke()
        q = seg.get_tensor(seg.get_output_details()[0]['index'])[0]
        e = np.exp(q - q.max(-1, keepdims=True))
        skin = (e / e.sum(-1, keepdims=True))[..., 2:4].sum(-1)      # 2 = da người, 3 = da mặt
        (np.asarray(Image.fromarray((skin * 255).astype(np.uint8)).resize(m.size, Image.BILINEAR)) > 178).astype(np.uint8).tofile(f"{out}/mask_{s['id']}.bin")
for f in glob.glob(os.path.join(ROOT, 'looks', '*.png')):
    im = Image.open(f)
    if im.size == (1089, 33):
        open(f"{out}/lut_{os.path.basename(f)[:-4]}.rgba", 'wb').write(im.convert('RGBA').tobytes())


def ext_lut(f):
    rows, n, grid = [], 0, None
    for ln in open(f, encoding='utf-8', errors='ignore'):
        t = ln.split()
        if t and t[0] == 'LUT_3D_SIZE':
            n = int(t[1])
        try:
            v = [float(x) for x in t]
        except ValueError:
            continue
        if len(v) == 3:
            rows.append(v)
        elif len(v) > 3 and grid is None:
            grid = v
    a = np.array(rows)
    if f.lower().endswith('.3dl'):   # B chạy nhanh nhất
        n = len(grid)
        a = a.reshape(n, n, n, 3).transpose(2, 1, 0, 3) / (2 ** int(np.ceil(np.log2(a.max() + 1))) - 1)
    else:
        a = a.reshape(n, n, n, 3)
    t = np.linspace(0, n - 1, 33)
    i = np.minimum(t.astype(int), n - 2)
    fr = t - i
    for ax in range(3):
        sh = [1] * 4
        sh[ax] = 33
        a = np.take(a, i, ax) * (1 - fr.reshape(sh)) + np.take(a, i + 1, ax) * fr.reshape(sh)
    r = np.clip(np.round(a.transpose(1, 0, 2, 3).reshape(33, 1089, 3) * 255), 0, 255).astype(np.uint8)
    return np.dstack([r, np.full(r.shape[:2], 255, np.uint8)])


n_ext = 0
for f in sorted(glob.glob(ext + '/*')) if ext else []:
    if f.lower().endswith(('.cube', '.3dl')):
        n_ext += 1
        a = ext_lut(f)
        a.tofile(f'{out}/lut_ngoai{n_ext}.rgba')
        near = min((np.abs(a[..., :3].astype(int) - np.fromfile(g, np.uint8).reshape(33, 1089, 4)[..., :3]).mean(), os.path.basename(g)) for g in glob.glob(out + '/lut_*.rgba') if 'ngoai' not in g)
        print(f'ngoai{n_ext} =', os.path.basename(f), '· gần nhất trong looks/:', near[1], round(near[0], 1))
json.dump(meta, open(out + '/meta.json', 'w'))
print(len(scenes), 'cảnh,', n_ext, 'LUT ngoài')
