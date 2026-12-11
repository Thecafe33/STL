// Bản đồ độ sâu cho xoá phông "ống kính": độ sâu AI (mờ viền, 518px) -> khớp viền theo ảnh + gộp người thành một khối.
//  1. guided filter (He et al.) lấy độ sáng ảnh làm khuôn: viền độ sâu bám đúng viền vật (tóc, vai, cành cây)
//  2. có mặt nạ người: cả người về cùng một độ sâu (trung vị trong người) -> lấy nét người là nét trọn người,
//     viền tách theo mặt nạ AI (đã mượt viền) – không lem nền vào tóc/áo
// Đầu ra: { data: Uint8Array (0 xa .. 255 gần), w, h, subj (độ sâu của người 0..1 hoặc null), center (độ sâu giữa ảnh) }
import { boxFilter, resizeBilinear } from './segment.js';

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
  const [tt, tb, tl, tr] = t.map((v) => v + 2);   // thêm 2 điểm cho chắc (đường kẻ mảnh sát viền)
  return { x: tl / w, y: tt / h, w: Math.max(0.5, (w - tl - tr) / w), h: Math.max(0.5, (h - tt - tb) / h) };
}

/**
 * Vật "nhô" lên khỏi nền (người, balo, xe đạp, cột…): ở cùng một hàng ảnh, vật đứng/ngồi luôn gần hơn nền phía sau nó.
 * AI độ sâu hay phóng đại lồi lõm trong một vật (balo nhô hẳn ra trước lưng) -> gom cả vật về một độ sâu,
 * neo vào chỗ vật chạm nền. Không cần nhận ra là người: chạy cả khi mô-đun tách người bỏ sót (người quay lưng, ở xa).
 * Trả về { S: trọng số 0..1, T: độ sâu đích, main: độ sâu của vật lớn nhất gần giữa } ở cỡ w×h, hoặc null.
 */
