# STL Glass – theme cho Xiaomi HyperOS 3 / 4 (ROM nội địa)

Hình nền + bộ icon phong cách "kính" (hợp với giao diện glass của HyperOS 4).
Tạo bằng `python3 build.py` (cần Pillow, numpy) → thư mục `dist/`.

## Nội dung `dist/`
| File | Dùng để |
|---|---|
| `STL-Glass.mtz` | Gói theme: hình nền màn hình chính + khoá, 32 icon, ảnh xem trước |
| `wallpaper_home.jpg`, `wallpaper_lock.jpg` | Hình nền 1440×3200, dùng thẳng được kể cả khi `.mtz` không nhập được |
| `icons/<package>.png` | Từng icon 192 px (dùng với app icon-pack khác) |

## Cài `.mtz`
1. Chép `STL-Glass.mtz` vào điện thoại (Download).
2. Mở bằng app **Chủ đề / 主题壁纸** (chọn "Mở bằng" → Themes), hoặc đưa vào `MIUI/theme/` rồi mở mục *Của tôi → Cục bộ*.
3. Áp dụng.

## Chưa kiểm chứng
Cấu trúc gói theo định dạng MIUI/HyperOS đã biết (`description.xml`, module `wallpaper`, `icons`, `preview/`).
Chưa thử trên máy thật; Xiaomi không công bố đặc tả cho HyperOS 3/4. Nếu Themes không nhận icon,
hình nền vẫn dùng được riêng.
