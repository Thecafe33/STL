// STL – See The Light · điều khiển giao diện
import { Renderer, DEFAULT_ADJUST } from './gl.js';
import { matchLut, crispness, regionStatsOf, regionCurves } from './colormatch.js';
import * as Fit from './lutfit.js';
import { decode, shrink, detectColorSpace, injectIcc, fileName, readCamera, isPocket, tagStl } from './image-io.js';
import { RATIOS, oriSize, rotatedHalf, inside, fit, maxRect } from './geom.js';
import { Dial, spoken } from './ui/dial.js';
import { markSVG, starSVG } from './mark.js';
import { XYPad, TempSlider } from './ui/xypad.js';
import { LensRuler, depthHist } from './ui/lensruler.js';
import * as AI from './ai/segment.js';
import * as Touch from './ai/touch.js';
import * as Comp from './compose.js';
import * as Pose from './pose.js';
import * as Sil from './silhouette.js';
import * as AIPose from './ai/pose.js';
import * as Cam from './camera.js';
import { createCamera } from './camera-ui.js';
import * as Depth from './ai/depth.js';
import { lightMap } from './ai/light.js';
import { geometry as studioGeometry } from './ai/studio.js';
import { toneGrid, toneParams as icamTone } from './icam.js';
import { dotText } from './ui/dots.js';
import * as Video from './video.js';
import { encodeSharp } from './export-image.js';
import * as Up from './ai/upscale.js';
import * as Face from './ai/face.js';
import { isNative, SAVE_PLACE, saveToGallery, initNative, nativeCam, canShare, shareFiles, nativeVideo, nativePathOf, nativeAi } from './native.js';

/** Thông số xuất ảnh. Mạng xã hội: sRGB (nền tảng hay bỏ hồ sơ màu P3 -> màu nhạt), kích thước đúng chuẩn để nền tảng ít nén lại. */
const IMAGE_PRESETS = [
  { id: 'goc', ten: 'Gốc · chất lượng cao nhất', mo: 'Đủ kích thước · màu Display P3 · JPEG 95%' },
  { id: 'fb', ten: 'Facebook', long: 2048, mo: 'Cạnh dài 2048px · sRGB · JPEG 92% · khi đăng bật "HD"' },
  { id: 'fb45', ten: 'Facebook bảng tin 4:5', ratio: '4:5', w: 1638, h: 2048, mo: '1638×2048 (4:5) · sRGB · JPEG 92%' },
  { id: 'tt', ten: 'TikTok 9:16', ratio: '9:16', w: 1080, h: 1920, mo: '1080×1920 · sRGB · JPEG 92%' },
];
/** Tông da: sắc đích (độ, OKLCh), mức kéo sắc, hệ số độ đậm, cộng độ sáng (phần còn lại tới trắng). */
const SKIN_TONES = [
  { id: 'off', ten: 'Tắt' },
  { id: 'tunhien', ten: 'Tự nhiên', h: 50, hk: 0.55, c: 1.0, l: 0.06, sw: '#e2b597', mo: 'Cân lại sắc da: bớt vàng/xanh, bớt đỏ ửng, sáng nhẹ' },
  { id: 'hong', ten: 'Hồng hào', h: 36, hk: 0.6, c: 1.12, l: 0.08, sw: '#eeb1a2', mo: 'Da hồng tươi, có sức sống' },
  { id: 'su', ten: 'Trắng sứ', h: 48, hk: 0.5, c: 0.72, l: 0.22, sw: '#f3d9cb', mo: 'Da sáng trong, giảm sắc tố, kiểu sứ' },
  { id: 'dao', ten: 'Đào', h: 42, hk: 0.55, c: 1.05, l: 0.12, sw: '#f0bda4', mo: 'Da sáng hồng đào mềm' },
  { id: 'nang', ten: 'Ấm nắng', h: 60, hk: 0.5, c: 1.12, l: 0.03, sw: '#d9a67c', mo: 'Da vàng ấm như nắng chiều' },
  { id: 'mat', ten: 'Bánh mật', h: 55, hk: 0.45, c: 1.15, l: -0.10, sw: '#b9825d', mo: 'Da rám nắng, sẫm khoẻ' },
  { id: 'pb1', ten: 'PB1', h: 52, hk: 0.4, c: 1.5, l: 0.55, sw: '#eeb894', mo: 'Da sáng bừng, vàng ấm hồng đào, như dưới đèn ấm' },
];
function skinParams() {
  const s = state.skin, t = SKIN_TONES.find((x) => x.id === s.tone);
  if (!t || t.id === 'off' || s.k <= 0 || state.media === 'video') return null;
  const ai = !!(state.ai.weights && state.ai.forImage === state.full);
  return { k: s.k / 100, h: t.h * Math.PI / 180, hk: t.hk, c: t.c, l: t.l, ai };
}
// ---------- làm đẹp khuôn mặt (AI điểm mốc mặt) ----------
const BEAUTY = [
  { id: 'auto', ten: 'Tự động', ai: 1, mo: 'Xoá mụn + mịn da + bớt râu cùng lúc' },
  { id: 'smooth', ten: 'Mịn da', mo: 'Mịn vùng loang lổ (mặt, cổ), giữ lỗ chân lông' },
  { id: 'spot', ten: 'Xoá mụn', mo: 'Xoá mụn, thâm, nốt ruồi (mặt, cổ) · bật ✎ rồi chạm ảnh để xoá / giữ từng chỗ' },
  { id: 'beard', ten: 'Xoá râu', mo: 'Bớt râu lún phún, vùng râu xanh' },
  { id: 'under', ten: 'Quầng mắt', mo: 'Sáng vùng thâm dưới mắt' },
  { id: 'lip', ten: 'Son môi', mo: 'Chọn màu son rồi kéo độ đậm' },
  { id: 'blush', ten: 'Má hồng', mo: 'Chọn màu má rồi kéo độ đậm' },
  { id: 'brow', ten: 'Lông mày', mo: 'Mày đậm, rõ nét hơn' },
  { id: 'teeth', ten: 'Răng', mo: 'Răng trắng tự nhiên (chỉ phần răng)' },
  { id: 'eyes', ten: 'Mắt sáng', mo: 'Lòng trắng mắt trong hơn' },
];
const LIPS = [
  { id: 'nude', ten: 'Nude', hex: '#c4847a' }, { id: 'hong', ten: 'Hồng', hex: '#d86f86' }, { id: 'sanho', ten: 'San hô', hex: '#e2725f' },
  { id: 'do', ten: 'Đỏ', hex: '#b62a35' }, { id: 'dau', ten: 'Dâu', hex: '#a3345a' }, { id: 'vang', ten: 'Rượu vang', hex: '#7a2335' },
];
const BLUSHES = [
  { id: 'dao', ten: 'Đào', hex: '#f2a08a' }, { id: 'hong', ten: 'Hồng', hex: '#ee8fa3' },
  { id: 'sanho', ten: 'San hô', hex: '#ee8c70' }, { id: 'tram', ten: 'Hồng trầm', hex: '#c7808a' },
];
/** Pha màu #rrggbb với trắng (k > 0) / đen (k < 0) */
function shade(hex, k) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).map((c) => Math.round(k > 0 ? c + (255 - c) * k : c * (1 + k)));
  return '#' + v.map((c) => c.toString(16).padStart(2, '0')).join('');
}
let swId = 0;
/** Thỏi son: thân kim loại + đầu son vát chéo theo màu, vệt bóng (son bóng rõ, son lì mờ) */
function lipstickSvg(hex, gloss) {
  const id = 'ls' + (++swId);
  return `<svg viewBox="0 0 32 48" width="32" height="48" aria-hidden="true"><defs>
<linearGradient id="${id}b" x1="0" x2="1"><stop offset="0" stop-color="${shade(hex, 0.22)}"/><stop offset=".45" stop-color="${hex}"/><stop offset="1" stop-color="${shade(hex, -0.38)}"/></linearGradient>
<linearGradient id="${id}m" x1="0" x2="1"><stop offset="0" stop-color="#8d7448"/><stop offset=".35" stop-color="#f4e3b5"/><stop offset=".6" stop-color="#c9a86a"/><stop offset="1" stop-color="#7a6238"/></linearGradient>
<linearGradient id="${id}t" x1="0" x2="1"><stop offset="0" stop-color="#2c2c30"/><stop offset=".4" stop-color="#4a4a50"/><stop offset="1" stop-color="#151517"/></linearGradient></defs>
<path d="M10 26V11.5Q10 9 12.4 8.1L20 4.6Q22 3.8 22 6V26Z" fill="url(#${id}b)"/>
<rect x="12" y="9.5" width="2" height="15" rx="1" fill="#fff" opacity="${gloss ? 0.6 : 0.16}"/>
<rect x="8" y="25.5" width="16" height="7" rx="1" fill="url(#${id}m)"/>
<rect x="6.5" y="32" width="19" height="15" rx="2.5" fill="url(#${id}t)"/>
<rect x="6.5" y="32" width="19" height="1.2" fill="#fff" opacity=".18"/></svg>`;
}
/** Hộp phấn má: viền kim loại + mặt phấn tròn, sáng giữa, có vân ép nhẹ */
function blushSvg(hex) {
  const id = 'bl' + (++swId);
  return `<svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true"><defs>
<radialGradient id="${id}p" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="${shade(hex, 0.3)}"/><stop offset=".6" stop-color="${hex}"/><stop offset="1" stop-color="${shade(hex, -0.22)}"/></radialGradient>
<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4e3b5"/><stop offset=".5" stop-color="#a88a52"/><stop offset="1" stop-color="#e8d3a0"/></linearGradient></defs>
<circle cx="22" cy="22" r="20.5" fill="url(#${id}r)"/><circle cx="22" cy="22" r="17.5" fill="#1b1b1e"/>
<circle cx="22" cy="22" r="16" fill="url(#${id}p)"/>
<g fill="none" stroke="#fff" stroke-opacity=".16" stroke-width=".8"><circle cx="22" cy="22" r="11"/><circle cx="22" cy="22" r="6"/></g>
<ellipse cx="16.5" cy="15" rx="5" ry="2.6" fill="#fff" opacity=".22" transform="rotate(-30 16.5 15)"/></svg>`;
}
const beautyDef = () => ({ auto: 0, smooth: 0, spot: 0, beard: 0, under: 0, lip: 0, lipC: 'hong', gloss: true, blush: 0, blushC: 'dao', brow: 0, teeth: 0, eyes: 0 });
const spotsDef = () => ({ add: [], keep: [] });
/** màu sRGB (#rrggbb) → Oklab (cùng không gian shader dùng) */
function hexLab(hex) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = v;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * q, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * q, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * q];
}
const faceOf = (it = batch.items[batch.active]) => (it?.face && it.face !== 'none' ? it.face : null);
const beautyAny = (b = state.beauty, sp = state.spots) => BEAUTY.some((x) => b[x.id] > 0) || sp.add.length > 0;
/** "Tự động" kéo cùng lúc vài mục (mục nào chỉnh tay mạnh hơn thì theo tay) */
const AUTO_MIX = { smooth: 0.6, spot: 0.9, beard: 0.75 };
const beautyVal = (k, b = state.beauty) => {
  const mix = k === 'beard' && !faceOf()?.beardy ? 0 : AUTO_MIX[k] || 0;   // không thấy râu thì Tự động không đụng vùng râu
  return Math.max(b[k] || 0, (b.auto || 0) * mix);
};
/** Ngưỡng điểm mụn theo thanh "Xoá mụn": kéo nhiều thì xoá cả đốm mờ, thâm nhạt */
const spotThr = (v) => (v > 0 ? 3.2 + (Face.SPOT_T_MIN - 3.2) * v / 100 : 0);
/** Đốm tự tìm đang bị xoá (để vẽ vòng, đếm), trừ chỗ đã chạm giữ lại */
function autoSpots(f) {
  const T = spotThr(beautyVal('spot')); if (!T) return [];
  const keep = new Set(state.spots.keep);
  return f.spots.filter((x) => x.s >= T && !keep.has(x.id));
}
function beautyParams(it = batch.items[batch.active]) {
  const f = faceOf(it);
  if (!f || state.media === 'video') return null;
  const b = state.beauty, v = (k) => beautyVal(k) / 100;
  const manual = state.spots.add.filter((x) => x.face === f.key);
  const kept = f.spots.filter((x) => state.spots.keep.includes(x.id)).map((x) => ({ ...x, keep: true }));
  const spotT = spotThr(beautyVal('spot'));
  if (!BEAUTY.some((x) => x.id !== 'spot' && x.id !== 'auto' && beautyVal(x.id) > 0) && !spotT && !manual.length) return null;
  const lip = LIPS.find((x) => x.id === b.lipC) || LIPS[1], bl = BLUSHES.find((x) => x.id === b.blushC) || BLUSHES[0];
  return { smooth: v('smooth'), under: v('under'), beard: v('beard'), brow: v('brow'), teeth: v('teeth'), eyes: v('eyes'), spotT,
    lip: b.lip > 0 ? { k: v('lip'), lab: hexLab(lip.hex), gloss: b.gloss ? 0.7 : -0.7 } : null,
    blush: b.blush > 0 ? { k: v('blush'), lab: hexLab(bl.hex) } : null,
    spots: [...manual, ...(spotT ? kept : [])] };
}
const PRESET_TAG = { goc: '', fb: 'FB', fb45: 'FB45', tt: 'TikTok', keep: '1080p' };

const PREVIEW_MAX = 2560;
const THUMB_MAX = 360;
const JPEG_QUALITY = 0.95;
let LUT_N = 33;

const ADJUST = [
  { id: 'exposure', label: 'Phơi sáng', min: -100, max: 100 },
  { id: 'contrast', label: 'Tương phản', min: -100, max: 100 },
  { id: 'highlights', label: 'Vùng sáng', min: -100, max: 100 },
  { id: 'shadows', label: 'Vùng tối', min: -100, max: 100 },
  { id: 'saturation', label: 'Bão hoà', min: -100, max: 100 },
  { id: 'temperature', label: 'Nhiệt độ', min: -100, max: 100 },
  { id: 'clarity', label: 'Độ trong', min: -100, max: 100 },
  { id: 'sun', label: 'Nắng', min: -100, max: 100 },
  { id: 'flash', label: 'Flash', min: -100, max: 100 },
  { id: 'sharpen', label: 'Làm nét', min: 0, max: 100 },
  // bù ảnh cảm biến thô (ảnh gốc từ máy ảnh STL) cho sáng/tươi như máy gốc – tự bật khi mở ảnh gốc STL
  { id: 'base', label: 'Tông nền', min: 0, max: 100 },
  // kết cấu
  { id: 'soft', label: 'Mịn da', min: 0, max: 100 },
  { id: 'glow', label: 'Toả sáng', min: 0, max: 100 },
  { id: 'grain', label: 'Hạt phim', min: 0, max: 100 },
];
/** Mịn da dùng mặt nạ da của AI khi ảnh này đã được tách (không chạy AI mới chỉ vì mịn da nếu chưa cài mô-đun). */
const softAI = () => state.media !== 'video' && !!(state.ai.weights && state.ai.forImage === state.full);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const rad = (halfDeg) => (halfDeg / 2) * Math.PI / 180; // góc làm thẳng lưu theo nửa độ

const state = {
  looks: [], lookId: null, intensity: {},
  adjust: { ...DEFAULT_ADJUST }, adjustParam: 'exposure',
  geo: { k: 0, flip: false, theta: 0, crop: null, ratio: 'free', auto: true },
  file: null, srcSRGB: false, full: null, preview: null, thumb: null,
  media: 'image', video: null,   // video: { el, url, duration }
  tab: 'tab-looks', showOriginal: false, busy: false,
  zoom: { z: 1, px: 0, py: 0 },   // phóng to khi xem (không ảnh hưởng ảnh lưu)
  split: -1,                      // thanh gạt so sánh: -1 tắt, 0..1 vị trí
  ai: { installed: false, weights: null, light: null, forImage: null, running: null, for: null, msg: '' },
  skin: { tone: 'off', k: 60 }, beauty: beautyDef(), spots: spotsDef(), beautyParam: 'auto', beautyTap: false, faceInstalled: false, proSec: 'da', up: 'off', upInstalled: false,
  bokeh: { mode: 'off', amount: 40, depth: 0.5, nl: 0.04, nr: 0.2, fl: 0.05, fr: 0.3, front: 55, back: 75 }, bokehParam: 'amount', bokehPick: false,
  lens: { zone: false, peek: false, running: null, for: null },
  touch: { installed: false, busy: false },   // tách vật theo điểm chạm (lấy nét trọn vật)   // xoá phông ống kính: xem vùng nét (bật cố định / tạm khi kéo)
  light: lightDef(), lightParam: 'k', lightPick: false,           // ánh sáng studio
};
let view, thumbR, p3Icc, dialI, dialA, dialS, dialB, pad, tempS, ruler;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  /** → true khi đã ghi được (bộ nhớ đầy / bị chặn → false) */
  set(k, v) { try { localStorage.setItem(k, v); return localStorage.getItem(k) === v; } catch { return false; } },
};

function toast(msg, ms = 2400, action = null) {
  const t = $('#toast');
  t.textContent = msg; t.classList.toggle('has-action', !!action);
  if (action) {
    const b = Object.assign(document.createElement('button'), { className: 'toast-act', textContent: action.label });
    b.addEventListener('click', () => { t.classList.remove('show'); action.run(); });
    t.append(b);
  }
  t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
/** Lớp phủ "AI đang xử lý" trên ảnh – chỉ khi việc đang chạy là của chính ảnh đang xem. */
let veilMatch = false;
function syncVeil(matching = null) {
  if (matching !== null) veilMatch = matching;
  const it = batch.items[batch.active];
  const seg = state.ai.running && state.ai.for === state.full, lens = state.lens.running && it && state.lens.for === it, geo = !!it?.geoRun;
  const on = !!(seg || lens || geo) && state.media !== 'video' || veilMatch;
  $('#ai-veil').hidden = !on;
  document.body.classList.toggle('ai-run', on);   // tab ✦: dấu logo xoay khi AI đang chạy
  if (on) $('#ai-veil-text').textContent = veilMatch ? 'Đang ghép màu theo ảnh mẫu…' : lens ? 'Đang đo độ sâu…' : geo && !seg ? 'Đang dựng khối 3D cho ánh sáng…' : (state.ai.msg || 'Đang tách chủ thể…');
}
function busy(on, text = 'Đang xử lý…', onCancel = null) {
  state.busy = on; $('#busy').hidden = !on; busyText(text);
  const c = $('#busy-cancel'); c.hidden = !(on && onCancel); c.onclick = onCancel;
}
/** Chữ trong hộp chờ; có "…NN%" ở cuối thì vòng ngoài của dấu logo chạy theo phần trăm. */
function busyText(t) {
  $('#busy-text').textContent = t;
  const m = /(\d+)%/.exec(t), mk = $('#busy .mk');
  mk?.classList.toggle('has-p', !!m);
  if (m) mk.style.setProperty('--p', String(Math.min(100, +m[1]) / 100));
}
/**
 * Tải một mô-đun AI theo cùng một cách: (hỏi) → "Đang tải mô-đun X · khoảng N MB… P%" có nút Huỷ →
 * xong: báo hoàn tất · lỗi: "Tải chưa xong. Ảnh đang chỉnh vẫn được giữ." + Thử lại. Trả về true khi đã tải xong.
 */
async function aiDownload({ name, mb, run, ask = null, retry = null, done = null }) {
  mb = Math.max(1, Math.round(+(await mb) || 0));
  const size = mb ? ` · khoảng ${mb} MB` : '';
  if (ask !== null && !confirm(`${ask ? ask + '\n\n' : ''}Tải mô-đun ${name} một lần để dùng offline${size}.\nTải về?`)) return false;
  let stop = false;
  const head = `Đang tải mô-đun ${name}${size}`;
  busy(true, head + '… 0%', () => { stop = true; $('#busy-cancel').hidden = true; busyText('Đang dừng sau phần đang tải…'); });
  try {
    await run((f) => { if (stop) throw new Error('Đã huỷ'); busyText(`${head}… ${Math.round(f * 100)}%`); });
    toast(done || `Đã tải xong mô-đun ${name} – dùng được cả khi không có mạng`, 2800);
    return true;
  } catch (e) {
    console.error('tải mô-đun', name, e);
    if (e.message === 'Đã huỷ') toast('Đã dừng tải – phần đã tải được giữ, lần sau tải tiếp', 3500);
    else toast(`Tải mô-đun ${name} chưa xong${navigator.onLine === false ? ' (mất mạng)' : ''}. Ảnh đang chỉnh vẫn được giữ.`, 7000, retry ? { label: 'Thử lại', run: retry } : undefined);
    return false;
  } finally { busy(false); }
}
const escH = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sign = (v) => (v > 0 ? '+' + v : String(v));
function showValue(el, text, unit) { el.innerHTML = dotText(text) + (unit ? `<span class="pct">${unit}</span>` : ''); }

// ---------- lịch sử: hoàn tác / làm lại ----------
const history = { list: [], i: -1, timer: 0 };
const snapshot = () => JSON.stringify({ lookId: state.lookId, intensity: state.intensity, adjust: state.adjust, geo: state.geo, bokeh: state.bokeh, skin: state.skin, beauty: state.beauty, spots: state.spots, light: state.light });
function commit(now = false) {
  clearTimeout(history.timer);
  const run = () => {
    const s = snapshot();
    if (history.list[history.i] === s) return;
    history.list = history.list.slice(0, history.i + 1); history.list.push(s); history.i++;
    if (history.list.length > 100) { history.list.shift(); history.i--; }
    updateHistoryButtons();
    propagateShared();
  };
  if (now) run(); else history.timer = setTimeout(run, 300);
}
function restore(i) {
  history.i = i;
  const s = JSON.parse(history.list[i]);
  Object.assign(state, { lookId: s.lookId, intensity: s.intensity, adjust: { ...DEFAULT_ADJUST, ...s.adjust }, geo: s.geo, bokeh: bokehFix(s.bokeh) || state.bokeh, skin: s.skin || { tone: 'off', k: 60 }, beauty: s.beauty || beautyDef(), spots: s.spots || spotsDef(), light: s.light || lightDef() });
  refreshAll(); updateHistoryButtons(); propagateShared();
}
function updateHistoryButtons() {
  $('#btn-undo').disabled = history.i <= 0;
  $('#btn-redo').disabled = history.i >= history.list.length - 1;
}

// ---------- giao diện sáng / tối ----------
function initTheme() {
  const saved = store.get('stl-theme');
  if (saved) document.documentElement.dataset.theme = saved;
  $('#btn-theme').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('stl-theme', next);
    [dialI, dialA, dialS].forEach((d) => d.draw());
  });
}

// ---------- bộ màu ----------
const lutCache = new Map();
const curvesCache = new Map();
async function curvesData(l) {
  if (!curvesCache.has(l.id)) {
    // JSON: du_lieu[vùng][256][L, độ đậm, da, db] -> RGBA8 đúng mã hoá shader (không qua canvas để tránh nhân alpha)
    const j = await (await fetch('looks/' + l.vung.duong_cong)).json();
    const out = new Uint8Array(256 * 4 * 4), q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
    j.du_lieu.forEach((row, k) => row.forEach(([L, g, da, db], i) => {
      const o = (k * 256 + i) * 4;
      out[o] = q(L); out[o + 1] = q(g / 2); out[o + 2] = q((da + 0.05) * 10); out[o + 3] = q((db + 0.05) * 10);
    }));
    curvesCache.set(l.id, out);
  }
  return curvesCache.get(l.id);
}
async function lutData(l) {
  if (!lutCache.has(l.id)) {
    const blob = await (await fetch('looks/' + l.file, { cache: 'no-cache' })).blob();
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    lutCache.set(l.id, ctx.getImageData(0, 0, bmp.width, bmp.height).data);
  }
  return lutCache.get(l.id);
}

/**
 * Danh sách màu hiện NGAY khi có looks.json (+ màu ghép trong máy); dữ liệu LUT tải song song phía sau,
 * xong thẻ nào vẽ lại thẻ đó – mạng chậm không làm trống cả danh sách.
 */
let lutsReady = Promise.resolve(), p3Ready = Promise.resolve(), sampleThumb = null;
/** Đợi màn mở đầu đóng (tối đa 15 giây cho chắc). */
function introGone() {
  if (window.__introDone || !document.getElementById('intro')) return Promise.resolve();
  return new Promise((ok) => { addEventListener('intro-done', ok, { once: true }); setTimeout(ok, 15000); });
}
async function loadLooks() {
  const meta = await (await fetch('looks/looks.json', { cache: 'no-cache' })).json();
  state.looks = meta.bo_mau; LUT_N = meta.kich_thuoc_lut;
  for (const l of state.looks) state.intensity[l.id] = l.cuong_do_mac_dinh ?? 100;
  const builtin = [...state.looks];
  try { await loadMatches(); } catch (e) { console.warn('nạp màu ghép lỗi', e); }
  p3Ready = fetch('assets/p3.icc').then((r) => r.arrayBuffer()).then((b) => { p3Icc = new Uint8Array(b); }).catch((e) => console.warn('p3.icc', e));
  // màn mở đầu đang chạy: đợi nó đóng rồi mới giải mã ~30 bộ màu (không tranh CPU/GPU với hoạt ảnh).
  // Danh sách thẻ vẫn dựng ngay; ai cần LUT thì chờ lutsReady.
  lutsReady = introGone().then(() => {
    fetch('assets/sample-thumb.jpg').then((r) => r.blob()).then((b) => createImageBitmap(b, { resizeWidth: 180, resizeHeight: 320, resizeQuality: 'high' }))
      .then((bmp) => { sampleThumb = bmp; if (!state.thumb) renderThumbs(); }).catch(() => {});
    return loadBuiltinLuts(builtin);
  });
}
function loadBuiltinLuts(builtin) {
  return Promise.all(builtin.map(async (l) => {
    try {
      const rgba = await lutData(l);
      view.addLut(l.id, rgba, LUT_N);
      if (l.vung) {
        view.addLut(l.id + '#vung', await lutData({ id: l.id + '#vung', file: l.vung.lut }), LUT_N);
        view.addCurves(l.id, await curvesData(l));
      }
      if (l.id === state.lookId) { draw(); ensureRegions(); }
      renderThumbs(150);
    } catch (e) { console.warn('bỏ qua bộ màu lỗi', l.id, e); }
  }));
}

// ---------- ghép màu theo ảnh mẫu (tạo LUT ngay trên máy, lưu trong máy) ----------
const MATCH_KEY = 'stl-matches', MATCH_MAX = 8;
let tempMatch = null;   // màu ghép vừa tạo, chưa bấm Lưu: không ghi vào máy, đổi ảnh / mở lại app là mất
const matchNote = (temp, extra, adaptive, pair = false) => (pair ? (temp ? 'Màu học tạm từ cặp ảnh Trước / Sau.' : 'Màu học từ cặp ảnh Trước / Sau – tạo ngay trên máy.')
  : temp ? 'Màu ghép tạm theo ảnh mẫu.' : 'Màu ghép theo ảnh mẫu – tạo ngay trên máy.')
  + (adaptive ? ' Mỗi ảnh được tính riêng để về giống ảnh mẫu (ảnh mẫu ở góc khung ảnh).' : '') + extra
  + (temp ? ' Bấm Lưu để giữ trong danh sách – nếu không, đổi ảnh hay mở lại app sẽ mất.' : ' Bấm Sửa (hoặc giữ lâu thẻ) để đổi tên / xoá.');
const chinhText = (c) => c && Object.keys(c).length ? ' Với ảnh này kèm ' + Object.entries(c).map(([k, v]) => `${ADJUST.find((a) => a.id === k)?.label.toLowerCase()} +${v}`).join(', ') + '.' : '';
function dropTempMatch() {
  if (!tempMatch) return;
  const id = tempMatch.id; tempMatch = null; pairAcc = null;
  const i = state.looks.findIndex((l) => l.id === id);
  if (i >= 0) state.looks.splice(i, 1);
  lutCache.delete(id);
  $(`#looks .look[data-id="${CSS.escape(id)}"]`)?.remove();
  if (state.lookId === id) state.lookId = null;
}
function saveTempMatch() {
  if (!tempMatch) return;
  const m = tempMatch, l = state.looks.find((x) => x.id === m.id);
  if (!l) { tempMatch = null; return; }
  const list = matchList();
  // đủ chỗ: không tự xoá màu cũ – hỏi rõ màu sẽ bị thay
  let drop = [];
  if (list.length >= MATCH_MAX) {
    const old = list[list.length - 1];
    if (!confirm(`Đã lưu đủ ${MATCH_MAX}/${MATCH_MAX} màu ghép. Thay màu cũ nhất “${old.ten}” bằng màu mới?\n\n(Huỷ: giữ cả ${MATCH_MAX} màu cũ – màu mới vẫn dùng tạm được; xoá bớt bằng cách giữ lâu thẻ màu rồi bấm Lưu lại.)`)) {
      toast('Chưa lưu màu mới – màu tạm vẫn còn trong lần chỉnh này', 3500); return;
    }
    drop = list.slice(MATCH_MAX - 1);
  }
  const rest = list.filter((x) => !drop.includes(x)), used = new Set(rest.map((x) => x.ten));
  let k = 1; while (used.has('Ghép ' + k)) k++;
  const ten = 'Ghép ' + k, saved = { ...m, ten }; delete saved.temp;
  // chỉ đổi danh sách sau khi đã ghi chắc chắn vào máy
  if (!store.set(MATCH_KEY, JSON.stringify([saved, ...rest]))) {
    toast('Chưa lưu được màu (bộ nhớ của trình duyệt đầy) – màu tạm vẫn còn trong lần chỉnh này', 4500); return;
  }
  tempMatch = null; pairAcc = null;
  for (const old of drop) removeMatchLook(old.id, false);
  Object.assign(m, saved); delete m.temp;
  l.ten = ten; l.temp = false; l.ghi_chu = matchNote(false, l.extra, l.adaptive, l.pair);
  const name = $(`#looks .look[data-id="${CSS.escape(m.id)}"] .look-name`);
  if (name) name.textContent = l.ten;
  if (state.lookId === l.id) selectLook(l.id);
  toast(`Đã lưu ${l.ten} vào danh sách màu${drop.length ? ` (thay ${drop.map((x) => x.ten).join(', ')})` : ''} – bấm Sửa để đổi tên / xoá`, 3000);
}
async function refThumbURL(file) {
  try {
    const b = await createImageBitmap(file), s = Math.min(1, 480 / Math.max(b.width, b.height));   // đủ để đo màu khi tính lại cho ảnh khác
    const w = Math.max(1, Math.round(b.width * s)), h = Math.max(1, Math.round(b.height * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(b, 0, 0, w, h); b.close();
    return c.toDataURL('image/jpeg', 0.88);
  } catch { return null; }
}
/** Ô ảnh mẫu ở góc trên trái khung ảnh khi đang dùng màu ghép – để so màu ngay. */
function syncMatchRef() {
  const box = $('#match-ref'), l = state.looks.find((x) => x.id === state.lookId);
  if (!box) return;
  const show = !!(l?.ref && state.preview && state.tab !== 'tab-crop' && !state.showOriginal);
  box.hidden = !show;
  if (!show) return;
  const img = $('img', box);
  if (img.getAttribute('src') !== l.ref) img.src = l.ref;
  const vw = $('#viewer'), fr = $('#frame');
  const hdr = parseFloat(getComputedStyle(vw).getPropertyValue('--hdr')) || 0;
  // ô nằm trong khung ảnh: góc trên trái phần khung đang thấy (khi phóng to khung tràn lên dưới header / ra ngoài)
  const v = vw.getBoundingClientRect(), f = fr.getBoundingClientRect();
  box.style.left = Math.max(0, v.left - f.left) + 10 + 'px';
  box.style.top = Math.max(0, v.top + hdr - f.top) + 10 + 'px';
}
/** Sửa màu ghép đã lưu: đổi tên / xoá (màu có sẵn của app không sửa được). */
let editId = null;
function openMatchSheet(id) {
  const l = state.looks.find((x) => x.id === id && x.user && !x.temp);
  if (!l) return;
  editId = id;
  const img = $('#match-sheet-ref'); if (l.ref) img.src = l.ref; else img.removeAttribute('src');
  $('#match-name').value = l.ten;
  const co = $('#match-coloronly'); co.checked = l.crisp === false; co.closest('label').hidden = !l.adaptive;
  $('#match-sheet').hidden = false;
}
function closeMatchSheet() { $('#match-sheet').hidden = true; editId = null; }
/** Chỉ lấy màu: bỏ phần Độ trong / Làm nét tự thêm theo ảnh mẫu – tính lại cho ảnh đang mở. */
function setColorOnly(on) {
  const l = state.looks.find((x) => x.id === editId);
  if (!l?.adaptive) return;
  if (!store.set(MATCH_KEY, JSON.stringify(matchList().map((m) => (m.id === l.id ? { ...m, crisp: !on } : m))))) { toast('Chưa lưu được (bộ nhớ đầy)', 3000); return; }
  l.crisp = !on; l._built = new WeakMap(); l._cur = null;
  refreshMatches();
}
function renameMatch() {
  const l = state.looks.find((x) => x.id === editId), ten = $('#match-name').value.trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!l) return closeMatchSheet();
  if (!ten) { $('#match-name').focus(); return; }
  if (state.looks.some((x) => x !== l && x.ten.toLowerCase() === ten.toLowerCase())) { toast('Đã có màu tên này – chọn tên khác', 2500); return; }
  if (!store.set(MATCH_KEY, JSON.stringify(matchList().map((m) => (m.id === l.id ? { ...m, ten } : m))))) { toast('Chưa lưu được tên mới (bộ nhớ đầy)', 3000); return; }
  l.ten = ten;
  const name = $(`#looks .look[data-id="${CSS.escape(l.id)}"] .look-name`); if (name) name.textContent = ten;
  if (state.lookId === l.id) { selectNote(l); layoutSplit(); }
  closeMatchSheet(); toast(`Đã đổi tên thành ${ten}`, 2000);
}
function deleteMatch() {
  const l = state.looks.find((x) => x.id === editId);
  closeMatchSheet();
  if (l && confirm(`Xoá màu ${l.ten}? Không hoàn tác được.`)) { removeMatchLook(l.id); toast(`Đã xoá ${l.ten}`, 2000); }
}
function matchList() { try { return JSON.parse(store.get(MATCH_KEY) || '[]'); } catch { return []; } }
function addMatchLook(m, rgba) {
  const adaptive = !!m.ref && !m.pair, extra = chinhText(m.chinh) + (m.note || '');
  const l = { id: m.id, ten: m.ten, ghi_chu: matchNote(m.temp, extra, adaptive, !!m.pair), nhom: 'Ghép', user: true, temp: !!m.temp, extra, cuong_do_mac_dinh: 100 };
  if (adaptive) {
    l.adaptive = true; l.want = m.want; l._built = new WeakMap();
    l.crisp = m.crisp !== false;
    if (m.px) l.px = m.px;     // điểm ảnh mẫu đúng như LUT nhận (P3, không nén mất) – mở lại cho kết quả y hệt
    if (m.reg) l.reg = m.reg;  // thống kê màu từng vùng (da / áo / tóc / nền) của ảnh mẫu
  }
  if (m.pair) { l.pair = m.pair; l.pairNote = m.note || ''; if (m.cov) l.cov = covDecode(m.cov); if (m.uns) l.uns = covDecode(m.uns, UNS_SCALE); if (m.risk) l.risk = covDecode(m.risk, UNS_SCALE); }
  if (m.chinh) l.chinh = m.chinh;
  if (m.ref) l.ref = m.ref;
  lutCache.set(l.id, rgba);
  view.addLut(l.id, rgba, LUT_N); thumbR.addLut(l.id, rgba, LUT_N);
  state.intensity[l.id] = 100;
  state.looks.unshift(l);
  return l;
}
/** Điểm ảnh thô → PNG data URL (không nén mất, không đổi hệ màu – đọc lại ra đúng từng giá trị). */
async function pngURL(rgba, w, h) {
  const cv = new OffscreenCanvas(w, h);
  cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  const blob = await cv.convertToBlob({ type: 'image/png' });
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
}
async function pngPixels(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data; d.w = bmp.width; d.h = bmp.height; bmp.close?.();
  return d;
}
async function loadMatches() {
  for (const m of matchList().reverse()) {
    try { addMatchLook(m, await pngPixels(m.png)); } catch (e) { console.warn('bỏ qua màu ghép lỗi', e); }
  }
}
/** Điểm ảnh đúng như LUT nhận vào (Display P3, sau bước Chỉnh) – dựng bằng chính bộ vẽ ảnh nhỏ. */
function lutInputPixels(bmp, srgb, adjust, lutId = null, outSRGB = false, maxSide = 480) {
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)), ori = [Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s))];
  thumbR.setImage(bmp, srgb); thumbR.resize(ori[0], ori[1]);
  thumbR.render({ lutId, intensity: 1, adjust: lutId ? adjust : { ...adjust, sharpen: 0, clarity: 0 }, view: { origin: [-ori[0] / 2, -ori[1] / 2], size: ori, ori, theta: 0, k: 0, flip: false }, outSRGB });
  const c = new OffscreenCanvas(ori[0], ori[1]), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(thumbR.canvas, 0, 0, ori[0], ori[1], 0, 0, ori[0], ori[1]);
  const d = ctx.getImageData(0, 0, ori[0], ori[1]).data; d.w = ori[0]; d.h = ori[1];
  return d;
}
/**
 * LUT chỉ đổi màu từng điểm; ảnh mẫu thường còn tăng tương phản cục bộ (mây nổi khối) và làm nét.
 * Thử ảnh này qua LUT với vài mức Độ trong rồi Làm nét, chọn mức có độ "giòn" gần ảnh mẫu nhất.
 */
