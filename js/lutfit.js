// Clone màu từ cặp ảnh Trước / Sau: học một LUT 3D cố định từ các cặp điểm ảnh tương ứng.
// Chạy hoàn toàn trên máy. Cách làm: tìm độ lệch khung giữa hai ảnh, lấy cặp điểm ở chỗ phẳng (ít cạnh),
// rồi giải bình phương tối thiểu có làm mượt (năng lượng Hessian) + kéo nhẹ về một mô hình màu toàn cục ở vùng màu không có dữ liệu.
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
 * Cấu hình bộ học LUT (đã khoá bằng bộ thử ngoại tuyến, xem tools/clone-bench.mjs).
 * - Năng lượng Hessian đầy đủ (biên tự nhiên): ngoài vùng có dữ liệu, LUT kéo dài tuyến tính thay vì gãy hoặc kéo về đồng nhất.
 * - Tiên nghiệm yếu kéo về mô hình đa thức bậc 2 học từ chính cặp ảnh (không phải LUT đồng nhất).
 * - Cân bằng mẫu: màu chiếm diện tích lớn (trời, tường) không lấn màu hiếm.
 * - Trọng số bền vững (2 lượt): điểm lệch bất thường do lệch khung, phản sáng, chỉnh cục bộ bị giảm trọng số.
 * - Giải ở lưới 17 (đi lên từ lưới 5, 9 cho hội tụ nhanh), phóng lên 33 rồi tinh chỉnh có kéo về nghiệm lưới 17.
 */
export const FIT = { lamSmooth: 0.3, lamPrior: 0.002, deg: 2, ridge: 0.003, bal: 0.75, levels: [5, 9, 17], iters: 150, robust: 2, robustMin: 0.03, refineP: 0.05, refineIt: 40 };

// toạ độ 8 nút + trọng số tam tuyến tính của từng mẫu trên lưới n
function stencil(src, n) {
  const m = src.length / 3, idx = new Int32Array(m * 8), wts = new Float32Array(m * 8);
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
  return { idx, wts, m };
}
const nodeIndex = (n, f) => { const x = new Float64Array(n * n * n * 3), o = [0, 0, 0];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const j = ((b * n + g) * n + r) * 3; f(r / (n - 1), g / (n - 1), b / (n - 1), o); x[j] = o[0]; x[j + 1] = o[1]; x[j + 2] = o[2]; }
  return x; };
const identityFn = (r, g, b, o) => { o[0] = r; o[1] = g; o[2] = b; return o; };

// phóng lưới n → n2 bằng nội suy tam tuyến tính
function upsample(x, n, n2) {
  const o = new Float64Array(n2 * n2 * n2 * 3), s = (n - 1) / (n2 - 1);
  for (let b = 0; b < n2; b++) for (let g = 0; g < n2; g++) for (let r = 0; r < n2; r++) {
    const pr = r * s, pg = g * s, pb = b * s, r0 = Math.min(n - 2, Math.floor(pr)), g0 = Math.min(n - 2, Math.floor(pg)), b0 = Math.min(n - 2, Math.floor(pb));
    const fr = pr - r0, fg = pg - g0, fb = pb - b0, j = ((b * n2 + g) * n2 + r) * 3;
    for (let k = 0; k < 8; k++) {
      const dr = k & 1, dg = (k >> 1) & 1, db = (k >> 2) & 1, w = (dr ? fr : 1 - fr) * (dg ? fg : 1 - fg) * (db ? fb : 1 - fb);
      if (!w) continue; const q = (((b0 + db) * n + g0 + dg) * n + r0 + dr) * 3;
      o[j] += w * x[q]; o[j + 1] += w * x[q + 1]; o[j + 2] += w * x[q + 2];
    }
  }
  return o;
}

