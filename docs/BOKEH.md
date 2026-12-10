# Xoá phông (Bokeh): trạng thái và kế hoạch

> **Cập nhật v0.51:** chỉ còn kiểu **✦ Ống kính (AI)** (độ sâu, `uFocusMode` 3). Hai kiểu chọn tay ◎ Tròn / ☰ Dải đã bỏ khỏi app và shader;
> bản lưu cũ dùng hai kiểu này được coi như tắt (`bokehFix` trong `js/app.js`). Phần dưới giữ lại làm lịch sử.
>
> Trạng thái cũ: Bước A đã xong và đang chạy trên web. Bước C (AI tự động) chưa làm.

---

## 1. Đã làm: bước A (vùng nét chọn tay)

**Trong app:** tab **Phông**.

| Kiểu | Mô tả |
|---|---|
| ◎ Tròn | Giữ nét một vùng tròn quanh điểm chạm |
| ☰ Dải | Giữ nét một dải ngang (tilt-shift) |
| ✦ Tự động (AI) | Mới có nút, bấm vào hiện "sẽ có ở bản sau" |

- Chạm hoặc kéo trên ảnh để đặt chỗ nét. Có vòng hoặc dải hiển thị vùng nét trong khoảng 1,4 giây.
- Ba thanh chỉnh: **Độ mờ** (0–100), **Vùng nét** (2–100), **Chuyển** (5–100).
- Có trong hoàn tác/làm lại (`state.bokeh`) và được áp khi xuất ảnh gốc.

**Kỹ thuật** (`js/gl.js`):
1. **Lượt 1** tính độ mờ của mỗi điểm ảnh (circle of confusion, CoC) và ghi vào **kênh alpha**:
   - `uFocusMode` 1 = tròn: `smoothstep(r, r+feather, |q - c|)`
   - `uFocusMode` 2 = dải: `smoothstep(r, r+feather, |q.y - c.y|)`
   - `uFocusMode` 3 = độ sâu: `smoothstep(0, range, |depth(n) - focusDepth|)`. **Đã có sẵn chỗ nối** (`setDepth()`, `uDepth`), chỉ cần nạp bản đồ độ sâu.
   - Toạ độ theo hệ F (ảnh đã xoay/lật), nên vùng nét không đổi khi zoom hay cắt.
2. **Lượt phông** (`FRAGB`), theo kiểu "gom" mẫu:
   - 96 mẫu xoắn ốc vàng, xoay và rung ngẫu nhiên theo từng điểm ảnh để không bị vân chấm.
   - Cộng dồn trong **ánh sáng tuyến tính**.
   - Mỗi mẫu chỉ được tính nếu chính nó đủ mờ để phủ tới điểm đang xét (`cover`), nhờ vậy chủ thể nét không lem ra nền.
   - Điểm sáng được khuếch đại (`uBoost = 6`) để thành đĩa bokeh tròn.
   - Mức mipmap chọn theo khoảng cách giữa các mẫu.
   - Bán kính tối đa bằng 4% cạnh ngắn của ảnh (`amount`), tính theo nội dung ảnh nên ảnh xem trước và ảnh xuất cho cảm giác giống nhau.
3. **Lượt 2:** Làm nét và Độ trong không áp lên vùng đã mờ (`sharpZone`, dựa trên alpha).

**Giới hạn hiện tại:**
- Vùng nét là hình học (tròn hoặc dải), không bám theo viền chủ thể.
- Chưa xử lý **tiền cảnh mờ**: vật ở gần bị mờ phải phủ lên vật ở xa.
- Chưa đo hiệu năng trên Poco F9 Ultra hay Mi Pad. 96 mẫu mỗi điểm ảnh có thể nặng với GPU điện thoại; nếu chậm thì giảm `N` hoặc tính ở độ phân giải thấp hơn.

---

## 2. Kế hoạch: bước C (AI tự động)

**Yêu cầu đã chốt với chủ dự án:**
- Dùng cho **người, thú cưng, đồ vật**.
- Chấp nhận tải thêm khoảng 25–50MB, nhưng **phải bấm nút "Tải mô-đun AI"**, không tự tải. Tải xong lưu vào cache để chạy offline.
- Làm theo thứ tự A trước, C sau.

