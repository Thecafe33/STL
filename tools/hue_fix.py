"""Bù riêng một nhóm màu (vd. xanh lá) cho khớp ảnh mẫu: đo lệch sắc độ/độ đậm/độ sáng
giữa (LUT áp lên ảnh gốc) và (ảnh đã chỉnh) theo dải sáng, rồi cộng vào LUT có trọng số mượt."""
import numpy as np
from colorlib import eotf, oetf, lin_to_oklab, M_P3
from lookengine import apply_lut, to_gamut

def lch(lab):
    return lab[:, 0], np.hypot(lab[:, 1], lab[:, 2]), np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) % 360

def weight(H, C, center, width, c0=0.02, c1=0.05):
    d = np.abs((H - center + 180) % 360 - 180)
    wh = np.cos(np.clip(d / width, 0, 1) * np.pi / 2) ** 2
    t = np.clip((C - c0) / (c1 - c0), 0, 1)
    return wh * t * t * (3 - 2 * t)

def fit_fix(lut, src_p3, dst_p3, center, width, bins=6):
    X = lin_to_oklab(eotf(apply_lut(src_p3, lut)), M_P3); T = lin_to_oklab(eotf(dst_p3), M_P3)
    Lx, Cx, Hx = lch(X); Lt, Ct, Ht = lch(T)
    w = weight(Hx, Cx, center, width * 0.6)
    m = w > 0.5
    edges = np.quantile(Lx[m], np.linspace(0, 1, bins + 1)); mids, dL, kC, dH = [], [], [], []
    for lo, hi in zip(edges[:-1], edges[1:]):
        s = m & (Lx >= lo) & (Lx <= hi)
        mids.append(np.median(Lx[s])); dL.append(np.median(Lt[s] - Lx[s]))
        kC.append(np.median(Ct[s]) / max(np.median(Cx[s]), 1e-4))
        dH.append(np.median((Ht[s] - Hx[s] + 180) % 360 - 180))
    return dict(center=center, width=width, L=np.array(mids), dL=np.array(dL), kC=np.clip(kC, 0.7, 1.5), dH=np.clip(dH, -25, 25))

def apply_fix(lut, f, strength=1.0):
    n = lut.shape[0]
    lab = lin_to_oklab(eotf(lut.reshape(-1, 3)), M_P3); L, C, H = lch(lab)
    w = weight(H, C, f['center'], f['width']) * strength
    L2 = L + w * np.interp(L, f['L'], f['dL'])
    C2 = C * (1 + w * (np.interp(L, f['L'], f['kC']) - 1))
    H2 = np.radians(H + w * np.interp(L, f['L'], f['dH']))
    out = np.c_[np.clip(L2, 0, 1), C2 * np.cos(H2), C2 * np.sin(H2)]
    return oetf(to_gamut(out)).reshape(n, n, n, 3)


def fit_fix2d(lut, src_p3, dst_p3, hues, Ls, c_min=0.025, min_n=400):
    """Lưới (sắc độ gốc × độ sáng gốc): mỗi ô đo dL, kC, dH giữa (LUT áp lên gốc) và (ảnh chỉnh)."""
    S = lin_to_oklab(eotf(src_p3), M_P3); X = lin_to_oklab(eotf(apply_lut(src_p3, lut)), M_P3); T = lin_to_oklab(eotf(dst_p3), M_P3)
    Ls_, Cs, Hs = lch(S); Lx, Cx, Hx = lch(X); Lt, Ct, Ht = lch(T)
    nh, nl = len(hues), len(Ls)
    dL = np.zeros((nh, nl)); kC = np.ones((nh, nl)); dH = np.zeros((nh, nl)); cnt = np.zeros((nh, nl))
    hw = np.diff(hues).mean(); lw = np.diff(Ls).mean()
    for i, h in enumerate(hues):
        for j, l in enumerate(Ls):
            m = (Cs > c_min) & (np.abs((Hs - h + 180) % 360 - 180) < hw * 0.75) & (np.abs(Ls_ - l) < lw * 0.75)
            cnt[i, j] = m.sum()
            if m.sum() >= min_n:
                dL[i, j] = np.median(Lt[m] - Lx[m]); kC[i, j] = np.median(Ct[m]) / max(np.median(Cx[m]), 1e-4)
                dH[i, j] = np.median((Ht[m] - Hx[m] + 180) % 360 - 180)
    conf = np.clip(cnt / (min_n * 4), 0, 1)  # ô ít dữ liệu: tác động nhẹ
    return dict(hues=np.array(hues, float), Ls=np.array(Ls, float), dL=dL * conf, kC=1 + (np.clip(kC, 0.7, 1.5) - 1) * conf,
                dH=np.clip(dH, -25, 25) * conf, cnt=cnt)


def _bilin(grid, hues, Ls, H, L):
    hi = np.clip(np.interp(H, hues, np.arange(len(hues))), 0, len(hues) - 1)
    li = np.clip(np.interp(L, Ls, np.arange(len(Ls))), 0, len(Ls) - 1)
    h0 = np.floor(hi).astype(int); l0 = np.floor(li).astype(int)
    h1 = np.minimum(h0 + 1, len(hues) - 1); l1 = np.minimum(l0 + 1, len(Ls) - 1)
    fh = hi - h0; fl = li - l0
    return (grid[h0, l0] * (1 - fh) * (1 - fl) + grid[h1, l0] * fh * (1 - fl) + grid[h0, l1] * (1 - fh) * fl + grid[h1, l1] * fh * fl)


def apply_fix2d(lut, f, strength=1.0, c0=0.02, c1=0.05):
    """Áp theo màu ĐẦU VÀO của từng ô LUT; ngoài dải sắc độ của lưới thì mờ dần về 0."""
    n = lut.shape[0]; g = np.linspace(0, 1, n)
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    Li, Ci, Hi = lch(lin_to_oklab(eotf(np.stack([R, G, B], -1).reshape(-1, 3)), M_P3))
    lab = lin_to_oklab(eotf(lut.reshape(-1, 3)), M_P3); L, C, H = lch(lab)
    hues = f['hues']; span = np.diff(hues).mean()
    d = np.maximum(hues[0] - Hi, Hi - hues[-1]).clip(0)
    t = np.clip((Ci - c0) / (c1 - c0), 0, 1)
    w = strength * np.clip(1 - d / span, 0, 1) * t * t * (3 - 2 * t)
    L2 = L + w * _bilin(f['dL'], hues, f['Ls'], Hi, Li)
    C2 = C * (1 + w * (_bilin(f['kC'], hues, f['Ls'], Hi, Li) - 1))
    H2 = np.radians(H + w * _bilin(f['dH'], hues, f['Ls'], Hi, Li))
    out = np.c_[np.clip(L2, 0, 1), C2 * np.cos(H2), C2 * np.sin(H2)]
    return oetf(to_gamut(out)).reshape(n, n, n, 3)