/** Mô hình màu toàn cục bậc 2 (10 hệ số mỗi kênh), hồi quy ridge kéo về đồng nhất. Trả về hàm (r,g,b,out). */
export function globalModel(src, dst, ridge = FIT.ridge, wt = null) {
  const K = 10, f = new Float64Array(K), m = src.length / 3;
  const feats = (r, g, b) => { f[0] = 1; f[1] = r; f[2] = g; f[3] = b; f[4] = r * r; f[5] = g * g; f[6] = b * b; f[7] = r * g; f[8] = r * b; f[9] = g * b; };
  const A = new Float64Array(K * K), X = new Float64Array(K * 3);
  let sw = 0;
  for (let i = 0; i < m; i++) {
    feats(src[3 * i], src[3 * i + 1], src[3 * i + 2]); const q = wt ? wt[i] : 1; sw += q;
    for (let a = 0; a < K; a++) { const fa = f[a] * q; for (let b = 0; b < K; b++) A[a * K + b] += fa * f[b]; for (let c = 0; c < 3; c++) X[a * 3 + c] += fa * dst[3 * i + c]; }
  }
  const lam = ridge * sw;
  for (let a = 0; a < K; a++) A[a * K + a] += lam;
  for (let c = 0; c < 3; c++) X[(1 + c) * 3 + c] += lam;   // hệ số r→R, g→G, b→B kéo về 1
  for (let col = 0; col < K; col++) {   // Gauss–Jordan có chọn trụ
    let piv = col; for (let r = col + 1; r < K; r++) if (Math.abs(A[r * K + col]) > Math.abs(A[piv * K + col])) piv = r;
    if (piv !== col) { for (let c = 0; c < K; c++) { const t = A[col * K + c]; A[col * K + c] = A[piv * K + c]; A[piv * K + c] = t; } for (let c = 0; c < 3; c++) { const t = X[col * 3 + c]; X[col * 3 + c] = X[piv * 3 + c]; X[piv * 3 + c] = t; } }
    const d = A[col * K + col] || 1e-12;
    for (let r = 0; r < K; r++) if (r !== col) { const fct = A[r * K + col] / d; if (!fct) continue; for (let c = col; c < K; c++) A[r * K + c] -= fct * A[col * K + c]; for (let c = 0; c < 3; c++) X[r * 3 + c] -= fct * X[col * 3 + c]; }
  }
  for (let r = 0; r < K; r++) { const d = A[r * K + r] || 1e-12; for (let c = 0; c < 3; c++) X[r * 3 + c] /= d; }
  return (r, g, b, o) => { feats(r, g, b); for (let c = 0; c < 3; c++) { let v = 0; for (let a = 0; a < K; a++) v += f[a] * X[a * 3 + c]; o[c] = Math.min(1.1, Math.max(-0.1, v)); } return o; };
}

/** Trọng số cân bằng mẫu: 1/(số mẫu trong ô 17³ + 1)^p, chuẩn hoá trung bình 1. */
export function balanceWeights(src, p = FIT.bal, g = 17) {
  const m = src.length / 3, cnt = new Float32Array(g * g * g), cell = new Int32Array(m), w = new Float32Array(m);
  const q = (v) => Math.round(Math.min(1, Math.max(0, v)) * (g - 1));
  for (let i = 0; i < m; i++) { const c = q(src[3 * i]) + g * q(src[3 * i + 1]) + g * g * q(src[3 * i + 2]); cell[i] = c; cnt[c]++; }
  let sw = 0; for (let i = 0; i < m; i++) { w[i] = p ? 1 / Math.pow(cnt[cell[i]] + 1, p) : 1; sw += w[i]; }
  for (let i = 0; i < m; i++) w[i] *= m / sw;
  return w;
}

/**
 * Gradient liên hợp có tiền điều kiện Jacobi cho
 *   (AᵀWA + λs·Hess + λp·I) x = AᵀW·dst + λp·base
 * Hess = năng lượng đạo hàm bậc hai đầy đủ (∂rr, ∂gg, ∂bb và 2·∂rg, ∂rb, ∂gb), biên tự nhiên.
 */
