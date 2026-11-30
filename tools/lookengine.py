"""Bộ máy áp công thức màu (recipe) trong OKLab và nướng ra 3D LUT.

Thứ tự: tone (chỉ L) -> từng nhóm sắc độ (hue/độ đậm/độ sáng) -> độ đậm theo độ sáng
        -> ám màu theo vùng sáng (split tone) -> nén gam màu mềm vào Display P3.
"""
import numpy as np
from colorlib import eotf, oetf, lin_to_oklab, oklab_to_lin, M_P3


def pchip(xs, ys, x):
    """Nội suy đơn điệu (không vọt lố) – dùng cho đường cong tone."""
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    h = np.diff(xs); d = np.diff(ys) / h
    m = np.zeros_like(xs)
    for k in range(1, len(xs) - 1):
        if d[k - 1] * d[k] > 0:
            w1, w2 = 2 * h[k] + h[k - 1], h[k] + 2 * h[k - 1]
            m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])
    m[0], m[-1] = d[0], d[-1]
    x = np.clip(x, xs[0], xs[-1])
    k = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    t = (x - xs[k]) / h[k]
    h00, h10 = 2 * t**3 - 3 * t**2 + 1, t**3 - 2 * t**2 + t
    h01, h11 = -2 * t**3 + 3 * t**2, t**3 - t**2
    return h00 * ys[k] + h10 * h[k] * m[k] + h01 * ys[k + 1] + h11 * h[k] * m[k + 1]


def periodic_interp(centers, values, hue):
    """Nội suy tuyến tính vòng tròn 360° giữa các tâm nhóm màu (chuyển tiếp mượt)."""
    order = np.argsort(centers)
    c = np.asarray(centers, float)[order]; v = np.asarray(values, float)[order]
    c2 = np.concatenate([c - 360, c, c + 360]); v2 = np.concatenate([v, v, v])
    # làm mượt kiểu cosine giữa hai tâm liền kề
    k = np.clip(np.searchsorted(c2, hue) - 1, 0, len(c2) - 2)
    t = (hue - c2[k]) / (c2[k + 1] - c2[k])
    t = 0.5 - 0.5 * np.cos(np.pi * t)
    return v2[k] * (1 - t) + v2[k + 1] * t


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def zone_interp(zones, values, L):
    """Giá trị theo tâm vùng sáng, nội suy mượt."""
    return np.interp(L, zones, values)


def apply_recipe(lab, r):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b); H = np.degrees(np.arctan2(b, a)) % 360

    # 1) Tone – chỉ độ sáng
    tc = r['tone_curve']
    L2 = pchip(tc['x'], tc['y'], np.clip(L, 0, 1))

    # 2) Từng nhóm sắc độ; màu càng nhạt càng ít bị tác động
    hs = r['hue_sectors']
    cen = [s['center'] for s in hs.values()]
    w = smoothstep(hs_w0 := r.get('hue_weight_c0', 0.015), r.get('hue_weight_c1', 0.06), C)
    dH = periodic_interp(cen, [s['dh'] for s in hs.values()], H) * w
    gC = 1 + (periodic_interp(cen, [s['chroma'] for s in hs.values()], H) - 1) * w
    dL = periodic_interp(cen, [s['dl'] for s in hs.values()], H) * w
    H2 = H + dH; C2 = C * gC; L2 = L2 + dL * smoothstep(0.05, 0.25, L2) * (1 - smoothstep(0.9, 1.0, L2))

    # 2b) Xanh nhạt (nước, bóng râm, kính...) xoay về teal tuỳ độ sáng; trời xanh đậm thì giữ
    br = r.get('blue_low_rotate')
    if br:
        d = ((H - br['center']) + 180) % 360 - 180
        win = np.cos(np.clip(d / br['width'], -1, 1) * np.pi / 2) ** 2
        wl = (1 - smoothstep(br['c0'], br['c1'], C)) * smoothstep(0.006, 0.02, C)
        H2 = H2 + np.interp(L2, br['L'], br['dh']) * win * wl
        C2 = C2 * (1 + (np.interp(L2, br['L'], br['chroma']) - 1) * win * wl)

    # 3) Độ đậm theo độ sáng (sau tone)
    cz = r['chroma_by_L']
    C2 = C2 * zone_interp(cz['L'], cz['gain'], L2)

    # 3b) Nén độ đậm của trời xanh quá rực (kiểu điện thoại) – nén mềm trên ngưỡng
    sk = r.get('sky_compress')
    if sk:
        d = ((H - sk['center']) + 180) % 360 - 180
        win = np.cos(np.clip(d / sk['width'], -1, 1) * np.pi / 2) ** 2
        over = np.maximum(C2 - sk['knee'], 0)
        C2 = C2 - over * (1 - sk['slope']) * win


    a2 = C2 * np.cos(np.radians(H2)); b2 = C2 * np.sin(np.radians(H2))

    # 4) Ám màu theo vùng sáng – mạnh nhất ở màu trung tính
    st = r['split_tone']
    neutral_w = 1 - st.get('colorful_falloff', 0.5) * smoothstep(st.get('c0', 0.04), st.get('c1', 0.15), C2)
    a2 = a2 + zone_interp(st['L'], st['da'], L2) * neutral_w
    b2 = b2 + zone_interp(st['L'], st['db'], L2) * neutral_w

    return np.stack([np.clip(L2, 0, 1), a2, b2], -1)


