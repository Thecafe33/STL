# STL – ghi chú cho người sửa mã

- **Máy đích: Redmi K100 Pro Max.** Mọi chỉnh sửa giao diện, máy ảnh, tốc độ đều lấy máy này làm chuẩn; máy khác chỉ cần dùng được.
  - Màn 1200×2608 (6,9"): vùng web khoảng 438×952 điểm, chừa ~54 điểm phía trên cho camera đục lỗ.
  - Camera chính 200MP (ảnh gộp điểm ~12,5MP), ống tele 5×, góc rộng 0,7×; máy có HDR nhiều khung cho app ngoài.
- Bản Android: `StlCameraPlugin.java` chép công thức màu của `js/gl.js` – sửa một bên thì sửa cả bên kia.
- Phiên bản phải khớp ở `package.json`, `sw.js`, `js/version.js`. File web mới phải thêm vào danh sách SHELL của `sw.js`.
- Commit không cần APK thì ghi `[no apk]`; chỉ dựng APK khi được yêu cầu.
