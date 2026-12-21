# STL v1.10.5 – Review Clone LUT và Ghép màu

So sánh [v1.10.5](https://github.com/Thecafe33/STL/commit/ab0b7b8c89de417ed88cc64957fb7d6bf3e4879b) với [v1.10.3](https://github.com/Thecafe33/STL/commit/42e5c8a99b3b3c9930bf497913d22c66d84fff8f) theo [kế hoạch 9/10](./ke-hoach-clone-lut-9-diem.md). Phạm vi chính là Clone Nhanh từ một cặp trước/sau. Đây là kết quả chạy lại độc lập với [báo cáo của dự án](./ket-qua-clone-lut.md), trên cùng hai cảnh đã biết.

**Kết luận.** Clone cải thiện 13/14 ca. Trên bộ Display P3, MAE ảnh mới giảm 63,4%, từ 7,3464 xuống 2,6872. Ghép màu giữ nguyên kết quả từng ca đã thử. **Chưa đủ điều kiện công bố 9/10 hoặc xác nhận mọi chỉ số được bảo toàn.** Gx7 khi học từ sample-thumb rồi áp lên grace_hopper lệch hơn cả phiên bản cũ lẫn giữ nguyên ảnh nguồn. Nên tiếp tục thử nội bộ và giữ bộ giải cũ để đối chiếu.

## 1. Hai cách chuẩn bị ảnh, cùng kết luận

MAE là trung bình sai số tuyệt đối của ba kênh màu trên thang 0–255. Càng thấp càng gần ảnh đích. Mỗi bộ có 7 LUT × 2 chiều. Hai bộ dùng lại cùng ảnh nên không cộng thành 28 ca độc lập.

| Chỉ số | P3 v1.10.3 | P3 v1.10.5 | sRGB trực tiếp v1.10.3 | sRGB trực tiếp v1.10.5 |
|---|---:|---:|---:|---:|
| MAE toàn ảnh mới | 7,3464 | 2,6872 | 8,9022 | 2,9561 |
| Ca có MAE < 5 | 4/14 | 13/14 | 4/14 | 13/14 |
| P95 theo hạng gần nhất, cũng là cực đại với 14 ca | 14,37 | 9,98 | 17,97 | 8,71 |
| MAE 20% điểm giữ lại cùng ảnh | 0,4579 | 0,2876 | 0,4333 | 0,2680 |
| MAE dải xám | 3,97 | 1,41 | 4,32 | 1,66 |
| MAE dải màu da tổng hợp | 2,06 | 0,51 | 2,20 | 0,52 |
| MAE dải trời | 9,00 | 5,86 | 8,57 | 5,22 |
| MAE dải lá | 8,60 | 5,54 | 8,38 | 4,59 |

Bộ P3 duy trì cách đo của các review trước. [Công cụ chuẩn bị của repo](./tools/clone_bench_prep.py) dùng trực tiếp mã sRGB. Khi chạy cùng [bộ đo](./tools/clone-bench.mjs) và thay dữ liệu ảnh đầu vào, tái lập được cả mốc 7,3464 của review lẫn 8,9022 của dự án. Vì vậy cần ghi rõ cách chuyển màu trong từng báo cáo. Không lấy mốc từ bộ này để tính mức tăng của bộ kia.

## 2. Chi tiết 14 ca Clone trên Display P3

A là sample-thumb, B là grace_hopper. A → B nghĩa là học từ A và đo toàn ảnh B sau khi áp LUT vừa học.

| LUT | A → B cũ | A → B mới | B → A cũ | B → A mới |
|---|---:|---:|---:|---:|
| S1 | 5,742 | 3,852 | 9,487 | 2,395 |
| S2 | 9,194 | 4,145 | 14,372 | 0,948 |
| S3 | 9,100 | 3,902 | 12,298 | 0,931 |
| X1 | 6,581 | 1,572 | 1,684 | 0,648 |
| Icam | 4,009 | 2,174 | 7,561 | 1,190 |
| Gx7 | 6,827 | **9,978** | 2,634 | 1,864 |
| OTTD_Matcha | 3,946 | 2,527 | 9,416 | 1,494 |

### Gx7 là ca chặn phát hành theo kế hoạch

- Trên P3, giữ nguyên B đạt 9,86, bản cũ đạt 6,83 và bản mới đạt 9,98. Trên sRGB trực tiếp, ba số tương ứng là 8,26, 5,43 và 8,71. Sai số tăng theo cả hai cách đo.
- Với A → B trên P3, hàm đo độ phủ báo thiếu 27,9% tổng số điểm lấy mẫu. Nhóm xanh lam / trời chiếm 26,9% tổng số điểm. [Cảnh báo mới](./js/app.js#L641-L646) chỉ ra đúng nhóm cần bổ sung. Cùng chiều này, các LUT khác có độ phủ tương tự nhưng sai số thấp hơn nhiều. Không thể dùng riêng tỷ lệ thiếu màu để tự động đổi bộ giải.
- Độ sâu đảo chiều lớn nhất trên dải xám Gx7 A → B tăng từ 0 lên 1 mức trên 255 ở cả hai bộ. P3 còn có dải lá Gx7 tăng từ 1 lên 2 và dải trời OTTD_Matcha tăng từ 0 lên 1 cùng chiều. Đây là kết quả số học, chưa xác nhận mắt người thấy lỗi. Tổng lỗi dải xám bằng nhau có thể che khuất ca riêng bị xấu đi.

## 3. Ghép màu và hiệu năng

[Thuật toán Ghép màu](./js/colormatch.js) giống nhau từng byte ở hai phiên bản. Kết quả đo lại cũng trùng từng ca.

| MAE hoặc số ca | v1.10.3 | v1.10.5 |
|---|---:|---:|
| Cùng cảnh, mẫu 360 px | 3,4879 | 3,4879 |
| Cùng cảnh, mẫu 256 px | 3,6253 | 3,6253 |
| X1 trên B, 360 / 256 px | 2,22 / 2,30 | 2,22 / 2,30 |
| Khác cảnh | 13,3902 | 13,3902 |
| Tốt hơn / giữ nguyên / kém hơn ảnh gốc | 3 / 8 / 3 | 3 / 8 / 3 |
| Tám ca tổng hợp tương đồng vừa | 18,8884 | 18,8884 |

[Bộ giải](./js/lutfit.js#L204-L232) khởi tạo từ mô hình màu toàn cục, cân bằng mẫu, giải lần lượt trên lưới 5³, 9³, 17³, giảm trọng số ngoại lệ rồi tinh chỉnh ở 33³. Mã cũ còn truy cập được qua tùy chọn v1. So sánh này bao gồm thay đổi tích lũy từ v1.10.4, chưa tách riêng đóng góp từng thuật toán.

Trong lượt chạy P3 xen kẽ hai phiên bản và đảo thứ tự theo chiều học, thời gian trung bình gồm căn chỉnh, lấy mẫu, tách dữ liệu và học giảm từ 305 xuống 283 ms/cặp. Trung vị giảm từ 305 xuống 281 ms. Chỉ có 14 ca mỗi bản trên Node.js, chưa đo ổn định nhiệt, GPU, RAM đỉnh, pin, P95 trên điện thoại hay kiểm tra chéo nhiều cặp. Không dùng số này để kết luận đạt điều kiện hiệu năng.

## 4. Đối chiếu chín tiêu chí Clone Nhanh

| # | Điều kiện | Kết luận |
|---|---|---|
| 1 | MAE ≤ 3,50 trên cả hai tập | Đạt trên hồi quy. Còn thiếu tập nghiệm thu độc lập |
| 2 | ≥ 85% ca dưới 5 | Hồi quy đạt 92,9%. Chưa có tập độc lập |
| 3 | P95 ≤ 6 trên tập độc lập | Chưa kiểm chứng. P95 hồi quy là 9,98 trên P3 |
| 4 | S2 B → A ≤ 6 | Đạt, P3 0,948 và sRGB 2,019 |
| 5 | Điểm giữ lại ≤ 0,50 và không tăng | Đạt trên cả hai cách chuẩn bị |
| 6 | Da thật có mặt nạ duyệt | Chưa có dữ liệu. Dải màu da tổng hợp chỉ dùng tham khảo |
| 7 | Xám ≤ 3,50 và không thêm đảo chiều | Chưa đạt vì Gx7 |
| 8 | Lưu, mở, xuất trên thiết bị | Chưa xác nhận đầy đủ |
| 9 | Đánh giá thị giác mù | Chưa thực hiện |

Không quy đổi 13/14 ca tốt hơn thành điểm 9/10. Chưa chấm chế độ nhiều cặp hoặc Pro. Báo cáo dự án có số liệu tốc độ cập nhật ở phần đầu nhưng phần kết vẫn ghi chậm 2–2,5 lần. Nên ghi phiên bản tương ứng ở từng kết luận để tránh hiểu nhầm.

## 5. Việc nên làm tiếp theo

1. **P0 – Giữ Gx7 A → B làm phép thử bắt buộc.** Báo MAE riêng vùng xanh thiếu mẫu và vùng đã phủ. Thử dùng độ bất đồng giữa các mô hình ở vùng thiếu dữ liệu để cảnh báo. Không chọn bộ giải dựa trên tên LUT hoặc ảnh đích đã biết. Chỉ chấp nhận thay đổi khi Gx7 không vượt mốc cũ và 13 ca còn lại không giảm so với bản đối chứng.
2. **P0 – Thử thêm cặp có trời xanh ở chế độ nhiều cặp.** Giữ B hoàn toàn ngoài dữ liệu học. So với cặp bổ sung không có trời để đo tác dụng của độ phủ. Báo riêng kết quả một cặp và nhiều cặp. Không dùng kết quả nhiều cặp để thay điểm Nhanh.
3. **P0 – Khóa bộ thử.** Thêm lựa chọn P3 vào công cụ chuẩn bị, ghi phiên bản, ICC, kích thước và mã băm đầu vào. Xuất chênh lệch từng ca và từng dải, chặn khi có ca xấu hơn theo kế hoạch. Giữ cả sRGB trực tiếp để tái lập số cũ.
4. **P1 – Hoàn tất nghiệm thu.** Dùng ít nhất 100 cảnh độc lập, ít nhất 30 cảnh có mặt nạ da, thử mù, lưu mở LUT cũ và xuất trên thiết bị. Đo hiệu năng cùng điều kiện, kiểm tra AI và Chỉ lấy màu. Giữ đường quay lại bộ giải cũ đến khi đủ bằng chứng.

## 6. Cách tái lập

- Dùng hai commit ở đầu tài liệu, ảnh A của repo và B từ Matplotlib. Resize Lanczos về cao tối đa 640 px để học và 360 px để đo. Dùng cùng bảy LUT chuẩn 33³ cho cả hai bản. Tạo đích bằng nội suy tam tuyến tính, làm tròn 8 bit, giữ riêng các điểm có chỉ số chia 5 dư 4.
- Chạy lệnh dưới đây ở v1.10.5 để kiểm tra cách đo sRGB của dự án. Lần review này còn chạy trực tiếp module lutfit.js của commit v1.10.3 làm đối chứng.
  
```sh
python3 tools/clone_bench_prep.py /tmp/stl-review
node tools/clone-bench.mjs /tmp/stl-review --v1 --json /tmp/stl-old.json
node tools/clone-bench.mjs /tmp/stl-review --json /tmp/stl-new.json
```

- Để tái lập P3, tạo thư mục dữ liệu khác. Sau resize, giải mã sRGB về RGB tuyến tính, nhân vector cột với ma trận có ba hàng (0.82259287, 0.17753395, 0), (0.03319951, 0.9667835, 0), (0.01708535, 0.07239572, 0.91030148). Mã hóa lại theo đường truyền sRGB, làm tròn về 8 bit và giữ alpha 255. Chỉ thay bốn tệp ảnh RGBA, giữ nguyên LUT và kích thước. Chạy lại hai lệnh Node với thư mục mới.
- Ghép dùng matchLut với kích thước thật cho hai ảnh. Nhóm tổng hợp theo kế hoạch gồm 18.000 pixel đầu cùng cảnh và 54.000 pixel đầu cảnh còn lại, không gán kích thước giả. Giữ tám ca có trọng số từ 0,3 đến dưới 0,9. Toàn bộ số đo thuộc lớp JavaScript, chưa bao gồm chuỗi xử lý đầy đủ trên thiết bị.
