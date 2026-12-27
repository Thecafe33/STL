// Màn hình chụp ảnh: khung xem trực tiếp + viền dáng + tầm máy theo cảm biến + AI so dáng trực tiếp (tuỳ chọn).
// Mọi thứ chạy trên máy; AI đọc dáng chỉ tải khi người dùng bật.
//
// Phụ thuộc truyền vào (không đụng trạng thái app):
//   listPoses()            → mảng dáng (của người dùng + có sẵn)
//   effOf(t, flip)         → { t, pose, sil, ratio, cam, steps, tip, horizon, angle }
//   miniSVG(t, W, H)       → biểu tượng dáng
//   createPose(file)       → Promise<dáng mới | null>  (Thêm dáng từ ảnh mẫu)
//   needPoseAi()           → Promise<bool>             (hỏi tải mô-đun AI đọc dáng)
//   detect(canvas)         → Promise<{people, w, h}>
//   onPhotos(files)        → mở ảnh vừa chụp trong trình sửa
//   toast(msg, ms)
//   looks()                → bộ màu [{id, ten}] ; lut(id) → Promise<rgba> ; LUT_N ; adjust(id, k, base) → thông số chỉnh (kèm phần của bộ màu)
//   XYPad, TempSlider      → ô Nâng cao như tab Màu ; save(blob, name) → lưu ảnh vào máy
//   Renderer, DEFAULT_ADJUST (bộ vẽ WebGL của app – xem trước màu trực tiếp)
//   nativeCam              → (chỉ bản Android) camera thuần: start/stop/setRect/setLut/zoom/ev/torch/focus/capture/snap/lenses
import * as Pose from './pose.js';
import * as Sil from './silhouette.js';
import * as Cam from './camera.js';
import { tagStl } from './image-io.js';
import { toneGrid, toneParams as icamParams, castFor } from './icam.js';
import { starPath } from './mark.js';

const F_LONG = 0.71;                   // tiêu cự ống 1x theo cạnh dài ảnh 4:3 (24mm: tiêu cự 5,84mm / cảm biến 8,19mm)
const RATIOS = [[3, 4], [9, 16], [1, 1]];
const KEY = 'stl-cam';
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (v) => Math.round(v * 10) / 10;

