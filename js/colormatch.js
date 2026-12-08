// Ghép màu theo ảnh mẫu: từ ảnh đang chỉnh + 1 ảnh có màu muốn giống -> dựng LUT 3D (như một bộ màu sẵn có).
// Chạy hoàn toàn trên máy. Ba lớp, tính trong Oklab (đều theo cảm nhận mắt):
//   1. đường cong sáng–tối: khớp phân bố độ sáng (tương phản, đen, trắng)
//   2. màu theo vùng sáng: ám màu + độ đậm màu riêng cho vùng tối / trung / sáng (kiểu tách tông)
//   3. màu theo dải sắc: lệch sắc + độ đậm riêng từng dải (da, trời, cây…)
// Khớp theo thứ hạng (vùng tối của ảnh này ↔ vùng tối của ảnh mẫu) nên hai ảnh không cần cùng cảnh.

const BINS = 256, BANDS = 5, SECT = 12;

// ---- Oklab (dùng cùng một cặp biến đổi xuôi/ngược nên khớp tuyệt đối với dữ liệu LUT) ----
const eotf = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const oetf = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
function toLab(r, g, b, out) {
  r = eotf(r); g = eotf(g); b = eotf(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return out;
}
function fromLab(L, a, b, out) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  const c = (v) => oetf(Math.min(1, Math.max(0, v)));
  out[0] = c(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  out[1] = c(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  out[2] = c(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  return out;
}

/** Lấy mẫu điểm ảnh (RGBA 8-bit) -> mảng Lab, tối đa ~maxN điểm. */
function samples(px, maxN = 60000) {
  const n = px.length / 4, step = Math.max(1, Math.floor(n / maxN)), m = Math.ceil(n / step);
  const L = new Float32Array(m), A = new Float32Array(m), B = new Float32Array(m), t = [0, 0, 0];
  let k = 0;
  for (let i = 0; i < n; i += step) {
    if (px[4 * i + 3] < 128) continue;
    toLab(px[4 * i] / 255, px[4 * i + 1] / 255, px[4 * i + 2] / 255, t);
    L[k] = t[0]; A[k] = t[1]; B[k] = t[2]; k++;
  }
  return { L: L.subarray(0, k), A: A.subarray(0, k), B: B.subarray(0, k), n: k };
}

/** Hàm phân phối tích luỹ của L (0..1) trên BINS ô, có làm mượt nhẹ. */
function cdf(L) {
  const h = new Float64Array(BINS);
  for (const v of L) h[Math.min(BINS - 1, Math.max(0, Math.floor(v * BINS)))]++;
  const c = new Float64Array(BINS); let s = 0;
  for (let i = 0; i < BINS; i++) { s += h[i] + 1e-3; c[i] = s; }
  for (let i = 0; i < BINS; i++) c[i] /= s;
  return c;
}
const cdfAt = (c, v) => { const x = Math.min(BINS - 1, Math.max(0, v * BINS - 0.5)), i = Math.floor(x), f = x - i; return c[i] * (1 - f) + c[Math.min(BINS - 1, i + 1)] * f; };
function invCdf(c, p) {   // tìm L có F(L) = p
  let lo = 0, hi = BINS - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (c[mid] < p) lo = mid + 1; else hi = mid; }
  const c0 = lo > 0 ? c[lo - 1] : 0, f = (p - c0) / Math.max(1e-9, c[lo] - c0);
  return Math.min(1, Math.max(0, (lo + Math.min(1, Math.max(0, f))) / BINS));
}

/** Đường cong sáng: 65 điểm, đơn điệu, độ dốc giới hạn, trộn nhẹ với đường thẳng cho an toàn. */
function toneCurve(cs, cr, strength) {
  const N = 65, y = new Float64Array(N);
  for (let i = 0; i < N; i++) { const x = i / (N - 1); y[i] = invCdf(cr, cdfAt(cs, x)); }
  // làm mượt (3 lượt trung bình 3 điểm), rồi trộn với đường thẳng
  for (let it = 0; it < 3; it++) { const t = Float64Array.from(y); for (let i = 1; i < N - 1; i++) y[i] = (t[i - 1] + 2 * t[i] + t[i + 1]) / 4; }
  for (let i = 0; i < N; i++) y[i] = y[i] * strength + (i / (N - 1)) * (1 - strength);
  // đơn điệu + độ dốc 0.25..3 (không gãy, không bẹt)
  const dx = 1 / (N - 1);
  for (let i = 1; i < N; i++) y[i] = Math.min(y[i - 1] + 3 * dx, Math.max(y[i - 1] + 0.25 * dx, y[i]));
  const top = y[N - 1]; if (top > 1) for (let i = 0; i < N; i++) y[i] /= top;
  return (v) => { const x = Math.min(1, Math.max(0, v)) * (N - 1), i = Math.min(N - 2, Math.floor(x)), f = x - i; return y[i] * (1 - f) + y[i + 1] * f; };
}

const bandW = (p, k) => Math.exp(-(((p - (k + 0.5) / BANDS) * BANDS) ** 2) / 0.9);   // trọng số vùng sáng theo thứ hạng p (0..1)

/**
 * Theo từng vùng sáng: ám màu đo trên các điểm gần trung tính (trắng / xám / đen – dấu vết của tông màu đã chỉnh,
 * không phụ thuộc cảnh có gì), và độ trải màu (RMS) đo trên mọi điểm.
 * nw = tỉ lệ điểm trung tính (độ tin cậy của ám màu).
 */
function bandStats(S, cs) {
  const r = [];
  for (let k = 0; k < BANDS; k++) r.push({ w: 0, nw: 0, a: 0, b: 0, ma: 0, mb: 0, c: 0 });
  const P = new Float32Array(S.n);
  for (let i = 0; i < S.n; i++) {
    const p = (P[i] = cdfAt(cs, S.L[i])), C = Math.hypot(S.A[i], S.B[i]), g = Math.exp(-((C / 0.045) ** 2));
    for (let k = 0; k < BANDS; k++) {
      const w = bandW(p, k); if (w < 0.01) continue;
      const o = r[k]; o.w += w; o.ma += w * S.A[i]; o.mb += w * S.B[i];
      o.nw += w * g; o.a += w * g * S.A[i]; o.b += w * g * S.B[i];
    }
  }
  for (const o of r) { const w = Math.max(o.w, 1e-6); o.ma /= w; o.mb /= w; o.a /= Math.max(o.nw, 1e-6); o.b /= Math.max(o.nw, 1e-6); o.nw /= w; }
  for (let i = 0; i < S.n; i++) {
    for (let k = 0; k < BANDS; k++) { const w = bandW(P[i], k); if (w < 0.01) continue; const o = r[k]; o.c += w * ((S.A[i] - o.ma) ** 2 + (S.B[i] - o.mb) ** 2); }
  }
  for (const o of r) o.c = Math.sqrt(o.c / Math.max(o.w, 1e-6));
  return r;
}

/** Thống kê theo dải sắc: hướng sắc trung bình (vector), độ đậm trung bình, số lượng. */
function sectorStats(S) {
  const r = [];
  for (let k = 0; k < SECT; k++) r.push({ w: 0, x: 0, y: 0, c: 0 });
  for (let i = 0; i < S.n; i++) {
    const a = S.A[i], b = S.B[i], C = Math.hypot(a, b);
    if (C < 0.02) continue;   // gần xám: không có sắc rõ
    const h = Math.atan2(b, a), f = ((h / (2 * Math.PI)) * SECT + SECT) % SECT;
    const k0 = Math.floor(f), t = f - k0;
    for (const [k, w0] of [[k0 % SECT, 1 - t], [(k0 + 1) % SECT, t]]) {
      const w = w0 * Math.min(1, C / 0.06), o = r[k]; o.w += w; o.x += w * a / C; o.y += w * b / C; o.c += w * C;
    }
  }
  for (const o of r) { const w = Math.max(o.w, 1e-6); o.c /= w; o.h = Math.atan2(o.y, o.x); o.w /= S.n; }
  return r;
}

/**
 * Dựng hàm biến đổi màu từ ảnh nguồn -> ảnh mẫu.
 * @param {Uint8ClampedArray} srcPx RGBA của ảnh đang chỉnh (đúng không gian màu LUT nhận vào)
 * @param {Uint8ClampedArray} refPx RGBA của ảnh mẫu (cùng không gian)
 */
export function buildMatch(srcPx, refPx, { strength = 1 } = {}) {
  const S = samples(srcPx), R = samples(refPx);
  if (S.n < 100 || R.n < 100) throw new Error('Ảnh quá nhỏ');
  const cs = cdf(S.L), cr = cdf(R.L);
  const tone = toneCurve(cs, cr, strength);
  const bs = bandStats(S, cs), br = bandStats(R, cr);
  const band = bs.map((o, k) => ({
    // ám màu chỉ tin khi cả hai ảnh có đủ điểm trung tính ở vùng sáng này; ám tối đa ~0.06 (rất nặng)
    ma: o.a, mb: o.b,
    ta: o.a + Math.max(-0.06, Math.min(0.06, br[k].a - o.a)) * Math.min(1, Math.min(o.nw, br[k].nw) / 0.08) * strength,
    tb: o.b + Math.max(-0.06, Math.min(0.06, br[k].b - o.b)) * Math.min(1, Math.min(o.nw, br[k].nw) / 0.08) * strength,
    k: 1 + (Math.min(2.6, Math.max(0.5, (br[k].c + 0.004) / (o.c + 0.004))) - 1) * strength,
  }));
  // lớp 1+2 -> áp lên mẫu nguồn để tính lớp 3 trên kết quả (các lớp nối tiếp nhau)
  const step12 = (L, a, b, out) => {
    const p = cdfAt(cs, L); let w = 0, ma = 0, mb = 0, ta = 0, tb = 0, kk = 0;
    for (let k = 0; k < BANDS; k++) { const x = bandW(p, k), o = band[k]; w += x; ma += x * o.ma; mb += x * o.mb; ta += x * o.ta; tb += x * o.tb; kk += x * o.k; }
    ma /= w; mb /= w; ta /= w; tb /= w; kk /= w;
    // mỗi vùng sáng: đưa trung bình màu về của ảnh mẫu, độ trải màu quanh trung bình nhân theo tỉ lệ
    out[0] = tone(L); out[1] = ta + (a - ma) * kk; out[2] = tb + (b - mb) * kk;
    return out;
  };
  const S2 = { L: new Float32Array(S.n), A: new Float32Array(S.n), B: new Float32Array(S.n), n: S.n }, t = [0, 0, 0];
  for (let i = 0; i < S.n; i++) { step12(S.L[i], S.A[i], S.B[i], t); S2.L[i] = t[0]; S2.A[i] = t[1]; S2.B[i] = t[2]; }
  const ss = sectorStats(S2), sr = sectorStats(R);
  // mỗi dải: lệch sắc (≤ 25°) + hệ số độ đậm; tin cậy theo số lượng có ở CẢ hai ảnh
  let sect = ss.map((o, k) => {
    const conf = Math.min(1, Math.min(o.w, sr[k].w) / 0.02);
    let dh = sr[k].h - o.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    dh = Math.max(-0.44, Math.min(0.44, dh));
    const kc = Math.min(2.2, Math.max(0.55, (sr[k].c + 0.005) / (o.c + 0.005)));
    return { dh: dh * conf * strength, kc: 1 + (kc - 1) * conf * strength };
  });
  // làm mượt vòng quanh bánh xe màu
  sect = sect.map((_, k) => {
    const p = sect[(k + SECT - 1) % SECT], q = sect[(k + 1) % SECT], c = sect[k];
    return { dh: (p.dh + 2 * c.dh + q.dh) / 4, kc: (p.kc + 2 * c.kc + q.kc) / 4 };
  });
  const step3 = (L, a, b, out) => {
    const C = Math.hypot(a, b);
    if (C < 1e-5) { out[0] = L; out[1] = a; out[2] = b; return out; }
    const h = Math.atan2(b, a), f = ((h / (2 * Math.PI)) * SECT + SECT) % SECT, k0 = Math.floor(f) % SECT, k1 = (k0 + 1) % SECT, u = f - Math.floor(f);
    const g = Math.min(1, C / 0.03);   // gần xám: ít lệch sắc
    const dh = (sect[k0].dh * (1 - u) + sect[k1].dh * u) * g, kc = 1 + ((sect[k0].kc * (1 - u) + sect[k1].kc * u) - 1) * g;
    const h2 = h + dh, C2 = C * kc;
    out[0] = L; out[1] = C2 * Math.cos(h2); out[2] = C2 * Math.sin(h2);
    return out;
  };
  // lớp 4: khớp phân bố độ đậm màu (kiểu vibrance – màu nhạt được nâng nhiều, màu vốn đậm nâng ít)
  const CB = 200, CMAX = 0.32, Cs = new Float32Array(S.n), Cr = new Float32Array(R.n), t3 = [0, 0, 0];
  for (let i = 0; i < S.n; i++) { step3(S2.L[i], S2.A[i], S2.B[i], t3); Cs[i] = Math.hypot(t3[1], t3[2]) / CMAX; }
  for (let i = 0; i < R.n; i++) Cr[i] = Math.hypot(R.A[i], R.B[i]) / CMAX;
  const chroma = toneCurve(cdf(Cs), cdf(Cr), strength);
  const step4 = (L, a, b, out) => {
    const C = Math.hypot(a, b);
    const k = C > 1e-5 ? Math.min(3, chroma(C / CMAX) * CMAX / C) : 1;
    out[0] = L; out[1] = a * k; out[2] = b * k;
    return out;
  };
  const lab = [0, 0, 0], o2 = [0, 0, 0];
  return (r, g, b, out) => {
    toLab(r, g, b, lab);
    step12(lab[0], lab[1], lab[2], o2);
    step3(o2[0], o2[1], o2[2], lab);
    step4(lab[0], lab[1], lab[2], o2);
    return fromLab(o2[0], o2[1], o2[2], out);
  };
}

/** Nướng hàm màu thành ảnh LUT dải (n*n × n) như file .png trong looks/: lát b = Blue, x trong lát = Red, y = Green. */
export function bakeLut(fn, n = 33) {
  const W = n * n, rgba = new Uint8ClampedArray(W * n * 4), o = [0, 0, 0];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    fn(r / (n - 1), g / (n - 1), b / (n - 1), o);
    const d = (g * W + b * n + r) * 4;
    rgba[d] = Math.round(o[0] * 255); rgba[d + 1] = Math.round(o[1] * 255); rgba[d + 2] = Math.round(o[2] * 255); rgba[d + 3] = 255;
  }
  return rgba;
}

/**
 * Độ "giòn" của ảnh: tương phản cục bộ (bán kính 2% cạnh ngắn – cùng thang với Độ trong) và chi tiết mịn (3×3).
 * Phần này LUT không làm được: dùng để chọn Độ trong / Làm nét đi kèm màu ghép.
 */
export function crispness(px, w, h) {
  const n = w * h, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = (0.2126 * px[4 * i] + 0.7152 * px[4 * i + 1] + 0.0722 * px[4 * i + 2]) / 255;
  const box = (src, r) => {
    const t = new Float32Array(n), o = new Float32Array(n);
    for (let y = 0; y < h; y++) { let s = 0; const row = y * w;
      for (let x = -r; x <= r; x++) s += src[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { t[row + x] = s / (2 * r + 1); s += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0;
      for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { o[y * w + x] = s / (2 * r + 1); s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
    return o;
  };
  const bl = box(L, Math.max(2, Math.round(0.02 * Math.min(w, h)))), b1 = box(L, 1);
  let lc = 0, fine = 0, m = 0;
  for (let i = 0; i < n; i++) { if (L[i] < 0.02) continue; lc += Math.abs(L[i] - bl[i]); fine += Math.abs(L[i] - b1[i]); m++; }   // bỏ dải đen viền
  return { lc: lc / Math.max(1, m), fine: fine / Math.max(1, m) };
}
