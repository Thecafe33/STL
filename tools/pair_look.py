"""Tạo bộ màu từ ẢNH CẶP (cùng cảnh: gốc + đã chỉnh) – chính xác nhất.

1. Căn từng cặp ảnh cho khớp điểm ảnh, bỏ vùng chữ/logo, bỏ các điểm ở mép (dễ lệch)
2. Học bảng màu T: gốc -> đã chỉnh, bằng bình phương tối thiểu có ràng buộc mượt (fit_lut)
3. (tuỳ chọn) Chuẩn hoá N: đưa ảnh Poco về "điểm xuất phát" giống ảnh gốc của người chỉnh màu
   (khớp tone + độ đậm theo độ sáng), rồi mới áp T. LUT cuối = T ∘ N

python3 tools/pair_look.py <cấu_hình.json>
"""
import json, sys, os
import numpy as np
from PIL import Image
from colorlib import eotf, oetf, lin_to_oklab, oklab_to_lin, M_P3, M_SRGB, to_p3_encoded, load, image_oklab
from lookengine import pchip, apply_lut, write_cube, to_gamut
from ot_look import fit_lut
from render import render_samples, write_png_strip


def phase_shift(x, y):
    x = x - x.mean(); y = y - y.mean()
    F = np.fft.fft2(x) * np.conj(np.fft.fft2(y))
    r = np.fft.ifft2(F / np.maximum(np.abs(F), 1e-9)).real
    i = np.unravel_index(r.argmax(), r.shape)
    return [int(v if v < s / 2 else v - s) for v, s in zip(i, r.shape)]


def pairs(cfg):
    A = np.asarray(Image.open(cfg['before']).convert('RGB'), float) / 255
    B = np.asarray(Image.open(cfg['after']).convert('RGB'), float) / 255
    mask = np.ones(A.shape[:2], bool)
    for x0, y0, x1, y1 in cfg.get('mask', []):
        mask[y0:y1, x0:x1] = False
    src, dst = [], []
    for k, (x0, y0, x1, y1) in enumerate(cfg['panels']):
        if k in cfg.get('skip_panels', []):  # cặp ảnh không khớp điểm ảnh (bị phóng/cắt khác)
            continue
        a, b, m = A[y0:y1, x0:x1], B[y0:y1, x0:x1], mask[y0:y1, x0:x1]
        dy, dx = phase_shift(a.mean(2), b.mean(2))
        b = np.roll(b, (dy, dx), axis=(0, 1))  # căn ảnh chỉnh theo ảnh gốc
        pad = max(abs(dy), abs(dx)) + 4
        a, b, m = a[pad:-pad, pad:-pad], b[pad:-pad, pad:-pad], m[pad:-pad, pad:-pad]
        # bỏ điểm ở mép/chi tiết mạnh: lệch 1px là sai màu
        g = np.abs(np.gradient(a.mean(2))[0]) + np.abs(np.gradient(a.mean(2))[1])
        h, w = g.shape
        yy, xx = np.mgrid[0:h, 0:w]
        r = np.hypot((xx - w / 2) / (w / 2), (yy - h / 2) / (h / 2))
        keep = m & (g < np.percentile(g, 75)) & (r < cfg.get('max_r', 9))  # bỏ góc ảnh: tối góc không phải màu
        src.append(a[keep]); dst.append(b[keep])
    return np.concatenate(src), np.concatenate(dst)


def to_p3(rgb_srgb):
    return oetf(np.clip(eotf(rgb_srgb) @ M_SRGB.T @ np.linalg.inv(M_P3).T, 0, 1))


def normalizer(cfg, src_lab):
    """Ánh xạ N: thống kê ảnh Poco -> thống kê ảnh gốc của người chỉnh màu (tone + độ đậm theo độ sáng)."""
    data = json.load(open(cfg['poco_data']))
    items = [it for g in cfg['poco_groups'] for it in data[g]]
    labs, qs = [], []
    Q = np.array([1, 5, 10, 25, 50, 75, 90, 95, 99])
    for it in items:
        rgb, prof = load(it['path'], 600)
        lab = image_oklab(rgb, prof).reshape(-1, 3)
        labs.append(lab[::7]); qs.append(np.percentile(lab[:, 0], Q))
    poco = np.concatenate(labs)
    qp = np.mean(qs, 0)
    qx = np.percentile(src_lab[:, 0], Q)
    s = cfg.get('norm_strength', 0.7)
    tx = np.concatenate([[0], qp, [1]]); ty = np.maximum.accumulate(np.concatenate([[0], qp + s * (qx - qp), [1]]))
    # độ đậm theo dải sáng
    bins = np.linspace(0, 1, 9)
    def cmed(lab):
        C = np.hypot(lab[:, 1], lab[:, 2]); out = []
        for lo, hi in zip(bins[:-1], bins[1:]):
            m = (lab[:, 0] >= lo) & (lab[:, 0] < hi) & (C > 0.01)
            out.append(np.median(C[m]) if m.sum() > 500 else np.nan)
        return np.array(out)
    cp, cx = cmed(poco), cmed(src_lab)
    ratio = np.where(np.isfinite(cp / cx), cx / cp, 1.0)
    ratio = 1 + s * (np.clip(ratio, 0.6, 1.4) - 1)
    mids = (bins[:-1] + bins[1:]) / 2
    print('N tone', np.round(np.c_[tx, ty], 3).tolist())
    print('N chroma theo dải sáng', np.round(ratio, 3).tolist())

    def N(lab):
        out = lab.copy()
        out[:, 0] = pchip(tx, ty, np.clip(lab[:, 0], 0, 1))
        r = np.interp(out[:, 0], mids, ratio)
        out[:, 1:] *= r[:, None]
        return out
    return N