function matchCrisp(rgba, base, want, src, srcSRGB) {
  // đo ở ~1024 điểm: ảnh nhỏ hơn làm mất chính phần chi tiết / tương phản cục bộ cần so
  thumbR.addLut('__match', rgba, LUT_N);
  const meas = (adj) => { const p = lutInputPixels(src, srcSRGB, { ...base, ...adj }, '__match', true, 1024); return crispness(p, p.w, p.h); };
  const err = (a, b) => Math.abs(Math.log((a + 1e-4) / (b + 1e-4)));
  let clarity = 0, best = Infinity;
  for (const c of [0, 10, 20, 30, 45, 60, 80]) {
    const mm = meas({ clarity: Math.min(100, base.clarity + c) }), e = err(mm.lc, want.lc);
    if (e < best - 0.01) { best = e; clarity = c; }
  }
  let sharpen = 0; best = Infinity;
  for (const s of [0, 15, 30, 45, 60, 80]) {
    const e = err(meas({ clarity: Math.min(100, base.clarity + clarity), sharpen: Math.min(100, base.sharpen + s) }).fine, want.fine);
    if (e < best - 0.01) { best = e; sharpen = s; }
  }
  const chinh = {};
  if (clarity) chinh.clarity = clarity;
  if (sharpen) chinh.sharpen = sharpen;
  return chinh;
}
/**
 * Ghép đúng nghĩa: đích là ẢNH MẪU, không phải phép biến đổi cố định. Mỗi ảnh được tính riêng để về giống mẫu.
 * matchLut: ảnh trùng mẫu → không đổi; khác cảnh → giảm lực; lượt 2 chỉ giữ khi kéo gần mẫu hơn. Lượt 2 học trên màu
 * lượt 1 KHÔNG kèm Độ trong (bộ vẽ làm Độ trong sau LUT) – rồi mới chọn Độ trong / Làm nét đi kèm (trừ khi Chỉ lấy màu).
 */
async function matchTo(tgt, { crisp = true } = {}) {
  const base = effectiveAdjust(null, 0);
  const src = lutInputPixels(state.thumb, state.srcSRGB, base);
  const rgba = matchLut(src, tgt.px, { n: LUT_N });
  let chinh = {};
  if (crisp && tgt.want && !rgba.info.ident && !rgba.info.faint) {   // trùng mẫu / khác cảnh quá: giữ nguyên thật – không thêm Độ trong / Làm nét
    const big = await shrink(state.preview, 1024);
    chinh = matchCrisp(rgba, base, tgt.want, big, state.srcSRGB);
    // Chi tiết hoa lá ở nền mẫu không đại diện cho kết cấu da nguồn.
    if (rgba.info.crossScene > 0.5) {
      if (chinh.clarity) chinh.clarity = Math.min(20, chinh.clarity);
      if (chinh.sharpen) chinh.sharpen = Math.min(30, chinh.sharpen);
    }
    big.close?.();
  }
  thumbR.setImage(state.thumb, state.srcSRGB);   // trả bộ vẽ ảnh nhỏ về ảnh đang chỉnh
  return { rgba, chinh, info: rgba.info, src };
}
const matchExtra = (r) => chinhText(r.chinh) + (r.info?.ident ? ' Ảnh này trùng ảnh mẫu nên giữ nguyên.' : r.info?.faint ? ' Ảnh mẫu khác cảnh quá (gần như không có điểm chung) nên gần như giữ nguyên – nên chọn ảnh mẫu cùng kiểu cảnh.' : r.info?.w < 0.3 ? ' Ảnh khác cảnh với ảnh mẫu nên chỉ lấy nhẹ tông màu.' : '');
/** Điểm ảnh mẫu để đo: cùng một cỡ khi tạo và khi mở lại (lưu bản PNG đúng giá trị này). */
const MATCH_PX = 256;
/** Màu ghép (có ảnh mẫu) cho ảnh đang mở: tính một lần cho mỗi ảnh, nhớ lại. */
async function ensureMatch(l) {
  if (!l?.adaptive || !state.full || !state.thumb) return false;
  const key = state.full;
  let r = l._built.get(key);
  if (!r) {
    if (!l._tgt) {
      if (l.px) l._tgt = { px: await pngPixels(l.px), want: l.want };
      else {   // màu ghép đời cũ: chỉ có ảnh mẫu JPEG (sRGB)
        const bmp = await createImageBitmap(await (await fetch(l.ref)).blob());
        const px = lutInputPixels(bmp, true, DEFAULT_ADJUST);
        let want = l.want;
        if (!want) { const o = lutInputPixels(bmp, true, DEFAULT_ADJUST, null, true, 1024); want = crispness(o, o.w, o.h); }
        bmp.close?.();
        l._tgt = { px, want };
      }
    }
    if (!l._tgt.want && l.crisp !== false && l.ref) {   // màu tạo lúc bật Chỉ lấy màu (1.10.0) rồi tắt: đo bù độ giòn từ ảnh mẫu thu nhỏ
      const bmp = await createImageBitmap(await (await fetch(l.ref)).blob());
      const o = lutInputPixels(bmp, true, DEFAULT_ADJUST, null, true, 1024); bmp.close?.();
      l._tgt.want = l.want = crispness(o, o.w, o.h);
      store.set(MATCH_KEY, JSON.stringify(matchList().map((m) => (m.id === l.id ? { ...m, want: l.want } : m))));
    }
    if (state.full !== key) return false;
    r = await matchTo(l._tgt, { crisp: l.crisp !== false });
    if (state.full !== key) return false;
    l._built.set(key, r);
  }
  if (l._cur === r) return false;
  l._cur = r;
  lutCache.set(l.id, r.rgba);
  view.addLut(l.id, r.rgba, LUT_N); thumbR.addLut(l.id, r.rgba, LUT_N);
  if (r.chinh && Object.keys(r.chinh).length) l.chinh = r.chinh; else delete l.chinh;
  l.extra = matchExtra(r);
  l.ghi_chu = matchNote(l.temp, l.extra, true);
  return true;
}
/**
 * Ghép theo vùng: ảnh đang chỉnh đã có mặt nạ AI + màu ghép có thống kê vùng của ảnh mẫu →
 * thêm đường cong riêng cho da (giữ da gốc) / áo / tóc / nền, áp sau LUT chung.
 */
const ZERO4 = [0, 0, 0, 0];
function matchRegion(l) {
  const r = l?._cur;
  if (!l?.reg || !r?.src || r.info?.ident || r.info?.faint || !state.ai.weights || state.ai.forImage !== state.full) return false;   // giữ nguyên thật: không thêm đường cong vùng
  if (r.mask !== state.ai.weights) {
    const img = { px: r.src, w: r.src.w, h: r.src.h }, mask = state.ai.weights;
    const pre = regionStatsOf(img, mask), post = regionStatsOf(img, mask, (a, g, b, o) => Fit.lutAt(r.rgba, LUT_N, a, g, b, o));
    const cross = r.info.crossScene;
    r.curves = regionCurves(pre, post, l.reg, {
      skinLight: cross, protect: 0.8 - 0.28 * cross, transfer: 0.7 - 0.45 * cross,
    }).curves; r.mask = mask;
  }
  if (l._curves !== r.curves) { l._curves = r.curves; curvesCache.set(l.id, r.curves); view.addCurves(l.id, r.curves); }
  return true;
}
/** Đổi ảnh: tính lại các màu ghép cho ảnh mới – màu đang chọn trước, các thẻ còn lại sau. */
let matchGen = 0;
/** Độ phủ màu (lưới 17³ số mẫu, tối đa 255) ⇄ chuỗi base64 để lưu cùng màu Clone. */
const UNS_SCALE = 1020;   // độ bất đồng (0–0,25) lưu 8 bit: ×1020
function covEncode(g, k = 1) {
  const u = new Uint8Array(g.d.length); for (let i = 0; i < u.length; i++) u[i] = Math.min(255, Math.round(g.d[i] * k));
  let b = ''; for (let i = 0; i < u.length; i += 4096) b += String.fromCharCode(...u.subarray(i, i + 4096));
  return btoa(b);
}
function covDecode(str, k = 1) {
  try { const b = atob(str), d = new Float32Array(b.length); for (let i = 0; i < b.length; i++) d[i] = b.charCodeAt(i) / k; return { d, n: Math.round(Math.cbrt(d.length)) }; } catch { return null; }
}
/** Điểm ảnh đang chỉnh như LUT nhận (nhớ theo ảnh) – để đo độ phủ màu. */
const curPxCache = new WeakMap();
function curLutPx() {
  if (!state.full || !state.thumb) return null;
  // LUT nhận ảnh SAU các chỉnh cơ bản: đổi thông số thì phải tính lại
  const adj = effectiveAdjust(null, 0), key = JSON.stringify([adj, state.srcSRGB]), old = curPxCache.get(state.full);
  if (old?.key === key) return old.px;
  const px = lutInputPixels(state.thumb, state.srcSRGB, adj); thumbR.setImage(state.thumb, state.srcSRGB); curPxCache.set(state.full, { key, px });
  return px;
}
/** Clone: màu nào của ảnh đang chỉnh chỉ là đoán. Có bản đồ bất đồng (1.10.6): đo chỗ hai cách đoán (kéo về mô hình chung /
 * kéo về ảnh gốc) cho kết quả khác nhau – báo đúng hơn độ phủ (94 ca thử: bỏ sót 1/12 ca sai nhiều, báo nhầm 3/78 so với 2/12 và 16/78).
 * Màu cũ chưa có bản đồ: dùng độ phủ như trước. */
function coverText(l) {
  const px = (l.risk || l.uns || l.cov) && curLutPx(); if (!px) return '';
  const name = (g) => (g.length ? ` (chủ yếu ${g.map((x) => x.name).join(', ')})` : '');
  if (l.risk && l.cov && lutCache.get(l.id)) {   // 1.11: ước lượng thẳng mức lệch trên ảnh này
    const r = Fit.estimateError(l.risk, l.cov, lutCache.get(l.id), LUT_N, px); if (r.e <= Fit.RISK.warn) return '';
    const p = Math.round(r.u * 100), what = p >= 3 ? `~${p}% màu của ảnh này chưa có trong cặp học${name(r.groups)}` : 'Cặp học chưa đủ màu cho ảnh này';
    return r.e > Fit.RISK.strong ? ` ${what} – phần đó màu chỉ là đoán, dễ lệch (ước tính ~${Math.round(r.e)}/255); thêm cặp có những màu này.`
      : ` ${what} – phần đó là đoán; thêm một cặp có màu này để chắc hơn.`;
  }
  if (l.uns) {
    const r = Fit.unsureColors(l.uns, px), c = l.cov ? Fit.uncoveredColors(l.cov, px) : null, g = r.groups.length ? r.groups : c?.groups || [];
    const p = Math.round(Math.max(r.u, c?.u || 0) * 100), what = `${p >= 3 ? ` ~${p}% màu` : ' Một phần màu'} của ảnh này chưa có trong cặp học${name(g)}`;
    return r.mean > 3 ? `${what} – phần đó màu chỉ là đoán, dễ lệch; thêm cặp có những màu này.`
      : r.mean > 2 ? `${what} – phần đó là đoán; thêm một cặp có màu này để chắc hơn.` : '';
  }
  const { u, groups } = Fit.uncoveredColors(l.cov, px), p = Math.round(u * 100), what = name(groups);
  return u > 0.3 ? ` Ảnh này có ~${p}% màu chưa có trong cặp học${what} – phần đó màu chỉ là đoán, dễ lệch; thêm cặp có những màu này.`
    : u > 0.1 ? ` Ảnh này có ~${p}% màu chưa có trong cặp học${what} – phần đó là đoán; thêm một cặp có màu này để chắc hơn.` : '';
}
function refreshCover() {
  for (const l of state.looks) if (l.pair && (l.cov || l.uns)) {
    l.extra = (l.pairNote || '') + coverText(l); l.ghi_chu = matchNote(l.temp, l.extra, false, true);
    if (l.id === state.lookId) selectNote(l);
  }
}
async function refreshMatches() {
  const gen = ++matchGen;
  try { refreshCover(); } catch (e) { console.warn('độ phủ màu', e); }
  const list = state.looks.filter((l) => l.adaptive).sort((a, b) => (b.id === state.lookId) - (a.id === state.lookId));
  for (const l of list) {
    if (gen !== matchGen) return;
    const sel = l.id === state.lookId && !l._built.has(state.full);
    if (sel) syncVeil(true);
    let changed = false;
    try { changed = await ensureMatch(l); } catch (e) { console.warn('ghép màu lỗi', e); }
    if (sel) syncVeil(false);
    if (changed) { if (l.id === state.lookId) { selectNote(l); draw(); } renderThumbs(); }
    await new Promise((res) => setTimeout(res, 30));   // nhường cho giao diện
  }
}
/** Thống kê vùng của ảnh mẫu (chỉ khi mô-đun tách chủ thể đã cài – không tự tải). Làm tròn cho gọn bộ nhớ. */
async function refRegions(preview, px) {
  if (!state.ai.installed) return null;
  try {
    const seg = await AI.segment(preview, 640);
    if (!seg) return null;
    const st = regionStatsOf({ px, w: px.w, h: px.h }, AI.regionWeights(seg));
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    return st.map((row) => row.map((q) => ({ w: r4(q.w), a: r4(q.a), b: r4(q.b), c: r4(q.c) })));
  } catch (e) { console.warn('tách vùng ảnh mẫu lỗi', e); return null; }
}
const COLOR_ONLY_KEY = 'stl-match-coloronly';
async function createMatch(file) {
  if (!state.thumb || state.busy) return;
  const crisp = store.get(COLOR_ONLY_KEY) !== '1';
  busy(true, 'Đang ghép màu theo ảnh mẫu…');
  try {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const { preview } = await decode(file, 1024);
    const ref = await shrink(preview, 480);
    const refThumb = await refThumbURL(file);   // ảnh mẫu thu nhỏ: hiện góc khung ảnh để so màu (chỉ lưu trong máy)
    const refSRGB = detectColorSpace(head) !== 'p3';
    const px = lutInputPixels(ref, refSRGB, DEFAULT_ADJUST, null, false, MATCH_PX);   // P3 đúng như LUT nhận – lưu nguyên giá trị
    const tgt = { px };
    // độ giòn của mẫu: đo luôn (kể cả khi Chỉ lấy màu) – tắt Chỉ lấy màu sau này vẫn có Độ trong / Làm nét
    { const refOut = lutInputPixels(preview, refSRGB, DEFAULT_ADJUST, null, true, 1024); tgt.want = crispness(refOut, refOut.w, refOut.h); }
    const reg = await refRegions(preview, px);
    const { rgba, chinh, info, src } = await matchTo(tgt, { crisp });
    const png = await pngURL(rgba, LUT_N * LUT_N, LUT_N), pxURL = await pngURL(px, px.w, px.h);
    // chỉ là màu tạm: bấm Lưu mới ghi vào danh sách
    dropTempMatch();
    const m = { id: 'match-' + Date.now().toString(36), ten: 'Ghép tạm', png, chinh, temp: true, ref: refThumb, want: tgt.want, v: 2, px: pxURL };
    if (!crisp) m.crisp = false;
    if (reg) m.reg = reg;
    const l = addMatchLook(m, rgba);
    if (l.adaptive) { l._tgt = tgt; const r = { rgba, chinh, info, src }; l._built.set(state.full, r); l._cur = r; l.extra = matchExtra(r); l.ghi_chu = matchNote(true, l.extra, true); }
    tempMatch = m;
    const card = lookCard(l), gocCard = $('#looks .look[data-id=""]');
    gocCard.after(card);
    selectLook(l.id); commit(true); centerCard(card, true); renderThumbs();
    if (l.reg) ensureRegions();
    toast(info.ident ? 'Ảnh này trùng ảnh mẫu – màu giữ nguyên' : info.faint ? 'Ảnh mẫu khác cảnh quá – gần như giữ nguyên. Nên chọn ảnh mẫu cùng kiểu cảnh (người / phong cảnh / trong nhà…)' : info.w < 0.3 ? 'Ảnh mẫu khác cảnh – chỉ lấy nhẹ tông màu. Bấm Lưu nếu muốn giữ' : 'Đã ghép màu – bấm Lưu nếu muốn giữ màu này', 3800);
  } catch (e) { console.error(e); toast('Ghép màu lỗi: ' + e.message, 3500); thumbR.setImage(state.thumb, state.srcSRGB); renderThumbs(); }
  finally { busy(false); }
}

// ---------- học màu từ cặp ảnh Trước / Sau (cùng khung): LUT cố định, áp như bộ màu thường ----------
const PAIR_SIDE = 640;
let pairNew = true;   // lượt chọn ảnh này tạo màu mới (true) hay thêm vào pairAcc; pairAcc chỉ bị thay khi đã học xong màu mới
let pairBefore = null, pairAcc = null;   // pairAcc: các cặp đã học cho màu tạm hiện tại (Thêm cặp → học lại trên tất cả)
async function pairPixels(file) {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const { preview } = await decode(file, 1280);
  const px = lutInputPixels(preview, detectColorSpace(head) !== 'p3', DEFAULT_ADJUST, null, false, PAIR_SIDE);
  preview.close?.();
  return { px, w: px.w, h: px.h };
}
/** Đưa hai ảnh về cùng khung: cắt giữa theo tỉ lệ chung (nếu lệch), rồi cùng cỡ. */
function samePair(a, b) {
  const ra = a.w / a.h, rb = b.w / b.h, crop = Math.abs(ra / rb - 1) > 0.02, R = crop ? Math.min(ra, rb) : ra;
  const W = Math.min(a.w, b.w, Math.round(Math.min(a.h, b.h) * R)), H = Math.max(1, Math.round(W / R));
  const fit = (im) => {
    const c0 = new OffscreenCanvas(im.w, im.h); c0.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(im.px), im.w, im.h), 0, 0);
    let sw = im.w, sh = im.h; if (im.w / im.h > R) sw = im.h * R; else sh = im.w / R;
    const c = new OffscreenCanvas(W, H), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(c0, (im.w - sw) / 2, (im.h - sh) / 2, sw, sh, 0, 0, W, H);
    return { px: ctx.getImageData(0, 0, W, H).data, w: W, h: H };
  };
  return { a: fit(a), b: fit(b), crop };
}
function startPair(add = false) {
  if (!state.thumb || state.busy) return;
  pairNew = !(add && canAddPair());
  pairBefore = null;
  const f = $('#pair-file'); f.dataset.step = 'before';
  toast('Chọn ảnh TRƯỚC – ảnh gốc chưa chỉnh', 3000);
  f.click();
}
const canAddPair = () => !!(pairAcc?.id && tempMatch?.id === pairAcc.id);
/** Bảng nhỏ chờ trả lời: xong khi bấm nút trong bảng (done(v)) hoặc khi bảng bị đóng bằng Quay lại / bấm ra ngoài (null). */
function askSheet(sel) {
  const w = $(sel); let ok, set = false;
  const p = new Promise((r) => { ok = r; });
  const ob = new MutationObserver(() => w.hidden && done(null));
  const done = (v) => { if (set) return; set = true; ob.disconnect(); w.onclick = null; w.hidden = true; ok(v); };
  w.onclick = (e) => { if (e.target === w) done(null); };
  ob.observe(w, { attributes: true, attributeFilter: ['hidden'] });
  w.hidden = false;
  return { p, done };
}
/** Vẽ điểm ảnh P3 (như LUT nhận) lên canvas nhỏ, có thể qua một LUT. */
function paintPx(cv, px, w, h, lut = null, side = 320) {
  const s = Math.min(1, side / Math.max(w, h)), W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s));
  const opt = { colorSpace: 'display-p3' }, c = new OffscreenCanvas(w, h);
  c.getContext('2d', opt).putImageData(new ImageData(new Uint8ClampedArray(px), w, h, opt), 0, 0);
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d', { ...opt, willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, W, H);
  if (!lut) return;
  const im = x.getImageData(0, 0, W, H, opt), d = im.data, o = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { Fit.lutAt(lut, LUT_N, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, o); d[i] = o[0] * 255; d[i + 1] = o[1] * 255; d[i + 2] = o[2] * 255; }
  x.putImageData(im, 0, 0);
}
const pairGrid = () => Fit.coverageGrid(Float32Array.from(pairAcc.pairs.flatMap((q) => q.src)));
/** Thêm cặp: chọn thẳng ảnh Trước, hoặc đưa vài ảnh để app tìm tấm bù được nhiều màu còn thiếu nhất. */
function openAddPair() {
  if (!state.thumb || state.busy) return;
  if (!canAddPair()) { startPair(); return; }
  const px = curLutPx(), g = px ? Fit.uncoveredColors(pairGrid(), px).groups : [];
  $('#addpair-miss').textContent = g.length ? `Ảnh đang chỉnh còn thiếu màu: ${g.map((x) => x.name).join(', ')}.` : 'Thêm cặp thứ hai để màu chắc hơn trên ảnh khác cảnh.';
  $('#addpair-sheet').hidden = false;
}
const CAND_MAX = 24;
/** Ảnh này so với các ảnh Trước đã học: 'same' / 'near' / ''. */
const learnedLike = (sig) => { const k = pairAcc.pairs.map((q) => q.sig && Fit.sameImage(sig, q.sig)); return k.includes('same') ? 'same' : k.includes('near') ? 'near' : ''; };
/** Xếp hạng các ảnh Trước theo phần màu bù được cho ảnh đang chỉnh. Đọc lần lượt, chỉ giữ hình nhỏ + điểm; chưa học màu gì ở bước này. */
async function rankCandidates(files) {
  if (!canAddPair() || state.busy) return;
  const full = state.full, id = pairAcc.id, target = curLutPx(); if (!target) return;
  const seen = new Set(), list = files.filter((f) => { const k = `${f.name}|${f.size}|${f.lastModified}`; return !seen.has(k) && seen.add(k); }), over = list.length > CAND_MAX;
  if (over) list.length = CAND_MAX;
  let stop = false, bad = 0, dup = 0; const out = [], base = pairGrid();
  const raw = lutInputPixels(state.thumb, state.srcSRGB, DEFAULT_ADJUST), self = Fit.imageSig({ px: raw, w: raw.w, h: raw.h });
  busy(true, 'Đang xem ảnh…', () => { stop = true; });
  try {
    for (let i = 0; i < list.length && !stop; i++) {
      busyText(`Đang xem ảnh ${i + 1}/${list.length}… ${Math.round((i / list.length) * 100)}%`);
      await new Promise((r) => setTimeout(r, 0));
      try {
        const im = await pairPixels(list[i]), extra = Fit.beforeGrid(im);
        if (!extra) { bad++; continue; }
        const sig = Fit.imageSig(im), like = learnedLike(sig);
        if (like === 'same' || out.some((o) => Fit.sameImage(sig, o.sig) === 'same')) { dup++; continue; }   // lặp lại ảnh cũ không thêm màu mới dù điểm vẫn tăng
        const cv = document.createElement('canvas'); paintPx(cv, im.px, im.w, im.h, null, 200);
        out.push({ file: list[i], cv, sig, near: like === 'near', self: Fit.sameImage(sig, self) === 'same', score: Fit.coverGain(base, extra, target) });
      } catch { bad++; }
    }
  } finally { busy(false); if (state.thumb) { thumbR.setImage(state.thumb, state.srcSRGB); renderThumbs(); } }
  if (stop || state.full !== full || !canAddPair() || pairAcc.id !== id) return;
  if (!out.length) { toast(dup ? 'Các ảnh này đã học rồi – chọn ảnh khác' : 'Không có ảnh nào dùng được trong số đã chọn', 3500, { label: 'Chọn lại', run: openAddPair }); return; }
  // ảnh gần giống ảnh đã học và chính ảnh đang chỉnh: vẫn chọn được, nhưng không gợi ý
  const plain = (c) => !c.near && !c.self;
  out.sort((a, b) => plain(b) - plain(a) || b.score - a.score);
  const box = $('#cand-list'), good = plain(out[0]) && out[0].score >= Fit.GAIN_MIN;
  const { p, done } = askSheet('#cand-sheet');
  box.replaceChildren(...out.map((c, i) => {
    const b = document.createElement('button'), fit = plain(c) && c.score >= Fit.GAIN_MIN;
    b.type = 'button'; b.dataset.score = c.score.toFixed(4); b.className = 'cand' + (i === 0 && good ? ' best' : fit || c.self ? '' : ' weak');
    const t = Object.assign(document.createElement('span'), { className: 'cand-t', textContent: c.self ? 'Ảnh đang chỉnh' : c.near ? 'Giống ảnh đã học' : i === 0 && good ? 'Nên dùng' : fit ? 'Dùng được' : 'Bù ít màu' });
    b.append(c.cv, t); b.setAttribute('aria-label', `Ảnh ${i + 1}: ${t.textContent}`);
    if (c.self) b.append(Object.assign(document.createElement('span'), { className: 'cand-n', textContent: 'có ảnh Sau thì học thẳng' }));
    b.addEventListener('click', () => done(c)); return b;
  }));
  box.scrollLeft = 0;
  $('#cand-note').textContent = (good ? 'Chọn tấm bạn có ảnh Sau: cùng tấm đó, đã chỉnh đúng màu này.' : 'Các ảnh này bù được ít màu còn thiếu – vẫn chọn được, hoặc thử ảnh có màu khác.')
    + (over ? ` Chỉ xem ${CAND_MAX} ảnh đầu.` : '') + (dup ? ` Đã bỏ ${dup} ảnh trùng.` : '') + (bad ? ` ${bad} ảnh không dùng được.` : '');
  $('#cand-cancel').onclick = () => done(null);
  $('#cand-more').onclick = () => { done(null); $('#cand-file').click(); };
  const c = await p; box.replaceChildren();
  if (!c || !canAddPair() || pairAcc.id !== id) return;
  $('#pair-file').dataset.step = 'before'; pairNew = false;
  await onPairFile(c.file);
}
/** Học lại xong: xem màu cũ / mới trên chính ảnh đang chỉnh. Chỉ thay khi bấm Dùng màu mới. */
async function askNewLut(old, rgba, n) {
  const px = curLutPx(); if (!px) return 'na';   // không có gì để so
  paintPx($('#newlut-old'), px, px.w, px.h, old, 480); paintPx($('#newlut-new'), px, px.w, px.h, rgba, 480);
  $('#newlut-cap').textContent = `Mới · ${n} cặp`;
  const { p, done } = askSheet('#newlut-sheet');
  $('#newlut-keep').onclick = () => done(false); $('#newlut-use').onclick = () => done(true);
  return p;
}
async function onPairFile(file) {
  const f = $('#pair-file');
  if (f.dataset.step === 'before') {
    busy(true, 'Đang đọc ảnh Trước…');
    try { pairBefore = await pairPixels(file); } catch (e) { toast('Không đọc được ảnh: ' + e.message, 3000); return; }
    finally { busy(false); thumbR.setImage(state.thumb, state.srcSRGB); }
    pairBefore.sig = Fit.imageSig(pairBefore);
    const like = !pairNew && canAddPair() && learnedLike(pairBefore.sig);
    f.dataset.step = 'after';
    toast((like ? 'Ảnh Trước này giống ảnh đã học nên ít thêm màu mới. Vẫn muốn dùng thì chọn ảnh SAU' : 'Đã có ảnh Trước – giờ chọn ảnh SAU') + ' (đã chỉnh màu, cùng khung)', 12000, { label: 'Chọn ảnh Sau', run: () => f.click() });
    return;
  }
  if (!pairBefore) return;
  const full = state.full;
  busy(true, 'Đang học màu từ cặp ảnh…');
  try {
    const after = await pairPixels(file);
    thumbR.setImage(state.thumb, state.srcSRGB);
    const { a, b, crop } = samePair(pairBefore, after);
    const off = Fit.align(a, b, 8);
    if (off.ncc < 0.3) { toast('Hai ảnh không cùng khung – cần ảnh Trước và Sau của CÙNG một tấm', 4500); return; }
    await new Promise((r) => setTimeout(r, 20));
    const s = Fit.pairSamples(a, b, off);
    if (s.n < Fit.PAIR_MIN) { toast('Cặp ảnh quá ít điểm dùng được (ảnh quá nhỏ hoặc cháy sáng)', 3500); return; }
    // tách 1/5 số điểm để đo sai lệch (không dùng để học)
    if (!pairNew && !canAddPair()) { pairBefore = null; toast('Màu đang thử không còn – học lại từ đầu', 3500); return; }
    const acc = !pairNew ? { id: pairAcc.id, pairs: [...pairAcc.pairs] } : { id: null, pairs: [] };   // bản sao: giữ màu cũ thì các cặp cũ còn nguyên
    // mỗi cặp: 4/5 điểm để học, 1/5 để đo trên chính cặp đó
    const P = { src: [], dst: [], tsrc: [], tdst: [], sig: pairBefore.sig };
    for (let i = 0; i < s.n; i++) {
      const T = i % 5 === 4, ps = T ? P.tsrc : P.src, pd = T ? P.tdst : P.dst;
      ps.push(s.src[3 * i], s.src[3 * i + 1], s.src[3 * i + 2]); pd.push(s.dst[3 * i], s.dst[3 * i + 1], s.dst[3 * i + 2]);
    }
    acc.pairs.push(P); acc.n = acc.pairs.length;
    const cat = (list, k) => Float32Array.from(list.flatMap((q) => q[k]));
    const prior = await import('./lutprior.js').then((m) => m.default).catch(() => null);   // thiếu tệp: dùng bộ giải 1.10.6
    const fit = Fit.fitLut(cat(acc.pairs, 'src'), cat(acc.pairs, 'dst'), { n: LUT_N, info: true, prior }), rgba = fit.rgba;
    const err = Fit.pairError(rgba, LUT_N, cat(acc.pairs, 'tsrc'), cat(acc.pairs, 'tdst'));
    // kiểm tra trên cảnh khác: lần lượt bỏ riêng một cặp ra, học từ các cặp còn lại rồi đo trên cặp đã bỏ
    let cross = null;
    if (acc.n >= 2) {
      const ks = acc.pairs.map((_, k) => k).slice(-6);   // nhiều cặp: chỉ kiểm 6 cặp mới nhất cho nhanh
      let sum = 0;
      for (const k of ks) {
        busyText(`Đang kiểm tra trên cảnh khác · ${ks.indexOf(k) + 1}/${ks.length}…`);
        await new Promise((r) => setTimeout(r, 10));
        const rest = acc.pairs.filter((_, j) => j !== k), q = acc.pairs[k];
        const lk = Fit.fitLut(cat(rest, 'src'), cat(rest, 'dst'), { n: LUT_N, prior });
        sum += Fit.pairError(lk, LUT_N, Float32Array.from([...q.src, ...q.tsrc]), Float32Array.from([...q.dst, ...q.tdst]));
      }
      cross = sum / ks.length;
    }
    // thêm cặp: chỉ thay khi người dùng bấm Dùng màu mới. Thiếu gì để so (màu cũ, điểm ảnh) thì giữ màu cũ.
    const valid = () => state.full === full && tempMatch?.id === acc.id && pairAcc?.id === acc.id;
    if (acc.id) {
      if (!valid()) return;
      const old = lutCache.get(acc.id) || await pngPixels(tempMatch.png).catch(() => null);
      busy(false);
      const use = old?.length === rgba.length ? await askNewLut(old, rgba, acc.n) : 'na';
      if (!valid()) return;
      if (use !== true) {
        pairBefore = null;
        toast(use === 'na' ? 'Chưa so được màu cũ và mới – vẫn giữ màu cũ' : 'Vẫn giữ màu cũ – cặp vừa thêm không được dùng', 4000, { label: 'Thêm cặp khác', run: openAddPair }); return;
      }
    }
    const png = await pngURL(rgba, LUT_N * LUT_N, LUT_N);
    if (acc.id ? !valid() : state.full !== full) return;
    const note = cross == null
      ? ` Học từ 1 cặp ảnh: khớp ảnh học ~${err.toFixed(1)}/255 – chưa kiểm tra trên cảnh khác (thêm cặp để kiểm).`
      : ` Học từ ${acc.n} cặp ảnh: khớp ảnh học ~${err.toFixed(1)}/255, thử trên cảnh không dùng để học ~${cross.toFixed(1)}/255${cross > 3 * err + 4 ? ' (lệch nhiều – nên thêm cặp có màu giống ảnh cần chỉnh)' : ''}.`;
    const grid = Fit.coverageGrid(cat(acc.pairs, 'src')), cov = covEncode(grid), uns = covEncode(fit.unsure, UNS_SCALE), risk = fit.risk ? covEncode(fit.risk, UNS_SCALE) : undefined;
    if (acc.id) {   // thêm cặp: học lại, thay LUT của màu tạm
      const l = state.looks.find((x) => x.id === acc.id);
      Object.assign(tempMatch, { png, note, pair: acc.n, cov, uns, risk });
      l.pairNote = note; l.cov = covDecode(cov); l.uns = covDecode(uns, UNS_SCALE); l.risk = risk && covDecode(risk, UNS_SCALE); l.pair = acc.n; lutCache.set(l.id, rgba);
      l.extra = note + coverText(l); l.ghi_chu = matchNote(true, l.extra, false, true);
      view.addLut(l.id, rgba, LUT_N); thumbR.addLut(l.id, rgba, LUT_N);
      selectLook(l.id); commit(true); renderThumbs();
    } else {
      // dựng xong màu mới rồi mới gỡ màu tạm cũ: lỗi giữa chừng thì màu cũ và các cặp của nó còn nguyên
      const m = { id: 'match-' + Date.now().toString(36), ten: 'Clone tạm', png, temp: true, ref: await refThumbURL(file), pair: acc.n, note, cov, uns, risk, v: 2 };
      if (state.full !== full) return;
      let l, card;
      try {
        l = addMatchLook(m, rgba);
        l.extra = note + coverText(l); l.ghi_chu = matchNote(true, l.extra, false, true);
        card = lookCard(l); $('#looks .look[data-id=""]').after(card);
      } catch (e) {
        const i = state.looks.findIndex((x) => x.id === m.id); if (i >= 0) state.looks.splice(i, 1);
        lutCache.delete(m.id); delete state.intensity[m.id]; card?.remove(); throw e;
      }
      dropTempMatch();
      tempMatch = m; acc.id = m.id;
      selectLook(l.id); commit(true); centerCard(card, true); renderThumbs();
    }
    pairAcc = acc; pairBefore = null;
    const warn = off.ncc < 0.5 ? 'Hai ảnh lệch khung khá nhiều – màu có thể chưa đúng. ' : crop ? 'Hai ảnh khác tỉ lệ – đã cắt giữa cho khớp. ' : '';
    toast(warn + `Đã học màu từ ${acc.n} cặp – thêm cặp khác để màu chắc hơn, bấm Lưu để giữ`, 6000, { label: 'Thêm cặp', run: openAddPair });
  } catch (e) { console.error(e); toast('Học màu lỗi: ' + e.message, 3500); }
  finally { busy(false); thumbR.setImage(state.thumb, state.srcSRGB); }
}
/** Thẻ Ghép màu: chọn cách ghép. */
function openCloneSheet() {
  if (!state.thumb) return;
  $('#clone-coloronly').checked = store.get(COLOR_ONLY_KEY) === '1';
  $('#clone-more').hidden = !canAddPair();
  $('#clone-sheet').hidden = false;
}
function closeCloneSheet() { $('#clone-sheet').hidden = true; }
function removeMatchLook(id, save = true) {
  const i = state.looks.findIndex((l) => l.id === id && l.user);
  if (i < 0) return;
  state.looks.splice(i, 1); lutCache.delete(id);
  $(`#looks .look[data-id="${CSS.escape(id)}"]`)?.remove();
  if (save) store.set(MATCH_KEY, JSON.stringify(matchList().filter((m) => m.id !== id)));
  if (state.lookId === id) { selectLook(null); commit(true); }
}

