// Mô-đun AI khuôn mặt (MediaPipe Face Landmarker: 478 điểm mốc) – chỉ tải khi người dùng bấm.
// Từ điểm mốc dựng mặt nạ từng vùng của mặt để làm đẹp tự nhiên (mịn da, xoá mụn/nốt ruồi, trang điểm nhẹ):
//   m1: R da mặt (trừ mắt, mày, môi, lỗ mũi, tóc lòa xòa) · G môi · B má hồng · A quầng mắt
//   m2: R lông mày · G trong miệng (răng) · B lòng trắng mắt · A (trống)
//   low: màu da làm mờ lớn (chỉ lấy điểm da) – shader trừ phần "loang lổ" (tần số vừa), giữ lỗ chân lông (tần số cao)
// Mọi thứ tính theo vùng chữ nhật bao các khuôn mặt (rect, toạ độ 0..1 của ảnh gốc).
import { fetchAi } from '../native.js';
import { boxFilter } from './segment.js';

const CACHE = 'stl-ai-v1';
const BASE = new URL('../../ai/', import.meta.url).href;
export const FACE_FILES = [
  'mediapipe/vision_bundle.mjs',
  'mediapipe/wasm/vision_wasm_internal.js', 'mediapipe/wasm/vision_wasm_internal.wasm',
  'face_landmarker.task',
];

// ---- chỉ số điểm mốc (bản đồ 468+10 điểm của MediaPipe Face Mesh) ----
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIP_OUT = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const LIP_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const EYE_R = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
const EYE_L = [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249];
const BROW_R = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const BROW_L = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
// quầng mắt: mi dưới → vòng thứ 3 bên dưới mắt (đi ngược lại)
const UNDER_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 244, 233, 232, 231, 230, 229, 228, 31, 226];
const UNDER_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 464, 453, 452, 451, 450, 449, 448, 261, 446];
const IRIS_R = [468, 469, 470, 471, 472], IRIS_L = [473, 474, 475, 476, 477];
const NOSE_BOTTOM = [219, 218, 237, 44, 1, 274, 457, 438, 439, 455, 294, 327, 326, 2, 97, 98, 64, 235];
const CHEEK_R = [50, 205], CHEEK_L = [280, 425];   // tâm má hồng: giữa gò má và má

let lm = null;

export async function isInstalled() {
  try { const c = await caches.open(CACHE); for (const f of FACE_FILES) if (!(await c.match(BASE + f))) return false; return true; }
  catch { return false; }
}
export async function sizeMB() {
  let mb = 0;
  try {
    const c = await caches.open(CACHE);
    for (const f of FACE_FILES) if (!(await c.match(BASE + f))) mb += f.endsWith('.task') ? 3.7 : f.endsWith('.wasm') ? 9.5 : 0.2;
  } catch { mb = 13; }
  return Math.max(1, Math.ceil(mb));
}
export async function install(onProgress = () => {}) {
  const c = await caches.open(CACHE); let i = 0;
  for (const f of FACE_FILES) {
    if (!(await c.match(BASE + f))) {
      const r = await fetchAi(BASE, f);
      if (!r.ok) throw new Error('Không tải được ' + f);
      await c.put(BASE + f, r);
    }
    onProgress(++i / FACE_FILES.length);
  }
}

async function load() {
  if (lm) return lm;
  const { FilesetResolver, FaceLandmarker } = await import(BASE + 'mediapipe/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(BASE + 'mediapipe/wasm');
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: BASE + 'face_landmarker.task', delegate }, runningMode: 'IMAGE', numFaces: 4,
    minFaceDetectionConfidence: 0.45, minFacePresenceConfidence: 0.45 });
  try { lm = await FaceLandmarker.createFromOptions(fileset, opts('GPU')); }
  catch { lm = await FaceLandmarker.createFromOptions(fileset, opts('CPU')); }
  return lm;
}

