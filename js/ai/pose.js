// Mô-đun AI đọc dáng người (MediaPipe Pose Landmarker, bản "full") – chỉ tải khi người dùng bấm.
// Đầu ra: danh sách người, mỗi người 33 điểm khớp {x, y (0–1 theo ảnh), z (sâu tương đối, âm = gần máy), v (độ tin)}.
// Dùng chung bộ nhớ đệm với mô-đun tách người; tải riêng được (~10MB) nếu chưa có mô-đun kia.

import { fetchAi } from '../native.js';
const CACHE = 'stl-ai-v1';
const BASE = new URL('../../ai/', import.meta.url).href;
export const POSE_FILES = [
  'mediapipe/vision_bundle.mjs',
  'mediapipe/wasm/vision_wasm_internal.js', 'mediapipe/wasm/vision_wasm_internal.wasm',
  'pose_landmarker_full.task',
];
export const sizeMB = 10;

let lm = null;

export async function isInstalled() {
  try {
    const c = await caches.open(CACHE);
    for (const f of POSE_FILES) if (!(await c.match(BASE + f))) return false;
    return true;
  } catch { return false; }
}

export async function install(onProgress = () => {}) {
  const c = await caches.open(CACHE);
  let done = 0;
  for (const f of POSE_FILES) {
    const url = BASE + f;
    if (!(await c.match(url))) {
      const res = await fetchAi(BASE, f);
      if (!res.ok) throw new Error('Không tải được ' + f);
      await c.put(url, res);
    }
    onProgress(++done / POSE_FILES.length);
  }
}

async function load() {
  if (lm) return lm;
  const { FilesetResolver, PoseLandmarker } = await import(BASE + 'mediapipe/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(BASE + 'mediapipe/wasm');
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: BASE + 'pose_landmarker_full.task', delegate },
    runningMode: 'IMAGE', numPoses: 3, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4,
  });
  try { lm = await PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
  catch { lm = await PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
  return lm;
}

/**
 * Đọc dáng trên ảnh (ImageBitmap / canvas). Trả về mảng người (người to nhất trước), mỗi người là mảng 33 điểm.
 * @param {number} maxSide cạnh dài khi xử lý
 */
export async function detect(source, maxSide = 768) {
  const p = await load();
  const s = Math.min(1, maxSide / Math.max(source.width, source.height));
  const w = Math.max(1, Math.round(source.width * s)), h = Math.max(1, Math.round(source.height * s));
  const cv = new OffscreenCanvas(w, h);
  cv.getContext('2d').drawImage(source, 0, 0, w, h);
  const res = p.detect(cv);
  const people = (res.landmarks || []).map((pts, i) => pts.map((q, k) => ({
    x: q.x, y: q.y, z: q.z, v: q.visibility ?? 1,
    // toạ độ 3D thật (mét, gốc ở hông) – dùng để biết hướng xoay thân, mặt
    wx: res.worldLandmarks?.[i]?.[k]?.x, wy: res.worldLandmarks?.[i]?.[k]?.y, wz: res.worldLandmarks?.[i]?.[k]?.z,
  })));
  res.close?.();
  const area = (P) => { const xs = P.map((q) => q.x), ys = P.map((q) => q.y); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); };
  people.sort((a, b) => area(b) - area(a));
  return { people, w, h };
}
