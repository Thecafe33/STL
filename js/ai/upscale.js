// Phóng to AI ×4 – Real-ESRGAN SRVGGNetCompact (realesr-general-x4v3, BSD-3, xinntao/Real-ESRGAN),
// trộn 50/50 với bản khử nhiễu yếu (wdn) để giữ kết cấu da/vải (tools/upscale_onnx.py). Chạy offline bằng ONNX Runtime Web.
// Chỉ tải khi người dùng bấm; dùng chung cache với mô-đun AI.
import { fetchAi, nativeAi } from '../native.js';
const CACHE = 'stl-ai-v1';
const BASE = new URL('../../ai/', import.meta.url).href;
export const UP_FILES = ['ort/ort.wasm.min.mjs', 'ort/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.wasm', 'upscale_x4v3.onnx'];
export const MAX_IN = 2.2e6;   // điểm ảnh đầu vào tối đa (trên điện thoại ~1–3 phút)
let session = null, ort = null;

export async function isInstalled() {
  if (nativeAi.on) { await nativeAi.status(); return nativeAi.has('up'); }
  try { const c = await caches.open(CACHE); for (const f of UP_FILES) if (!(await c.match(BASE + f))) return false; return true; }
  catch { return false; }
}
export async function sizeMB() {
  if (nativeAi.on) return nativeAi.mb(['up']);
  const c = await caches.open(CACHE); let mb = 0;
  for (const f of UP_FILES) if (!(await c.match(BASE + f))) mb += f.endsWith('.onnx') ? 4.9 : f.endsWith('.wasm') ? 11 : 0.1;
  return Math.ceil(mb);
}
export async function install(onProgress = () => {}) {
  if (nativeAi.on) { await nativeAi.download(['up'], onProgress); return; }
  const c = await caches.open(CACHE); let i = 0;
  for (const f of UP_FILES) {
    if (!(await c.match(BASE + f))) {
      const r = await fetchAi(BASE, f);
      if (!r.ok) throw new Error('Không tải được ' + f);
      await c.put(BASE + f, r);
    }
    onProgress(++i / UP_FILES.length);
  }
}
async function load() {
  if (session) return session;
  ort = await import(BASE + 'ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = BASE + 'ort/';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const buf = await (await fetch(BASE + 'upscale_x4v3.onnx')).arrayBuffer();
  session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return session;
}

/**
 * Phóng to ×4 một ImageData theo từng ô (để không tràn bộ nhớ), báo tiến độ 0..1.
 * @returns ImageData kích thước 4w × 4h
 */
export async function upscale4(img, onProgress = () => {}, signal = {}) {
  if (nativeAi.has('up')) return upNative(img, onProgress, signal);
  const s = await load();
  const { width: W, height: H, data } = img, S = 4, T = 160, P = 10;   // ô 160px, chồng mép 10px
  const out = new ImageData(W * S, H * S), od = out.data;
  const tiles = [];
  for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) tiles.push([x, y]);
  let k = 0;
  for (const [tx, ty] of tiles) {
    if (signal.cancel) throw new Error('Đã huỷ');
    const x0 = Math.max(0, tx - P), y0 = Math.max(0, ty - P), x1 = Math.min(W, tx + T + P), y1 = Math.min(H, ty + T + P);
    const w = x1 - x0, h = y1 - y0, n = w * h, inp = new Float32Array(3 * n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const si = ((y0 + y) * W + x0 + x) * 4, di = y * w + x;
      inp[di] = data[si] / 255; inp[n + di] = data[si + 1] / 255; inp[2 * n + di] = data[si + 2] / 255;
    }
    const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', inp, [1, 3, h, w]) });
    const o = r[s.outputNames[0]].data, ow = w * S, on = ow * h * S;
    // chỉ chép phần lõi của ô (bỏ mép chồng)
    const cx0 = (tx - x0) * S, cy0 = (ty - y0) * S, cw = Math.min(T, W - tx) * S, ch = Math.min(T, H - ty) * S;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const si = (cy0 + y) * ow + cx0 + x, di = ((ty * S + y) * W * S + tx * S + x) * 4;
      od[di] = o[si] * 255 + 0.5; od[di + 1] = o[on + si] * 255 + 0.5; od[di + 2] = o[2 * on + si] * 255 + 0.5; od[di + 3] = 255;
    }
    onProgress(++k / tiles.length);
    await new Promise((res) => setTimeout(res, 0));   // cho giao diện cập nhật thanh tiến độ
  }
  return out;
}

/**
 * Bản Android (GPU của máy): mô hình cỡ cố định 256×256 → 1024×1024 (RGB 8-bit). Mỗi ô lấy vùng 236px + 10px mép chồng;
 * ô sát mép ảnh dịch vào trong cho đủ 256px, ảnh nhỏ hơn 256px thì lấp bằng ảnh phản chiếu (lặp mép sinh sọc).
 */
async function upNative(img, onProgress, signal) {
  const { width: W, height: H, data } = img, S = 4, N = 256, P = 10, T = N - 2 * P, NS = N * S;
  const out = new ImageData(W * S, H * S), od = out.data;
  const tiles = [];
  for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) tiles.push([x, y]);
  const rgb = new Uint8Array(N * N * 3);
  let k = 0;
  for (const [tx, ty] of tiles) {
    if (signal.cancel) throw new Error('Đã huỷ');
    const x0 = Math.max(0, Math.min(tx - P, W - N)), y0 = Math.max(0, Math.min(ty - P, H - N));
    for (let y = 0; y < N; y++) {
      const sy = mirror(y0 + y, H) * W;
      for (let x = 0; x < N; x++) {
        const si = (sy + mirror(x0 + x, W)) * 4, di = (y * N + x) * 3;
        rgb[di] = data[si]; rgb[di + 1] = data[si + 1]; rgb[di + 2] = data[si + 2];
      }
    }
    const o = new Uint8Array(await nativeAi.run('up', rgb.slice()));
    const cx0 = (tx - x0) * S, cy0 = (ty - y0) * S, cw = Math.min(T, W - tx) * S, ch = Math.min(T, H - ty) * S;
    for (let y = 0; y < ch; y++) {
      let si = ((cy0 + y) * NS + cx0) * 3, di = ((ty * S + y) * W * S + tx * S) * 4;
      for (let x = 0; x < cw; x++, si += 3, di += 4) { od[di] = o[si]; od[di + 1] = o[si + 1]; od[di + 2] = o[si + 2]; od[di + 3] = 255; }
    }
    onProgress(++k / tiles.length);
  }
  return out;
}
// chỉ số phản chiếu qua mép (… 2 1 0 1 2 …), đủ cho ô vượt ảnh tới 255px
function mirror(i, n) {
  if (n === 1) return 0;
  const p = 2 * (n - 1); i %= p; if (i < 0) i += p;
  return i < n ? i : p - i;
}