function solve(st, dst, wt, n, lamSmooth, lamPrior, iters, x0, base) {
  const N = n * n * n, nn = n * n, { idx, wts, m } = st;
  let AtA;
  if (N * 27 < m * 8) {   // lưới thô: dựng sẵn AᵀWA (27 hàng xóm), mỗi vòng tốn theo số nút thay vì số mẫu
    const M = new Float64Array(N * 27), off = new Int32Array(27);
    for (let o = 0; o < 27; o++) off[o] = ((((o / 9) | 0) - 1) * n + (((o / 3) | 0) % 3 - 1)) * n + (o % 3 - 1);
    for (let i = 0; i < m; i++) { const q = wt ? wt[i] : 1; for (let k1 = 0; k1 < 8; k1++) { const a = idx[i * 8 + k1], w1 = wts[i * 8 + k1] * q; if (!w1) continue; for (let k2 = 0; k2 < 8; k2++) M[a * 27 + (((k2 >> 2) & 1) - ((k1 >> 2) & 1) + 1) * 9 + (((k2 >> 1) & 1) - ((k1 >> 1) & 1) + 1) * 3 + ((k2 & 1) - (k1 & 1) + 1)] += w1 * wts[i * 8 + k2]; } }
    const nz = []; for (let a = 0; a < N; a++) for (let o = 0; o < 27; o++) if (M[a * 27 + o]) { nz.push(a); break; }
    AtA = (x, out) => { out.fill(0); for (const a of nz) { let r = 0, g = 0, b = 0; for (let o = 0; o < 27; o++) { const v = M[a * 27 + o]; if (!v) continue; const j = (a + off[o]) * 3; r += v * x[j]; g += v * x[j + 1]; b += v * x[j + 2]; } out[a * 3] = r; out[a * 3 + 1] = g; out[a * 3 + 2] = b; } };
  } else {
    const tmpS = new Float64Array(m * 3);
    AtA = (x, out) => {
      for (let i = 0; i < m; i++) { let r = 0, g = 0, b = 0; for (let k = 0; k < 8; k++) { const j = idx[i * 8 + k] * 3, w = wts[i * 8 + k]; r += w * x[j]; g += w * x[j + 1]; b += w * x[j + 2]; } const q = wt ? wt[i] : 1; tmpS[3 * i] = r * q; tmpS[3 * i + 1] = g * q; tmpS[3 * i + 2] = b * q; }
      out.fill(0);
      for (let i = 0; i < m; i++) for (let k = 0; k < 8; k++) { const j = idx[i * 8 + k] * 3, w = wts[i * 8 + k]; out[j] += w * tmpS[3 * i]; out[j + 1] += w * tmpS[3 * i + 1]; out[j + 2] += w * tmpS[3 * i + 2]; }
    };
  }
  const hess = (x, out) => {
    out.fill(0);
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const j3 = ((b * n + g) * n + r) * 3;
      const ax = (s3) => { for (let c = 0; c < 3; c++) { const d = x[j3 - s3 + c] - 2 * x[j3 + c] + x[j3 + s3 + c]; out[j3 - s3 + c] += d; out[j3 + c] -= 2 * d; out[j3 + s3 + c] += d; } };
      const mx = (s3, t3) => { for (let c = 0; c < 3; c++) { const d = 2 * (x[j3 + s3 + t3 + c] - x[j3 + s3 + c] - x[j3 + t3 + c] + x[j3 + c]); out[j3 + s3 + t3 + c] += d; out[j3 + s3 + c] -= d; out[j3 + t3 + c] -= d; out[j3 + c] += d; } };
      const er = r < n - 1, eg = g < n - 1, eb = b < n - 1;
      if (r > 0 && er) ax(3); if (g > 0 && eg) ax(3 * n); if (b > 0 && eb) ax(3 * nn);
      if (er && eg) mx(3, 3 * n); if (er && eb) mx(3, 3 * nn); if (eg && eb) mx(3 * n, 3 * nn);
    }
  };
  const tmpH = new Float64Array(N * 3);
  const H = (x, out) => { AtA(x, out); hess(x, tmpH); for (let i = 0; i < N * 3; i++) out[i] += lamSmooth * tmpH[i] + lamPrior * x[i]; };
  const rhs = new Float64Array(N * 3), Md = new Float64Array(N);
  for (let i = 0; i < m; i++) { const q = wt ? wt[i] : 1; for (let k = 0; k < 8; k++) { const a = idx[i * 8 + k], w = wts[i * 8 + k] * q, j = a * 3; rhs[j] += w * dst[3 * i]; rhs[j + 1] += w * dst[3 * i + 1]; rhs[j + 2] += w * dst[3 * i + 2]; Md[a] += w * wts[i * 8 + k]; } }
  for (let i = 0; i < N * 3; i++) rhs[i] += lamPrior * base[i];
  for (let a = 0; a < N; a++) Md[a] = 1 / (Md[a] + 42 * lamSmooth + lamPrior);
  const x = Float64Array.from(x0), r = new Float64Array(N * 3), z = new Float64Array(N * 3), Hp = new Float64Array(N * 3);
  H(x, Hp); for (let i = 0; i < N * 3; i++) r[i] = rhs[i] - Hp[i];
  const prec = () => { for (let i = 0; i < N * 3; i++) z[i] = r[i] * Md[(i / 3) | 0]; };
  prec(); const p = Float64Array.from(z); let rs = 0; for (let i = 0; i < N * 3; i++) rs += r[i] * z[i];
  for (let it = 0; it < iters; it++) {
    H(p, Hp); let pHp = 0; for (let i = 0; i < N * 3; i++) pHp += p[i] * Hp[i];
    const a = rs / (pHp || 1e-12); let rr = 0;
    for (let i = 0; i < N * 3; i++) { x[i] += a * p[i]; r[i] -= a * Hp[i]; rr += r[i] * r[i]; }
    if (rr < 1e-14 * N) break;
    prec(); let rn = 0; for (let i = 0; i < N * 3; i++) rn += r[i] * z[i];
    const bt = rn / rs; for (let i = 0; i < N * 3; i++) p[i] = z[i] + bt * p[i];
    rs = rn;
  }
  return x;
}

