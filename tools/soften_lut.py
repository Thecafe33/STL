"""Làm mềm chuyển sáng–tối của một LUT mà vẫn giữ màu.

- Độ sáng: thay bằng đường cong ĐƠN ĐIỆU, mượt (hồi quy trên toàn bộ ô của LUT), giảm bớt độ gắt (k_L),
  thêm "vai" mềm ở vùng sáng và "chân" mềm ở vùng tối.
- Màu (a, b): giữ của LUT gốc, chỉ làm mượt nhẹ để bỏ răng cưa.

python3 tools/soften_lut.py vao.png ra_ten k_L sigma_ab [toe=0.04] [shoulder=0.05] [keep_local=0]
"""
import sys, os
import numpy as np
from PIL import Image
from colorlib import eotf, oetf, lin_to_oklab, M_P3
from lookengine import pchip, to_gamut, write_cube
from render import write_png_strip


def read_strip(p, n=33):
    s = np.asarray(Image.open(p).convert('RGB'), float) / 255
    return np.stack([s[:, b * n:(b + 1) * n] for b in range(n)])


def blur3(x, sig):
    if sig <= 0: return x
    k = np.exp(-0.5 * (np.arange(-3, 4) / sig) ** 2); k /= k.sum()
    for ax in range(3):
        x = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 3, mode='edge'), k, 'valid'), ax, x)
    return x


RESID_SIGMA = 1.2


def soften(lut, kL=0.7, sig_ab=1.0, toe=0.04, shoulder=0.05, keep_local=0.0):
    n = lut.shape[0]; g = np.linspace(0, 1, n)
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    Li = lin_to_oklab(eotf(np.stack([R, G, B], -1).reshape(-1, 3)), M_P3)
    Lo = lin_to_oklab(eotf(lut.reshape(-1, 3)), M_P3)
    # đường cong độ sáng: trung vị theo dải, ép đơn điệu, làm mượt
    bins = np.linspace(0, 1, 26); xs, ys = [], []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (Li[:, 0] >= lo) & (Li[:, 0] < hi)
        if m.sum(): xs.append(np.median(Li[m, 0])); ys.append(np.median(Lo[m, 0]))
    xs, ys = np.array(xs), np.array(ys)
    keep = np.r_[True, np.diff(xs) > 1e-3] & (xs > 1e-3) & (xs < 1 - 1e-3)   # mốc phải tăng dần
    xs, ys = xs[keep], ys[keep]
    ys = np.convolve(np.pad(ys, 2, mode='edge'), np.ones(5) / 5, 'valid')
    ys = np.maximum.accumulate(ys)
    ys = xs + kL * (ys - xs)                     # giảm độ gắt
    tx = np.concatenate([[0], xs, [1]]); ty = np.maximum.accumulate(np.concatenate([[0], ys, [1]]))
    Lnew = pchip(tx, ty, Li[:, 0])
    if keep_local:  # giữ phần sáng/tối riêng của từng màu (đã làm mượt), không ép mọi màu theo một đường cong
        resid = (Lo[:, 0] - pchip(tx, ty, Li[:, 0])).reshape(n, n, n)
        Lnew = Lnew + keep_local * blur3(resid[..., None], RESID_SIGMA).reshape(-1)
    # chân & vai mềm: nén nhẹ hai đầu thay vì cắt
    Lnew = Lnew + toe * (1 - Lnew) * np.exp(-Lnew / 0.12) - shoulder * Lnew * np.exp(-(1 - Lnew) / 0.10)
    ab = blur3(Lo[:, 1:].reshape(n, n, n, 2), sig_ab).reshape(-1, 2)
    # giữ độ đậm tương đối khi độ sáng thay đổi
    # làm mượt chỉ đổi HƯỚNG màu, giữ nguyên độ đậm của bảng gốc (tránh bóng tối bị nhạt màu)
    c0 = np.hypot(Lo[:, 1], Lo[:, 2]); c1 = np.hypot(ab[:, 0], ab[:, 1])
    ab = ab * (c0 / np.maximum(c1, 1e-6))[:, None]
    scale = np.sqrt(np.clip(Lnew, 1e-3, 1) / np.clip(Lo[:, 0], 1e-3, 1))
    out = np.c_[Lnew, ab * np.clip(scale, 0.9, 1.1)[:, None]]
    res = oetf(to_gamut(out)).reshape(n, n, n, 3)
    gL = np.array([lin_to_oklab(eotf(res[i, i, i][None]), M_P3)[0, 0] for i in range(n)])
    sl = np.diff(gL) / np.diff(Li.reshape(n, n, n, 3)[np.arange(n), np.arange(n), np.arange(n), 0])
    print(f'trục xám sau khi làm mềm: độ dốc min {sl.min():.2f} max {sl.max():.2f}')
    return res


if __name__ == '__main__':
    src, name, kL, sig = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
    toe = float(sys.argv[5]) if len(sys.argv) > 5 else 0.04
    sh = float(sys.argv[6]) if len(sys.argv) > 6 else 0.05
    kl = float(sys.argv[7]) if len(sys.argv) > 7 else 0.0
    lut = soften(read_strip(src), kL, sig, toe, sh, kl)
    write_png_strip(lut, name + '.png'); write_cube(lut, name + '.cube', os.path.basename(name))
