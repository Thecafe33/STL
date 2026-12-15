"""Bảng màu Icam (looks/Icam.png + Icam.cube).

Phần theo vùng của Icam (js/icam.js + localTone trong js/gl.js) lo độ sáng chung, giãn / nén theo vùng và ám màu
ánh sáng; bảng màu này mang "chất" chung của ảnh máy ảnh thường, rút ra khi so ảnh ban ngày của máy ảnh thường với
ảnh STL (máy Android) – Oklab; bản 1.9 chỉnh theo 18 cặp chụp cùng cảnh, cùng lúc (máy ảnh thường đặt kiểu màu chuẩn):
  - tông: chân tối không bóp đen (phân vị 5% L ~0,21), vùng giữa và giữa-sáng thấp hơn rõ (trung vị ~0,60, 80% ~0,78),
    vai sáng giữ
  - độ đậm: vùng tối – giữa dịu hơn ~20% (màu điềm, không gắt), vùng sáng giữ
  - lá cây: sắc ngả vàng ấm (~120°), đậm vừa
  - trời xanh: sáng thoáng, đậm vừa (C ~0,07), sắc ~246°
  - đỏ: ngả cam nhẹ (~31°)
  - trung tính sáng: giữ như ảnh gốc (không kéo xanh lá / hồng)
  - trắng tuyệt đối vẫn trắng, đen vẫn đen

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


def curve(L):
    """Đường cong tông trên L (Oklab): chân tối giữ (không bóp đen), giữa và giữa-sáng hạ xuống, vai sáng giữ – nội suy đơn điệu."""
    xs = np.array([0.0, 0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92, 1.0])
    ys = np.array([0.0, 0.059, 0.183, 0.322, 0.465, 0.603, 0.765, 0.923, 1.0])
    d = np.diff(ys) / np.diff(xs)
    m = np.concatenate([[d[0]], (d[:-1] + d[1:]) / 2, [d[-1]]])
    for i in range(len(d)):
        if d[i] == 0:
            m[i] = m[i + 1] = 0
        else:
            a, b = m[i] / d[i], m[i + 1] / d[i]
            r = a * a + b * b
            if r > 9:
                t = 3 / np.sqrt(r)
                m[i], m[i + 1] = t * a * d[i], t * b * d[i]
    x = np.clip(L, 0, 1)
    i = np.clip(np.searchsorted(xs, x) - 1, 0, len(d) - 1)
    hh = xs[i + 1] - xs[i]
    t = (x - xs[i]) / hh
    h00, h10, h01, h11 = 2 * t**3 - 3 * t**2 + 1, t**3 - 2 * t**2 + t, -2 * t**3 + 3 * t**2, t**3 - t**2
    return h00 * ys[i] + h10 * hh * m[i] + h01 * ys[i + 1] + h11 * hh * m[i + 1]


def band(hd, c, w):
    """trọng số theo sắc (độ, vòng tròn)"""
    d = (hd - c + 180) % 360 - 180
    return np.exp(-(d / w) ** 2)


def build():
    g = np.linspace(0, 1, N)
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    p3 = np.stack([R, G, B], -1)
    lab = to_lab(eotf(p3) @ P3_TO_SRGB.T)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b)
    hd = np.degrees(np.arctan2(b, a))
    cw = sm(0.015, 0.05, C)                        # màu đủ đậm mới xoay sắc / tăng đậm (xám giữ nguyên)
    mid = sm(0.06, 0.2, L) * (1 - sm(0.93, 0.99, L))  # gần đen / gần trắng giữ nguyên
    leaf, sky, red, gold = band(hd, 130, 26), band(hd, 250, 24), band(hd, 15, 16), band(hd, 85, 20)
    # sắc: lá ngả vàng ấm, đỏ ngả cam nhẹ
    hd2 = hd + (-6.0 * leaf + 4.0 * red) * cw * mid
    # độ đậm: trời xanh đậm vừa, vàng nắng ấm hơn chút, đỏ chút, lá dịu; vùng tối – giữa dịu màu (sáng giữ)
    k = 1 + (0.15 * sky + 0.06 * gold + 0.13 * red - 0.2 * leaf) * cw
    k = 1 + (k - 1) * mid - 0.22 * (1 - sm(0.4, 0.7, L)) * mid + 0.1 * sm(0.55, 0.7, L) * (1 - sm(0.85, 0.95, L)) * mid
    # tông
    L2 = curve(L)
    # trời xanh sáng: giữ sáng thoáng (không theo vùng giữa hạ xuống)
    L2 = L2 + 0.02 * sky * cw * sm(0.55, 0.75, L) * (1 - sm(0.93, 0.99, L))
    h2 = np.radians(hd2)
    a2, b2 = C * k * np.cos(h2), C * k * np.sin(h2)
    out = from_lab(np.stack([L2, a2, b2], -1)) @ SRGB_TO_P3.T
    lut = oetf(out)
    lut[-1, -1, -1] = 1.0
    lut[0, 0, 0] = 0.0
    return lut


if __name__ == '__main__':
    lut = build()
    write_cube(lut, os.path.join(ROOT, 'Icam.cube'), 'Icam')
    write_png_strip(lut, os.path.join(ROOT, 'Icam.png'))
    print('đã ghi looks/Icam.cube, looks/Icam.png')
