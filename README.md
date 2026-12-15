# STL – See The Light

Web app (PWA) chỉnh màu ảnh **chạy offline hoàn toàn** trên Android, tối ưu cho ảnh từ Poco F9 Ultra / Redmi K100 Pro Max.
Ảnh không bao giờ rời khỏi máy.

## Tính năng (phiên bản 1.4)
- Mở ảnh JPG / PNG / WebP, tự nhận Display P3 hay sRGB
- 3 bộ màu: **S1** (film nắng), **S2** (kiểu Classic Chrome – biển, tông xanh), **S3** (kiểu Classic Chrome – da người)
- Thanh cường độ dạng vạch (kéo ngang, chạm đúp về 100%)
- Giữ tay trên ảnh để xem ảnh gốc
- Làm đẹp khuôn mặt tự nhiên (tab ✦ → Làm đẹp, AI điểm mốc mặt chạy trên máy): Tự động (xoá mụn + mịn da + bớt râu), mịn da giữ lỗ chân lông (cả cổ), xoá mụn / thâm / nốt ruồi theo đúng hình đốm (tự tìm hoặc chạm từng chỗ), xoá râu, quầng mắt, son môi, má hồng, lông mày, răng, mắt sáng
- Ánh sáng studio (tab ✦ → Ánh sáng): dựng khối 3D người từ độ sâu AI + điểm mốc đầu rồi chiếu đèn ảo – Studio, Tạo khối, Sân khấu (nền chìm đen, có bản trắng đen), Nền trắng, Viền sáng; kéo trên ảnh để đổi hướng đèn; Độ mạnh / Độ mềm / Nền. Mọi tính toán chạy trên máy
- Xoá phông kiểu ống kính: chạm vào vật (chó mèo, đồ vật…) để giữ nét **trọn vật** – mô-đun tách vật theo điểm chạm (~6 MB, tải khi bấm); ảnh không có người thì tự lấy nét vật ở giữa
- **Tông nền** (bật sẵn trong máy ảnh, ngăn Kết cấu): ảnh cảm biến mà app bên ngoài nhận được nhạt và tối vùng sáng hơn ảnh của máy ảnh gốc, nên STL bù lại (nâng vùng sáng, tương phản nhẹ, tươi màu còn nhạt) trước khi áp bộ màu – bộ màu ra giống nhau dù ảnh chụp bằng STL hay bằng máy. Ảnh STL lưu ra có thẻ EXIF `Software: STL …`; trình sửa nhận ra ảnh đã qua STL (không bù thêm), ảnh gốc `_goc` từ máy ảnh STL thì tự bật Tông nền, ảnh từ máy ảnh gốc giữ nguyên
- **Icam** – chuỗi xử lý, không chỉ là bảng màu (`js/icam.js` + `localTone` trong `js/gl.js`): đo lưới theo vùng của chính ảnh (độ sáng, ám màu của mảng trung tính, độ đậm) rồi xử lý theo vùng trên GPU, theo hướng ảnh máy ảnh thường. So với ảnh máy Android ban ngày (sáng và phẳng kiểu HDR), Icam hạ sáng chung (cảnh sáng hơn log2 Y −2,7), giãn nhẹ theo vùng, trắng vẫn trắng; cảnh nhiều trắng (độ sáng chung trên −2) giữ sáng thoáng; cảnh tối hơn −3,7 kéo sáng lên (cảnh bóng đen ngược sáng kéo ít); ngược sáng (vùng sáng vượt độ sáng chung quá 3,3 stop) thì nén. Ám màu sửa một phần (trắng gần trung tính, hơi ấm nhẹ; vùng tối trung tính). Bảng màu Icam (`tools/icam_lut.py`, bản 1.9 chỉnh theo 18 cặp chụp cùng cảnh với máy ảnh thường ở kiểu màu chuẩn): chân tối giữ không bóp đen, vùng giữa và giữa-sáng thấp xuống, vùng tối – giữa dịu màu ~20%, lá ngả vàng ấm, trời sáng thoáng đậm vừa, đỏ ngả cam nhẹ. Có mô-đun AI thì da sáng thêm. **Xs** giữ nguyên Icam bản trước (sáng thoáng, nén đều mọi cảnh, trắng kem). Chế độ Nâng cao: ô kéo 2 chiều Tone (dọc) / Màu (ngang). Máy ảnh có nút Icam bật/tắt nhanh và chạy đủ chuỗi: bản web đo lưới từ khung hình ~3 lần/giây, bản Android đo lưới trên GPU mỗi khung (`FS_TG`) và tính lại từ chính ảnh chụp khi lưu
- **Ảnh chụp ít nhiễu, nét hơn** (bản Android): luôn chụp khung chất lượng cao (khử nhiễu mức cao của máy); dùng xử lý tự động/HDR nhiều khung của máy nếu hãng mở cho app ngoài; nếu không thì STL khử nhiễu màu theo cạnh (giữ chi tiết) trên ảnh chụp và cả ảnh gốc. Lấy nét lại ngay trước khi chụp (trừ khi vừa chạm lấy nét / khoá AE-AF). Có ống tele riêng thì phóng tới tiêu cự của nó sẽ chuyển hẳn sang ống tele thay vì cắt số. Đo sáng tự động nâng cả cảnh sáng màu (tường trắng) để trắng ra trắng
- Kết cấu (tab Chỉnh và ngăn **Kết cấu** của máy ảnh): **Mịn da** (bớt lỗ chân lông, loang lổ trên da, giữ cạnh – không làm nhoè), **Toả sáng** (vùng sáng loang nhẹ như kính lọc khuếch tán), **Hạt phim**; máy ảnh chọn được **Tông da** (Hồng hào, Trắng sứ, Đào, Ấm nắng…). Lúc chụp chỉ đoán da theo màu, không chạy AI; khi sửa ảnh thì dùng lại mặt nạ da của mô-đun AI đã có
- Lưu ảnh chất lượng gốc vào **Download** (`STL_ngày_giờ_bộmàu.jpg`, gắn hồ sơ màu Display P3, không giữ GPS) hoặc **Chia sẻ**
- Giao diện kính mờ sáng/tối (nền tối là bầu trời sao liền với màn mở đầu); điện thoại dọc và máy tính bảng xoay ngang
- Cài lên màn hình chính, chạy không cần mạng

