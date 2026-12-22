# STL – Kết quả Clone LUT v1.10.4 – v1.11.0

Đối chiếu với [kế hoạch 9/10](./ke-hoach-clone-lut-9-diem.md). **v1.11.0 chưa được công bố 9/10.** Học từ 1 cặp: đạt 5 tiêu chí, trượt sát nút tiêu chí 3 (P95 6,41, cần ≤ 6). Học từ 3 cặp trở lên: đạt cả tiêu chí 3. Tiêu chí 9 cần người chấm; trang chấm đã có sẵn.

Mỗi kết luận bên dưới ghi rõ phiên bản. Số của bản cũ hơn được giữ để đối chiếu, trừ khi có ghi “đã thay”.

## 00. Cập nhật v1.11.0 – tiên nghiệm từ thư viện màu và tập nghiệm thu độc lập

### Thay đổi

- **Đoán màu thiếu bằng thư viện màu.** Trước đây màu không có trong cặp học được đoán bằng đa thức bậc 2. Giờ bộ giải học cách 41 LUT của app và 15 phép chỉnh cơ bản thường biến đổi màu cùng nhau (trung bình và hiệp phương sai, lưới 9³, tệp `js/lutprior.js` 164 KB). Phần màu có trong cặp ảnh cho biết kiểu chỉnh, từ đó suy ra phần thiếu.
- **Trục xám không đảo chiều vì làm tròn.** Chỉ sửa chỗ tụt ≤ 3/255, giữ đảo chiều thật của bộ màu.
- **Cảnh báo theo sai số ước tính** (nhẹ > 4,5, mạnh > 6,5), thay cảnh báo bất đồng của 1.10.6. Đo lại trên 240 ca đa dạng hơn, cảnh báo bất đồng kém hơn số đã công bố ở 0.2: tại mức báo nhầm 10% nó bỏ sót 16/37 ca, độ phủ 13/37, ước tính mới 8/37.
- Thiếu tệp tiên nghiệm thì app tự dùng bộ giải 1.10.6. Màu đã lưu không đổi.

**Chống chấm bài đã biết đáp án:** LUT dùng để đo cũng nằm trong thư viện, nên mọi phép đo đều loại **cả họ** của LUT đang thử khỏi tiên nghiệm. Ngoài ra có 6 LUT ngoài, không thuộc thư viện (không kèm trong repo).

### Tập nghiệm thu độc lập

120 cảnh từ Open Images (CC BY 2.0), mỗi tác giả một ảnh: 50 ảnh có mặt người, 70 ảnh khác. Danh sách, tác giả và mã băm ở `tools/clone-accept-canh.json`; ảnh không kèm trong repo. Tham số được chỉnh trên 80 cảnh **khác** và khoá trước khi mở tập này. Mỗi cảnh đích dùng LUT học từ cảnh khác, bốc ngẫu nhiên theo seed.

| | Ca | 1.10.3 TB / P95 / < 5 | 1.10.6 TB / P95 / < 5 | **1.11.0** TB / P95 / < 5 |
|---|---:|---|---|---|
| 1 cặp | 600 | 5,21 / 13,64 / 61,7% | 2,15 / 6,70 / 90,0% | **2,03 / 6,41 / 92,0%** |
| 1 cặp, 7 LUT cố định | 324 | 4,96 / 12,36 / 62,3% | 2,68 / 9,48 / 85,5% | **2,42 / 7,89 / 88,9%** |
| 1 cặp, 6 LUT ngoài | 276 | 5,50 / 15,87 / 60,9% | 1,53 / 4,88 / 95,3% | 1,56 / 4,89 / 95,7% |
| 1 cặp, ca app không cảnh báo | 474 | 3,88 / 9,89 / 74,7% | 1,35 / 3,47 / 97,9% | **1,32 / 3,42 / 98,5%** |
| 1 cặp, vùng da (48 cảnh) | 240 | 4,99 / 14,52 / 65,4% | 1,62 / 5,24 / 93,8% | 1,60 / 5,49 / 94,6% |
| 3 cặp | 360 | 2,69 / 8,33 / 86,9% | 0,91 / 2,43 / 98,3% | **0,90 / 2,35 / 98,3%** |
| 5 cặp | 360 | 1,87 / 5,82 / 93,1% | 0,71 / 1,37 / 98,9% | **0,70 / 1,21 / 98,9%** |

