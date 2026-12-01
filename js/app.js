// STL – See The Light · điều khiển giao diện
import { Renderer, DEFAULT_ADJUST } from './gl.js';
import { decode, shrink, detectColorSpace, injectIcc, fileName } from './image-io.js';
import { RATIOS, oriSize, rotatedHalf, inside, fit, maxRect } from './geom.js';
import { Dial } from './ui/dial.js';
import * as AI from './ai/segment.js';
import * as Depth from './ai/depth.js';
import { lightMap } from './ai/light.js';
import { dotText } from './ui/dots.js';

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
];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const rad = (halfDeg) => (halfDeg / 2) * Math.PI / 180; // góc làm thẳng lưu theo nửa độ

const state = {
  looks: [], lookId: null, intensity: {},
  adjust: { ...DEFAULT_ADJUST }, adjustParam: 'exposure',
  geo: { k: 0, flip: false, theta: 0, crop: null, ratio: 'free', auto: true },
  file: null, srcSRGB: false, full: null, preview: null, thumb: null,
  tab: 'tab-looks', showOriginal: false, busy: false,
  zoom: { z: 1, px: 0, py: 0 },   // phóng to khi xem (không ảnh hưởng ảnh lưu)
  split: -1,                      // thanh gạt so sánh: -1 tắt, 0..1 vị trí
  ai: { installed: false, weights: null, light: null, forImage: null, running: null },
  bokeh: { mode: 'off', cx: 0, cy: 0, size: 22, feather: 35, amount: 50 }, bokehParam: 'amount',
};
let view, thumbR, p3Icc, dialI, dialA, dialS, dialB;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } },
};

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function busy(on, text = 'Đang xử lý…') { state.busy = on; $('#busy').hidden = !on; $('#busy-text').textContent = text; }
const sign = (v) => (v > 0 ? '+' + v : String(v));
function showValue(el, text, unit) { el.innerHTML = dotText(text) + (unit ? `<span class="pct">${unit}</span>` : ''); }

// ---------- lịch sử: hoàn tác / làm lại ----------
const history = { list: [], i: -1, timer: 0 };
const snapshot = () => JSON.stringify({ lookId: state.lookId, intensity: state.intensity, adjust: state.adjust, geo: state.geo, bokeh: state.bokeh });
function commit(now = false) {
  clearTimeout(history.timer);
  const run = () => {
    const s = snapshot();
    if (history.list[history.i] === s) return;
    history.list = history.list.slice(0, history.i + 1); history.list.push(s); history.i++;
    if (history.list.length > 100) { history.list.shift(); history.i--; }
    updateHistoryButtons();
  };
  if (now) run(); else history.timer = setTimeout(run, 300);
}
function restore(i) {
  history.i = i;
  const s = JSON.parse(history.list[i]);
  Object.assign(state, { lookId: s.lookId, intensity: s.intensity, adjust: s.adjust, geo: s.geo, bokeh: s.bokeh || state.bokeh });
  refreshAll(); updateHistoryButtons();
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
    const blob = await (await fetch('looks/' + l.file)).blob();
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    lutCache.set(l.id, ctx.getImageData(0, 0, bmp.width, bmp.height).data);
  }
  return lutCache.get(l.id);
}

async function loadLooks() {
  const meta = await (await fetch('looks/looks.json')).json();
  state.looks = meta.bo_mau; LUT_N = meta.kich_thuoc_lut;
  for (const l of state.looks) {
    const rgba = await lutData(l);
    view.addLut(l.id, rgba, LUT_N); thumbR.addLut(l.id, rgba, LUT_N);
    state.intensity[l.id] = l.cuong_do_mac_dinh ?? 100;
    if (l.vung) {
      view.addLut(l.id + '#vung', await lutData({ id: l.id + '#vung', file: l.vung.lut }), LUT_N);
      view.addCurves(l.id, await curvesData(l));
    }
  }
  p3Icc = new Uint8Array(await (await fetch('assets/p3.icc')).arrayBuffer());
}

