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
export const FIT = { lamSmooth: 0.3, lamPrior: 0.002, deg: 2, ridge: 0.003, bal: 0.75, levels: [5, 9, 17], iters: 100, robust: 2, robustIt: 50, robustMin: 0.03, refineP: 0.05, refineIt: 20, unsureIt: 30 };

/** Khi có tiên nghiệm từ thư viện màu (js/lutprior.js): mô hình nền đáng tin hơn đa thức nên làm mượt nhẹ hơn, bám dữ liệu sát hơn. */
export const FIT_PRIOR = { lamSmooth: 0.03, lamPrior: 0.001, sigma: 0.15 };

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

/**
 * Mô hình nền từ thư viện màu: LUT ≈ trung bình + tổ hợp độ lệch của các LUT đã biết, hệ số ~ N(0, 1).
 * Ước lượng hậu nghiệm (MAP) từ cặp ảnh: màu có trong ảnh cho biết đây là kiểu màu nào, rồi suy ra màu không có trong ảnh
 * theo cách các bộ màu thật thường đi cùng nhau. Mỗi họ màu góp như nhau. prior.skip = họ bị loại (chỉ dùng khi đo).
 * Trả về fn(r,g,b,out) và sd(r,g,b) – độ lệch chuẩn hậu nghiệm lớn nhất trong ba kênh.
 */
