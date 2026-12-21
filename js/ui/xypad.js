// Ô chỉnh 2 chiều (chế độ "Nâng cao" của tab Màu): ngang = cường độ bộ màu, dọc = độ sáng.
// Lưới chấm lấy màu từ chính ảnh; chạm vào thì ô phóng to và các chấm quanh ngón tay sáng lên theo.
import { tick, unlock } from './feedback.js';

const COLS = 9, PAD = 0.1;

export class XYPad {
  /** @param {HTMLElement} host @param {{onInput:(x:number,y:number)=>void,onEnd?:()=>void,onReset?:()=>void,def:[number,number]}} o */
  constructor(host, o) {
    Object.assign(this, o);
    this.host = host; this.x = o.def[0]; this.y = o.def[1];
    this.gx = this.x; this.gy = this.y; this.glow = 0; this.touch = false; this.raf = 0;
    this.cols = null; this.bg = null; this.disabled = false; this.lastTick = '';
    this.canvas = document.createElement('canvas'); this.canvas.className = 'xy-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');   // trình đọc màn hình / bàn phím: dùng 2 thanh riêng bên dưới
    host.appendChild(this.canvas);
    // hai điều khiển riêng (ẩn hình, vẫn nhận tiêu điểm): ngang và dọc
    this.axes = [0, 1].map((k) => {
      const r = document.createElement('input');
      r.type = 'range'; r.min = '0'; r.max = '100'; r.step = '1'; r.className = 'sr-only xy-axis';
      r.addEventListener('input', () => {
        if (this.disabled) return;
        const v = +r.value / 100; this.#move(k ? this.x : v, k ? v : this.y); this.#aria();
      });
      r.addEventListener('change', () => this.onEnd?.());
      host.appendChild(r); return r;
    });
    this.ctx = this.canvas.getContext('2d');
    this.#bind();
    new ResizeObserver(() => this.draw()).observe(host);
  }

  /** x, y trong 0..1 (y = 1 là trên cùng) */
  set(x, y) { this.x = x; this.y = y; this.#aria(); if (!this.touch) { this.gx = x; this.gy = y; this.draw(); } }
  setDisabled(d) { this.disabled = d; this.host.classList.toggle('disabled', d); for (const r of this.axes) r.disabled = d; this.draw(); }
  /** Tên + giá trị đọc của 2 thanh: o.names() → [ngang, dọc], o.say(trục, x|y) → chữ đọc giá trị. */
  #aria() {
    const n = this.names?.() || ['Ngang', 'Dọc'];
    [this.x, this.y].forEach((v, k) => {
      const r = this.axes[k]; if (!r) return;
      r.value = String(Math.round(v * 100));
      r.setAttribute('aria-label', n[k]);
      r.setAttribute('aria-valuetext', this.say ? this.say(k, v) : Math.round(v * 100) + ' phần trăm');
    });
  }
  relabel() { this.#aria(); }

  /** Lấy màu từ ảnh (canvas thu nhỏ đã áp bộ màu): nền mờ + màu từng chấm. */
  setSource(src) {
    if (!src || !src.width) return;
    const rows = this.#rows();
    const g = document.createElement('canvas'); g.width = COLS; g.height = rows;
    const c = g.getContext('2d', { willReadFrequently: true });
    c.drawImage(src, 0, 0, COLS, rows);
    this.cols = c.getImageData(0, 0, COLS, rows).data;
    const b = document.createElement('canvas'); b.width = 48; b.height = 32;
    b.getContext('2d').drawImage(src, 0, 0, 48, 32);
    this.bg = b; this.draw();
  }

  #rows() { const w = this.host.offsetWidth || 150, h = this.host.offsetHeight || 150; return Math.max(5, Math.round(COLS * h / w)); }

  #bind() {
    const cv = this.canvas;
    const pos = (e) => { const r = cv.getBoundingClientRect(), px = r.width * PAD, py = r.height * PAD; return [Math.min(1, Math.max(0, (e.clientX - r.left - px) / (r.width - 2 * px))), Math.min(1, Math.max(0, 1 - (e.clientY - r.top - py) / (r.height - 2 * py)))]; };
    let lastTap = 0, id = null;
    cv.addEventListener('pointerdown', (e) => {
      if (this.disabled || id !== null) return;
      unlock(); id = e.pointerId; cv.setPointerCapture(id); e.preventDefault();
      const now = performance.now();
      if (now - lastTap < 300) { lastTap = 0; this.onReset?.(); return; }
      lastTap = now;
      const r0 = cv.getBoundingClientRect();
      this.host.style.transformOrigin = `${((e.clientX - r0.left) / r0.width * 100).toFixed(1)}% ${((e.clientY - r0.top) / r0.height * 100).toFixed(1)}%`;
      this.touch = true; this.host.classList.add('active');
      const [x, y] = pos(e); this.#move(x, y); this.#loop();
    });
    cv.addEventListener('pointermove', (e) => { if (e.pointerId !== id || !this.touch) return; const [x, y] = pos(e); this.#move(x, y); });
    const end = (e) => {
      if (e.pointerId !== id) return; id = null;
      if (!this.touch) return;
      this.touch = false; this.host.classList.remove('active'); this.onEnd?.(); this.#loop();
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('lostpointercapture', end);
  }

  #move(x, y) {
    this.x = x; this.y = y;
    const k = Math.round(x * 10) + ':' + Math.round(y * 10);
    if (k !== this.lastTick) { if (this.lastTick) tick(false); this.lastTick = k; }
    this.onInput(x, y);
  }

  // chạy khung hình khi đang chạm (đốm sáng đuổi theo ngón tay) và lúc tắt dần
  #loop() {
    if (this.raf) return;
    let last = performance.now();
    const f = (now) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
      const a = 1 - Math.exp(-dt / 0.035);
      this.gx += (this.x - this.gx) * a; this.gy += (this.y - this.gy) * a;
      this.glow += ((this.touch ? 1 : 0) - this.glow) * (1 - Math.pow(0.002, dt));
      this.draw();
      const busy = this.touch || this.glow > 0.01 || Math.abs(this.x - this.gx) + Math.abs(this.y - this.gy) > 0.001;
      this.raf = busy ? requestAnimationFrame(f) : 0;
      if (!busy) { this.glow = 0; this.gx = this.x; this.gy = this.y; this.draw(); }
    };
    this.raf = requestAnimationFrame(f);
  }

  draw() {
    const cv = this.canvas, r = { width: this.host.offsetWidth, height: this.host.offsetHeight };
    if (!r.width) return;
    const dpr = Math.min(3, devicePixelRatio || 1) * 1.33, W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = this.ctx, rows = this.#rows();
    g.clearRect(0, 0, W, H);
    // nền: ảnh mờ + tối dần xuống dưới
    if (!this.bgc || this.bgc.width !== W || this.bgc.height !== H || this.bgKey !== this.bg) {
      const c = this.bgc || (this.bgc = document.createElement('canvas')); c.width = W; c.height = H; this.bgKey = this.bg;
      const b = c.getContext('2d');
      if (this.bg) { b.filter = `blur(${Math.round(18 * dpr)}px) saturate(1.3)`; b.drawImage(this.bg, -W * 0.1, -H * 0.1, W * 1.2, H * 1.2); b.filter = 'none'; }
      else { b.fillStyle = '#3a3438'; b.fillRect(0, 0, W, H); }
      const sh = b.createLinearGradient(0, 0, 0, H);
      sh.addColorStop(0, 'rgba(10,8,12,0.28)'); sh.addColorStop(1, 'rgba(10,8,12,0.78)');
      b.fillStyle = sh; b.fillRect(0, 0, W, H);
    }
    g.drawImage(this.bgc, 0, 0);
    // đốm sáng mềm dưới ngón tay
    const fx = this.gx * W, fy = (1 - this.gy) * H;
    if (this.glow > 0.01) {
      const rg = g.createRadialGradient(fx, fy, 0, fx, fy, W * 0.45);
      rg.addColorStop(0, `rgba(255,236,226,${0.28 * this.glow})`); rg.addColorStop(1, 'rgba(255,236,226,0)');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    // lưới chấm
    const padX = W * PAD, padY = H * PAD, sx = (W - 2 * padX) / (COLS - 1), sy = (H - 2 * padY) / (rows - 1), base = 1.9 * dpr;
    const sig = Math.max(sx, sy) * 2.1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < COLS; i++) {
        const x = padX + i * sx, y = padY + j * sy;
        let cr = 235, cg = 225, cb = 220;
        if (this.cols && j < this.cols.length / (COLS * 4)) { const q = (j * COLS + i) * 4; cr = this.cols[q]; cg = this.cols[q + 1]; cb = this.cols[q + 2]; }
        // màu ảnh pha trắng cho chấm sáng rõ trên nền tối
        const m = 0.5, R = cr + (255 - cr) * m, G = cg + (255 - cg) * m, B = cb + (255 - cb) * m;
        const d2 = ((x - fx) ** 2 + (y - fy) ** 2) / (sig * sig), near = Math.exp(-d2) * this.glow;
        const fade = 0.78 - 0.5 * (j / (rows - 1));
        g.fillStyle = `rgba(${R | 0},${G | 0},${B | 0},${Math.min(1, fade + near * 0.6)})`;
        g.beginPath(); g.arc(x, y, base * (1 + near * 2.6), 0, Math.PI * 2); g.fill();
      }
    }
    // điểm mặc định (vòng rỗng) và vị trí hiện tại
    const dx = padX + this.def[0] * (W - 2 * padX), dy = padY + (1 - this.def[1]) * (H - 2 * padY);
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.4 * dpr;
    g.beginPath(); g.arc(dx, dy, 4.2 * dpr, 0, Math.PI * 2); g.stroke();
    const kx = padX + this.x * (W - 2 * padX), ky = padY + (1 - this.y) * (H - 2 * padY);
    const kr = (5 + 15 * this.glow) * dpr;
    g.save(); g.shadowColor = `rgba(255,255,255,${0.35 + 0.5 * this.glow})`; g.shadowBlur = (6 + 22 * this.glow) * dpr;
    g.fillStyle = 'rgba(255,255,255,0.96)'; g.beginPath(); g.arc(kx, ky, kr, 0, Math.PI * 2); g.fill(); g.restore();
    if (this.disabled) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, W, H); }
  }
}