Khoảng tin cậy 95% ở 1 cặp (lấy mẫu lại theo cảnh, 10.000 lượt): TB 1,82–2,26; so với 1.10.3 giảm 2,87–3,50; so với 1.10.6 giảm 0,04–0,21. Phần lớn mức tăng so với 1.10.3 đến từ bộ giải 1.10.4; tiên nghiệm mới thêm một bước nhỏ, chủ yếu ở các ca khó. Ở 3 và 5 cặp, chênh lệch với 1.10.6 không có ý nghĩa thống kê.

Từng ca ở 1 cặp (lệch quá 0,5): 11/600 ca xấu hơn 1.10.3; so với 1.10.6 có 77 ca tốt hơn, 56 ca xấu hơn.

Cảnh báo ở 1 cặp: mức nhẹ bỏ sót 6/34 ca sai > 6 và báo nhầm 85/552 ca sai < 5; mức mạnh 14/34 và 39/552.

### Bộ hồi quy 14 ca (P3)

| | 1.10.3 | 1.10.6 | 1.11.0 |
|---|---:|---:|---:|
| TB / P95 | 7,35 / 14,37 | 2,69 / 9,98 | **2,36 / 7,39** |
| Gx7 samp→grace | 6,83 | 9,98 | 7,39 |
| S2 grace→samp | 14,37 | 0,95 | 0,92 |
| Giữ lại | 0,458 | 0,288 | **0,262** |
| MAE dải xám / đảo chiều | – | 1,41 / 1 | **1,03 / 0** |

Dữ liệu sRGB thẳng: TB 3,06, P95 5,55 (1.10.5: 2,96 / 8,71). Trung bình nhích lên, phần đuôi giảm mạnh.

**Chỗ xấu đi, ghi đủ:**
- So với 1.10.3, bộ khoá mốc còn chặn 8 chỉ số (1.10.6: 9): Gx7 samp→grace ảnh mới 6,83 → 7,39, vùng chưa phủ, dải trời, dải lá; Gx7 grace→samp vùng chưa phủ, dải lá; OTTD_Matcha dải trời (+1 mức) và dải lá 8,20 → 12,52.
- So với 1.10.6, 5 ca tăng nhẹ: X1 1,57 → 2,17, OTTD_Matcha 2,53 → 3,03 và 1,49 → 1,71, Icam 1,19 → 1,68, S3 0,93 → 1,09.
- Cặp JPEG chỉnh đơn giản: a→b 5,70 → 6,12, b→a 5,31 → 5,51, a→s 3,28 → 7,84 (1.10.3: 5,92 / 5,21 / 8,76).
- Gx7 samp→grace: ước tính sai số không vượt ngưỡng nên app **không còn cảnh báo** ca này.
- Thời gian học khoảng 430–480 ms so với 360–480 ms của 1.10.3 trên máy phát triển, dao động lớn giữa các lần chạy. Chưa đo trên điện thoại.

**Đã thử và bỏ:** trộn với đa thức theo kiểm chéo nhóm màu; chọn LUT gần nhất trong thư viện; nhân bản thư viện bằng hoán vị kênh màu; thêm cơ sở chỉnh theo dải sắc. Không cách nào giảm P95 trên tập phát triển vượt mức nhiễu.

### Chấm chín tiêu chí – v1.11.0

| # | Tiêu chí | 1 cặp (Nhanh) | 3 cặp (Nâng cao) |
|---|---|---|---|
| 1 | MAE ≤ 3,50 | **Đạt**: hồi quy 2,36, độc lập 2,03 | **Đạt**: 0,90 |
| 2 | ≥ 85% ca < 5 | **Đạt**: 93% và 92,0% | **Đạt**: 98,3% |
| 3 | P95 ≤ 6 trên tập độc lập | **Chưa đạt**: 6,41 | **Đạt**: 2,35 |
| 4 | S2 ≤ 6 | **Đạt** | **Đạt** |
| 5 | Giữ lại ≤ 0,50, không cao hơn mốc | **Đạt**: 0,29 (mốc 0,45) | **Đạt**: 0,29 (mốc 0,40) |
| 6 | Da: TB ≤ 3,50, P95 không tăng | **Đạt** so với 1.10.3: 1,60, P95 14,52 → 5,49. Mặt nạ do AI tạo, xem lướt 50 ảnh và loại 2; cần người duyệt lại | **Đạt**: 0,64, P95 1,11 |
| 7 | Xám ≤ 3,50, không thêm đảo chiều | Dải xám đạt (1,03, không đảo). Dải trời / lá còn 3 ca thêm 1 mức: **chưa đạt trọn** | Chưa chấm riêng |
| 8 | Lưu, đọc lại, xuất | Định dạng không đổi, lưu và mở lại chạy đúng trên trình duyệt. **Chưa thử thiết bị** | Như bên |
| 9 | Chấm mù ≥ 90% | **Chờ người chấm** | Chờ người chấm |

