# STL v1.14.1 – Kiểm tra Clone LUT và Ghép màu

Chỉ chạy [v1.14.1](https://github.com/Thecafe33/STL/commit/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5). Mốc đối chiếu lấy từ [review v1.14.0](./review-stl-v1.14.0.md).

**Kết luận.** Các chỉ số màu chính giữ nguyên. Ba trong bốn nhóm vấn đề đã được xử lý trong phạm vi kiểm thử. Nhận diện ảnh trùng đã tốt hơn khi nén lại nhưng còn bỏ sót khi thu nhỏ. Đã thử một cách sửa độc lập, chưa thay đổi mã ứng dụng.

## 1. Kiểm tra lại các vấn đề trước

| Hạng mục | Kết quả v1.14.1 |
|---|---|
| Chỉ thay LUT sau xác nhận | [Luồng cập nhật](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/app.js#L908-L922) thử đọc PNG nếu thiếu LUT cũ, chỉ nhận giá trị true và kiểm tra lại ảnh cùng mã màu sau khi tạo PNG. Giả lập Dùng màu mới trả true, Giữ màu cũ trả false, Quay lại và bấm ngoài trả null, thiếu pixel trả na. |
| Lọc trùng và số mẫu | Nhận đúng cả 6 bản sao nguyên dữ liệu và 18 bản nén lại. Không nhận nhầm 30 chiều ảnh khác nhau trong bộ sáu ảnh. Còn lỗi khi so ảnh khác kích thước, xem mục 3. |
| Điểm bổ sung | [Thẻ ảnh](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/app.js#L823-L839) đã bỏ phần trăm gây hiểu nhầm, dùng nhãn Nên dùng, Dùng được, Bù ít màu và các nhãn đặc biệt. |
| Bộ nhớ đệm ảnh đích | [curLutPx](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/app.js#L634-L642) có khóa theo thông số chỉnh và không gian màu đầu vào. Trong kiểm thử giả lập đổi exposure từ 0 lên 50 trên cùng đối tượng ảnh, dữ liệu đã được tính lại. |

[beforeGrid](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/lutfit.js#L456-L479) và bước học cùng dùng PAIR_MIN = 500. Ảnh phẳng 16 × 16 có 196 điểm và 24 × 24 có 484 điểm đều bị loại, 25 × 25 có 529 điểm được nhận. Kiểm tra số điểm vẫn cần duy trì sau căn chỉnh.

## 2. Benchmark màu

MAE là trung bình sai số tuyệt đối ba kênh trên thang 0–255, thấp hơn là gần LUT đích hơn.

| Phép đo | Kết quả |
|---|---:|
| Clone Nhanh P3, 14 ca | 2,3610 |
| Clone Nhanh sRGB trực tiếp | 3,0577 |
| Điểm P3 giữ lại cùng ảnh | 0,2621 |
| Số ca P3 dưới 5 | 13/14 |
| P95 P3 | 7,39 |
| Ghép cùng cảnh 360 / 256 px | 3,4879 / 3,6253 |
| Ghép khác cảnh | 13,3902 |
| Ghép khác cảnh tốt hơn / giữ nguyên / kém hơn | 3 / 8 / 3 |
| Tám mẫu tổng hợp tương đồng vừa | 18,8884 |

### Chọn ảnh bổ sung trên tập không trùng

| Chỉ số | Một cặp | Làm theo gợi ý ở ngưỡng 0,02 |
|---|---:|---:|
| MAE | 2,8308 | 0,6291 |
| P95 theo hạng gần nhất | 8,91 | 2,01 |
| Lỗi lớn nhất | 27,03 | 3,51 |
| Dưới 5 | 175/210 | 210/210 |

182 ca cải thiện, 28 giữ nguyên, không ca nào kém đi. Kết quả trùng mốc trước. Đây là lợi ích khi bổ sung được đúng cặp, không phải mức tăng do nâng phiên bản. Gx7 sample-thumb → grace_hopper vẫn có MAE 7,39 khi học một cặp, dự báo 3,83 nên chưa cảnh báo. Khi chọn sky2 và có ảnh Sau phù hợp, MAE còn 0,37.

## 3. P1 – Ảnh đích có thể được xếp “Nên dùng”

[imageSig](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/lutfit.js#L458-L475) chia ảnh thành 16 × 16 ô, lấy mẫu theo bước nguyên. [rankCandidates](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/app.js#L800-L833) gắn nhãn ảnh đang chỉnh nếu so sánh trả về same. Mức near với ảnh đích không bị loại khỏi nhóm gợi ý chính.

Thử cùng một ảnh ở cạnh dài 640 và 360 px bằng Lanczos. Khoảng cách chữ ký của sky2 là 2,791 và nosky2 là 2,529, vượt ngưỡng same dưới 2. Cả hai chỉ được nhận là near. Trong mô phỏng gọi hàm xếp hạng với sáu ảnh, gồm cả ảnh đã học và ảnh đích, **9/30 hướng đặt chính ảnh đích ở đầu với nhãn Nên dùng**. Cả 30 hướng đều loại được bản sao ảnh đã học cùng cỡ.

### Cách sửa đã thử trên bản sao tạm

Tính trung bình theo diện tích pixel nằm trong từng ô thay cho gán toàn bộ pixel theo tọa độ góc. Giữ nguyên ngưỡng nhận diện, chỉ thay hàm tạo chữ ký ở cả hai phía so sánh.

```js
function area({px,w,h}){
  const s = new Float32Array(16*16*3);
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const l=x*16/w, r=(x+1)*16/w, t=y*16/h, b=(y+1)*16/h;
    for (let j=Math.floor(t); j<b; j++) {
      for (let i=Math.floor(l); i<r; i++) {
        const weight=(Math.min(r,i+1)-Math.max(l,i)) *
                     (Math.min(b,j+1)-Math.max(t,j));
        for (let c=0; c<3; c++)
          s[3*(16*j+i)+c] += weight * px[4*(w*y+x)+c];
      }
    }
  }
  return {s,r:w/h};
}
```

| Kiểm tra | Bản hiện hành | Hàm thử |
|---|---:|---:|
| Nhận đúng cùng ảnh 640 và 360 px | 4/6 | 6/6 |
| Nhận nhầm ảnh khác là cùng ảnh giữa hai cỡ | 0/30 | 0/30 |
| Chính ảnh đích bị gợi ý đầu tiên | 9/30 | 0/30 |

Khoảng cách cao nhất trong sáu ảnh cùng nội dung giảm từ 2,791 xuống 0,111. Mã thử cố định lưới 16 và duyệt toàn bộ pixel. Trước khi tích hợp cần giữ tham số kích thước lưới của API gốc, đo thời gian trên điện thoại với 24 tệp, thử ảnh liên tiếp, cảnh ít chi tiết và các bản crop. Chưa nên nới ngưỡng same chỉ dựa trên sáu ảnh.

## 4. P1 – Hủy chọn ảnh mới có thể mất khả năng thêm cặp

[StartPair](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/app.js#L755-L763) đặt pairAcc về null trước khi mở hộp chọn tệp cho một phiên Clone mới. [Bảng Clone](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/js/app.js#L949-L955) dựa vào canAddPair để hiển thị nút thêm cặp. Đã mô phỏng trạng thái có màu tạm, gọi startPair rồi không trả tệp. canAddPair chuyển từ true sang false dù mã màu tạm vẫn còn. Điều này không chứng minh LUT đã lưu bị mất.

Đề xuất tách phiên đang tạo khỏi phiên đã học. Chỉ thay pairAcc khi tạo thành công màu tạm mới. Phải dùng cờ phân biệt tạo mới và thêm cặp để tránh trộn nhầm các tập ảnh. Kiểm tra hủy ở bước Trước, hủy ở bước Sau, lỗi giải mã, sai khung, sau đó mở lại Thêm cặp và xác nhận số cặp cũ còn nguyên.

## 5. Phạm vi và cách tái lập

- Dùng dữ liệu cố định của đợt trước, bảy LUT và sáu ảnh. Chạy [clone-bench.mjs](https://github.com/Thecafe33/STL/blob/c3a132c252f9b1fb63b14f32b4c6ca1e1b9684d5/tools/clone-bench.mjs) với dữ liệu Display P3 và mã sRGB trực tiếp. Loại họ LUT đang đo khỏi thư viện, giữ riêng 20% điểm từng cặp.
- Bộ 210 tổ hợp dùng 6 ảnh học × 5 đích × 7 LUT. Xếp bốn ứng viên còn lại bằng beforeGrid và coverGain, chỉ thêm nếu đạt GAIN_MIN. Loại trước nguồn và đích. Phép thử giao diện xếp hạng ở mục 3 cố tình đưa hai ảnh này trở lại để kiểm tra bộ lọc.
- Kiểm tra nén lại bằng JPEG chất lượng 50, 75, 90 trên dữ liệu RGB 8 bit cùng cỡ. Kiểm tra ảnh đổi cỡ theo cạnh dài 640/360 và đối chiếu thêm cách thu theo chiều cao của benchmark. Kiểm tra luồng nút và bộ nhớ đệm bằng hàm JavaScript thực với DOM, thao tác chọn tệp và bộ vẽ giả lập.
- Chưa thử trực tiếp APK, GPU, lưu mở ngoại tuyến, thiết bị thiếu bộ nhớ, pin hoặc đánh giá mù. Sáu ảnh không đủ để xác nhận [mục tiêu 9/10](./ke-hoach-clone-lut-9-diem.md). Không dùng thời gian các lượt chạy song song để kết luận hiệu năng.