def main(path):
    cfg = json.load(open(path))
    s_rgb, d_rgb = pairs(cfg)
    n = len(s_rgb)
    idx = np.random.default_rng(3).choice(n, min(n, cfg.get('samples', 400000)), replace=False)
    src = to_p3(s_rgb[idx]); dst = to_p3(d_rgb[idx])
    print('số cặp điểm ảnh dùng để học:', len(idx))

    N = 33; g = np.linspace(0, 1, N)
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    ident = np.stack([R, G, B], -1)
    T = fit_lut(src, dst, ident, cfg.get('lam_smooth', 1.0), cfg.get('lam_prior', 0.02))
    pred = apply_lut(src, T)
    err = np.abs(pred - dst).mean() * 255
    base_err = np.abs(src - dst).mean() * 255
    print(f'sai lệch trung bình sau khi học: {err:.2f}/255 (nếu không chỉnh gì: {base_err:.2f}/255)')

    # khớp lại phân bố độ sáng (chỉ L) trên TOÀN ẢNH: bù phần bảng màu bị trung bình hoá
    if cfg.get('tone_match'):
        A = np.asarray(Image.open(cfg['before']).convert('RGB'), float) / 255
        Bm = np.asarray(Image.open(cfg['after']).convert('RGB'), float) / 255
        Lp, Lr = [], []
        for k, (x0, y0, x1, y1) in enumerate(cfg['panels']):
            if k in cfg.get('skip_panels', []): continue
            a, b = A[y0:y1, x0:x1][12:-12, 12:-12], Bm[y0:y1, x0:x1][12:-12, 12:-12]
            Lp.append(lin_to_oklab(eotf(apply_lut(to_p3(a), T)), M_P3)[..., 0].ravel())
            Lr.append(lin_to_oklab(eotf(to_p3(b)), M_P3)[..., 0].ravel())
        q = np.linspace(0.5, 99.5, 25)
        xp = np.percentile(np.concatenate(Lp), q); yp = np.percentile(np.concatenate(Lr), q)
        st = cfg['tone_match']
        yp = xp + st * (yp - xp)
        tx = np.concatenate([[0], xp, [1]]); ty = np.maximum.accumulate(np.concatenate([[0], yp, [1]]))
        print('khớp tone', np.round(np.c_[xp, yp][::4], 3).tolist())
        flat = T.reshape(-1, 3)
        lab = lin_to_oklab(eotf(flat), M_P3)
        L0 = lab[:, 0].copy(); lab[:, 0] = pchip(tx, ty, np.clip(L0, 0, 1))
        lab[:, 1:] *= (np.clip(lab[:, 0], 1e-3, 1) / np.clip(L0, 1e-3, 1))[:, None] ** 0.5  # giữ cảm giác độ đậm
        T = oetf(to_gamut(lab)).reshape(T.shape)

    lut = T
    if cfg.get('normalize'):
        src_lab = lin_to_oklab(eotf(src), M_P3)
        Nf = normalizer(cfg, src_lab)
        grid = ident.reshape(-1, 3)
        lab = Nf(lin_to_oklab(eotf(grid), M_P3))
        g2 = oetf(to_gamut(lab))
        lut = np.clip(apply_lut(g2, T), 0, 1).reshape(N, N, N, 3)

    stem = os.path.join(os.path.dirname(path), cfg['id'])
    write_cube(lut, stem + '.cube', cfg['id'])
    write_png_strip(lut, stem + '.png')
    os.makedirs(cfg['outdir'], exist_ok=True)
    np.save(os.path.join(cfg['outdir'], 'T.npy'), T)
    render_samples(lut, cfg['outdir'])
    print('xong')


if __name__ == '__main__':
    main(sys.argv[1])