### Chạy lại

- `python3 tools/clone_accept_prep.py <thư mục> [thư mục LUT ngoài]`, rồi `node tools/clone-accept.mjs <thư mục> --cap 1|3|5`.
- `node tools/clone-cham-mu.mjs <thư mục> <json 1 cặp> cham-mu.html`: dựng trang chấm mù 100 ca, chạy offline.
- `python3 tools/build-lut-prior.py`: chạy lại mỗi khi thêm bộ màu vào `looks/`.
- Tập 120 cảnh này chỉ để nghiệm thu. Nếu sau này chỉnh tham số theo nó, phải lập tập mới.

## Tóm tắt theo phiên bản

| Nội dung | 1.10.4 | 1.10.5 | 1.10.6 |
|---|---|---|---|
| Bộ giải (độ chính xác) | Bộ giải mới | Không đổi (chỉ nhanh hơn) | Không đổi – LUT ra giống hệt 1.10.5 |
| Thời gian học mỗi cặp so với 1.10.3 | Chậm 2–2,5 lần (**đã thay**) | Nhanh hơn 1.10.3 | +~15 ms cho bản đồ bất đồng, vẫn nhanh hơn 1.10.3 |
| Cảnh báo màu chưa học | Theo độ phủ | Theo độ phủ + tên nhóm màu | Theo **độ bất đồng** + tên nhóm màu (LUT cũ vẫn dùng độ phủ) |
| Bộ hồi quy | Chỉ sRGB | Chỉ sRGB | sRGB và P3, manifest, mốc khoá, chặn khi xấu đi |

## 0. Cập nhật v1.10.6 – ba việc P0 của review 1.10.5

### 0.1 Khoá bộ đo (P0 #3)

- `python3 tools/clone_bench_prep.py <thư mục> [--p3]`. Mặc định vẫn dùng thẳng sRGB. `--p3` giải mã sRGB → tuyến tính → ma trận Display P3 → mã hoá lại đường truyền sRGB, đúng cách đo của review.
- `manifest.json` ghi phiên bản Python/Pillow/NumPy/Matplotlib, cách chuyển màu, cách resize, kích thước và SHA-256 của ảnh nguồn, ảnh RGBA và từng LUT.
- `node tools/clone-bench.mjs <thư mục> --json kq.json --baseline mốc.json` so **từng ca, từng chỉ số**: ảnh mới, vùng đã phủ, vùng chưa phủ, MAE và độ đảo chiều của bốn dải (xám, da, trời, lá), cùng TB/P95/max/số ca < 5. Dung sai MAE 0,005; đảo chiều phải bằng hoặc ít hơn. Có chỉ số xấu đi thì in **CHẶN** và thoát mã 1. Nếu manifest khác mốc (ảnh hoặc cách chuyển màu khác), công cụ cũng báo.
- Mốc khoá nằm trong `tools/clone-bench-moc/`, chỉ chứa số và mã băm, không có ảnh: Nhanh và nhiều cặp, cho 1.10.3 và 1.10.6.

Chạy lại trên dữ liệu `--p3` cho đúng số của review: 1.10.3 TB 7,3464, P95 14,37, giữ lại 0,4579; bản hiện hành TB **2,6872**, trung vị 1,86, P95 9,98, 13/14 ca dưới 5, giữ lại 0,2876.

So với mốc 1.10.3, bộ khoá **chặn 9 chỉ số**:

| Ca | Chỉ số | 1.10.3 | 1.10.6 |
|---|---|---:|---:|
| X1 grace→samp | MAE dải lá | 3,802 | 5,260 |
| Gx7 samp→grace | Ảnh mới | 6,827 | 9,978 |
| Gx7 samp→grace | MAE vùng chưa phủ | 15,492 | 30,190 |
| Gx7 samp→grace | Đảo chiều dải xám | 0 | 1 |
| Gx7 samp→grace | MAE dải trời | 8,673 | 20,227 |
| Gx7 samp→grace | Đảo chiều dải lá | 1 | 2 |
| Gx7 grace→samp | MAE vùng chưa phủ | 3,785 | 5,641 |
| OTTD_Matcha samp→grace | Đảo chiều dải trời | 0 | 1 |
| OTTD_Matcha grace→samp | MAE dải lá | 8,201 | 12,858 |

