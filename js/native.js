// Cầu nối với bản Android (Capacitor). Chạy trên web thì mọi hàm ở đây tự bỏ qua.
const cap = globalThis.Capacitor;
export const isNative = !!cap?.isNativePlatform?.();
/** Nơi ảnh được lưu – để hiện trong thông báo. */
export const SAVE_PLACE = isNative ? 'Thư viện (STL)' : 'Download';

const call = (method, opts = {}) => cap.nativePromise('StlNative', method, opts);

function b64(blob) {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}

// Lưu tuần tự để ảnh lưu liên tiếp (ảnh hàng loạt, chụp nhanh) không chen nhau.
let queue = Promise.resolve();
/** Lưu blob vào Thư viện ảnh/video của máy, ghi từng khúc 3MB (video lớn không làm nghẽn cầu nối). */
export function saveToGallery(blob, name) {
  const job = queue.then(async () => {
    const mime = blob.type || (/\.mp4$/i.test(name) ? 'video/mp4' : 'image/jpeg');
    const { id } = await call('saveBegin', { name, mime });
    try {
      const STEP = 3 * 1024 * 1024;
      for (let i = 0; i < blob.size; i += STEP) await call('saveChunk', { id, data: await b64(blob.slice(i, i + STEP)) });
    } catch (e) { await call('saveEnd', { id, cancel: true }).catch(() => {}); throw e; }
    await call('saveEnd', { id });
  });
  queue = job.catch(() => {});
  return job;
}

// File (tên + cỡ) → đường dẫn bản chép trong bộ nhớ tạm của app: để Android tự đọc file lớn (video) mà không qua cầu nối
const nativePaths = new Map();
const fileKey = (f) => `${f.name}|${f.size}`;
/** Đường dẫn trên máy của file đã mở (bản Android), hoặc null. */
export function nativePathOf(file) { return (file && nativePaths.get(fileKey(file))) || null; }
async function toFiles(list) {
  const out = [];
  for (const f of list || []) {
    try {
      const blob = await (await fetch(f.url)).blob();
      const file = new File([blob], f.name, { type: f.mime || blob.type });
      const i = f.url.indexOf('/_capacitor_file_');
      if (i >= 0) nativePaths.set(fileKey(file), decodeURIComponent(f.url.slice(i + '/_capacitor_file_'.length)));
      out.push(file);
    } catch { /* bỏ qua file hỏng */ }
  }
  return out;
}

/**
 * Bản Android: ô chọn file (<input type=file>) mở trình chọn ảnh của hệ thống thay cho trình chọn file của WebView –
 * không cần quyền đọc bộ nhớ, chọn nhiều ảnh dễ hơn. File chọn được gán vào ô rồi phát sự kiện change như bình thường.
 */
