// STL – See The Light · điều khiển giao diện (giai đoạn 0)
import { Renderer } from './gl.js';
import { decode, shrink, detectColorSpace, injectIcc, fileName } from './image-io.js';
import { Dial } from './ui/dial.js';
import { dotText } from './ui/dots.js';

const PREVIEW_MAX = 2560;
const THUMB_MAX = 360;
const JPEG_QUALITY = 0.95;
let LUT_N = 33;

const $ = (s, r = document) => r.querySelector(s);
const state = {
  looks: [],            // từ looks/looks.json
  lookId: null,         // null = ảnh gốc
  intensity: {},        // id -> 0..100
  file: null, srcSRGB: false, full: null, preview: null, thumb: null,
  showOriginal: false, busy: false,
};
let view, thumbR, p3Icc;

// ---------- tiện ích lưu cài đặt nhỏ (có thể không dùng được) ----------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } },
};

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function busy(on, text = 'Đang xử lý…') {
  state.busy = on;
  $('#busy').hidden = !on; $('#busy-text').textContent = text;
}

// ---------- giao diện sáng / tối ----------
function initTheme() {
  const saved = store.get('stl-theme');
  if (saved) document.documentElement.dataset.theme = saved;
  $('#btn-theme').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme
      || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('stl-theme', next);
    dial?.draw();
  });
}

// ---------- tải bộ màu ----------
async function loadLooks() {
  const meta = await (await fetch('looks/looks.json')).json();
  state.looks = meta.bo_mau;
  LUT_N = meta.kich_thuoc_lut;
  for (const l of state.looks) {
    const rgba = await lutData(l);
    view.addLut(l.id, rgba, LUT_N);
    thumbR.addLut(l.id, rgba, LUT_N);
    state.intensity[l.id] = l.cuong_do_mac_dinh ?? 100;
  }
  p3Icc = new Uint8Array(await (await fetch('assets/p3.icc')).arrayBuffer());
}

// ---------- thẻ bộ màu ----------
function buildCards() {
  const wrap = $('#looks');
  wrap.innerHTML = '';
  const items = [{ id: null, ten: 'Gốc', ghi_chu: 'Ảnh gốc, chưa áp bộ màu.' }, ...state.looks];
  for (const l of items) {
    const b = document.createElement('button');
    b.className = 'look';
    b.dataset.id = l.id ?? '';
    b.innerHTML = `<canvas class="look-thumb" width="120" height="160"></canvas><span class="look-name">${l.ten}</span>`;
    b.addEventListener('click', () => { selectLook(l.id); b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); });
    wrap.appendChild(b);
  }
  wrap.addEventListener('scroll', tiltCards, { passive: true });
  requestAnimationFrame(tiltCards);
}

function tiltCards() {
  const wrap = $('#looks'), mid = wrap.scrollLeft + wrap.clientWidth / 2;
  for (const el of wrap.children) {
    const c = el.offsetLeft + el.offsetWidth / 2, d = (c - mid) / wrap.clientWidth;
    const k = Math.max(-1, Math.min(1, d * 1.6));
    el.style.transform = `perspective(600px) rotateY(${-k * 22}deg) scale(${1 - Math.abs(k) * 0.1})`;
  }
}

function renderThumbs() {
  if (!state.thumb) return;
  const cards = [...document.querySelectorAll('.look')];
  for (const card of cards) {
    const cv = card.querySelector('canvas');
    const id = card.dataset.id || null;
    // vẽ thumbnail cắt vừa khung 3:4
    const iw = state.thumb.width, ih = state.thumb.height, tw = cv.width, th = cv.height;
    thumbR.resize(iw, ih);
    thumbR.render({ lutId: id, intensity: 1, outSRGB: true });
    const ctx = cv.getContext('2d');
    const s = Math.max(tw / iw, th / ih), w = iw * s, h = ih * s;
    ctx.drawImage(thumbR.canvas, (tw - w) / 2, (th - h) / 2, w, h);
  }
}

function selectLook(id) {
  state.lookId = id;
  for (const c of document.querySelectorAll('.look')) c.classList.toggle('active', (c.dataset.id || null) === id);
  const l = state.looks.find((x) => x.id === id);
  $('#look-note').textContent = l ? l.ghi_chu : 'Ảnh gốc, chưa áp bộ màu.';
  $('#look-title').textContent = l ? l.ten : 'Gốc';
  $('#intensity').classList.toggle('disabled', !l);
  dial.set(l ? state.intensity[id] : 0);
  showValue(l ? state.intensity[id] : 0);
  draw();
}

function showValue(v) { $('#intensity-value').innerHTML = dotText(String(v).padStart(3, ' ')) + '<span class="pct">%</span>'; }

// ---------- vẽ ảnh ----------
function fitCanvas() {
  if (!state.preview) return;
  const stage = $('#viewer'), cv = $('#view');
  const sw = stage.clientWidth, sh = stage.clientHeight;
  const iw = state.preview.width, ih = state.preview.height;
  const s = Math.min(sw / iw, sh / ih);
  const cw = Math.max(1, Math.floor(iw * s)), ch = Math.max(1, Math.floor(ih * s));
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  view.resize(Math.min(iw, Math.round(cw * dpr)), Math.min(ih, Math.round(ch * dpr)));
}

let raf = 0;
function draw() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    if (!state.preview) return;
    const on = !state.showOriginal && state.lookId;
    view.render({ lutId: on ? state.lookId : null, intensity: on ? state.intensity[state.lookId] / 100 : 0 });
  });
}

