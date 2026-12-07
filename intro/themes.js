/* Màn mở đầu STL: 2 kiểu kính lỏng, lấy từ artifact "Liquid Glass" của chủ app.
   sky  = giao diện sáng (gốc: Unreel), astro = giao diện tối (gốc: Astra).
   Chỉ đổi phần theme được phép đổi: chữ STL, sticker (bỏ bong bóng chữ & linh vật), lời tiếng Việt. */
(function () {
  'use strict';
  // 40 ô như bản gốc; các ô bong bóng chữ/linh vật được thay bằng sticker khác
  const SKY_ORDER = ['pizza', 'dog', 'boots', 'polaroid', 'camcorder', 'disco', 'star', 'sushi', 'coffee', 'martini', 'reel', 'cake', 'bag', 'croissant', 'tennis', 'frame', 'reel', 'suitcase', 'polaroid', 'frame', 'camcorder', 'pin', 'polaroid', 'martini', 'dog', 'coffee', 'boots', 'star', 'camcorder', 'sushi', 'croissant', 'pizza', 'cake', 'disco', 'frame', 'bag', 'reel', 'tennis', 'polaroid', 'suitcase'];
  const ASTRO_ORDER = ['mac', 'rocket', 'keyboard', 'phone', 'robot', 'cursor', 'star', 'code', 'rocket', 'planet', 'sparkle', 'bolt', 'sparkle', 'wand', 'puzzle', 'planet', 'floppy', 'astronaut', 'star', 'paper-plane', 'bulb', 'bulb', 'controller', 'cursor', 'robot', 'code', 'floppy', 'star', 'phone', 'rocket', 'sparkle', 'mac', 'bolt', 'planet', 'paper-plane', 'wand', 'astronaut', 'puzzle', 'star', 'astronaut'];

  const T = {};
  T.sky = {
    n: '01', name: 'STL', exit: 'fall', releaseAt: 0.35, night: 0,
    lens: { b: 0.12, d: 0.05, at: 1 },
    bg: { kind: 'video', src: 'sky/sky.mp4', poster: 'sky/sky-poster.jpg' },
    wordmark: { img: 'sky/wm.png' },
    stickers: { dir: 'sky/stickers/', order: SKY_ORDER },
    colors: { page: '#DCE8F2', ink: '#1D1D1F', hint: '#38383C', plus: '#1D1D1F', pillFrom: '#B9B9B9', pillTo: '#161616', pillText: '#FFFFFF' },
    statusBar: 'dark',
    copy: { hint: 'Vuốt lên để vào', headline: 'Nhìn thấy ánh sáng', struck: 'filter', kept: 'màu riêng', phrases: ['học từ ảnh bạn thích', 'chỉ với một chạm', 'chạy cả khi mất mạng', 'đúng gu của bạn'], cta: 'Bắt đầu' },
  };
  T.astro = {
    n: '02', name: 'STL', exit: 'vortex', releaseAt: 0.78, night: 1,
    lens: { b: 0.12, d: 0, at: 0.6 },
    bg: { kind: 'layers', base: 'astro/stars.png', glow: 'astro/glow.png' },
    wordmark: { img: 'astro/wm.png' },
    stickers: { dir: 'astro/stickers/', order: ASTRO_ORDER },
    mote: { kind: 'vortex', cols: [[225, 242, 255, 0.92]], dim: [150, 200, 255, 0.38], sz: [1.6, 2.4] },
    colors: { page: '#04060C', ink: '#F4F6FC', hint: 'rgba(226,232,246,0.78)', plus: '#F4F6FC', pillFrom: '#3A3F4D', pillTo: '#F4F6FC', pillText: '#0A0C14' },
    statusBar: 'light',
    copy: { hint: 'Vuốt lên để vào', headline: 'Nhìn thấy ánh sáng', struck: 'filter', kept: 'màu riêng', phrases: ['học từ ảnh bạn thích', 'chỉ với một chạm', 'chạy cả khi mất mạng', 'kể cả trong đêm'], cta: 'Bắt đầu' },
  };
  for (const k in T) T[k].id = k;
  window.LG_THEMES = T;
})();
