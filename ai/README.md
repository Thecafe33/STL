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
| `upscale_x4v3.onnx` | Real-ESRGAN `realesr-general-x4v3` trộn 50/50 với `realesr-general-wdn-x4v3` (xinntao/Real-ESRGAN v0.2.5.0), chuyển sang ONNX bằng `tools/upscale_onnx.py` (không cần PyTorch) | BSD-3-Clause |

Phóng to AI (`js/ai/upscale.js`): ×4 theo ô 160px (chồng mép 10px), rồi thu nhỏ đúng cỡ xuất bằng pica + MozJPEG. Chỉ dùng khi vùng ảnh ≤ 2,2MP.
| `pose_landmarker_full.task` | MediaPipe Pose Landmarker **Full** (storage.googleapis.com/mediapipe-models), 33 khớp + toạ độ 3D | Apache-2.0 |

Dáng pose (`js/ai/pose.js`, `js/pose.js`): nhận khớp người → mô tả tay trái/phải, chân, hướng mắt; so với dáng mẫu.
