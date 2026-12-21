// Clone màu từ cặp ảnh Trước / Sau: học một LUT 3D cố định từ các cặp điểm ảnh tương ứng.
// Chạy hoàn toàn trên máy. Cách làm: tìm độ lệch khung giữa hai ảnh, lấy cặp điểm ở chỗ phẳng (ít cạnh),
// rồi giải bình phương tối thiểu có làm mượt (Laplace hai lần) + kéo nhẹ về LUT đồng nhất ở vùng màu không có dữ liệu.
// Dữ liệu vào / ra là RGBA 8-bit đúng không gian LUT nhận vào (Display P3).

const lum = (px, i) => (0.2627 * px[i] + 0.678 * px[i + 1] + 0.0593 * px[i + 2]) / 255;

/** Ảnh độ sáng đã chuẩn hoá (trừ trung bình, chia độ lệch) để so khung giữa ảnh trước và sau dù màu đã đổi. */
function lumaMap(img) {
  const { px, w, h } = img, m = new Float32Array(w * h);
  let s = 0; for (let i = 0; i < w * h; i++) { m[i] = lum(px, i * 4); s += m[i]; }
  const mu = s / (w * h); let v = 0; for (let i = 0; i < w * h; i++) { m[i] -= mu; v += m[i] * m[i]; }
  const sd = Math.sqrt(v / (w * h)) || 1; for (let i = 0; i < w * h; i++) m[i] /= sd;
  return m;
}

/**
 * Tìm độ lệch (dx, dy) để ảnh Sau khớp ảnh Trước (cùng kích thước w×h), trong ±maxShift điểm.
 * Trả về độ tương quan tốt nhất (1 = khớp tuyệt đối) – dùng để cảnh báo khi hai ảnh không cùng khung.
 */
export function align(a, b, maxShift = 8) {
  const A = lumaMap(a), B = lumaMap(b), { w, h } = a;
  let best = { dx: 0, dy: 0, ncc: -1 };
  for (let dy = -maxShift; dy <= maxShift; dy++) for (let dx = -maxShift; dx <= maxShift; dx++) {
    let s = 0, n = 0;
    for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y += 2) for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x += 2) {
      s += A[y * w + x] * B[(y + dy) * w + x + dx]; n++;
    }
    const ncc = n ? s / n : -1;
    if (ncc > best.ncc) best = { dx, dy, ncc };
  }
  return best;
}

/**
 * Lấy các cặp màu (trước → sau) từ một cặp ảnh đã cùng kích thước, theo độ lệch đã tìm.
 * Bỏ điểm ở cạnh (nơi lệch khung 1 điểm cũng sai màu) và điểm cháy kênh ở ảnh trước.
 */
export function pairSamples(a, b, off, maxN = 24000) {
  const { w, h } = a, src = [], dst = [];
  const L = lumaMap(a), step = Math.max(1, Math.floor(Math.sqrt((w * h) / maxN)));
  for (let y = 1; y < h - 1; y += step) for (let x = 1; x < w - 1; x += step) {
    const xb = x + off.dx, yb = y + off.dy;
    if (xb < 1 || yb < 1 || xb >= w - 1 || yb >= h - 1) continue;
    const i = y * w + x, g = Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + w] - L[i - w]);
    if (g > 0.6) continue;   // cạnh rõ
    const p = i * 4, q = (yb * w + xb) * 4;
    if (Math.max(a.px[p], a.px[p + 1], a.px[p + 2]) >= 254) continue;
    src.push(a.px[p] / 255, a.px[p + 1] / 255, a.px[p + 2] / 255);
    dst.push(b.px[q] / 255, b.px[q + 1] / 255, b.px[q + 2] / 255);
  }
  return { src: Float32Array.from(src), dst: Float32Array.from(dst), n: src.length / 3 };
}

/**
 * Giải LUT n³ (gradient liên hợp): min Σ|LUT(src)−dst|² + λs·|ΔΔ LUT|² + λp·|LUT − đồng nhất|².
 * Trả về RGBA dải n²×n giống file trong looks/ (lát = Blue, x trong lát = Red, y = Green).
 */
