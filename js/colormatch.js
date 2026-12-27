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
// Dữ liệu vào LUT là Display P3 (mã hoá sRGB-TRC) → ma trận P3 tuyến tính → LMS của Oklab (không dùng ma trận sRGB).
function toLab(r, g, b, out) {
  r = eotf(r); g = eotf(g); b = eotf(b);
  const l = Math.cbrt(0.4813798274 * r + 0.4621183931 * g + 0.0565017776 * b);
  const m = Math.cbrt(0.2288319766 * r + 0.6532168199 * g + 0.1179512459 * b);
  const s = Math.cbrt(0.0839457090 * r + 0.2241653079 * g + 0.6918889972 * b);
  out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return out;
}
function labToLin(L, a, b, o) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  o[0] = 3.1277695616 * l - 2.2571363114 * m + 0.1293668496 * s;
  o[1] = -1.0910094489 * l + 2.4133320823 * m - 0.3223227331 * s;
  o[2] = -0.0260104791 * l - 0.5080416408 * m + 1.5340521199 * s;
  return o;
}
const inGamut = (o) => o[0] >= -1e-4 && o[1] >= -1e-4 && o[2] >= -1e-4 && o[0] <= 1.0001 && o[1] <= 1.0001 && o[2] <= 1.0001;
/** Oklab → P3 mã hoá. Màu vượt gam: giảm độ đậm (giữ độ sáng + hướng sắc) tới khi vừa, thay vì cắt từng kênh. */
function fromLab(L, a, b, out) {
  L = Math.min(1, Math.max(0, L));
  if (!inGamut(labToLin(L, a, b, out))) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 7; i++) { const k = (lo + hi) / 2; if (inGamut(labToLin(L, a * k, b * k, out))) lo = k; else hi = k; }
    labToLin(L, a * lo, b * lo, out);
  }
  for (let i = 0; i < 3; i++) out[i] = oetf(Math.min(1, Math.max(0, out[i])));
  return out;
}

