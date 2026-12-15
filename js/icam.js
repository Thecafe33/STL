// Icam – chuỗi xử lý kiểu "máy ảnh thường", không chỉ là một bảng màu:
//   1. lưới theo vùng của chính ảnh (độ sáng, ám màu của mảng trung tính, độ đậm)   → js/gl.js localTone
//   2. màu theo vùng: sửa một phần ám màu từng vùng – trắng về gần trung tính (không ửng hồng, không vàng), vùng tối trung tính
//   3. tông theo cảnh: ảnh máy Android ban ngày sáng và phẳng hơn ảnh máy ảnh thường (vùng giữa sáng hơn ~1 stop, vùng tối
//      nhạt hơn nhiều) → hạ sáng chung, giãn theo vùng (vùng tối sâu xuống, vùng sáng giữ, trắng vẫn trắng), giữ độ đậm;
//      cảnh tối kéo sáng lên; ngược sáng (vùng sáng vượt xa độ sáng chung) thì nén
//   4. lớp người (nếu đã có mô-đun AI): da sáng thêm một chút
//   5. bảng màu Icam (looks/Icam.png, tools/icam_lut.py): tương phản sâu, lá ngả vàng ấm, trời xanh đậm, đỏ ngả cam nhẹ
// Xs (cfg.v = 1): chuỗi Icam bản 1.6 – kéo về độ sáng thoáng, nén đều mọi cảnh, trắng kem hồng, bảng màu Xs.png.
// Ô kéo 2 chiều: Tone (dọc) = sáng thoáng/phẳng ↔ đậm khối · Màu (ngang) = nhạt ↔ tươi.
// Mọi thứ tính trên máy, từ chính ảnh; không mạng. Bản máy ảnh Android tính cùng lưới trên GPU (StlCameraPlugin FS_TG), ảnh chụp tính lại trên CPU.

// Đo trên ảnh máy ảnh thường: độ sáng chung log2 Y ban ngày −2,7…−3,9 (ảnh STL −2,0…−2,3), phân vị 5% của L ~0,18
// (STL ~0,32), vùng sáng (phân vị 97%) vượt độ sáng chung ~2,4…3,3 stop (STL ~1,7…2,3 – đã bị nén kiểu HDR).
const KEY_LO = -3.7, KEY_HI = -2.7;   // dưới KEY_LO mới kéo sáng, trên KEY_HI hạ xuống
const HK0 = 3.3, HK1 = 4.0;           // vùng sáng vượt độ sáng chung (stop): từ HK0 mới bắt đầu nén theo vùng
const EXPAND = 0.1;                   // độ giãn theo vùng cho cảnh ban ngày phẳng (nhẹ: máy ảnh thường giữ chân tối, không bóp đen)
const XS_MID = Math.log2(0.2);        // Xs: độ sáng chung mong muốn (sáng thoáng)
export const CAST = [0, -0.006];    // ám đích của mảng trung tính: trắng gần trung tính, hơi ấm nhẹ (B thấp hơn ~1,5%), không kéo xanh lá
const CAST_XS = [0.0069, -0.0172];       // Xs: trắng hơi kem hồng (R 1.00, G 0.98, B 0.93)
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

/**
 * Dịch sáng chung (stop) cho độ sáng chung `key` (log2). Icam: cảnh tối hơn KEY_LO kéo sáng (đêm kéo ít); cảnh sáng hơn
 * KEY_HI hạ xuống phần lớn quãng – ảnh máy ảnh thường ban ngày tối hơn ảnh máy Android khoảng 1 stop ở vùng giữa.
 * mode 1 (Xs): kéo nửa quãng về độ sáng thoáng log2(0.2) như Icam bản 1.6. Dùng chung cho máy ảnh.
 */
export function keyShift(key, tone = 0, mode = 0, hi = -1) {
  if (mode === 1) {
    const k = (XS_MID - key) * 0.5 * (0.35 + 0.65 * sm(-8, -5.5, key));
    return Math.max(-0.4, Math.min(0.8, k)) + 0.35 * tone;
  }
  // cảnh bóng đen ngược sáng (rất tối nhưng vùng sáng vẫn rất sáng – nắng sau cây): giữ tối, kéo ít
  const sil = 1 - 0.5 * sm(-1.5, -0.3, hi) * sm(-4.5, -5.5, key);
  // cảnh nhiều trắng (quán sáng, rèm, áo trắng – độ sáng chung trên −2): giữ sáng thoáng
  const hk = 1 - sm(-2.0, -1.5, key);
  const k = Math.max(0, KEY_LO - key) * 0.9 * (0.35 + 0.65 * sm(-8, -5.5, key)) * sil + Math.min(0, KEY_HI - key) * 0.7 * hk;
  return Math.max(-0.5, Math.min(0.8, k)) + 0.35 * tone;
}

/**
 * Độ nén theo vùng (âm = giãn). Icam: ngược sáng (vùng sáng vượt độ sáng chung quá HK0 stop) thì nén; cảnh ban ngày
 * phẳng (ít hơn ~2–2,8 stop – kiểu ảnh HDR của máy Android; ảnh máy ảnh thường nắng ~2,6–3,4) thì giãn: vùng tối sâu xuống, vùng sáng giữ / sáng lên chút,
 * như ảnh máy ảnh thường. Cảnh tối không giãn. mode 1 (Xs): nén đều mọi cảnh. Dùng chung cho máy ảnh.
 */
export function compFor(comp, key, hi, tone = 0, mode = 0) {
  if (mode === 1) return Math.max(0.05, Math.min(0.6, comp + 0.2 * tone));
  const x = hi - key;
  const c = comp * sm(HK0, HK1, x) * (1 - 0.5 * sm(4.5, 5.5, x)) - EXPAND * (1 - sm(2.0, 2.8, x)) * sm(-5.5, -4, key) * (1 - sm(-2.0, -1.5, key));
  return Math.max(-0.4, Math.min(0.6, c + 0.2 * tone));
}

/** Ám đích của mảng trung tính theo chế độ: Icam trắng gần trung tính (không ửng hồng), Xs trắng kem hồng như bản 1.6. */
export const castFor = (mode = 0) => (mode === 1 ? CAST_XS : CAST);

/**
 * Thông số cho bộ vẽ. cfg (looks.json "icam"): { tone 0..1, comp, people, wb, v (1 = Xs: chuỗi Icam bản 1.6) }.
 * pad: { t, c } trong -1..1 (ô kéo Tone / Màu). k: cường độ bộ màu 0..1.
 */
export function toneParams(grid, cfg = {}, k = 1, pad = { t: 0, c: 0 }) {
  if (!grid) return null;
  const t = pad.t || 0, c = pad.c || 0;
  const mode = cfg.v === 1 ? 1 : 0;
  return {
    k: (cfg.tone ?? 1) * k,
    key: keyShift(grid.key, t, mode, grid.hi),
    comp: compFor(cfg.comp ?? 0.3, grid.key, grid.hi, t, mode),
    people: cfg.people ?? 0,
    wb: cfg.wb ?? (mode === 1 ? 0.5 : 0.4),
    vib: 1 + 0.35 * c,
    cast: castFor(mode),
    mode,
  };
}
