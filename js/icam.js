// Icam – chuỗi xử lý kiểu "máy ảnh thường trong trẻo", không chỉ là một bảng màu:
//   1. bản đồ ánh sáng của chính ảnh (lưới thô log2 độ sáng)  → nén tông theo vùng trên GPU (js/gl.js localTone)
//      đưa độ sáng chung về mức sáng thoáng, nâng vùng tối / hạ vùng sáng theo vùng, giữ chi tiết và khối
//   2. lớp người (nếu đã có mô-đun AI): da sáng thêm một chút
//   3. bảng màu Icam nhẹ (looks/Icam.png) – màu trung thực, trắng sạch hơi kem
// Mọi thứ tính trên máy, từ chính ảnh; không mạng.

const MID = Math.log2(0.2);   // độ sáng chung mong muốn (log2 Y tuyến tính) – sáng thoáng

/**
 * Lưới độ sáng thô của ảnh: cạnh dài `cells` ô, mỗi ô = trung bình log2 Y của 4×4 điểm, làm mượt 1 ô.
 * @param src ImageBitmap / canvas (cùng hướng ảnh gốc)
 * @returns {{data: Uint8Array RGBA8 (R = (log2 Y + 14) / 16), w, h, key (log2, trung bình log của ảnh), lo, hi}}
 */
export function toneGrid(src, cells = 48) {
  const W = src.width, H = src.height, s = cells / Math.max(W, H);
  const gw = Math.max(2, Math.round(W * s)), gh = Math.max(2, Math.round(H * s));
  const pw = gw * 4, ph = gh * 4;
  const c = new OffscreenCanvas(pw, ph), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, pw, ph);
  const px = ctx.getImageData(0, 0, pw, ph).data;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const v = i / 255; lut[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
  const g = new Float32Array(gw * gh), all = new Float32Array(pw * ph);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const o = (y * pw + x) * 4;
    const Y = 0.229 * lut[px[o]] + 0.6917 * lut[px[o + 1]] + 0.0793 * lut[px[o + 2]];
    const l = Math.log2(Math.max(Y, 2 ** -14));
    all[y * pw + x] = l;
    g[(y >> 2) * gw + (x >> 2)] += l / 16;
  }
  // làm mượt 1 ô (nhân 1-2-1) – lưới không bị khối
  const t = new Float32Array(gw * gh), m = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let a = 0, w = 0;
    for (let d = -1; d <= 1; d++) { const xx = x + d; if (xx < 0 || xx >= gw) continue; const k = d ? 1 : 2; a += g[y * gw + xx] * k; w += k; }
    t[y * gw + x] = a / w;
  }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let a = 0, w = 0;
    for (let d = -1; d <= 1; d++) { const yy = y + d; if (yy < 0 || yy >= gh) continue; const k = d ? 1 : 2; a += t[yy * gw + x] * k; w += k; }
    m[y * gw + x] = a / w;
  }
  const data = new Uint8Array(gw * gh * 4);
  for (let i = 0; i < gw * gh; i++) {
    data[i * 4] = Math.round(Math.min(1, Math.max(0, (m[i] + 14) / 16)) * 255);
    data[i * 4 + 3] = 255;
  }
  // độ sáng chung: trung bình log (bỏ 2% tối nhất / sáng nhất), cùng phân vị để biết cảnh đêm / cảnh sáng
  const sorted = Float32Array.from(all).sort(), q = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
  let sum = 0, n = 0;
  for (let i = Math.floor(sorted.length * 0.02); i < Math.floor(sorted.length * 0.98); i++) { sum += sorted[i]; n++; }
  return { data, w: gw, h: gh, key: n ? sum / n : q(0.5), lo: q(0.05), hi: q(0.97) };
}

/**
 * Thông số nén tông cho ảnh này. cfg (looks.json "icam"): { tone 0..1, comp, people }.
 * Dịch sáng chung kéo một nửa quãng về MID; cảnh đêm (rất tối) và cảnh vốn đã sáng thì kéo ít.
 */
export function toneParams(grid, cfg = {}, k = 1) {
  if (!grid) return null;
  let key = (MID - grid.key) * 0.5;
  key *= 0.35 + 0.65 * smooth(-8, -5.5, grid.key);   // đêm: giữ không khí tối, đỡ lộ nhiễu
  key = Math.max(-0.4, Math.min(0.8, key));
  return { k: (cfg.tone ?? 1) * k, key, comp: cfg.comp ?? 0.3, people: cfg.people ?? 0 };
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