function buildCards() {
  const wrap = $('#looks');
  wrap.innerHTML = '';
  for (const l of [{ id: null, ten: 'Gốc' }, ...state.looks]) {
    const b = document.createElement('button');
    b.className = 'look'; b.dataset.id = l.id ?? '';
    b.innerHTML = `<canvas class="look-thumb" width="120" height="160"></canvas><span class="look-name">${l.ten}</span>`;
    b.addEventListener('click', () => { selectLook(l.id); commit(true); centerCard(b, true); });
    wrap.appendChild(b);
  }
  wrap.addEventListener('scroll', tiltCards, { passive: true });
}
function centerCard(el, smooth) {
  const wrap = $('#looks');
  wrap.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - wrap.clientWidth / 2, behavior: smooth ? 'smooth' : 'auto' });
  requestAnimationFrame(tiltCards);
}
function tiltCards() {
  const wrap = $('#looks'), mid = wrap.scrollLeft + wrap.clientWidth / 2;
  for (const el of wrap.children) {
    const d = (el.offsetLeft + el.offsetWidth / 2 - mid) / Math.max(1, wrap.clientWidth);
    const k = Math.max(-1, Math.min(1, d * 1.6));
    el.style.transform = `perspective(600px) rotateY(${-k * 18}deg) scale(${1 - Math.abs(k) * 0.08})`;
  }
}

let thumbTimer = 0;
function renderThumbs(delay = 0) {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => {
    if (!state.thumb) return;
    const t = state.thumb, ori = oriSize(t.width, t.height, state.geo.k);
    thumbR.resize(ori[0], ori[1]);
    const v = { origin: [-ori[0] / 2, -ori[1] / 2], size: ori, ori, theta: 0, k: state.geo.k, flip: state.geo.flip };
    for (const card of $$('.look')) {
      const cv = card.querySelector('canvas'), id = card.dataset.id || null;
      thumbR.render({ lutId: id, intensity: 1, adjust: { ...effectiveAdjust(id, 1), sharpen: 0 }, view: v, outSRGB: true });
      const ctx = cv.getContext('2d');
      const s = Math.max(cv.width / ori[0], cv.height / ori[1]), w = ori[0] * s, h = ori[1] * s;
      ctx.drawImage(thumbR.canvas, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
    }
  }, delay);
}


function selectLook(id) {
  state.lookId = id;
  for (const c of $$('.look')) c.classList.toggle('active', (c.dataset.id || null) === id);
  const l = state.looks.find((x) => x.id === id);
  $('#look-title').textContent = l ? l.ten : 'Gốc';
  $('#look-note').textContent = l ? l.ghi_chu : 'Ảnh gốc, chưa áp bộ màu';
  $('#look-note').classList.remove('expanded');
  $('#intensity').classList.toggle('disabled', !l);
  dialI.set(l ? state.intensity[id] : 0);
  showValue($('#intensity-value'), String(l ? state.intensity[id] : 0), '%');
  layoutSplit(); draw(); ensureRegions();
}

/**
 * Thông số chỉnh thực tế = thanh người dùng + thông số đi kèm bộ màu (nhân cường độ).
 * Ví dụ O1 kèm độ trong/nét/tương phản để giống ảnh mẫu.
 */
