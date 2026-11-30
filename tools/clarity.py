"""Độ trong (tương phản cục bộ) – cùng công thức với shader trong app (js/gl.js)."""
import numpy as np
from colorlib import eotf, oetf, lin_to_oklab, M_P3

Y = np.array([0.2290, 0.6917, 0.0793])  # độ sáng Display P3 (giá trị đã mã hoá, như trong shader)


def _box(x, r, ax):
    r = max(1, int(r))
    c = np.cumsum(np.pad(x, [(r + 1, r) if i == ax else (0, 0) for i in range(x.ndim)], mode='edge'), axis=ax)
    n = x.shape[ax]
    return (np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=ax) - np.take(c, range(0, n), axis=ax)) / (2 * r + 1)


def blur(l, sigma):
    """Gauss xấp xỉ bằng 3 lần làm mờ hộp."""
    r = sigma * np.sqrt(12 / 3 + 1) / 2
    for _ in range(3):
        l = _box(_box(l, r, 0), r, 1)
    return l


def apply(rgb, amount, radius_frac=0.02):
    """amount: -1..1 (app: thanh -100..100). Tăng chi tiết vùng giữa, không đụng vùng quá tối/sáng."""
    if amount == 0: return rgb
    L = rgb @ Y
    r = radius_frac * min(rgb.shape[:2])
    d = L - blur(L, r)
    w = 4 * L * (1 - L)  # mạnh ở vùng giữa
    Ln = np.clip(L + amount * 1.6 * d * w, 0, 1)
    return np.clip(rgb * (Ln / np.maximum(L, 1e-4))[..., None], 0, 1)


def sun(rgb, amount, radius_frac=0.08):
    """Giống shader 'Nắng' trong js/gl.js: theo độ sáng TRUNG BÌNH VÙNG (bán kính lớn):
    vùng vừa (mặt đất, cỏ, hoa) sáng lên + ấm nhẹ, vùng rất sáng (trời) nén xuống. Giữ chi tiết trong vùng."""
    if amount == 0: return rgb
    L = rgb @ Y
    Lb = blur(L, radius_frac * min(rgb.shape[:2]))
    def ss(e0, e1, x):
        t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
    land = ss(0.12, 0.35, Lb) * (1 - ss(0.55, 0.75, Lb))
    sky = ss(0.62, 0.85, Lb)
    gain = amount * (0.55 * land - 0.15 * sky)
    Ln = np.clip(L * (1 + gain), 0, 1)
    warm = 1 + (np.array([1.02, 1.0, 0.97]) - 1) * (max(amount, 0) * land)[..., None]
    return np.clip(rgb * (Ln / np.maximum(L, 1e-4))[..., None] * warm, 0, 1)