function lookCard(l) {
  const b = document.createElement('button');
  b.className = 'look' + (l.user ? ' user' : ''); b.dataset.id = l.id ?? '';
  b.innerHTML = '<canvas class="look-thumb" width="120" height="160"></canvas><span class="look-name"></span>';
  b.querySelector('.look-name').textContent = l.ten;
  b.addEventListener('click', () => { selectLook(l.id); commit(true); centerCard(b, true); noteRecent(l.id); });
  if (l.id && !l.user) b.addEventListener('contextmenu', (e) => { e.preventDefault(); toggleFav(l.id); });   // giữ lâu: ghim / bỏ ghim
  if (l.user) b.addEventListener('contextmenu', (e) => {   // giữ lâu (điện thoại) / chuột phải: xoá màu ghép
    e.preventDefault();
    if (l.temp) { dropTempMatch(); selectLook(state.lookId); commit(true); return; }
    openMatchSheet(l.id);
  });
  return b;
}
function buildCards() {
  const wrap = $('#looks');
  wrap.innerHTML = '';
  const add = document.createElement('button');
  add.className = 'look look-add'; add.type = 'button'; add.dataset.id = '__add';
  add.innerHTML = '<span class="look-thumb add-thumb" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="3.5" y="5" width="9" height="12" rx="2.2"/><rect x="11.5" y="7" width="9" height="12" rx="2.2" fill="currentColor" fill-opacity=".18"/><path d="M15 3v3M13.5 4.5h3"/></svg></span><span class="look-name">Ghép màu</span>';
  add.title = 'Theo một ảnh có màu bạn thích, hoặc học từ cặp ảnh Trước / Sau';
  add.addEventListener('click', openCloneSheet);
  wrap.appendChild(add);
  for (const l of [{ id: null, ten: 'Gốc' }, ...state.looks]) wrap.appendChild(lookCard(l));
  wrap.addEventListener('scroll', tiltCards, { passive: true });
}
/**
 * Thứ tự thẻ màu: Gốc, rồi theo looks.json (đã xếp theo nhóm). Ảnh/video từ Pocket -> nhóm P4 lên ngay sau Gốc,
 * kèm nhãn "Pocket". Chỉ đổi chỗ thẻ (giữ ảnh thu nhỏ), không dựng lại.
 */
const FAV_KEY = 'stl-look-fav', RECENT_KEY = 'stl-look-recent', RECENT_MAX = 4;
const readIds = (k) => { try { const v = JSON.parse(store.get(k) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const favIds = () => readIds(FAV_KEY).filter((id) => lookOf(id) && !lookOf(id).temp);
/** Màu vừa dùng: ghi lại khi chọn (không đổi chỗ thẻ ngay – tránh dải màu nhảy dưới tay), xếp lại khi mở ảnh mới. */
function noteRecent(id) {
  if (!id || lookOf(id)?.temp) return;
  store.set(RECENT_KEY, JSON.stringify([id, ...readIds(RECENT_KEY).filter((x) => x !== id)].slice(0, 12)));
}
function toggleFav(id = state.lookId) {
  const l = lookOf(id); if (!l || l.temp) return;
  const list = readIds(FAV_KEY), on = !list.includes(id);
  if (!store.set(FAV_KEY, JSON.stringify(on ? [id, ...list] : list.filter((x) => x !== id)))) { toast('Không lưu được – bộ nhớ trình duyệt đầy', 2500); return; }
  syncFavBtn(); orderCards(undefined, true);
  toast(on ? `Đã ghim ${l.ten} vào Yêu thích` : `Đã bỏ ghim ${l.ten}`, 1800);
}
function syncFavBtn() {
  const b = $('#btn-fav'); if (!b) return;
  const l = lookOf(state.lookId), on = !!l && favIds().includes(l.id);
  b.hidden = !l || !!l.temp;
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Bỏ ghim màu này khỏi Yêu thích' : 'Ghim màu này vào Yêu thích');
  b.title = on ? 'Bỏ ghim khỏi Yêu thích' : 'Ghim vào Yêu thích (đưa lên đầu danh sách)';
}
/**
 * Thứ tự thẻ màu: Gốc, (ảnh Pocket: nhóm P4), Yêu thích, Gần đây, rồi theo looks.json (đã xếp theo nhóm).
 * Chỉ đổi chỗ thẻ (giữ ảnh thu nhỏ), không dựng lại.
 */
function orderCards(pocket, force = false) {
  const wrap = $('#looks');
  pocket = pocket === undefined ? wrap.dataset.pocket === 'true' : !!pocket;
  const ids = state.looks.map((l) => l.id), p4 = pocket ? ids.filter((id) => lookOf(id)?.nhom === 'P4') : [];
  const fav = favIds().filter((id) => !p4.includes(id));
  const rec = readIds(RECENT_KEY).filter((id) => lookOf(id) && !lookOf(id).temp && !p4.includes(id) && !fav.includes(id)).slice(0, RECENT_MAX);
  const sig = [pocket, fav, rec, ids.length].join('|');
  if (!force && wrap.dataset.sig === sig) return;
  const first = wrap.dataset.pocket !== String(pocket);
  wrap.dataset.sig = sig; wrap.dataset.pocket = String(pocket);
  const cards = new Map([...wrap.children].map((c) => [c.dataset.id, c]));
  const top = [...p4, ...fav, ...rec];
  const order = ['', ...top, ...ids.filter((id) => !top.includes(id))];
  for (const id of order) {
    const c = cards.get(id); if (!c) continue;
    c.classList.toggle('pocket-first', p4.includes(id));
    c.classList.toggle('fav', fav.includes(id));
    if (id && id === fav[0]) c.dataset.grp = 'Yêu thích'; else if (id && id === rec[0]) c.dataset.grp = 'Gần đây'; else delete c.dataset.grp;
    wrap.appendChild(c);
  }
  if (pocket && first) showHint('pocket', 'Ảnh từ Pocket – màu P4 được đưa lên đầu');
  const act = wrap.querySelector('.look.active'); if (act) centerCard(act, false);
}
function centerCard(el, smooth) {
  const wrap = $('#looks');
  if (sidePanel()) { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' }); return; }
  wrap.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - wrap.clientWidth / 2, behavior: smooth ? 'smooth' : 'auto' });
  requestAnimationFrame(tiltCards);
}
function tiltCards() {
  if (sidePanel()) return;
  const wrap = $('#looks'), mid = wrap.scrollLeft + wrap.clientWidth / 2;
  for (const el of wrap.children) {
    const d = (el.offsetLeft + el.offsetWidth / 2 - mid) / Math.max(1, wrap.clientWidth);
    const k = Math.max(-1, Math.min(1, d * 1.6));
    // thẻ giữa to nhất, ra hai bên nhỏ dần và hơi chìm xuống – không lật 3D
    const a = Math.abs(k);
    el.style.transform = `translateY(${(a * 5).toFixed(1)}px) scale(${(1 - a * 0.07).toFixed(3)})`;
  }
}

let thumbTimer = 0, thumbJob = 0;
/** Trình duyệt (Android thiếu bộ nhớ) có thể thu hồi bộ vẽ ảnh nhỏ -> thẻ màu trống: dựng lại. */
function reviveThumbR() {
  if (!thumbR.gl.isContextLost()) return;
  try {
    thumbR = new Renderer(new OffscreenCanvas(THUMB_MAX, THUMB_MAX), { preserve: true });
    for (const [id, rgba] of lutCache) if (!id.includes('#')) thumbR.addLut(id, rgba, LUT_N);
    thumbR.setImage(state.thumb, state.srcSRGB);
  } catch (e) { console.warn('dựng lại bộ vẽ ảnh nhỏ lỗi', e); }
}
/** Vẽ lại ảnh nhỏ của các card màu – chia theo khung hình (card đang chọn/đang thấy trước) để list hiện ngay, không khựng. */
function renderThumbs(delay = 0) {
  clearTimeout(thumbTimer);
  const job = ++thumbJob;
  thumbTimer = setTimeout(() => {
    // chưa mở ảnh: vẽ thẻ bằng ảnh mẫu có sẵn của app để vẫn thấy mỗi màu trông ra sao
    const demo = !state.thumb;
    if (demo && !sampleThumb) return;
    reviveThumbR();
    if (demo) thumbR.setImage(sampleThumb, true);
    const t = state.thumb || sampleThumb, k = demo ? 0 : state.geo.k, ori = oriSize(t.width, t.height, k);
    const v = { origin: [-ori[0] / 2, -ori[1] / 2], size: ori, ori, theta: 0, k, flip: demo ? false : state.geo.flip };
    const cards = $$('.look'), strip = cards[0]?.parentElement;
    const sr = strip?.getBoundingClientRect();
    const seen = (c) => { if (!sr || !sr.width) return 0; const r = c.getBoundingClientRect(); return r.width && r.right > sr.left - 40 && r.left < sr.right + 40 && r.bottom > sr.top - 40 && r.top < sr.bottom + 40 ? 1 : 0; };
    const rank = (c) => c.classList.contains('active') ? 2 : seen(c);
    const ranked = cards.map((c) => [rank(c), c]).sort((a, b) => b[0] - a[0]);
    let sized = false, first = true;
    const step = () => {
      if (job !== thumbJob || (!demo && !state.thumb) || (demo && state.thumb)) return;
      if (!sized) { thumbR.resize(ori[0], ori[1]); sized = true; }
      const t0 = performance.now();
      while (ranked.length) {
        if (first ? ranked[0][0] === 0 : performance.now() - t0 > 8) break;   // khung đầu: card đang chọn + đang thấy
        const [, card] = ranked.shift(), cv = card.querySelector('canvas'), id = card.dataset.id || null;
        if (!cv) continue;
        // bộ vẽ thẻ chỉ nhận LUT khi cần vẽ thẻ đó (không đẩy cả ~30 bộ màu lên 2 bộ vẽ ngay từ đầu)
        if (id && !thumbR.luts.has(id)) { if (lutCache.has(id)) thumbR.addLut(id, lutCache.get(id), LUT_N); else continue; }
        const tp = demo ? null : toneParams(id, 1);
        if (tp && thumbR.toneGrid !== toneOf.grid) thumbR.setTone(toneOf.grid);
        thumbR.render({ lutId: id, intensity: 1, adjust: demo ? { ...DEFAULT_ADJUST } : { ...effectiveAdjust(id, 1), sharpen: 0 }, view: v, outSRGB: true, tone: tp });
        const ctx = cv.getContext('2d');
        const s = Math.max(cv.width / ori[0], cv.height / ori[1]), w = ori[0] * s, h = ori[1] * s;
        ctx.drawImage(thumbR.canvas, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
        if (card.classList.contains('active')) padSource();
      }
      first = false;
      if (ranked.length) requestAnimationFrame(step); else padSource();
    };
    step();
  }, delay);
}


// ---------- tab Màu – nâng cao: ô XY (ngang = cường độ, dọc = phơi sáng) + thanh nhiệt độ ----------
function padSync() {
  if (!pad) return;
  const a = state.adjust, ic = icamPad();
  if (ic) pad.set((a.icamC + 100) / 200, (a.icamT + 100) / 200);
  else pad.set(state.lookId ? state.intensity[state.lookId] / 100 : 0, (a.exposure + 100) / 200);
  tempS.set(a.temperature);
  $('#xy-exp').textContent = ic ? `Tone ${sign(a.icamT)} · Màu ${sign(a.icamC)}` : 'Sáng ' + sign(a.exposure);
  $('#xy-hx').textContent = ic ? '↔ Màu: nhạt – đậm' : '↔ Cường độ màu';
  $('#xy-hy').textContent = ic ? '↕ Tone: sâu – sáng' : '↕ Độ sáng';
  $('#xy-pad').setAttribute('aria-label', ic ? 'Ô Icam – ngang: màu · dọc: tông' : 'Ô chỉnh – ngang: cường độ màu · dọc: độ sáng');
  $('#xy-pad').setAttribute('role', 'group');
  $('#xy-temp-value').textContent = sign(state.adjust.temperature);
}
/** Bộ màu đang chọn có chuỗi Icam → ô 2 chiều thành ô Tone/Màu. */
function icamPad() { return !!lookOf()?.icam && state.media !== 'video'; }
function padSource() {
  if (!pad || !state.adv) return;
  const card = $$('.look').find((c) => (c.dataset.id || null) === state.lookId);
  pad.setSource(card?.querySelector('canvas'));
}
function applyAdv() {
  $('#btn-adv').setAttribute('aria-pressed', String(state.adv));
  $('#intensity').style.display = state.adv ? 'none' : '';
  $('#xy-wrap').hidden = !state.adv;
  if (state.adv) { padSync(); padSource(); requestAnimationFrame(() => pad.draw()); } else dialI.draw();
  // bảng cao/thấp theo chế độ: đo lại để ảnh co/giãn theo (không giữ chiều cao lớn nhất của chế độ kia)
  refPanel = 0; requestAnimationFrame(() => { fitCanvas(); draw(); });
}
function initAdv() {
  state.adv = store.get('stl-adv') === '1';
  pad = new XYPad($('#xy-pad'), {
    def: [1, 0.5],
    names: () => (icamPad() ? ['Icam, màu', 'Icam, tông'] : ['Cường độ ' + (lookOf()?.ten || 'màu'), 'Độ sáng']),
    say: (k, v) => (!icamPad() && k === 0 ? Math.round(v * 100) + ' phần trăm' : spoken(Math.round(v * 200 - 100), true)),
    onInput: (x, y) => {
      if (icamPad()) {   // Icam: ô 2 chiều điều khiển chuỗi xử lý (dọc = tone, ngang = màu)
        state.adjust.icamT = Math.round(y * 200 - 100); state.adjust.icamC = Math.round(x * 200 - 100);
        padSync(); draw(); return;
      }
      if (state.lookId) { const v = Math.round(x * 100); state.intensity[state.lookId] = v; dialI.set(v); showValue($('#intensity-value'), String(v), '%'); }
      state.adjust.exposure = Math.round(y * 200 - 100);
      if (state.adjustParam === 'exposure') dialA.set(state.adjust.exposure);
      refreshAdjustUI(); draw();
    },
    onEnd: () => { renderThumbs(120); commit(); },
    onReset: () => {
      if (icamPad()) { state.adjust.icamT = 0; state.adjust.icamC = 0; refreshAll(); commit(); return; }
      if (state.lookId) state.intensity[state.lookId] = 100;
      state.adjust.exposure = 0; refreshAll(); commit();
    },
  });
  tempS = new TempSlider($('#xy-temp'), {
    onInput: (v) => {
      state.adjust.temperature = v;
      if (state.adjustParam === 'temperature') dialA.set(v);
      refreshAdjustUI(); draw();
    },
    onEnd: () => { renderThumbs(120); commit(); },
  });
  $('#btn-fav').addEventListener('click', () => toggleFav());
  $('#btn-adv').addEventListener('click', () => { state.adv = !state.adv; store.set('stl-adv', state.adv ? '1' : '0'); applyAdv(); });
  applyAdv();
}

/**
 * Hộp thoại (bảng Lưu, Sửa màu ghép, màn lỗi): mở thì đưa tiêu điểm vào trong và giữ Tab quanh quẩn bên trong,
 * đóng thì trả tiêu điểm về nút đã mở nó.
 */
const FOCUSABLE = 'button:not([disabled]):not([hidden]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
function initDialogs() {
  const wraps = [...$$('.sheet-wrap'), $('#gl-fail')];
  const vis = (el) => !el.hidden && el.getClientRects().length > 0;
  const items = (w) => [...w.querySelectorAll(FOCUSABLE)].filter(vis);
  for (const w of wraps) {
    w.querySelector('[role=dialog], [role=alertdialog]')?.setAttribute('aria-modal', 'true');
    new MutationObserver(() => {
      if (!w.hidden) {
        if (w._ret) return;
        w._ret = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
        requestAnimationFrame(() => { if (!w.contains(document.activeElement)) items(w)[0]?.focus(); });
      } else {
        const r = w._ret; w._ret = null;
        if (r?.isConnected && (w.contains(document.activeElement) || document.activeElement === document.body)) r.focus();
      }
    }).observe(w, { attributes: true, attributeFilter: ['hidden'] });
  }
  addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const w = wraps.filter((x) => !x.hidden).at(-1); if (!w) return;
    const f = items(w); if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  });
}
function selectNote(l) {
  $('#look-title').textContent = l ? l.ten : 'Gốc';
  $('#look-note').textContent = l ? l.ghi_chu : 'Ảnh gốc, chưa áp bộ màu';
  $('#look-note').classList.remove('expanded'); $('#look-note').setAttribute('aria-expanded', 'false');
}
function selectLook(id) {
  if (id && !state.looks.some((x) => x.id === id)) id = null;   // màu tạm đã bỏ
  state.lookId = id;
  for (const c of $$('.look')) c.classList.toggle('active', (c.dataset.id || null) === id);
  const l = state.looks.find((x) => x.id === id);
  selectNote(l);
  const kb = $('#btn-keep'); if (kb) kb.hidden = !l?.temp;
  const eb = $('#btn-edit-match'); if (eb) eb.hidden = !(l?.user && !l.temp);
  syncFavBtn();
  if (l?.adaptive && state.full && !l._built.has(state.full)) refreshMatches();
  syncMatchRef();
  $('#intensity').classList.toggle('disabled', !l);
  dialI.set(l ? state.intensity[id] : 0);
  showValue($('#intensity-value'), String(l ? state.intensity[id] : 0), '%');
  $('#intensity-value').style.visibility = l ? '' : 'hidden';   // Gốc: không có cường độ
  layoutSplit(); draw(); ensureRegions(); padSync(); padSource();
}

/**
 * Thông số chỉnh thực tế = thanh người dùng + thông số đi kèm bộ màu (nhân cường độ).
 * Ví dụ O1 kèm độ trong/nét/tương phản để giống ảnh mẫu.
 */
function effectiveAdjust(lookId = state.lookId, intensity = lookId ? state.intensity[lookId] / 100 : 0, base = state.adjust) {
  const l = state.looks.find((x) => x.id === lookId);
  if (state.media === 'video') base = { ...base, flash: 0 };
  if (!l?.chinh) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(l.chinh)) {
    const a = ADJUST.find((x) => x.id === k);
    out[k] = Math.max(a?.min ?? -100, Math.min(a?.max ?? 100, (out[k] || 0) + v * intensity));
  }
  return out;
}

// ---------- theo vùng (cần mô-đun AI) ----------
function lookOf(id = state.lookId) { return state.looks.find((x) => x.id === id); }
// Icam: bản đồ ánh sáng của ảnh đang mở (tính một lần cho mỗi ảnh, từ ảnh xem trước)
let toneOf = { img: null, grid: null };
function toneGridFor() {
  if (!state.preview) return null;
  if (toneOf.img !== state.full) { toneOf = { img: state.full, grid: toneGrid(state.preview) }; view.setTone(toneOf.grid); }
  return toneOf.grid;
}
/** Thông số nén tông theo vùng của bộ màu đang chọn (null nếu bộ màu không có phần Icam). */
function toneParams(id = state.lookId, k = (state.intensity[id] ?? 100) / 100) {
  const l = lookOf(id);
  if (!l?.icam || state.media === 'video' || !state.preview) return null;
  const a = state.adjust;
  const p = icamTone(toneGridFor(), l.icam, k, { t: (a.icamT || 0) / 100, c: (a.icamC || 0) / 100 });
  if (p && !(state.ai.weights && state.ai.forImage === state.full)) p.people = 0;
  return p;
}
/** {lutId, region} cho bộ màu hiện tại: có mặt nạ thì dùng bản theo vùng, không thì bảng màu thường. */
function lookRender(id = state.lookId) {
  const l = lookOf(id);
  if (state.media === 'video') return { lutId: id, region: null };   // video: chỉ phần màu chung
  if (l?.vung && state.ai.weights && state.ai.forImage === state.full) {
    return { lutId: id + '#vung', region: { curvesId: id, det1: l.vung.khoi_nho, det2: l.vung.khoi_lon, smooth: l.vung.min, light: !!l.vung.den_flash } };
  }
  if (l?.reg && id === state.lookId && matchRegion(l)) return { lutId: id, region: { curvesId: id, det1: ZERO4, det2: ZERO4, smooth: ZERO4, light: false } };
  return { lutId: id, region: null };
}
// Phần AI chạy ở luồng nền (js/ai/worker.js) để giao diện không bị đứng; lỗi worker thì chạy tại chỗ.
let aiWorker = null, aiJob = 0;
function getAiWorker() {
  if (!aiWorker) { aiWorker = new Worker(new URL('./ai/worker.js', import.meta.url)); nativeAi.serve(aiWorker); }
  return aiWorker;
}
function aiRunWorker(bitmap, light, onSeg) {
  getAiWorker();
  const id = ++aiJob;
  return new Promise((resolve, reject) => {
    const fail = (e) => { cleanup(); aiWorker?.terminate(); aiWorker = null; reject(e instanceof Error ? e : new Error(e?.message || 'worker')); };
    const msg = (e) => {
      const d = e.data; if (d.id !== id) return;
      if (d.error) { cleanup(); reject(new Error(d.error)); }
      else if (d.stage === 'seg') onSeg(d.weights);
      else { cleanup(); resolve(d.stage === 'none' ? { none: true } : { light: d.light }); }
    };
    const cleanup = () => { aiWorker?.removeEventListener('message', msg); aiWorker?.removeEventListener('error', fail); };
    aiWorker.addEventListener('message', msg); aiWorker.addEventListener('error', fail);
    aiWorker.postMessage({ id, bitmap, light, aiState: nativeAi.state }, [bitmap]);
  });
}
async function aiRunHere(light, onSeg) {
  await new Promise((r) => setTimeout(r, 50));   // cho giao diện vẽ trạng thái trước
  const seg = await AI.segment(state.preview, 1024);
  if (!seg) return { none: true };
  onSeg(AI.regionWeights(seg));
  if (!light) return { light: null };
  await new Promise((r) => setTimeout(r, 30));
  return { light: lightMap(await Depth.depth(state.preview, seg.w, seg.h), seg) };
}
async function ensureRegions() {
  const l = lookOf();
  if (state.media === 'video') return refreshAiNote();
  const needSkin = state.skin.tone !== 'off' || (state.adjust.soft || 0) > 0;   // tông da / mịn da: tách da bằng mô-đun AI sẵn có
  if ((!l?.vung && !needSkin && !l?.icam?.people && !l?.reg) || !state.preview) return refreshAiNote();
  if (!state.ai.installed) return refreshAiNote();
  // đã có mặt nạ; Gx7 cần thêm ánh sáng mà chưa có (lần trước chạy cho tông da) -> chạy lại
  if (state.ai.forImage === state.full && state.ai.weights && !(l?.vung?.den_flash && !state.ai.light)) return refreshAiNote();
  if (state.ai.running) return;
  const img = state.full, wantLight = !!l?.vung?.den_flash;
  state.ai.for = img; state.ai.msg = 'Đang tách chủ thể…';
  state.ai.running = (async () => {
    refreshAiNote('Đang tách chủ thể…', 1);
    state.ai.light = null; view.setLight(null);
    const onSeg = (w) => {
      if (img !== state.full) return;
      state.ai.weights = w; state.ai.forImage = img;
      view.setMask(w.data, w.w, w.h); draw();   // hiện bản theo vùng trước, ánh sáng tính sau
      if (wantLight) { refreshAiNote('Đo độ sâu, dựng ánh sáng flash…', 2); state.ai.msg = 'Đang dựng ánh sáng…'; syncVeil(); }
    };
    try {
      let r;
      try { r = await aiRunWorker(await createImageBitmap(state.preview), wantLight, onSeg); }
      catch (e) { console.warn('AI worker lỗi, chạy tại chỗ:', e); if (img === state.full) r = await aiRunHere(wantLight, onSeg); }
      if (img !== state.full || !r) return;
      if (r.none) {
        state.ai.weights = null; state.ai.forImage = img; view.setMask(null);
        if (lookOf()?.vung) toast('Không thấy người đủ rõ trong ảnh này – dùng bản màu thường', 3000);
      } else if (r.light) { state.ai.light = r.light; view.setLight(r.light.data, r.light.w, r.light.h); }
    } catch (e) { console.error(e); toast('Tách chủ thể lỗi: ' + e.message, 3500); }
    finally {
      state.ai.running = null; state.ai.for = null; syncVeil(); refreshAiNote(); draw();
      if (img !== state.full) ensureRegions();   // đã đổi ảnh trong lúc chạy -> làm cho ảnh mới
    }
  })();
  syncVeil();
}
function refreshAiNote(msg, step = 1) {
  refreshSkinUI();
  const l = lookOf(), el = $('#ai-note');
  if (l?.adaptive && state.media !== 'video') {
    const active = l.reg && state.ai.weights && state.ai.forImage === state.full;
    el.hidden = !!(l._cur?.info?.ident || l._cur?.info?.faint);
    el.classList.remove('busy');
    el.classList.toggle('cta', !msg && (!state.ai.installed || !l.reg));
    el.textContent = msg || (!state.ai.installed ? 'Tải AI (' + AI.sizeMB + ' MB) để ghép riêng da và nền'
      : !l.reg ? 'Chạm để phân tích lại vùng màu của ảnh mẫu'
      : active ? 'Đã ghép theo vùng' : 'Đang dùng màu chung · chưa tách được chủ thể');
    return;
  }
  if (!l?.vung || state.media === 'video') { el.hidden = true; return; }
  el.hidden = false;
  if (msg) {   // đang chạy: vòng xoay + bước + thanh tiến độ (ước lượng theo thời gian, mỗi bước ~5 giây)
    const steps = l.vung.den_flash ? 2 : 1;
    el.classList.remove('cta'); el.classList.add('busy');
    el.replaceChildren(document.createRange().createContextualFragment(markSVG({ n: 1, cls: 'whirl' })),
      document.createTextNode(steps > 1 ? `${step}/${steps} · ${msg}` : msg),
      Object.assign(document.createElement('b'), { className: 'bar' }));
    const bar = el.querySelector('.bar'), a = (step - 1) / steps, b = (step - 0.08) / steps;
    bar.style.transform = `scaleX(${a})`;
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = 'transform 5s cubic-bezier(.2,.6,.3,1)'; bar.style.transform = `scaleX(${b})`; }));
    return;
  }
  el.classList.remove('busy');
  if (!state.ai.installed) { el.innerHTML = starSVG() + escH(`Tải mô-đun AI (${AI.sizeMB}MB) để có đủ ${l.ten}`); el.classList.add('cta'); return; }
  el.classList.remove('cta');
  el.innerHTML = starSVG() + escH(state.ai.weights && state.ai.forImage === state.full ? `${l.ten} đầy đủ: đã tách chủ thể${state.ai.light ? ' + đèn flash' : ''}` : `${l.ten}: không thấy người đủ rõ trong ảnh này`);
}
// Màu lưu trước khi cài AI còn ảnh mẫu thu nhỏ. Đo lại ngay trên máy.
async function onAiNote() {
  if (state.busy || state.ai.running) return;
  const l = lookOf();
  if (!state.ai.installed) await installAi();
  if (!state.ai.installed || !l?.adaptive || l.reg || lookOf() !== l || !l.ref) return;
  busy(true, 'Đang phân tích ảnh mẫu…');
  let bmp;
  try {
    bmp = await createImageBitmap(await (await fetch(l.ref)).blob());
    const px = l._tgt?.px || (l.px ? await pngPixels(l.px) : lutInputPixels(bmp, true, DEFAULT_ADJUST));
    const reg = await refRegions(bmp, px);
    if (!reg) { toast('Không tách được ảnh mẫu. Đang dùng màu chung.', 3000); return; }
    l.reg = reg;
    if (tempMatch?.id === l.id) tempMatch.reg = reg;
    else store.set(MATCH_KEY, JSON.stringify(matchList().map(m => m.id === l.id ? { ...m, reg } : m)));
    if (lookOf() === l) { ensureRegions(); draw(); }
  } catch (e) { console.warn(e); toast('Không thể phân tích lại ảnh mẫu', 3000); }
  finally {
    bmp?.close?.();
    if (state.thumb) thumbR.setImage(state.thumb, state.srcSRGB);
    busy(false);
    refreshAiNote(state.ai.running ? state.ai.msg : '');
  }
}
async function installAi() {
  if (state.ai.installed || state.busy) return;
  if (await aiDownload({ name: 'tách chủ thể', mb: AI.sizeMB, run: AI.install, ask: 'Dùng để tách người/nền và đo độ sâu.', retry: installAi })) { state.ai.installed = true; syncTouch(); }
  ensureRegions();
}

// ---------- chỉnh cơ bản ----------
const KNOB_SVG = '<span class="knob-ring"><svg viewBox="0 0 40 40" aria-hidden="true"><circle class="kt" cx="20" cy="20" r="16"/><circle class="ka" cx="20" cy="20" r="16" pathLength="100"/></svg><b class="kv"></b></span><span class="kl"></span>';
/** Vẽ cung của núm: thông số 0..max chạy một chiều; thông số -100..100 chạy từ đỉnh sang phải (+) hoặc sang trái (−). */
function setKnob(c, v, min, max) {
  const a = c.querySelector('.ka');
  if (min < 0) {
    const L = Math.min(50, Math.abs(v) / Math.max(-min, max) * 50);
    a.style.strokeDasharray = `${L} 100`; a.style.strokeDashoffset = v < 0 ? String(L) : '0';
  } else {
    a.style.strokeDasharray = `${Math.max(0, Math.min(100, v / max * 100))} 100`; a.style.strokeDashoffset = '0';
  }
}
function buildAdjust() {
  const wrap = $('#adjust-chips');
  for (const a of ADJUST) {
    const b = document.createElement('button');
    b.className = 'knob'; b.type = 'button'; b.dataset.id = a.id; b.innerHTML = KNOB_SVG;
    b.querySelector('.kl').textContent = a.label;
    b.addEventListener('click', () => selectAdjust(a.id));
    wrap.appendChild(b);
  }
}
function selectAdjust(id) {
  state.adjustParam = id;
  const a = ADJUST.find((x) => x.id === id);
  $('#adjust-title').textContent = a.label;
  dialA.configure({ min: a.min, max: a.max, value: state.adjust[id] || 0, def: 0 });
  refreshAdjustUI();
}
function refreshAdjustUI() {
  for (const c of $$('#adjust-chips .knob')) {
    const id = c.dataset.id, v = state.adjust[id] || 0, a = ADJUST.find((x) => x.id === id), on = id === state.adjustParam;
    if (on && !c.classList.contains('active')) c.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    c.classList.toggle('active', on);
    c.classList.toggle('changed', v !== 0);
    c.querySelector('.kv').textContent = a.min < 0 ? sign(v) : String(v);
    setKnob(c, v, a.min, a.max);
  }
  showValue($('#adjust-value'), sign(state.adjust[state.adjustParam] || 0));
  $('#btn-cmp-one').disabled = !state.adjust[state.adjustParam];
  padSync();
}
/** Nút so sánh một thông số (cạnh số hiển thị): giữ để xem ảnh khi thông số đang chọn về 0, các chỉnh khác giữ nguyên. */
function initCmpOne() {
  // kind: 'adjust' (thông số đang chọn ở tab Chỉnh) · 'skin' (tông da) · 'bokeh' (xoá phông)
  const setup = (id, kind, label) => {
    const b = $('#' + id);
    const on = (e) => {
      if (b.disabled) return; e.preventDefault(); b.setPointerCapture?.(e.pointerId);
      state.cmpOne = kind; b.classList.add('on'); $('.compare-badge').textContent = label(); $('#viewer').classList.add('comparing'); draw();
    };
    const off = () => {
      if (state.cmpOne !== kind) return;
      state.cmpOne = null; b.classList.remove('on'); $('#viewer').classList.remove('comparing');
      setTimeout(() => { if (!state.cmpOne) $('.compare-badge').textContent = 'Ảnh gốc'; }, 250); draw();
    };
    b.addEventListener('pointerdown', on);
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, off);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) on(e); });
    b.addEventListener('keyup', off); b.addEventListener('blur', off);
  };
  setup('btn-cmp-one', 'adjust', () => 'Chưa có ' + $('#adjust-title').textContent);
  setup('btn-cmp-skin', 'skin', () => 'Chưa chỉnh tông da');
  setup('btn-cmp-bokeh', 'bokeh', () => 'Chưa xoá phông');
  setup('btn-cmp-beauty', 'beauty', () => 'Chưa làm đẹp');
  setup('btn-cmp-light', 'light', () => 'Chưa đổi ánh sáng');
}

// ---------- cắt / xoay ----------
function geoOri() { return state.full ? oriSize(state.full.width, state.full.height, state.geo.k) : [1, 1]; }
function ratioValue() {
  const r = RATIOS.find((x) => x.id === state.geo.ratio)?.r;
  if (r) return r;
  const c = state.geo.crop; return c ? c.w / c.h : null;
}
function resetCrop() { state.geo.crop = maxRect(RATIOS.find((x) => x.id === state.geo.ratio)?.r ?? null, geoOri(), rad(state.geo.theta)); state.geo.auto = true; }
function buildRatios() {
  const wrap = $('#ratio-chips');
  for (const r of RATIOS) {
    const b = document.createElement('button');
    b.className = 'chip'; b.dataset.id = r.id; b.textContent = r.label;
    b.addEventListener('click', () => { state.geo.ratio = r.id; resetCrop(); refreshCropUI(); fitCanvas(); draw(); commit(true); });
    wrap.appendChild(b);
  }
  // tỉ lệ của ảnh mẫu bố cục (chỉ hiện khi đang dùng mẫu ghép)
  RATIOS.push(TPL_RATIO);
  const b = document.createElement('button');
  b.className = 'chip'; b.dataset.id = 'tpl'; b.hidden = true;
  b.addEventListener('click', () => { state.geo.ratio = 'tpl'; resetCrop(); refreshCropUI(); fitCanvas(); draw(); commit(true); });
  wrap.appendChild(b);
}
const TPL_RATIO = { id: 'tpl', label: 'Mẫu', r: 1 };
function refreshCropUI() {
  const tc = $('#ratio-chips .chip[data-id="tpl"]');
  if (tc) { tc.hidden = state.geo.ratio !== 'tpl' && !compOf()?.ratio; tc.textContent = 'Mẫu ' + ratioLabel(TPL_RATIO.r); }
  for (const c of $$('#ratio-chips .chip')) c.classList.toggle('active', c.dataset.id === state.geo.ratio);
  dialS.set(state.geo.theta);
  showValue($('#straighten-value'), sign(state.geo.theta / 2), '°');
  layoutCropBox();
}

/**
 * Vùng cần vẽ trong hệ F.
 * mode 'crop': toàn bộ ảnh đã xoay (tab Cắt) · 'edit': khung cắt có tính zoom · 'export': khung cắt
 */
/**
 * Khung hiển thị khi zoom: ảnh to dần, khung lớn theo tới khi chiếm hết vùng xem (không bị nhốt trong ô ban đầu).
 * Trả về kích thước khung (px CSS), tỉ lệ px/đơn vị F và kích thước vùng ảnh thấy được (hệ F).
 */
/**
 * Điện thoại / máy dọc: ảnh là LỚP NỀN phủ cả màn hình (không hộp bo góc), header + bảng công cụ nổi đè lên.
 * Đổi tab chỉ bảng co giãn – ảnh đứng yên tuyệt đối. --dock = phần đáy màn hình đang bị bảng che
 * (các thanh/gợi ý nổi bám theo mép trên của bảng). Tab Cắt: ảnh thu vào phần trống phía trên bảng để kéo được góc.
 * Máy ngang rộng (PC/tablet): bảng nằm bên phải, ảnh dùng phần bên trái.
 */
let refPanel = 0;
const sidePanel = () => matchMedia('(orientation: landscape) and (min-width: 820px)').matches;
function updateDock() {
  const vw = $('#viewer');
  // bảng đang chạy hiệu ứng co/giãn: lấy luôn vị trí đích để ảnh chuyển một lần, không giật theo từng khung hình
  const pb = $('.panel-body'), grow = pb._h1 != null ? pb._h1 - pb.getBoundingClientRect().height : 0;
  const dock = sidePanel() ? 0 : Math.max(0, vw.getBoundingClientRect().bottom - $('.panel').getBoundingClientRect().top + grow);
  vw.style.setProperty('--dock', dock + 'px');
  return dock;
}
function viewArea() {
  const vw = $('#viewer'), sw = Math.max(1, vw.clientWidth), full = Math.max(1, vw.clientHeight);
  const dock = updateDock();
  // video / nhiều ảnh: chừa chỗ cho thanh ở dưới để không che hình
  const bar = (state.media === 'video' || batch.items.length > 1) && state.tab !== 'tab-crop' ? 64 : 0;
  const sh = Math.max(1, full - dock - bar);
  const hdr = Math.max(0, Math.min(sh * 0.4, $('.topbar').getBoundingClientRect().bottom + 8 - vw.getBoundingClientRect().top));
  vw.style.setProperty('--hdr', hdr + 'px');
  return { sw, sh, hdr, avail: Math.max(1, sh - hdr), full, bg: !sidePanel() };
}
/**
 * Khung ảnh cho vùng W×H (hệ F) ở mức zoom z.
 * Dùng cho bảng bên (máy ngang) và tab Cắt: nằm gọn dưới header, phía trên bảng. (Máy dọc ngoài tab Cắt: xem bgLayout.)
 */