function effectiveAdjust(lookId = state.lookId, intensity = lookId ? state.intensity[lookId] / 100 : 0, base = state.adjust) {
  const l = state.looks.find((x) => x.id === lookId);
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
/** {lutId, region} cho bộ màu hiện tại: có mặt nạ thì dùng bản theo vùng, không thì bảng màu thường. */
function lookRender(id = state.lookId) {
  const l = lookOf(id);
  if (l?.vung && state.ai.weights && state.ai.forImage === state.full) {
    return { lutId: id + '#vung', region: { curvesId: id, det1: l.vung.khoi_nho, det2: l.vung.khoi_lon, smooth: l.vung.min, light: !!l.vung.den_flash } };
  }
  return { lutId: id, region: null };
}
// Phần AI chạy ở luồng nền (js/ai/worker.js) để giao diện không bị đứng; lỗi worker thì chạy tại chỗ.
let aiWorker = null, aiJob = 0;
function aiRunWorker(bitmap, light, onSeg) {
  if (!aiWorker) aiWorker = new Worker(new URL('./ai/worker.js', import.meta.url));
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
    aiWorker.postMessage({ id, bitmap, light }, [bitmap]);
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
  if (!l?.vung || !state.preview) return refreshAiNote();
  if (!state.ai.installed) return refreshAiNote();
  if (state.ai.forImage === state.full && state.ai.weights) return refreshAiNote();
  if (state.ai.running) return;
  const img = state.full, wantLight = !!l.vung.den_flash;
  state.ai.running = (async () => {
    refreshAiNote('Đang tách chủ thể…', 1);
    state.ai.light = null; view.setLight(null);
    const onSeg = (w) => {
      if (img !== state.full) return;
      state.ai.weights = w; state.ai.forImage = img;
      view.setMask(w.data, w.w, w.h); draw();   // hiện bản theo vùng trước, ánh sáng tính sau
      if (wantLight) refreshAiNote('Đo độ sâu, dựng ánh sáng flash…', 2);
    };
    try {
      let r;
      try { r = await aiRunWorker(await createImageBitmap(state.preview), wantLight, onSeg); }
      catch (e) { console.warn('AI worker lỗi, chạy tại chỗ:', e); if (img === state.full) r = await aiRunHere(wantLight, onSeg); }
      if (img !== state.full || !r) return;
      if (r.none) {
        state.ai.weights = null; state.ai.forImage = img; view.setMask(null);
        toast('Không thấy người trong ảnh – dùng bản màu thường');
      } else if (r.light) { state.ai.light = r.light; view.setLight(r.light.data, r.light.w, r.light.h); }
    } catch (e) { console.error(e); toast('Tách chủ thể lỗi: ' + e.message, 3500); }
    finally {
      state.ai.running = null; refreshAiNote(); draw();
      if (img !== state.full) ensureRegions();   // đã đổi ảnh trong lúc chạy -> làm cho ảnh mới
    }
  })();
}
function refreshAiNote(msg, step = 1) {
  const l = lookOf(), el = $('#ai-note');
  if (!l?.vung) { el.hidden = true; return; }
  el.hidden = false;
  if (msg) {   // đang chạy: vòng xoay + bước + thanh tiến độ (ước lượng theo thời gian, mỗi bước ~5 giây)
    const steps = l.vung.den_flash ? 2 : 1;
    el.classList.remove('cta'); el.classList.add('busy');
    el.replaceChildren(Object.assign(document.createElement('i'), { className: 'spin' }),
      document.createTextNode(steps > 1 ? `${step}/${steps} · ${msg}` : msg),
      Object.assign(document.createElement('b'), { className: 'bar' }));
    const bar = el.querySelector('.bar'), a = (step - 1) / steps, b = (step - 0.08) / steps;
    bar.style.transform = `scaleX(${a})`;
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = 'transform 5s cubic-bezier(.2,.6,.3,1)'; bar.style.transform = `scaleX(${b})`; }));
    return;
  }
  el.classList.remove('busy');
  if (!state.ai.installed) { el.textContent = `✦ Tải mô-đun AI (${AI.sizeMB}MB) để có đủ ${l.ten}`; el.classList.add('cta'); return; }
  el.classList.remove('cta');
  el.textContent = state.ai.weights && state.ai.forImage === state.full ? `✦ ${l.ten} đầy đủ: đã tách chủ thể${state.ai.light ? ' + đèn flash' : ''}` : `✦ ${l.ten}: chưa có người trong ảnh`;
}
async function installAi() {
  if (state.ai.installed || state.busy) return;
  if (!confirm(`Tải mô-đun AI (tách chủ thể + đo độ sâu, ~${AI.sizeMB}MB)? Chỉ tải 1 lần, sau đó dùng offline.`)) return;
  busy(true, 'Đang tải mô-đun AI… 0%');
  try {
    await AI.install((f) => { $('#busy-text').textContent = `Đang tải mô-đun AI… ${Math.round(f * 100)}%`; });
    state.ai.installed = true; toast('Đã tải xong mô-đun AI');
  } catch (e) { console.error(e); toast('Tải mô-đun AI thất bại: ' + e.message, 4000); }
  finally { busy(false); ensureRegions(); }
}