// ---------- mở ảnh ----------
async function openFile(file) {
  if (!file) return;
  busy(true, 'Đang mở ảnh…');
  try {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    state.srcSRGB = detectColorSpace(head) !== 'p3';
    state.full?.close?.();
    const { full, preview } = await decode(file, PREVIEW_MAX);
    if (Math.max(full.width, full.height) > view.maxTex) toast(`Ảnh rất lớn – sẽ xuất ở tối đa ${view.maxTex}px`);
    Object.assign(state, { file, full, preview, thumb: await shrink(preview, THUMB_MAX) });
    view.setImage(preview, state.srcSRGB);
    thumbR.setImage(state.thumb, state.srcSRGB);
    document.body.classList.add('has-image');
    fitCanvas(); renderThumbs(); draw();
    $('#img-info').textContent = `${full.width} × ${full.height} · ${state.srcSRGB ? 'sRGB' : 'Display P3'}`;
  } catch (e) {
    console.error(e);
    toast('Không mở được ảnh này. Hãy dùng ảnh JPG/PNG/WebP (HEIC chưa hỗ trợ).', 4000);
  } finally { busy(false); }
}

// ---------- xuất ảnh ----------
async function exportImage() {
  if (!state.full || state.busy) return null;
  busy(true, 'Đang xuất ảnh chất lượng gốc…');
  try {
    let src = state.full;
    const max = view.maxTex;
    if (Math.max(src.width, src.height) > max) src = await shrink(src, max);
    const off = new OffscreenCanvas(src.width, src.height);
    const r = new Renderer(off, { preserve: true });
    for (const l of state.looks) r.addLut(l.id, await lutData(l), LUT_N);
    r.setImage(src, state.srcSRGB);
    r.render({ lutId: state.lookId, intensity: state.lookId ? state.intensity[state.lookId] / 100 : 0, outSRGB: false });
    const blob = await off.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    const bytes = injectIcc(await blob.arrayBuffer(), p3Icc); // giá trị là P3 -> gắn hồ sơ Display P3
    r.gl.getExtension('WEBGL_lose_context')?.loseContext();
    return new File([bytes], fileName(state.lookId), { type: 'image/jpeg' });
  } catch (e) {
    console.error(e); toast('Xuất ảnh thất bại: ' + e.message, 4000); return null;
  } finally { busy(false); }
}

const lutCache = new Map();
/** Đọc ảnh dải LUT (PNG) thành mảng RGBA, giữ nguyên giá trị (không chuyển màu). */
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

async function save() {
  const f = await exportImage(); if (!f) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast(`Đã lưu ${f.name} vào thư mục Download`);
}

async function share() {
  const f = await exportImage(); if (!f) return;
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'STL' }); } catch { /* người dùng huỷ */ }
  } else {
    toast('Thiết bị không hỗ trợ chia sẻ – đã chuyển sang lưu vào máy');
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  }
}

// ---------- tab ----------
function initTabs() {
  for (const t of document.querySelectorAll('.tab-btn')) {
    t.addEventListener('click', () => {
      for (const b of document.querySelectorAll('.tab-btn')) b.setAttribute('aria-selected', String(b === t));
      for (const p of document.querySelectorAll('.tab-panel')) p.hidden = p.id !== t.dataset.tab;
      if (t.dataset.tab === 'tab-looks') requestAnimationFrame(() => { dial.draw(); tiltCards(); });
    });
  }
}

// ---------- so sánh: giữ tay để xem ảnh gốc ----------
function initCompare() {
  const v = $('#viewer');
  const on = (e) => { if (!state.preview) return; e.preventDefault(); state.showOriginal = true; v.classList.add('comparing'); draw(); };
  const off = () => { if (!state.showOriginal) return; state.showOriginal = false; v.classList.remove('comparing'); draw(); };
  v.addEventListener('pointerdown', on);
  v.addEventListener('pointerup', off); v.addEventListener('pointercancel', off); v.addEventListener('pointerleave', off);
  v.addEventListener('contextmenu', (e) => e.preventDefault());
}

let dial;
async function main() {
  initTheme();
  try {
    view = new Renderer($('#view'), { displayP3: true });
    thumbR = new Renderer(new OffscreenCanvas(THUMB_MAX, THUMB_MAX), { preserve: true });
  } catch (e) {
    $('#empty-title').textContent = 'Thiết bị không hỗ trợ WebGL2';
    return;
  }
  dial = new Dial($('#dial'), {
    min: 0, max: 100, value: 100,
    onInput: (v) => { if (!state.lookId) return; state.intensity[state.lookId] = v; showValue(v); draw(); },
  });
  initTabs(); initCompare();
  const input = $('#file');
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { openFile(input.files[0]); input.value = ''; });
  $('#btn-save').addEventListener('click', save);
  $('#btn-share').addEventListener('click', share);
  new ResizeObserver(() => { fitCanvas(); draw(); }).observe($('#viewer'));

  await loadLooks();
  buildCards();
  selectLook(state.looks[0]?.id ?? null);
  requestAnimationFrame(() => {
    const first = document.querySelector('.look.active');
    const wrap = $('#looks');
    if (first) wrap.scrollLeft = first.offsetLeft + first.offsetWidth / 2 - wrap.clientWidth / 2;
    tiltCards();
  });
  $('#p3-status').textContent = view.p3Output ? 'Màn hình: Display P3' : 'Màn hình: sRGB';

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

main();