So với mốc 1.10.5, cả chế độ Nhanh lẫn nhiều cặp: **không có chỉ số nào xấu đi**.

### 0.2 Gx7 A→B và vùng chưa phủ (P0 #1)

Tách MAE theo vùng (P3, 1.10.6): vùng đã phủ chỉ 0,59–2,28 ở mọi ca. Toàn bộ phần sai lớn nằm ở vùng chưa phủ. Gx7 samp→grace: đã phủ 2,18, chưa phủ **30,19**, vùng chưa phủ chiếm 27,8% ảnh.

**Thử pha về nghiệm an toàn nơi hai mô hình bất đồng – không nhận.** Giải thêm một nghiệm kéo về ảnh gốc (thay vì kéo về mô hình toàn cục). Ở nút nào hai nghiệm khác nhau nhiều, pha một phần về nghiệm thứ hai. Không chọn theo tên LUT hay ảnh đích.

| Pha (mức, ngưỡng) | Gx7 samp→grace | TB 14 ca |
|---|---:|---:|
| Không pha (hiện hành) | 9,98 | 2,6872 |
| 0,5 · 0,03–0,08 | 9,46 | 2,7099 |
| 1 · 0,03–0,10 | 9,26 | 2,7236 |
| 1 · 0,06–0,15 | 9,87 | 2,6887 |

Không mức nào về được mốc 6,83, và TB đều xấu đi. Theo điều kiện nhận của review, bỏ cách này.

**Dùng độ bất đồng để cảnh báo – đã nhận.** Cùng hai nghiệm đó, độ bất đồng trung bình trên các màu của ảnh đang chỉnh dự báo sai số tốt hơn độ phủ. Đo trên 94 ca (14 ca P3 + 80 ca bộ phát triển):

| Chỉ báo | Tương quan với MAE thật | Mức nhẹ: bỏ sót ca > 6 / báo nhầm ca < 5 | Mức mạnh |
|---|---:|---|---|
| Độ phủ (1.10.5: > 10% / > 30%) | 0,82 | 2/12 · 16/78 | 3/12 · 1/78 |
| Bất đồng TB (1.10.6: > 2 / > 3, thang 0–255) | **0,90** | **1/12 · 3/78** | **1/12 · 1/78** |

- Ca bỏ sót duy nhất là Gx7 h2→beach (6,53): hai nghiệm trùng nhau mà vẫn sai, nên không chỉ báo nào thấy.
- Gx7 samp→grace (P3) có bất đồng 3,53–3,76 → **báo mạnh**. Với độ phủ, ca này chỉ được báo nhẹ (27,8%).
- Trên bộ nhiều cặp 98 ca: bất đồng > 3 báo đúng ca xấu duy nhất, 0/97 báo nhầm; độ phủ > 10% báo nhầm 27/97.
- Trên dữ liệu sRGB thẳng (14 ca), báo nhầm cao hơn: > 2 là 9/13, > 3 là 4/13 (độ phủ > 10%: 13/13).
- Ngưỡng được chọn trên chính các bộ này, chưa kiểm trên tập độc lập.

Trong app: nghiệm phụ chỉ chạy 30 vòng ở lưới 17, thêm khoảng 15 ms mỗi lần học, không đổi LUT. Bản đồ 17³ lưu 8 bit cùng màu Clone (khoảng 6,5 KB). Lời nhắc vẫn kèm nhóm màu, ví dụ “~71% màu của ảnh này chưa có trong cặp học (chủ yếu xanh lam / trời) – phần đó màu chỉ là đoán, dễ lệch; thêm cặp có những màu này.” Màu Clone lưu từ bản cũ chưa có bản đồ thì vẫn dùng độ phủ.

**Kết luận 1.10.6 về Gx7:** vẫn là khoảng trống dữ liệu, không phải lỗi bộ giải. Ở chế độ 1 cặp không có màu trời, ca này vẫn tệ hơn 1.10.3 và vẫn bị khoá mốc chặn. Thay đổi của 1.10.6 là app báo **mạnh** đúng ca này.

### 0.3 Chế độ nhiều cặp có / không có trời xanh (P0 #2)