export function priorModel(prior, src, dst, { sigma = FIT_PRIOR.sigma } = {}) {
  const G = prior.g, D = G * G * G * 3, use = prior.fams.map((f, k) => [f, k]).filter(([f]) => f !== prior.skip), K = use.length;
  const cnt = {}; for (const [f] of use) cnt[f] = (cnt[f] || 0) + 1;
  const w = use.map(([f]) => 1 / Math.sqrt(cnt[f])), sw = w.reduce((a, b) => a + b, 0);
  const mean = new Float64Array(D), B = new Float32Array(D * K);   // B[i*K + k]
  use.forEach(([, l], k) => { for (let i = 0; i < D; i++) mean[i] += w[k] / sw * prior.d[l * D + i] / 127; });
  use.forEach(([, l], k) => { const s = Math.sqrt(w[k] / sw); for (let i = 0; i < D; i++) B[i * K + k] = s * (prior.d[l * D + i] / 127 - mean[i]); });
  const at = (r, g, b, f) => {   // duyệt 8 nút quanh màu
    const p = Math.min(1, Math.max(0, r)) * (G - 1), q = Math.min(1, Math.max(0, g)) * (G - 1), s = Math.min(1, Math.max(0, b)) * (G - 1);
    const r0 = Math.min(G - 2, Math.floor(p)), g0 = Math.min(G - 2, Math.floor(q)), b0 = Math.min(G - 2, Math.floor(s)), fr = p - r0, fg = q - g0, fb = s - b0;
    for (let k = 0; k < 8; k++) { const dr = k & 1, dg = (k >> 1) & 1, db = k >> 2, v = (dr ? fr : 1 - fr) * (dg ? fg : 1 - fg) * (db ? fb : 1 - fb); if (v) f((((b0 + db) * G + g0 + dg) * G + r0 + dr) * 3, v); }
  };
  // gộp mẫu theo ô 17³: màu chiếm nhiều diện tích không lấn màu hiếm
  const cells = new Map(), Q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 16);
  for (let i = 0; i < src.length; i += 3) {
    const c = (Q(src[i + 2]) * 17 + Q(src[i + 1])) * 17 + Q(src[i]); let e = cells.get(c); if (!e) cells.set(c, e = new Float64Array(7));
    e[0]++; for (let k = 0; k < 3; k++) { e[1 + k] += src[i + k]; e[4 + k] += dst[i + k]; }
  }
  const C = [...cells.values()].map((e) => { const n = e[0]; return [n / (n + 2), e[1] / n, e[2] / n, e[3] / n, e[4] / n, e[5] / n, e[6] / n]; });
  const phi = C.map((e) => { const f = new Float64Array(3 * K); at(e[1], e[2], e[3], (j, v) => { for (let c = 0; c < 3; c++) for (let k = 0, o = (j + c) * K; k < K; k++) f[c * K + k] += v * B[o + k]; }); return f; });
  const res = C.map((e) => { const t = [e[4] - e[1], e[5] - e[2], e[6] - e[3]]; at(e[1], e[2], e[3], (j, v) => { for (let c = 0; c < 3; c++) t[c] -= v * mean[j + c]; }); return t; });
  // MAP với Cholesky; lượt 2 giảm trọng số ô lệch bất thường.
  const fit = () => {
    const rw = new Float64Array(C.length).fill(1), z = new Float64Array(K), A = new Float64Array(K * K);
    for (let pass = 0; pass < 2; pass++) {
      A.fill(0); z.fill(0);
      C.forEach((e, i) => { const q = e[0] * rw[i] / (sigma * sigma), f = phi[i]; for (let c = 0; c < 3; c++) for (let k = 0; k < K; k++) { const a = q * f[c * K + k]; z[k] += a * res[i][c]; for (let l = 0; l <= k; l++) A[k * K + l] += a * f[c * K + l]; } });
      for (let i = 0; i < K; i++) {
        A[i * K + i] += 1;
        for (let j = 0; j <= i; j++) { let s = A[i * K + j]; for (let k = 0; k < j; k++) s -= A[i * K + k] * A[j * K + k]; A[i * K + j] = i === j ? Math.sqrt(s) : s / A[j * K + j]; }
        let s = z[i]; for (let k = 0; k < i; k++) s -= A[i * K + k] * z[k]; z[i] = s / A[i * K + i];
      }
      for (let i = K - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < K; k++) s -= A[k * K + i] * z[k]; z[i] = s / A[i * K + i]; }
      if (pass) break;
      const e = C.map((_, i) => err(z, i)), c0 = Math.max(0.03, 2.5 * [...e].sort((a, b) => a - b)[e.length >> 1]); e.forEach((v, i) => { rw[i] = 1 / (1 + (v / c0) ** 2); });
    }
    return { z, A };
  };
  const err = (z, i) => { let s = 0; for (let c = 0; c < 3; c++) { let v = res[i][c]; for (let k = 0; k < K; k++) v -= phi[i][c * K + k] * z[k]; s += v * v; } return Math.sqrt(s); };
  const { z, A } = fit();
  const X = Float64Array.from(mean); for (let i = 0; i < D; i++) for (let k = 0; k < K; k++) X[i] += B[i * K + k] * z[k];
  const fn = (r, g, b, o) => { let x = r, y = g, t = b; at(r, g, b, (j, v) => { x += v * X[j]; y += v * X[j + 1]; t += v * X[j + 2]; }); o[0] = x; o[1] = y; o[2] = t; return o; };
  const sd = (r, g, b) => {
    const f = new Float64Array(3 * K); at(r, g, b, (j, v) => { for (let c = 0; c < 3; c++) for (let k = 0, o = (j + c) * K; k < K; k++) f[c * K + k] += v * B[o + k]; });
    let m = 0; for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < K; i++) { let v = f[c * K + i]; for (let k = 0; k < i; k++) v -= A[i * K + k] * f[c * K + k]; v /= A[i * K + i]; f[c * K + i] = v; s += v * v; } m = Math.max(m, s); }
    return Math.sqrt(m);
  };
  return { fn, sd };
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