/** Lấy mẫu điểm ảnh (RGBA 8-bit) -> mảng Lab, tối đa ~maxN điểm. */
export function samples(px, maxN = 60000) {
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

/**
 * Đường sáng chỉ theo điểm đen / điểm trắng (đầu và cuối phân bố) – không phụ thuộc cảnh có gì nhiều.
 * Dùng khi hai ảnh khác cảnh: lấy độ "nhả đen", "cắt trắng" của mẫu, giữ vùng giữa theo ảnh nguồn.
 */
function toneEnds(cs, cr, k) {
  const q = (c, p) => invCdf(c, p);
  const s0 = q(cs, 0.01), s1 = q(cs, 0.99), r0 = q(cr, 0.01), r1 = q(cr, 0.99);
  const lo = s0 + (Math.max(-0.08, Math.min(0.12, r0 - s0))) * k, hi = s1 + (Math.max(-0.15, Math.min(0.08, r1 - s1))) * k;
  const span = Math.max(0.05, s1 - s0), out = Math.max(0.05, hi - lo);
  return (v) => {
    v = Math.min(1, Math.max(0, v));
    // đoạn giữa: tuyến tính s0..s1 → lo..hi; hai đầu nối mượt về 0 / 1
    if (v <= s0) return s0 > 1e-4 ? (v / s0) * lo : lo;
    if (v >= s1) return s1 < 1 - 1e-4 ? hi + ((v - s1) / (1 - s1)) * (1 - hi) : hi;
    return lo + ((v - s0) / span) * out;
  };
}

/**
 * Độ giống cảnh (0..1) giữa hai ảnh theo nội dung màu: tỉ lệ các dải sắc (có làm mượt để chịu được lệch sắc nhẹ do bộ màu)
 * và tỉ lệ điểm sáng/tối. Cùng một ảnh đã chỉnh màu → gần 1; biển so với chân dung trong quán → thấp.
 */
export function sceneSim(S, R) {
  const hist = (X) => {
    const h = new Float64Array(SECT + 1);
    for (let i = 0; i < X.n; i++) {
      const C = Math.hypot(X.A[i], X.B[i]);
      if (C < 0.03) { h[SECT] += 1; continue; }
      const f = ((Math.atan2(X.B[i], X.A[i]) / (2 * Math.PI)) * SECT + SECT) % SECT, k0 = Math.floor(f) % SECT, t = f - Math.floor(f);
      h[k0] += 1 - t; h[(k0 + 1) % SECT] += t;
    }
    const sm = new Float64Array(SECT + 1);
    for (let k = 0; k < SECT; k++) sm[k] = (h[(k + SECT - 1) % SECT] + 2 * h[k] + h[(k + 1) % SECT]) / 4;
    sm[SECT] = h[SECT];
    const t = sm.reduce((a, b) => a + b, 0) || 1; return sm.map((v) => v / t);
  };
  const hs = hist(S), hr = hist(R);
  let bc = 0; for (let k = 0; k <= SECT; k++) bc += Math.sqrt(hs[k] * hr[k]);
  const cs = cdf(S.L), cr = cdf(R.L); let ks = 0;
  for (let i = 0; i < BINS; i++) ks = Math.max(ks, Math.abs(cs[i] - cr[i]));
  return { bc, ks };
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
export function buildMatch(srcPx, refPx, { strength = 1, tone: kTone = 1, cast: kCast = 1, spread: kSpread = 1, hue: kHue = 1, chroma: kChroma = 1, S: S0 = null, R: R0 = null, toneMode = 'full' } = {}) {
  const S = S0 || samples(srcPx), R = R0 || samples(refPx);
  if (S.n < 100 || R.n < 100) throw new Error('Ảnh quá nhỏ');
  const cs = cdf(S.L), cr = cdf(R.L);
  const tone = toneMode === 'ends' ? toneEnds(cs, cr, strength * kTone) : toneCurve(cs, cr, strength * kTone);
  const bs = bandStats(S, cs), br = bandStats(R, cr);
  const band = bs.map((o, k) => ({
    // ám màu chỉ tin khi cả hai ảnh có đủ điểm trung tính ở vùng sáng này; ám tối đa ~0.06 (rất nặng)
    ma: o.a, mb: o.b,
    ta: o.a + Math.max(-0.06, Math.min(0.06, br[k].a - o.a)) * Math.min(1, Math.min(o.nw, br[k].nw) / 0.08) * strength * kCast,
    tb: o.b + Math.max(-0.06, Math.min(0.06, br[k].b - o.b)) * Math.min(1, Math.min(o.nw, br[k].nw) / 0.08) * strength * kCast,
    k: 1 + (Math.min(2.6, Math.max(0.5, (br[k].c + 0.004) / (o.c + 0.004))) - 1) * strength * kSpread,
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
    return { dh: dh * conf * strength * kHue, kc: 1 + (kc - 1) * conf * strength * kHue };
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
  const chroma = toneCurve(cdf(Cs), cdf(Cr), strength * kChroma);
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

// ---------- ghép theo vùng (da · quần áo · tóc · nền) ----------
// Mặt nạ AI: RGBA 8-bit, R = da, G = quần áo, B = tóc, nền = phần còn lại (như uMask của bộ vẽ).
// Kết quả là 4 hàng đường cong (256 mức sáng) áp SAU LUT chung, cùng định dạng looks/*_vung.json:
// mỗi mức: L ra, độ đậm/2, (da + 0.05)·10, (db + 0.05)·10 → RGBA 8-bit.
const RB = 8;   // số ô độ sáng khi thống kê từng vùng
function regionStats(img, mask, fn) {
  const st = []; for (let k = 0; k < 4; k++) { st.push([]); for (let j = 0; j < RB; j++) st[k].push({ w: 0, a: 0, b: 0, c: 0 }); }
  const { px, w, h } = img, lab = [0, 0, 0], o = [0, 0, 0];
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = (y * w + x) * 4;
    let r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    if (fn) { fn(r, g, b, o); r = o[0]; g = o[1]; b = o[2]; }
    toLab(r, g, b, lab);
    const mx = Math.min(mask.w - 1, Math.floor((x / w) * mask.w)), my = Math.min(mask.h - 1, Math.floor((y / h) * mask.h)), m = (my * mask.w + mx) * 4;
    const ws = [mask.data[m] / 255, mask.data[m + 1] / 255, mask.data[m + 2] / 255]; ws.push(Math.max(0, 1 - ws[0] - ws[1] - ws[2]));
    const f = Math.min(RB - 1 - 1e-6, Math.max(0, lab[0] * RB - 0.5)), j0 = Math.floor(f), t = f - j0;
    const C = Math.hypot(lab[1], lab[2]);
    for (let k = 0; k < 4; k++) {
      if (ws[k] < 0.02) continue;
      for (const [j, wj] of [[j0, 1 - t], [Math.min(RB - 1, j0 + 1), t]]) {
        const q = st[k][j], ww = ws[k] * wj; q.w += ww; q.a += ww * lab[1]; q.b += ww * lab[2]; q.c += ww * C;
      }
    }
  }
  let tot = 0; for (const row of st) for (const q of row) tot += q.w;
  for (const row of st) for (const q of row) { if (q.w > 0) { q.a /= q.w; q.b /= q.w; q.c /= q.w; } q.w /= tot || 1; }
  return st;
}
export const regionStatsOf = regionStats;
/**
 * Đường cong theo vùng: vùng nào CẢ HAI ảnh đều có thì kéo màu (ám + độ đậm theo từng mức sáng) về phía mẫu;
 * vùng chỉ có ở một bên thì để nguyên (chỉ còn LUT chung). Da: bảo vệ – kéo phần lớn về màu da gốc của ảnh đang chỉnh.
 * @param pre  thống kê vùng của ảnh nguồn TRƯỚC LUT · @param post thống kê sau LUT chung · @param ref thống kê ảnh mẫu
 */
export function regionCurves(pre, post, ref, { transfer = 0.7, protect = 0.8, skinLight = 0 } = {}) {
  const out = new Uint8Array(256 * 4 * 4), q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  // Trọng tâm sáng của vùng da, tính được cả với mẫu đã lưu từ phiên bản cũ.
  const skinMean = (row) => {
    let sum = 0, mass = 0;
    row.forEach(({ w }, j) => { mass += w; sum += w * (j + 0.5) / RB; });
    return { L: sum / (mass || 1), mass };
  };
  const src = skinMean(pre[0]), dst = skinMean(post[0]), target = skinMean(ref[0]);
  const confidence = smooth01(0.0006, 0.0035, Math.min(src.mass, dst.mass, target.mass));
  // Không ép hai ảnh khác ánh sáng về cùng một mức. Giảm lực ở sát đen/trắng.
  const lift = skinLight * confidence * Math.min(0.06, Math.max(0,
    src.L - dst.L + 0.45 * (target.L - src.L)));
  const info = [];
  for (let k = 0; k < 4; k++) {
    const row = [];
    for (let j = 0; j < RB; j++) {
      const P = post[k][j], R = ref[k][j], S = pre[k][j].w > 0 ? pre[k][j] : P;
      const conf = Math.min(1, Math.min(P.w, R.w) / 0.004);
      let da = 0, db = 0, g = 1;
      if (k === 0 && P.w > 0) {
        // da: giữ sắc + độ đậm da gốc (protect), phần còn lại theo da của mẫu (nếu mẫu có da)
        const T = R.w > 0 ? R : P;   // mẫu không có da: phần không bảo vệ theo LUT chung
        // Ô rất ít da mẫu (môi, viền tóc) không đủ tin cậy để đổi màu cả vùng da.
        const mix = (1 - protect) * (R.w > 0 ? Math.min(1, R.w / 0.002) : 1);
        const tA = S.a + mix * (T.a - S.a), tB = S.b + mix * (T.b - S.b), tC = S.c + mix * (T.c - S.c);
        const cs = Math.min(1, P.w / 0.002);
        g = 1 + (Math.min(1.5, Math.max(0.65, (tC + 0.004) / (P.c + 0.004))) - 1) * cs;
        // Bộ vẽ nhân g trước khi cộng độ lệch, cần trừ phần đã nhân.
        da = (tA - P.a) * cs - (g - 1) * P.a;
        db = (tB - P.b) * cs - (g - 1) * P.b;
      } else if (conf > 0) {
        da = (R.a - P.a) * transfer * conf; db = (R.b - P.b) * transfer * conf;
        g = 1 + (Math.min(1.4, Math.max(0.7, (R.c + 0.004) / (P.c + 0.004))) - 1) * transfer * conf;
      }
      row.push({ da: Math.max(-0.035, Math.min(0.035, da)), db: Math.max(-0.035, Math.min(0.035, db)), g });
    }
    info.push(row);
    for (let i = 0; i < 256; i++) {
      const L = i / 255, f = Math.min(RB - 1 - 1e-6, Math.max(0, L * RB - 0.5)), j0 = Math.floor(f), t = f - j0, j1 = Math.min(RB - 1, j0 + 1);
      const a = row[j0], b = row[j1], da = a.da * (1 - t) + b.da * t, db = a.db * (1 - t) + b.db * t, g = a.g * (1 - t) + b.g * t;
      const o = (k * 256 + i) * 4;
      out[o] = q(k === 0 ? L + lift * 4 * L * (1 - L) : L); out[o + 1] = q(g / 2); out[o + 2] = q((da + 0.05) * 10); out[o + 3] = q((db + 0.05) * 10);
    }
  }
  return { curves: out, info };
}

const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Khoảng cách phân phối màu giữa hai bộ mẫu: lệch phân phối sáng + lệch ám trung bình (để chọn có chạy lượt 2 không). */
function distDist(S, R) {
  const cs = cdf(S.L), cr = cdf(R.L); let d = 0;
  for (let i = 0; i < BINS; i++) d += Math.abs(cs[i] - cr[i]);
  const m = (X) => { let a = 0, b = 0, c = 0; for (let i = 0; i < X.n; i++) { a += X.A[i]; b += X.B[i]; c += Math.hypot(X.A[i], X.B[i]); } return [a / X.n, b / X.n, c / X.n]; };
  const ms = m(S), mr = m(R);
  return d / BINS + 4 * (Math.abs(ms[0] - mr[0]) + Math.abs(ms[1] - mr[1]) + Math.abs(ms[2] - mr[2]));
}
function applyFn(fn, px, maxN = 60000) {
  const n = px.length / 4, step = Math.max(1, Math.floor(n / maxN)), out = new Uint8ClampedArray(Math.ceil(n / step) * 4), o = [0, 0, 0];
  let k = 0;
  for (let i = 0; i < n; i += step, k += 4) {
    fn(px[4 * i] / 255, px[4 * i + 1] / 255, px[4 * i + 2] / 255, o);
    out[k] = o[0] * 255; out[k + 1] = o[1] * 255; out[k + 2] = o[2] * 255; out[k + 3] = px[4 * i + 3];
  }
  return out;
}

/**
 * Ghép màu trọn gói → LUT dải (n*n × n), kèm .info:
 * - ảnh trùng ảnh mẫu → LUT đồng nhất (không đổi gì);
 * - lực theo độ giống cảnh: cùng cảnh → đủ lực; khác cảnh → giảm dần (đường tông theo phân phối sáng là phần làm hỏng ảnh khác cảnh nhất);
 * - lượt 2 (học lại trên ảnh đã ghép) chỉ giữ khi thật sự kéo gần ảnh mẫu hơn.
 */
// blend: khoảng w trộn từ "chỉ hai đầu sáng/tối" sang "cả đường tông"; tone…chroma: lực từng phần khi khác cảnh
export const STRUCT = [0.4, 0.7];   // độ giống bố cục → coi là cùng cảnh
export const LOW = { blend: [0.65, 0.95], tone: 0.5, cast: 0.35, spread: 0.25, hue: 0.35, chroma: 0.25 };
let V_LO = 0.2, V_HI = 0.45;   // độ giống cảnh (sắc − lệch sáng): dưới V_LO gần như giữ nguyên
export function setV(a, b) { V_LO = a; V_HI = b; }   // cho bộ thử
/**
 * Độ giống bố cục (−1..1, ~1 = cùng khung hình): so bản đồ cạnh (độ lớn gradient độ sáng, đã chuẩn hoá) ở 64 điểm ngang,
 * dò lệch ±2 điểm. Không phụ thuộc màu / đường tông – nhận ra ảnh mẫu là CHÍNH ảnh này đã chỉnh màu mạnh.
 * Khác tỉ lệ khung → 0.
 */
export function structSim(a, aw, ah, b, bw, bh) {
  if (!aw || !ah || !bw || !bh || Math.abs((aw / ah) / (bw / bh) - 1) > 0.03) return 0;
  const W = 64, H = Math.max(8, Math.round((W * ah) / aw));
  const edges = (px, w, h) => {
    const L = new Float32Array(W * H), c = new Float32Array(W * H);
    for (let y = 0; y < h; y++) { const Y = Math.min(H - 1, Math.floor((y * H) / h));
      for (let x = 0; x < w; x++) { const X = Math.min(W - 1, Math.floor((x * W) / w)), i = (y * w + x) * 4; L[Y * W + X] += 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; c[Y * W + X]++; } }
    for (let i = 0; i < W * H; i++) L[i] /= c[i] || 1;
    const G = new Float32Array(W * H); let m = 0, k = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; G[i] = Math.log1p(Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + W] - L[i - W])); m += G[i]; k++; }
    m /= k; let v = 0; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; G[i] -= m; v += G[i] * G[i]; }
    v = Math.sqrt(v / k) || 1; for (let i = 0; i < W * H; i++) G[i] /= v;
    return G;
  };
  const A = edges(a, aw, ah), B = edges(b, bw, bh);
  let best = -1;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    let s = 0, k = 0;
    for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { s += A[y * W + x] * B[(y + dy) * W + x + dx]; k++; }
    best = Math.max(best, s / k);
  }
  return best;
}
// Khác bố cục: hoa, áo đỏ trong mẫu có thể làm nhiều bước tăng độ đậm chồng lên nhau.
// Giới hạn mềm trên LUT cuối (kể cả lượt 2), ngay cả khi máy chưa cài tách vùng.
// Đây chỉ là ước lượng theo màu, nên giữ nguyên màu đậm và các thay đổi nhỏ.
function guardWarmTones(fn, amount) {
  if (amount <= 0) return fn;
  const src = [0, 0, 0], dst = [0, 0, 0];
  return (r, g, b, out) => {
    fn(r, g, b, out);
    const [L, a, y] = toLab(r, g, b, src);
    const C = Math.hypot(a, y);
    const warm = smooth01(-0.012, 0.012, a) * smooth01(-0.035, -0.004, y)
      * (1 - smooth01(0.09, 0.16, C)) * smooth01(0.22, 0.42, L);
    if (!warm) return out;
    toLab(out[0], out[1], out[2], dst);
    const excess = Math.hypot(dst[1], dst[2]) - C;
    const risk = amount * warm * smooth01(0.003, 0.032, excess);
    if (!risk) return out;
    const dl = dst[0] - L, da = dst[1] - a, db = dst[2] - y;
    const k = 1 - risk * (1 - Math.min(1, 0.009 / Math.hypot(da, db)));
    return fromLab(dst[0] - risk * Math.min(0, dl + 0.012), a + da * k, y + db * k, out);
  };
}

