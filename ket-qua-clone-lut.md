# STL – Kết quả Clone LUT v1.10.4 – v1.10.5 (chế độ Nhanh)

Đối chiếu với [kế hoạch 9/10](./ke-hoach-clone-lut-9-diem.md). **Chưa đủ điều kiện công bố 9/10.** Bộ giải đã cải thiện rõ trên ảnh mới, nhưng còn ca xấu hơn đối chứng. Ba tiêu chí cần dữ liệu và người đánh giá mà máy phát triển không có.

## 0. Cập nhật v1.10.5 – tốc độ và ca Gx7

**Tốc độ.** Hệ phương trình (dữ liệu + Hessian + tiên nghiệm) được dựng sẵn thành ma trận thưa, mỗi hàng tối đa 33 phần tử. Phần Hessian chỉ phụ thuộc kích thước lưới nên được dựng một lần rồi dùng lại. Số vòng lặp giảm vì mỗi bước đã khởi đầu gần nghiệm: lưới 17 còn 100 vòng, các lượt bền vững 50 vòng, tinh chỉnh ở 33 còn 20 vòng. Kết quả gần như không đổi: TB 2,9564 → 2,9561 trên bộ hồi quy.

| Thời gian học mỗi cặp (máy phát triển) | 1.10.3 | 1.10.4 | 1.10.5 |
|---|---:|---:|---:|
| Bộ hồi quy 14 ca (kèm align) | ~0,37 s | ~0,75–1,0 s | **~0,29 s** |
| Bộ phát triển 80 ca | ~0,41 s | ~0,88 s | **~0,27 s** |

Bản 1.10.5 nhanh hơn cả 1.10.3, nên điều kiện chặn về hiệu năng trên máy phát triển đã được gỡ. Vẫn cần đo trên điện thoại.

**Ca Gx7 samp→grace (8,71 so với 5,43 ở bản cũ): đã chẩn đoán, không sửa được bằng bộ học.** Gx7 làm tối vùng xám (128 → 101) nhưng nâng sáng vùng xanh lam (80,120,170 → 94,127,172). Ảnh học samp không có điểm xanh lam nào: màu "xanh nhất" có trong đó là 159,172,178. Mọi bộ học chỉ có thể suy theo vùng xám đã thấy, ra 54,93,147. Các hướng đã thử đều làm hỏng nhiều ca khác:

| Thử | Gx7 samp→grace | TB 14 ca | Ca < 5 |
|---|---:|---:|---:|
| Hiện hành | 8,71 | 2,96 | 13/14 |
| Thu nhỏ phần ngoại suy theo khoảng cách tới dữ liệu (3 mức) | 5,66–7,24 | 3,09–4,19 | 7–12/14 |
| Ridge mạnh hơn cho mô hình toàn cục (0,03 / 0,1) | 7,83 / 7,44 | 3,23 / 3,50 | 12 / 11 |
| Đa thức không có số hạng chéo, hoặc bậc 3 theo kênh | 8,74 / 9,00 | 2,98 / 2,99 | 13/14 |
| Tiên nghiệm đồng nhất (deg 0) | 6,90 | 3,57 | 11/14 |

Thử thêm một chỉ số độ tin cậy từ dữ liệu học, như phần dư của mô hình toàn cục hay mức thay đổi của look, nhân với độ phủ. Trên 94 ca (bộ hồi quy và bộ phát triển), tương quan với sai số thực là 0,80–0,82, gần như bằng độ phủ đơn thuần (0,79). Chỉ số này không tách được Gx7 khỏi S2: hai ca cùng thiếu 29% màu với phần dư như nhau. Vì thế không thêm cảnh báo mới.

Cách xử lý được chọn là cho người dùng biết **thiếu màu gì**: cảnh báo độ phủ giờ kèm nhóm màu chiếm phần lớn vùng chưa học, ví dụ “Ảnh này có ~28% màu chưa có trong cặp học (chủ yếu xanh lam / trời) – thêm một cặp có màu này để chắc hơn”. Thêm đúng cặp đó thì ca này hết lỗi:

| Cặp học → áp lên grace (Gx7) | 1.10.3 | 1.10.5 |
|---|---:|---:|
| samp | 5,56 | 8,11 |
| samp + beach (có trời) | 4,92 | 4,23 |
| samp + city (có trời) | 2,59 | **0,99** |

Ngưỡng cảnh báo giữ nguyên: nhắc nhẹ từ 10%, nhắc mạnh từ 30% màu chưa phủ. Đo trên 92 ca:
- Ở mức nhẹ: bỏ sót 2/12 ca có MAE > 6, báo nhầm 23/78 ca có MAE < 5.
- Ở mức mạnh: bỏ sót 3/12, báo nhầm 1/78.

**Số liệu cuối 1.10.5:**
- Bộ hồi quy: TB 2,9561, trung vị 2,28, P95 8,71, 13/14 ca dưới 5, giữ lại 0,2680.
- Bộ phát triển: TB 3,31, trung vị 1,63, P95 13,63, max 26,77 (1.10.3: 26,89), 64/80 ca dưới 5.
- Nhiều cặp (TB / max): 1 cặp 6,89 / 37,60; 2 cặp 5,53 / 24,85; 3 cặp 5,63 / 26,70; 5 cặp 3,22 / 13,55.
- Cặp JPEG lệch khung, các chiều a→b / b→a / a→s / s→a: 5,70 / 5,31 / 3,28 / 11,97 (1.10.3: 5,92 / 5,21 / 8,76 / 12,44).
- Bộ cũ 25 ca: 5,95.

**Điều kiện chặn còn mở:**
- Gx7 samp→grace tệ hơn bản cũ khi chỉ có 1 cặp không chứa màu trời.
- Max ở chế độ 1 cặp cao hơn bản cũ (37,60 so với 26,87; ca J2 học từ ảnh có rất ít màu).
- Các tiêu chí 1 (phần tập độc lập), 3, 6, 9 chưa đánh giá.

Số liệu chi tiết của v1.10.4 bên dưới vẫn đúng cho thuật toán; chỉ phần tốc độ đã được thay bằng số trên.

## 1. Thay đổi (v1.10.4)

Chỉ thay bộ học LUT trong [lutfit.js](./js/lutfit.js). Định dạng LUT (PNG 33³), cách đọc, xem trước, xuất và LUT đã lưu đều giữ nguyên. Bộ giải 1.10.3 vẫn còn dưới tên `fitLutV1`, gọi bằng `fitLut(src, dst, { v1: true })` để đối chứng hoặc quay lại.

| Thành phần | 1.10.3 | 1.10.4 |
|---|---|---|
| Làm mượt | Laplace hai lần, biên phản xạ | Hessian đầy đủ, biên tự nhiên, ngoại suy tuyến tính |
| Vùng chưa có màu | Kéo về LUT đồng nhất (λ 0,02) | Kéo yếu (λ 0,002) về đa thức bậc 2 học từ chính cặp ảnh |
| Hội tụ | 80 vòng CG ở lưới 33, chưa hội tụ | Lưới 5 → 9 → 17 với PCG Jacobi đã hội tụ, sau đó tinh chỉnh ở 33 có kéo về nghiệm 17 |
| Mẫu | Đều nhau | Cân bằng `1/(n_ô+1)^0,75` trên ô 17³, thêm 2 lượt trọng số bền vững Cauchy |

**Phát hiện chính:** bộ giải cũ dừng ở 80 vòng khi còn xa nghiệm. Vùng màu chưa có dữ liệu vì vậy gần như nằm yên ở LUT đồng nhất. Riêng việc chạy đến hội tụ đã đưa sai số ảnh mới từ 8,90 xuống khoảng 4,5. Phần còn lại đến từ năng lượng Hessian, tiên nghiệm đa thức và cân bằng mẫu.

