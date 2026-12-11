// Mô-đun AI tách người (MediaPipe Selfie Multiclass) – chỉ tải khi người dùng bấm nút.
// Đầu ra: mặt nạ RGBA 8-bit cùng kích thước ảnh đầu vào:
//   R = chủ thể (người, mọi lớp trừ nền) · G = da (mặt + người) · B = quần áo · A = tóc
// Viền được làm mượt theo ảnh (guided filter) để không bị viền "cắt dán".

import { fetchAi, nativeAi, rgbOf } from '../native.js';
const CACHE = 'stl-ai-v1';
const BASE = new URL('../../ai/', import.meta.url).href;
export const AI_FILES = [
  'mediapipe/vision_bundle.mjs',
  'mediapipe/wasm/vision_wasm_internal.js', 'mediapipe/wasm/vision_wasm_internal.wasm',
  'selfie_multiclass.tflite',
  // độ sâu (đèn flash ảo)
  'ort/ort.wasm.min.mjs', 'ort/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.wasm',
  'depth_anything_v2_small_w8.onnx',
  // tách vật theo điểm chạm (xoá phông: lấy nét trọn vật – js/ai/touch.js)
  'magic_touch.tflite',
];
const SIZE_MB = 68;
// bản Android: tách người + độ sâu chạy bằng GPU của máy (LiteRT), chỉ cần 2 file mô hình
const NATIVE = ['seg', 'depth'];

let segmenter = null;

/** Đã tải mô-đun chưa (tất cả file có trong cache). */
export async function isInstalled() {
  if (nativeAi.on && !inWorkerCtx()) { await nativeAi.status(); return NATIVE.every((m) => nativeAi.has(m)); }
  try {
    const c = await caches.open(CACHE);
    // mô hình tách vật là phần thêm sau: máy đã cài từ bản cũ vẫn tính là có mô-đun AI (nút tải riêng trong Xoá phông)
    for (const f of AI_FILES) if (f !== 'magic_touch.tflite' && !(await c.match(BASE + f))) return false;
    return true;
  } catch { return false; }
}

/** Tải mô-đun về cache, báo tiến độ 0..1. */
export async function install(onProgress = () => {}) {
  if (nativeAi.on) {
    await nativeAi.download(NATIVE, (f) => onProgress(f * 0.8));
    // tách vật theo điểm chạm chạy bằng bản web (mediapipe/) – tải kèm
    try { const T = await import('./touch.js'); await T.install((f) => onProgress(0.8 + f * 0.2)); } catch (e) { console.warn('tách vật:', e); }
    // bản Android không còn cần mô hình bản web (đã tải ở bản cũ) – xoá cho nhẹ máy
    try { const c = await caches.open(CACHE); for (const f of ['selfie_multiclass.tflite', 'depth_anything_v2_small_w8.onnx']) await c.delete(BASE + f); } catch { /* bỏ qua */ }
    return;
  }
  const c = await caches.open(CACHE);
  let done = 0;
  for (const f of AI_FILES) {
    const url = BASE + f;
    if (!(await c.match(url))) {
      const res = await fetchAi(BASE, f);
      if (!res.ok) throw new Error('Không tải được ' + f);
      await c.put(url, res);
    }
    onProgress(++done / AI_FILES.length);
  }
}

export async function uninstall() { segmenter?.close?.(); segmenter = null; await nativeAi.remove(); await caches.delete(CACHE); }
/** Dung lượng cần tải (MB): bản Android chỉ tải mô hình chạy bằng GPU */
export const sizeMB = nativeAi.on ? 82 : SIZE_MB;
const inWorkerCtx = () => typeof document === 'undefined';

async function load() {
  if (segmenter) return segmenter;
  const { FilesetResolver, ImageSegmenter } = await import(BASE + 'mediapipe/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(BASE + 'mediapipe/wasm');
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: BASE + 'selfie_multiclass.tflite', delegate },
    runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
  });
  // trong luồng nền dùng CPU: GPU dùng chung với khung xem, chạy AI trên GPU làm giao diện giật
  const inWorker = typeof document === 'undefined';
  try { segmenter = await ImageSegmenter.createFromOptions(fileset, opts(inWorker ? 'CPU' : 'GPU')); }
  catch { segmenter = await ImageSegmenter.createFromOptions(fileset, opts('CPU')); }
  return segmenter;
}

