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


def smooth_base(src, dst, cfg):
    """Lớp nền mượt học từ cặp ảnh trong OKLab:
    đường cong độ sáng ĐƠN ĐIỆU + độ đậm/sắc độ theo 12 nhóm màu (nội suy vòng tròn) + độ đậm theo độ sáng."""
    S = lin_to_oklab(eotf(src), M_P3); D = lin_to_oklab(eotf(dst), M_P3)
    # 1) độ sáng: trung vị theo 40 dải, ép đơn điệu, làm mượt
    edges = np.quantile(S[:, 0], np.linspace(0, 1, 41))
    xs, ys = [], []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (S[:, 0] >= lo) & (S[:, 0] <= hi)
        if m.sum() > 200: xs.append(np.median(S[m, 0])); ys.append(np.median(D[m, 0]))
    xs, ys = np.array(xs), np.array(ys)
    ys = np.convolve(np.pad(ys, 2, mode='edge'), np.ones(5) / 5, 'valid')
    ys = np.maximum.accumulate(ys)
    tx = np.concatenate([[0], xs, [1]])
    lo_end = max(0.0, ys[0] - xs[0] * (ys[1] - ys[0]) / max(xs[1] - xs[0], 1e-3))
    ty = np.maximum.accumulate(np.concatenate([[min(lo_end, ys[0])], ys, [max(ys[-1], 0.98)]]))
    # 2) theo nhóm màu: tỉ lệ độ đậm + lệch sắc độ (chỉ điểm đủ màu)
    Cs = np.hypot(S[:, 1], S[:, 2]); Cd = np.hypot(D[:, 1], D[:, 2])
    Hs = np.degrees(np.arctan2(S[:, 2], S[:, 1])) % 360; Hd = np.degrees(np.arctan2(D[:, 2], D[:, 1])) % 360
    cen = np.arange(0, 360, 30); gain = np.ones(12); dh = np.zeros(12); wts = np.zeros(12)
    for i, c in enumerate(cen):
        m = (Cs > 0.03) & (np.abs((Hs - c + 180) % 360 - 180) < 20)
        wts[i] = m.sum()
        if m.sum() > 300:
            gain[i] = np.clip(np.median(Cd[m] / Cs[m]), 0.6, 1.6)
            dh[i] = np.clip(np.median((Hd[m] - Hs[m] + 180) % 360 - 180), -35, 35)
    # nhóm thiếu dữ liệu: kéo về trung bình có trọng số (không đoán bừa)
    w = np.clip(wts / 3000, 0, 1); g0 = np.average(gain, weights=wts + 1e-9)
    gain = w * gain + (1 - w) * g0; dh = w * dh
    print('nền: tỉ lệ độ đậm theo nhóm', np.round(gain, 2).tolist())
    print('nền: lệch sắc độ theo nhóm', np.round(dh, 1).tolist())

    def f(lab):
        out = lab.copy()
        out[:, 0] = pchip(tx, ty, np.clip(lab[:, 0], 0, 1))
        C = np.hypot(lab[:, 1], lab[:, 2]); H = np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) % 360
        c2 = np.concatenate([cen - 360, cen, cen + 360])
        gg = np.interp(H, c2, np.tile(gain, 3)); hh = np.interp(H, c2, np.tile(dh, 3))
        t = np.clip(C / 0.04, 0, 1)  # màu gần xám: không xoay sắc độ
        H2 = np.radians(H + hh * t); C2 = C * (1 + (gg - 1) * t)
        out[:, 1] = C2 * np.cos(H2); out[:, 2] = C2 * np.sin(H2)
        return out
    return f