// ---------- chỉnh cơ bản ----------
function buildAdjust() {
  const wrap = $('#adjust-chips');
  for (const a of ADJUST) {
    const b = document.createElement('button');
    b.className = 'chip'; b.dataset.id = a.id; b.textContent = a.label;
    b.addEventListener('click', () => selectAdjust(a.id));
    wrap.appendChild(b);
  }
}
function selectAdjust(id) {
  state.adjustParam = id;
  const a = ADJUST.find((x) => x.id === id);
  $('#adjust-title').textContent = a.label;
  dialA.configure({ min: a.min, max: a.max, value: state.adjust[id], def: 0 });
  refreshAdjustUI();
}
function refreshAdjustUI() {
  for (const c of $$('#adjust-chips .chip')) {
    c.classList.toggle('active', c.dataset.id === state.adjustParam);
    c.classList.toggle('changed', state.adjust[c.dataset.id] !== 0);
  }
  showValue($('#adjust-value'), sign(state.adjust[state.adjustParam]));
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
}
function refreshCropUI() {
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
/** Vùng xem: cả màn hình phía trên bảng công cụ; header nổi đè lên phần trên (hdr). */
function viewArea() {
  const vw = $('#viewer'), sw = Math.max(1, vw.clientWidth), sh = Math.max(1, vw.clientHeight);
  const hdr = Math.max(0, Math.min(sh * 0.4, $('.topbar').getBoundingClientRect().bottom + 8 - vw.getBoundingClientRect().top));
  vw.style.setProperty('--hdr', hdr + 'px');
  return { sw, sh, hdr, avail: Math.max(1, sh - hdr) };
}
/**
 * Khung ảnh cho vùng W×H (hệ F) ở mức zoom z: 1× nằm gọn dưới header; phóng to thì khung lớn dần,
 * tràn lên dưới các nút header rồi chiếm hết vùng xem (ảnh luôn được ưu tiên chỗ hiển thị).
 */
function frameRect(W, H, z = 1, crop = false) {
  const a = viewArea(), mx = crop ? 26 : 12, my = crop ? 14 : 0;
  const sc = Math.min((a.sw - 2 * mx) / W, (a.avail - 2 * my) / H) * z;
  const fw = Math.min(a.sw, W * sc), fh = Math.min(a.sh, H * sc);
  const left = (a.sw - fw) / 2, top = fh <= a.avail ? a.hdr + (a.avail - fh) / 2 : a.sh - fh;
  return { ...a, fw, fh, sc, left, top, w: fw / sc, h: fh / sc };
}
function zoomBox(z = state.zoom.z) { const c = state.geo.crop; return frameRect(c.w, c.h, z); }

function currentView(mode = state.tab === 'tab-crop' ? 'crop' : 'edit') {
  const ori = geoOri(), th = rad(state.geo.theta);
  let origin, size;
  if (mode === 'crop') { const h = rotatedHalf(ori, th); origin = [-h[0], -h[1]]; size = [2 * h[0], 2 * h[1]]; }
  else {
    const c = state.geo.crop;
    let w = c.w, h = c.h;
    if (mode === 'edit' && state.zoom.z > 1) ({ w, h } = zoomBox());
    const cx = c.cx + (mode === 'edit' ? state.zoom.px : 0), cy = c.cy + (mode === 'edit' ? state.zoom.py : 0);
    origin = [cx - w / 2, cy - h / 2]; size = [w, h];
  }
  return { origin, size, ori, theta: th, k: state.geo.k, flip: state.geo.flip };
}

// ---------- zoom ----------
function clampZoom() {
  const z = state.zoom, c = state.geo.crop;
  z.z = Math.min(8, Math.max(1, z.z));
  const zb = z.z > 1 && state.preview ? zoomBox() : { w: c.w, h: c.h };
  const mx = Math.max(0, (c.w - zb.w) / 2), my = Math.max(0, (c.h - zb.h) / 2);
  z.px = Math.min(mx, Math.max(-mx, z.px)); z.py = Math.min(my, Math.max(-my, z.py));
  const b = $('#btn-zoom');
  b.hidden = z.z <= 1.01; b.textContent = (Math.round(z.z * 10) / 10) + '× · đặt lại';
}
function resetZoom() { state.zoom = { z: 1, px: 0, py: 0 }; clampZoom(); fitCanvas(); }
/** Zoom tới z, giữ nguyên điểm ảnh nằm dưới điểm màn hình (sx, sy). */
function zoomAt(z, sx, sy) {
  const r = $('#frame').getBoundingClientRect(), before = currentView('edit');
  const fx = before.origin[0] + (sx - r.left) / r.width * before.size[0], fy = before.origin[1] + (sy - r.top) / r.height * before.size[1];
  const c = state.geo.crop;
  state.zoom.z = Math.min(8, Math.max(1, z));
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
    let next = make(1);
    if (!inside(next, ori, th)) { // đi được bao nhiêu thì đi
      let lo = 0, hi = 1;
      for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (inside(make(m), ori, th)) lo = m; else hi = m; }
      next = make(lo);
      if (!inside(next, ori, th)) return;
    }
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
function fitCanvas() {
  if (!state.preview) return;
  const frame = $('#frame'), crop = state.tab === 'tab-crop';
  const v = currentView(crop ? 'crop' : 'export');
  // tab Cắt: chừa lề để kéo được các góc/cạnh sát mép ảnh
  const b = frameRect(v.size[0], v.size[1], crop ? 1 : state.zoom.z, crop);
  const cw = Math.max(1, Math.floor(b.fw)), ch = Math.max(1, Math.floor(b.fh));
  frame.style.width = cw + 'px'; frame.style.height = ch + 'px';
  frame.style.left = Math.round(b.left) + 'px'; frame.style.top = Math.round(b.top) + 'px';
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  view.resize(Math.max(1, Math.min(4096, Math.round(cw * dpr))), Math.max(1, Math.min(4096, Math.round(ch * dpr))));
  layoutSplit();
  layoutCropBox();
}

function bgColor() {
  const dark = (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  return dark ? [0.05, 0.05, 0.055] : [0.945, 0.945, 0.937];
}

let raf = 0;
function draw() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    if (!state.preview || !state.geo.crop) return;
    const orig = state.showOriginal;
    const on = !orig && state.lookId;
    const lr = on ? lookRender() : { lutId: null, region: null };
    view.render({
      lutId: lr.lutId, region: lr.region, intensity: on ? state.intensity[state.lookId] / 100 : 0,
      adjust: orig ? DEFAULT_ADJUST : (state.split >= 0 ? effectiveAdjust() : effectiveAdjust(on ? state.lookId : null)), view: currentView(), bg: bgColor(),
      split: state.split >= 0 && state.tab !== 'tab-crop' && !orig ? state.split : -1,
      focus: orig || state.tab === 'tab-crop' ? null : focusParams(), flashArea: flashArea(),
    });
  });
}

