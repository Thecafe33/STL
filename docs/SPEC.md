# STL – See The Light · Đặc tả dự án (bản nháp v0.1)

> Trạng thái: **đã duyệt hướng đi**, chờ ảnh mẫu. Chưa có code. Mọi mục đánh dấu ❓ là chỗ cần chủ dự án xác nhận.

---

## 1. Tổng quan

**STL** là web app (PWA) chỉnh ảnh **chạy offline hoàn toàn** trên Android, tối ưu cho ảnh JPG từ Redmi K100 Pro Max / Poco F9 Ultra.

- **Giá trị cốt lõi:** các **bộ màu riêng** (color look), được nghiên cứu "clone" từ ảnh mẫu chủ dự án thích. Việc phân tích màu do lập trình viên làm ngoài app, app chỉ áp dụng.
- **Thay thế:** Meitu / Hypic (tránh credit trả phí và server Trung Quốc).
- **Tiêu chí thành công:** ra **đúng màu mong muốn**. Thời gian xử lý mỗi ảnh dưới 1 phút.
- **Người dùng:** hiện chỉ chủ dự án, public sau.
- **Thiết bị:** điện thoại Android + Xiaomi Mi Pad. Không hỗ trợ desktop/iOS ở giai đoạn đầu.
- **Ngôn ngữ giao diện:** tiếng Việt (tiếng Anh để sau).

### Ngoài phạm vi (bản đầu)
- App tự phân tích màu từ ảnh mẫu
- Xử lý nhiều ảnh cùng lúc (batch) → giai đoạn sau
- Ảnh DNG/RAW, HEIC, Ultra HDR (xuất ra SDR thường)
- Chỉnh sâu: HSL từng màu, curve, mask cục bộ (dùng app chuyên dụng khác)
- Hiệu ứng film: grain, vignette, halation
- Tải ảnh lên server / AI online, tài khoản người dùng

---

## 2. Quyết định kỹ thuật

| Hạng mục | Quyết định | Lý do |
|---|---|---|
| Nền tảng | PWA: HTML/CSS/JavaScript thuần, **không cần build tool** | Chủ dự án quen HTML/CSS; dễ đọc, dễ sửa |
| Xử lý ảnh | **WebGL2** (shader chạy trên GPU) | Nhanh, xem trước realtime khi kéo thanh trượt |
| Không gian màu | Ảnh Poco lưu ở **Display P3**. App xử lý và xuất ở P3 (gắn ICC P3); ảnh không có ICC coi là sRGB và chuyển sang P3 | Giữ đủ dải màu rộng của máy, không bị nhạt màu |
| Bộ màu | **3D LUT 33×33×33**, lưu dạng ảnh PNG, kèm file mô tả JSON | Chuẩn công nghiệp (giống Lightroom/VSCO), nhỏ gọn |
| Offline | Service Worker cache toàn bộ app + font + LUT | Cài một lần, dùng không cần mạng |
| Đầu vào | JPG (chủ yếu), PNG, WebP. Kích thước thường 12–50MP | Máy gộp điểm ảnh. Không hỗ trợ chế độ 200MP |
| Lưu ảnh | (a) Tải về thư mục **Download**, tên `STL_YYYYMMDD_HHMMSS_<tênbộmàu>.jpg` · (b) Nút **Chia sẻ** sang Gallery/Files | PWA không ghi được vào thư mục tuỳ chọn |
| Lưu cài đặt | IndexedDB / localStorage trên máy | Preset người dùng, lựa chọn gần nhất |
| Host thử nghiệm | **GitHub Pages** (repo public) | Miễn phí, có HTTPS (bắt buộc cho PWA) |
| Host chính thức | **Firebase Hosting** (gói miễn phí) | Chỉ chứa web, ảnh không rời khỏi máy |
| Tương lai | Đóng gói Android bằng Capacitor nếu cần thư mục STL riêng | Dùng lại 100% code |

---

## 3. Tính năng bản 1 (MVP)

### 3.1 Mở ảnh
- Chọn 1 ảnh từ máy (bộ chọn file của Android).
- Tự xoay đúng chiều theo EXIF.
- Xem trước trên bản thu nhỏ (khoảng 2048px) để mượt. Bản gốc chỉ xử lý lúc xuất.