**Quy trình dự kiến:**
```
Ảnh → Depth Anything V2 Small (ONNX, WebGPU, dự phòng WASM) → bản đồ độ sâu
    → (nếu có người) MediaPipe Image Segmenter → làm sạch viền tóc/người trên bản đồ độ sâu
    → người dùng chạm vào chủ thể → focusDepth
    → bộ làm mờ (nâng cấp theo BokehMe, xem mục 3) → ảnh
```

**Việc cần làm:**
1. Nút "Tải mô-đun AI": tải model, lưu vào Cache Storage hoặc IndexedDB, hiện tiến trình, có nút xoá mô-đun.
2. Chạy Depth Anything V2 Small. Thử `q4f16` hoặc `int8`. Ảnh vào khoảng 518px, rồi nâng bản đồ độ sâu lên kích thước ảnh bằng bộ lọc có hướng (guided filter) theo ảnh màu để viền sắc.
3. Chạm vào ảnh để lấy độ sâu tại điểm đó (`focusDepth`), thanh "Chuyển" điều khiển `range`.
4. Nâng cấp shader theo BokehMe: thứ tự trước sau theo độ sâu, công thức gamma cho đốm sáng, tuỳ chọn hình dạng khẩu độ (tròn, lục giác).
5. (Thử nghiệm) chuyển mạng sửa viền của BokehMe (ARNet/IUNet) sang ONNX. Chỉ dùng nếu nhẹ (dưới khoảng 10MB, vài giây mỗi ảnh).
6. Đo trên máy thật: thời gian đoán độ sâu, thời gian làm mờ khi xuất ảnh 12MP.

**Rủi ro:**
- WebGPU trên Chrome Android tuỳ máy. Cần đường dự phòng WASM (chậm hơn).
- Đã có [một lỗi được báo](https://github.com/huggingface/transformers.js/issues/857) khi nạp model trong một số cấu hình. Cần thử thật.
- Viền tóc và lông thú vẫn là phần khó nhất.

---

## 3. Nguồn tham khảo (mã nguồn mở)

| Dự án | Dùng cho | Giấy phép |
|---|---|---|
| [Depth Anything V2 Small, bản ONNX](https://huggingface.co/onnx-community/depth-anything-v2-small) ([int8](https://huggingface.co/onnx-community/depth-anything-v2-small/blob/main/onnx/model_int8.onnx)) | Đoán độ sâu từ một ảnh, chạy được trong trình duyệt | Apache-2.0 |
| [Demo WebGPU của Xenova](https://huggingface.co/spaces/Xenova/webgpu-realtime-depth-estimation/blob/main/index.html), [bài viết: hiệu ứng độ sâu kiểu điện ảnh trong trình duyệt](https://dev.to/martindelophy/building-cinematic-depth-in-the-browser-with-depth-anything-v2-small-and-webgpu-1k07) | Cách chạy Depth Anything bằng Transformers.js + WebGPU | – |
| [MediaPipe Image Segmenter](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter) ([web](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter/web_js?hl=ja), [bản Transformers.js](https://huggingface.co/onnx-community/mediapipe_selfie_segmentation-web)) | Tách người, tóc, da (model đa lớp gồm tóc, da mặt, da người, quần áo) | Apache-2.0 (MediaPipe) |
| [BokehMe (CVPR 2022)](https://github.com/JuewenPeng/BokehMe), [bài báo](https://arxiv.org/abs/2206.12614) | Bộ làm mờ cổ điển theo kiểu "rải" có xử lý độ sâu, kèm mạng AI sửa viền | **Apache-2.0** (đã kiểm tra), phải ghi nguồn khi dùng |
| [Mobile Computational Photography: A Tour](https://arxiv.org/pdf/2102.09000) | Tổng quan cách điện thoại làm chế độ chân dung | – |
| [Bokeh-Loss GAN](https://arxiv.org/pdf/2208.12343), [BokehDepth](https://arxiv.org/pdf/2512.12425v1) | Tham khảo, chưa thấy code | – |

**Ghi chú:** chế độ **Chân dung** của chính máy Poco dùng nhiều camera để đo độ sâu thật, nên thường cho kết quả tốt hơn mọi thuật toán làm từ một ảnh đơn. Có thể ghi gợi ý này trong app.
