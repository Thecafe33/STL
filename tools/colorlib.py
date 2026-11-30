"""Thư viện màu dùng chung cho công cụ tạo bộ màu STL (chỉ cần numpy + Pillow)."""
import io
import numpy as np
from PIL import Image, ImageCms

# --- Ma trận RGB tuyến tính -> XYZ (D65) ---
M_SRGB = np.array([[0.4123908, 0.3575843, 0.1804808],
                   [0.2126390, 0.7151687, 0.0721923],
                   [0.0193308, 0.1191948, 0.9505322]])
M_P3 = np.array([[0.4865709, 0.2656677, 0.1982173],
                 [0.2289746, 0.6917385, 0.0792869],
                 [0.0000000, 0.0451134, 1.0439444]])

# --- OKLab (Björn Ottosson) ---
_M1 = np.array([[0.8189330101, 0.3618667424, -0.1288597137],
                [0.0329845436, 0.9293118715, 0.0361456387],
                [0.0482003018, 0.2643662691, 0.6338517070]])
_M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                [1.9779984951, -2.4285922050, 0.4505937099],
                [0.0259040371, 0.7827717662, -0.8086757660]])


def eotf(v):
    """Giải mã đường cong sRGB (dùng chung cho sRGB và Display P3)."""
    v = np.asarray(v, dtype=np.float64)
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def oetf(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)


def lin_to_oklab(rgb_lin, M):
    xyz = rgb_lin @ M.T
    lms = np.cbrt(xyz @ _M1.T)
    return lms @ _M2.T


def oklab_to_lin(lab, M):
    lms = (lab @ np.linalg.inv(_M2).T) ** 3
    xyz = lms @ np.linalg.inv(_M1).T
    return xyz @ np.linalg.inv(M).T


def to_lch(lab):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    return L, np.hypot(a, b), np.degrees(np.arctan2(b, a)) % 360


def profile_of(im):
    icc = im.info.get('icc_profile')
    if not icc:
        return 'srgb'
    d = ImageCms.getProfileDescription(ImageCms.ImageCmsProfile(io.BytesIO(icc))).lower()
    return 'p3' if ('p3' in d) else 'srgb'


def load(path, max_side=1200, box=None):
    """Đọc ảnh -> (mảng RGB 0..1 đã mã hoá, tên không gian 'p3'|'srgb')."""
    im = Image.open(path)
    prof = profile_of(im)
    im = im.convert('RGB')
    if box:
        im = im.crop(box)
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    return np.asarray(im, dtype=np.float64) / 255.0, prof


def to_p3_encoded(rgb, prof):
    """Đưa ảnh về P3 mã hoá (miền đầu vào của LUT)."""
    if prof == 'p3':
        return rgb
    lin = eotf(rgb) @ M_SRGB.T @ np.linalg.inv(M_P3).T
    return oetf(lin)


def to_srgb_encoded(rgb_p3):
    lin = eotf(rgb_p3) @ M_P3.T @ np.linalg.inv(M_SRGB).T
    return oetf(lin)


def image_oklab(rgb, prof):
    M = M_P3 if prof == 'p3' else M_SRGB
    return lin_to_oklab(eotf(rgb), M)