### 3.2 Bộ màu (trọng tâm)
- Danh sách 3–5 bộ màu đầu tiên, dạng thẻ có ảnh xem trước nhỏ (thumbnail của chính ảnh đang sửa).
- **Thanh cường độ** 0–100% (mặc định 100%, hoặc theo giá trị khuyến nghị của từng bộ).
- **Bảo vệ màu da: nút bật/tắt.** Bản 1 dùng cách nhận diện vùng màu da (theo dải sắc độ, chạy offline, nhẹ). Khi bật, vùng da bị bộ màu tác động ít hơn.
  ❓ *Nếu không đạt, giai đoạn sau có thể dùng AI nhận diện người chạy offline (app nặng thêm khoảng vài MB).*

### 3.3 Chỉnh cơ bản
- Phơi sáng, tương phản, vùng sáng (highlight), vùng tối (shadow), độ bão hoà, nhiệt độ màu (ấm/lạnh).
  - **Làm nét:** một thanh mức độ (unsharp mask), áp dụng **sau khi resize** để ảnh đăng MXH nét nhất.

### 3.4 Xoay và cắt
- Xoay 90°, lật ngang, làm thẳng ±45° (thanh trượt dạng vòng quay, theo ảnh mẫu thiết kế số 1).
- Crop tỷ lệ: tự do, 1:1, 4:5, 3:4, 9:16, 16:9.

### 3.5 Xuất cho mạng xã hội
Preset xuất ảnh. Nếu sai tỷ lệ, app **tự crop** và người dùng kéo để chọn vùng giữ lại.

| Preset | Kích thước dự kiến | Tỷ lệ |
|---|---|---|
| Facebook – Bài đăng | 2048 px cạnh dài | giữ tỷ lệ / 4:5 |
| Facebook – Story | 1080 × 1920 | 9:16 |
| Instagram – Bài đăng | 1080 × 1350 (hoặc 1080 × 1440) | 4:5 / 3:4 |
| Instagram – Story | 1080 × 1920 | 9:16 |
| TikTok – Bài đăng ảnh | 1080 × 1920 (hoặc 1080 × 1440) | 9:16 / 3:4 |
| TikTok – Story | 1080 × 1920 | 9:16 |
| Gốc | giữ nguyên độ phân giải | — |

> ⚠️ Các con số trên **sẽ được kiểm chứng lại** ở giai đoạn 3: tra tài liệu mới nhất, đăng thử rồi tải về so sánh độ nén. Các nền tảng thay đổi thông số khá thường xuyên.

- Chất lượng JPEG và cách giảm kích thước được tinh chỉnh theo từng preset để hạn chế MXH nén lại.
- **EXIF:** giữ tên máy và thời gian chụp, **xoá GPS**.

### 3.6 Lịch sử và so sánh
- **Hoàn tác / làm lại** (undo/redo).
- **Giữ tay vào ảnh để xem ảnh gốc** (so sánh trước/sau).

### 3.7 Preset người dùng
- Lưu tổ hợp "bộ màu + cường độ + các thông số chỉnh + bảo vệ da" thành preset có tên.
- Áp dụng nhanh, đổi tên, xoá.

---

## 4. Quy trình xử lý ảnh (thứ tự cố định)

```
Mở JPG → xoay theo EXIF → xoay/làm thẳng/crop
      → chỉnh cơ bản (sáng, tương phản, highlight, shadow, bão hoà, nhiệt độ)
      → bộ màu LUT (trộn theo cường độ, giảm tác động ở vùng da nếu bật)
      → resize theo preset → làm nét → mã hoá JPEG + EXIF (không GPS)
      → Download / Chia sẻ
```

Mọi chỉnh sửa đều **không phá huỷ ảnh gốc**: app chỉ lưu thông số, bản gốc không bị sửa.

---

## 5. Quy trình tạo bộ màu (làm cùng lập trình viên, ngoài app)

1. Chủ dự án gửi **ảnh mẫu** của bộ màu muốn clone, kèm mô tả bằng lời (cảm giác, chỗ nào thích).
2. Lý tưởng nhất: gửi thêm **ảnh gốc chụp bằng máy mình** ở cảnh tương tự (người, phong cảnh, thú cưng), để LUT được "dạy" đúng điểm xuất phát của camera.
3. Lập trình viên phân tích màu (tông, cân bằng màu theo vùng sáng/trung tính/tối, độ bão hoà, đường cong tone) rồi tạo LUT.
4. Thử LUT trên bộ ảnh test, so sánh song song với ảnh mẫu, chỉnh vài vòng theo phản hồi.
5. Đóng gói vào app: `looks/<tên>.png` + mô tả trong `looks/looks.json`.