export function fitLut(src, dst, { n = 33, lamSmooth = 1, lamPrior = 0.02, iters = 80 } = {}) {
  const N = n * n * n, m = src.length / 3;
  const idx = new Int32Array(m * 8), wts = new Float32Array(m * 8);
  for (let i = 0; i < m; i++) {
    const pr = Math.min(1, Math.max(0, src[3 * i])) * (n - 1), pg = Math.min(1, Math.max(0, src[3 * i + 1])) * (n - 1), pb = Math.min(1, Math.max(0, src[3 * i + 2])) * (n - 1);
    const r0 = Math.min(n - 2, Math.floor(pr)), g0 = Math.min(n - 2, Math.floor(pg)), b0 = Math.min(n - 2, Math.floor(pb));
    const fr = pr - r0, fg = pg - g0, fb = pb - b0;
    for (let k = 0; k < 8; k++) {
      const dr = k & 1, dg = (k >> 1) & 1, db = (k >> 2) & 1;
      idx[i * 8 + k] = ((b0 + db) * n + (g0 + dg)) * n + (r0 + dr);
      wts[i * 8 + k] = (dr ? fr : 1 - fr) * (dg ? fg : 1 - fg) * (db ? fb : 1 - fb);
    }
  }
  const base = new Float64Array(N * 3);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const j = ((b * n + g) * n + r) * 3; base[j] = r / (n - 1); base[j + 1] = g / (n - 1); base[j + 2] = b / (n - 1); }
  const tmpS = new Float64Array(m * 3), tmpL = new Float64Array(N * 3), tmpL2 = new Float64Array(N * 3);
  const AtA = (x, out) => {   // Aᵀ(A x)
    for (let i = 0; i < m; i++) { let r = 0, g = 0, b = 0; for (let k = 0; k < 8; k++) { const j = idx[i * 8 + k] * 3, w = wts[i * 8 + k]; r += w * x[j]; g += w * x[j + 1]; b += w * x[j + 2]; } tmpS[3 * i] = r; tmpS[3 * i + 1] = g; tmpS[3 * i + 2] = b; }
    out.fill(0);
    for (let i = 0; i < m; i++) for (let k = 0; k < 8; k++) { const j = idx[i * 8 + k] * 3, w = wts[i * 8 + k]; out[j] += w * tmpS[3 * i]; out[j + 1] += w * tmpS[3 * i + 1]; out[j + 2] += w * tmpS[3 * i + 2]; }
  };
  const lap = (x, out) => {   // Laplace 3D, biên phản xạ
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const j = (b * n + g) * n + r;
      for (let c = 0; c < 3; c++) {
        const v = x[j * 3 + c]; let s = 0;
        s += (r > 0 ? x[(j - 1) * 3 + c] : v) + (r < n - 1 ? x[(j + 1) * 3 + c] : v);
        s += (g > 0 ? x[(j - n) * 3 + c] : v) + (g < n - 1 ? x[(j + n) * 3 + c] : v);
        s += (b > 0 ? x[(j - n * n) * 3 + c] : v) + (b < n - 1 ? x[(j + n * n) * 3 + c] : v);
        out[j * 3 + c] = s - 6 * v;
      }
    }
  };
  const H = (x, out) => { AtA(x, out); lap(x, tmpL); lap(tmpL, tmpL2); for (let i = 0; i < N * 3; i++) out[i] += lamSmooth * tmpL2[i] + lamPrior * x[i]; };
  const rhs = new Float64Array(N * 3);
  for (let i = 0; i < m; i++) for (let k = 0; k < 8; k++) { const j = idx[i * 8 + k] * 3, w = wts[i * 8 + k]; rhs[j] += w * dst[3 * i]; rhs[j + 1] += w * dst[3 * i + 1]; rhs[j + 2] += w * dst[3 * i + 2]; }
  for (let i = 0; i < N * 3; i++) rhs[i] += lamPrior * base[i];
  const x = Float64Array.from(base), r = new Float64Array(N * 3), Hp = new Float64Array(N * 3);
  H(x, Hp); for (let i = 0; i < N * 3; i++) r[i] = rhs[i] - Hp[i];
  const p = Float64Array.from(r); let rs = 0; for (let i = 0; i < N * 3; i++) rs += r[i] * r[i];
  for (let it = 0; it < iters; it++) {
    H(p, Hp); let pHp = 0; for (let i = 0; i < N * 3; i++) pHp += p[i] * Hp[i];
    const a = rs / (pHp || 1e-12); let rn = 0;
    for (let i = 0; i < N * 3; i++) { x[i] += a * p[i]; r[i] -= a * Hp[i]; rn += r[i] * r[i]; }
    if (rn < 1e-10 * N) break;
    const bt = rn / rs; for (let i = 0; i < N * 3; i++) p[i] = r[i] + bt * p[i];
    rs = rn;
  }
  // xếp sang dải ảnh như looks/*.png: hàng = G, cột = B*n + R
  const W = n * n, rgba = new Uint8ClampedArray(W * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let rr = 0; rr < n; rr++) {
    const j = ((b * n + g) * n + rr) * 3, o = (g * W + b * n + rr) * 4;
    rgba[o] = Math.round(Math.min(1, Math.max(0, x[j])) * 255); rgba[o + 1] = Math.round(Math.min(1, Math.max(0, x[j + 1])) * 255); rgba[o + 2] = Math.round(Math.min(1, Math.max(0, x[j + 2])) * 255); rgba[o + 3] = 255;
  }
  return rgba;
}

