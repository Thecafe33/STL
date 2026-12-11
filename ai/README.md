# ai/ – Mô-đun AI (chỉ tải khi người dùng bấm "Tải mô-đun AI")

| File | Nguồn | Giấy phép |
|---|---|---|
| `mediapipe/` | npm `@mediapipe/tasks-vision@0.10.21` (Google) | Apache-2.0 |
| `selfie_multiclass.tflite` | MediaPipe Selfie Multiclass Segmenter 256×256 (float32) | Apache-2.0 |
| `magic_touch.tflite` | MediaPipe Interactive Segmenter (MagicTouch, float32) – tách trọn vật theo điểm chạm khi xoá phông | Apache-2.0 |

Lớp đầu ra: 0 nền · 1 tóc · 2 da người · 3 da mặt · 4 quần áo · 5 phụ kiện.
Các file này KHÔNG nằm trong danh sách lưu sẵn của service worker; app chỉ tải khi người dùng đồng ý.
| `ort/` (3 file) | npm `onnxruntime-web@1.20.1` (Microsoft) – bản WASM | MIT |
| `depth_anything_v2_small_w8.onnx` | Depth Anything V2 **Small** (ONNX từ fabio-sim/Depth-Anything-ONNX v2.0.0), trọng số nén int8 theo kênh bằng `tools/depth_pack.py` (99MB → 25MB, sai lệch ~0.2%) | Apache-2.0 (chỉ bản Small) |

Độ sâu dùng cho đèn flash ảo của Gx7 (`js/ai/light.js`): ánh sáng giảm theo khoảng cách, khối 3D, bóng đổ.
| `upscale_x4v3.onnx` | Real-ESRGAN `realesr-general-x4v3` trộn 50/50 với `realesr-general-wdn-x4v3` (xinntao/Real-ESRGAN v0.2.5.0), chuyển sang ONNX bằng `tools/upscale_onnx.py` (không cần PyTorch) | BSD-3-Clause |

Phóng to AI (`js/ai/upscale.js`): ×4 theo ô 160px (chồng mép 10px), rồi thu nhỏ đúng cỡ xuất bằng pica + MozJPEG. Chỉ dùng khi vùng ảnh ≤ 2,2MP.
| `pose_landmarker_full.task` | MediaPipe Pose Landmarker **Full** (storage.googleapis.com/mediapipe-models), 33 khớp + toạ độ 3D | Apache-2.0 |

Dáng pose (`js/ai/pose.js`, `js/pose.js`): nhận khớp người → mô tả tay trái/phải, chân, hướng mắt; so với dáng mẫu.
| `depth_v2s_fp16.tflite` | Depth Anything V2 Small chuyển sang TFLite bằng `tools/ai_tflite.py` (trọng số fp16, bỏ GATHER để chạy GPU) – chỉ bản Android dùng | Apache-2.0 |
| `upscale_x4v3_t256.tflite` | Real-ESRGAN x4v3 (như trên) dạng TFLite ô cố định 256×256, đầu ra NHWC – chỉ bản Android dùng | BSD-3-Clause |

Bản Android chạy `selfie_multiclass.tflite` + 2 file trên bằng LiteRT trên GPU của máy (`StlAiPlugin.java`), không cần mediapipe/ort.
| `face_landmarker.task` | MediaPipe Face Landmarker (float16, storage.googleapis.com/mediapipe-models) – 478 điểm mốc mặt | Apache-2.0 |

Làm đẹp (`js/ai/face.js` + shader trong `js/gl.js`, tab ✦ → Làm đẹp): từ điểm mốc dựng mặt nạ da, môi, má, mày, răng, lòng trắng mắt, quầng mắt.
Mịn da theo tách tần số (bỏ phần loang lổ, giữ lỗ chân lông), mặt và cổ. Xoá mụn/thâm/nốt ruồi: bản đồ đốm từng điểm ảnh (đốm phải tối/đỏ
hơn xung quanh theo mọi hướng – nếp da, bóng đổ không tính), lấp bằng màu nội suy từ da lành quanh đó (tháp ảnh) và giữ lại hạt da;
chạm để vá thêm / giữ lại. Xoá râu: thay màu nền vùng râu bằng da sạch xung quanh, bớt sợi râu. Son (màu, bóng/lì), má hồng, mày, răng, mắt. Không bóp mặt. Chạy trên máy, cả web và APK (mô hình ~4MB, dùng chung mediapipe/).