> 🔒 **Repo đang public**, nên ảnh mẫu (thường là ảnh của người khác) và ảnh cá nhân **không đưa lên GitHub**. Hãy gửi qua chat. Chỉ file LUT thành phẩm được commit.

---

### 5.1 Nguyên tắc: không phủ lớp màu

Bộ màu **không** được tạo bằng cách phủ một lớp màu hay "copy màu trung bình" (cách làm khiến ảnh giả). Mỗi bộ màu được tách thành các lớp đo và chỉnh **độc lập**, trong không gian màu cảm nhận **OKLCH** (độ sáng / độ đậm / sắc độ tách riêng):

1. **Tone (chỉ độ sáng):** đường cong tương phản, độ nâng hoặc dìm vùng đen, độ mềm vùng sáng (roll-off). Không làm đổi màu.
2. **Màu theo vùng sáng:** độ ngả màu của vùng tối / trung tính / sáng, chỉ đo trên các điểm gần trung tính (xám, trắng, đen).
3. **Màu theo từng nhóm sắc độ:** đỏ, cam/da, vàng, xanh lá, xanh ngọc, xanh dương, tím, hồng. Mỗi nhóm được đo vị trí sắc độ, độ đậm, độ sáng trên ảnh Poco và trên ảnh mẫu, rồi **dịch đúng nhóm đó** về vị trí của ảnh mẫu. Giữa các nhóm chuyển tiếp mượt.
4. **Độ đậm theo độ sáng:** ví dụ film thường nhạt màu ở vùng rất sáng và rất tối.
5. **Da:** nhóm màu da có mục tiêu riêng, kèm mức bảo vệ.
6. **Chống cháy và vỡ màu:** nén mềm thay vì cắt cứng khi màu vượt giới hạn.

**Cách tạo (từ bản 6, đã duyệt với S1):** tone khớp phân vị độ sáng → gom cụm màu có cân bằng trọng số → khớp phân bố màu kết hợp bằng optimal transport (Pitié IDT) trong OKLab → nướng LUT bằng bình phương tối thiểu có ràng buộc mượt. Máy tự tìm cách biến màu, người chỉ đặt giới hạn an toàn. Chi tiết: `tools/README.md`.

**Kiểm chứng bằng số:** sau khi áp, đo lại kết quả theo từng nhóm màu và từng vùng sáng rồi so với ảnh mẫu, xuất **bảng đo** (ví dụ: "Xanh lá: Poco 135° → mẫu 165° → kết quả 163° ✓"). Đạt cả số đo lẫn mắt nhìn mới đóng gói.

**Giới hạn:** bộ màu là phép đổi màu toàn ảnh. Độ trong cục bộ, grain, halation, độ mềm của ống kính không nằm trong bộ màu. Nhóm màu nào không có trong ảnh mẫu sẽ được suy ra theo phong cách chung và được đánh dấu khi duyệt.

## 6. Phong cách giao diện

Dựa trên 4 ảnh mẫu chủ dự án gửi:

- **Glassmorphism:** thẻ kính mờ (blur nền), viền sáng mảnh ở mép, bo góc lớn kiểu "squircle".
- **Nền tối** làm chủ đạo (hợp chỉnh ảnh), gradient rực: hồng/magenta, xanh dương điện, teal.
- **Chữ:** sans-serif hình học, nét mảnh, nhiều khoảng trắng. Con số dạng **dot-matrix** (chấm bi) cho giá trị thanh trượt / phần trăm.
- **Thanh chỉnh dạng vòng quay có vạch** (như ảnh 1) cho các thông số và góc xoay. Vạch đỏ đánh dấu vị trí hiện tại.
- **Bộ màu dạng thẻ xếp lớp, vuốt ngang** (carousel 3D như ảnh 1). Mỗi thẻ là thumbnail ảnh đang sửa với màu đó.
- Thanh điều hướng dạng **viên thuốc (pill)** nổi ở đáy.
- Font và icon được đóng gói trong app (để chạy offline).