## Bật GitHub Pages (một lần)
1. Repo trên GitHub → **Settings** → **Pages**
2. *Source*: **Deploy from a branch**
3. *Branch*: chọn nhánh chứa code (hiện là `claude/trusting-galileo-7w2gba`), thư mục **/ (root)** → **Save**
4. Sau 1–2 phút, app có ở `https://thecafe33.github.io/STL/`
5. Mở link bằng Chrome trên điện thoại → bấm **Cài app** ở màn hình đầu (hoặc menu ⋮ → **Cài đặt ứng dụng**)
6. Giữ tay lên biểu tượng STL ở màn hình chính → **Chụp ảnh** để mở thẳng camera

Trong app, `js/mark.js` vẽ lại dấu logo cho biểu tượng AI (sao 3 cánh), vòng chờ / tải (vòng xoay ngược chiều, vòng ngoài chạy theo %) và lớp phủ "AI đang xử lý" trên ảnh.

Logo: quả cầu vòng xoắn + sao 3 cánh, nguồn `tools/logo/logo.html` → `node tools/logo/render.js` xuất lại icon web (`assets/icons/`) và icon/màn chờ Android (`android/app/src/main/res/`).

## Bản Android (APK)
Ứng dụng web được bọc bằng Capacitor (thư mục `android/`). Mỗi lần đẩy mã lên nhánh phát triển, GitHub Actions
(`.github/workflows/android.yml`) tự build và gắn `STL.apk` vào bản phát hành **apk-latest** của repo – tải về máy, mở để cài.