/**
 * Tách người trên một ảnh (ImageBitmap/canvas). Trả về { data: Uint8ClampedArray RGBA, w, h } hoặc null nếu không có người.
 * @param {number} maxSide kích thước xử lý (cạnh dài)
 */
export async function segment(source, maxSide = 768) {
  const s = Math.min(1, maxSide / Math.max(source.width, source.height));
  const w = Math.max(1, Math.round(source.width * s)), h = Math.max(1, Math.round(source.height * s));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  let conf = null;
  if (nativeAi.has('seg')) {
    try { conf = await segNative(cv, w, h); }
    catch (e) { console.warn('AI Android lỗi, dùng bản web:', e); }
  }
  let res = null;
  if (!conf) { res = (await load()).segment(cv); conf = res.confidenceMasks.map((m) => m.getAsFloat32Array()); }
  const n = w * h;
  // xác suất mỗi lớp
  const bg = conf[0], hair = conf[1], bskin = conf[2], fskin = conf[3], cloth = conf[4], acc = conf[5];
  const person = new Float32Array(n), skin = new Float32Array(n), clo = new Float32Array(n), hr = new Float32Array(n);
  let area = 0;
  for (let i = 0; i < n; i++) {
    person[i] = 1 - bg[i]; skin[i] = bskin[i] + fskin[i]; clo[i] = cloth[i] + acc[i] * 0.5; hr[i] = hair[i];
    area += person[i];
  }
  res?.close?.();
  if (area / n < 0.01) return null;
  // làm mượt viền theo ảnh (guided filter trên độ sáng), bán kính ~1% cạnh dài
  const I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (0.2126 * img.data[4 * i] + 0.7152 * img.data[4 * i + 1] + 0.0722 * img.data[4 * i + 2]) / 255;
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.008));
  const out = new Uint8ClampedArray(n * 4);
  [person, skin, clo, hr].forEach((p, ch) => {
    const q = guided(I, p, w, h, r, 2e-3);
    const pb = boxFilter(p, w, h, r);
    for (let i = 0; i < n; i++) {
      // chỉ dùng bản làm mượt ở dải sát viền; lõi bên trong/bên ngoài giữ mặt nạ AI (tránh thủng lỗ)
      const e = Math.min(1, Math.max(0, 1 - Math.abs(2 * pb[i] - 1) * 1.2));
      const qi = Math.min(1, Math.max(0, q[i]));
      out[4 * i + ch] = Math.round((p[i] * (1 - e) + qi * e) * 255);
    }
  });
  return { data: out, w, h };
}

/**
 * Chạy mô hình bằng GPU của máy (bản Android): ảnh thu về 256×256 (kéo giãn như MediaPipe), đầu vào [-1,1],
 * đầu ra logit 256×256×6 → softmax → phóng song tuyến về w×h. Sai khác so với MediaPipe web ~0,3% trung bình.
 */
async function segNative(cv, w, h) {
  const N = 256, c = new OffscreenCanvas(N, N), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(cv, 0, 0, N, N);
  const o = new Float32Array(await nativeAi.run('seg', rgbOf(x.getImageData(0, 0, N, N).data)));
  const K = 6, P = N * N, prob = Array.from({ length: K }, () => new Float32Array(P));
  for (let i = 0; i < P; i++) {
    let m = -Infinity;
    for (let k = 0; k < K; k++) m = Math.max(m, o[i * K + k]);
    let sum = 0;
    for (let k = 0; k < K; k++) { const e = Math.exp(o[i * K + k] - m); prob[k][i] = e; sum += e; }
    for (let k = 0; k < K; k++) prob[k][i] /= sum;
  }
  return prob.map((p) => resizeBilinear(p, N, N, w, h));
}