def gray_report(lut):
    n = lut.shape[0]
    g = np.array([lut[i, i, i] for i in range(n)])
    Lin = lin_to_oklab(eotf(np.linspace(0, 1, n)[:, None].repeat(3, 1)), M_P3)[:, 0]
    Lout = lin_to_oklab(eotf(g), M_P3)[:, 0]
    sl = np.diff(Lout) / np.diff(Lin)
    d2 = sum(np.abs(np.diff(lut, 2, axis=a)).mean() for a in range(3)) * 255
    print(f'trục xám: độ dốc min {sl.min():.2f} max {sl.max():.2f} · độ gồ ghề {d2:.2f}')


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
    base = ident
    if cfg.get('smooth_base'):
        bf = smooth_base(src, dst, cfg)
        base = oetf(to_gamut(bf(lin_to_oklab(eotf(ident.reshape(-1, 3)), M_P3)))).reshape(ident.shape)
    T = fit_lut(src, dst, base, cfg.get('lam_smooth', 1.0), cfg.get('lam_prior', 0.02))
    rob = cfg.get('robust_drop', 0)
    if rob:  # bỏ các điểm lệch nhiều nhất (đốm sáng lấp lánh, vùng nhoè, lệch vị trí) rồi học lại
        res = np.abs(apply_lut(src, T) - dst).sum(1)
        keep = res < np.quantile(res, 1 - rob)
        src, dst = src[keep], dst[keep]
        T = fit_lut(src, dst, base, cfg.get('lam_smooth', 1.0), cfg.get('lam_prior', 0.02))
        print(f'học lại sau khi bỏ {rob:.0%} điểm nhiễu')
    sig = cfg.get('residual_blur', 0)
    if sig:  # làm mượt phần lệch so với nền (bỏ răng cưa, giữ hướng chỉnh lớn)
        k = np.exp(-0.5 * (np.arange(-3, 4) / sig) ** 2); k /= k.sum()
        r = T - base
        for ax in range(3):
            r = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 3, mode='edge'), k, 'valid'), ax, r)
        T = np.clip(base + r, 0, 1)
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

    # Ảnh Poco vốn đã đậm/tương phản: giữ HƯỚNG MÀU (sắc độ) của bảng, giảm phần tăng sáng-tối và độ đậm
    kL, kC = cfg.get('damp_L'), cfg.get('damp_C')
    if kL is not None:
        flat = ident.reshape(-1, 3)
        Li = lin_to_oklab(eotf(flat), M_P3); Lt = lin_to_oklab(eotf(T.reshape(-1, 3)), M_P3)
        Ci = np.hypot(Li[:, 1], Li[:, 2]); Ct = np.hypot(Lt[:, 1], Lt[:, 2])
        out = Lt.copy()
        out[:, 0] = Li[:, 0] + kL * (Lt[:, 0] - Li[:, 0])
        ratio = np.where(Ci > 1e-4, (np.maximum(Ct, 1e-6) / np.maximum(Ci, 1e-6)) ** kC, 1.0)
        C2 = np.where(Ci > 1e-4, Ci * ratio, Ct)
        out[:, 1:] = Lt[:, 1:] / np.maximum(Ct, 1e-6)[:, None] * C2[:, None]
        T = oetf(to_gamut(out)).reshape(T.shape)

    lut = T
    if cfg.get('normalize'):
        src_lab = lin_to_oklab(eotf(src), M_P3)
        Nf = normalizer(cfg, src_lab)
        grid = ident.reshape(-1, 3)
        lab = Nf(lin_to_oklab(eotf(grid), M_P3))
        g2 = oetf(to_gamut(lab))
        lut = np.clip(apply_lut(g2, T), 0, 1).reshape(N, N, N, 3)

    gray_report(lut)
    stem = os.path.join(os.path.dirname(path), cfg['id'])
    write_cube(lut, stem + '.cube', cfg['id'])
    write_png_strip(lut, stem + '.png')
    os.makedirs(cfg['outdir'], exist_ok=True)
    np.save(os.path.join(cfg['outdir'], 'T.npy'), T)
    render_samples(lut, cfg['outdir'])
    print('xong')


if __name__ == '__main__':
    main(sys.argv[1])
