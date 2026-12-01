"""Tạo bộ màu từ ảnh mẫu KHÔNG có ảnh gốc – so ĐÚNG VẬT VỚI VẬT (bản 7).

Vì sao: đo/khớp cả ảnh thì nội dung cảnh lấn át (tường trắng -> tưởng ảnh "sáng", gạch xanh -> kéo da sang xanh,
bê tông -> nén & ám lạnh cả áo trắng). Ở đây mỗi điểm ảnh được xếp vào một NHÓM (da, trắng, xám, tối, lá, xanh dương,
ấm, khác) nhờ mặt nạ AI tách người (cùng mô-đun với app) + màu sắc, rồi:
  1. Đo từng nhóm trên ảnh mẫu và trên ảnh Poco (phân vị độ sáng, độ đậm, sắc, ám màu).
     Độ sáng được CHUẨN HOÁ theo điểm trắng của chính ảnh (phân vị 97%): ảnh mẫu chụp trời âm/chiều tối thì mọi thứ
     tối theo, nhưng mắt vẫn thấy áo trắng là trắng, da sáng – nên so "da so với điểm trắng của ảnh", không so tuyệt đối.
     (Đã kiểm chứng: da/điểm trắng OTTD1 0.62 "da sẫm" < OTTD2 0.67 < Poco 0.69, khớp nhận xét của chủ dự án.)
  2. Đích cho điểm ảnh Poco = khớp phân bố TRONG CÙNG NHÓM (độ sáng theo phân vị, độ đậm theo tỉ lệ, sắc xoay, ám màu dịch),
     có hệ số mạnh/yếu riêng: da & trắng là "neo" (khớp mạnh, trọng số lớn), nhóm cảnh khớp nhẹ hơn.
  3. Nướng LUT 33³ bằng bình phương tối thiểu có ràng buộc mượt (ot_look.fit_lut).
  4. Tự kiểm tra: áp LUT lên ảnh Poco, đo lại từng nhóm, so với ảnh mẫu – nhóm nào lệch quá ngưỡng thì báo LỆCH.

python3 tools/region_match.py looks/OTTD4.match.json
cfg: { id, refs: [[ảnh, mặt nạ], ...], poco: [[ảnh, mặt nạ], ...], out_dir, strength: {nhóm: 0..1}, ... }
"""
import json, sys, os
import numpy as np
from PIL import Image
from colorlib import load, to_p3_encoded, eotf, oetf, lin_to_oklab, oklab_to_lin, M_P3
from lookengine import apply_lut, to_gamut, write_cube, pchip
from ot_look import fit_lut
from render import write_png_strip

GROUPS = ['da', 'ao_trang', 'trang', 'xam', 'toi', 'la', 'xanh', 'am', 'khac']
TEN = {'da': 'Da', 'ao_trang': 'Áo trắng', 'trang': 'Trắng', 'xam': 'Xám', 'toi': 'Tối', 'la': 'Cây lá', 'xanh': 'Xanh dương', 'am': 'Đỏ/cam/vàng/gỗ', 'khac': 'Khác'}
NEUTRAL = {'ao_trang', 'trang', 'xam', 'toi'}
ANCHOR = {'da', 'ao_trang'}   # so chặt: không phụ thuộc cảnh
# mạnh/yếu mặc định + trọng số khi nướng LUT (da và trắng là neo)
STRENGTH = {'da': 0.9, 'ao_trang': 0.9, 'trang': 0.7, 'xam': 0.6, 'toi': 0.7, 'la': 0.7, 'xanh': 0.7, 'am': 0.6, 'khac': 0.4}
WEIGHT = {'da': 4.0, 'ao_trang': 3.0, 'trang': 1.5, 'xam': 1.0, 'toi': 1.0, 'la': 1.0, 'xanh': 1.0, 'am': 1.0, 'khac': 0.5}
Q = np.linspace(0.02, 0.98, 25)


def load_lab(path, mask_path, max_side=700, box=None):
    rgb, prof = load(path, max_side, box)
    p3 = to_p3_encoded(rgb, prof)
    lab = lin_to_oklab(eotf(p3), M_P3)
    h, w = lab.shape[:2]
    if mask_path and os.path.exists(mask_path):
        m = np.asarray(Image.open(mask_path).convert('RGBA').resize((w, h), Image.BILINEAR), float) / 255
    else:
        m = np.zeros((h, w, 4))
    return p3, lab, m


