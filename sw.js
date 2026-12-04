// Service worker: lưu sẵn toàn bộ app để chạy offline.
const VERSION = 'stl-v0.22.21';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/gl.js', 'js/geom.js', 'js/image-io.js', 'js/ui/dial.js', 'js/ui/dots.js', 'js/ui/feedback.js', 'js/ai/segment.js', 'js/ai/depth.js', 'js/ai/light.js', 'js/ai/worker.js', 'js/ai/upscale.js', 'js/video.js', 'js/export-image.js', 'js/lib/pica.min.js', 'js/lib/jsquash-jpeg/encode.js', 'js/lib/jsquash-jpeg/meta.js', 'js/lib/jsquash-jpeg/utils.js', 'js/lib/jsquash-jpeg/codec/enc/mozjpeg_enc.js', 'js/lib/jsquash-jpeg/codec/enc/mozjpeg_enc.wasm', 'js/lib/mp4-muxer.mjs', 'js/lib/mp4box.all.min.js',
  'looks/looks.json', 'looks/S1.png', 'looks/S2.png', 'looks/S3.png', 'looks/S4.png', 'looks/S5.png', 'looks/S6.png', 'looks/S7.png', 'looks/S8.png', 'looks/P4-1.png', 'looks/Nik1.png', 'looks/GPX.png', 'looks/X1.png', 'looks/X2.png', 'looks/O1.png', 'looks/O1.1.png', 'looks/I1.png', 'looks/OTTD1.png', 'looks/OTTD_Matcha.png', 'looks/OTTD2.png', 'looks/OTTD3.png', 'looks/OTTD4.png', 'looks/OTTD5.png', 'looks/OTTD6.png', 'looks/OTTD_Black.png', 'looks/OTTD7.png', 'looks/Gx7.png', 'looks/Gx7_mau.png', 'looks/Gx7_vung.json', 'assets/p3.icc',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/maskable-512.png', 'assets/icons/apple-180.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'stl-ai-v1').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Có mạng thì lấy bản mới (và cập nhật cache), mất mạng thì dùng cache.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // mô-đun AI: chỉ lấy từ cache riêng (đã tải theo yêu cầu người dùng), không tự lưu vào cache app
  // (chỉ thư mục ai/ ở gốc app – không nhầm với js/ai/ là mã của app)
  if (url.pathname.startsWith(new URL('ai/', self.registration.scope).pathname)) {
    e.respondWith(caches.open('stl-ai-v1').then((c) => c.match(e.request)).then((r) => r || fetch(e.request)));
    return;
  }
  // luôn hỏi lại máy chủ (no-cache: dùng ETag, nhẹ) – tránh bộ nhớ đệm HTTP 10 phút của GitHub Pages giữ bản cũ
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