function usePhotoPicker() {
  document.addEventListener('click', async (e) => {
    const inp = e.target;
    if (!(inp instanceof HTMLInputElement) || inp.type !== 'file') return;
    e.preventDefault();
    try {
      const { files } = await call('pick', { video: /video/.test(inp.accept), multiple: inp.multiple });
      const list = await toFiles(files);
      if (!list.length) return;
      const dt = new DataTransfer();
      list.forEach((f) => dt.items.add(f));
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (err) { console.warn('trình chọn ảnh', err); }
  }, true);
}

/** Có chia sẻ được sang app khác không (bản Android: bảng chia sẻ của hệ thống). */
export const canShare = isNative;
/** Ghi các file vào bộ nhớ tạm của app rồi mở bảng chia sẻ của Android. list: [{blob, name}] hoặc [{path, mime}] (file Android đã có sẵn) */
export async function shareFiles(list) {
  if (!isNative || !list.length) return;
  const paths = [];
  for (const { blob, name, path } of list) {
    if (path) { paths.push(path); continue; }
    const mime = blob.type || 'image/jpeg';
    const { id } = await call('saveBegin', { name, mime, share: true });
    const STEP = 3 * 1024 * 1024;
    for (let i = 0; i < blob.size; i += STEP) await call('saveChunk', { id, data: await b64(blob.slice(i, i + STEP)) });
    paths.push((await call('saveEnd', { id })).path);
  }
  const mimeOf = (x) => x.mime || x.blob?.type || 'image/jpeg';
  const types = new Set(list.map((x) => mimeOf(x).split('/')[0]));
  await call('share', { paths, mime: types.size > 1 ? '*/*' : mimeOf(list[0]) });
}

/**
 * Bắt đầu nghe hệ thống: ảnh được chia sẻ sang (lúc mở app và khi app đang chạy) và nút Back.
 * onBack trả về true nếu đã tự xử lý (ví dụ đóng camera); không thì app thu xuống nền, giữ nguyên ảnh đang chỉnh.
 */
export async function initNative({ openFiles, onBack }) {
  if (!isNative) return;
  document.documentElement.classList.add('native');
  usePhotoPicker();
  cap.addListener('StlNative', 'shared', async (d) => { const f = await toFiles(d?.files); if (f.length) openFiles(f); });
  cap.addListener('StlNative', 'back', () => { if (!onBack()) call('minimize').catch(() => {}); });
  try {
    const { files } = await call('takeShared');
    const f = await toFiles(files);
    if (f.length) openFiles(f);
  } catch { /* bỏ qua */ }
}

/** Mô-đun AI không đóng gói trong APK (nặng ~80MB): bản Android tải từ trang web của STL khi người dùng bấm cài. */
const AI_REMOTE = 'https://thecafe33.github.io/STL/ai/';
export function fetchAi(base, f) {
  return fetch(isNative ? AI_REMOTE + f : base + f, { cache: 'no-store' });
}

// ---------- camera thuần Android (StlCamera) ----------
// Khung xem do Android vẽ phía sau trang (trang trong suốt chỗ khung ảnh); phần web chỉ gửi vị trí khung, LUT màu và lệnh.
const cam = (method, opts = {}) => cap.nativePromise('StlCamera', method, opts);
const b64ToBlob = (b64, type) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], { type }); };
function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
// Màu của khung xem: bảng màu và thông số đi chung MỘT hàng để tới đúng thứ tự; bản đang chờ được gộp (thông số mới nhất, không bỏ mất bảng màu).
const sendState = (() => {
  let busy = false, next;
  return async (o) => {
    next = { ...next, ...o };
    if (busy) return;
    busy = true;
    try {
      while (next) {
        const { lut, ...x } = next; next = undefined;
        await (lut === undefined ? cam('params', x) : cam('setLook', lut ? { ...x, data: bytesToB64(lut.rgb), n: lut.n } : x)).catch(() => {});
      }
    } finally { busy = false; }
  };
})();
export const nativeCam = isNative ? {
  start: (facing, hdr = false) => cam('start', { facing, hdr }),
  stop: () => cam('stop').catch(() => {}),
  setRect: (r) => cam('setRect', { x: r.left, y: r.top, w: r.width, h: r.height }).catch(() => {}),
  /**
   * Thông số chỉnh (thang -100..100 như bản web) + k (cường độ 0..1) + guard (0..1) + rev (số bản), look (tên bộ màu cho tên file), apply (có chỉnh màu).
   * Đổi bộ màu thì kèm lut: { rgb Uint8Array ảnh n*n × n, n }, hoặc null = không bộ màu – hai thứ đổi trong cùng một khung hình.
   */
  state: (o) => sendState(o),
  /** Đo sáng do Android tính: cb(trung vị độ sáng 0..1) mỗi ~0,4 giây. */
  onMeter(cb) { const h = cap.addListener('StlCamera', 'meter', (d) => cb(d?.med, d?.hi, d?.clip, d?.p99)); return () => h.remove(); },
  /** Máy đã nhận xong ảnh chụp số id (cảm biến chụp xong – từ lúc này rời máy không làm nhoè ảnh). */
  onShutter(cb) { const h = cap.addListener('StlCamera', 'shutter', (d) => cb(d?.id)); return () => h.remove(); },
  /** Ảnh nhỏ của khung đang thấy, có ngay lúc bấm chụp (trước khi ảnh đủ cỡ xử lý xong): cb(dataURL). */
  onThumb(cb) { const h = cap.addListener('StlCamera', 'thumb', (d) => cb(d?.thumb)); return () => h.remove(); },
  /** Rung phản hồi của hệ thống: 'tick' nấc nhẹ · 'lock' giữ lâu. (Lúc chụp Android tự rung.) */
  haptic: (k = 'tick') => { cam('haptic', { k }).catch(() => {}); },
  zoom: (v) => cam('zoom', { v }).catch(() => ({})),
  ev: (v) => cam('ev', { v }).catch(() => {}),
  torch: (on) => cam('torch', { on }).catch(() => {}),
  /** → { focused, fixed (ống không lấy nét được), ae (đã khoá phơi sáng), cancelled } khi máy làm xong; lỗi → null */
  focus: (x, y, lock) => cam('focus', { x, y, lock }).catch(() => null),
  /** Chụp ảnh đủ độ phân giải → Blob JPEG */
  async capture() { const { url } = await cam('capture'); return (await fetch(url)).blob(); },
  /**
   * Chụp + áp màu + lưu Thư viện hoàn toàn phía Android (nhanh, không chuyển ảnh lớn qua cầu nối).
   * o: { id, aspect, mirror, name (chưa có tên màu và đuôi) } → { rev (bản thông số đã áp), colored (false: không áp được màu, đã lưu ảnh gốc), name, orig(): Promise<Blob> (bản gốc đã cắt khung – đọc sau, ảnh lúc này đã lưu xong), out: Blob|null (Android ≤9: web tự lưu), saved, thumb, ms }
   */
  async shoot(o) {
    const r = await cam('shoot', o), get = async (u) => (await fetch(u)).blob();
    return { orig: () => get(r.orig), out: r.out ? await get(r.out) : null, saved: !!r.saved, thumb: r.thumb, ext: !!r.ext, rev: r.rev, colored: r.colored !== false, ms: r.ms || null };
  },
  /** Khung hình nhỏ mới nhất (đã xoay đứng) → ImageBitmap | null */
  async snap(max = 384) {
    const r = await cam('snap', { max }).catch(() => null);
    return r?.data ? createImageBitmap(b64ToBlob(r.data, 'image/jpeg')) : null;
  },
  lenses: () => cam('lenses').then((r) => r.lenses || []),
} : null;

