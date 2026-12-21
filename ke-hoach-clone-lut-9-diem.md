# STL – Kế hoạch đưa độ chính xác Clone LUT lên 9/10

Mốc đối chiếu là [v1.10.3](https://github.com/Thecafe33/STL/commit/42e5c8a99b3b3c9930bf497913d22c66d84fff8f). Xem thêm [review v1.10.2](./review-clone-mau-v1.10.2.md).

**Trạng thái đề xuất. Chưa đạt chứng nhận 9/10.** Kế hoạch chỉ cho phép công bố điểm sau khi vượt toàn bộ điều kiện bên dưới. Nếu một chỉ số bắt buộc giảm hoặc thiếu bằng chứng, giữ bộ xử lý hiện hành. Kiểm thử hữu hạn không thể bảo đảm cho mọi ảnh tương lai.

## 1. Phạm vi và cách chấm điểm

Mục tiêu chính là độ chính xác trên ảnh chưa dùng để học. Điểm 7/10 trước đây là nhận xét chủ quan. Từ đợt này cần công bố riêng kết quả từng chế độ, số ca, sai số và phiên bản bộ thử. Không dùng mức tăng từ điểm chủ quan để tính phần trăm cải thiện.

| Chế độ | Đầu vào khi học | Phép thử quyết định |
|---|---|---|
| Nhanh | Một cặp trước/sau | Học từ một cảnh, áp lên các cảnh khác |
| Nâng cao | 2, 3, 5 hoặc 10 cặp cùng phong cách | Đánh giá riêng theo số cặp, giữ nguyên các cảnh đích |
| Pro | Bảng màu chuẩn đã qua bộ lọc cố định | Đo trên ảnh tự nhiên và màu nằm giữa các nút lưới |

Muốn công bố **Clone mặc định đạt 9/10**, chế độ Nhanh phải tự đạt. Nếu chỉ Pro đạt, ghi rõ “Pro 9/10 với bộ lọc cố định”. Không gộp điểm hoặc dùng nhiều ảnh học để thay cho phép thử một cặp.

### Quy tắc nghiệm thu 9/10 đề xuất

Mỗi hàng đạt được một điểm. Mức 9 yêu cầu đủ cả chín hàng và toàn bộ điều kiện bảo toàn ở mục 3. Không làm tròn lên, không bù điểm giữa các hàng. Điểm thứ mười nằm ngoài phạm vi kế hoạch này. Khóa tiêu chí trước khi mở tập nghiệm thu.

| Điểm | Phép đo | Điều kiện đạt |
|---|---|---|
| 1 | MAE trung bình trên ảnh mới | ≤ 3,50 trên cả bộ hồi quy và tập nghiệm thu độc lập |
| 2 | Tỷ lệ ảnh mới có MAE < 5 | ≥ 85% trên từng bộ |
| 3 | Đuôi phân bố sai số | P95 MAE từng ảnh ≤ 6 trên tập độc lập |
| 4 | Ca khó S2 | MAE ≤ 6 khi học từ grace_hopper rồi áp lên sample-thumb |
| 5 | Khớp dữ liệu học | MAE trung bình điểm giữ lại ≤ 0,50 và không cao hơn mốc chạy lại. Với Pro dùng bảng kiểm riêng lệch nửa bước lưới |
| 6 | Vùng da | MAE trung bình ≤ 3,50 và P95 không tăng trên mặt nạ da đã kiểm duyệt |
| 7 | Trung tính và chuyển sắc | MAE dải xám ≤ 3,50, không thêm đảo chiều trên đoạn đích đơn điệu hoặc dải màu gãy nhìn thấy |
| 8 | Lưu và xuất | Đạt các ngưỡng trên sau lưu, đọc lại và xuất không mất dữ liệu ở thiết bị hỗ trợ. JPEG so riêng ở cùng chất lượng |
| 9 | Đánh giá thị giác mù | ≥ 90% ca được đa số người đánh giá chấp nhận, không có lỗi nghiêm trọng mới đã xác nhận |

Các ngưỡng là mục tiêu sản phẩm đề xuất. Nếu thiếu mẫu da, thiết bị hoặc đối chứng, đánh dấu chưa đánh giá. Không tự tính đạt. Với chế độ mới, so cùng ảnh đích với chế độ hiện hành gần nhất, đồng thời bắt buộc chạy lại mọi chế độ cũ.

## 2. Dựng lại đường cơ sở

Dùng [lutfit.js](./js/lutfit.js), [colormatch.js](./js/colormatch.js) và [app.js](./js/app.js) tại commit đã khóa. Tạo lệnh kiểm thử trong thư mục tools ở đợt triển khai sau. Lưu danh sách đầu vào, mã băm, phiên bản phần mềm, thiết bị, cấu hình và seed. Các con số dưới đây được làm tròn để đọc. So sánh bằng số đầy đủ từ lần chạy đối chứng cùng môi trường.

| Phép thử v1.10.3 | Giá trị tham chiếu |
|---|---:|
| Clone trên 20% điểm giữ lại | 0,4579 |
| Clone trên toàn ảnh mới | 7,3464 |
| Clone S2, chiều khó | 14,37 |
| Clone X1, cùng chiều với S2 | 1,68 |
| Ghép cùng cảnh, mẫu 360 px | 3,4879 |
| Ghép cùng cảnh, mẫu 256 px | 3,6253 |
| Ghép X1 trên grace_hopper, 360 / 256 px | 2,22 / 2,30 |
| Ghép khác cảnh | 13,3902 |
| Ghép khác cảnh tốt hơn / giữ nguyên / tệ hơn ảnh nguồn | 3 / 8 / 3 trên 14 ca |
| Ghép tương đồng vừa, tám ca tổng hợp cố định | 18,8884 |

### Bộ hồi quy nhỏ

1. Dùng assets/sample-thumb.jpg và grace_hopper.jpg của Matplotlib. Cố định bảy LUT S1, S2, S3, X1, Icam, Gx7, OTTD_Matcha từ thư mục looks. Thử hai chiều cho mỗi LUT. Giữ riêng nhánh màu LUT thuần và nhánh xử lý đầy đủ của ứng dụng.
2. Chỉnh chiều EXIF, đọc ICC, đưa ảnh về Display P3 với đường truyền sRGB. Bản tái lập dùng ảnh sRGB, resize Lanczos trước chuyển màu, RGBA 8 bit. Đặt đúng chiều rộng và cao cho hàm nhận diện cấu trúc.
3. Tạo ảnh đích bằng LUT chuẩn 33³, nội suy tuyến tính ba chiều như v1.10.3. Giữ cố định ảnh đích kể cả khi ứng viên đổi phương pháp nội suy. Kiểm tra chéo bằng bộ đọc độc lập trên một tập giá trị RGB biết trước.
4. Clone ở chiều cao tối đa 640 px. Chạy align và pairSamples. Giữ riêng điểm có chỉ số chia 5 dư 4 trước khi cân bằng mẫu. Học trên phần còn lại bằng n=33, lamSmooth=1, lamPrior=0,02, iters=80. Đo trên toàn cảnh còn lại ở 360 px. Khi đổi cách lấy mẫu, dùng thêm tập điểm kiểm tra chung cố định để tránh chọn điểm dễ.
5. Ghép từ mẫu cùng cảnh và khác cảnh ở 360 px, kiểm tra thêm mẫu cùng cảnh 256 px. Dùng lại tám ca có trọng số từ 0,3 đến dưới 0,9 của bộ tổng hợp v1.10.2. Mẫu ghép gồm 18.000 pixel đầu cảnh nguồn đã chỉnh và 54.000 pixel đầu cảnh còn lại đã chỉnh, không gán kích thước giả cho dữ liệu này. Không chọn lại ca theo trọng số của ứng viên.
6. MAE mỗi ảnh bằng tổng trị tuyệt đối sai khác R, G, B chia cho ba lần số pixel hợp lệ, trên thang 0–255. Trung bình đều theo ảnh và theo LUT. Báo riêng từng chiều, trung vị, P95 theo hạng gần nhất và cực đại. Không trộn điểm kiểm tra cùng cảnh với ảnh mới.

### Bộ nghiệm thu độc lập

- Chuẩn bị tối thiểu 100 cảnh đích độc lập có quyền sử dụng. Bao gồm chân dung nhiều tông da, trời và cây, trong nhà, thiếu sáng, ngược sáng, màu bão hòa, vật trung tính và chuyển sắc. Có ít nhất 30 cảnh chứa da với mặt nạ được kiểm tra thủ công.
- Chia riêng dữ liệu phát triển, chọn tham số và nghiệm thu theo cảnh, người, chuỗi chụp và bản crop. Không để các biến thể của cùng ảnh đi qua các tập. Tách thêm nhóm LUT chưa dùng để tinh chỉnh.
- Chạy mỗi LUT trên cùng tập đích cho cả hai phiên bản. Giữ cùng danh sách cặp học, thứ tự, độ phân giải và mức hiệu ứng 100%. Với Pro giữ cùng bộ lọc và cảnh đích. Tách riêng ảnh xuất từ ứng dụng ngoài có chỉnh cục bộ.
- So sánh theo cặp. Báo khoảng tin cậy 95% bằng lấy mẫu lại theo cảnh, 10.000 lượt với seed cố định. Không coi bảy LUT trên cùng ảnh là bảy cảnh độc lập. Nếu chưa đủ bằng chứng không suy giảm, tăng số cảnh trước khi duyệt.
- Đánh giá mù trên ít nhất 100 ca đã chọn trước, tối thiểu ba người mỗi ca. Hiện ảnh đích và hai kết quả xáo vị trí, ẩn phiên bản. Chấm độ giống màu, da, ám xám, cháy sáng, mất chi tiết tối và gãy dải. Lưu lý do từ chối. Nếu dùng tập nghiệm thu để sửa mô hình, chuyển tập đó thành hồi quy và lập tập độc lập mới.

## 3. Điều kiện chặn phát hành

| Nhóm | Kiểm tra bắt buộc | Chặn nếu |
|---|---|---|
| Clone | MAE, P95, cực đại, tỷ lệ dưới 5, từng LUT, từng nhóm cảnh, vùng da, xám, sáng, tối, vùng thiếu mẫu | Bất kỳ chỉ số nào xấu hơn đối chứng, kể cả khi trung bình chung giảm |
| Ca cố định | So sánh từng ca trong 14 ca cũ, gồm S2 và X1 | Bất kỳ ca nào tăng MAE hoặc biến mất khỏi báo cáo |
| Ghép màu | Cùng cảnh, khác cảnh, mẫu trùng, mẫu 256 px, tám ca tổng hợp, crop, cùng tỷ lệ khác nội dung | MAE tăng, số ca tệ hơn hoặc giữ nguyên tăng, số ca tốt hơn giảm, ảnh trùng bị thay đổi |
| AI và chi tiết | Bật/tắt AI, Chỉ lấy màu, Độ trong, Làm nét, thử cả mẫu cũ thiếu thông số | Thêm thay đổi ngoài ý muốn hoặc mất khả năng khôi phục |
| Xem trước và xuất | JS, GPU, PNG, JPEG, sRGB, P3, mức hiệu ứng 0/50/100%, xoay EXIF | Sai lệch so với đích tăng, sai hồ sơ màu, xuất lỗi hoặc mức 0 thay đổi pixel ở bước xử lý |
| Dữ liệu | Mở LUT cũ, lưu, đổi tên, tải lại, ngoại tuyến, hết dung lượng, hủy thao tác | Mất dữ liệu, ghi đè LUT gốc, thay đổi kết quả LUT cũ hoặc lỗi không phục hồi |
| Hiệu năng | Thời gian học, đổi ảnh, xem trước, xuất, RAM đỉnh, dung lượng lưu, năng lượng mỗi tác vụ, khung hình rơi | Trung vị hoặc P95 xấu đi trên cùng thiết bị và tác vụ |
| Ổn định | Lặp tác vụ, chuyển nền, hủy, thiếu bộ nhớ, ảnh lớn | Có lỗi mới, treo, tăng bộ nhớ tích lũy hoặc tăng tỷ lệ thất bại |

Chạy bản gốc và ứng viên xen kẽ trên thiết bị thấp, trung và cao của nền tảng hỗ trợ. Cùng ảnh, nhiệt độ, hệ điều hành, mức pin và chế độ nguồn. Làm nóng 5 lượt, đo ít nhất 30 lượt mỗi tác vụ, tách khởi động lạnh. Tác vụ mới như xuất bảng Pro có ngân sách riêng cần thống nhất trước khi phát hành, không được làm chậm đường chạy cũ.

Với chỉ số càng thấp càng tốt, tính chênh lệch ứng viên trừ đối chứng. Yêu cầu chênh lệch quan sát và cận trên một phía 95% không lớn hơn 0 cho các chỉ số thống kê. Đảo chiều với chỉ số càng cao càng tốt. Với ca cố định dùng so sánh trực tiếp. Nếu nhiễu làm kết quả chưa rõ, đo thêm hoặc giữ bản cũ. Không tự nâng ngưỡng cho qua. Giữ nguyên đầu ra từng byte cho đường xử lý cũ không thay đổi trong cùng môi trường xác định.

## 4. Lộ trình triển khai đề xuất

### v1.10.4 – Cân bằng mẫu và đánh giá độ tin cậy

- [ ] Tạo bộ chạy đối chứng trước khi sửa thuật toán. Lưu riêng kết quả từng ca. Nếu không tái lập được mốc cũ, tìm nguyên nhân trước khi tối ưu.
- [ ] Giữ align và kiểm tra lệch khung. Loại điểm ở mép crop, vùng dịch chuyển, phản sáng bị cắt kênh và điểm không tương ứng. Đo số điểm loại theo nhóm màu để tránh loại sạch màu hiếm.
- [ ] Thử ba phương án độc lập gồm lấy mẫu hiện tại, giới hạn mẫu trùng trong ô 17³ và trọng số theo mật độ. Thử trọng số ban đầu bằng độ tin cậy căn chỉnh chia căn bậc hai của số mẫu trong ô cộng 1. Giới hạn trọng số và chuẩn hóa tổng trọng số mỗi cặp. Giữ nguyên tập kiểm tra.
- [ ] Nếu dùng bình phương tối thiểu có trọng số, áp dụng cùng trọng số cho hai vế hệ phương trình. Kiểm tra trường hợp trọng số đều tái lập đúng kết quả cũ. Không giảm làm mượt chỉ vì ô có nhiều mẫu.
- [ ] Đo riêng 1, 2, 3, 5, 10 cặp cùng phong cách. Thử thêm cặp chân dung, trời cây, ánh sáng vàng, trắng đen xám, màu bão hòa và thiếu sáng. Kiểm tra cặp lặp lại, sai thứ tự trước/sau và cặp khác phong cách.
- [ ] Mở rộng coverageGrid bằng thống kê sai số ngoài tập học theo ô, khoảng cách đến vùng có dữ liệu, độ phân tán phần dư, độ dốc LUT và độ nhất quán giữa các cặp. Chỉ giữ đặc trưng giúp dự báo lỗi trên tập chọn tham số.
- [ ] Tách “màu chưa phủ” khỏi “độ tin cậy”. S2 và X1 cùng thiếu khoảng 5,1% nhưng MAE lần lượt 14,37 và 1,68. Nếu chỉ có một cặp và chưa đủ bằng chứng, hiển thị “Chưa kiểm tra trên cảnh khác”. Không tự quy đổi độ phủ thành phần trăm chính xác.
- [ ] Đo tỷ lệ bỏ sót ca MAE > 6 và cảnh báo nhầm ca MAE < 5. So với cảnh báo độ phủ hiện hành. Chỉ thêm cảnh báo mới nếu giảm bỏ sót mà không tăng cảnh báo nhầm.

### v1.10.5 – Chọn tham số, nội suy và loại sai lệch cục bộ

- [ ] Thử ngoại tuyến kích thước lưới 17, 25, 33. Thử lamSmooth trong {0.25, 0.5, 1, 2, 4}, lamPrior trong {0.005, 0.01, 0.02, 0.05} và 60, 80, 120 vòng. Chọn cấu hình theo cảnh giữ lại. Không chạy toàn bộ tổ hợp trên điện thoại.
- [ ] Khi có nhiều cặp, lần lượt giữ riêng mỗi cảnh. Loại mọi bản sao cùng cảnh khỏi tập học. Khi chỉ có một cặp, dùng cấu hình đã khóa ngoại tuyến. Giữ cấu hình kiểm tra chéo trùng với cấu hình tạo LUT cuối.
- [ ] So nội suy ba chiều hiện tại với nội suy tứ diện. Đồng bộ trọng số các đỉnh khi học, lutAt, tính lỗi, shader xem trước và xuất. Kiểm thử nút lưới, ranh giới sáu tứ diện, xám, màu cực trị, LUT đồng nhất và gradient liên tục.
- [ ] Nếu thay kích thước hoặc nội suy, lưu phiên bản định dạng, kích thước và phương pháp đọc. LUT cũ thiếu siêu dữ liệu luôn dùng cách đọc cũ. Nếu thiết bị không hỗ trợ, dùng đường dự phòng đã xác minh hoặc từ chối rõ ràng.
- [ ] Phát hiện biến đổi cục bộ bằng phần dư giữa điểm có màu đầu vào gần nhau ở các vùng khác nhau. Thử giảm trọng số ngoại lệ theo sai số bền vững. So riêng ảnh HDR, chỉnh da, vignette, grain và sharpen. Không hứa tái tạo hiệu ứng phụ thuộc vị trí bằng LUT toàn cục.
- [ ] Bật từng thay đổi riêng rồi thử kết hợp các phương án vượt kiểm tra. Ghi lại cả phương án thất bại. v1.10.3 đã thử làm mượt theo mật độ và ghi nhận kết quả kém hơn, nên giữ phương án này làm đối chứng.

### v1.11.0 – Clone Pro bằng bảng màu chuẩn

1. Tạo bảng PNG 33³ gồm 35.937 ô. Đề xuất 192 × 188 ô, mỗi ô 16 × 16 px, ảnh 3072 × 3008 px. Dùng 159 ô dư cho mốc định vị, màu lặp và kiểm tra trung tính. Lưu sơ đồ riêng kèm phiên bản.
2. Với r, g, b từ 0 đến 32, chỉ số ô bằng r + 33g + 1089b. Cột bằng phần dư khi chia 192, hàng bằng phần nguyên. Mã hóa mỗi kênh bằng round(255 × chỉ số kênh / 32). Ghi rõ thứ tự kênh và ánh xạ về bố cục PNG LUT nội bộ. Kiểm tra riêng đỏ, lục, lam để bắt đảo trục.
3. Xuất biến thể ICC sRGB và Display P3 riêng. Hướng dẫn giữ nguyên kích thước, tắt tự động cân sáng, chỉnh theo khuôn mặt, HDR, viền tối, grain, nén và đổi gamut. Chỉ bật một bộ lọc cố định. Không suy đoán P3 khi hồ sơ màu bị mất.
4. Khi nhập lại, xác minh mốc, hướng, kích thước, cấu hình màu và clipping. Đo trung vị vùng tâm 8 × 8 của mỗi ô. Ghi độ phân tán và sai khác giữa các ô lặp. Nếu ảnh bị crop, biến dạng hoặc xử lý cục bộ vượt mức đã hiệu chuẩn, yêu cầu xuất lại và giữ LUT cũ.
5. Đưa tọa độ đầu vào và đầu ra về cùng không gian làm việc. Xử lý sai khác giữa mức 8 bit thực và nút lý tưởng. Bảng sRGB không đủ để xác nhận toàn gamut P3. Không công bố độ chính xác ở vùng chưa đo.
6. Đảo thứ tự ô trong bảng kiểm thứ hai và dùng màu lệch nửa bước lưới. Nếu cùng màu cho kết quả thay đổi theo vị trí, cảnh báo bộ lọc phụ thuộc nội dung. Đối chiếu thêm ảnh tự nhiên được xử lý trực tiếp bởi ứng dụng nguồn.
7. Thử bảng đồng nhất trước, sau đó bảy LUT chuẩn, LUT chưa thấy, PNG lưu lại, JPEG và ảnh bị resize. Với dữ liệu hỏng phải từ chối an toàn. Chỉ lưu thành bộ màu mới sau khi người dùng xem trước và xác nhận.

### v1.11.1 – Xác nhận và phát hành có kiểm soát

- [ ] Giữ bộ giải v1.10.3 làm dự phòng. Cờ bật riêng cho cân bằng mẫu, bộ giải mới, nội suy, cảnh báo và Pro. Không tự huấn luyện lại LUT đã lưu.
- [ ] Chạy kiểm tra nhanh mỗi thay đổi, bộ đầy đủ trước phát hành. Người đánh giá độc lập xem các ca lệch nhất, báo cáo hiệu năng và hình ảnh so sánh.
- [ ] Thử nội bộ trước, sau đó mở dần 5%, 25%, 100% khi có đủ dữ liệu và quyền triển khai. Nếu không có đo từ xa, dùng nhóm thử nghiệm tự nguyện. Không tải ảnh cá nhân lên máy chủ để đo.
- [ ] Nếu có hồi quy, tắt riêng thay đổi gây lỗi, khôi phục cách tạo LUT cũ, giữ khả năng đọc LUT mới và dữ liệu gốc. Thử quy trình quay lại trên bản sao trước khi phát hành.

## 5. Bằng chứng cần có cho từng lần duyệt

Lưu bản kê dữ liệu, cấu hình, commit, thông tin máy, lệnh tái lập, kết quả thô, ảnh đối chứng được phép sử dụng và báo cáo so sánh. Không đưa ảnh riêng tư vào Git. Mỗi dòng đo cần có mã cảnh, LUT, chiều học, số cặp, chế độ, seed, phiên bản, MAE, sai số theo vùng, tỷ lệ chưa phủ, thời gian, bộ nhớ và trạng thái.

| Hạng mục | Bằng chứng cần đính kèm | Hiện trạng |
|---|---|---|
| Tái lập v1.10.3 | Kết quả thô cùng môi trường | Chờ chạy |
| Nhanh / Nâng cao / Pro | Bảng chín tiêu chí riêng từng chế độ | Chưa chấm |
| Không suy giảm | So sánh toàn bộ mục 3, liệt kê mọi ca xấu đi | Chưa xác nhận |
| An toàn dữ liệu | Mở LUT cũ, hủy, lưu lỗi và quay lại bản cũ | Chưa thử |
| Phát hành | Người duyệt, phạm vi được phép công bố, phương án quay lại | Chưa duyệt |

**Quyết định hiện tại** là giữ nguyên v1.10.3. Việc đưa kế hoạch lên GitHub không thay đổi thuật toán và không xác nhận mức 9/10.
