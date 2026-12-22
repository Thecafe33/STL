// Service worker: lưu sẵn toàn bộ app để chạy offline.
const VERSION = 'stl-v1.12.2';
// Bản Android (Capacitor, gốc https://localhost): file app đã nằm sẵn trong APK – không lưu bản sao, không hỏi máy chủ;
// service worker chỉ còn việc phục vụ mô-đun AI đã tải về.
const NATIVE = self.location.origin === 'https://localhost';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'poses/poses.json', 'css/app.css',
  'js/app.js', 'js/colormatch.js', 'js/lutfit.js', 'js/lutprior.js', 'js/compose.js', 'js/camera.js', 'js/camera-ui.js', 'js/pose.js', 'js/silhouette.js', 'js/gl.js', 'js/icam.js', 'js/geom.js', 'js/image-io.js', 'js/version.js', 'js/ui/dial.js', 'js/mark.js', 'js/ui/dots.js', 'js/ui/xypad.js', 'js/ui/lensruler.js', 'js/ui/feedback.js', 'js/native.js', 'js/ai/segment.js', 'js/ai/depth.js', 'js/ai/light.js', 'js/ai/depthmap.js', 'js/ai/worker.js', 'js/ai/upscale.js', 'js/ai/face.js', 'js/ai/studio.js', 'js/ai/pose.js', 'js/ai/touch.js', 'js/video.js', 'js/export-image.js', 'js/lib/pica.min.js', 'js/lib/jsquash-jpeg/encode.js', 'js/lib/jsquash-jpeg/meta.js', 'js/lib/jsquash-jpeg/utils.js', 'js/lib/jsquash-jpeg/codec/enc/mozjpeg_enc.js', 'js/lib/jsquash-jpeg/codec/enc/mozjpeg_enc.wasm', 'js/lib/mp4-muxer.mjs', 'js/lib/mp4box.all.min.js',
  'looks/looks.json', 'looks/S1.png', 'looks/S2.png', 'looks/S3.png', 'looks/S4.png', 'looks/S5.png', 'looks/S6.png', 'looks/S7.png', 'looks/S8.png', 'looks/P4-1.png', 'looks/Nik1.png', 'looks/GPX.png', 'looks/X1.png', 'looks/X2.png', 'looks/O1.png', 'looks/O1.1.png', 'looks/I1.png', 'looks/OTTD1.png', 'looks/OTTD_Matcha.png', 'looks/OTTD2.png', 'looks/OTTD3.png', 'looks/OTTD4.png', 'looks/OTTD5.png', 'looks/OTTD6.png', 'looks/OTTD_Black.png', 'looks/OTTD7.png', 'looks/Gx7.png', 'looks/Gx7_mau.png', 'looks/Gx7_vung.json', 'looks/Icam.png', 'looks/Xs.png', 'assets/p3.icc',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/maskable-512.png', 'assets/icons/apple-180.png', 'assets/icons/maskable-192.png', 'assets/icons/favicon-32.png', 'assets/sample-thumb.jpg',
  'intro/index.html', 'intro/engine.js', 'intro/themes.js', 'intro/phone.css', 'intro/sky/sky-poster.jpg', 'intro/sky/sky.mp4', 'intro/sky/wm.png', 'intro/sky/stickers/bag.png', 'intro/sky/stickers/boots.png', 'intro/sky/stickers/cake.png', 'intro/sky/stickers/camcorder.png', 'intro/sky/stickers/coffee.png', 'intro/sky/stickers/croissant.png', 'intro/sky/stickers/disco.png', 'intro/sky/stickers/dog.png', 'intro/sky/stickers/frame.png', 'intro/sky/stickers/martini.png', 'intro/sky/stickers/pin.png', 'intro/sky/stickers/pizza.png', 'intro/sky/stickers/polaroid.png', 'intro/sky/stickers/reel.png', 'intro/sky/stickers/star.png', 'intro/sky/stickers/suitcase.png', 'intro/sky/stickers/sushi.png', 'intro/sky/stickers/tennis.png', 'intro/astro/glow.png', 'intro/astro/stars.png', 'intro/astro/wm.png', 'intro/astro/stickers/astronaut.png', 'intro/astro/stickers/bolt.png', 'intro/astro/stickers/bulb.png', 'intro/astro/stickers/code.png', 'intro/astro/stickers/controller.png', 'intro/astro/stickers/cursor.png', 'intro/astro/stickers/floppy.png', 'intro/astro/stickers/keyboard.png', 'intro/astro/stickers/mac.png', 'intro/astro/stickers/paper-plane.png', 'intro/astro/stickers/phone.png', 'intro/astro/stickers/planet.png', 'intro/astro/stickers/puzzle.png', 'intro/astro/stickers/robot.png', 'intro/astro/stickers/rocket.png', 'intro/astro/stickers/sparkle.png', 'intro/astro/stickers/star.png', 'intro/astro/stickers/wand.png',
];