**Bố cục:**
- Điện thoại (dọc): ảnh ở trên, bảng công cụ ở dưới.
- Mi Pad (ngang): ảnh bên trái, bảng công cụ bên phải.

- **Hai chế độ sáng và tối** (mặc định theo cài đặt hệ thống, có nút đổi). Chế độ sáng theo ảnh mẫu 1.
- Tên hiển thị khi cài lên màn hình chính: **STL**. Chưa cần logo riêng (dùng icon chữ tạm).

---

## 7. Cấu trúc thư mục dự kiến

```
STL/
├── index.html            # giao diện chính
├── manifest.webmanifest  # khai báo PWA (tên, icon)
├── sw.js                 # service worker – chạy offline
├── css/                  # giao diện
├── js/
│   ├── app.js            # điều khiển giao diện
│   ├── gl/               # shader WebGL: chỉnh màu, LUT, làm nét
│   ├── crop.js
│   ├── export.js         # resize, JPEG, EXIF, download/share
│   └── storage.js        # preset, lịch sử
├── looks/                # các bộ màu (LUT .png + looks.json)
├── assets/               # font, icon
├── tools/                # script phân tích/tạo LUT (dành cho lập trình viên)
└── docs/SPEC.md          # tài liệu này
```

---

## 8. Lộ trình

| Giai đoạn | Nội dung | Kết quả kiểm tra trên máy |
|---|---|---|
| **0. Nền móng** | Khung PWA, mở ảnh, hiển thị, xuất/chia sẻ, deploy GitHub Pages | Cài được lên màn hình chính, mở và lưu ảnh khi không có mạng |
| **1. Chỉnh cơ bản** | Xoay/crop, các thanh chỉnh, undo/redo, giữ tay để so sánh | Chỉnh mượt trên điện thoại và Mi Pad |
| **2. Bộ màu** | Hệ thống LUT, cường độ, bảo vệ da, **3–5 bộ màu đầu tiên** | Màu đúng như mong muốn (chủ dự án duyệt) |
| **3. Xuất MXH** | Preset FB/IG/TikTok, làm nét, EXIF, preset người dùng | Đăng thử, ảnh nét, không bị vỡ |
| **4. Hoàn thiện** | Đánh bóng giao diện glass, hiệu năng, sửa lỗi | Bản 1.0 dùng hằng ngày |
| Sau này | Batch nhiều ảnh, DNG, Firebase, tiếng Anh, app Capacitor | — |

Mỗi giai đoạn kết thúc bằng một link để chủ dự án test trên điện thoại.

---

## 9. Đã chốt

- Chỉnh cơ bản ở mục 3.3: đủ.
- Giao diện: cả sáng và tối.
- Ảnh gốc Poco F9 Ultra: upload vào `samples/poco/` (xem `samples/README.md`).
- Tên app: **STL**. Logo: chưa cần.

## Công cụ làm màu bản 7 (tools/region_match.py) – so đúng vật với vật
Lỗi lặp lại ở OTTD1/Matcha/OTTD2/OTTD4: đo cả ảnh mẫu nên nội dung cảnh lấn át (tường trắng, gạch xanh, bê tông, chiều tối).
Cách mới:
1. Tách người bằng chính mô-đun AI của app (dump mặt nạ qua Chromium headless) cho ảnh mẫu và ảnh Poco.
2. Xếp điểm ảnh vào nhóm: da, áo trắng, trắng, xám, tối, cây lá, xanh dương, đỏ/cam/vàng/gỗ, khác.
3. Độ sáng chuẩn hoá theo điểm trắng của chính ảnh (phân vị 97%) – "da so với trắng của ảnh", không so tuyệt đối.
   Kiểm chứng với nhận xét chủ dự án: da/điểm trắng OTTD1 0.62 (da sẫm) < OTTD2 0.67 < Poco 0.69; sắc da OTTD2 36° (hồng).
4. Neo da & áo trắng (khớp mạnh, trọng số lớn); nhóm cảnh giữ theo bộ màu công thức đã duyệt (`base_lut`) hoặc khớp nhẹ.
5. Tự kiểm tra: in bảng từng nhóm (mẫu vs Poco sau bộ màu), nhóm neo lệch quá ngưỡng -> LỆCH; nhóm cảnh chỉ để tham khảo.
`python3 tools/region_match.py looks/OTTD4.match.json` · kiểm tra LUT có sẵn: `... --kiem-tra <lut.png>`.