`--nhieu-cap`: cảnh đích B không bao giờ nằm trong dữ liệu học. Cặp thêm: sky1, sky2 (ảnh riêng có 83% / 54% trời xanh), nosky1, nosky2 (gần như không có trời). 7 LUT × 2 chiều × 7 bộ cặp = 98 ca, dữ liệu P3. Báo riêng, **không thay điểm Nhanh**.

| Cặp thêm | Chưa phủ TB | 1.10.3 TB / ca < 5 / Gx7 samp→grace | 1.10.6 TB / max / ca < 5 / Gx7 samp→grace |
|---|---:|---|---|
| (không) | 16,3% | 7,20 / 4 / 6,77 | 2,63 / 9,84 / 13 / 9,84 |
| sky1 | 2,3% | 5,10 / 9 / 2,15 | 0,72 / 2,11 / 14 / **0,65** |
| sky2 | 2,5% | 4,52 / 9 / 1,90 | 0,65 / 2,10 / 14 / **0,55** |
| sky1 + sky2 | 2,2% | 4,72 / 9 / 1,46 | 0,60 / 2,08 / 14 / **0,39** |
| nosky1 | 12,6% | 6,68 / 6 / 5,45 | 1,42 / 3,37 / 14 / 3,37 |
| nosky2 | 12,6% | 6,54 / 6 / 5,29 | 1,75 / 4,68 / 14 / 4,68 |
| nosky1 + nosky2 | 12,4% | 6,73 / 6 / 5,14 | 1,33 / 3,81 / 14 / 3,81 |

Toàn bộ 98 ca: 1.10.3 TB 5,93, P95 14,35, max 15,17, 49/98 dưới 5; 1.10.6 TB **1,30**, P95 3,86, max 9,84, 97/98 dưới 5.

Thêm một cặp có trời xanh làm Gx7 từ 9,84 xuống 0,39–0,65, tốt hơn hẳn 1.10.3 trong cùng điều kiện. Thêm cặp không có trời chỉ giúp một phần. Điều này khớp với chẩn đoán: thứ thiếu là màu, không phải số cặp.

## 0b. Cập nhật v1.10.5 – tốc độ và ca Gx7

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

(1.10.5) Thử thêm một chỉ số độ tin cậy từ dữ liệu học, như phần dư của mô hình toàn cục hay mức thay đổi của look, nhân với độ phủ. Trên 94 ca (bộ hồi quy và bộ phát triển), tương quan với sai số thực là 0,80–0,82, gần như bằng độ phủ đơn thuần (0,79). Chỉ số này không tách được Gx7 khỏi S2: hai ca cùng thiếu 29% màu với phần dư như nhau. Vì thế bản 1.10.5 không thêm cảnh báo mới. (1.10.6 đã thay bằng độ bất đồng giữa hai nghiệm, xem 0.2.)

Cách xử lý được chọn là cho người dùng biết **thiếu màu gì**: cảnh báo độ phủ giờ kèm nhóm màu chiếm phần lớn vùng chưa học, ví dụ “Ảnh này có ~28% màu chưa có trong cặp học (chủ yếu xanh lam / trời) – thêm một cặp có màu này để chắc hơn”. Thêm đúng cặp đó thì ca này hết lỗi:

| Cặp học → áp lên grace (Gx7) | 1.10.3 | 1.10.5 |
|---|---:|---:|
| samp | 5,56 | 8,11 |
| samp + beach (có trời) | 4,92 | 4,23 |
| samp + city (có trời) | 2,59 | **0,99** |

Ngưỡng cảnh báo 1.10.5 (1.10.6 chỉ còn dùng cho màu Clone lưu từ bản cũ): nhắc nhẹ từ 10%, nhắc mạnh từ 30% màu chưa phủ. Đo trên 92 ca:
- Ở mức nhẹ: bỏ sót 2/12 ca có MAE > 6, báo nhầm 23/78 ca có MAE < 5.
- Ở mức mạnh: bỏ sót 3/12, báo nhầm 1/78.

**Số liệu cuối 1.10.5:**
- Bộ hồi quy: TB 2,9561, trung vị 2,28, P95 8,71, 13/14 ca dưới 5, giữ lại 0,2680.
- Bộ phát triển: TB 3,31, trung vị 1,63, P95 13,63, max 26,77 (1.10.3: 26,89), 64/80 ca dưới 5.
- Nhiều cặp (TB / max): 1 cặp 6,89 / 37,60; 2 cặp 5,53 / 24,85; 3 cặp 5,63 / 26,70; 5 cặp 3,22 / 13,55.
- Cặp JPEG lệch khung, các chiều a→b / b→a / a→s / s→a: 5,70 / 5,31 / 3,28 / 11,97 (1.10.3: 5,92 / 5,21 / 8,76 / 12,44).
- Bộ cũ 25 ca: 5,95.