function frameRect(W, H, z = 1, crop = false) {
  const a = viewArea();
  const mx = crop ? 26 : 12, my = crop ? 14 : 0;
  const sc = Math.min((a.sw - 2 * mx) / W, (a.avail - 2 * my) / H) * z;
  const fw = Math.min(a.sw, W * sc), fh = Math.min(a.sh, H * sc);
  const left = (a.sw - fw) / 2, top = fh <= a.avail ? a.hdr + (a.avail - fh) / 2 : a.sh - fh;
  return { ...a, fw, fh, sc, left, top, w: fw / sc, h: fh / sc };
}
/**
 * Máy dọc: ảnh là LỚP NỀN cả màn hình. Không có khung: ảnh rộng W·sc × H·sc đặt tự do, kéo đi đâu cũng được
 * (cả khi chưa phóng to) – phần nào ra ngoài màn hình hay nằm dưới bảng thì kéo lên mà xem. Canvas chỉ phủ
 * phần ảnh đang nằm trong màn hình. Vị trí gốc chỉ tính một lần (mỗi ảnh / mỗi cỡ màn hình), bảng co giãn không làm ảnh chạy.
 */
const bgMode = () => !sidePanel() && state.tab !== 'tab-crop';
let bgRef = null;
function bgLayout(W, H, z = state.zoom.z, px = state.zoom.px, py = state.zoom.py) {
  const a = viewArea(), key = a.sw + 'x' + a.full;
  // vị trí gốc tính một lần: ảnh vừa mở nằm trọn phía trên bảng công cụ (header đè lên thì được), giữa phần trống dưới header
  if (!bgRef || bgRef.key !== key) bgRef = { key, hdr: a.hdr, avail: a.avail, sh: a.sh };
  const sc0 = Math.min(a.sw / W, bgRef.sh / H), sc = sc0 * z, h0 = H * sc0;
  const cy0 = h0 <= bgRef.avail ? bgRef.hdr + bgRef.avail / 2 : bgRef.sh - h0 / 2;
  const cx = a.sw / 2 - px * sc, cy = cy0 - py * sc, Rw = W * sc, Rh = H * sc;
  const R = { left: cx - Rw / 2, top: cy - Rh / 2, w: Rw, h: Rh };
  const x0 = Math.max(0, R.left), y0 = Math.max(0, R.top), x1 = Math.max(x0 + 1, Math.min(a.sw, R.left + Rw)), y1 = Math.max(y0 + 1, Math.min(a.full, R.top + Rh));
  return { ...a, sc, cy0, R, left: x0, top: y0, fw: x1 - x0, fh: y1 - y0, w: (x1 - x0) / sc, h: (y1 - y0) / sc, ox: (x0 - R.left) / sc, oy: (y0 - R.top) / sc };
}
function zoomBox(z = state.zoom.z) { const c = state.geo.crop; return frameRect(c.w, c.h, z); }

function currentView(mode = state.tab === 'tab-crop' ? 'crop' : 'edit') {
  const ori = geoOri(), th = rad(state.geo.theta);
  let origin, size;
  if (mode === 'crop') { const h = rotatedHalf(ori, th); origin = [-h[0], -h[1]]; size = [2 * h[0], 2 * h[1]]; }
  else {
    const c = state.geo.crop;
    let w = c.w, h = c.h;
    if (mode === 'edit' && bgMode()) {
      const L = bgLayout(c.w, c.h);
      return { origin: [c.cx - c.w / 2 + L.ox, c.cy - c.h / 2 + L.oy], size: [L.w, L.h], ori, theta: th, k: state.geo.k, flip: state.geo.flip };
    }
    if (mode === 'edit' && state.zoom.z > 1) ({ w, h } = zoomBox());
    const cx = c.cx + (mode === 'edit' ? state.zoom.px : 0), cy = c.cy + (mode === 'edit' ? state.zoom.py : 0);
    origin = [cx - w / 2, cy - h / 2]; size = [w, h];
  }
  return { origin, size, ori, theta: th, k: state.geo.k, flip: state.geo.flip };
}

// ---------- zoom ----------
/** Thu nhỏ tối đa còn 40% (chụm tay), phóng to tối đa 8×. */
const ZMIN = 0.4, ZMAX = 8;
function clampZoom() {
  const z = state.zoom, c = state.geo.crop;
  z.z = Math.min(ZMAX, Math.max(ZMIN, z.z));
  if (!c) { /* chưa mở ảnh: không có khung để giới hạn kéo */ }
  else if (state.preview && bgMode()) {
    // giữ ít nhất nửa ảnh trong màn hình; ảnh to hơn màn hình thì kéo được tới tận mép ảnh
    const L = bgLayout(c.w, c.h), Rw = L.R.w, Rh = L.R.h;
    const cx = Math.min(Math.max(L.sw, Rw / 2), Math.max(Math.min(0, L.sw - Rw / 2), L.R.left + Rw / 2));
    const cy = Math.min(Math.max(L.sh, L.hdr + Rh / 2), Math.max(Math.min(L.hdr, L.sh - Rh / 2), L.R.top + Rh / 2));
    z.px = (L.sw / 2 - cx) / L.sc; z.py = (L.cy0 - cy) / L.sc;
  } else {
  const zb = z.z > 1 && state.preview ? zoomBox() : { w: c.w, h: c.h };
  const mx = Math.max(0, (c.w - zb.w) / 2), my = Math.max(0, (c.h - zb.h) / 2);
  z.px = Math.min(mx, Math.max(-mx, z.px)); z.py = Math.min(my, Math.max(-my, z.py));
  }
  const b = $('#btn-zoom');
  b.hidden = Math.abs(z.z - 1) < 0.01 && Math.abs(z.px) + Math.abs(z.py) < 1; b.textContent = (Math.round(z.z * 10) / 10) + '× · đặt lại';
}
function resetZoom() { bgRef = null; state.zoom = { z: 1, px: 0, py: 0 }; clampZoom(); fitCanvas(); }
/** Zoom tới z, giữ nguyên điểm ảnh nằm dưới điểm màn hình (sx, sy). */
function zoomAt(z, sx, sy) {
  const r = $('#frame').getBoundingClientRect(), before = currentView('edit');
  const fx = before.origin[0] + (sx - r.left) / r.width * before.size[0], fy = before.origin[1] + (sy - r.top) / r.height * before.size[1];
  const c = state.geo.crop;
  if (bgMode()) {
    const vr = $('#viewer').getBoundingClientRect(), L0 = bgLayout(c.w, c.h);
    const ux = (sx - vr.left - L0.R.left) / L0.sc, uy = (sy - vr.top - L0.R.top) / L0.sc;
    state.zoom.z = Math.min(ZMAX, Math.max(ZMIN, z));
    const sc = bgLayout(c.w, c.h, state.zoom.z, 0, 0).sc;
    state.zoom.px = (L0.sw / 2 - c.w * sc / 2 - (sx - vr.left) + ux * sc) / sc;
    state.zoom.py = (L0.cy0 - c.h * sc / 2 - (sy - vr.top) + uy * sc) / sc;
    clampZoom(); fitCanvas(); draw(); return;
  }
  state.zoom.z = Math.min(ZMAX, Math.max(ZMIN, z));
  const b = zoomBox(), vr = $('#viewer').getBoundingClientRect();
  const left = vr.left + b.left, top = vr.top + b.top;
  state.zoom.px = fx - (sx - left) / b.sc + b.w / 2 - c.cx; state.zoom.py = fy - (sy - top) / b.sc + b.h / 2 - c.cy;
  clampZoom(); fitCanvas(); draw();
}

function layoutCropBox() {
  const ui = $('#crop-ui');
  ui.hidden = state.tab !== 'tab-crop' || !state.full;
  if (ui.hidden) return;
  const v = currentView(), c = state.geo.crop, fw = ui.clientWidth, fh = ui.clientHeight;
  const box = $('.crop-box', ui);
  box.style.left = ((c.cx - c.w / 2 - v.origin[0]) / v.size[0] * fw) + 'px';
  box.style.top = ((c.cy - c.h / 2 - v.origin[1]) / v.size[1] * fh) + 'px';
  box.style.width = (c.w / v.size[0] * fw) + 'px';
  box.style.height = (c.h / v.size[1] * fh) + 'px';
  drawCompOverlay(c.w / v.size[0] * fw, c.h / v.size[1] * fh);
  drawPoseOverlay(c.w / v.size[0] * fw, c.h / v.size[1] * fh);
}

// ---------- bố cục (tab Cắt) ----------
// Lớp phủ bố cục trên khung cắt: mẫu có sẵn (người / chân trời đặt ở đâu) hoặc mẫu ghép từ ảnh của người dùng
// (app vẽ lại viền người + chân trời + nét chính của ảnh mẫu). Kéo khung cho ảnh trùng lớp phủ, hoặc bấm Tự khớp.
const COMP_KEY = 'stl-comp';
let userComps = [], compId = null, compCache = null;
try { userComps = JSON.parse(localStorage.getItem(COMP_KEY) || '[]'); } catch { userComps = []; }
const compOf = (id = compId) => Comp.PRESETS.find((t) => t.id === id) || userComps.find((t) => t.id === id) || null;
function ratioLabel(r) {
  for (const [a, b] of [[1, 1], [4, 5], [3, 4], [2, 3], [9, 16], [5, 4], [4, 3], [3, 2], [16, 9], [21, 9]]) if (Math.abs(a / b - r) < 0.03) return `${a}:${b}`;
  return r >= 1 ? `${(Math.round(r * 100) / 100)}:1` : `1:${Math.round(100 / r) / 100}`;
}
function saveComps() {
  try { localStorage.setItem(COMP_KEY, JSON.stringify(userComps)); return true; }
  catch { toast('Bộ nhớ máy đầy – không lưu được mẫu bố cục', 3500); return false; }
}
function compCard(t) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'comp-card'; b.dataset.id = t?.id ?? '';
  const r = t?.ratio || 3 / 4, W = r >= 1 ? 48 : Math.round(48 * r), H = r >= 1 ? Math.round(48 / r) : 48;
  b.innerHTML = `<svg class="comp-mini" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${t ? Comp.overlaySVG(t, W, H, true) : '<line x1="6" y1="6" x2="' + (W - 6) + '" y2="' + (H - 6) + '" class="cg"/>'}</svg><span class="comp-name"></span>`;
  b.querySelector('.comp-name').textContent = t ? t.ten : 'Không';
  b.title = t?.note || (t ? 'Mẫu bố cục của bạn – giữ để xoá' : 'Tắt lớp bố cục');
  b.addEventListener('click', () => selectComp(t?.id ?? null));
  if (t?.user) {
    let hold = 0;
    const del = () => {
      if (!confirm(`Xoá mẫu bố cục "${t.ten}"?`)) return;
      userComps = userComps.filter((x) => x.id !== t.id); saveComps();
      if (compId === t.id) selectComp(null);
      renderCompList();
    };
    b.addEventListener('pointerdown', () => { hold = setTimeout(() => { hold = -1; del(); }, 600); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { if (hold > 0) clearTimeout(hold); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); del(); });
    b.addEventListener('click', (e) => { if (hold === -1) { e.stopImmediatePropagation(); hold = 0; } }, true);
  }
  return b;
}
function renderCompList() {
  const wrap = $('#comp-list');
  if (!wrap) return;
  wrap.textContent = '';
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'comp-card comp-add';
  add.innerHTML = '<span class="comp-mini add-thumb" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M4 14.5c3-2 5.5-2 8 0s5 2 8 0"/><circle cx="9.5" cy="9" r="2"/></svg></span><span class="comp-name">Ghép</span>';
  add.title = 'Chọn ảnh mẫu – app vẽ lại bố cục (người, chân trời, nét chính) đặt lên khung cắt';
  add.addEventListener('click', () => $('#comp-file').click());
  wrap.append(add, compCard(null));
  for (const t of userComps) wrap.append(compCard(t));
  for (const t of Comp.PRESETS) wrap.append(compCard(t));
  for (const c of $$('.comp-card[data-id]', wrap)) c.classList.toggle('active', c.dataset.id === (compId ?? ''));
}
function selectComp(id) {
  compId = compOf(id) ? id : null;
  const t = compOf();
  for (const c of $$('#comp-list .comp-card[data-id]')) c.classList.toggle('active', c.dataset.id === (compId ?? ''));
  if (t && poseId) { poseId = null; renderPoseList(); }   // một lúc chỉ một lớp phủ
  if (t?.ratio && state.full) {
    // mẫu ghép: khoá đúng tỉ lệ khung của ảnh mẫu
    TPL_RATIO.r = t.ratio; state.geo.ratio = 'tpl'; resetCrop(); fitCanvas(); draw(); commit(true);
  } else if (state.geo.ratio === 'tpl') { state.geo.ratio = 'free'; }
  syncCropMode();
  refreshCropUI();
}
function drawCompOverlay(W, H) {
  const ov = $('#comp-ov'), t = compOf();
  if (!ov) return;
  if (!t || !(W > 4 && H > 4)) { ov.innerHTML = ''; return; }
  const key = t.id + '|' + Math.round(W) + 'x' + Math.round(H);
  if (ov.dataset.key === key) return;
  ov.dataset.key = key;
  ov.setAttribute('viewBox', `0 0 ${W} ${H}`);
  ov.innerHTML = Comp.overlaySVG(t, W, H);
}

/** Ảnh đang chỉnh (đã xoay 90°/lật, chưa làm thẳng) ở ~640px, đúng hệ toạ độ F: dùng để dò người + chân trời. */
async function compAnalyze(needPerson) {
  const key = [state.full?.width, state.geo.k, state.geo.flip].join('|');
  if (compCache?.img === state.full && compCache.key === key && (!needPerson || compCache.person !== undefined)) return compCache;
  const ori = geoOri(), s = Math.min(1, 640 / Math.max(ori[0], ori[1])), w = Math.max(8, Math.round(ori[0] * s)), h = Math.max(8, Math.round(ori[1] * s));
  const off = new OffscreenCanvas(w, h);
  let r = await exportRenderer(off);
  r.setImage(state.preview, state.srcSRGB);
  r.render({ lutId: null, intensity: 0, adjust: DEFAULT_ADJUST, view: { origin: [-ori[0] / 2, -ori[1] / 2], size: ori, ori, theta: 0, k: state.geo.k, flip: state.geo.flip }, outSRGB: true });
  const cv = new OffscreenCanvas(w, h), cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(off, 0, 0);
  r.gl.getExtension('WEBGL_lose_context')?.loseContext(); r = null;
  const img = cx.getImageData(0, 0, w, h);
  const c = { img: state.full, key, w, h, ori, data: img, canvas: cv, person: undefined, subj: null };
  if (needPerson && state.ai.installed) {
    const seg = await AI.segment(cv, 640);
    c.person = seg ? Float32Array.from({ length: w * h }, (_, i) => seg.data[4 * i] / 255) : null;
    c.subj = seg ? Comp.subjectFromMask(seg) : null;
    if (seg && (seg.w !== w || seg.h !== h)) c.person = null;   // khác cỡ: bỏ qua lọc người khi dò chân trời
  }
  c.horizon = Comp.detectHorizon(img, c.person || null);
  compCache = c;
  if (location.hash === '#debug') window.__comp = c;
  return c;
}
async function needAi(why) {
  if (state.ai.installed) return true;
  if (!(await aiDownload({ name: 'tách chủ thể', mb: AI.sizeMB, run: AI.install, ask: why }))) return false;
  state.ai.installed = true; syncTouch(); return true;
}

/** Tự khớp: dò người + chân trời của ảnh đang chỉnh, làm thẳng chân trời, đặt khung cắt theo mẫu. */
async function compAutoFit() {
  const t = compOf();
  if (!t || !state.full || state.busy) return;
  const wantPerson = !!t.subject && (state.ai.installed || await needAi('Tự khớp theo dáng người cần biết người đứng ở đâu.'));
  busy(true, 'Đang dò người và chân trời…');
  try {
    await new Promise((r) => setTimeout(r, 30));
    const a = await compAnalyze(wantPerson || state.ai.installed);   // có AI thì luôn che chỗ người đứng khi dò chân trời
    const hz = a.horizon;
    // làm thẳng theo chân trời (lệch nhẹ mới chỉnh; lệch nhiều thường là đường dốc / bờ chéo chứ không phải chân trời)
    const level = hz && hz.strength >= 0.55 && Math.abs(hz.angle) >= 0.5 && Math.abs(hz.angle) <= 4;
    if (level) state.geo.theta = Math.round(-hz.angle * 2);
    const th = rad(state.geo.theta), co = Math.cos(th), si = Math.sin(th);
    const toF = (u, v) => { const px = (u - 0.5) * a.ori[0], py = (v - 0.5) * a.ori[1]; return [co * px - si * py, si * px + co * py]; };
    const info = { box: null, horizon: null };
    if (a.subj && t.subject) {
      const b = a.subj.box, P = [toF(b.x0, b.y0), toF(b.x1, b.y0), toF(b.x1, b.y1), toF(b.x0, b.y1)];
      info.box = { x0: Math.min(...P.map((p) => p[0])), x1: Math.max(...P.map((p) => p[0])), y0: Math.min(...P.map((p) => p[1])), y1: Math.max(...P.map((p) => p[1])) };
      info.cutBottom = b.y1 > 0.97;
      info.box.hx = (toF(b.hx, b.y0)[0] + toF(b.hx, b.y1)[0]) / 2;
    }
    if (hz) info.horizon = toF(0.5, hz.y)[1];
    if (t.subject && !info.box && !(t.horizon != null && info.horizon != null)) { toast(wantPerson ? 'Không thấy người trong ảnh để khớp' : 'Chưa có mô-đun AI: không biết người đứng ở đâu', 3000); return; }
    if (!t.subject && info.horizon == null) { toast('Không dò ra đường chân trời rõ ràng – kéo khung theo đường gợi ý nhé', 3200); return; }
    const ori = geoOri(), fixed = RATIOS.find((x) => x.id === state.geo.ratio)?.r, c0 = state.geo.crop;
    const ratio = fixed || c0.w / c0.h;
    const ok = (r) => inside(r, ori, th);
    const res = Comp.solveCrop(t, info, ratio, ok, fit(c0, ori, th), maxRect(ratio, ori, th));
    if (!res) { toast('Ảnh này thiếu thông tin để khớp mẫu', 2500); return; }
    state.geo.crop = res.rect; state.geo.auto = false;
    refreshCropUI(); fitCanvas(); draw(); renderThumbs(); commit(true);
    const what = res.used.map((u) => u === 'nguoi' ? 'người' : 'chân trời').join(' + ');
    toast(`Đã khớp theo ${what}${level ? ` · làm thẳng ${sign(-hz.angle)}°` : ''}`, 2600);
  } catch (e) { console.error(e); toast('Tự khớp lỗi: ' + e.message, 3500); }
  finally { busy(false); }
}

/** Ghép bố cục: từ ảnh mẫu → mẫu bố cục (viền người, chân trời, nét chính, tỉ lệ khung). Chỉ lưu nét vẽ, không lưu ảnh. */
async function createComp(file) {
  if (state.busy) return;
  const person = state.ai.installed || await needAi('Để vẽ lại dáng người trong ảnh mẫu.');
  busy(true, 'Đang vẽ lại bố cục ảnh mẫu…');
  try {
    const { preview } = await decode(file, 1024);
    const s = Math.min(1, 640 / Math.max(preview.width, preview.height)), w = Math.round(preview.width * s), h = Math.round(preview.height * s);
    const cv = new OffscreenCanvas(w, h), cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(preview, 0, 0, w, h);
    const img = cx.getImageData(0, 0, w, h);
    let subj = null, pm = null;
    if (person) {
      const seg = await AI.segment(cv, 640);
      if (seg) { subj = Comp.subjectFromMask(seg); if (seg.w === w && seg.h === h) pm = Float32Array.from({ length: w * h }, (_, i) => seg.data[4 * i] / 255); }
    }
    const hz = Comp.detectHorizon(img, pm);
    // nét vẽ ~360px (đủ rõ trên khung, nhẹ để lưu trong máy)
    const k = Math.min(1, 360 / Math.max(w, h)), sw = Math.round(w * k), sh = Math.round(h * k);
    const sc = new OffscreenCanvas(sw, sh), sx = sc.getContext('2d', { willReadFrequently: true });
    sx.drawImage(cv, 0, 0, sw, sh);
    const sk = Comp.sketch(sx.getImageData(0, 0, sw, sh));
    sx.clearRect(0, 0, sw, sh); sx.putImageData(sk, 0, 0);
    const blob = await sc.convertToBlob({ type: 'image/png' });
    const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    const n = userComps.length + 1;
    const t = { id: 'c-' + Date.now().toString(36), ten: 'Mẫu ' + n, user: true, ratio: w / h, sketch: url };
    if (subj) {
      const b = subj.box;
      t.subject = { x: b.hx, top: b.y0, bottom: b.y1, wd: b.x1 - b.x0, cut: b.y1 > 0.97 };
      t.outline = subj.outline;
    }
    if (hz) { t.horizon = Math.round(hz.y * 1e4) / 1e4; t.angle = hz.angle; }
    t.note = [subj ? 'người' : null, hz ? 'chân trời' : null].filter(Boolean).join(' + ');
    t.note = t.note ? `Từ ảnh mẫu: ${t.note} · khung ${ratioLabel(t.ratio)}` : `Từ ảnh mẫu: nét chính · khung ${ratioLabel(t.ratio)}`;
    userComps.unshift(t);
    if (userComps.length > 24) userComps.length = 24;
    if (!saveComps()) userComps.shift();
    renderCompList(); selectComp(t.id);
    $(`#comp-list .comp-card[data-id="${t.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    toast(subj || hz ? 'Đã vẽ lại bố cục – kéo khung cho khớp, hoặc bấm Tự khớp' : 'Không dò ra người / chân trời – dùng nét vẽ để căn khung', 3200);
  } catch (e) { console.error(e); toast('Không đọc được ảnh mẫu: ' + e.message, 3500); }
  finally { busy(false); }
}
function initComp() {
  renderCompList(); selectComp(null);
  $('#comp-file')?.addEventListener('change', (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) createComp(f); });
  $('#btn-comp-fit')?.addEventListener('click', compAutoFit);
}

// ---------- dáng (tab Cắt) ----------
// Viền người sáng đặt lên khung cắt + lời hướng dẫn từng bộ phận (thân, đầu, mắt, tay trái, tay phải, chân).
// Dáng có sẵn dựng từ bộ xương; "Thêm" = lấy dáng từ ảnh mẫu (AI tách người vẽ viền, AI đọc khớp ra lời hướng dẫn).
// "So dáng" đọc người trong ảnh đang chỉnh, chấm điểm từng bộ phận và đặt khung cắt cho người khớp viền mẫu.
const POSE_KEY = 'stl-pose', MODE_KEY = 'stl-crop-mode';
let userPoses = [], poseId = null, poseFlip = false, poseSkel = false, poseCheck = null, cropMode = 'comp', poseTab = 'mau';
try { userPoses = JSON.parse(localStorage.getItem(POSE_KEY) || '[]'); } catch { userPoses = []; }
try { cropMode = localStorage.getItem(MODE_KEY) === 'pose' ? 'pose' : 'comp'; } catch { /* bỏ qua */ }
const silCache = new Map();
let builtinPoses = [...Pose.POSES];   // dáng có sẵn: nạp thêm từ poses/poses.json
const poseOf = (id = poseId) => builtinPoses.find((t) => t.id === id) || userPoses.find((t) => t.id === id) || null;
async function loadBuiltinPoses() {
  try {
    const r = await fetch('poses/poses.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const list = await r.json();
    if (Array.isArray(list) && list.length) { builtinPoses = [...Pose.POSES, ...list]; renderPoseList(); }
  } catch { /* chưa có dáng có sẵn */ }
}
const silOf = (t) => {
  if (t.sil) return t.sil;
  if (!t.pts) return null;
  if (!silCache.has(t.id)) silCache.set(t.id, Sil.fromPose(t));
  return silCache.get(t.id);
};
const flipSil = (s) => s && { outer: s.outer.map((p) => p.map((v, i) => i % 2 ? v : Math.round((1 - v) * 1e4) / 1e4)), inner: s.inner.map((p) => p.map((v, i) => i % 2 ? v : Math.round((1 - v) * 1e4) / 1e4)) };
/** Dáng đang chọn (đã lật nếu bật Lật): { t, pose, sil, ratio, horizon, angle }. */
function poseEff() { return poseEffOf(poseOf(), poseFlip); }
function poseEffOf(t, poseFlip) {
  if (!t) return null;
  const pose = t.pts ? t : t.pose || null, sil = silOf(t), ratio = t.ratio || 3 / 4;
  const g = Pose.GUIDE[t.id] || (t.steps ? { steps: t.steps, tip: t.tip || null, cam: t.camHint || null } : null);
  // góc máy: dáng có sẵn = gợi ý soạn sẵn; dáng từ ảnh = đo từ ảnh mẫu (chân trời thật hoặc ước theo dáng 3D)
  let cam = t.cam || null;
  if (!cam && pose) cam = g?.cam ? Cam.presetCam(pose, g.cam.at, g.cam.pitch) : Cam.estimate(pose, null);
  const steps = g ? g.steps : pose ? Pose.steps(pose) : [];
  const e = { t, pose, sil, ratio, cam, steps, tip: g?.tip || null, horizon: cam?.hy ?? t.horizon, angle: t.angle || 0 };
  if (!poseFlip) return e;
  const sw = (x) => x.replace(/trái|phải/g, (m) => m === 'trái' ? 'phải' : 'trái');
  return { ...e, pose: pose && Pose.mirror(pose), sil: flipSil(sil), angle: -e.angle,
    cam: cam && { ...cam, x: 1 - cam.x }, tip: e.tip && sw(e.tip),
    steps: steps.map(([sd, part, text]) => [sd === 'L' ? 'R' : sd === 'R' ? 'L' : sd, sw(part), sw(text)]) };
}
function savePoses() {
  try { localStorage.setItem(POSE_KEY, JSON.stringify(userPoses)); return true; }
  catch { toast('Bộ nhớ máy đầy – không lưu được dáng', 3500); return false; }
}
function poseCard(t) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'comp-card pose-card'; b.dataset.id = t?.id ?? '';
  const r = t?.ratio || 3 / 4, H = 56, W = Math.max(30, Math.round(H * Math.min(1, r)));
  b.innerHTML = `<svg class="comp-mini" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${t ? Sil.silhouetteSVG(silOf(t), W, H, { mini: true }) : '<line x1="6" y1="6" x2="' + (W - 6) + '" y2="' + (H - 6) + '" class="cg"/>'}</svg><span class="comp-name"></span>`;
  b.querySelector('.comp-name').textContent = t ? t.ten : 'Không';
  b.title = t ? (t.user ? 'Dáng lấy từ ảnh của bạn – giữ để xoá' : t.ten) : 'Tắt lớp dáng';
  b.addEventListener('click', () => selectPose(t?.id ?? null));
  if (t?.user) {
    let hold = 0;
    const del = () => {
      if (!confirm(`Xoá dáng "${t.ten}"?`)) return;
      userPoses = userPoses.filter((x) => x.id !== t.id); savePoses();
      if (poseId === t.id) selectPose(null);
      renderPoseList();
    };
    b.addEventListener('pointerdown', () => { hold = setTimeout(() => { hold = -1; del(); }, 600); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { if (hold > 0) clearTimeout(hold); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); del(); });
    b.addEventListener('click', (e) => { if (hold === -1) { e.stopImmediatePropagation(); hold = 0; } }, true);
  }
  return b;
}
function renderPoseList() {
  const wrap = $('#pose-list');
  if (!wrap) return;
  wrap.textContent = '';
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'comp-card comp-add pose-card';
  add.innerHTML = '<span class="comp-mini add-thumb" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="5" r="2.2"/><path d="M11 8v6l-3 6M11 14l3 6M7 10.5l4-1.5 4 1.5"/><path d="M19 3v4M17 5h4"/></svg></span><span class="comp-name">Thêm</span>';
  add.title = 'Chọn ảnh mẫu – app vẽ lại viền dáng người và đọc ra cách đặt tay, chân, hướng nhìn';
  add.addEventListener('click', () => $('#pose-file').click());
  wrap.append(add, poseCard(null));
  for (const t of userPoses) wrap.append(poseCard(t));
  for (const t of builtinPoses) wrap.append(poseCard(t));
  for (const c of $$('.comp-card[data-id]', wrap)) c.classList.toggle('active', c.dataset.id === (poseId ?? ''));
}
function selectPose(id) {
  poseId = poseOf(id) ? id : null;
  poseCheck = null;
  const t = poseOf();
  for (const c of $$('#pose-list .comp-card[data-id]')) c.classList.toggle('active', c.dataset.id === (poseId ?? ''));
  if (t && compId) { compId = null; for (const c of $$('#comp-list .comp-card[data-id]')) c.classList.toggle('active', c.dataset.id === ''); }
  if (t?.user && t.ratio && state.full) {
    // dáng từ ảnh mẫu: khoá đúng tỉ lệ khung của ảnh mẫu (vị trí người trong khung là một phần của dáng)
    TPL_RATIO.r = t.ratio; state.geo.ratio = 'tpl'; resetCrop(); fitCanvas(); draw(); commit(true);
  } else if (state.geo.ratio === 'tpl' && !compOf()?.ratio) { state.geo.ratio = 'free'; }
  syncCropMode(); renderPoseCues(); refreshCropUI();
}
let guidesOpen = false;
/** Phần mẫu bố cục / dáng: mặc định ẩn; đang dùng mẫu mà ẩn thì nút có chấm báo. */
function syncGuides() {
  const b = $('#btn-guides'); if (!b) return;
  $('#crop-guides').hidden = !guidesOpen;
  b.classList.toggle('active', guidesOpen);
  b.setAttribute('aria-expanded', String(guidesOpen));
  b.classList.toggle('changed', !guidesOpen && !!(compOf() || poseOf()));
}
function syncCropMode() {
  syncGuides();
  const pose = cropMode === 'pose';
  for (const b of $$('#crop-mode .seg-btn')) b.setAttribute('aria-selected', String(b.dataset.m === cropMode));
  $('#comp-list').hidden = pose; $('#pose-list').hidden = !pose;
  const t = compOf(), pt = poseOf();
  $('#btn-comp-fit').hidden = pose || !(t && (t.subject || t.horizon != null));
  $('#btn-pose-flip').hidden = !pose || !pt;
  $('#btn-pose-flip').setAttribute('aria-pressed', String(poseFlip));
  $('#btn-pose-check').hidden = !pose || !pt?.pts && !pt?.pose;
  $('#comp-note').textContent = pose
    ? (pt ? (pt.user ? 'Dáng từ ảnh mẫu' : 'Làm theo viền sáng') : 'Chọn dáng – xem cách đặt tay, chân, mắt')
    : (t ? (t.note || (t.user ? 'Kéo khung cho ảnh trùng với nét vẽ của ảnh mẫu' : '')) : 'Đặt người, chân trời theo mẫu');
  $('.crop-box').classList.toggle('has-comp', !!t || !!pt);
  renderPoseCues();
}
function renderPoseCues() {
  const box = $('#pose-cues'), e = poseEff();
  if (!box) return;
  box.hidden = cropMode !== 'pose' || !e;
  if (box.hidden) { box.textContent = ''; return; }
  const dot = (sd) => `<i class="pc-dot ${sd === 'L' ? 'l' : sd === 'R' ? 'r' : 'c'}"></i>`;
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const row = (sd, part, text, cls = '', n = '') => `<div class="pc-row ${cls}">${n ? `<em>${n}</em>` : dot(sd)}<b>${esc(part)}</b><span>${esc(text)}</span></div>`;
  const tabs = `<div class="seg seg-sm pc-tabs" role="tablist"><button class="seg-btn" data-tab="mau" aria-selected="${poseTab === 'mau'}">Người mẫu</button><button class="seg-btn" data-tab="may" aria-selected="${poseTab === 'may'}">Người chụp</button></div>`;
  const skel = e.pose ? `<button type="button" class="pc-link" data-act="skel" aria-pressed="${poseSkel}">${poseSkel ? 'Ẩn khớp' : 'Hiện khớp'}</button>` : '';
  let head = tabs, rows = '';
  if (poseCheck) {
    head = `<span class="pc-score">Khớp ${poseCheck.score}%</span><button type="button" class="pc-link" data-act="cues">Xem hướng dẫn</button>`;
    rows = poseCheck.items.map((it) => row(it.side || 'C', it.part, (it.ok === true ? '✓ ' : it.ok === false ? '→ ' : '') + it.text, it.ok === true ? 'ok' : it.ok === false ? 'bad' : '')).join('');
  } else if (poseTab === 'may') {
    rows = e.cam ? Cam.cues(e.cam).map((c) => row('C', c.part, c.text, 'pc-cam')).join('') : row('C', 'Góc máy', 'không đọc được từ ảnh mẫu');
    if (e.t.user && e.cam?.from === 'uoc') rows += '<p class="pc-tip">Ảnh mẫu không thấy chân trời rõ – tầm máy ước theo dáng người, có thể lệch.</p>';
    else rows += '<p class="pc-tip">Chân trời luôn nằm ngang tầm máy: giữ vạch xanh cắt người đúng chỗ là đúng độ cao máy.</p>';
  } else {
    rows = e.steps.length ? e.steps.map(([sd, part, text], i) => row(sd, part, text, '', i + 1)).join('') : row('C', 'Dáng', 'không đọc được khớp của ảnh mẫu – làm theo viền');
    if (e.tip) rows += `<p class="pc-tip">💡 ${esc(e.tip)}</p>`;
    else rows += '<p class="pc-tip">Trái / phải là của người được chụp. Bấm "Lật" nếu muốn làm ngược bên.</p>';
  }
  box.innerHTML = `<div class="pc-head">${head}${poseCheck ? '' : skel}</div><div class="pc-rows">${rows}</div>`;
}
function drawPoseOverlay(W, H) {
  const ov = $('#pose-ov'), e = poseEff();
  if (!ov) return;
  if (!e || !(W > 4 && H > 4)) { ov.innerHTML = ''; ov.dataset.key = ''; return; }
  const key = [e.t.id, poseFlip, poseSkel, Math.round(W), Math.round(H)].join('|');
  if (ov.dataset.key === key) return;
  ov.dataset.key = key;
  // dáng có sẵn: giữ đúng tỉ lệ người (đặt giữa khung, khung tỉ lệ nào cũng được); dáng từ ảnh: trải đúng khung (đã khoá tỉ lệ)
  const VH = 1000, VW = Math.round(VH * e.ratio);
  ov.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
  ov.setAttribute('preserveAspectRatio', e.t.user ? 'none' : 'xMidYMid meet');
  const k = VH / Math.max(1, Math.min(H, W / e.ratio));   // đơn vị SVG trên 1px màn hình
  let html = '';
  if (e.horizon != null && e.horizon > -0.2 && e.horizon < 1.2) {
    // đường chân trời = tầm máy (luôn hiện: thật từ ảnh mẫu, hoặc ước / gợi ý)
    const y = Math.max(0.01, Math.min(0.99, e.horizon)) * VH, tilt = Math.tan((e.angle || 0) * Math.PI / 180) * VW / 2;
    html += `<line x1="0" y1="${y - tilt}" x2="${VW}" y2="${y + tilt}" class="ch${e.cam?.from === 'anh' ? '' : ' est'}" stroke-width="1.6"/>`;
    const lab = 'tầm máy' + (e.cam?.level ? ' · ' + e.cam.level : '');
    html += `<text x="${VW - 8 * k}" y="${y + tilt - 6 * k}" text-anchor="end" class="ct" font-size="${Math.round(11 * k)}">${lab}</text>`;
  }
  // nét không co giãn theo khung (vector-effect): độ dày tính bằng px màn hình
  html += Sil.silhouetteSVG(e.sil, VW, VH).replace(/class="(so|si)" stroke-width="[\d.]+"/g, (_, c) => `class="${c}" stroke-width="${c === 'so' ? 2.6 : 1.7}"`);
  if (poseSkel && e.pose) html += `<g class="pose-skel">${Pose.poseSVG(e.pose, VW, VH, { labels: true }).replace(/font-size="([\d.]+)"/g, (_, f) => `font-size="${Math.round(12 * k)}"`)}</g>`;
  ov.innerHTML = html;
}

async function needPoseAi(withSeg) {
  let pose = false;
  try { pose = await AIPose.isInstalled(); } catch { pose = false; }
  const seg = !withSeg || state.ai.installed;
  if (pose && seg) return true;
  const mb = (pose ? 0 : AIPose.sizeMB) + (seg ? 0 : AI.sizeMB);
  const what = [!pose ? 'đọc dáng' : null, !seg ? 'tách người' : null].filter(Boolean).join(' + ');
  const steps = [!seg && AI.install, !pose && AIPose.install].filter(Boolean);
  const ok = await aiDownload({ name: what, mb, ask: '', run: async (p) => { for (let i = 0; i < steps.length; i++) await steps[i]((f) => p((i + f) / steps.length)); } });
  if (ok && !seg) { state.ai.installed = true; syncTouch(); }
  return ok;
}

/** Thêm dáng từ ảnh mẫu: chỉ lưu viền + toạ độ khớp + chân trời (không lưu ảnh). */
async function createPose(file) {
  if (state.busy || !(await needPoseAi(true))) return null;
  busy(true, 'Đang vẽ lại dáng người…');
  try {
    const { preview } = await decode(file, 1024);
    const s = Math.min(1, 640 / Math.max(preview.width, preview.height)), w = Math.round(preview.width * s), h = Math.round(preview.height * s);
    const cv = new OffscreenCanvas(w, h), cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(preview, 0, 0, w, h);
    const seg = await AI.segment(cv, 640);
    let pose = null;
    try {
      const det = await AIPose.detect(cv, 768);
      if (det.people.length) pose = Pose.pack(Pose.fromDetection(det.people[0], w, h));
    } catch (e) { console.warn('pose', e); }
    const sil = seg ? Sil.fromSeg(seg, pose) : null;   // có khớp: thêm nét từng tay / chân
    if (!sil && !pose) { toast('Không thấy người trong ảnh mẫu', 3000); return null; }
    let pm = null;
    if (seg && seg.w === w && seg.h === h) pm = Float32Array.from({ length: w * h }, (_, i) => seg.data[4 * i] / 255);
    const hz = Comp.detectHorizon(cx.getImageData(0, 0, w, h), pm);
    const n = userPoses.length + 1;
    const t = { id: 'u-' + Date.now().toString(36), ten: 'Dáng ' + n, user: true, ratio: w / h, sil: sil || (pose ? Sil.fromPose(pose, w / h) : null) };
    if (pose) t.pose = pose;
    if (hz && hz.strength >= 0.6) { t.horizon = Math.round(hz.y * 1e4) / 1e4; t.angle = hz.angle; }
    if (pose) t.cam = Cam.estimate(pose, hz);
    userPoses.unshift(t);
    if (userPoses.length > 24) userPoses.length = 24;
    if (!savePoses()) userPoses.shift();
    poseFlip = false;
    renderPoseList(); selectPose(t.id);
    $(`#pose-list .comp-card[data-id="${t.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    toast(pose ? 'Đã vẽ lại dáng – xem cách đặt tay, chân, mắt' : 'Đã vẽ viền dáng (không đọc được khớp tay chân)', 3200);
    return t;
  } catch (e) { console.error(e); toast('Không đọc được ảnh mẫu: ' + e.message, 3500); return null; }
  finally { busy(false); }
}

/** So dáng: đọc người trong ảnh đang chỉnh → chấm từng bộ phận + đặt khung cắt cho người trùng viền mẫu. */
async function poseCompare() {
  const e = poseEff();
  if (!e?.pose || !state.full || state.busy) return;
  if (!(await needPoseAi(false))) return;
  busy(true, 'Đang đọc dáng trong ảnh…');
  try {
    await new Promise((r) => setTimeout(r, 30));
    const a = await compAnalyze(false);
    const det = await AIPose.detect(a.canvas, 768);
    if (!det.people.length) { toast('Không thấy người đủ rõ trong ảnh này', 2800); return; }
    const cur = Pose.fromDetection(det.people[0], a.w, a.h);
    poseCheck = Pose.compare(e.pose, cur);
    const curCam = Cam.estimate(cur, a.horizon);
    if (e.cam && curCam) poseCheck.items.unshift(...Cam.compareCam(e.cam, curCam).map((x) => ({ ...x, side: 'C' })));
    // đặt khung: toạ độ khớp mẫu theo khung cắt hiện tại (dáng có sẵn được đặt giữa khung, giữ tỉ lệ)
    const ori = geoOri(), th = rad(state.geo.theta), co = Math.cos(th), si = Math.sin(th);
    const fixed = RATIOS.find((x) => x.id === state.geo.ratio)?.r, c0 = state.geo.crop, R = fixed || c0.w / c0.h;
    const map = e.t.user ? (q) => q : R > e.ratio
      ? ([u, v]) => [0.5 + (u - 0.5) * e.ratio / R, v]
      : ([u, v]) => [u, 0.5 + (v - 0.5) * R / e.ratio];
    const tpl = { ...e.pose, pts: e.pose.pts.map(map) };
    const toF = (u, v) => { const px = (u - 0.5) * a.ori[0], py = (v - 0.5) * a.ori[1]; return [co * px - si * py, si * px + co * py]; };
    const fr = Pose.fitRect(tpl, (k) => toF(...cur.pts[k]), cur.vis, R);
    let moved = false;
    if (fr && fr.w > 8) {
      const ok = (r) => inside(r, ori, th);
      let r = { cx: fr.cx, cy: fr.cy, w: fr.w, h: fr.h };
      if (!ok(r)) {
        const big = maxRect(R, ori, th);
        if (r.w > big.w) r = { ...r, w: big.w, h: big.h };
        r = Comp.shove(r, ok) || fit(r, ori, th);
      }
      if (r && r.w > 8) { state.geo.crop = r; state.geo.auto = false; moved = true; }
    }
    refreshCropUI(); fitCanvas(); draw(); renderThumbs(); if (moved) commit(true);
    renderPoseCues();
    toast(`Khớp dáng ${poseCheck.score}%${moved ? ' · đã đặt khung theo dáng' : ''}`, 2400);
  } catch (err) { console.error(err); toast('So dáng lỗi: ' + err.message, 3500); }
  finally { busy(false); }
}

// ---------- màn hình chụp ----------
let camera = null;
function initCamera() {
  if (!nativeCam && !navigator.mediaDevices?.getUserMedia) { for (const b of $$('[data-camera]')) b.hidden = true; return; }
  camera = createCamera({
    listPoses: () => [...userPoses, ...builtinPoses],
    effOf: (t, flip) => poseEffOf(t, flip),
    miniSVG: (t, W, H) => Sil.silhouetteSVG(silOf(t), W, H, { mini: true }),
    createPose: async (f) => { const t = await createPose(f); renderPoseList(); return t; },
    needPoseAi: () => needPoseAi(false),
    detect: (cv) => AIPose.detect(cv, 384),
    // mở ảnh gốc trong trình sửa với đúng bộ màu + cường độ + các chỉnh (màu, tông, sáng tự động, nhiệt độ) đã dùng khi chụp
    // metas[i]: thông số lúc chụp ảnh i (bộ màu, cường độ, chỉnh, tông da) – mỗi ảnh mở đúng như đã chụp
    onPhotos: async (files, metas = []) => {
      if (!Array.isArray(metas)) metas = files.map(() => metas);
      let f = files, m = metas;
      if (f.length > BATCH_MAX) {   // chụp nhiều hơn 1 lượt chỉnh: mở các ảnh mới nhất (ảnh nào cũng đã lưu trong máy)
        f = f.slice(-BATCH_MAX); m = m.slice(-BATCH_MAX);
        toast(`Đã chụp ${files.length} ảnh (đều đã lưu) – mở ${BATCH_MAX} ảnh mới nhất để chỉnh`, 3500);
      }
      const shared = (t) => {
        const o = { lookId: null, intensity: { ...state.intensity }, adjust: { ...DEFAULT_ADJUST }, skin: { tone: 'off', k: 60 } };
        const look = t?.lookId && state.looks.some((l) => l.id === t.lookId) ? t.lookId : null;
        o.lookId = look; if (look) o.intensity[look] = t.k ?? 100;
        for (const [k, v] of Object.entries(t?.adjust || {})) o.adjust[k] = Math.max(-100, Math.min(100, v || 0));
        if (t?.skin && SKIN_TONES.some((x) => x.id === t.skin.tone)) o.skin = { tone: t.skin.tone, k: t.skin.k ?? 60 };
        return o;
      };
      // khác bộ màu / chỉnh giữa các ảnh → mở ở chế độ Riêng (Chung sẽ ghi đè ảnh khác)
      const key = (t) => JSON.stringify(shared(t));
      if (f.length > 1 && m.some((t) => key(t) !== key(m[0]))) batch.linked = false;
      await openFile(f);
      const n = batch.items.length;
      batch.items.forEach((it, i) => {
        const t = m[i]; if (!t) return;
        if (t.adjust?.base != null) it.forceBase = t.adjust.base;   // ảnh đã qua xử lý của máy: không bù Tông nền
        if (i !== batch.active) it.pending = shared(t);
      });
      const t = m[batch.active];
      if (t) {
        const o = shared(t);
        Object.assign(state, { lookId: o.lookId, intensity: o.intensity, skin: o.skin });
        state.adjust = { ...o.adjust, base: t.adjust?.base ?? state.adjust.base };
      }
      refreshAll(); commit(true); renderBatchBar();
      if (state.skin.tone !== 'off' || state.adjust.soft > 0) ensureRegions();
      if (n > 1 && !batch.linked) toast(`Mỗi ảnh giữ đúng màu lúc chụp – đang chỉnh từng ảnh (Ảnh này)`, 3000);
    },
    looks: () => state.looks.filter((l) => !l.adaptive && !l.temp),
    lut: async (id) => { return lutData(state.looks.find((l) => l.id === id)); },
    get LUT_N() { return LUT_N; },
    adjust: (id, k, base) => ({ ...effectiveAdjust(id, k, { ...DEFAULT_ADJUST, ...base }), sharpen: 0 }),
    Renderer, DEFAULT_ADJUST, XYPad, TempSlider, skinTones: SKIN_TONES,
    save: (blob, name) => download(blob, name), savePlace: SAVE_PLACE, nativeCam,
    toast,
  });
  for (const b of $$('[data-camera]')) b.addEventListener('click', () => camera.open());
}

// ---------- cài app (PWA) ----------
// Chrome Android: bắt sự kiện cài để hiện nút "Cài app" ngay trong màn hình trống; mở từ lối tắt "Chụp ảnh" (?cam=1) thì vào thẳng camera.
function initInstall() {
  let ev = null;
  const btn = $('#btn-install');
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!isNative) addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ev = e; if (btn && !standalone()) btn.hidden = false; });
  addEventListener('appinstalled', () => { ev = null; if (btn) btn.hidden = true; toast('Đã cài STL lên màn hình chính', 2500); });
  btn?.addEventListener('click', async () => {
    if (!ev) return;
    ev.prompt();
    const r = await ev.userChoice.catch(() => null);
    ev = null; btn.hidden = true;
    if (r?.outcome === 'dismissed') toast('Có thể cài sau từ menu ⋮ → Cài đặt ứng dụng', 3000);
  });
  // Lời gọi có thể đến trước khi mô-đun máy ảnh khởi tạo.
  const launchFromIntro = () => {
    if (!window.__introCamera) return;
    window.__introCamera = false;
    if (camera) camera.open();
    else toast('Không thể mở camera trên thiết bị này', 3000);
  };
  if (window.__introDone) launchFromIntro();
  else addEventListener('intro-done', launchFromIntro, { once: true });
  if (new URLSearchParams(location.search).get('cam') === '1') {
    window.history.replaceState(null, '', location.pathname);
    setTimeout(() => camera?.open(), 300);
  }
}