function popObjects(q, w, h, I) {
  const k = 192 / Math.max(w, h), lw = Math.max(16, Math.round(w * k)), lh = Math.max(16, Math.round(h * k)), ln = lw * lh;
  const s = new Float32Array(ln);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) s[y * lw + x] = q[Math.min(h - 1, Math.floor((y + 0.5) * h / lh)) * w + Math.min(w - 1, Math.floor((x + 0.5) * w / lw))];
  // nền theo hàng: phân vị 30 (phía xa) trong cửa sổ ngang rộng 60% ảnh, trên 5 hàng
  const sv = new Float32Array(ln);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
    let m = 0, c = 0; for (let yy = Math.max(0, y - 2); yy <= Math.min(lh - 1, y + 2); yy++) { m += s[yy * lw + x]; c++; }
    sv[y * lw + x] = m / c;
  }
  const B = 64, hw = Math.round(lw * 0.3), base = new Float32Array(ln), hist = new Int32Array(B);
  const bin = (v) => Math.min(B - 1, Math.max(0, Math.floor(v * B)));
  for (let y = 0; y < lh; y++) {
    hist.fill(0); let cnt = 0, a = 0, b = -1;
    for (let x = 0; x < lw; x++) {
      const na = Math.max(0, x - hw), nb = Math.min(lw - 1, x + hw);
      while (b < nb) { b++; hist[bin(sv[y * lw + b])]++; cnt++; }
      while (a < na) { hist[bin(sv[y * lw + a])]--; cnt--; a++; }
      let t = cnt * 0.3, i = 0; while (i < B - 1 && (t -= hist[i]) > 0) i++;
      base[y * lw + x] = (i + 0.5) / B;
    }
  }
  const pop = new Float32Array(ln); let m = new Uint8Array(ln);
  for (let i = 0; i < ln; i++) { pop[i] = s[i] - base[i]; m[i] = pop[i] > 0.06 ? 1 : 0; }
  const morph = (src, keep) => {   // keep=0: co (erode), keep=1: giãn (dilate) – lân cận chữ thập
    const o = new Uint8Array(ln);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const i = y * lw + x, nb = [src[i], x > 0 ? src[i - 1] : src[i], x < lw - 1 ? src[i + 1] : src[i], y > 0 ? src[i - lw] : src[i], y < lh - 1 ? src[i + lw] : src[i]];
      o[i] = keep ? (nb.some((v) => v) ? 1 : 0) : (nb.every((v) => v) ? 1 : 0);
    }
    return o;
  };
  m = morph(morph(m, 0), 1);
  // gán nhãn từng vật
  const lab = new Int32Array(ln), comps = [], stack = [];
  for (let i0 = 0; i0 < ln; i0++) {
    if (!m[i0] || lab[i0]) continue;
    const c = { id: comps.length + 1, px: [], x0: lw, x1: 0, y0: lh, y1: 0 };
    lab[i0] = c.id; stack.push(i0);
    while (stack.length) {
      const i = stack.pop(), x = i % lw, y = (i - x) / lw; c.px.push(i);
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < lw - 1 ? i + 1 : -1, y > 0 ? i - lw : -1, y < lh - 1 ? i + lw : -1]) if (j >= 0 && m[j] && !lab[j]) { lab[j] = c.id; stack.push(j); }
    }
    comps.push(c);
  }
  const keep = [];
  for (const c of comps) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    if (c.px.length < ln * 0.002 || bw > lw * 0.9 || bh > lh * 0.9) continue;   // vụn, hoặc dải viền khung / tường cả ảnh
    // chỉ gom vật gọn, nằm trọn trong ảnh (người, balo, xe đạp…). Cây bị khung cắt, tán lá thưa xen trời -> để nguyên
    const m2 = Math.max(1, Math.round(lw * 0.015));
    if (c.y0 <= m2 || c.x0 <= m2 || c.x1 >= lw - 1 - m2) continue;
    if (c.px.length / (bw * bh) < 0.4) continue;
    const med = percentile(c.px.map((i) => s[i]), 0.5);
    if (med < 0.15) continue;   // rất xa (trời, mây, núi): không phải vật cần gom
    let t;
    if (c.y1 < lh - 2) {   // chạm nền trong ảnh: độ sâu nền ngay chỗ chạm (2 hàng đáy của vật)
      const v = [], vo = []; for (const i of c.px) if (Math.floor(i / lw) >= c.y1 - 1) { v.push(base[i]); vo.push(s[i]); }
      t = percentile(v, 0.5);
      if (percentile(vo, 0.5) - t > 0.07) continue;   // đáy vật không chạm nền (mây, vật lơ lửng do AI đo nhầm) -> bỏ
    } else { const v = c.px.map((i) => s[i]); t = percentile(v, 0.6); }
    c.t = Math.min(med + 0.25, Math.max(med - 0.25, t)); c.med = med; c.bg = percentile(c.px.map((i) => base[i]), 0.5); keep.push(c);   // không kéo vật đi quá xa độ sâu AI đo
  }
  if (!keep.length) return null;
  // trọng số mềm ở cỡ nhỏ (giãn 2 điểm để ôm hết viền), rồi phóng lên và bám viền ảnh
  const Wl = new Float32Array(ln), Tl = new Float32Array(ln), Ml = new Float32Array(ln), Bl = new Float32Array(ln), own = new Int32Array(ln);
  for (const c of keep) for (const i of c.px) own[i] = c.id;
  for (let it = 0; it < 2; it++) {
    const o = Int32Array.from(own);
    for (let i = 0; i < ln; i++) if (!own[i]) { const x = i % lw, y = (i - x) / lw;
      for (const j of [x > 0 ? i - 1 : -1, x < lw - 1 ? i + 1 : -1, y > 0 ? i - lw : -1, y < lh - 1 ? i + lw : -1]) if (j >= 0 && own[j]) { o[i] = own[j]; break; } }
    own.set(o);
  }
  const cOf = new Map(keep.map((c) => [c.id, c]));
  for (let i = 0; i < ln; i++) if (own[i]) { const c = cOf.get(own[i]); Wl[i] = Math.min(1, Math.max(0, (pop[i] - 0.02) / 0.04)); Tl[i] = c.t; Ml[i] = c.med; Bl[i] = c.bg; }
  const n = w * h, Wu = new Float32Array(n), T = new Float32Array(n), M = new Float32Array(n), Bg = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.min(lw - 1, Math.max(0, (x + 0.5) * lw / w - 0.5)), fy = Math.min(lh - 1, Math.max(0, (y + 0.5) * lh / h - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(lw - 1, x0 + 1), y1 = Math.min(lh - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    const i = y * w + x;
    Wu[i] = (Wl[y0 * lw + x0] * (1 - ax) + Wl[y0 * lw + x1] * ax) * (1 - ay) + (Wl[y1 * lw + x0] * (1 - ax) + Wl[y1 * lw + x1] * ax) * ay;
    let j = Math.round(fy) * lw + Math.round(fx);
    if (!Tl[j]) for (const jj of [y0 * lw + x0, y1 * lw + x1, y0 * lw + x1, y1 * lw + x0]) if (Tl[jj]) { j = jj; break; }
    T[i] = Tl[j]; M[i] = Ml[j]; Bg[i] = Bl[j];
  }
  const S = guided(I, Wu, w, h, Math.max(2, Math.round(Math.max(w, h) * 0.004)), 1e-3);
  // chỉ kéo những điểm có độ sâu gần độ sâu chung của vật: trời lọt giữa tàu lá, nền sau khe tay… giữ nguyên
  for (let i = 0; i < n; i++) S[i] = Math.min(1, Math.max(0, S[i])) * nearGate(q[i], M[i], Bg[i]);
  // vật chính: lớn nhất, tâm nằm trong 80% giữa ảnh theo chiều ngang
  let main = null, best = 0;
  for (const c of keep) { const cx = (c.x0 + c.x1) / 2 / lw; if (cx > 0.1 && cx < 0.9 && c.px.length > best && c.px.length > ln * 0.015) { best = c.px.length; main = c.t; } }
  return { S, T, main };
}

/** 1 khi độ sâu gần nhau (|dd| ≤ 0.12), về 0 khi lệch ≥ 0.22. */
function nearGate(v, obj, bg) {
  // so tương đối: điểm thuộc vật khi nó gần vật hơn hẳn so với nền quanh vật (ảnh cận cảnh: mặt, tay lệch khá xa thân vẫn giữ)
  const span = obj - bg;
  if (span < 0.06) return 1;
  const t = Math.min(1, Math.max(0, ((v - bg) / span - 0.25) / 0.2));
  return t * t * (3 - 2 * t);
}

/** Chỉ giữ các mảng người lớn (≥ 25% mảng lớn nhất): bỏ mảng lạc như tấm vải trắng, tuyết bị nhận nhầm là người. */
function mainPerson(seg, w, h) {
  const k = Math.max(1, Math.round(Math.max(w, h) / 256)), lw = Math.ceil(w / k), lh = Math.ceil(h / k), ln = lw * lh;
  const m = new Uint8Array(ln);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) m[y * lw + x] = seg.data[4 * (Math.min(h - 1, y * k) * w + Math.min(w - 1, x * k))] > 100 ? 1 : 0;
  const lab = new Int32Array(ln), size = [0], stack = [];
  for (let i0 = 0; i0 < ln; i0++) {
    if (!m[i0] || lab[i0]) continue;
    const id = size.length; let n = 0; lab[i0] = id; stack.push(i0);
    while (stack.length) {
      const i = stack.pop(), x = i % lw; n++;
      for (const j of [x > 0 ? i - 1 : -1, x < lw - 1 ? i + 1 : -1, i - lw, i + lw]) if (j >= 0 && j < ln && m[j] && !lab[j]) { lab[j] = id; stack.push(j); }
    }
    size.push(n);
  }
  if (size.length <= 2) return seg;
  const big = Math.max(...size), keep = size.map((n) => n >= big * 0.25);
  // điểm mờ ở viền (≤100) thuộc mảng gần nhất: lấy theo ô thấp, giãn 1 ô để không cắt viền
  const ok = new Uint8Array(ln);
  for (let i = 0; i < ln; i++) if (lab[i] && keep[lab[i]]) ok[i] = 1;
  const ok2 = Uint8Array.from(ok);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) if (!ok[y * lw + x]) {
    for (let dy = -2; dy <= 2 && !ok2[y * lw + x]; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < lh && xx >= 0 && xx < lw && ok[yy * lw + xx]) { ok2[y * lw + x] = 1; break; } }
  }
  const out = new Uint8ClampedArray(seg.data);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!ok2[Math.floor(y / k) * lw + Math.floor(x / k)]) out[4 * (y * w + x)] = 0;
  return { data: out, w, h };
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
  let subj = null, person = false;
  // gom từng vật nhô lên về một độ sâu (giữ 20% lồi lõm để vẫn có chút khối)
  const obj = popObjects(q, w, h, I);
  if (obj) {
    for (let i = 0; i < n; i++) { const a = obj.S[i]; if (a > 0) { const t = obj.T[i]; q[i] = q[i] * (1 - a) + (t + (q[i] - t) * 0.2) * a; } }
    subj = obj.main;
  }
  if (seg) seg = mainPerson(seg, w, h);
  if (seg) {
    const inside = [];
    for (let i = 0; i < n; i += 3) if (seg.data[4 * i] > 180) inside.push(q[i]);
    const sp = inside.length > 200 ? percentile(inside, 0.6) : null, spMed = inside.length > 200 ? percentile(inside, 0.5) : 0;
    // nền quanh người: trong khung bao người nới 15%, chỗ ngoài mặt nạ
    let bx0 = w, bx1 = -1, by0 = h, by1 = -1;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (seg.data[4 * (y * w + x)] > 128) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    const ex = (bx1 - bx0) * 0.15, ey = (by1 - by0) * 0.15, around = [];
    for (let y = Math.max(0, Math.round(by0 - ey)); y <= Math.min(h - 1, Math.round(by1 + ey)); y += 2)
      for (let x = Math.max(0, Math.round(bx0 - ex)); x <= Math.min(w - 1, Math.round(bx1 + ex)); x += 2) if (seg.data[4 * (y * w + x)] < 25) around.push(q[y * w + x]);
    const spBg = around.length > 50 ? percentile(around, 0.7) : 0;   // phía gần của nền (lan can, cỏ) – không để trời kéo mức nền xuống
    if (sp != null) { subj = sp; person = true; }
    // AI hay kéo người "nổi" lên gần hơn chỗ họ đứng / ngồi. Người chạm đất (đáy người không chạm mép dưới ảnh)
    // -> neo người vào độ sâu của nền ngay quanh chỗ chạm: người và bậc thang / mặt đường chỗ đó nét cùng nhau.
    const c = sp != null ? contactDepth(q, seg, w, h) : null;
    if (c != null) subj = c;
    if (sp != null) {
      for (let i = 0; i < n; i++) {
        const p = seg.data[4 * i] / 255, t = Math.min(1, Math.max(0, (p - 0.25) / 0.5));
        const s = t * t * (3 - 2 * t) * nearGate(q[i], spMed, spBg);
        q[i] = q[i] * (1 - s) + subj * s;
      }
    }
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.min(1, Math.max(0, q[i])) * 255);
  // độ sâu vùng giữa – phần dưới khung (chỗ thường có chủ thể) khi không có người
  const mid = [];
  for (let y = Math.floor(h * 0.4); y < h * 0.75; y += 2) for (let x = Math.floor(w * 0.35); x < w * 0.65; x += 2) mid.push(q[y * w + x]);
  return { data: out, w, h, subj, person, center: percentile(mid, 0.5) };
}