/** Áp LUT (dải RGBA) lên một màu – nội suy tam tuyến tính như GPU. */
export function lutAt(rgba, n, r, g, b, out) {
  const W = n * n, at = (R, G, B, c) => rgba[(G * W + B * n + R) * 4 + c] / 255;
  const x = r * (n - 1), y = g * (n - 1), z = b * (n - 1);
  const r0 = Math.min(n - 2, Math.floor(x)), g0 = Math.min(n - 2, Math.floor(y)), b0 = Math.min(n - 2, Math.floor(z)), fr = x - r0, fg = y - g0, fb = z - b0;
  for (let c = 0; c < 3; c++) {
    let v = 0;
    for (let k = 0; k < 8; k++) { const dr = k & 1, dg = (k >> 1) & 1, db = (k >> 2) & 1; v += at(r0 + dr, g0 + dg, b0 + db, c) * (dr ? fr : 1 - fr) * (dg ? fg : 1 - fg) * (db ? fb : 1 - fb); }
    out[c] = v;
  }
  return out;
}

/** Sai lệch trung bình (thang 0..255) của LUT trên các cặp điểm – đo trên phần KHÔNG dùng để học. */
export function pairError(rgba, n, src, dst) {
  const o = [0, 0, 0]; let s = 0; const m = src.length / 3;
  for (let i = 0; i < m; i++) { lutAt(rgba, n, src[3 * i], src[3 * i + 1], src[3 * i + 2], o); s += Math.abs(o[0] - dst[3 * i]) + Math.abs(o[1] - dst[3 * i + 1]) + Math.abs(o[2] - dst[3 * i + 2]); }
  return m ? (s / (3 * m)) * 255 : 0;
}

/**
 * Độ phủ màu của các cặp đã học: lưới n³ đếm số mẫu quanh mỗi nút (nhoè ±1 nút).
 * Dùng để đo một ảnh có bao nhiêu phần màu nằm ngoài vùng đã học (LUT chỉ đoán ở đó).
 */
export function coverageGrid(src, n = 17) {
  let d = new Float32Array(n * n * n);
  const m = src.length / 3;
  for (let i = 0; i < m; i++) {
    const r = Math.round(Math.min(1, Math.max(0, src[3 * i])) * (n - 1)), g = Math.round(Math.min(1, Math.max(0, src[3 * i + 1])) * (n - 1)), b = Math.round(Math.min(1, Math.max(0, src[3 * i + 2])) * (n - 1));
    d[(b * n + g) * n + r]++;
  }
  for (const st of [1, n, n * n]) {
    const o = new Float32Array(d.length);
    for (let j = 0; j < d.length; j++) { const q = st === 1 ? j % n : st === n ? Math.floor(j / n) % n : Math.floor(j / (n * n));
      o[j] = d[j] + (q > 0 ? d[j - st] : 0) + (q < n - 1 ? d[j + st] : 0); }
    d = o;
  }
  return { d, n, m };
}
/** Phần ảnh (0..1) có màu ở vùng chưa học (ít hơn minCount mẫu quanh đó). */
export function uncovered(grid, px, minCount = 3) {
  const { d, n } = grid, step = Math.max(1, Math.floor(px.length / 4 / 40000));
  let u = 0, k = 0;
  for (let i = 0; i < px.length; i += 4 * step) {
    const r = Math.round((px[i] / 255) * (n - 1)), g = Math.round((px[i + 1] / 255) * (n - 1)), b = Math.round((px[i + 2] / 255) * (n - 1));
    if (d[(b * n + g) * n + r] < minCount) u++;
    k++;
  }
  return k ? u / k : 0;
}
