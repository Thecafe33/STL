// Icam – chuỗi xử lý kiểu "máy ảnh thường trong trẻo", không chỉ là một bảng màu:
//   1. lưới theo vùng của chính ảnh (độ sáng, ám màu của mảng trung tính, độ đậm)   → js/gl.js localTone
//   2. màu theo vùng: sửa ám màu từng vùng về trắng hơi kem, cân độ đậm (vùng nhạt tươi lên, vùng rực giữ lại)
//   3. nén tông theo vùng: độ sáng chung về mức sáng thoáng, nâng tối / hạ sáng theo vùng, giữ chi tiết và khối
//   4. lớp người (nếu đã có mô-đun AI): da sáng thêm một chút
//   5. bảng màu Icam nhẹ (looks/Icam.png)
// Ô kéo 2 chiều: Tone (dọc) = sáng thoáng/phẳng ↔ đậm khối · Màu (ngang) = nhạt ↔ tươi.
// Mọi thứ tính trên máy, từ chính ảnh; không mạng. Bản máy ảnh Android tính cùng lưới trên GPU (StlCameraPlugin FS_TG), ảnh chụp tính lại trên CPU.

const MID = Math.log2(0.2);        // độ sáng chung mong muốn (log2 Y tuyến tính) – sáng thoáng
export const CAST = [0.0069, -0.0172];   // ám đích của mảng trung tính: trắng hơi kem (R 1.00, G 0.98, B 0.93)
const CELL = 8;                    // điểm ảnh mỗi ô khi đo

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) { const v = i / 255; LIN[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Lưới theo vùng của ảnh: cạnh dài `cells` ô.
 * @param src ImageBitmap / canvas / video (cùng hướng ảnh gốc)
 * @returns {{data: Uint8Array RGBA8, w, h, key (log2 – độ sáng chung), lo, hi}}
 *   R = (log2 Y + 14) / 16 · G, B = 0.5 + ám (u, v) × độ tin × 4 · A = độ đậm trung bình của vùng
 */
export function toneGrid(src, cells = 48) {
  const W = src.videoWidth || src.width, H = src.videoHeight || src.height, s = cells / Math.max(W, H);
  const gw = Math.max(2, Math.round(W * s)), gh = Math.max(2, Math.round(H * s));
  const pw = gw * CELL, ph = gh * CELL, n = gw * gh;
  const c = new OffscreenCanvas(pw, ph), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, pw, ph);
  const px = ctx.getImageData(0, 0, pw, ph).data;
  const L = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n), WN = new Float32Array(n), S = new Float32Array(n);
  const all = new Float32Array(pw * ph);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const o = (y * pw + x) * 4, r = LIN[px[o]], g = LIN[px[o + 1]], b = LIN[px[o + 2]];
    const Y = 0.229 * r + 0.6917 * g + 0.0793 * b, l = Math.log2(Math.max(Y, 2 ** -14)), k = (y / CELL | 0) * gw + (x / CELL | 0);
    all[y * pw + x] = l; L[k] += l;
    const sum = r + g + b, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (sum > 1e-4) {
      const u = (r - g) / sum, v = (b - g) / sum;
      // mảng gần trung tính, đủ sáng, chưa cháy -> ước lượng ám màu của ánh sáng vùng này
      const wn = Math.exp(-(u * u + v * v) / (2 * 0.04 * 0.04)) * sm(0.02, 0.08, Y) * (1 - sm(0.9, 0.99, mx));
      U[k] += wn * u; V[k] += wn * v; WN[k] += wn;
      S[k] += Y > 0.01 ? (mx - mn) / mx : 0;
    }
  }
  const per = CELL * CELL;
  for (let k = 0; k < n; k++) {
    L[k] /= per; S[k] /= per;
    const conf = Math.min(1, WN[k] / (per * 0.25));
    U[k] = WN[k] > 1e-6 ? U[k] / WN[k] * conf : 0; V[k] = WN[k] > 1e-6 ? V[k] / WN[k] * conf : 0;
  }
  const Lm = blur(L, gw, gh), Um = blur(blur(U, gw, gh), gw, gh), Vm = blur(blur(V, gw, gh), gw, gh), Sm = blur(S, gw, gh);
  const data = new Uint8Array(n * 4), q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let k = 0; k < n; k++) {
    data[k * 4] = q((Lm[k] + 14) / 16);
    data[k * 4 + 1] = q(0.5 + Um[k] * 4); data[k * 4 + 2] = q(0.5 + Vm[k] * 4);
    data[k * 4 + 3] = q(Sm[k]);
  }
  // độ sáng chung: trung bình log (bỏ 2% tối nhất / sáng nhất)
  const sorted = all.sort(), at = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
  let sum = 0, cnt = 0;
  for (let i = Math.floor(sorted.length * 0.02); i < Math.floor(sorted.length * 0.98); i++) { sum += sorted[i]; cnt++; }
  return { data, w: gw, h: gh, key: cnt ? sum / cnt : at(0.5), lo: at(0.05), hi: at(0.97) };
}

/** làm mượt 1 ô (nhân 1-2-1 theo hai chiều) */
function blur(a, w, h) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, k = 0;
    for (let d = -1; d <= 1; d++) { const xx = x + d; if (xx < 0 || xx >= w) continue; const f = d ? 1 : 2; s += a[y * w + xx] * f; k += f; }
    t[y * w + x] = s / k;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, k = 0;
    for (let d = -1; d <= 1; d++) { const yy = y + d; if (yy < 0 || yy >= h) continue; const f = d ? 1 : 2; s += t[yy * w + x] * f; k += f; }
    o[y * w + x] = s / k;
  }
  return o;
}

/** Dịch sáng chung (stop) cho độ sáng chung `key` (log2): kéo nửa quãng về MID; đêm kéo ít. Dùng chung cho máy ảnh. */
export function keyShift(key, tone = 0) {
  let k = (MID - key) * 0.5;
  k *= 0.35 + 0.65 * sm(-8, -5.5, key);
  return Math.max(-0.4, Math.min(0.8, k)) + 0.35 * tone;
}

/**
 * Thông số cho bộ vẽ. cfg (looks.json "icam"): { tone 0..1, comp, people, wb }.
 * pad: { t, c } trong -1..1 (ô kéo Tone / Màu). k: cường độ bộ màu 0..1.
 */
export function toneParams(grid, cfg = {}, k = 1, pad = { t: 0, c: 0 }) {
  if (!grid) return null;
  const t = pad.t || 0, c = pad.c || 0;
  return {
    k: (cfg.tone ?? 1) * k,
    key: keyShift(grid.key, t),
    comp: Math.max(0.05, Math.min(0.6, (cfg.comp ?? 0.3) + 0.2 * t)),
    people: cfg.people ?? 0,
    wb: cfg.wb ?? 0.5,
    vib: 1 + 0.35 * c,
    cast: CAST,
  };
}