// 33 độ lệch nút mà hệ phương trình có thể nối: hộp 3×3×3 (dữ liệu tam tuyến tính, Hessian chéo) + ±2 theo trục (Hessian thẳng)
const OFFS = []; for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
  const a = Math.abs(dx), b = Math.abs(dy), c = Math.abs(dz);
  if ((a <= 1 && b <= 1 && c <= 1) || (a + b + c === 2 && (a === 2 || b === 2 || c === 2))) OFFS.push([dx, dy, dz]);
}
const KO = new Int8Array(125).fill(-1); OFFS.forEach(([dx, dy, dz], k) => { KO[(dz + 2) * 25 + (dy + 2) * 5 + dx + 2] = k; });
const K = OFFS.length, KC = KO[62];   // 62 = (0,0,0)

/**
 * Dựng sẵn ma trận hệ (AᵀWA + λs·Hess + λp·I) dạng thưa, mỗi hàng ≤ 33 phần tử.
 * Hess = năng lượng đạo hàm bậc hai đầy đủ (∂rr, ∂gg, ∂bb và 2·∂rg, ∂rb, ∂gb), biên tự nhiên.
 */
const HESS = new Map();   // phần Hessian (λ = 1) chỉ phụ thuộc kích thước lưới – dựng một lần rồi dùng lại
function hessMatrix(n) {
  if (HESS.has(n)) return HESS.get(n);
  const N = n * n * n, nn = n * n, M = new Float32Array(N * K), ST = [1, n, nn];
  const term = (nodes, d, v, s) => { for (let p = 0; p < nodes.length; p++) for (let q = 0; q < nodes.length; q++) M[nodes[p] * K + KO[d[q] - d[p] + 62]] += s * v[p] * v[q]; };
  const D = [1, 5, 25], V3 = [1, -2, 1], V4 = [1, -1, -1, 1];
  for (let b = 0, j = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, j++) {
    const c = [r, g, b];
    for (let a = 0; a < 3; a++) if (c[a] > 0 && c[a] < n - 1) term([j - ST[a], j, j + ST[a]], [-D[a], 0, D[a]], V3, 1);
    for (let a = 0; a < 3; a++) for (let e = a + 1; e < 3; e++) if (c[a] < n - 1 && c[e] < n - 1) term([j, j + ST[a], j + ST[e], j + ST[a] + ST[e]], [0, D[a], D[e], D[a] + D[e]], V4, 2);
  }
  HESS.set(n, M); return M;
}
function assemble(st, wt, n, lamSmooth, lamPrior) {
  const N = n * n * n, nn = n * n, { idx, wts, m } = st, M = new Float64Array(N * K), Hm = hessMatrix(n);
  for (let i = 0; i < N * K; i++) M[i] = lamSmooth * Hm[i];
  // dữ liệu: cặp góc (k1, k2) của khối chứa mẫu
  const dk = new Int8Array(64); for (let k1 = 0; k1 < 8; k1++) for (let k2 = 0; k2 < 8; k2++) dk[k1 * 8 + k2] = KO[(((k2 >> 2) & 1) - ((k1 >> 2) & 1) + 2) * 25 + (((k2 >> 1) & 1) - ((k1 >> 1) & 1) + 2) * 5 + (k2 & 1) - (k1 & 1) + 2];
  for (let i = 0; i < m; i++) { const q = wt ? wt[i] : 1; for (let k1 = 0; k1 < 8; k1++) { const w1 = wts[i * 8 + k1] * q; if (!w1) continue; const r = idx[i * 8 + k1] * K; for (let k2 = 0; k2 < 8; k2++) M[r + dk[k1 * 8 + k2]] += w1 * wts[i * 8 + k2]; } }
  for (let j = 0; j < N; j++) M[j * K + KC] += lamPrior;
  // nén: chỉ giữ phần tử khác 0 (giá trị float32 – phép nhân ma trận bị giới hạn bởi băng thông bộ nhớ)
  const DJ = Int32Array.from(OFFS, ([dx, dy, dz]) => dz * nn + dy * n + dx);
  const ptr = new Int32Array(N + 1), col = new Int32Array(N * K), val = new Float32Array(N * K), dg = new Float64Array(N);
  let e = 0;
  for (let j = 0; j < N; j++) {
    const o = j * K;
    for (let k = 0; k < K; k++) { const v = M[o + k]; if (v !== 0) { col[e] = j + DJ[k]; val[e++] = v; } }
    ptr[j + 1] = e; dg[j] = M[o + KC];
  }
  return { ptr, col: col.subarray(0, e), val: val.subarray(0, e), dg };
}

