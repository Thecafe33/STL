"""Gx7 theo vùng – mô hình ổn định: bảng màu chung + mỗi vùng 4 đường cong mượt theo độ sáng (OKLab):
L_out(L), hệ số độ đậm(L), lệch a(L), lệch b(L). Lưu thành ảnh 256×4 mỗi vùng để shader tra.
python3 tools/region_curves.py <cfg.json> <ra.png>"""
import json, sys
import numpy as np
from PIL import Image
from colorlib import eotf, lin_to_oklab, M_P3
from lookengine import apply_lut
from soften_lut import read_strip
from region_look import to_p3, weights
from region_sim import soften_inner

NAMES = ['da', 'quanao', 'toc', 'nen']
NB = 256


def fit(cfg):
    glut = read_strip(cfg['global_lut'])
    X, T, W = [], [], []
    for a, b, m in cfg['pairs']:
        A = to_p3(np.asarray(Image.open(a).convert('RGB'), float) / 255)
        B = to_p3(np.asarray(Image.open(b).convert('RGB'), float) / 255)
        M = soften_inner(np.asarray(Image.open(m).convert('RGBA'), float) / 255)
        keep = np.ones(A.shape[:2], bool)
        for x0, y0, x1, y1 in cfg.get('mask_boxes', []): keep[max(0, y0):y1, max(0, x0):x1] = False
        keep[:10] = keep[-10:] = False; keep[:, :10] = keep[:, -10:] = False
        X.append(lin_to_oklab(eotf(apply_lut(A, glut)), M_P3)[keep]); T.append(lin_to_oklab(eotf(B), M_P3)[keep])
        W.append(weights(M)[keep])
    X, T, W = np.concatenate(X), np.concatenate(T), np.concatenate(W)
    grid = (np.arange(NB) + 0.5) / NB
    curves = np.zeros((4, NB, 4))
    for k, n in enumerate(NAMES):
        m = W[:, k] > 0.8
        x, t = X[m], T[m]
        Cx = np.hypot(x[:, 1], x[:, 2]); Ct = np.hypot(t[:, 1], t[:, 2])
        # độ sáng: khớp phân vị (ổn định với lệch vị trí) rồi ép đơn điệu
        q = np.linspace(0.5, 99.5, 40)
        xs, ys = np.percentile(x[:, 0], q), np.percentile(t[:, 0], q)
        xs, idx = np.unique(xs, return_index=True); ys = np.maximum.accumulate(ys[idx])
        Lc = np.interp(grid, xs, ys)
        # ngoài dải dữ liệu: giữ độ lệch ở mép rồi trở về như gốc (không cắt phẳng)
        lo, hi = xs[0], xs[-1]
        below, above = grid < lo, grid > hi
        Lc[below] = grid[below] + (ys[0] - lo) * np.clip(grid[below] / max(lo, 1e-3), 0, 1)
        Lc[above] = grid[above] + (ys[-1] - hi) * np.clip((1 - grid[above]) / max(1 - hi, 1e-3), 0, 1)
        Lc = np.maximum.accumulate(Lc)
        # độ đậm & hướng màu theo dải sáng (trung vị, làm mượt, kéo về trung tính khi ít dữ liệu)
        bins = np.linspace(0, 1, 17); mids = (bins[:-1] + bins[1:]) / 2
        g = np.ones(16); da = np.zeros(16); db = np.zeros(16); cnt = np.zeros(16)
        for i, (lo, hi) in enumerate(zip(bins[:-1], bins[1:])):
            s = (x[:, 0] >= lo) & (x[:, 0] < hi)
            cnt[i] = s.sum()
            if s.sum() > 300:
                c = Cx[s] > 0.015
                g[i] = np.clip(np.median(Ct[s][c]) / max(np.median(Cx[s][c]), 1e-4), 0.5, 1.6) if c.sum() > 100 else 1
                da[i] = np.clip(np.median(t[s, 1] - x[s, 1]), -0.03, 0.03); db[i] = np.clip(np.median(t[s, 2] - x[s, 2]), -0.03, 0.03)
        conf = np.clip(cnt / 3000, 0, 1)
        g = 1 + (g - 1) * conf; da *= conf; db *= conf
        sm = lambda v: np.convolve(np.pad(v, 2, mode='edge'), np.ones(5) / 5, 'valid')
        g, da, db = sm(g), sm(da), sm(db)
        Lc = np.convolve(np.pad(Lc, 8, mode='edge'), np.ones(17) / 17, 'valid')
        curves[k] = np.c_[Lc, np.interp(grid, mids, g), np.interp(grid, mids, da), np.interp(grid, mids, db)]
        print(f'{n:7s} n={m.sum():7d}  L 0.2->{np.interp(0.2,grid,Lc):.2f} 0.5->{np.interp(0.5,grid,Lc):.2f} 0.8->{np.interp(0.8,grid,Lc):.2f}'
              f'  đậm x{np.median(g):.2f}  a{np.median(da):+.3f} b{np.median(db):+.3f}')
    return curves


def save(curves, path):
    # mã hoá: L, gain/2, (da+0.05)*10, (db+0.05)*10  -> 0..1
    enc = np.stack([curves[..., 0], curves[..., 1] / 2, (curves[..., 2] + 0.05) * 10, (curves[..., 3] + 0.05) * 10], -1)
    Image.fromarray((np.clip(enc, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(path)


def apply_curves(lab, W, curves):
    grid = (np.arange(NB) + 0.5) / NB
    out = np.zeros_like(lab)
    L = np.clip(lab[..., 0], 0, 1)
    for k in range(4):
        c = curves[k]
        Lk = np.interp(L, grid, c[:, 0]); gk = np.interp(L, grid, c[:, 1])
        ak = lab[..., 1] * gk + np.interp(L, grid, c[:, 2]); bk = lab[..., 2] * gk + np.interp(L, grid, c[:, 3])
        out += W[..., k:k + 1] * np.stack([Lk, ak, bk], -1)
    return out


if __name__ == '__main__':
    cfg = json.load(open(sys.argv[1]))
    c = fit(cfg); save(c, sys.argv[2]); np.save(sys.argv[2] + '.npy', c)