// ---------- xuất video bằng Android (StlVideo, Media3) ----------
export const nativeVideo = isNative ? {
  /**
   * o: { path, w, h, view, adjust, lut (rgb Uint8Array | null), n, intensity, name }, onProgress(0..1)
   * → { saved, path (file trong bộ nhớ tạm, dùng để chia sẻ), size, out?: Blob (Android ≤9: web tự lưu) } | { cancelled: true }
   */
  async export(o, onProgress) {
    const h = cap.addListener('StlVideo', 'progress', (d) => onProgress?.(d?.p || 0));
    try {
      const { lut, ...rest } = o;
      const r = await cap.nativePromise('StlVideo', 'export', { ...rest, lut: lut ? bytesToB64(lut) : null });
      if (r?.out) r.out = await (await fetch(r.out)).blob();
      return r;
    } finally { (await h)?.remove?.(); }
  },
  cancel: () => cap.nativePromise('StlVideo', 'cancel', {}).catch(() => {}),
} : null;

// ---------- AI chạy bằng GPU của máy (StlAi, LiteRT) ----------
// Android chỉ làm phần nặng nhất (chạy mô hình); chuẩn bị ảnh và xử lý kết quả vẫn ở web nên kết quả giống bản web.
// Luồng nền (worker) không gọi thẳng được Android: nó nhờ luồng chính qua tin nhắn { aiRpc } (xem serve()).
const inWorker = typeof document === 'undefined';
const aiPlugin = isNative && (cap?.isPluginAvailable?.('StlAi') ?? false);
let aiState = null;            // { seg, depth, up, gpu } – file mô hình đã có trên máy chưa
const rpcWait = new Map(); let rpcN = 0;
if (inWorker) {
  self.addEventListener('message', (e) => {
    const d = e.data;
    if (d?.aiRpcReply == null) return;
    const w = rpcWait.get(d.aiRpcReply); rpcWait.delete(d.aiRpcReply);
    if (d.error) w?.reject(new Error(d.error)); else w?.resolve(d.buf);
  });
}
const aiCall = (m, o = {}) => cap.nativePromise('StlAi', m, o);
const b64ToBuf = async (b64) => (await fetch('data:application/octet-stream;base64,' + b64)).arrayBuffer();
/** Cỡ file tải về (MB) của từng mô hình bản Android */
const AI_MB = { seg: 16, depth: 50, up: 2.5 };