// Bộ biểu tượng máy ảnh – cùng ngôn ngữ với logo và các biểu tượng trong trình sửa: nét 1.6, đầu tròn, góc bo tròn;
// bố cục ba hướng của ngôi sao 3 cánh (trên, dưới-trái, dưới-phải); sao 3 cánh chỉ dùng cho mục có AI và đổi camera.
const SW = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
const ico = (inner, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" ${SW} aria-hidden="true">${inner}</svg>`;
const star3 = (x, y, r) => `<path d="${starPath(1, 0.2)}" transform="translate(${x} ${y}) scale(${r})" fill="currentColor" stroke="none"/>`;
// dáng người: đầu tròn + thân vòm, đứng trong khung ngắm bo góc
const FIG = '<circle cx="12" cy="8.7" r="2"/><path d="M8.2 17.3c.4-3.4 1.8-5.4 3.8-5.4s3.4 2 3.8 5.4"/>';
const CORNER = { tl: 'M4 8.6V7.2A3.2 3.2 0 0 1 7.2 4h1.4', tr: 'M15.4 4h1.4A3.2 3.2 0 0 1 20 7.2v1.4', br: 'M20 15.4v1.4a3.2 3.2 0 0 1-3.2 3.2h-1.4', bl: 'M8.6 20H7.2A3.2 3.2 0 0 1 4 16.8v-1.4' };
const frame = (...k) => `<path d="${k.map((x) => CORNER[x]).join(' ')}"/>`;
const ICON = {
  icamL: ico('<circle cx="12" cy="12" r="8.2"/><path d="M12 3.8a8.2 8.2 0 0 1 0 16.4z" fill="currentColor" stroke="none"/>'),
  sunL: ico('<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>'),
  // ba vòng màu xếp theo ba cánh sao
  looks: ico('<circle cx="12" cy="9.5" r="5"/><circle cx="14.86" cy="14.45" r="5"/><circle cx="9.14" cy="14.45" r="5"/>'),
  pose: ico(frame('tl', 'tr', 'br', 'bl') + FIG),
  close: ico('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', 24),
  grid: ico('<rect x="4" y="4" width="16" height="16" rx="3.6"/><path d="M9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16"/>', 24),
  timer: ico('<circle cx="12" cy="13.2" r="7.4"/><path d="M12 9.6v3.6l2.4 1.6M10 2.9h4"/>', 24),
  torch: ico('<path d="M13 3 6 13h5.2l-.7 8L18 11h-5.4L13 3Z"/>', 24),
  ai: ico(frame('tl', 'br', 'bl') + FIG + star3(18.2, 5.9, 2.9), 24),
  flipCam: ico('<path d="M19.4 10.4A7.6 7.6 0 0 0 6 7.2"/><path d="M5.6 4v3.6h3.6"/><path d="M4.6 13.6A7.6 7.6 0 0 0 18 16.8"/><path d="M18.4 20v-3.6h-3.6"/>' + star3(12, 12.4, 2.7)),
  add: ico(frame('tl', 'br', 'bl') + FIG + '<path d="M18 3.2v5.2M15.4 5.8h5.2"/>'),
  more: ico('<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></g>'),
  lens: ico('<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="3.4"/>', 24),
  guide: ico('<path d="M5 6.5h14M5 12h14M5 17.5h8.5"/>', 16),
  sun: ico('<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>', 16),
  tex: ico('<circle cx="12" cy="12" r="8.2"/><g fill="currentColor" stroke="none"><circle cx="12" cy="8.3" r="1.25"/><circle cx="15.2" cy="13.85" r="1.25"/><circle cx="8.8" cy="13.85" r="1.25"/><circle cx="12" cy="12" r="0.8"/></g>', 16),
  texL: ico('<circle cx="12" cy="12" r="8.2"/><g fill="currentColor" stroke="none"><circle cx="12" cy="8.3" r="1.25"/><circle cx="15.2" cy="13.85" r="1.25"/><circle cx="8.8" cy="13.85" r="1.25"/><circle cx="12" cy="12" r="0.8"/></g>'),
  adv: ico('<rect x="4" y="4" width="16" height="16" rx="4.4"/><path d="M12 4v16M4 12h16" opacity=".4"/><circle cx="15" cy="9" r="2" fill="currentColor" stroke="none"/>', 16),
  advL: ico('<rect x="4" y="4" width="16" height="16" rx="4.4"/><path d="M12 4v16M4 12h16" opacity=".4"/><circle cx="15" cy="9" r="2" fill="currentColor" stroke="none"/>'),
  // Icam: nửa vòng tô = tông theo vùng (sáng / tối được cân riêng)
  icam: ico('<circle cx="12" cy="12" r="8.2"/><path d="M12 3.8a8.2 8.2 0 0 1 0 16.4z" fill="currentColor" stroke="none"/>', 16),
  mirror: ico('<path d="M12 4v16" stroke-dasharray="1.6 2.6"/><path d="M9 7.5 4.5 16.5H9zM15 7.5l4.5 9H15z"/>', 16),
};

const ICAM = 'Icam';   // bộ màu có nút bật nhanh riêng (looks.json)

export function createCamera(deps) {
  let root = null, video, frame, ov, live, hint, strip, sheet, thumb, meter;
  let stream = null, track = null, facing = 'environment', ratioI = 0, grid = true, torch = false, aiOn = false;
  let poseId = null, flip = false, shots = [], metas = [], zoom = 1, zoomCaps = null;
  let sens = { pitch: null, roll: null, ok: false }, sensSign = 1, raf = 0, aiBusy = false, aiTimer = 0, lastLive = null, guideTab = 'mau';
  let lookId = null, gl = null, glCv = null, lutsIn = new Set(), drawer = null, hintAt = 0, hintTxt = '', kS2 = null, thumbR = null, thumbBusy = false;
  // Nâng cao: một ô Màu (ngang, nhạt ↔ đậm) × Tông (dọc, sâu ↔ sáng mềm) + thanh cường độ bộ màu + nhiệt độ
  let tune = { k: 100, tone: 0, color: 0, temp: 0, guard: true }, adv = false, txSel = 'base', kS3 = null;
  // Kết cấu (mịn da / toả sáng / hạt phim, 0..100) + tông da – chỉ là phép tính GPU trên khung hình, không chạy AI lúc chụp
  let tex = { base: 100, soft: 0, glow: 0, grain: 0 }, skin = { tone: 'off', k: 60 };
  let pad = null, tempS = null, kS = null, capR = null, padT = 0;
  let autoT = { on: true, ex: 0, hi: 0, at: 0, bias: 0, bt: 0 }, meterCv = null;
  let timer = 0, countT = 0, caps = {}, af = { ev: 0, lock: false, hold: false, thaw: 0, t: 0, st: '' }, focusEl = null, countEl = null;
  // Bản Android: camera thuần (khung xem do Android vẽ phía sau trang) – xem js/native.js. Bản web: getUserMedia như cũ.
  const NC = deps.nativeCam || null;
  let nf = null, snapT = 0, ncOn = false, ncLook = undefined, offMeter = null, offShut = null;
  let hdr = false, hdrAvail = false, lastMs = null, origQ = Promise.resolve(), origN = 0;   // HDR của máy · thời gian lần chụp gần nhất · hàng đọc bản gốc
  // ảnh đang chờ cảm biến chụp xong: quá 250 ms thì nhắc giữ yên máy (vòng nút chụp + chữ)
  const pend = new Map(); let holdT = 0, offThumb = null, shotN = 0;   // ảnh cảm biến chưa chụp xong: số ảnh → hẹn giờ bỏ chờ
  const setThumb = (u) => { if (u && thumb) { thumb.style.backgroundImage = `url(${u})`; thumb.classList.add('has'); } };
  const buzz = (k = 'tick') => { if (NC?.haptic) NC.haptic(k); else navigator.vibrate?.(k === 'lock' ? 25 : 8); };
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Ảnh vừa chụp thu từ khung xem về ô ảnh nhỏ (chỉ biến đổi hình – chạy trên GPU, không chặn khung xem). */
  function flyThumb(u) {
    setThumb(u);
    if (!u || calm() || !frame.animate) return;
    root.querySelector('.cam-fly')?.remove();
    const f = frame.getBoundingClientRect(), t = thumb.getBoundingClientRect(), el = document.createElement('i');
    const side = Math.min(f.width, f.height), k = t.width / side, ix = (f.width - side) / 2, iy = (f.height - side) / 2;
    el.className = 'cam-fly';
    el.style.cssText = `left:${f.left}px;top:${f.top}px;width:${f.width}px;height:${f.height}px;background-image:url(${u})`;
    root.append(el);
    const dx = t.left + t.width / 2 - f.left - f.width / 2, dy = t.top + t.height / 2 - f.top - f.height / 2;
    const an = el.animate([
      { transform: 'none', clipPath: 'inset(0 round 28px)' },
      { transform: `translate(${dx}px, ${dy}px) scale(${k})`, clipPath: `inset(${iy}px ${ix}px round ${16 / k}px)` },
    ], { duration: 340, easing: 'cubic-bezier(0.3, 0.85, 0.25, 1)', fill: 'forwards' });
    an.onfinish = an.oncancel = () => el.remove();
    an.onfinish = () => { el.remove(); thumb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' }); };
  }
  function holdOn(id) {
    clearTimeout(holdT); pend.set(id, setTimeout(() => holdOff(id), 5000));
    holdT = setTimeout(() => { if (pend.size) root.classList.add('cam-holding'); }, 250);
  }
  /** Ảnh số id đã xong (hoặc lỗi); null = bỏ hết, chỉ khi đóng phiên. Mỗi ảnh tự kết thúc, không đụng ảnh khác. */
  function holdOff(id = null) {
    for (const k of id == null ? [...pend.keys()] : [id]) { clearTimeout(pend.get(k)); pend.delete(k); }
    if (!pend.size) { clearTimeout(holdT); root?.classList.remove('cam-holding'); }
  }
  // Nhớ lâu (localStorage): chỉ tuỳ chọn khung – tỉ lệ, lưới, hẹn giờ, sáng tự động.
  // Bộ màu, chỉnh, kết cấu, tông da, dáng: chỉ nhớ trong phiên (sessionStorage) – mở lại app là máy ảnh về mặc định.
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); ratioI = s.ratioI || 0; grid = s.grid ?? true; autoT.on = s.auto ?? true; hdr = !!s.hdr; timer = [0, 3, 10].includes(s.timer) ? s.timer : 0; } catch { /* bỏ qua */ }
  try { const s = JSON.parse(sessionStorage.getItem(KEY) || '{}'); poseId = s.poseId || null; lookId = s.lookId || null; adv = !!s.adv; if (s.tune) { const o = s.tune; tune = { k: o.k ?? 100, tone: o.tone ?? 0, color: o.color ?? 0, temp: o.temp || 0, guard: o.guard ?? true }; } if (s.tex) tex = { base: s.tex.base == null ? 100 : +s.tex.base || 0, soft: +s.tex.soft || 0, glow: +s.tex.glow || 0, grain: +s.tex.grain || 0 }; if (s.skin?.tone) skin = { tone: s.skin.tone, k: s.skin.k ?? 60 }; } catch { /* bỏ qua */ }
  if (adv) drawer = 'adv';
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify({ ratioI, grid, timer, auto: autoT.on, hdr })); } catch { /* bỏ qua */ }
    try { sessionStorage.setItem(KEY, JSON.stringify({ poseId, lookId, adv, tune, tex, skin })); } catch { /* bỏ qua */ }
  };

  const poses = () => deps.listPoses();
  const cur = () => poses().find((t) => t.id === poseId) || null;
  const eff = () => { const t = cur(); return t ? deps.effOf(t, flip) : null; };

  // ---------- DOM ----------
  function build() {
    root = document.createElement('div');
    root.id = 'cam'; root.className = 'cam'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Chụp ảnh');
    root.innerHTML = `
      <div class="cam-top">
        <button class="cam-ic" data-a="close" aria-label="Đóng">${ICON.close}</button>
        <div class="cam-cap">
        <button class="cam-ic" data-a="torch" aria-label="Đèn" aria-pressed="false" hidden>${ICON.torch}</button>
        <button class="cam-ic cam-txt" data-a="ratio" aria-label="Tỉ lệ khung"><span></span></button>
        <button class="cam-ic cam-txt" data-a="hdr" aria-label="HDR của máy (nhiều khung)" aria-pressed="false" hidden><span>HDR</span></button>
        </div>
        <button class="cam-ic" data-a="more" aria-label="Thêm tuỳ chọn" aria-expanded="false">${ICON.more}</button>
      </div>
      <div class="cam-more" role="group" aria-label="Tuỳ chọn chụp" hidden>
        <button class="cam-opt" data-a="grid" aria-pressed="false"><i>${ICON.grid}</i><span>Lưới</span></button>
        <button class="cam-opt cam-timer" data-a="timer" aria-pressed="false"><i>${ICON.timer}</i><span>Hẹn giờ</span></button>
        <button class="cam-opt" data-a="auto" aria-pressed="true" title="Tự nâng vùng giữa cho sáng như camera của máy, giữ chi tiết vùng sáng"><i>${ICON.sunL}</i><span>Tự sáng</span></button>
        <button class="cam-opt" data-a="ai" aria-pressed="false" title="AI so dáng trực tiếp"><i>${ICON.ai}</i><span>So dáng</span></button>
        <button class="cam-opt" data-a="lenses" title="Ống kính của máy" hidden><i>${ICON.lens}</i><span>Ống kính</span></button>
      </div>
      <div class="cam-frame">
        <video playsinline muted autoplay></video>
        <canvas class="cam-gl" hidden></canvas>
        <i class="cam-grid g1"></i><i class="cam-grid g2"></i><i class="cam-grid g3"></i><i class="cam-grid g4"></i>
        <svg class="cam-ov" aria-hidden="true"></svg>
        <svg class="cam-live" aria-hidden="true"></svg>
        <div class="cam-meter" aria-hidden="true"><span class="cm-t"></span><span class="cm-c"></span></div>
        <div class="cam-hint" aria-live="polite" hidden></div>
        <div class="cam-zoom"></div>
        <div class="cam-focus" hidden><i class="cf-ring"></i><span class="cf-sun"><i></i></span><span class="cf-lab"></span></div>
        <div class="cam-count" hidden><span></span></div>
        <div class="cam-hold" aria-live="polite">Giữ yên máy…</div>
      </div>
      <div class="cam-bottom">
        <div class="cam-dz"><div class="cam-dz-in">
        <div class="cam-drawer" data-d="mau" aria-hidden="true">
          <div class="cam-dk" hidden><div class="cam-k cam-k2" role="slider" tabindex="0" aria-label="Cường độ bộ màu" aria-valuemin="0" aria-valuemax="100"><i></i></div><span class="cam-kv cam-kv2"></span></div>
          <div class="cam-strip cam-looks"></div>
        </div>
        <div class="cam-drawer" data-d="dang" aria-hidden="true">
          <div class="cam-strip cam-poses"></div>
          <div class="cam-dtools" hidden>
            <button class="cam-chip" data-a="flip" aria-pressed="false">${ICON.mirror}<span>Lật</span></button>
            <button class="cam-chip" data-a="guide">${ICON.guide}<span>Cách tạo dáng</span></button>
          </div>
        </div>
          <div class="cam-drawer cam-tex" data-d="tex" aria-hidden="true">
            <div class="cam-txs" role="tablist">
              <button class="cam-tx" data-a="tx" data-k="base" role="tab" title="Bù ảnh cảm biến cho sáng và tươi như máy ảnh gốc">Tông nền<b></b></button>
              <button class="cam-tx" data-a="tx" data-k="soft" role="tab">Mịn da<b></b></button>
              <button class="cam-tx" data-a="tx" data-k="glow" role="tab">Toả sáng<b></b></button>
              <button class="cam-tx" data-a="tx" data-k="grain" role="tab">Hạt phim<b></b></button>
              <button class="cam-tx" data-a="tx" data-k="skin" role="tab">Tông da<b></b></button>
            </div>
            <div class="cam-kr cam-txk"><div class="cam-k cam-k3" role="slider" tabindex="0" aria-label="Độ mạnh" aria-valuemin="0" aria-valuemax="100"><i></i></div><span class="cam-kv cam-kv3"></span></div>
            <div class="cam-skins"></div>
          </div>
          <div class="cam-drawer cam-adv" data-d="adv" aria-hidden="true">
            <div class="cam-adv-pad xy-pad" aria-label="Màu (ngang) và Tông (dọc)"><span class="xy-tag cam-adv-tag" hidden></span><i class="cam-ax cam-ax-x">Màu</i><i class="cam-ax cam-ax-y">Tông</i></div>
            <div class="cam-adv-side">
              <div class="cam-adv-k"></div>
              <div class="cam-kr"><div class="cam-k" role="slider" tabindex="0" aria-label="Cường độ bộ màu" aria-valuemin="0" aria-valuemax="100"><i></i></div><span class="cam-kv"></span></div>
              <div class="xy-temp cam-adv-tw"><span class="xy-lab">Nhiệt độ</span><div class="glow-slider cam-adv-temp" aria-label="Nhiệt độ màu"></div><span class="xy-num cam-adv-tv"></span></div>
              <div class="cam-adv-btns">
                <button class="cam-mini cam-guard" data-a="guard" aria-pressed="true" aria-label="Giữ màu da" title="Giữ màu da: vùng da không bị đổi màu / nhiệt độ"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M9 10h.01M15 10h.01M8.8 14.5c1.8 1.6 4.6 1.6 6.4 0"/></svg></button>
                <button class="cam-mini" data-a="adv-reset" aria-label="Đặt lại" title="Đặt lại"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg></button>
              </div>
            </div>
          </div>
        </div></div>
        <div class="cam-modes">
          <button class="cam-mode" data-a="icam" aria-pressed="false" title="Icam: bật / tắt nhanh chuỗi xử lý Icam">${ICON.icamL}<span>Icam</span></button>
          <button class="cam-mode" data-a="drawer" data-d="mau" aria-pressed="false" title="Bộ màu">${ICON.looks}<span>Màu</span></button>
          <button class="cam-mode" data-a="drawer" data-d="dang" aria-pressed="false" title="Dáng mẫu">${ICON.pose}<span>Dáng</span></button>
          <button class="cam-mode" data-a="drawer" data-d="tex" aria-pressed="false" title="Kết cấu: tông nền, mịn da, toả sáng, hạt phim, tông da">${ICON.texL}<span>Kết cấu</span></button>
          <button class="cam-mode" data-a="drawer" data-d="adv" aria-pressed="false" title="Chỉnh: màu, tông, cường độ bộ màu, nhiệt độ">${ICON.advL}<span>Chỉnh</span></button>
        </div>
        <div class="cam-shoot">
          <button class="cam-thumb" data-a="thumb" aria-label="Mở ảnh vừa chụp để chỉnh"><span></span></button>
          <button class="cam-shutter" data-a="shot" aria-label="Chụp"><i></i></button>
          <button class="cam-ic cam-big" data-a="switch" aria-label="Đổi camera trước / sau">${ICON.flipCam}</button>
        </div>
      </div>
      <div class="cam-sheet" hidden></div>
      <input type="file" accept="image/*" hidden class="cam-file">`;
    document.body.append(root);
    video = root.querySelector('video'); frame = root.querySelector('.cam-frame');
    ov = root.querySelector('.cam-ov'); live = root.querySelector('.cam-live'); hint = root.querySelector('.cam-hint');
    strip = root.querySelector('.cam-poses'); sheet = root.querySelector('.cam-sheet'); thumb = root.querySelector('.cam-thumb');
    meter = root.querySelector('.cam-meter'); glCv = root.querySelector('.cam-gl');
    focusEl = root.querySelector('.cam-focus'); countEl = root.querySelector('.cam-count');
    root.addEventListener('click', onClick);
    // chụp ngay khi ngón tay chạm nút, không đợi nhấc lên (nhanh hơn ~0,1 giây); click theo sau được bỏ qua
    const sh = root.querySelector('.cam-shutter');
    sh.addEventListener('pointerdown', (e) => { if (e.button) return; downShot = true; shutter(); });
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { if (downShot) setTimeout(() => { downShot = false; }, 60); });
    initZoom();
    initFocus();
    root.querySelector('.cam-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; e.target.value = '';
      if (!f) return;
      const t = await deps.createPose(f);
      if (t) { poseId = t.id; flip = false; save(); renderStrip(); refresh(); }
    });
    addEventListener('resize', layout);
    // Nút Quay lại (Android) / Back của trình duyệt khi đang ở máy ảnh: đóng bảng / ngăn kéo trước, rồi thoát về màn chỉnh
    // (ảnh vừa chụp mở trong trình sửa) – không thoát khỏi app. Bản Android gọi window.stlBack() (MainActivity).
    const prevBack = window.stlBack;
    window.stlBack = () => back() || (prevBack ? prevBack() : false);
    addEventListener('popstate', () => { if (root && !root.hidden) { back(true); if (!root.hidden) history.pushState({ stlCam: 1 }, ''); } });
  }
  /** Quay lại trong máy ảnh: true nếu đã xử lý. pop = đến từ Back của trình duyệt (trạng thái lịch sử đã bị bỏ). */
  function back(pop = false) {
    if (!root || root.hidden) return false;
    if (!sheet.hidden) { sheet.hidden = true; return true; }
    if (drawer) { setDrawer(null); return true; }
    close(pop);
    return true;
  }

  function moreOpen(on) {
    root.querySelector('.cam-more').hidden = !on;
    root.querySelector('[data-a="more"]').setAttribute('aria-expanded', String(on));
  }
  let downShot = false;
  function onClick(e) {
    if (!e.target.closest('.cam-more, [data-a="more"]')) moreOpen(false);   // chạm ra ngoài: đóng bảng tuỳ chọn
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a !== 'shot') buzz();
    if (a === 'more') { moreOpen(root.querySelector('.cam-more').hidden); return; }
    if (a === 'close') close();
    else if (a === 'ratio') { ratioI = (ratioI + 1) % RATIOS.length; save(); layout(); }
    else if (a === 'grid') { grid = !grid; save(); syncBtns(); }
    else if (a === 'torch') setTorch(!torch);
    else if (a === 'hdr') toggleHdr();
    else if (a === 'ai') toggleAi();
    else if (a === 'flip') { flip = !flip; syncBtns(); refresh(); }
    else if (a === 'guide') openSheet();
    else if (a === 'lenses') { moreOpen(false); openLenses(); }
    else if (a === 'shot') { if (downShot) downShot = false; else shutter(); }
    else if (a === 'timer') { timer = timer === 0 ? 3 : timer === 3 ? 10 : 0; save(); syncBtns(); deps.toast(timer ? `Hẹn giờ ${timer} giây` : 'Tắt hẹn giờ', 1200); }
    else if (a === 'switch') { b.classList.toggle('turn'); facing = facing === 'environment' ? 'user' : 'environment'; start(); }
    else if (a === 'thumb') finish();
    else if (a === 'pose') { poseId = b.dataset.id || null; flip = false; save(); renderStrip(); refresh(); }
    else if (a === 'add') root.querySelector('.cam-file').click();
    else if (a === 'zoom') setZoom(+b.dataset.z);
    else if (a === 'sheet-close') sheet.hidden = true;
    else if (a === 'lens-copy') navigator.clipboard.writeText(lensTxt).then(() => deps.toast('Đã sao chép', 1500), () => deps.toast('Máy không cho sao chép', 2000));
    else if (a === 'tab') { guideTab = b.dataset.t; openSheet(); }
    else if (a === 'drawer') setDrawer(drawer === b.dataset.d ? null : b.dataset.d);
    else if (a === 'look') { setLook(b.dataset.id || null); }
    else if (a === 'icam') toggleIcam();
    else if (a === 'auto') { autoT.on = !autoT.on; autoT.ex = autoT.hi = 0; toneThaw(); if (autoT.bias) { autoT.bias = 0; setEv(af.ev); } save(); syncBtns(); setLook(lookId); }
    else if (a === 'adv') setDrawer(drawer === 'adv' ? null : 'adv');
    else if (a === 'tex') setDrawer(drawer === 'tex' ? null : 'tex');
    else if (a === 'tx') { txSel = b.dataset.k; syncTex(); }
    else if (a === 'skin') { skin.tone = b.dataset.id; txSel = 'skin'; save(); syncTex(); setLook(lookId); }
    else if (a === 'guard') { tune.guard = !tune.guard; save(); syncAdv(); setLook(lookId); }
    else if (a === 'adv-reset') { tune = { k: 100, tone: 0, color: 0, temp: 0, guard: tune.guard }; save(); syncAdv(); setLook(lookId); }
  }

  /** Nút Icam: bật thì chuyển sang bộ Icam (nhớ bộ màu đang dùng), tắt thì trả lại bộ màu trước đó. */
  let icamPrev = null;
  function toggleIcam() {
    if (lookId === ICAM) setLook(icamPrev && icamPrev !== ICAM ? icamPrev : null);
    else { icamPrev = lookId; setLook(ICAM); }
    deps.toast(lookId === ICAM ? 'Bật Icam' : 'Tắt Icam', 900);
  }
  /** HDR nhiều khung của máy: ít nhiễu, giữ vùng sáng tốt hơn nhưng phải giữ máy lâu. Tắt = chụp nhanh một khung (mặc định). */
  let hdrBusy = false;
  async function toggleHdr() {
    if (hdrBusy || pend.size) return;   // đang dựng lại camera / còn ảnh chờ cảm biến: không ngắt giữa chừng
    hdrBusy = true; hdr = !hdr; save(); syncBtns();
    try { await start(); } finally { hdrBusy = false; }
    deps.toast(hdr ? 'HDR của máy: ít nhiễu hơn, giữ yên máy lâu hơn' : 'Chụp nhanh một khung', 1800);
  }
  function syncBtns() {
    const [w, h] = RATIOS[ratioI];
    root.querySelector('[data-a="ratio"] span').textContent = `${w}:${h}`;
    root.querySelector('[data-a="grid"]').setAttribute('aria-pressed', String(grid));
    root.querySelector('[data-a="torch"]').setAttribute('aria-pressed', String(torch));
    const tb = root.querySelector('[data-a="timer"]'); tb.setAttribute('aria-pressed', String(timer > 0)); tb.querySelector('span').textContent = timer ? timer + ' giây' : 'Hẹn giờ';
    root.querySelector('[data-a="more"]').classList.toggle('dot', timer > 0 || aiOn);   // đang có hẹn giờ / so dáng: chấm nhắc
    root.querySelector('[data-a="ai"]').setAttribute('aria-pressed', String(aiOn));
    root.querySelector('[data-a="flip"]').setAttribute('aria-pressed', String(flip));
    root.querySelector('.cam-dz').classList.toggle('open', !!drawer);
    for (const d of root.querySelectorAll('.cam-drawer')) { const on = d.dataset.d === drawer; d.classList.toggle('open', on); d.setAttribute('aria-hidden', String(!on)); }
    for (const d of root.querySelectorAll('[data-a="drawer"]')) d.setAttribute('aria-pressed', String(d.dataset.d === drawer));
    root.querySelector('.cam-zoom').classList.toggle('dim', !!drawer);
    root.querySelector('[data-a="auto"]').setAttribute('aria-pressed', String(autoT.on));
    const ib = root.querySelector('[data-a="icam"]');
    ib.hidden = !deps.looks().some((l) => l.id === ICAM); ib.setAttribute('aria-pressed', String(lookId === ICAM));
    root.querySelector('.cam-mode[data-d="tex"]').classList.toggle('act', texOn());
    root.querySelector('.cam-mode[data-d="mau"]').classList.toggle('act', !!lookId && lookId !== ICAM);
    root.querySelector('.cam-mode[data-d="dang"]').classList.toggle('act', !!cur());
    frame.classList.toggle('no-grid', !grid);
    video.classList.toggle('mirror', facing === 'user');
    root.querySelector('[data-a="lenses"]').hidden = !NC;
    const hb = root.querySelector('[data-a="hdr"]'); hb.hidden = !hdrAvail; hb.setAttribute('aria-pressed', String(hdr));
    const n = shots.length;
    thumb.classList.toggle('has', n > 0 || (origN > 0 && !!thumb.style.backgroundImage));
    thumb.querySelector('span').textContent = n > 1 ? String(n) : '';
    syncDk();
  }

  // ---------- khung: tỉ lệ đã chọn, đặt giữa khoảng trống giữa thanh trên và cụm nút dưới ----------
  function layout() {
    if (!root) return;
    const [rw, rh] = RATIOS[ratioI], r = rw / rh;
    // Cụm nút đứng một chỗ cho mọi tỉ lệ: ngay dưới khung 3:4 rộng hết màn (hoặc sát đáy nếu màn ngắn). Ngăn kéo mở lên trên, đè mép ảnh.
    const top = root.querySelector('.cam-top').getBoundingClientRect().bottom, bottom = root.querySelector('.cam-bottom');
    bottom.style.top = 'auto'; bottom.style.paddingBottom = '';   // đo chiều cao tự nhiên
    const W = innerWidth, natH = bottom.offsetHeight, availH = Math.max(100, innerHeight - natH - top);
    const dock = top + Math.min(W * 4 / 3, availH), area = dock - top;
    let w = W, h = W / r, fTop;
    if (h > area + 1 && innerHeight >= W) {
      // khung dài (9:16…): giữ rộng hết màn, ảnh tràn xuống dưới cụm nút – không thu nhỏ chừa viền hai bên
      if (h > innerHeight) { h = innerHeight; w = h * r; }
      fTop = Math.max(0, Math.min(top, innerHeight - h));
    } else {
      if (h > area) { h = area; w = h * r; }
      fTop = top + (area - h) / 2;   // 1:1: nằm giữa chỗ của khung 3:4
    }
    const cover = Math.max(0, Math.round(fTop + h - dock));   // phần ảnh nằm dưới cụm nút
    root.classList.toggle('cam-over', cover > 0);
    frame.style.setProperty('--cover', cover + 'px');
    frame.style.setProperty('--cover-top', Math.max(0, Math.round(top - fTop)) + 'px');
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    frame.style.left = (W - w) / 2 + 'px'; frame.style.top = fTop + 'px';
    // Màn dài: khung 9:16 hết trước đáy màn. Dồn cụm nút lên trên mép đó (mọi tỉ lệ như nhau) để mép ảnh không cắt ngang nút chụp.
    const end = innerHeight - (top + W * 16 / 9) + 12, spare = innerHeight - dock - natH;
    const pb = parseFloat(getComputedStyle(bottom).paddingBottom);
    if (end > pb && end - pb <= spare) bottom.style.paddingBottom = Math.round(end) + 'px';
    bottom.style.top = Math.round(dock) + 'px';
    if (ncOn) NC.setRect(frame.getBoundingClientRect());
    syncBtns(); refresh();
  }

  // ---------- camera ----------
  async function start() {
    stopStream();
    if (NC) return startNative();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // khung xem vừa đủ nét cho màn hình (luồng 12MP làm hình trễ, nhất là khi áp màu) – ảnh chụp vẫn lấy tối đa qua takePhoto
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 }, aspectRatio: { ideal: 4 / 3 }, frameRate: { ideal: 30 } },
      });
    } catch (e) {
      deps.toast(e?.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera – bật quyền camera cho trang này' : 'Không mở được camera: ' + (e?.message || e), 4000);
      close(); return;
    }
    track = stream.getVideoTracks()[0];
    video.srcObject = stream;
    await video.play().catch(() => {});
    watchFrames();
    caps = {};
    try { caps = track.getCapabilities?.() || {}; } catch { caps = {}; }
    af = { ev: 0, lock: false, hold: false, thaw: 0, t: 0, st: '' }; autoT.bias = 0; focusEl.hidden = true; photoMax = null; glDirty = true;
    root.querySelector('[data-a="torch"]').hidden = !caps.torch;
    zoomCaps = caps.zoom || null; zoom = track.getSettings?.().zoom || 1;
    renderZoom(); torch = false; syncBtns(); layout();
  }
  function stopStream() {
    if (stream) for (const t of stream.getTracks()) t.stop();
    stream = null; track = null;
    if (ncOn) { ncOn = false; clearTimeout(snapT); offMeter?.(); offMeter = null; offShut?.(); offShut = null; offThumb?.(); offThumb = null; holdOff(); nf?.img.close?.(); nf = null; NC.stop(); }
  }
  async function startNative() {
    let st;
    root.classList.add('swap');   // tối mờ trong lúc dựng camera, hiện dần khi có hình (không thấy khung đứng)
    try { st = await NC.start(facing, hdr); } catch (e) {
      root.classList.remove('swap');
      deps.toast(/denied|cho phép/.test(e?.code + ' ' + e?.message) ? 'Chưa cho phép dùng camera – bật quyền camera cho STL trong Cài đặt' : 'Không mở được camera: ' + (e?.message || e), 4000);
      close(); return;
    }
    ncOn = true; ncLook = undefined; lutJob = undefined;
    clearTimeout(startNative.t); startNative.t = setTimeout(() => root.classList.remove('swap'), 140);
    offShut?.(); offShut = NC.onShutter ? NC.onShutter((id) => holdOff(id ?? [...pend.keys()][0] ?? 0)) : null;
    offThumb?.(); offThumb = NC.onThumb ? NC.onThumb((u) => (performance.now() - (shoot.at || -1e9) < 700 ? flyThumb(u) : setThumb(u))) : null;
    offMeter?.(); offMeter = NC.onMeter((med, hi, clip, p99) => { if (ncOn) { autoT.at = performance.now(); applyMeter(med, hi, clip, p99); } });
    caps = { torch: !!st.torch };
    hdrAvail = !!st.hdrAvail;
    if (st.evMax > st.evMin) caps.exposureCompensation = { min: st.evMin, max: st.evMax, step: st.evStep || 0.1 };
    zoomCaps = st.zoomMax > st.zoomMin ? { min: st.zoomMin, max: st.zoomMax, tele: st.tele > 1 ? r1(st.tele) : 0 } : null;
    zoom = st.zoom || 1;
    af = { ev: 0, lock: false, hold: false, thaw: 0, t: 0, st: '' }; autoT.bias = 0; focusEl.hidden = true; glDirty = true;
    root.querySelector('[data-a="torch"]').hidden = !caps.torch;
    renderZoom(); torch = false; syncBtns(); layout();
    pullFrames();
  }
  /** Bản Android: lấy khung hình nhỏ đều đặn cho đo sáng tự động / AI so dáng / màu ô Nâng cao. */
  async function pullFrames() {
    clearTimeout(snapT);
    if (!ncOn) return;
    const need = aiOn || adv;   // đo sáng tự động do Android tự làm
    if (need) {
      const img = await NC.snap(aiOn ? 384 : 160);
      if (img && ncOn) { nf?.img.close?.(); nf = { img, w: img.width, h: img.height }; } else img?.close?.();
    }
    if (ncOn) snapT = setTimeout(pullFrames, aiOn ? 120 : 1000);
  }
  /** Khung hình hiện tại để đo / phân tích: { img, w, h } hoặc null. */
  function curFrame() {
    if (NC) return nf;
    return video.readyState >= 2 && video.videoWidth ? { img: video, w: video.videoWidth, h: video.videoHeight } : null;
  }
  /** Tỉ lệ khung hình camera (đứng): bản Android lấy theo khung nhỏ, chưa có thì 3:4 (máy dọc) / 4:3 (máy ngang). */
  function camSize() {
    const f = curFrame();
    if (f) return [f.w, f.h];
    return innerHeight >= innerWidth ? [3, 4] : [4, 3];
  }
  let lensTxt = '';
  async function openLenses() {
    let list = [];
    try { list = await NC.lenses(); } catch (e) { deps.toast('Không đọc được thông tin ống kính', 2500); return; }
    const row = (l, sub) => `<div class="pc-row pc-cam"><b>${sub ? '└ ' : ''}Camera ${esc(l.id)} · ${esc(l.facing)}</b><span>${l.mm ? '≈ ' + l.mm + 'mm' : ''}${l.mp ? ' · ' + l.mp + 'MP' : ''}</span></div>`;
    let rows = '';
    for (const l of list) { rows += row(l, false); for (const p of l.physical || []) rows += row(p, true); }
    const zr = zoomCaps ? `<p class="pc-tip">Camera đang dùng phóng ${r1(zoomCaps.min)}x – ${r1(zoomCaps.max)}x. Máy tự chuyển ống góc rộng / chính / tele theo mức phóng; ống đã chụp ghi ở dòng dưới.</p>` : '';
    const sec = (v) => (Math.max(0, v || 0) / 1000).toFixed(2).replace('.', ',') + ' giây';
    const tm = lastMs ? `<p class="pc-tip">Ảnh vừa chụp (${lastMs.w}×${lastMs.h}${lastMs.lens ? ' · ống ' + lastMs.lens : ''}${lastMs.iso ? ' · ISO ' + lastMs.iso : ''}${lastMs.expo > 0 ? ' · ' + (lastMs.expo < 0.5 ? '1/' + Math.round(1 / lastMs.expo) : r1(lastMs.expo)) + ' giây' : ''}): bấm tới lúc cảm biến chụp ${sec(lastMs.wait)} · nhận ảnh ${sec(lastMs.shot)} · chờ lượt ${sec(lastMs.queue)} · áp màu và lưu ${sec(lastMs.proc)}${lastMs.enc != null ? ` (giải mã ${sec(lastMs.dec)}, GPU ${sec(lastMs.gpu)}, nén ${sec(lastMs.enc)}, ghi ${sec(lastMs.write)})` : ''}.${lastMs.fps ? ` Khung xem ${lastMs.fps} hình/giây.` : ''}</p>` : '';
    sheet.innerHTML = `<div class="cam-sheet-in"><div class="pc-head"><b>Ống kính máy cho STL dùng</b><button class="cam-ic" data-a="sheet-close" aria-label="Đóng">${ICON.close}</button></div><div class="pc-rows">${rows || '<p class="pc-tip">Không có thông tin.</p>'}${zr}${tm}<button class="cam-chip" data-a="lens-copy">Sao chép thông số</button></div></div>`;
    lensTxt = `STL ${deps.version || ''} · phóng ${JSON.stringify(zoomCaps)} · ${JSON.stringify(lastMs)}\n` + list.flatMap((l) => [l, ...(l.physical || [])]).map((l) => `#${l.id} ${l.facing} ${l.mm}mm ${l.mp}MP ${l.more || ''}`).join('\n');
    sheet.hidden = false;
  }
  async function setTorch(on) {
    if (ncOn) { await NC.torch(on); torch = on; syncBtns(); return; }
    try { await track.applyConstraints({ advanced: [{ torch: on }] }); torch = on; } catch { deps.toast('Máy không hỗ trợ bật đèn từ trình duyệt', 2500); }
    syncBtns();
  }
  function renderZoom() {
    const z = root.querySelector('.cam-zoom');
    if (!zoomCaps || !(zoomCaps.max > 1.4)) { z.innerHTML = ''; return; }
    // có ống tele riêng: nút đúng tiêu cự của ống đó (ảnh quang học, không cắt số)
    const tl = zoomCaps.tele;
    const opts = [zoomCaps.min < 0.9 ? zoomCaps.min : null, 1, tl && tl < 2.6 ? null : 2, tl || (zoomCaps.max >= 5 ? 5 : zoomCaps.max >= 3 ? 3 : null), (tl || 5) * 2].filter((v) => v != null && v >= zoomCaps.min && v <= zoomCaps.max);
    // Các nấc đứng yên; đang ở mức lẻ (chụm / kéo) thì nấc ngay dưới nó hiện số thật – cả thanh không giãn ra co vào.
    const key = opts.join();
    if (z.dataset.k !== key) { z.dataset.k = key; z.innerHTML = '<i class="cam-zi"></i>' + opts.map((v) => `<button data-a="zoom" data-z="${v}"></button>`).join(''); }
    let on = opts[0];
    for (const v of opts) if (zoom >= v - 0.05) on = v;
    for (const b of z.querySelectorAll('button')) {
      const v = +b.dataset.z, me = v === on, t = `<span>${r1(me ? zoom : v)}<small>×</small></span>`;
      b.classList.toggle('on', me); b.setAttribute('aria-pressed', String(me));
      if (b.innerHTML !== t) b.innerHTML = t;
      if (me) z.style.setProperty('--zx', b.offsetLeft + 'px');
    }
    zStops = opts;
  }
  let zStops = [], zScrub = false;
  /** Kéo ngang trên thanh phóng = phóng liên tục, rung nhẹ khi qua mỗi nấc. */
  function initZoom() {
    const z = root.querySelector('.cam-zoom'); let q = null;
    z.addEventListener('pointerdown', (e) => { zScrub = false; if (zoomCaps) q = { x: e.clientX, z0: zoom, id: e.pointerId }; });
    z.addEventListener('pointermove', (e) => {
      if (!q || e.pointerId !== q.id) return;
      const dx = e.clientX - q.x;
      if (!zScrub) { if (Math.abs(dx) < 10) return; zScrub = true; zRun++; z.classList.add('scrub'); z.setPointerCapture?.(e.pointerId); }
      const v = Math.max(zoomCaps.min, Math.min(zoomCaps.max, Math.round(q.z0 * 2 ** (dx / 64) * 10) / 10));
      if (v === zoom) return;
      if (zStops.some((s) => (zoom < s) !== (v < s))) buzz();
      pinchZoom(v);
    });
    const up = () => { q = null; z.classList.remove('scrub'); };
    z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    z.addEventListener('click', (e) => { if (zScrub) { zScrub = false; e.stopPropagation(); } }, true);
  }
  // chụm 2 ngón: phóng liên tục; gửi lệnh tối đa 1 lần / khung hình, lệnh mới nhất thắng
  let zBusy = false, zNext = null;
  async function pinchZoom(v) {
    zoom = v; renderZoom();
    if (zBusy) { zNext = v; return; }
    zBusy = true;
    try { if (ncOn) await NC.zoom(v); else await track?.applyConstraints({ advanced: [{ zoom: v }] }); } catch { /* bỏ qua */ }
    zBusy = false;
    if (zNext != null) { const n = zNext; zNext = null; pinchZoom(n); } else refresh();
  }
  let zRun = 0;   // lệnh phóng mới nhất thắng
  async function setZoom(v) {
    if (ncOn) {
      const from = zoom, run = ++zRun;
      zoom = v; renderZoom(); refresh();   // nút đổi ngay lúc chạm, không đợi máy
      // lướt tới mức mới trong ~0,2 giây thay vì nhảy bụp (có ống tele riêng thì phải dựng lại camera: đi thẳng)
      if (!zoomCaps?.tele && !calm() && Math.abs(Math.log(v / from)) > 0.1) {
        const t0 = performance.now(), D = 220;
        for (let t = 0; t < 1; ) {
          await new Promise(requestAnimationFrame);
          if (run !== zRun || !ncOn) return;
          t = Math.min(1, (performance.now() - t0) / D);
          if (t < 1) await NC.zoom(from * (v / from) ** (1 - (1 - t) ** 3));
        }
      }
      if (run !== zRun || !ncOn) return;
      const r = await NC.zoom(v);
      if (run === zRun && zoom === v && r?.zoom && Math.abs(r.zoom - v) > 0.05) { zoom = r.zoom; renderZoom(); refresh(); }
      return;
    }
    try { await track.applyConstraints({ advanced: [{ zoom: v }] }); zoom = v; } catch { /* bỏ qua */ }
    renderZoom(); refresh();
  }

  // ---------- cảm biến: độ chúc / ngửa + nghiêng ngang ----------
  // WebView có thể vẫn dọc khi người dùng khoá xoay màn hình.
  // Chỉ xoay nội dung nút. Khung ngắm và toạ độ lấy nét giữ nguyên.
  let iconAngle = 0, candidate = 0, since = 0;
  function setIcons(angle) {
    candidate = angle;
    if (angle === iconAngle) return;
    iconAngle = angle;
    root.style.setProperty('--icon-angle', angle + 'deg');
  }
  function orientIcons(x, y, now) {
    if (innerWidth > innerHeight) return setIcons(0);
    const ax = Math.abs(x), ay = Math.abs(y);
    if (Math.max(ax, ay) < 4.5 || Math.abs(ax - ay) < 1.6) {
      candidate = iconAngle;
      return;
    }
    const next = ax > ay ? Math.sign(x) * 90 : 0;
    if (candidate !== next) { candidate = next; since = now; }
    else if (now - since >= 110) setIcons(next);
  }
  function resetIcons() { setIcons(0); }
  function onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    if (Number.isFinite(g.x) && Number.isFinite(g.y))
      orientIcons(g.x * (/iPhone|iPad|iPod/.test(navigator.userAgent) ? -1 : 1), g.y, performance.now());
    const ang = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
    // quy về trục màn hình đang dùng (dọc / ngang)
    let gx = g.x * Math.cos(ang) + g.y * Math.sin(ang), gy = -g.x * Math.sin(ang) + g.y * Math.cos(ang), gz = g.z;
    if (!sens.ok && Math.abs(gy) > 3) sensSign = gy > 0 ? 1 : -1;   // Android: +9.8 khi cầm dọc; iOS ngược dấu
    gx *= sensSign; gy *= sensSign; gz *= sensSign;
    const pitch = Math.atan2(gz, Math.hypot(gx, gy)) * 180 / Math.PI;   // + = mặt màn hình ngửa lên → camera chúc xuống
    const roll = Math.atan2(gx, gy) * 180 / Math.PI;
    const k = sens.ok ? 0.06 : 1;   // lọc mạnh: cảm biến điện thoại rung liên tục
    sens.pitch = sens.pitch == null ? pitch : sens.pitch + (pitch - sens.pitch) * k;
    sens.roll = sens.roll == null ? roll : sens.roll + (roll - sens.roll) * k;
    sens.ok = true;
  }
  async function sensors(on) {
    if (on) {
      try { if (typeof DeviceMotionEvent?.requestPermission === 'function') await DeviceMotionEvent.requestPermission(); } catch { /* bỏ qua */ }
      if (root.hidden) return;
      addEventListener('devicemotion', onMotion);
      screen.orientation?.addEventListener?.('change', resetIcons);
    } else {
      removeEventListener('devicemotion', onMotion);
      screen.orientation?.removeEventListener?.('change', resetIcons);
      resetIcons();
    }
  }

  // ---------- vẽ lớp phủ ----------
  /** Ánh xạ khung dáng (tỉ lệ e.ratio) vào khung chụp: dáng có sẵn giữ tỉ lệ người, đặt giữa. */
  function mapper(e, W, H) {
    const R = W / H;
    if (e.t.user && Math.abs(R - e.ratio) < 0.02) return { x0: 0, y0: 0, w: W, h: H };
    if (R > e.ratio) { const w = H * e.ratio; return { x0: (W - w) / 2, y0: 0, w, h: H }; }
    const h = W / e.ratio; return { x0: 0, y0: (H - h) / 2, w: W, h };
  }
  function refresh() {
    if (!root) return;
    const W = frame.clientWidth, H = frame.clientHeight, e = eff();
    ov.setAttribute('viewBox', `0 0 ${W} ${H}`); live.setAttribute('viewBox', `0 0 ${W} ${H}`);
    let html = '';
    if (e) {
      const m = mapper(e, W, H);
      html += `<g transform="translate(${m.x0} ${m.y0})">${Sil.silhouetteSVG(e.sil, m.w, m.h)}</g>`;
      if (e.horizon != null && e.horizon > -0.2 && e.horizon < 1.2) {
        const y = m.y0 + Math.max(0.01, Math.min(0.99, e.horizon)) * m.h;
        html += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" class="cam-tgt"/><text x="${W - 8}" y="${y - 6}" text-anchor="end" class="cam-lab">chân trời mẫu${e.cam?.level ? ' · máy ' + esc(e.cam.level) : ''}</text>`;
      }
    }
    ov.innerHTML = html;
    syncBtns();
  }
  /** Mỗi khung hình: thước cân bằng, đường chân trời thật theo cảm biến, lời nhắc. */
  function tick() {
    raf = requestAnimationFrame(tick);
    if (!root || root.hidden) return;
    const W = frame.clientWidth, H = frame.clientHeight, e = eff();
    meterAuto(performance.now());
    if (NC) { if (glDirty) { glDirty = false; pushNative(); } } else drawGl();
    const msgs = [];
    if (sens.ok) {
      const pitch = sens.pitch;
      // chân trời thật theo độ chúc hiện tại và tiêu cự (đổi theo zoom); vẽ ngang (không theo độ nghiêng – quá nhạy)
      const long = Math.max(W, H, Math.min(W, H) * 4 / 3), f = F_LONG * long * zoom;
      const yh = Math.round(H / 2 - f * Math.tan(pitch * Math.PI / 180));
      const hz = live.querySelector('.cam-hz') || (() => { const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); l.setAttribute('class', 'cam-hz'); live.prepend(l); return l; })();
      hz.setAttribute('x1', 0); hz.setAttribute('x2', W); hz.setAttribute('y1', yh); hz.setAttribute('y2', yh);
      hz.style.display = e && yh > -40 && yh < H + 40 ? '' : 'none';
      // độ chúc so với dáng mẫu
      const tp = e?.cam?.pitch;
      meter.hidden = tp == null;
      if (tp != null) {
        const d = tp - pitch;   // + = cần chúc xuống thêm
        const clamp = (v) => Math.max(-30, Math.min(30, v));
        meter.querySelector('.cm-t').style.top = `${50 + clamp(tp) * 1.4}%`;
        meter.querySelector('.cm-c').style.top = `${50 + clamp(pitch) * 1.4}%`;
        meter.classList.toggle('ok', Math.abs(d) < 4);
        if (Math.abs(d) >= 4) { const v = Math.round(Math.abs(d) / 5) * 5 || 5; msgs.push(d > 0 ? `Chúc máy xuống ~${v}°` : `Ngửa máy lên ~${v}°`); }
      }
    } else { meter.hidden = true; }
    if (lastLive?.msgs?.length) msgs.push(...lastLive.msgs);
    const txt = msgs.slice(0, 2).join(' · ') || (lastLive?.score != null ? `Khớp dáng ${lastLive.score}% – bấm chụp!` : e?.cam && sens.ok ? 'Đúng góc máy ✓' : '');
    // đổi lời nhắc tối đa ~1 lần / 0,8 giây cho khỏi nhấp nháy
    const now = performance.now();
    if (txt !== hintTxt && now - hintAt > 800) { hintTxt = txt; hintAt = now; hint.textContent = txt; hint.hidden = !txt; }
    hint.classList.toggle('good', /✓|bấm chụp/.test(txt));
  }

  // ---------- AI so dáng trực tiếp ----------
  async function toggleAi() {
    if (aiOn) { aiOn = false; clearTimeout(aiTimer); lastLive = null; live.querySelector('.cam-skel')?.remove(); syncBtns(); return; }
    if (!(await deps.needPoseAi())) return;
    aiOn = true; syncBtns(); loopAi();
    if (!cur()) deps.toast('Chọn một dáng bên dưới để AI so', 2600);
  }
  async function loopAi() {
    if (!aiOn || !root || aiBusy) return;
    aiBusy = true;
    try {
      const fr = curFrame();
      if (!fr) return;
      const W = frame.clientWidth, H = frame.clientHeight, src = cropRect(fr.w, fr.h);
      const s = 384 / Math.max(src.w, src.h), cw = Math.max(8, Math.round(src.w * s)), ch = Math.max(8, Math.round(src.h * s));
      const cv = new OffscreenCanvas(cw, ch), cx = cv.getContext('2d');
      if (facing === 'user') { cx.translate(cw, 0); cx.scale(-1, 1); }
      cx.drawImage(fr.img, src.x, src.y, src.w, src.h, 0, 0, cw, ch);
      const det = await deps.detect(cv);
      const e = eff();
      let skel = '', res = null;
      if (det.people.length) {
        const p = Pose.fromDetection(det.people[0], cw, ch);
        skel = Pose.poseSVG(p, W, H, { ghost: true, labels: false });
        if (e?.pose) res = judge(e, p, W, H);
      } else res = { msgs: e ? ['Chưa thấy người trong khung'] : [], score: null };
      let g = live.querySelector('.cam-skel');
      if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'cam-skel'); live.append(g); }
      g.innerHTML = skel;
      lastLive = res;
    } catch (err) { console.warn('pose live', err); }
    finally { aiBusy = false; if (aiOn) aiTimer = setTimeout(loopAi, 120); }
  }
  /** So người trong khung với dáng mẫu: vị trí / cỡ trước, rồi tay chân. */
  function judge(e, p, W, H) {
    const m = mapper(e, W, H), J = Pose.J;
    const tp = (k) => [(m.x0 + e.pose.pts[k][0] * m.w) / W, (m.y0 + e.pose.pts[k][1] * m.h) / H];
    const cp = (k) => p.pts[k];
    const mid = (f, a, b) => [(f(a)[0] + f(b)[0]) / 2, (f(a)[1] + f(b)[1]) / 2];
    const tS = mid(tp, J.shL, J.shR), tH = mid(tp, J.hipL, J.hipR), cS = mid(cp, J.shL, J.shR), cH = mid(cp, J.hipL, J.hipR);
    const tl = Math.hypot(tS[0] - tH[0], (tS[1] - tH[1]) * H / W), cl = Math.hypot(cS[0] - cH[0], (cS[1] - cH[1]) * H / W);
    const msgs = [];
    const sc = cl / (tl || 1);
    if (sc < 0.82) msgs.push('Tiến lại gần hơn');
    else if (sc > 1.2) msgs.push('Lùi ra xa hơn');
    const dx = (cS[0] + cH[0]) / 2 - (tS[0] + tH[0]) / 2, dy = (cS[1] + cH[1]) / 2 - (tS[1] + tH[1]) / 2;
    if (Math.abs(dx) > 0.07) msgs.push(dx > 0 ? 'Lia máy sang phải' : 'Lia máy sang trái');
    else if (Math.abs(dy) > 0.08 && !msgs.length) msgs.push(dy > 0 ? 'Nâng khung lên (người đang thấp)' : 'Hạ khung xuống (người đang cao)');
    const c = Pose.compare(e.pose, p);
    for (const it of c.items) if (it.ok === false && msgs.length < 3) msgs.push(`${it.part}: ${it.text}`);
    return { msgs, score: c.score };
  }

  // ---------- chạm lấy nét / đo sáng ----------
  // Chạm: lấy nét + đo sáng tại điểm đó. Giữ ~0,6 giây: khoá nét và sáng (KHOÁ AE/AF). Sau khi chạm, kéo dọc để chỉnh bù sáng (☀).
  function initFocus() {
    let p0 = null, longT = 0, drag = false, ev0 = 0;
    const pts = new Map(); let pinch = null;
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const evCap = () => caps.exposureCompensation && caps.exposureCompensation.max > caps.exposureCompensation.min ? caps.exposureCompensation : null;
    frame.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, .cam-zoom')) return;
      if (drawer && drawer !== 'adv') { setDrawer(null); return; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && zoomCaps) { zRun++; clearTimeout(longT); p0 = null; drag = false; pinch = { d0: Math.max(20, dist()), z0: zoom }; return; }
      if (!e.isPrimary) return;
      p0 = { x: e.clientX, y: e.clientY, t: performance.now() }; drag = false; ev0 = af.ev;
      clearTimeout(longT);
      longT = setTimeout(() => { if (p0 && !drag) { const q = p0; p0 = null; focusAt(q.x, q.y, true); } }, 600);
    });
    frame.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const v = Math.max(zoomCaps.min, Math.min(zoomCaps.max, Math.round(pinch.z0 * dist() / pinch.d0 * 10) / 10));
        if (v !== zoom) pinchZoom(v);
        return;
      }
      if (!p0) return;
      const dx = e.clientX - p0.x, dy = e.clientY - p0.y;
      // kéo dọc khi đang có vòng lấy nét = chỉnh bù sáng
      if (!drag && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) && !focusEl.hidden && evCap()) { drag = true; clearTimeout(longT); frame.setPointerCapture?.(e.pointerId); }
      else if (!drag && Math.hypot(dx, dy) > 12) { clearTimeout(longT); p0 = null; return; }
      if (drag) {
        const c = evCap(), span = c.max - c.min, step = c.step || 0.1;
        const v = Math.max(c.min, Math.min(c.max, Math.round((ev0 - (dy / frame.clientHeight) * span * 1.2) / step) * step));
        if (v !== af.ev) { af.ev = v; setEv(v); }
        showFocus();
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pinch) { if (!pts.size) pinch = null; p0 = null; return; }
      clearTimeout(longT);
      if (p0 && !drag && performance.now() - p0.t < 600) focusAt(p0.x, p0.y, false);
      p0 = null; drag = false;
    };
    frame.addEventListener('pointerup', up);
    frame.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); if (!pts.size) pinch = null; clearTimeout(longT); p0 = null; drag = false; });
  }
  let evBusy = false, evNext = null;
  const evC = () => caps.exposureCompensation && caps.exposureCompensation.max > caps.exposureCompensation.min ? caps.exposureCompensation : null;
  /** v = bù sáng người dùng chọn; phần máy tự hạ khi vùng sáng cháy (autoT.bias ≤ 0) được cộng thêm ở đây. */
  async function setEv(v) {
    const c = evC();
    if (!c) return;
    v = Math.max(c.min, Math.min(c.max, v + (autoT.on ? autoT.bias : 0)));
    if (ncOn) { NC.ev(v); return; }
    if (evBusy) { evNext = v; return; }
    evBusy = true;
    try { await track?.applyConstraints({ advanced: [{ exposureCompensation: v }] }); } catch { /* bỏ qua */ }
    evBusy = false;
    if (evNext != null) { const n = evNext; evNext = null; setEv(n); }
  }
  /** Điểm trên màn hình → toạ độ 0..1 trong khung hình camera (tính phần cắt khi phủ khung và ảnh lật của camera trước). */
  function toVideo(cx, cy) {
    const b = frame.getBoundingClientRect(), [vw, vh] = NC ? camSize() : [video.videoWidth || 1, video.videoHeight || 1], r = cropRect(vw, vh);
    let fx = (cx - b.left) / b.width; const fy = (cy - b.top) / b.height;
    if (facing === 'user') fx = 1 - fx;
    return { x: Math.min(1, Math.max(0, (r.x + fx * r.w) / vw)), y: Math.min(1, Math.max(0, (r.y + fy * r.h) / vh)) };
  }
  async function focusAt(cx, cy, lock) {
    if (!track && !ncOn) return;
    const b = frame.getBoundingClientRect();
    focusEl.style.left = (cx - b.left) + 'px'; focusEl.style.top = (cy - b.top) + 'px';
    const me = af = { ev: lock ? af.ev : 0, lock: false, hold: false, thaw: 0, t: 0, st: ncOn || lock ? 'Đang lấy nét…' : '' };   // chỉ báo khoá khi máy đã làm xong; kết quả của lần chạm cũ bị bỏ
    focusEl.classList.remove('go'); void focusEl.offsetWidth; focusEl.classList.add('go');
    showFocus();
    buzz('tick');
    if (ncOn) {
      const pt = toVideo(cx, cy), job = NC.focus(pt.x, pt.y, lock);
      setEv(af.ev);
      const r = await job;
      if (me !== af || !ncOn || r?.cancelled) return;
      const ok = !!r?.focused;
      if (lock && (ok || r?.ae)) { af.lock = af.hold = true; af.st = ok && r.ae ? 'KHOÁ AE/AF' : ok ? 'KHOÁ NÉT' : 'KHOÁ SÁNG'; buzz('lock'); }
      else af.st = lock ? 'Chưa khoá được' : ok || r?.fixed ? '' : 'Chưa nét';
      showFocus(); return;
    }
    const fm = caps.focusMode || [], em = caps.exposureMode || [], pt = toVideo(cx, cy);
    const c = {};
    if (navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest) c.pointsOfInterest = [pt];
    if (fm.includes('single-shot')) c.focusMode = 'single-shot'; else if (fm.includes('continuous')) c.focusMode = 'continuous';
    if (em.includes('continuous')) c.exposureMode = 'continuous';
    if (evC()) c.exposureCompensation = Math.max(evC().min, Math.min(evC().max, af.ev + (autoT.on ? autoT.bias : 0)));
    try { await track.applyConstraints({ advanced: [c] }); } catch { try { if (c.pointsOfInterest) await track.applyConstraints({ advanced: [{ pointsOfInterest: [pt] }] }); } catch { /* máy không hỗ trợ */ } }
    if (!lock) return;
    // khoá: đợi máy lấy nét / đo sáng xong rồi giữ nguyên thông số hiện tại
    await new Promise((ok) => setTimeout(ok, 700));
    if (me !== af || !track) return;
    const st = track.getSettings?.() || {}, k = {};
    if (fm.includes('manual') && st.focusDistance != null) { k.focusMode = 'manual'; k.focusDistance = st.focusDistance; }
    if (em.includes('manual') && st.exposureTime) { k.exposureMode = 'manual'; k.exposureTime = st.exposureTime; if (st.iso) k.iso = st.iso; }
    if (!Object.keys(k).length) { deps.toast('Máy không cho khoá nét/sáng từ trình duyệt – chỉ lấy nét tại điểm chạm', 2500); af.st = ''; showFocus(); return; }
    try { await track.applyConstraints({ advanced: [k] }); } catch { if (me === af) { af.st = 'Chưa khoá được'; showFocus(); } return; }
    if (me !== af) return;
    af.lock = af.hold = true; af.st = k.focusMode && k.exposureMode ? 'KHOÁ AE/AF' : k.focusMode ? 'KHOÁ NÉT' : 'KHOÁ SÁNG'; buzz('lock'); showFocus();
  }
  function showFocus() {
    focusEl.hidden = false;
    focusEl.classList.toggle('lock', af.lock);
    const c = caps.exposureCompensation;
    focusEl.querySelector('.cf-sun').hidden = !(c && c.max > c.min);
    if (c && c.max > c.min) focusEl.querySelector('.cf-sun i').style.top = (100 - ((af.ev - c.min) / (c.max - c.min)) * 100) + '%';
    const evT = af.ev ? (af.ev > 0 ? '+' : '') + af.ev.toFixed(1) : '';
    focusEl.querySelector('.cf-lab').textContent = af.st && evT ? af.st + ' · ' + evT : af.st || evT;
    af.t = performance.now();
    clearTimeout(showFocus.t);
    // không khoá: mờ dần sau 3 giây; khoá: giữ (mờ nhẹ)
    showFocus.t = setTimeout(() => { if (af.lock) focusEl.classList.add('dim'); else focusEl.hidden = true; }, 3000);
    focusEl.classList.remove('dim');
  }

  // ---------- hẹn giờ ----------
  function shutter() {
    if (countT) { clearInterval(countT); countT = 0; countEl.hidden = true; deps.toast('Đã huỷ hẹn giờ', 1200); syncCount(); return; }
    if (!timer) { shoot(); return; }
    let n = timer;
    countEl.hidden = false; countEl.firstElementChild.textContent = n;
    buzz();
    countT = setInterval(() => {
      n--;
      if (n <= 0) { clearInterval(countT); countT = 0; countEl.hidden = true; syncCount(); shoot(); return; }
      countEl.firstElementChild.textContent = n; countEl.classList.remove('tick'); void countEl.offsetWidth; countEl.classList.add('tick');
      if (n <= 3) buzz();
    }, 1000);
    syncCount();
  }
  function syncCount() { root.querySelector('.cam-shutter').classList.toggle('counting', !!countT); }

  // ---------- chụp ----------
  /** Vùng video (px) đúng phần đang thấy trong khung (video phủ kín khung, cắt giữa). */
  function cropRect(vw, vh) {
    const R = frame.clientWidth / frame.clientHeight;
    if (vw / vh > R) { const w = vh * R; return { x: (vw - w) / 2, y: 0, w, h: vh }; }
    const h = vw / R; return { x: 0, y: (vh - h) / 2, w: vw, h };
  }
  let shooting = false, photoMax = null;
  async function shoot() {
    if ((!track && !ncOn) || shooting) return;
    shooting = true;
    // màn trập: khung xem nháy tối rất ngắn, nút nén lại rồi bật ra
    root.classList.remove('flash'); void root.offsetWidth; root.classList.add('flash');
    clearTimeout(shoot.t); shoot.t = setTimeout(() => root.classList.remove('flash'), 420);
    shoot.at = performance.now();
    if (ncOn && NC.shoot) return shootNative();
    holdOn('web');
    // màu lúc bấm: ảnh, tên file và thông số cùng theo bản này dù người dùng đổi màu trong lúc đang lưu
    const L = lookId, K = L ? tune.k / 100 : 0, ro = renderOpts(), on = tuned(), meta = shotMeta(false); let failed = false;
    try {
      let src = video, sw = video.videoWidth, sh = video.videoHeight;
      if (ncOn) {
        // ảnh đủ độ phân giải từ camera của máy (đã xoay đứng theo EXIF)
        src = await createImageBitmap(await NC.capture()); sw = src.width; sh = src.height;
      }
      if (!sw) throw new Error('camera chưa sẵn sàng');
      // ảnh tĩnh độ phân giải cao nếu máy hỗ trợ – có máy treo ở bước này nên chỉ chờ tối đa 3 giây
      if (!ncOn && typeof ImageCapture === 'function' && facing === 'environment') {
        try {
          const ic = new ImageCapture(track), opt = torch ? { fillLightMode: 'flash' } : {};
          if (!photoMax) photoMax = await Promise.race([ic.getPhotoCapabilities().catch(() => ({})), new Promise((ok) => setTimeout(() => ok({}), 1000))]);
          if (photoMax.imageWidth?.max) { opt.imageWidth = photoMax.imageWidth.max; if (photoMax.imageHeight?.max) opt.imageHeight = photoMax.imageHeight.max; }
          const blob = await Promise.race([ic.takePhoto(opt), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]);
          const bmp = await createImageBitmap(blob);
          if (Math.abs(bmp.width / bmp.height - sw / sh) < 0.05) { src = bmp; sw = bmp.width; sh = bmp.height; } else bmp.close?.();
        } catch { /* dùng khung hình video */ }
      }
      holdOff('web');   // đã có ảnh: rời máy được
      const r = cropRect(sw, sh), d = new Date(), z = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
      // 1) bản gốc (cắt đúng khung) – để mở trong trình sửa, chỉnh tiếp không mất chất lượng
      const ocv = document.createElement('canvas');
      ocv.width = Math.round(r.w); ocv.height = Math.round(r.h);
      const ocx = ocv.getContext('2d');
      if (facing === 'user') { ocx.translate(ocv.width, 0); ocx.scale(-1, 1); }
      ocx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, ocv.width, ocv.height);
      const orig = await new Promise((ok) => ocv.toBlob(ok, 'image/jpeg', 0.95));
      if (!orig) throw new Error('không tạo được ảnh');
      shots.push(new File([orig], `STL_${stamp}_goc.jpg`, { type: 'image/jpeg', lastModified: Date.now() })); metas.push(meta);
      // 2) bản đã áp màu + chỉnh như đang thấy → lưu ngay vào máy
      let out = orig;
      if (on) {
        try {
          const bmp = await createImageBitmap(orig);
          const rr = await capRenderer(bmp.width, bmp.height, L);
          if (Math.max(bmp.width, bmp.height) <= rr.maxTex) {
            rr.setImage(bmp, true);
            const tg = icamCfg(L) ? toneGrid(bmp) : null;   // Icam: lưới của chính ảnh chụp (như trình sửa)
            rr.setTone(tg);
            rr.render({ ...ro, tone: toneOpt(tg, L, K), view: glView(bmp.width, bmp.height, { x: 0, y: 0, w: bmp.width, h: bmp.height }, false) });
            out = await capR.cv.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
          }
          bmp.close?.();
        } catch (e) { console.warn('áp màu ảnh chụp', e); }
        failed = out === orig;
        if (!failed) out = new Blob([tagStl(new Uint8Array(await out.arrayBuffer()))], { type: 'image/jpeg' });   // đánh dấu ảnh đã qua STL
      }
      const okSave = await deps.save(out, `STL_${stamp}${L && !failed ? '_' + lookName(L) : ''}.jpg`);
      try {
        const tb = await createImageBitmap(out, { resizeWidth: 120, resizeQuality: 'medium' });
        const c = document.createElement('canvas'); c.width = tb.width; c.height = tb.height; c.getContext('2d').drawImage(tb, 0, 0); tb.close?.();
        thumb.style.backgroundImage = `url(${c.toDataURL('image/jpeg', 0.8)})`;
      } catch { /* bỏ qua ảnh nhỏ */ }
      if (src !== video) src.close?.();
      syncBtns();
      if (okSave !== false && failed) deps.toast('Đã lưu ảnh gốc, chưa áp được màu – chạm ảnh nhỏ ở góc để mở và áp lại', 4500);
      else if (okSave !== false) deps.toast(`Đã lưu ảnh vào ${deps.savePlace || 'máy'}`, 1800);
    } catch (e) { deps.toast('Chụp lỗi: ' + e.message, 3000); }
    finally { shooting = false; holdOff('web'); }
  }

  /** Bản Android: máy tự cắt, áp màu (GPU) và lưu vào Thư viện; web chỉ nhận bản gốc cho trình sửa + ảnh nhỏ. */
  async function shootNative() {
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}_${String(d.getMilliseconds()).padStart(3, '0')}`;
    const id = ++shotN;
    // chụp liên tiếp được ngay: Android xếp hàng xử lý, không cần chờ ảnh trước lưu xong
    setTimeout(() => { shooting = false; }, 90);
    holdOn(id);
    // Ảnh nhỏ bay về góc ngay lúc bấm (flyThumb từ khung đang thấy); lưu chạy ngầm, chỉ lên tiếng khi lỗi.
    // Đếm từ lúc bấm: chạm vào ảnh nhỏ / đóng máy ảnh ngay sau khi chụp vẫn mở đủ ảnh trong trình sửa.
    const S = shots, M = metas; origN++; syncBtns();
    const job = NC.shoot({ aspect: frame.clientWidth / frame.clientHeight, mirror: facing === 'user', id, name: `STL_${stamp}` });
    job.catch(() => {}).then(() => holdOff(id));   // xong hay lỗi đều chỉ kết thúc đúng ảnh này
    origQ = origQ.then(async () => {
      try {
        const r = await job, mm = revs.get(r.rev) || [NOLOOK, NOLOOK];   // đúng bản thông số Android đã áp cho ảnh này (chưa kịp nhận bản nào = ảnh trơn)
        const lk = r.colored && mm[0].lookId ? '_' + lookName(mm[0].lookId) : '';
        if (!r.saved && r.out) await deps.save(r.out, `STL_${stamp}${lk}.jpg`);
        if (!r.colored) deps.toast('Đã lưu ảnh gốc, chưa áp được màu – chạm ảnh nhỏ ở góc để mở và áp lại', 4500);
        if (!r.colored && r.thumb) setThumb(r.thumb);   // ảnh nhỏ cũng theo đúng ảnh đã lưu
        lastMs = r.ms;
        if (origN === 1 && !thumb.style.backgroundImage) setThumb(r.thumb);   // máy không chép được khung xem lúc bấm
        try { const b = await r.orig(); S.push(new File([b], `STL_${stamp}_goc.jpg`, { type: 'image/jpeg', lastModified: Date.now() })); M.push(mm[+!!r.ext]); }
        catch (e) { console.warn('đọc bản gốc', e); }
      } catch (e) { deps.toast('Chụp lỗi: ' + (e?.message || e), 3000); }
      origN--; if (S === shots) syncBtns();
    });
  }

  // ---------- dải dáng ----------
  function renderStrip() {
    const list = poses();
    const card = (t) => {
      const r = t?.ratio || 3 / 4, H = 54, W = Math.max(30, Math.round(H * Math.min(1, r)));
      const mini = t ? deps.miniSVG(t, W, H) : `<line x1="6" y1="6" x2="${W - 6}" y2="${H - 6}" stroke="rgba(255,255,255,.5)" stroke-dasharray="3 3"/>`;
      return `<button class="cam-pose ${(t?.id ?? null) === poseId ? 'on' : ''}" data-a="pose" data-id="${t?.id ?? ''}"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${mini}</svg><span>${esc(t ? t.ten : 'Không')}</span></button>`;
    };
    strip.innerHTML = `<button class="cam-pose cam-add" data-a="add">${ICON.add}<span>Thêm</span></button>` + card(null) + list.map(card).join('');
    strip.querySelector('.cam-pose.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  // ---------- bảng hướng dẫn ----------
  function openSheet() {
    const e = eff();
    if (!e) return;
    const dot = (s) => `<i class="pc-dot ${s === 'L' ? 'l' : s === 'R' ? 'r' : 'c'}"></i>`;
    let rows;
    if (guideTab === 'may') {
      rows = (e.cam ? Cam.cues(e.cam) : []).map((c) => `<div class="pc-row pc-cam"><b>${esc(c.part)}</b><span>${esc(c.text)}</span></div>`).join('');
      if (sens.ok) rows += `<div class="pc-row pc-cam"><b>Máy đang</b><span>${sens.pitch > 2 ? 'chúc ' + Math.round(sens.pitch) + '°' : sens.pitch < -2 ? 'ngửa ' + Math.round(-sens.pitch) + '°' : 'thẳng'}</span></div>`;
      rows += '<p class="pc-tip">Vạch xanh liền = chân trời thật theo cảm biến. Đưa nó trùng vạch đứt (chân trời của mẫu) là đúng góc chúc; rồi nâng / hạ máy cho vạch cắt người đúng chỗ như mẫu.</p>';
    } else {
      rows = e.steps.map(([s, part, text], i) => `<div class="pc-row"><em>${i + 1}</em><b>${dot(s)} ${esc(part)}</b><span>${esc(text)}</span></div>`).join('') || '<p class="pc-tip">Làm theo viền dáng.</p>';
      if (e.tip) rows += `<p class="pc-tip">💡 ${esc(e.tip)}</p>`;
    }
    sheet.innerHTML = `<div class="cam-sheet-in">
      <div class="pc-head"><div class="seg seg-sm pc-tabs"><button class="seg-btn" data-a="tab" data-t="mau" aria-selected="${guideTab === 'mau'}">Người mẫu</button><button class="seg-btn" data-a="tab" data-t="may" aria-selected="${guideTab === 'may'}">Người chụp</button></div>
      <button class="cam-ic" data-a="sheet-close" aria-label="Đóng">${ICON.close}</button></div>
      <div class="pc-rows">${rows}</div></div>`;
    sheet.hidden = false;
  }

  // ---------- bộ màu: xem trước trực tiếp bằng WebGL ----------
  function ensureGl() {
    if (gl) return gl;
    try { gl = new deps.Renderer(glCv, { preserve: false }); } catch (e) { console.warn('camera gl', e); gl = null; }
    return gl;
  }
  async function loadLut(id) {
    if (!id || lutsIn.has(id) || !ensureGl()) return;
    gl.addLut(id, await deps.lut(id), deps.LUT_N); lutsIn.add(id);
  }
  /** Đang có chỉnh màu (bộ màu / sáng / nhiệt độ)? Có thì vẽ bằng WebGL, không thì hiện thẳng video cho nhẹ máy. */
  const texOn = () => tex.soft > 0 || tex.glow > 0 || tex.grain > 0 || skinOpt() !== null;   // tông nền bật sẵn: không tính là đang dùng kết cấu
  const tuned = () => !!lookId || tune.tone !== 0 || tune.temp !== 0 || tune.color !== 0 || autoT.on || texOn() || tex.base > 0;
  /** Tông da cho bộ vẽ (đoán da theo màu, không AI) – cùng bảng tông với trình sửa. */
  function skinOpt() {
    const t = skin.tone !== 'off' && skin.k > 0 ? (deps.skinTones || []).find((x) => x.id === skin.tone && x.h != null) : null;
    return t ? { k: skin.k / 100, h: t.h * Math.PI / 180, hk: t.hk, c: t.c, l: t.l, ai: false } : null;
  }
  /** Tông (−100..100) → các chỉnh của bộ vẽ. Lên: sáng hơn, mở vùng tối, mềm. Xuống: tối hơn, vùng tối sâu, tương phản. */
  function toneAdjust(t) {
    if (t >= 0) return { exposure: 0.25 * t, shadows: 0.5 * t, highlights: -0.1 * t, contrast: -0.15 * t };
    return { exposure: 0.2 * t, shadows: 0.45 * t, highlights: 0, contrast: -0.3 * t };
  }
  /** Chỉnh cơ bản của người dùng (chưa gồm phần riêng của bộ màu). */
  function baseAdjust() {
    const t = toneAdjust(tune.tone);
    return { ...t, exposure: t.exposure + autoT.ex, highlights: t.highlights + autoT.hi, temperature: tune.temp, saturation: Math.round(tune.color * 0.6) };
  }
  const renderOpts = () => ({
    lutId: lookId, intensity: lookId ? tune.k / 100 : 0,
    adjust: { ...deps.adjust(lookId, lookId ? tune.k / 100 : 0, baseAdjust()), ...tex },
    skinGuard: tune.guard ? 1 : 0, skin: skinOpt(),
    outSRGB: true, tone: toneOpt(),
  });
  // ---------- Icam: lưới theo vùng của khung đang thấy (js/icam.js) – bản Android tự tính trên GPU ----------
  let camTone = { grid: null, at: 0 };
  const icamCfg = (id = lookId) => (id && deps.looks().find((l) => l.id === id)?.icam) || null;
  function toneOpt(grid = camTone.grid, id = lookId, k = id ? tune.k / 100 : 0) {
    const cfg = icamCfg(id);
    if (!cfg || !grid) return null;
    return { ...icamParams(grid, cfg, k), people: 0 };   // máy ảnh chưa chạy AI: không có lớp người
  }
  // ---------- sáng tự động ----------
  // Camera mặc định của máy nâng vùng giữa (~+0,5 EV) bằng đường cong tông riêng; luồng camera cho trình duyệt thì không.
  // Đo trung vị độ sáng của khung đang thấy rồi nâng vùng giữa về ~0,58, đồng thời nén vùng sáng để không cháy.
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  function meterAuto(now) {
    const fr = NC ? null : curFrame();
    if (!autoT.on || now - autoT.at < 400 || !fr) return;
    autoT.at = now;
    const r = cropRect(fr.w, fr.h);
    if (!meterCv) { meterCv = document.createElement('canvas'); meterCv.width = 48; meterCv.height = 64; }
    const g = meterCv.getContext('2d', { willReadFrequently: true });
    g.drawImage(fr.img, r.x, r.y, r.w, r.h, 0, 0, 48, 64);
    const d = g.getImageData(0, 0, 48, 64).data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) hist[(d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8]++;
    let n = 0, med = -1, hi = -1, p99 = 1; const all = d.length / 4;
    for (let i = 0; i < 256; i++) { n += hist[i]; if (med < 0 && n >= all / 2) med = i / 255; if (hi < 0 && n >= all * 0.9) hi = i / 255; if (n >= all * 0.99) { p99 = i / 255; break; } }
    let clip = 0; for (let i = 250; i < 256; i++) clip += hist[i];
    applyMeter(Math.max(0, med), Math.max(0, hi), clip / all, p99);
  }
  /** Trung vị độ sáng (0..1) → mức nâng sáng tự động (bản Android: Android tự đo, gửi lên mỗi ~0,4 giây). */
  function applyMeter(med, top, clip, p99) {
    if (!autoT.on || med == null || (af.hold && performance.now() > af.thaw)) return;
    // Vùng sáng cháy ngay trong luồng camera (máy đo sáng theo vùng giữa): hạ phơi sáng thật của cảm biến từng nấc 1/3 EV
    // để giữ chi tiết vùng sáng, rồi nâng lại vùng giữa bằng số (có vai mềm, không cháy). Hết cháy thì trả dần về 0.
    const now = performance.now();
    if (clip != null && !af.lock && evC() && now - autoT.bt > 700) {
      let b = autoT.bias;
      if (clip > 0.02) b = Math.max(-1.5, Math.max(evC().min - af.ev, b - 1 / 3));
      else if (clip < 0.004 && p99 < 0.9) b = Math.min(0, b + 1 / 3);
      if (Math.abs(b - autoT.bias) > 0.01) { autoT.bias = b; autoT.bt = now; setEv(af.ev); }
    }
    // Tông nền đã nâng vùng giữa: đo trên độ sáng SAU tông nền để không nâng hai lần (cháy sáng, lệch màu ở cạnh)
    const kb = (tex.base || 0) / 100;
    const bt = (v) => { if (!(kb > 0)) return v; let L = 1 - (1 - v) ** (1 + 0.3 * kb); L += (L * L * (3 - 2 * L) - L) * 0.22 * kb; const q = Math.max(0, Math.min(1, (v - 0.62) / 0.33)), p = 0.7 * q * q * (3 - 2 * q); L += (v - L) * p; return L; };
    med = bt(med);
    const ev = Math.max(0, Math.min(0.8 - autoT.bias, Math.log2(lin(0.58) / Math.max(1e-3, lin(med)))));
    // cảnh tối hẳn (đêm) thì nâng ít lại cho đỡ nhiễu
    const evS = med < 0.12 ? ev * 0.5 : ev;
    // cảnh sáng màu (tường trắng, đồ inox…): máy đo sáng kéo vùng trắng về xám → nâng theo vùng sáng nhất (10% sáng nhất ≈ trắng),
    // phần nâng này không nén vùng sáng (để trắng ra trắng)
    const evT = top == null ? 0 : Math.max(0, Math.min(0.6, Math.log2(lin(0.86) / Math.max(1e-3, lin(bt(top))))));
    let ex = Math.max(evS, med > 0.3 ? evT : 0) * 50, hi = -Math.min(45, evS * 55);
    // Icam tự cân sáng tối theo vùng (lưới + độ sáng chung) → ở đây chỉ trả lại đúng phần phơi sáng cảm biến đã hạ,
    // không nâng/nén thêm (nén hai lần làm tường phẳng, mất vòng chuyển sáng – tối của ánh sáng)
    if (icamCfg()) { ex = -autoT.bias * 50; hi = 0; }
    const k = Math.abs(ex - autoT.ex) > 15 ? 0.6 : 0.3;
    const nx = autoT.ex + (ex - autoT.ex) * k, nh = autoT.hi + (hi - autoT.hi) * k;
    if (Math.max(Math.abs(nx - autoT.ex), Math.abs(nh - autoT.hi)) > 0.3) { autoT.ex = nx; autoT.hi = nh; glDirty = true; }
  }
  /** Đang khoá mà người dùng đổi màu / bật tắt Auto: cho tông tự cân lại một nhịp rồi giữ tiếp. */
  function toneThaw() { af.thaw = performance.now() + 1500; }
  let lookSeq = 0;   // chọn màu mới: kết quả nạp của lần chọn trước không được đổi gì nữa
  async function setLook(id) {
    const seq = ++lookSeq;
    if (id !== lookId) { tune.k = 100; toneThaw(); }
    lookId = id; save();
    for (const c of root.querySelectorAll('.cam-look')) c.classList.toggle('on', (c.dataset.id || null) === id);
    if (drawer === 'mau') root.querySelector('.cam-look.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    syncBtns();
    if (id && !NC) {   // bản Android nạp bảng màu ở pushNative
      try { await loadLut(id); } catch (e) { if (seq === lookSeq) lookFail(); return; }
      if (seq !== lookSeq) return;
    }
    glDirty = true;
    if (NC) { pushNative(); syncAdv(); return; }
    const on = tuned() && !!ensureGl();
    glCv.hidden = !on; video.classList.toggle('under', on);
    syncAdv();
  }
  function lookFail() { deps.toast('Không nạp được bộ màu', 2500); setLook(null); }
  /** Đang kéo ô XY / thanh trượt: gom mọi lần di tay trong một khung hình thành một lần đẩy thông số (không ghi bộ nhớ, không dựng lại nút). */
  let tuneRaf = 0;
  function tuneLive() {
    if (tuneRaf) return;
    tuneRaf = requestAnimationFrame(() => {
      tuneRaf = 0; glDirty = true;
      if (NC) pushNative();
      else { const on = tuned() && !!ensureGl(); glCv.hidden = !on; video.classList.toggle('under', on); }
    });
  }
  /** Vùng video đang thấy, theo hệ toạ độ của bộ vẽ (gốc ở giữa ảnh). */
  function glView(vw, vh, r = cropRect(vw, vh), flipH = facing === 'user') {
    return { origin: [r.x - vw / 2, r.y - vh / 2], size: [r.w, r.h], ori: [vw, vh], theta: 0, k: 0, flip: flipH };
  }
  // chỉ vẽ lại khi camera có khung hình mới hoặc thông số màu đổi (không đẩy cùng một khung lên GPU nhiều lần)
  let newFrame = true, glDirty = true;
  function watchFrames() {
    if (!video.requestVideoFrameCallback) return;
    const cb = () => { newFrame = true; if (stream) video.requestVideoFrameCallback(cb); };
    video.requestVideoFrameCallback(cb);
  }
  function drawGl() {
    if (!gl || glCv.hidden || video.readyState < 2) return;
    if (video.requestVideoFrameCallback && !newFrame && !glDirty) return;
    newFrame = false; glDirty = false;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = frame.clientWidth, H = frame.clientHeight;
    const s = Math.min(dpr, 1280 / Math.max(W, H));
    const cw = Math.round(W * s), ch = Math.round(H * s);
    if (glCv.width !== cw || glCv.height !== ch) { glCv.width = cw; glCv.height = ch; }
    gl.setFrame(video, true);
    const now0 = performance.now();
    if (icamCfg() && (!camTone.grid || now0 - camTone.at > 350)) {
      try { camTone = { grid: toneGrid(video, 32), at: now0 }; gl.setTone(camTone.grid); } catch (e) { camTone.at = now0; }
    }
    gl.render({ ...renderOpts(), view: glView(vw, vh) });
    // màu cho ô Nâng cao lấy từ khung xem (vài lần mỗi giây là đủ)
    const now = performance.now();
    if (pad && adv && now - padT > 1000) { padT = now; pad.setSource(glCv); }
  }
  /** Bộ màu: thẻ ảnh nhỏ (vẽ từ khung đang thấy mỗi lần mở ngăn kéo) + tên. */
  const TW = 108, TH = 144;
  function renderLooks() {
    const el = root.querySelector('.cam-looks'), list = deps.looks();
    const card = (l) => `<button class="cam-look ${(l?.id ?? null) === lookId ? 'on' : ''}" data-a="look" data-id="${esc(l?.id ?? '')}"><canvas width="${TW}" height="${TH}"></canvas><span>${esc(l ? l.ten : 'Gốc')}</span></button>`;
    el.innerHTML = card(null) + list.map(card).join('');
  }
  /** Mở / đóng ngăn kéo Màu hoặc Dáng (chỉ một cái mở một lúc; mở thì đóng ô Nâng cao). */
  function setDrawer(d) {
    drawer = d || null;
    const a = drawer === 'adv';
    if (a !== adv) { adv = a; save(); }
    syncAdv();
    root.classList.toggle('cam-dz-on', !!drawer); moreOpen(false);
    const el = drawer && root.querySelector(drawer === 'mau' ? '.cam-looks .cam-look.on' : '.cam-poses .cam-pose.on');
    el?.scrollIntoView({ inline: 'center', block: 'nearest' });
    if (drawer === 'mau') drawThumbs();
    if (drawer === 'tex') syncTex();
  }
  /** Hàng công cụ (giữa ảnh và nút chụp) đổi theo ngăn kéo: Màu → thanh cường độ, Dáng → Lật / Cách tạo dáng.
   *  Ngăn kéo chỉ còn một dải thẻ nên vừa khoảng trống dưới nút chụp. */
  function syncDk() {
    const dk = root.querySelector('.cam-dk'); if (!dk) return;
    // thanh cường độ luôn giữ chỗ trong ngăn Màu (chọn Gốc thì mờ đi) – ngăn kéo không co giãn khi bật / tắt bộ màu
    const showK = drawer === 'mau', showD = drawer === 'dang' && !!cur();
    const dt = root.querySelector('.cam-dtools');
    dk.hidden = !showK; dt.hidden = !showD; dk.classList.toggle('off', !lookId);
    root.querySelector('.cam-k2').classList.toggle('off', !lookId);
    if (!kS2) kS2 = slider01(root.querySelector('.cam-k2'), { onInput: (v) => { tune.k = v; syncDk(); tuneLive(); }, onEnd: () => save() });
    kS2.set(lookId ? tune.k : 0);
    root.querySelector('.cam-kv2').textContent = lookId ? tune.k + '%' : '–';
  }
  /** Ngăn Kết cấu: chọn mục (Tông nền / Mịn da / Toả sáng / Hạt phim / Tông da) → một thanh độ mạnh; dải màu da để chọn tông. */
  function syncTex() {
    if (!root) return;
    const box = root.querySelector('.cam-skins');
    if (!box.childElementCount) {
      box.innerHTML = (deps.skinTones || []).map((t) => `<button class="cam-sk" data-a="skin" data-id="${t.id}">${t.sw ? `<i style="background:${t.sw}"></i>` : '<i class="off"></i>'}<span>${t.id === 'off' ? 'Không' : t.ten}</span></button>`).join('');
    }
    const val = (k) => (k === 'skin' ? (skin.tone !== 'off' ? skin.k : 0) : tex[k]);
    for (const c of root.querySelectorAll('.cam-tx')) {
      const k = c.dataset.k, v = val(k);
      c.setAttribute('aria-selected', String(k === txSel));
      c.querySelector('b').textContent = v > 0 && !(k === 'base' && v === 100) ? String(v) : '';
    }
    for (const c of box.querySelectorAll('.cam-sk')) c.classList.toggle('on', c.dataset.id === skin.tone);
    box.classList.toggle('show', txSel === 'skin');
    if (!kS3) kS3 = slider01(root.querySelector('.cam-k3'), {
      onInput: (v) => { if (txSel === 'skin') skin.k = v; else tex[txSel] = v; syncTexVals(); tuneLive(); },
      onEnd: () => { save(); setLook(lookId); },
      dbl: () => (txSel === 'base' ? 100 : 0),
    });
    const off = txSel === 'skin' && skin.tone === 'off';
    root.querySelector('.cam-k3').classList.toggle('off', off);
    kS3.set(off ? 0 : txSel === 'skin' ? skin.k : tex[txSel]);
    syncTexVals();
  }
  function syncTexVals() {
    const off = txSel === 'skin' && skin.tone === 'off';
    root.querySelector('.cam-kv3').textContent = off ? '–' : String(txSel === 'skin' ? skin.k : tex[txSel]);
    for (const c of root.querySelectorAll('.cam-tx')) {
      const k = c.dataset.k, v = k === 'skin' ? (skin.tone !== 'off' ? skin.k : 0) : tex[k];
      c.querySelector('b').textContent = v > 0 && !(k === 'base' && v === 100) ? String(v) : '';
    }
    root.querySelector('.cam-mode[data-d="tex"]').classList.toggle('act', texOn());
  }
  /** Ảnh xem trước của từng bộ màu, vẽ từ một khung hình đang thấy (một lần mỗi lần mở ngăn kéo). */
  let thumbAgain = false;
  async function drawThumbs() {
    if (drawer !== 'mau' || !deps.Renderer) return;
    if (thumbBusy) { thumbAgain = true; return; }   // đóng rồi mở lại lúc lượt trước chưa xong
    thumbBusy = true;
    let bmp = null;
    try {
      // khung đầu tiên tới trễ (Android chỉ bắt đầu lấy khung khi được hỏi; web thì video chưa chạy) → hỏi lại tới khi có
      for (let i = 0; i < 12 && !bmp; i++) {
        if (i) await new Promise((ok) => setTimeout(ok, 150));
        if (drawer !== 'mau' || root.hidden) return;
        if (NC) bmp = ncOn ? await NC.snap(320).catch(() => null) : null;
        else if (video.readyState >= 2 && video.videoWidth) bmp = await createImageBitmap(video).catch(() => null);
      }
      // máy không cho lấy khung (chỉ chạy được 2 luồng camera): dùng ảnh mẫu, không để thẻ trống
      if (!bmp) bmp = await createImageBitmap(await (await fetch('assets/sample-thumb.jpg')).blob());
      const bw = bmp.width, bh = bmp.height, R = TW / TH;
      const c = bw / bh > R ? { x: (bw - bh * R) / 2, y: 0, w: bh * R, h: bh } : { x: 0, y: (bh - bw / R) / 2, w: bw, h: bw / R };
      if (!thumbR) { const cv = new OffscreenCanvas(TW, TH); thumbR = { cv, r: new deps.Renderer(cv, { preserve: true }), luts: new Set() }; }
      const { r } = thumbR;
      r.setImage(bmp, true);
      const flipH = !ncOn && facing === 'user', base = baseAdjust();
      const tg = deps.looks().some((l) => l.icam) ? toneGrid(bmp, 24) : null;
      r.setTone(tg);
      for (const b of root.querySelectorAll('.cam-look')) {
        if (drawer !== 'mau') break;
        const id = b.dataset.id || null;
        if (id && !thumbR.luts.has(id)) { r.addLut(id, await deps.lut(id), deps.LUT_N); thumbR.luts.add(id); }
        r.render({ lutId: id, intensity: id ? 1 : 0, adjust: deps.adjust(id, id ? 1 : 0, base), skinGuard: tune.guard ? 1 : 0, outSRGB: true, view: glView(bw, bh, c, flipH), tone: toneOpt(tg, id, 1) });
        b.querySelector('canvas').getContext('2d').drawImage(thumbR.cv, 0, 0);
        await new Promise((ok) => requestAnimationFrame(ok));   // không giật khung xem
      }
    } catch (e) { console.warn('ảnh xem trước bộ màu', e); }
    finally { bmp?.close?.(); thumbBusy = false; if (root.hidden || drawer !== 'mau') thumbAgain = false; else if (thumbAgain) { thumbAgain = false; drawThumbs(); } }
  }
  // ---------- Nâng cao: ô XY (ngang = cường độ màu, dọc = độ sáng) + nhiệt độ ----------
  function buildAdv() {
    if (pad || !deps.XYPad) return;
    pad = new deps.XYPad(root.querySelector('.cam-adv-pad'), {
      def: [0.5, 0.5],
      // ngang = Màu (nhạt ↔ đậm) · dọc = Tông (sâu, tương phản ↔ sáng, mềm); giữa = chuẩn
      onInput: (x, y) => { tune.color = Math.round(x * 200 - 100); tune.tone = Math.round(y * 200 - 100); syncAdvText(); tuneLive(); },
      onEnd: () => save(),
      onReset: () => { tune.color = 0; tune.tone = 0; save(); syncAdv(); setLook(lookId); },
    });
    tempS = new deps.TempSlider(root.querySelector('.cam-adv-temp'), {
      onInput: (v) => { tune.temp = v; syncAdvText(); tuneLive(); },
      onEnd: () => save(),
    });
    kS = slider01(root.querySelector('.cam-k'), {
      onInput: (v) => { tune.k = v; syncAdvText(); tuneLive(); },
      onEnd: () => save(),
    });
  }
  /** Thanh 0..100 gọn (cường độ bộ màu): kéo / chạm, chạm đúp = 100. */
  function slider01(host, o) {
    let id = null, last = 0;
    const val = (e) => { const r = host.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100); };
    const emit = (v) => { if (v === api.v) return; api.set(v); o.onInput(v); };
    host.addEventListener('pointerdown', (e) => {
      if (id !== null || host.classList.contains('off')) return; id = e.pointerId; host.setPointerCapture(id); e.preventDefault();
      const now = performance.now(); if (now - last < 300) { last = 0; emit((typeof o.dbl === 'function' ? o.dbl() : o.dbl) ?? 100); o.onEnd(); return; } last = now;
      host.classList.add('active'); emit(val(e));
    });
    host.addEventListener('pointermove', (e) => { if (e.pointerId === id) emit(val(e)); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; host.classList.remove('active'); o.onEnd(); };
    host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
    const api = { v: -1, set(v) { api.v = v; host.style.setProperty('--v', v / 100); host.setAttribute('aria-valuenow', String(v)); } };
    return api;
  }
  function syncAdvText() {
    const sg = (v) => (v > 0 ? '+' : '') + v;
    root.querySelector('.cam-adv-tag').textContent = `Màu ${sg(tune.color)} · Tông ${sg(tune.tone)}`;
    root.querySelector('.cam-adv-tv').textContent = sg(tune.temp);
    const name = lookId ? (deps.looks().find((l) => l.id === lookId)?.ten || lookId) : 'Gốc';
    const parts = [];
    if (tune.color) parts.push((tune.color > 0 ? 'Đậm ' : 'Nhạt ') + Math.abs(tune.color));
    if (tune.tone) parts.push((tune.tone > 0 ? 'Sáng ' : 'Sâu ') + Math.abs(tune.tone));
    root.querySelector('.cam-adv-k').textContent = parts.length ? `${name} · ${parts.join(' · ')}` : name;
    root.querySelector('.cam-kv').textContent = lookId ? tune.k + '%' : '–';
  }
  function syncAdv() {
    syncBtns();
    syncDk();
    if (!adv) return;
    buildAdv();
    root.querySelector('[data-a="guard"]').setAttribute('aria-pressed', String(tune.guard));
    pad?.set((tune.color + 100) / 200, (tune.tone + 100) / 200);
    pad?.setDisabled?.(false);
    tempS?.set(tune.temp);
    kS?.set(lookId ? tune.k : 0);
    root.querySelector('.cam-k').classList.toggle('off', !lookId);
    syncAdvText();
    padT = 0; glDirty = true;
    if (NC && pad && nf) { const c = document.createElement('canvas'); c.width = 96; c.height = 72; c.getContext('2d').drawImage(nf.img, 0, 0, 96, 72); pad.setSource(c); }
    else if (glCv.hidden && pad && video.videoWidth) { const c = document.createElement('canvas'); c.width = 96; c.height = 72; c.getContext('2d').drawImage(video, 0, 0, 96, 72); pad.setSource(c); }
  }
  // ---------- bản Android: gửi màu cho khung xem native ----------
  // Android chạy đúng công thức chỉnh cơ bản của bộ vẽ (shader) → mỗi lần kéo chỉ gửi vài con số; bảng màu của bộ màu
  // (đúng ảnh LUT mà bản web dùng) chỉ gửi một lần khi đổi bộ màu.
  // Mỗi lần đẩy có một số bản: Android trả lại số bản đã áp cho từng ảnh → tên file, thông số mở trong trình sửa luôn khớp với ảnh.
  // Bảng màu mới còn đang nạp thì chưa gửi gì: khung xem (và ảnh chụp) giữ trọn màu cũ tới khi đổi được cả bảng lẫn thông số cùng lúc.
  let revN = 0, lutJob; const revs = new Map();
  const lookName = (id) => (id || '').replace(/[^\w.-]/g, '');
  function nativeState() {
    const o = renderOpts(), a = o.adjust, sk = o.skin, rev = ++revN;
    revs.set(rev, [shotMeta(false), shotMeta(true)]); revs.delete(rev - 900);
    return { rev, look: lookName(lookId), apply: tuned(),
      exposure: a.exposure, contrast: a.contrast, highlights: a.highlights, shadows: a.shadows, saturation: a.saturation, temperature: a.temperature, guard: o.skinGuard, k: o.intensity,
      soft: a.soft || 0, glow: a.glow || 0, grain: a.grain || 0, base: a.base || 0,
      skinK: sk ? sk.k : 0, skinH: sk ? sk.h : 0, skinHk: sk ? sk.hk : 0, skinC: sk ? sk.c : 1, skinL: sk ? sk.l : 0,
      // Icam: Android tự đo lưới theo vùng + độ sáng chung, chỉ cần cấu hình của bộ màu
      ...icamNative() };
  }
  async function pushNative() {
    if (!ncOn) return;
    const id = lookId;
    if (ncLook === id) { NC.state(nativeState()); return; }
    if (!id) { ncLook = id; NC.state({ lut: null, ...nativeState() }); return; }
    if (lutJob === id) return;   // đang nạp: nạp xong tự gửi thông số mới nhất
    lutJob = id;
    try {
      const rgba = await deps.lut(id), n = deps.LUT_N, rgb = new Uint8Array(n * n * n * 3);
      for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
      if (!ncOn || lookId !== id) return;   // đã chọn màu khác
      ncLook = id; NC.state({ lut: { rgb, n }, ...nativeState() });
    } catch (e) { console.warn('bảng màu khung xem', e); if (ncOn && lookId === id) lookFail(); }
    finally { if (lutJob === id) lutJob = undefined; }
  }
  function icamNative() {
    const cfg = icamCfg(), k = lookId ? tune.k / 100 : 0;
    const mode = cfg?.v === 1 ? 1 : 0, cs = castFor(mode);
    return { icam: cfg ? (cfg.tone ?? 1) * k : 0, icomp: cfg?.comp ?? 0.3, iwb: cfg?.wb ?? (mode ? 0.5 : 0.4), ivib: 1, icu: cs[0], icv: cs[1], it: 0, imode: mode };
  }
  /** Bộ vẽ dùng chung để xuất ảnh chụp (giữ một ngữ cảnh WebGL, không tạo mới mỗi lần). */
  async function capRenderer(w, h, id) {
    if (!capR) capR = { cv: new OffscreenCanvas(8, 8) };
    if (!capR.r) { capR.r = new deps.Renderer(capR.cv, { preserve: true }); capR.luts = new Set(); }
    capR.cv.width = w; capR.cv.height = h;
    if (id && !capR.luts.has(id)) { capR.r.addLut(id, await deps.lut(id), deps.LUT_N); capR.luts.add(id); }
    return capR.r;
  }

  // ---------- mở / đóng ----------
  async function open() {
    if (!NC && !navigator.mediaDevices?.getUserMedia) { deps.toast('Trình duyệt không cho dùng camera', 3000); return; }
    if (!root) build();
    shots = []; metas = []; thumb.style.backgroundImage = ''; root.hidden = false; sheet.hidden = true;
    document.body.classList.add('cam-open');
    if (!history.state?.stlCam) history.pushState({ stlCam: 1 }, '');
    root.classList.toggle('native-cam', !!NC); document.documentElement.classList.toggle('cam-native', !!NC);
    renderStrip(); renderLooks(); syncBtns(); layout();
    sensors(true); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
    await start();
    await setLook(lookId);
    syncAdv();
  }
  function close(pop = false) {
    if (root?.hidden) return;
    if (!pop && history.state?.stlCam) history.back();   // bỏ trạng thái máy ảnh khỏi lịch sử (Back lần sau không mở lại)
    if (countT) { clearInterval(countT); countT = 0; countEl.hidden = true; syncCount(); }
    aiOn = false; clearTimeout(aiTimer); lastLive = null;
    stopStream(); sensors(false); cancelAnimationFrame(raf);
    if (root) root.hidden = true;
    document.body.classList.remove('cam-open'); document.documentElement.classList.remove('cam-native');
    if (shots.length || origN) {
      // mỗi ảnh mở lại với đúng bộ màu / chỉnh của lúc chụp ảnh đó
      const f = shots, m = metas; shots = []; metas = [];
      const give = () => { if (f.length) deps.onPhotos(f, m); };
      if (origN) { deps.toast('Đang lưu nốt ảnh…', 1500); origQ.then(give); } else give();   // còn bản gốc đang đọc thì chờ nốt
    }
  }
  const NOLOOK = { lookId: null, k: 100, adjust: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, temperature: 0, soft: 0, glow: 0, grain: 0, base: 0 }, skin: null };
  /** Thông số lúc bấm chụp (bộ màu, cường độ, chỉnh, kết cấu, tông da) – gắn theo từng ảnh. */
  function shotMeta(ext) {
    const a = baseAdjust(), r = (v) => Math.round(v || 0);
    return { lookId, k: tune.k, adjust: { exposure: r(a.exposure), contrast: r(a.contrast), highlights: r(a.highlights), shadows: r(a.shadows), saturation: r(a.saturation), temperature: r(a.temperature), ...tex, ...(ext ? { base: 0 } : {}) }, skin: skinOpt() ? { ...skin } : null };
  }
  function finish() { if (shots.length || origN) close(); }
  return { open, close, get isOpen() { return !!root && !root.hidden; } };
}
