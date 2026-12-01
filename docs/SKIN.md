# Tông da (tab ✦)

Tab ✦ (trước là "Phông") gồm 2 phần: **Tông da** và **Xoá phông**.

## Tông da
Chọn 1 tông rồi kéo cường độ (0–100%, mặc định 60%):
Tự nhiên · Hồng hào · Trắng sứ · Đào · Ấm nắng · Bánh mật.

Mỗi tông = (sắc đích trong OKLCh, mức kéo sắc, hệ số độ đậm, cộng độ sáng). Áp sau bộ màu, trong shader `js/gl.js`.

## Không làm từ con số 0 – dựa trên
- **GPUImageSkinToneFilter** (GPUImage, Brad Larson & r3mus, giấy phép BSD): chọn điểm ảnh da bằng trọng số Gauss theo
  khoảng cách sắc tới sắc da chuẩn, rồi dịch sắc/độ đậm. STL giữ ý tưởng trọng số, nhưng làm trong OKLCh (đều theo mắt người)
  và kéo về một *tông đích* thay vì chỉ đẩy hue một chiều.
- **Mặt nạ da AI** (MediaPipe Selfie Multiclass – lớp da mặt + da người, đã có trong mô-đun AI của app), giống cách các công cụ
  chỉnh da chuyên nghiệp (vd. ComfyUI CineStyle "VFX Beauty") dùng mô hình tách mặt để chỉ chạm vào da.
  - Có mô-đun AI: trọng số = mặt nạ da × trọng số sắc (rộng) → không lem sang áo, gỗ, tường màu da.
  - Chưa có mô-đun: chỉ theo màu (hẹp hơn, bỏ màu quá rực) – app báo nên tải mô-đun.

## Giới hạn
- Video: tab ✦ tắt (chưa có AI theo từng khung).
- Tông đích chọn theo kinh nghiệm chỉnh ảnh chân dung châu Á; chưa dùng thang Monk Skin Tone (Google, CC-BY 4.0) vì thang đó
  để *đo/phân loại* màu da, không phải để chỉnh.
