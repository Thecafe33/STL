# Đề xuất tối ưu STL – See The Light

**Ngày đánh giá** 20/12/2026 · **Mã nguồn** [Thecafe33/STL · 1.9.6 · 5b3424d](https://github.com/Thecafe33/STL/tree/5b3424d44665f13619965adc3cb2c5e73af3dd53) · **Phạm vi** PWA và Android

**Xem nhanh phần giao diện** · [Mục 13–21](#đánh-giá-giao-diện-và-thao-tác-trên-điện-thoại) gồm các tình huống dễ mất màu đã lưu, chỉnh nhầm khi zoom và ghi đè thông số khi chuyển chế độ. Cuối phần có [bảng kiểm tra trên thiết bị](#kiểm-tra-giao-diện-trước-và-sau-khi-thay-đổi).

## Nên làm gì trước?

Ưu tiên để người dùng **lưu đúng ảnh, giữ được phiên chỉnh và nhận đúng màu đã xem**. STL đã có 40 bộ màu, chỉnh theo lô, camera và nhiều công cụ AI chạy trên máy. Ba thay đổi có ích nhất cho đợt tiếp theo là xác nhận kết quả ghi từng ảnh, giữ phiên hiện tại khi mở tệp mới thất bại và tách Tông nền theo nguồn ảnh. Cần kiểm tra riêng khóa ký trước khi phát hành APK rộng rãi.

| Ưu tiên | Hạng mục | Bằng chứng | Kết quả cần đạt |
|---|---|---|---|
| P0 | 01. Lưu ảnh | Mô phỏng lỗi ghi | Báo đúng số ảnh đã lưu, cho thử lại ảnh lỗi |
| P0 | 02. Chuyển ảnh sang video | Tái hiện bằng kiểm thử logic | Mở thất bại vẫn giữ nguyên cả lô |
| P0 trước phát hành | 03. Ký APK | Cấu hình dự án | Xác nhận khóa riêng và đường nâng cấp |
| P1 | 04. Màu khi chỉnh chung | Tái hiện bằng kiểm thử logic | Từng ảnh giữ đúng Tông nền |
| P1 | 05. Ảnh lớn | Mô phỏng giới hạn GPU | Mọi ảnh đầu vào đều nằm trong giới hạn |
| P1 | 06. Dùng offline | Đối chiếu tệp và mô phỏng bộ nhớ đệm | Đủ 40 bộ màu và chỉ dọn dữ liệu của STL |
| P1 | 07. Xuất khi AI đang chạy | Đọc luồng xử lý | Ảnh xuất có đủ hiệu ứng đã chọn |
| P1 | 08. Máy không chạy được WebGL2 | Quan sát trên GitHub Pages | Có hướng xử lý rõ, không để nút bấm vô tác dụng |
| P2 | 09–12. Camera, video, giao diện và phát hành | Đọc mã và đề xuất sản phẩm | Giảm thao tác, giảm tải bộ nhớ và dễ phát hiện lỗi lặp lại |

P0 nên xử lý trước đợt phát hành liên quan. P1 nên kiểm tra trong đợt tối ưu kế tiếp. P2 có thể làm từng phần sau khi có số đo trên máy thật.

## 01. Chỉ báo thành công sau khi ghi ảnh xong

**Đã tái hiện.** Mô phỏng Android từ chối cả hai lần ghi vì hết chỗ. Ứng dụng hiện hai thông báo lỗi rồi kết thúc bằng “Đã lưu 2 ảnh vào Thư viện (STL)”. Người dùng có thể đóng phiên chỉnh vì nghĩ rằng ảnh đã được lưu.

**Nguyên nhân.** `saveToGallery()` trả về một Promise nhưng `download()` không đợi kết quả. Hàm `save()` tự xử lý lỗi và `saveAll()` luôn dùng tổng số ảnh ban đầu để báo thành công. Đợi cố định 350 ms giữa hai ảnh không xác nhận được kết quả ghi.

**Đề xuất**

- Đợi Android xác nhận `saveEnd`. Trả về trạng thái thành công, lỗi hoặc hủy của từng ảnh. Chỉ đưa tệp hợp lệ vào danh sách chia sẻ.
- Giữ nguyên phiên chỉnh và đưa ra hành động “Thử lại ảnh 2” nếu chỉ ảnh đó lỗi. Trên web, nếu trình duyệt chỉ xác nhận thao tác tải, dùng câu “Đã gửi yêu cầu tải xuống”.
- Dùng cùng quy tắc cho video xuất qua web và các đường lưu dự phòng của camera.

**Kiểm tra sau sửa.** Thử 0/2, 1/2 và 2/2 ảnh lưu thành công, hủy khi phóng to, ghi chậm trên 350 ms và thử lại. Không tạo bản sao của ảnh đã lưu thành công.

[Mã lưu theo lô](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2341-L2367) · [Xuất ảnh](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2498-L2507) · [Hàng đợi Android](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/native.js#L18-L34)

## 02. Giữ phiên chỉnh đến khi video mới mở thành công

**Đã tái hiện.** Khởi đầu với hai ảnh và ảnh thứ hai đang được chọn. Khi mô phỏng trình duyệt thiếu WebCodecs, app báo không hỗ trợ video nhưng số ảnh trong lô đã về 0. Tệp gốc trên thiết bị vẫn còn. Phần bị ảnh hưởng là phiên chỉnh trong app.

**Đề xuất.** Kiểm tra khả năng phát và tạo khung xem trước của video trong trạng thái tạm. Chỉ thay phiên hiện tại sau khi thành công. Nếu có lỗi, giải phóng phần tử video và URL tạm, giữ nguyên ảnh, thông số, lịch sử và vị trí đã chọn. Khi chọn lẫn ảnh và video, cho người dùng chọn loại muốn mở vì mã hiện ưu tiên video đầu tiên.

**Kiểm tra sau sửa.** Chỉnh hai ảnh khác nhau, chọn ảnh thứ hai rồi mở MP4 hỏng, video không được hỗ trợ và một video hợp lệ. Hai trường hợp lỗi phải cho phép tiếp tục hoàn tác trên từng ảnh cũ.

[Chọn tệp](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2112-L2128) · [Khởi tạo video](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L1935-L1966)

## 03. Kiểm tra khóa ký trước khi phân phối APK

**Đã xác nhận từ cấu hình.** Bản release có thể dùng khóa chung nằm trong kho công khai nếu thiếu cấu hình khóa riêng. README ghi rõ đây là lựa chọn để thuận tiện khi cập nhật. Chưa xác minh chứng thư của APK đã phát hành hoặc cấu hình bí mật trên GitHub, nên chưa kết luận APK hiện tại dùng khóa nào.

**Đề xuất.** Tách bản thử nghiệm và bản phân phối. Với bản phân phối, yêu cầu khóa riêng, dừng quy trình nếu thiếu thông tin và đối chiếu dấu vân tay chứng thư trước khi công bố. Nếu bản đang dùng đã ký bằng khóa chung, cần thử nâng cấp và chuẩn bị phương án giữ dữ liệu cục bộ trước khi thay khóa. Không nên mặc định người dùng có thể cài đè.

**Kiểm tra sau sửa.** Bản phân phối thiếu khóa phải dừng trước bước phát hành. Thử nâng cấp từ APK đang được tải xuống trên thiết bị thử nghiệm có bộ màu và dáng tự lưu.

[Cấu hình ký](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/android/app/build.gradle#L26-L39) · [Quy trình đóng gói](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/.github/workflows/android.yml#L40-L66) · [Hướng dẫn bảo vệ khóa của Android](https://developer.android.com/studio/publish/app-signing#secure-key)

## 04. Giữ Tông nền riêng khi chỉnh chung

**Đã tái hiện ở mức logic.** Ảnh gốc từ camera STL có thể cần Tông nền 100, ảnh đã qua STL dùng 0. Ở lần mở đầu, app đặt theo nguồn. Sau khi cả hai ảnh đều có trạng thái chỉnh, chế độ Chung sao chép toàn bộ `adjust`, làm ảnh thứ hai nhận giá trị 100 dù người dùng chỉ muốn chỉnh tương phản.

**Đề xuất.** Loại `adjust.base` khỏi tập thông số đồng bộ mặc định. Khi ghép các thông số chung vào ảnh đích, giữ giá trị Tông nền hiện có của ảnh đó. Nếu muốn cho phép áp Tông nền lên cả lô, thêm lựa chọn rõ ràng.

**Kiểm tra sau sửa.** Mở một ảnh `_goc.jpg` và một ảnh đã xuất từ STL, chuyển qua cả hai, đổi độ sáng ở chế độ Chung rồi hoàn tác. Độ sáng phải đồng bộ trong khi Tông nền vẫn lần lượt là 100 và 0.

[Đồng bộ thông số](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L1990-L2009) · [Nhận nguồn và khởi tạo ảnh](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2010-L2042)

## 05. Xử lý ảnh vượt giới hạn GPU và giảm bộ nhớ khi mở nhiều ảnh

**Đã kiểm tra đường truyền kích thước.** Với ảnh giả lập 10.000 × 7.500 px và GPU giới hạn 8.192 px, khi xuất Facebook cạnh dài 2.048 px, app tạo khung dựng rộng 6.144 px nhưng vẫn chuyển ảnh nguồn rộng 10.000 px vào `setImage()`. Đây là rủi ro khi tải ảnh lên GPU. Chưa quan sát kết quả điểm ảnh trên GPU thật.

**Đề xuất**

- Dùng lại cách thu nhỏ đang có ở phần xem ảnh khi phóng to. Nếu phải giữ chi tiết vùng cắt, cắt từ ảnh gốc trước hoặc xử lý từng vùng, đồng thời quy đổi đúng tọa độ mặt nạ và điểm lấy nét.
- Chỉ giữ ảnh xem trước và tệp gốc cho ảnh chưa xem trong lô. Giải mã đủ độ phân giải khi cần và giải phóng sau khi xuất. Năm ảnh 50 MP ở dạng RGBA 8 bit tương đương khoảng 1 GB dữ liệu chưa nén nếu cùng tồn tại. Đây là ước tính, chưa phải mức RAM đo được.
- Dọn tài nguyên WebGL trong `finally` để lỗi nén và thao tác hủy cũng giải phóng bộ nhớ.

**Kiểm tra sau sửa.** Thử ảnh dưới, bằng và vượt giới hạn GPU. Xuất ảnh đơn và lô năm ảnh, kiểm tra cả bốn góc, màu, vùng cắt, ảnh trống và mức RAM sau nhiều lần hủy.

[Ảnh xem trước](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L1826-L1835) · [Luồng xuất](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2441-L2475) · [Tải ảnh lên GPU](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/gl.js#L844-L861) · [Giải mã ảnh](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/image-io.js#L48-L59)

## 06. Bảo đảm bản web dùng được đầy đủ khi mất mạng

**Đã đối chiếu.** Danh mục có 40 bộ màu. Danh sách cài sẵn của PWA thiếu 12 tệp LUT, tương ứng với **P4-2, P4-3, I2, I3, I4, J1, J2, J3, J4, OTTD8, Daz1 và Kun1**. Các tệp đều có trên GitHub. Bản web có thể lưu thêm khi tải thành công qua mạng, nên tình huống cần chú ý là người dùng ngắt mạng ngay sau cài hoặc cập nhật. Công cụ đóng gói Android đã quét bổ sung thư mục màu.

**Đã mô phỏng.** Khi kích hoạt phiên bản mới, service worker xóa cả cache thử nghiệm `another-app-v1` cùng origin. Ứng dụng khác dùng chung tên miền có thể mất dữ liệu offline.

**Đề xuất.** Sinh danh sách tài nguyên từ `looks.json`, bao gồm LUT phụ và đường cong theo vùng. Thêm kiểm tra tự động khi thiếu tệp. Chỉ xóa cache phiên bản cũ do STL tạo, tách riêng cache AI. Hiển thị “Sẵn sàng dùng offline” sau khi kiểm tra đủ tài nguyên cốt lõi và báo trạng thái riêng của các mô hình AI.

**Kiểm tra sau sửa.** Cài mới, ngắt mạng sau khi app báo sẵn sàng, mở lại và xuất thử toàn bộ 40 bộ màu. Lặp lại sau khi cập nhật. Cache AI và cache thử nghiệm của ứng dụng khác phải được giữ nguyên.

[Danh mục màu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/looks/looks.json) · [Cài và dọn cache](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/sw.js#L5-L24) · [Công cụ đóng gói](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/tools/build-www.mjs#L6-L10)

## 07. Đảm bảo ảnh lưu khớp hiệu ứng AI đã chọn

**Rủi ro từ mã nguồn.** Khi lưu một ảnh, app gọi thẳng `save()`. Khi lưu theo lô, `waitAi()` chờ phân vùng và khuôn mặt. Hàm này chưa chờ đầy đủ độ sâu xóa phông và dựng ánh sáng studio. Nếu bấm lưu sớm, dữ liệu cần thiết cho hiệu ứng có thể chưa sẵn sàng.

**Đề xuất.** Dùng chung một bước chuẩn bị xuất cho ảnh đơn và ảnh theo lô. Chờ đúng các hiệu ứng đang bật trên đúng ảnh. Nếu AI thất bại, cho chọn thử lại hoặc chủ động lưu thiếu hiệu ứng, đồng thời ghi rõ hiệu ứng bị bỏ qua.

**Kiểm tra sau sửa.** Làm chậm từng tác vụ AI, bật hiệu ứng rồi bấm Lưu ngay. So sánh với bản lưu sau khi xử lý xong. Kiểm tra thêm trường hợp chuyển ảnh giữa chừng và hủy khi đang đợi.

[Điều phối lưu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2327-L2355) · [Dữ liệu hiệu ứng khi xuất](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2468-L2475) · [Độ sâu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L3078-L3105) · [Studio](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L3191-L3222)

## 08. Xử lý rõ ràng khi WebGL2 không khởi tạo được

**Đã quan sát trên [GitHub Pages](https://thecafe33.github.io/STL/).** Trong trình duyệt thử nghiệm, STL hiện “Thiết bị không hỗ trợ WebGL2” nhưng vẫn hiển thị Chọn ảnh / video, Chụp ảnh và các tab. Mã khởi tạo dừng trước khi gắn sự kiện cho những nút này. Lỗi khởi tạo bộ vẽ khác cũng có thể bị gộp vào cùng thông báo. Kết quả này chỉ phản ánh môi trường thử nghiệm.

**Đề xuất.** Hiển thị một màn hình có nút Thử lại và hướng dẫn cho trình duyệt tương thích. Ẩn hoặc vô hiệu hóa công cụ chưa khả dụng. Phân biệt lỗi không có WebGL2, lỗi biên dịch shader và lỗi mất ngữ cảnh GPU. Cân nhắc chế độ xem, cắt và xoay cơ bản bằng Canvas 2D nếu có nhiều thiết bị bị ảnh hưởng.

**Kiểm tra sau sửa.** Thử trên thiết bị có WebGL2, trình duyệt tắt WebGL2 và tình huống mất ngữ cảnh giữa phiên. Không để người dùng bấm vào thao tác chưa hoạt động.

[Khởi tạo ứng dụng](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L3312-L3355) · [Khởi tạo WebGL2](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/gl.js#L693-L710)

## 09. Giữ đúng thông số của từng lần chụp

Camera lưu các ảnh gốc trong một danh sách. Khi người dùng rời camera, app truyền một bộ thông số đang chọn cho cả danh sách. Trình sửa nhận tối đa năm ảnh đầu. Nếu chụp liên tiếp bằng nhiều bộ màu, ảnh mở lại trong trình sửa có thể khác với ảnh đã lưu ngay khi chụp. Đây là vấn đề khi chuyển sang trình sửa, chưa có bằng chứng ảnh đã lưu trong Thư viện bị mất.

**Đề xuất.** Gắn bộ màu, cường độ, tông da, Tông nền và trạng thái xử lý của máy vào từng lần chụp. Mở ở chế độ Riêng nếu thông số khác nhau. Khi chụp trên năm ảnh, cho chọn ảnh cần chỉnh hoặc chia thành các lượt. Theo dõi cả ảnh còn đang xử lý khi người dùng bấm Quay lại.

**Kiểm tra trên Android.** Chụp sáu ảnh, chuyển từ S1 sang Icam giữa chừng, đổi ống kính rồi quay lại ngay sau lần chụp cuối. Đối chiếu số ảnh đã lưu, số ảnh được chọn để chỉnh và màu của từng ảnh.

[Chụp trên Android](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/camera-ui.js#L754-L770) · [Rời camera](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/camera-ui.js#L1162-L1176) · [Nhận ảnh vào trình sửa](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L1644-L1652)

## 10. Giảm bộ nhớ và làm rõ giới hạn xuất video

Trên web, bộ đọc nạp toàn bộ tệp, giữ các mẫu nén và ghép video đầu ra trong bộ nhớ. Giới hạn tệp đầu vào 800 MB không phản ánh hết lượng RAM cần. Với âm thanh không phải AAC, đường xuất web thông báo mất tiếng rồi tiếp tục.

**Đề xuất.** Giữ đường xuất Media3 trên Android khi khả dụng. Với web, ưu tiên đọc theo phần, giới hạn số mẫu giữ trong bộ nhớ và đóng bộ giải mã, bộ mã hóa, tài nguyên GPU cả khi lỗi hoặc hủy. Cho người dùng xác nhận trước khi xuất video mất tiếng. Gợi ý tùy chọn 720p khi máy không đáp ứng 1080p.

**Kiểm tra.** Thử video dọc có xoay, 30/60 fps, AAC và âm thanh không được hỗ trợ. Hủy ở giữa, xuất lần nữa và kiểm tra thời lượng, tiếng khớp hình, hướng video, RAM cao nhất và thời gian xuất.

[Đọc tệp](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/video.js#L28-L54) · [Mã hóa và ghép video](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/video.js#L96-L165) · [Chọn cách xuất](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2409-L2438)

## 11. Giúp người dùng tìm màu nhanh và khôi phục bản chỉnh

- **Màu yêu thích và dùng gần đây.** Thêm hai nhóm ở đầu danh sách 40 bộ màu. Giữ thứ tự nhóm hiện có, cho ghim và bỏ ghim ngay trên thẻ. Đo số lần vuốt để tìm lại một màu đã dùng.
- **Bản nháp trên máy.** Lưu thông số, vùng cắt và thông tin nhận diện ảnh trong bộ nhớ cục bộ. Nếu không còn quyền mở ảnh, yêu cầu chọn lại ảnh tương ứng. Cho phép xóa bản nháp và tránh lưu bản sao ảnh gốc nếu chưa được người dùng chọn.
- **Trước khi lưu.** Hiện kích thước cuối, không gian màu, số ảnh bị cắt lại và hiệu ứng còn đang chạy. Nếu có năm ảnh nhưng chỉ hai ảnh cần đổi khung, chỉ rõ hai ảnh đó.

[Danh sách màu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L585-L633) · [Lịch sử](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L237-L259) · [Bảng xuất](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2150-L2207)

## 12. Đồng bộ phiên bản và kiểm thử trước phát hành

Tại thời điểm đánh giá, mã nguồn là **1.9.6**, còn [thẻ apk-latest](https://github.com/Thecafe33/STL/blob/apk-latest/package.json) ghi **1.9.4**. Hai commit 1.9.5 và 1.9.6 có chỉ dẫn `[no apk]`. [Lần chạy tự động của 1.9.6](https://github.com/Thecafe33/STL/actions/runs/50441166096) được bỏ qua theo cấu hình. Cả JavaScript và camera Android vẫn ghi EXIF Software là **STL 1.4.0**. Việc đọc lại JPEG mẫu cũng cho kết quả này.

**Đề xuất**

- Lấy phiên bản từ một nguồn khi đóng gói. Hiện phiên bản ứng dụng và mã bản dựng trong mục Giới thiệu. Duy trì khả năng nhận diện ảnh cũ qua tiền tố STL.
- Tách kiểm thử khỏi tác vụ phát hành APK để commit có `[no apk]` vẫn chạy kiểm tra. Bắt đầu bằng ba lỗi đã tái hiện ở mục 01, 02, 04 và kiểm tra đủ tài nguyên ở mục 06.
- Tách dần chức năng lưu, quản lý lô ảnh và điều phối AI ra khỏi `js/app.js`. Viết kiểm thử bảo vệ hành vi trước khi di chuyển từng phần.
- Dùng một bộ ảnh tham chiếu gồm da người, lá xanh, trời, vùng sáng, thiếu sáng, sRGB và P3. So sánh các hiệu ứng tương ứng giữa trình sửa web, camera Android và video. Ghi riêng khác biệt có chủ đích, chẳng hạn Icam trên video.

[Phiên bản](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/package.json) · [Quy trình APK](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/.github/workflows/android.yml#L1-L23) · [EXIF web](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/image-io.js#L99-L105) · [EXIF Android](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L836-L841)

## Đánh giá giao diện và thao tác trên điện thoại

**Ưu tiên bảo vệ công sức chỉnh ảnh.** Giữ phong cách kính mờ, các thẻ xem trước trên chính ảnh đang chỉnh, nút thu gọn bảng và cách giữ để so sánh. Nên sửa trước những thao tác có thể làm thay đổi ảnh hoặc mất màu đã lưu mà người dùng khó nhận ra.

| Thứ tự | Vấn đề | Thay đổi đề xuất | Căn cứ |
|---|---|---|---|
| P0 · 13 | Màu tự ghép có thể biến mất | Phân biệt lưu màu với xuất ảnh, cho chọn màu cần thay | Đã mô phỏng |
| P1 · 14 | Chụm để zoom có thể làm thay đổi ảnh | Tách thao tác một ngón và hai ngón | Đã mô phỏng |
| P1 · 15 | Chuyển sang Chung ghi đè chỉnh sửa riêng | Báo phạm vi và cho hoàn tác cả lô | Đã mô phỏng |
| P1 · 16 | Nút Hoàn tác đã ẩn vẫn có thể nhận chạm | Tắt tương tác khi thông báo biến mất | Mô phỏng và đối chiếu CSS |
| P1 · 17 | Chọn khung xuất xong vẫn phải tìm lại nút Lưu | Giữ nút xuất ở màn Cắt, cho cuộn bảng khi xoay ngang | Mô phỏng và tính từ CSS |
| P1 · 18 | Lối tắt camera có thể bị màn chào che | Mở thẳng vào camera, đơn giản hóa hàng nút trên | Đọc mã và tính từ CSS |
| P2 · 19 | Khó tìm màu hoặc công cụ AI | Thêm lưới màu theo nhóm và nhãn AI | Đề xuất thiết kế |
| P2 · 20 | Chữ phụ mờ, gợi ý dài, thanh chỉnh thiếu tên | Tăng độ rõ và hỗ trợ trình đọc màn hình | Tính từ CSS và đọc mã |
| P2 · 21 | Trạng thái AI thiếu nhất quán | Phân biệt tải mô hình, xử lý ảnh và lỗi | Đọc mã |

**Cách hiểu kết quả.** Các mô phỏng chạy hàm JavaScript của STL với dữ liệu, sự kiện chạm và bộ nhớ giả lập. Các con số về kích thước và màu chữ là ước tính theo CSS. Trình duyệt thử nghiệm dừng ở thông báo WebGL2 nêu tại mục 08. Chưa xác nhận bố cục hoàn chỉnh trên điện thoại, độ mượt hay tần suất người dùng gặp các vấn đề này.

### 13. Tách rõ “Lưu màu” và “Xuất ảnh”

Sau khi ghép màu từ ảnh mẫu, người dùng nhìn thấy nút **Lưu** cạnh màu tạm. Nút xuất ảnh ở thanh trên cũng có tên trợ năng **Lưu**. Hai hành động này có kết quả khác nhau. Màu tạm bị bỏ khi chuyển ảnh, còn xuất ảnh chỉ tạo tệp ảnh.

**Hai tình huống đã tái hiện**

- Đã có tám màu tự ghép. Lưu “Ghép 9” làm “Ghép 1” biến mất khỏi danh sách và bộ nhớ. App chỉ báo đã lưu màu mới.
- Khi mô phỏng bộ nhớ từ chối ghi, app vẫn báo đã lưu “Ghép 3”. Giao diện có ba màu nhưng khi đọc lại chỉ còn hai.

**Thay đổi đề xuất**

| Tình huống | Nội dung hiển thị | Thao tác |
|---|---|---|
| Vừa ghép xong | Màu tạm · Chưa lưu | **Lưu màu** bên cạnh, **Xuất ảnh** ở thanh trên |
| Đã có 8 màu | Đã lưu 8/8 màu. Chọn một màu để thay thế. | **Chọn màu** hoặc **Giữ màu tạm** |
| Chọn màu cũ | Thay “Nắng chiều” bằng màu mới? | Xem hai mẫu cạnh nhau, **Thay thế** hoặc **Hủy** |
| Ghi thất bại | Chưa lưu được màu. Màu tạm vẫn còn trong phiên này. | **Thử lại** hoặc **Quản lý màu** |

Chỉ cập nhật danh sách và bỏ trạng thái tạm sau khi ghi thành công. Khi đổi ảnh, giữ màu tạm trong phiên nếu có thể. Nếu bắt buộc phải bỏ, cho người dùng cơ hội lưu trước.

**Đạt khi** đóng rồi mở lại vẫn còn đúng các màu đã xác nhận lưu. Từ chối thay thế hoặc ghi lỗi phải giữ nguyên cả tám màu cũ.

[Nút lưu màu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/index.html#L131-L146) · [Giới hạn và cách lưu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L343-L374) · [Ghi bộ nhớ](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L195-L198)

### 14. Tránh chỉnh nhầm khi chụm hai ngón để zoom

Khi công cụ đang cho phép chạm lên ảnh, ngón đầu tiên kích hoạt chỉnh sửa ngay lúc đặt xuống. Đến ngón thứ hai, app mới chuyển sang zoom. Trong mô phỏng, hàm xử lý đốm, lấy nét hoặc đổi hướng đèn đều được gọi trước hàm zoom tùy chế độ. Kết quả trên ảnh còn phụ thuộc vị trí chạm và kết quả nhận diện.

| Cử chỉ | Hành vi đề xuất |
|---|---|
| Chạm rồi thả một ngón | Xác nhận chỉnh đốm hoặc lấy nét tại điểm hợp lệ |
| Kéo một ngón khi chỉnh đèn | Xem trước hướng chiếu, xác nhận khi thả |
| Đặt ngón thứ hai | Hủy thay đổi tạm của ngón đầu, chuyển sang zoom và di chuyển ảnh |
| Nhấc một ngón sau khi zoom | Chờ nhấc hết tay trước khi nhận lệnh chỉnh mới |

Hiện nhãn ngắn khi công cụ thay đổi ý nghĩa của thao tác chạm, chẳng hạn **Chạm để lấy nét** hoặc **Kéo để chỉnh đèn**. Giữ sẵn nút so sánh cạnh thông số vì thao tác giữ ảnh để xem gốc không hoạt động ở một số chế độ này.

**Đạt khi** zoom trên mắt, vùng da và rìa chủ thể không đổi số đốm, điểm nét, hướng đèn hay lịch sử hoàn tác. Thử cả trường hợp hai ngón đặt xuống lệch nhau.

[Nhận cử chỉ](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2597-L2671) · [Chỉnh đốm](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2831-L2852) · [Đặt điểm nét](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2918-L2925)

### 15. Cho biết thao tác đang áp dụng lên ảnh nào

**Đã mô phỏng.** Hai ảnh có Phơi sáng lần lượt +20 và −30. Chọn ảnh 1, bật Chung rồi trở lại Riêng. Ảnh 2 vẫn ở +20. Trở lại Riêng chỉ ngừng đồng bộ từ thời điểm đó.

- Đổi nhãn thành **Ảnh này** và **Cả 5 ảnh** theo số lượng thực tế. Hiện **Ảnh 2/5** cạnh ảnh đang chọn. Khi cắt hoặc lấy nét, ghi rõ phạm vi riêng của thao tác đó.
- Nếu những ảnh còn lại có thiết lập khác, hỏi một lần trước khi ghi đè. Ví dụ “Áp màu và thông số của ảnh 2 cho 4 ảnh còn lại? Khung cắt và điểm nét giữ nguyên.”
- Sau khi áp dụng, cho **Hoàn tác cả lô** để khôi phục thông số riêng của từng ảnh. Nếu các ảnh còn mặc định, có thể áp dụng ngay kèm hoàn tác.
- Nút × của ảnh đang chọn có kích thước 18 × 18 px trong ô 38 × 38 px. Tách **Bỏ khỏi lượt** thành nút riêng có tên rõ, tránh nới vùng × đè lên vùng chọn ảnh. Giữ đường hoàn tác nhanh.

**Đạt khi** thao tác hàng loạt có thể đảo ngược một lần về đúng từng ảnh, kể cả Tông nền ở mục 04. Bỏ ảnh khỏi lượt không bị hiểu là xóa tệp gốc.

[Chuyển chế độ và bỏ ảnh](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2057-L2110) · [Kích thước dải ảnh](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L404-L437)

### 16. Đóng hẳn thông báo sau khi hết hạn

Sau khi bỏ ảnh, thông báo có nút **Hoàn tác** trong 5 giây. Kiểm tra trình xử lý hết hạn cho thấy app bỏ lớp `show` và giữ `has-action`. CSS vẫn cho phần tử trong suốt nhận chạm. Do thông báo nằm sát đáy, nó có thể chặn một phần thanh tab hoặc nhận thao tác ngoài ý muốn. Vị trí chồng chính xác cần thử trên máy thật.

**Đề xuất.** Chỉ cho nhận chạm khi thông báo đang hiện. Ngay lúc đóng, tắt tương tác và loại nút cũ khỏi thứ tự bàn phím. Đặt thông báo có hành động phía trên thanh điều hướng. Với lỗi nhập liệu như trùng tên màu, hiện lỗi ngay dưới ô tên vì lớp hộp thoại đang nằm trên lớp thông báo.

**Đạt khi** sau khi thông báo biến mất, chạm đúng vị trí nút cũ chỉ tác động đến điều khiển đang nhìn thấy. Nhập tên màu đã tồn tại thì lỗi vẫn đọc được và sửa được ngay trong hộp thoại.

[Hàm thông báo](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L200-L210) · [Đổi tên màu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L411-L420) · [CSS thông báo](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L170-L171) · [Nút hoàn tác](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L434-L437)

### 17. Giữ nút xuất ngay tại bước chỉnh khung

**Đã mô phỏng.** Với ảnh 4:3, chọn TikTok 9:16 lần đầu chỉ chuyển sang tab Cắt. Lời nhắc bấm Lưu lần nữa biến mất sau 3,5 giây với ảnh đơn. Người dùng dễ bỏ lỡ vì đang căn khung hình.

**Luồng đề xuất**

1. Trong bảng xuất, hiện đúng kích thước sau xử lý. Với ảnh 4:3, dòng TikTok ghi **9:16 · 1080 × 1920 · Cần căn khung**.
2. Sau khi chọn, vào tab Cắt và giữ một thanh ngắn **TikTok 9:16** cùng hai nút **Hủy** và **Xuất ảnh**. Không yêu cầu chọn lại định dạng. Hủy sẽ phục hồi khung trước đó.
3. Nếu chỉ 2 trong 5 ảnh cần căn lại, đánh dấu hai ảnh đó. Cho chuyển nhanh tới ảnh tiếp theo và giữ nút **Xuất 5 ảnh**.
4. Kết thúc bằng kết quả thực tế, chẳng hạn **Đã lưu 4/5 ảnh** và **Thử lại ảnh 3**. Trên web áp dụng cách diễn đạt theo mục 01.

**Khi xoay ngang.** Tính theo kích thước CSS, bốn lựa chọn ảnh, tiêu đề và nút Hủy đã cần khoảng 421 px chiều cao trước khi tính cảnh báo, dòng chữ bị xuống hàng và tùy chọn chia sẻ. Màn hình cao 360 px chỉ còn khoảng 336 px sau lề tối thiểu. Bảng hiện chưa giới hạn chiều cao hay có vùng cuộn dọc riêng. Nên neo tiêu đề và nút Hủy, chỉ cuộn danh sách lựa chọn.

**Đạt khi** trên màn hình 800 × 360 và 844 × 390 px vẫn xem và chọn được mục đầu, mục cuối, nút Hủy. Bấm Quay lại hoặc Esc khi bảng mở sẽ đóng bảng trước và đưa tiêu điểm về nút đã mở bảng.

[Bảng xuất](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2150-L2207) · [Kích thước thực](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2210-L2221) · [Bố cục bảng](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L348-L360)

### 18. Mở được camera ngay khi cần chụp

**Lối tắt.** Khi mở bằng `?cam=1`, app hẹn mở camera sau 300 ms nhưng chưa chủ động đóng intro ở nhánh này. Lớp intro có `z-index` 9999, camera là 900. Nếu intro chạy bình thường và chưa được đóng, nó có thể che camera. Cần thử tình huống khởi động mới từ biểu tượng PWA.

**Đề xuất**

- Với lối tắt **Chụp ảnh**, bỏ qua intro từ đầu. Khi mở app bình thường lần đầu, giữ màn chào có nhận diện riêng và đưa **Chọn ảnh / video** cùng **Chụp ảnh** ra rõ ràng. Những lần sau ưu tiên vào màn thao tác. Cho phép xem lại intro trong phần giới thiệu.
- Khi chưa có ảnh, thẻ **Ghép màu** hiện trả về ngay nếu chưa có ảnh thu nhỏ. Nên dẫn người dùng qua hai bước **Chọn ảnh cần chỉnh** rồi **Chọn ảnh mẫu**. Nếu dùng ảnh mẫu có sẵn để minh họa màu, ghi rõ **Xem thử trên ảnh mẫu**.
- Trên Android có cả đèn và nút ống kính, hàng giữa có thể có sáu nút. Ở bề rộng 360 px, phần giữa theo lưới còn khoảng 240 px, trong khi bề rộng danh nghĩa của sáu nút và khoảng cách là khoảng 252 px trước khi co. Giữ tỉ lệ, đèn, hẹn giờ và **Thêm** ở hàng trên. Chuyển lưới và thông tin ống kính vào **Thêm**, đặt so dáng trong mục **Dáng**.
- Giữ nút chụp ở giữa và hai nút Icam, Tự sáng ở hai bên. Khi đóng dải màu, cho biết bộ màu đang dùng ngay tại nút **Màu**, ví dụ **Màu · S2**. Không dịch nút chụp khi đổi bộ màu.

**Đạt khi** lối tắt vào camera không cần bấm Bỏ qua. Thử trên máy có và không có đèn, từ chối quyền camera rồi thử lại, xoay máy và chuyển qua camera trước.

[Màn chào](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/index.html#L19-L36) · [Lối tắt](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L1666-L1685) · [Thẻ ghép màu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L598-L606) · [Nút camera](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/camera-ui.js#L109-L120) · [Lưới camera](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L961-L984)

### 19. Rút ngắn đường tìm màu và công cụ AI

| Khu vực | Điểm khó dùng | Đề xuất cụ thể |
|---|---|---|
| Màu | Trên điện thoại, thẻ rộng 66 px và cách nhau 8 px. Một màn hình 360 px chỉ xem được khoảng 4–5 thẻ cùng lúc trong 40 màu có sẵn. | Giữ dải vuốt để so màu kế nhau. Thêm **Tất cả** mở lưới theo nhóm, có **Yêu thích**, **Gần đây** và **Màu của tôi**. Quay lại dải vuốt đúng vị trí màu vừa chọn. |
| Chỉnh | Có 14 thông số. Thay đổi ngoài phần đang nhìn dễ bị bỏ sót. | Thêm **Đã chỉnh (3)** để lọc nhanh thông số đã đổi. Phân biệt giá trị do bộ màu áp sẵn và giá trị tự kéo. Cho đặt lại từng mục bằng nút dễ thấy bên cạnh số. |
| Tab ngôi sao | Chỉ có biểu tượng. Tên trợ năng hiện liệt kê Tông da và Xóa phông, trong khi có cả Phóng to, Làm đẹp, Ánh sáng. | Giữ ngôi sao và thêm chữ **AI**. Đặt tên trợ năng **Công cụ AI**. Thử thanh bốn mục **Màu · Chỉnh · AI · Cắt**. |
| Nâng cao | Ý nghĩa hai trục đổi giữa màu thường và Icam. | Giữ nhãn trục và giá trị hiện có khi kéo. Dùng nhất quán **Tông** cho trục dọc của Icam trong cả camera và trình sửa. |
| Cắt | Người dùng tìm dáng phải mở **Bố cục** rồi chuyển sang **Dáng**. | Đổi nút mở thành **Bố cục & dáng** nếu đủ chỗ. Nếu thiếu chỗ, dùng **Mẫu** kèm chú thích ở lần mở đầu. |

**Đạt khi** từ màn chỉnh, người mới tìm được Ánh sáng mà không phải thử từng tab, mở màu đã ghim trong tối đa hai lần chạm và xác định được thông số nào đã đổi mà không phải cuộn hết dải.

[Thẻ màu](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L142-L152) · [Các thông số](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L152-L168) · [Công cụ AI](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/index.html#L178-L185) · [Điều hướng](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/index.html#L300-L305) · [Nhãn nâng cao](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L699-L719)

### 20. Làm chữ dễ đọc hơn và hỗ trợ điều khiển không cần nhìn

**Độ tương phản.** Với giao diện sáng, phép tính phối màu chữ phụ trên nền bảng phủ 82% cho kết quả ước tính 3,53:1 trên ảnh đen và 4,20:1 trên ảnh trắng. Tăng độ đậm chữ phụ từ 58% lên 73% cho kết quả tương ứng 5,18:1 và 6,80:1 trong cùng mô hình. Đây là mức thử nghiệm cho tên màu và nhãn công cụ nhỏ, cần kiểm tra lại trên ảnh thật và ngoài trời. Giữ nguyên độ trong của bảng ở lần thử đầu để dễ so sánh.

**Gợi ý thao tác.** Dòng hướng dẫn lấy nét hiện dài khoảng 365 px khi đo bằng Roboto 12 px có tính phần đệm và viền. CSS bắt buộc một dòng, còn app chỉ hiển thị 2,5 giây, tối đa hai lần. Nên cho phép hai dòng với lề hai bên và hướng dẫn theo từng bước.

- Khi bật xóa phông, hiện **Chạm vào chủ thể để lấy nét**.
- Khi người dùng mở thước, hiện **Kéo hai mép để đổi vùng nét**.
- Thêm nút **Cách dùng** trong công cụ để có thể xem lại.

**Trợ năng.** Thanh vạch có hỗ trợ phím mũi tên, nhưng canvas cần tên theo thông số đang chọn và đơn vị. Ví dụ trình đọc màn hình nên đọc “Phơi sáng, cộng 20” hoặc “Cường độ S2, 80 phần trăm”. Với ô hai chiều, cung cấp hai điều khiển riêng cho người dùng trình đọc màn hình. Cho Enter và phím cách mở ghi chú màu, chuyển tiêu điểm vào hộp thoại khi mở và trả lại khi đóng.

**Đạt khi** không mất chữ ở bề rộng 320–360 px với cỡ chữ tăng, các tùy chọn đang bật nhận biết được bằng cả hình dạng và chữ, TalkBack đọc đúng tên và giá trị sau khi chuyển thông số.

[Màu nền và chữ](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L1-L30) · [Nền bảng](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/css/app.css#L175-L184) · [Gợi ý](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2510-L2519) · [Thanh kéo](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/ui/dial.js#L10-L40) · [Ô hai chiều](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/ui/xypad.js#L8-L26)

### 21. Cho biết AI đang tải, đang chạy hay đã hoàn tất

Phần tách chủ thể hỏi xác nhận tải, còn phần làm đẹp bắt đầu tải sau khi bấm nút có ghi dung lượng. Thanh tiến độ xử lý theo vùng dùng hiệu ứng thời gian ước tính. Nên thống nhất cách thông báo cho từng giai đoạn.

| Trạng thái | Ví dụ nội dung | Hành động |
|---|---|---|
| Chưa cài | Tải một lần để dùng offline · khoảng X MB | **Tải về** |
| Đang tải | Đang tải mô hình khuôn mặt · 6/13 MB | **Hủy** nếu quy trình có thể dừng |
| Đang xử lý | Đang đo chiều sâu · Bước 2/2 | Hiện trạng thái chờ ngay tại nút xuất |
| Không tìm thấy chủ thể | Không thấy người đủ rõ trong ảnh này | **Chọn ảnh khác** hoặc tiếp tục chỉnh tay |
| Mất mạng khi tải | Tải chưa xong. Ảnh đang chỉnh vẫn được giữ. | **Thử lại** |
| Hoàn tất | Đã áp ánh sáng Studio | Cho so sánh trước và sau |

Các số dung lượng trong ví dụ chỉ minh họa. Chỉ hiển thị số MB hoặc phần trăm khi đo được. Với tác vụ chưa dự đoán được thời gian, dùng tên bước và dấu hiệu đang hoạt động. Sau khi cài, cho xem danh sách mô hình đã tải cùng dung lượng trên máy.

[Tiến độ theo vùng](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L896-L921) · [Tải khuôn mặt](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2789-L2808) · [Tải tách vật](https://github.com/Thecafe33/STL/blob/5b3424d44665f13619965adc3cb2c5e73af3dd53/js/app.js#L2958-L2971)

### Kiểm tra giao diện trước và sau khi thay đổi

| Bối cảnh | Việc cần thử | Điều kiện đạt |
|---|---|---|
| 320 × 568 và 360 × 800, chữ lớn | Chọn AI, đọc gợi ý, đổi bộ màu, chỉnh năm ảnh | Không mất nhãn hay chạm nhầm vùng × |
| 390 × 844, ảnh chân dung | Chụm zoom khi đang xóa đốm, đổi nét và chỉnh đèn | Ảnh chỉ đổi mức zoom, không thêm lịch sử chỉnh |
| 800 × 360 và 844 × 390 | Mở bảng xuất, chọn 9:16, căn lại rồi hủy | Các nút nằm trong tầm thao tác, khung cũ được phục hồi |
| Máy tính bảng 1024 × 768 | Chọn màu ở cuối lưới, chuyển tab, quay lại | Màu đang áp dụng vẫn dễ tìm, ảnh không bị che |
| Android thật và PWA | Mở bằng lối tắt, từ chối quyền, thử lại và chụp | Có hướng xử lý, không bị kẹt ở màn chào |
| Mạng yếu hoặc bộ nhớ đầy | Tải AI, lưu màu thứ chín và xuất nhiều ảnh | Trạng thái phản ánh đúng kết quả, người dùng tiếp tục được công việc |

Đây là các kịch bản đề xuất để nghiệm thu. Nên đo thêm số lần chạm để tìm màu, số lần phải mở lại bảng xuất và số thao tác chỉnh ngoài ý muốn khi zoom. So sánh trước và sau trên cùng thiết bị, cùng ảnh và cùng điều kiện ánh sáng.

## Phạm vi kiểm chứng

- Đọc nhánh mặc định `claude/trusting-galileo-7w2gba` tại commit nêu ở đầu tài liệu. Các liên kết mã nguồn được cố định theo commit, riêng thẻ `apk-latest` có thể thay đổi theo thời gian.
- Dựng bản kiểm tra cục bộ từ tài nguyên web và các tệp Android liên quan. Chạy kiểm tra cú pháp JavaScript, đóng gói web bằng `npm run build:www` với 140 tệp khoảng 6,5 MB khi đã lấy đủ 40 LUT chính. Đây là kích thước bản kiểm tra, chưa tính mô hình AI tải riêng.
- Chạy các hàm JavaScript được trích từ mã nguồn với dữ liệu và cầu nối mô phỏng. Kiểm tra ghi và đọc lại ICC Display P3 cùng EXIF trên JPEG mẫu. Các phép thử này xác nhận luồng dữ liệu, chưa đo độ chính xác màu hiển thị.
- Trình duyệt thử nghiệm không khởi tạo được WebGL2. Chưa chạy APK trên điện thoại thật, chưa đo tốc độ chụp, nhiệt độ, RAM, thời lượng pin hoặc chất lượng AI. Nên kiểm tra trên một máy Android tầm trung và máy mục tiêu của STL trước khi quyết định ngưỡng hiệu năng.