- Gói web: `npm run build:www` chép đúng các file trong `SHELL` của `sw.js` (cộng LUT .png/.json trong `looks/`) vào `www/`.
- Đồng bộ: `npm run sync` (cần Node ≥ 24 cho Capacitor CLI).
- Plugin riêng `StlNative` (`android/app/src/main/java/.../StlNativePlugin.java`): lưu ảnh/video vào Thư viện (Pictures/STL, Movies/STL),
  nhận ảnh từ "Chia sẻ" / "Chỉnh sửa bằng" của app khác, nút Back (đóng camera, hoặc thu app xuống nền giữ nguyên ảnh đang chỉnh).
- Camera thuần Android `StlCamera` (`StlCameraPlugin.java`, CameraX): khung xem vẽ bằng OpenGL trên lớp nằm sau WebView
  (trang trong suốt chỗ khung ảnh, giao diện camera của web vẫn ở trên). Màu khung xem: shader Android chép đúng công thức
  chỉnh cơ bản của `js/gl.js` (lượt 1) – mỗi lần kéo chỉ gửi vài thông số; bảng màu của bộ màu gửi một lần khi đổi bộ màu.
  Sửa công thức trong gl.js thì sửa cả shader trong StlCameraPlugin.java. Đo sáng tự động cũng do Android tính. Chụp: ImageCapture đủ độ phân giải, phần web
  xử lý tiếp như bản web. Khung hình nhỏ (đo sáng tự động, AI so dáng) lấy từ ImageAnalysis khi cần. Có nút xem ống kính của máy.
  Bản web vẫn dùng getUserMedia như cũ.
- Xuất video `StlVideo` (`StlVideoPlugin.java`, Media3 Transformer): đọc thẳng file, mã hoá H.264 phần cứng, ghi vào
  Movies/STL; video HDR chuyển về màu thường. Shader chép lượt 1 + lượt 2 của gl.js (trừ phông / vùng AI) – sửa gl.js thì
  sửa cả ở đây. Lỗi thì tự lùi về đường xuất của web (WebCodecs).
- AI chạy bằng GPU của máy `StlAi` (`StlAiPlugin.java`, LiteRT + GPU delegate/OpenCL; máy không hỗ trợ thì CPU nhiều luồng):
  tách người (`selfie_multiclass.tflite`), độ sâu (`depth_v2s_fp16.tflite`), phóng to ×4 (`upscale_x4v3_t256.tflite`).
  Android chỉ chạy mô hình; chuẩn bị ảnh và xử lý kết quả vẫn ở `js/ai/*.js` nên kết quả giống bản web (worker nhờ luồng chính gọi
  Android qua tin nhắn `aiRpc`). Mô hình tải về thư mục riêng của app khi bấm cài; lỗi thì tự quay về bản web (WASM).
  Tạo lại 2 file .tflite từ ONNX: `python tools/ai_tflite.py`. Dáng người (pose) vẫn dùng MediaPipe bản web.
- Trình chọn ảnh hệ thống (`StlNative.pick`) thay ô chọn file; "Lưu + chia sẻ" mở bảng chia sẻ của Android.
- Phía web: `js/native.js` – trên trình duyệt mọi thứ tự bỏ qua.
- Mô-đun AI không đóng gói trong APK (~80MB): bấm cài thì tải từ trang GitHub Pages của STL, lưu trong máy như bản web.
- Khoá ký: mặc định dùng `android/app/stl-share.keystore` (khoá chung, nằm công khai trong repo – chủ repo đồng ý) để bản mới luôn cài đè bản cũ.
  Muốn khoá riêng: đặt Secrets `STL_KEYSTORE_B64`, `STL_KEYSTORE_PASSWORD`, `STL_KEY_ALIAS`, `STL_KEY_PASSWORD` (đổi khoá thì phải gỡ app cài lại một lần).