def classify(lab, m):
    """Nhóm của mỗi điểm ảnh (mảng chỉ số GROUPS)."""
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b); H = np.degrees(np.arctan2(b, a)) % 360
    per, skin = m[..., 0], m[..., 1]
    g = np.full(L.shape, GROUPS.index('khac'))
    def put(sel, name): g[sel & (g == GROUPS.index('khac'))] = GROUPS.index(name)
    put((per > 0.8) & (skin > 0.6) & (C > 0.015) & (L > 0.25), 'da')
    put((per > 0.8) & (m[..., 2] > 0.6) & (C < 0.04) & (L >= 0.6), 'ao_trang')
    put((C < 0.035) & (L >= 0.74), 'trang')
    put(L < 0.2, 'toi')
    put((C < 0.03) & (L >= 0.2) & (L < 0.74), 'xam')
    put((C >= 0.03) & (H >= 100) & (H < 175), 'la')
    put((C >= 0.03) & (H >= 175) & (H < 300), 'xanh')
    put((C >= 0.035) & ((H < 100) | (H >= 330)), 'am')
    return g


def stats(lab, g, E):
    """Số đo từng nhóm: phân vị L, trung vị C, sắc (trung bình vòng), ám a/b (nhóm trung tính), tỉ lệ."""
    out = {}
    n = len(g)
    Ca = np.hypot(lab[:, 1], lab[:, 2]); col = (Ca > 0.03) & (g != GROUPS.index('da'))
    out['_C_all'] = float(np.median(Ca[col])) if col.sum() > 300 else None
    for k, name in enumerate(GROUPS):
        sel = g == k
        if sel.sum() < 300: out[name] = None; continue
        x = lab[sel].copy(); x[:, 0] = x[:, 0] / E[sel]; C = np.hypot(x[:, 1], x[:, 2])
        hm = np.degrees(np.arctan2((x[:, 2] * C).sum(), (x[:, 1] * C).sum()))
        out[name] = dict(n=int(sel.sum()), ti_le=float(sel.sum() / n), Lq=np.quantile(x[:, 0], Q),
                         L=float(np.median(x[:, 0])), C=float(np.median(C)), h=float(hm % 360),
                         a=float(np.mean(x[:, 1])), b=float(np.mean(x[:, 2])))
    return out


def pool(items, max_side, per_img, absolute=False):
    """Gộp điểm ảnh của nhiều ảnh; mỗi ảnh góp số điểm như nhau (ảnh nhiều tường không lấn át)."""
    rng = np.random.default_rng(3)
    P, LAB, G, E = [], [], [], []
    for it in items:
        path, mpath = it[0], it[1]; box = it[2] if len(it) > 2 else None
        p3, lab, m = load_lab(path, mpath, max_side, box)
        g = classify(lab, m)
        idx = rng.choice(lab.shape[0] * lab.shape[1], min(per_img, lab.shape[0] * lab.shape[1]), replace=False)
        P.append(p3.reshape(-1, 3)[idx]); LAB.append(lab.reshape(-1, 3)[idx]); G.append(g.reshape(-1)[idx])
        E.append(np.full(len(idx), 1.0 if absolute else max(np.quantile(lab[..., 0], 0.97), 0.3)))   # điểm trắng của ảnh (tuyệt đối: 1)
    return np.concatenate(P), np.concatenate(LAB), np.concatenate(G), np.concatenate(E)


def wrap(d): return (d + 180) % 360 - 180


