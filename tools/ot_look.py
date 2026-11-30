"""Bản 6: tạo bộ màu bằng khớp phân bố màu kết hợp (optimal transport) + nướng LUT có ràng buộc mượt.

Ý tưởng học từ:
  - Pitié et al. (IDT / sliced OT): khớp đám mây màu 3D bằng nhiều phép chiếu 1D ngẫu nhiên
  - darktable color mapping: gom cụm màu, cân bằng trọng số cụm để tránh "màu của cảnh" lấn át
  - LUT fitting có phạt gồ ghề (prism/lut, lut-estimator): giải bảng LUT bằng bình phương tối thiểu + làm mượt

python3 tools/ot_look.py looks/S1.v6.json
"""
import json, sys, os
import numpy as np
from colorlib import load, image_oklab, lin_to_oklab, oklab_to_lin, eotf, oetf, M_P3
from lookengine import pchip, to_gamut, write_cube, apply_recipe
from render import render_samples, write_png_strip

rng = np.random.default_rng(7)


# ---------- dữ liệu ----------
def pool(items, per_img):
    labs, quant = [], []
    Q = np.array([0.5, 1, 2, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 98, 99, 99.5])
    for it in items:
        rgb, prof = load(it['path'], 700, it.get('box'))
        lab = image_oklab(rgb, prof)
        if it.get('wm'):
            h, w = lab.shape[:2]; keep = np.ones((h, w), bool); keep[int(h * .9):, :int(w * .25)] = False
            lab = lab[keep]
        lab = lab.reshape(-1, 3)
        quant.append(np.percentile(lab[:, 0], Q))
        labs.append(lab[rng.choice(len(lab), min(per_img, len(lab)), replace=False)])
    return np.concatenate(labs), np.mean(quant, 0), Q


def feat(lab, wl=1.0, wc=2.0):
    """Không gian đo khoảng cách: a,b phóng to vì dải giá trị nhỏ hơn L."""
    return lab * np.array([wl, wc, wc])


def kmeans(X, k, iters=20):
    c = X[rng.choice(len(X), 1)]
    for _ in range(k - 1):  # kmeans++
        d = ((X[:, None] - c[None]) ** 2).sum(-1).min(1)
        c = np.vstack([c, X[rng.choice(len(X), p=d / d.sum())]])
    for _ in range(iters):
        lab = ((X[:, None] - c[None]) ** 2).sum(-1).argmin(1)
        c = np.array([X[lab == j].mean(0) if (lab == j).any() else c[j] for j in range(k)])
    return lab


def balanced(lab, k, n, power):
    """Lấy mẫu lại: mỗi cụm màu nhận số điểm ∝ (tỉ lệ)^power. power=0 → mỗi cụm như nhau."""
    cl = kmeans(feat(lab[rng.choice(len(lab), min(len(lab), 60000), replace=False)]), k)
    # gán toàn bộ điểm vào cụm gần nhất
    sub = feat(lab[rng.choice(len(lab), min(len(lab), 60000), replace=False)])
    cent = np.array([sub[cl == j].mean(0) for j in range(k) if (cl == j).any()])
    lbl = np.concatenate([((feat(ch)[:, None] - cent[None]) ** 2).sum(-1).argmin(1) for ch in np.array_split(lab, 20)])
    frac = np.bincount(lbl, minlength=len(cent)) / len(lbl)
    w = np.where(frac > 0, frac ** power, 0); w /= w.sum()
    idx = []
    for j in range(len(cent)):
        members = np.where(lbl == j)[0]
        m = int(round(w[j] * n))
        if len(members) and m:
            idx.append(rng.choice(members, m, replace=len(members) < m))
    return lab[np.concatenate(idx)]


# ---------- sliced optimal transport (IDT) ----------
def random_rotation():
    q, r = np.linalg.qr(rng.normal(size=(3, 3)))
    return q * np.sign(np.diag(r))


def idt(src, dst, iters, relax=1.0):
    X = feat(src).copy(); Y = feat(dst)
    qs = np.linspace(0, 1, 2001)
    for _ in range(iters):
        R = random_rotation()
        px, py = X @ R, Y @ R
        for d in range(3):
            ys = np.quantile(py[:, d], qs)
            rank = np.argsort(np.argsort(px[:, d])) / (len(px) - 1)
            px[:, d] += relax * (np.interp(rank, qs, ys) - px[:, d])
        X = px @ R.T
    return X / np.array([1.0, 2.0, 2.0])


