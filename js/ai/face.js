// Mô-đun AI khuôn mặt (MediaPipe Face Landmarker: 478 điểm mốc) – chỉ tải khi người dùng bấm.
// Từ điểm mốc dựng mặt nạ từng vùng của mặt (và cổ) để làm đẹp tự nhiên (mịn da, xoá mụn/thâm/nốt ruồi, râu, trang điểm nhẹ):
//   m1: R da mặt (trừ mắt, mày, môi, lỗ mũi, tóc lòa xòa) · G môi · B má hồng · A quầng mắt
//   m2: R lông mày · G trong miệng (răng) · B lòng trắng mắt · A tròng mắt
//   m3: R điểm mụn/thâm (đã trừ chỗ không được xoá) · G vùng râu
//   fill: màu lấp chỗ mụn (nội suy từ da lành) · ref: màu da sạch quanh vùng râu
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
  // cổ: dải dưới đường hàm, theo hướng mặt (mặt nghiêng vẫn đúng)
  const neckOf = (f) => {
    const px = (i) => [f[i][0] * W, f[i][1] * H];
    const [tx, ty] = px(10), [cx, cy] = px(152), [lx, ly] = px(234), [rx, ry] = px(454);
    const fh = Math.hypot(cx - tx, cy - ty), fw = Math.hypot(rx - lx, ry - ly);
    const u = [(cx - tx) / fh, (cy - ty) / fh], v = [(rx - lx) / fw, (ry - ly) / fw];
    const [ax, ay] = px(58), [bx, by] = px(288);
    const bl = [ax + u[0] * fh * 0.7 + v[0] * fw * 0.14, ay + u[1] * fh * 0.7 + v[1] * fw * 0.14];
    const br = [bx + u[0] * fh * 0.7 - v[0] * fw * 0.14, by + u[1] * fh * 0.7 - v[1] * fw * 0.14];
    return [bl, br].map(([x, y]) => [x / W, y / H]);
  };
  // vùng bao mọi khuôn mặt (+ trán, cổ)
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const f of faces) {
    const b = boxOf(f), mw = (b.x1 - b.x0) * 0.28, mh = (b.y1 - b.y0) * 0.28;
    x0 = Math.min(x0, b.x0 - mw); y0 = Math.min(y0, b.y0 - mh * 1.2); x1 = Math.max(x1, b.x1 + mw); y1 = Math.max(y1, b.y1 + mh);
    for (const [x, y] of neckOf(f)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y + mh * 0.2); }
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1);
  const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // ảnh làm việc lấy từ ảnh gốc độ phân giải đầy đủ, cạnh dài tối đa 1280 (ảnh chi tiết vẫn thấy mụn nhỏ)
  const FW = full.width, FH = full.height;
  const k = Math.min(1, MAX_SIDE / Math.max(rect.w * FW, rect.h * FH));
  const mw = Math.max(8, Math.round(rect.w * FW * k)), mh = Math.max(8, Math.round(rect.h * FH * k)), n = mw * mh;
  const cv = new OffscreenCanvas(mw, mh), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, rect.x * FW, rect.y * FH, rect.w * FW, rect.h * FH, 0, 0, mw, mh);
  const px = ctx.getImageData(0, 0, mw, mh).data;
  const P = (f, i) => [(f[i][0] - rect.x) / rect.w * mw, (f[i][1] - rect.y) / rect.h * mh];
  const Pn = (f, q) => [(q[0] - rect.x) / rect.w * mw, (q[1] - rect.y) / rect.h * mh];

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
  const eyeC = (f, idx) => { let ex = 0, ey = 0; for (const i of idx) { const [x, y] = P(f, i); ex += x / idx.length; ey += y / idx.length; } return [ex, ey]; };
  const angOf = (f) => Math.atan2(P(f, 454)[1] - P(f, 234)[1], P(f, 454)[0] - P(f, 234)[0]);

  const oval = raster((c) => { for (const f of faces) { path(c, f, OVAL); c.fill(); } });
  const neck = raster((c) => {
    for (const f of faces) {
      const [bl, br] = neckOf(f).map((q) => Pn(f, q));
      c.beginPath();
      JAW.forEach((i, j) => { const [x, y] = P(f, i); j ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.lineTo(bl[0], bl[1]); c.lineTo(br[0], br[1]); c.closePath(); c.fill();
    }
  });
  const feat = raster((c) => {   // chi tiết không làm mịn: mắt (+ mi), mày, môi, lỗ mũi
    faces.forEach((f, j) => {
      const fw = fws[j];
      c.lineWidth = fw * 0.05;
      for (const idx of [EYE_R, EYE_L]) { path(c, f, idx); c.fill(); c.stroke(); }
      c.lineWidth = fw * 0.025;
      for (const idx of [BROW_R, BROW_L, LIP_OUT]) { path(c, f, idx); c.fill(); c.stroke(); }
      c.lineWidth = fw * 0.02; path(c, f, NOSE_BOTTOM); c.stroke();
      for (const i of [98, 327]) { const [x, y] = P(f, i); c.beginPath(); c.arc(x, y, fw * 0.035, 0, 7); c.fill(); }
    });
  });
  const noSpot = raster((c) => {   // xoá mụn tự động tránh mắt (mi), mày, môi, lỗ mũi
    faces.forEach((f, j) => {
      const fw = fws[j], ang = angOf(f);
      for (const idx of [EYE_R, EYE_L]) { const [ex, ey] = eyeC(f, idx); c.beginPath(); c.ellipse(ex, ey, fw * 0.15, fw * 0.075, ang, 0, 7); c.fill(); }
      c.lineWidth = fw * 0.05; for (const idx of [BROW_R, BROW_L, LIP_OUT]) { path(c, f, idx); c.fill(); c.stroke(); }
      c.lineWidth = fw * 0.035; path(c, f, NOSE_BOTTOM); c.stroke();
      for (const i of [98, 327]) { const [x, y] = P(f, i); c.beginPath(); c.arc(x, y, fw * 0.05, 0, 7); c.fill(); }
      for (const idx of [UNDER_R, UNDER_L]) { path(c, f, idx); c.fill(); }   // quầng mắt có mục riêng
      // đường hàm: mép khối mặt / bóng cổ – không coi là đốm
      c.lineWidth = fw * 0.07; c.beginPath(); JAW.forEach((i, k) => { const [x, y] = P(f, i); k ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke();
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
      const fw = fws[j], ang = angOf(f);
      for (const [a, b] of [CHEEK_R, CHEEK_L]) {
        const [ax, ay] = P(f, a), [bx, by] = P(f, b);
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.setTransform(1, 0, 0, 1, 0, 0); c.translate(ax * 0.6 + bx * 0.4, ay * 0.6 + by * 0.4); c.rotate(ang); c.scale(fw * 0.16, fw * 0.11);
        c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fill();
      }
    });
  });
  // vùng râu: từ dưới mũi xuống – ria mép (giữa 2 nếp mũi má) + cằm + quai hàm dưới khoé miệng, thêm chút dưới hàm
  const beard = new Float32Array(n);
  faces.forEach((f, j) => {
    const fw = fws[j], [ox, oy] = P(f, 2), [lx, ly] = P(f, 61), [rx, ry] = P(f, 291), [tx, ty] = P(f, 10), [cx, cy] = P(f, 152);
    const fh = Math.hypot(cx - tx, cy - ty), u = [(cx - tx) / fh, (cy - ty) / fh], v = [u[1] * -1, u[0]];
    if ((rx - lx) * v[0] + (ry - ly) * v[1] < 0) { v[0] = -v[0]; v[1] = -v[1]; }
    const mcx = (lx + rx) / 2 - ox, mcy = (ly + ry) / 2 - oy, mouthY = mcx * u[0] + mcy * u[1], mouthX = mcx * v[0] + mcy * v[1];
    const half = Math.hypot(rx - lx, ry - ly) / 2 + fw * 0.07, top = fh * 0.015;
    const xs = Math.max(0, Math.floor(Math.min(...OVAL.map((i) => P(f, i)[0])) - fw * 0.1)), xe = Math.min(mw - 1, Math.ceil(Math.max(...OVAL.map((i) => P(f, i)[0])) + fw * 0.1));
    const ys = Math.max(0, Math.floor(oy)), ye = Math.min(mh - 1, Math.ceil(cy + fh * 0.15));
    for (let y = ys; y <= ye; y++) for (let x = xs; x <= xe; x++) {
      const dx = x - ox, dy = y - oy, yu = dx * u[0] + dy * u[1], xv = dx * v[0] + dy * v[1] - mouthX;
      if (yu < top) continue;
      const side = yu >= mouthY ? 1 : 1 - smooth(half, half + fw * 0.05, Math.abs(xv));
      const i = y * mw + x; beard[i] = Math.max(beard[i], side * smooth(top, top + fh * 0.03, yu));
    }
  });

  // ---- màu da tham chiếu (2 má + trán, trừ chi tiết) → mức "giống da" cho từng điểm (loại tóc lòa xòa, kính, áo…) ----
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) oklab(px[4 * i], px[4 * i + 1], px[4 * i + 2], lab, 3 * i);
  const featD = boxFilter(feat, mw, mh, Math.max(1, Math.round(fwMax * 0.02)));
  const ref = [];
  for (let i = 0; i < n; i += 2) if (oval[i] > 0.9 && featD[i] < 0.02 && beard[i] < 0.1) ref.push(i);
  if (ref.length < 50) return null;
  const med = (k) => { const v = ref.map((i) => lab[3 * i + k]).sort((a, b) => a - b); return [v[v.length >> 1], (v[Math.floor(v.length * 0.84)] - v[Math.floor(v.length * 0.16)]) / 2]; };
  const [mL, sL] = med(0), [ma, sa] = med(1), [mb, sb] = med(2);
  const like = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const da = (lab[3 * i + 1] - ma) / (2.5 * sa + 0.012), db = (lab[3 * i + 2] - mb) / (2.5 * sb + 0.012);
    // da trong bóng (cổ dưới cằm, má khuất sáng) tối hơn nhiều: chỉ chặn chỗ quá tối
    like[i] = Math.exp(-0.5 * (da * da + db * db)) * smooth(mL - 0.36 - 2 * Math.min(sL, 0.05), mL - 0.20 - Math.min(sL, 0.05), lab[3 * i]);
  }
  const likeS = boxFilter(like, mw, mh, Math.max(1, Math.round(fwMax * 0.006)));

  // ---- mặt nạ cuối (mềm mép) ----
  const soft = (a, r) => boxFilter(boxFilter(a, mw, mh, r), mw, mh, r);
  const fr = Math.max(1, Math.round(fwMax * 0.012));
  const region = new Float32Array(n); for (let i = 0; i < n; i++) region[i] = Math.max(oval[i], neck[i]);
  const regionS = soft(region, fr), featS = soft(feat, fr);
  const skin = new Float32Array(n);
  for (let i = 0; i < n; i++) skin[i] = regionS[i] * (1 - featS[i]) * Math.min(1, likeS[i] * 1.6);
  const lipsS = soft(lips, Math.max(1, Math.round(fwMax * 0.006)));
  const mouthS = soft(mouth, Math.max(1, Math.round(fwMax * 0.003)));
  const blushS = soft(blush, Math.max(1, Math.round(fwMax * 0.02)));
  const underS = soft(under, Math.max(1, Math.round(fwMax * 0.02)));
  const browsS = soft(brows, Math.max(1, Math.round(fwMax * 0.006)));
  const eyesS = soft(eyes, 1), irisS = soft(iris, 1);
  const sclera = new Float32Array(n), irisIn = new Float32Array(n);
  for (let i = 0; i < n; i++) { sclera[i] = eyes[i] * (1 - iris[i]); irisIn[i] = irisS[i] * eyesS[i]; }
  const scleraS = soft(sclera, 1);
  // vùng râu: trong mặt (lấn chút xuống dưới hàm), trừ môi, lỗ mũi
  const ovalX = soft(oval, Math.max(1, Math.round(fwMax * 0.03)));
  const lipsD = soft(lips, Math.max(1, Math.round(fwMax * 0.012)));
  for (let i = 0; i < n; i++) beard[i] *= Math.min(1, ovalX[i] * 2) * (1 - Math.min(1, lipsD[i] * 2));
  const beardS = soft(beard, Math.max(1, Math.round(fwMax * 0.012)));
  for (let i = 0; i < n; i++) beardS[i] *= Math.min(1, likeS[i] * 2 + 0.3) * (1 - featS[i] * 0.8);

  // ---- mụn, thâm, nốt ruồi: bản đồ điểm từng điểm ảnh (không giới hạn số đốm, theo đúng hình đốm) ----
  const L = new Float32Array(n), A = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = lab[3 * i]; A[i] = lab[3 * i + 1]; }
  const { score, rad } = spotScore(L, A, mw, mh, fwMax);
  // vật tối liền khối lớn (gọng kính, tóc, râu rậm, mép áo) – không phải mụn
  const struct = darkStructures(L, mw, mh, fwMax);
  const likeW = boxFilter(like, mw, mh, Math.max(2, Math.round(fwMax * 0.035)));   // lấp lỗ do nốt ruồi sẫm
  const noSpotS = soft(noSpot, Math.max(1, Math.round(fwMax * 0.006)));
  const allowed = new Float32Array(n);
  for (let i = 0; i < n; i++) allowed[i] = regionS[i] * (1 - featS[i]) * Math.min(1, likeW[i] * 1.4) * (1 - noSpotS[i]) * (1 - struct[i]);
  // râu lún phún cũng là chấm tối nhỏ: người có râu thì để mục "Xoá râu" lo, không coi là mụn
  let inB = 0, cB = 0, inC = 0, cC = 0;
  for (let i = 0; i < n; i++) if (allowed[i] > 0.5) {
    if (beardS[i] > 0.6) { cB++; if (score[i] > 1.2) inB++; } else if (oval[i] > 0.5) { cC++; if (score[i] > 1.2) inC++; }
  }
  const beardy = cB > 50 && cC > 50 && inB / cB > Math.max(0.04, 2.2 * inC / cC);
  if (beardy) for (let i = 0; i < n; i++) allowed[i] *= 1 - 0.9 * beardS[i];
  // đỉnh đốm + bán kính thật → phủ điểm ra hết đốm
  const det = { L, score, rad, allowed, fwPx: fwMax };
  const pk = peaksOf(det, mw, mh);
  const sd = splat(score, pk, mw, mh);
  const m3 = new Uint8ClampedArray(n * 4), bmax = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = sd[i] * allowed[i];
    m3[4 * i] = Math.min(1, s / 8) * 255; m3[4 * i + 1] = beardS[i] * 255;
    bmax[i] = smooth(SPOT_T_MIN * 0.9, SPOT_T_MIN * 1.3, s);
  }
  const bmaxD = boxFilter(bmax, mw, mh, 1);
  for (let i = 0; i < n; i++) m3[4 * i + 3] = 255;

  // ---- màu lấp chỗ mụn: nội suy từ da lành quanh đó (kéo – đẩy theo tháp ảnh) ----
  const wf = new Float32Array(n);
  for (let i = 0; i < n; i++) wf[i] = Math.max(0, 1 - Math.min(1, bmaxD[i] * 1.5)) * Math.min(1, likeS[i] * 1.6) * (1 - struct[i]) * (1 - featS[i] * 0.9);
  const fill = pushPull(px, wf, mw, mh);

  // ---- màu da làm mờ lớn (chỉ điểm da lành) ----
  const blurIn = (wts, r, out) => {
    const bw = soft(wts, r);
    for (let ch = 0; ch < 3; ch++) {
      const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = px[4 * i + ch] / 255 * wts[i];
      const b = soft(a, r);
      for (let i = 0; i < n; i++) out[4 * i + ch] = bw[i] > 0.02 ? b[i] / bw[i] * 255 : fill[4 * i + ch];
    }
    for (let i = 0; i < n; i++) out[4 * i + 3] = 255;
    return out;
  };
  const wsk = new Float32Array(n); for (let i = 0; i < n; i++) wsk[i] = skin[i] > 0.05 ? skin[i] * (1 - Math.min(1, bmaxD[i] * 1.5)) : 0;
  const low = blurIn(wsk, Math.max(1, Math.round(fwMax * 0.022)), new Uint8ClampedArray(n * 4));
  // màu da sạch cho vùng râu: da quanh đó (không râu), làm mờ rất lớn
  const wr = new Float32Array(n); for (let i = 0; i < n; i++) wr[i] = wsk[i] * (1 - beardS[i]);
  const refC = blurIn(wr, Math.max(2, Math.round(fwMax * 0.09)), new Uint8ClampedArray(n * 4));

  const m1 = new Uint8ClampedArray(n * 4), m2 = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    m1[4 * i] = skin[i] * 255; m1[4 * i + 1] = lipsS[i] * (1 - mouthS[i]) * 255;
    m1[4 * i + 2] = blushS[i] * skin[i] * 255; m1[4 * i + 3] = underS[i] * Math.min(1, likeS[i] * 1.6) * (1 - featS[i] * 0.5) * 255;
    m2[4 * i] = browsS[i] * 255; m2[4 * i + 1] = mouthS[i] * 255; m2[4 * i + 2] = scleraS[i] * 255; m2[4 * i + 3] = irisIn[i] * 255;
  }

  // ---- màu trung bình môi (để đánh son giữ được sáng tối của môi) ----
  const meanIn = (m) => { let s = 0, l = 0; for (let i = 0; i < n; i++) if (m[i] > 0.6) { s++; l += lab[3 * i]; } return s ? l / s : 0.5; };

  const face = {
    rect, mw, mh, m1, m2, m3, low, fill, ref: refC, W, H, beardy,
    fw: fwMax / mw * rect.w,                     // bề rộng mặt (toạ độ x 0..1 của ảnh)
    lipL: meanIn(lips.map((v, i) => v * (1 - mouth[i]))), skinL: mL,
    faces: faces.length,
    heads: faces.map((g) => headEllipse(OVAL.map((k) => g[k]), W, H)),   // khối đầu cho ánh sáng studio
  };
  face.det = { L, score, rad, allowed, fwPx: fwMax };
  face.spots = pk.map((p) => ({ id: 'a' + (++spotId), s: +p.s.toFixed(2), x: rect.x + p.x / mw * rect.w, y: rect.y + p.y / mh * rect.h, r: p.r / mw * rect.w }));
  return face;
}

