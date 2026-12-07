// Bản đồ độ sâu cho xoá phông "ống kính": độ sâu AI (mờ viền, 518px) -> khớp viền theo ảnh + gộp người thành một khối.
//  1. guided filter (He et al.) lấy độ sáng ảnh làm khuôn: viền độ sâu bám đúng viền vật (tóc, vai, cành cây)
//  2. có mặt nạ người: cả người về cùng một độ sâu (trung vị trong người) -> lấy nét người là nét trọn người,
//     viền tách theo mặt nạ AI (đã mượt viền) – không lem nền vào tóc/áo
// Đầu ra: { data: Uint8Array (0 xa .. 255 gần), w, h, subj (độ sâu của người 0..1 hoặc null), center (độ sâu giữa ảnh) }
import { boxFilter } from './segment.js';

function guided(I, p, w, h, r, eps) {
  const n = w * h, Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = boxFilter(I, w, h, r), mp = boxFilter(p, w, h, r), mIp = boxFilter(Ip, w, h, r), mII = boxFilter(II, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i], cv = mIp[i] - mI[i] * mp[i];
    a[i] = cv / (v + eps); b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxFilter(a, w, h, r), mb = boxFilter(b, w, h, r), q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

function percentile(arr, q) {
  if (!arr.length) return null;
  const s = Float32Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

/**
 * @param {Float32Array} d   độ sâu 0..1 (w×h)
 * @param {ImageBitmap|OffscreenCanvas} source ảnh (để lấy viền)
 * @param {{data: Uint8ClampedArray, w, h}|null} seg mặt nạ người (R = người), cùng w×h, hoặc null
 */
export function refineDepth(d, source, w, h, seg) {
  const n = w * h;
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (0.2126 * px[4 * i] + 0.7152 * px[4 * i + 1] + 0.0722 * px[4 * i + 2]) / 255;
  // 2 lượt: bán kính lớn bám khối, bán kính nhỏ bám viền mảnh
  const R = Math.max(w, h);
  let q = guided(I, d, w, h, Math.max(3, Math.round(R * 0.012)), 4e-3);
  q = guided(I, q, w, h, Math.max(2, Math.round(R * 0.004)), 1e-3);
  let subj = null;
  if (seg) {
    const inside = [];
    for (let i = 0; i < n; i += 3) if (seg.data[4 * i] > 180) inside.push(q[i]);
    subj = inside.length > 200 ? percentile(inside, 0.6) : null;
    if (subj != null) {
      for (let i = 0; i < n; i++) {
        const p = seg.data[4 * i] / 255, t = Math.min(1, Math.max(0, (p - 0.25) / 0.5));
        const s = t * t * (3 - 2 * t);
        q[i] = q[i] * (1 - s) + subj * s;
      }
    }
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.min(1, Math.max(0, q[i])) * 255);
  // độ sâu vùng giữa – phần dưới khung (chỗ thường có chủ thể) khi không có người
  const mid = [];
  for (let y = Math.floor(h * 0.4); y < h * 0.75; y += 2) for (let x = Math.floor(w * 0.35); x < w * 0.65; x += 2) mid.push(q[y * w + x]);
  return { data: out, w, h, subj, center: percentile(mid, 0.5) };
}
