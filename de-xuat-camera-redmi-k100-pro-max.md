# STL v1.14.2 · Tối ưu chụp ảnh trên Redmi K100 Pro Max

22/12/2026 · [Mã được rà soát](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/package.json) · Android CameraX, giao diện chụp và JPEG. Chỉ thay đổi tài liệu.

**Ưu tiên đầu tiên là giữ đúng độ sáng, màu và thời điểm chụp.** Sau khi ba yếu tố này ổn định mới so sánh độ nét và nhiễu giữa các ống. Nếu thông số tự đổi trong quá trình đo, rất khó xác định thuật toán nào làm ảnh tốt hơn.

Đã chạy các hàm JS tách từ mã nguồn bằng Node 24 với đầu vào điều khiển được, giả lập cầu nối Android và tính lại công thức shader. Chưa chạy APK, CameraX hoặc GPU trên máy thật. Các ngưỡng nghiệm thu dưới đây là đề xuất.

## 1. Khóa sáng và lấy nét

### P0 · Khóa rồi nhưng tông ảnh vẫn thay đổi

[applyMeter](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L994-L1023) chỉ chặn cập nhật bù sáng cảm biến khi khóa. Hai giá trị chỉnh sáng và vùng sáng vẫn đi vào [baseAdjust](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L959). Đây là sai lệch trong phần mềm kể cả khi phần cứng giữ nguyên phơi sáng.

Thử với Auto bật, tông nền 100, Icam tắt, bias và EV bằng 0, clip 0, p99 0,6. Bắt đầu ex/hi bằng 0. Gọi 5 lần với med/top = 0,2/0,4 rồi 5 lần với 0,8/0,95. Số dưới đây là đơn vị chỉnh của STL.

| Trạng thái | Sau cảnh tối, ex / hi | Sau cảnh sáng, ex / hi |
|---|---:|---:|
| Hiện tại, khóa | 37,80 / −41,59 | 2,07 / −2,28 |
| Mô phỏng giữ nguyên khi khóa | 0 / 0 | 0 / 0 |
| Mở khóa, cả hai cách | 37,80 / −41,59 | 2,07 / −2,28 |

Một lỗi riêng xuất hiện khi ex ổn định. Đặt ex = 40, hi = 0, med = 0,3 và top = 0,6 khi mở khóa. Sau một lần đo, hi vẫn bằng 0 vì điều kiện cập nhật chỉ kiểm tra ex. Kiểm tra cả hai sai số cho kết quả −13,2.

**Thử nghiệm tạm trong bộ kiểm tra** dùng af.lock để dừng cập nhật. Khi triển khai cần tách khóa sáng khỏi khóa nét, giữ giá trị hiện tại kể cả khi khác 0 và cho phép chỉnh EV thủ công.

```js
// Đầu applyMeter
if (!autoT.on || med == null || exposureFrozen) return

// Sau khi tính nx, nh
if (Math.max(Math.abs(nx - autoT.ex), Math.abs(nh - autoT.hi)) > 0.3) {
  autoT.ex = nx
  autoT.hi = nh
  glDirty = true
}
```

Kiểm tra riêng Icam vì có đường đo sáng theo vùng ở Android. Khi hứa khóa tông toàn ảnh, giữ cả hệ số tự động của Icam. Khi mở khóa, nội suy tiếp từ giá trị đã giữ để tránh nhảy sáng.

### P0 · Chỉ báo khóa sau khi có kết quả

