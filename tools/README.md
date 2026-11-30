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

## Bản 6 trở đi: `ot_look.py` (khuyên dùng)
`python3 tools/ot_look.py looks/S1.v6.json`

1. Tone: khớp phân vị độ sáng (trung bình theo từng ảnh) × `tone_strength`.
2. Gom `clusters` cụm màu (k-means trong OKLab) cho cả ảnh Poco lẫn ảnh mẫu, lấy mẫu lại theo (tỉ lệ cụm)^`cluster_power` để màu của cảnh không lấn át.
3. Optimal transport cắt lát (IDT, Pitié et al.) trong OKLab: `ot_iters` vòng xoay ngẫu nhiên.
   Độ sáng chỉ nhận `ot_L_weight` phần dịch chuyển; a,b bị giới hạn `max_ab_shift`.
4. Nướng LUT 33³ bằng bình phương tối thiểu + phạt gồ ghề (`lam_smooth`) + kéo về LUT chỉ-tone (`lam_prior`) ở vùng không có dữ liệu.

`S1.recipe.json` là công thức thủ công bản 5 (giữ để tham khảo).

## Ảnh cặp (gốc + đã chỉnh): `pair_look.py` – chính xác nhất
`python3 tools/pair_look.py looks/X1.json`
Căn từng cặp cho khớp điểm ảnh → học bảng màu bằng bình phương tối thiểu có ràng buộc mượt (bỏ mép, góc tối, logo)
→ khớp lại phân bố độ sáng (`tone_match`). `normalize` (đưa ảnh Poco về điểm xuất phát của ảnh gốc) đã thử, cho kết quả bạc màu nên tắt.

## Độ trong / thông số kèm bộ màu
Bảng màu không làm được tương phản cục bộ. `clarity.py` mô phỏng đúng công thức "Độ trong" của app (js/gl.js)
để dò thông số. Bộ màu có thể kèm `"chinh": {"clarity":..,"contrast":..,"sharpen":..}` trong `looks/looks.json`;
app cộng các giá trị này (nhân cường độ) vào thanh chỉnh của người dùng. O1/O1.1: độ trong +10, tương phản +10, nét +20.
