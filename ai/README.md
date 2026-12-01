# ai/ – Mô-đun AI (chỉ tải khi người dùng bấm "Tải mô-đun AI")

| File | Nguồn | Giấy phép |
|---|---|---|
| `mediapipe/` | npm `@mediapipe/tasks-vision@0.10.21` (Google) | Apache-2.0 |
| `selfie_multiclass.tflite` | MediaPipe Selfie Multiclass Segmenter 256×256 (float32) | Apache-2.0 |

Lớp đầu ra: 0 nền · 1 tóc · 2 da người · 3 da mặt · 4 quần áo · 5 phụ kiện.
Các file này KHÔNG nằm trong danh sách lưu sẵn của service worker; app chỉ tải khi người dùng đồng ý.
| `ort/` (3 file) | npm `onnxruntime-web@1.20.1` (Microsoft) – bản WASM | MIT |
| `depth_anything_v2_small_w8.onnx` | Depth Anything V2 **Small** (ONNX từ fabio-sim/Depth-Anything-ONNX v2.0.0), trọng số nén int8 theo kênh bằng `tools/depth_pack.py` (99MB → 25MB, sai lệch ~0.2%) | Apache-2.0 (chỉ bản Small) |

Độ sâu dùng cho đèn flash ảo của Gx7 (`js/ai/light.js`): ánh sáng giảm theo khoảng cách, khối 3D, bóng đổ.
