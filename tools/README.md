# tools/ – Công cụ tạo bộ màu (dành cho lập trình viên)

Cần Python 3 + `numpy` + `Pillow`.

| File | Việc |
|---|---|
| `colorlib.py` | Toán màu: sRGB / Display P3 ↔ OKLab |
| `analyze.py` | Đo tone, ám màu theo vùng sáng, từng nhóm sắc độ của một nhóm ảnh |
| `lookengine.py` | Áp công thức (recipe) trong OKLab, nén gam màu, nướng 3D LUT |
| `build_look.py` | `python3 tools/build_look.py looks/S1.recipe.json <thư_mục_ra>` → `looks/S1.cube`, `looks/S1.png` + bảng so sánh |
| `compare.py` | Bảng số đo: Poco gốc → ảnh mẫu → kết quả |

Miền vào/ra của LUT: **Display P3 (đường cong sRGB)**.
`S1.png`: 33 lát ngang (rộng 1089 × cao 33). Lát thứ b = kênh Blue, trục x trong lát = Red, trục y = Green.