/**
 * Học LUT n³ từ các cặp màu (src → dst, 0..1). Trả về RGBA dải n²×n giống file trong looks/
 * (lát = Blue, x trong lát = Red, y = Green). Tham số mặc định lấy từ FIT; truyền { v1: true } để dùng bộ giải cũ (1.10.3).
 */
export function fitLut(src, dst, opt = {}) {
  if (opt.v1) return fitLutV1(src, dst, opt);
  const o = { ...FIT, n: 33, ...opt }, nOut = o.n, top = o.levels[o.levels.length - 1];
  let wt = o.bal ? balanceWeights(src, o.bal) : null;
  const gm = o.deg ? globalModel(src, dst, o.ridge) : identityFn;
  let x = null, pn = 0, st = null;
  const lam = (ln) => { const s = (ln - 1) / (nOut - 1); return [o.lamSmooth * s ** 5, o.lamPrior * s ** 3]; };
  for (const ln of o.levels) {
    // cùng năng lượng liên tục trên mọi lưới: Hessian ∝ h⁻¹ ⇒ λ ∝ ((ln−1)/(nOut−1))^5 theo đơn vị nút, tiên nghiệm ∝ (…)^3
    const base = nodeIndex(ln, gm), [ls, lp] = lam(ln); st = stencil(src, ln);
    x = solve(st, dst, wt, ln, ls, lp, o.iters, x ? upsample(x, pn, ln) : base, base);
    pn = ln;
  }
  // trọng số bền vững (Cauchy): điểm lệch bất thường (lệch khung, phản sáng, chỉnh cục bộ) được giảm trọng số rồi giải lại
  for (let pass = 0; pass < (o.robust || 0); pass++) {
    const m = src.length / 3, res = new Float32Array(m);
    for (let i = 0; i < m; i++) { let e = 0; for (let c = 0; c < 3; c++) { let v = 0; for (let k = 0; k < 8; k++) v += st.wts[i * 8 + k] * x[st.idx[i * 8 + k] * 3 + c]; e += (v - dst[3 * i + c]) ** 2; } res[i] = Math.sqrt(e); }
    const sorted = Float32Array.from(res).sort(), c0 = Math.max(o.robustMin ?? 0.01, (o.robustK ?? 2.5) * sorted[m >> 1]);
    const w2 = new Float32Array(m); let sw = 0; for (let i = 0; i < m; i++) { w2[i] = (wt ? wt[i] : 1) / (1 + (res[i] / c0) ** 2); sw += w2[i]; }
    for (let i = 0; i < m; i++) w2[i] *= m / sw;
    wt = w2;
    const base = nodeIndex(pn, gm), [ls, lp] = lam(pn);
    x = solve(st, dst, wt, pn, ls, lp, o.iters, x, base);
  }
  if (top !== nOut) {
    x = upsample(x, top, nOut);
    if (o.refineP) x = solve(stencil(src, nOut), dst, wt, nOut, o.lamSmooth, o.refineP, o.refineIt, x, x);
  }
  return toStrip(x, nOut);
}
function toStrip(x, n) {   // xếp sang dải ảnh như looks/*.png: hàng = G, cột = B*n + R
  const W = n * n, rgba = new Uint8ClampedArray(W * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let rr = 0; rr < n; rr++) {
    const j = ((b * n + g) * n + rr) * 3, o = (g * W + b * n + rr) * 4;
    rgba[o] = Math.round(Math.min(1, Math.max(0, x[j])) * 255); rgba[o + 1] = Math.round(Math.min(1, Math.max(0, x[j + 1])) * 255); rgba[o + 2] = Math.round(Math.min(1, Math.max(0, x[j + 2])) * 255); rgba[o + 3] = 255;
  }
  return rgba;
}

/**
 * Bộ giải cũ (1.10.3, giữ làm dự phòng / đối chứng) – LUT n³ (gradient liên hợp): min Σ|LUT(src)−dst|² + λs·|ΔΔ LUT|² + λp·|LUT − đồng nhất|².
 * Trả về RGBA dải n²×n giống file trong looks/ (lát = Blue, x trong lát = Red, y = Green).
 */
export function fitLutV1(src, dst, { n = 33, lamSmooth = 1, lamPrior = 0.02, iters = 80 } = {}) {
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
