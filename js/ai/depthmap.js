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

/** Độ sâu nền quanh chỗ người chạm đất/ngồi (dải ngay dưới đáy người, ngoài mặt nạ). null nếu người bị cắt ở mép dưới. */
function contactDepth(q, seg, w, h) {
  let yb = -1, x0 = w, x1 = -1;
  for (let y = h - 1; y >= 0 && yb < 0; y--) for (let x = 0; x < w; x++) if (seg.data[4 * (y * w + x)] > 128) { yb = y; break; }
  if (yb < 0 || yb > h * 0.97) return null;
  const top = Math.max(0, Math.round(yb - h * 0.12));   // bề ngang của phần thấp nhất của người
  for (let y = top; y <= yb; y++) for (let x = 0; x < w; x++) if (seg.data[4 * (y * w + x)] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
  const pad = Math.round((x1 - x0) * 0.15), vals = [];
  const ya = Math.max(0, Math.round(yb - h * 0.05)), yz = Math.min(h - 1, Math.round(yb + h * 0.03));
  for (let y = ya; y <= yz; y++) for (let x = Math.max(0, x0 - pad); x <= Math.min(w - 1, x1 + pad); x++) {
    const i = y * w + x; if (seg.data[4 * i] < 40) vals.push(q[i]);
  }
  return vals.length > 100 ? percentile(vals, 0.5) : null;
}

/**
 * Dò viền khung (ảnh có viền trắng/đen kiểu phim, khung polaroid): các hàng/cột sát mép gần như một màu, có ở cả 4 phía
 * và cùng màu. Trả về vùng ảnh thật {x,y,w,h} (0..1). Trời trong chỉ đều màu ở trên -> không bị nhầm là viền.
 */
export function detectFrame(source) {
  const S = 256, k = S / Math.max(source.width, source.height);
  const w = Math.max(8, Math.round(source.width * k)), h = Math.max(8, Math.round(source.height * k));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = (0.2126 * px[4 * i] + 0.7152 * px[4 * i + 1] + 0.0722 * px[4 * i + 2]) / 255;
  const lineStat = (get, len) => { let m = 0, v = 0; for (let i = 0; i < len; i++) m += get(i); m /= len; for (let i = 0; i < len; i++) v += (get(i) - m) ** 2; return [m, Math.sqrt(v / len)]; };
  const row = (y) => lineStat((i) => L[y * w + i], w), col = (x) => lineStat((i) => L[i * w + x], h);
  const side = (n, get) => { let t = 0; while (t < n * 0.12 && get(t)[1] < 0.035) t++; return t; };
  const t = [side(h, (i) => row(i)), side(h, (i) => row(h - 1 - i)), side(w, (i) => col(i)), side(w, (i) => col(w - 1 - i))];
  if (Math.min(...t) < 1) return { x: 0, y: 0, w: 1, h: 1 };
  const m = [row(0)[0], row(h - 1)[0], col(0)[0], col(w - 1)[0]];
  if (Math.max(...m) - Math.min(...m) > 0.08) return { x: 0, y: 0, w: 1, h: 1 };
  const [tt, tb, tl, tr] = t.map((v) => v + 1);   // thêm 1 điểm cho chắc
  return { x: tl / w, y: tt / h, w: Math.max(0.5, (w - tl - tr) / w), h: Math.max(0.5, (h - tt - tb) / h) };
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
    // AI hay kéo người "nổi" lên gần hơn chỗ họ đứng / ngồi. Người chạm đất (đáy người không chạm mép dưới ảnh)
    // -> neo người vào độ sâu của nền ngay quanh chỗ chạm: người và bậc thang / mặt đường chỗ đó nét cùng nhau.
    const c = subj != null ? contactDepth(q, seg, w, h) : null;
    if (c != null) subj = c;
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
