"""Áp một LUT lên ảnh mẫu Poco, lưu bản P3 để đo và bảng so sánh."""
import os, glob
import numpy as np
from PIL import Image, ImageDraw
from colorlib import load, to_p3_encoded, to_srgb_encoded
from lookengine import apply_lut


def render_samples(lut, outdir, label='S1', max_side=900):
    os.makedirs(outdir, exist_ok=True)
    fs = [f for f in sorted(glob.glob('samples/poco/*')) if not f.endswith('.gitkeep')]
    for f in fs:
        rgb, prof = load(f, max_side)
        out = apply_lut(to_p3_encoded(rgb, prof), lut)
        stem = os.path.splitext(os.path.basename(f))[0]
        Image.fromarray((out * 255 + .5).astype(np.uint8)).save(os.path.join(outdir, f'p3_{stem}.png'))
    return fs


def write_png_strip(lut, path):
    n = lut.shape[0]
    strip = np.concatenate([lut[b] for b in range(n)], axis=1)
    Image.fromarray((np.clip(strip, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path)