## 2. Bộ hồi quy nhỏ (tools/clone-bench.mjs)

Có thể chạy lại bằng hai lệnh: `python3 tools/clone_bench_prep.py <dir>`, rồi `node tools/clone-bench.mjs <dir> [--v1]`. Bộ gồm 7 LUT, hai chiều grace_hopper ↔ sample-thumb, 14 ca. Học ở ảnh cao 640, đo ở ảnh cao 360. Ảnh sRGB được dùng thẳng, không chuyển ICC.

| Chỉ số | 1.10.3 (chạy lại) | 1.10.4 |
|---|---:|---:|
| MAE ảnh mới, TB | 8,9022 | **2,9564** |
| Trung vị / P95 / max | 6,81 / 17,97 / 17,97 | 2,26 / 8,75 / 8,75 |
| Ca có MAE < 5 | 4/14 | 13/14 |
| S2 grace→samp (ca khó) | 17,97 | **2,00** |
| X1 grace→samp | 2,38 | 1,53 |
| Điểm giữ lại cùng cảnh | 0,4333 | 0,2683 |
| MAE dải xám / da / trời / lá | 4,32 / 2,20 / 8,57 / 8,38 | 1,71 / 0,51 / 5,22 / 4,62 |
| Độ sâu đảo chiều cộng dồn (mức 8 bit): xám / da / trời / lá | 1 / 13 / 14 / 14 | 1 / 10 / 13 / 13 |
| Thời gian học mỗi cặp (máy phát triển) | ~0,37 s | ~0,75–1,0 s |

Mốc chạy lại ở đây (8,90 và 17,97) cao hơn mốc của người review (7,35 và 14,37). Có thể do khác bước đưa ảnh về P3 hoặc cách resize. Hai phiên bản luôn được so trên cùng môi trường.

**Ca xấu hơn 1.10.3, liệt kê đủ:**
- Gx7 samp→grace: 5,43 → **8,75**. Mức giữ nguyên là 8,26, nên kết quả còn tệ hơn không áp LUT. Gx7 có vùng trời đổi màu gắt, không đơn điệu, và cặp học không có màu đó. Không cấu hình nào thử được kéo ca này về dưới 5,43 mà không làm hỏng các ca khác: deg 0 cho 6,90 nhưng TB lên 3,57; lamPrior 0,01 cho 7,77 nhưng TB lên 3,27.
- X1 grace→samp, MAE dải lá: 3,86 → 5,46.
- OTTD_Matcha grace→samp, MAE dải lá: 8,22 → 10,58.
- Gx7 grace→samp, đảo chiều dải xám: 0 → 1 mức (1/255).

## 3. Bộ phát triển (không độc lập, chỉ dùng chọn tham số)

Bộ gồm 10 LUT (thêm J2, O1, P4-1) và 8 cảnh, 80 ca, học ở cảnh i rồi thử ở cảnh i+3. Ảnh của người khác chỉ nằm trên máy phát triển và không đưa vào Git.

| Chỉ số | 1.10.3 | 1.10.4 |
|---|---:|---:|
| TB / trung vị | 5,42 / 4,39 | 3,35 / 1,64 |
| P95 / max | 17,49 / 26,89 | 13,74 / 27,09 |
| Ca < 5 | 48/80 | 64/80 |
| Giữ lại | 0,484 | 0,313 |

Đuôi phân bố đến từ cặp học beach. Ảnh này chỉ có trời và cát, nên 75% màu của cảnh đích chưa được phủ. Ở nhóm này, O1, P4-1, J2 và Gx7 tệ hơn 1.10.3 vì bản cũ tình cờ gần LUT đồng nhất. Bỏ nhóm beach thì TB còn 1,87, với 63/70 ca dưới 5. Ứng dụng đã cảnh báo “Ảnh này có ~X% màu chưa có trong cặp học”.