/** Chạy trên vùng (sx,sy,sw,sh px của ảnh) thu về tối đa `side` px → danh sách mặt, điểm theo toạ độ 0..1 của ảnh. */
function detectIn(det, src, sx, sy, sw, sh, side) {
  const k = Math.min(1, side / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * k)), h = Math.max(16, Math.round(sh * k));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const res = det.detect(cv);
  return (res.faceLandmarks || []).map((f) => f.map((q) => [(sx + q.x * sw) / src.width, (sy + q.y * sh) / src.height]));
}
const boxOf = (f) => {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const [x, y] of f) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
};

/**
 * Tìm các khuôn mặt: thử cả ảnh trước; mặt nhỏ (ảnh toàn thân) thì dò theo từng ô chồng nhau.
 * Mỗi mặt tìm được đọc lại trên ô cắt sát quanh mặt ở độ phân giải gốc cho điểm mốc chính xác.
 * @returns mảng mặt, mỗi mặt 478 điểm [x, y] (0..1 theo ảnh)
 */
export async function findFaces(src) {
  const det = await load(), W = src.width, H = src.height;
  let faces = detectIn(det, src, 0, 0, W, H, 1024);
  if (!faces.length) {
    for (const f of [0.55, 0.36]) {
      const T = Math.round(Math.min(W, H) * f), st = Math.round(T / 2);
      for (let y = 0; y + T <= H + st - 1; y += st) for (let x = 0; x + T <= W + st - 1; x += st) {
        const sx = Math.min(x, W - T), sy = Math.min(y, H - T);
        for (const fc of detectIn(det, src, sx, sy, T, T, 512)) {
          const b = boxOf(fc);
          if (!faces.some((g) => { const c = boxOf(g); return Math.hypot((c.cx - b.cx) * W, (c.cy - b.cy) * H) < (b.x1 - b.x0) * W * 0.6; })) faces.push(fc);
        }
        if (y + T >= H) break;
      }
      if (faces.length) break;
    }
  }
  // đọc lại sát mặt (điểm mốc nét hơn); bỏ mặt quá nhỏ (< 3% cạnh ngắn) – làm đẹp không thấy được
  const out = [];
  for (const f of faces) {
    const b = boxOf(f), fw = (b.x1 - b.x0) * W, fh = (b.y1 - b.y0) * H, s = Math.max(fw, fh) * 1.9;
    if (Math.max(fw, fh) < Math.min(W, H) * 0.03) continue;
    const sx = Math.max(0, b.cx * W - s / 2), sy = Math.max(0, b.cy * H - s / 2);
    const sw = Math.min(W - sx, s), sh = Math.min(H - sy, s);
    const re = detectIn(det, src, sx, sy, sw, sh, 768);
    const best = re.sort((p, q) => Math.hypot(boxOf(p).cx - b.cx, boxOf(p).cy - b.cy) - Math.hypot(boxOf(q).cx - b.cx, boxOf(q).cy - b.cy))[0];
    out.push(best && Math.hypot(boxOf(best).cx - b.cx, boxOf(best).cy - b.cy) < (b.x1 - b.x0) * 0.5 ? best : f);
  }
  return out;
}

// ---- màu: sRGB/P3 (mã hoá) → Oklab gần đúng (chỉ để so màu da) ----
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const LIN = new Float32Array(256).map((_, i) => lin(i / 255));
function oklab(r8, g8, b8, out, o) {
  const r = LIN[r8], g = LIN[g8], b = LIN[b8];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
}

/**
 * Phân tích khuôn mặt trên ảnh (dùng ảnh xem trước ~1–2K là đủ: mặt nạ mềm, phần chi tiết shader lấy từ ảnh gốc).
 * @returns null nếu không thấy mặt
 */