function initPose() {
  renderPoseList();
  $('#btn-guides').addEventListener('click', () => { guidesOpen = !guidesOpen; syncGuides(); });
  for (const b of $$('#crop-mode .seg-btn')) b.addEventListener('click', () => {
    cropMode = b.dataset.m; try { localStorage.setItem(MODE_KEY, cropMode); } catch { /* bỏ qua */ }
    syncCropMode();
  });
  $('#pose-file')?.addEventListener('change', (ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) createPose(f); });
  $('#btn-pose-flip')?.addEventListener('click', () => { poseFlip = !poseFlip; poseCheck = null; syncCropMode(); refreshCropUI(); });
  $('#btn-pose-check')?.addEventListener('click', poseCompare);
  $('#pose-cues')?.addEventListener('click', (ev) => {
    const tb = ev.target.closest('[data-tab]');
    if (tb) { poseTab = tb.dataset.tab; renderPoseCues(); return; }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'skel') poseSkel = !poseSkel;
    if (b.dataset.act === 'cues') poseCheck = null;
    renderPoseCues(); refreshCropUI();
  });
  syncCropMode();
}

function initCropDrag() {
  const ui = $('#crop-ui');
  let drag = null;
  ui.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.h');
    const inBox = e.target.closest('.crop-box');
    if (!h && !inBox) return;
    e.preventDefault(); ui.setPointerCapture(e.pointerId);
    const v = currentView();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: { ...state.geo.crop }, handle: h ? h.dataset.h.split(',').map(Number) : null,
      sx: v.size[0] / ui.clientWidth, sy: v.size[1] / ui.clientHeight };
  });
  ui.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = (e.clientX - drag.x) * drag.sx, dy = (e.clientY - drag.y) * drag.sy;
    const ori = geoOri(), th = rad(state.geo.theta), s0 = drag.start;
    const make = (t) => {
      if (!drag.handle) return { ...s0, cx: s0.cx + dx * t, cy: s0.cy + dy * t };
      // góc: góc đối diện đứng yên · cạnh (hx hoặc hy = 0): cạnh đối diện đứng yên, chiều kia giữ nguyên tâm
      const [hx, hy] = drag.handle, minS = Math.max(ori[0], ori[1]) * 0.05;
      const ox = s0.cx - hx * s0.w / 2, oy = s0.cy - hy * s0.h / 2;
      let w = hx ? Math.max(minS, hx * (s0.cx + hx * s0.w / 2 + dx * t - ox)) : s0.w;
      let h = hy ? Math.max(minS, hy * (s0.cy + hy * s0.h / 2 + dy * t - oy)) : s0.h;
      const r = RATIOS.find((x) => x.id === state.geo.ratio)?.r;
      if (r) {
        if (hx && hy) { if (w / r > h) h = w / r; else w = h * r; }
        else if (hx) h = w / r; else w = h * r;
      }
      return { cx: hx ? ox + hx * w / 2 : s0.cx, cy: hy ? oy + hy * h / 2 : s0.cy, w, h };
    };
    // đi được bao nhiêu thì đi (tìm nhị phân phần t ∈ [0,1] hợp lệ)
    const reach = (f) => { if (f(1)) return 1; let lo = 0, hi = 1; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (f(m)) lo = m; else hi = m; } return lo; };
    const ok = (r) => inside(r, ori, th);
    let next;
    if (!drag.handle) {
      // dời khung: xét từng trục riêng – khung theo tỉ lệ thường chạm sát 2 mép, ngón tay lệch vài px theo chiều đó
      // không được làm kẹt luôn chiều còn lại
      const tx = reach((t) => ok({ ...s0, cx: s0.cx + dx * t }));
      const cx = s0.cx + dx * tx;
      const ty = reach((t) => ok({ ...s0, cx, cy: s0.cy + dy * t }));
      next = { ...s0, cx, cy: s0.cy + dy * ty };
    } else {
      // kéo cạnh theo tỉ lệ: chiều kia nở quanh tâm – chạm mép thì đẩy tâm vào trong thay vì chặn lại
      const nudge = (r) => {
        if (ok(r)) return r;
        const [hx, hy] = drag.handle;
        if (hx && hy) return r;
        const key = hx ? 'cy' : 'cx', far = { ...r, [key]: 0 };
        if (!ok(far)) return r;
        // dời tâm về phía giữa ảnh vừa đủ để lọt vào trong
        let lo = 0, hi = 1; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (ok({ ...r, [key]: r[key] * (1 - m) })) hi = m; else lo = m; }
        return { ...r, [key]: r[key] * (1 - hi) };
      };
      const t = reach((m) => ok(nudge(make(m))));
      next = nudge(make(t));
    }
    if (!ok(next)) return;
    state.geo.crop = next; state.geo.auto = false;
    layoutCropBox();
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; commit(true); } };
  ui.addEventListener('pointerup', end); ui.addEventListener('pointercancel', end);

  $('#btn-rotate').addEventListener('click', () => {
    const r = RATIOS.find((x) => x.id === state.geo.ratio);
    state.geo.k = (state.geo.k + 1) % 4;
    if (r?.r && r.r !== 1) { const sw = RATIOS.find((x) => x.r && Math.abs(x.r - 1 / r.r) < 1e-6); if (sw) state.geo.ratio = sw.id; }
    resetCrop(); refreshCropUI(); fitCanvas(); draw(); renderThumbs(); commit(true);
  });
  $('#btn-flip').addEventListener('click', () => {
    state.geo.flip = !state.geo.flip;
    state.geo.crop = fit({ ...state.geo.crop, cx: -state.geo.crop.cx }, geoOri(), rad(state.geo.theta));
    refreshCropUI(); draw(); renderThumbs(); commit(true);
  });
  $('#btn-crop-reset').addEventListener('click', () => {
    Object.assign(state.geo, { k: 0, flip: false, theta: 0, ratio: 'free' });
    resetCrop(); refreshCropUI(); fitCanvas(); draw(); renderThumbs(); commit(true);
  });
}

function onStraighten(v) {
  state.geo.theta = v;
  const ori = geoOri(), th = rad(v);
  if (state.geo.auto) state.geo.crop = maxRect(ratioValue(), ori, th);
  else state.geo.crop = fit(state.geo.crop, ori, th);
  showValue($('#straighten-value'), sign(v / 2), '°');
  fitCanvas(); layoutCropBox(); draw();
}

// ---------- vẽ ----------
const LITE_PX = 480000;   // trần số điểm ảnh khi đang kéo núm / chụm ảnh
function fitCanvas() {
  if (!state.preview) return;
  const frame = $('#frame'), crop = state.tab === 'tab-crop';
  const v = currentView(crop ? 'crop' : 'export');
  // tab Cắt: chừa lề để kéo được các góc/cạnh sát mép ảnh
  const b = !crop && bgMode() ? bgLayout(v.size[0], v.size[1]) : frameRect(v.size[0], v.size[1], crop ? 1 : state.zoom.z, crop);
  const cw = Math.max(1, Math.floor(b.fw)), ch = Math.max(1, Math.floor(b.fh));
  frame.style.width = cw + 'px'; frame.style.height = ch + 'px';
  frame.style.left = Math.round(b.left) + 'px'; frame.style.top = Math.round(b.top) + 'px';
  const dpr0 = Math.min(window.devicePixelRatio || 1, 3), dpr = state.lowres || gesture.on ? Math.max(1, dpr0 * 0.5) : dpr0;
  const cvs = view.canvas, pw = cvs.width, ph = cvs.height;
  // lúc kéo còn giới hạn tổng số điểm ảnh (máy tính bảng màn lớn nặng gấp mấy lần điện thoại) – thả tay mới vẽ lại đủ nét
  const lite = state.lowres || gesture.on, cap = lite ? Math.min(1, Math.sqrt(LITE_PX / Math.max(1, cw * dpr * ch * dpr))) : 1;
  const tw = Math.max(1, Math.min(4096, Math.round(cw * dpr * cap))), th = Math.max(1, Math.min(4096, Math.round(ch * dpr * cap)));
  // đang chụm/kéo: giữ nguyên bộ đệm nếu cỡ gần đúng (đổi cỡ canvas WebGL mỗi khung rất tốn) – CSS tự giãn, thả tay mới vẽ lại nét
  const keep = gesture.on && pw > 1 && tw / pw > 0.6 && tw / pw < 1.35 && th / ph > 0.6 && th / ph < 1.35;
  if (!keep) view.resize(tw, th);
  if (cvs.width !== pw || cvs.height !== ph) { cancelAnimationFrame(raf); renderNow(); }
  layoutSplit();
  layoutCropBox();
}

