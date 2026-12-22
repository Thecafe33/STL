# STL v1.12.3 – Review Clone LUT, Ghép màu và máy ảnh Android

Chỉ chạy [v1.12.3](https://github.com/Thecafe33/STL/commit/dbdfac1e831ca315347c337711d22d75ee0957bc). Dùng [số liệu đã lưu](./review-clone-mau-v1.10.5.md) làm mốc tham khảo và [kế hoạch 9/10](./ke-hoach-clone-lut-9-diem.md) làm tiêu chí. Không chạy các bản trung gian.

**Kết luận.** Clone Nhanh đạt MAE 2,361 trên ảnh mới khi loại họ LUT đang đo khỏi dữ liệu tham chiếu. 13/14 ca dưới 5. Ghép màu giữ nguyên các chỉ số chính. Chưa đủ điều kiện công bố 9/10. Hai việc cần ưu tiên là kiểm tra vùng tối của máy ảnh và cảnh báo thiếu màu ở Gx7.

## 1. Clone Nhanh

MAE là sai số tuyệt đối trung bình mỗi kênh trên thang 0–255. Giá trị thấp hơn nghĩa là gần LUT đích hơn. A là sample-thumb, B là grace_hopper. Học từ một ảnh và áp lên ảnh còn lại.

| Phép đo | P3 loại họ LUT | P3 dùng đủ thư viện | sRGB trực tiếp loại họ LUT |
|---|---:|---:|---:|
| MAE ảnh mới | 2,3610 | 2,1597 | 3,0577 |
| MAE trên 20% điểm giữ lại | 0,2621 | 0,2619 | 0,2548 |
| Số ca dưới 5 | 13/14 | 13/14 | 13/14 |
| P95 theo hạng gần nhất, cũng là cực đại | 7,39 | 6,51 | 5,55 |
| Dải xám | 1,03 | 1,01 | 1,31 |
| Dải màu da tổng hợp | 0,44 | 0,44 | 0,44 |

[Bộ thử chuẩn](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/tools/clone-bench.mjs#L47-L61) loại họ LUT đang đo để giảm thiên lệch. [Ứng dụng](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/js/app.js#L783-L796) dùng đủ thư viện khi tải được. Cột thứ hai mô phỏng thiết lập này ở tầng JavaScript, có thể hưởng lợi từ các màu cùng họ. Dùng cột đầu để đánh giá khả năng áp dụng cho phong cách mới. Cả ba cột dùng cùng hai cảnh.

| LUT | P3 A → B | P3 B → A |
|---|---:|---:|
| S1 | 1,88 | 2,14 |
| S2 | 3,53 | 0,92 |
| S3 | 3,74 | 1,09 |
| X1 | 2,16 | 0,62 |
| Icam | 1,43 | 1,68 |
| Gx7 | 7,39 | 1,73 |
| OTTD_Matcha | 3,03 | 1,71 |

So với mốc P3 2,6872, MAE trung bình giảm 12,1%. Đối chiếu từng chiều với bảng đã lưu thấy 9 ca tốt hơn và 5 ca xấu hơn. Các ca tăng lỗi gồm S3 B → A, X1 A → B, Icam B → A và cả hai chiều OTTD_Matcha. Với mã sRGB trực tiếp, trung bình tăng từ 2,9561 lên 3,0577. Cần duy trì cả hai phép đo. Đây là đối chiếu lịch sử giữa các cấu hình, không quy kết thay đổi cho riêng commit mới nhất.

## 2. Gx7 và độ tin cậy của cảnh báo

Ở ca Gx7 A → B, vùng đã phủ có MAE 1,97, vùng chưa phủ chiếm 27,8% và có MAE 21,42. Sai số dự báo 3,83 thấp hơn [ngưỡng cảnh báo 4,5](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/js/lutfit.js#L493). [Giao diện](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/js/app.js#L644-L654) sẽ bỏ qua cảnh báo nếu dữ liệu rủi ro và LUT đều sẵn sàng. Với đủ thư viện, dự báo vẫn chỉ 3,71 trong khi sai số thật 6,51.

Trên 14 ca P3 chuẩn, cảnh báo nhẹ bỏ sót ca duy nhất có MAE trên 6 và báo nhầm 2/13 ca dưới 5. Chỉ dựa vào độ phủ thiếu trên 10% bắt được ca này nhưng báo nhầm 6/13. Nên hiệu chuẩn thêm theo nhóm màu thiếu tập trung và độ bất đồng dự đoán, theo dõi cả bỏ sót lẫn báo nhầm trên cảnh độc lập.

### Thêm cặp nào hữu ích nhất?

Đo riêng Gx7 A → B, luôn giữ B ngoài tập học. Mỗi ảnh bổ sung có cùng LUT đích.

| Cặp thêm | Bộ thử nhiều cặp | Mô phỏng cách app học |
|---|---:|---:|
| Không thêm | 7,24 | 6,51 |
| sky1 | 0,53 | 0,60 |
| sky2 | 0,33 | 0,37 |
| Cả hai ảnh trời | 0,29 | 0,34 |
| nosky1 | 2,37 | 2,60 |
| nosky2 | 2,56 | 3,38 |
| Cả hai ảnh ít trời | 2,52 | 2,79 |

[Nhánh nhiều cặp](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/tools/clone-bench.mjs#L62-L72) học toàn bộ điểm và loại họ LUT. Cột mô phỏng dùng đủ thư viện và giữ lại mỗi điểm thứ năm trong từng cặp như ứng dụng. Hai cột khác hai yếu tố, nên chỉ so tác dụng thêm ảnh trong từng cột. Một cặp trời xanh phù hợp hiệu quả hơn hai cặp ít trời ở ca này. Đề xuất hiển thị gợi ý “Thêm một cặp có trời xanh” khi đủ bằng chứng. Không dùng tên Gx7 để quyết định.

Bộ thử nhiều cặp chuẩn gồm 98 tổ hợp từ 14 ca và 7 cách bổ sung, vẫn chỉ có hai cảnh đích. MAE trung bình giảm từ 2,30 xuống 0,65 khi thêm cả hai ảnh trời, so với 1,31 khi thêm hai ảnh ít trời.

## 3. Ghép màu

| Chỉ số P3 | v1.12.3 |
|---|---:|
| Cùng cảnh, mẫu 360 px | 3,4879 |
| Cùng cảnh, mẫu 256 px | 3,6253 |
| X1 trên B, mẫu 360 / 256 px | 2,22 / 2,30 |
| Khác cảnh | 13,3902 |
| Tốt hơn / giữ nguyên / kém hơn ảnh gốc | 3 / 8 / 3 |
| Tám ca tổng hợp tương đồng vừa | 18,8884 |

Các số đo trùng mốc đã lưu ở độ chính xác hiển thị. Điểm hạn chế vẫn là 8/14 ca khác cảnh giữ nguyên. Khi thử chế độ lấy phong cách cần báo cả tỷ lệ giữ nguyên và tỷ lệ làm lệch hơn ảnh gốc.

## 4. Máy ảnh Android v1.12.3

Đánh giá qua mã nguồn và phép tính độc lập. Chưa chụp trên điện thoại, chưa xác nhận ảnh lưu giống khung xem.

- **P0 – Đường cong bằng 0 vẫn làm tối vùng gần đen.** [Shader](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L2057-L2059) nhân màu với max(L + a, 0) / max(L, 0.02). Khi a = 0 và 0 < L < 0,02, hệ số nhỏ hơn 1. Thử riêng công thức với xám 2/255 và 4/255 cho kết quả tương đương 0,78/255 và 3,14/255 trước đổi không gian màu. [Khung xem](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L2198) cũng truyền bảng 0. Đề xuất bảo đảm hệ số bằng 1 khi hiệu chỉnh bằng 0, rồi thử dải 0–16/255 trên khung xem và ảnh lưu, có và không có LUT. Chỉ kết luận mức ảnh hưởng thị giác sau khi đo GPU.
- **P1 – Khung xem phẳng có thể qua kiểm tra tương quan.** [matchTone](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L971-L985) kiểm tra phương sai ảnh chụp nhưng thiếu điều kiện tương ứng cho khung xem. Khi bb và ab bằng 0, phép so sánh nghiêm ngặt 0 < 0 trả về sai. Thử thêm ngưỡng tối thiểu cho cả hai phía. Kiểm tra tình huống che ống kính, đổi cảnh nhanh, khung xem đứng hình và cảnh ít tương phản.
- **P1 – Đo ảnh thật.** [Đường chụp một khung](https://github.com/Thecafe33/STL/blob/dbdfac1e831ca315347c337711d22d75ee0957bc/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L1144-L1157) qua GPU kể cả khi không chọn màu. Đo thời gian bấm đến lưu, nhiễu vùng tối, viền sáng quanh chữ và chênh lệch sáng giữa xem và lưu theo ISO. Kiểm tra riêng chế độ hãng, camera trước/sau, đổi ống kính và tốc độ màn trập hiển thị so với EXIF.

## 5. Quyết định theo kế hoạch 9/10

Đạt mốc nhỏ về MAE trung bình, tỷ lệ dưới 5, S2 và điểm giữ lại. Dải xám P3 chuẩn không ghi nhận đảo chiều trong phép thử. P95 P3 còn trên 6 và một số ca xấu hơn mốc lịch sử. Thiếu tập độc lập ít nhất 100 cảnh, mặt nạ da thật, đánh giá mù, thử lưu mở trên thiết bị và số đo hiệu năng có kiểm soát. Chưa thể xác nhận không suy giảm hoặc chấm 9/10.

### Tái lập

Dùng Node.js 24, Python, Pillow, Matplotlib và NumPy tại commit đã nêu. Cần bốn ảnh samples/poco liệt kê trong công cụ chuẩn bị để có đủ 98 tổ hợp.

```sh
python3 tools/clone_bench_prep.py p3 --p3
node tools/clone-bench.mjs p3 --json nhanh.json
node tools/clone-bench.mjs p3 --nhieu-cap --json nhieu.json
python3 tools/clone_bench_prep.py rgb
node tools/clone-bench.mjs rgb --json rgb.json
```

Phép mô phỏng bổ sung chạy trên bản sao tạm của bộ đo, bỏ bộ lọc họ LUT và chỉ giữ các điểm có chỉ số chia 5 dư khác 4 khi học nhiều cặp. Phép Ghép dùng matchLut với kích thước thật và lutAt 33³ trên cùng dữ liệu P3, mẫu tổng hợp theo [kế hoạch](./ke-hoach-clone-lut-9-diem.md). Chưa bao gồm toàn bộ xử lý AI, GPU hoặc nén JPEG.
