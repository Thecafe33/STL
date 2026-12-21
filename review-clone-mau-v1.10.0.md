# STL v1.10.0 – Review Clone màu và Ghép màu

Đối chiếu [đề xuất ban đầu](./de-xuat-toi-uu-clone-mau.md) với [mã nguồn v1.10.0](https://github.com/Thecafe33/STL/commit/efd825cbb8c32e7cc25abd7311390a41e2a5ea56).

**Sai số Ghép màu khác cảnh giảm 62,6% trên bộ thử nhỏ.** Tuy vậy, trong 7/14 trường hợp khác cảnh, ảnh sau ghép vẫn lệch màu đích nhiều hơn ảnh gốc. Với Clone màu, độ khớp cao trên cặp ảnh học chưa đảm bảo kết quả tốt trên cảnh mới.

## 1. Tiến độ theo đề xuất

| Hạng mục | Trạng thái | Kết quả rà soát |
|---|---|---|
| Display P3 và giới hạn gamut | Đã triển khai | Sửa ma trận chuyển màu và nén mềm màu vượt gamut |
| Nhận diện ảnh trùng | Đã triển khai | Sai số bằng 0 trong hai ca thử ảnh trùng |
| Phân biệt cùng cảnh và khác cảnh | Một phần | Vẫn chỉnh màu khi trọng số tương đồng bằng 0 |
| Lượt bù thứ hai | Đã triển khai | Chỉ dùng khi w ≥ 0,9 và khoảng cách phân bố giảm hơn 15% |
| Lưu dữ liệu mẫu | Đã triển khai | Lưu giá trị màu bằng PNG riêng với ảnh xem trước JPEG |
| Ghép theo vùng AI | Một phần | Có da, tóc, quần áo và nền khi có AI lúc tạo mẫu |
| Chỉ lấy màu | Một phần | Có thể thiếu thông tin chi tiết khi tắt chế độ sau khi lưu |
| Clone từ một hoặc nhiều cặp trước/sau | Đã triển khai | Có căn chỉnh và kiểm tra độ khớp |
| Kiểm tra trên cảnh độc lập | Một phần | 20% điểm kiểm tra vẫn lấy từ ảnh học |
| Công cụ Python | Chưa thay đổi | pair_look.py, ot_look.py, colorlib.py, lookengine.py, analyze.py và compare.py giữ nguyên so với bản đối chiếu |

## 2. Ghép màu từ một ảnh mẫu

Thử hai ảnh (sample-thumb của STL và grace_hopper của Matplotlib) với S1, S2, S3, X1, Icam, Gx7 và OTTD_Matcha. Với mỗi LUT, tạo màu đích bằng cách áp LUT trực tiếp lên ảnh nguồn. Ghép từ ảnh mẫu đã áp cùng LUT, lần lượt dùng cùng cảnh và cảnh còn lại. Đo MAE trên ba kênh P3 mã hóa, thang 0–255. Giá trị thấp hơn cho biết kết quả gần màu đích hơn.

| Phép đo ở 360 px | v1.9.10 | v1.10.0 | Mức giảm |
|---|---:|---:|---:|
| Cùng cảnh | 3,67 | 3,55 | 3,3% |
| Khác cảnh | 37,32 | 13,95 | 62,6% |
| Giữ nguyên ảnh nguồn so với màu đích | 13,57 | 13,57 | — |
| Ảnh trùng, không chỉnh màu | — | 0,00 | — |

Khi giảm ảnh tham chiếu xuống 256 px để gần cấu hình ứng dụng hơn, sai số trung bình là 3,71 cùng cảnh và 14,10 khác cảnh. Các phép thử chạy JavaScript với LUT, chưa bao gồm toàn bộ quá trình render GPU, AI, tăng chi tiết, nén JPEG hay xuất ảnh trên điện thoại. MAE đo độ khớp với LUT đã biết, chưa đánh giá cảm nhận thẩm mỹ.

### P0 – Giảm tác động khi hai cảnh quá khác nhau

Trong [matchLut](https://github.com/Thecafe33/STL/blob/efd825cbb8c32e7cc25abd7311390a41e2a5ea56/js/colormatch.js#L377-L401), ngay cả khi w = 0, hệ số chỉnh hai đầu sáng tối vẫn là 0,50, ám màu 0,35, độ phân bố 0,25, hue 0,35 và chroma 0,25. Khi dùng hai cảnh khác nhau chưa chỉnh màu, sai số theo hai chiều là 18,03 và 9,47. Đây là trường hợp cần kiểm tra để tránh lấy màu của vật thể hoặc môi trường làm phong cách ảnh.

- Cho phép giảm dần tác động về gần 0 khi thiếu bằng chứng về phong cách màu.
- Tách ánh sáng môi trường khỏi màu bộ lọc, bảo vệ cân bằng trắng và màu da.
- Cảnh báo khi độ tương đồng thấp. Theo dõi số ca lệch hơn ảnh gốc bên cạnh MAE trung bình.

## 3. Clone LUT từ cặp trước/sau

Dùng [lutfit.js](https://github.com/Thecafe33/STL/blob/efd825cbb8c32e7cc25abd7311390a41e2a5ea56/js/lutfit.js) để căn chỉnh và lấy mẫu ở 640 px. Học trên 80% điểm của một cặp, kiểm tra 20% còn lại rồi áp LUT lên ảnh khác ở 360 px.

| LUT và cặp học | MAE trên điểm giữ lại | MAE trên ảnh khác |
|---|---:|---:|
| S1 – cặp 1 | 0,55 | 5,73 |
| S1 – cặp 2 | 0,49 | 9,37 |
| X1 – cặp 1 | 0,31 | 6,58 |
| X1 – cặp 2 | 0,33 | 1,66 |

### P0 – Đánh giá khả năng áp dụng sang ảnh mới

Sai số trên ảnh mới tăng ở cả bốn ca. Thiếu dữ liệu tại một số vùng màu là giả thuyết cần kiểm chứng bằng phép đo độ phủ.

- Khi có nhiều cảnh, lần lượt giữ lại trọn một cảnh để kiểm tra và học từ các cảnh còn lại.
- Đo độ phủ màu và giảm tác động ở vùng ít mẫu. So sánh kết quả trước và sau trên cùng tập kiểm tra.
- Hiển thị riêng độ khớp ảnh học và kết quả kiểm tra cảnh mới. Nếu chỉ có một cặp, ghi rõ chưa kiểm tra trên cảnh khác.

## 4. Các việc tiếp theo

### P1 – Khôi phục chi tiết sau khi tắt Chỉ lấy màu

Theo [createMatch](https://github.com/Thecafe33/STL/blob/efd825cbb8c32e7cc25abd7311390a41e2a5ea56/js/app.js#L643-L660), khi bật Chỉ lấy màu lúc tạo mẫu, ứng dụng bỏ qua việc tính `tgt.want`. Sau khi lưu, [setColorOnly](https://github.com/Thecafe33/STL/blob/efd825cbb8c32e7cc25abd7311390a41e2a5ea56/js/app.js#L452-L458) đổi cờ và xóa bộ nhớ đệm nhưng không tạo dữ liệu này. [matchTo](https://github.com/Thecafe33/STL/blob/efd825cbb8c32e7cc25abd7311390a41e2a5ea56/js/app.js#L552-L559) cần dữ liệu đó để tính Độ trong và Làm nét.

Đề xuất lưu thông số chi tiết ngay khi tạo mẫu và chỉ dùng công tắc để quyết định có áp dụng hay không. Kiểm tra bằng cách bật Chỉ lấy màu, tạo và lưu mẫu, tắt chế độ rồi mở lại ứng dụng. So sánh với mẫu tạo từ đầu khi công tắc tắt. Đây là phát hiện qua đọc mã, chưa xác nhận trên thiết bị.

### P1 – Tăng độ chính xác theo vùng

Ưu tiên bảo vệ da, tách trời và cây khỏi nền. Sau đó kiểm tra mặt nước, quần áo trắng và vùng tối để hạn chế ám màu, mất chi tiết. Chỉ ghép theo vùng khi cả hai ảnh có đủ mẫu tương ứng.

### P2 – Kiểm thử hồi quy

Đồng bộ công cụ Python theo đề xuất ban đầu. Đối chiếu Python, JavaScript và GPU trên cùng dữ liệu, kiểm tra cả LUT sau khi lưu và đọc lại. Mở rộng bộ ảnh sang chân dung, phong cảnh, ngược sáng và thiếu sáng trước khi kết luận cho toàn bộ ứng dụng.
