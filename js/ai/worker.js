// Luồng nền cho Gx7: tách chủ thể + đo độ sâu + dựng ánh sáng – không làm đứng giao diện.
// Worker "cổ điển" (không phải module) vì MediaPipe nạp wasm bằng importScripts; mã ES được nạp bằng import().
// Vào:  { id, bitmap: ImageBitmap, light: bool }
// Ra:   { id, stage: 'seg', weights }  ->  { id, stage: 'done', light } | { id, stage: 'none' } | { id, error }
let mods = null;
async function load() {
  if (!mods) {
    const u = (f) => new URL(f, self.location.href).href;
    const [AI, Depth, Light] = await Promise.all([import(u('./segment.js')), import(u('./depth.js')), import(u('./light.js'))]);
    mods = { AI, Depth, Light };
  }
  return mods;
}

let queue = Promise.resolve();
self.onmessage = (e) => { queue = queue.then(() => run(e.data)); };

async function run({ id, bitmap, light }) {
  try {
    const { AI, Depth, Light } = await load();
    const seg = await AI.segment(bitmap, 1024);
    if (!seg) { self.postMessage({ id, stage: 'none' }); return; }
    const weights = AI.regionWeights(seg);
    self.postMessage({ id, stage: 'seg', weights }, [weights.data.buffer]);
    if (light) {
      const d = await Depth.depth(bitmap, seg.w, seg.h);
      const lm = Light.lightMap(d, seg);
      self.postMessage({ id, stage: 'done', light: lm }, [lm.data.buffer]);
    } else self.postMessage({ id, stage: 'done', light: null });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  } finally { bitmap.close?.(); }
}
