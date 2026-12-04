#!/usr/bin/env python3
"""Build the "STL Glass" theme for Xiaomi HyperOS 3 / 4 (China ROM Themes app).

Output (in dist/):
  STL-Glass.mtz            theme package (import in the Themes app)
  wallpaper_home.jpg       plain wallpaper, usable without the theme engine
  wallpaper_lock.jpg
  icons/<package>.png      the individual icons (192 px)

Usage:  python3 build.py
Needs:  Pillow, numpy
"""
import io
import math
import os
import zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "dist")
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

W, H = 1440, 3200          # wallpaper size (Poco F9 Ultra / Redmi K100 Pro Max class panels)
ICON = 192                 # xxhdpi launcher icon
SS = 4                     # supersampling for icons

# ---------------------------------------------------------------- wallpapers
def blob_wallpaper(seed, base, blobs, grain=6):
    """Soft 'glass' gradient: dark base + big blurred colour blobs + fine grain."""
    rng = np.random.default_rng(seed)
    img = Image.new("RGB", (W // 4, H // 4), base)     # work small, blur is cheap, then upscale
    d = ImageDraw.Draw(img)
    for (cx, cy, r, col) in blobs:
        d.ellipse([cx * W / 4 - r / 4, cy * H / 4 - r / 4, cx * W / 4 + r / 4, cy * H / 4 + r / 4], fill=col)
    img = img.filter(ImageFilter.GaussianBlur(70))
    img = img.resize((W, H), Image.BICUBIC)
    a = np.asarray(img).astype(np.float32)
    a += rng.normal(0, grain, a.shape[:2])[..., None]   # grain hides banding on OLED
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def make_wallpapers():
    base = (12, 16, 30)
    home = blob_wallpaper(1, base, [
        (0.15, 0.12, 1300, (46, 120, 200)),
        (0.95, 0.38, 1100, (120, 70, 190)),
        (0.30, 0.78, 1250, (20, 150, 150)),
        (0.85, 0.98, 900, (230, 120, 90)),
    ])
    lock = blob_wallpaper(2, base, [
        (0.80, 0.08, 1300, (230, 120, 90)),
        (0.10, 0.45, 1200, (120, 70, 190)),
        (0.65, 0.80, 1300, (46, 120, 200)),
        (0.10, 1.00, 900, (20, 150, 150)),
    ])
    return home, lock


# --------------------------------------------------------------------- icons
# glyphs are drawn in a 100x100 box, white, on top of the gradient tile
WHITE = (255, 255, 255, 255)
SOFT = (255, 255, 255, 170)


def _glyph_phone(d, f):  # keypad
    for r in range(3):
        for c in range(3):
            x, y = 30 + c * 20, 30 + r * 20
            d.ellipse(f([x - 6, y - 6, x + 6, y + 6]), fill=WHITE)
    d.ellipse(f([44, 78 - 6, 56, 78 + 6]), fill=SOFT)


def _glyph_msg(d, f):
    d.rounded_rectangle(f([20, 24, 80, 66]), radius=f(14), fill=WHITE)
    d.polygon([f(p) for p in [(34, 62), (34, 80), (52, 64)]], fill=WHITE)


def _glyph_camera(d, f):
    d.rounded_rectangle(f([18, 32, 82, 76]), radius=f(10), fill=WHITE)
    d.rounded_rectangle(f([34, 24, 58, 36]), radius=f(4), fill=WHITE)
    d.ellipse(f([36, 40, 64, 68]), fill=(0, 0, 0, 90))
    d.ellipse(f([41, 45, 59, 63]), fill=WHITE)


def _glyph_gallery(d, f):
    d.rounded_rectangle(f([20, 22, 80, 78]), radius=f(9), outline=WHITE, width=f(6))
    d.polygon([f(p) for p in [(26, 70), (44, 46), (56, 62), (64, 52), (76, 70)]], fill=WHITE)
    d.ellipse(f([60, 30, 72, 42]), fill=WHITE)


def _glyph_settings(d, f):
    cx, cy = 50, 50
    for i in range(8):
        a = math.radians(i * 45)
        x, y = cx + 30 * math.cos(a), cy + 30 * math.sin(a)
        d.ellipse(f([x - 7, y - 7, x + 7, y + 7]), fill=WHITE)
    d.ellipse(f([cx - 26, cy - 26, cx + 26, cy + 26]), fill=WHITE)
    d.ellipse(f([cx - 11, cy - 11, cx + 11, cy + 11]), fill=(0, 0, 0, 110))


def _glyph_clock(d, f):
    d.ellipse(f([20, 20, 80, 80]), outline=WHITE, width=f(6))
    d.line([f((50, 50)), f((50, 32))], fill=WHITE, width=f(6))
    d.line([f((50, 50)), f((63, 58))], fill=WHITE, width=f(6))


def _glyph_calc(d, f):
    d.rounded_rectangle(f([22, 18, 78, 82]), radius=f(9), outline=WHITE, width=f(5))
    d.line([f((33, 34)), f((45, 34))], fill=WHITE, width=f(5))
    d.line([f((39, 28)), f((39, 40))], fill=WHITE, width=f(5))
    d.line([f((55, 34)), f((67, 34))], fill=WHITE, width=f(5))
    d.line([f((33, 54)), f((45, 66))], fill=WHITE, width=f(5))
    d.line([f((45, 54)), f((33, 66))], fill=WHITE, width=f(5))
    d.line([f((55, 57)), f((67, 57))], fill=WHITE, width=f(5))
    d.line([f((55, 66)), f((67, 66))], fill=WHITE, width=f(5))


def _glyph_globe(d, f):
    d.ellipse(f([20, 20, 80, 80]), outline=WHITE, width=f(5))
    d.ellipse(f([36, 20, 64, 80]), outline=WHITE, width=f(4))
    d.line([f((20, 50)), f((80, 50))], fill=WHITE, width=f(4))


def _glyph_notes(d, f):
    d.rounded_rectangle(f([24, 18, 76, 82]), radius=f(8), fill=WHITE)
    for y in (36, 50, 64):
        d.line([f((34, y)), f((66, y))], fill=(0, 0, 0, 90), width=f(4))


def _glyph_music(d, f):
    d.ellipse(f([26, 58, 50, 80]), fill=WHITE)
    d.rectangle(f([46, 24, 53, 70]), fill=WHITE)
    d.polygon([f(p) for p in [(53, 24), (76, 34), (76, 46), (53, 38)]], fill=WHITE)


def _glyph_folder(d, f):
    d.rounded_rectangle(f([18, 28, 46, 40]), radius=f(5), fill=SOFT)
    d.rounded_rectangle(f([18, 34, 82, 72]), radius=f(8), fill=WHITE)


def _glyph_weather(d, f):
    d.ellipse(f([48, 20, 76, 48]), fill=(255, 220, 120, 255))
    d.ellipse(f([20, 46, 48, 74]), fill=WHITE)
    d.ellipse(f([36, 38, 68, 74]), fill=WHITE)
    d.ellipse(f([56, 50, 80, 74]), fill=WHITE)
    d.rectangle(f([34, 60, 68, 74]), fill=WHITE)


def _glyph_calendar(d, f):
    d.rounded_rectangle(f([20, 24, 80, 80]), radius=f(9), fill=WHITE)
    d.rounded_rectangle(f([20, 24, 80, 42]), radius=f(9), fill=SOFT)
    for r in range(2):
        for c in range(3):
            x, y = 33 + c * 17, 54 + r * 12
            d.ellipse(f([x - 4, y - 4, x + 4, y + 4]), fill=(0, 0, 0, 100))


def _glyph_bag(d, f):
    d.arc(f([36, 18, 64, 52]), 180, 360, fill=WHITE, width=f(5))
    d.rounded_rectangle(f([22, 36, 78, 82]), radius=f(8), fill=WHITE)


def _glyph_diamond(d, f):
    d.polygon([f(p) for p in [(50, 18), (80, 46), (50, 82), (20, 46)]], fill=WHITE)
    d.polygon([f(p) for p in [(50, 18), (62, 46), (50, 82), (38, 46)]], fill=(0, 0, 0, 55))


def _glyph_shield(d, f):
    d.polygon([f(p) for p in [(50, 18), (78, 28), (76, 56), (50, 82), (24, 56), (22, 28)]], fill=WHITE)
    d.line([f((38, 50)), f((47, 60)), f((64, 40))], fill=(0, 0, 0, 110), width=f(6))


def _glyph_chat2(d, f):  # WeChat-like: two bubbles
    d.ellipse(f([16, 22, 62, 62]), fill=WHITE)
    d.polygon([f(p) for p in [(26, 56), (24, 72), (40, 60)]], fill=WHITE)
    d.ellipse(f([44, 40, 86, 76]), fill=SOFT)
    d.polygon([f(p) for p in [(72, 70), (78, 84), (62, 72)]], fill=SOFT)


def _glyph_plane(d, f):  # Telegram-like paper plane
    d.polygon([f(p) for p in [(18, 46), (82, 20), (68, 80), (46, 60), (36, 74), (36, 56)]], fill=WHITE)
    d.polygon([f(p) for p in [(36, 56), (82, 20), (46, 60)]], fill=SOFT)


def _glyph_play(d, f):
    d.rounded_rectangle(f([14, 28, 86, 72]), radius=f(14), fill=WHITE)
    d.polygon([f(p) for p in [(42, 38), (42, 62), (64, 50)]], fill=(0, 0, 0, 110))


def _glyph_chrome(d, f):
    d.ellipse(f([18, 18, 82, 82]), fill=WHITE)
    d.ellipse(f([36, 36, 64, 64]), fill=(0, 0, 0, 120))
    d.pieslice(f([18, 18, 82, 82]), 210, 330, fill=SOFT)


def _glyph_insta(d, f):
    d.rounded_rectangle(f([20, 20, 80, 80]), radius=f(18), outline=WHITE, width=f(6))
    d.ellipse(f([36, 36, 64, 64]), outline=WHITE, width=f(6))
    d.ellipse(f([66, 28, 74, 36]), fill=WHITE)


def _glyph_pin(d, f):
    d.ellipse(f([28, 16, 72, 60]), fill=WHITE)
    d.polygon([f(p) for p in [(32, 50), (68, 50), (50, 84)]], fill=WHITE)
    d.ellipse(f([42, 30, 58, 46]), fill=(0, 0, 0, 110))


def _glyph_mail(d, f):
    d.rounded_rectangle(f([16, 26, 84, 74]), radius=f(9), fill=WHITE)
    d.line([f((20, 32)), f((50, 54)), f((80, 32))], fill=(0, 0, 0, 110), width=f(5))


def _glyph_store(d, f):  # Play-store-like
    d.polygon([f(p) for p in [(28, 20), (28, 80), (78, 50)]], fill=WHITE)
    d.polygon([f(p) for p in [(28, 20), (56, 50), (28, 80)]], fill=SOFT)


def _glyph_text(txt):
    def g(d, f):
        font = ImageFont.truetype(FONT_BOLD, f(62))
        d.text(f((50, 52)), txt, font=font, fill=WHITE, anchor="mm")
    return g


def _glyph_mic(d, f):
    d.rounded_rectangle(f([38, 18, 62, 58]), radius=f(12), fill=WHITE)
    d.arc(f([28, 36, 72, 72]), 0, 180, fill=WHITE, width=f(5))
    d.line([f((50, 72)), f((50, 84))], fill=WHITE, width=f(5))


# package -> (glyph, gradient top, gradient bottom)
ICONS = {
    # Xiaomi / AOSP system apps (China ROM package names)
    "com.android.contacts":           (_glyph_phone,    (60, 205, 140), (20, 140, 110)),
    "com.android.incallui":           (_glyph_phone,    (60, 205, 140), (20, 140, 110)),
    "com.android.mms":                (_glyph_msg,      (80, 170, 255), (40, 100, 220)),
    "com.android.camera":             (_glyph_camera,   (120, 130, 150), (50, 56, 72)),
    "com.miui.gallery":               (_glyph_gallery,  (255, 170, 90), (230, 90, 110)),
    "com.android.settings":           (_glyph_settings, (150, 160, 180), (70, 78, 98)),
    "com.android.deskclock":          (_glyph_clock,    (60, 66, 84), (22, 26, 40)),
    "com.miui.calculator":            (_glyph_calc,     (255, 190, 70), (240, 120, 40)),
    "com.android.browser":            (_glyph_globe,    (90, 190, 255), (40, 110, 230)),
    "com.miui.notes":                 (_glyph_notes,    (255, 210, 90), (240, 160, 40)),
    "com.miui.player":                (_glyph_music,    (255, 110, 130), (200, 50, 120)),
    "com.android.fileexplorer":       (_glyph_folder,   (90, 200, 220), (30, 130, 170)),
    "com.miui.weather2":              (_glyph_weather,  (90, 170, 255), (50, 100, 210)),
    "com.android.calendar":           (_glyph_calendar, (255, 120, 110), (220, 60, 80)),
    "com.xiaomi.market":              (_glyph_bag,      (255, 150, 90), (240, 90, 50)),
    "com.android.thememanager":       (_glyph_diamond,  (190, 120, 255), (110, 70, 220)),
    "com.miui.securitycenter":        (_glyph_shield,   (110, 215, 130), (30, 150, 100)),
    "com.miui.voiceassist":           (_glyph_mic,      (130, 140, 255), (80, 70, 210)),
    # Chat / social
    "com.tencent.mm":                 (_glyph_chat2,    (90, 215, 120), (30, 160, 80)),
    "com.zing.zalo":                  (_glyph_text("Z"), (70, 160, 255), (20, 90, 230)),
    "com.facebook.katana":            (_glyph_text("f"), (90, 140, 255), (40, 80, 210)),
    "com.facebook.orca":              (_glyph_msg,      (170, 110, 255), (60, 130, 255)),
    "org.telegram.messenger":         (_glyph_plane,    (100, 200, 255), (40, 140, 220)),
    "com.instagram.android":          (_glyph_insta,    (255, 170, 80), (210, 50, 130)),
    "com.zhiliaoapp.musically":       (_glyph_music,    (50, 56, 70), (10, 12, 20)),
    # Google apps (people often add GMS to China ROM)
    "com.google.android.youtube":     (_glyph_play,     (255, 110, 110), (210, 40, 60)),
    "com.android.chrome":             (_glyph_chrome,   (255, 200, 90), (230, 90, 70)),
    "com.google.android.apps.maps":   (_glyph_pin,      (110, 210, 140), (30, 140, 200)),
    "com.google.android.gm":          (_glyph_mail,     (255, 120, 110), (210, 50, 70)),
    "com.android.vending":            (_glyph_store,    (90, 220, 190), (40, 130, 230)),
    "com.google.android.apps.photos": (_glyph_gallery,  (255, 200, 90), (80, 170, 230)),
    "com.google.android.googlequicksearchbox": (_glyph_text("G"), (110, 160, 255), (60, 100, 220)),
}

RADIUS = 0.30  # squircle-ish corner radius, fraction of tile


def make_icon(glyph, c1, c2):
    s = ICON * SS
    f = lambda v: ([round(x * s / 100) for x in v] if isinstance(v, (list, tuple)) else round(v * s / 100))
    # vertical gradient tile
    g = np.linspace(0, 1, s)[:, None, None]
    top, bot = np.array(c1, np.float32), np.array(c2, np.float32)
    tile = (top * (1 - g) + bot * g) * np.ones((1, s, 1), np.float32)
    tile = Image.fromarray(tile.astype(np.uint8)).convert("RGBA")
    # glass sheen: soft light on the upper-left, darker rim at the bottom
    sheen = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.ellipse([-s * 0.3, -s * 0.55, s * 1.0, s * 0.45], fill=(255, 255, 255, 70))
    sheen = sheen.filter(ImageFilter.GaussianBlur(s * 0.03))
    tile = Image.alpha_composite(tile, sheen)
    # glyph with a soft drop shadow
    layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    glyph(ImageDraw.Draw(layer), f)
    shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    shadow.putalpha(layer.getchannel("A").point(lambda v: int(v * 0.35)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(s * 0.012))
    shifted = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    shifted.paste(shadow, (0, round(s * 0.012)))
    tile = Image.alpha_composite(tile, shifted)
    tile = Image.alpha_composite(tile, layer)
    # hairline highlight border
    bd = ImageDraw.Draw(tile)
    rr = round(s * RADIUS)
    bd.rounded_rectangle([0, 0, s - 1, s - 1], radius=rr, outline=(255, 255, 255, 60), width=SS * 2)
    # round-corner mask
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=rr, fill=255)
    tile.putalpha(mask)
    return tile.resize((ICON, ICON), Image.LANCZOS)


def make_mask():
    s = ICON * SS
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=round(s * RADIUS), fill=255)
    return mask.resize((ICON, ICON), Image.LANCZOS)


def make_background():
    """Backdrop used by the system to tile icons from apps this theme does not cover."""
    return make_icon(lambda d, f: None, (70, 78, 104), (30, 34, 54))


# ------------------------------------------------------------------- previews
def phone_preview(wall, icons, size=(1080, 2160), lock=False):
    pw, ph = size
    base = wall.resize((pw, round(pw * H / W)), Image.LANCZOS).crop((0, 0, pw, ph)).convert("RGBA")
    d = ImageDraw.Draw(base)
    if lock:
        big = ImageFont.truetype(FONT_BOLD, 260)
        small = ImageFont.truetype(FONT_BOLD, 54)
        d.text((pw // 2, 520), "10:08", font=big, fill=(255, 255, 255, 235), anchor="mm")
        d.text((pw // 2, 740), "Thứ Sáu, 4 tháng 12", font=small, fill=(255, 255, 255, 190), anchor="mm")
        # glass notification card
        card = Image.new("RGBA", (pw - 160, 220), (255, 255, 255, 46))
        m = Image.new("L", card.size, 0)
        ImageDraw.Draw(m).rounded_rectangle([0, 0, card.size[0] - 1, card.size[1] - 1], radius=56, fill=255)
        card.putalpha(Image.eval(m, lambda v: int(v * 0.19)))
        base.alpha_composite(card, (80, 1500))
        return base.convert("RGB")
    names = [n for n in icons if n != "com.android.incallui"]
    cell, gap = 190, (pw - 4 * 190) // 5
    y0 = 280
    for i in range(20):
        r, c = divmod(i, 4)
        ic = icons[names[i % len(names)]]
        base.alpha_composite(ic, (gap + c * (cell + gap), y0 + r * (cell + 120)))
    return base.convert("RGB")


# ---------------------------------------------------------------------- build
DESCRIPTION = """<?xml version="1.0" encoding="utf-8"?>
<MIUI-Theme>
    <title>STL Glass</title>
    <title locale="zh_CN">STL 玻璃</title>
    <title locale="vi_VN">STL Kính</title>
    <designer>STL</designer>
    <author>STL</author>
    <version>1.0</version>
    <uiVersion>15</uiVersion>
    <description>Glass-style wallpaper and icon pack for HyperOS 3 / 4</description>
</MIUI-Theme>
"""


def png_bytes(im):
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return b.getvalue()


def jpg_bytes(im, q=92):
    b = io.BytesIO()
    im.convert("RGB").save(b, "JPEG", quality=q, subsampling=0)
    return b.getvalue()


def zip_bytes(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_STORED) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return b.getvalue()


def main():
    os.makedirs(os.path.join(DIST, "icons"), exist_ok=True)
    home, lock = make_wallpapers()
    home_j, lock_j = jpg_bytes(home), jpg_bytes(lock)
    open(os.path.join(DIST, "wallpaper_home.jpg"), "wb").write(home_j)
    open(os.path.join(DIST, "wallpaper_lock.jpg"), "wb").write(lock_j)

    icons = {}
    for pkg, (glyph, c1, c2) in ICONS.items():
        icons[pkg] = make_icon(glyph, c1, c2)
        icons[pkg].save(os.path.join(DIST, "icons", pkg + ".png"), optimize=True)

    # --- module archives (each module of an .mtz is itself a zip, stored without extension)
    icon_files = {f"res/drawable-xxhdpi/{pkg}.png": png_bytes(im) for pkg, im in icons.items()}
    icon_files["res/drawable-xxhdpi/icon_mask.png"] = png_bytes(make_mask().convert("RGBA"))
    icon_files["res/drawable-xxhdpi/icon_background.png"] = png_bytes(make_background())
    icon_files["res/drawable-xxhdpi/icon_border.png"] = png_bytes(
        Image.new("RGBA", (ICON, ICON), (0, 0, 0, 0)))
    modules = {
        "wallpaper": zip_bytes({
            "default_wallpaper.jpg": home_j,
            "default_lock_wallpaper.jpg": lock_j,
        }),
        "icons": zip_bytes(icon_files),
    }

    prev = {
        "preview/preview_launcher_0.jpg": jpg_bytes(phone_preview(home, icons), 88),
        "preview/preview_lockscreen_0.jpg": jpg_bytes(phone_preview(lock, icons, lock=True), 88),
        "preview/preview_icons_0.jpg": jpg_bytes(phone_preview(home, icons), 88),
    }

    out = os.path.join(DIST, "STL-Glass.mtz")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        z.writestr("description.xml", DESCRIPTION)
        for name, data in modules.items():
            z.writestr(name, data)
        for name, data in prev.items():
            z.writestr(name, data)
    open(os.path.join(DIST, "preview_launcher.jpg"), "wb").write(prev["preview/preview_launcher_0.jpg"])
    open(os.path.join(DIST, "preview_lockscreen.jpg"), "wb").write(prev["preview/preview_lockscreen_0.jpg"])
    print(f"{out}  {os.path.getsize(out) / 1e6:.1f} MB, {len(icons)} icons")


if __name__ == "__main__":
    main()
