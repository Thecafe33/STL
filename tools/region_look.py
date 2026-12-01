"""Học bộ màu THEO VÙNG từ ảnh cặp + mặt nạ tách người (MediaPipe multiclass, dump bằng app).

Mỗi vùng (da, quần áo, tóc, nền) có một bảng màu 33³ riêng, học bằng bình phương tối thiểu có ràng buộc mượt,
lấy bảng màu toàn ảnh làm nền (màu nào vùng đó không có dữ liệu thì theo bảng chung).
Thêm: nền tối dần theo khoảng cách tới chủ thể (đo từ dữ liệu).

python3 tools/region_look.py <cfg.json>
cfg: { pairs: [[before, after, mask], ...], global_lut: png, out: thư mục looks, id: "Gx7" }
"""
import json, sys, os
import numpy as np
from PIL import Image
from colorlib import eotf, oetf, lin_to_oklab, M_P3, M_SRGB
from lookengine import apply_lut, write_cube
from ot_look import fit_lut
from soften_lut import read_strip
from render import write_png_strip
from clarity import blur, Y

REGIONS = ['da', 'quanao', 'toc', 'nen']


def to_p3(x):
    return oetf(np.clip(eotf(x) @ M_SRGB.T @ np.linalg.inv(M_P3).T, 0, 1))


def weights(m):
    """m: HxWx4 (chủ thể, da, quần áo, tóc) 0..1 -> trọng số 4 vùng, tổng = 1."""
    p, sk, cl, hr = m[..., 0], m[..., 1], m[..., 2], m[..., 3]
    s = np.maximum(sk + cl + hr, 1e-4)
    w = np.stack([p * sk / s, p * cl / s, p * hr / s, 1 - p], -1)
    return w / np.maximum(w.sum(-1, keepdims=True), 1e-4)


def nearness(p, frac=0.12):
    """Mức 'gần chủ thể' 0..1 (mặt nạ chủ thể làm mờ rộng) – dùng cho nền tối dần."""
    b = blur(p, frac * max(p.shape))
    return np.clip(b / max(b.max(), 1e-4), 0, 1)


def load(cfg):
    S, D, Wt, Nr = [], [], [], []
    for a, b, m in cfg['pairs']:
        A = to_p3(np.asarray(Image.open(a).convert('RGB'), float) / 255)
        B = to_p3(np.asarray(Image.open(b).convert('RGB'), float) / 255)
        M = np.asarray(Image.open(m).convert('RGBA'), float) / 255
        h, w = A.shape[:2]
        keep = np.ones((h, w), bool)
        for x0, y0, x1, y1 in cfg.get('mask_boxes', []):   # chữ before/after, watermark
            keep[max(0, y0):y1, max(0, x0):x1] = False
        keep[:8] = keep[-8:] = False; keep[:, :8] = keep[:, -8:] = False
        S.append(A[keep]); D.append(B[keep]); Wt.append(weights(M)[keep]); Nr.append(nearness(M[..., 0])[keep])
    return np.concatenate(S), np.concatenate(D), np.concatenate(Wt), np.concatenate(Nr)


def main(path):
    cfg = json.load(open(path))
    src, dst, W, N = load(cfg)
    base = read_strip(cfg['global_lut'])
    rng = np.random.default_rng(5)
    luts = {}
    for k, name in enumerate(REGIONS):
        sel = W[:, k] > 0.8
        if name == 'nen':   # nền: bỏ phần quá gần chủ thể để tách hiệu ứng tối theo khoảng cách
            sel &= N < 0.35
        idx = np.where(sel)[0]
        if len(idx) > 200000: idx = rng.choice(idx, 200000, replace=False)
        s, d = src[idx], dst[idx]
        T = fit_lut(s, d, base, 1.5, 0.05)
        res = np.abs(apply_lut(s, T) - d).sum(1); keep = res < np.quantile(res, 0.85)
        T = fit_lut(s[keep], d[keep], base, 1.5, 0.05)
        e0 = np.abs(apply_lut(s, base) - d).mean() * 255; e1 = np.abs(apply_lut(s, T) - d).mean() * 255
        print(f'{name:7s} n={len(idx):7d}  sai lệch bảng chung {e0:5.2f} -> bảng riêng {e1:5.2f} /255')
        luts[name] = T
    # nền: độ sáng theo khoảng cách tới chủ thể (so với bảng nền)
    sel = W[:, 3] > 0.8
    pred = apply_lut(src[sel], luts['nen']); Lp = pred @ Y; Lt = dst[sel] @ Y; n = N[sel]
    bins = np.linspace(0, 1, 9); prof = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (n >= lo) & (n < hi) & (Lp > 0.05)
        prof.append(float(np.median(Lt[m] / Lp[m])) if m.sum() > 500 else 1.0)
    print('nền: hệ số sáng theo độ gần chủ thể', np.round(prof, 3).tolist())
    os.makedirs(cfg['out'], exist_ok=True)
    for name, T in luts.items():
        write_png_strip(T, os.path.join(cfg['out'], f"{cfg['id']}_{name}.png"))
    json.dump({'near_bins': ((bins[:-1] + bins[1:]) / 2).round(3).tolist(), 'near_gain': np.round(prof, 3).tolist()},
              open(os.path.join(cfg['out'], f"{cfg['id']}_regions.json"), 'w'), indent=1)


if __name__ == '__main__':
    main(sys.argv[1])