function bgColor() {
  const dark = (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  return dark ? [0.016, 0.024, 0.047] : [0.945, 0.945, 0.937];   // tối: cùng màu trời sao (--bg)
}

// Ảnh hiển thị: dùng bản xem trước (≤2560px) cho nhanh; khi zoom > 1.25 mới nạp ảnh gốc lên GPU (một lần/ảnh).
let viewHi = null, hiBusy = false;
async function upgradeView() {
  const it = batch.items[batch.active];
  if (!it || viewHi === it || hiBusy || state.media === 'video') return;
  hiBusy = true;
  try {
    if (!it.viewSrc) it.viewSrc = Math.max(it.full.width, it.full.height) > view.maxTex ? await shrink(it.full, view.maxTex) : it.full;
    if (batch.items[batch.active] === it && state.zoom.z > 1.25 && !gesture.on) { view.setImage(it.viewSrc, it.srcSRGB, { mipmap: true }); viewHi = it; draw(); }
  } finally { hiBusy = false; }
}

let raf = 0, dragging = false;
// cử chỉ zoom/kéo ảnh: gom mọi lần di tay trong một khung hình thành một lần vẽ, vẽ nhẹ trong lúc tay đang di
const gesture = { on: false, raf: 0, job: null, endT: 0 };
function gestureRun(job) {
  gesture.on = true; gesture.job = job;
  clearTimeout(gesture.endT);
  if (gesture.raf) return;
  gesture.raf = requestAnimationFrame(() => {
    gesture.raf = 0;
    const j = gesture.job; gesture.job = null;
    if (j) { j(); cancelAnimationFrame(raf); renderNow(); }
  });
}
function gestureEnd(delay = 0) {
  clearTimeout(gesture.endT);
  gesture.endT = setTimeout(() => {
    if (!gesture.on) return;
    gesture.on = false;
    fitCanvas(); draw();    // vẽ lại đủ nét + nạp ảnh gốc độ phân giải cao nếu đang phóng to
  }, delay);
}
// Kéo núm xoay / ô XY / thanh trượt: vẽ ở nửa độ phân giải cho mượt, thả tay vẽ lại nét.
const DRAG_SEL = '.dial-canvas, .dial, .xy-pad, .glow-slider';
addEventListener('pointerdown', (e) => { if (e.target.closest?.(DRAG_SEL)) dragging = true; }, true);
const endDrag = () => {
  if (!dragging) return;
  dragging = false;
  if (state.lowres) { state.lowres = false; fitCanvas(); draw(); }
};
addEventListener('pointerup', endDrag, true); addEventListener('pointercancel', endDrag, true);
function draw() {
  syncMatchRef(); syncUpLoupe();
  if (dragging && !state.lowres && state.preview) { state.lowres = true; fitCanvas(); }
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(renderNow);
}
function renderNow() {
  {
    if (!state.preview || !state.geo.crop) return;
    if (state.zoom.z > 1.25 && viewHi !== batch.items[batch.active] && !hiBusy && !state.lowres && !gesture.on) setTimeout(upgradeView, 0);
    const orig = state.showOriginal;
    const on = !orig && state.lookId;
    const lr = on ? lookRender() : { lutId: null, region: null };
    view.render({
      lutId: lr.lutId, region: lr.region, intensity: on ? state.intensity[state.lookId] / 100 : 0,
      adjust: orig ? DEFAULT_ADJUST : adjustForView(on), view: currentView(), bg: bgColor(),
      split: state.split >= 0 && state.tab !== 'tab-crop' && !orig ? state.split : -1,
      focus: orig || state.tab === 'tab-crop' || state.cmpOne === 'bokeh' ? null : focusParams(), flashArea: flashArea(),
      skin: orig || state.cmpOne === 'skin' ? null : skinParams(),
      beauty: orig || state.cmpOne === 'beauty' ? null : beautyParams(),
      studio: orig || state.cmpOne === 'light' ? null : studioParams(), softAI: softAI(),
      tone: on ? toneParams() : null,
    });
    // nút so sánh từng phần: chỉ bật khi phần đó đang có tác dụng
    $('#btn-cmp-one').disabled = !state.adjust[state.adjustParam];
    $('#btn-cmp-skin').disabled = !skinParams();
    $('#btn-cmp-bokeh').disabled = !focusParams();
    $('#btn-cmp-beauty').disabled = !beautyParams();
    $('#btn-cmp-light').disabled = !studioParams();
    layoutLightUI();
    syncSpotMarks();
  }
}

/** Thông số chỉnh để hiển thị; khi đang giữ nút so sánh một thông số thì chỉ thông số đó về mặc định. */
function adjustForView(on) {
  const p = state.cmpOne === 'adjust' ? state.adjustParam : null;
  const base = p ? { ...state.adjust, [p]: DEFAULT_ADJUST[p] ?? 0 } : state.adjust;
  return state.split >= 0 ? effectiveAdjust(undefined, undefined, base) : effectiveAdjust(on ? state.lookId : null, undefined, base);
}
function refreshAll() {
  selectLook(state.lookId);
  const card = $$('.look').find((c) => (c.dataset.id || null) === state.lookId);
  if (card) centerCard(card, false);
  selectAdjust(state.adjustParam);
  clampZoom(); refreshCropUI(); refreshBokehUI(); refreshSkinUI(); refreshBeautyUI(); refreshLightUI(); refreshUpUI(); fitCanvas(); draw(); renderThumbs();
}

// ---------- mở ảnh ----------
function isVideoFile(f) { return /^video\//.test(f.type) || /\.(mp4|mov|m4v)$/i.test(f.name); }
function closeVideo() {
  const v = state.video; if (!v) return;
  v.el.pause(); v.el.removeAttribute('src'); v.el.load(); v.el.remove(); URL.revokeObjectURL(v.url);
  state.video = null; state.media = 'image';
  document.body.classList.remove('is-video'); $('#video-bar').hidden = true;
}
function resetEditState() {
  state.adjust = { ...DEFAULT_ADJUST };
  state.lookId = null;
  state.geo = { k: 0, flip: false, theta: 0, crop: null, ratio: 'free', auto: true };
  resetCrop(); resetZoom();
  state.bokeh = { ...state.bokeh, mode: 'off' };
  state.skin = { tone: 'off', k: 60 };
  state.beauty = beautyDef(); state.spots = spotsDef();
  state.light = lightDef();
  state.ai.weights = null; state.ai.forImage = null; state.ai.light = null; view.setMask(null); view.setLight(null);
}
/** Mở video. Video chưa phát được / lỗi → giữ nguyên phiên đang chỉnh (lô ảnh, thông số, lịch sử). onReady: dọn phiên cũ khi chắc chắn mở được. */
async function openVideo(file, onReady = null) {
  if (!Video.webCodecsOK()) { toast('Trình duyệt này chưa hỗ trợ chỉnh video (cần Chrome mới)', 4000); return false; }
  busy(true, 'Đang mở video…');
  let url = null, el = null, swapped = false;
  try {
    url = URL.createObjectURL(file);
    el = Object.assign(document.createElement('video'), { src: url, playsInline: true, preload: 'auto', loop: true, muted: true });
    el.className = 'video-src';
    document.body.appendChild(el);
    await new Promise((res, rej) => { el.onloadeddata = res; el.onerror = () => rej(new Error('Không phát được video này')); });
    const preview = await createImageBitmap(el);
    const thumb = await shrink(preview, THUMB_MAX);
    const pocket = isPocket(readCamera(new Uint8Array(await file.slice(0, 65536).arrayBuffer())), file.name);
    // từ đây mới thay phiên cũ
    swapped = true;
    el.muted = false;
    onReady?.();
    closeVideo();
    state.full?.close?.();
    orderCards(pocket);
    dropTempMatch();
    Object.assign(state, { file, media: 'video', srcSRGB: true, preview, thumb,
      full: { width: el.videoWidth, height: el.videoHeight }, video: { el, url, duration: el.duration } });
    document.body.classList.add('is-video', 'has-image');
    if (state.tab === 'tab-bokeh') $('.tab-btn[data-tab="tab-looks"]').click();
    view.setImage(el, true, { mipmap: true }); thumbR.setImage(state.thumb, true);
    resetEditState();
    $('#btn-save').disabled = false; $('#video-bar').hidden = false;
    history.list = []; history.i = -1;
    refreshAll(); commit(true); updateVideoBar(); refreshMatches();
    const frame = () => { if (state.video?.el !== el) return; view.setImage(el, true, { mipmap: true }); draw(); el.requestVideoFrameCallback(frame); };
    el.requestVideoFrameCallback(frame);
    el.addEventListener('seeked', () => { view.setImage(el, true, { mipmap: true }); draw(); });
    el.addEventListener('timeupdate', updateVideoBar);
    el.addEventListener('play', updateVideoBar); el.addEventListener('pause', () => { updateVideoBar(); refreshVideoThumb(); });
    showHint('video', 'Video: Phông và Flash tắt · Gx7 chỉ dùng phần màu');
    return true;
  } catch (e) {
    console.error(e);
    if (swapped) closeVideo();
    else if (el) { el.removeAttribute('src'); el.load(); el.remove(); if (url) URL.revokeObjectURL(url); }
    toast(swapped ? 'Không mở được video: ' + e.message : 'Không mở được video: ' + e.message + ' – vẫn giữ ảnh đang chỉnh', 4000);
    return false;
  } finally { busy(false); }
}
async function refreshVideoThumb() {
  const v = state.video; if (!v) return;
  state.preview = await createImageBitmap(v.el); state.thumb = await shrink(state.preview, THUMB_MAX);
  thumbR.setImage(state.thumb, true); renderThumbs();
}
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function updateVideoBar() {
  const v = state.video; if (!v) return;
  $('#btn-play').textContent = v.el.paused ? '▶' : '❚❚';
  $('#btn-play').setAttribute('aria-label', v.el.paused ? 'Phát' : 'Dừng');
  if (!updateVideoBar.drag) $('#video-seek').value = String(Math.round(v.el.currentTime / Math.max(v.duration, 1e-3) * 1000));
  $('#video-time').textContent = `${fmtTime(v.el.currentTime)} / ${fmtTime(v.duration)}`;
}
function initVideoBar() {
  $('#btn-play').addEventListener('click', () => { const v = state.video; if (!v) return; v.el.paused ? v.el.play() : v.el.pause(); });
  const sk = $('#video-seek');
  sk.addEventListener('input', () => { const v = state.video; if (!v) return; updateVideoBar.drag = true; v.el.currentTime = sk.value / 1000 * v.duration; });
  sk.addEventListener('change', () => { updateVideoBar.drag = false; });
}

// ---------- nhiều ảnh (tối đa 5): Chung = chỉnh màu áp cho tất cả · Riêng = chỉ ảnh đang chọn ----------
const BATCH_MAX = 5;
const batch = { items: [], active: -1, linked: true };
const clone = (o) => JSON.parse(JSON.stringify(o));
/** phần chỉnh dùng chung giữa các ảnh (khung cắt và chỗ nét là của từng ảnh) */
const sharedOf = (e) => clone({ lookId: e.lookId, intensity: e.intensity, adjust: e.adjust, skin: e.skin, beauty: e.beauty });   // đốm đã chạm xoá là của từng ảnh
function captureEdit() { return clone({ lookId: state.lookId, intensity: state.intensity, adjust: state.adjust, geo: state.geo, bokeh: state.bokeh, skin: state.skin, beauty: state.beauty, spots: state.spots, light: state.light }); }
function stashActive() {
  const it = batch.items[batch.active]; if (!it) return;
  clearTimeout(history.timer);
  it.edit = captureEdit(); it.pending = null;
  it.ai = { weights: state.ai.weights, light: state.ai.light, done: state.ai.forImage === state.full };
  it.history = { list: history.list, i: history.i };
}
function propagateShared() {
  if (!batch.linked || batch.items.length < 2 || state.media === 'video') return;
  const sh = sharedOf(captureEdit());
  batch.items.forEach((it, i) => {
    if (i === batch.active) return;
    // Tông nền là của từng ảnh (theo nguồn: ảnh gốc camera STL 100, ảnh đã qua STL 0) – không chép từ ảnh đang chọn
    if (it.edit) { const base = it.edit.adjust?.base; Object.assign(it.edit, clone(sh)); if (base !== undefined) it.edit.adjust.base = base; }
    else it.pending = clone(sh);
  });
}
async function decodeItem(file) {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const srcSRGB = detectColorSpace(head) !== 'p3';
  const { full, preview } = await decode(file, PREVIEW_MAX);
  if (Math.max(full.width, full.height) > view.maxTex) toast(`Ảnh rất lớn – sẽ xuất ở tối đa ${view.maxTex}px`);
  const viewSrc = null;   // bản đủ nét cho zoom – chỉ tạo/nạp khi phóng to (xem upgradeView)
  const cam = readCamera(head), pocket = isPocket(cam, file.name);
  // nguồn ảnh: 'stl' = ảnh STL đã xuất (có tông nền + bộ màu) · 'raw' = ảnh gốc cảm biến từ máy ảnh STL (cần tông nền) · 'device' = máy ảnh gốc/khác
  const src = /^STL\b/.test(cam.software) ? 'stl' : /^STL_.*_goc\.jpe?g$/i.test(file.name) ? 'raw' : 'device';
  return { file, full, preview, srcSRGB, viewSrc, pocket, src, thumb: await shrink(preview, THUMB_MAX), edit: null, pending: null,
    ai: { weights: null, light: null, done: false }, history: { list: [], i: -1 } };
}
/** Chuyển sang ảnh i: lưu trạng thái ảnh đang chọn, nạp ảnh i (ảnh, chỉnh sửa, mặt nạ AI, lịch sử). */
function activate(i, { silent = false } = {}) {
  if (i === batch.active && state.full === batch.items[i]?.full) return;
  stashActive();
  dropTempMatch();   // màu ghép tạm theo ảnh trước: không mang sang ảnh khác
  const prev = batch.items[batch.active]?.edit;
  batch.active = i;
  const it = batch.items[i];
  Object.assign(state, { file: it.file, full: it.full, preview: it.preview, srcSRGB: it.srcSRGB, thumb: it.thumb });
  orderCards(it.pocket);
  view.setImage(it.preview, it.srcSRGB, { mipmap: true }); thumbR.setImage(it.thumb, it.srcSRGB);
  viewHi = it.preview === it.full ? it : null;
  if (it.edit) {
    Object.assign(state, clone(it.edit));
    resetZoom();
  } else {
    resetEditState();
    const sh = it.pending || (batch.linked && prev ? sharedOf(prev) : null);
    if (sh) Object.assign(state, sh);
    state.adjust = { ...state.adjust, base: it.forceBase ?? (it.src === 'raw' ? 100 : 0) };   // tông nền theo nguồn ảnh, không chép từ ảnh khác
  }
  state.ai.weights = it.ai.weights; state.ai.light = it.ai.light; state.ai.forImage = it.ai.done ? it.full : null;
  view.setMask(it.ai.weights?.data || null, it.ai.weights?.w, it.ai.weights?.h);
  view.setLight(it.ai.light?.data || null, it.ai.light?.w, it.ai.light?.h);
  view.setDepth(it.lens?.data || null, it.lens?.w, it.lens?.h);
  view.setFace(faceOf(it));
  view.setStudio(it.geo && it.geo !== 'none' ? it.geo : null);
  if (!state.light) state.light = lightDef();
  if (!state.beauty) state.beauty = beautyDef();
  if (!it.edit?.spots) state.spots = spotsDef();   // đốm đã chạm là của từng ảnh
  history.list = it.history.list; history.i = it.history.i;
  syncVeil();
  refreshMatches();   // màu ghép: tính lại cho ảnh này
  if (!silent) { refreshAll(); if (history.i < 0) commit(true); updateHistoryButtons(); renderBatchBar(); ensureRegions(); ensureLens(); ensureFace(); ensureStudio(); }
}
function removeItem(i) {
  if (batch.items.length <= 1) return;
  stashActive();
  const [it] = batch.items.splice(i, 1);
  const cur = batch.active;
  const next = i < cur ? cur - 1 : i > cur ? cur : Math.min(i, batch.items.length - 1);
  batch.active = -1;
  activate(next);
  // giữ ảnh đã bỏ để hoàn tác (không đóng ảnh ngay)
  clearTimeout(removeItem.t);
  removeItem.t = setTimeout(() => { if (!batch.items.includes(it)) it.full?.close?.(); }, 6000);
  toast(`Đã bỏ ảnh ${i + 1} – còn ${batch.items.length}/${BATCH_MAX}`, 5000, { label: 'Hoàn tác', run: () => {
    if (batch.items.includes(it) || batch.items.length >= BATCH_MAX) return;
    stashActive();
    batch.items.splice(Math.min(i, batch.items.length), 0, it);
    batch.active = -1; activate(i);
  } });
}
function setLinked(on) {
  if (on === batch.linked) return renderBatchBar();
  batch.linked = on;
  if (on && batch.items.length > 1) {
    stashActive();
    // ảnh khác đang có chỉnh riêng: áp ngay nhưng cho hoàn tác cả lô về đúng từng ảnh
    const key = (e) => JSON.stringify(e ? { ...sharedOf(e), adjust: { ...e.adjust, base: 0 } } : null);
    const act = batch.items[batch.active], ref = key(act.edit);
    const differ = batch.items.some((it, i) => i !== batch.active && (it.edit || it.pending) && key(it.edit || it.pending) !== ref);
    const snap = batch.items.map((it) => ({ it, edit: it.edit && clone(it.edit), pending: it.pending && clone(it.pending) }));
    propagateShared();
    const n = batch.items.length, msg = `Đã áp màu và chỉnh của ảnh ${batch.active + 1} cho cả ${n} ảnh (khung cắt giữ riêng)`;
    if (differ) toast(msg, 6000, { label: 'Hoàn tác', run: () => {
      for (const s of snap) if (batch.items.includes(s.it) && s.it !== batch.items[batch.active]) { s.it.edit = s.edit; s.it.pending = s.pending; }
      batch.linked = false; renderBatchBar(); toast('Đã trả lại chỉnh riêng của từng ảnh', 2200);
    } });
    else toast(msg, 2800);
  }
  renderBatchBar();
}
function renderBatchBar() {
  const bar = $('#batch-bar'), show = state.media !== 'video' && batch.items.length > 0;
  const single = show && batch.items.length === 1;   // 1 ảnh: chỉ còn nút + nhỏ ở góc trái, nhường chỗ cho ảnh
  bar.hidden = !show; bar.classList.toggle('single', single);
  document.body.classList.toggle('has-batch', show && !single);
  if (!show) return;
  const wrap = $('#batch-thumbs'); wrap.innerHTML = '';
  batch.items.forEach((it, i) => {
    const b = document.createElement('button');
    b.className = 'bt' + (i === batch.active ? ' active' : ''); b.setAttribute('aria-label', 'Ảnh ' + (i + 1));
    const cv = document.createElement('canvas'); cv.width = 88; cv.height = 88;
    const s = Math.max(88 / it.thumb.width, 88 / it.thumb.height);
    cv.getContext('2d').drawImage(it.thumb, (88 - it.thumb.width * s) / 2, (88 - it.thumb.height * s) / 2, it.thumb.width * s, it.thumb.height * s);
    b.append(cv, Object.assign(document.createElement('span'), { className: 'n', textContent: i + 1 }));
    if (batch.items.length > 1 && i === batch.active) {   // chỉ ảnh đang chọn mới có nút bỏ – tránh bấm nhầm khi chuyển ảnh
      const x = Object.assign(document.createElement('i'), { className: 'x', textContent: '×', title: 'Bỏ ảnh này' });
      x.addEventListener('click', (e) => { e.stopPropagation(); removeItem(i); });
      b.append(x);
    }
    b.addEventListener('click', () => activate(i));
    wrap.append(b);
  });
  $('#batch-add').hidden = batch.items.length >= BATCH_MAX;
  for (const s of $$('#batch-mode .seg-btn')) {
    s.setAttribute('aria-selected', String((s.dataset.m === 'chung') === batch.linked));
    // nói rõ phạm vi: chỉnh áp cho cả lô hay chỉ ảnh đang chọn
    s.textContent = s.dataset.m === 'chung' ? `Cả ${batch.items.length}` : 'Ảnh này';
    s.title = s.dataset.m === 'chung' ? `Màu và chỉnh áp cho cả ${batch.items.length} ảnh (khung cắt, điểm nét giữ riêng)` : `Chỉ chỉnh ảnh ${batch.active + 1}`;
  }
  $('#batch-mode').hidden = batch.items.length < 2;
  fitCanvas(); draw();
}

async function openFile(file, { append = false } = {}) {
  hidePendExport();
  const files = (file instanceof FileList || Array.isArray(file)) ? [...file] : file ? [file] : [];
  if (!files.length) return;
  const vid = files.find(isVideoFile);
  if (vid) {
    return openVideo(vid, () => {   // chỉ bỏ lô ảnh khi video đã mở được
      stashActive();
      for (const it of batch.items) if (it.full !== state.full) it.full?.close?.();
      batch.items = []; batch.active = -1; renderBatchBar();
    });
  }
  closeVideo();
  const room = append ? BATCH_MAX - batch.items.length : BATCH_MAX;
  if (files.length > room) toast(`Tối đa ${BATCH_MAX} ảnh một lượt – chỉ lấy ${room} ảnh`, 3200);
  const pick = files.slice(0, Math.max(0, room));
  if (!pick.length) return;
  busy(true, pick.length > 1 ? `Đang mở ${pick.length} ảnh…` : 'Đang mở ảnh…');
  try {
    const items = [];
    for (const f of pick) { try { items.push(await decodeItem(f)); } catch (e) { console.error(e); toast('Bỏ qua 1 file không mở được', 3000); } }
    if (!items.length) throw new Error('no image');
    if (!append) {
      stashActive();
      for (const it of batch.items) it.full?.close?.();
      batch.items = []; batch.active = -1;
    }
    const first = batch.items.length;
    batch.items.push(...items);
    document.body.classList.add('has-image');
    $('#btn-save').disabled = false;
    activate(append ? batch.active : first);
    if (append && batch.linked) propagateShared();   // ảnh mới nhận chỉnh sửa của ảnh đang chọn
    renderBatchBar();
    if (append) toast(batch.linked ? `Đã thêm ${items.length} ảnh – áp chung chỉnh sửa của ảnh ${batch.active + 1}` : `Đã thêm ${items.length} ảnh`, 2800);
    if (!append && items.length === 1 && items[0].src === 'stl') toast('Ảnh đã qua STL (có sẵn tông nền) – bộ màu áp thẳng lên ảnh', 2800);
    else showHint('view', 'Giữ tay để xem gốc · chụm 2 ngón để zoom');
  } catch (e) {
    console.error(e);
    toast('Không mở được ảnh này. Hãy dùng JPG/PNG/WebP.', 3500);
  } finally { busy(false); }
}

// ---------- lưu ảnh ----------
// ---------- bảng chọn kiểu lưu ----------
function openSaveSheet() {
  if (!state.full || state.busy) return;
  const video = state.media === 'video', list = $('#export-list');
  $('#export-title').textContent = video ? 'Xuất video' : batch.items.length > 1 ? `Lưu ${batch.items.length} ảnh` : 'Lưu ảnh';
  list.innerHTML = '';
  const presets = video ? Video.VIDEO_PRESETS : IMAGE_PRESETS;
  for (const p of presets) {
    const b = document.createElement('button');
    b.className = 'export-item' + (p.id === state.lastPreset ? ' last' : '');
    const size = video ? videoOutSize(p) : imageOutSize(p);
    let mo = p.mo || '';
    if (video) {
      const fps = 30, mb = (Video.bitrateFor(fps) + 192e3) / 8e6 * state.video.duration;
      mo = `${size.w}×${size.h} · H.264 High · ${Video.bitrateFor(30) / 1e6}–${Video.bitrateFor(60) / 1e6} Mbps · giữ số hình/giây (tối đa 60) · tiếng AAC giữ nguyên · ~${Math.max(1, Math.round(mb))}MB`;
    }
    const warn = (p.ratio && !ratioMatches(p.ratio) ? `<span class="export-warn">Sẽ đổi khung sang ${p.ratio}</span>` : '')
      + (!video && upPlan(p) ? `<span class="export-up">${starSVG()}Phóng to AI → ${size.w}×${size.h}</span>` : '');
    b.innerHTML = `<span class="export-name">${p.ten}</span><span class="export-sub">${mo}</span>${warn}`;
    b.addEventListener('click', () => { closeSaveSheet(); runExport(p); });
    list.appendChild(b);
  }
  const seg = $('#export-share');
  seg.hidden = !canShare;
  seg.querySelectorAll('.seg-btn').forEach((x) => x.setAttribute('aria-selected', String((x.dataset.share === '1') === !!state.shareAfter)));
  $('#export-sheet').hidden = false;
}
function closeSaveSheet() { $('#export-sheet').hidden = true; }
async function runExport(p) {
  hidePendExport();
  shareBin = canShare && state.shareAfter ? [] : null;
  try {
    await exportWith(p);
    if (shareBin?.length) await shareFiles(shareBin);
  } catch (e) { toast('Chia sẻ lỗi: ' + (e?.message || e), 3000); }
  finally { shareBin = null; }
}
// Đang chờ căn khung cho một kiểu xuất (vd. TikTok 9:16): thanh nhỏ giữ sẵn nút Xuất / Huỷ, không phải mở lại bảng xuất
let pendExport = null;
function showPendExport(p, prev, tab, changed) {
  pendExport = { p, prev, tab };
  const bar = $('#export-pend');
  $('#export-pend-t').textContent = (p.ten.includes(p.ratio) ? p.ten : `${p.ten} · ${p.ratio}`) + (changed > 1 ? ` · căn lại ${changed} ảnh` : ' · căn khung');
  $('#export-pend-go').textContent = batch.items.length > 1 ? `Xuất ${batch.items.length} ảnh` : 'Xuất ảnh';
  bar.hidden = false;
}
function hidePendExport() { pendExport = null; const b = $('#export-pend'); if (b) b.hidden = true; }
function cancelPendExport() {
  const pe = pendExport; if (!pe) return;
  hidePendExport();
  // trả lại khung cũ của từng ảnh đã bị đổi
  const back = batch.active;
  for (const [i, g] of pe.prev) {
    if (!batch.items[i]) continue;
    activate(i, { silent: true }); state.geo = clone(g); commit(true);
  }
  activate(back, { silent: true }); refreshAll(); refreshCropUI(); fitCanvas(); renderBatchBar(); updateHistoryButtons(); draw();
  if (pe.tab && pe.tab !== 'tab-crop') $(`.tab-btn[data-tab="${pe.tab}"]`)?.click();
  toast('Đã huỷ – trả lại khung cũ', 2000);
}
/** Quay lại (Android) / Esc: đóng bảng đang mở trước khi thoát. → true nếu đã xử lý. */
function appBack() {
  for (const id of ['#newlut-sheet', '#cand-sheet', '#addpair-sheet', '#ai-sheet', '#export-sheet', '#match-sheet', '#clone-sheet']) { const el = $(id); if (el && !el.hidden) { el.hidden = true; if (id === '#match-sheet') editId = null; return true; } }
  if (pendExport) { cancelPendExport(); return true; }
  return false;
}
function ratioMatches(id) {
  const r = RATIOS.find((x) => x.id === id)?.r, c = state.geo.crop;
  return !r || Math.abs(c.w / c.h - r) < 0.005;
}
/** Preset cần tỉ lệ khác khung hiện tại: đổi khung (cắt giữa), mở tab Cắt để người dùng chỉnh vùng rồi lưu lại. */
function ensureRatio(p) {
  const tab0 = state.tab, prev = new Map();
  if (p.ratio && batch.items.length > 1 && state.media !== 'video') {
    const back = batch.active; let changed = 0;
    batch.items.forEach((_, i) => {
      activate(i, { silent: true });
      if (!ratioMatches(p.ratio)) { prev.set(i, clone(state.geo)); state.geo.ratio = p.ratio; resetCrop(); changed++; history.list = history.list.slice(0, history.i + 1); history.list.push(snapshot()); history.i++; }
    });
    activate(back, { silent: true }); refreshAll(); renderBatchBar(); updateHistoryButtons();
    if (!changed) return true;
    $('.tab-btn[data-tab="tab-crop"]').click();
    showPendExport(p, prev, tab0, changed);
    toast(`Đã đặt khung ${p.ratio} cho ${changed} ảnh – chạm từng ảnh ở dưới để căn vùng cắt rồi bấm Xuất`, 4200);
    return false;
  }
  if (!p.ratio || ratioMatches(p.ratio)) return true;
  prev.set(batch.active, clone(state.geo));
  state.geo.ratio = p.ratio; resetCrop(); refreshCropUI(); fitCanvas(); draw(); commit(true);
  $('.tab-btn[data-tab="tab-crop"]').click();
  showPendExport(p, prev, tab0, 1);
  return false;
}
const even = (x) => Math.max(2, Math.round(x / 2) * 2);
function imageOutSize(p) {
  const v = currentView('export'), cw = v.size[0], ch = v.size[1];
  const up = upPlan(p);
  let w = cw, h = ch;
  if (p.w) {   // kích thước chuẩn của nền tảng (không phóng to quá ảnh gốc – trừ TikTok cần đúng 1080×1920, hoặc khi bật phóng to AI)
    const k = p.id === 'tt' || up ? p.w / cw : Math.min(1, p.w / cw);
    w = cw * k; h = w * p.h / p.w;
  } else if (p.long) { const k = up ? p.long / Math.max(cw, ch) : Math.min(1, p.long / Math.max(cw, ch)); w = cw * k; h = ch * k; }
  else if (up) { w = cw * up; h = ch * up; }
  const cap = up ? UP_MAX_SIDE : view.maxTex, s = Math.min(1, cap / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}
// ---------- phóng to AI (tab ✦) ----------
const UP_MAX_SIDE = 8000;
/** Hệ số phóng to sẽ dùng khi lưu với kiểu p (0 = không cần / không dùng). */
function upPlan(p) {
  if (state.up === 'off' || !state.upInstalled || state.media === 'video') return 0;
  const v = currentView('export'), px = v.size[0] * v.size[1];
  if (px > Up.MAX_IN) return 0;
  if (p.id === 'goc') return +state.up;
  const tw = p.w || (p.long ? p.long * v.size[0] / Math.max(v.size[0], v.size[1]) : 0);
  return tw > v.size[0] * 1.05 ? 4 : 0;   // nền tảng: chỉ khi vùng cắt nhỏ hơn kích thước cần xuất
}
/**
 * Xem thử phóng to ngay trên ảnh: lấy một ô nhỏ ở GIỮA chỗ đang nhìn (ở độ phân giải gốc, đã áp màu/chỉnh),
 * phóng ×2/×4 kiểu thường (nội suy) và bằng AI, đặt cạnh nhau – thấy ngay AI khác gì. Zoom/kéo ảnh để xem chỗ khác.
 */
let loupeKey = '', loupeTimer = 0, loupeJob = 0;
function upLoupeOn() { return !!(state.full && state.tab === 'tab-bokeh' && state.proSec === 'up' && state.up !== 'off' && state.media !== 'video'); }
function syncUpLoupe() {
  const box = $('#up-loupe'); if (!box) return;
  const on = upLoupeOn();
  if (!on) { if (!box.hidden) { box.hidden = true; loupeKey = ''; ++loupeJob; } return; }
  // đặt ô ở đáy phần khung đang thấy
  const vw = $('#viewer'), fr = $('#frame'), v = vw.getBoundingClientRect(), f = fr.getBoundingClientRect();
  const dock = parseFloat(getComputedStyle(vw).getPropertyValue('--dock')) || 0;
  box.style.bottom = Math.max(0, f.bottom - (v.bottom - dock)) + 62 + 'px';   // trên hàng nút + / thanh nhiều ảnh
  box.hidden = false;
  const msg = $('#up-loupe-msg'), f2 = +state.up;
  const ex = currentView('export'), W = Math.round(ex.size[0]), H = Math.round(ex.size[1]);
  if (!state.upInstalled) { box.classList.add('only-msg'); msg.textContent = 'Tải mô-đun phóng to AI (nút ở dưới) để xem thử ngay trên ảnh'; return; }
  if (W * H > Up.MAX_IN) {
    box.classList.add('only-msg');
    msg.textContent = `Vùng ảnh ${W}×${H} (${(W * H / 1e6).toFixed(1)}MP) đã lớn – khi lưu sẽ KHÔNG phóng to AI. Cắt nhỏ vùng ảnh (≤ ${(Up.MAX_IN / 1e6).toFixed(1)}MP) để dùng, ví dụ cắt cận mặt.`;
    return;
  }
  box.classList.remove('only-msg');
  const cv = currentView('edit'), key = [f2, Math.round(cv.origin[0] + cv.size[0] / 2), Math.round(cv.origin[1] + cv.size[1] / 2), state.lookId, state.intensity[state.lookId], JSON.stringify(state.adjust), state.full.width].join('|');
  if (key === loupeKey) return;
  loupeKey = key;
  clearTimeout(loupeTimer);
  loupeTimer = setTimeout(() => runUpLoupe(f2, cv), 350);
}
async function runUpLoupe(f2, cv) {
  const job = ++loupeJob, box = $('#up-loupe'), msg = $('#up-loupe-msg');
  const S = f2 === 4 ? 72 : 112, cx = cv.origin[0] + cv.size[0] / 2, cy = cv.origin[1] + cv.size[1] / 2;
  const ex = currentView('export');
  // ô S×S quanh tâm chỗ đang nhìn, giữ trong vùng cắt
  const ox = Math.min(ex.origin[0] + ex.size[0] - S, Math.max(ex.origin[0], cx - S / 2)), oy = Math.min(ex.origin[1] + ex.size[1] - S, Math.max(ex.origin[1], cy - S / 2));
  $('#up-a-cap').textContent = `Thường ×${f2}`; $('#up-b-cap').textContent = `AI ×${f2}`;
  box.classList.add('working'); msg.textContent = 'Đang phóng to AI chỗ giữa khung…';
  let r;
  try {
    const off = new OffscreenCanvas(S, S);
    r = await exportRenderer(off);
    r.setImage(state.full, state.srcSRGB); r.setFace(faceOf());
    r.render({ lutId: state.lookId, intensity: state.lookId ? state.intensity[state.lookId] / 100 : 0, adjust: effectiveAdjust(),
      view: { origin: [ox, oy], size: [S, S], ori: ex.ori, theta: ex.theta, k: ex.k, flip: ex.flip }, outSRGB: true, skin: skinParams(), beauty: beautyParams() });
    const c1 = new OffscreenCanvas(S, S), x1 = c1.getContext('2d', { willReadFrequently: true }); x1.drawImage(off, 0, 0);
    const src = x1.getImageData(0, 0, S, S);
    r.gl.getExtension('WEBGL_lose_context')?.loseContext(); r = null;
    if (job !== loupeJob) return;
    const O = S * f2, a = $('#up-a'), b = $('#up-b');
    a.width = b.width = O; a.height = b.height = O;
    const xa = a.getContext('2d'); xa.imageSmoothingEnabled = true; xa.imageSmoothingQuality = 'high'; xa.drawImage(c1, 0, 0, O, O);
    b.getContext('2d').drawImage(c1, 0, 0, O, O);   // tạm hiện bản thường trong lúc AI chạy
    const big = await Up.upscale4(src);
    if (job !== loupeJob) return;
    const c4 = new OffscreenCanvas(S * 4, S * 4); c4.getContext('2d').putImageData(big, 0, 0);
    const xb = b.getContext('2d'); xb.imageSmoothingQuality = 'high'; xb.drawImage(c4, 0, 0, O, O);
    msg.textContent = `Chỗ giữa khung, cỡ thật ×${f2} – zoom / kéo ảnh để xem chỗ khác. Áp khi lưu ảnh.`;
  } catch (e) {
    console.warn('xem thử phóng to lỗi', e);
    if (job === loupeJob) msg.textContent = 'Không xem thử được: ' + e.message;
  } finally {
    r?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (job === loupeJob) box.classList.remove('working');
  }
}
function refreshUpUI() {
  syncUpLoupe();
  for (const c of $$('#up-modes .chip')) c.classList.toggle('active', c.dataset.up === state.up);
  const ib = $('#up-install');
  ib.hidden = state.upInstalled || state.up === 'off';
  if (!ib.hidden) Up.sizeMB().then((mb) => { ib.innerHTML = starSVG() + `Tải mô-đun phóng to AI (~${mb}MB) – 1 lần, dùng offline`; });
  const note = $('#up-note');
  if (!state.full) { note.textContent = 'Áp khi lưu ảnh'; return; }
  const v = currentView('export'), w = Math.round(v.size[0]), h = Math.round(v.size[1]);
  if (state.up === 'off') { note.textContent = `Vùng ảnh ${w}×${h}. Dùng cho ảnh nhỏ, ảnh cắt sát, ảnh cũ`; return; }
  if (w * h > Up.MAX_IN) { note.textContent = `Vùng ảnh ${w}×${h} đã đủ lớn – không cần phóng to (chỉ dùng khi ≤ ${(Up.MAX_IN / 1e6).toFixed(1)}MP)`; return; }
  const f = +state.up, s = Math.min(1, UP_MAX_SIDE / Math.max(w * f, h * f));
  note.textContent = `${w}×${h} → lưu Gốc ${Math.round(w * f * s)}×${Math.round(h * f * s)} · FB/TikTok: AI khi vùng ảnh nhỏ hơn cỡ xuất`;
}
async function installUp() {
  if (state.busy) return;
  if (await aiDownload({ name: 'phóng to', mb: Up.sizeMB(), run: Up.install, retry: installUp })) { state.upInstalled = true; loupeKey = ''; }
  refreshUpUI();
}
function videoOutSize(p) {
  if (p.w) return { w: p.w, h: p.h };
  const c = currentView('export').size, k = p.short / Math.min(c[0], c[1]);
  return { w: even(c[0] * k), h: even(c[1] * k) };
}
async function exportWith(p) {
  state.lastPreset = p.id;
  if (!ensureRatio(p)) return;
  if (state.media === 'video') return saveVideo(p);
  if (batch.items.length > 1) return saveAll(p);
  busy(true, 'Đang chờ AI xử lý xong…');
  try { await waitAi(busyText); } finally { busy(false); }
  return save(p);
}
/** Đợi phần AI (Gx7 / tông da) của ảnh đang chọn chạy xong. */
/** Đợi phần AI của ảnh đang chọn chạy xong; say(chữ) báo đang chờ bước nào ("Đo độ sâu · bước 2/3"). */
async function waitAi(say = null) {
  ensureRegions(); ensureFace(); ensureLens(); ensureStudio();
  const it = batch.items[batch.active];
  // xoá phông theo độ sâu và ánh sáng studio cũng phải xong, không thì ảnh lưu thiếu hiệu ứng đang thấy
  const parts = [
    ['Tách chủ thể', () => state.ai.running],
    ['Tìm khuôn mặt', () => it?.faceRun],
    ['Đo độ sâu', () => (state.lens.running && state.lens.for === it ? state.lens.running : null)],
    ['Dựng khối 3D cho ánh sáng', () => it?.geoRun],
  ];
  const n = parts.filter(([, g]) => g()).length;
  let k = 0;
  for (const [name, g] of parts) {
    let w = g(); if (!w) continue;
    k++; say?.(`Đang chờ AI · ${name}${n > 1 ? ` · bước ${Math.min(k, n)}/${n}` : ''}…`);
    while ((w = g())) { try { await w; } catch { /* bỏ qua */ } }
  }
}
async function saveAll(p, only = null) {
  if (state.busy) return;
  const back = batch.active, n = batch.items.length, all = only || batch.items.map((_, i) => i), bad = [];
  try {
    for (const i of all) {
      activate(i, { silent: i !== back });
      if (i !== back) { refreshAll(); renderBatchBar(); }
      busy(true, `Đang lưu ảnh ${i + 1}/${n}…`);
      await waitAi((t) => busyText(`Ảnh ${i + 1}/${n} · ${t}`));
      busy(false);
      if (!(await save(p, { idx: i + 1, quiet: true }))) bad.push(i);
      if (!isNative) await new Promise((r) => setTimeout(r, 350));   // trình duyệt cho tải nhiều file liên tiếp
    }
  } finally { busy(false); activate(back); }
  // chỉ báo đúng số ảnh đã ghi xong; ảnh lỗi cho thử lại riêng (không lưu lại ảnh đã thành công)
  const ok = all.length - bad.length, where = isNative ? `vào ${SAVE_PLACE}` : '(đã gửi tải xuống)';
  if (!bad.length) toast(`Đã lưu ${ok} ảnh ${where}`, 3000);
  else toast(`Đã lưu ${ok}/${all.length} ảnh · lỗi ảnh ${bad.map((i) => i + 1).join(', ')}`, 8000,
    { label: 'Thử lại', run: () => saveAll(p, bad) });
}
/** Đang lưu kèm chia sẻ: gom các file vừa lưu để mở bảng chia sẻ một lần khi xong. */
let shareBin = null;
/** Lưu file → true khi đã ghi xong (Android: đợi Thư viện xác nhận) · false + báo lỗi khi không ghi được. */
async function download(blob, name, { quiet = false } = {}) {
  // bản Android: lưu thẳng vào Thư viện ảnh/video của máy
  if (isNative) {
    try { await saveToGallery(blob, name); }
    catch (e) { if (!quiet) toast('Lưu lỗi: ' + (e?.message || e), 4000); return false; }
    shareBin?.push({ blob, name });
    return true;
  }
  shareBin?.push({ blob, name });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
async function exportRenderer(canvas) {
  const r = new Renderer(canvas, { preserve: true });
  await lutsReady; await ensureMatch(state.looks.find((l) => l.id === state.lookId));
  if (state.lookId) r.addLut(state.lookId, await lutData(state.looks.find((l) => l.id === state.lookId)), LUT_N);
  return r;
}

/** Bản Android: Media3 tự đọc file, chỉnh màu (shader chép từ gl.js), mã hoá và lưu Thư viện. Lỗi thì trả false để dùng cách của web. */
async function saveVideoNative(p) {
  const path = nativePathOf(state.file);
  if (!nativeVideo || !path) return false;
  state.video.el.pause();
  busy(true, 'Đang xuất video…', () => nativeVideo.cancel());
  const t0 = performance.now();
  try {
    const { w, h } = videoOutSize(p), ev = currentView('export');
    const look = state.looks.find((l) => l.id === state.lookId);
    let lut = null;
    if (look) {
      await lutsReady; await ensureMatch(look);
      const rgba = await lutData(look); lut = new Uint8Array(LUT_N ** 3 * 3);
      for (let i = 0, j = 0; j < lut.length; i += 4, j += 3) { lut[j] = rgba[i]; lut[j + 1] = rgba[i + 1]; lut[j + 2] = rgba[i + 2]; }
    }
    const name = fileName(state.lookId).replace(/\.jpg$/, `_${PRESET_TAG[p.id]}.mp4`);
    const res = await nativeVideo.export({
      path, w, h, name, view: ev, adjust: effectiveAdjust(), lut, n: lut ? LUT_N : 0,
      intensity: state.lookId ? state.intensity[state.lookId] / 100 : 0,
    }, (f) => { busyText(`Đang xuất video… ${Math.round(f * 100)}%`); });
    if (res?.cancelled) { toast('Đã huỷ xuất video'); return true; }
    if (!res.saved && res.out) {
      try { await saveToGallery(res.out, name); }
      catch (e) { toast('Lưu video lỗi: ' + (e?.message || e), 4500); return true; }
    }
    shareBin?.push({ path: res.path, name, mime: 'video/mp4' });
    console.log('xuất video (Android)', { ...res, giay: ((performance.now() - t0) / 1000).toFixed(1) });
    toast(`Đã lưu video vào ${SAVE_PLACE} (${(res.size / 1e6).toFixed(1)}MB)`, 3000);
    return true;
  } catch (e) {
    console.warn('xuất video bằng Android lỗi, dùng cách của web', e);
    toast('Xuất bằng Android lỗi – thử cách khác…', 2500);
    return false;
  } finally { busy(false); }
}

async function saveVideo(p) {
  const v = state.video; if (!v || state.busy) return;
  if (await saveVideoNative(p)) return;
  if (state.file.size > 800e6) { toast('Video quá lớn (>800MB) – hãy cắt ngắn bớt trước khi chỉnh', 4500); return; }
  v.el.pause();
  const sig = { cancel: false };
  busy(true, 'Đang đọc video…', () => { sig.cancel = true; });
  let lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* bỏ qua */ }
  const t0 = performance.now();
  try {
    const d = await Video.demux(state.file);
    if (d.audio && !d.aIsAac) toast('Âm thanh không phải AAC – video xuất ra sẽ không có tiếng', 4000);
    const { w, h } = videoOutSize(p), ev = currentView('export');
    const off = new OffscreenCanvas(w, h), r = await exportRenderer(off);
    let vSeed = 0;
    const look = { lutId: state.lookId, intensity: state.lookId ? state.intensity[state.lookId] / 100 : 0, adjust: effectiveAdjust(), view: ev, outSRGB: true };
    const res = await Video.exportVideo(d, {
      w, h, srcScale: Math.min(1, Math.max(w / ev.size[0], h / ev.size[1])), signal: sig,
      render: (src) => { r.setImage(src, true); r.render({ ...look, seed: ++vSeed }); return off; },   // hạt phim đổi theo từng khung
      onProgress: (f) => { busyText(`Đang xuất video… ${Math.round(f * 100)}%`); },
    });
    r.gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (!res) { toast('Đã huỷ xuất video'); return; }
    if (!(await download(res.blob, fileName(state.lookId).replace(/\.jpg$/, `_${PRESET_TAG[p.id]}.mp4`), { quiet: true }))) { toast('Không lưu được video vào máy', 4500); return; }
    console.log('xuất video', { ...res, blob: res.blob.size, giay: ((performance.now() - t0) / 1000).toFixed(1) });
    toast(isNative ? `Đã lưu video vào ${SAVE_PLACE} (${(res.blob.size / 1e6).toFixed(1)}MB)` : `Đã gửi tải xuống video (${(res.blob.size / 1e6).toFixed(1)}MB)`, 3000);
  } catch (e) {
    console.error(e); toast('Xuất video thất bại: ' + e.message, 4500);
  } finally { lock?.release?.(); busy(false); }
}

async function save(p = IMAGE_PRESETS[0], { idx = 0, quiet = false } = {}) {
  if (!state.full || state.busy) return false;
  busy(true, idx ? `Đang lưu ảnh ${idx}/${batch.items.length}…` : 'Đang lưu ảnh…');
  let r = null;
  try {
    const v = currentView('export');
    const { w, h } = imageOutSize(p), social = p.id !== 'goc';
    const upF = upPlan(p);
    // render ở độ phân giải gốc của vùng cắt (tối đa 3× kích thước xuất), rồi mới thu nhỏ đúng px bằng bộ lọc sắc nét
    const k = Math.max(1, Math.min(v.size[0] / w, 3, view.maxTex / Math.max(w, h)));
    let rw = Math.round(w * k), rh = Math.round(h * k);
    if (upF) { rw = Math.round(v.size[0]); rh = Math.round(v.size[1]); }   // phóng to AI: render đúng cỡ gốc của vùng ảnh
    const off = new OffscreenCanvas(rw, rh);
    r = new Renderer(off, { preserve: true });
    await lutsReady; await ensureMatch(state.looks.find((l) => l.id === state.lookId));
    if (state.lookId) r.addLut(state.lookId, await lutData(state.looks.find((l) => l.id === state.lookId)), LUT_N);
    const lr = state.lookId ? lookRender() : { lutId: null, region: null };
    const sp = skinParams();
    const tp = state.lookId ? toneParams() : null;
    if (tp) r.setTone(toneGridFor());
    if ((sp?.ai || (softAI() && effectiveAdjust().soft > 0) || tp?.people > 0) && !lr.region) r.setMask(state.ai.weights.data, state.ai.weights.w, state.ai.weights.h);
    if (lr.region) {
      const l = lookOf();
      if (l.vung) { r.addLut(lr.lutId, await lutData({ id: lr.lutId, file: l.vung.lut }), LUT_N); r.addCurves(state.lookId, await curvesData(l)); }
      else r.addCurves(state.lookId, curvesCache.get(state.lookId));   // màu ghép theo vùng: đường cong đã tính cho ảnh này
      r.setMask(state.ai.weights.data, state.ai.weights.w, state.ai.weights.h);
      if (state.ai.light) r.setLight(state.ai.light.data, state.ai.light.w, state.ai.light.h);
    }
    const lensIt = batch.items[batch.active];
    if (state.bokeh.mode === 'depth' && lensIt?.lens) r.setDepth(lensIt.lens.data, lensIt.lens.w, lensIt.lens.h);
    // thu nhỏ nhiều (ảnh 50MP -> 2048px): dùng mipmap để không bị răng cưa
    // ảnh lớn hơn giới hạn GPU: dùng bản thu nhỏ vừa giới hạn (như khi phóng to xem), không nạp thẳng ảnh gốc lên GPU
    const it0 = batch.items[batch.active];
    let img = state.full;
    if (Math.max(img.width, img.height) > r.maxTex) img = it0?.viewSrc && Math.max(it0.viewSrc.width, it0.viewSrc.height) <= r.maxTex ? it0.viewSrc : await shrink(state.full, r.maxTex);
    if (it0 && img !== state.full) it0.viewSrc = img;
    r.setImage(img, state.srcSRGB, { mipmap: Math.max(v.size[0] / rw, v.size[1] / rh) > 1.4 });
    const bp = beautyParams(); if (bp) r.setFace(faceOf());
    const stp = studioParams();
    if (stp) r.setStudio(batch.items[batch.active].geo);
    r.render({ lutId: lr.lutId, region: lr.region, intensity: state.lookId ? state.intensity[state.lookId] / 100 : 0, adjust: effectiveAdjust(), view: v, outSRGB: social, focus: focusParams(), flashArea: flashArea(), skin: skinParams(), beauty: bp, studio: stp, softAI: softAI(), tone: tp });
    busyText((idx ? `Ảnh ${idx}/${batch.items.length}: ` : '') + 'đang thu nhỏ & nén nét…');
    let jpg, src = off;
    if (upF) {   // AI ×4 trên vùng ảnh gốc, rồi thu nhỏ đúng cỡ xuất bằng bộ lọc sắc nét
      const c2 = document.createElement('canvas'); c2.width = rw; c2.height = rh;
      const x2 = c2.getContext('2d', { willReadFrequently: true }); x2.drawImage(await createImageBitmap(off), 0, 0);
      const t0 = performance.now(), sig = { cancel: false };
      busy(true, 'Đang phóng to AI…', () => { sig.cancel = true; });
      const big = await Up.upscale4(x2.getImageData(0, 0, rw, rh), (f) => {
        const el = (performance.now() - t0) / 1000, left = f > 0.02 ? el / f - el : 0;
        busyText((idx ? `Ảnh ${idx}/${batch.items.length}: ` : '') + `phóng to AI… ${Math.round(f * 100)}%` + (left > 3 ? ` · còn ~${Math.ceil(left)} giây` : ''));
      }, sig);
      busy(true, 'Đang thu nhỏ & nén nét…');
      const c4 = document.createElement('canvas'); c4.width = big.width; c4.height = big.height;
      c4.getContext('2d').putImageData(big, 0, 0); src = c4;
      busyText('Đang thu nhỏ & nén nét…');
    }
    try { jpg = await encodeSharp(src, w, h, { quality: social ? 92 : 95 }); }
    catch (e) {   // dự phòng: bộ nén của trình duyệt
      console.warn('Bộ nén nét lỗi, dùng bộ nén thường:', e);
      const c2 = new OffscreenCanvas(w, h); c2.getContext('2d').drawImage(off, 0, 0, w, h);
      jpg = await (await c2.convertToBlob({ type: 'image/jpeg', quality: social ? 0.92 : JPEG_QUALITY })).arrayBuffer();
    }
    // gốc: giá trị P3 -> gắn hồ sơ Display P3 · mạng xã hội: sRGB, không cần hồ sơ
    if (!social) await p3Ready;
    const bytes = tagStl(social ? jpg : injectIcc(jpg, p3Icc));
    const name = fileName(state.lookId).replace(/\.jpg$/, (PRESET_TAG[p.id] ? `_${PRESET_TAG[p.id]}` : '') + (idx ? `_${idx}` : '') + '.jpg');
    if (!(await download(new Blob([bytes], { type: 'image/jpeg' }), name, { quiet }))) return false;
    if (!quiet) toast(social ? `Đã lưu ${w}×${h} ${isNative ? 'vào ' + SAVE_PLACE : '(đã gửi tải xuống)'}` : isNative ? `Đã lưu vào ${SAVE_PLACE}` : 'Đã gửi tải xuống ảnh');
    return true;
  } catch (e) {
    console.error(e); if (!quiet || e.message !== 'Đã huỷ') toast(e.message === 'Đã huỷ' ? 'Đã huỷ lưu ảnh' : 'Lưu ảnh thất bại: ' + e.message, 4000);
    return false;
  } finally { r?.gl.getExtension('WEBGL_lose_context')?.loseContext(); busy(false); }   // trả bộ nhớ GPU cả khi lỗi / huỷ
}

// ---------- gợi ý thao tác: hiện 2,5 giây, mỗi loại tối đa 2 lần rồi thôi ----------
let hintTimer = 0;
/** Gợi ý ngắn trên ảnh (mỗi loại tối đa 2 lần). Thời gian hiện theo độ dài chữ. */
function showHint(key, text, force = false) {
  let n = 0;
  try { n = +localStorage.getItem('stl-hint-' + key) || 0; } catch { /* bỏ qua */ }
  if (n >= 2 && !force) return;
  try { localStorage.setItem('stl-hint-' + key, String(n + 1)); } catch { /* bỏ qua */ }
  hintSteps = null;
  putHint(text);
}
let hintSteps = null;
const hintMs = (t) => Math.min(6000, Math.max(3000, t.length * 75));
function putHint(text, ms = hintMs(text)) {
  const el = $('#hint'); el.textContent = text; el.classList.add('show');
  clearTimeout(hintTimer); hintTimer = setTimeout(() => { el.classList.remove('show'); const n = hintSteps; if (n) hintTimer = setTimeout(n, 350); }, ms);
}
/** Hướng dẫn từng bước (nút Cách dùng): các bước hiện lần lượt. */
function showSteps(steps) {
  let i = 0;
  const next = () => {
    if (i >= steps.length) { hintSteps = null; return; }
    const t = (steps.length > 1 ? `${i + 1}/${steps.length} · ` : '') + steps[i++];
    hintSteps = next; putHint(t);
  };
  next();
}
const SEC_NAME = { da: 'Tông da', phong: 'Xoá phông', up: 'Phóng to', dep: 'Làm đẹp', anh: 'Ánh sáng' };
const AI_MODS = [
  { ten: 'Tách chủ thể + độ sâu', dung: 'Màu theo vùng, tông da, xoá phông, ánh sáng', ok: () => AI.isInstalled(), files: AI.AI_FILES, mb: () => AI.sizeMB },
  { ten: 'Tách vật', dung: 'Chạm lấy nét trọn vật', ok: () => Touch.isInstalled(), files: Touch.TOUCH_FILES, mb: () => Touch.sizeMB() },
  { ten: 'Khuôn mặt', dung: 'Làm đẹp, ánh sáng', ok: () => Face.isInstalled(), files: Face.FACE_FILES, mb: () => Face.sizeMB() },
  { ten: 'Đọc dáng', dung: 'Mẫu dáng ở tab Cắt', ok: () => AIPose.isInstalled(), files: AIPose.POSE_FILES, mb: () => AIPose.sizeMB },
  { ten: 'Phóng to', dung: 'Phóng to AI khi lưu', ok: () => Up.isInstalled(), files: Up.UP_FILES, mb: () => Up.sizeMB() },
];
const AI_BASE = new URL('../ai/', import.meta.url).href;
/** Dung lượng thật của các tệp đã lưu trong máy (bỏ tệp đã tính ở mô-đun khác). null = không đo được. */
async function cachedBytes(files, seen) {
  let c; try { c = await caches.open('stl-ai-v1'); } catch { return null; }
  let n = 0, any = false;
  for (const f of files || []) {
    if (seen.has(f)) continue;
    const r = await c.match(AI_BASE + f); if (!r) continue;
    seen.add(f); any = true;
    const len = +r.headers.get('content-length');
    n += len > 0 ? len : (await r.blob()).size;
  }
  return any ? n : null;
}
const fmtMB = (b) => (b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
async function openAiSheet() {
  $('#ai-howto').textContent = 'Xem cách dùng ' + (SEC_NAME[state.proSec] || 'công cụ này');
  const list = $('#ai-mods'); list.textContent = 'Đang kiểm tra…';
  $('#ai-sheet').hidden = false;
  const seen = new Set(); let tot = 0;
  const rows = [];
  for (const m of AI_MODS) {
    let ok = false; try { ok = await m.ok(); } catch { ok = false; }
    const bytes = ok ? await cachedBytes(m.files, seen) : null;
    if (bytes) tot += bytes;
    let mb = null; if (!ok) { try { mb = Math.round(+(await m.mb()) || 0); } catch { mb = null; } }
    rows.push({ m, ok, txt: ok ? 'Đã tải' + (bytes ? ' · ' + fmtMB(bytes) + ' trên máy' : '') : 'Chưa tải' + (mb ? ` · khoảng ${mb} MB` : '') });
  }
  list.replaceChildren(...rows.map(({ m, ok, txt }) => {
    const li = document.createElement('li'); li.className = 'ai-mod' + (ok ? ' ok' : '');
    li.innerHTML = '<span class="ai-mod-t"><b></b><small></small></span><span class="ai-mod-s"></span>';
    li.querySelector('b').textContent = m.ten; li.querySelector('small').textContent = m.dung; li.querySelector('.ai-mod-s').textContent = txt;
    return li;
  }));
  $('#ai-total').textContent = tot ? `Tổng trên máy: ${fmtMB(tot)} · tải một lần, dùng offline` : 'Mô-đun chỉ tải khi bạn bấm dùng · dùng offline sau khi tải';
}
const HOWTO = {
  da: ['Chọn một tông da ở hàng trên', 'Kéo thanh bên dưới để chỉnh độ mạnh', 'Giữ nút so sánh để xem lúc chưa chỉnh'],
  phong: ['Chọn Ống kính AI (tải mô-đun lần đầu)', 'Chạm vào chủ thể để lấy nét', 'Chọn Vùng nét rồi kéo hai mép thước để đổi vùng nét', 'Chụm hai ngón để zoom – không làm đổi nét'],
  up: ['Chọn mức phóng to (tải mô-đun lần đầu)', 'Kính lúp trên ảnh cho xem trước chi tiết', 'Ảnh lưu ra được phóng to theo mức đã chọn'],
  dep: ['Chọn một mục (Mịn da, Xoá mụn…) rồi kéo độ mạnh', 'Xoá mụn: bật ✎ rồi chạm vào đốm để xoá, chạm vòng tròn để giữ lại', 'Son môi / Má hồng: chọn màu rồi kéo độ đậm'],
  anh: ['Chọn một kiểu ánh sáng', 'Kéo trên ảnh để đổi hướng đèn', 'Chạm Độ mạnh / Độ mềm / Nền rồi kéo thanh bên dưới'],
};

// ---------- tab ----------
/** Bảng công cụ đổi chiều cao từ từ (ảnh phía trên co giãn theo, vẽ lại mỗi khung hình qua ResizeObserver). */
function animatePanel(pb, h0) {
  pb.style.transition = 'none'; pb.style.height = ''; pb._h1 = null;
  const h1 = pb.getBoundingClientRect().height;
  if (Math.abs(h1 - h0) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  pb._h1 = h1;
  pb.style.height = h0 + 'px'; pb.style.overflow = 'hidden';
  void pb.offsetHeight;
  pb.style.transition = 'height 0.32s cubic-bezier(0.2, 0.8, 0.2, 1)'; pb.style.height = h1 + 'px';
  const done = (e) => {
    if (e && e.target !== pb) return;
    pb.removeEventListener('transitionend', done); clearTimeout(tm);
    pb.style.transition = ''; pb.style.height = ''; pb.style.overflow = ''; pb._h1 = null;
  };
  const tm = setTimeout(done, 450);
  pb.addEventListener('transitionend', done);
}


function initTabs() {
  for (const t of $$('.tab-btn')) {
    t.addEventListener('click', () => {
      if (document.body.classList.contains('panel-min')) { if (t.dataset.tab === state.tab) { setCollapsed(false); return; } document.body.classList.remove('panel-min'); syncCollapseBtn(); }
      if (t.dataset.tab === state.tab) return;
      if (state.tab === 'tab-crop' && t.dataset.tab !== 'tab-crop' && state.full) resetZoom();
      const pb = $('.panel-body'), h0 = pb.getBoundingClientRect().height;
      state.tab = t.dataset.tab;
      for (const b of $$('.tab-btn')) b.setAttribute('aria-selected', String(b === t));
      for (const p of $$('.tab-panel')) p.hidden = p.id !== state.tab;
      document.body.classList.toggle('cropping', state.tab === 'tab-crop');
      animatePanel(pb, h0);
      if (state.tab === 'tab-crop') showHint('crop', 'Kéo khung, các góc hoặc cạnh để cắt');
      layoutSplit();
      requestAnimationFrame(() => {
        [dialI, dialA, dialS, dialB, dialSkin].forEach((d) => d?.draw()); tiltCards();
        refit(); draw();
      });
    });
  }
}
/** Thu nhỏ bảng công cụ (chỉ còn thanh tab) để xem ảnh rộng hơn. */
function setCollapsed(on) {
  const pb = $('.panel-body');
  if (on === document.body.classList.contains('panel-min')) return;
  const h0 = pb.getBoundingClientRect().height;
  document.body.classList.toggle('panel-min', on);
  syncCollapseBtn(); animatePanel(pb, h0);
}
function syncCollapseBtn() {
  const b = $('#btn-collapse'), on = document.body.classList.contains('panel-min');
  if (!b) return;
  b.setAttribute('aria-expanded', String(!on)); b.title = on ? 'Mở bảng công cụ' : 'Thu nhỏ bảng công cụ';
  b.setAttribute('aria-label', b.title);
}
/** Bảng đổi chiều cao → khung ảnh vừa lại phần trống phía trên, trượt mượt. */
function refit() {
  if (!state.preview) return;
  const fr = $('#frame'), r0 = fr.getBoundingClientRect(), k0 = fr.style.cssText;
  fitCanvas();
  if (fr.style.cssText !== k0) { draw(); morphFrame(r0); } else syncUpLoupe();
}
/** Khung ảnh đổi cỡ/vị trí (vào/ra tab Cắt): trượt mượt từ chỗ cũ sang chỗ mới thay vì nhảy. */
function morphFrame(r0) {
  const fr = $('#frame'), r1 = fr.getBoundingClientRect();
  if (!r0.width || !r1.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (Math.abs(r0.left - r1.left) + Math.abs(r0.top - r1.top) + Math.abs(r0.width - r1.width) + Math.abs(r0.height - r1.height) < 2) return;
  fr.style.transition = 'none'; fr.style.transformOrigin = '0 0';
  fr.style.transform = `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${r0.width / r1.width}, ${r0.height / r1.height})`;
  void fr.offsetWidth;
  fr.style.transition = 'transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)'; fr.style.transform = '';
  clearTimeout(morphFrame.t);
  morphFrame.t = setTimeout(() => { fr.style.transition = ''; fr.style.transformOrigin = ''; }, 360);
}

// ---------- cử chỉ trên ảnh: giữ để xem gốc, chụm để zoom, kéo để di chuyển, chạm đúp ----------
function initGestures() {
  const v = $('#viewer'), frame = $('#frame');
  const pts = new Map();
  let wheelK = 1, pinch = null, pan = null, holdTimer = 0, lastTap = { t: 0, x: 0, y: 0 }, moved = false, focusDrag = false, lightDrag = false;
  // công cụ chạm 1 ngón (lấy nét / hướng đèn / xoá đốm): chỉ áp khi thả tay hoặc khi kéo; đặt ngón thứ 2 (chụm zoom) thì huỷ và trả lại như cũ
  let tool = null, multi = false;
  const cancelTool = () => {
    if (!tool) return;
    if (tool.applied && tool.kind === 'focus') { state.bokeh.depth = tool.snap; ruler?.set({ c: tool.snap }); if (state.lens.peek) lensPeek(false); draw(); }
    if (tool.applied && tool.kind === 'light') { Object.assign(state.light, tool.snap); layoutLightUI(false); draw(); }
    tool = null; focusDrag = lightDrag = false;
  };
  const applyTool = (x, y) => {
    tool.applied = true;
    if (tool.kind === 'focus') { focusDrag = true; setFocusAt(x, y); }
    else if (tool.kind === 'light') { lightDrag = true; setLightAt(x, y); }
  };
  const stopOriginal = () => { clearTimeout(holdTimer); if (state.showOriginal) { state.showOriginal = false; v.classList.remove('comparing'); draw(); } };

  v.addEventListener('pointerdown', (e) => {
    if (!state.preview || state.tab === 'tab-crop' || e.target.closest('button, .split-knob')) return;
    e.preventDefault(); v.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2) multi = true;
    if (pts.size === 2) {
      stopOriginal(); cancelTool();
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: state.zoom.z, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; pan = null;
      return;
    }
    moved = false;
    if (multi) { pan = null; return; }   // còn ngón từ lần chụm trước: chờ nhấc hết tay
    const at = { x: e.clientX, y: e.clientY };
    if (state.tab === 'tab-bokeh' && state.proSec === 'phong' && state.bokeh.mode === 'depth') { tool = { kind: 'focus', ...at, snap: state.bokeh.depth }; pan = null; return; }
    if (lightTapOn()) { tool = { kind: 'light', ...at, snap: { ...state.light } }; pan = null; return; }
    if (spotTapOn()) { tool = { kind: 'spot', ...at }; pan = null; return; }
    pan = { x: e.clientX, y: e.clientY, px: state.zoom.px, py: state.zoom.py };
    if (state.split < 0) holdTimer = setTimeout(() => { state.showOriginal = true; v.classList.add('comparing'); draw(); }, 180);
  });

  v.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()], z = pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d), px = pinch.x, py = pinch.y;
      gestureRun(() => zoomAt(z, px, py));
      return;
    }
    if (tool && pts.size === 1) {
      if (!tool.applied && Math.hypot(e.clientX - tool.x, e.clientY - tool.y) > 6) { if (tool.kind === 'spot') { tool = null; return; } applyTool(e.clientX, e.clientY); }
      else if (tool.applied) { if (tool.kind === 'focus') setFocusAt(e.clientX, e.clientY); else setLightAt(e.clientX, e.clientY); }
      return;
    }
    if (!pan) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (Math.hypot(dx, dy) > 6) { moved = true; stopOriginal(); }
    if (moved && (state.zoom.z > 1 || bgMode())) {
      const p0x = pan.px, p0y = pan.py;   // chụp lại ngay: tới khung hình sau pan có thể đã bị xoá (chạm ngón 2 / nhấc tay)
      gestureRun(() => {
        const r = frame.getBoundingClientRect(), vw = currentView('edit');
        state.zoom.px = p0x - dx * vw.size[0] / r.width; state.zoom.py = p0y - dy * vw.size[1] / r.height;
        clampZoom(); if (bgMode()) fitCanvas();
      });
    }
  });

  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0 && tool && !multi) {   // chạm-thả 1 ngón: áp công cụ tại điểm chạm
      const t = tool; tool = null;
      if (t.kind === 'spot') { tapSpot(t.x, t.y); pan = null; return; }
      if (!t.applied) { tool = t; applyTool(t.x, t.y); tool = null; }
    }
    if (pts.size === 0) { const wasMulti = multi; multi = false; tool = null; if (wasMulti) { focusDrag = lightDrag = false; stopOriginal(); gestureEnd(60); pan = null; return; } }
    if (pts.size === 0 && focusDrag) { focusDrag = false; if (state.lens.peek) lensPeek(false); commit(true); return; }
    if (pts.size === 0 && lightDrag) { lightDrag = false; layoutLightUI(false); commit(true); return; }
    if (pts.size === 0) {
      stopOriginal(); gestureEnd(60);
      if (pan && !moved) { // chạm đúp: 1× ↔ 2.5×
        const now = performance.now();
        if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          if (Math.abs(state.zoom.z - 1) > 0.01) { resetZoom(); draw(); } else zoomAt(2.5, e.clientX, e.clientY);
          lastTap.t = 0;
        } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
      pan = null;
    }
  };
  for (const ev of ['pointerup', 'pointercancel']) v.addEventListener(ev, up);
  v.addEventListener('wheel', (e) => {
    if (!state.preview || state.tab === 'tab-crop') return;
    e.preventDefault();
    wheelK *= Math.exp(-e.deltaY * 0.002); const x = e.clientX, y = e.clientY;
    gestureRun(() => { const k = wheelK; wheelK = 1; zoomAt(state.zoom.z * k, x, y); }); gestureEnd(200);
  }, { passive: false });
  v.addEventListener('contextmenu', (e) => e.preventDefault());
  $('#btn-zoom').addEventListener('click', () => { resetZoom(); draw(); });
}