function refreshAll() {
  selectLook(state.lookId);
  const card = $$('.look').find((c) => (c.dataset.id || null) === state.lookId);
  if (card) centerCard(card, false);
  selectAdjust(state.adjustParam);
  clampZoom(); refreshCropUI(); refreshBokehUI(); fitCanvas(); draw(); renderThumbs();
}

// ---------- mở ảnh ----------
async function openFile(file) {
  if (!file) return;
  busy(true, 'Đang mở ảnh…');
  try {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const srcSRGB = detectColorSpace(head) !== 'p3';
    const { full, preview } = await decode(file, PREVIEW_MAX);
    if (Math.max(full.width, full.height) > view.maxTex) toast(`Ảnh rất lớn – sẽ xuất ở tối đa ${view.maxTex}px`);
    state.full?.close?.();
    Object.assign(state, { file, full, preview, srcSRGB, thumb: await shrink(preview, THUMB_MAX) });
    state.adjust = { ...DEFAULT_ADJUST };
    state.lookId = null;
    state.geo = { k: 0, flip: false, theta: 0, crop: null, ratio: 'free', auto: true };
    resetCrop();
    const viewSrc = Math.max(full.width, full.height) > view.maxTex ? await shrink(full, view.maxTex) : full;
    view.setImage(viewSrc, srcSRGB, { mipmap: true }); thumbR.setImage(state.thumb, srcSRGB);
    resetZoom();
    state.bokeh = { ...state.bokeh, mode: 'off', cx: 0, cy: 0 };
    state.ai.weights = null; state.ai.forImage = null; state.ai.light = null; view.setMask(null); view.setLight(null);
    document.body.classList.add('has-image');
    $('#btn-save').disabled = false;
    history.list = []; history.i = -1;
    refreshAll(); commit(true);
    showHint('view', 'Giữ tay để xem gốc · chụm 2 ngón để zoom');
  } catch (e) {
    console.error(e);
    toast('Không mở được ảnh này. Hãy dùng JPG/PNG/WebP.', 3500);
  } finally { busy(false); }
}

