# STL v1.14.0 – Review chọn ảnh bổ sung và so sánh Clone LUT

Chỉ kiểm thử [v1.14.0](https://github.com/Thecafe33/STL/commit/eba549ff301836fafa1e9bb18799e585de6ecf08). Đối chiếu [đề xuất chọn cặp](./tinh-chinh-clone-lut-v1.12.3.md) và [kế hoạch 9/10](./ke-hoach-clone-lut-9-diem.md).

**Kết luận.** Tính năng chọn ảnh đã đem lại lợi ích đáng kể khi người dùng có ảnh Sau phù hợp. Nếu luôn dùng ứng viên đứng đầu khi đủ điểm, MAE giảm từ 2,831 xuống 0,629. Nên giữ ngưỡng 0,02 để thử rộng hơn. Trước khi phát hành, ưu tiên bảo đảm không thay màu khi thiếu xác nhận, lọc ứng viên trùng và sửa cách hiển thị điểm.

## 1. Kết quả chọn ảnh

Chạy trực tiếp [beforeGrid và coverGain](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/lutfit.js#L451-L472) của bản mới. Bốn ảnh ứng viên cho mỗi hướng, loại ảnh đang học và ảnh đích. So hai ngưỡng trên cùng kết quả v1.14.0. Khi không đủ điểm thì giữ nguyên một cặp. Khi đủ điểm thì giả định người dùng có ảnh Sau đúng bộ lọc và chấp nhận màu mới.

| Phép đo | Một cặp | Ngưỡng thử 0,05 | Ngưỡng app 0,02 |
|---|---:|---:|---:|
| MAE ảnh mới | 2,8308 | 0,6713 | 0,6291 |
| P95 theo hạng gần nhất | 8,91 | 2,11 | 2,01 |
| Lỗi lớn nhất | 27,03 | 3,51 | 3,51 |
| Số ca MAE dưới 5 | 175/210 | 210/210 | 210/210 |
| Số ca cải thiện / giữ nguyên / kém đi so với một cặp | — | 168 / 42 / 0 | 182 / 28 / 0 |

**Phân biệt hai tác động.** Mức giảm 77,8% so với một cặp bao gồm lợi ích của ảnh học bổ sung. Riêng việc hạ ngưỡng từ 0,05 xuống 0,02 giảm MAE trung bình khoảng 6,3% so với ngưỡng thử. Hai hướng ảnh được đề xuất thêm, tương ứng 14 phép đo trên bảy LUT. Trung bình riêng 14 ca giảm từ 0,797 xuống 0,164. Cả hai hướng đều học từ sky2 và dùng một trong hai ảnh nosky để bổ sung cho ảnh nosky còn lại. Cần kiểm tra thêm ảnh không liên quan trước khi coi đây là ngưỡng tối ưu.

Gx7 sample-thumb → grace_hopper được gợi ý sky2, MAE giảm 7,39 → 0,37. Thử thêm 30 hướng Gx7 với thư viện đầy đủ và thu nhỏ theo cạnh dài gần app hơn, MAE trung bình giảm 4,33 → 0,97, ca trên giảm 6,51 → 0,39. Đây vẫn là mô phỏng JavaScript, chưa qua GPU thiết bị.

## 2. Clone Nhanh và Ghép màu

Bộ học một cặp và thuật toán ghép vẫn cho kết quả trùng mốc [review đã lưu](./review-stl-v1.12.3.md) ở các phép đo chính.

| Chỉ số | Kết quả |
|---|---:|
| Clone Nhanh P3, 14 ca | 2,3610 |
| Clone Nhanh sRGB trực tiếp | 3,0577 |
| Điểm giữ lại cùng ảnh P3 | 0,2621 |
| MAE dưới 5, P3 | 13/14 |
| P95 P3 | 7,39 |
| Ghép cùng cảnh 360 / 256 px | 3,4879 / 3,6253 |
| Ghép khác cảnh | 13,3902 |
| Ghép khác cảnh tốt hơn / bằng / tệ hơn giữ ảnh gốc | 3 / 8 / 3 |
| Ghép tương đồng vừa, tám mẫu tổng hợp | 18,8884 |

Ca Gx7 một cặp vẫn có lỗi dự báo 3,83 so với thực đo 7,39. Bộ cảnh báo bỏ sót ca này. Cần duy trì gợi ý bổ sung độc lập với cảnh báo rủi ro. Không dùng điểm nhiều cặp để chấm Clone Nhanh.

## 3. Review luồng sử dụng và lỗi cần sửa

**Đã triển khai tốt.** Người dùng có thể mở lại Thêm cặp khi còn màu tạm, chọn thẳng hoặc xếp hạng tối đa 24 tệp. App đọc lần lượt, hỗ trợ hủy và so màu cũ/mới trên cùng ảnh. Danh sách cặp được sao chép trước khi thử. Khi mô phỏng các hàm xử lý bảng so sánh, Giữ màu cũ, Quay lại và bấm ngoài đều trả về false. Dùng màu mới trả về true. Chưa kiểm thử tương tác trên thiết bị.

### P0 – Chỉ thay LUT sau xác nhận rõ ràng

[askNewLut](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/app.js#L839-L846) trả true khi không lấy được pixel, đã tái hiện bằng cách giả lập curLutPx trả null. [onPairFile](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/app.js#L895-L910) còn chấp nhận ngay nếu bộ nhớ đệm thiếu LUT cũ. Hai nhánh này có thể bỏ qua bước xác nhận. Chưa xác định tần suất xảy ra trên máy thật.

- Thiếu LUT cũ thì thử đọc lại từ PNG tạm. Nếu vẫn thiếu hoặc không có pixel, giữ màu cũ và báo chưa thể so sánh.
- Yêu cầu kết quả xác nhận đúng bằng true. Kiểm tra lại ảnh và mã màu tạm sau bước tạo PNG bất đồng bộ, trước khi cập nhật.
- Nghiệm thu bằng cách ép thiếu LUT, thiếu pixel, đổi ảnh khi đang xử lý, bấm Quay lại và thử lại. Mọi trường hợp ngoài nút Dùng màu mới phải giữ nguyên LUT, số cặp và ảnh xem trước.

### P1 – Loại ảnh trùng trước khi chấm điểm

[rankCandidates](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/app.js#L796-L818) loại tệp trùng trong danh sách theo tên, kích thước và thời gian sửa. Chưa loại chính ảnh Trước đã học. Thử dùng lại lưới của ảnh học làm ứng viên, 17/30 hướng có điểm ≥ 0,02. Do công thức tính theo số mẫu, lặp lại một ảnh vẫn làm điểm tăng dù không có màu mới. Trường hợp grace_hopper → sample-thumb, bản sao ảnh học đạt 0,0434, cao hơn ứng viên mới tốt nhất 0,0153.

- Lưu dấu nhận diện ảnh Trước khi tạo cặp. Kiểm tra trùng theo nội dung ảnh thu nhỏ đã chuẩn hóa, gồm trường hợp đổi tên hoặc nén lại. Bản gần trùng cần thông báo để người dùng tự quyết.
- Tách trường hợp ảnh đích cũng có ảnh Sau thành lựa chọn học trực tiếp. Không tính trường hợp đó vào điểm khái quát trên cảnh mới.
- Đồng bộ ngưỡng số mẫu giữa xếp hạng và học. Ảnh xám 16 × 16 có 196 điểm vẫn được beforeGrid nhận, trong khi [bước học](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/app.js#L862-L868) cần ít nhất 500. Nên loại ngay trước xếp hạng, kiểm tra lại sau khi căn chỉnh.

### P1 – Không hiển thị điểm như phần trăm màu mới

[Thẻ ứng viên](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/app.js#L818-L830) ghi “thêm ~X% màu”. Điểm thực là mức giảm trung bình của 3/(3 + số mẫu) trên các ô màu ảnh đích. Ví dụ sample-thumb → nosky1, ứng viên nosky2 có điểm 10,29/100 nhưng tỷ lệ thiếu màu chỉ giảm 1,00 điểm phần trăm. Nên dùng “Điểm bổ sung 10,3/100” hoặc chỉ ghi “Nên dùng”. Nếu cần phần trăm, hiển thị tỷ lệ chưa phủ trước và sau bằng cùng hàm uncovered.

### P1 – Làm mới ảnh dùng để xếp hạng và so màu

[curLutPx](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/js/app.js#L634-L640) lưu theo đối tượng ảnh gốc, trong khi dữ liệu phụ thuộc thông số chỉnh. Trong kiểm thử giả lập, đổi tham số từ 0 lên 50 trên cùng đối tượng vẫn trả dữ liệu mức 0. Đổi đối tượng mới nhận mức 50. Nên làm mới khi thay đổi thông số ảnh hưởng đầu vào LUT, hoặc tính một lần lúc mở bảng và bỏ khi đóng. Ghi rõ nếu khung so sánh chỉ áp LUT ở 100% và chưa bao gồm toàn bộ hiệu ứng của trình sửa.

## 4. Cách kiểm tra và giới hạn

- Chuẩn bị bằng [clone_bench_prep.py](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/tools/clone_bench_prep.py) với tùy chọn --p3 và một lượt sRGB trực tiếp. Chạy [clone-bench.mjs](https://github.com/Thecafe33/STL/blob/eba549ff301836fafa1e9bb18799e585de6ecf08/tools/clone-bench.mjs) cho một cặp. Dùng cùng dữ liệu ảnh và LUT cố định từ lần kiểm thử trước.
- Để tái lập 210 ca, dùng vòng lặp của [đề xuất trước](./tinh-chinh-clone-lut-v1.12.3.md) với Fit.beforeGrid, Fit.coverGain và Fit.GAIN_MIN của bản hiện tại. 6 ảnh × 5 ảnh đích × 7 LUT. Chỉ dùng ảnh chưa chỉnh khi xếp hạng. Loại họ LUT đang đo khỏi thư viện. Mỗi cặp giữ riêng 20% điểm. Đo bằng MAE RGB trên toàn ảnh đích, thang 0–255. Dữ liệu chính thu nhỏ theo chiều cao 640/360 px. Phép thử Gx7 bổ sung dùng cạnh dài 640/360 px và thư viện đầy đủ.
- 210 tổ hợp chỉ dùng sáu ảnh nguồn. Cần thêm ảnh thật khác nội dung, ảnh Sau có nén hoặc chỉnh cục bộ, kiểm thử Android, màu da, lưu mở, RAM và thời gian. Chưa đủ điều kiện xác nhận 9/10 hoặc bảo toàn mọi chỉ số ngoài bộ thử.
