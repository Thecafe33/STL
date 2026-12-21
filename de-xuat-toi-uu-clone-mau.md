# STL – Đề xuất tối ưu Clone màu và Ghép màu

Ngày đánh giá 21/12/2026 · Bản [1.9.10 tại 71000d4](https://github.com/Thecafe33/STL/tree/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff) · Tài liệu đề xuất, chưa triển khai.

**Việc nên làm đầu tiên là giảm ảnh hưởng của nội dung ảnh mẫu lên màu đầu ra.** Trong thử nghiệm khác cảnh, lượt ghép thứ hai làm tăng sai số ở 11/14 trường hợp. Nên ưu tiên kiểm soát độ sáng, màu trung tính và quyết định có chạy lượt hai trước khi tăng kích thước LUT.

## 1. Người dùng muốn lấy màu gì từ ảnh mẫu?

Khi lấy ảnh biển làm mẫu cho chân dung trong quán, người dùng có thể thích vùng sáng màu kem và vùng tối hơi xanh. Diện tích biển và trời lại chi phối thống kê màu toàn ảnh. Nếu ép hai ảnh giống nhau về phân bố màu, tường trắng và da người trong ảnh quán có thể bị ám xanh.

Một ảnh đã chỉnh thường không đủ để suy ra duy nhất phép chỉnh ban đầu. Nên phân biệt ba lựa chọn ngay từ lúc chọn ảnh mẫu.

| Chế độ đề xuất | Đầu vào | Hành vi mong muốn |
|---|---|---|
| Ghép nhanh | Một ảnh mẫu | Lấy tông và sắc độ chính, giữ phần lớn ánh sáng của ảnh đang chỉnh |
| Ghép AI | Một ảnh mẫu và các vùng nhận diện được | So sánh các vùng tương ứng, giảm tác động ở vùng thiếu dữ liệu |
| Clone từ ảnh trước/sau | Một hoặc nhiều cặp ảnh gốc và ảnh đã chỉnh | Học một LUT cố định để tái sử dụng trên nhiều ảnh, báo giới hạn nếu ảnh lệch khung hoặc có chỉnh cục bộ |

## 2. Kết quả kiểm thử ban đầu

### Phương pháp

- Dùng ảnh mẫu [sample-thumb.jpg](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/assets/sample-thumb.jpg) của STL và ảnh mẫu grace_hopper.jpg của Matplotlib. Thu về cạnh dài tối đa 360 px, chuyển sang Display P3, lượng tử hóa 8 bit.
- Dùng lần lượt bảy LUT gốc của STL. Với mỗi LUT F, tạo đích F(A) từ ảnh nguồn A. Ghép A theo F(A) ở phép thử cùng cảnh và theo F(B) ở phép thử khác cảnh. Đổi vai A và B để có 14 phép thử mỗi nhóm.
- Chạy hàm buildMatch và bakeLut của app. Nội suy tam tuyến tính LUT 33³ bằng apply_lut. Ở lượt hai, học phần bù trên đầu ra lượt một rồi ghép hai phép biến đổi theo đúng thứ tự.
- Đo sai số tuyệt đối trung bình trên ba kênh RGB mã hóa P3 so với F(A), thang 0–255. Số thấp hơn thể hiện kết quả gần phép biến đổi đã biết hơn. Đây không phải phần trăm độ giống hay điểm thẩm mỹ.

| Điều kiện | Giữ nguyên ảnh nguồn | Sau lượt 1 | Sau lượt 2 |
|---|---:|---:|---:|
| Cùng cảnh | 13,57 | 3,75 | 3,67 |
| Khác cảnh | 13,57 | 34,90 | 37,32 |

**Cách đọc.** Cùng cảnh, lượt hai giúp ít xét theo trung bình. Khác cảnh, cả hai lượt đều lệch nhiều hơn so với giữ nguyên ảnh ở bộ thử nhỏ này. Sai số khi giữ nguyên giống nhau vì ảnh nguồn và đích không đổi giữa hai điều kiện.

<details>
<summary>Chi tiết 14 phép thử · mỗi ô ghi lượt 1 → lượt 2</summary>

A là ảnh STL, B là ảnh Matplotlib. Tên cột chỉ ảnh nguồn. Ở cột khác cảnh, ảnh còn lại sau khi áp LUT được dùng làm mẫu.

| LUT | Cùng cảnh A | Cùng cảnh B | Khác cảnh A | Khác cảnh B |
|---|---:|---:|---:|---:|
| S1 | 5,26 → 3,94 | 3,00 → 2,71 | 39,19 → 37,55 | 33,22 → 40,03 |
| S2 | 3,22 → 2,21 | 3,32 → 3,10 | 30,64 → 30,66 | 30,43 → 36,19 |
| S3 | 2,66 → 2,36 | 3,73 → 3,19 | 32,80 → 33,70 | 30,85 → 35,01 |
| X1 | 4,00 → 6,05 | 2,38 → 2,21 | 34,88 → 37,50 | 38,52 → 37,90 |
| OTTD_Matcha | 3,00 → 2,92 | 2,55 → 2,12 | 34,74 → 34,46 | 30,47 → 34,99 |
| Icam | 5,49 → 6,28 | 1,29 → 1,00 | 38,66 → 40,67 | 38,28 → 41,16 |
| Gx7 | 6,27 → 7,20 | 6,28 → 6,08 | 34,05 → 39,57 | 41,82 → 43,14 |

</details>

### Thử học bằng cặp trước/sau

Dùng 10.000 điểm ảnh lấy ngẫu nhiên từ A và F(A), hạt giống 5. Chạy phần lõi fit_lut với LUT nền đồng nhất 33³, lam_smooth = 1, lam_prior = 0,02 và tối đa 80 vòng. Áp LUT học được lên B rồi so với F(B).

| LUT | B ghép theo F(A), hai lượt | Học từ A và F(A), áp lên B |
|---|---:|---:|
| S1 | 40,03 | 5,24 |
| X1 | 37,90 | 6,80 |

Phương pháp ảnh cặp có thêm thông tin gốc và các điểm đã khớp hoàn toàn. Đây là phép thử tiềm năng của phần lõi học LUT, chưa kiểm tra toàn bộ quy trình căn ảnh của pair_look.py.

**Giới hạn.** Chỉ có hai ảnh, các đích được tạo bằng LUT thuần. Chưa mô phỏng toàn bộ WebGL, Độ trong, Làm nét, AI theo vùng, xử lý Icam, nén JPEG và hiển thị trên điện thoại. Chưa có cặp ảnh thực tế mà người dùng thấy ghép sai. Cần mở rộng kiểm thử trước khi chọn thông số mặc định.

## 3. P0 – Sửa nền tảng và giảm sai lệch

### 3.1. Dùng đúng không gian màu

[Shader](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/gl.js#L398-L405) chuyển đầu vào sRGB sang Display P3. [toLab và fromLab](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/colormatch.js#L13-L32) lại dùng hệ số cho RGB tuyến tính sRGB. Hai hàm có thể đảo ngược nhau nhưng vẫn tính sai độ sáng, sắc độ và khoảng cách màu của dữ liệu P3.

- Đồng bộ với [colorlib.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/colorlib.py), đi từ P3 tuyến tính qua XYZ D65 sang OKLab và ngược lại. Dùng chung bộ giá trị kiểm thử cho Python và JavaScript.
- Với màu vượt gam, thử giảm độ đậm dần trong khi giữ độ sáng và hướng sắc, tham chiếu [to_gamut](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/lookengine.py#L100-L116).
- Kiểm tra hai bản sRGB và P3 của cùng một ảnh trong vùng màu chung. So riêng xám, da, đỏ bão hòa, lá và trời. Đo trước và sau để tách ảnh hưởng của việc sửa ma trận khỏi thay đổi thuật toán.

### 3.2. Tách ánh sáng khỏi phong cách màu

[Thuật toán hiện tại](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/colormatch.js#L126-L191) khớp độ sáng toàn ảnh, thống kê năm vùng sáng, điều chỉnh 12 dải sắc rồi khớp lại độ đậm toàn ảnh. Khi diện tích nền khác nhau, các bước này có thể cùng khuếch đại sự khác biệt của cảnh.

- Tách cường độ màu, độ sáng tổng thể, độ tương phản và bảo vệ da. Mặc định ưu tiên giữ ánh sáng nguồn khi hai cảnh khác nhau.
- Giảm trọng số của vùng cháy sáng, đen bệt, viền, logo và nền một màu chiếm diện tích lớn. Giảm dịch chuyển ở dải sắc chỉ xuất hiện trong một ảnh.
- Thử các khoảng bên dưới theo từng nhóm cảnh. Đây là giả thuyết để chạy thử, chưa phải cấu hình phát hành.

| Điều khiển | Khoảng thử | Ý nghĩa ở mức 100% |
|---|---:|---|
| Màu | 85–100% | Áp hết thay đổi sắc và độ đậm đã được giới hạn |
| Độ sáng tổng thể | 20–40% | Áp hết phần dịch sáng ước lượng |
| Tương phản | 40–65% | Áp hết thay đổi độ dốc đường cong quanh vùng giữa |
| Bảo vệ da | 70–90% | Giữ nguyên sắc và độ đậm da nguồn trong vùng mặt nạ tin cậy |

### 3.3. Cho phép bỏ lượt bù

[matchTo](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/app.js#L526-L538) luôn ghép hai lượt. Nên so phương án giữ nguyên, lượt một và lượt hai. Với ảnh khác cảnh, giảm cả lực của lượt đầu khi thiếu vùng tương ứng.

- Khi thử nghiệm có đích thật, đo sai số ảnh cuối trên dữ liệu chưa dùng để học.
- Trong app chỉ có một mẫu, chấm theo vùng tương ứng, độ lệch màu trung tính và da, tỷ lệ cháy kênh và độ mượt của chuyển sắc. Không dùng riêng mức khớp histogram. Nếu kết quả ngang nhau, giữ phương án ít can thiệp hơn.
- Nếu ảnh nguồn trùng mẫu, bỏ qua phép chỉnh. Trong thử nghiệm trùng ảnh, sai số hai nguồn tăng từ 0,32 và 0,39 ở lượt một lên 0,65 và 0,71 ở lượt hai. Kiểm tra quy ước tâm ô trong [cdfAt và invCdf](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/colormatch.js#L47-L74) cùng sai số lượng tử hóa.

## 4. P1 – Giữ kết quả ổn định giữa các ảnh và các phiên

### 4.1. Lưu đặc trưng màu độc lập với ảnh xem trước

App lấy ảnh nguồn tối đa 360 px, ảnh mẫu tối đa 480 px và đo chi tiết ở tối đa 1.024 px. [Ảnh mẫu lưu lại](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/app.js#L412-L419) đi qua canvas 2D và JPEG chất lượng 0,88. [Khi mở lại](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/app.js#L540-L564), app đọc ảnh này như sRGB để tính lại màu. Màu ngoài sRGB và các vùng chuyển nhẹ có thể thay đổi.

- Thử cùng kích thước phân tích cho hai ảnh ở 480, 768 và 1.024 px, giữ ngân sách lấy mẫu cố định. So chất lượng, độ trễ và RAM trước khi chọn.
- Lưu phân bố sáng, thống kê từng vùng và dải sắc, hồ sơ màu, phiên bản thuật toán cùng thông số. Giữ JPEG nhỏ để hiển thị. Nếu cần tính lại từ điểm ảnh, lưu mẫu màu chuẩn hóa đủ dùng cho thuật toán.
- Phân biệt **LUT cố định** và **Thích ứng theo ảnh**. Với chế độ thích ứng, quy định rõ đầu vào trước chỉnh, tránh phụ thuộc thời điểm bộ nhớ đệm được tạo. Cho nút **Tính lại** khi người dùng muốn lấy trạng thái hiện tại.
- Nghiệm thu bằng cách lưu, đóng app, mở lại cùng ảnh và cùng thông số rồi so đầu ra trước và sau. Kiểm tra cả màu ghép cũ.

### 4.2. Ghép theo vùng có đủ bằng chứng

Tận dụng mặt nạ người và da hiện có. Tách trời, cây, nước là phần cần phát triển và kiểm định thêm. Nếu chỉ nhận diện được người, bắt đầu với da, phần còn lại của chủ thể và nền.

- So da với da, trời với trời. Khi thiếu một bên, giữ màu nguồn hoặc chỉ áp thay đổi nhẹ của toàn cảnh.
- Giảm ảnh hưởng của nền lớn, cân bằng đóng góp từng vùng và làm mềm ranh giới. Kiểm tra viền tóc, kính, da dưới đèn màu và vùng ngược sáng.
- Nếu hai vật cùng màu cần nhận hai hiệu ứng khác nhau, dùng mặt nạ khi dựng ảnh. Một LUT toàn cục luôn ánh xạ cùng một giá trị đầu vào sang cùng một kết quả.

### 4.3. Tách chất ảnh khỏi màu

[matchCrisp](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/js/app.js#L501-L519) thử các mức cộng từ 0 đến 80 cho Độ trong và Làm nét. Một ảnh mẫu nhiều tóc hoặc lá có thể khiến app tăng nét trên chân dung vốn mềm.

- Cho tắt **Ghép chất ảnh** để người dùng chỉ lấy màu. Thử Độ trong âm nếu mẫu mềm hơn và giảm mức làm nét đang có khi phù hợp.
- Đo chi tiết theo vùng và cùng tỷ lệ hiển thị. Chỉ thử thêm tỏa sáng, độ mềm hoặc hạt khi có đủ bằng chứng. Tránh xem nhiễu JPEG là hạt phim.
- So ảnh cuối sau toàn bộ shader. Hiện lượt bù học từ ảnh đã có Độ trong nhưng hai LUT được ghép trước khi shader áp Độ trong. Hai thứ tự có thể cho kết quả khác nhau.

## 5. Cải thiện công cụ tạo LUT trong repo

| Công cụ | Thay đổi đề xuất |
|---|---|
| [pair_look.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/pair_look.py#L27-L54) | Đọc ICC và chiều xoay từng ảnh trước khi ghép. Hiện đường đọc mặc định chuyển cả hai từ sRGB. Kiểm tra độ khớp sau dịch chuyển, hỗ trợ tỷ lệ và cắt khung khác nhau hoặc từ chối cặp lệch. |
| [Đánh giá LUT ảnh cặp](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/pair_look.py#L180-L232) | Sai số đang in trước các bước chỉnh tông, giảm cường độ và chuẩn hóa tùy chọn. Đo thêm sau khi ghi và đọc lại PNG cuối. Tách tập kiểm tra theo cảnh, tránh đánh giá chỉ trên điểm đã học. |
| [ot_look.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/ot_look.py) | So với phương pháp hiện tại trên cùng bộ ảnh. Thử cân bằng cụm theo vùng, giới hạn độ lệch ở cụm ít bằng chứng và báo độ phủ màu. |
| [colorlib.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/colorlib.py) và [lookengine.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/lookengine.py) | Tạo bộ mẫu đối chiếu Python, JavaScript và GPU từ chuyển không gian màu tới nội suy LUT. |
| [analyze.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/analyze.py) và [compare.py](https://github.com/Thecafe33/STL/blob/71000d4c5026a7f41e338e6b8926bfbe1a7a5bff/tools/compare.py) | Báo riêng độ lệch sáng, sắc, độ đậm, màu da, trung tính và tỷ lệ cháy kênh. Ghi trung vị và phân vị 95 để thấy trường hợp xấu. |

Giữ LUT 33³ làm mốc. Chỉ so với 65³ khi đã đo được sai số do nội suy, tách biệt với sai số do học sai phong cách.

## 6. Lộ trình và điều kiện nghiệm thu

1. **Đợt 1 – Độ chính xác nền.** Cố định bộ thử, sửa chuyển đổi P3, kiểm tra ảnh trùng mẫu, tách độ sáng và thử bỏ lượt bù. Đo riêng từng thay đổi.
2. **Đợt 2 – Dùng hằng ngày.** Đồng nhất kết quả sau khi mở lại, bảo vệ da, thêm lựa chọn chỉ ghép màu và đo tốc độ trên Android.
3. **Đợt 3 – Học từ ảnh cặp.** Cho chọn Trước và Sau, hiển thị lớp so khớp, cảnh báo khi khác góc chụp, nhận nhiều cặp và xem thử trên một ảnh chưa dùng để học.

### Bảng kiểm trước phát hành

- [ ] Có ảnh cùng cảnh, khác cảnh và cùng ảnh chưa chỉnh. Thử chân dung, biển, cây, phố đêm, quán cà phê, ngược sáng, ảnh có chữ và ảnh ít màu.
- [ ] So cả giữ nguyên, bản 1.9.10 và bản đề xuất. Báo từng nhóm cùng cảnh và khác cảnh. Kiểm tra cả mức cải thiện trung bình và số ảnh bị xấu đi.
- [ ] Với LUT đã biết, kết quả khác cảnh phải cải thiện so với bản cũ và mốc giữ nguyên trên tập kiểm tra độc lập. Kiểm tra để tránh giải pháp chỉ giảm mọi cường độ về 0.
- [ ] Với ảnh thực không có đích chuẩn, đánh giá ẩn tên phiên bản theo độ giống phong cách, màu da tự nhiên, chi tiết vùng sáng và mức giữ không khí ảnh gốc.
- [ ] So sánh khi đổi ảnh, mở lại app, chỉnh theo lô, xem trước và xuất JPEG P3 hoặc sRGB. Kiểm tra vùng tối, chuyển sắc, viền và màu ngoài gam.
- [ ] Đo thời gian ghép lần đầu, thời gian dùng lại, RAM cao nhất và khả năng hủy trên máy Android tầm trung và thiết bị mục tiêu.