/** Gradient liên hợp tiền điều kiện Jacobi trên ma trận đã dựng; vế phải = AᵀW·dst + λp·base. */
function solve(st, dst, wt, n, lamSmooth, lamPrior, iters, x0, base) {
  const N = n * n * n, { idx, wts, m } = st, S = assemble(st, wt, n, lamSmooth, lamPrior), { ptr, col, val, dg } = S;
  const H = (x, out) => { for (let j = 0; j < N; j++) { let r = 0, g = 0, b = 0; for (let e = ptr[j]; e < ptr[j + 1]; e++) { const v = val[e], c = col[e] * 3; r += v * x[c]; g += v * x[c + 1]; b += v * x[c + 2]; } out[3 * j] = r; out[3 * j + 1] = g; out[3 * j + 2] = b; } };
  const rhs = new Float64Array(N * 3);
  for (let i = 0; i < m; i++) { const q = wt ? wt[i] : 1; for (let k = 0; k < 8; k++) { const w = wts[i * 8 + k] * q, j = idx[i * 8 + k] * 3; rhs[j] += w * dst[3 * i]; rhs[j + 1] += w * dst[3 * i + 1]; rhs[j + 2] += w * dst[3 * i + 2]; } }
  for (let i = 0; i < N * 3; i++) rhs[i] += lamPrior * base[i];
  const x = Float64Array.from(x0), r = new Float64Array(N * 3), z = new Float64Array(N * 3), Hp = new Float64Array(N * 3);
  H(x, Hp); for (let i = 0; i < N * 3; i++) r[i] = rhs[i] - Hp[i];
  const prec = () => { for (let j = 0; j < N; j++) { const d = 1 / dg[j]; z[3 * j] = r[3 * j] * d; z[3 * j + 1] = r[3 * j + 1] * d; z[3 * j + 2] = r[3 * j + 2] * d; } };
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
  const o = { ...FIT, ...(opt.prior ? FIT_PRIOR : {}), n: 33, ...opt }, nOut = o.n, top = o.levels[o.levels.length - 1];
  let wt = o.bal ? balanceWeights(src, o.bal) : null;
  const pm = o.prior ? priorModel(o.prior, src, dst, o) : null, gm = pm ? pm.fn : o.deg ? globalModel(src, dst, o.ridge) : identityFn;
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
    x = solve(st, dst, wt, pn, ls, lp, o.robustIt ?? o.iters, x, base);
  }
  // độ không chắc: giải thêm một nghiệm kéo về ảnh gốc (thay vì mô hình toàn cục); hai nghiệm bất đồng ở đâu
  // nghĩa là màu ở đó phụ thuộc vào giả định chứ không phải dữ liệu
  let unsure = null;
  if (o.info) {
    const id = nodeIndex(pn, identityFn), [ls, lp] = lam(pn), alt = solve(st, dst, wt, pn, ls, lp, o.unsureIt, x, id);
    unsure = new Float32Array(pn * pn * pn);
    for (let j = 0; j < unsure.length; j++) unsure[j] = Math.max(Math.abs(x[3 * j] - alt[3 * j]), Math.abs(x[3 * j + 1] - alt[3 * j + 1]), Math.abs(x[3 * j + 2] - alt[3 * j + 2]));
  }
  if (top !== nOut) {
    x = upsample(x, top, nOut);
    if (o.refineP) x = solve(stencil(src, nOut), dst, wt, nOut, o.lamSmooth, o.refineP, o.refineIt, x, x);
  }
  if (o.prior) smoothGray(x, nOut);
  const rgba = toStrip(x, nOut);
  if (!o.info) return rgba;
  let risk = null;
  if (pm) { risk = new Float32Array(pn ** 3); for (let b = 0, j = 0; b < pn; b++) for (let g = 0; g < pn; g++) for (let r = 0; r < pn; r++, j++) risk[j] = RISK.unsure * unsure[j] + RISK.sd * pm.sd(r / (pn - 1), g / (pn - 1), b / (pn - 1)); }
  return { rgba, unsure: { d: unsure, n: pn }, risk: risk && { d: risk, n: pn } };
}
/**
 * Trục xám không được đảo chiều vì nhiễu / làm tròn. Dọc trục xám, nội suy tam tuyến tính trong một ô là đường Bernstein bậc 3 với
 * bốn hệ số: nút đầu, trung bình 3 nút “một bước”, trung bình 3 nút “hai bước”, nút cuối – dãy hệ số không giảm thì dải xám không đảo.
 * Chỉ sửa chỗ tụt rất nhỏ (≤ 3/255); đảo chiều thật của bộ màu được giữ. Sửa xong chốt luôn về mức 8 bit để làm tròn không gây đảo lại.
 */
