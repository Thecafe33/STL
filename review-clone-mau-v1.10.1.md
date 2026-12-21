# STL v1.10.1 – Review Clone màu và Ghép màu

So sánh [v1.10.1](https://github.com/Thecafe33/STL/commit/432bf315bcf16686ad9febc00e343392eb7b2fec) với [v1.10.0](https://github.com/Thecafe33/STL/commit/efd825cbb8c32e7cc25abd7311390a41e2a5ea56) theo [review trước](./review-clone-mau-v1.10.0.md).

**Ghép màu giảm số ca làm ảnh lệch hơn ảnh gốc từ 7 xuống 3 trên 14 ca khác cảnh.** Đổi lại, 8 ca giữ nguyên màu gốc. Clone màu đã có kiểm tra chéo, còn sai số LUT trên ảnh mới vẫn là 7,35/255.

## 1. Cách kiểm thử

Chạy lại JavaScript của cả hai phiên bản trên cùng hai ảnh sample-thumb của STL và grace_hopper của Matplotlib. Áp từng LUT trực tiếp lên ảnh nguồn để tạo màu đích. Với Ghép màu, lấy ảnh mẫu đã áp cùng LUT trên cùng cảnh hoặc cảnh còn lại ở 360 px. Với Clone màu, học từ cặp trước/sau ở tối đa 640 px rồi áp LUT lên cảnh còn lại ở 360 px.

Mỗi LUT có hai chiều thử. MAE là sai số tuyệt đối trung bình trên ba kênh Display P3 mã hóa, thang 0–255, càng thấp càng gần màu đích. Các trung bình được làm tròn sau khi tính. Bộ thử chỉ có hai ảnh nguồn và chưa bao gồm toàn bộ GPU, AI, làm nét hay xuất ảnh trên điện thoại. Kết quả đo độ khớp với LUT đích, chưa thể hiện đầy đủ cảm nhận thẩm mỹ.

## 2. Ghép màu

| Phép đo | v1.10.0 | v1.10.1 |
|---|---:|---:|
| MAE cùng cảnh | 3,55 | 3,55 |
| MAE khác cảnh | 13,95 | 13,39 |
| MAE nếu giữ ảnh nguồn | 13,57 | 13,57 |
| Ảnh trùng, không chỉnh màu | 0,00 | 0,00 |
| Khác cảnh, cả hai ảnh chưa chỉnh màu | 13,75 | 0,00 |
| Lệch hơn giữ ảnh gốc | 7/14 | 3/14 |
| Gần đích hơn giữ ảnh gốc | 7/14 | 3/14 |
| Giữ nguyên màu gốc | 0/14 | 8/14 |

Sai số khác cảnh giảm khoảng 4%. So trực tiếp hai phiên bản, 7 ca tốt hơn và 7 ca kém hơn. Trong 8 ca v1.10.1 giữ nguyên ảnh gốc, người dùng có thể không thấy hiệu ứng dù đã chọn mẫu.

### MAE khác cảnh theo LUT

| LUT | v1.10.0 | v1.10.1 | Kết quả |
|---|---:|---:|---|
| S1 | 12,52 | 15,61 | Kém hơn |
| S2 | 13,42 | 19,09 | Kém hơn |
| S3 | 12,52 | 17,78 | Kém hơn |
| X1 | 17,47 | 10,55 | Tốt hơn |
| Icam | 16,26 | 10,40 | Tốt hơn |
| Gx7 | 17,13 | 9,03 | Tốt hơn |
| OTTD_Matcha | 8,32 | 11,26 | Kém hơn |

## 3. Clone màu từ ảnh trước/sau

Học trên 80% điểm trong mỗi cặp và giữ lại 20% để đo độ khớp cùng ảnh. Thử 7 LUT theo hai chiều, tổng cộng 14 ca.

| Phép đo | v1.10.0 | v1.10.1 |
|---|---:|---:|
| MAE trên điểm giữ lại cùng ảnh | 0,46 | 0,46 |
| MAE trên toàn bộ ảnh mới | 7,35 | 7,35 |
| MAE trên điểm mẫu cảnh khác, 80 vòng | 7,91 | 7,91 |
| Kiểm tra chéo trong ứng dụng | Chưa có | Có |
| Cảnh báo lệch màu trên cảnh khác | Chưa có | Có |

Hai phiên bản có cùng mã [lutfit.js](https://github.com/Thecafe33/STL/blob/432bf315bcf16686ad9febc00e343392eb7b2fec/js/lutfit.js) và cùng sai số trong từng ca. [Ứng dụng](https://github.com/Thecafe33/STL/blob/432bf315bcf16686ad9febc00e343392eb7b2fec/js/app.js#L745-L765) hiện lần lượt giữ riêng một cặp để kiểm tra khi có từ hai cặp. Nếu có hơn sáu cặp, ứng dụng chỉ chọn sáu cặp mới nhất để lần lượt kiểm tra. Cần dùng các cảnh thực sự khác nhau để đánh giá khả năng áp dụng sang ảnh mới.

## 4. Tiến độ và vấn đề còn lại

- **Đã triển khai** giảm ép màu khi khác cảnh, cảnh báo mẫu ít tương đồng và kiểm tra chéo khi học nhiều cặp.
- **Đã sửa trong mã, cần thử trên thiết bị** chế độ Chỉ lấy màu luôn lưu thông số chi tiết mẫu mới và đo bù từ ảnh thu nhỏ cho mẫu cũ thiếu dữ liệu.
- **Chưa bổ sung trong bản này** đánh giá độ phủ màu, cải tiến bộ học LUT, bảo vệ da nâng cao và phân vùng riêng trời, cây, nước.

### P0 – Điều chỉnh từng thành phần khi ghép khác cảnh

[matchLut](https://github.com/Thecafe33/STL/blob/432bf315bcf16686ad9febc00e343392eb7b2fec/js/colormatch.js#L377-L405) dùng ngưỡng 0,20 và 0,45 để giảm đồng thời nhiều thành phần khi cảnh ít tương đồng. Nên thử giữ phơi sáng và cân bằng trắng gần ảnh gốc, cho chuyển nhẹ tương phản, học riêng tông vùng sáng và tối, điều chỉnh sắc độ và độ bão hòa theo nhóm màu có đủ mẫu. Bảo vệ da độc lập. Theo dõi đồng thời số ca tốt hơn, tệ hơn và giữ nguyên.

### P0 – Cải thiện vùng màu thiếu dữ liệu khi Clone

Thử học đường cong sáng tối, cân bằng màu và bão hòa tổng thể trước. Dùng LUT 3D để học sai lệch còn lại. Tính độ tin cậy theo vùng LUT và ưu tiên biến đổi tổng thể ở vùng ít mẫu. Kiểm chứng bằng ảnh có màu chưa xuất hiện trong cặp học, chẳng hạn học từ chân dung rồi thử trên phong cảnh.

### P1 – Đồng bộ cách tính điểm kiểm tra chéo

Trên cùng các điểm mẫu cảnh khác, 50 vòng lặp cho MAE 9,00 và 80 vòng cho 7,91. Cấu hình kiểm tra nhanh báo sai số cao hơn khoảng 13,8% trên bộ thử này. Nên dùng cùng số vòng với LUT chính hoặc ghi rõ điểm ước tính nhanh.

### P1 – Kiểm tra tác động của AI và chi tiết

[matchRegion](https://github.com/Thecafe33/STL/blob/432bf315bcf16686ad9febc00e343392eb7b2fec/js/app.js#L610-L620) có thể áp đường cong theo vùng dù LUT tổng thể gần như giữ nguyên. [matchTo](https://github.com/Thecafe33/STL/blob/432bf315bcf16686ad9febc00e343392eb7b2fec/js/app.js#L552-L563) cũng có thể thêm Độ trong và Làm nét. Cần so ảnh xuất khi bật và tắt từng tính năng để xác nhận thông báo gần như giữ nguyên có đúng với kết quả cuối.

## 5. Mục tiêu đề xuất cho v1.11.0

| Ưu tiên | Hạng mục | Mục tiêu đề xuất |
|---|---|---|
| P0 | Clone LUT | MAE toàn ảnh mới dưới 5, từ mức 7,35 |
| P0 | Độ phủ màu | Giảm sai số tại vùng ít dữ liệu học |
| P0 | Ghép khác cảnh | MAE dưới 11, theo dõi cả tỷ lệ giữ nguyên |
| P1 | Kiểm tra chéo | Chênh lệch giữa cấu hình nhanh và chính dưới 5% |
| P1 | Màu da và AI | Hạn chế nhiễm màu, kiểm tra ảnh xuất khi mẫu ít tương đồng |
| P2 | Kiểm thử hồi quy | Ít nhất 100 ca đa dạng về cảnh và ánh sáng |

## 6. Đánh giá tổng thể

Điểm chủ quan của người review trên thang 10, tách riêng với các phép đo MAE.

| Tiêu chí | v1.10.0 | v1.10.1 |
|---|---:|---:|
| Ghép cùng cảnh | 8,5 | 8,5 |
| Ghép khác cảnh | 6 | 6,5 |
| Hạn chế làm lệch ảnh gốc | 6 | 9 |
| Độ chính xác Clone LUT | 7 | 7 |
| Đánh giá chất lượng Clone | 5 | 8,5 |
| Trải nghiệm và cảnh báo | 7 | 8,5 |

Ưu tiên tiếp theo là cải thiện khả năng học màu cho cảnh mới và giữ được phong cách mẫu khi hai ảnh khác nội dung.
