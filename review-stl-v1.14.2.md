# STL v1.14.2 – Kiểm tra lại hai lỗi Clone LUT

Chạy [v1.14.2](https://github.com/Thecafe33/STL/commit/1300d628b9252266d241c075a3795f771cf8e176) và so với [kết quả đã lưu của v1.14.1](./review-stl-v1.14.1.md).

**Cả hai lỗi đã được xử lý trong các tình huống từng tái hiện.** Ảnh đích không còn bị gợi ý nhầm khi đổi cỡ trong 30 hướng thử. Hủy chọn ảnh Trước hoặc Sau vẫn giữ được cặp đang học. Các phép đo màu không đổi. Có một trường hợp khác cần xử lý khi xảy ra ngoại lệ sau bước học thành công.

## 1. Nhận diện ảnh trùng khi thay đổi kích thước — đạt

[imageSig](https://github.com/Thecafe33/STL/blob/1300d628b9252266d241c075a3795f771cf8e176/js/lutfit.js#L458-L482) chia đóng góp của pixel theo phần diện tích giao với từng ô 16 × 16. Ngưỡng phân loại được giữ nguyên. [Xếp hạng ảnh](https://github.com/Thecafe33/STL/blob/1300d628b9252266d241c075a3795f771cf8e176/js/app.js#L799-L842) vẫn cho chọn ảnh đích thủ công nhưng không gắn nhãn Nên dùng.

| Kiểm tra | v1.14.1 | v1.14.2 |
|---|---:|---:|
| Nhận cùng ảnh ở cạnh dài tối đa 640 và 360 px | 4/6 | 6/6 |
| Khoảng cách chữ ký lớn nhất, cùng ảnh | 2,791 | 0,111 |
| Nhận nhầm ảnh khác giữa hai cỡ | 0/30 | 0/30 |
| Gợi ý chính ảnh đích ở vị trí đầu | 9/30 | 0/30 |
| Nhận đúng bản nén lại, JPEG 50/75/90 | 18/18 | 18/18 |

Đã gọi hàm rankCandidates với phần hiển thị và chọn tệp giả lập. Mỗi lượt đưa cả sáu ảnh vào danh sách, gồm cả ảnh đã học và ảnh đích. Cả 30 lượt loại đúng bản sao ảnh đã học. Thử thêm sáu mức cạnh dài 128, 240, 320, 360, 480 và 512 px trên sáu ảnh. Nhận đúng 36/36 bản thu nhỏ, không nhận nhầm trong 180 phép so khác ảnh. Số lượt này dùng lại các cảnh, không đại diện cho mọi crop, góc xoay hoặc thiết bị.

## 2. Hủy tạo màu mới làm mất khả năng Thêm cặp — đạt

[startPair](https://github.com/Thecafe33/STL/blob/1300d628b9252266d241c075a3795f771cf8e176/js/app.js#L756-L763) dùng cờ pairNew để phân biệt tạo mới và thêm cặp. [onPairFile](https://github.com/Thecafe33/STL/blob/1300d628b9252266d241c075a3795f771cf8e176/js/app.js#L875-L889) tạo danh sách riêng cho phiên mới. Cặp hiện tại vẫn tồn tại trong khi chọn và học ảnh mới.

Kiểm tra 11 tình huống bằng các hàm JavaScript của phiên bản này. Khởi tạo một màu tạm có một cặp, kiểm tra mã màu, đối tượng cặp, số cặp và canAddPair sau từng lượt. Mô phỏng hủy bằng cách đóng luồng chọn mà không trả tệp.

| Tình huống | Kết quả |
|---|---|
| Hủy ở bước Trước hoặc Sau | 2/2 giữ nguyên cặp cũ |
| Lỗi đọc ảnh Trước hoặc Sau | 2/2 giữ nguyên cặp cũ |
| Sai khung, thiếu điểm hoặc bộ giải báo lỗi | 3/3 giữ nguyên cặp cũ |
| Từ chối LUT mới hoặc đổi ảnh khi tạo PNG | 2/2 không ghi đè cặp cũ |
| Chấp nhận thêm cặp | Cùng mã màu, tăng từ một lên hai cặp |
| Tạo màu mới thành công | Mã mới và đúng một cặp, không trộn dữ liệu cũ |

Kiểm tra riêng bảng so sánh cho thấy chỉ Dùng màu mới trả true. Giữ màu cũ trả false, Quay lại và chạm ngoài trả null. Thiếu dữ liệu xem trước trả na. Đổi thông số ảnh trên cùng đối tượng vẫn làm mới dữ liệu đầu vào.

## 3. Trường hợp còn rủi ro – lỗi khi cài LUT mới

Ở [nhánh tạo màu mới](https://github.com/Thecafe33/STL/blob/1300d628b9252266d241c075a3795f771cf8e176/js/app.js#L935-L947), dropTempMatch chạy trước khi dựng xong thẻ và đăng ký LUT mới. Trong thử nghiệm ép addMatchLook ném ngoại lệ sau khi học xong, cả tempMatch và pairAcc đều trở thành null, canAddPair trả false. Đây là lỗi được kích hoạt có chủ đích, chưa có bằng chứng về tần suất trên điện thoại hoặc ảnh hưởng tới LUT đã lưu.

**Đề xuất P1.** Tạo ảnh thu nhỏ và chuẩn bị tài nguyên mới trong trạng thái riêng. Kiểm tra lại ảnh đang mở sau các bước bất đồng bộ. Chỉ gỡ màu tạm cũ khi LUT mới và thẻ hiển thị đã sẵn sàng. Khi xảy ra lỗi, dọn phần mới tạo và khôi phục lựa chọn cũ. Bổ sung kiểm thử ép lỗi lúc đăng ký LUT và lúc dựng thẻ, rồi xác nhận vẫn mở được Thêm cặp.

## 4. Kiểm thử hồi quy màu

MAE là sai số tuyệt đối trung bình ba kênh trên thang 0–255, càng thấp càng tốt.

| Phép đo | v1.14.1 | v1.14.2 |
|---|---:|---:|
| Clone Nhanh P3, 14 ca | 2,3610 | 2,3610 |
| Clone Nhanh sRGB trực tiếp | 3,0577 | 3,0577 |
| P3 giữ lại cùng ảnh | 0,2621 | 0,2621 |
| Clone theo gợi ý, 210 tổ hợp | 0,6291 | 0,6291 |
| P95 theo gợi ý | 2,01 | 2,01 |
| Ghép cùng cảnh 360 / 256 px | 3,4879 / 3,6253 | 3,4879 / 3,6253 |
| Ghép khác cảnh | 13,3902 | 13,3902 |
| Ghép tương đồng vừa, 8 mẫu tổng hợp | 18,8884 | 18,8884 |

Kết quả từng ca của bộ 210 tổ hợp và bộ Ghép trùng tệp kết quả trước. So với một cặp trên cùng bộ mở rộng, 182 ca cải thiện, 28 giữ nguyên, 0 kém đi. Cả 210 có MAE dưới 5. Gx7 sample-thumb → grace_hopper vẫn đạt 7,39 khi dùng một cặp và 0,37 nếu thêm sky2. Dự báo một cặp 3,83 vẫn bỏ sót ca khó này.

## 5. Phạm vi xác minh

- Dùng lại dữ liệu cố định P3 và sRGB từ đợt trước, chạy [clone-bench.mjs](https://github.com/Thecafe33/STL/blob/1300d628b9252266d241c075a3795f771cf8e176/tools/clone-bench.mjs) với mã hiện tại. Giữ riêng 20% điểm và loại họ LUT đang đo khỏi thư viện tham chiếu.
- Với 6 ảnh × 5 đích khác nhau × 7 LUT, xếp bốn ứng viên còn lại bằng beforeGrid và coverGain. Thêm ứng viên đầu nếu điểm đạt 0,02 và giả định có ảnh Sau đúng màu. Bài kiểm tra ảnh trùng ở mục 1 chủ động đưa lại nguồn và đích để kiểm tra nhãn.
- Kiểm thử trạng thái dùng hàm thực với bộ chọn tệp, giao diện, bộ vẽ và một số bước tính toán giả lập. Đo màu bằng thuật toán JavaScript thực. Không chạy APK trên thiết bị thật, chưa xác nhận GPU, hiệu năng, pin hoặc độ ổn định khi thiếu bộ nhớ. Chưa đủ cơ sở công bố 9/10 theo [kế hoạch](./ke-hoach-clone-lut-9-diem.md).