// ---------- lưu ảnh ----------
async function save() {
  if (!state.full || state.busy) return;
  busy(true, 'Đang lưu ảnh…');
  try {
    const v = currentView('export');
    let w = Math.round(v.size[0]), h = Math.round(v.size[1]);
    const max = view.maxTex, s = Math.min(1, max / Math.max(w, h));
    w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
    const off = new OffscreenCanvas(w, h);
    const r = new Renderer(off, { preserve: true });
    if (state.lookId) r.addLut(state.lookId, await lutData(state.looks.find((l) => l.id === state.lookId)), LUT_N);
    const lr = state.lookId ? lookRender() : { lutId: null, region: null };
    if (lr.region) {
      const l = lookOf();
      r.addLut(lr.lutId, await lutData({ id: lr.lutId, file: l.vung.lut }), LUT_N);
      r.addCurves(state.lookId, await curvesData(l));
      r.setMask(state.ai.weights.data, state.ai.weights.w, state.ai.weights.h);
      if (state.ai.light) r.setLight(state.ai.light.data, state.ai.light.w, state.ai.light.h);
    }
    r.setImage(state.full, state.srcSRGB);
    r.render({ lutId: lr.lutId, region: lr.region, intensity: state.lookId ? state.intensity[state.lookId] / 100 : 0, adjust: effectiveAdjust(), view: v, outSRGB: false, focus: focusParams(), flashArea: flashArea() });
    const blob = await off.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    const bytes = injectIcc(await blob.arrayBuffer(), p3Icc); // giá trị là P3 -> gắn hồ sơ Display P3
    r.gl.getExtension('WEBGL_lose_context')?.loseContext();
    const f = new File([bytes], fileName(state.lookId), { type: 'image/jpeg' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('Đã lưu vào Download');
  } catch (e) {
    console.error(e); toast('Lưu ảnh thất bại: ' + e.message, 4000);
  } finally { busy(false); }
}

// ---------- gợi ý thao tác: hiện 2,5 giây, mỗi loại tối đa 2 lần rồi thôi ----------
let hintTimer = 0;
function showHint(key, text) {
  let n = 0;
  try { n = +localStorage.getItem('stl-hint-' + key) || 0; } catch { /* bỏ qua */ }
  if (n >= 2) return;
  try { localStorage.setItem('stl-hint-' + key, String(n + 1)); } catch { /* bỏ qua */ }
  const el = $('#hint'); el.textContent = text; el.classList.add('show');
  clearTimeout(hintTimer); hintTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

// ---------- tab ----------
/** Bảng công cụ đổi chiều cao từ từ (ảnh phía trên co giãn theo, vẽ lại mỗi khung hình qua ResizeObserver). */
function animatePanel(pb, h0) {
  pb.style.transition = 'none'; pb.style.height = '';
  const h1 = pb.getBoundingClientRect().height;
  if (Math.abs(h1 - h0) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  pb.style.height = h0 + 'px'; pb.style.overflow = 'hidden';
  void pb.offsetHeight;
  pb.style.transition = 'height 0.32s cubic-bezier(0.2, 0.8, 0.2, 1)'; pb.style.height = h1 + 'px';
  const done = (e) => {
    if (e && e.target !== pb) return;
    pb.removeEventListener('transitionend', done); clearTimeout(tm);
    pb.style.transition = ''; pb.style.height = ''; pb.style.overflow = '';
  };
  const tm = setTimeout(done, 450);
  pb.addEventListener('transitionend', done);
}


function initTabs() {
  for (const t of $$('.tab-btn')) {
    t.addEventListener('click', () => {
      if (t.dataset.tab === state.tab) return;
      if (state.tab === 'tab-crop' && t.dataset.tab !== 'tab-crop' && state.full) resetZoom();
      const pb = $('.panel-body'), h0 = pb.getBoundingClientRect().height;
      state.tab = t.dataset.tab;
      for (const b of $$('.tab-btn')) b.setAttribute('aria-selected', String(b === t));
      for (const p of $$('.tab-panel')) p.hidden = p.id !== state.tab;
      document.body.classList.toggle('cropping', state.tab === 'tab-crop');
      animatePanel(pb, h0);
      if (state.tab === 'tab-crop') showHint('crop', 'Kéo khung, các góc hoặc cạnh để cắt');
      else if (state.tab === 'tab-bokeh') showHint('bokeh', 'Chạm / kéo để chọn chỗ nét');
      layoutSplit(); layoutFocus(state.tab === 'tab-bokeh');
      requestAnimationFrame(() => {
        [dialI, dialA, dialS, dialB].forEach((d) => d.draw()); tiltCards();
        fitCanvas(); draw();
      });
    });
  }
}

// ---------- cử chỉ trên ảnh: giữ để xem gốc, chụm để zoom, kéo để di chuyển, chạm đúp ----------
function initGestures() {
  const v = $('#viewer'), frame = $('#frame');
  const pts = new Map();
  let pinch = null, pan = null, holdTimer = 0, lastTap = { t: 0, x: 0, y: 0 }, moved = false, focusDrag = false;
  const stopOriginal = () => { clearTimeout(holdTimer); if (state.showOriginal) { state.showOriginal = false; v.classList.remove('comparing'); draw(); } };

  v.addEventListener('pointerdown', (e) => {
    if (!state.preview || state.tab === 'tab-crop' || e.target.closest('button, .split-knob')) return;
    e.preventDefault(); v.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      stopOriginal();
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: state.zoom.z, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; pan = null;
      return;
    }
    moved = false;
    if (state.tab === 'tab-bokeh' && state.bokeh.mode !== 'off') { setFocusAt(e.clientX, e.clientY); pan = null; focusDrag = true; return; }
    pan = { x: e.clientX, y: e.clientY, px: state.zoom.px, py: state.zoom.py };
    if (state.split < 0) holdTimer = setTimeout(() => { state.showOriginal = true; v.classList.add('comparing'); draw(); }, 180);
  });

  v.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      zoomAt(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d), pinch.x, pinch.y);
      return;
    }
    if (focusDrag && pts.size === 1) { setFocusAt(e.clientX, e.clientY); return; }
    if (!pan) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (Math.hypot(dx, dy) > 6) { moved = true; stopOriginal(); }
    if (moved && state.zoom.z > 1) {
      const r = frame.getBoundingClientRect(), vw = currentView('edit');
      state.zoom.px = pan.px - dx * vw.size[0] / r.width; state.zoom.py = pan.py - dy * vw.size[1] / r.height;
      clampZoom(); draw();
    }
  });

  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0 && focusDrag) { focusDrag = false; commit(true); layoutFocus(false); return; }
    if (pts.size === 0) {
      stopOriginal();
      if (pan && !moved) { // chạm đúp: 1× ↔ 2.5×
        const now = performance.now();
        if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          if (state.zoom.z > 1.01) { resetZoom(); draw(); } else zoomAt(2.5, e.clientX, e.clientY);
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
    zoomAt(state.zoom.z * Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY);
  }, { passive: false });
  v.addEventListener('contextmenu', (e) => e.preventDefault());
  $('#btn-zoom').addEventListener('click', () => { resetZoom(); draw(); });
}