self.addEventListener('install', (e) => {
  if (NATIVE) { e.waitUntil(self.skipWaiting()); return; }
  // bản mới: tải thẳng từ máy chủ (bỏ qua bộ nhớ đệm HTTP 10 phút của GitHub Pages) để không lưu nhầm bản cũ
  e.waitUntil(caches.open(VERSION).then(async (c) => {
    await c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    // mọi file bộ màu lấy thẳng từ danh mục (looks.json) – thêm bộ màu mới không phải nhớ sửa danh sách trên
    const L = await (await c.match('looks/looks.json')).json();
    const files = new Set();
    for (const l of L.bo_mau || []) for (const f of [l.file, l.vung?.lut, l.vung?.duong_cong]) if (f) files.add('looks/' + f);
    const more = [...files].filter((u) => !SHELL.includes(u));
    if (more.length) await c.addAll(more.map((u) => new Request(u, { cache: 'reload' })));
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    // chỉ dọn bản cũ của chính STL (stl-v…); cache AI và cache của app khác cùng tên miền giữ nguyên
    .then((keys) => Promise.all(keys.filter((k) => /^stl-v\d/.test(k) && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Dùng bản lưu trong máy trước, cập nhật lặng lẽ ở nền.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // mô-đun AI: chỉ lấy từ cache riêng (đã tải theo yêu cầu người dùng), không tự lưu vào cache app
  // (chỉ thư mục ai/ ở gốc app – không nhầm với js/ai/ là mã của app)
  if (url.pathname.startsWith(new URL('ai/', self.registration.scope).pathname)) {
    e.respondWith(caches.open('stl-ai-v1').then((c) => c.match(e.request)).then((r) => r || fetch(e.request)));
    return;
  }
  if (NATIVE) return;
  // Lấy bản đã lưu trong máy NGAY (mở app không phải chờ mạng). Song song hỏi máy chủ nhẹ (ETag) ở nền:
  // chỉ ghi lại vào máy khi file thật sự đổi – không ghi lại ~10MB mỗi lần mở app.
  // Mỗi lần phát hành đã đổi VERSION nên bản mới được tải trọn ở bước cài đặt; bước nền này chỉ để vá file lẻ.
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => {
    const net = revalidate(e.request, hit);
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net.then((r) => r || Response.error());
  }));
});

const tag = (r) => r && (r.headers.get('etag') || r.headers.get('last-modified') || '') + '|' + (r.headers.get('content-length') || '');
const checked = new Set();   // mỗi file chỉ hỏi máy chủ một lần mỗi phiên của service worker
async function revalidate(req, hit) {
  const key = new URL(req.url); key.search = '';
  if (hit && checked.has(key.href)) return hit;
  checked.add(key.href);
  try {
    const res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (!res.ok || res.type !== 'basic') return hit || res;
    // chưa có trong máy, hoặc máy chủ báo file đã khác (ETag/ngày sửa/cỡ) thì mới ghi
    if (!hit || (tag(res) !== '|' && tag(res) !== tag(hit))) { const c = await caches.open(VERSION); await c.put(key.href, res.clone()); }
    return res;
  } catch { return hit || null; }
}