// Flash chiếu vào giữa khung cắt
function flashArea() {
  const c = state.geo.crop; if (!c) return null;
  return { cx: c.cx, cy: c.cy, w: c.w, h: c.h };
}

// ---------- tab ✦: tông da ----------
let dialSkin;
function buildSkin() {
  const wrap = $('#skin-tones');
  for (const t of SKIN_TONES) {
    const b = document.createElement('button');
    b.className = 'chip'; b.dataset.tone = t.id;
    b.innerHTML = (t.sw ? `<i class="sw" style="background:${t.sw}"></i>` : '') + t.ten;
    b.addEventListener('click', () => { state.skin.tone = t.id; refreshSkinUI(); draw(); commit(true); if (t.id !== 'off') ensureRegions(); });
    wrap.appendChild(b);
  }
  dialSkin = new Dial($('#dial-skin'), { min: 0, max: 100, value: 60, def: 60, name: 'Độ mạnh tông da', unit: ' phần trăm',
    onInput: (v) => { state.skin.k = v; showValue($('#skin-value'), String(v), '%'); draw(); } });
  dialSkin.onEnd = () => commit();
  for (const c of $$('#up-modes .chip')) c.addEventListener('click', () => { state.up = c.dataset.up; refreshUpUI(); });
  $('#up-install').addEventListener('click', installUp);
  $('#touch-install').addEventListener('click', installTouch);
  Up.isInstalled().then((ok) => { state.upInstalled = ok; refreshUpUI(); });
  buildBeauty();
  $('#btn-howto').addEventListener('click', openAiSheet);
  $('#ai-howto').addEventListener('click', () => { $('#ai-sheet').hidden = true; showSteps(HOWTO[state.proSec] || []); });
  $('#ai-close').addEventListener('click', () => { $('#ai-sheet').hidden = true; });
  $('#ai-sheet').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.hidden = true; });
  for (const b of $$('#pro-sections .seg-btn')) b.addEventListener('click', () => {
    state.proSec = b.dataset.sec;
    for (const x of $$('#pro-sections .seg-btn')) x.setAttribute('aria-selected', String(x === b));
    for (const k of ['da', 'phong', 'up', 'dep', 'anh']) $('#sec-' + k).hidden = state.proSec !== k;
    if (state.proSec === 'up') refreshUpUI();
    if (state.proSec === 'dep') { ensureFace(); refreshBeautyUI(); }
    if (state.proSec === 'anh') { ensureStudio(); ensureFace(); refreshLightUI(); }
    syncSpotMarks(); layoutLightUI(); requestAnimationFrame(() => { dialSkin.draw(); dialB.draw(); dialBeauty.draw(); dialL.draw(); });
  });
}
function refreshSkinUI() {
  if (!dialSkin) return;
  const s = state.skin, t = SKIN_TONES.find((x) => x.id === s.tone) || SKIN_TONES[0], off = t.id === 'off';
  for (const c of $$('#skin-tones .chip')) c.classList.toggle('active', c.dataset.tone === s.tone);
  $('#skin-title').textContent = t.ten;
  let note = off ? 'Chọn một tông da rồi kéo cường độ' : t.mo;
  if (!off) {
    if (state.ai.running) note = 'Đang tách da bằng AI…';
    else if (!state.ai.installed) note = 'Chưa có mô-đun AI: chỉnh theo màu da – tải mô-đun ở Gx7 để chỉ chỉnh đúng da';
    else if (state.ai.forImage === state.full && !state.ai.weights) note = 'Không thấy người đủ rõ – chỉnh theo màu da';
  }
  $('#skin-note').textContent = note;
  $('#skin-dial-wrap').classList.toggle('disabled', off);
  dialSkin.configure({ min: 0, max: 100, value: s.k, def: 60 });
  showValue($('#skin-value'), off ? '0' : String(s.k), '%');
}

// ---------- tab ✦: làm đẹp ----------
let dialBeauty;
function buildBeauty() {
  const wrap = $('#beauty-chips');
  for (const t of BEAUTY) {
    const b = document.createElement('button');
    b.className = 'chip'; b.type = 'button'; b.dataset.id = t.id; b.innerHTML = (t.ai ? starSVG() : '') + t.ten;
    b.addEventListener('click', () => { state.beautyParam = t.id; if (t.id !== 'spot') state.beautyTap = false; refreshBeautyUI(); syncSpotMarks(); });
    wrap.appendChild(b);
  }
  dialBeauty = new Dial($('#dial-beauty'), { min: 0, max: 100, value: 0, def: 0, name: () => BEAUTY.find((b) => b.id === state.beautyParam)?.ten || 'Làm đẹp', unit: ' phần trăm',
    onInput: (v) => { state.beauty[state.beautyParam] = v; showValue($('#beauty-value'), String(v), '%'); markBeautyChips(); draw(); } });
  dialBeauty.onEnd = () => { commit(); if (!faceOf() && beautyAny()) ensureFace(); };
  $('#beauty-install').addEventListener('click', installFace);
  $('#beauty-tap').addEventListener('click', () => { state.beautyTap = !state.beautyTap; refreshBeautyUI(); syncSpotMarks(true);
    if (state.beautyTap) showHint('spot', 'Chạm vào đốm để xoá · chạm vòng tròn để giữ lại'); });
  Face.isInstalled().then((ok) => { state.faceInstalled = ok; refreshBeautyUI(); });
}
function markBeautyChips() {
  for (const c of $$('#beauty-chips .chip')) {
    c.classList.toggle('active', c.dataset.id === state.beautyParam);
    c.classList.toggle('set', beautyVal(c.dataset.id) > 0 || (c.dataset.id === 'spot' && state.spots.add.length > 0));
  }
}
function refreshBeautyUI() {
  if (!dialBeauty) return;
  const b = state.beauty, id = state.beautyParam, t = BEAUTY.find((x) => x.id === id), it = batch.items[batch.active];
  markBeautyChips();
  // màu son / má
  const cw = $('#beauty-colors'), pal = id === 'lip' ? LIPS : id === 'blush' ? BLUSHES : null;
  cw.hidden = !pal;
  if (pal) {
    const key = id === 'lip' ? 'lipC' : 'blushC';
    cw.replaceChildren(...pal.map((c) => {
      const e = document.createElement('button');
      e.className = 'swatch' + (b[key] === c.id ? ' active' : ''); e.type = 'button';
      e.setAttribute('aria-label', c.ten); e.setAttribute('aria-pressed', String(b[key] === c.id)); e.title = c.ten;
      e.innerHTML = (id === 'lip' ? lipstickSvg(c.hex, b.gloss) : blushSvg(c.hex)) + `<span>${c.ten}</span>`;
      e.addEventListener('click', () => { b[key] = c.id; if (!b[id]) b[id] = id === 'lip' ? 45 : 40; refreshBeautyUI(); draw(); commit(true); if (!faceOf()) ensureFace(); });
      return e;
    }));
    if (id === 'lip') {
      const g = document.createElement('div'); g.className = 'finish';
      for (const [v, ten] of [[true, 'Bóng'], [false, 'Lì']]) {
        const e = document.createElement('button');
        e.className = 'chip' + (b.gloss === v ? ' active' : ''); e.type = 'button'; e.textContent = ten;
        e.addEventListener('click', () => { b.gloss = v; refreshBeautyUI(); draw(); commit(true); });
        g.appendChild(e);
      }
      cw.appendChild(g);
    }
  }
  $('#beauty-title').textContent = t.ten;
  let note = t.mo;
  if (state.media === 'video') note = 'Làm đẹp chỉ dùng cho ảnh';
  else if (!state.faceInstalled) note = 'Cần mô-đun AI khuôn mặt (tải 1 lần, chạy offline)';
  else if (it?.faceRun) note = 'Đang tìm khuôn mặt…';
  else if (it?.face === 'none') note = 'Không thấy khuôn mặt đủ rõ (mặt nhìn thẳng, không che)';
  else if ((id === 'spot' || id === 'auto') && faceOf()) {
    const n = autoSpots(faceOf()).length + state.spots.add.filter((x) => x.face === faceOf().key).length;
    if (id === 'auto') note = (n ? `Đang xoá ${n} đốm · ` : '') + t.mo;
    else note = state.beautyTap ? `Chạm đốm để xoá, chạm vòng để giữ · đang xoá ${n} chỗ` : `${n ? `Đang xoá ${n} chỗ · ` : ''}bật ✎ để chạm xoá từng chỗ`;
  }
  else if (id === 'beard' && faceOf() && !faceOf().beardy && !beautyVal('beard')) note = 'Không thấy râu rõ – vẫn có thể kéo để làm sạch vùng quanh miệng, cằm';
  $('#beauty-note').textContent = note;
  const ib = $('#beauty-install');
  ib.hidden = state.faceInstalled || state.media === 'video';
  if (!ib.hidden) Face.sizeMB().then((mb) => { ib.innerHTML = starSVG() + `Tải mô-đun khuôn mặt (~${mb}MB) – 1 lần, dùng offline`; });
  const tap = $('#beauty-tap');
  tap.hidden = id !== 'spot' || !faceOf();
  tap.setAttribute('aria-pressed', String(state.beautyTap)); tap.classList.toggle('on', state.beautyTap);
  $('#beauty-dial-wrap').classList.toggle('disabled', !state.faceInstalled || state.media === 'video');
  dialBeauty.configure({ min: 0, max: 100, value: b[id], def: 0 });
  showValue($('#beauty-value'), String(b[id]), '%');
}
async function installFace() {
  if (state.busy || state.faceInstalled) return;
  if (await aiDownload({ name: 'khuôn mặt', mb: Face.sizeMB(), run: Face.install, retry: installFace })) state.faceInstalled = true;
  refreshBeautyUI(); ensureFace();
}
let faceKey = 0;
/** Tìm khuôn mặt + dựng mặt nạ cho ảnh đang chọn (1 lần mỗi ảnh) – khi mở mục Làm đẹp hoặc khi đã có chỉnh làm đẹp. */
function ensureFace() {
  const it = batch.items[batch.active];
  if (!it || state.media === 'video' || !state.faceInstalled || it.face || it.faceRun) return;
  if (!(state.tab === 'tab-bokeh' && state.proSec === 'dep') && !beautyAny()) return;
  it.faceRun = (async () => {
    refreshBeautyUI();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const f = await Face.analyze(it.preview, it.full);
      if (f) f.key = ++faceKey;
      it.face = f || 'none';
    } catch (e) { console.error(e); it.face = 'none'; toast('Tìm khuôn mặt lỗi: ' + e.message, 3500); }
    finally { it.faceRun = null; }
    if (batch.items[batch.active] === it) {
      view.setFace(faceOf(it));
      if (it.face === 'none' && state.tab === 'tab-bokeh' && state.proSec === 'dep') toast('Không thấy khuôn mặt đủ rõ trong ảnh này – chọn ảnh khác hoặc chỉnh tay', 3500);
      refreshBeautyUI(); draw();
    }
  })();
}
function spotTapOn() { return state.tab === 'tab-bokeh' && state.proSec === 'dep' && state.beautyTap && state.beautyParam === 'spot' && !!faceOf(); }
/** Chạm: trúng đốm đang xoá → giữ lại (đốm tự tìm) / bỏ (đốm đã chạm); trúng đốm đang giữ → xoá lại; chỗ khác → tìm đốm và vá. */
function tapSpot(x, y) {
  const f = faceOf(), n = screenToN(x, y); if (!f || !n) return;
  const [nx, ny] = n, fr = $('#frame').getBoundingClientRect();
  // khoảng cách theo đơn vị x của ảnh; tối thiểu ~14px màn hình cho dễ chạm
  const minR = 14 / (fr.width / currentView('edit').size[0]) / f.W;
  const dist = (s) => Math.hypot(s.x - nx, (s.y - ny) * f.H / f.W);
  const hit = (list) => list.map((s) => [s, dist(s)]).filter(([s, d]) => d < Math.max(s.r * 1.3, minR)).sort((a, b) => a[1] - b[1])[0]?.[0];
  const sp = state.spots, mine = sp.add.filter((s) => s.face === f.key);
  const hm = hit(mine), ha = hm ? null : hit(autoSpots(f)), hk = hm || ha ? null : hit(f.spots.filter((s) => sp.keep.includes(s.id)));
  if (hm) sp.add = sp.add.filter((s) => s.id !== hm.id);
  else if (ha) sp.keep.push(ha.id);
  else if (hk) sp.keep = sp.keep.filter((id) => id !== hk.id);
  else {
    if (mine.length >= 40) { toast('Đã vá tối đa 40 chỗ bằng tay – kéo thanh Xoá mụn để xoá thêm tự động'); return; }
    const s = Face.spotAt(f, nx, ny);
    if (!s) return;
    s.face = f.key; sp.add.push(s);
  }
  markBeautyChips(); refreshBeautyUI(); draw(); commit(true);
}
/** Vòng đánh dấu đốm (khi bật ✎): liền = đang xoá, đứt = giữ lại */
function syncSpotMarks() {
  const ui = $('#spot-ui'); if (!ui) return;
  const f = faceOf(), on = spotTapOn() && state.split < 0;
  ui.hidden = !on; if (!on) return;
  const act = [...autoSpots(f), ...state.spots.add.filter((s) => s.face === f.key)];
  const keep = beautyVal('spot') > 0 ? f.spots.filter((s) => state.spots.keep.includes(s.id)) : [];
  const els = [], fw = $('#frame').clientWidth, fh = $('#frame').clientHeight;
  for (const [list, cls] of [[act, ''], [keep, 'kept']]) for (const s of list) {
    const [px, py, k] = nToFrame(s.x, s.y), rad = Math.max(6, s.r * f.W * k);
    if (px < -rad || py < -rad || px > fw + rad || py > fh + rad || els.length > 300) continue;
    const e = document.createElement('i'); if (cls) e.className = cls;
    Object.assign(e.style, { left: px - rad + 'px', top: py - rad + 'px', width: 2 * rad + 'px', height: 2 * rad + 'px' });
    els.push(e);
  }
  ui.replaceChildren(...els);
}

// ---------- phông (xoá phông) ----------
// ống kính (AI độ sâu): "Vùng" = thước độ sâu (giãn / thu vùng nét và dải mờ từng phía), còn lại là núm xoay
const LENS_P = { amount: ['Độ mờ', 0, 100], front: ['Mờ trước', 0, 100], back: ['Mờ sau', 0, 100], zone: ['Vùng nét', 0, 100] };
const LENS_DEF = { amount: 40, front: 55, back: 75 };
// xoá phông chỉ còn kiểu ống kính AI; bản lưu cũ dùng kiểu Tròn/Dải thì coi như tắt
function bokehFix(b) { return b && b.mode !== 'off' && b.mode !== 'depth' ? { ...b, mode: 'off' } : b; }
function focusParams() {
  const b = state.bokeh;
  if (!state.full || state.media === 'video' || b.mode !== 'depth') return null;
  const zone = state.lens.zone || state.lens.peek;
  if (b.amount <= 0 && !zone) return null;
  return { mode: 'depth', amount: b.amount, depth: b.depth ?? 0.5, lim: [b.nl ?? 0.04, b.fl ?? 0.05], ramp: [b.nr ?? 0.2, b.fr ?? 0.3],
    front: (b.front ?? 55) / 100, back: (b.back ?? 75) / 100, zone };
}
/** Độ sâu (0..1) tại điểm trên màn hình – trung vị ô 7×7 cho chắc tay. Cùng phép đổi toạ độ với shader. */
/** Điểm trên màn hình → toạ độ 0..1 của ảnh gốc (cùng phép đổi với shader); null nếu ngoài ảnh. */
function screenToN(x, y, loose = false) {
  const r = $('#frame').getBoundingClientRect(), v = currentView('edit');
  const qx = v.origin[0] + (x - r.left) / r.width * v.size[0], qy = v.origin[1] + (y - r.top) / r.height * v.size[1];
  const cs = Math.cos(v.theta), sn = Math.sin(v.theta);
  let nx = (cs * qx + sn * qy + v.ori[0] / 2) / v.ori[0], ny = (-sn * qx + cs * qy + v.ori[1] / 2) / v.ori[1];
  if (!loose && (nx < 0 || ny < 0 || nx > 1 || ny > 1)) return null;
  if (v.flip) nx = 1 - nx;
  for (let i = 0; i < v.k; i++) [nx, ny] = [ny, 1 - nx];
  return [nx, ny];
}
/** Ngược lại: toạ độ 0..1 của ảnh gốc → px trong khung (#frame) */
function nToFrame(nx, ny) {
  const v = currentView('edit'), fr = $('#frame');
  for (let i = 0; i < v.k; i++) [nx, ny] = [1 - ny, nx];
  if (v.flip) nx = 1 - nx;
  const px = nx * v.ori[0] - v.ori[0] / 2, py = ny * v.ori[1] - v.ori[1] / 2, cs = Math.cos(v.theta), sn = Math.sin(v.theta);
  const qx = cs * px - sn * py, qy = sn * px + cs * py;
  return [(qx - v.origin[0]) / v.size[0] * fr.clientWidth, (qy - v.origin[1]) / v.size[1] * fr.clientHeight, fr.clientWidth / v.size[0]];
}
function depthAt(x, y) {
  const it = batch.items[batch.active], L = it?.lensBase || it?.lens; if (!L) return null;
  const n = screenToN(x, y); if (!n) return null;
  const [nx, ny] = n;
  const px = Math.round(nx * (L.w - 1)), py = Math.round(ny * (L.h - 1)), vals = [];
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const xx = Math.min(L.w - 1, Math.max(0, px + dx)), yy = Math.min(L.h - 1, Math.max(0, py + dy));
    vals.push(L.data[yy * L.w + xx]);
  }
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1] / 255;
}
function setFocusAt(x, y) {
  const d = depthAt(x, y);
  if (d == null) return;
  state.bokeh.depth = d; lensPeek(true); ruler?.set({ c: d });
  draw();
  const n = screenToN(x, y);
  if (n) objectFocus(batch.items[batch.active], n[0], n[1]);
}
/**
 * Lấy nét trọn vật tại điểm (nx, ny): AI tách vật được chạm, cả vật về một độ sâu (js/ai/depthmap.js focusObject).
 * Chạm vào nền (không ra vật nào) thì trả về bản đồ độ sâu gốc. auto: lần tự lấy nét đầu tiên.
 */