def targets(lab, g, E, src, ref, strength, Et=None, strength_L=None):
    if Et is None: Et = E
    """Đích OKLab cho từng điểm ảnh Poco: khớp phân bố trong cùng nhóm."""
    out = lab.copy()
    for k, name in enumerate(GROUPS):
        sel = g == k
        s, r = src.get(name), ref.get(name)
        if not sel.any() or s is None: continue
        if r is None:
            # ảnh mẫu KHÔNG có nhóm này (vd. không có cây lá): theo "độ lì chung" của ảnh mẫu, giữ sắc & độ sáng
            if name in NEUTRAL or '_C_all' not in ref: continue
            gain = 1 + strength.get(name, STRENGTH[name]) * (np.clip(ref['_C_all'] / max(src['_C_all'], 1e-4), 0.35, 1.5) - 1)
            out[sel, 1:] = lab[sel, 1:] * gain
            continue
        t = strength.get(name, STRENGTH[name])
        x = lab[sel]
        # độ sáng: khớp phân vị trong nhóm (đường cong đơn điệu, mượt)
        xs = np.concatenate([[0], s['Lq'], [max(1.12, s['Lq'][-1] + 0.01)]]); ys = np.concatenate([[0], r['Lq'], [max(1.12, r['Lq'][-1] + 0.01)]])
        xs = np.maximum.accumulate(xs + np.arange(len(xs)) * 1e-6); ys = np.maximum.accumulate(ys)
        e, et = E[sel], Et[sel]   # điểm trắng trước / sau bộ màu: giữ đúng tỉ lệ "so với điểm trắng" của ảnh mẫu
        Ln = pchip(xs, ys, np.clip(x[:, 0] / e, 0, 1.12)) * et
        tL = (strength_L or {}).get(name, t)   # độ mạnh riêng cho độ sáng (vd. áo trắng: sửa ám màu đủ, sáng chỉ một phần)
        L = x[:, 0] + tL * (Ln - x[:, 0])
        a, b = x[:, 1], x[:, 2]
        if name in NEUTRAL:   # trung tính: chỉ dịch ám màu (giữ độ đậm vốn rất thấp)
            a = a + t * (r['a'] - s['a']); b = b + t * (r['b'] - s['b'])
        else:                 # có màu: tỉ lệ độ đậm + xoay sắc
            gain = 1 + t * (np.clip(r['C'] / max(s['C'], 1e-4), 0.35, 2.0) - 1)
            dh = np.radians(t * np.clip(wrap(r['h'] - s['h']), -25, 25))
            ca, sa = np.cos(dh), np.sin(dh)
            a, b = (a * ca - b * sa) * gain, (a * sa + b * ca) * gain
        out[sel] = np.stack([L, a, b], -1)
    return out