**Điều kiện chặn còn mở ở 1.10.5:**
- Gx7 samp→grace tệ hơn bản cũ khi chỉ có 1 cặp không chứa màu trời.
- Max ở chế độ 1 cặp cao hơn bản cũ (37,60 so với 26,87; ca J2 học từ ảnh có rất ít màu).
- Các tiêu chí 1 (phần tập độc lập), 3, 6, 9 chưa đánh giá.

Số liệu chi tiết của v1.10.4 bên dưới vẫn đúng cho thuật toán (1.10.5 và 1.10.6 không đổi kết quả học). **Mọi con số và kết luận về tốc độ trong phần 1.10.4 đã được thay bằng bảng trên.**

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
| Thời gian học mỗi cặp (máy phát triển; **đã thay** – xem 0b) | ~0,37 s | ~0,75–1,0 s |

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

## 4. Chấm theo chín hàng của kế hoạch (chế độ Nhanh) – lần chấm 1.10.4, cập nhật 1.10.6

| # | Tiêu chí | Trạng thái |
|---|---|---|
| 1 | MAE ≤ 3,50 trên bộ hồi quy **và** tập độc lập | Bộ hồi quy đạt (sRGB 2,96; P3 2,69 ở 1.10.6). Chưa có tập nghiệm thu độc lập, nên **chưa đánh giá** |
| 2 | ≥ 85% ảnh < 5 trên từng bộ | Bộ hồi quy 93% đạt. Bộ phát triển 80% **chưa đạt** |
| 3 | P95 ≤ 6 trên tập độc lập | **Chưa đánh giá**. Tham khảo: P95 bộ hồi quy 8,75 (sRGB) / 9,98 (P3, 1.10.6), **chưa đạt** |
| 4 | S2 grace→samp ≤ 6 | **Đạt** (2,00) |
| 5 | Giữ lại ≤ 0,50 và không cao hơn mốc | **Đạt** (0,268 so với 0,433; JPEG 4,88 so với 5,01) |
| 6 | Vùng da trên mặt nạ đã duyệt | **Chưa đánh giá**, vì chưa có mặt nạ da. Tham khảo: dải màu da 2,20 → 0,51 |
| 7 | Xám ≤ 3,50, không thêm đảo chiều | MAE xám 1,71 đạt. Một ca thêm đảo chiều 1/255 (Gx7). Theo đúng chữ kế hoạch, **chưa đạt** |
| 8 | Sau lưu, đọc lại, xuất | Định dạng LUT không đổi. Kiểm thử trình duyệt không giao diện: lưu → mở lại lệch 0,0. Chưa thử trên thiết bị |
| 9 | Đánh giá thị giác mù | **Chưa đánh giá** |

**Điều kiện chặn còn mở (trạng thái 1.10.6):**
- Gx7 samp→grace tệ hơn 1.10.3 khi chỉ có 1 cặp không chứa màu trời (P3: 6,83 → 9,98). Bộ khoá mốc chặn 9 chỉ số, liệt kê ở 0.1. App 1.10.6 báo mạnh đúng ca này; thêm một cặp có trời thì còn 0,39–0,65.
- Max tăng ở bộ phát triển (26,89 → 27,09) và ở 1 cặp (26,87 → 37,75), số đo ở 1.10.4, không đổi ở 1.10.5–1.10.6.
- ~~Thời gian học chậm khoảng 2–2,5 lần~~ – kết luận của 1.10.4, **đã gỡ ở 1.10.5**: học nhanh hơn 1.10.3 trên máy phát triển. 1.10.6 thêm khoảng 15 ms. Vẫn cần đo trên điện thoại.
- Các tiêu chí 1 (phần tập độc lập), 3, 6, 9 chưa đánh giá (cần tập nghiệm thu 100 cảnh, mặt nạ da, đánh giá mù, đo trên thiết bị – mục P1 của review).

Kết luận 1.10.6: đủ để thử nội bộ như bản cải thiện độ chính xác, có cảnh báo đáng tin hơn cho ảnh thiếu màu. Chưa đủ để ghi “Clone 9/10”.