let touchSeq = 0;
async function objectFocus(it, nx, ny, auto = false) {
  if (!state.touch.installed || !it?.lensBase || state.media === 'video') return;
  const seq = ++touchSeq, base = it.lensBase;
  it.touchAt = [nx, ny];
  state.touch.busy = true; refreshBokehUI();
  try {
    let r;
    try {
      const data = base.data.slice();
      r = await lensWorker(await createImageBitmap(it.preview), { touch: { x: nx, y: ny, base: { data, w: base.w, h: base.h } } }, [data.buffer]);
    } catch (e) {
      console.warn('worker tách vật lỗi, chạy tại chỗ:', e);
      const m = await Touch.objectMask(it.preview, nx, ny), DM = await import('./ai/depthmap.js');
      r = m ? DM.focusObject(base, m, it.preview, nx, ny) : null;
    }
    if (seq !== touchSeq || it.lensBase !== base) return;
    if (!r && auto) return;
    it.lens = r ? { ...base, data: r.data } : base;
    it.lensHist = depthHist(it.lens.data);
    if (batch.items[batch.active] !== it) return;
    view.setDepth(it.lens.data, it.lens.w, it.lens.h);
    if (r) state.bokeh.depth = r.objT;
    ruler?.set(rulerState()); ruler?.setHist(it.lensHist);
    lensPeek(true); lensPeek(false); draw(); commit();
  } catch (e) { console.warn('tách vật:', e); }
  finally { if (seq === touchSeq) { state.touch.busy = false; refreshBokehUI(); } }
}
/** Mô-đun AI cài mới đã kèm mô hình tách vật: đọc lại trạng thái. */
function syncTouch() { Touch.isInstalled().then((v) => { state.touch.installed = v; refreshBokehUI(); }).catch(() => {}); }
async function installTouch() {
  if (state.busy) return;
  if (await aiDownload({ name: 'tách vật', mb: Touch.sizeMB(), run: Touch.install, retry: installTouch, done: 'Đã tải xong mô-đun tách vật – chạm vào vật để lấy nét trọn vật' })) {
    state.touch.installed = true;
    const it = batch.items[batch.active];
    if (it?.lensBase && !it.lensBase.person) objectFocus(it, ...(it.touchAt || [0.5, 0.56]), !it.touchAt);
  }
  refreshBokehUI();
}
// xem vùng nét tạm thời: khi chạm lấy nét / kéo thông số, tự tắt sau khi thả tay
let peekTimer = 0;
function lensPeek(on) {
  clearTimeout(peekTimer);
  if (on) { state.lens.peek = true; return; }
  peekTimer = setTimeout(() => { state.lens.peek = false; draw(); }, 700);
}
function rulerState() { const b = state.bokeh; return { c: b.depth ?? 0.5, nl: b.nl ?? 0.04, nr: b.nr ?? 0.2, fl: b.fl ?? 0.05, fr: b.fr ?? 0.3 }; }
function refreshBokehUI() {
  const b = state.bokeh, P = LENS_P, depth = b.mode === 'depth';
  if (!P[state.bokehParam]) state.bokehParam = 'amount';
  // 1 tầng: chưa chọn kiểu (hoặc bấm nút kiểu) thì hiện hàng kiểu, còn lại hiện hàng thông số
  const pick = !depth || state.bokehPick;
  $('#bokeh-modes').hidden = !pick; $('#bokeh-params').hidden = pick;
  for (const c of $$('#bokeh-modes .chip')) c.classList.toggle('active', c.dataset.mode === b.mode);
  const mb = $('#bokeh-mode-btn');
  mb.hidden = pick; mb.innerHTML = starSVG() + 'Ống kính';
  const wrap = $('#bokeh-params');
  if (wrap.dataset.set !== b.mode) {
    wrap.dataset.set = b.mode;
    // hàng núm tròn: luôn thấy số của từng thông số, chạm núm nào thì thanh bên dưới chỉnh núm đó
    wrap.replaceChildren(...Object.entries(P).map(([k, [label]]) => {
      const c = document.createElement('button'); c.className = 'knob'; c.dataset.p = k; c.type = 'button';
      c.innerHTML = KNOB_SVG;
      c.querySelector('.kl').textContent = label;
      c.addEventListener('click', () => { state.bokehParam = k; refreshBokehUI(); if (k === 'zone') showHint('ruler', 'Kéo hai mép thước để đổi vùng nét'); });
      return c;
    }));
  }
  refreshKnobs();
  const eye = $('#lens-eye'); eye.hidden = !depth; eye.setAttribute('aria-pressed', String(!!state.lens.zone));
  const it = batch.items[batch.active], waiting = depth && !it?.lens, isZone = depth && state.bokehParam === 'zone';
  $('#bokeh-title').textContent = P[state.bokehParam][0];
  $('#bokeh-dial-wrap').hidden = isZone; $('#lens-ruler-wrap').hidden = !isZone;
  if (isZone) {
    ruler.set(rulerState()); ruler.setHist(it?.lensHist || null);
    $('#bokeh-value').replaceChildren();
  } else {
    const [, min, max] = P[state.bokehParam];
    const def = LENS_DEF[state.bokehParam];
    dialB.configure({ min, max, value: b[state.bokehParam], def });
    showValue($('#bokeh-value'), String(b[state.bokehParam]));
  }
  const off = !depth;
  $('#bokeh-dial-wrap').classList.toggle('disabled', off || waiting);
  $('#lens-ruler-wrap').classList.toggle('disabled', waiting);
  for (const c of $$('#bokeh-params .knob')) c.disabled = waiting;
  $('#bokeh-note').textContent = pick ? (off ? 'Chọn kiểu xoá phông' : 'Đổi kiểu xoá phông')
    : state.lens.running ? 'Đang đo độ sâu…' : !state.ai.installed ? 'Cần mô-đun AI' : waiting ? 'Chưa có độ sâu' : isZone ? 'Kéo mép'
    : state.touch.busy ? 'Đang tách vật…' : state.touch.installed ? 'Chạm vào vật để lấy nét trọn vật' : 'Chạm ảnh để lấy nét';
  // đã có mô-đun AI nhưng chưa có mô-đun tách vật (máy cài từ bản cũ): mời tải thêm
  const ti = $('#touch-install');
  ti.hidden = !(depth && !pick && state.ai.installed && !state.touch.installed && state.media !== 'video');
  if (!ti.hidden && !ti.dataset.mb) Touch.sizeMB().then((mb) => { ti.dataset.mb = mb; ti.innerHTML = starSVG() + `Tải mô-đun tách vật (~${mb}MB) – giữ nét trọn vật được chạm`; });
}
function knobValue(k) {
  const b = state.bokeh;
  return k === 'zone' ? Math.round(Math.min(1, (b.nl ?? 0.04) + (b.fl ?? 0.05)) * 100) : b[k];
}
function refreshKnobs() {
  const P = LENS_P;
  for (const c of $$('#bokeh-params .knob')) {
    const k = c.dataset.p, v = knobValue(k), max = P[k]?.[2] ?? 100;
    c.classList.toggle('active', k === state.bokehParam);
    c.querySelector('.kv').textContent = v;
    setKnob(c, v, 0, max);
  }
}
function lensFocusDef() { const L = batch.items[batch.active]?.lens; return L ? (L.subj ?? L.center ?? 0.5) : 0.5; }
function initBokeh() {
  for (const c of $$('#bokeh-modes .chip')) c.addEventListener('click', async () => {
    if (c.dataset.mode === 'depth' && !depthReady()) { await installAi(); if (!depthReady()) return; }
    const changed = state.bokeh.mode !== c.dataset.mode;
    state.bokeh.mode = c.dataset.mode; state.bokehPick = false;
    if (changed) state.bokehParam = 'amount';
    refreshBokehUI(); draw(); commit(true);
    if (c.dataset.mode === 'depth') { ensureLens(); showHint('lens', 'Chạm vào chủ thể để lấy nét'); }
  });
  $('#bokeh-mode-btn').addEventListener('click', () => { state.bokehPick = true; refreshBokehUI(); });
  $('#lens-eye').addEventListener('click', () => { state.lens.zone = !state.lens.zone; refreshBokehUI(); draw(); });
  ruler = new LensRuler($('#lens-ruler'), {
    onInput: (r) => { Object.assign(state.bokeh, { depth: r.c, nl: r.nl, nr: r.nr, fl: r.fl, fr: r.fr }); refreshKnobs(); lensPeek(true); draw(); },
    onEnd: () => { lensPeek(false); commit(); },
  });
}
function depthReady() { return state.ai.installed; }

// đo độ sâu (luồng nền) cho ảnh đang chọn – chỉ khi đang dùng xoá phông ống kính
function lensWorker(bitmap, job = { lens: true }, transfer = []) {
  getAiWorker();
  const id = ++aiJob;
  return new Promise((resolve, reject) => {
    const done = () => { aiWorker?.removeEventListener('message', msg); aiWorker?.removeEventListener('error', fail); };
    const fail = (e) => { done(); aiWorker?.terminate(); aiWorker = null; reject(e instanceof Error ? e : new Error(e?.message || 'worker')); };
    const msg = (e) => { const d = e.data; if (d.id !== id) return; done(); if (d.error) reject(new Error(d.error)); else resolve(d.depth); };
    aiWorker.addEventListener('message', msg); aiWorker.addEventListener('error', fail);
    aiWorker.postMessage({ id, bitmap, ...job, aiState: nativeAi.state }, [bitmap, ...transfer]);
  });
}
async function lensHere() {
  const DM = await import('./ai/depthmap.js');
  const seg = await AI.segment(state.preview, 1024);
  const s = Math.min(1, 1024 / Math.max(state.preview.width, state.preview.height));
  const w = seg ? seg.w : Math.round(state.preview.width * s), h = seg ? seg.h : Math.round(state.preview.height * s);
  const d = await Depth.depthFit(state.preview, w, h, DM.detectFrame(state.preview));
  return DM.refineDepth(d.data, state.preview, w, h, seg);
}
async function ensureLens() {
  const it = batch.items[batch.active];
  if (!it || state.bokeh.mode !== 'depth' || state.media === 'video' || !state.ai.installed) return refreshBokehUI();
  if (it.lens) { view.setDepth(it.lens.data, it.lens.w, it.lens.h); return refreshBokehUI(); }
  if (state.lens.running) return;
  state.lens.for = it;
  state.lens.running = (async () => {
    try {
      let L;
      try { L = await lensWorker(await createImageBitmap(it.preview)); }
      catch (e) { console.warn('worker độ sâu lỗi, chạy tại chỗ:', e); L = await lensHere(); }
      it.lens = it.lensBase = L; it.lensHist = depthHist(L.data);
      if (batch.items[batch.active] === it) {
        view.setDepth(L.data, L.w, L.h);
        // lần đầu: lấy nét vào người (nếu có), không thì vùng giữa ảnh
        if (!it.lensFocused) { state.bokeh.depth = lensFocusDef(); it.lensFocused = true; lensPeek(true); lensPeek(false); }
        ruler.set(rulerState()); ruler.setHist(it.lensHist);
      }
      // không có người: tách trọn vật ở giữa ảnh (thú cưng, đồ vật) để lấy nét cả vật, không nét nửa vời theo độ sâu
      if (!L.person && !it.touchAt) objectFocus(it, 0.5, 0.56, true);
    } catch (e) { console.error(e); toast('Đo độ sâu lỗi: ' + e.message, 3500); }
    finally {
      state.lens.running = null; state.lens.for = null; syncVeil(); refreshBokehUI(); draw();
      if (batch.items[batch.active] !== it) ensureLens();   // đã đổi ảnh trong lúc chạy
    }
  })();
  syncVeil(); refreshBokehUI();
}

// ---------- tab ✦: ánh sáng studio ----------
// Khối 3D (pháp tuyến từ độ sâu AI + mặt nạ người) dựng 1 lần mỗi ảnh; đổi kiểu / hướng đèn / độ mạnh chạy tức thì trên GPU.
const LIGHT_STYLES = [
  { id: 'studio', ten: 'Studio', mo: 'Mặt sáng đều, bóng dịu, có khối nhẹ', bg: 0 },
  { id: 'contour', ten: 'Tạo khối', mo: 'Gò má, sống mũi nổi; hai bên mặt tối nhẹ', bg: 0 },
  { id: 'stage', ten: 'Sân khấu', mo: 'Nền chìm vào đen, người dưới đèn rọi', bg: 88 },
  { id: 'stagem', ten: 'Sân khấu TĐ', mo: 'Sân khấu trắng đen, tương phản mạnh', bg: 92 },
  { id: 'high', ten: 'Nền trắng', mo: 'Nền trắng, người sáng trong', bg: 90 },
  { id: 'rim', ten: 'Viền sáng', mo: 'Đèn sau lưng hắt sáng viền tóc, vai', bg: 35 },
];
const LIGHT_P = { k: ['Độ mạnh', 0, 100], soft: ['Độ mềm', 0, 100], bg: ['Nền', 0, 100] };
function lightDef() { return { style: 'off', k: 60, soft: 50, bg: 0, x: -0.55, y: -0.83, e: 1.1, px: null, py: null }; }
/** Công thức từng kiểu: k = [khối, nâng sáng, bóng da, viền] · k2 = [bóng đổ, quấn sáng, tối mặt trước, tối ngoài đèn rọi] · k3 = [tối mép, dài bóng, ấm, 0] */
function lightRecipe(st, k, s) {
  const R = {
    studio: { k: [0.6, 0.28, 0.05, 0], k2: [0.35, 0.35 + 0.9 * s, 0, 0], k3: [0, 0.05, 0.5, 0], bg: 1, bgMax: 0.6 },
    contour: { k: [0.85, 0.12, 0.06, 0], k2: [0.5, 0.15 + 0.5 * s, 0, 0], k3: [0.35, 0.06, 0.3, 0], bg: 1, bgMax: 0.6 },
    stage: { k: [0.85, 0.12, 0.06, 0], k2: [0.5, 0.15 + 0.6 * s, 0, 1.4], k3: [0.15, 0.06, 0.4, 0], bg: 1, bgMax: 1 },
    stagem: { k: [0.9, 0.1, 0.05, 0], k2: [0.55, 0.15 + 0.6 * s, 0, 1.4], k3: [0.2, 0.06, 0, 0], bg: 1, bgMax: 1, mono: 1, monoC: 0.3 },
    high: { k: [0.25, 0.5, 0.02, 0], k2: [0.12, 0.8 + 0.6 * s, 0, 0], k3: [0, 0.05, 0, 0], bg: 2, bgMax: 1 },
    rim: { k: [0.3, 0, 0.03, 1.3], k2: [0, 0.4 + 0.4 * s, 0.45, 0], k3: [0, 0.05, 0.2, 0], bg: 1, bgMax: 0.8 },
  }[st];
  return {
    k: R.k.map((v) => v * k),
    k2: [R.k2[0] * k * (1 - 0.5 * s), R.k2[1], R.k2[2] * k, R.k2[3] * k],
    k3: [R.k3[0] * k, R.k3[1], R.k3[2] * k, 0],
    bg: R.bg, bgMax: R.bgMax, mono: R.mono || 0, monoC: R.monoC || 0,
  };
}
const geoOf = (it = batch.items[batch.active]) => (it?.geo && it.geo !== 'none' ? it.geo : null);
/** Tâm khối người (đèn đặt quanh điểm này): đầu nếu thấy mặt, không thì phần trên của người */
function lightCenter(it = batch.items[batch.active]) {
  const h = faceOf(it)?.heads?.[0], b = geoOf(it)?.box;
  if (h) return [h.cx, h.cy];
  if (b) return [(b.x0 + b.x1) / 2, b.y0 + (b.y1 - b.y0) * 0.3];
  return [0.5, 0.4];
}
function studioParams(it = batch.items[batch.active]) {
  const L = state.light, g = geoOf(it);
  if (!L || L.style === 'off' || !g || state.media === 'video') return null;
  const r = lightRecipe(L.style, L.k / 100, L.soft / 100);
  const len = Math.hypot(L.x, L.y, L.e);
  const heads = faceOf(it)?.heads || [], b = g.box, [cx, cy] = lightCenter(it);
  const spot = [cx, cy + (b.y1 - b.y0) * 0.12, Math.max(0.08, (b.x1 - b.x0) * 0.7), Math.max(0.1, (b.y1 - b.y0) * 0.75)];
  return { dir: [L.x / len, L.y / len, L.e / len], k: r.k, k2: r.k2, k3: r.k3, spot, bg: [r.bg, L.bg / 100 * r.bgMax, r.mono, r.monoC], heads };
}
const lightTapOn = () => state.tab === 'tab-bokeh' && state.proSec === 'anh' && state.light.style !== 'off' && !!geoOf();
/** Kéo trên ảnh: đèn ở phía ngón tay so với người; gần giữa người = đèn chiếu thẳng, càng xa càng chếch ngang */
function setLightAt(x, y) {
  const it = batch.items[batch.active], n = screenToN(x, y, true); if (!it || !n) return;
  const [c0, c1] = lightCenter(it), W = it.preview.width, H = it.preview.height, b = geoOf(it)?.box;
  let dx = (n[0] - c0) * W, dy = (n[1] - c1) * H;
  const sz = b ? Math.max((b.x1 - b.x0) * W, (b.y1 - b.y0) * H) * 0.5 : Math.max(W, H) * 0.3;
  const d = Math.hypot(dx, dy) / sz;
  if (Math.hypot(dx, dy) < 1) { dx = 0; dy = -1; }
  const l = Math.hypot(dx, dy);
  Object.assign(state.light, { x: dx / l, y: dy / l, e: 2.4 - 2.0 * Math.min(1, d / 1.4), px: n[0], py: n[1] });
  layoutLightUI(true); draw();
}
let lightHide = 0;
/** Chấm đèn trên ảnh (khi kéo + chốc lát sau đó) */
function layoutLightUI(show) {
  const ui = $('#light-ui'); if (!ui) return;
  const L = state.light, vis = state.tab === 'tab-bokeh' && state.proSec === 'anh' && !!studioParams() && L.px != null;
  ui.hidden = !vis; if (!vis) return;
  const [x, y] = nToFrame(L.px, L.py), [cx, cy] = nToFrame(...lightCenter());
  const dot = ui.querySelector('.ld'), ray = ui.querySelector('.lr');
  dot.style.transform = `translate(${x}px, ${y}px)`;
  ray.style.width = Math.hypot(x - cx, y - cy) + 'px';
  ray.style.transform = `translate(${cx}px, ${cy}px) rotate(${Math.atan2(y - cy, x - cx)}rad)`;
  if (show === true) { ui.classList.add('show'); clearTimeout(lightHide); }
  else if (show === false) { clearTimeout(lightHide); lightHide = setTimeout(() => ui.classList.remove('show'), 1200); }
}
function studioWorker(bitmap) {
  getAiWorker();
  const id = ++aiJob;
  return new Promise((resolve, reject) => {
    const done = () => { aiWorker?.removeEventListener('message', msg); aiWorker?.removeEventListener('error', fail); };
    const fail = (e) => { done(); aiWorker?.terminate(); aiWorker = null; reject(e instanceof Error ? e : new Error(e?.message || 'worker')); };
    const msg = (e) => { const d = e.data; if (d.id !== id) return; done(); if (d.error) reject(new Error(d.error)); else resolve(d); };
    aiWorker.addEventListener('message', msg); aiWorker.addEventListener('error', fail);
    aiWorker.postMessage({ id, bitmap, studio: true, aiState: nativeAi.state }, [bitmap]);
  });
}
async function studioHere(src) {
  const seg = await AI.segment(src, 1024);
  if (!seg) return { geo: null, weights: null };
  return { geo: studioGeometry(await Depth.depth(src, seg.w, seg.h), seg), weights: AI.regionWeights(seg) };
}
function ensureStudio() {
  const it = batch.items[batch.active];
  if (!it || state.media === 'video' || !state.light || state.light.style === 'off' || !state.ai.installed) return refreshLightUI();
  if (it.geo) { view.setStudio(geoOf(it)); return refreshLightUI(); }
  if (it.geoRun) return;
  it.geoRun = (async () => {
    try {
      let r;
      try { r = await studioWorker(await createImageBitmap(it.preview)); }
      catch (e) { console.warn('worker ánh sáng lỗi, chạy tại chỗ:', e); r = await studioHere(it.preview); }
      it.geo = r.geo || 'none';
      const here = batch.items[batch.active] === it;
      if (r.weights && !it.ai.weights) {   // mặt nạ người có sẵn luôn: chỉnh riêng người/nền, da cơ thể không phải chạy lại
        it.ai.weights = r.weights; it.ai.done = true;
        if (here && !(state.ai.weights && state.ai.forImage === state.full)) { state.ai.weights = r.weights; state.ai.forImage = it.full; view.setMask(r.weights.data, r.weights.w, r.weights.h); }
      }
      if (here) {
        view.setStudio(geoOf(it));
        if (!r.geo) toast('Không thấy người đủ rõ trong ảnh này – ánh sáng studio cần có người', 3500);
      }
    } catch (e) { console.error(e); toast('Dựng ánh sáng lỗi: ' + e.message, 3500); }
    finally {
      it.geoRun = null; syncVeil(); refreshLightUI(); draw();
      if (batch.items[batch.active] !== it) ensureStudio();
    }
  })();
  syncVeil(); refreshLightUI();
}
let dialL;
function refreshLightUI() {
  if (!dialL) return;
  const L = state.light, on = L.style !== 'off', st = LIGHT_STYLES.find((x) => x.id === L.style);
  if (!LIGHT_P[state.lightParam]) state.lightParam = 'k';
  const pick = !on || state.lightPick;
  $('#light-styles').hidden = !pick; $('#light-params').hidden = pick;
  for (const c of $$('#light-styles .chip')) c.classList.toggle('active', c.dataset.style === L.style);
  const mb = $('#light-style-btn'); mb.hidden = pick; mb.textContent = st ? st.ten : '';
  for (const c of $$('#light-params .knob')) {
    const k = c.dataset.p, v = L[k];
    c.classList.toggle('active', k === state.lightParam);
    c.querySelector('.kv').textContent = v; setKnob(c, v, 0, 100);
  }
  const [title, min, max] = LIGHT_P[state.lightParam];
  $('#light-title').textContent = title;
  const it = batch.items[batch.active], ready = !!geoOf(it);
  dialL.configure({ min, max, value: L[state.lightParam], def: state.lightParam === 'bg' ? (st?.bg ?? 0) : state.lightParam === 'k' ? 60 : 50 });
  showValue($('#light-value'), String(L[state.lightParam]));
  $('#light-dial-wrap').classList.toggle('disabled', !on || !ready);
  for (const c of $$('#light-params .knob')) c.disabled = !ready;
  $('#light-note').textContent = state.media === 'video' ? 'Ánh sáng studio chỉ dùng cho ảnh'
    : pick ? (on ? 'Đổi kiểu ánh sáng' : 'Chọn kiểu ánh sáng (cần có người trong ảnh)')
    : !state.ai.installed ? 'Cần mô-đun AI' : it?.geoRun ? 'Đang dựng khối 3D…' : it?.geo === 'none' ? 'Không thấy người đủ rõ trong ảnh này'
    : !ready ? 'Chưa dựng khối' : state.lightParam === 'bg' ? 'Mức nền ' + (['', 'tối', 'trắng'][lightRecipe(L.style, 1, 0).bg] || '') : (st?.mo || '') + ' · kéo trên ảnh để đổi hướng đèn';
}
function initLight() {
  const wrap = $('#light-styles');
  for (const t of [{ id: 'off', ten: 'Tắt' }, ...LIGHT_STYLES]) {
    const c = document.createElement('button');
    c.className = 'chip'; c.type = 'button'; c.dataset.style = t.id; c.textContent = t.ten;
    c.addEventListener('click', async () => {
      if (t.id !== 'off' && !state.ai.installed) { await installAi(); if (!state.ai.installed) return; }
      const changed = state.light.style !== t.id;
      state.light.style = t.id; state.lightPick = false;
      if (changed && t.id !== 'off') { state.light.bg = t.bg; state.lightParam = 'k'; }
      refreshLightUI(); draw(); commit(true);
      if (t.id !== 'off') { ensureStudio(); ensureFace(); showHint('light', 'Kéo trên ảnh để đổi hướng đèn'); }
    });
    wrap.appendChild(c);
  }
  $('#light-params').replaceChildren(...Object.entries(LIGHT_P).map(([k, [label]]) => {
    const c = document.createElement('button'); c.className = 'knob'; c.dataset.p = k; c.type = 'button';
    c.innerHTML = KNOB_SVG; c.querySelector('.kl').textContent = label;
    c.addEventListener('click', () => { state.lightParam = k; refreshLightUI(); });
    return c;
  }));
  $('#light-style-btn').addEventListener('click', () => { state.lightPick = true; refreshLightUI(); });
  dialL = new Dial($('#dial-light'), { min: 0, max: 100, value: 60, def: 60, name: () => 'Ánh sáng, ' + (LIGHT_P[state.lightParam]?.[0] || '').toLowerCase(),
    onInput: (v) => { state.light[state.lightParam] = v; showValue($('#light-value'), String(v)); refreshLightKnobs(); draw(); } });
  dialL.onEnd = () => commit();
  refreshLightUI();
}
function refreshLightKnobs() {
  for (const c of $$('#light-params .knob')) { const v = state.light[c.dataset.p]; c.querySelector('.kv').textContent = v; setKnob(c, v, 0, 100); }
}

// ---------- thanh gạt so sánh ----------
function layoutSplit() {
  syncMatchRef(); syncUpLoupe();
  const ui = $('#split-ui');
  ui.hidden = state.split < 0 || state.tab === 'tab-crop' || !state.preview;
  if (ui.hidden) return;
  $('.split-line', ui).style.left = (state.split * 100) + '%';
  const l = state.looks.find((x) => x.id === state.lookId);
  $('#split-label-right').textContent = l ? l.ten : 'Đã chỉnh';
}
function initSplit() {
  const btn = $('#btn-split'), knob = $('.split-knob');
  btn.addEventListener('click', () => {
    state.split = state.split < 0 ? 0.5 : -1;
    btn.setAttribute('aria-pressed', String(state.split >= 0));
    layoutSplit(); draw();
  });
  let id = null;
  knob.addEventListener('pointerdown', (e) => { e.stopPropagation(); id = e.pointerId; knob.setPointerCapture(id); });
  knob.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const r = $('#frame').getBoundingClientRect();
    state.split = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    layoutSplit(); draw();
  });
  const end = (e) => { if (e.pointerId === id) id = null; };
  knob.addEventListener('pointerup', end); knob.addEventListener('pointercancel', end);
}

addEventListener('error', (e) => { try { toast('Lỗi app: ' + (e.message || e.error), 5000); } catch {} });
addEventListener('unhandledrejection', (e) => { try { toast('Lỗi app: ' + (e.reason?.message || e.reason), 5000); } catch {} });
// ---------- bộ dựng hình hỏng ----------
const GL_MSG = {
  nogl: ['Máy chưa hỗ trợ WebGL2', 'STL cần WebGL2 (tăng tốc đồ hoạ) để dựng ảnh.\nHãy cập nhật trình duyệt hoặc Android System WebView, bật tăng tốc phần cứng, rồi thử lại.'],
  shader: ['Không dựng được bộ xử lý ảnh', 'Trình điều khiển đồ hoạ của máy từ chối bộ xử lý ảnh của STL.\nCập nhật hệ thống hoặc trình duyệt rồi thử lại.'],
  lost: ['Bộ đồ hoạ bị hệ thống thu hồi', 'Thường do máy thiếu bộ nhớ – đóng bớt app khác rồi bấm Thử lại.'],
};
/** Hiện màn lỗi phủ kín (khoá mọi nút phía sau). live = đang chỉnh dở: Thử lại dựng lại bộ vẽ, giữ ảnh và chỉnh sửa. */
function glFail(kind, err, live) {
  const [t, d] = GL_MSG[kind] || GL_MSG.shader;
  const line = kind === 'shader' && err?.message ? '\nChi tiết: ' + String(err.message).split('\n')[0].slice(0, 120) : '';
  $('#gl-fail-t').textContent = t;
  $('#gl-fail-d').textContent = d + (live && batch.items.length ? '\nẢnh và chỉnh sửa vẫn còn. Tải lại app sẽ mất phần chưa lưu.' : '') + line;
  $('#gl-fail-reload').hidden = !live;
  $('#gl-fail-retry').onclick = live ? () => rebuildView() : () => location.reload();
  $('#gl-fail-reload').onclick = () => location.reload();
  const box = $('#gl-fail'); box.hidden = false; box.dataset.kind = kind;
  $('#gl-fail-retry').focus();
}
/** Dựng lại bộ vẽ chính sau khi hệ thống thu hồi: nạp lại bộ màu, ảnh, mặt nạ AI rồi vẽ. */
function rebuildView() {
  let r;
  try { r = new Renderer($('#view'), { displayP3: true }); } catch (e) { glFail(e.kind || 'lost', e, true); toast('Chưa dựng lại được – thử lại sau giây lát', 2500); return false; }
  if (r.gl.isContextLost()) { glFail('lost', null, true); return false; }
  view = r;
  for (const [id, rgba] of lutCache) view.addLut(id, rgba, LUT_N);
  for (const [id, c] of curvesCache) view.addCurves(id, c);
  toneOf = { img: null, grid: null };
  const it = batch.items[batch.active];
  if (state.video?.el) view.setImage(state.video.el, true, { mipmap: true });
  else if (it) {
    view.setImage(it.preview, it.srcSRGB, { mipmap: true }); viewHi = it.preview === it.full ? it : null;
    view.setMask(state.ai.weights?.data || null, state.ai.weights?.w, state.ai.weights?.h);
    view.setLight(state.ai.light?.data || null, state.ai.light?.w, state.ai.light?.h);
    view.setDepth(it.lens?.data || null, it.lens?.w, it.lens?.h);
    view.setFace(faceOf(it));
    view.setStudio(it.geo && it.geo !== 'none' ? geoOf(it) : null);
  }
  $('#gl-fail').hidden = true;
  reviveThumbR();
  draw(); renderThumbs(100);
  return true;
}
async function main() {
  // trang (index.html) cũ hơn mã app – thường do máy chủ cập nhật lệch nhau: tải lại 1 lần để lấy trang mới
  if (!$('#match-ref') || !$('#btn-keep')) {
    let again = false; try { again = sessionStorage.getItem('stl-stale') === '1'; sessionStorage.setItem('stl-stale', '1'); } catch {}
    if (!again) { location.reload(); return; }
  } else { try { sessionStorage.removeItem('stl-stale'); } catch {} }
  initTheme();
  try {
    view = new Renderer($('#view'), { displayP3: true });
    thumbR = new Renderer(new OffscreenCanvas(THUMB_MAX, THUMB_MAX), { preserve: true });
  } catch (e) {
    console.error('khởi tạo WebGL2 lỗi', e);
    $('#empty-title').textContent = 'Không dựng được ảnh trên máy này'; $('#empty-title').classList.remove('sr-only');
    glFail(e.kind || 'shader', e, false);
    return;
  }
  $('#view').addEventListener('webglcontextlost', (e) => { e.preventDefault(); glFail('lost', null, true); });
  $('#view').addEventListener('webglcontextrestored', () => { if (!$('#gl-fail').hidden) rebuildView(); });
  dialI = new Dial($('#dial-intensity'), {
    min: 0, max: 100, value: 100, def: 100, name: () => 'Cường độ ' + (lookOf()?.ten || 'màu'), unit: ' phần trăm',
    onInput: (v) => { if (!state.lookId) return; state.intensity[state.lookId] = v; showValue($('#intensity-value'), String(v), '%'); draw(); },
  });
  dialI.onEnd = () => commit();
  dialA = new Dial($('#dial-adjust'), {
    min: -100, max: 100, value: 0, def: 0, name: () => ADJUST.find((a) => a.id === state.adjustParam)?.label || 'Chỉnh',
    onInput: (v) => { state.adjust[state.adjustParam] = v; refreshAdjustUI(); draw(); renderThumbs(150); },
  });
  dialA.onEnd = () => { commit(); if (state.adjustParam === 'soft' && state.adjust.soft > 0) ensureRegions(); };
  dialS = new Dial($('#dial-straighten'), { min: -90, max: 90, value: 0, def: 0, ppu: 7, name: 'Xoay thẳng', unit: ' độ', onInput: onStraighten });
  dialS.onEnd = () => commit();

  dialB = new Dial($('#dial-bokeh'), {
    min: 0, max: 100, value: 50, def: 50, name: () => LENS_P[state.bokehParam]?.[0] || 'Xoá phông',
    onInput: (v) => {
      const k = state.bokehParam;
      state.bokeh[k] = v;
      showValue($('#bokeh-value'), String(v)); refreshKnobs(); draw();
    },
  });
  dialB.onEnd = () => commit();
  initAdv();
  initTabs(); initGestures(); initSplit(); initCropDrag(); buildAdjust(); buildRatios(); initComp(); initPose(); initCamera(); initInstall(); loadBuiltinPoses(); initBokeh(); refreshBokehUI(); initLight(); buildSkin(); refreshSkinUI();
  const input = $('#file');
  for (const b of $$('[data-open]')) b.addEventListener('click', () => { input.dataset.append = ''; input.click(); });
  $('#batch-add').addEventListener('click', () => { input.dataset.append = '1'; input.click(); });
  input.addEventListener('change', () => { openFile(input.files, { append: !!input.dataset.append }); input.value = ''; });
  $('#match-file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) createMatch(f); });
  for (const s of $$('#batch-mode .seg-btn')) s.addEventListener('click', () => setLinked(s.dataset.m === 'chung'));
  $('#btn-save').addEventListener('click', openSaveSheet);
  $('#export-cancel').addEventListener('click', closeSaveSheet);
  $('#export-pend-go').addEventListener('click', () => { const pe = pendExport; if (pe) runExport(pe.p); });
  $('#export-pend-x').addEventListener('click', cancelPendExport);
  { const prevBack = window.stlBack; window.stlBack = () => !!(prevBack?.()) || appBack(); }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && appBack()) e.preventDefault(); });
  try { state.shareAfter = localStorage.getItem('stl-share-after') === '1'; } catch { /* bỏ qua */ }
  $('#export-share').addEventListener('click', (e) => {
    const b = e.target.closest('.seg-btn'); if (!b) return;
    state.shareAfter = b.dataset.share === '1';
    try { localStorage.setItem('stl-share-after', state.shareAfter ? '1' : '0'); } catch { /* bỏ qua */ }
    $('#export-share').querySelectorAll('.seg-btn').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  });
  $('#export-sheet').addEventListener('click', (e) => { if (e.target.id === 'export-sheet') closeSaveSheet(); });
  initVideoBar(); initCmpOne();
  $('#btn-undo').addEventListener('click', () => history.i > 0 && restore(history.i - 1));
  $('#btn-redo').addEventListener('click', () => history.i < history.list.length - 1 && restore(history.i + 1));
  $('#btn-keep')?.addEventListener('click', saveTempMatch);
  $('#btn-edit-match')?.addEventListener('click', () => openMatchSheet(state.lookId));
  $('#match-rename')?.addEventListener('click', renameMatch);
  $('#match-name')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') renameMatch(); });
  $('#match-delete')?.addEventListener('click', deleteMatch);
  $('#match-cancel')?.addEventListener('click', closeMatchSheet);
  $('#match-coloronly')?.addEventListener('change', (e) => setColorOnly(e.target.checked));
  $('#clone-ref')?.addEventListener('click', () => { closeCloneSheet(); $('#match-file').click(); });
  $('#clone-pair')?.addEventListener('click', () => { closeCloneSheet(); startPair(); });
  $('#clone-more')?.addEventListener('click', () => { closeCloneSheet(); openAddPair(); });
  const addPair = $('#addpair-sheet');
  addPair.addEventListener('click', (e) => { if (e.target === addPair || e.target.closest('#addpair-cancel')) addPair.hidden = true; });
  $('#addpair-find').addEventListener('click', () => { addPair.hidden = true; $('#cand-file').click(); });
  $('#addpair-one').addEventListener('click', () => { addPair.hidden = true; startPair(true); });
  $('#cand-file').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) rankCandidates(fs); });
  $('#clone-coloronly')?.addEventListener('change', (e) => store.set(COLOR_ONLY_KEY, e.target.checked ? '1' : '0'));
  $('#clone-cancel')?.addEventListener('click', closeCloneSheet);
  $('#clone-sheet')?.addEventListener('click', (e) => { if (e.target.id === 'clone-sheet') closeCloneSheet(); });
  $('#pair-file')?.addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onPairFile(f); });
  $('#match-sheet')?.addEventListener('click', (e) => { if (e.target.id === 'match-sheet') closeMatchSheet(); });
  const mr = $('#match-ref');
  if (mr) {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'dblclick']) mr.addEventListener(ev, (e) => e.stopPropagation());
    mr.addEventListener('click', (e) => { e.stopPropagation(); mr.classList.toggle('big'); });
  }
  const ln = $('#look-note');
  ln.addEventListener('click', () => ln.setAttribute('aria-expanded', String(ln.classList.toggle('expanded'))));
  ln.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ln.click(); } });
  initDialogs();
  new ResizeObserver(() => { fitCanvas(); draw(); }).observe($('#viewer'));
  // bảng co giãn khi đổi tab: chỉ dời các thanh nổi theo mép bảng; ảnh nền không đổi (trừ tab Cắt)
  new ResizeObserver(refit).observe($('.panel'));
  $('#btn-collapse')?.addEventListener('click', () => setCollapsed(!document.body.classList.contains('panel-min')));
  syncCollapseBtn();
  addEventListener('resize', () => { refPanel = 0; });   // xoay máy / đổi cỡ cửa sổ: đo lại

  // danh sách màu dựng trước mọi thứ khác có thể lỗi / chờ lâu (kiểm tra mô-đun AI…)
  try { await loadLooks(); } catch (e) { console.error('nạp bộ màu lỗi', e); }
  buildCards(); orderCards(false);
  try { state.ai.installed = await AI.isInstalled(); } catch { state.ai.installed = false; }
  Touch.isInstalled().then((v) => { state.touch.installed = v; refreshBokehUI(); }).catch(() => {});
  $('#ai-note').addEventListener('click', onAiNote);
  state.lookId = null;
  selectLook(state.lookId); selectAdjust('exposure'); refreshCropUI();
  requestAnimationFrame(() => { const c = $('.look.active'); if (c) centerCard(c, false); });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  initNative({ openFiles: (f) => { document.getElementById('intro-skip')?.click(); if (camera?.isOpen) camera.close(); openFile(f); }, onBack: () => (camera?.isOpen ? (camera.close(), true) : false) });
}

main();