// Flash chiếu vào giữa khung cắt (hoặc chỗ nét đã chọn ở tab Phông)
function flashArea() {
  const c = state.geo.crop; if (!c) return null;
  const b = state.bokeh, useFocus = b && b.mode !== 'off' && (b.cx || b.cy);
  return { cx: useFocus ? b.cx : c.cx, cy: useFocus ? b.cy : c.cy, w: c.w, h: c.h };
}

// ---------- phông (xoá phông) ----------
const BOKEH_P = { amount: ['Độ mờ', 0, 100], size: ['Vùng nét', 2, 100], feather: ['Chuyển', 5, 100] };
function focusParams() {
  const b = state.bokeh;
  if (!state.full || b.mode === 'off' || b.amount <= 0) return null;
  const ori = geoOri(), m = Math.min(ori[0], ori[1]);
  return { mode: b.mode, cx: b.cx, cy: b.cy, r: b.size / 100 * m * (b.mode === 'band' ? 0.5 : 0.6), feather: b.feather / 100 * m * 0.6,
    amount: b.amount, depth: b.depth ?? 0.5, range: 0.05 + b.feather / 100 * 0.4 };
}
function setFocusAt(x, y) {
  const r = $('#frame').getBoundingClientRect(), v = currentView('edit');
  state.bokeh.cx = v.origin[0] + (x - r.left) / r.width * v.size[0];
  state.bokeh.cy = v.origin[1] + (y - r.top) / r.height * v.size[1];
  layoutFocus(true); draw();
}
let focusHide = 0;
function layoutFocus(show) {
  const ui = $('#focus-ui'), f = focusParams();
  ui.hidden = !f || state.tab !== 'tab-bokeh' || f.mode === 'depth';
  if (ui.hidden) return;
  const v = currentView('edit'), fr = $('#frame'), sx = fr.clientWidth / v.size[0], sy = fr.clientHeight / v.size[1];
  const px = (f.cx - v.origin[0]) * sx, py = (f.cy - v.origin[1]) * sy;
  ui.className = 'focus-ui ' + f.mode + (show ? ' show' : '');
  const place = (el, rad) => {
    if (f.mode === 'radial') Object.assign(el.style, { left: px - rad * sx + 'px', top: py - rad * sy + 'px', width: 2 * rad * sx + 'px', height: 2 * rad * sy + 'px' });
    else Object.assign(el.style, { top: py - rad * sy + 'px', height: 2 * rad * sy + 'px' });
  };
  place($('.focus-core', ui), f.r); place($('.focus-edge', ui), f.r + f.feather);
  clearTimeout(focusHide);
  if (show) focusHide = setTimeout(() => ui.classList.remove('show'), 1400);
}
function refreshBokehUI() {
  const b = state.bokeh;
  for (const c of $$('#bokeh-modes .chip')) c.classList.toggle('active', c.dataset.mode === b.mode);
  for (const c of $$('#bokeh-params .chip')) c.classList.toggle('active', c.dataset.p === state.bokehParam);
  const [label, min, max] = BOKEH_P[state.bokehParam];
  $('#bokeh-title').textContent = label;
  dialB.configure({ min, max, value: b[state.bokehParam], def: { amount: 50, size: 22, feather: 35 }[state.bokehParam] });
  showValue($('#bokeh-value'), String(b[state.bokehParam]));
  const off = b.mode === 'off';
  $('#bokeh-dial-wrap').classList.toggle('disabled', off);
  for (const c of $$('#bokeh-params .chip')) c.disabled = off;
  $('#bokeh-note').textContent = off ? 'Chọn kiểu xoá phông' : b.mode === 'depth' ? 'AI đoán độ sâu · chạm vào chủ thể để lấy nét' : 'Chạm hoặc kéo trên ảnh để chọn chỗ nét';
}
function initBokeh() {
  for (const c of $$('#bokeh-modes .chip')) c.addEventListener('click', () => {
    if (c.dataset.mode === 'depth' && !depthReady()) { askDepthModule(); return; }
    state.bokeh.mode = c.dataset.mode;
    refreshBokehUI(); layoutFocus(true); draw(); commit(true);
  });
  for (const c of $$('#bokeh-params .chip')) c.addEventListener('click', () => { state.bokehParam = c.dataset.p; refreshBokehUI(); });
}
// mô-đun AI (bước C) – chưa có
function depthReady() { return false; }
function askDepthModule() { toast('Xoá phông tự động (AI) sẽ có ở bản sau'); }

