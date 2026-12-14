"""Bảng màu nhẹ cho Icam (looks/Icam.png + Icam.cube).

Phần chính của Icam là xử lý theo vùng (js/icam.js + localTone trong js/gl.js); bảng màu chỉ
thêm "chất" chung, nên phải rất nhẹ và không được đổi sắc màu. Rút ra khi đo ảnh máy ảnh thường
ban ngày / trong nhà (độ sáng, độ đậm theo nhóm màu – Oklab):
  - trắng giữ trắng, xám không ám màu (ám màu do lưới theo vùng lo, theo độ sáng từng vùng)
  - vùng tối hơi sâu (chân tông), vùng giữa giữ nguyên
  - không xoay sắc: lá vẫn xanh lá, đỏ vẫn đỏ, da giữ độ đậm
  - trời xanh đậm thêm chút, màu nhạt (không phải da) tươi lên rất ít

Miền vào/ra: Display P3 (đường cong sRGB) như mọi bảng màu của STL.
Chạy: python3 tools/icam_lut.py
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from lookengine import write_cube  # noqa: E402
from render import write_png_strip  # noqa: E402

N = 33
ROOT = os.path.join(os.path.dirname(__file__), '..', 'looks')

P3_TO_SRGB = np.array([[1.224940, -0.224940, 0.0], [-0.042057, 1.042057, 0.0], [-0.019638, -0.078636, 1.098274]])
SRGB_TO_P3 = np.linalg.inv(P3_TO_SRGB)
M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])


def eotf(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def oetf(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


def to_lab(lin_srgb):
    return np.cbrt(lin_srgb @ M1.T) @ M2.T


def from_lab(lab):
    l = lab @ np.linalg.inv(M2).T
    return (l ** 3) @ np.linalg.inv(M1).T


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def build():
    g = np.linspace(0, 1, N)
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    p3 = np.stack([R, G, B], -1)
    lab = to_lab(eotf(p3) @ P3_TO_SRGB.T)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b)
    h = np.arctan2(b, a)
    # chân tông: vùng tối sâu thêm chút (đen vẫn là đen, từ giữa trở lên không đổi)
    L2 = L - 0.022 * sm(0.0, 0.12, L) * (1 - sm(0.18, 0.5, L))
    # độ đậm: trời xanh (sắc ~ -105°) +6%; màu nhạt khác +3% (trừ vùng da 20°..70°); không xoay sắc
    hd = np.degrees(h)
    sky = np.exp(-((hd + 105) / 18) ** 2)
    skin = np.exp(-((hd - 45) / 25) ** 2)
    k = 1 + 0.06 * sky * sm(0.02, 0.06, C) + 0.03 * (1 - skin) * (1 - sm(0.06, 0.14, C)) * sm(0.01, 0.03, C)
    # gần trắng / gần đen: giữ nguyên hẳn
    k = 1 + (k - 1) * sm(0.08, 0.2, L) * (1 - sm(0.94, 0.99, L))
    out = from_lab(np.stack([L2, C * k * np.cos(h), C * k * np.sin(h)], -1)) @ SRGB_TO_P3.T
    lut = oetf(out)
    # điểm trắng và đen tuyệt đối khớp đúng
    lut[-1, -1, -1] = 1.0
    lut[0, 0, 0] = 0.0
    return lut


if __name__ == '__main__':
    lut = build()
    write_cube(lut, os.path.join(ROOT, 'Icam.cube'), 'Icam')
    write_png_strip(lut, os.path.join(ROOT, 'Icam.png'))
    print('đã ghi looks/Icam.cube, looks/Icam.png')