/**
 * Lấy nét trọn một vật (mặt nạ từ js/ai/touch.js): mọi điểm của vật về cùng độ sâu t của chỗ được chạm,
 * viền mặt nạ bám theo viền ảnh (guided filter). Vật quá nhỏ / gần như cả ảnh (chạm vào nền) -> null.
 * @param {{data: Uint8Array, w, h}} L  bản đồ độ sâu gốc (0 xa .. 255 gần)
 * @param {{data: Float32Array, w, h}} m mặt nạ 0..1 (cỡ bất kỳ)
 * @returns {{data: Uint8Array, w, h, objT: number}|null}
 */
export function focusObject(L, m, source, nx, ny) {
  const { w, h } = L, n = w * h;
  const M = resizeBilinear(m.data, m.w, m.h, w, h);
  let area = 0; for (let i = 0; i < n; i++) if (M[i] > 0.5) area++;
  if (area < n * 0.003 || area > n * 0.7) return null;
  // độ sâu nơi chạm: trung vị ô 7×7, chỉ lấy điểm thuộc vật
  const px = Math.round(nx * (w - 1)), py = Math.round(ny * (h - 1)), vals = [];
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const x = Math.min(w - 1, Math.max(0, px + dx)), y = Math.min(h - 1, Math.max(0, py + dy)), i = y * w + x;
    if (M[i] > 0.5) vals.push(L.data[i]);
  }
  if (!vals.length) return null;   // chạm trúng khe, mặt nạ không ôm điểm chạm
  vals.sort((a, b) => a - b);
  const t = vals[vals.length >> 1];
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const p = ctx.getImageData(0, 0, w, h).data, I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (0.2126 * p[4 * i] + 0.7152 * p[4 * i + 1] + 0.0722 * p[4 * i + 2]) / 255;
  const S = guided(I, M, w, h, Math.max(2, Math.round(Math.max(w, h) * 0.004)), 1e-3);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const u = Math.min(1, Math.max(0, (S[i] - 0.3) / 0.4)), s = u * u * (3 - 2 * u);
    out[i] = Math.round(L.data[i] * (1 - s) + t * s);
  }
  return { data: out, w, h, objT: t / 255 };
}