/**
 * Khối đầu từ điểm mốc viền mặt (cho ánh sáng trên mặt rõ gò má / thái dương hơn độ sâu AI).
 * @param pts mảng [x, y] 0..1 theo ảnh (viền mặt) · W, H cỡ ảnh
 * @returns {cx, cy (0..1), rx, ry (theo đơn vị bề rộng ảnh), a (rad)}
 */
export function headEllipse(pts, W, H) {
  let mx = 0, my = 0;
  for (const [x, y] of pts) { mx += x * W; my += y * H; }
  mx /= pts.length; my /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { const dx = x * W - mx, dy = y * H - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= pts.length; syy /= pts.length; sxy /= pts.length;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, d = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + d, l2 = tr / 2 - d;
  // trục lớn gần dọc (mặt đứng): a = góc của trục ngang so với trục x
  let a = 0.5 * Math.atan2(2 * sxy, sxx - syy);   // hướng trục có phương sai lớn nhất
  let rx = Math.sqrt(2 * l1), ry = Math.sqrt(2 * Math.max(l2, 1));
  if (Math.abs(Math.cos(a)) > Math.abs(Math.sin(a))) { /* trục lớn nằm ngang: giữ */ } else { [rx, ry] = [ry, rx]; a -= Math.PI / 2; }
  return { cx: mx / W, cy: my / H, rx: rx / W, ry: ry / W, a };
}

function smooth(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

// ---------- mụn, thâm, nốt ruồi ----------
const MAX_SIDE = 1280;
const JAW = [288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58];
const SCALES = [0.004, 0.006, 0.009, 0.014, 0.021, 0.03];   // bán kính đốm theo bề rộng mặt
export const SPOT_T_MIN = 0.8;                                // ngưỡng điểm thấp nhất (thanh Xoá mụn kéo hết)
/**
 * Điểm "đốm" từng điểm ảnh: lõi tối hơn / đỏ hơn xung quanh THEO MỌI HƯỚNG (lấy trung bình 3 hướng yếu nhất của 8 hướng)
 * – nếp da, bóng đổ, đường hàm chỉ tối theo một chiều nên không tính. Lấy cỡ rõ nhất.
 */
function spotScore(L, A, mw, mh, fwPx) {
  const n = mw * mh, score = new Float32Array(n), rad = new Float32Array(n), v = new Float32Array(8);
  for (const s of SCALES) {
    const r = Math.max(1, s * fwPx), ri = Math.max(0, Math.round(r * 0.5)), dd = Math.max(2, Math.round(r * 1.8));
    const Li = ri ? boxFilter(L, mw, mh, ri) : L, Ai = ri ? boxFilter(A, mw, mh, ri) : A;
    const off = [], dg = Math.round(dd * 0.7071);
    for (const [dx, dy] of [[dd, 0], [-dd, 0], [0, dd], [0, -dd], [dg, dg], [-dg, -dg], [dg, -dg], [-dg, dg]]) off.push(dy * mw + dx);
    for (let y = dd; y < mh - dd; y++) for (let x = dd; x < mw - dd; x++) {
      const i = y * mw + x, l = Li[i], a = Ai[i];
      if (l - Li[i + off[0]] > 0.01 && l - Li[i + off[1]] > 0.01) continue;   // sáng hơn 2 bên: không phải đốm tối
      for (let k = 0; k < 8; k++) { const j = i + off[k]; v[k] = Math.max(0, Li[j] - l) / 0.03 + Math.max(0, a - Ai[j]) / 0.018; }
      // 3 giá trị nhỏ nhất
      let m1 = Infinity, m2 = Infinity, m3 = Infinity;
      for (let k = 0; k < 8; k++) { const t = v[k]; if (t < m1) { m3 = m2; m2 = m1; m1 = t; } else if (t < m2) { m3 = m2; m2 = t; } else if (t < m3) m3 = t; }
      const sc = (m1 + m2 + m3) / 3;
      if (sc > score[i]) { score[i] = sc; rad[i] = r; }
    }
  }
  return { score, rad };
}
/** Vùng tối liền khối lớn hơn nốt ruồi to nhất (gọng kính, tóc, râu rậm, mép áo): 1 = bỏ qua (mềm mép). */
function darkStructures(L, mw, mh, fwPx) {
  const n = mw * mh, Lb = boxFilter(L, mw, mh, Math.max(2, Math.round(fwPx * 0.03)));
  const D = new Uint8Array(n); for (let i = 0; i < n; i++) D[i] = Lb[i] - L[i] > 0.07 ? 1 : 0;
  const big = new Float32Array(n), cap = Math.PI * (fwPx * 0.03) ** 2, lab = new Int32Array(n).fill(-1), st = [];
  for (let s = 0; s < n; s++) {
    if (!D[s] || lab[s] >= 0) continue;
    const comp = []; st.push(s); lab[s] = s;
    while (st.length) {
      const i = st.pop(); comp.push(i);
      const x = i % mw;
      for (const j of [x > 0 ? i - 1 : -1, x < mw - 1 ? i + 1 : -1, i - mw, i + mw]) {
        if (j < 0 || j >= n || !D[j] || lab[j] >= 0) continue;
        lab[j] = s; st.push(j);
      }
    }
    if (comp.length > cap) for (const i of comp) big[i] = 1;
  }
  const g = boxFilter(big, mw, mh, Math.max(1, Math.round(fwPx * 0.008)));
  for (let i = 0; i < n; i++) g[i] = Math.min(1, g[i] * 3);
  return g;
}
/** Đỉnh đốm (toạ độ ảnh làm việc) + bán kính thật – đốm lớn trước, bỏ đốm chồng lên đốm đã có. */
function peaksOf(det, mw, mh) {
  const { score, allowed, rad, fwPx } = det, n = mw * mh;
  const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = score[i] * allowed[i];
  const cand = [], R = Math.max(2, Math.round(fwPx * 0.005));
  for (let y = R; y < mh - R; y++) for (let x = R; x < mw - R; x++) {
    const i = y * mw + x, s = v[i];
    if (s < SPOT_T_MIN) continue;
    let mx = true;
    for (let dy = -R; dy <= R && mx; dy++) for (let dx = -R; dx <= R; dx++) if (v[i + dy * mw + dx] > s) { mx = false; break; }
    if (mx) cand.push({ x, y, s });
  }
  cand.sort((p, q) => q.s - p.s);
  const out = [], grid = new Map(), G = Math.max(4, Math.round(SCALES[5] * fwPx * 2));
  const near = (x, y, r) => {
    for (let gy = Math.floor(y / G) - 1; gy <= Math.floor(y / G) + 1; gy++) for (let gx = Math.floor(x / G) - 1; gx <= Math.floor(x / G) + 1; gx++)
      for (const s of grid.get(gy * 100000 + gx) || []) if (Math.hypot(s.x - x, s.y - y) < Math.max(s.r, r) * 0.8) return true;
    return false;
  };
  for (const c of cand) {
    const r = spotRadius(det, mw, mh, c.x, c.y, rad[c.y * mw + c.x] || SCALES[1] * fwPx);
    if (near(c.x, c.y, r)) continue;
    // quanh đốm phải là da sạch (không sát gọng kính, mép tóc, mép áo, viền mặt)
    let bad = 0;
    const d = Math.max(r * 2.2, r + 3);
    for (let k = 0; k < 12 && bad < 2; k++) {
      const t = k * Math.PI / 6, X = Math.round(c.x + Math.cos(t) * d), Y = Math.round(c.y + Math.sin(t) * d);
      if (X < 0 || Y < 0 || X >= mw || Y >= mh || allowed[Y * mw + X] < 0.35) bad++;
    }
    if (bad >= 2) continue;
    const p = { x: c.x, y: c.y, r, s: c.s }; out.push(p);
    const key = Math.floor(c.y / G) * 100000 + Math.floor(c.x / G);
    if (!grid.has(key)) grid.set(key, []); grid.get(key).push(p);
    if (out.length >= 1500) break;
  }
  return out;
}
/** Phủ điểm ra hết bán kính thật của từng đốm (mép mềm) – vùng xoá theo đúng cỡ đốm, không chừa viền. */
function splat(score, peaks, mw, mh) {
  const out = boxFilter(score, mw, mh, 1);
  for (const p of peaks) {
    const R = p.r * 1.5, x0 = Math.max(0, Math.floor(p.x - R)), x1 = Math.min(mw - 1, Math.ceil(p.x + R)), y0 = Math.max(0, Math.floor(p.y - R)), y1 = Math.min(mh - 1, Math.ceil(p.y + R));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const rho = Math.hypot(x - p.x, y - p.y) / p.r, v = p.s * (1 - smooth(0.9, 1.5, rho)), i = y * mw + x;
      if (v > out[i]) out[i] = v;
    }
  }
  return out;
}
/** Nội suy vùng trống bằng tháp ảnh (kéo xuống theo trọng số, đẩy lên lấp chỗ thiếu) – kết quả RGBA8. */
function pushPull(px, w0, mw, mh) {
  const lv = [];
  let W = mw, H = mh, c = new Float32Array(mw * mh * 3), w = new Float32Array(mw * mh);
  for (let i = 0; i < mw * mh; i++) { w[i] = w0[i]; for (let k = 0; k < 3; k++) c[3 * i + k] = px[4 * i + k] * w0[i]; }
  lv.push({ c, w, W, H });
  while (W > 1 || H > 1) {
    const W2 = Math.ceil(W / 2), H2 = Math.ceil(H / 2), c2 = new Float32Array(W2 * H2 * 3), w2 = new Float32Array(W2 * H2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, j = (y >> 1) * W2 + (x >> 1);
      w2[j] += w[i]; c2[3 * j] += c[3 * i]; c2[3 * j + 1] += c[3 * i + 1]; c2[3 * j + 2] += c[3 * i + 2];
    }
    for (let j = 0; j < W2 * H2; j++) if (w2[j] > 1) { const s = 1 / w2[j]; w2[j] = 1; c2[3 * j] *= s; c2[3 * j + 1] *= s; c2[3 * j + 2] *= s; }
    W = W2; H = H2; c = c2; w = w2; lv.push({ c, w, W, H });
  }
  for (let l = lv.length - 2; l >= 0; l--) {
    const f = lv[l], g = lv[l + 1];
    for (let y = 0; y < f.H; y++) {
      const gy = Math.min(g.H - 1, Math.max(0, (y + 0.5) / 2 - 0.5)), y0 = Math.floor(gy), y1 = Math.min(g.H - 1, y0 + 1), ty = gy - y0;
      for (let x = 0; x < f.W; x++) {
        const i = y * f.W + x, miss = 1 - Math.min(1, f.w[i]);
        if (miss <= 0) continue;
        const gx = Math.min(g.W - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), x0 = Math.floor(gx), x1 = Math.min(g.W - 1, x0 + 1), tx = gx - x0;
        const q = [[y0 * g.W + x0, (1 - tx) * (1 - ty)], [y0 * g.W + x1, tx * (1 - ty)], [y1 * g.W + x0, (1 - tx) * ty], [y1 * g.W + x1, tx * ty]];
        let ww = 0, r = 0, gg = 0, b = 0;
        for (const [j, t] of q) { ww += g.w[j] * t; r += g.c[3 * j] * t; gg += g.c[3 * j + 1] * t; b += g.c[3 * j + 2] * t; }
        f.w[i] += miss * ww; f.c[3 * i] += miss * r; f.c[3 * i + 1] += miss * gg; f.c[3 * i + 2] += miss * b;
      }
    }
  }
  const out = new Uint8ClampedArray(mw * mh * 4), { c: c0, w: wt } = lv[0];
  for (let i = 0; i < mw * mh; i++) {
    const s = wt[i] > 1e-6 ? 1 / wt[i] : 0;
    out[4 * i] = c0[3 * i] * s; out[4 * i + 1] = c0[3 * i + 1] * s; out[4 * i + 2] = c0[3 * i + 2] * s; out[4 * i + 3] = 255;
  }
  return out;
}

let spotId = 0;

/**
 * Bán kính thật của đốm: đi ra 8 hướng tới khi chênh (sẫm / đỏ) so với vòng ngoài còn dưới 25% ở lõi;
 * cộng biên để vùng vá phủ hết viền mờ (không để lại vòng).
 */
function spotRadius(det, mw, mh, x, y, r) {
  const { L, fwPx } = det;
  const at = (arr, X, Y) => arr[Math.min(mh - 1, Math.max(0, Math.round(Y))) * mw + Math.min(mw - 1, Math.max(0, Math.round(X)))];
  const far = Math.max(r * 3, 3), max = Math.min(far * 0.9, SCALES[5] * fwPx * 1.6);
  let oL = 0;
  for (let k = 0; k < 16; k++) { const t = k * Math.PI / 8; oL += at(L, x + Math.cos(t) * far, y + Math.sin(t) * far); }
  oL /= 16;
  const dev = (X, Y) => Math.max(0, oL - at(L, X, Y));
  const d0 = dev(x, y); if (d0 <= 0.004) return r * 1.3;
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
  let bx = x, by = y, bv = -1, br = SCALES[2] * fwPx;
  const R = Math.round(SCALES[3] * fwPx);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const X = Math.round(x + dx), Y = Math.round(y + dy); if (X < 0 || Y < 0 || X >= mw || Y >= mh) continue;
    const v = score[Y * mw + X] - Math.hypot(dx, dy) / R * 0.5;
    if (v > bv) { bv = v; bx = X; by = Y; br = rad[Y * mw + X] || br; }
  }
  if (bv < 0.5) { bx = x; by = y; }
  const r = Math.max(spotRadius(face.det, mw, mh, bx, by, Math.max(br, SCALES[1] * fwPx)), SCALES[2] * fwPx);
  return { id: 'm' + (++spotId), manual: true, x: rect.x + bx / mw * rect.w, y: rect.y + by / mh * rect.h, r: r / mw * rect.w };
}

/** Chỉ để kiểm thử: các bước dựng bản đồ mụn. */
export const _internals = { spotScore, darkStructures, peaksOf, splat, pushPull, oklab };
