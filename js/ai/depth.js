// Mô-đun AI độ sâu (Depth Anything V2 Small, ONNX Runtime Web – WASM). Chỉ chạy khi đã tải mô-đun AI.
// Đầu ra: độ sâu nghịch (0 xa .. 1 gần), Float32Array w×h (cùng kích thước yêu cầu).

const BASE = new URL('../../ai/', import.meta.url).href;
const MODEL = BASE + 'depth_anything_v2_small_w8.onnx';
const N = 518;   // mô hình xuất với đầu vào cố định 518×518
let session = null, ort = null;

async function load() {
  if (session) return session;
  ort = await import(BASE + 'ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = BASE + 'ort/';
  // đa luồng chỉ có khi trang được cách ly (service worker thêm COOP/COEP); không thì 1 luồng
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const buf = await (await fetch(MODEL)).arrayBuffer();
  session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return session;
}

/** Đoán độ sâu cho ảnh (ImageBitmap/canvas), trả về { data: Float32Array (0..1), w, h }. */
export async function depth(source, w, h) {
  const s = await load();
  const cv = new OffscreenCanvas(N, N), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const x = new Float32Array(3 * N * N);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) x[c * N * N + i] = (px[4 * i + c] / 255 - mean[c]) / std[c];
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, N, N]) });
  const d = out[s.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < d.length; i++) { if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; }
  const sc = 1 / Math.max(hi - lo, 1e-6);
  // nội suy song tuyến về w×h
  const r = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(N - 1, Math.max(0, (y + 0.5) * N / h - 0.5)), y0 = Math.floor(fy), y1 = Math.min(N - 1, y0 + 1), ty = fy - y0;
    for (let xx = 0; xx < w; xx++) {
      const fx = Math.min(N - 1, Math.max(0, (xx + 0.5) * N / w - 0.5)), x0 = Math.floor(fx), x1 = Math.min(N - 1, x0 + 1), tx = fx - x0;
      const v = (d[y0 * N + x0] * (1 - tx) + d[y0 * N + x1] * tx) * (1 - ty) + (d[y1 * N + x0] * (1 - tx) + d[y1 * N + x1] * tx) * ty;
      r[y * w + xx] = (v - lo) * sc;
    }
  }
  return { data: r, w, h };
}