# ---------- nướng LUT bằng bình phương tối thiểu + làm mượt ----------
def fit_lut(src_rgb, dst_rgb, base, lam_smooth, lam_prior, iters=300):
    n = base.shape[0]
    p = np.clip(src_rgb, 0, 1) * (n - 1)
    i0 = np.clip(np.floor(p).astype(int), 0, n - 2); f = p - i0
    idx, wts = [], []
    for db in (0, 1):
        for dg in (0, 1):
            for dr in (0, 1):
                w = (f[:, 2] if db else 1 - f[:, 2]) * (f[:, 1] if dg else 1 - f[:, 1]) * (f[:, 0] if dr else 1 - f[:, 0])
                idx.append(((i0[:, 2] + db) * n + (i0[:, 1] + dg)) * n + (i0[:, 0] + dr)); wts.append(w)
    idx = np.stack(idx, 1); wts = np.stack(wts, 1); N = n ** 3

    def A(x):  # LUT -> giá trị tại mẫu
        return (x[idx] * wts[..., None]).sum(1)

    def At(r):
        out = np.zeros((N, 3))
        for c in range(3):
            out[:, c] = np.bincount(idx.ravel(), (wts * r[:, c:c + 1]).ravel(), minlength=N)
        return out

    def lap(x):  # toán tử Laplace trên lưới 3D (biên phản xạ)
        g = x.reshape(n, n, n, 3); out = -6 * g
        for ax in range(3):
            out += np.roll(g, 1, ax) + np.roll(g, -1, ax)
            sl = [slice(None)] * 4
            sl[ax] = 0; out[tuple(sl)] += g[tuple(sl)] - np.roll(g, 1, ax)[tuple(sl)]
            sl[ax] = -1; out[tuple(sl)] += g[tuple(sl)] - np.roll(g, -1, ax)[tuple(sl)]
        return out.reshape(N, 3)

    b0 = base.reshape(N, 3)
    def H(x): return At(A(x)) + lam_smooth * lap(lap(x)) + lam_prior * x
    rhs = At(dst_rgb) + lam_prior * b0
    x = b0.copy(); r = rhs - H(x); pdir = r.copy(); rs = (r * r).sum()
    for _ in range(iters):  # gradient liên hợp
        Hp = H(pdir); a = rs / (pdir * Hp).sum()
        x += a * pdir; r -= a * Hp; rn = (r * r).sum()
        if rn < 1e-10 * len(r): break
        pdir = r + rn / rs * pdir; rs = rn
    return np.clip(x.reshape(n, n, n, 3), 0, 1)


def main(cfg_path):
    cfg = json.load(open(cfg_path))
    data = json.load(open(cfg['data']))
    src_items = [it for g in cfg['poco_groups'] for it in data[g]]
    src, qs_src, Q = pool(src_items, cfg['per_img'])
    dst, qs_dst, _ = pool(data[cfg.get('ref_group', 'S1_mau')], cfg['per_img'] * 3)
    print('mẫu', len(src), len(dst))

    # 1) tone: khớp phân vị độ sáng trung bình theo ảnh, có hệ số mạnh
    s = cfg['tone_strength']
    tx = np.concatenate([[0], qs_src, [1]]); ty = np.concatenate([[0], qs_src + s * (qs_dst - qs_src), [1]])
    ty = np.maximum.accumulate(ty)
    tone = lambda L: pchip(tx, ty, np.clip(L, 0, 1))
    print('tone', np.round(np.c_[tx, ty], 3).tolist())

    # 2) cân bằng cụm màu
    srcB = balanced(src, cfg['clusters'], cfg['n_ot'], cfg['cluster_power'])
    dstB = balanced(dst, cfg['clusters'], cfg['n_ot'], cfg['cluster_power'])
    recipe = json.load(open(cfg['base_recipe'])) if cfg.get('base_recipe') else None
    if recipe:  # nền = đặc tính đã biết của cuộn phim (công thức), dữ liệu chỉ tinh chỉnh thêm
        tone = lambda L: L
        srcT = apply_recipe(srcB, recipe)
    else:
        srcT = srcB.copy(); srcT[:, 0] = tone(srcB[:, 0])
    dstT = dstB.copy()

    # 3) optimal transport trên ảnh đã qua tone
    moved = idt(srcT, dstT, cfg['ot_iters'])
    out = srcT.copy()
    out[:, 0] = srcT[:, 0] + cfg['ot_L_weight'] * (moved[:, 0] - srcT[:, 0])
    dab = (moved[:, 1:] - srcT[:, 1:]) * cfg['ot_ab_strength']
    mag = np.linalg.norm(dab, axis=1, keepdims=True)
    lim = cfg['max_ab_shift']
    dab = dab * np.minimum(1, lim / np.maximum(mag, 1e-9))
    # khoá trung tính: màu gần xám/trắng của Poco giữ (gần) nguyên sắc, chỉ đổi tone
    lock = cfg.get('neutral_lock', 0.0)
    if lock:
        c_src = np.hypot(srcT[:, 1], srcT[:, 2])
        t = np.clip((c_src - cfg.get('neutral_c0', 0.02)) / (cfg.get('neutral_c1', 0.06) - cfg.get('neutral_c0', 0.02)), 0, 1)
        dab = dab * (1 - lock * (1 - t * t * (3 - 2 * t)))[:, None]
    out[:, 1:] = srcT[:, 1:] * cfg.get('base_chroma', 1.0) + dab

    # 4) nướng LUT: mẫu (P3) -> đích (P3), nền = chỉ tone
    src_rgb = oetf(np.clip(oklab_to_lin(srcB, M_P3), 0, 1))
    dst_rgb = oetf(to_gamut(out))
    n = 33; g = np.linspace(0, 1, n)
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    grid = lin_to_oklab(eotf(np.stack([R, G, B], -1).reshape(-1, 3)), M_P3)
    gl = apply_recipe(grid, recipe) if recipe else grid.copy()
    gl[:, 0] = tone(gl[:, 0])
    gl[:, 1:] *= cfg.get('base_chroma', 1.0)  # tính cách chung của cuộn phim cho vùng không có dữ liệu
    base = oetf(to_gamut(gl)).reshape(n, n, n, 3)
    lut = fit_lut(src_rgb, dst_rgb, base, cfg['lam_smooth'], cfg['lam_prior'])

    stem = os.path.join(os.path.dirname(cfg_path), cfg['id'])
    write_cube(lut, stem + '.cube', cfg['id'])
    write_png_strip(lut, stem + '.png')
    np.save(os.path.join(cfg['outdir'], 'lut.npy'), lut)
    render_samples(lut, cfg['outdir'])
    print('xong')


if __name__ == '__main__':
    main(sys.argv[1])