export async function analyze(src, full = src) {
  const faces = await findFaces(src);
  if (!faces.length) return null;
  const W = src.width, H = src.height;
  // vùng bao mọi khuôn mặt (+ trán, cằm)
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const f of faces) {
    const b = boxOf(f), mw = (b.x1 - b.x0) * 0.28, mh = (b.y1 - b.y0) * 0.28;
    x0 = Math.min(x0, b.x0 - mw); y0 = Math.min(y0, b.y0 - mh * 1.2); x1 = Math.max(x1, b.x1 + mw); y1 = Math.max(y1, b.y1 + mh);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1);
  const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // ảnh làm việc: vùng mặt, cạnh dài tối đa 1024 (không phóng to quá ảnh)
  // lấy từ ảnh gốc độ phân giải đầy đủ (mặt nhỏ trong ảnh toàn thân vẫn đủ điểm ảnh để dò mụn)
  const FW = full.width, FH = full.height;
  const k = Math.min(1, 1024 / Math.max(rect.w * FW, rect.h * FH));
  const mw = Math.max(8, Math.round(rect.w * FW * k)), mh = Math.max(8, Math.round(rect.h * FH * k)), n = mw * mh;
  const cv = new OffscreenCanvas(mw, mh), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, rect.x * FW, rect.y * FH, rect.w * FW, rect.h * FH, 0, 0, mw, mh);
  const px = ctx.getImageData(0, 0, mw, mh).data;
  const P = (f, i) => [(f[i][0] - rect.x) / rect.w * mw, (f[i][1] - rect.y) / rect.h * mh];

  // ---- vẽ đa giác → mặt nạ float ----
  const pc = new OffscreenCanvas(mw, mh), pctx = pc.getContext('2d', { willReadFrequently: true });
  const raster = (draw) => {
    pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.clearRect(0, 0, mw, mh);
    pctx.fillStyle = pctx.strokeStyle = '#fff'; pctx.lineJoin = 'round';
    draw(pctx);
    const d = pctx.getImageData(0, 0, mw, mh).data, a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = d[4 * i + 3] / 255;
    return a;
  };
  const path = (c, f, idx) => { c.beginPath(); idx.forEach((i, j) => { const [x, y] = P(f, i); j ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); };
  // bề rộng mặt: lấy lớn nhất của vài thước đo (mặt nghiêng / cúi thì một thước bị ngắn lại)
  const dst = (f, a, b) => Math.hypot(P(f, a)[0] - P(f, b)[0], P(f, a)[1] - P(f, b)[1]);
  const fwOf = (f) => {
    let a = Infinity, b = -Infinity; for (const i of OVAL) { a = Math.min(a, P(f, i)[0]); b = Math.max(b, P(f, i)[0]); }
    return Math.max(dst(f, 234, 454), dst(f, 468, 473) * 2.3, dst(f, 10, 152) * 0.82, (b - a) * 0.95);
  };
  const fws = faces.map(fwOf), fwMax = Math.max(...fws);

  const oval = raster((c) => { for (const f of faces) { path(c, f, OVAL); c.fill(); } });
  const feat = raster((c) => {   // chi tiết không làm mịn: mắt (+ mi), mày, môi, lỗ mũi
    for (const [f, fw] of faces.map((f, i) => [f, fws[i]])) {
      c.lineWidth = fw * 0.05;
      for (const idx of [EYE_R, EYE_L]) { path(c, f, idx); c.fill(); c.stroke(); }
      c.lineWidth = fw * 0.025;
      for (const idx of [BROW_R, BROW_L, LIP_OUT]) { path(c, f, idx); c.fill(); c.stroke(); }
      c.lineWidth = fw * 0.02; path(c, f, NOSE_BOTTOM); c.stroke();
      for (const i of [98, 327]) { const [x, y] = P(f, i); c.beginPath(); c.arc(x, y, fw * 0.035, 0, 7); c.fill(); }
    }
  });
  const noSpot = raster((c) => {   // dò mụn tự động tránh xa mắt (gọng kính, mi), mày, môi, lỗ mũi
    faces.forEach((f, j) => {
      const fw = fws[j];
      // cả vùng gọng kính quanh mắt (elip ~0.55 × 0.35 bề rộng mặt): nốt ở đây thì chạm để xoá
      const ang = Math.atan2(P(f, 454)[1] - P(f, 234)[1], P(f, 454)[0] - P(f, 234)[0]);
      for (const idx of [EYE_R, EYE_L]) {
        let ex = 0, ey = 0; for (const i of idx) { const [x, y] = P(f, i); ex += x / idx.length; ey += y / idx.length; }
        c.beginPath(); c.ellipse(ex, ey, fw * 0.27, fw * 0.17, ang, 0, 7); c.fill();
      }
      c.lineWidth = fw * 0.06; for (const idx of [BROW_R, BROW_L, LIP_OUT, NOSE_BOTTOM]) { path(c, f, idx); c.fill(); c.stroke(); }
      for (const i of [98, 327]) { const [x, y] = P(f, i); c.beginPath(); c.arc(x, y, fw * 0.06, 0, 7); c.fill(); }
    });
  });
  const lips = raster((c) => { for (const f of faces) { path(c, f, LIP_OUT); c.fill(); } });
  const mouth = raster((c) => { for (const f of faces) { path(c, f, LIP_IN); c.fill(); } });
  const brows = raster((c) => { for (const f of faces) for (const idx of [BROW_R, BROW_L]) { path(c, f, idx); c.fill(); } });
  const under = raster((c) => { for (const f of faces) for (const idx of [UNDER_R, UNDER_L]) { path(c, f, idx); c.fill(); } });
  const eyes = raster((c) => { for (const f of faces) for (const idx of [EYE_R, EYE_L]) { path(c, f, idx); c.fill(); } });
  const iris = raster((c) => {
    for (const f of faces) for (const I of [IRIS_R, IRIS_L]) {
      const [cx, cy] = P(f, I[0]); let r = 0;
      for (const i of I.slice(1)) { const [x, y] = P(f, i); r += Math.hypot(x - cx, y - cy) / 4; }
      c.beginPath(); c.arc(cx, cy, r * 1.08, 0, 7); c.fill();
    }
  });
  const blush = raster((c) => {
    faces.forEach((f, j) => {
      const fw = fws[j];
      for (const [a, b] of [CHEEK_R, CHEEK_L]) {
        const [ax, ay] = P(f, a), [bx, by] = P(f, b);
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        const ang = Math.atan2(P(f, 454)[1] - P(f, 234)[1], P(f, 454)[0] - P(f, 234)[0]);
        c.setTransform(1, 0, 0, 1, 0, 0); c.translate(ax * 0.6 + bx * 0.4, ay * 0.6 + by * 0.4); c.rotate(ang); c.scale(fw * 0.16, fw * 0.11);
        c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fill();
      }
    });
  });

  // ---- màu da tham chiếu (2 má + trán, trừ chi tiết) → mức "giống da" cho từng điểm (loại tóc lòa xòa, kính…) ----
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) oklab(px[4 * i], px[4 * i + 1], px[4 * i + 2], lab, 3 * i);
  const featD = boxFilter(feat, mw, mh, Math.max(1, Math.round(fwMax * 0.02)));
  const ref = [];
  for (let i = 0; i < n; i += 2) if (oval[i] > 0.9 && featD[i] < 0.02) ref.push(i);
  if (ref.length < 50) return null;
  const med = (k) => { const v = ref.map((i) => lab[3 * i + k]).sort((a, b) => a - b); return [v[v.length >> 1], (v[Math.floor(v.length * 0.84)] - v[Math.floor(v.length * 0.16)]) / 2]; };
  const [mL, sL] = med(0), [ma, sa] = med(1), [mb, sb] = med(2);
  const like = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const da = (lab[3 * i + 1] - ma) / (2.5 * sa + 0.012), db = (lab[3 * i + 2] - mb) / (2.5 * sb + 0.012);
    const L = lab[3 * i];
    like[i] = Math.exp(-0.5 * (da * da + db * db)) * smooth(mL - 0.30 - 2 * Math.min(sL, 0.05), mL - 0.15 - Math.min(sL, 0.05), L);
  }
  const likeS = boxFilter(like, mw, mh, Math.max(1, Math.round(fwMax * 0.006)));

  // ---- mặt nạ cuối (mềm mép) ----
  const fr = Math.max(1, Math.round(fwMax * 0.012));
  const ovalS = boxFilter(boxFilter(oval, mw, mh, fr), mw, mh, fr);
  const featS = boxFilter(boxFilter(feat, mw, mh, fr), mw, mh, fr);
  const skin = new Float32Array(n);
  for (let i = 0; i < n; i++) skin[i] = ovalS[i] * (1 - featS[i]) * Math.min(1, likeS[i] * 1.6);
  const soft = (a, r) => boxFilter(boxFilter(a, mw, mh, r), mw, mh, r);
  const lipsS = soft(lips, Math.max(1, Math.round(fwMax * 0.006)));
  const mouthS = soft(mouth, Math.max(1, Math.round(fwMax * 0.003)));
  const blushS = soft(blush, Math.max(1, Math.round(fwMax * 0.02)));
  const underS = soft(under, Math.max(1, Math.round(fwMax * 0.02)));
  const browsS = soft(brows, Math.max(1, Math.round(fwMax * 0.006)));
  const sclera = new Float32Array(n);
  for (let i = 0; i < n; i++) sclera[i] = eyes[i] * (1 - iris[i]);
  const scleraS = soft(sclera, 1);
  const m1 = new Uint8ClampedArray(n * 4), m2 = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    m1[4 * i] = skin[i] * 255; m1[4 * i + 1] = lipsS[i] * (1 - mouthS[i]) * 255;
    m1[4 * i + 2] = blushS[i] * skin[i] * 255; m1[4 * i + 3] = underS[i] * Math.min(1, likeS[i] * 1.6) * (1 - featS[i] * 0.5) * 255;
    m2[4 * i] = browsS[i] * 255; m2[4 * i + 1] = mouthS[i] * 255; m2[4 * i + 2] = scleraS[i] * 255;
  }

  // ---- màu da làm mờ lớn (chỉ điểm da) ----
  const rb = Math.max(1, Math.round(fwMax * 0.022));
  const wsk = new Float32Array(n); for (let i = 0; i < n; i++) wsk[i] = skin[i] > 0.05 ? skin[i] : 0;
  const bw = soft(wsk, rb);
  const low = new Uint8ClampedArray(n * 4);
  for (let ch = 0; ch < 3; ch++) {
    const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = px[4 * i + ch] / 255 * wsk[i];
    const b = soft(a, rb);
    for (let i = 0; i < n; i++) low[4 * i + ch] = bw[i] > 0.02 ? b[i] / bw[i] * 255 : px[4 * i + ch];
  }
  for (let i = 0; i < n; i++) low[4 * i + 3] = 255;

  // ---- màu trung bình môi, mày (để đánh son giữ được sáng tối của môi) ----
  const meanIn = (m) => { let s = 0, L = 0; for (let i = 0; i < n; i++) if (m[i] > 0.6) { s++; L += lab[3 * i]; } return s ? L / s : 0.5; };

  const face = {
    rect, mw, mh, m1, m2, low, W, H,
    fw: fwMax / mw * rect.w,                     // bề rộng mặt (toạ độ x 0..1 của ảnh)
    lipL: meanIn(lips.map((v, i) => v * (1 - mouth[i]))), skinL: mL,
    faces: faces.length,
  };
  // dò mụn / nốt ruồi
  const Lc = new Float32Array(n), Ac = new Float32Array(n);
  for (let i = 0; i < n; i++) { Lc[i] = lab[3 * i]; Ac[i] = lab[3 * i + 1]; }
  // da để dò đốm: lấp lỗ nhỏ (nốt ruồi sẫm làm "like" tụt cục bộ) bằng trung bình rộng
  const likeW = boxFilter(like, mw, mh, Math.max(2, Math.round(fwMax * 0.035)));
  const skinW = new Float32Array(n);
  for (let i = 0; i < n; i++) skinW[i] = ovalS[i] * (1 - featS[i]) * Math.min(1, likeW[i] * 1.4);
  face.det = { L: Lc, a: Ac, px, skin: skinW, like, noSpot, fwPx: fwMax };
  face.spots = findSpots(face);
  return face;
}