/** Phóng song tuyến (lấy mẫu giữa điểm ảnh) một kênh float sw×sh → dw×dh */
export function resizeBilinear(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh);
  const xs0 = new Int32Array(dw), xs1 = new Int32Array(dw), xt = new Float32Array(dw);
  for (let x = 0; x < dw; x++) {
    const f = Math.min(sw - 1, Math.max(0, (x + 0.5) * sw / dw - 0.5)), x0 = Math.floor(f);
    xs0[x] = x0; xs1[x] = Math.min(sw - 1, x0 + 1); xt[x] = f - x0;
  }
  for (let y = 0; y < dh; y++) {
    const f = Math.min(sh - 1, Math.max(0, (y + 0.5) * sh / dh - 0.5)), y0 = Math.floor(f), y1 = Math.min(sh - 1, y0 + 1), ty = f - y0;
    const r0 = y0 * sw, r1 = y1 * sw, o = y * dw;
    for (let x = 0; x < dw; x++) {
      const a = src[r0 + xs0[x]] + (src[r0 + xs1[x]] - src[r0 + xs0[x]]) * xt[x];
      const b = src[r1 + xs0[x]] + (src[r1 + xs1[x]] - src[r1 + xs0[x]]) * xt[x];
      out[o + x] = a + (b - a) * ty;
    }
  }
  return out;
}

// ---- guided filter (He et al.) với bộ lọc hộp bằng tổng tích luỹ ----
export function boxFilter(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {           // ngang
    let s = 0; const o = y * w;
    for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s;
      s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {           // dọc
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = s / ((2 * r + 1) * (2 * r + 1));
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}

function guided(I, p, w, h, r, eps) {
  const n = w * h, Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = boxFilter(I, w, h, r), mp = boxFilter(p, w, h, r), mIp = boxFilter(Ip, w, h, r), mII = boxFilter(II, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const cov = mIp[i] - mI[i] * mp[i], v = mII[i] - mI[i] * mI[i];
    a[i] = cov / (v + eps); b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxFilter(a, w, h, r), mb = boxFilter(b, w, h, r), q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

/**
 * Từ mặt nạ (chủ thể, da, áo, tóc) -> trọng số vùng cho shader: R da · G quần áo · B tóc · A chặn-viền (nền = 1-R-G-B).
 * Giống tools/region_sim.py: làm mềm ranh giới trong người (~1%), chặn quầng tại viền chủ thể (1.2%) và viền tóc (0.6%).
 */
export function regionWeights({ data, w, h }) {
  const n = w * h, H = Math.max(w, h);
  const ch = (k) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = data[4 * i + k] / 255; return a; };
  const p = ch(0), hrRaw = ch(3);
  // dải chuyển người/nền hẹp lại (tránh quầng sáng quanh viền)
  for (let i = 0; i < n; i++) { const t = Math.min(1, Math.max(0, (p[i] - 0.25) / 0.5)); p[i] = t * t * (3 - 2 * t); }
  const r1 = Math.max(1, Math.round(0.01 * H * 0.9));   // hộp ~ gauss σ=1%
  const sk = boxFilter(boxFilter(ch(1), w, h, r1), w, h, r1);
  const cl = boxFilter(boxFilter(ch(2), w, h, r1), w, h, r1);
  const hr = boxFilter(boxFilter(hrRaw, w, h, r1), w, h, r1);
  const guard = (a, frac) => {
    const r = Math.max(1, Math.round(frac * H * 0.9));
    const b = boxFilter(boxFilter(a, w, h, r), w, h, r), g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = 1 - Math.min(1, Math.abs(a[i] - b[i]) / 0.12);
    return g;
  };
  const g1 = guard(p, 0.012), g2 = guard(hrRaw, 0.006);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const s = Math.max(sk[i] + cl[i] + hr[i], 1e-4);
    let wd = p[i] * sk[i] / s, wa = p[i] * cl[i] / s, wt = p[i] * hr[i] / s;
    const tot = wd + wa + wt + (1 - p[i]);
    wd /= tot; wa /= tot; wt /= tot;
    out[4 * i] = wd * 255; out[4 * i + 1] = wa * 255; out[4 * i + 2] = wt * 255; out[4 * i + 3] = g1[i] * g2[i] * 255;
  }
  return { data: out, w, h };
}
