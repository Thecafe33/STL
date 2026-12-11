// Tách vật theo điểm chạm (MediaPipe Interactive Segmenter – "magic touch"): chạm vào con chó, cái cốc, chiếc xe…
// -> mặt nạ trọn vật đó, không cần biết là vật gì. Dùng cho xoá phông "ống kính": cả vật về cùng một độ sâu
// nên lấy nét là nét trọn vật (vật nằm dài theo chiều sâu như con chó nằm sàn không bị mờ nửa sau).
// Chỉ tải khi người dùng bấm; dùng chung thư viện mediapipe/ với mô-đun AI và khuôn mặt.
import { fetchAi } from '../native.js';

const CACHE = 'stl-ai-v1';
const BASE = new URL('../../ai/', import.meta.url).href;
export const TOUCH_FILES = ['mediapipe/vision_bundle.mjs', 'mediapipe/wasm/vision_wasm_internal.js', 'mediapipe/wasm/vision_wasm_internal.wasm', 'magic_touch.tflite'];

export async function isInstalled() {
  try { const c = await caches.open(CACHE); for (const f of TOUCH_FILES) if (!(await c.match(BASE + f))) return false; return true; }
  catch { return false; }
}
/** Dung lượng còn phải tải (MB): mô hình ~6MB, thêm thư viện nếu máy chưa có. */
export async function sizeMB() {
  let mb = 0;
  try {
    const c = await caches.open(CACHE);
    for (const f of TOUCH_FILES) if (!(await c.match(BASE + f))) mb += f.endsWith('.tflite') ? 6.2 : f.endsWith('.wasm') ? 9.5 : 0.2;
  } catch { mb = 16; }
  return Math.max(1, Math.round(mb));
}
export async function install(onProgress = () => {}) {
  const c = await caches.open(CACHE); let i = 0;
  for (const f of TOUCH_FILES) {
    if (!(await c.match(BASE + f))) {
      const res = await fetchAi(BASE, f);
      if (!res.ok) throw new Error('Không tải được ' + f);
      await c.put(BASE + f, res);
    }
    onProgress(++i / TOUCH_FILES.length);
  }
}

let seg = null;
async function load() {
  if (seg) return seg;
  const { FilesetResolver, InteractiveSegmenter } = await import(BASE + 'mediapipe/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(BASE + 'mediapipe/wasm');
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: BASE + 'magic_touch.tflite', delegate }, outputConfidenceMasks: true, outputCategoryMask: false });
  // trong luồng nền dùng CPU (GPU để dành cho khung xem)
  const inWorker = typeof document === 'undefined';
  try { seg = await InteractiveSegmenter.createFromOptions(fileset, opts(inWorker ? 'CPU' : 'GPU')); }
  catch { seg = await InteractiveSegmenter.createFromOptions(fileset, opts('CPU')); }
  return seg;
}

/**
 * Mặt nạ của vật tại điểm (nx, ny) – toạ độ 0..1 của ảnh. Trả về { data: Float32Array 0..1, w, h } hoặc null.
 * Ảnh lớn được thu về ≤ 1024px trước (mô hình chạy ở 512px).
 */
export async function objectMask(source, nx, ny) {
  const s = await load();
  const k = Math.min(1, 1024 / Math.max(source.width, source.height));
  let img = source;
  if (k < 1) {
    img = new OffscreenCanvas(Math.round(source.width * k), Math.round(source.height * k));
    img.getContext('2d').drawImage(source, 0, 0, img.width, img.height);
  }
  let out = null;
  s.segment(img, { keypoint: { x: Math.min(1, Math.max(0, nx)), y: Math.min(1, Math.max(0, ny)) } }, (r) => {
    const m = r.confidenceMasks?.[0];
    if (m) out = { data: Float32Array.from(m.getAsFloat32Array()), w: m.width, h: m.height };
  });
  return out;
}