// ---------- thanh gạt so sánh ----------
function layoutSplit() {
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

async function main() {
  initTheme();
  try {
    view = new Renderer($('#view'), { displayP3: true });
    thumbR = new Renderer(new OffscreenCanvas(THUMB_MAX, THUMB_MAX), { preserve: true });
  } catch {
    $('#empty-title').textContent = 'Thiết bị không hỗ trợ WebGL2';
    return;
  }
  dialI = new Dial($('#dial-intensity'), {
    min: 0, max: 100, value: 100, def: 100,
    onInput: (v) => { if (!state.lookId) return; state.intensity[state.lookId] = v; showValue($('#intensity-value'), String(v), '%'); draw(); },
  });
  dialI.onEnd = () => commit();
  dialA = new Dial($('#dial-adjust'), {
    min: -100, max: 100, value: 0, def: 0,
    onInput: (v) => { state.adjust[state.adjustParam] = v; refreshAdjustUI(); draw(); renderThumbs(150); },
  });
  dialA.onEnd = () => commit();
  dialS = new Dial($('#dial-straighten'), { min: -90, max: 90, value: 0, def: 0, ppu: 7, onInput: onStraighten });
  dialS.onEnd = () => commit();

  dialB = new Dial($('#dial-bokeh'), {
    min: 0, max: 100, value: 50, def: 50,
    onInput: (v) => { state.bokeh[state.bokehParam] = v; showValue($('#bokeh-value'), String(v)); layoutFocus(true); draw(); },
  });
  dialB.onEnd = () => commit();
  initTabs(); initGestures(); initSplit(); initCropDrag(); buildAdjust(); buildRatios(); initBokeh(); refreshBokehUI();
  const input = $('#file');
  for (const b of $$('[data-open]')) b.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { openFile(input.files[0]); input.value = ''; });
  $('#btn-save').addEventListener('click', save);
  $('#btn-undo').addEventListener('click', () => history.i > 0 && restore(history.i - 1));
  $('#btn-redo').addEventListener('click', () => history.i < history.list.length - 1 && restore(history.i + 1));
  $('#look-note').addEventListener('click', (e) => e.currentTarget.classList.toggle('expanded'));
  new ResizeObserver(() => { fitCanvas(); draw(); }).observe($('#viewer'));

  state.ai.installed = await AI.isInstalled();
  $('#ai-note').addEventListener('click', installAi);
  await loadLooks();
  buildCards();
  state.lookId = null;
  selectLook(state.lookId); selectAdjust('exposure'); refreshCropUI();
  requestAnimationFrame(() => { const c = $('.look.active'); if (c) centerCard(c, false); });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

main();