function smooth(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

// ---------- mụn, nốt ruồi ----------
const SCALES = [0.007, 0.011, 0.017, 0.026];   // bán kính đốm theo bề rộng mặt
/**
 * Tìm đốm sẫm / đỏ nhỏ trên da: so độ sáng (và độ đỏ) giữa lõi và vòng quanh ở vài cỡ; chỉ nhận đốm tròn
 * (vòng quanh sáng đều – không nhận mép bóng đổ), nằm trọn trong da. Trả về điểm số để thanh "Xoá mụn" chọn ngưỡng.
 */
function findSpots(face) {
  const { mw, mh } = face, { L, a, skin, noSpot, fwPx } = face.det, n = mw * mh;
  const best = new Float32Array(n), bestR = new Float32Array(n);
  for (const s of SCALES) {
    const r = Math.max(1, s * fwPx);
    const ri = Math.max(1, Math.round(r * 0.6)), ro = Math.max(ri + 1, Math.round(r * 2.2));
    const Li = boxFilter(L, mw, mh, ri), Lo = boxFilter(L, mw, mh, ro), Ai = boxFilter(a, mw, mh, ri), Ao = boxFilter(a, mw, mh, ro);
    for (let i = 0; i < n; i++) {
      const v = Math.max(0, Lo[i] - Li[i]) / 0.030 + Math.max(0, Ai[i] - Ao[i]) / 0.018;
      if (v > best[i]) { best[i] = v; bestR[i] = r; }
    }
  }
  face.det.score = best; face.det.rad = bestR;
  const cand = [];
  for (let y = 2; y < mh - 2; y++) for (let x = 2; x < mw - 2; x++) {
    const i = y * mw + x, v = best[i];
    if (v < 0.9 || skin[i] < 0.75 || noSpot[i] > 0.05) continue;
    let mx = true;
    for (let dy = -2; dy <= 2 && mx; dy++) for (let dx = -2; dx <= 2; dx++) if (best[i + dy * mw + dx] > v) { mx = false; break; }
    if (mx) cand.push({ x, y, v, r: bestR[i] });
  }
  cand.sort((p, q) => q.v - p.v);
  const spots = [];
  for (const c of cand) {
    if (spots.length >= 48) break;
    if (spots.some((s) => Math.hypot(s.px - c.x, s.py - c.y) < (s.pr + c.r) * 1.2)) continue;
    const sp = healSpec(face, c.x, c.y, c.r, c.v);
    if (sp) spots.push(sp);
  }
  return spots;
}

let spotId = 0;
/**
 * Lấy chỗ da lành gần đó để vá (như cọ chữa lành): thử 12 hướng, chọn chỗ màu giống vòng quanh nhất, ít đốm nhất;
 * bù chênh màu trung bình. Trả về null nếu đốm không tròn (mép bóng) hoặc không có chỗ vá trong da.
 */
export function healSpec(face, x, y, r, score = Infinity, manual = false) {
  const { mw, mh, rect } = face, { L, a, skin, px } = face.det, sc = face.det.score;
  const at = (arr, X, Y) => arr[Math.min(mh - 1, Math.max(0, Math.round(Y))) * mw + Math.min(mw - 1, Math.max(0, Math.round(X)))];
  // đốm phải TRÒN: mọi hướng quanh đều sáng hơn / ít đỏ hơn lõi (loại gọng kính, sợi tóc, mép bóng đổ)
  if (!manual) {
    const cL = at(L, x, y), cA = at(a, x, y), c = [];
    // rất đậm so với da (nốt ruồi – hoặc vật như bản lề kính): chỉ nhận khi nhỏ
    if (cL < face.skinL - 0.24 && r > SCALES[1] * face.det.fwPx * 1.01) return null;
    for (let k = 0; k < 8; k++) {
      const t = k * Math.PI / 4;
      let v = 0;
      for (const d of [1.6, 2.3]) {
        const X = x + Math.cos(t) * r * d, Y = y + Math.sin(t) * r * d;
        if (at(skin, X, Y) < 0.6) return null;
        v += (at(L, X, Y) - cL) / 0.03 + (cA - at(a, X, Y)) / 0.018;
      }
      c.push(v / 2);
    }
    const avg = c.reduce((s, v) => s + v, 0) / 8;
    if (avg < 0.5 || c.filter((v) => v > avg * 0.35).length < 7) return null;
    // xung quanh (3–4,5 lần bán kính) phải là da sạch: gần gọng kính, tóc, mày thì bỏ
    let bad = 0;
    for (let k = 0; k < 24; k++) {
      const t = k * Math.PI / 12, d = k % 2 ? 3 : 4.5, X = x + Math.cos(t) * r * d, Y = y + Math.sin(t) * r * d;
      if (at(face.det.like, X, Y) < 0.25) bad++;
    }
    if (bad > 2) return null;
    // đốm phải là cụm riêng lẻ: vùng sẫm liền khối quá lớn (gọng kính, lọn tóc, lỗ mũi) thì bỏ
    if (blobArea(face, x, y) > Math.PI * (SCALES[3] * face.det.fwPx * 1.3) ** 2) return null;
  }
  r = spotRadius(face, x, y, r);
  const mean = (cx, cy, r0, r1) => {
    const o = [0, 0, 0]; let c = 0;
    for (let dy = -r1; dy <= r1; dy += Math.max(1, r1 / 5)) for (let dx = -r1; dx <= r1; dx += Math.max(1, r1 / 5)) {
      const d = Math.hypot(dx, dy); if (d < r0 || d > r1) continue;
      const X = Math.round(cx + dx), Y = Math.round(cy + dy); if (X < 0 || Y < 0 || X >= mw || Y >= mh) continue;
      const i = (Y * mw + X) * 4; o[0] += px[i]; o[1] += px[i + 1]; o[2] += px[i + 2]; c++;
    }
    return c ? o.map((v) => v / c / 255) : null;
  };
  const ringM = mean(x, y, r * 1.6, r * 2.4); if (!ringM) return null;
  let best = null;
  for (const dist of [2.4, 3.3]) for (let k = 0; k < 12; k++) {
    const t = k * Math.PI / 6, dx = Math.cos(t) * r * dist, dy = Math.sin(t) * r * dist, X = x + dx, Y = y + dy;
    if (X < r || Y < r || X >= mw - r || Y >= mh - r) continue;
    if (at(skin, X, Y) < 0.8 || (sc && at(sc, X, Y) > 0.7)) continue;
    const m = mean(X, Y, 0, r * 1.3); if (!m) continue;
    const cost = Math.abs(m[0] - ringM[0]) + Math.abs(m[1] - ringM[1]) + Math.abs(m[2] - ringM[2]) + dist * 0.004;
    if (!best || cost < best.cost) best = { cost, dx, dy, m };
  }
  if (!best) return null;
  const sx = rect.w / mw, sy = rect.h / mh;
  return {
    id: manual ? 'm' + (++spotId) : 'a' + (++spotId), manual, s: score,
    x: rect.x + x * sx, y: rect.y + y * sy, r: r * sx,             // toạ độ 0..1 của ảnh; bán kính theo đơn vị x
    dx: best.dx * sx, dy: best.dy * sy,
    sh: best.m.map((v, i) => Math.max(-0.08, Math.min(0.08, ringM[i] - v))),
    px: x, py: y, pr: r,
  };
}

/** Diện tích (px) vùng liền khối tối hơn trung điểm giữa lõi đốm và da quanh – dừng sớm khi đã quá lớn. */
function blobArea(face, x, y) {
  const { mw, mh } = face, { L, fwPx } = face.det;
  x = Math.round(x); y = Math.round(y);
  const far = SCALES[3] * fwPx * 2.5;
  let oL = 0;
  for (let k = 0; k < 16; k++) { const t = k * Math.PI / 8, X = Math.round(x + Math.cos(t) * far), Y = Math.round(y + Math.sin(t) * far); oL += L[Math.min(mh - 1, Math.max(0, Y)) * mw + Math.min(mw - 1, Math.max(0, X))]; }
  oL /= 16;
  let c0 = 1; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < mw && Y < mh) c0 = Math.min(c0, L[Y * mw + X]); }
  const thr = (c0 + oL) / 2, cap = Math.PI * (SCALES[3] * fwPx * 2) ** 2;
  const seen = new Set(), st = [y * mw + x]; seen.add(st[0]);
  let area = 0;
  while (st.length && area <= cap) {
    const i = st.pop(); area++;
    const X = i % mw, Y = (i / mw) | 0;
    for (const j of [X > 0 ? i - 1 : -1, X < mw - 1 ? i + 1 : -1, Y > 0 ? i - mw : -1, Y < mh - 1 ? i + mw : -1]) {
      if (j < 0 || seen.has(j) || L[j] >= thr) continue;
      seen.add(j); st.push(j);
    }
  }
  return area;
}

