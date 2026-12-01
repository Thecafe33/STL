# Gx7 – bộ màu theo vùng (cần mô-đun AI)

Gx7 (màu Meitu) không phải 1 lớp filter: chủ thể và nền được chỉnh khác nhau. STL làm như sau.

## Trong app
1. Chọn Gx7 → nếu chưa có mô-đun AI, nút **✦ Tải mô-đun AI (26MB)** hiện dưới dải màu (chỉ tải khi bấm, lưu cache, dùng offline).
2. App tách người bằng **MediaPipe Selfie Multiclass** (`js/ai/segment.js`) trên ảnh xem trước (cạnh dài 1024px):
   tóc · da mặt · da người · quần áo · nền → làm mượt viền (guided filter chỉ ở dải sát viền), làm mềm ranh giới trong người,
   tính **trọng số vùng** (da, quần áo, tóc, nền) + **hệ số chặn quầng** ở viền chủ thể/viền tóc.
3. Shader (`js/gl.js`):
   - Bảng màu `Gx7_mau.png` (chỉ phần MÀU của Gx7, giữ nguyên sáng tối).
   - **Đường cong theo vùng** trong OKLab (`Gx7_vung.json`): mỗi vùng có L(L), độ đậm(L), lệch a(L), lệch b(L); trộn theo mặt nạ.
     Da 0.5→0.60 · áo 0.5→0.71 · tóc ≈ giữ · nền 0.5→0.30, độ đậm ×0.85.
   - **Khôi phục khối theo vùng** (lượt 2, MRT): khối nhỏ (0.4% cạnh dài) / khối lớn (1.2%):
     da 0.12/0.11 · áo 0.06/0.03 · tóc 0.15/0.08 · nền 0.05/0.08; tắt dần ở sát viền để không có quầng.
4. Chưa có mô-đun hoặc ảnh không có người → dùng `Gx7.png` (bảng màu chung).

## Cách học (tools/)
- 5 cặp trước/sau → căn khớp (tỉ lệ + dịch, `warp.py`) → mặt nạ tách bằng CHÍNH mô-đun web của app (Chromium headless).
- `region_curves.py`: khớp phân vị độ sáng + độ đậm/màu theo dải sáng cho từng vùng (ổn định, không loang).
- `region_sim.py`: mô phỏng y hệt shader để so (app vs mô phỏng lệch 3.5/255).
- Đã thử & bỏ: bảng màu 33³ riêng cho từng vùng (`region_look.py`) – dữ liệu hẹp làm loang mảng.

## Giới hạn
- Áo trắng của Meitu còn được làm phẳng nếp nhăn (làm mịn cục bộ) – STL chưa làm.
- Người trên biển quảng cáo/tranh có thể bị nhận là chủ thể.
- Tách người chỉ nhận NGƯỜI (không nhận thú cưng/đồ vật).