def build(cfg, bump=None):
    ms = cfg.get('max_side', 700)
    _, rlab, rg, rE = pool(cfg['refs'], ms, cfg.get('per_img', 60000), cfg.get('tuyet_doi', False))
    cfg['_ref_p97'] = float(np.mean([np.quantile(load_lab(it[0], it[1], ms, it[2] if len(it) > 2 else None)[1][..., 0], 0.97) for it in cfg['refs']]))
    src_p3, slab, sg, sE = pool(cfg['poco'], ms, cfg.get('per_img', 60000) // 2, cfg.get('tuyet_doi', False))
    ref, src = stats(rlab, rg, rE), stats(slab, sg, sE)
    ref_true = {k: (dict(v) if isinstance(v, dict) else v) for k, v in ref.items()}
    for name, d in (bump or {}).items():   # bù phần LUT mượt chưa với tới (vòng lặp tinh chỉnh)
        if ref.get(name): ref[name] = dict(ref[name]); ref[name]['Lq'] = ref[name]['Lq'] + d
    base_lut = None
    if cfg.get('base_lut'):
        from soften_lut import read_strip
        bl = read_strip(cfg['base_lut'])
        sEt = lin_to_oklab(eotf(apply_lut(oetf(oklab_to_lin(np.stack([sE, 0 * sE, 0 * sE], -1), M_P3)), bl)), M_P3)[:, 0]
    else: sEt = sE
    # điểm trắng của ảnh: ảnh mẫu có trắng dịu (không chói) thì hạ điểm trắng của ảnh Poco theo (mọi nhóm tính theo nó)
    dt = cfg.get('diem_trang', 0.0)
    if dt:
        k = float(np.mean(np.unique(rE)) / np.mean(np.unique(sE)))
        sEt = sEt * (1 + dt * (k - 1))
        print(f'điểm trắng: mẫu {np.mean(np.unique(rE)):.3f} / Poco {np.mean(np.unique(sE)):.3f} -> nhân {1 + dt * (k - 1):.3f}')
    tgt = targets(slab, sg, sE, src, ref, cfg.get('strength', {}), sEt, cfg.get('strength_sang'))
    if cfg.get('base_lut'):
        # Giữ "tính cách cảnh" của bộ màu đã duyệt (công thức), chỉ NEO da & áo trắng theo số đo đúng-vật-với-vật
        from soften_lut import read_strip
        base_lut = read_strip(cfg['base_lut'])
        keep = np.isin(sg, [GROUPS.index(n) for n in GROUPS if n not in cfg.get('neo', sorted(ANCHOR))])
        tgt[keep] = lin_to_oklab(eotf(apply_lut(src_p3[keep], base_lut)), M_P3)
    # trọng số theo nhóm, chuẩn hoá theo số điểm của nhóm (nhóm nhỏ như da vẫn có tiếng nói)
    w = np.zeros(len(sg))
    for k, name in enumerate(GROUPS):
        sel = sg == k
        if sel.any(): w[sel] = WEIGHT[name] * cfg.get('weight', {}).get(name, 1.0) / sel.sum() ** cfg.get('can_bang', 0.5)
    rng = np.random.default_rng(5)
    idx = rng.choice(len(sg), 160000, p=w / w.sum())
    dst = oetf(to_gamut(tgt[idx]))
    n = 33; gl = np.linspace(0, 1, n)
    B, G, R = np.meshgrid(gl, gl, gl, indexing='ij')
    base = np.stack([R, G, B], -1) if base_lut is None else base_lut
    lut = fit_lut(src_p3[idx], dst, base, cfg.get('lam_smooth', 2.0), cfg.get('lam_prior', 0.3))
    if cfg.get('nen_sang'):   # trắng dịu như ảnh mẫu: nén vùng sáng (đường cong mềm trên độ sáng OKLab)
        k, top = cfg['nen_sang']   # giữ nguyên dưới k; trắng thuần (1.0) -> top
        lab = lin_to_oklab(eotf(lut.reshape(-1, 3)), M_P3); L = lab[:, 0]
        t = np.clip((L - k) / (1 - k), 0, 1)
        Ln = np.where(L > k, k + (1 - k) * (t + (top - 1) / (1 - k) * t * t), L)   # độ dốc 1 tại k (không gãy)
        r = np.where(L > 1e-4, Ln / np.maximum(L, 1e-4), 1)
        lab[:, 0] = Ln; lab[:, 1:] *= np.clip(r, cfg.get('nen_sang_mau', 0.8), 1)[:, None]   # giữ độ đậm (da) khi nén sáng
        lut = oetf(to_gamut(lab)).reshape(lut.shape)
    return lut, ref_true, src


def check(lut, cfg, ref, want_dev=False):
    """Áp LUT lên ảnh Poco, đo lại theo nhóm (nhóm xếp theo ảnh GỐC), so với ảnh mẫu."""
    ms = cfg.get('max_side', 700)
    src_p3, slab, sg, sE = pool(cfg['poco'], ms, 40000, cfg.get('tuyet_doi', False))
    out = lin_to_oklab(eotf(apply_lut(src_p3, lut)), M_P3)
    # điểm trắng sau bộ màu của từng ảnh: xấp xỉ bằng điểm trắng gốc đổi qua LUT
    eo = lin_to_oklab(eotf(apply_lut(oetf(oklab_to_lin(np.stack([sE, 0 * sE, 0 * sE], -1), M_P3)), lut)), M_P3)[:, 0]
    before, after = stats(slab, sg, sE), stats(out, sg, np.maximum(eo, 0.3))
    tol = dict(L=0.045, Cr=0.2, h=8, ab=0.008)
    rows, bad, dev = [], [], {}
    # độ chói: phân vị 97% độ sáng của ảnh (trắng có dịu như ảnh mẫu không)
    rq = cfg.get('_ref_p97')
    if rq:
        q = []
        for it in cfg['poco'][:14]:
            p3, lab, _ = load_lab(it[0], it[1], ms)
            q.append(np.quantile(lin_to_oklab(eotf(apply_lut(p3.reshape(-1, 3), lut)), M_P3)[:, 0], 0.97))
        d = float(np.mean(q)) - rq
        rows.append(f"{'Độ chói (p97)':16s} mẫu {rq:.3f} | Poco sau bộ màu {np.mean(q):.3f} (lệch {d:+.3f})" + ('   <<< LỆCH: chói' if d > 0.04 else '   ok'))
        if d > 0.04: bad.append('trang')
    if ref.get('_C_all') and after.get('_C_all'):
        rows.append(f"{'Độ đậm chung':16s} mẫu {ref['_C_all']:.3f} | Poco {before['_C_all']:.3f} -> {after['_C_all']:.3f}   (tham khảo)")
    for name in GROUPS:
        r, b0, a = ref.get(name), before.get(name), after.get(name)
        if not (r and a and b0) or name == 'khac': continue
        dL = a['L'] - r['L']; dev[name] = dL
        line = f"{TEN[name]:16s} sáng/điểm trắng: mẫu {r['L']:.3f} | Poco {b0['L']:.3f} -> {a['L']:.3f} (lệch {dL:+.3f})"
        flags = []
        # độ sáng nhóm cảnh phụ thuộc nội dung cảnh -> chỉ xét chặt da & trắng
        if name in ANCHOR and abs(dL) > tol['L']: flags.append('sáng')
        if name in NEUTRAL:
            dab = np.hypot(a['a'] - r['a'], a['b'] - r['b'])
            line += f" · ám a/b mẫu {r['a']:+.4f}/{r['b']:+.4f} -> {a['a']:+.4f}/{a['b']:+.4f}"
            if dab > tol['ab']: flags.append('ám màu')
        else:
            cr = a['C'] / max(r['C'], 1e-4); dh = wrap(a['h'] - r['h'])
            line += f" · đậm mẫu {r['C']:.3f} -> {a['C']:.3f} (x{cr:.2f}) · sắc {r['h']:.0f}° -> {a['h']:.0f}° ({dh:+.0f}°)"
            if name in ANCHOR or abs(cr - 1) > 2 * tol['Cr']:
                if abs(cr - 1) > tol['Cr']: flags.append('độ đậm')
                if name in ANCHOR and abs(dh) > tol['h']: flags.append('sắc')
        line += ('   <<< LỆCH: ' + ', '.join(flags)) if flags else ('   ok' if name in ANCHOR or name in NEUTRAL else '   (tham khảo – phụ thuộc cảnh)')
        if flags: bad.append(name)
        rows.append(line)
    return (rows, bad, dev) if want_dev else (rows, bad)


def main(path):
    cfg = json.load(open(path))
    bump = {}
    for it in range(cfg.get('vong', 3)):   # tinh chỉnh: nhóm neo còn lệch sáng thì đẩy đích thêm rồi nướng lại
        lut, ref, src = build(cfg, bump)
        rows, bad, dev = check(lut, cfg, ref, want_dev=True)
        miss = {n: d for n, d in dev.items() if n in ANCHOR and abs(d) > 0.015}
        if not miss: break
        for n, d in miss.items(): bump[n] = bump.get(n, 0) - d
    print(f"=== {cfg['id']}: kiểm tra theo nhóm (ảnh Poco sau bộ màu so với ảnh mẫu) ===")
    for r in rows: print(r)
    print('KẾT QUẢ:', 'ĐẠT' if not bad else 'LỆCH ở ' + ', '.join(TEN[b] for b in bad))
    stem = os.path.join(cfg.get('out_dir', os.path.dirname(path)), cfg['id'])
    write_cube(lut, stem + '.cube', cfg['id']); write_png_strip(lut, stem + '.png')
    return bad


def check_only(path, lut_png):
    """Chỉ kiểm tra một LUT có sẵn (vd. bộ màu cũ) theo nhóm, không nướng lại."""
    from soften_lut import read_strip
    cfg = json.load(open(path))
    _, rlab, rg, rE = pool(cfg['refs'], cfg.get('max_side', 700), cfg.get('per_img', 60000), cfg.get('tuyet_doi', False))
    rows, bad = check(read_strip(lut_png), cfg, stats(rlab, rg, rE))
    print(f"=== kiểm tra {os.path.basename(lut_png)} ===")
    for r in rows: print(r)
    print('KẾT QUẢ:', 'ĐẠT' if not bad else 'LỆCH ở ' + ', '.join(TEN[b] for b in bad))
    return bad


if __name__ == '__main__':
    if len(sys.argv) > 3 and sys.argv[2] == '--kiem-tra': check_only(sys.argv[1], sys.argv[3])
    else: main(sys.argv[1])