[Giao diện](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L739-L747) hiện khóa, rung và đặt EV về 0 ngay lúc chạm. [Cầu nối](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/native.js#L156) bỏ qua lỗi. [Android](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L764-L799) gọi startFocusAndMetering rồi trả thành công ngay. [disableAutoCancel](https://developer.android.com/reference/androidx/camera/core/FocusMeteringAction.Builder) giữ yêu cầu đo tại điểm chạm. Chưa có bằng chứng AE phần cứng đã khóa.

1. Gắn mã phiên và mã lần chạm. Hiển thị “Đang lấy nét”, giữ EV người dùng. Hủy kết quả cũ khi đổi camera, đổi HDR, đóng máy hoặc chạm nơi khác.
2. Kiểm tra khả năng AF và AE riêng. Đọc kết quả bất đồng bộ, trả trạng thái thất bại, hủy hoặc quá hạn cho JS. Chỉ hiện “Khóa AE/AF” nếu xác nhận đủ hai trạng thái. Nếu chỉ giữ được tông phần mềm, ghi “Giữ tông”. Với ống cố định chỉ hiển thị đo sáng khi hỗ trợ.
3. [Lúc bấm](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L925-L951), trong 3,5 giây sau chạm, ứng dụng bỏ qua nhánh chờ nét dù AF còn quét. Trạng thái −1 cũng lọt qua như đã nét. Giữ lựa chọn chụp nhanh. Thử thêm chế độ ưu tiên nét, chờ tác vụ đang chạy tại điểm chạm tối đa 120 ms rồi chụp đúng một lần. Không lấy nét lại vào giữa khung. Bỏ chờ khi đã nét hoặc ống cố định.
4. Đo với chữ nhỏ ở gần và người đi ngang ở 1×, 5×. Bấm ngay, sau 100 ms và 300 ms. Ghi tỷ lệ đúng nét tại điểm chạm cùng độ trễ, tách các ảnh quá hạn.

## 2. Màu của khung xem, ảnh lưu và trình sửa

### P0 · Không để lần tải màu trước ghi đè lựa chọn mới

- **Đã tái hiện** với [setLook](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L1024-L1036). Trì hoãn B, chọn C thành công rồi cho B báo lỗi. Kết quả lookId từ C thành null. Kiểm tra mã yêu cầu sau mọi await, cả nhánh thành công lẫn catch. Lỗi cũ không được đổi giao diện hoặc phát thông báo.
- **Đã mô phỏng** [pushNative](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L1245-L1264). Khi trì hoãn deps.lut(B), ncLook đã là B trong khi bộ vẽ giả lập còn A. Khi hoàn tất mới thành B/B. [Lệnh chụp](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L874-L896) lấy tên và metadata từ JS, [Android](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L839-L859) đọc tham số và LUT riêng. Có khoảng thời gian có thể lệch màu. Chưa đo tần suất sai JPEG thực tế.

**Cách sửa** Dùng một phiên bản cho bộ màu, cường độ, tham số, tông da và Icam. Chỉ tải lại dữ liệu LUT khi đổi bảng. Android xác nhận phiên bản sau khi vẽ khung thành công. Khi chụp, dùng cùng bản thông số bất biến của khung vừa hiển thị cho JPEG, tên file, ảnh nhỏ và trình sửa. Trong lúc tải B, giữ A với nhãn “Đang tải B” và cho chụp A nếu A vẫn đang hiển thị. Không treo nút chụp khi mạng hoặc bộ nhớ chậm.

**Kiểm thử** Đổi A → B → C → tắt màu, giả lập tải 0/50/250 ms và đảo thứ tự hoàn tất. Bấm khi vừa đổi, khi kéo cường độ và ngay sau khi mở lại camera. Yêu cầu 0/100 ảnh lệch phiên bản. So màu trên vùng phẳng sau quy đổi cùng không gian màu, tách HDR riêng.

### P0 · GPU lỗi vẫn có thể lưu ảnh thiếu màu

[process](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L1257-L1274) giữ bitmap đầu vào nếu gpuApply trả null. [store](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L1304-L1358) vẫn có thể lưu thành công. Khi đó cần báo riêng trạng thái áp màu.

- Giữ ảnh gốc an toàn. Trả riêng saved, processingStatus, requestedLook và appliedLook. Hiện “Đã lưu ảnh gốc · Thử áp màu lại” khi áp màu thất bại. Không gắn nhãn đã xử lý cho bản gốc.
- Phân biệt HDR không yêu cầu xử lý với lỗi GPU. Thử ép kết quả null, hết dung lượng và lỗi ghi sau khi tạo MediaStore. Xóa mục pending bị bỏ dở, kiểm tra kết quả nén và số dòng cập nhật trước khi báo thành công.

## 3. Chụp liên tiếp, HDR và phản hồi

**Đã tái hiện ở JS** [holdOn hai lần](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L107-L115) tạo pend = 2. [Một yêu cầu bị lỗi](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/js/camera-ui.js#L895) gọi holdOff(true) làm pend = 0 dù ảnh còn lại có thể đang phơi. Thay bộ đếm bằng tập shotId. Mỗi sự kiện thành công, lỗi hoặc hết hạn chỉ kết thúc đúng một ảnh. Chỉ xóa toàn bộ khi đóng phiên. Chống sự kiện lặp và sự kiện của phiên cũ.

[Android](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L880-L894) dùng thời gian phơi khung xem có giới hạn cho ảnh đơn và tín hiệu tiến độ cho HDR. Kiểm tra thời điểm có thể rời máy bằng cảnh thiếu sáng và chuyển động. Tách phản hồi “Đã nhận lệnh”, “Giữ máy” và “Đang lưu”. Không chờ ghi JPEG xong mới cho chụp tiếp.

Giữ giới hạn [hai ảnh đang xử lý](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L990), đo thêm dung lượng JPEG chờ xử lý vì giới hạn bitmap chưa bao phủ toàn bộ hàng đợi. Nếu vượt ngân sách bộ nhớ, báo bận trước khi nhận thêm yêu cầu. Đặt tên ảnh có mili giây và số thứ tự để dễ đối chiếu trong cùng giây.

## 4. Độ nét, nhiễu và chuyển ống trên Redmi

[Ghi chú đo trước đây](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/CLAUDE.md#L3-L15) ghi nhận 2,56 / 5,84 / 17,27 mm và một lần 5× dùng tele thật. Dựa vào EXIF từng ảnh. Không mặc định mọi ảnh 5× đều từ tele hay mọi camera trước đều cố định. Giữ trường “không rõ” khi thiếu dữ liệu.

Tính lại [isoGain và noiseK](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L1101-L1125) cùng [bước làm nét](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L2128-L2133) cho ISO 400, ảnh đơn. ISO quy đổi là biến nội bộ. Cột cuối là lượng cộng sáng lý thuyết ở dL = 3/255, tính theo mức 8 bit trước giới hạn đầu ra.

| Zoom và ống | ISO quy đổi | Khử nhiễu | Cộng sáng |
|---|---:|---:|---:|
| 0,7× rộng | 1074 | 0,314 | 2,49 |
| 1× chính | 400 | 0,033 | 3,60 |
| 2× chính | 1600 | 0,533 | 1,13 |
| 5× chính cắt | 1600 | 0,533 | 1,13 |
| 5× tele | 976 | 0,273 | 2,81 |
| 10× tele | 1600 | 0,533 | 1,13 |

Ở dL = 10/255 cả sáu trường hợp đều cộng 12 mức. Điều này cho thấy biên mạnh vẫn được tăng như nhau, chưa chứng minh ảnh bị viền hoặc bệt. So sánh A giữ 1,2 và B dùng 1,2 × (1 − 0,35 × noiseK) chỉ khi noiseK ≥ 0,3, chuyển mượt quanh ngưỡng. Giữ nguyên HDR hãng. Đo độ lệch chuẩn vùng xám, viền sáng quanh chữ, chi tiết tóc và vân vải. Chỉ chọn B nếu giảm nhiễu hoặc viền mà vẫn giữ chi tiết.

Thử riêng 4,9× → 5× → 5,1× cả ngoài trời và trong nhà. Ghi tiêu cự thật, ISO, tốc độ màn trập và màu xám trung tính. Nếu ảnh đổi tông theo ống sau khi đã khóa sáng, hiệu chỉnh cân bằng trắng theo ống trước LUT trên cùng bảng màu. Không ép chuyển tele chỉ theo tỷ lệ zoom.

## 5. Nghiệm thu trên máy

| Nhóm | Cách thử | Điều kiện đề xuất |
|---|---|---|
| Khóa sáng | Chân máy, thẻ xám giữa khung, đổi nền sáng/tối, Auto và Icam riêng | Tham số đã khóa không trôi, không báo khóa sai |
| Camera trước và rộng | Chạm bốn góc, dọc/ngang, gương bật/tắt, 4:3 và 16:9 | Điểm đo và khung lưu khớp, không lật hai lần |
| Ngược sáng và đêm | Da người cạnh cửa sổ, biển đèn, người chuyển động, HDR bật/tắt nếu hỗ trợ | So vùng cháy, bóng ma và sắc da từng cặp |
| Liên tiếp | 3 loạt × 10 ảnh, một lần gây lỗi, đóng rồi mở ngay | Đủ ảnh đã nhận thành công, không trùng, không mất cảnh báo của ảnh khác |
| Tốc độ | 30 ảnh mỗi cấu hình chính, cùng nhiệt độ và điều kiện, xen kẽ A/B | Chế độ nhanh có p95 bấm đến bắt đầu chụp và bấm đến lưu tăng tối đa 5% so với đối chứng |
| Lưu và sửa | Mở JPEG và bản gốc trong trình sửa, kiểm tra EXIF | Không áp màu hai lần, đúng hướng và kích thước |

Tận dụng [số đo sẵn có](https://github.com/Thecafe33/STL/blob/104cb7298285a2d29db273dc6c64324694a338f2/android/app/src/main/java/io/github/thecafe33/stl/StlCameraPlugin.java#L1350-L1375) cho từng shotId. Ghi thêm thời điểm bấm ở JS, xác nhận màu, trạng thái nét, kết thúc ghi MediaStore và lỗi. Tách thời gian lưu khỏi thời gian tạo ảnh nhỏ và chờ bản gốc. Mốc khoảng 0,6 giây của một ảnh 5× tắt HDR trong ghi chú dự án chỉ để tham khảo. Cần đo lại bản đối chứng để tính p50/p95.

JPEG được nén lại từ bitmap. Sau khi kiểm tra file xuất, giữ các trường cần thiết như ISO, thời gian phơi, khẩu độ, tiêu cự và ngày chụp. Đặt hướng chuẩn khi đã xoay pixel, giữ đúng quy ước Software của STL, không tự sao chép GPS.

**Thứ tự triển khai** Sửa trạng thái khóa, tải màu và phản hồi theo từng ảnh trước. Tiếp theo xử lý lỗi GPU và đo độ trễ. Sau cùng thử độ nét theo ống bằng cấu hình có thể tắt. Giữ bộ kiểm thử Clone LUT và ghép màu hiện có làm đối chứng nếu thay mã màu dùng chung.
