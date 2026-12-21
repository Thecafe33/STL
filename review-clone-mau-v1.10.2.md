# STL v1.10.2 – Review và đề xuất tối ưu Clone màu, Ghép màu

Đối chiếu [v1.10.2](https://github.com/Thecafe33/STL/commit/d305dc844ae70039be5fcfc83867f234695dc7b2) với [v1.10.1](https://github.com/Thecafe33/STL/commit/432bf315bcf16686ad9febc00e343392eb7b2fec) và [review trước](./review-clone-mau-v1.10.1.md).

**Ưu tiên xử lý trường hợp X1 cùng cảnh.** Sai số của một ảnh tăng từ 3,12 lên 6,76, làm trung bình cùng cảnh tăng 7,3%. Clone màu đã đồng bộ cách đo kiểm tra chéo. Độ chính xác của LUT khi áp sang ảnh mới vẫn giữ nguyên.

## 1. Kết quả chạy lại

MAE là sai số tuyệt đối trung bình trên ba kênh Display P3 mã hóa, thang 0–255. Giá trị càng thấp thì kết quả càng gần màu đích. Các tỷ lệ dùng số liệu trước khi làm tròn.

| Phép đo | v1.10.1 | v1.10.2 | Nhận xét |
|---|---:|---:|---|
| Ghép cùng cảnh | 3,55 | 3,81 | Kém hơn 7,3% |
| Ghép khác cảnh | 13,39 | 13,39 | Không đổi |
| Ảnh trùng, chưa chỉnh màu | 0,00 | 0,00 | Giữ nguyên |
| Clone trên điểm giữ lại cùng ảnh | 0,46 | 0,46 | Không đổi |
| Clone trên toàn ảnh mới | 7,35 | 7,35 | Không đổi |
| Kiểm tra chéo theo cấu hình ứng dụng | 9,00 | 7,91 | Đã đồng bộ số vòng lặp |

Chạy JavaScript của hai phiên bản với hai ảnh sample-thumb của STL và grace_hopper của Matplotlib. Mỗi LUT được thử theo hai chiều, tổng cộng 14 ca cho mỗi phép đo chính. Tạo màu đích bằng cách áp LUT trực tiếp lên ảnh nguồn. Ghép màu dùng ảnh ở 360 px. Clone học trên 80% điểm của cặp trước/sau ở tối đa 640 px, giữ lại 20% để kiểm tra rồi áp LUT lên cảnh còn lại ở 360 px.

Bộ thử nhỏ, chưa bao gồm toàn bộ GPU, phân vùng AI, làm nét và xuất ảnh trên điện thoại. MAE phản ánh độ gần với LUT đích. Cần đánh giá thị giác riêng để kết luận về chất lượng thẩm mỹ.

## 2. Ghép màu

### Cùng cảnh

| LUT | v1.10.1 | v1.10.2 |
|---|---:|---:|
| S1 | 3,53 | 3,53 |
| S2 | 3,07 | 3,07 |
| S3 | 2,70 | 2,70 |
| X1 | 3,02 | 4,84 |
| Icam | 3,30 | 3,30 |
| Gx7 | 6,78 | 6,78 |
| OTTD_Matcha | 2,46 | 2,46 |

Chỉ một trong 14 ca thay đổi. Với grace_hopper và X1, thuật toán tính được `w = 0,869` dù hai ảnh có cùng nội dung. [matchLut](https://github.com/Thecafe33/STL/blob/d305dc844ae70039be5fcfc83867f234695dc7b2/js/colormatch.js#L377-L406) chuyển sang chỉnh hai đầu sáng tối khi `0,3 ≤ w < 0,9`. Ca này cho thấy màu của bộ lọc có thể ảnh hưởng đến quyết định nhận diện cảnh.

### Khác cảnh

Cả hai phiên bản đều có 3/14 ca gần đích hơn giữ nguyên ảnh nguồn, 8/14 ca giữ nguyên và 3/14 ca lệch hơn. Tất cả đều có `w < 0,3`, ngoài khoảng vừa thay đổi.

[matchTo](https://github.com/Thecafe33/STL/blob/d305dc844ae70039be5fcfc83867f234695dc7b2/js/app.js#L552-L563) và [matchRegion](https://github.com/Thecafe33/STL/blob/d305dc844ae70039be5fcfc83867f234695dc7b2/js/app.js#L610-L620) đã chặn tự thêm chi tiết và đường cong vùng khi ảnh trùng hoặc cờ `faint` bật. Tuy nhiên, 4 trong 12 ca khác cảnh có cờ này vẫn có thay đổi màu ở LUT cơ sở. Khi kiểm tra giao diện, cần phân biệt “gần như giữ nguyên” với “giữ nguyên hoàn toàn”.

### Thử bổ sung với cảnh tương đồng vừa

Tạo mẫu tổng hợp bằng cách ghép 18.000 điểm ảnh đầu từ cảnh nguồn đã áp LUT với 54.000 điểm đầu từ cảnh còn lại đã áp cùng LUT. Trong 14 ca, 8 ca nằm trong khoảng thay đổi của thuật toán. Đây là phép thử riêng cho nhánh xử lý, không gộp với kết quả ảnh thực.

| LUT và ảnh nguồn | v1.10.1 | v1.10.2 |
|---|---:|---:|
| S1 · sample-thumb | 9,84 | 11,50 |
| S2 · sample-thumb | 13,17 | 16,49 |
| S3 · sample-thumb | 13,07 | 18,51 |
| S3 · grace_hopper | 26,66 | 13,55 |
| Icam · sample-thumb | 27,53 | 32,60 |
| Icam · grace_hopper | 27,17 | 15,61 |
| Gx7 · sample-thumb | 27,74 | 28,92 |
| OTTD_Matcha · grace_hopper | 19,34 | 10,03 |
| **Trung bình** | **20,56** | **18,40** |

MAE giảm 10,5% nhờ ba ca cải thiện mạnh. Năm ca còn lại đều kém đi. Cả ba ca cải thiện có cùng ảnh nguồn grace_hopper, nên cần thử thêm nhiều cảnh độc lập trước khi chọn ngưỡng mới.

## 3. Clone màu

Hai phiên bản có cùng mã [lutfit.js](https://github.com/Thecafe33/STL/blob/d305dc844ae70039be5fcfc83867f234695dc7b2/js/lutfit.js). Kết quả học trên 14 ca trùng nhau. [Kiểm tra chéo](https://github.com/Thecafe33/STL/blob/d305dc844ae70039be5fcfc83867f234695dc7b2/js/app.js#L745-L765) đã dùng 80 vòng như LUT chính thay vì 50 vòng. Với cùng tập điểm của cảnh giữ lại, sai số đo được giảm từ 9,00 xuống 7,91. Con số 7,35 đo trên toàn ảnh mới ở độ phân giải khác nên cần báo riêng.

Theo [ghi chú commit](https://github.com/Thecafe33/STL/commit/d305dc844ae70039be5fcfc83867f234695dc7b2), dự án đã thử học đường cong từng kênh và độ bão hòa trước khi học phần sai lệch bằng LUT. Sai số tăng từ 8,1 lên 8,7–10. Phương án kết hợp đạt 7,9 nhưng chậm hơn 1,6 lần. Đây là số liệu của dự án, chưa tái lập độc lập trong lần review này.

## 4. Đề xuất theo thứ tự ưu tiên

### P0 – Xử lý trường hợp cùng cảnh bị nhận diện sai

1. Thêm ca hồi quy grace_hopper + X1. Dùng mức 3,12 của v1.10.1 làm mốc đối chiếu.
2. Thử trộn đầu ra của hai đường cong bằng trọng số chuyển tiếp mềm quanh ngưỡng 0,9. Có thể bắt đầu với `smoothstep(0.65, 0.95, w)`. Đây là khoảng thử nghiệm.
3. So sánh thêm cạnh, gradient sáng đã chuẩn hóa và tương quan sau căn chỉnh. Thử tận dụng hàm căn chỉnh của Clone để xác nhận cùng cảnh khi màu thay đổi mạnh.
4. So từng phương án riêng. Theo dõi MAE, ca tệ nhất, số ca tốt lên và số ca kém đi. Kiểm tra cả hai phía của ngưỡng 0,9.

### P0 – Đo độ phủ màu của LUT

Tích lũy trọng số mẫu tại các nút LUT khi học. Đánh giá riêng sai số ở vùng có nhiều, ít và chưa có dữ liệu. Khi ảnh đích có nhiều màu thiếu mẫu, gợi ý người dùng bổ sung cặp ảnh chứa đúng nhóm màu đó. Chỉ hiển thị phần trăm độ phủ sau khi xác định cách tính và kiểm chứng tương quan với sai số thực.

### P1 – Làm mượt theo mật độ mẫu

Thử giảm mức làm mượt ở vùng nhiều mẫu và tăng ở vùng ít mẫu. Kiểm tra chuyển tiếp màu, dải chuyển sắc, độ lệch da, thời gian học và bộ nhớ. So với bộ giải hiện tại trên cùng tập cảnh giữ lại.

### P1 – Làm rõ mục đích ghép màu

Giữ chế độ Tự động và thử thêm hai lựa chọn. “Khớp màu chính xác” dành cho ảnh có nội dung tương ứng. “Lấy phong cách màu” dành cho cảnh khác nhau, ưu tiên bảo vệ ánh sáng và màu da của ảnh nguồn.

## 5. Điều kiện nghiệm thu đề xuất

- Đưa MAE cùng cảnh về mức 3,55 hoặc thấp hơn trên bộ cũ, kiểm tra riêng X1.
- Theo dõi đồng thời sai số khác cảnh, số ca lệch hơn ảnh gốc và số ca giữ nguyên. Tránh tối ưu bằng cách giảm đồng loạt hiệu ứng.
- Với Clone, dùng 7,35 làm mốc trên toàn ảnh mới. Tách tập theo cảnh và báo cả thời gian chạy.
- Mở rộng lên ít nhất 100 ca thực, gồm chân dung, phong cảnh, ngược sáng và thiếu sáng. Trên thiết bị, kiểm tra ảnh xuất khi bật và tắt AI, Độ trong và Làm nét.
