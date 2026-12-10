# App PT cá nhân (AI Gym Coach)

Ứng dụng Android huấn luyện viên cá nhân: dùng camera và AI nhận diện tư thế (pose) để đếm rep, nhận xét và sửa động tác khi tập.

Nhánh này tách riêng hoàn toàn khỏi app chỉnh ảnh (nhánh `claude/trusting-galileo-7w2gba`), không chung lịch sử commit.

## Bài tập hiện có (ngực, vai, lưng)

| Nhóm | Bài | Đặt camera | Đếm theo | Nhận xét form |
|---|---|---|---|---|
| Ngực | Hít đất (Push-up) | Quay nghiêng | Góc khuỷu | Hông võng / hông nhô, xuống chưa đủ sâu, làm quá nhanh |
| Ngực | Hít đất chống gối (Knee push-up) | Quay nghiêng | Góc khuỷu | Như hít đất, thân thẳng từ vai tới gối |
| Ngực | Hít đất tay chống ghế (Incline push-up) | Quay nghiêng | Góc khuỷu | Như hít đất, cho phép thân nghiêng lên |
| Ngực | Hít đất chân gác ghế (Decline push-up) | Quay nghiêng | Góc khuỷu | Như hít đất |
| Ngực | Chống xà kép (Chest dip) | Quay nghiêng | Góc khuỷu | Chưa nghiêng người về trước, hạ quá sâu, chưa đủ sâu |
| Ngực | Nằm đẩy ngực tạ đơn (Dumbbell press) | Quay nghiêng | Góc khuỷu | Cẳng tay không thẳng đứng, hạ tạ chưa đủ sâu, chưa nằm |
| Ngực | Ép ngực đứng dây kháng lực (Chest fly) | Chính diện | Khoảng cách hai cổ tay | Gập khuỷu, tay quá cao, hai tay lệch, chưa khép đủ |
| Vai | Đẩy vai tạ đơn (Shoulder press) | Chính diện | Góc khuỷu hai tay | Hai tay không đều, nghiêng vai, chưa đẩy thẳng tay |
| Vai | Nâng tạ sang ngang (Lateral raise) | Chính diện | Góc dang vai | Nâng quá vai, gập khuỷu, hai tay lệch, đung đưa lấy đà |
| Lưng | Gập người kéo tạ (Bent-over row) | Quay nghiêng | Góc khuỷu | Chưa gập người đủ, giật người, kéo chưa đủ cao |
| Lưng | Kéo xà (Pull-up) | Chính diện | Góc khuỷu hai tay | Cằm chưa qua xà, kéo lệch tay, chưa kéo đủ cao |

Trước khi đếm, app kiểm tra góc đặt camera: người có bị cắt khỏi khung không, và đang quay nghiêng hay chính diện đúng như bài yêu cầu (dựa trên tỉ lệ bề rộng vai so với chiều dài thân).

Tiết kiệm pin: ảnh phân tích khoảng 640x480, tối đa ~15 khung/giây, tự giảm còn ~3 khung/giây khi 15 giây không thấy người, ưu tiên chạy model trên GPU (máy không hỗ trợ thì dùng CPU), camera tự tắt khi thoát màn hình tập.

Nhận xét hiện bằng chữ trên màn hình và đọc bằng giọng tiếng Việt (TextToSpeech của máy). Các nhóm cơ khác chưa phát triển.

## Cấu trúc

- `coach-core/`: logic huấn luyện viết bằng Kotlin thuần (không phụ thuộc Android): tính góc khớp, làm mượt EMA, máy trạng thái đếm rep, quy tắc nhận xét form cho từng bài. Có unit test.
- `app/`: app Android (Kotlin). CameraX lấy hình, MediaPipe Pose Landmarker (Apache-2.0) nhận diện 33 điểm khớp trên máy, vẽ khung xương, hiển thị số rep và nhận xét.

## Build

- Mở thư mục gốc bằng Android Studio, hoặc chạy `./gradlew :app:assembleDebug`. Lần build đầu tự tải model `pose_landmarker_full.task` vào `app/src/main/assets/`.
- Chỉ chạy test phần logic (không cần Android SDK): `CORE_ONLY=1 ./gradlew :coach-core:test`.
- GitHub Actions (`.github/workflows/gym-coach-android.yml`) chạy test và build sẵn file APK debug, tải về ở mục Artifacts của mỗi lần chạy.

## Thêm bài tập mới

Tạo một `object` kế thừa `Exercise` trong `coach-core/.../Exercises.kt`: khai báo góc chính để đếm (`measure`), ngưỡng bắt đầu / đỉnh, các lỗi form tức thời (`frameIssues`) và lỗi tính trên cả rep (`repIssues`), rồi thêm vào `Exercises.all`.
