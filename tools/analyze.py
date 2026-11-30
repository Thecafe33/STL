"""Đo đặc trưng màu của một nhóm ảnh (tone, ám màu theo vùng sáng, từng nhóm sắc độ)."""
import json, sys
import numpy as np
from colorlib import load, image_oklab, to_lch

SECTORS = {  # tâm sắc độ OKLCH (độ)
    'do': 25, 'cam_da': 60, 'vang': 100, 'xanh_la': 140,
    'xanh_ngoc': 195, 'xanh_duong': 250, 'tim': 300, 'hong': 345}
LBINS = [(0, .3), (.3, .5), (.5, .7), (.7, .85), (.85, 1.01)]


def collect(items):
    """items: list of (path, box|None, mask_watermark:bool)"""
    labs, per_img_pct = [], []
    for path, box, wm, force in items:
        rgb, prof = load(path, 900, box)
        prof = force or prof
        lab = image_oklab(rgb, prof)
        if wm:  # bỏ logo "POCO F9 Ultra" góc dưới trái
            h, w = lab.shape[:2]
            keep = np.ones((h, w), bool); keep[int(h * .9):, :int(w * .25)] = False
            lab = lab[keep]
        lab = lab.reshape(-1, 3)
        per_img_pct.append(np.percentile(lab[:, 0], [1, 5, 25, 50, 75, 95, 99]))
        labs.append(lab)
    return np.concatenate(labs), np.array(per_img_pct)


def circmean(h, w=None):
    r = np.radians(h)
    return np.degrees(np.arctan2(np.average(np.sin(r), weights=w), np.average(np.cos(r), weights=w))) % 360


def stats(lab, pct):
    L, C, H = to_lch(lab)
    out = {'L_pct_mean_per_image': dict(zip(['p1', 'p5', 'p25', 'p50', 'p75', 'p95', 'p99'], pct.mean(0).round(3).tolist()))}
    out['L_pct_pooled'] = dict(zip(['p1', 'p5', 'p25', 'p50', 'p75', 'p95', 'p99'], np.percentile(L, [1, 5, 25, 50, 75, 95, 99]).round(3).tolist()))
    neu = {}
    for lo, hi in LBINS:
        m = (C < 0.04) & (L >= lo) & (L < hi)
        if m.sum() > 200:
            neu[f'{lo}-{hi}'] = {'a': round(float(lab[m, 1].mean()), 4), 'b': round(float(lab[m, 2].mean()), 4), 'n': int(m.sum())}
    out['ngai_mau_trung_tinh'] = neu
    sec = {}
    names = list(SECTORS); centers = np.array(list(SECTORS.values()))
    d = np.abs(((H[:, None] - centers[None]) + 180) % 360 - 180)
    idx = d.argmin(1)
    colorful = C > 0.05
    for i, n in enumerate(names):
        m = colorful & (idx == i)
        if m.sum() < 300:
            sec[n] = None; continue
        sec[n] = {'ti_le': round(float(m.mean()), 4), 'hue': round(float(circmean(H[m], C[m])), 1),
                  'C_med': round(float(np.median(C[m])), 4), 'C_p90': round(float(np.percentile(C[m], 90)), 4),
                  'L_med': round(float(np.median(L[m])), 3)}
    out['nhom_mau'] = sec
    cl = {}
    for lo, hi in LBINS:
        m = (L >= lo) & (L < hi) & (C > 0.02)
        if m.sum() > 200:
            cl[f'{lo}-{hi}'] = round(float(np.median(C[m])), 4)
    out['do_dam_theo_do_sang'] = cl
    return out


if __name__ == '__main__':
    cfg = json.load(open(sys.argv[1]))
    res = {}
    for group, items in cfg.items():
        lab, pct = collect([(i['path'], i.get('box'), i.get('wm', False), i.get('prof')) for i in items])
        res[group] = stats(lab, pct)
    print(json.dumps(res, ensure_ascii=False, indent=1))
