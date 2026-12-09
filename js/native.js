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

async function toFiles(list) {
  const out = [];
  for (const f of list || []) {
    try {
      const blob = await (await fetch(f.url)).blob();
      out.push(new File([blob], f.name, { type: f.mime || blob.type }));
    } catch { /* bỏ qua file hỏng */ }
  }
  return out;
}

/**
 * Bắt đầu nghe hệ thống: ảnh được chia sẻ sang (lúc mở app và khi app đang chạy) và nút Back.
 * onBack trả về true nếu đã tự xử lý (ví dụ đóng camera); không thì app thu xuống nền, giữ nguyên ảnh đang chỉnh.
 */
export async function initNative({ openFiles, onBack }) {
  if (!isNative) return;
  document.documentElement.classList.add('native');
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