/**
 * Bán kính thật của đốm: đi ra 8 hướng tới khi chênh (sẫm / đỏ) so với vòng ngoài còn dưới 25% ở lõi;
 * cộng biên để vùng vá phủ hết viền mờ (không để lại vòng).
 */
function spotRadius(face, x, y, r) {
  const { mw, mh } = face, { L, a, fwPx } = face.det;
  const at = (arr, X, Y) => arr[Math.min(mh - 1, Math.max(0, Math.round(Y))) * mw + Math.min(mw - 1, Math.max(0, Math.round(X)))];
  const far = Math.max(r * 4, 3), max = Math.min(far * 0.9, SCALES[3] * fwPx * 1.6);
  let oL = 0, oA = 0;
  for (let k = 0; k < 16; k++) { const t = k * Math.PI / 8; oL += at(L, x + Math.cos(t) * far, y + Math.sin(t) * far); oA += at(a, x + Math.cos(t) * far, y + Math.sin(t) * far); }
  oL /= 16; oA /= 16;
  const dev = (X, Y) => Math.max(0, oL - at(L, X, Y)) / 0.03 + Math.max(0, at(a, X, Y) - oA) / 0.018;
  const d0 = dev(x, y); if (d0 <= 0) return r;
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const t = k * Math.PI / 4; let rho = 0.5;
    while (rho < max && dev(x + Math.cos(t) * rho, y + Math.sin(t) * rho) > d0 * 0.25) rho += 0.5;
    sum += rho;
  }
  return Math.max(r, Math.min(max, sum / 8 * 1.35 + 0.5));
}

/** Chạm để xoá: đốm tại điểm (toạ độ 0..1 của ảnh) – cỡ theo đốm rõ nhất quanh đó. */
export function spotAt(face, nx, ny) {
  const { rect, mw, mh } = face;
  const x = (nx - rect.x) / rect.w * mw, y = (ny - rect.y) / rect.h * mh;
  if (x < 0 || y < 0 || x >= mw || y >= mh) return null;
  const { score, rad, fwPx } = face.det;
  let bx = x, by = y, bv = -1, br = SCALES[1] * fwPx;
  const R = Math.round(SCALES[2] * fwPx);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const X = Math.round(x + dx), Y = Math.round(y + dy); if (X < 0 || Y < 0 || X >= mw || Y >= mh) continue;
    const v = score[Y * mw + X] - Math.hypot(dx, dy) / R * 0.5;
    if (v > bv) { bv = v; bx = X; by = Y; br = rad[Y * mw + X] || br; }
  }
  if (bv < 0.5) { bx = x; by = y; }
  return healSpec(face, bx, by, Math.max(br, SCALES[0] * fwPx) * 1.15, Infinity, true);
}
