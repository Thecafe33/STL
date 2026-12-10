// Ánh sáng studio: dựng "khối" của người trong ảnh để shader chiếu đèn ảo theo bất kỳ hướng nào (js/gl.js studioLight).
//  - pháp tuyến bề mặt từ độ sâu AI (Depth Anything) – độ sâu thô, KHÔNG dùng bản đã gom người về một mức của xoá phông
//  - viền người: pháp tuyến nghiêng ra ngoài theo mép mặt nạ (thân, tay, đầu tròn khối thay vì phẳng như giấy)
//  - kèm mặt nạ người / da / tóc / áo và độ sâu để shader tính bóng đổ
// Đầu ra 2 texture RGBA8 cùng hướng ảnh gốc:
//   g1: R,G = pháp tuyến x,y (×0.5+0.5, x phải, y xuống) · B = người (0..1) · A = độ sâu 0 (xa)..1 (gần)
//   g2: R = da · G = tóc · B = áo · A = 255
import { boxFilter } from './segment.js';

function blur(a, w, h, sigma) {   // Gauss ≈ 3 lần lọc hộp
  const r = Math.max(1, Math.floor(sigma * Math.sqrt(5) / 2));
  let o = a;
  for (let i = 0; i < 3; i++) o = boxFilter(o, w, h, r);
  return o;
}
function grad(a, w, h) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    gx[i] = x === 0 ? a[i + 1] - a[i] : x === w - 1 ? a[i] - a[i - 1] : (a[i + 1] - a[i - 1]) / 2;
    gy[i] = y === 0 ? a[i + w] - a[i] : y === h - 1 ? a[i] - a[i - w] : (a[i + w] - a[i - w]) / 2;
  }
  return [gx, gy];
}

/**
 * @param depth {data: Float32Array 0..1 (xa..gần), w, h} – cùng cỡ với seg
 * @param seg   {data: RGBA8 (người, da, áo, tóc), w, h} (js/ai/segment.js segment())
 * @returns {{g1: Uint8ClampedArray, g2: Uint8ClampedArray, w: number, h: number, box: {x0,y0,x1,y1}}} hoặc null nếu không có người
 */
export function geometry(depth, seg, { relief = 1.0, round = 0.7 } = {}) {
  const { w, h } = seg, n = w * h, S = Math.max(w, h), D = depth.data;
  const per = new Float32Array(n);
  let area = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 0; i < n; i++) {
    const p = seg.data[4 * i] / 255; per[i] = p; area += p;
    if (p > 0.5) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (area / n < 0.01 || x1 < 0) return null;
  // độ sâu tương đối so với người (trung vị lõi người = 1): khối nổi theo tỉ lệ, không phụ thuộc người đứng xa hay gần
  const core = [];
  for (let i = 0; i < n; i += 3) if (per[i] > 0.9) core.push(D[i]);
  core.sort((a, b) => a - b);
  const ds = core.length > 50 ? core[core.length >> 1] : 0.5;
  const rel = new Float32Array(n);
  for (let i = 0; i < n; i++) rel[i] = D[i] / Math.max(ds, 1e-3);
  // trong người: làm mượt vừa (bỏ vân nhiễu của độ sâu, giữ khối mũi / má / cằm); mép mặt nạ: tròn khối
  const Ds = blur(rel, w, h, 0.005 * S);
  const pb = blur(per, w, h, 0.012 * S);
  const [gx, gy] = grad(Ds, w, h), [mx, my] = grad(pb, w, h);
  const k = 0.9 * S * relief;
  const nx = new Float32Array(n), ny = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const edge = Math.min(1, Math.max(0, 1 - Math.abs(2 * pb[i] - 1)));
    const inner = Math.min(1, Math.max(0, (per[i] - 0.35) * 2));
    let x = -gx[i] * k + mx[i] * S * round * edge * inner, y = -gy[i] * k + my[i] * S * round * edge * inner;
    const l = Math.hypot(x, y, 1); x /= l; y /= l;
    nx[i] = x * per[i]; ny[i] = y * per[i];   // nền: phẳng, hướng về máy
  }
  const sx = blur(nx, w, h, 0.003 * S), sy = blur(ny, w, h, 0.003 * S);
  const g1 = new Uint8ClampedArray(n * 4), g2 = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    let x = sx[i], y = sy[i]; const l = Math.hypot(x, y);
    if (l > 0.97) { x *= 0.97 / l; y *= 0.97 / l; }
    g1[4 * i] = Math.round((x * 0.5 + 0.5) * 255); g1[4 * i + 1] = Math.round((y * 0.5 + 0.5) * 255);
    g1[4 * i + 2] = seg.data[4 * i]; g1[4 * i + 3] = Math.round(Math.min(1, Math.max(0, D[i])) * 255);
    g2[4 * i] = seg.data[4 * i + 1]; g2[4 * i + 1] = seg.data[4 * i + 3]; g2[4 * i + 2] = seg.data[4 * i + 2]; g2[4 * i + 3] = 255;
  }
  return { g1, g2, w, h, ds, box: { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h } };
}