/** Thanh nhiệt màu: rãnh xanh lạnh → cam ấm, núm tròn trắng. Giá trị -100..100. */
export class TempSlider {
  constructor(host, o) {
    Object.assign(this, o); this.host = host; this.value = 0;
    host.setAttribute('role', 'slider'); host.tabIndex = 0;
    host.setAttribute('aria-valuemin', '-100'); host.setAttribute('aria-valuemax', '100');
    host.innerHTML = '<i class="gs-knob"></i>';
    this.knob = host.firstChild;
    let id = null, lastTap = 0;
    const val = (e) => { const r = host.getBoundingClientRect(), k = r.height / 2; return Math.round(((Math.min(r.width - k, Math.max(k, e.clientX - r.left)) - k) / (r.width - 2 * k)) * 200 - 100); };
    host.addEventListener('pointerdown', (e) => {
      if (id !== null) return; unlock(); id = e.pointerId; host.setPointerCapture(id); e.preventDefault();
      const now = performance.now(); if (now - lastTap < 300) { lastTap = 0; this.#emit(0); this.onEnd?.(); return; } lastTap = now;
      host.classList.add('active'); this.#emit(val(e));
    });
    host.addEventListener('pointermove', (e) => { if (e.pointerId === id) this.#emit(val(e)); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; host.classList.remove('active'); this.onEnd?.(); };
    host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
    host.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0; if (!d) return;
      e.preventDefault(); this.#emit(Math.max(-100, Math.min(100, this.value + d))); this.onEnd?.();
    });
  }
  #emit(v) { if (v === this.value) return; if (v % 10 === 0) tick(v === 0); this.set(v); this.onInput(v); }
  set(v) { this.value = v; this.host.style.setProperty('--t', String((v + 100) / 200)); this.host.setAttribute('aria-valuenow', String(v)); this.host.setAttribute('aria-valuetext', v > 0 ? 'ấm ' + v : v < 0 ? 'lạnh ' + -v : 'trung tính'); }
}