export const nativeAi = {
  /** Có chạy được AI bằng Android không (APK mới, hoặc worker được luồng chính cho phép) */
  get on() { return aiPlugin || (inWorker && !!aiState); },
  /** Mô hình đã tải về máy chưa (gọi status() trước ở luồng chính) */
  has(model) { return !!aiState?.[model]; },
  async status() {
    if (!aiPlugin) return null;
    try { aiState = await aiCall('status'); } catch { aiState = null; }
    return aiState;
  },
  mb: (models) => Math.ceil(models.reduce((s, m) => s + (aiState?.[m] ? 0 : AI_MB[m]), 0)),
  /** Tải các mô hình còn thiếu, báo tiến độ chung 0..1 */
  async download(models, onProgress = () => {}) {
    const need = models.filter((m) => !aiState?.[m]);
    const tot = need.reduce((s, m) => s + AI_MB[m], 0) || 1;
    let done = 0;
    for (const m of need) {
      const h = cap.addListener('StlAi', 'progress', (d) => { if (d?.model === m) onProgress((done + d.p * AI_MB[m]) / tot); });
      try { await aiCall('download', { model: m }); } finally { (await h)?.remove?.(); }
      done += AI_MB[m]; onProgress(done / tot);
    }
    await this.status();
  },
  async remove(model) { if (aiPlugin) { await aiCall('remove', model ? { model } : {}).catch(() => {}); await this.status(); } },
  /** Chạy mô hình: rgb = Uint8Array n×n×3 → ArrayBuffer đầu ra (float32 / RGB 8-bit tuỳ mô hình) */
  async run(model, rgb) {
    if (inWorker) {
      const id = ++rpcN;
      return new Promise((resolve, reject) => {
        rpcWait.set(id, { resolve, reject });
        self.postMessage({ aiRpc: id, model, rgb }, [rgb.buffer]);
      });
    }
    const r = await aiCall('run', { model, data: bytesToB64(rgb) });
    nativeAi.last = { model, backend: r.backend, ms: r.ms };
    return b64ToBuf(r.data);
  },
  /** Luồng chính: cho worker dùng AI Android (trả lời tin nhắn aiRpc) */
  serve(worker) {
    if (!aiPlugin) return;
    worker.addEventListener('message', async (e) => {
      const d = e.data; if (d?.aiRpc == null) return;
      try { const buf = await nativeAi.run(d.model, d.rgb); worker.postMessage({ aiRpcReply: d.aiRpc, buf }, [buf]); }
      catch (err) { worker.postMessage({ aiRpcReply: d.aiRpc, error: String(err?.message || err) }); }
    });
  },
  /** Gửi kèm mỗi việc giao cho worker để worker biết mô hình nào có trên máy (worker gọi setState) */
  get state() { return aiPlugin ? aiState : null; },
  setState(s) { if (inWorker) aiState = s || null; },
};

/** Ảnh RGBA (ImageData.data) → RGB 8-bit liền nhau cho mô hình */
export function rgbOf(rgba) {
  const n = rgba.length >> 2, out = new Uint8Array(n * 3);
  for (let i = 0, j = 0; i < n * 4; i += 4, j += 3) { out[j] = rgba[i]; out[j + 1] = rgba[i + 1]; out[j + 2] = rgba[i + 2]; }
  return out;
}
