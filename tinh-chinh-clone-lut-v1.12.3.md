# STL v1.12.3 – Chọn ảnh bổ sung theo màu ảnh đích

Thử nghiệm trên [mã nguồn v1.12.3](https://github.com/Thecafe33/STL/commit/dbdfac1e831ca315347c337711d22d75ee0957bc) sau [review](./review-stl-v1.12.3.md). Mục tiêu là giúp người dùng quyết định **có cần thêm cặp và nên chọn ảnh Trước nào** trước khi phải tạo ảnh Sau. Bài viết gồm thuật toán, mã thử và điều kiện tích hợp. Không thay đổi ứng dụng.

**Đề xuất dùng thử trong luồng Thêm cặp.** Giữ cấu hình Clone Nhanh hiện tại. Cho người dùng chọn một số ảnh Trước, xếp hạng theo phần màu của ảnh đích mà mỗi ảnh có thể bổ sung. Chỉ học lại khi đã có đúng ảnh Sau và người dùng chọn thử. Giữ LUT cũ để so sánh và hoàn tác.

## 1. Kết quả hai hướng đánh giá

Một tác nhân AI thứ hai thiết kế và chạy phép thử riêng, dùng cùng mã STL và dữ liệu với phép thử chính. Hai bên độc lập về cách tính điểm, dùng chung sáu cảnh. Đây là kết quả thử nghiệm kỹ thuật, chưa phải nghiệm thu ngoài dự án.

| Cách chọn | Số ca thêm cặp | MAE trung bình | MAE dưới 5 |
|---|---:|---:|---:|
| Một cặp như ban đầu | 0/210 | 2,8308 | 175/210 |
| Chọn đều ngẫu nhiên trong bốn ảnh còn lại, kỳ vọng từ đủ 840 kết quả | 210/210 | 1,4136 | — |
| Hướng độc lập, chọn mức giảm tỷ lệ chưa phủ lớn nhất | 210/210 | 0,6715 | 210/210 |
| Hướng chính, tính theo mật độ và bỏ qua nếu lợi ích thấp | 168/210 | 0,6713 | 210/210 |

Khác biệt 0,0002 giữa hai phương án nhỏ hơn mức có thể dùng để kết luận cách nào chính xác hơn. Ưu điểm thực tế của cách tính theo mật độ là bỏ qua 42 lượt thêm cặp, tương ứng 6 trong 30 hướng ảnh. Với quy tắc đã thử, 168 ca giảm lỗi, 42 ca giữ nguyên. P95 theo hạng gần nhất từ 8,91 xuống 2,11, cực đại từ 27,03 xuống 3,51. Trên đúng 14 ca cũ, trung bình từ 2,361 xuống 0,834. Đây là kết quả **có thêm dữ liệu**, không dùng thay điểm Clone Nhanh.

- Gx7, sample-thumb → grace_hopper, MAE 7,39. Cách theo mật độ chọn sky2 và đạt 0,37. Cách theo độ phủ chọn sky1 và đạt 0,62. Hai ảnh ít trời cho 2,24 và 4,07.
- Gx7, grace_hopper → sky2, MAE 6,83. Chọn sky1 giảm còn 2,67.
- Nếu luôn thêm cặp, trên X1 grace_hopper → sample-thumb có thể tăng từ 0,616 lên 0,640 với cách theo mật độ. Điểm bổ sung 1,53/100 nên quy tắc đề xuất giữ nguyên. Ngưỡng 5 được chọn sau khi xem một số ca, cần khóa và kiểm tra trên dữ liệu mới.
- Kiểm tra độ nhạy của phương án độc lập khi loại cặp cùng nhóm ảnh trời hoặc ít trời với đích và loại hướng có nguồn cùng nhóm đích, còn 182 ca. MAE 3,159 → 0,775, so với 1,676 khi chọn đều ngẫu nhiên.

### Phạm vi kiểm thử

Sáu cảnh samp, grace, sky1, sky2, nosky1, nosky2 từ [công cụ chuẩn bị](./tools/clone_bench_prep.py), bảy LUT S1, S2, S3, X1, Icam, Gx7 và OTTD_Matcha. Mỗi ảnh học có 5 đích khác nhau và 4 ứng viên còn lại. Có 30 hướng ảnh × 7 LUT, không phải 210 cảnh độc lập. Loại cả họ LUT đang thử khỏi thư viện tham chiếu. Loại ảnh đích khỏi các cặp học. Xếp hạng chỉ đọc ảnh Trước và ảnh đích chưa chỉnh. Đo sau khi tạo ảnh Sau bằng LUT chuẩn. Giữ riêng điểm có chỉ số chia 5 dư 4 trong từng cặp như app.

Ba phép biến đổi tổng hợp bổ sung trên chính sáu cảnh, dùng đủ thư viện và cùng ngưỡng, cho 90 ca. MAE từ 1,4070 xuống 0,2739, 72 ca giảm và 18 giữ nguyên. Công thức trên RGB mã hóa 0–1, kẹp về 0–1 rồi làm tròn 8 bit ở các nút 33³.

- Ấm dùng (0,03 + 1,05R, G^0,92, 0,92B).
- Lạnh dùng (0,86R + 0,09G, 0,97G + 0,03B, 0,052 + 0,94B).
- Tách tông dùng (R + 0,15(Y − 0,4), G + 0,08(B − R), B + 0,12(0,6 − Y)), với Y = 0,23R + 0,69G + 0,08B.

## 2. Clone một cặp – sáu thử nghiệm tinh chỉnh

Mỗi hàng thay riêng một yếu tố trong bản sao tạm, 14 ca P3 loại họ LUT. Số ca tăng MAE so với mặc định được tính bằng số đầy đủ.

| Phương án | MAE toàn ảnh | Ca tệ nhất | Số ca xấu đi |
|---|---:|---:|---:|
| Mặc định | 2,361 | 7,387 | 0 |
| bal = 0,5 thay cho 0,75 | 2,330 | 7,442 | 4 |
| Trọng số từng LUT theo 1/số thành viên của họ | 2,414 | 7,345 | 8 |
| sigma = 0,07 | 2,464 | 7,889 | 6 |
| sigma = 0,30 | 2,377 | 7,181 | 8 |
| lamPrior = 0,004 | 2,609 | 7,317 | 11 |
| Đưa độ lệch trung bình của mô hình nền về 0 sau khi dựng cơ sở | 2,362 | 6,952 | 8 |

Không chọn bal = 0,5 làm mặc định. MAE dải xám tăng từ 1,031 lên 1,059 và ca khó nhất cũng tăng. Cả sáu cấu hình đều vi phạm [điều kiện bảo toàn từng ca](./ke-hoach-clone-lut-9-diem.md).

## 3. Mã đề xuất dùng trong luồng Thêm cặp

Dùng lại [pairSamples và coverageGrid](./js/lutfit.js). base và extra là hai lưới đếm 17³ độc lập, đã cộng láng giềng đúng một lần. px là bộ đệm RGBA 8 bit Display P3 của ảnh đích trước LUT. Một ô ít mẫu được ưu tiên cao hơn ô đã có nhiều dữ liệu. Điểm là mức giảm trung bình của hàm 3/(3 + số mẫu), không phải xác suất khớp.

```js
function gain(base, extra, px) {
  const n = base.n, s = Math.max(1, Math.floor(px.length / 16000));
  const q = v => Math.round(v * (n - 1) / 255);
  let sum = 0, count = 0;
  for (let p = 0; p < px.length; p += 4*s) {
    const j = (q(px[p+2])*n + q(px[p+1]))*n + q(px[p]);
    const a = base.d[j], b = extra.d[j];
    sum += 3/(3+a) - 3/(3+a+b);
    count++;
  }
  return sum / Math.max(1, count);
}

function beforeGrid(image) {
  const s = Fit.pairSamples(image, image, {dx: 0, dy: 0});
  if (!s.n) return null;
  const src = new Float32Array(3 * (s.n - Math.floor(s.n / 5)));
  let j = 0;
  for (let i = 0; i < s.n; i++) {
    if (i % 5 === 4) continue;
    for (let c = 0; c < 3; c++) src[j++] = s.src[3*i+c];
  }
  return Fit.coverageGrid(src, 17);
}

function rankBefore(base, candidates, targetPx) {
  if (!base || !targetPx?.length) return [];
  return candidates.flatMap(({id, image}) => {
    const extra = beforeGrid(image);
    if (!extra || extra.n !== base.n) return [];
    const score = gain(base, extra, targetPx);
    return [{id, score, suggest: score >= 0.05}];
  }).sort((a,b) => b.score - a.score);
}
```

Trong phép thử, base được tính từ ảnh Trước đầu tiên bằng beforeGrid. Khi có nhiều cặp thực, xây lại lưới từ điểm học đã căn chỉnh của từng cặp, cộng các ô một lần. Cần đo lại trước khi mở rộng cho trường hợp có từ hai cặp sẵn. Tránh dùng bản lưu đếm đã giới hạn 255 nếu còn dữ liệu gốc.

Cách đối chiếu độc lập tính delta = uncovered(base, targetPx) − uncovered(sum, targetPx). sum.d là tổng theo từng ô của base.d và extra.d với cùng n, không gọi coverageGrid lần nữa. Chọn delta lớn nhất. So sánh cả bốn ứng viên với cùng ảnh đích để tránh thiên lệch do thứ tự tệp.

### Tích hợp và bảo toàn trải nghiệm

1. Chỉ mở lựa chọn “Tìm ảnh bổ sung” khi người dùng yêu cầu ở [luồng Thêm cặp](./js/app.js#L753-L775). Không quét thư viện nền. Loại ảnh trùng nguồn, trùng đích và bản crop trùng nội dung.
2. Đọc từng ảnh bằng pairPixels. Xử lý tuần tự, giải phóng bitmap và chỉ giữ ảnh thu nhỏ, điểm, mã tệp. Không chạy fitLut cho từng ứng viên. Hủy kết quả nếu đổi ảnh đích trong khi tính.
3. Nếu điểm cao nhất dưới 5/100, hiển thị “Cặp hiện tại đã phủ phần lớn màu cần dùng”. Nếu cao hơn, gợi ý ảnh Trước tốt nhất, cho phép người dùng chọn ảnh khác. Không tự chuyển LUT.
4. Sau khi người dùng cung cấp ảnh Sau cùng khung, cùng bộ lọc và cường độ, dùng quy trình căn chỉnh và kiểm tra chéo hiện có. Dựng LUT tạm riêng, giữ bản cũ đến khi người dùng xác nhận. Nếu hủy, thiếu bộ nhớ hoặc lệch khung, giữ nguyên màu cũ.
5. Giữ riêng thông báo thiếu dữ liệu với cảnh báo sai màu. Trên 210 ca, ngưỡng dự báo 4,5 bỏ sót 2/28 ca MAE > 6 và báo nhầm 40/175 ca MAE < 5. Thêm điều kiện một nhóm màu chưa phủ ≥ 15% bắt hết 28 ca nhưng báo nhầm 63/175. Không bật điều kiện này làm cảnh báo lỗi mặc định.

## 4. Tái lập và kiểm chứng tiếp

```sh
python3 tools/clone_bench_prep.py full --p3
node tools/clone-bench.mjs full --json base.json
node tools/clone-bench.mjs full --opt '{"bal":0.5}' --json bal.json
```

Các lệnh trên chỉ dựng dữ liệu và chạy 14 ca chuẩn. Để lặp lại phần mở rộng, dùng các hàm trong [clone-bench.mjs](./tools/clone-bench.mjs) trước nhánh chạy Nhanh. Trong bản sao tạm, thêm mã mục 3, thêm dòng `const Fit = F;` và thay phần chạy bằng đoạn dưới. Dùng đúng thư mục full đã có đủ bốn ảnh POCO. Mỗi dòng xuất ra gồm LUT, ảnh học, đích, ảnh được gợi ý nếu có, MAE cũ và mới. Không dùng kết quả đo để chọn ảnh.

```js
const names = ['samp','grace','sky1','sky2','nosky1','nosky2'];
const inputs = names.map(id => ({id, image: img(id+'_640')}));
const grids = inputs.map(x => beforeGrid(x.image));
const targets = names.map(id => img(id+'_360').px);
for (const L of LUTS) {
  const lut = load('lut_'+L);
  const pairs = names.map(id => {
    const s = samplesOf(id, lut), tr = [];
    for (let i=0; i<s.n; i++) if (i%5!==4) tr.push(i);
    return {src: pick(s.src,tr), dst: pick(s.dst,tr)};
  });
  for (let a=0; a<names.length; a++) {
    const cache = new Map();
    function fit(c) {
      if (!cache.has(c)) {
        const cat = k => c<0 ? pairs[a][k] :
          Float32Array.from([...pairs[a][k], ...pairs[c][k]]);
        cache.set(c,F.fitLut(cat('src'),cat('dst'),{n:33,...lofo(L)}));
      }
      return cache.get(c);
    }
    for (let b=0; b<names.length; b++) {
      if (a===b) continue;
      const pool = inputs.filter((_,i)=>i!==a && i!==b);
      const best = rankBefore(grids[a],pool,targets[b])[0];
      const c = best?.suggest ? names.indexOf(best.id) : -1;
      const ref = look(lut,targets[b]);
      const error = k => mae(look(fit(k),targets[b]),ref);
      console.log(L,names[a],names[b],names[c]||'-',error(-1),error(c));
    }
  }
}
```

Đã ghép hai khối JavaScript trên vào bản sao tạm gồm 50 dòng đầu của tools/clone-bench.mjs và khai báo Fit như trên. Chạy lại khớp cả 210 quyết định và kết quả MAE đầu ra của phép thử chính.

**Điều kiện trước khi tích hợp mặc định.** Khóa ngưỡng trước khi thử trên cảnh hoàn toàn mới. Dùng ảnh người, ảnh ít sáng, JPEG, ảnh crop, bộ lọc ngoài thư viện, cặp lệch cường độ và ảnh chỉnh cục bộ. Đo lại toàn bộ 9 tiêu chí, ảnh Ghép, thời gian, RAM, pin và luồng lưu mở trên điện thoại. Chưa có bằng chứng để chứng nhận 9/10, bảo toàn mọi chỉ số hoặc tự động thay LUT đang dùng.