def to_gamut(lab, M=M_P3, iters=14):
    """Nén độ đậm (giữ L, hue) cho tới khi nằm trong gam màu – tránh vỡ/bệt màu."""
    lo = np.zeros(lab.shape[:-1]); hi = np.ones(lab.shape[:-1])
    def inside(s):
        t = lab.copy(); t[..., 1] *= s; t[..., 2] *= s
        rgb = oklab_to_lin(t, M)
        return np.all((rgb >= -1e-4) & (rgb <= 1 + 1e-4), -1)
    ok = inside(hi)
    for _ in range(iters):
        mid = (lo + hi) / 2
        good = inside(mid)
        lo = np.where(good, mid, lo); hi = np.where(good, hi, mid)
    s = np.where(ok, 1.0, lo)
    out = lab.copy(); out[..., 1] *= s; out[..., 2] *= s
    return np.clip(oklab_to_lin(out, M), 0, 1)


def bake_lut(recipe, n=33):
    g = np.linspace(0, 1, n)
    # thứ tự .cube: R thay đổi nhanh nhất
    B, G, R = np.meshgrid(g, g, g, indexing='ij')
    rgb = np.stack([R, G, B], -1).reshape(-1, 3)
    lab = lin_to_oklab(eotf(rgb), M_P3)
    out = oetf(to_gamut(apply_recipe(lab, recipe)))
    return out.reshape(n, n, n, 3)  # [b][g][r]


def apply_lut(rgb, lut):
    """Nội suy tam tuyến tính – giống hệt cách GPU sẽ làm trong app."""
    n = lut.shape[0]
    p = np.clip(rgb, 0, 1) * (n - 1)
    i0 = np.floor(p).astype(int); i0 = np.clip(i0, 0, n - 2); f = p - i0
    r0, g0, b0 = i0[..., 0], i0[..., 1], i0[..., 2]
    fr, fg, fb = f[..., 0:1], f[..., 1:2], f[..., 2:3]
    def L(db, dg, dr): return lut[b0 + db, g0 + dg, r0 + dr]
    c00 = L(0, 0, 0) * (1 - fr) + L(0, 0, 1) * fr
    c01 = L(0, 1, 0) * (1 - fr) + L(0, 1, 1) * fr
    c10 = L(1, 0, 0) * (1 - fr) + L(1, 0, 1) * fr
    c11 = L(1, 1, 0) * (1 - fr) + L(1, 1, 1) * fr
    c0 = c00 * (1 - fg) + c01 * fg; c1 = c10 * (1 - fg) + c11 * fg
    return c0 * (1 - fb) + c1 * fb


def write_cube(lut, path, title):
    n = lut.shape[0]
    with open(path, 'w') as f:
        f.write(f'TITLE "{title}"\n# STL – miền vào/ra: Display P3 (đường cong sRGB)\nLUT_3D_SIZE {n}\n')
        for v in lut.reshape(-1, 3):
            f.write(f'{v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n')
