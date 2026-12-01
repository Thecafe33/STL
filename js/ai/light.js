// Đèn flash ảo cho Gx7 – bản đồ ánh sáng từ độ sâu + mặt nạ người. Giống hệt tools/flash_light.py.
//  1. vật cùng độ sâu với chủ thể (đất dưới chân, đồ cầm tay) được đèn chiếu -> chủ thể hoà vào cảnh
//  2. khối 3D: pháp tuyến từ độ sâu, ánh sáng Lambert (da/tóc rõ, áo trắng gần như phẳng)
//  3. bóng đổ: tia về phía đèn (trên, hơi trái ống kính) gặp phần chủ thể gần hơn -> bóng (tay trên áo, cằm trên cổ)
//  4. bóng loáng nhẹ trên da
// Đầu ra RGBA8 (cùng kích thước mặt nạ): R = gain/8 + 0.5 (stop) · G = spec × 10 · B = bóng đổ (xem thử)
import { boxFilter } from './segment.js';

export const P = {
  light: [-0.30, -0.95], elev: 1.6, nearLift: 1.3, shape: 0.6, depthScale: 9.0,
  shadow: 0.85, shadowLen: 0.06, shadowBias: 0.035, spec: 0.035, specPow: 18.0, shapeCloth: 0.2, rim: 0.35, skinLift: 0.2,
};

/** Gauss ≈ 3 lần lọc hộp (như tools/clarity.blur). */
function blur(a, w, h, sigma) {
  const r = Math.max(1, Math.floor(sigma * Math.sqrt(5) / 2));
  let o = a;
  for (let i = 0; i < 3; i++) o = boxFilter(o, w, h, r);
  return o;
}
function grad(a, w, h) {   // như numpy.gradient (sai phân trung tâm, một phía ở biên)
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    gx[i] = x === 0 ? a[i + 1] - a[i] : x === w - 1 ? a[i] - a[i - 1] : (a[i + 1] - a[i - 1]) / 2;
    gy[i] = y === 0 ? a[i + w] - a[i] : y === h - 1 ? a[i] - a[i - w] : (a[i + w] - a[i - w]) / 2;
  }
  return [gx, gy];
}

/**
 * @param depth {data: Float32Array 0..1 (xa..gần), w, h}
 * @param seg   {data: RGBA8 (chủ thể, da, áo, tóc), w, h} – cùng kích thước
 */
export function lightMap(depth, seg, p = P) {
  const { w, h } = seg, n = w * h, S = Math.max(w, h), D = depth.data;
  const per = new Float32Array(n), sk = new Float32Array(n), cl = new Float32Array(n), hr = new Float32Array(n);
  for (let i = 0; i < n; i++) { per[i] = seg.data[4 * i] / 255; sk[i] = seg.data[4 * i + 1] / 255; cl[i] = seg.data[4 * i + 2] / 255; hr[i] = seg.data[4 * i + 3] / 255; }
  // độ sâu của chủ thể = trung vị trong lõi người
  const core = [];
  for (let i = 0; i < n; i += 3) if (per[i] > 0.9) core.push(D[i]);
  let ds;
  if (core.length > 50) { core.sort((a, b) => a - b); ds = core[core.length >> 1]; }
  else { const s = Array.from(D).sort((a, b) => a - b); ds = s[Math.floor(s.length * 0.9)]; }
  const rel = new Float32Array(n);
  for (let i = 0; i < n; i++) rel[i] = D[i] / Math.max(ds, 1e-3);
  const Ds = blur(rel, w, h, 0.006 * S);
  const band = blur(per, w, h, 0.015 * S), pb = blur(per, w, h, 0.012 * S);
  const [gx, gy] = grad(Ds, w, h), [mx, my] = grad(pb, w, h);
  let [lx, ly] = p.light; const ln = Math.hypot(lx, ly, p.elev);
  const L = [lx / ln, ly / ln, p.elev / ln];
  const hv = [L[0], L[1], L[2] + 1], hn = Math.hypot(...hv); hv[0] /= hn; hv[1] /= hn; hv[2] /= hn;
  const k = p.depthScale * S / 1000 * 100;
  const gain = new Float32Array(n), near = new Float32Array(n), nd = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let t = Math.min(1, Math.max(0, (rel[i] - 0.72) / 0.22)); t = t * t * (3 - 2 * t);
    t *= 1 - Math.max(Math.min(1, band[i] * 2.5), per[i]);
    near[i] = t;
    // pháp tuyến
    const edge = Math.min(1, Math.max(0, 1 - Math.abs(2 * pb[i] - 1)));
    const inner = Math.min(1, Math.max(0, (per[i] - 0.5) * 2));
    let nx = -gx[i] * k + mx[i] * S * p.rim * edge * inner, ny = -gy[i] * k + my[i] * S * p.rim * edge * inner, nz = 1;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    nd[3 * i] = nx; nd[3 * i + 1] = ny; nd[3 * i + 2] = nz;
    const ndl = Math.min(1, Math.max(0.05, nx * L[0] + ny * L[1] + nz * L[2])) / L[2];
    const shapeStop = Math.log2(Math.min(1.1, Math.max(0.45, ndl))) * p.shape;
    const ws = Math.min(1, Math.max(0, (sk[i] + hr[i] + p.shapeCloth * cl[i]) / Math.max(sk[i] + cl[i] + hr[i], 1e-3)));
    gain[i] = p.nearLift * t + shapeStop * per[i] * ws + p.skinLift * per[i] * sk[i];
  }
  // bóng đổ
  const dl = Math.hypot(lx, ly), dx = lx / dl, dy = ly / dl;
  const len = Math.floor(p.shadowLen * S), steps = 24;
  let shadow = new Float32Array(n);
  for (let s = 1; s <= steps; s++) {
    const t = len * s / steps, ox = Math.round(dx * t), oy = Math.round(dy * t);
    const need = p.shadowBias + t / S / p.elev * 0.8, fade = 1 - 0.5 * s / steps;
    for (let y = 0; y < h; y++) {
      const qy = Math.min(h - 1, Math.max(0, y + oy));
      for (let x = 0; x < w; x++) {
        const qx = Math.min(w - 1, Math.max(0, x + ox)), i = y * w + x, q = qy * w + qx;
        const v = Math.min(1, Math.max(0, (rel[q] - rel[i] - need) / 0.04)) * per[q] * fade;
        if (v > shadow[i]) shadow[i] = v;
      }
    }
  }
  shadow = blur(shadow, w, h, 0.003 * S);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const lit = Math.max(per[i], near[i]) * Math.min(1, Math.max(0, (per[i] - 0.3) / 0.5));
    const g = gain[i] - p.shadow * shadow[i] * lit;
    const nh = Math.max(0, nd[3 * i] * hv[0] + nd[3 * i + 1] * hv[1] + nd[3 * i + 2] * hv[2]);
    const spec = p.spec * Math.pow(nh, p.specPow) * sk[i] * (1 - shadow[i]);
    out[4 * i] = Math.round((g / 8 + 0.5) * 255); out[4 * i + 1] = Math.round(spec * 10 * 255);
    out[4 * i + 2] = Math.round(shadow[i] * 255); out[4 * i + 3] = 255;
  }
  return { data: out, w, h };
}