function smoothGray(x, n) {
  const id = (r, g, b) => (b * n + g) * n + r, seq = [];
  for (let j = 0; j < n; j++) { seq.push([id(j, j, j)]); if (j < n - 1) seq.push([id(j + 1, j, j), id(j, j + 1, j), id(j, j, j + 1)], [id(j + 1, j + 1, j), id(j + 1, j, j + 1), id(j, j + 1, j + 1)]); }
  for (let c = 0; c < 3; c++) {
    const v = seq.map((q) => q.reduce((s, j) => s + Math.min(1, Math.max(0, x[3 * j + c])), 0) / q.length);
    const st = [];   // hồi quy đơn điệu (gộp các đoạn tụt)
    v.forEach((y) => { st.push([y, 1]); while (st.length > 1 && st[st.length - 1][0] < st[st.length - 2][0]) { const [b, m] = st.pop(), t = st[st.length - 1]; t[0] = (t[0] * t[1] + b * m) / (t[1] + m); t[1] += m; } });
    const mono = st.flatMap(([y, m]) => Array(m).fill(y));
    let last = 0;
    seq.forEach((q, i) => {
      if (Math.abs(mono[i] - v[i]) > 3 / 255) { last = 0; return; }
      const k = q.length, T = Math.max(last, Math.round(mono[i] * 255 * k) / k); last = T;   // tổng nguyên của nhóm, trung bình không giảm
      const w = q.map((j) => Math.min(255, Math.max(0, (x[3 * j + c] + mono[i] - v[i]) * 255))), f = w.map(Math.round); let d = Math.ceil(T * k - 1e-6) - f.reduce((a, b) => a + b, 0);
      while (d) { const s = Math.sign(d); let bi = -1, bv = -9; for (let a = 0; a < k; a++) { const h = (w[a] - f[a]) * s; if (h > bv && f[a] + s >= 0 && f[a] + s <= 255) { bv = h; bi = a; } } if (bi < 0) break; f[bi] += s; d -= s; }
      last = f.reduce((a, b) => a + b, 0) / k;
      q.forEach((j, a) => { x[3 * j + c] = f[a] / 255; });
    });
  }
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

/**
 * Từ mức này trở lên thì gợi ý thêm cặp. 0,05 bỏ lọt một ca lệch 7,7/255 (màu mạnh, học từ tường gạch áp cho hoàng hôn): ca đó
 * được 0,035 ở bộ thử nhưng chỉ 0,030 trong app vì cách thu nhỏ ảnh khác nhau, nên đặt 0,02 cho chắc.
 */
export const GAIN_MIN = 0.02;
/** Ít điểm hơn mức này thì không học (và cũng không gợi ý). */
export const PAIR_MIN = 500;
/**
 * Dấu nhận diện ảnh: trung bình màu m×m ô + tỉ lệ khung. Đổi tên, nén lại hay đổi cỡ vẫn ra gần như cũ.
 * Điểm ảnh nằm vắt qua hai ô được chia theo diện tích – gán trọn cho một ô thì cùng một ảnh ở hai cỡ ra lệch nhau.
 */
export function imageSig({ px, w, h }, m = 16) {
  const cut = (n) => Array.from({ length: n }, (_, x) => {   // điểm x phủ các ô nào, mỗi ô bao nhiêu
    const a = (x * m) / n, b = ((x + 1) * m) / n, o = [];
    for (let i = Math.floor(a); i < m && i < b; i++) { const k = Math.min(b, i + 1) - Math.max(a, i); if (k > 0) o.push(i, k); }
    return o;
  });
  const X = cut(w), Y = cut(h), s = new Float32Array(m * m * 3), row = new Float64Array(m * 3);
  for (let y = 0, p = 0; y < h; y++) {
    row.fill(0);
    for (let x = 0; x < w; x++, p += 4) for (let q = 0, c = X[x]; q < c.length; q += 2) { const j = 3 * c[q], k = c[q + 1]; row[j] += k * px[p]; row[j + 1] += k * px[p + 1]; row[j + 2] += k * px[p + 2]; }
    for (let q = 0, c = Y[y]; q < c.length; q += 2) for (let j = 0, o = 3 * m * c[q]; j < row.length; j++) s[o + j] += c[q + 1] * row[j];
  }
  return { s, r: w / h };
}
/** 'same' = cùng một ảnh · 'near' = gần giống (chụp liên tiếp cùng cảnh) · '' = ảnh khác. */
export function sameImage(a, b) {
  if (Math.abs(a.r / b.r - 1) > 0.03) return '';
  let e = 0; for (let i = 0; i < a.s.length; i++) e += Math.abs(a.s[i] - b.s[i]);
  e /= a.s.length; return e < SAME ? 'same' : e < NEAR ? 'near' : '';
}
const SAME = 2, NEAR = 12;   // đo thử: nén lại ≤ 1,1; hai ảnh khác nhau ≥ 25
/** Độ phủ mà một ảnh Trước sẽ đem lại nếu dùng làm cặp học (chưa cần ảnh Sau): lấy điểm và giữ lại 1/5 đúng như lúc học. */
export function beforeGrid(image, n = 17) {
  const s = pairSamples(image, image, { dx: 0, dy: 0 }); if (s.n < PAIR_MIN) return null;
  const src = new Float32Array(3 * (s.n - Math.floor(s.n / 5)));
  for (let i = 0, j = 0; i < s.n; i++) { if (i % 5 === 4) continue; for (let c = 0; c < 3; c++) src[j++] = s.src[3 * i + c]; }
  return coverageGrid(src, n);
}
/** Phần màu của ảnh đích (0..1) mà ảnh ứng viên bù thêm cho các cặp đã học. Ô có a mẫu còn thiếu 3/(3+a). */
export function coverGain(base, extra, px) {
  const n = base.n, st = 4 * Math.max(1, Math.floor(px.length / 16000)), q = (v) => Math.round((v * (n - 1)) / 255);
  let sum = 0, k = 0;
  for (let p = 0; p < px.length; p += st) {
    const j = (q(px[p + 2]) * n + q(px[p + 1])) * n + q(px[p]), a = base.d[j];
    sum += 3 / (3 + a) - 3 / (3 + a + extra.d[j]); k++;
  }
  return k ? sum / k : 0;
}

// nhóm màu dễ hiểu cho người dùng (theo HSV của điểm ảnh)
function colorGroup(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
  if (v < 0.16) return 'vùng tối';
  if (s < 0.15) return mn > 225 ? 'vùng rất sáng' : 'xám / trung tính';
  let h = 0, d = mx - mn;
  if (mx === r) h = ((g - b) / d + 6) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  h *= 60;
  if (h < 15 || h >= 345) return 'đỏ';
  if (h < 45) return s < 0.65 && v > 0.35 ? 'da / cam nhạt' : 'cam';
  if (h < 70) return 'vàng';
  if (h < 165) return 'xanh lá';
  if (h < 260) return 'xanh lam / trời';
  if (h < 300) return 'tím';
  return 'hồng';
}
/** Như uncovered() nhưng kèm các nhóm màu chiếm phần lớn vùng chưa học (mỗi nhóm ≥ 4% ảnh, tối đa 2 nhóm). */
export function uncoveredColors(grid, px, minCount = 3) {
  return pickColors(grid, px, (v) => v < minCount);
}
function pickColors(grid, px, bad) {
  const { d, n } = grid, step = Math.max(1, Math.floor(px.length / 4 / 40000)), cnt = new Map();
  let u = 0, k = 0, sum = 0;
  for (let i = 0; i < px.length; i += 4 * step) {
    const r = Math.round((px[i] / 255) * (n - 1)), g = Math.round((px[i + 1] / 255) * (n - 1)), b = Math.round((px[i + 2] / 255) * (n - 1)), v = d[(b * n + g) * n + r];
    k++; sum += v;
    if (!bad(v)) continue;
    u++; const name = colorGroup(px[i], px[i + 1], px[i + 2]); cnt.set(name, (cnt.get(name) || 0) + 1);
  }
  const groups = [...cnt].map(([name, c]) => ({ name, frac: c / k })).filter((x) => x.frac >= 0.04).sort((a, b) => b.frac - a.frac).slice(0, 2);
  return { u: k ? u / k : 0, mean: k ? sum / k : 0, groups };
}
/** Độ bất đồng giữa hai nghiệm (kéo về mô hình toàn cục / kéo về ảnh gốc) trên các màu của ảnh px:
 * mean = trung bình theo thang 0–255, u = tỉ lệ điểm ảnh bất đồng > 0,04 (~10/255), groups = nhóm màu đó.
 * Trên 94 ca thử (unsureIt 30): mean > 2 bỏ sót 1/12 ca sai > 6, báo nhầm 3/78 ca sai < 5; mean > 3: 1/12 và 1/78
 * (theo tỉ lệ chưa phủ > 10%: 2/12 và 16/78; > 30%: 3/12 và 1/78). */
export function unsureColors(ugrid, px, thr = 0.04) {
  const r = pickColors(ugrid, px, (v) => v > thr);
  return { ...r, mean: r.mean * 255 };
}

/** Hệ số ước lượng sai số, hồi quy trên 240 ca (80 cảnh Open Images × 41 LUT, kiểm chéo theo họ màu). */
export const RISK = { unsure: 0.149, sd: 0.355, cover: 1.926, base: -0.83, warn: 4.5, strong: 6.5 };
/**
 * Ước lượng MAE (0–255) khi áp LUT đã học lên ảnh px. risk = bản đồ từ fitLut({ info, prior }): bất đồng hai nghiệm + độ lệch chuẩn hậu nghiệm;
 * cov = độ phủ của cặp học; bộ màu đổi càng mạnh thì vùng chưa phủ càng dễ lệch. Trả về { e, u, groups }.
 */
export function estimateError(risk, cov, rgba, n, px) {
  const c = uncoveredColors(cov, px), step = Math.max(1, Math.floor(px.length / 4 / 4000)) * 4, o = [0, 0, 0]; let k = 0, m = 0;
  for (let i = 0; i < px.length; i += step) { lutAt(rgba, n, px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, o); for (let a = 0; a < 3; a++) k += Math.abs(o[a] * 255 - px[i + a]); m += 3; }
  return { e: Math.max(0, RISK.cover * c.u * Math.sqrt(m ? k / m : 0) + unsureColors(risk, px).mean + RISK.base), u: c.u, groups: c.groups };
}
