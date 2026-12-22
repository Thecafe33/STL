"""Đóng gói tiên nghiệm màu cho bộ học Clone LUT: python3 tools/build-lut-prior.py

Mỗi LUT 33³ trong looks/ được lấy ở lưới 9³ dưới dạng độ lệch so với ảnh gốc, 8 bit có dấu (±1 → ±127).
Bộ học dùng trung bình và hiệp phương sai của các LUT này để đoán màu mà cặp ảnh học không có.
Kèm tên họ màu: bộ thử phải loại cả họ của LUT đang thử (xem tools/clone-bench.mjs), nếu không là chấm bài đã biết đáp án.
"""
import base64
import glob
import json
import os
import re

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAMILIES = [(r'Gx7', 'Gx7'), (r'X1|X2|Xs|Icam', 'X'), (r'OTTD', 'OTTD'), (r'P4', 'P4'), (r'O1', 'O1'), (r'S\d', 'S'), (r'J\d', 'J'), (r'I\d', 'I')]
G = 9
names, fams, rows = [], [], []
g = np.arange(G) / (G - 1)
B, Gr, R = np.meshgrid(g, g, g, indexing='ij')
ident = np.stack([R, Gr, B], -1)
for p in sorted(glob.glob(os.path.join(ROOT, 'looks', '*.png'))):
    im = Image.open(p)
    if im.size != (1089, 33):
        continue
    a = np.asarray(im.convert('RGB')).astype(float) / 255            # hàng = G, cột = B*33 + R
    cube = a.reshape(33, 33, 33, 3).transpose(1, 0, 2, 3)[::4, ::4, ::4]  # [B][G][R]
    name = os.path.basename(p)[:-4]
    names.append(name)
    fams.append(next((f for r, f in FAMILIES if re.match(r, name)), name))
    rows.append(np.clip(np.round((cube - ident) * 127), -127, 127).astype(np.int8).reshape(-1))
# họ “chỉnh cơ bản”: từng thanh trượt riêng lẻ (sáng, tương phản, gamma, đậm nhạt, ấm lạnh, tông màu, nâng tối) – nhiều cặp ảnh chỉ chỉnh như vậy
LUMA = np.array([0.2627, 0.678, 0.0593])
L = ident @ LUMA
def sat(x, k):
    l = (x @ LUMA)[..., None]
    return l + (x - l) * k
BASIC = {
    'gamma+': ident ** 0.65, 'gamma-': ident ** 1.5, 'sang+': ident * 1.3, 'sang-': ident * 0.75,
    'tp+': 0.5 + (ident - 0.5) * 1.35, 'tp-': 0.5 + (ident - 0.5) * 0.7, 'nang_toi': 0.12 + ident * 0.88, 'ha_sang': ident * 0.88,
    'dam+': sat(ident, 1.5), 'dam-': sat(ident, 0.5), 'den_trang': sat(ident, 0),
    'am': ident * [1.15, 1.0, 0.8], 'lanh': ident * [0.85, 1.0, 1.15], 'xanh': ident * [0.94, 1.08, 0.94], 'tim': ident * [1.06, 0.9, 1.06],
}
for k, v in BASIC.items():
    names.append('~' + k)
    fams.append('~')
    rows.append(np.clip(np.round((np.clip(v, 0, 1) - ident) * 127), -127, 127).astype(np.int8).reshape(-1))
data = base64.b64encode(np.stack(rows).tobytes()).decode()
with open(os.path.join(ROOT, 'js', 'lutprior.js'), 'w', encoding='utf-8') as f:
    f.write('// Tạo bằng tools/build-lut-prior.py – không sửa tay. Độ lệch của thư viện màu so với ảnh gốc, lưới 9³, int8 ±127.\n')
    f.write('const b = atob(DATA()), d = new Int8Array(b.length); for (let i = 0; i < b.length; i++) d[i] = b.charCodeAt(i);\n')
    f.write(f'export default {{ g: {G}, names: {json.dumps(names)}, fams: {json.dumps(fams)}, d }};\n')
    f.write(f"function DATA() {{ return '{data}'; }}\n")
print(len(names), 'LUT,', os.path.getsize(os.path.join(ROOT, 'js', 'lutprior.js')), 'byte')