**Nhiều cặp** (học từ k cảnh, thử trên 3 cảnh không dùng để học, 10 LUT):

| Số cặp | 1.10.3 TB / max / <5 | 1.10.4 TB / max / <5 |
|---|---|---|
| 1 | 8,10 / 26,87 / 11/30 | 6,92 / **37,75** / 18/30 |
| 2 | 7,01 / 26,48 / 16/30 | 5,57 / 25,41 / 20/30 |
| 3 | 6,80 / 26,47 / 19/30 | 5,67 / 27,43 / 20/30 |
| 5 | 5,79 / 23,37 / 21/30 | 3,22 / 13,67 / 23/30 |

Cảnh thử sample-thumb rất bão hòa, nằm ngoài màu của mọi cảnh học. Ở 1 cặp, J2 ngoại suy vượt (37,75 so với 22,32 khi giữ nguyên).

**Cặp JPEG có lệch khung** (ảnh kiểm thử app, chỉnh gamma/tương phản và crop 6/4 px):

| | giữ lại a / b | a→b | b→a | a→s | s→a |
|---|---|---|---|---|---|
| 1.10.3 | 5,01 / 4,92 | 5,92 | 5,21 | 8,76 | 12,44 |
| 1.10.4 | 4,88 / 4,79 | 5,67 | 5,30 | 3,04 | 11,99 |

Nếu không có trọng số bền vững, a→b là 6,51, tệ hơn bản cũ. Đó là lý do giữ 2 lượt Cauchy.

Bộ cũ 25 ca (pair2): 8,03 → 5,94.

## 4. Chấm theo chín hàng của kế hoạch (chế độ Nhanh)

| # | Tiêu chí | Trạng thái |
|---|---|---|
| 1 | MAE ≤ 3,50 trên bộ hồi quy **và** tập độc lập | Bộ hồi quy đạt (2,96). Chưa có tập nghiệm thu độc lập, nên **chưa đánh giá** |
| 2 | ≥ 85% ảnh < 5 trên từng bộ | Bộ hồi quy 93% đạt. Bộ phát triển 80% **chưa đạt** |
| 3 | P95 ≤ 6 trên tập độc lập | **Chưa đánh giá**. Tham khảo: P95 bộ hồi quy 8,75, **chưa đạt** |
| 4 | S2 grace→samp ≤ 6 | **Đạt** (2,00) |
| 5 | Giữ lại ≤ 0,50 và không cao hơn mốc | **Đạt** (0,268 so với 0,433; JPEG 4,88 so với 5,01) |
| 6 | Vùng da trên mặt nạ đã duyệt | **Chưa đánh giá**, vì chưa có mặt nạ da. Tham khảo: dải màu da 2,20 → 0,51 |
| 7 | Xám ≤ 3,50, không thêm đảo chiều | MAE xám 1,71 đạt. Một ca thêm đảo chiều 1/255 (Gx7). Theo đúng chữ kế hoạch, **chưa đạt** |
| 8 | Sau lưu, đọc lại, xuất | Định dạng LUT không đổi. Kiểm thử trình duyệt không giao diện: lưu → mở lại lệch 0,0. Chưa thử trên thiết bị |
| 9 | Đánh giá thị giác mù | **Chưa đánh giá** |

**Điều kiện chặn còn mở:**
- Gx7 samp→grace tệ hơn.
- Max tăng ở bộ phát triển (26,89 → 27,09) và ở 1 cặp (26,87 → 37,75).
- Thời gian học chậm khoảng 2–2,5 lần. Trên điện thoại, ước tính 2–4 giây mỗi cặp. Kiểm tra chéo nhiều cặp nhân lên theo số cặp.

Kết luận: đủ để thử nội bộ như bản cải thiện độ chính xác, chưa đủ để ghi “Clone 9/10”.
