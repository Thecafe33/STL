// Luồng nền cho Gx7: tách chủ thể + đo độ sâu + dựng ánh sáng – không làm đứng giao diện.
// Worker "cổ điển" (không phải module) vì MediaPipe nạp wasm bằng importScripts; mã ES được nạp bằng import().
// Vào:  { id, bitmap: ImageBitmap, light: bool, lens?: bool, aiState?: mô hình có sẵn trên Android }
// Ra:   { id, stage: 'seg', weights }  ->  { id, stage: 'done', light } | { id, stage: 'none' } | { id, error }
//       lens: { id, stage: 'lens', depth: {data, w, h, subj, center} } (xoá phông theo độ sâu – có hay không có người)
//       touch: { id, stage: 'touch', depth: {data, w, h, objT} | null } (lấy nét trọn vật được chạm – js/ai/touch.js)
//       studio: { id, stage: 'studio', geo: {g1, g2, w, h, box} | null, weights } (ánh sáng studio – js/ai/studio.js)
let mods = null;
async function load() {
  if (!mods) {
    const u = (f) => new URL(f, self.location.href).href;
    const [AI, Depth, Light, DM, N, St] = await Promise.all([import(u('./segment.js')), import(u('./depth.js')), import(u('./light.js')), import(u('./depthmap.js')), import(u('../native.js')), import(u('./studio.js'))]);
    mods = { AI, Depth, Light, DM, N, St };
  }
  return mods;
}

let queue = Promise.resolve();
self.onmessage = (e) => { if (e.data?.aiRpcReply == null) queue = queue.then(() => run(e.data)); };

async function run({ id, bitmap, light, lens, studio, touch, aiState }) {
  try {
    const { AI, Depth, Light, DM, N, St } = await load();
    N.nativeAi.setState(aiState);   // bản Android: mô hình nào chạy được bằng GPU của máy
    if (touch) {   // lấy nét trọn vật được chạm: { x, y, base: bản đồ độ sâu gốc }
      const T = await import(new URL('./touch.js', self.location.href).href);
      const m = await T.objectMask(bitmap, touch.x, touch.y);
      const depth = m ? DM.focusObject(touch.base, m, bitmap, touch.x, touch.y) : null;
      self.postMessage({ id, stage: 'touch', depth }, depth ? [depth.data.buffer] : []);
      return;
    }
    if (lens) {
      const seg = await AI.segment(bitmap, 1024);
      const s = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
      const w = seg ? seg.w : Math.max(1, Math.round(bitmap.width * s)), h = seg ? seg.h : Math.max(1, Math.round(bitmap.height * s));
      const d = await Depth.depthFit(bitmap, w, h, DM.detectFrame(bitmap));
      const depth = DM.refineDepth(d.data, bitmap, w, h, seg);
      self.postMessage({ id, stage: 'lens', depth }, [depth.data.buffer]);
      return;
    }
    if (studio) {
      const seg = await AI.segment(bitmap, 1024);
      const geo = seg ? St.geometry(await Depth.depth(bitmap, seg.w, seg.h), seg) : null;
      const weights = seg ? AI.regionWeights(seg) : null;
      self.postMessage({ id, stage: 'studio', geo, weights }, [geo?.g1.buffer, geo?.g2.buffer, weights?.data.buffer].filter(Boolean));
      return;
    }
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
