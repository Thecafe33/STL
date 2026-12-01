# STL – See The Light

Web app (PWA) chỉnh màu ảnh **chạy offline hoàn toàn** trên Android, tối ưu cho ảnh từ Poco F9 Ultra / Redmi K100 Pro Max.
Ảnh không bao giờ rời khỏi máy.

## Tính năng hiện có (giai đoạn 0)
- Mở ảnh JPG / PNG / WebP, tự nhận Display P3 hay sRGB
- 3 bộ màu: **S1** (film nắng), **S2** (kiểu Classic Chrome – biển, tông xanh), **S3** (kiểu Classic Chrome – da người)
- Thanh cường độ dạng vạch (kéo ngang, chạm đúp về 100%)
- Giữ tay trên ảnh để xem ảnh gốc
- Lưu ảnh chất lượng gốc vào **Download** (`STL_ngày_giờ_bộmàu.jpg`, gắn hồ sơ màu Display P3, không giữ GPS) hoặc **Chia sẻ**
- Giao diện kính mờ sáng/tối; điện thoại dọc và máy tính bảng xoay ngang
- Cài lên màn hình chính, chạy không cần mạng

## Bật GitHub Pages (một lần)
1. Repo trên GitHub → **Settings** → **Pages**
2. *Source*: **Deploy from a branch**
3. *Branch*: chọn nhánh chứa code (hiện là `claude/trusting-galileo-7w2gba`), thư mục **/ (root)** → **Save**
4. Sau 1–2 phút, app có ở `https://thecafe33.github.io/STL/`
5. Mở link bằng Chrome trên điện thoại → menu ⋮ → **Thêm vào màn hình chính / Cài đặt ứng dụng**

## Cấu trúc
| Thư mục | Nội dung |
|---|---|
| `index.html`, `css/`, `js/` | App |
| `looks/` | Bộ màu (LUT 33³ dạng PNG + `.cube`), `looks.json` mô tả |
| `tools/` | Công cụ tạo bộ màu (Python) – xem `tools/README.md` |
| `docs/SPEC.md` | Đặc tả dự án |
| `samples/` | Ảnh mẫu Poco để nghiên cứu màu |
| `docs/BOKEH.md` | Xoá phông: đã làm (bước A), kế hoạch AI (bước C), nguồn tham khảo |
| `docs/GX7.md` | Gx7 theo vùng: mô-đun AI tách người, đường cong theo vùng |
| `ai/` | Mô-đun AI (MediaPipe, Apache-2.0) – chỉ tải khi người dùng bấm |
