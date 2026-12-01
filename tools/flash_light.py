"""Đèn flash ảo cho Gx7 – bản đồ ánh sáng tính từ độ sâu (Depth Anything V2) + mặt nạ người.

Giống hệt js/ai/light.js (cùng thuật toán, cùng tham số) để thử trên máy tính trước khi đưa vào app.

Ánh sáng flash thật lên chủ thể ở gần:
  1. Giảm theo khoảng cách (1/z²): vật cùng độ sâu với chủ thể (mặt đất dưới chân, đồ cầm tay, ghế) được
     sáng lên như chủ thể -> chủ thể "đứng trong" cảnh, không như cắt dán.
  2. Khối 3D: pháp tuyến lấy từ độ sâu, ánh sáng Lambert -> mặt/tay/áo sáng ở giữa, tối dần về viền.
  3. Bóng đổ: tia từ điểm ảnh hướng về đèn (đèn lệch trên-trái ống kính); gặp phần chủ thể gần hơn đủ nhiều
     -> nằm trong bóng (bóng tay trên áo, bóng cằm trên cổ, bóng người lên nền sát sau lưng).
  4. Bóng loáng trên da (phản xạ gương nhẹ).
Đầu ra (cùng kích thước mặt nạ): gain (stop, cộng vào ánh sáng tuyến tính) và spec (cộng thêm, tuyến tính).
"""
import numpy as np
from clarity import blur

P = dict(
    light=(-0.30, -0.95),   # hướng tới đèn trên ảnh (x phải, y xuống) – đèn ở trên, hơi trái
    elev=1.6,               # độ "cao" của đèn so với mặt ảnh (lớn = đèn gần trục ống kính, bóng ngắn)
    near_lift=1.3,          # stop: nâng vật ở cùng độ sâu chủ thể nhưng không phải người (đất, đồ cầm tay)
    shape=0.6,              # độ mạnh khối Lambert (stop ở chỗ nghiêng nhất)
    depth_scale=9.0,        # đổi chênh lệch độ sâu tương đối -> độ dốc bề mặt
    shadow=0.85,            # stop: độ tối của bóng đổ
    shadow_len=0.06,        # độ dài tối đa của tia bóng (theo cạnh dài)
    shadow_bias=0.035,      # chênh lệch độ sâu tối thiểu để coi là có vật chắn
    spec=0.035,              # cường độ bóng loáng trên da
    spec_pow=18.0,
    shape_cloth=0.2,        # khối trên quần áo (phần của shape)
    skin_lift=0.2,          # stop: đèn flash làm da sáng thêm
    rim=0.35,               # pháp tuyến quay ra ở viền (vật tròn)
)


def light_map(D, m, p=P):
    """D: độ sâu nghịch (disparity, 0 xa .. 1 gần) HxW · m: mặt nạ HxWx4 (chủ thể, da, áo, tóc) 0..1."""
    H, W = D.shape; S = max(H, W)
    per = m[..., 0]
    core = per > 0.9
    ds = np.median(D[core]) if core.sum() > 50 else np.quantile(D, 0.9)
    rel = D / max(ds, 1e-3)                      # 1 = độ sâu chủ thể
    Ds = blur(rel, 0.006 * S)                    # bỏ nhiễu nhỏ để lấy pháp tuyến
    # --- 1. vật ở cùng độ sâu (không phải người) được đèn chiếu: nâng về phía chủ thể
    near = np.clip((rel - 0.72) / 0.22, 0, 1); near = near * near * (3 - 2 * near)
    # dải sát viền người: độ sâu AI bị loang ra nền -> không nâng (tránh quầng)
    band = np.clip(blur(per, 0.015 * S) * 2.5, 0, 1)
    near = near * (1 - np.maximum(band, per))
    gain = p['near_lift'] * near
    # --- 2. khối: pháp tuyến từ độ sâu (chỉ trên chủ thể; nền giữ phẳng)
    gy, gx = np.gradient(Ds)
    k = p['depth_scale'] * S / 1000.0
    nx, ny, nz = -gx * k * 100, -gy * k * 100, np.ones_like(Ds)
    # gần viền người: pháp tuyến quay ra ngoài theo hướng gradient mặt nạ (vật tròn)
    pb = blur(per, 0.012 * S); my, mx = np.gradient(pb)
    edge = np.clip(1 - np.abs(2 * pb - 1), 0, 1)
    inner = np.clip((per - 0.5) * 2, 0, 1)
    nx += mx * S * p['rim'] * edge * inner; ny += my * S * p['rim'] * edge * inner
    n = np.stack([nx, ny, nz], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    lx, ly = p['light']; l = np.array([lx, ly, p['elev']]); l /= np.linalg.norm(l)
    ndl = np.clip(n @ l, 0.05, 1) / l[2]          # 1 = mặt nhìn thẳng
    shape_stop = np.log2(np.clip(ndl, 0.45, 1.1)) * p['shape']
    # khối rõ trên da/tóc; áo trắng của flash gần như phẳng (giữ trắng tới tận mép)
    sk, cl, hr = m[..., 1], m[..., 2], m[..., 3]
    wshape = (sk + hr + p['shape_cloth'] * cl) / np.maximum(sk + cl + hr, 1e-3)
    gain += shape_stop * per * np.clip(wshape, 0, 1)
    gain += p['skin_lift'] * per * sk
    # --- 3. bóng đổ (ray-march trên ảnh về phía đèn)
    dx, dy = lx / np.hypot(lx, ly), ly / np.hypot(lx, ly)
    L = int(p['shadow_len'] * S); steps = 24
    shadow = np.zeros_like(D)
    yy, xx = np.mgrid[0:H, 0:W]
    for i in range(1, steps + 1):
        t = L * i / steps
        qx = np.clip(np.round(xx + dx * t).astype(int), 0, W - 1); qy = np.clip(np.round(yy + dy * t).astype(int), 0, H - 1)
        occ = rel[qy, qx] - rel                      # vật chắn gần hơn bao nhiêu
        need = p['shadow_bias'] + t / S / p['elev'] * 0.8   # càng xa càng cần chênh nhiều (tia đi lên)
        s = np.clip((occ - need) / 0.04, 0, 1) * per[qy, qx]
        shadow = np.maximum(shadow, s * (1 - 0.5 * i / steps))   # bóng xa thì nhạt (penumbra)
    shadow = blur(shadow, 0.003 * S)
    # bóng chỉ rơi lên vật được đèn chiếu: chủ thể và vật cùng độ sâu
    lit = np.maximum(per, near) * inner_or(per)
    gain -= p['shadow'] * shadow * lit
    # --- 4. bóng loáng trên da
    h = l + np.array([0, 0, 1.0]); h /= np.linalg.norm(h)
    spec = p['spec'] * np.clip(n @ h, 0, 1) ** p['spec_pow'] * m[..., 1] * (1 - shadow)
    spec = spec[..., None] * np.array([1.0, 0.93, 0.85])   # ánh flash hơi ấm trên da
    return gain, spec, shadow, ndl


def inner_or(per):
    return np.clip((per - 0.3) / 0.5, 0, 1)


def apply(X, gain, spec, intensity=1.0):
    """X: ảnh P3 đã mã hoá (sau Gx7 theo vùng). Nhân ánh sáng trong không gian tuyến tính."""
    from colorlib import eotf, oetf
    lin = eotf(X) * np.exp2(gain * intensity)[..., None] + spec * intensity
    return oetf(np.clip(lin, 0, 1))