export function matchLut(srcPx, refPx, { n = 33, S: S0 = null, R: R0 = null, sw = srcPx?.w, sh = srcPx?.h, rw = refPx?.w, rh = refPx?.h } = {}) {
  const S = S0 || samples(srcPx), R = R0 || samples(refPx);
  if (S.n < 100 || R.n < 100) throw new Error('Ảnh quá nhỏ');
  const sim = sceneSim(S, R), score = sim.bc - sim.ks;
  const d0 = distDist(S, R);
  if (d0 < 0.015 && sim.ks < 0.05 && sim.bc > 0.998) {   // cùng một ảnh (chỉ khác cỡ / nén lại)
    const id = bakeLut((r, g, b, o) => { o[0] = r; o[1] = g; o[2] = b; return o; }, n);
    id.info = { ident: true, sim, w: 0, pass2: false }; return id;
  }
  // cùng khung hình (ảnh mẫu là chính ảnh này đã chỉnh màu) → đủ lực dù màu đã đổi nhiều
  const st = srcPx && refPx ? structSim(srcPx, sw, sh, refPx, rw, rh) : 0;
  // Cảnh khác nhau vẫn có thể trùng histogram. Tránh áp toàn bộ tương phản
  // và độ đậm của nền mẫu lên chân dung, vẫn giữ đủ lực khi trùng bố cục.
  const crossScene = 1 - smooth01(...STRUCT, st);
  const w = Math.max(Math.min(smooth01(0.35, 0.6, score), 1 - 0.38 * crossScene), 1 - crossScene);
  // khác cảnh: chỉ kéo hai đầu sáng/tối + ám màu nhẹ; càng ít điểm chung càng nhẹ, rất khác → gần như giữ nguyên
  // (không đủ bằng chứng đâu là màu đã chỉnh, đâu là màu của vật / ánh sáng trong cảnh)
  const v = smooth01(V_LO, V_HI, score);
  const opt = w >= 0.3 ? { tone: w, cast: w, spread: w, hue: w, chroma: w }
    : { toneMode: 'ends', tone: LOW.tone * v, cast: (LOW.cast + 0.3 * w) * v, spread: LOW.spread * v, hue: LOW.hue * v, chroma: LOW.chroma * v };
  // cảnh giống vừa: trộn mềm giữa "chỉ kéo hai đầu sáng/tối" và "cả đường tông" (không nhảy lực ở một ngưỡng)
  let f1;
  const tFull = smooth01(LOW.blend[0], LOW.blend[1], w);
  if (w < 0.3 || tFull >= 1) f1 = buildMatch(null, null, { S, R, ...opt });
  else if (tFull <= 0) f1 = buildMatch(null, null, { S, R, ...opt, toneMode: 'ends' });
  else {
    const fa = buildMatch(null, null, { S, R, ...opt, toneMode: 'ends' }), fb = buildMatch(null, null, { S, R, ...opt }), ta = [0, 0, 0], tb = [0, 0, 0];
    f1 = (r, g, b, o) => { fa(r, g, b, ta); fb(r, g, b, tb); for (let c = 0; c < 3; c++) o[c] = ta[c] + (tb[c] - ta[c]) * tFull; return o; };
  }
  let fn = f1, pass2 = false;
  if (w >= 0.9 && srcPx) {
    const o1 = applyFn(f1, srcPx), S1 = samples(o1), d1 = distDist(S1, R);
    const f2 = buildMatch(null, null, { S: S1, R, ...opt, toneMode: tFull >= 0.5 ? 'full' : 'ends' }), t = [0, 0, 0];
    const f12 = (r, g, b, o) => { f1(r, g, b, t); return f2(t[0], t[1], t[2], o); };
    const d2 = distDist(samples(applyFn(f12, srcPx)), R);
    if (d2 < d1 * 0.85) { fn = f12; pass2 = true; }
  }
  const lut = bakeLut(guardWarmTones(fn, crossScene), n);
  lut.info = { ident: false, sim, st, w, v, crossScene, faint: w < 0.3 && v < 0.35, pass2 };
  return lut;
}
