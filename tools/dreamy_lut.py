"""Thêm chất 'thơ' cho một LUT đã học: tối nâng nhẹ (phim), tương phản mềm, sáng cuộn êm,
lá/nắng ngả vàng ấm, trời pastel. python3 dreamy_lut.py vào.png ra_stem [mức 0..1]"""
import sys, numpy as np
from colorlib import eotf, oetf, lin_to_oklab, M_P3, to_lch
from lookengine import to_gamut, write_cube
from render import write_png_strip
from soften_lut import read_strip

def dreamy(lut, k=1.0):
    lab = lin_to_oklab(eotf(lut), M_P3); L = lab[..., 0]
    L2 = 0.08 + 0.89 * L                                  # nâng điểm đen, hạ điểm trắng chút
    L2 = 0.56 + (L2 - 0.56) * 0.88                        # tương phản mềm
    _, C, h = to_lch(lab)
    def bump(c, w): d = (h - c + 180) % 360 - 180; return np.exp(-0.5 * (d / w) ** 2)
    leaf, sky = bump(100, 35), bump(235, 30)
    dh = leaf * np.clip(95 - h, -25, 25) * 1.0            # lá/nắng -> vàng ấm
    C2 = C * (1 - 0.08 * sky) * (1 + 0.22 * leaf) * (0.9 + 0.1 * np.clip(L / 0.6, 0, 1))
    L2 = L2 + 0.025 * sky * np.clip((L - 0.5) / 0.3, 0, 1)
    L2 = L2 + 0.035 * leaf * np.clip((L - 0.25) / 0.3, 0, 1)   # lá phát sáng nhẹ
    h2 = np.radians(h + dh)
    out = np.stack([L2, C2 * np.cos(h2), C2 * np.sin(h2)], -1)
    out[..., 2] += 0.006 * np.clip(1 - L / 0.4, 0, 1)     # bóng hơi ấm
    out = lab + k * (out - lab)
    return oetf(to_gamut(out))

if __name__ == '__main__':
    lut = dreamy(read_strip(sys.argv[1]), float(sys.argv[3]) if len(sys.argv) > 3 else 1.0)
    write_cube(lut, sys.argv[2] + '.cube', 'I3'); write_png_strip(lut, sys.argv[2] + '.png')
