"""Mô phỏng Gx7 theo vùng – giống shader trong app:
bảng màu chung -> đường cong theo vùng (OKLab) trộn bởi mặt nạ -> khôi phục khối theo vùng (có chặn quầng ở viền)."""
import numpy as np
from colorlib import eotf, oetf, lin_to_oklab, oklab_to_lin, M_P3
from lookengine import apply_lut, to_gamut
from clarity import blur, Y
from region_look import weights

NAMES = ['da', 'quanao', 'toc', 'nen']


def soften_inner(mask, frac=0.01):
    m = mask.copy(); H = max(m.shape[:2])
    for k in (1, 2, 3): m[..., k] = blur(m[..., k], frac * H)
    return m


def edge_guard(p, frac=0.012):
    H = max(p.shape); e = np.abs(p - blur(p, frac * H))
    return 1 - np.clip(e / 0.12, 0, 1)


def run(p3, mask, glut, curves, detail, intensity=1.0, smooth=None, tau=0.035, light=None):
    from region_curves import apply_curves
    mask = soften_inner(mask); W = weights(mask); G = edge_guard(mask[..., 0]) * edge_guard(mask[..., 3], 0.006)
    base = apply_lut(p3, glut)
    lab = lin_to_oklab(eotf(base), M_P3)
    X = oetf(to_gamut(apply_curves(lab, W, curves).reshape(-1, 3))).reshape(p3.shape)
    X = p3 + (X - p3) * intensity
    L = X @ Y; H = max(L.shape)
    d1 = L - blur(L, 0.004 * H); d2 = L - blur(L, 0.012 * H)
    a1 = sum(W[..., k] * detail[n][0] for k, n in enumerate(NAMES)) * intensity * (0.4 + 0.6 * G)
    a2 = sum(W[..., k] * detail[n][1] for k, n in enumerate(NAMES)) * intensity * G
    if smooth:   # làm mịn có giữ cạnh: chỉ bớt chi tiết biên độ nhỏ (nếp áo, lỗ chân lông), giữ cạnh mạnh (kính, chữ)
        sm = sum(W[..., k] * smooth.get(n, 0) for k, n in enumerate(NAMES)) * intensity * G
        a1 = a1 - sm * np.exp(-(d1 / tau) ** 2)
        a2 = a2 - sm * np.exp(-(d2 / (1.5 * tau)) ** 2) * 0.7
    Ln = np.clip(L + a1 * d1 + a2 * d2, 0, 1)
    X = np.clip(X * (Ln / np.maximum(L, 1e-4))[..., None], 0, 1)
    if light is not None:   # đèn flash ảo (flash_light.light_map): sau làm mịn để bóng đổ không bị xoá; nhân trong ánh sáng tuyến tính
        gain, spec = light
        X = oetf(np.clip(eotf(X) * np.exp2(gain * intensity)[..., None] + spec * intensity, 0, 1))
    return X
