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
import * as Pose from './pose.js';
import * as Sil from './silhouette.js';
import * as Cam from './camera.js';

const F_LONG = 0.75;                   // tiêu cự ống 1x theo cạnh dài khung hình (≈ 26mm)
const RATIOS = [[3, 4], [9, 16], [1, 1]];
const KEY = 'stl-cam';
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (v) => Math.round(v * 10) / 10;

const ICON = {
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  grid: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/></svg>',
  torch: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M13 2 5 13.5h6L10 22l8-11.5h-6L13 2Z"/></svg>',
  ai: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="5" r="2.2"/><path d="M12 8v6l-3.2 6M12 14l3.2 6M7 10.5l5-1.8 5 1.8"/></svg>',
  flipCam: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>',
  add: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="5" r="2.2"/><path d="M11 8v6l-3 6M11 14l3 6M7 10.5l4-1.5 4 1.5"/><path d="M19 3v4M17 5h4"/></svg>',
  guide: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M5 6h14M5 12h14M5 18h9"/></svg>',
};

export function createCamera(deps) {
  let root = null, video, frame, ov, live, hint, strip, sheet, thumb, levelEl, meter;
  let stream = null, track = null, facing = 'environment', ratioI = 0, grid = true, torch = false, aiOn = false;
  let poseId = null, flip = false, shots = [], zoom = 1, zoomCaps = null;
  let sens = { pitch: null, roll: null, ok: false }, sensSign = 1, raf = 0, aiBusy = false, aiTimer = 0, lastLive = null, guideTab = 'mau';
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); ratioI = s.ratioI || 0; grid = s.grid ?? true; poseId = s.poseId || null; } catch { /* bỏ qua */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ratioI, grid, poseId })); } catch { /* bỏ qua */ } };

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
        <div class="cam-top-r">
          <button class="cam-ic cam-txt" data-a="ratio" aria-label="Tỉ lệ khung"></button>
          <button class="cam-ic" data-a="grid" aria-label="Lưới" aria-pressed="false">${ICON.grid}</button>
          <button class="cam-ic" data-a="torch" aria-label="Đèn" aria-pressed="false" hidden>${ICON.torch}</button>
          <button class="cam-ic" data-a="ai" aria-label="AI so dáng trực tiếp" aria-pressed="false" title="AI so dáng trực tiếp">${ICON.ai}</button>
        </div>
      </div>
      <div class="cam-frame">
        <video playsinline muted autoplay></video>
        <i class="cam-grid g1"></i><i class="cam-grid g2"></i><i class="cam-grid g3"></i><i class="cam-grid g4"></i>
        <svg class="cam-ov" aria-hidden="true"></svg>
        <svg class="cam-live" aria-hidden="true"></svg>
        <div class="cam-level" aria-hidden="true"><i></i><b></b></div>
        <div class="cam-meter" aria-hidden="true"><span class="cm-t"></span><span class="cm-c"></span></div>
        <div class="cam-hint" aria-live="polite" hidden></div>
        <div class="cam-zoom"></div>
      </div>
      <div class="cam-bottom">
        <div class="cam-poses-row">
          <div class="cam-strip"></div>
        </div>
        <div class="cam-tools">
          <button class="cam-chip" data-a="flip" aria-pressed="false">⇋ Lật dáng</button>
          <button class="cam-chip" data-a="guide">${ICON.guide}<span>Cách tạo dáng</span></button>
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
    strip = root.querySelector('.cam-strip'); sheet = root.querySelector('.cam-sheet'); thumb = root.querySelector('.cam-thumb');
    levelEl = root.querySelector('.cam-level'); meter = root.querySelector('.cam-meter');
    root.addEventListener('click', onClick);
    root.querySelector('.cam-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; e.target.value = '';
      if (!f) return;
      const t = await deps.createPose(f);
      if (t) { poseId = t.id; flip = false; save(); renderStrip(); refresh(); }
    });
    addEventListener('resize', layout);
  }

  function onClick(e) {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') close();
    else if (a === 'ratio') { ratioI = (ratioI + 1) % RATIOS.length; save(); layout(); }
    else if (a === 'grid') { grid = !grid; save(); syncBtns(); }
    else if (a === 'torch') setTorch(!torch);
    else if (a === 'ai') toggleAi();
    else if (a === 'flip') { flip = !flip; syncBtns(); refresh(); }
    else if (a === 'guide') openSheet();
    else if (a === 'shot') shoot();
    else if (a === 'switch') { facing = facing === 'environment' ? 'user' : 'environment'; start(); }
    else if (a === 'thumb') finish();
    else if (a === 'pose') { poseId = b.dataset.id || null; flip = false; save(); renderStrip(); refresh(); }
    else if (a === 'add') root.querySelector('.cam-file').click();
    else if (a === 'zoom') setZoom(+b.dataset.z);
    else if (a === 'sheet-close') sheet.hidden = true;
    else if (a === 'tab') { guideTab = b.dataset.t; openSheet(); }
  }

  function syncBtns() {
    const [w, h] = RATIOS[ratioI];
    root.querySelector('[data-a="ratio"]').textContent = `${w}:${h}`;
    root.querySelector('[data-a="grid"]').setAttribute('aria-pressed', String(grid));
    root.querySelector('[data-a="torch"]').setAttribute('aria-pressed', String(torch));
    root.querySelector('[data-a="ai"]').setAttribute('aria-pressed', String(aiOn));
    root.querySelector('[data-a="flip"]').setAttribute('aria-pressed', String(flip));
    root.querySelector('[data-a="flip"]').hidden = !cur();
    root.querySelector('[data-a="guide"]').hidden = !cur();
    frame.classList.toggle('no-grid', !grid);
    video.classList.toggle('mirror', facing === 'user');
    const n = shots.length;
    thumb.classList.toggle('has', n > 0);
    thumb.querySelector('span').textContent = n > 1 ? String(n) : '';
  }

  // ---------- khung: tỉ lệ đã chọn, đặt giữa khoảng trống giữa thanh trên và cụm nút dưới ----------
  function layout() {
    if (!root) return;
    const [rw, rh] = RATIOS[ratioI], r = rw / rh;
    const top = root.querySelector('.cam-top').getBoundingClientRect().bottom;
    const bot = root.querySelector('.cam-bottom').getBoundingClientRect().top;
    const W = innerWidth, availH = Math.max(100, bot - top);
    let w = W, h = W / r;
    if (h > availH) { h = availH; w = h * r; }
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    frame.style.left = (W - w) / 2 + 'px'; frame.style.top = (top + (availH - h) / 2) + 'px';
    syncBtns(); refresh();
  }

  // ---------- camera ----------
  async function start() {
    stopStream();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 4032 }, height: { ideal: 3024 }, aspectRatio: { ideal: 4 / 3 } },
      });
    } catch (e) {
      deps.toast(e?.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera – bật quyền camera cho trang này' : 'Không mở được camera: ' + (e?.message || e), 4000);
      close(); return;
    }
    track = stream.getVideoTracks()[0];
    video.srcObject = stream;
    await video.play().catch(() => {});
    let caps = {};
    try { caps = track.getCapabilities?.() || {}; } catch { caps = {}; }
    root.querySelector('[data-a="torch"]').hidden = !caps.torch;
    zoomCaps = caps.zoom || null; zoom = track.getSettings?.().zoom || 1;
    renderZoom(); torch = false; syncBtns(); layout();
  }
  function stopStream() {
    if (stream) for (const t of stream.getTracks()) t.stop();
    stream = null; track = null;
  }
  async function setTorch(on) {
    try { await track.applyConstraints({ advanced: [{ torch: on }] }); torch = on; } catch { deps.toast('Máy không hỗ trợ bật đèn từ trình duyệt', 2500); }
    syncBtns();
  }
  function renderZoom() {
    const z = root.querySelector('.cam-zoom');
    if (!zoomCaps || !(zoomCaps.max > 1.4)) { z.innerHTML = ''; return; }
    const opts = [zoomCaps.min < 0.9 ? zoomCaps.min : null, 1, 2, zoomCaps.max >= 3 ? 3 : null].filter((v) => v != null && v >= zoomCaps.min && v <= zoomCaps.max);
    z.innerHTML = opts.map((v) => `<button data-a="zoom" data-z="${v}" class="${Math.abs(v - zoom) < 0.05 ? 'on' : ''}">${r1(v)}x</button>`).join('');
  }
  async function setZoom(v) {
    try { await track.applyConstraints({ advanced: [{ zoom: v }] }); zoom = v; } catch { /* bỏ qua */ }
    renderZoom(); refresh();
  }

  // ---------- cảm biến: độ chúc / ngửa + nghiêng ngang ----------
  function onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    const ang = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
    // quy về trục màn hình đang dùng (dọc / ngang)
    let gx = g.x * Math.cos(ang) + g.y * Math.sin(ang), gy = -g.x * Math.sin(ang) + g.y * Math.cos(ang), gz = g.z;
    if (!sens.ok && Math.abs(gy) > 3) sensSign = gy > 0 ? 1 : -1;   // Android: +9.8 khi cầm dọc; iOS ngược dấu
    gx *= sensSign; gy *= sensSign; gz *= sensSign;
    const pitch = Math.atan2(gz, Math.hypot(gx, gy)) * 180 / Math.PI;   // + = mặt màn hình ngửa lên → camera chúc xuống
    const roll = Math.atan2(gx, gy) * 180 / Math.PI;
    const k = sens.ok ? 0.15 : 1;
    sens.pitch = sens.pitch == null ? pitch : sens.pitch + (pitch - sens.pitch) * k;
    sens.roll = sens.roll == null ? roll : sens.roll + (roll - sens.roll) * k;
    sens.ok = true;
  }
  async function sensors(on) {
    if (on) {
      try { if (typeof DeviceMotionEvent?.requestPermission === 'function') await DeviceMotionEvent.requestPermission(); } catch { /* bỏ qua */ }
      addEventListener('devicemotion', onMotion);
    } else removeEventListener('devicemotion', onMotion);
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
    const msgs = [];
    if (sens.ok) {
      const roll = sens.roll, pitch = sens.pitch;
      const lvl = Math.abs(roll) < 1;
      levelEl.style.display = '';
      levelEl.style.transform = `translate(-50%, -50%) rotate(${-roll}deg)`;
      levelEl.classList.toggle('ok', lvl);
      levelEl.querySelector('b').textContent = lvl ? '' : `${Math.round(Math.abs(roll))}°`;
      // chân trời thật: theo độ chúc hiện tại và tiêu cự (đổi theo zoom)
      const long = Math.max(W, H), f = F_LONG * long * zoom;
      const yh = H / 2 - f * Math.tan(pitch * Math.PI / 180);
      const hz = live.querySelector('.cam-hz') || (() => { const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); l.setAttribute('class', 'cam-hz'); live.prepend(l); return l; })();
      const dx = W, dy = Math.tan(-roll * Math.PI / 180) * W;
      hz.setAttribute('x1', 0); hz.setAttribute('x2', W); hz.setAttribute('y1', yh - dy / 2); hz.setAttribute('y2', yh + dy / 2);
      hz.style.display = yh > -40 && yh < H + 40 ? '' : 'none';
      void dx;
      // độ chúc so với dáng mẫu
      const tp = e?.cam?.pitch;
      meter.hidden = tp == null;
      if (tp != null) {
        const d = tp - pitch;   // + = cần chúc xuống thêm
        const clamp = (v) => Math.max(-30, Math.min(30, v));
        meter.querySelector('.cm-t').style.top = `${50 + clamp(tp) * 1.4}%`;
        meter.querySelector('.cm-c').style.top = `${50 + clamp(pitch) * 1.4}%`;
        meter.classList.toggle('ok', Math.abs(d) < 3);
        if (Math.abs(d) >= 3) msgs.push(d > 0 ? `Chúc máy xuống ${Math.round(d)}°` : `Ngửa máy lên ${Math.round(-d)}°`);
      }
      if (!lvl && Math.abs(roll) < 30) msgs.unshift(`Xoay máy cho ngang (lệch ${Math.round(Math.abs(roll))}°)`);
    } else { levelEl.style.display = 'none'; meter.hidden = true; }
    if (lastLive?.msgs?.length) msgs.push(...lastLive.msgs);
    const txt = msgs.slice(0, 2).join(' · ') || (lastLive?.score != null ? `Khớp dáng ${lastLive.score}% – bấm chụp!` : e && sens.ok ? 'Đúng góc máy ✓' : '');
    if (hint.textContent !== txt) { hint.textContent = txt; hint.hidden = !txt; }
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
      const W = frame.clientWidth, H = frame.clientHeight, src = cropRect(video.videoWidth, video.videoHeight);
      const s = 384 / Math.max(src.w, src.h), cw = Math.max(8, Math.round(src.w * s)), ch = Math.max(8, Math.round(src.h * s));
      const cv = new OffscreenCanvas(cw, ch), cx = cv.getContext('2d');
      if (facing === 'user') { cx.translate(cw, 0); cx.scale(-1, 1); }
      cx.drawImage(video, src.x, src.y, src.w, src.h, 0, 0, cw, ch);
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

  // ---------- chụp ----------
  /** Vùng video (px) đúng phần đang thấy trong khung (video phủ kín khung, cắt giữa). */
  function cropRect(vw, vh) {
    const R = frame.clientWidth / frame.clientHeight;
    if (vw / vh > R) { const w = vh * R; return { x: (vw - w) / 2, y: 0, w, h: vh }; }
    const h = vw / R; return { x: 0, y: (vh - h) / 2, w: vw, h };
  }
  async function shoot() {
    if (!track) return;
    root.classList.add('flash'); setTimeout(() => root.classList.remove('flash'), 180);
    try {
      let src = video, sw = video.videoWidth, sh = video.videoHeight;
      // ảnh tĩnh độ phân giải cao nếu máy hỗ trợ
      if (typeof ImageCapture === 'function' && facing === 'environment') {
        try {
          const blob = await new ImageCapture(track).takePhoto(torch ? { fillLightMode: 'flash' } : {});
          const bmp = await createImageBitmap(blob);
          if (Math.abs(bmp.width / bmp.height - sw / sh) < 0.05 || Math.abs(bmp.height / bmp.width - sw / sh) < 0.05) { src = bmp; sw = bmp.width; sh = bmp.height; }
        } catch { /* dùng khung hình video */ }
      }
      const r = cropRect(sw, sh), cv = document.createElement('canvas');
      cv.width = Math.round(r.w); cv.height = Math.round(r.h);
      const cx = cv.getContext('2d');
      if (facing === 'user') { cx.translate(cv.width, 0); cx.scale(-1, 1); }
      cx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.95));
      const d = new Date(), z = (n) => String(n).padStart(2, '0');
      const name = `STL_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.jpg`;
      shots.push(new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() }));
      thumb.style.backgroundImage = `url(${URL.createObjectURL(blob)})`;
      syncBtns();
    } catch (e) { deps.toast('Chụp lỗi: ' + e.message, 3000); }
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
      if (sens.ok) rows += `<div class="pc-row pc-cam"><b>Máy đang</b><span>${sens.pitch > 2 ? 'chúc ' + Math.round(sens.pitch) + '°' : sens.pitch < -2 ? 'ngửa ' + Math.round(-sens.pitch) + '°' : 'thẳng'} · nghiêng ${Math.round(Math.abs(sens.roll))}°</span></div>`;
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

  // ---------- mở / đóng ----------
  async function open() {
    if (!navigator.mediaDevices?.getUserMedia) { deps.toast('Trình duyệt không cho dùng camera', 3000); return; }
    if (!root) build();
    shots = []; thumb.style.backgroundImage = ''; root.hidden = false; sheet.hidden = true;
    document.body.classList.add('cam-open');
    renderStrip(); syncBtns(); layout();
    sensors(true); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
    await start();
  }
  function close() {
    aiOn = false; clearTimeout(aiTimer); lastLive = null;
    stopStream(); sensors(false); cancelAnimationFrame(raf);
    if (root) root.hidden = true;
    document.body.classList.remove('cam-open');
    if (shots.length) { const f = shots; shots = []; deps.onPhotos(f); }
  }
  function finish() { if (shots.length) close(); }
  return { open, close, get isOpen() { return !!root && !root.hidden; } };
}