## Cấu trúc
| Thư mục | Nội dung |
|---|---|
| `index.html`, `css/`, `js/` | App |
| `looks/` | Bộ màu (LUT 33³ dạng PNG + `.cube`), `looks.json` mô tả |
| `tools/` | Công cụ tạo bộ màu (Python) – xem `tools/README.md` |
| `docs/SPEC.md` | Đặc tả dự án |
| `samples/` | Ảnh mẫu Poco để nghiên cứu màu |
| `docs/BOKEH.md` | Xoá phông: chỉ còn kiểu ống kính AI (độ sâu); lịch sử bước A, nguồn tham khảo |
| `js/ai/studio.js` | Ánh sáng studio: dựng pháp tuyến bề mặt người từ độ sâu + mặt nạ (chạy trong worker) |
| `docs/GX7.md` | Gx7 theo vùng: mô-đun AI tách người, đường cong theo vùng |
| `ai/` | Mô-đun AI (MediaPipe, Apache-2.0) – chỉ tải khi người dùng bấm |

## Video & xuất cho mạng xã hội
- Mở được video MP4/MOV (Chrome Android có WebCodecs). Dùng được: bộ màu, Chỉnh (trừ Flash), Cắt/xoay/lật. Tắt cho video: tab Phông, Flash, Gx7 theo vùng (AI quá chậm cho từng khung – Gx7 chỉ dùng phần màu).
- Xuất video (`js/video.js`): mp4box.js đọc file → VideoDecoder → WebGL chỉnh màu → VideoEncoder H.264 High → mp4-muxer; tiếng AAC chép nguyên.
  - TikTok · Reels 9:16: 1080×1920 · Facebook bảng tin 4:5: 1080×1350 · Giữ khung: cạnh ngắn 1080.
  - 12 Mbps (≤30 hình/giây) / 16 Mbps (60), giữ số hình/giây gốc (tối đa 60), khung khoá mỗi 1 giây, màu sRGB/BT.709 (SDR).
- Xuất ảnh: Gốc (P3, JPEG 95%) · Facebook (cạnh dài 2048, sRGB, JPEG 92%) · Facebook 4:5 (1638×2048) · TikTok 9:16 (1080×1920).
  Preset cần tỉ lệ khác khung hiện tại thì app đổi khung (cắt giữa) và mở tab Cắt để chỉnh trước khi lưu.
- Thư viện (js/lib/): mp4box.js 0.5.3 (BSD-3-Clause), mp4-muxer 5.2.1 (MIT) – lưu sẵn offline.

## Chỉnh nhiều ảnh (tối đa 5)
- Chọn nhiều ảnh cùng lúc (nút mở ảnh), hoặc bấm **+** ở dải ảnh nhỏ để thêm. Chạm ảnh nhỏ để chọn, **×** để bỏ.
- **Chung**: bộ màu, cường độ, Chỉnh, Tông da áp cho tất cả ảnh (khung cắt, chỗ nét là của từng ảnh).
  Bật Chung = chép chỉnh sửa của ảnh đang chọn cho mọi ảnh. **Riêng**: chỉ chỉnh ảnh đang chọn.
- Mỗi ảnh có hoàn tác riêng. Bấm Lưu → lưu cả lượt với cùng kiểu xuất (tên file có `_1`…`_5`).

## Xuất ảnh nét (js/export-image.js)
Render ở độ phân giải gốc của vùng cắt (tối đa 3× kích thước xuất) → thu nhỏ đúng px bằng **pica** (MIT) với bộ lọc
**Magic Kernel Sharp 2013** + làm nét nhẹ sau thu nhỏ → nén **MozJPEG** (@jsquash/jpeg, Apache-2.0) màu **4:4:4**
(không ghép màu 2×2 – viền đỏ, chữ không nhoè), progressive, tối ưu trellis. Lỗi thì tự dùng bộ nén của trình duyệt.
