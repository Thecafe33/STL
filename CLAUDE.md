# STL – ghi chú cho người sửa mã

- **Máy đích: Redmi K100 Pro Max.** Mọi chỉnh sửa giao diện, máy ảnh, tốc độ đều lấy máy này làm chuẩn; máy khác chỉ cần dùng được.
  - Màn 1200×2608 (6,9"): vùng web khoảng 438×952 điểm, chừa ~54 điểm phía trên cho camera đục lỗ.
  - Máy có HDR nhiều khung cho app ngoài. Tiêu cự và khẩu độ dưới đây lấy từ EXIF ảnh chụp thật; tên và cỡ cảm biến theo báo, chưa có trang chính thức:

    | Ống | Cảm biến | Cỡ | Điểm ảnh → gộp | Khẩu | Tiêu cự (quy đổi) | Khác |
    |---|---|---|---|---|---|---|
    | Chính 1× | Samsung HP5 200MP | 1/1,56" | 0,5 → 2,0µm (4×4) | f/1.68 | 5,84mm (24mm) | chống rung quang |
    | Tele 5× | Samsung JN5 50MP | 1/2,76" | 0,64 → 1,28µm (2×2) | f/3.0 | 17,27mm (120mm) | chống rung quang, chụp gần 10cm |
    | Góc rộng 0,7× | OmniVision OV50M 50MP | 1/2,88" | 0,61 → 1,22µm (2×2) | f/2.4 | 2,56mm (17mm) | lấy nét cố định |
    | Trước | 32MP | 1/3,4" | | f/2.2 | | app ngoài nhận 8MP |

  - Đo trên máy thật: camera 0 gộp ba ống sau (2 chính, 3 góc rộng, 4 tele), phóng 0,7–10×, **tự chuyển sang tele thật ở 5×**; ảnh 3072×4096. Một ảnh 5× tắt HDR: ~0,6 giây từ lúc bấm tới khi lưu xong (0,06 chờ + 0,15 nhận + 0,38 xử lý).
- Bản Android: `StlCameraPlugin.java` chép công thức màu của `js/gl.js` – sửa một bên thì sửa cả bên kia.
- Phiên bản phải khớp ở `package.json`, `sw.js`, `js/version.js`. File web mới phải thêm vào danh sách SHELL của `sw.js`.
- Commit không cần APK thì ghi `[no apk]`; chỉ dựng APK khi được yêu cầu.
