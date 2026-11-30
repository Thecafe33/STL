"""Căn mềm ảnh đã chỉnh theo ảnh gốc: đo độ lệch theo từng ô, làm mượt, nội suy rồi kéo ảnh.
Dùng khi ảnh chỉnh bị phóng/méo nhẹ so với ảnh gốc (lệch không đều trên ảnh)."""
import numpy as np
from pair_look import phase_shift


def bilinear(img, yy, xx):
    h, w = img.shape[:2]
    yy = np.clip(yy, 0, h - 1.001); xx = np.clip(xx, 0, w - 1.001)
    y0 = np.floor(yy).astype(int); x0 = np.floor(xx).astype(int)
    fy = (yy - y0)[..., None]; fx = (xx - x0)[..., None]
    return (img[y0, x0] * (1 - fy) * (1 - fx) + img[y0, x0 + 1] * (1 - fy) * fx
            + img[y0 + 1, x0] * fy * (1 - fx) + img[y0 + 1, x0 + 1] * fy * fx)


def warp_to(a, b, tile=160, step=80, max_shift=40):
    """Trả về b đã kéo cho khớp a (cả hai là mảng HxWx3)."""
    H, W = a.shape[:2]
    tile = min(tile, H, W); step = max(16, min(step, tile // 2))
    la, lb = a.mean(2), b.mean(2)
    ys = list(range(0, H - tile + 1, step)); xs = list(range(0, W - tile + 1, step))
    dy = np.zeros((len(ys), len(xs))); dx = np.zeros_like(dy)
    for i, y in enumerate(ys):
        for j, x in enumerate(xs):
            s = phase_shift(la[y:y + tile, x:x + tile], lb[y:y + tile, x:x + tile])
            if max(abs(s[0]), abs(s[1])) < max_shift: dy[i, j], dx[i, j] = s

    def med(f):
        g = np.pad(f, 1, mode='edge')
        return np.median(np.stack([g[i:i + f.shape[0], j:j + f.shape[1]] for i in range(3) for j in range(3)]), 0)
    dy, dx = med(med(dy)), med(med(dx))
    cy = np.array(ys) + tile / 2; cx = np.array(xs) + tile / 2
    Y, X = np.mgrid[0:H, 0:W].astype(float)

    def interp(f):
        r = np.array([np.interp(X[0], cx, row) for row in f])
        return np.array([np.interp(Y[:, 0], cy, r[:, k]) for k in range(W)]).T
    return bilinear(b, Y - interp(dy), X - interp(dx))
